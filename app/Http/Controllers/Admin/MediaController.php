<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Banner;
use App\Models\Category;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use App\Models\Setting;
use App\Services\CategoryHierarchyService;
use App\Services\MediaLifecycleService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Inertia\Inertia;

class MediaController extends Controller
{
    private const SETTING_LABELS = [
        'logo' => 'Storefront Logo',
        'favicon' => 'Site Favicon',
        'seo_share_image' => 'SEO Default Share Image',
        'popup_image' => 'Visitor Popup Banner',
    ];

    public function index(Request $request)
    {
        $query = ProductImage::with([
            'product:id,category_id,supplier_id,source_type,name,slug,sku,is_published,stock_quantity,sourced_stock_quantity',
            'product.category:id,parent_id,name',
            'product.category.parent:id,name',
            'product.supplier:id,name',
            'product.supplierLinks:id,product_id,supplier_product_row_id',
            'product.supplierLinks.supplierProduct:id,supplier_id,product_code,supplier_product_id',
            'product.supplierLinks.supplierProduct.supplier:id,name',
        ])->orderByDesc('created_at')->orderByDesc('id');

        $filter = $request->input('filter', 'all');
        $sourceFilter = $request->input('source', 'all');
        $usageFilter = $request->input('usage', 'all');
        $category = $request->input('category');
        $productStatus = $request->input('status', $request->input('product_status', 'all'));
        $bannerUsageFilter = $request->input('banner_usage', 'all');
        $stockOperator = $request->input('stock_operator', 'any');
        $stockValue = $request->input('stock_value');
        $perPage = (int) $request->input('per_page', 24);

        $filter = in_array($filter, ['all', 'primary', 'broken', 'external'], true) ? $filter : 'all';
        $sourceFilter = in_array($sourceFilter, ['all', 'manual', 'dropshipping', 'mirrored', 'external', 'unattached'], true) ? $sourceFilter : 'all';
        $usageFilter = in_array($usageFilter, ['all', 'unassigned', 'product', 'variant', 'banner', 'category', 'shared'], true) ? $usageFilter : 'all';
        $category = is_numeric($category) ? (int) $category : null;
        $productStatus = match ($productStatus) {
            'active', 'published' => 'published',
            'inactive', 'unpublished' => 'unpublished',
            default => 'all',
        };
        $bannerUsageFilter = in_array($bannerUsageFilter, ['all', 'hero', 'hero_side', 'middle'], true)
            ? $bannerUsageFilter
            : 'all';
        $stockOperator = in_array($stockOperator, ['any', 'in_stock', 'out_of_stock', 'gt', 'gte', 'eq', 'lte', 'lt'], true)
            ? $stockOperator
            : 'any';
        $stockValue = is_numeric($stockValue) ? max(0, min(1000000, (int) $stockValue)) : null;
        $perPage = in_array($perPage, [24, 48, 100], true) ? $perPage : 24;

        if ($filter === 'primary') {
            $query->where('is_primary', true);
        } elseif ($filter === 'broken') {
            $query->broken();
        } elseif ($filter === 'external') {
            $query->external();
        }

        $this->applySourceFilter($query, $sourceFilter);
        $this->applyUsageFilter($query, $usageFilter);

        if ($productStatus === 'published') {
            $query->whereHas('product', fn ($productQuery) => $productQuery->where('is_published', true));
        } elseif ($productStatus === 'unpublished') {
            $query->whereHas('product', fn ($productQuery) => $productQuery->where('is_published', false));
        }

        if ($category) {
            $categoryIds = Category::find($category)?->selfAndDescendantIds() ?? [$category];
            $query->whereHas('product', fn ($productQuery) => $productQuery->whereIn('category_id', $categoryIds));
        }

        if ($bannerUsageFilter !== 'all') {
            $query->whereIn('path', Banner::query()
                ->select('image')
                ->where('placement', $bannerUsageFilter)
                ->whereNotNull('image'));
        }

        if ($stockOperator === 'in_stock') {
            $query->whereHas('product', fn ($productQuery) => $productQuery->where(function ($stockQuery) {
                $stockQuery->whereRaw('(COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) > 0')
                    ->orWhereHas('variants', fn ($variantQuery) => $variantQuery->where('stock', '>', 0));
            }));
        } elseif ($stockOperator === 'out_of_stock') {
            $query->whereHas('product', fn ($productQuery) => $productQuery
                ->whereRaw('(COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) <= 0')
                ->whereDoesntHave('variants', fn ($variantQuery) => $variantQuery->where('stock', '>', 0)));
        } elseif ($stockValue !== null && in_array($stockOperator, ['gt', 'gte', 'eq', 'lte', 'lt'], true)) {
            $operator = ['gt' => '>', 'gte' => '>=', 'eq' => '=', 'lte' => '<=', 'lt' => '<'][$stockOperator];
            $query->whereHas('product', fn ($productQuery) => $productQuery->whereRaw("(COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) {$operator} ?", [$stockValue]));
        }

        if ($request->filled('q')) {
            $this->applySearchFilter($query, (string) $request->input('q'));
        }

        $images = $query->paginate($perPage)->withQueryString();
        $references = $this->collectCrossModuleReferences($images->getCollection()->pluck('path')->all());
        $user = $request->user();

        return Inertia::render('Admin/Media/Index', [
            'images' => $images->through(fn (ProductImage $img) => $this->serializeMediaImage($img, $references)),
            'categories'      => Category::orderBy('name')->get(['id', 'name']),
            'categoryOptions' => app(CategoryHierarchyService::class)->options(),
            'summary'         => $this->buildSummary(),
            'q'               => $request->input('q'),
            'filter'          => $filter,
            'sourceFilter'    => $sourceFilter,
            'usageFilter'     => $usageFilter,
            'category'        => $category,
            'productStatus'   => $productStatus,
            'bannerUsageFilter' => $bannerUsageFilter,
            'stockOperator'   => $stockOperator,
            'stockValue'      => $stockValue,
            'perPage'         => $perPage,
            'total'           => ProductImage::count(),
            'canAdd'          => (bool) $user?->hasPermission('media.add'),
            'canDelete'       => (bool) $user?->hasPermission('media.delete'),
            'canExecute'      => (bool) $user?->hasPermission('media.execute'),
            'canViewProducts' => (bool) $user?->hasPermission('products.view'),
            'canViewBanners'  => (bool) $user?->hasPermission('banners.view'),
            'canViewCategories' => (bool) $user?->hasPermission('categories.view'),
            'canViewSettings' => (bool) $user?->hasPermission('settings.view'),
            'canViewDropshipping' => config('dropshipping.enabled', true) && (bool) $user?->hasPermission('imported_products.view'),
        ]);
    }

