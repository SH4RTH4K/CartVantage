<?php

namespace App\Http\Middleware;

use App\Services\StorefrontPageCache;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class GuestPageCache
{
    public function __construct(private readonly StorefrontPageCache $pages) {}

    public function handle(Request $request, Closure $next): Response
    {
        $startedAt = hrtime(true);

        if (! $this->shouldInspect($request)) {
            $response = $next($request);

            if ($this->isPublicStorefrontRequest($request) && ! $this->hasShareableGuestState($request)) {
                $this->markPrivate($response, $startedAt);
            }

            return $response;
        }

        $key = $this->pages->key($request);
        try {
            $cached = $this->pages->store()->get($key);
        } catch (\Throwable) {
            return $next($request);
        }

        if (is_array($cached) && isset($cached['content'], $cached['status'], $cached['headers'])) {
            $response = new Response(
                $this->hydrateCachedContent((string) $cached['content'], $request),
                (int) $cached['status'],
                $cached['headers'],
            );
            $this->markCached($response, 'HIT', $startedAt);

            return $response;
        }

        $response = $next($request);

        if (! $this->isCacheable($request, $response)) {
            if ($this->pages->isPublicRoute($request)) {
                $this->markPrivate($response, $startedAt);
            }

            return $response;
        }

        $headers = $response->headers->all();
        unset($headers['set-cookie']);
        unset($headers['content-length']);

        $content = (string) $response->getContent();
        $cachedContent = $this->dehydrateCachedContent($content, $request);

        // Never persist a session-bound token or static CSP nonce if the
        // response format changed and placeholders could not be produced.
        if ($cachedContent === null) {
            $this->markPrivate($response, $startedAt);

            return $response;
        }

        try {
            $this->pages->store()->put($key, [
                'content' => $cachedContent,
                'status' => $response->getStatusCode(),
                'headers' => $headers,
            ], $this->pages->ttl());
        } catch (\Throwable) {
            $this->markPrivate($response, $startedAt);

            return $response;
        }

        $this->markCached($response, 'MISS', $startedAt);

        return $response;
    }

    private function shouldInspect(Request $request): bool
    {
        if ($request->query->has('preview_template') || ! $this->isPublicStorefrontRequest($request)) {
            return false;
        }

        return $this->hasShareableGuestState($request);
    }

    private function isPublicStorefrontRequest(Request $request): bool
    {
        if (! config('storefront.page_cache.enabled', true)
            || ! $request->isMethod('GET')
            || ! $this->pages->isPublicRoute($request)
            || $request->isPrecognitive()) {
            return false;
        }

        if ($request->headers->has('X-Inertia')) {
            $clientVersion = (string) $request->header('X-Inertia-Version', '');
            $serverVersion = (string) app(HandleInertiaRequests::class)->version($request);
            if ($clientVersion !== '' && $serverVersion !== '' && $clientVersion !== $serverVersion) {
                return false;
            }

            return true;
        }

        return ! $request->expectsJson()
            && ! $request->ajax()
            && str_contains(strtolower((string) $request->header('Accept')), 'text/html');
    }

    private function isCacheable(Request $request, Response $response): bool
    {
        if ($request->user() || auth()->check()
            || ! $response->isSuccessful()
            || str_contains(strtolower((string) $response->headers->get('Cache-Control')), 'no-store')) {
            return false;
        }

        $contentType = strtolower((string) $response->headers->get('Content-Type'));
        $isExpectedBody = $request->headers->has('X-Inertia')
            ? ($response->headers->has('X-Inertia') && str_contains($contentType, 'application/json'))
            : str_contains($contentType, 'text/html');

        if (! $isExpectedBody) {
            return false;
        }

        // _token and _previous are framework bookkeeping. Every other
        // session key can affect the rendered body (cart, flash, OTP, etc.).
        return $this->hasShareableGuestState($request);
    }

    private function hasShareableGuestState(Request $request): bool
    {
        if ($request->user() || auth()->check()) {
            return false;
        }

        $session = $request->session()->all();
        unset($session['_token'], $session['_previous']);

        if (isset($session['_flash'])) {
            if (($session['_flash']['old'] ?? []) !== [] || ($session['_flash']['new'] ?? []) !== []) {
                return false;
            }

            unset($session['_flash']);
        }

        return $session === [];
    }

    private function dehydrateCachedContent(string $content, Request $request): ?string
    {
        if ($request->headers->has('X-Inertia')) {
            $nonce = (string) $request->attributes->get('csp_nonce', '');
            if ($nonce !== '' && str_contains($content, '"cspNonce":"'.$nonce.'"')) {
                return str_replace(
                    '"cspNonce":"'.$nonce.'"',
                    '"cspNonce":"'.StorefrontPageCache::CSP_NONCE_PLACEHOLDER.'"',
                    $content,
                );
            }

            return $content;
        }

        $dehydrated = preg_replace(
            '/(<meta\s+name=["\']csrf-token["\']\s+content=["\'])[^"\']*(["\'])/i',
            '$1'.StorefrontPageCache::CSRF_PLACEHOLDER.'$2',
            $content,
        ) ?? $content;

        if (str_contains($content, 'csrf-token') && ! str_contains($dehydrated, StorefrontPageCache::CSRF_PLACEHOLDER)) {
            return null;
        }

        $nonce = (string) $request->attributes->get('csp_nonce', '');
        if ($nonce !== '') {
            $hasNonceAttr = preg_match('/\bnonce=["\']'.preg_quote($nonce, '/').'["\']/i', $dehydrated) === 1;
            $dehydrated = preg_replace(
                '/\bnonce=(["\'])'.preg_quote($nonce, '/').'\1/i',
                'nonce=$1'.StorefrontPageCache::CSP_NONCE_PLACEHOLDER.'$1',
                $dehydrated,
            ) ?? $dehydrated;

            if ($hasNonceAttr && ! str_contains($dehydrated, StorefrontPageCache::CSP_NONCE_PLACEHOLDER)) {
                return null;
            }
        }

        return $dehydrated;
    }

    private function hydrateCachedContent(string $content, Request $request): string
    {
        return str_replace(
            [StorefrontPageCache::CSRF_PLACEHOLDER, StorefrontPageCache::CSP_NONCE_PLACEHOLDER],
            [$request->session()->token(), (string) $request->attributes->get('csp_nonce', '')],
            $content,
        );
    }

    private function markCached(Response $response, string $status, int $startedAt): void
    {
        $ttl = $this->pages->ttl();
        $response->headers->set('Cache-Control', "public, max-age={$ttl}, s-maxage={$ttl}, stale-while-revalidate=60");
        $response->headers->set('X-LiteSpeed-Cache-Control', "public,max-age={$ttl}");
        $response->headers->set('Vary', 'X-Inertia, Accept-Encoding');
        $response->headers->set('X-Page-Cache', $status);
        $this->attachServerTiming($response, $status, $startedAt);
    }

    private function markPrivate(Response $response, int $startedAt): void
    {
        $response->headers->set('Cache-Control', 'private, no-store, no-cache, must-revalidate, max-age=0');
        $response->headers->set('X-Page-Cache', 'BYPASS');
        $this->attachServerTiming($response, 'BYPASS', $startedAt);
    }

    private function attachServerTiming(Response $response, string $status, int $startedAt): void
    {
        $elapsedMs = number_format(max(0.0, (hrtime(true) - $startedAt) / 1e6), 2, '.', '');
        $response->headers->set('Server-Timing', "page-cache;desc=\"{$status}\";dur={$elapsedMs}");
    }
}
