<?php

namespace App\Services;

use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\SecurityHeaders;
use App\Models\Category;
use App\Models\Product;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Inertia\Inertia;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

class StorefrontNotFoundService
{
    private const EXCLUDED_PREFIXES = [
        'admin',
        'api',
        'media',
        'sitemaps',
        'webhooks',
        'uploads',
        'storage',
        'build',
        '.well-known',
        'home',
        'up',
    ];

    private const EXCLUDED_EXACT = [
        'sitemap.xml',
        'robots.txt',
        'manifest.webmanifest',
        'favicon.ico',
    ];

    public function shouldRenderStorefrontNotFound(Request $request): bool
    {
        if (! in_array($request->getMethod(), ['GET', 'HEAD'], true)) {
            return false;
        }

        if (! $request->header('X-Inertia') && ($request->expectsJson() || $request->ajax())) {
            return false;
        }

        $path = ltrim(strtolower(trim($request->path(), '/')), '/');
        if ($path === '') {
            return true;
        }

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

        return true;
    }

    /**
     * @return array{
     *     contextType: string,
     *     requestedPath: string,
     *     suggestedQuery: string,
     *     tokens: list<string>
     * }
     */
    public function extractRecoveryContext(Request $request): array
    {
        $rawPath = trim($request->path(), '/');
        $decodedPath = trim(rawurldecode($rawPath), '/');
        $lowerPath = strtolower($decodedPath);

        $contextType = match (true) {
            $lowerPath === 'product' || str_starts_with($lowerPath, 'product/') => 'product',
            $lowerPath === 'category' || str_starts_with($lowerPath, 'category/') => 'category',
            $lowerPath === 'blog' || str_starts_with($lowerPath, 'blog/') => 'blog',
            default => 'page',
        };

        $segments = array_values(array_filter(explode('/', $decodedPath), fn ($segment) => trim($segment) !== ''));
        $targetSegment = (string) end($segments);
        $targetSegment = preg_replace('/\.(html?|php|aspx?)$/i', '', $targetSegment) ?? $targetSegment;

        $parts = preg_split('/[-_\s]+/', trim($targetSegment)) ?: [];
        $parts = array_values(array_filter(
            array_map(fn ($part) => trim((string) preg_replace('/[^\p{L}\p{N}]+/u', '', $part)), $parts),
            fn ($part) => $part !== '',
        ));

        $strippedSku = false;
        if ($parts !== []) {
            $last = end($parts);
            if (is_string($last) && (preg_match('/^(?:sku)?\d{4,}$/i', $last) === 1 || preg_match('/^0\d+$/', $last) === 1)) {
                array_pop($parts);
                $strippedSku = true;
            }
        }

        $alphaCount = count(array_filter($parts, fn ($part) => preg_match('/\p{L}/u', $part) === 1));
        if ($strippedSku && $alphaCount >= 3 && $parts !== []) {
            $newLast = end($parts);
            if (is_string($newLast) && preg_match('/^\d{1,2}$/', $newLast) === 1) {
                array_pop($parts);
            }
        }

        $normalizedTokens = [];
        foreach ($parts as $part) {
            $lower = mb_strtolower($part);
            if (mb_strlen($lower) >= 2 && preg_match('/[\p{L}\p{N}]/u', $lower) === 1) {
                $normalizedTokens[] = $lower;
            }
        }
        $normalizedTokens = array_values(array_slice(array_unique($normalizedTokens), 0, 5));

        $suggestedQuery = trim(Str::limit(strtolower(implode(' ', $parts)), 60, ''));

        return [
            'contextType' => $contextType,
            'requestedPath' => '/'.$rawPath,
            'suggestedQuery' => $suggestedQuery,
            'tokens' => $normalizedTokens,
        ];
    }