    public function store(Request $request)
    {
        $path = \App\Support\PublicUploader::storeFromRequest($request, 'image', 'media', 'jpg');
        if (! $path) {
            return back()->withErrors(['image' => 'Please select an image to upload.']);
        }

        $alt = pathinfo((string) ($request->file('image')?->getClientOriginalName() ?? $request->input('image_name', 'media')), PATHINFO_FILENAME);

        ProductImage::create([
            'path' => $path,
            'alt'  => $alt ?: 'Product image',
        ]);

        return back()->with('status', 'Image uploaded successfully.');
    }

    public function destroy(ProductImage $image)
    {
        $candidates = $this->pathCandidates($image->path);
        if ($candidates !== [] && Banner::whereIn('image', $candidates)->exists()) {
            return back()->withErrors(['image' => 'This media image is being used by a banner. Replace or delete the banner first.']);
        }

        $path = $image->path;
        $imageId = $image->id;
        DB::transaction(function () use ($image) {
            $image->delete();
        });
        app(MediaLifecycleService::class)->release($path, ['product_image_ids' => [$imageId]]);

        return back()->with('status', 'Image deleted.');
    }

    /** Atomically delete selected unassigned/non-banner media images. */
    public function bulkDestroy(Request $request)
    {
        $data = $request->validate([
            'ids'   => ['required', 'array', 'min:1', 'max:200'],
            'ids.*' => ['integer', 'distinct'],
        ]);

        $images = ProductImage::whereIn('id', $data['ids'])->get();
        if ($images->isEmpty()) {
            return back()->withErrors(['ids' => 'No matching media images found.']);
        }

        $allCandidates = $images->flatMap(fn (ProductImage $img) => $this->pathCandidates($img->path))->unique()->values()->all();
        $lockedBannerPaths = $allCandidates === []
            ? []
            : Banner::whereIn('image', $allCandidates)
                ->pluck('image')
                ->map(fn ($p) => $this->normalizePathKey((string) $p))
                ->flip()
                ->all();

        $deletedPaths = [];
        $deletedIds = [];
        $skippedBannerCount = 0;

        DB::transaction(function () use ($images, $lockedBannerPaths, &$deletedPaths, &$deletedIds, &$skippedBannerCount) {
            foreach ($images as $image) {
                $key = $this->normalizePathKey((string) $image->path);
                if ($key !== '' && isset($lockedBannerPaths[$key])) {
                    $skippedBannerCount++;
                    continue;
                }
                $deletedIds[] = $image->id;
                $deletedPaths[] = $image->path;
                $image->delete();
            }
        });

        if ($deletedIds === []) {
            return back()->withErrors([
                'ids' => 'Selected ' . Str::plural('image', $skippedBannerCount) . ' cannot be deleted while active in a banner.',
            ]);
        }

        app(MediaLifecycleService::class)->releaseMany($deletedPaths, ['product_image_ids' => $deletedIds]);

        $deletedCount = count($deletedIds);
        $message = $deletedCount . ' ' . Str::plural('image', $deletedCount) . ' deleted.';
        if ($skippedBannerCount > 0) {
            $message .= ' ' . $skippedBannerCount . ' banner-linked ' . Str::plural('image', $skippedBannerCount) . ' skipped.';
        }

        return back()->with('status', $message);
    }

