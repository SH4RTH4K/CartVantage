<?php

namespace App\Http\Controllers;

use App\Models\Category;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Services\CategoryHierarchyService;
use App\Services\CategorySeoService;
use App\Services\StorefrontImageService;
use App\Services\StorefrontPageCache;
use App\Services\StorefrontSeoService;
use App\Support\TemplateConfig;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Throwable;

class ShopController extends Controller
{
    private const SYNONYM_GROUPS = [
        ['panjabi', 'punjabi', 'panjabis', 'punjabis'],
        ['katua', 'fatua'],
        ['tshirt', 't-shirt', 't shirt', 'tshirts', 't-shirts'],
        ['sweatshirt', 'sweat-shirt', 'sweat shirt', 'sweatshirts'],
        ['smartwatch', 'smart-watch', 'smart watch', 'smartwatches'],
        ['powerbank', 'power-bank', 'power bank', 'powerbanks'],
        ['polo', 'polo shirt', 'polo-shirt'],
        ['hoodie', 'hoody', 'hoodies'],
        ['kurti', 'kurta', 'kurtis'],
        ['jogger', 'joggers'],
        ['sunglass', 'sunglasses'],
        ['headphone', 'headphones'],
        ['earphone', 'earphones'],
        ['earbud', 'earbuds'],
        ['airpod', 'airpods'],
        ['watch', 'watches'],
        ['shoe', 'shoes'],
        ['sneaker', 'sneakers'],
        ['backpack', 'back-pack', 'back pack', 'backpacks'],
        ['sharee', 'saree'],
        ['kameez', 'kamiz'],
        ['typec', 'type-c', 'type c'],
        ['gshock', 'g-shock', 'g shock'],
    ];

    public function index(Request $request, ?Category $category = null)
    {
        if (! $category && $request->filled('category')) {
            $rawCategoryParam = trim((string) $request->input('category'));
            if ($rawCategoryParam !== '') {
                $resolvedCategory = Category::query()
                    ->where('is_active', true)
                    ->where(fn ($q) => ctype_digit($rawCategoryParam)
                        ? $q->where('id', (int) $rawCategoryParam)->orWhere('slug', $rawCategoryParam)
                        : $q->where('slug', $rawCategoryParam))
                    ->first();
                if ($resolvedCategory) {
                    $category = $resolvedCategory;
                }
            }
        }

        $categoryPath = $category ? app(CategoryHierarchyService::class)->path($category) : [];
        if ($category) {
            abort_if($categoryPath === [] || collect($categoryPath)->contains(fn ($item) => ! $item['is_active']), 404);
        }
        $categoryIds = $category?->selfAndDescendantIds(true);

        $rawCategoriesInput = collect((array) $request->input('categories', []))
            ->flatMap(fn ($val) => str_contains((string) $val, ',') ? explode(',', (string) $val) : [(string) $val])
            ->map(fn ($val) => trim($val))
            ->filter()
            ->unique()
            ->take(20)
            ->values()
            ->all();

        $selectedCategories = [];
        if ($rawCategoriesInput !== []) {
            $numericIds = array_values(array_map('intval', array_filter($rawCategoriesInput, fn ($val) => ctype_digit($val))));
            $slugValues = array_values(array_filter($rawCategoriesInput, fn ($val) => ! ctype_digit($val)));
            $matchedCats = Category::query()
                ->where('is_active', true)
                ->where(function ($q) use ($numericIds, $slugValues) {
                    if ($numericIds !== []) {
                        $q->orWhereIn('id', $numericIds);
                    }
                    if ($slugValues !== []) {
                        $q->orWhereIn('slug', $slugValues);
                    }
                })
                ->orderBy('menu_order')
                ->orderBy('name')
                ->get();

            $hierarchy = app(CategoryHierarchyService::class);
            $multiCategoryIds = [];
            foreach ($matchedCats as $matchedCat) {
                $path = $hierarchy->path($matchedCat);
                if ($path === [] || collect($path)->contains(fn ($item) => ! $item['is_active'])) {
                    continue;
                }
                $selectedCategories[] = [
                    'id' => $matchedCat->id,
                    'name' => $matchedCat->name,
                    'slug' => $matchedCat->slug,
                ];
                foreach ($matchedCat->selfAndDescendantIds(true) as $descId) {
                    $multiCategoryIds[] = (int) $descId;
                }
            }
            $multiCategoryIds = array_values(array_unique($multiCategoryIds));
            if ($multiCategoryIds !== []) {
                $categoryIds = $categoryIds
                    ? array_values(array_intersect($categoryIds, $multiCategoryIds))
                    : $multiCategoryIds;
            } elseif (! $category) {
                $categoryIds = [-1];
            }
        }

        $query = Product::published()
            // Listing cards do not need full descriptions, specifications, or
            // supplier payloads. Keep those on the individual product page.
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
            ->withExists('variants')
            ->withExists([
                'variants as variants_in_stock_exists' => fn ($variantQuery) => $variantQuery->where('stock', '>', 0),
            ]);

        if ($categoryIds) {
            $query->whereIn('category_id', $categoryIds);
        }

        $term = $this->extractSearchTerm($request, 120);
        $matchedSearchIds = $term !== '' ? $this->resolveMatchedSearchIds($term) : null;
        if ($matchedSearchIds !== null) {
            if ($matchedSearchIds === []) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('products.id', $matchedSearchIds);
            }
        } elseif ($term !== '') {
            $this->applySearchFilter($query, $term);
        }

        $rawMin = $request->filled('min') ? $request->input('min') : $request->input('min_price');
        $rawMax = $request->filled('max') ? $request->input('max') : $request->input('max_price');
        $minPrice = ($rawMin !== null && $rawMin !== '') ? max(0, (float) $rawMin) : null;
        $maxPrice = ($rawMax !== null && $rawMax !== '') ? max(0, (float) $rawMax) : null;
        if ($minPrice !== null && $maxPrice !== null && $minPrice > $maxPrice) {
            [$minPrice, $maxPrice] = [$maxPrice, $minPrice];
        }
        $applyPriceBounds = function ($targetQuery) use ($minPrice, $maxPrice): void {
            if ($minPrice !== null) {
                $targetQuery->whereRaw('(COALESCE(NULLIF(sale_price, 0), regular_price) + 0.0) >= (? + 0.0)', [$minPrice]);
            }
            if ($maxPrice !== null) {
                $targetQuery->whereRaw('(COALESCE(NULLIF(sale_price, 0), regular_price) + 0.0) <= (? + 0.0)', [$maxPrice]);
            }
        };
        $applyPriceBounds($query);

