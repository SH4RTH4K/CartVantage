<?php

namespace App\Services;

use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\SecurityHeaders;
use App\Support\AdminPermissions;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Throwable;

class HttpErrorRecoveryService
{
    private const EXCLUDED_PREFIXES = [
        'api',
        'webhooks',
        'media',
        'sitemaps',
        'uploads',
        'storage',
        'build',
        '.well-known',
        'up',
    ];

    private const EXCLUDED_EXACT = [
        'sitemap.xml',
        'robots.txt',
        'manifest.webmanifest',
        'favicon.ico',
    ];

    public function __construct(
        private readonly ErrorRedirectConfigService $configService,
        private readonly StorefrontNotFoundService $notFoundService,
    ) {}

    /**
     * Intercept all exception responses centrally so redirects gain SecurityHeaders
     * and HTML / Inertia errors receive branded recovery pages and smart redirects.
     */
    public function handleExceptionResponse(Response $response, Throwable $exception, Request $request): Response
    {
        $status = $response->getStatusCode();

        // Preserve 3xx auth / canonical redirects while ensuring SecurityHeaders are applied.
        if ($status < 400) {
            return SecurityHeaders::applyHeaders($request, $response);
        }

        // Preserve developer exception traces when APP_DEBUG=true for unhandled 5xx crashes.
        if ($status >= 500 && $status !== 503 && ! ($exception instanceof HttpExceptionInterface) && config('app.debug')) {
            return $response;
        }

        $isAdmin = $this->isAdminRequest($request);

        // Storefront GET/HEAD 404 keeps specialized keyword & product-card recovery via StorefrontNotFoundService.
        if ($status === 404 && ! $isAdmin) {
            if ($this->notFoundService->shouldRenderStorefrontNotFound($request)) {
                return $this->notFoundService->render($request);
            }

            return SecurityHeaders::applyHeaders($request, $response);
        }

        if (! $this->shouldHandleManagedError($request, $status)) {
            return SecurityHeaders::applyHeaders($request, $response);
        }

        return $this->renderManagedError($request, $response, $exception);
    }

    public function isAdminRequest(Request $request): bool
    {
        return $request->is('admin') || $request->is('admin/*');
    }

    public function shouldHandleManagedError(Request $request, int $status): bool
    {
        if ($status < 400) {
            return false;
        }

        // Non-Inertia AJAX / API JSON callers receive machine-readable JSON untouched.
        if (! $request->header('X-Inertia') && ($request->expectsJson() || $request->ajax())) {
            return false;
        }

        $path = ltrim(strtolower(trim($request->path(), '/')), '/');
        if ($path !== '') {
            if (in_array($path, self::EXCLUDED_EXACT, true) || preg_match('#^sitemap[^/]*\.xml$#', $path) === 1) {
                return false;
            }

            foreach (self::EXCLUDED_PREFIXES as $prefix) {
                if ($path === $prefix || str_starts_with($path, $prefix.'/')) {
                    return false;
                }
            }

            if (preg_match('#\.(css|js|mjs|map|png|jpe?g|webp|avif|gif|svg|ico|woff2?|ttf|eot|pdf|xml|txt|json|mp4|webm|mov|m4v)$#i', $path) === 1) {
                return false;
            }
        }

        return true;
    }