    /** Convert one or more selected media images into ordered banner entries. */
    public function createBanners(Request $request)
    {
        $data = $request->validate([
            'image_ids'   => ['required', 'array', 'min:1', 'max:50'],
            'image_ids.*' => ['integer', 'distinct', 'exists:product_images,id'],
            'placement'   => ['required', 'in:' . implode(',', array_keys(Banner::PLACEMENTS))],
            'style'       => ['nullable', 'in:' . implode(',', array_keys(Banner::STYLES))],
            'text_position'  => ['nullable', 'in:top-left,top-center,top-right,center-left,center-center,center-right,bottom-left,bottom-center,bottom-right'],
            'image_position' => ['nullable', 'in:top-left,top-center,top-right,center-left,center-center,center-right,bottom-left,bottom-center,bottom-right'],
            'image_orientation' => ['nullable', 'in:landscape,portrait,square'],
        ]);

        $imagesById = ProductImage::with('product:id,name')
            ->whereIn('id', $data['image_ids'])
            ->get()
            ->keyBy('id');

        // Supplier imports can create separate records for the same product.
        // Keep a single banner destination for each normalized product name.
        $selectedProductNames = [];
        $duplicateProductCount = 0;
        $images = collect($data['image_ids'])
            ->map(fn (int $id) => $imagesById->get($id))
            ->filter(function (?ProductImage $image) use (&$selectedProductNames, &$duplicateProductCount): bool {
                if (! $image) {
                    return false;
                }

                $productName = trim((string) $image->product?->name);
                if ($productName === '') {
                    return true;
                }

                $key = strtolower((string) preg_replace('/\s+/', ' ', $productName));
                if (isset($selectedProductNames[$key])) {
                    $duplicateProductCount++;

                    return false;
                }

                $selectedProductNames[$key] = true;

                return true;
            });

        if ($images->isEmpty()) {
            return back()->withErrors(['image_ids' => 'Select at least one media image.']);
        }

        $style = $data['style'] ?? 'brand';
        $textPosition = $data['text_position'] ?? 'center-left';
        $imagePosition = $data['image_position'] ?? 'center-center';
        $imageOrientation = $data['image_orientation'] ?? 'landscape';
        $createdCount = 0;
        $skippedCount = 0;

        DB::transaction(function () use ($images, $data, $style, $textPosition, $imagePosition, $imageOrientation, &$createdCount, &$skippedCount, $duplicateProductCount) {
            $position = (int) Banner::where('placement', $data['placement'])->max('position') + 1;
            $existingPaths = Banner::query()
                ->where('placement', $data['placement'])
                ->whereIn('image', $images->pluck('path'))
                ->pluck('image')
                ->flip()
                ->all();

            $existingProductNames = Banner::query()
                ->with('product:id,name')
                ->where('placement', $data['placement'])
                ->get()
                ->mapWithKeys(function (Banner $banner): array {
                    $name = trim((string) $banner->product?->name);

                    return $name === '' ? [] : [strtolower((string) preg_replace('/\s+/', ' ', $name)) => true];
                })
                ->all();

            $skippedCount += $duplicateProductCount;

            foreach ($images as $image) {
                $productName = trim((string) $image->product?->name);
                $productKey = $productName === ''
                    ? null
                    : strtolower((string) preg_replace('/\s+/', ' ', $productName));

                if (isset($existingPaths[$image->path]) || ($productKey !== null && isset($existingProductNames[$productKey]))) {
                    $skippedCount++;
                    continue;
                }

                $title = Str::limit(trim((string) ($image->alt ?: $image->product?->name ?: 'Banner')), 180, '');

                Banner::create([
                    'title'       => $title,
                    'product_id'  => $image->product_id,
                    'image'       => $image->path,
                    'placement'   => $data['placement'],
                    'style'       => $style,
                    'text_position' => $textPosition,
                    'image_position' => $imagePosition,
                    'image_orientation' => $imageOrientation,
                    'position'    => $position++,
                    'is_active'   => true,
                ]);

                $existingPaths[$image->path] = true;
                if ($productKey !== null) {
                    $existingProductNames[$productKey] = true;
                }
                $createdCount++;
            }
        });

        $type = match ($data['placement']) {
            'hero' => 'hero slider',
            'hero_side' => 'hero side promo',
            default => 'middle banner',
        };

        if ($createdCount === 0) {
            return back()->withErrors([
                'image_ids' => 'The selected ' . Str::plural('image', $skippedCount) . ' already ' . ($skippedCount === 1 ? 'exists' : 'exist') . ' in the ' . $type . '.',
            ]);
        }

        $status = $createdCount . ' ' . Str::plural($type, $createdCount) . ' created from Media Manager.';
        if ($skippedCount > 0) {
            $status .= ' ' . $skippedCount . ' already-added ' . Str::plural('image', $skippedCount) . ' skipped.';
        }

        return redirect()->route('admin.banners.index')
            ->with('status', $status);
    }