        // Flash Sale & Deals / Shipping capabilities
        $isFlashPage = $request->boolean('flash');
        $flashSaleActive = $this->flashSaleTimerActive();
        $freeShippingMin = max(0.0, (float) setting('free_shipping_min_amount', 0));
        $hideOutOfStockByDefault = setting('shop_hide_out_of_stock', '0') === '1';

        $applyOnSale = function ($q) use ($flashSaleActive): void {
            $q->when($flashSaleActive, fn ($flashQuery) => $flashQuery->where('is_flash_sale', true))
                ->orWhere(function ($q2) {
                    $q2->whereNotNull('sale_price')
                        ->where('sale_price', '>', 0)
                        ->whereColumn('sale_price', '<', 'regular_price');
                });
        };
        $applyFreeShipping = function ($q) use ($freeShippingMin): void {
            if ($freeShippingMin > 0) {
                $q->where(function ($fsQuery) use ($freeShippingMin) {
                    $fsQuery->where('is_free_shipping', true)
                        ->orWhereRaw('(COALESCE(NULLIF(sale_price, 0), regular_price) + 0.0) >= (? + 0.0)', [$freeShippingMin]);
                });

                return;
            }
            $q->where('is_free_shipping', true);
        };

        if ($isFlashPage) {
            $query->where('is_flash_sale', true);
            if (! $flashSaleActive) {
                $query->whereRaw('1 = 0');
            }
        }
        if ($request->boolean('on_sale')) {
            $query->where($applyOnSale);
        }

        // Availability buckets aligned strictly with Product::availableStockQuantity() & allow_backorder
        $allowedAvailability = ['in_stock', 'backorder', 'out_of_stock'];
        $explicitAvailability = collect((array) $request->input('availability', []))
            ->flatMap(fn ($val) => str_contains((string) $val, ',') ? explode(',', (string) $val) : [(string) $val])
            ->map(fn ($val) => trim($val))
            ->filter(fn ($val) => in_array($val, $allowedAvailability, true))
            ->unique()
            ->values()
            ->all();

        $selectedAvailability = $explicitAvailability;
        if ($selectedAvailability === []) {
            if ($request->boolean('in_stock_only')) {
                $selectedAvailability[] = 'in_stock';
            } elseif ($request->boolean('in_stock')) {
                $selectedAvailability[] = 'in_stock';
                // Legacy ?in_stock=1 (without explicit availability[]) keeps orderable backorder compatibility
                $selectedAvailability[] = 'backorder';
            }
            if ($request->boolean('backorder') || $request->boolean('available_to_order')) {
                $selectedAvailability[] = 'backorder';
            }
            if ($request->boolean('out_of_stock')) {
                $selectedAvailability[] = 'out_of_stock';
            }
            $selectedAvailability = array_values(array_unique($selectedAvailability));
        }

        $inStock = in_array('in_stock', $selectedAvailability, true);
        $backorderOnly = in_array('backorder', $selectedAvailability, true);
        $outOfStock = in_array('out_of_stock', $selectedAvailability, true);

        $applyAvailabilityBuckets = function ($targetQuery, array $buckets): void {
            if ($buckets === [] || count($buckets) === 3) {
                return;
            }
            $targetQuery->where(function ($availQuery) use ($buckets) {
                if (in_array('in_stock', $buckets, true)) {
                    $availQuery->orWhere(function ($q) {
                        $q->where('stock_quantity', '>', 0)
                            ->orWhere('sourced_stock_quantity', '>', 0);
                    });
                }
                if (in_array('backorder', $buckets, true)) {
                    $availQuery->orWhere(function ($q) {
                        $q->where('stock_quantity', '<=', 0)
                            ->where('sourced_stock_quantity', '<=', 0)
                            ->where('allow_backorder', true);
                    });
                }
                if (in_array('out_of_stock', $buckets, true)) {
                    $availQuery->orWhere(function ($q) {
                        $q->where('stock_quantity', '<=', 0)
                            ->where('sourced_stock_quantity', '<=', 0)
                            ->where('allow_backorder', false);
                    });
                }
            });
        };

        if ($selectedAvailability !== []) {
            $applyAvailabilityBuckets($query, $selectedAvailability);
        } elseif ($hideOutOfStockByDefault) {
            $applyAvailabilityBuckets($query, ['in_stock', 'backorder']);
        }

        if ($request->boolean('featured')) {
            $query->where('is_featured', true);
        }
        if ($request->boolean('new')) {
            $query->where('is_new_arrival', true);
        }
        if ($request->boolean('best')) {
            $query->where('is_best_seller', true);
        }
        if ($request->boolean('free_shipping')) {
            $applyFreeShipping($query);
        }

        $selectedBrands = collect(array_merge(
            $request->filled('brand') ? [trim((string) $request->input('brand'))] : [],
            collect((array) $request->input('brands', []))
                ->flatMap(fn ($b) => str_contains((string) $b, ',') ? explode(',', (string) $b) : [(string) $b])
                ->all()
        ))
            ->map(fn ($b) => trim((string) $b))
            ->filter()
            ->unique()
            ->take(20)
            ->values()
            ->all();

        if ($selectedBrands !== []) {
            $query->whereIn('brand', $selectedBrands);
        }

        if ($request->filled('min_rating')) {
            // Round average so 4.5–5.0 counts as 5★ (& Up), 3.5–4.4 as 4★, etc.
            $minStars = max(1, min(5, (int) $request->input('min_rating')));
            $query->whereRaw('ROUND(rating) >= (? + 0)', [$minStars]);
        }

        $selectedVariants = collect((array) $request->input('variants', []))
            ->take(5)
            ->map(fn ($values) => collect((array) $values)
                ->map(fn ($value) => trim((string) $value))
                ->filter()
                ->unique()
                ->take(20)
                ->values()
                ->all())
            ->filter(fn ($values, $type) => trim((string) $type) !== '' && count($values) > 0)
            ->all();

        $restrictVariantStock = $inStock && ! $outOfStock && ! $backorderOnly;
        foreach ($selectedVariants as $type => $values) {
            $lowerType = mb_strtolower(trim((string) $type));
            $lowerValues = array_values(array_unique(array_map(fn ($v) => mb_strtolower(trim((string) $v)), $values)));
            $placeholders = implode(', ', array_fill(0, count($lowerValues), '?'));
            $query->whereHas('variants', function ($variantQuery) use ($lowerType, $placeholders, $lowerValues, $restrictVariantStock) {
                $variantQuery->whereRaw('LOWER(TRIM(type)) = ?', [$lowerType])
                    ->whereRaw("LOWER(TRIM(value)) IN ({$placeholders})", $lowerValues)
                    ->when($restrictVariantStock, function ($vq) {
                        $vq->where(function ($stockCheck) {
                            $stockCheck->where('stock', '>', 0)
                                ->orWhereRaw('(SELECT COALESCE(MAX(pv2.stock), 0) FROM product_variants pv2 WHERE pv2.product_id = product_variants.product_id) = 0');
                        });
                    });
            });
        }