    public function render(Request $request): Response
    {
        SecurityHeaders::prepareNonce($request);

        $configService = app(ErrorRedirectConfigService::class);
        $config = $configService->getConfig();
        $rule404 = $config['rules']['404'];
        $default404Rule = ErrorRedirectConfigService::defaults()['rules']['404'];

        $context = $this->extractRecoveryContext($request);
        $autoRedirectEnabled = (bool) ($rule404['enabled'] ?? true);
        $redirectSeconds = max(0, min(30, (int) ($rule404['delay_seconds'] ?? 6)));

        $targetMode = (string) ($rule404['target_mode'] ?? 'home');
        $redirectUrl = match ($targetMode) {
            'shop' => '/shop',
            'login' => '/login',
            'custom' => ErrorRedirectConfigService::sanitizeInternalPath($rule404['custom_url'] ?? '') ?: '/',
            'previous' => $this->resolveSafePrevious($request),
            default => '/',
        };

        $showSuggestions = (bool) ($config['global']['show_suggestions_on_404'] ?? true);
        $showSearch = (bool) ($config['global']['show_search_on_errors'] ?? true);
        [$suggestedProducts, $suggestedCategories] = $showSuggestions
            ? $this->resolveSuggestions($context['tokens'])
            : [[], []];

        $siteName = 'CartVantage';
        try {
            $siteName = site_name() ?: $siteName;
        } catch (Throwable) {
            // Keep safe fallback brand name when database settings are unavailable.
        }

        $copy = $this->copyForContext($context['contextType']);
        $headline = trim((string) ($rule404['title'] ?? '')) !== '' && trim((string) $rule404['title']) !== $default404Rule['title']
            ? (string) $rule404['title']
            : $copy['headline'];
        $message = trim((string) ($rule404['message'] ?? '')) !== '' && trim((string) $rule404['message']) !== $default404Rule['message']
            ? (string) $rule404['message']
            : $copy['message'];
        $ctaLabel = trim((string) ($rule404['cta_label'] ?? '')) ?: 'Go to Home Now';

        $payload = [
            'contextType' => $context['contextType'],
            'requestedPath' => $context['requestedPath'],
            'suggestedQuery' => $context['suggestedQuery'],
            'headline' => $headline,
            'message' => $message,
            'suggestedProducts' => $suggestedProducts,
            'suggestedCategories' => $suggestedCategories,
            'autoRedirectEnabled' => $autoRedirectEnabled && $redirectSeconds > 0,
            'redirectSeconds' => $redirectSeconds,
            'redirectUrl' => $redirectUrl,
            'redirectMode' => $targetMode,
            'ctaLabel' => $ctaLabel,
            'showSearch' => $showSearch,
            'showSupportCta' => (bool) ($config['global']['show_support_cta'] ?? true),
            'homeUrl' => '/',
            'shopUrl' => '/shop',
            'seo' => [
                'title' => $copy['seoTitle'].' | '.$siteName,
                'description' => $message,
                'robots' => 'noindex, nofollow',
            ],
        ];

        try {
            $this->ensureSharedInertiaProps($request);

            $response = Inertia::render('Storefront/NotFound', $payload)
                ->toResponse($request)
                ->setStatusCode(404);
            $response->setVary('X-Inertia', false);
            $response->headers->set('Cache-Control', 'no-store, private');

            return SecurityHeaders::applyHeaders($request, $response);
        } catch (Throwable) {
            $fallback = response()->view('errors.404', [
                ...$payload,
                'siteName' => $siteName,
            ], 404);
            $fallback->setVary('X-Inertia', false);
            $fallback->headers->set('Cache-Control', 'no-store, private');

            return SecurityHeaders::applyHeaders($request, $fallback);
        }
    }

    private function ensureSharedInertiaProps(Request $request): void
    {
        if (Inertia::getShared('app') !== null || ! $request->hasSession()) {
            return;
        }

        $middleware = app(HandleInertiaRequests::class);
        Inertia::version(fn () => $middleware->version($request));
        Inertia::share($middleware->share($request));
    }

    private function resolveSafePrevious(Request $request): string
    {
        $referer = trim((string) $request->headers->get('referer', ''));
        if ($referer === '') {
            return '/';
        }
        $refererHost = strtolower((string) parse_url($referer, PHP_URL_HOST));
        if ($refererHost !== '' && $refererHost !== strtolower($request->getHost())) {
            return '/';
        }
        $path = (string) parse_url($referer, PHP_URL_PATH);
        $query = parse_url($referer, PHP_URL_QUERY);
        $candidate = ErrorRedirectConfigService::sanitizeInternalPath($path.($query ? '?'.$query : ''));

        return $candidate !== '' && $candidate !== '/'.ltrim($request->path(), '/') ? $candidate : '/';
    }