    private function applySourceFilter(Builder $query, string $sourceFilter): void
    {
        if ($sourceFilter === 'all') {
            return;
        }

        match ($sourceFilter) {
            'unattached' => $query->whereNull('product_id'),
            'mirrored' => $query->where(fn (Builder $q) => $q->where('path', 'like', 'uploads/suppliers/%')->orWhere('path', 'like', '/uploads/suppliers/%')),
            'external' => $query->external(),
            'dropshipping' => $query->whereHas('product', fn (Builder $pq) => $pq
                ->where('source_type', 'dropshipping')
                ->orWhereHas('supplierLinks')),
            'manual' => $query->whereNotNull('product_id')
                ->where('path', 'not like', 'uploads/suppliers/%')
                ->where('path', 'not like', '/uploads/suppliers/%')
                ->whereHas('product', fn (Builder $pq) => $pq
                    ->where(fn (Builder $sq) => $sq->whereNull('source_type')->orWhere('source_type', '!=', 'dropshipping'))
                    ->whereDoesntHave('supplierLinks')),
            default => null,
        };
    }

    private function applyUsageFilter(Builder $query, string $usageFilter): void
    {
        if ($usageFilter === 'all') {
            return;
        }

        match ($usageFilter) {
            'unassigned' => $query->whereNull('product_id')
                ->whereNotIn('path', Banner::query()->select('image')->whereNotNull('image'))
                ->whereNotIn('path', Category::query()->select('image')->whereNotNull('image'))
                ->whereNotIn('path', ProductVariant::query()->select('image_path')->whereNotNull('image_path')),
            'product' => $query->whereNotNull('product_id'),
            'banner' => $query->whereIn('path', Banner::query()->select('image')->whereNotNull('image')),
            'category' => $query->whereIn('path', Category::query()->select('image')->whereNotNull('image')),
            'variant' => $query->whereIn('path', ProductVariant::query()->select('image_path')->whereNotNull('image_path')),
            'shared' => $query->whereRaw('(SELECT COUNT(*) FROM product_images pi2 WHERE pi2.path = product_images.path) > 1'),
            default => null,
        };
    }