        if ($request->filled('discount_min')) {
            $discountMin = max(1, min(99, (int) $request->input('discount_min')));
            $query->whereNotNull('sale_price')
                ->where('sale_price', '>', 0)
                ->where('regular_price', '>', 0)
                ->whereColumn('sale_price', '<', 'regular_price')
                ->whereRaw('(((regular_price - sale_price) * 100.0) / regular_price) >= (? + 0)', [$discountMin]);
        }

        $requestedSort = match ((string) $request->input('sort', '')) {
            'price_asc' => 'price_low',
            'price_desc' => 'price_high',
            'discount_desc' => 'discount',
            default => (string) $request->input('sort', ''),
        };
        $sort = $requestedSort !== '' ? $requestedSort : ($term !== '' ? 'relevance' : 'popular');
        if (! in_array($sort, ['relevance', 'popular', 'newest', 'price_low', 'price_high', 'rating', 'most_reviewed', 'name', 'discount'], true)) {
            $sort = $term !== '' ? 'relevance' : 'popular';
        }
        if (! ($outOfStock && ! $inStock && ! $backorderOnly) && ! in_array($sort, ['price_low', 'price_high', 'name'], true)) {
            $query->orderByRaw(
                'CASE WHEN stock_quantity > 0 OR sourced_stock_quantity > 0 THEN 0 WHEN allow_backorder = 1 THEN 1 ELSE 2 END ASC'
            );
        }
        if ($isFlashPage && $requestedSort === '') {
            $query->orderBy('flash_sale_position')->orderBy('id');
        } elseif ($sort === 'relevance' && $term !== '') {
            $this->applyRelevanceOrder($query, $term);
        } else {
            match ($sort) {
                'price_low' => $query->orderByRaw('COALESCE(NULLIF(sale_price, 0), regular_price) asc')->orderByDesc('id'),
                'price_high' => $query->orderByRaw('COALESCE(NULLIF(sale_price, 0), regular_price) desc')->orderByDesc('id'),
                'discount' => $query->orderByRaw('CASE WHEN sale_price IS NOT NULL AND regular_price > 0 AND sale_price < regular_price THEN ((regular_price - sale_price) / regular_price) ELSE 0 END DESC')->orderByDesc('is_flash_sale')->orderByDesc('id'),
                'rating' => $query->orderByDesc('rating')->orderByDesc('reviews_count')->orderByDesc('id'),
                'most_reviewed' => $query->orderByDesc('reviews_count')->orderByDesc('rating')->orderByDesc('id'),
                'name' => $query->orderBy('name')->orderByDesc('id'),
                'newest' => $query->orderByDesc('created_at')->orderByDesc('id'),
                default => $query->orderByDesc('is_best_seller')
                    ->orderByDesc('is_featured')
                    ->orderByDesc('reviews_count')
                    ->orderByDesc('rating')
                    ->orderByDesc('id'),
            };
        }

        $template = TemplateConfig::resolveActiveTemplate($request);
        $productsPerPageKey = $template === 'template-1'
            ? 'template_1_products_per_page'
            : 'template_2_products_per_page';
        $defaultPerPage = max(1, min(48, (int) setting($productsPerPageKey, '12')));
        $requestedPerPage = (int) $request->input('per_page', 0);
        $productsPerPage = in_array($requestedPerPage, [12, 24, 36, 48], true)
            ? $requestedPerPage
            : $defaultPerPage;

        $requestedPage = max(1, min(500, (int) $request->input('page', 1)));
        $products = $query->paginate($productsPerPage, ['*'], 'page', $requestedPage)->withQueryString();
        abort_if($products->currentPage() > $products->lastPage(), 404);
        $products->getCollection()->each(static function (Product $product): void {
            $supplierProduct = $product->supplierLinks->first()?->supplierProduct;
            $product->sku = $product->sku
                ?: $supplierProduct?->product_code
                ?: $supplierProduct?->supplier_product_id;
            $product->unsetRelation('supplierLinks');
        });
        app(\App\Services\StorefrontImageService::class)->attachProductImageUrls($products->getCollection(), [320, 640], true);

        $isPlainShop = ! $category && ! $term;
        $shopDescription = 'Shop fashion, gadgets, electronics, home essentials and daily-use products at '.site_name().', with reliable delivery across Bangladesh.';
        $categorySeo = $category ? app(CategorySeoService::class)->metadata($category) : null;

        // Resolve sidebar data only when requested. Inertia's Load More
        // requests only products, so it should not rebuild every filter.
        $stats = null;
        $catalogueStats = static function () use (&$stats) {
            return $stats ??= Product::published()
                ->selectRaw('COUNT(*) as total, MAX(COALESCE(NULLIF(sale_price, 0), regular_price)) as max_price')
                ->first();
        };

        $scopeBase = function ($productQuery) use ($categoryIds, $term, $matchedSearchIds, $isFlashPage, $flashSaleActive, $request, $hideOutOfStockByDefault, $selectedAvailability, $applyAvailabilityBuckets): void {
            $productQuery->published()
                ->when($categoryIds, fn ($q) => $q->whereIn('category_id', $categoryIds))
                ->when($matchedSearchIds !== null, function ($q) use ($matchedSearchIds) {
                    if ($matchedSearchIds === []) {
                        $q->whereRaw('1 = 0');
                    } else {
                        $q->whereIn('products.id', $matchedSearchIds);
                    }
                })
                ->when($matchedSearchIds === null && $term !== '', fn ($q) => $this->applySearchFilter($q, $term))
                ->when($isFlashPage, fn ($q) => $flashSaleActive ? $q->where('is_flash_sale', true) : $q->whereRaw('1 = 0'))
                ->when($request->boolean('featured'), fn ($q) => $q->where('is_featured', true))
                ->when($request->boolean('new'), fn ($q) => $q->where('is_new_arrival', true))
                ->when($request->boolean('best'), fn ($q) => $q->where('is_best_seller', true))
                ->when($hideOutOfStockByDefault && ! in_array('out_of_stock', $selectedAvailability, true), fn ($q) => $applyAvailabilityBuckets($q, ['in_stock', 'backorder']));
        };