    public function renderManagedError(Request $request, Response $originalResponse, ?Throwable $exception = null): Response
    {
        SecurityHeaders::prepareNonce($request);

        $status = $originalResponse->getStatusCode();
        $isAdmin = $this->isAdminRequest($request);
        $scope = $isAdmin ? 'admin' : 'storefront';

        $config = $this->configService->getConfig();
        $global = $config['global'];
        $rule = $this->configService->ruleForStatus($status);

        $effectiveSeconds = (int) ($rule['delay_seconds'] ?? 6);
        $retryAfter = $this->extractRetryAfterSeconds($originalResponse, $exception);
        if ($status === 429 && $retryAfter !== null) {
            $effectiveSeconds = max($effectiveSeconds, min(60, $retryAfter));
        }

        $target = $this->resolveActionTarget($status, $rule, $global, $request, $isAdmin);

        $siteName = 'CartVantage';
        $supportPhone = '';
        $supportEmail = '';
        try {
            $siteName = site_name() ?: $siteName;
            $supportPhone = trim((string) setting('contact_phone', ''));
            $supportEmail = trim((string) setting('contact_email', ''));
        } catch (Throwable) {
            // Database may be unavailable during 500/503 outages.
        }

        $requestedPath = '/'.ltrim(rawurldecode($request->path()), '/');
        $autoRedirectEnabled = (bool) ($rule['enabled'] ?? false) && $effectiveSeconds > 0;

        $defaultCta = (string) ($rule['cta_label'] ?: $target['defaultLabel']);
        if ($isAdmin) {
            if ($target['url'] === '/admin/login') {
                $defaultCta = 'Go to Admin Login';
            } elseif ($target['mode'] === 'home') {
                $defaultCta = 'Return to Admin Dashboard';
            }
        }

        $headline = (string) ($rule['title'] ?? 'Something went wrong');
        if ($isAdmin && $status === 404 && $headline === 'This page or product is no longer available') {
            $headline = 'This admin page could not be found';
        }

        $payload = [
            'statusCode' => $status,
            'canonicalCode' => (int) ($rule['code'] ?? $status),
            'scope' => $scope,
            'badgeText' => $status.' • '.$this->shortLabelForStatus($status),
            'headline' => $headline,
            'message' => (string) ($rule['message'] ?? 'An error occurred while loading this page.'),
            'requestedPath' => $requestedPath,
            'autoRedirectEnabled' => $autoRedirectEnabled,
            'redirectSeconds' => $effectiveSeconds,
            'actionMode' => $target['mode'],
            'actionKind' => $target['kind'],
            'targetUrl' => $target['url'],
            'ctaLabel' => $defaultCta,
            'secondaryUrl' => $isAdmin ? $target['adminFallbackUrl'] : '/shop',
            'secondaryLabel' => $isAdmin ? ($target['adminFallbackUrl'] === '/admin/login' ? 'Admin Login' : 'Admin Dashboard') : 'Browse Shop',
            'homeUrl' => $isAdmin && ($global['admin_stay_in_portal'] ?? true) ? $target['adminFallbackUrl'] : '/',
            'showSearch' => ! $isAdmin && ($global['show_search_on_errors'] ?? true) && in_array($status, [404, 405], true),
            'showSupportCta' => ! $isAdmin && ($global['show_support_cta'] ?? true),
            'supportContact' => [
                'phone' => $supportPhone,
                'email' => $supportEmail,
                'url' => '/contact',
            ],
            'siteName' => $siteName,
            'seo' => [
                'title' => $status.' '.$this->shortLabelForStatus($status).' | '.$siteName.($isAdmin ? ' Admin' : ''),
                'description' => (string) ($rule['message'] ?? ''),
                'robots' => 'noindex, nofollow',
            ],
        ];

        $viewName = view()->exists("errors.{$status}") ? "errors.{$status}" : 'errors.layout';

        try {
            if ($status !== 503) {
                $this->ensureSharedInertiaProps($request);
            }

            if ($status === 503 && ! $request->header('X-Inertia')) {
                // In maintenance mode, bypass full app shell / DB dependencies directly via lightweight Blade.
                return $this->finalizeErrorResponse(
                    response()->view($viewName, $payload, $status),
                    $originalResponse,
                    $request,
                    $status,
                );
            }

            $response = Inertia::render('Errors/HttpError', $payload)->toResponse($request);

            return $this->finalizeErrorResponse($response, $originalResponse, $request, $status);
        } catch (Throwable) {
            return $this->finalizeErrorResponse(
                response()->view($viewName, $payload, $status),
                $originalResponse,
                $request,
                $status,
            );
        }
    }

    /**
     * Resolve safe internal redirect target honoring Storefront vs Admin portal boundaries and loop safety.
     *
     * @param  array<string, mixed>  $rule
     * @param  array<string, mixed>  $global
     * @return array{mode: string, kind: string, url: string, defaultLabel: string, adminFallbackUrl: string}
     */
    public function resolveActionTarget(int $status, array $rule, array $global, Request $request, bool $isAdmin): array
    {
        $adminStayInPortal = (bool) ($global['admin_stay_in_portal'] ?? true);
        $adminHomeUrl = $this->safeAdminLandingPath($request);
        $portalHome = ($isAdmin && $adminStayInPortal) ? $adminHomeUrl : '/';

        $mode = strtolower(trim((string) ($rule['target_mode'] ?? 'home')));
        if ($status === 503 && ! in_array($mode, ['reload', 'custom'], true)) {
            $mode = 'reload';
        }

        $isSafeGet = in_array($request->getMethod(), ['GET', 'HEAD'], true);

        if ($mode === 'reload') {
            if ($isSafeGet) {
                $currentUri = ErrorRedirectConfigService::sanitizeInternalPath($request->getRequestUri());

                return [
                    'mode' => 'reload',
                    'kind' => 'reload',
                    'url' => $currentUri !== '' ? $currentUri : $portalHome,
                    'defaultLabel' => 'Refresh Page Now',
                    'adminFallbackUrl' => $adminHomeUrl,
                ];
            }

            $previous = $this->safeSameOriginPreviousPath($request, $isAdmin);

            return [
                'mode' => 'previous',
                'kind' => 'visit',
                'url' => $previous !== '' ? $previous : $portalHome,
                'defaultLabel' => 'Return & Retry',
                'adminFallbackUrl' => $adminHomeUrl,
            ];
        }

        if ($mode === 'login') {
            return [
                'mode' => 'login',
                'kind' => 'visit',
                'url' => $isAdmin ? '/admin/login' : '/login',
                'defaultLabel' => 'Sign In Now',
                'adminFallbackUrl' => $adminHomeUrl,
            ];
        }

        if ($mode === 'shop') {
            return [
                'mode' => 'shop',
                'kind' => 'visit',
                'url' => ($isAdmin && $adminStayInPortal) ? $adminHomeUrl : '/shop',
                'defaultLabel' => ($isAdmin && $adminStayInPortal) ? 'Admin Dashboard' : 'Browse Shop',
                'adminFallbackUrl' => $adminHomeUrl,
            ];
        }

        if ($mode === 'previous') {
            $previous = $this->safeSameOriginPreviousPath($request, $isAdmin);

            return [
                'mode' => 'previous',
                'kind' => 'visit',
                'url' => $previous !== '' ? $previous : $portalHome,
                'defaultLabel' => 'Go Back',
                'adminFallbackUrl' => $adminHomeUrl,
            ];
        }

        if ($mode === 'custom') {
            $custom = ErrorRedirectConfigService::sanitizeInternalPath((string) ($rule['custom_url'] ?? ''));
            if ($custom !== '' && (! $isAdmin || ! $adminStayInPortal || str_starts_with($custom, '/admin'))) {
                return [
                    'mode' => 'custom',
                    'kind' => 'visit',
                    'url' => $custom,
                    'defaultLabel' => 'Continue',
                    'adminFallbackUrl' => $adminHomeUrl,
                ];
            }
        }

        return [
            'mode' => 'home',
            'kind' => 'visit',
            'url' => $portalHome,
            'defaultLabel' => ($isAdmin && $adminStayInPortal) ? 'Admin Dashboard' : 'Go to Home Now',
            'adminFallbackUrl' => $adminHomeUrl,
        ];
    }