    private function applySearchFilter(Builder $query, string $rawTerm): void
    {
        $tokens = collect(preg_split('/\s+/u', trim($rawTerm)) ?: [])
            ->map(fn (string $t) => trim($t))
            ->filter(fn (string $t) => $t !== '')
            ->take(6)
            ->values();

        foreach ($tokens as $token) {
            if (preg_match('/^#(\d+)$/', $token, $m)) {
                $id = (int) $m[1];
                $query->where(fn (Builder $idQuery) => $idQuery->where('product_images.id', $id)->orWhere('product_images.product_id', $id));
                continue;
            }

            $like = '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($token)).'%';
            $query->where(function (Builder $q) use ($like) {
                $q->whereRaw("LOWER(COALESCE(alt, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(path, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(source_url, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereHas('product', function (Builder $pq) use ($like) {
                        $pq->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(sku, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(brand, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereHas('category', fn (Builder $cq) => $cq->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]))
                            ->orWhereHas('supplier', fn (Builder $sq) => $sq->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]))
                            ->orWhereHas('variants', fn (Builder $vq) => $vq->whereRaw("LOWER(COALESCE(value, '')) LIKE ? ESCAPE '!'", [$like]))
                            ->orWhereHas('supplierLinks.supplierProduct', fn (Builder $spq) => $spq
                                ->whereRaw("LOWER(COALESCE(product_code, '')) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereRaw("LOWER(COALESCE(supplier_product_id, '')) LIKE ? ESCAPE '!'", [$like])
                                ->orWhereHas('supplier', fn (Builder $ssq) => $ssq->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like])));
                    })
                    ->orWhereExists(function ($sub) use ($like) {
                        $sub->selectRaw('1')
                            ->from('banners')
                            ->whereColumn('banners.image', 'product_images.path')
                            ->whereRaw("LOWER(COALESCE(banners.title, '')) LIKE ? ESCAPE '!'", [$like]);
                    });
            });
        }
    }

    /** @return array<string, mixed> */
    private function collectCrossModuleReferences(array $rawPaths): array
    {
        $candidates = collect($rawPaths)
            ->flatMap(fn (?string $path) => $this->pathCandidates($path))
            ->unique()
            ->values()
            ->all();

        if ($candidates === []) {
            return ['banners' => [], 'categories' => [], 'variants' => [], 'siblings' => [], 'settings' => []];
        }

        $groupByPath = function ($items, callable $pathExtractor, callable $mapper): array {
            $grouped = [];
            foreach ($items as $item) {
                $key = $this->normalizePathKey((string) $pathExtractor($item));
                if ($key === '') {
                    continue;
                }
                $grouped[$key][] = $mapper($item);
            }

            return $grouped;
        };

        $banners = $groupByPath(
            Banner::query()
                ->whereIn('image', $candidates)
                ->orderBy('placement')
                ->orderBy('position')
                ->orderBy('id')
                ->get(['id', 'title', 'image', 'placement', 'position', 'is_active']),
            fn (Banner $banner) => $banner->image,
            fn (Banner $banner) => [
                'id' => $banner->id,
                'title' => $banner->title ?: 'Banner #'.$banner->id,
                'placement' => $banner->placement,
                'position' => (int) $banner->position,
                'is_active' => (bool) $banner->is_active,
            ],
        );

        $categories = $groupByPath(
            Category::query()
                ->whereIn('image', $candidates)
                ->orderBy('name')
                ->get(['id', 'name', 'slug', 'image', 'is_active']),
            fn (Category $category) => $category->image,
            fn (Category $category) => [
                'id' => $category->id,
                'name' => $category->name,
                'slug' => $category->slug,
                'is_active' => (bool) $category->is_active,
            ],
        );

        $variants = $groupByPath(
            ProductVariant::query()
                ->with('product:id,name,sku,is_published')
                ->whereIn('image_path', $candidates)
                ->orderBy('product_id')
                ->orderBy('id')
                ->get(['id', 'product_id', 'type', 'value', 'image_path']),
            fn (ProductVariant $variant) => $variant->image_path,
            fn (ProductVariant $variant) => [
                'id' => $variant->id,
                'product_id' => $variant->product_id,
                'product_name' => $variant->product?->name,
                'product_sku' => $variant->product?->sku,
                'type' => $variant->type,
                'value' => $variant->value,
            ],
        );

        $siblings = $groupByPath(
            ProductImage::query()
                ->with('product:id,name,slug,sku,is_published')
                ->whereIn('path', $candidates)
                ->whereNotNull('product_id')
                ->orderBy('id')
                ->get(['id', 'product_id', 'path', 'is_primary']),
            fn (ProductImage $image) => $image->path,
            fn (ProductImage $image) => [
                'image_id' => $image->id,
                'product_id' => $image->product_id,
                'name' => $image->product?->name,
                'sku' => $image->product?->sku,
                'is_primary' => (bool) $image->is_primary,
                'is_published' => (bool) ($image->product?->is_published ?? false),
            ],
        );

        $settings = [];
        foreach (Setting::query()->whereIn('key', array_keys(self::SETTING_LABELS))->get(['key', 'value']) as $row) {
            $key = $this->normalizePathKey((string) $row->value);
            if ($key === '') {
                continue;
            }
            $settings[$key][] = [
                'key' => $row->key,
                'label' => self::SETTING_LABELS[$row->key] ?? $row->key,
            ];
        }

        return compact('banners', 'categories', 'variants', 'siblings', 'settings');
    }

    /** @return array<string, mixed> */
    private function serializeMediaImage(ProductImage $img, array $references): array
    {
        $pathKey = $this->normalizePathKey((string) $img->path);
        $bannerUsage = $references['banners'][$pathKey] ?? [];
        $categoryUsage = $references['categories'][$pathKey] ?? [];
        $variantUsage = $references['variants'][$pathKey] ?? [];
        $settingUsage = $references['settings'][$pathKey] ?? [];
        $sharedProducts = collect($references['siblings'][$pathKey] ?? [])
            ->reject(fn (array $row) => (int) $row['product_id'] === (int) $img->product_id)
            ->unique('product_id')
            ->values()
            ->all();

        $sourceMeta = $this->resolveSourceMetadata($img);
        $product = $img->product;
        $supplierProduct = $product?->supplierLinks->first()?->supplierProduct;
        $sku = $product?->sku ?: ($supplierProduct?->product_code ?: $supplierProduct?->supplier_product_id);
        $categoryName = $product?->category?->parent?->name
            ? $product->category->parent->name.' › '.$product->category->name
            : $product?->category?->name;

        return [
            'id'            => $img->id,
            'path'          => $img->path,
            'alt'           => $img->alt,
            'is_primary'    => (bool) $img->is_primary,
            'position'      => (int) ($img->position ?? 0),
            'health_status' => $img->health_status ?? 'pending',
            'health_error'  => $img->health_error,
            'created_at'    => $img->created_at?->format('d M Y'),
            'source_origin' => $sourceMeta['origin'],
            'source_label'  => $sourceMeta['label'],
            'source_url'    => $sourceMeta['source_url'],
            'source_host'   => $sourceMeta['source_host'],
            'supplier_name' => $sourceMeta['supplier_name'],
            'supplier_code' => $sourceMeta['supplier_code'],
            'banner_usage'  => $bannerUsage,
            'category_usage' => $categoryUsage,
            'variant_usage' => $variantUsage,
            'setting_usage' => $settingUsage,
            'shared_products' => $sharedProducts,
            'total_references' => ($product ? 1 : 0) + count($sharedProducts) + count($bannerUsage) + count($categoryUsage) + count($variantUsage) + count($settingUsage),
            'product'       => $product ? [
                'id'           => $product->id,
                'name'         => $product->name,
                'sku'          => $sku,
                'url_key'      => $product->url_key,
                'source_type'  => $product->source_type === 'dropshipping' || $supplierProduct ? 'dropshipping' : 'manual',
                'category_name' => $categoryName,
                'is_published' => (bool) $product->is_published,
                'stock_quantity' => $product->availableStockQuantity(),
            ] : null,
        ];
    }

    /** @return array{origin: string, label: string, source_url: ?string, source_host: ?string, supplier_name: ?string, supplier_code: ?string} */
    private function resolveSourceMetadata(ProductImage $img): array
    {
        $path = trim((string) $img->path);
        $cleanPath = ltrim($path, '/');
        $isExternal = str_starts_with($path, 'http://') || str_starts_with($path, 'https://');
        $product = $img->product;
        $supplierProduct = $product?->supplierLinks->first()?->supplierProduct;
        $supplierName = $supplierProduct?->supplier?->name ?: $product?->supplier?->name;
        $supplierCode = $supplierProduct?->product_code ?: $supplierProduct?->supplier_product_id;
        $rawSourceUrl = trim((string) ($img->source_url ?? '')) ?: ($isExternal ? $path : null);
        $sourceHost = $rawSourceUrl ? (parse_url($rawSourceUrl, PHP_URL_HOST) ?: null) : null;
        $isDropshipping = ($product?->source_type === 'dropshipping') || $supplierProduct !== null;

        if ($isExternal) {
            return [
                'origin' => $isDropshipping ? 'remote_supplier_url' : 'remote_external',
                'label' => $isDropshipping ? 'Remote Supplier URL' : 'External Image URL',
                'source_url' => $rawSourceUrl,
                'source_host' => $sourceHost,
                'supplier_name' => $supplierName,
                'supplier_code' => $supplierCode,
            ];
        }

        if (str_starts_with($cleanPath, 'uploads/suppliers/')) {
            return [
                'origin' => 'mirrored_supplier',
                'label' => 'Mirrored Supplier Master',
                'source_url' => $rawSourceUrl,
                'source_host' => $sourceHost,
                'supplier_name' => $supplierName,
                'supplier_code' => $supplierCode,
            ];
        }

        if (! $product) {
            return [
                'origin' => 'library_upload',
                'label' => 'Media Library Upload',
                'source_url' => $rawSourceUrl,
                'source_host' => $sourceHost,
                'supplier_name' => null,
                'supplier_code' => null,
            ];
        }

        if ($isDropshipping) {
            return [
                'origin' => 'product_override',
                'label' => 'Dropship Product Local Upload',
                'source_url' => $rawSourceUrl,
                'source_host' => $sourceHost,
                'supplier_name' => $supplierName,
                'supplier_code' => $supplierCode,
            ];
        }

        if (str_starts_with($cleanPath, 'uploads/products/')) {
            return [
                'origin' => 'product_upload',
                'label' => 'Product Gallery Upload',
                'source_url' => $rawSourceUrl,
                'source_host' => $sourceHost,
                'supplier_name' => $supplierName,
                'supplier_code' => null,
            ];
        }

        return [
            'origin' => 'media_upload',
            'label' => 'Attached Store Upload',
            'source_url' => $rawSourceUrl,
            'source_host' => $sourceHost,
            'supplier_name' => $supplierName,
            'supplier_code' => null,
        ];
    }

    /** @return array<string, int> */
    private function buildSummary(): array
    {
        return [
            'total' => ProductImage::count(),
            'assigned' => ProductImage::whereNotNull('product_id')->count(),
            'unassigned' => ProductImage::whereNull('product_id')->count(),
            'dropship_or_mirrored' => ProductImage::where(fn (Builder $q) => $q
                ->where('path', 'like', 'uploads/suppliers/%')
                ->orWhere('path', 'like', '/uploads/suppliers/%')
                ->orWhereHas('product', fn (Builder $pq) => $pq->where('source_type', 'dropshipping')->orWhereHas('supplierLinks')))->count(),
            'in_banners' => ProductImage::whereIn('path', Banner::query()->select('image')->whereNotNull('image'))->count(),
            'issues' => ProductImage::broken()->count(),
        ];
    }

    /** @return list<string> */
    private function pathCandidates(?string $path): array
    {
        $trimmed = trim((string) $path);
        if ($trimmed === '') {
            return [];
        }
        if (str_starts_with($trimmed, 'http://') || str_starts_with($trimmed, 'https://')) {
            return [$trimmed];
        }
        $clean = ltrim($trimmed, '/');

        return array_values(array_unique([$clean, '/'.$clean]));
    }

    private function normalizePathKey(string $path): string
    {
        $trimmed = trim($path);
        if ($trimmed === '') {
            return '';
        }
        if (str_starts_with($trimmed, 'http://') || str_starts_with($trimmed, 'https://')) {
            return $trimmed;
        }

        return ltrim($trimmed, '/');
    }
}