        $pagesCache = app(StorefrontPageCache::class);
        $cacheVer = $pagesCache->version();
        $facetKeyBase = sha1(json_encode([
            'v' => $cacheVer,
            'cat' => $category?->id,
            'cats' => array_column($selectedCategories, 'id'),
            'q' => $term,
            'min' => $minPrice,
            'max' => $maxPrice,
            'avail' => $selectedAvailability,
            'brands' => $selectedBrands,
            'variants' => $selectedVariants,
            'on_sale' => $request->boolean('on_sale'),
            'free_ship' => $request->boolean('free_shipping'),
            'flash' => $isFlashPage && $flashSaleActive,
            'featured' => $request->boolean('featured'),
            'new' => $request->boolean('new'),
            'best' => $request->boolean('best'),
            'hide_oos' => $hideOutOfStockByDefault,
            'free_min' => $freeShippingMin,
        ]));

        $isCollectionOrSearchScoped = $isFlashPage
            || $request->boolean('featured')
            || $request->boolean('new')
            || $request->boolean('best')
            || $request->boolean('on_sale')
            || $request->boolean('free_shipping')
            || $term !== '';

        $scopedCategoryData = null;
        $resolveScopedCategoryData = function () use (
            &$scopedCategoryData,
            $isCollectionOrSearchScoped,
            $term,
            $matchedSearchIds,
            $isFlashPage,
            $flashSaleActive,
            $request,
            $applyOnSale,
            $applyFreeShipping,
            $hideOutOfStockByDefault,
            $selectedAvailability,
            $applyAvailabilityBuckets,
            $pagesCache,
            $cacheVer
        ): array {
            if ($scopedCategoryData !== null) {
                return $scopedCategoryData;
            }
            if (! $isCollectionOrSearchScoped) {
                return $scopedCategoryData = ['counts' => null, 'total' => null];
            }

            $scopeKey = sha1(json_encode([
                'v' => $cacheVer,
                'q' => $term,
                'flash' => $isFlashPage && $flashSaleActive,
                'featured' => $request->boolean('featured'),
                'new' => $request->boolean('new'),
                'best' => $request->boolean('best'),
                'on_sale' => $request->boolean('on_sale'),
                'free_ship' => $request->boolean('free_shipping'),
                'avail' => $selectedAvailability,
                'hide_oos' => $hideOutOfStockByDefault,
            ]));

            $compute = function () use (
                $term,
                $matchedSearchIds,
                $isFlashPage,
                $flashSaleActive,
                $request,
                $applyOnSale,
                $applyFreeShipping,
                $hideOutOfStockByDefault,
                $selectedAvailability,
                $applyAvailabilityBuckets
            ): array {
                $directRows = Product::published()
                    ->when($matchedSearchIds !== null, function ($q) use ($matchedSearchIds) {
                        if ($matchedSearchIds === []) {
                            $q->whereRaw('1 = 0');
                        } else {
                            $q->whereIn('products.id', $matchedSearchIds);
                        }
                    })
                    ->when($matchedSearchIds === null && $term !== '', fn ($q) => $this->applySearchFilter($q, $term))
                    ->when($isFlashPage, fn ($q) => $flashSaleActive ? $q->where('is_flash_sale', true) : $q->whereRaw('1 = 0'))
                    ->when($request->boolean('featured'), fn ($q) => $q->where('is_featured', true))
                    ->when($request->boolean('new'), fn ($q) => $q->where('is_new_arrival', true))
                    ->when($request->boolean('best'), fn ($q) => $q->where('is_best_seller', true))
                    ->when($request->boolean('on_sale'), fn ($q) => $q->where($applyOnSale))
                    ->when($request->boolean('free_shipping'), $applyFreeShipping)
                    ->when(
                        $selectedAvailability !== [],
                        fn ($q) => $applyAvailabilityBuckets($q, $selectedAvailability),
                        fn ($q) => $hideOutOfStockByDefault ? $applyAvailabilityBuckets($q, ['in_stock', 'backorder']) : $q
                    )
                    ->selectRaw('category_id, COUNT(*) as products_count')
                    ->groupBy('category_id')
                    ->toBase()
                    ->get();

                $directMap = [];
                $total = 0;
                foreach ($directRows as $row) {
                    $count = (int) $row->products_count;
                    if ($row->category_id !== null) {
                        $directMap[(int) $row->category_id] = $count;
                    }
                    $total += $count;
                }

                $rolledUp = [];
                $rollup = static function (array $nodes) use (&$rollup, &$rolledUp, $directMap): int {
                    $branchSum = 0;
                    foreach ($nodes as $node) {
                        $id = (int) $node['id'];
                        $selfDirect = $directMap[$id] ?? 0;
                        $childSum = ! empty($node['children']) ? $rollup($node['children']) : 0;
                        $nodeTotal = $selfDirect + $childSum;
                        $rolledUp[$id] = $nodeTotal;
                        $branchSum += $nodeTotal;
                    }

                    return $branchSum;
                };
                $rollup(Category::storefrontFilterTree());

                return ['counts' => $rolledUp, 'total' => $total];
            };

            try {
                return $scopedCategoryData = $pagesCache->store()->remember("shop-scoped-cats:{$scopeKey}", 300, $compute);
            } catch (\Throwable) {
                return $scopedCategoryData = $compute();
            }
        };