    /**
     * @param  list<string>  $tokens
     * @return array{0: array<int, array<string, mixed>>, 1: array<int, array{id: int, name: string, slug: string}>}
     */
    private function resolveSuggestions(array $tokens): array
    {
        $products = collect();
        $categories = [];

        try {
            if ($tokens !== []) {
                $candidates = $this->baseProductQuery()
                    ->where(function ($outer) use ($tokens): void {
                        foreach ($tokens as $token) {
                            $escaped = str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $token);
                            $like = '%'.$escaped.'%';
                            $outer->orWhere('name', 'like', $like)
                                ->orWhere('slug', 'like', $like);
                        }
                    })
                    ->orderByRaw('CASE WHEN stock_quantity > 0 OR sourced_stock_quantity > 0 THEN 0 ELSE 1 END ASC')
                    ->orderByDesc('is_best_seller')
                    ->orderByDesc('is_featured')
                    ->orderByDesc('reviews_count')
                    ->orderByDesc('id')
                    ->limit(32)
                    ->get();

                $products = $candidates
                    ->sortByDesc(function (Product $product) use ($tokens): int {
                        $haystack = mb_strtolower($product->name.' '.$product->slug);
                        $score = 0;
                        foreach ($tokens as $token) {
                            if (str_contains($haystack, $token)) {
                                $score += 10;
                            }
                        }
                        if ($product->availableStockQuantity() > 0) {
                            $score += 3;
                        }
                        if ($product->is_best_seller || $product->is_featured) {
                            $score += 1;
                        }

                        return $score;
                    })
                    ->take(4)
                    ->values();
            }

            if ($products->count() < 4) {
                $excludeIds = $products->pluck('id')->all();
                $fillers = $this->baseProductQuery()
                    ->when($excludeIds !== [], fn ($q) => $q->whereNotIn('id', $excludeIds))
                    ->orderByRaw('CASE WHEN stock_quantity > 0 OR sourced_stock_quantity > 0 THEN 0 ELSE 1 END ASC')
                    ->orderByDesc('is_best_seller')
                    ->orderByDesc('is_featured')
                    ->orderByDesc('reviews_count')
                    ->orderByDesc('id')
                    ->limit(4 - $products->count())
                    ->get();

                $products = $products->concat($fillers)->values();
            }

            $products = $this->formatProductsForCard($products);
        } catch (Throwable) {
            $products = collect();
        }

        try {
            $activeCategories = Category::query()
                ->where('is_active', true)
                ->where('show_in_menu', true)
                ->orderBy('menu_order')
                ->orderBy('id')
                ->get(['id', 'name', 'slug']);

            $categories = $activeCategories
                ->sortByDesc(function (Category $category) use ($tokens): int {
                    if ($tokens === []) {
                        return 0;
                    }
                    $haystack = mb_strtolower($category->name.' '.$category->slug);
                    $score = 0;
                    foreach ($tokens as $token) {
                        if (str_contains($haystack, $token)) {
                            $score += 10;
                        }
                    }

                    return $score;
                })
                ->take(4)
                ->map(fn (Category $category) => [
                    'id' => (int) $category->id,
                    'name' => (string) $category->name,
                    'slug' => (string) $category->slug,
                ])
                ->values()
                ->all();
        } catch (Throwable) {
            $categories = [];
        }

        return [$products->values()->all(), $categories];
    }

    private function baseProductQuery()
    {
        return Product::published()
            ->orderable()
            ->select([
                'id', 'category_id', 'name', 'slug', 'sku', 'brand',
                'regular_price', 'sale_price', 'stock_quantity', 'allow_backorder', 'sourced_stock_quantity', 'unit',
                'rating', 'reviews_count', 'is_featured', 'is_new_arrival',
                'is_best_seller', 'is_flash_sale', 'is_free_shipping',
                'created_at', 'updated_at',
            ])
            ->with([
                'images:id,product_id,path,is_primary,position,updated_at',
                'category:id,name,slug',
                'supplierLinks:id,product_id,supplier_product_row_id',
                'supplierLinks.supplierProduct:id,product_code,supplier_product_id',
            ])
            ->withExists('variants');
    }

    private function formatProductsForCard(Collection $products): Collection
    {
        if ($products->isEmpty()) {
            return $products;
        }

        $products->each(static function (Product $product): void {
            $supplierProduct = $product->supplierLinks->first()?->supplierProduct;
            $product->sku = $product->sku
                ?: $supplierProduct?->product_code
                ?: $supplierProduct?->supplier_product_id;
            $product->unsetRelation('supplierLinks');
        });

        app(StorefrontImageService::class)->attachProductImageUrls($products, [320, 640], true);

        return $products;
    }

    /** @return array{headline: string, message: string, seoTitle: string} */
    private function copyForContext(string $contextType): array
    {
        return match ($contextType) {
            'product' => [
                'seoTitle' => 'Product No Longer Available',
                'headline' => 'This product is no longer available',
                'message' => 'The product link may have expired, been removed, or moved. Check the similar items below or head back to the home page.',
            ],
            'category' => [
                'seoTitle' => 'Category Not Found',
                'headline' => 'This category could not be found',
                'message' => 'The collection you opened may have been renamed or archived. Explore our active categories or continue to the home page.',
            ],
            'blog' => [
                'seoTitle' => 'Article Not Found',
                'headline' => 'This article could not be found',
                'message' => 'The article link may be outdated or removed. Discover products or return to the home page.',
            ],
            default => [
                'seoTitle' => 'Page Not Found',
                'headline' => 'Oops! That link could not be found',
                'message' => 'The page you followed appears to be broken or moved. Use the search box below or continue to the home page.',
            ],
        };
    }
}