    public function ensureSharedInertiaProps(Request $request): void
    {
        $middleware = app(HandleInertiaRequests::class);
        Inertia::version(fn () => $middleware->version($request));

        if (Inertia::getShared('app') !== null) {
            return;
        }

        Inertia::share($middleware->share($request));

        if (! $request->hasSession()) {
            Inertia::share([
                'flash' => ['status' => null, 'error' => null, 'cart_open' => null, 'created_order' => null],
                'errors' => (object) [],
                'cartCount' => 0,
                'cartItems' => [],
                'cartSubtotal' => 0.0,
            ]);
        }
    }

    private function finalizeErrorResponse(Response $rendered, Response $originalResponse, Request $request, int $status): Response
    {
        $rendered->setStatusCode($status);
        $rendered->setVary('X-Inertia', false);
        $rendered->headers->set('Cache-Control', 'no-store, private');

        foreach (['Allow', 'Retry-After'] as $preservedHeader) {
            if ($originalResponse->headers->has($preservedHeader) && ! $rendered->headers->has($preservedHeader)) {
                $rendered->headers->set($preservedHeader, (string) $originalResponse->headers->get($preservedHeader));
            }
        }

        return SecurityHeaders::applyHeaders($request, $rendered);
    }

    private function safeAdminLandingPath(Request $request): string
    {
        try {
            $user = $request->user();
            if ($user && $user->isAdmin()) {
                $resolved = AdminPermissions::landingUrl($user);
                $path = parse_url($resolved, PHP_URL_PATH) ?: '/admin';
                $query = parse_url($resolved, PHP_URL_QUERY);

                return ErrorRedirectConfigService::sanitizeInternalPath($path.($query ? '?'.$query : '')) ?: '/admin';
            }

            return '/admin/login';
        } catch (Throwable) {
            return '/admin';
        }
    }

    private function safeSameOriginPreviousPath(Request $request, bool $isAdmin): string
    {
        $referer = trim((string) $request->headers->get('referer', ''));
        if ($referer === '') {
            return '';
        }

        $refererHost = strtolower((string) parse_url($referer, PHP_URL_HOST));
        $requestHost = strtolower($request->getHost());
        if ($refererHost !== '' && $refererHost !== $requestHost) {
            return '';
        }

        $path = (string) parse_url($referer, PHP_URL_PATH);
        $query = parse_url($referer, PHP_URL_QUERY);
        $candidate = ErrorRedirectConfigService::sanitizeInternalPath($path.($query ? '?'.$query : ''));
        if ($candidate === '' || $candidate === '/'.ltrim($request->path(), '/')) {
            return '';
        }

        if ($isAdmin && ! str_starts_with($candidate, '/admin')) {
            return '/admin';
        }

        return $candidate;
    }

    private function extractRetryAfterSeconds(Response $response, ?Throwable $exception): ?int
    {
        $raw = $response->headers->get('Retry-After');
        if ($raw === null && $exception instanceof HttpExceptionInterface) {
            $headers = $exception->getHeaders();
            $raw = $headers['Retry-After'] ?? $headers['retry-after'] ?? null;
        }

        if ($raw !== null && is_numeric($raw) && (int) $raw > 0) {
            return (int) $raw;
        }

        return null;
    }

    private function shortLabelForStatus(int $status): string
    {
        return match ($status) {
            401 => 'Unauthorized',
            403 => 'Forbidden',
            404 => 'Not Found',
            405 => 'Method Not Allowed',
            419 => 'Page Expired',
            429 => 'Too Many Requests',
            502 => 'Bad Gateway',
            503 => 'Maintenance',
            504 => 'Gateway Timeout',
            default => $status >= 500 ? 'Server Error' : 'Error',
        };
    }
}