        $facetSummary = null;
        $resolveFacetSummary = function () use (&$facetSummary, $pagesCache, $facetKeyBase, $scopeBase, $applyPriceBounds, $selectedBrands, $selectedVariants, $flashSaleActive, $freeShippingMin) {
            if ($facetSummary !== null) {
                return $facetSummary;
            }

            $compute = function () use ($scopeBase, $applyPriceBounds, $selectedBrands, $selectedVariants, $flashSaleActive, $freeShippingMin) {
                $onSaleSql = $flashSaleActive
                    ? '(is_flash_sale = 1 OR (sale_price IS NOT NULL AND sale_price > 0 AND sale_price < regular_price))'
                    : '(sale_price IS NOT NULL AND sale_price > 0 AND sale_price < regular_price)';
                $freeShipSql = $freeShippingMin > 0
                    ? '(is_free_shipping = 1 OR COALESCE(NULLIF(sale_price, 0), regular_price) >= '.number_format($freeShippingMin, 2, '.', '').')'
                    : 'is_free_shipping = 1';

                $priceStats = Product::query()
                    ->tap($scopeBase)
                    ->selectRaw('MIN(COALESCE(NULLIF(sale_price, 0), regular_price)) as min_price, MAX(COALESCE(NULLIF(sale_price, 0), regular_price)) as max_price')
                    ->first();

                $counts = Product::query()
                    ->tap($scopeBase)
                    ->tap($applyPriceBounds)
                    ->when($selectedBrands !== [], fn ($q) => $q->whereIn('brand', $selectedBrands))
                    ->when($selectedVariants !== [], function ($q) use ($selectedVariants) {
                        foreach ($selectedVariants as $type => $values) {
                            $lowerType = mb_strtolower(trim((string) $type));
                            $lowerValues = array_values(array_unique(array_map(fn ($v) => mb_strtolower(trim((string) $v)), $values)));
                            $placeholders = implode(', ', array_fill(0, count($lowerValues), '?'));
                            $q->whereHas('variants', fn ($vq) => $vq->whereRaw('LOWER(TRIM(type)) = ?', [$lowerType])->whereRaw("LOWER(TRIM(value)) IN ({$placeholders})", $lowerValues));
                        }
                    })
                    ->selectRaw("
                        SUM(CASE WHEN stock_quantity > 0 OR sourced_stock_quantity > 0 THEN 1 ELSE 0 END) as in_stock_count,
                        SUM(CASE WHEN stock_quantity <= 0 AND sourced_stock_quantity <= 0 AND allow_backorder = 1 THEN 1 ELSE 0 END) as backorder_count,
                        SUM(CASE WHEN stock_quantity <= 0 AND sourced_stock_quantity <= 0 AND allow_backorder = 0 THEN 1 ELSE 0 END) as out_of_stock_count,
                        SUM(CASE WHEN {$onSaleSql} THEN 1 ELSE 0 END) as on_sale_count,
                        SUM(CASE WHEN {$freeShipSql} THEN 1 ELSE 0 END) as free_shipping_count,
                        SUM(CASE WHEN ROUND(rating) >= 5 THEN 1 ELSE 0 END) as rating_5_count,
                        SUM(CASE WHEN ROUND(rating) >= 4 THEN 1 ELSE 0 END) as rating_4_count,
                        SUM(CASE WHEN ROUND(rating) >= 3 THEN 1 ELSE 0 END) as rating_3_count,
                        SUM(CASE WHEN ROUND(rating) >= 2 THEN 1 ELSE 0 END) as rating_2_count,
                        SUM(CASE WHEN ROUND(rating) >= 1 THEN 1 ELSE 0 END) as rating_1_count
                    ")
                    ->first();

                return [
                    'scope_min_price' => $priceStats?->min_price !== null ? (int) floor((float) $priceStats->min_price) : 0,
                    'scope_max_price' => $priceStats?->max_price !== null ? (int) ceil((float) $priceStats->max_price) : 0,
                    'availability' => [
                        'in_stock' => (int) ($counts?->in_stock_count ?? 0),
                        'backorder' => (int) ($counts?->backorder_count ?? 0),
                        'out_of_stock' => (int) ($counts?->out_of_stock_count ?? 0),
                        'on_sale' => (int) ($counts?->on_sale_count ?? 0),
                        'free_shipping' => (int) ($counts?->free_shipping_count ?? 0),
                    ],
                    'ratings' => [
                        5 => (int) ($counts?->rating_5_count ?? 0),
                        4 => (int) ($counts?->rating_4_count ?? 0),
                        3 => (int) ($counts?->rating_3_count ?? 0),
                        2 => (int) ($counts?->rating_2_count ?? 0),
                        1 => (int) ($counts?->rating_1_count ?? 0),
                    ],
                ];
            };

            try {
                return $facetSummary = $pagesCache->store()->remember("shop-facets:sum:{$facetKeyBase}", 300, $compute);
            } catch (\Throwable) {
                return $facetSummary = $compute();
            }
        };

        $brandRows = null;
        $resolveBrandRows = function () use (&$brandRows, $pagesCache, $facetKeyBase, $scopeBase, $applyPriceBounds, $request, $applyOnSale, $applyFreeShipping, $selectedAvailability, $applyAvailabilityBuckets) {
            if ($brandRows !== null) {
                return $brandRows;
            }

            $compute = fn (): array => Product::query()
                ->tap($scopeBase)
                ->tap($applyPriceBounds)
                ->when($request->boolean('on_sale'), $applyOnSale)
                ->when($request->boolean('free_shipping'), $applyFreeShipping)
                ->when($selectedAvailability !== [], fn ($q) => $applyAvailabilityBuckets($q, $selectedAvailability))
                ->whereNotNull('brand')
                ->where('brand', '!=', '')
                ->selectRaw('brand as name, COUNT(*) as products_count')
                ->groupBy('brand')
                ->orderBy('brand')
                ->toBase()
                ->get()
                ->map(fn ($row) => [
                    'name' => (string) $row->name,
                    'products_count' => (int) $row->products_count,
                ])
                ->values()
                ->all();

            try {
                return $brandRows = $pagesCache->store()->remember("shop-facets:brands:{$facetKeyBase}", 300, $compute);
            } catch (\Throwable) {
                return $brandRows = $compute();
            }
        };

        $brands = fn () => collect($resolveBrandRows())->pluck('name')->values()->all();
        $brandCounts = fn () => $resolveBrandRows();

        $variantFilters = function () use ($pagesCache, $facetKeyBase, $scopeBase, $applyPriceBounds, $request, $applyOnSale, $applyFreeShipping, $selectedAvailability, $applyAvailabilityBuckets, $selectedBrands) {
            $compute = fn (): array => ProductVariant::query()
                ->selectRaw('LOWER(TRIM(type)) as type_key, MAX(TRIM(type)) as type, LOWER(TRIM(value)) as value_key, MAX(TRIM(value)) as value, COUNT(DISTINCT product_id) as products_count')
                ->whereHas('product', function ($pq) use ($scopeBase, $applyPriceBounds, $request, $applyOnSale, $applyFreeShipping, $selectedAvailability, $applyAvailabilityBuckets, $selectedBrands) {
                    $pq->tap($scopeBase)
                        ->tap($applyPriceBounds)
                        ->when($request->boolean('on_sale'), $applyOnSale)
                        ->when($request->boolean('free_shipping'), $applyFreeShipping)
                        ->when($selectedAvailability !== [], fn ($q) => $applyAvailabilityBuckets($q, $selectedAvailability))
                        ->when($selectedBrands !== [], fn ($q) => $q->whereIn('brand', $selectedBrands));
                })
                ->whereNotNull('type')
                ->where('type', '!=', '')
                ->whereNotNull('value')
                ->where('value', '!=', '')
                ->groupByRaw('LOWER(TRIM(type)), LOWER(TRIM(value))')
                ->orderByRaw('LOWER(TRIM(type))')
                ->orderByRaw('LOWER(TRIM(value))')
                ->toBase()
                ->get()
                ->groupBy('type_key')
                ->map(function ($values) {
                    $rawType = (string) $values->first()->type;
                    $displayType = $rawType === mb_strtolower($rawType)
                        ? mb_convert_case($rawType, MB_CASE_TITLE)
                        : $rawType;

                    return [
                        'type' => $displayType,
                        'options' => $values->map(function ($row) {
                            $val = (string) $row->value;
                            // Tidy all-lowercase color/material labels while preserving uppercase sizes/acronyms (XL, M, USB)
                            $display = $val === mb_strtolower($val) && ! preg_match('/^\d/', $val)
                                ? mb_convert_case($val, MB_CASE_TITLE)
                                : $val;

                            return [
                                'value' => $display,
                                'products_count' => (int) $row->products_count,
                            ];
                        })->values()->all(),
                    ];
                })
                ->values()
                ->all();

            try {
                return $pagesCache->store()->remember("shop-facets:variants:{$facetKeyBase}", 300, $compute);
            } catch (\Throwable) {
                return $compute();
            }
        };

        return Inertia::render('Storefront/Shop', [
            'structuredData' => fn () => $category ? app(StorefrontSeoService::class)->breadcrumbs($categoryPath) : null,
            'products' => $products,
            'activeCategory' => $category,
            'selectedCategories' => $selectedCategories,
            'categoryPath' => array_map(fn ($item) => collect($item)->only(['id', 'name', 'slug'])->all(), $categoryPath),
            'browseCategories' => fn () => $category ? $category->children()->where('is_active', true)->where('show_in_menu', true)->get(['id', 'name', 'slug']) : [],
            'filterCategories' => fn () => Category::storefrontFilterTree(),
            'scopedCategoryCounts' => fn () => $resolveScopedCategoryData()['counts'],
            'scopedAllProductsCount' => fn () => $resolveScopedCategoryData()['total'],
            'allProductsCount' => fn () => (int) $catalogueStats()->total,
            'brands' => $brands,
            'brandCounts' => $brandCounts,
            'selectedBrands' => $selectedBrands,
            'selectedAvailability' => $selectedAvailability,
            'variantFilters' => $variantFilters,
            'availabilityCounts' => fn () => $resolveFacetSummary()['availability'],
            'ratingCounts' => fn () => $resolveFacetSummary()['ratings'],
            'scopePriceRange' => fn () => [
                'min' => $resolveFacetSummary()['scope_min_price'],
                'max' => $resolveFacetSummary()['scope_max_price'],
            ],
            'appliedMin' => $minPrice !== null ? (string) (0 + $minPrice) : '',
            'appliedMax' => $maxPrice !== null ? (string) (0 + $maxPrice) : '',
            'sort' => $sort,
            'minRating' => $request->input('min_rating'),
            'perPage' => $productsPerPage,
            'defaultPerPage' => $defaultPerPage,
            'freeShipping' => $request->boolean('free_shipping'),
            'q' => $term,
            'priceCeiling' => fn () => max(5000, (int) (ceil(max((int) $catalogueStats()->max_price, 5000) / 50) * 50)),
            'seo' => fn () => [
                'title' => $categorySeo['title'] ?? ($term ? "Search: {$term}" : 'Shop All Products | '.site_name()),
                'description' => $categorySeo['description'] ?? ($isPlainShop ? $shopDescription : null),
                'h1' => $isPlainShop ? 'Shop All Products' : null,
                'keywords' => $categorySeo['keywords'] ?? null,
                'robots' => $term || count(array_diff(array_keys($request->query()), ['page', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'])) > 0 ? 'noindex,follow' : 'index,follow',
                'canonical' => ($category && ! $request->route('category') ? route('shop.category', $category->slug) : $request->url()).($products->currentPage() > 1 ? '?page='.$products->currentPage() : ''),
                'image' => $category?->image ? $category->imageUrl() : seo_image_url(),
            ],
        ]);
    }

    /** Lightweight cached search autocomplete suggestions (public, never leaks cost fields). */
    public function suggestions(Request $request)
    {
        $term = $this->extractSearchTerm($request, 80);
        if (mb_strlen($term) < 2) {
            return response()->json(['products' => [], 'categories' => []])
                ->header('Cache-Control', 'public, max-age=60, s-maxage=60');
        }

        $limit = max(1, min(8, (int) $request->input('limit', 5)));
        $categorySlug = trim((string) $request->input('category', ''));
        $flashOnly = $request->boolean('flash');
        $strictCategory = $request->boolean('strict');
        $hideOutOfStockByDefault = setting('shop_hide_out_of_stock', '0') === '1';
        $pages = app(StorefrontPageCache::class);
        $cacheVersion = (int) $pages->store()->get(StorefrontPageCache::VERSION_KEY, 1);
        $cacheKey = 'storefront:search:v'.$cacheVersion.':'.sha1(mb_strtolower($term).'|'.$categorySlug.'|'.($flashOnly ? '1' : '0').'|'.($strictCategory ? '1' : '0').'|'.($hideOutOfStockByDefault ? '1' : '0').'|'.$limit);

        $payload = $pages->store()->remember($cacheKey, 120, function () use ($term, $categorySlug, $flashOnly, $limit, $strictCategory, $hideOutOfStockByDefault): array {
            $images = app(StorefrontImageService::class);
            $categoryTokens = $this->tokenizeSearchTerm(mb_strtolower($term));

            $categoryFilterIds = null;
            if ($categorySlug !== '') {
                $cat = Category::where('slug', $categorySlug)->where('is_active', true)->first();
                if ($cat) {
                    $categoryFilterIds = $cat->selfAndDescendantIds(true);
                }
            }

            $categories = Category::query()
                ->with('parent:id,name')
                ->where('is_active', true)
                ->where(function ($outer) use ($categoryTokens) {
                    foreach ($categoryTokens as $tok) {
                        $variants = $this->expandTokenVariants($tok);
                        $outer->where(function ($q) use ($variants) {
                            foreach ($variants as $variant) {
                                $like = '%'.$this->escapeLike($variant).'%';
                                $q->orWhereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereHas('parent', fn ($pq) => $pq->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]));
                            }
                        });
                    }
                })
                ->orderBy('menu_order')
                ->orderBy('name')
                ->limit(10)
                ->get(['id', 'name', 'slug', 'parent_id', 'menu_order'])
                ->sortBy(fn (Category $category) => [
                    $categoryFilterIds && in_array((int) $category->id, $categoryFilterIds, true) ? 0 : 1,
                    (int) ($category->menu_order ?? 0),
                    mb_strtolower($category->name),
                ])
                ->take(5)
                ->map(fn (Category $category) => [
                    'id' => $category->id,
                    'name' => $category->name,
                    'parent_name' => $category->parent?->name,
                    'display_name' => $category->parent?->name
                        ? $category->parent->name.' › '.$category->name
                        : $category->name,
                    'slug' => $category->slug,
                    'url' => '/category/'.$category->slug,
                ])
                ->values()
                ->all();

            $buildProductQuery = function (?array $restrictCategoryIds, array $excludeIds = []) use ($flashOnly, $term, $hideOutOfStockByDefault) {
                $q = Product::published()
                    ->select(['id', 'category_id', 'name', 'slug', 'sku', 'brand', 'regular_price', 'sale_price', 'stock_quantity', 'sourced_stock_quantity', 'allow_backorder'])
                    ->with([
                        'images:id,product_id,path,is_primary,position',
                        'supplierLinks:id,product_id,supplier_product_row_id',
                        'supplierLinks.supplierProduct:id,product_code,supplier_product_id',
                    ]);

                if ($restrictCategoryIds) {
                    $q->whereIn('category_id', $restrictCategoryIds);
                }
                if ($excludeIds !== []) {
                    $q->whereNotIn('id', $excludeIds);
                }
                if ($flashOnly) {
                    if ($this->flashSaleTimerActive()) {
                        $q->where('is_flash_sale', true);
                    } else {
                        $q->whereRaw('1 = 0');
                    }
                }
                if ($hideOutOfStockByDefault) {
                    $q->where(function ($stockQuery) {
                        $stockQuery->where('stock_quantity', '>', 0)
                            ->orWhere('sourced_stock_quantity', '>', 0)
                            ->orWhere('allow_backorder', true);
                    });
                }

                $this->applySearchFilter($q, $term);
                $q->orderByRaw('CASE WHEN stock_quantity > 0 OR sourced_stock_quantity > 0 THEN 0 WHEN allow_backorder = 1 THEN 1 ELSE 2 END ASC');
                $this->applyRelevanceOrder($q, $term);

                return $q;
            };

            $mapSuggestionProduct = function (Product $product, bool $inCategory) use ($images): array {
                $primary = $product->primaryImage();
                $supplierProduct = $product->supplierLinks->first()?->supplierProduct;
                $sku = $product->sku ?: ($supplierProduct?->product_code ?: $supplierProduct?->supplier_product_id);

                return [
                    'id' => $product->id,
                    'name' => $product->name,
                    'sku' => $sku ?: null,
                    'url' => '/product/'.$product->url_key,
                    'price' => (float) ($product->sale_price ?: $product->regular_price),
                    'regular_price' => (float) $product->regular_price,
                    'image' => $primary ? $images->resolvedUrl('product', (int) $primary->id, $primary->path, 320, $product->name) : image_url(null, $product->name),
                    'in_category' => $inCategory,
                    'in_stock' => $product->availableStockQuantity() > 0,
                ];
            };

            $collected = $buildProductQuery($categoryFilterIds)
                ->limit($limit)
                ->get()
                ->map(fn (Product $product) => $mapSuggestionProduct($product, true))
                ->values();

            // When browsing a specific category/PDP, backfill remaining suggestion slots from the
            // broader catalog so typing a global term (e.g. "watch" inside Winter) stays helpful.
            if ($categoryFilterIds && $collected->count() < $limit && ! $strictCategory) {
                $existingIds = $collected->pluck('id')->all();
                $globalMatches = $buildProductQuery(null, $existingIds)
                    ->limit($limit - $collected->count())
                    ->get()
                    ->map(fn (Product $product) => $mapSuggestionProduct($product, false));
                $collected = $collected->concat($globalMatches)->values();
            }

            $products = $collected->all();

            return [
                'products' => $products,
                'categories' => $categories,
            ];
        });

        return response()->json($payload)
            ->header('Cache-Control', 'public, max-age=60, s-maxage=60');
    }

    private function extractSearchTerm(Request $request, int $maxLength): string
    {
        $q = trim((string) $request->input('q', ''));
        $raw = $q !== '' ? $q : trim((string) $request->input('search', ''));

        return $raw !== '' ? mb_substr($raw, 0, $maxLength) : '';
    }

    /** @return array<string, list<string>> */
    private static function synonymLookup(): array
    {
        static $lookup = null;
        if ($lookup !== null) {
            return $lookup;
        }

        $lookup = [];
        foreach (self::SYNONYM_GROUPS as $group) {
            $normalizedGroup = array_values(array_unique(array_map('mb_strtolower', $group)));
            foreach ($normalizedGroup as $term) {
                $lookup[$term] = array_values(array_unique(array_merge($lookup[$term] ?? [], $normalizedGroup)));
            }
        }

        return $lookup;
    }

    /** @return list<string> */
    private static function compoundPhrases(): array
    {
        static $phrases = null;
        if ($phrases !== null) {
            return $phrases;
        }

        $list = [];
        foreach (self::SYNONYM_GROUPS as $group) {
            foreach ($group as $item) {
                if (str_contains($item, ' ')) {
                    $list[] = mb_strtolower($item);
                }
            }
        }
        $list = array_values(array_unique($list));
        usort($list, fn (string $a, string $b) => mb_strlen($b) <=> mb_strlen($a));

        return $phrases = $list;
    }

    /** @return list<string> */
    private function tokenizeSearchTerm(string $lowerTerm): array
    {
        $normalized = trim((string) preg_replace('/\s+/u', ' ', mb_strtolower($lowerTerm)));
        if ($normalized === '') {
            return [];
        }

        $tokens = [];
        foreach (self::compoundPhrases() as $phrase) {
            $pattern = '/(?<!\p{L}|\p{N})'.preg_quote($phrase, '/').'(?!\p{L}|\p{N})/u';
            if (preg_match($pattern, $normalized) === 1) {
                $tokens[] = $phrase;
                $normalized = trim((string) preg_replace($pattern, ' ', $normalized));
            }
        }

        foreach (preg_split('/\s+/u', $normalized) ?: [] as $part) {
            $part = trim($part);
            if ($part !== '') {
                $tokens[] = $part;
            }
        }

        return array_slice(array_values(array_unique($tokens)), 0, 6);
    }

    /** @return list<string> */
    private function expandTokenVariants(string $lowerToken): array
    {
        $lowerToken = mb_strtolower(trim($lowerToken));
        $lookup = self::synonymLookup();
        if (isset($lookup[$lowerToken])) {
            return $lookup[$lowerToken];
        }

        $compact = str_replace(['-', '_'], '', $lowerToken);
        if ($compact !== '' && $compact !== $lowerToken) {
            return $lookup[$compact] ?? [$lowerToken, $compact];
        }

        return [$lowerToken];
    }

    /** @return list<int>|null Null when uncached or above threshold so SQL executes inline */
    private function resolveMatchedSearchIds(string $term): ?array
    {
        $pages = app(StorefrontPageCache::class);
        $cacheKey = 'storefront:search-ids:v'.$pages->version().':'.sha1(mb_strtolower($term));

        try {
            $cached = $pages->store()->get($cacheKey);
            if (is_array($cached)) {
                return $cached;
            }
        } catch (\Throwable) {
        }

        $idQuery = Product::published();
        $this->applySearchFilter($idQuery, $term);
        $ids = $idQuery->limit(5001)->pluck('id')->map(fn ($id) => (int) $id)->all();
        if (count($ids) > 5000) {
            return null;
        }

        try {
            $pages->store()->put($cacheKey, $ids, 120);
        } catch (\Throwable) {
        }

        return $ids;
    }

    private function applySearchFilter($query, string $term): void
    {
        $trimmed = trim($term);
        if (preg_match('/^#(\d+)$/', $trimmed, $idMatch)) {
            $query->where('products.id', (int) $idMatch[1]);

            return;
        }
        if (preg_match('~(?:https?://[^/\s]+)?/product/([^/?#\s]+)~i', $trimmed, $urlMatch)) {
            $candidate = mb_strtolower(urldecode($urlMatch[1]));
            $query->where(function ($urlQuery) use ($candidate) {
                $escaped = '%'.$this->escapeLike($candidate).'%';
                $urlQuery->whereRaw("LOWER(slug) = ?", [$candidate])
                    ->orWhereRaw("LOWER(CONCAT(slug, '-', COALESCE(sku, ''))) = ?", [$candidate])
                    ->orWhereRaw("LOWER(slug) LIKE ? ESCAPE '!'", [$escaped])
                    ->orWhereExists(fn ($alias) => $alias->selectRaw('1')->from('product_slug_aliases')
                        ->whereColumn('product_slug_aliases.product_id', 'products.id')
                        ->whereRaw('LOWER(product_slug_aliases.slug) = ?', [$candidate]));
            });

            return;
        }

        $tokens = collect($this->tokenizeSearchTerm(mb_strtolower($trimmed)));

        $isMysqlFamily = in_array(DB::getDriverName(), ['mysql', 'mariadb'], true);
        $canUseFulltext = $isMysqlFamily
            && $tokens->isNotEmpty()
            && $tokens->every(fn (string $t) => preg_match('/^[a-zA-Z0-9]{4,}$/', $t) === 1);

        if ($canUseFulltext) {
            $booleanParts = $tokens->map(function (string $token): string {
                $forms = array_values(array_filter(
                    $this->expandTokenVariants(mb_strtolower($token)),
                    fn (string $v) => preg_match('/^[a-z0-9]{3,}$/', $v) === 1
                ));
                if (count($forms) > 1) {
                    return '+('.implode(' ', array_map(fn (string $v) => $v.'*', $forms)).')';
                }

                return '+'.mb_strtolower($token).'*';
            })->all();
            $booleanQuery = implode(' ', $booleanParts);

            // Combine indexed MySQL FULLTEXT across name/brand/short_description/sku with
            // relational category/variant/supplier/spec matching so hybrid terms (e.g. "panjabi black") match fast.
            $query->where(function ($outer) use ($booleanQuery, $tokens) {
                $outer->whereRaw('MATCH(name, brand, short_description, sku) AGAINST (? IN BOOLEAN MODE)', [$booleanQuery])
                    ->orWhere(function ($rel) use ($tokens) {
                        foreach ($tokens as $token) {
                            $variants = $this->expandTokenVariants(mb_strtolower($token));
                            $rel->where(fn ($tq) => $this->applyTokenClauses($tq, $variants));
                        }
                    });
            });

            return;
        }

        foreach ($tokens as $token) {
            $variants = $this->expandTokenVariants(mb_strtolower($token));
            $query->where(fn ($q) => $this->applyTokenClauses($q, $variants));
        }
    }

    /** @param list<string> $lowerTokenVariants */
    private function applyTokenClauses($q, array $lowerTokenVariants): void
    {
        foreach ($lowerTokenVariants as $variant) {
            $escaped = '%'.$this->escapeLike($variant).'%';
            $q->orWhereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereRaw("LOWER(COALESCE(brand, '')) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereRaw("LOWER(COALESCE(short_description, '')) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereRaw("LOWER(COALESCE(description, '')) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereRaw("LOWER(COALESCE(specifications, '')) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereRaw("LOWER(COALESCE(meta_keywords, '')) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereRaw("LOWER(COALESCE(slug, '')) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereRaw("LOWER(COALESCE(sku, '')) LIKE ? ESCAPE '!'", [$escaped])
                ->orWhereHas('category', fn ($categoryQuery) => $categoryQuery
                    ->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$escaped])
                    ->orWhereHas('parent', fn ($parentQuery) => $parentQuery
                        ->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$escaped])))
                ->orWhereHas('variants', fn ($variantQuery) => $variantQuery
                    ->whereRaw("LOWER(COALESCE(value, '')) LIKE ? ESCAPE '!'", [$escaped])
                    ->orWhereRaw("LOWER(COALESCE(type, '')) LIKE ? ESCAPE '!'", [$escaped]))
                ->orWhereHas('supplierLinks.supplierProduct', fn ($supplierProductQuery) => $supplierProductQuery
                    ->whereRaw("LOWER(COALESCE(supplier_product_id, '')) LIKE ? ESCAPE '!'", [$escaped])
                    ->orWhereRaw("LOWER(COALESCE(product_code, '')) LIKE ? ESCAPE '!'", [$escaped]));
        }
    }

    private function applyRelevanceOrder($query, string $term): void
    {
        $lowerTerm = mb_strtolower(trim($term));
        $escapedExact = $this->escapeLike($lowerTerm);

        $query->orderByRaw(
            "CASE
                WHEN LOWER(COALESCE(sku, '')) = ? THEN 0
                WHEN LOWER(name) = ? THEN 1
                WHEN LOWER(name) LIKE ? ESCAPE '!' THEN 2
                WHEN LOWER(name) LIKE ? ESCAPE '!' THEN 3
                WHEN LOWER(COALESCE(brand, '')) LIKE ? ESCAPE '!' THEN 4
                ELSE 5
            END ASC",
            [$lowerTerm, $lowerTerm, $escapedExact.'%', '%'.$escapedExact.'%', '%'.$escapedExact.'%']
        )
            ->orderByDesc('is_best_seller')
            ->orderByDesc('reviews_count')
            ->orderByDesc('id');
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $value);
    }

    private function flashSaleTimerActive(): bool
    {
        $endsAt = trim((string) setting('flash_sale_ends_at', ''));

        if ($endsAt === '') {
            return true;
        }

        try {
            return Carbon::parse($endsAt)->isFuture();
        } catch (Throwable) {
            return true;
        }
    }
}
