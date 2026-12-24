<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\BulkProductRequest;
use App\Http\Requests\IndexProductRequest;
use App\Http\Requests\SaveProductRequest;
use App\Models\DropshipProductLink;
use App\Models\DropshipSupplier;
use App\Models\DropshipSupplierProduct;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use App\Models\SupplierAudit;
use App\Services\CategoryHierarchyService;
use App\Services\Dropshipping\SupplierImageMirrorService;
use App\Services\InventoryStockService;
use App\Services\MediaLifecycleService;
use App\Services\ProductCatalogService;
use App\Services\ProductImageHealthService;
use App\Services\ProductPricingService;
use App\Services\SitemapService;
use App\Services\SkuConfigurationService;
use App\Services\StorefrontPageCache;
use App\Services\VariantConfigurationService;
use App\Support\ProductVideo;
use App\Support\PublicUploader;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class ProductController extends Controller
{
    public function index(IndexProductRequest $request, ProductCatalogService $catalog): Response
    {
        $filters = $catalog->filters($request);
        $query = $catalog->query($filters);
        $totals = (clone $query)->selectRaw(
            "COUNT(*) AS total,
            SUM(CASE WHEN is_published = 1 THEN 1 ELSE 0 END) AS published,
            SUM(CASE WHEN is_published = 0 THEN 1 ELSE 0 END) AS draft,
            SUM(CASE WHEN (stock_quantity + sourced_stock_quantity) = 0 THEN 1 ELSE 0 END) AS out_of_stock,
            SUM(CASE WHEN sale_price IS NOT NULL AND sale_price < regular_price THEN 1 ELSE 0 END) AS on_sale,
            SUM(CASE WHEN COALESCE(TRIM(meta_title), '') = '' OR COALESCE(TRIM(meta_description), '') = '' THEN 1 ELSE 0 END) AS missing_seo,
            SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM product_images WHERE product_images.product_id = products.id)
                OR EXISTS (SELECT 1 FROM product_images WHERE product_images.product_id = products.id AND (product_images.health_status IN ('empty','missing_file','remote_error','unsupported') OR TRIM(COALESCE(product_images.path, '')) = ''))
                THEN 1 ELSE 0 END) AS image_issues"
        )->first();
        $catalog->visibility($query, $filters['status']);
        $catalog->sort($query, $filters);

        $pricingService = app(ProductPricingService::class);
        $healthService = app(ProductImageHealthService::class);

        return Inertia::render('Admin/Products/Index', [
            'products' => $query->with('category', 'images', 'supplier:id,name,supplier_code', 'supplierLinks.supplierProduct.supplier')->withCount(['variants', 'images'])
                ->paginate($filters['per_page'])->appends($catalog->parameters($filters))->through(fn (Product $product) => $this->serializeIndexRow($product, $pricingService, $healthService)),
            'categories' => app(CategoryHierarchyService::class)->options(),
            'suppliers' => DropshipSupplier::orderBy('name')->get(['id', 'name']),
            'filters' => $filters, 'q' => $filters['q'], 'category' => $filters['category'], 'status' => $filters['status'],
            'summary' => [
                'all' => (int) $totals->total,
                'published' => (int) $totals->published,
                'draft' => (int) $totals->draft,
                'out_of_stock' => (int) $totals->out_of_stock,
                'on_sale' => (int) $totals->on_sale,
                'missing_seo' => (int) $totals->missing_seo,
                'image_issues' => (int) $totals->image_issues,
            ],
            'canAdd' => $request->user()->hasPermission('products.add'),
            'canEdit' => $request->user()->hasPermission('products.edit'), 'canDelete' => $request->user()->hasPermission('products.delete'),
            'canExport' => $request->user()->hasPermission('products.view'),
            'canViewInventory' => $request->user()->hasPermission('inventory.view'),
            'canViewSeo' => $request->user()->hasPermission('seo_completion.view'),
            'canViewMedia' => $request->user()->hasPermission('media.view'),
            'canConfigureVariants' => $request->user()->hasPermission('variant_configuration.view'),
        ]);
    }

    public function export(IndexProductRequest $request, ProductCatalogService $catalog): StreamedResponse
    {
        $filters = $catalog->filters($request);
        $query = $catalog->query($filters);
        $catalog->visibility($query, $filters['status']);
        $catalog->sort($query, $filters);
        $query->with('category', 'images', 'supplier:id,name,supplier_code', 'supplierLinks.supplierProduct.supplier')->withCount(['variants', 'images']);
        $healthService = app(ProductImageHealthService::class);

        return response()->streamDownload(function () use ($query, $healthService) {
            $output = fopen('php://output', 'w');
            fwrite($output, "\xEF\xBB\xBF");
            fputcsv($output, ['ID', 'SKU', 'Name', 'Category', 'Brand', 'Type', 'Regular Price', 'Sale Price', 'Discount %', 'Stock', 'Sourced Stock', 'Available Stock', 'Sourcing Enabled', 'Visibility', 'Featured', 'Flash Sale', 'Free Shipping', 'Supplier', 'Source Type', 'Images Count', 'Image Health', 'Primary Image Path', 'External URLs Count', 'Image Health Error', 'SEO Complete', 'Storefront URL', 'Updated (Dhaka)'], ',', '"', '');

            foreach ($query->lazy(200) as $product) {
                $supplier = $product->supplier?->name ?: $product->supplierLinks->first()?->supplierProduct?->supplier?->name;
                $hasSeo = trim((string) $product->meta_title) !== '' && trim((string) $product->meta_description) !== '';
                $imageHealth = $healthService->summarizeProduct($product);
                $values = [
                    $product->id,
                    $product->sku,
                    $product->name,
                    $product->category?->name ?? 'Uncategorized',
                    $product->brand,
                    $product->variants_count > 0 ? 'Variable' : 'Simple',
                    $product->regular_price,
                    $product->sale_price,
                    $product->discount_percent > 0 ? $product->discount_percent.'%' : '',
                    (int) $product->stock_quantity,
                    (int) $product->sourced_stock_quantity,
                    (int) $product->available_stock_quantity,
                    $product->allow_backorder ? 'Yes' : 'No',
                    $product->is_published ? 'Published' : 'Draft',
                    $product->is_featured ? 'Yes' : 'No',
                    $product->is_flash_sale ? 'Yes' : 'No',
                    $product->is_free_shipping ? 'Yes' : 'No',
                    $supplier,
                    $product->source_type ?: ($product->supplierLinks->isNotEmpty() ? 'dropshipping' : 'manual'),
                    (int) $product->images_count,
                    $imageHealth['status'],
                    $imageHealth['primary_path'],
                    $imageHealth['external_count'],
                    $imageHealth['error'] ?? '',
                    $hasSeo ? 'Yes' : 'Missing',
                    url('/product/'.$product->url_key),
                    $product->updated_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
                ];
                fputcsv($output, array_map(fn ($value) => is_string($value) && preg_match('/^[=+@\-\t\r]/', $value) ? "'".$value : $value, $values), ',', '"', '');
            }
            fclose($output);
        }, 'products-'.now('Asia/Dhaka')->format('Y-m-d').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
    }

    public function create(Request $request)
    {
        $payload = [
            'is_published' => true, 'regular_price' => 0, 'stock_quantity' => 0,
            'allow_backorder' => false, 'sourced_stock_quantity' => 0,
            'specifications' => [], 'variants' => [], 'images' => [],
            'youtube_video_url' => '', 'facebook_video_url' => '', 'video_path' => '', 'video_url' => null,
        ];

        $isDuplicate = false;
        $duplicateId = $request->integer('duplicate');
        if ($duplicateId > 0) {
            $source = Product::with('variants')->find($duplicateId);
            if ($source) {
                $isDuplicate = true;
                [$variants, $customGroups] = $this->variantGroups($source, true);
                $payload = array_merge(
                    $source->only([
                        'category_id', 'brand', 'short_description', 'description',
                        'regular_price', 'sale_price', 'selling_price', 'minimum_price', 'maximum_price',
                        'enforce_minimum_price', 'enforce_maximum_price', 'protect_minimum_price',
                        'unit', 'allow_backorder', 'is_featured', 'is_new_arrival', 'is_best_seller',
                        'is_free_shipping', 'meta_title', 'meta_description', 'meta_keywords',
                    ]),
                    [
                        'name' => $source->name.' (Copy)',
                        'slug' => '',
                        'sku' => '',
                        'supplier_id' => $source->source_type === 'manual' ? $source->supplier_id : '',
                        'source_type' => 'manual',
                        'pricing_mode' => 'manual',
                        'is_published' => false,
                        'is_flash_sale' => false,
                        'stock_quantity' => 0,
                        'sourced_stock_quantity' => 0,
                        'specifications' => $source->specifications ?? [],
                        'variants' => $variants,
                        'custom_variant_groups' => $customGroups,
                        'images' => [],
                        'youtube_video_url' => $source->youtube_video_url ?? '',
                        'facebook_video_url' => $source->facebook_video_url ?? '',
                        'video_path' => '',
                        'video_url' => null,
                    ]
                );
            }
        } elseif ($request->integer('category') > 0 && \App\Models\Category::whereKey($request->integer('category'))->exists()) {
            $payload['category_id'] = $request->integer('category');
        }

        return Inertia::render('Admin/Products/Form', [
            'product' => $payload,
            'categories' => app(CategoryHierarchyService::class)->options(),
            'suppliers' => $this->supplierOptions(),
            'canManageSuppliers' => $request->user()->hasPermission('suppliers.add'),
            'canViewSuppliers' => $request->user()->hasPermission('suppliers.view'),
            'canViewImportedProducts' => config('dropshipping.enabled', false) && $request->user()->hasPermission('imported_products.view'),
            'canViewSupplierProducts' => config('dropshipping.enabled', false) && $request->user()->hasPermission('supplier_products.view'),
            'canDelete' => false,
            'canConfigureSku' => $request->user()->hasPermission('sku_configuration.view'),
            'canConfigureVariants' => $request->user()->hasPermission('variant_configuration.view'),
            'canViewReviews' => $request->user()->hasPermission('reviews.view'),
            'canViewSettings' => $request->user()->hasPermission('settings.view'),
            'variantPresets' => app(VariantConfigurationService::class)->presets(),
            'skuConfig' => $this->skuConfigSummary(),
            'isDuplicate' => $isDuplicate,
            'maxVideoUploadMb' => ProductVideo::maxVideoUploadMb(),
            'returnTo' => ProductCatalogService::returnUrl($request->input('return_to')),
        ]);
    }

    public function store(SaveProductRequest $request)
    {
        $data = $request->validated();
        $this->validateSupplierAssignment($data['supplier_id'] ?? null);
        if (($data['source_type'] ?? 'manual') === 'dropshipping') {
            throw ValidationException::withMessages(['source_type' => 'Import or link this product through Dropshipping to assign its integration source.']);
        }
        $data['source_type'] ??= 'manual';
        $data = $this->sanitizeProductData($data, $request);
        $data['slug'] = ($data['slug'] ?? '') ?: $data['name'];
        $this->applyFlags($request, $data, null);
        $data['specifications'] = $this->normalizeSpecifications($request);
        if (array_key_exists('youtube_video_url', $data)) {
            $data['youtube_video_url'] = ProductVideo::normalizeYoutubeUrl($data['youtube_video_url']);
        }
        if (array_key_exists('facebook_video_url', $data)) {
            $data['facebook_video_url'] = ProductVideo::normalizeFacebookUrl($data['facebook_video_url']);
        }

        $rawVideo = $request->file('video');
        $hasVideoFile = $rawVideo instanceof \Illuminate\Http\UploadedFile
            && $rawVideo->getError() !== UPLOAD_ERR_NO_FILE;
        $storedVideoPath = null;

        try {
            if ($hasVideoFile) {
                $storedVideoPath = PublicUploader::storeVideo(
                    $rawVideo,
                    'products/videos',
                    ProductVideo::maxVideoUploadBytes(),
                    'video',
                );
                $data['video_path'] = $storedVideoPath;
            }

            $data = app(ProductPricingService::class)->prepare($data);
            $productData = Arr::except($data, ['external_product_id', 'supplier_product_code', 'video', 'remove_video']);
            $product = DB::transaction(function () use ($productData, $data, $request) {
                $this->validateSupplierAssignment($productData['supplier_id'] ?? null, true);
                $product = Product::create($productData);
                app(SkuConfigurationService::class)->assignNew($product);
                $this->syncSupplierProductReference($product, $data, $request->user());
                $this->syncVariants($product, $request);
                $this->storeImages($product, $request);
                app(InventoryStockService::class)->recordOpening($request->user(), $product);

                return $product;
            });
        } catch (ValidationException $e) {
            if ($storedVideoPath) {
                PublicUploader::delete($storedVideoPath);
            }
            throw $e;
        } catch (\Throwable $e) {
            if ($storedVideoPath) {
                PublicUploader::delete($storedVideoPath);
            }
            throw $this->productSaveFailure($e, 'create product', null, $request->user()?->id);
        }

        $returnTo = ProductCatalogService::returnUrl($request->input('return_to'));
        if ($request->input('save_action') === 'save_and_new') {
            return redirect()->route('admin.products.create', $request->filled('return_to') ? ['return_to' => $returnTo] : [])
                ->with('status', "Product \"{$product->name}\" created. Ready to add the next product.");
        }

        if (! $request->user()->hasPermission('products.edit')) {
            return redirect($returnTo)->with('status', "Product \"{$product->name}\" created.");
        }

        return redirect()->route('admin.products.edit', ['product' => $product->id, ...($request->filled('return_to') ? ['return_to' => $returnTo] : [])])->with('status', 'Product created.');
    }

    public function edit(Request $request, Product $product)
    {
        $product->load('images', 'variants', 'supplier:id,name,key,supplier_code,supplier_type,is_active', 'supplierLinks.supplierProduct.supplier:id,name,key,supplier_code');
        $assignment = $this->assignmentContext($product);
        [$variants, $customGroups] = $this->variantGroups($product);

        return Inertia::render('Admin/Products/Form', [
            'product' => array_merge($product->toArray(), [
                'supplier_id' => $product->supplier_id ?? $assignment['supplier_id'],
                'source_type' => $assignment['locked'] ? 'dropshipping' : ($product->source_type ?: 'manual'),
                ...$product->only(['purchase_price', 'selling_price', 'minimum_price', 'maximum_price', 'pricing_mode', 'enforce_minimum_price', 'enforce_maximum_price', 'protect_minimum_price']),
                'images' => $this->serializeEditImages($product),
                'variants' => $variants,
                'custom_variant_groups' => $customGroups,
                'specifications' => $product->specifications ?? [],
                'youtube_video_url' => $product->youtube_video_url ?? '',
                'facebook_video_url' => $product->facebook_video_url ?? '',
                'video_path' => $product->video_path ?? '',
                'video_url' => $product->video_path ? asset(ltrim((string) $product->video_path, '/')) : null,
            ]),
            'categories' => app(CategoryHierarchyService::class)->options(),
            'suppliers' => $this->supplierOptions($product->supplier_id),
            'assignment' => $assignment,
            'canManageSuppliers' => $request->user()->hasPermission('suppliers.add'),
            'canViewSuppliers' => $request->user()->hasPermission('suppliers.view'),
            'canViewImportedProducts' => config('dropshipping.enabled', false) && $request->user()->hasPermission('imported_products.view'),
            'canViewSupplierProducts' => config('dropshipping.enabled', false) && $request->user()->hasPermission('supplier_products.view'),
            'canViewVariationMapping' => config('dropshipping.enabled', false) && $request->user()->hasPermission('variation_mapping.view'),
            'canDelete' => $request->user()->hasPermission('products.delete'),
            'canConfigureSku' => $request->user()->hasPermission('sku_configuration.view'),
            'canConfigureVariants' => $request->user()->hasPermission('variant_configuration.view'),
            'canViewReviews' => $request->user()->hasPermission('reviews.view'),
            'canViewSettings' => $request->user()->hasPermission('settings.view'),
            'variantPresets' => app(VariantConfigurationService::class)->presets(),
            'skuConfig' => $this->skuConfigSummary(),
            'isDuplicate' => false,
            'maxVideoUploadMb' => ProductVideo::maxVideoUploadMb(),
            'pricing' => app(ProductPricingService::class)->context($product),
            'returnTo' => ProductCatalogService::returnUrl($request->input('return_to')),
        ]);
    }

    public function update(SaveProductRequest $request, Product $product)
    {
        $data = $request->validated();
        if (array_key_exists('source_type', $data) && $data['source_type'] === null) {
            $data['source_type'] = $product->source_type ?: 'manual';
        }
        if (array_key_exists('supplier_id', $data) && (int) ($data['supplier_id'] ?? 0) !== (int) ($product->supplier_id ?? 0)) {
            $this->validateSupplierAssignment($data['supplier_id'] ?? null);
        }
        $data = $this->sanitizeProductData($data, $request, $product);
        $data['slug'] = ($data['slug'] ?? '') ?: $product->slug;
        $this->applyFlags($request, $data, $product);
        $data['specifications'] = $this->normalizeSpecifications($request);
        if (array_key_exists('youtube_video_url', $data)) {
            $data['youtube_video_url'] = ProductVideo::normalizeYoutubeUrl($data['youtube_video_url']);
        }
        if (array_key_exists('facebook_video_url', $data)) {
            $data['facebook_video_url'] = ProductVideo::normalizeFacebookUrl($data['facebook_video_url']);
        }

        $oldVideoPath = $product->video_path;
        $storedNewVideoPath = null;
        $shouldReleaseOldVideo = false;
        $rawVideo = $request->file('video');
        $hasVideoFile = $rawVideo instanceof \Illuminate\Http\UploadedFile
            && $rawVideo->getError() !== UPLOAD_ERR_NO_FILE;

        if ($request->boolean('remove_video') && ! $hasVideoFile) {
            abort_unless($request->user()->hasPermission('products.delete'), 403);
            $data['video_path'] = null;
            $shouldReleaseOldVideo = true;
        }

        try {
            if ($hasVideoFile) {
                $storedNewVideoPath = PublicUploader::storeVideo(
                    $rawVideo,
                    'products/videos',
                    ProductVideo::maxVideoUploadBytes(),
                    'video',
                );
                $data['video_path'] = $storedNewVideoPath;
                $shouldReleaseOldVideo = true;
            }

            DB::transaction(function () use ($product, $data, $request, $oldVideoPath, $storedNewVideoPath, $shouldReleaseOldVideo) {
                $links = $product->supplierLinks()->orderBy('id')->get(['id', 'supplier_product_row_id']);
                // Match the supplier sync lock order so an edit and sync cannot
                // overwrite each other or deadlock over product/link rows.
                DropshipSupplierProduct::whereIn('id', $links->pluck('supplier_product_row_id'))->orderBy('id')->lockForUpdate()->get();
                DropshipProductLink::whereIn('id', $links->pluck('id'))->orderBy('id')->lockForUpdate()->get();
                $product = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
                $assignment = $this->assignmentContext($product);
                if ($assignment['conflict']) {
                    throw ValidationException::withMessages(['supplier_id' => 'Conflicting supplier ownership requires review in Dropshipping before saving.']);
                }
                if ($assignment['locked']) {
                    if ((array_key_exists('supplier_id', $data) && (int) ($data['supplier_id'] ?? 0) !== (int) $assignment['supplier_id'])
                        || (isset($data['source_type']) && $data['source_type'] !== 'dropshipping')) {
                        throw ValidationException::withMessages(['supplier_id' => 'This product belongs to an integration. Use the validated Dropshipping relink workflow to change its supplier.']);
                    }
                    $data['supplier_id'] = $assignment['supplier_id'];
                    $data['source_type'] = 'dropshipping';
                } elseif (($data['source_type'] ?? $product->source_type) === 'dropshipping') {
                    throw ValidationException::withMessages(['source_type' => 'A Dropshipping source requires an integration product link.']);
                }
                $supplierChanged = array_key_exists('supplier_id', $data) && (int) ($data['supplier_id'] ?? 0) !== (int) ($product->supplier_id ?? 0);
                if ($supplierChanged) {
                    $this->validateSupplierAssignment($data['supplier_id'], true);
                }
                $beforeSupplier = $product->supplier_id;
                $beforeStock = (int) $product->stock_quantity;
                if (array_key_exists('sku', $data) && $data['sku'] !== $product->sku) {
                    // Explicit admin edits also opt out of supplier SKU replacement.
                    $product->forceFill(['sku_managed' => true]);
                }
                $data = app(ProductPricingService::class)->prepare($data, $product);
                $productData = Arr::except($data, ['external_product_id', 'supplier_product_code', 'video', 'remove_video']);
                $product->update($productData);
                $this->syncSupplierProductReference($product, $data, $request->user());
                app(InventoryStockService::class)->recordProductEdit($request->user(), $product, $beforeStock);
                if ($supplierChanged) {
                    SupplierAudit::create(['supplier_id' => $product->supplier_id ?? $beforeSupplier, 'actor_id' => $request->user()->id, 'actor_name' => $request->user()->name,
                        'event' => 'product_supplier_changed', 'before' => ['supplier_id' => $beforeSupplier], 'after' => ['supplier_id' => $product->supplier_id],
                        'metadata' => ['product_id' => $product->id], 'created_at' => now()]);
                }
                if (($data['pricing_mode'] ?? null) === 'auto') {
                    $product->supplierLinks()->update(['price_override' => null]);
                }
                $product->refresh();
                $this->syncVariants($product, $request);
                $this->storeImages($product, $request);
                if ($shouldReleaseOldVideo && $oldVideoPath && $oldVideoPath !== $storedNewVideoPath) {
                    $pid = $product->id;
                    DB::afterCommit(static fn () => app(MediaLifecycleService::class)->release($oldVideoPath, ['product_ids' => [$pid]]));
                }
            });
        } catch (ValidationException $e) {
            if ($storedNewVideoPath) {
                PublicUploader::delete($storedNewVideoPath);
            }
            throw $e;
        } catch (\Throwable $e) {
            if ($storedNewVideoPath) {
                PublicUploader::delete($storedNewVideoPath);
            }
            throw $this->productSaveFailure($e, 'update product', $product->id, $request->user()?->id);
        }
        app(StorefrontPageCache::class)->invalidate();

        return redirect()->route('admin.products.edit', ['product' => $product->id, ...($request->filled('return_to') ? ['return_to' => ProductCatalogService::returnUrl($request->input('return_to'))] : [])])->with('status', 'Product updated.');
    }

    public function destroy(Request $request, Product $product)
    {
        $paths = $product->images()->pluck('path')
            ->merge($product->variants()->pluck('image_path'))
            ->push($product->video_path)
            ->filter()
            ->all();
        $productId = $product->id;
        $product->delete();
        app(MediaLifecycleService::class)->releaseMany($paths, ['product_ids' => [$productId]]);

        return redirect(ProductCatalogService::returnUrl($request->input('return_to')))->with('status', 'Product deleted.');
    }

    public function toggle(Request $request, Product $product)
    {
        $data = $request->validate(['is_published' => ['sometimes', 'required', 'boolean']]);
        $product->update(['is_published' => $data['is_published'] ?? ! $product->is_published]);

        return back()->with(
            'status',
            $product->is_published
                ? 'Product is now Active and visible on the storefront.'
                : 'Product is now Inactive and hidden from the storefront.'
        );
    }

    public function bulk(BulkProductRequest $request): RedirectResponse
    {
        $data = $request->validated();
        $ids = $data['ids'];
        $count = count($ids);

        $toggles = [
            'activate' => ['is_published', true, "{$count} product(s) set to Active."],
            'deactivate' => ['is_published', false, "{$count} product(s) set to Inactive."],
            'enable_sourcing' => ['allow_backorder', true, "Source-on-order enabled for {$count} product(s). Actual inventory is unchanged."],
            'disable_sourcing' => ['allow_backorder', false, "Source-on-order disabled for {$count} product(s). Actual inventory is unchanged."],
            'feature' => ['is_featured', true, "{$count} product(s) marked as Featured."],
            'unfeature' => ['is_featured', false, "{$count} product(s) removed from Featured."],
            'free_shipping_on' => ['is_free_shipping', true, "Free shipping enabled for {$count} product(s)."],
            'free_shipping_off' => ['is_free_shipping', false, "Free shipping disabled for {$count} product(s)."],
        ];

        if (isset($toggles[$data['bulk_action']])) {
            [$column, $value, $message] = $toggles[$data['bulk_action']];
            Product::whereIn('id', $ids)->update([$column => $value]);
            app(SitemapService::class)->invalidate();
            app(StorefrontPageCache::class)->invalidate();

            return back()->with('status', $message);
        }

        if ($data['bulk_action'] === 'move_category') {
            Product::whereIn('id', $ids)->update(['category_id' => $data['category_id']]);
            app(StorefrontPageCache::class)->invalidate();

            return back()->with('status', "{$count} product(s) moved to the selected category.");
        }

        if (in_array($data['bulk_action'], ['audit_images', 'mirror_images'], true)) {
            $health = app(ProductImageHealthService::class);
            $mirror = app(SupplierImageMirrorService::class);
            $attemptMirror = $data['bulk_action'] === 'mirror_images';
            $counts = ['ok' => 0, 'broken' => 0, 'pending' => 0, 'skipped' => 0];
            $deadline = microtime(true) + 12.0;
            $timedOut = false;

            ProductImage::query()->whereIn('product_id', $ids)->orderBy('id')->chunkById(50, function ($batch) use ($health, $mirror, $attemptMirror, &$counts, $deadline, &$timedOut): bool {
                foreach ($batch as $image) {
                    if ($timedOut || (($counts['ok'] + $counts['broken'] + $counts['pending']) > 0 && microtime(true) >= $deadline)) {
                        $timedOut = true;
                        $counts['skipped']++;
                        continue;
                    }
                    $status = $health->evaluateAndRepair(
                        $image,
                        verifyRemote: true,
                        attemptMirror: $attemptMirror,
                        mirror: $mirror,
                        connectTimeout: 4,
                        timeout: 10,
                        prewarmAllWidths: false,
                    );
                    if ($status === ProductImageHealthService::STATUS_OK) {
                        $counts['ok']++;
                    } elseif ($status === ProductImageHealthService::STATUS_PENDING) {
                        $counts['pending']++;
                    } else {
                        $counts['broken']++;
                    }
                }
                gc_collect_cycles();

                return true;
            });

            app(StorefrontPageCache::class)->invalidate();
            $suffix = $timedOut ? " {$counts['skipped']} deferred to avoid server timeout — run again on remaining items." : '';

            return back()->with('status', ($attemptMirror ? 'Mirrored/checked' : 'Audited')." images for {$count} product(s): {$counts['ok']} ok, {$counts['broken']} with issues.{$suffix}");
        }

        abort_unless($data['bulk_action'] === 'delete', 422);
        $paths = ProductImage::query()->whereIn('product_id', $ids)->pluck('path')
            ->merge(ProductVariant::query()->whereIn('product_id', $ids)->pluck('image_path'))
            ->merge(Product::query()->whereIn('id', $ids)->pluck('video_path'))
            ->filter()
            ->all();
        Product::whereIn('id', $ids)->delete();
        app(MediaLifecycleService::class)->releaseMany($paths, ['product_ids' => $ids]);
        app(SitemapService::class)->invalidate();
        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', "{$count} product(s) deleted.");
    }

    public function destroyImage(Product $product, ProductImage $image)
    {
        abort_unless($image->product_id === $product->id, 404);
        $wasPrimary = $image->is_primary;
        $path = $image->path;
        $imageId = $image->id;
        $image->delete();
        app(MediaLifecycleService::class)->release($path, ['product_image_ids' => [$imageId]]);

        if ($wasPrimary) {
            $product->images()->orderBy('position')->first()?->update(['is_primary' => true]);
        }
        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', 'Image removed.');
    }

    public function uploadImages(Request $request, Product $product): JsonResponse|RedirectResponse
    {
        $request->validate([
            'images' => ['nullable', 'array', 'max:20'],
            'images.*' => ['nullable', 'image', 'max:10240'],
            'images_b64' => ['nullable', 'array', 'max:20'],
            'images_b64.*' => ['nullable', 'string', 'max:15000000'],
            'images_name' => ['nullable', 'array', 'max:20'],
            'images_name.*' => ['nullable', 'string', 'max:255'],
            'make_uploaded_primary' => ['nullable', 'boolean'],
            'replace_broken_images' => ['nullable', 'boolean'],
        ]);

        $b64Count = count(array_filter((array) $request->input('images_b64', []), fn ($v) => is_string($v) && trim($v) !== ''));
        $fileCount = count(PublicUploader::manyFromRequest($request, 'images'));
        if ($b64Count + $fileCount === 0) {
            throw ValidationException::withMessages([
                'images' => 'Please select at least one image before clicking Upload.',
            ]);
        }

        try {
            $addedCount = 0;
            DB::transaction(function () use ($product, $request, &$addedCount): void {
                $locked = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
                $beforeIds = $locked->images()->pluck('id')->all();
                $this->storeImages($locked, $request);
                $afterCount = $locked->images()->whereNotIn('id', $beforeIds)->count();
                $addedCount = max(0, $afterCount);
            });
        } catch (ValidationException $e) {
            throw $e;
        } catch (\Throwable $e) {
            throw $this->productSaveFailure($e, 'upload image(s)', $product->id, $request->user()?->id);
        }

        $product->refresh();
        app(StorefrontPageCache::class)->invalidate();
        app(SitemapService::class)->invalidate();
        $message = $addedCount > 0
            ? "{$addedCount} image(s) uploaded and saved."
            : 'Images updated.';

        if ($request->expectsJson()) {
            return response()->json([
                'message' => $message,
                'images' => $this->serializeEditImages($product->load('images')),
            ]);
        }

        return back()->with('status', $message);
    }

    public function setPrimaryImage(Product $product, ProductImage $image): RedirectResponse
    {
        abort_unless($image->product_id === $product->id, 404);

        DB::transaction(function () use ($product, $image): void {
            $product->images()->where('id', '!=', $image->id)->update(['is_primary' => false]);
            $image->forceFill(['is_primary' => true])->save();
        });
        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', 'Primary image updated.');
    }

    public function uploadVideo(Request $request, Product $product): JsonResponse|RedirectResponse
    {
        $rawVideo = $request->file('video');
        if (! $rawVideo instanceof \Illuminate\Http\UploadedFile || $rawVideo->getError() === UPLOAD_ERR_NO_FILE) {
            throw ValidationException::withMessages([
                'video' => 'Please choose an MP4 or WebM video file before uploading.',
            ]);
        }

        if (! $rawVideo->isValid()) {
            // Surface PHP INI_SIZE / NO_TMP_DIR diagnostics directly rather than generic Laravel validation failure.
            PublicUploader::storeVideo($rawVideo, 'products/videos', ProductVideo::maxVideoUploadBytes(), 'video');
        }

        $request->validate([
            'video' => ['required', 'file', 'max:'.ProductVideo::maxVideoUploadKilobytes()],
        ]);

        $storedVideoPath = null;
        $oldVideoPath = null;

        try {
            $storedVideoPath = PublicUploader::storeVideo(
                $rawVideo,
                'products/videos',
                ProductVideo::maxVideoUploadBytes(),
                'video',
            );

            DB::transaction(function () use ($product, $storedVideoPath, &$oldVideoPath): void {
                $locked = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
                $oldVideoPath = $locked->video_path;
                $locked->forceFill(['video_path' => $storedVideoPath])->save();
                if ($oldVideoPath && $oldVideoPath !== $storedVideoPath) {
                    $pid = $locked->id;
                    DB::afterCommit(static fn () => app(MediaLifecycleService::class)->release($oldVideoPath, ['product_ids' => [$pid]]));
                }
            });
        } catch (ValidationException $e) {
            if ($storedVideoPath && $storedVideoPath !== $oldVideoPath) {
                PublicUploader::delete($storedVideoPath);
            }
            throw $e;
        } catch (\Throwable $e) {
            if ($storedVideoPath && $storedVideoPath !== $oldVideoPath) {
                PublicUploader::delete($storedVideoPath);
            }
            throw $this->productSaveFailure($e, 'upload video', $product->id, $request->user()?->id, 'video');
        }

        $product->refresh();
        app(StorefrontPageCache::class)->invalidate();
        app(SitemapService::class)->invalidate();
        $videoUrl = $product->video_path ? asset(ltrim((string) $product->video_path, '/')) : null;
        $message = 'Product video uploaded and saved.';

        if ($request->expectsJson()) {
            return response()->json([
                'message' => $message,
                'video_path' => $product->video_path,
                'video_url' => $videoUrl,
            ]);
        }

        return back()->with('status', $message);
    }

    public function destroyVideo(Request $request, Product $product): JsonResponse|RedirectResponse
    {
        DB::transaction(function () use ($product): void {
            $locked = Product::whereKey($product->id)->lockForUpdate()->firstOrFail();
            $oldVideoPath = $locked->video_path;
            $locked->forceFill(['video_path' => null])->save();
            if ($oldVideoPath) {
                $pid = $locked->id;
                DB::afterCommit(static fn () => app(MediaLifecycleService::class)->release($oldVideoPath, ['product_ids' => [$pid]]));
            }
        });

        app(StorefrontPageCache::class)->invalidate();
        app(SitemapService::class)->invalidate();
        $message = 'Product video removed.';

        if ($request->expectsJson()) {
            return response()->json([
                'message' => $message,
                'video_path' => null,
                'video_url' => null,
            ]);
        }

        return back()->with('status', $message);
    }

    public function auditImages(Request $request, ProductImageHealthService $health, SupplierImageMirrorService $mirror): RedirectResponse|\Illuminate\Http\JsonResponse
    {
        $attemptMirror = $request->boolean('repair');
        $verifyRemote = $request->boolean('verify_remote', true);
        $scope = in_array((string) $request->input('scope', 'all'), ['unchecked', 'pending', 'issues', 'all'], true)
            ? (string) $request->input('scope', 'all')
            : 'all';
        $afterId = max(0, (int) $request->input('after_id', 0));
        $defaultBatch = ($verifyRemote || $attemptMirror) ? 80 : 150;
        $batchLimit = max(1, min(250, (int) $request->input('limit', $defaultBatch)));
        $remoteLimit = max(1, min(30, (int) $request->input('remote_limit', 10)));
        $budgetSeconds = max(3.0, min(20.0, (float) $request->input('budget_seconds', 12.0)));
        $deadline = microtime(true) + $budgetSeconds;

        $baseQuery = ProductImage::query()
            ->when($scope === 'unchecked', function ($q): void {
                $q->where(function ($sub): void {
                    $sub->whereNull('health_checked_at')
                        ->orWhere('health_status', ProductImageHealthService::STATUS_PENDING);
                });
            })
            ->when($scope === 'pending', function ($q): void {
                $q->where(function ($sub): void {
                    $sub->whereNull('health_checked_at')
                        ->orWhere('health_status', ProductImageHealthService::STATUS_PENDING)
                        ->orWhereIn('health_status', ProductImageHealthService::BROKEN_STATUSES);
                });
            })
            ->when($scope === 'issues', function ($q): void {
                $q->broken();
            });

        $totalTarget = (clone $baseQuery)->count();
        $batch = (clone $baseQuery)
            ->where('id', '>', $afterId)
            ->orderBy('id')
            ->limit($batchLimit)
            ->get();

        $checked = 0;
        $ok = 0;
        $broken = 0;
        $pending = 0;
        $remoteFetched = 0;
        $lastCheckedId = $afterId;
        $stoppedEarly = false;
        $failedHosts = [];

        foreach ($batch as $image) {
            if ($checked > 0 && microtime(true) >= $deadline) {
                $stoppedEarly = true;
                break;
            }

            $classified = $health->classifyPath($image->path);
            $needsRemoteIo = $classified['kind'] === 'external' && ($verifyRemote || $attemptMirror);

            if ($needsRemoteIo) {
                $host = strtolower((string) parse_url((string) $image->path, PHP_URL_HOST));
                if ($host !== '' && isset($failedHosts[$host])) {
                    $health->markStatus($image, ProductImageHealthService::STATUS_REMOTE_ERROR, $failedHosts[$host]);
                    $status = ProductImageHealthService::STATUS_REMOTE_ERROR;
                } else {
                    if ($checked > 0 && $remoteFetched >= $remoteLimit) {
                        $stoppedEarly = true;
                        break;
                    }
                    $remoteFetched++;
                    $status = $health->evaluateAndRepair(
                        $image,
                        verifyRemote: $verifyRemote,
                        attemptMirror: $attemptMirror,
                        mirror: $mirror,
                        connectTimeout: 4,
                        timeout: 10,
                        prewarmAllWidths: false,
                    );
                    if ($status === ProductImageHealthService::STATUS_REMOTE_ERROR && $host !== '') {
                        $errMsg = strtolower((string) $image->health_error);
                        if (str_contains($errMsg, 'timed out') || str_contains($errMsg, 'connect') || str_contains($errMsg, 'resolve') || str_contains($errMsg, 'curl')) {
                            $failedHosts[$host] = (string) ($image->health_error ?: 'Remote host unreachable.');
                        }
                    }
                }
            } else {
                $status = $health->evaluateAndRepair(
                    $image,
                    verifyRemote: $verifyRemote,
                    attemptMirror: $attemptMirror,
                    mirror: $mirror,
                    connectTimeout: 4,
                    timeout: 10,
                    prewarmAllWidths: false,
                );
            }

            $checked++;
            $lastCheckedId = (int) $image->id;

            if ($status === ProductImageHealthService::STATUS_OK) {
                $ok++;
            } elseif ($status === ProductImageHealthService::STATUS_PENDING) {
                $pending++;
            } elseif (in_array($status, ProductImageHealthService::BROKEN_STATUSES, true)) {
                $broken++;
            }

            if ($checked % 25 === 0) {
                gc_collect_cycles();
            }
        }

        $remaining = $lastCheckedId > 0
            ? (clone $baseQuery)->where('id', '>', $lastCheckedId)->count()
            : 0;
        $missingCount = Product::query()->doesntHave('images')->count();
        if ($checked > 0) {
            app(StorefrontPageCache::class)->invalidate();
        }

        $message = "Audited {$checked} image record(s): {$ok} ok, {$broken} broken/missing file, {$missingCount} product(s) without images.";
        if ($remaining > 0) {
            $message .= " {$remaining} remaining in queue.";
        }

        if ($request->expectsJson()) {
            return response()->json([
                'checked' => $checked,
                'ok' => $ok,
                'broken' => $broken,
                'pending' => $pending,
                'remote_fetched' => $remoteFetched,
                'remaining' => $remaining,
                'total_target' => $totalTarget,
                'next_after_id' => $lastCheckedId,
                'stopped_early' => $stoppedEarly,
                'missing_products' => $missingCount,
                'status' => $message,
            ]);
        }

        return back()->with('status', $message);
    }

    /* ------------------------------------------------------------------ */
    /** Serialize a product row for the admin catalog list. */
    private function serializeIndexRow(Product $product, ProductPricingService $pricingService, ?ProductImageHealthService $healthService = null): array
    {
        $isDropship = $product->source_type === 'dropshipping' || $product->supplierLinks->contains('product_created_by_integration', true);
        $imageHealth = ($healthService ?? app(ProductImageHealthService::class))->summarizeProduct($product);

        return [
            'id' => $product->id, 'name' => $product->name, 'sku' => $product->sku, 'brand' => $product->brand,
            'url_key' => $product->url_key, 'is_published' => $product->is_published,
            'price' => $product->sale_price ?? $product->regular_price, 'regular_price' => $product->regular_price, 'sale_price' => $product->sale_price,
            'discount_percent' => $product->discount_percent,
            ...$pricingService->inventoryDetails($product),
            'stock_quantity' => (int) $product->stock_quantity,
            'supplier_stock_quantity' => $isDropship ? (int) $product->stock_quantity : null,
            'local_stock_quantity' => ($isDropship ? 0 : (int) $product->stock_quantity) + (int) $product->sourced_stock_quantity,
            ...$product->only(['allow_backorder', 'sourced_stock_quantity', 'available_stock_quantity', 'can_order', 'availability_label', 'hide_stock_quantity', 'is_featured', 'is_new_arrival', 'is_best_seller', 'is_flash_sale', 'is_free_shipping']),
            'has_variants' => $product->variants_count > 0,
            'variants_count' => (int) $product->variants_count,
            'images_count' => (int) $product->images_count,
            'has_video' => filled($product->youtube_video_url) || filled($product->facebook_video_url) || filled($product->video_path),
            'image_health' => $imageHealth,
            'has_seo' => trim((string) $product->meta_title) !== '' && trim((string) $product->meta_description) !== '',
            'image_url' => $product->imageUrl(),
            'category' => $product->category ? ['name' => $product->category->name] : null,
            'supplier' => $product->supplier?->name ?: $product->supplierLinks->first()?->supplierProduct?->supplier?->name,
            'supplier_code' => $product->supplierLinks->first()?->supplierProduct?->product_code ?: $product->supplierLinks->first()?->supplierProduct?->supplier_product_id,
            'supplier_product_id' => $product->supplierLinks->first()?->supplierProduct?->supplier_product_id,
            'supplier_account_code' => $product->supplier?->supplier_code ?: $product->supplierLinks->first()?->supplierProduct?->supplier?->supplier_code,
            'source_type' => $product->source_type ?: ($product->supplierLinks->isNotEmpty() ? 'dropshipping' : 'manual'),
            'updated_at' => $product->updated_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
        ];
    }

    /** Extract standard and custom variant payloads for product edit or duplication forms. */
    private function variantGroups(Product $product, bool $forDuplicate = false): array
    {
        $mapOption = fn ($v) => [
            'id' => $forDuplicate ? null : $v->id,
            'type' => $v->type,
            'value' => $v->value,
            'color_code' => $v->color_code,
            'price_delta' => $v->price_delta,
            'stock' => $forDuplicate ? 0 : $v->stock,
            'image_path' => $forDuplicate ? '' : $v->image_path,
        ];

        $variants = $product->variants->map($mapOption)->values();
        $customGroups = $product->variants
            ->whereNotIn('type', ['Size', 'Color'])
            ->groupBy('type')
            ->map(fn ($items, $type) => [
                'name' => $type,
                'options' => $items->map($mapOption)->values(),
            ])
            ->values();

        return [$variants, $customGroups];
    }

    private function sanitizeProductData(array $data, ?Request $request = null, ?Product $product = null): array
    {
        $isVariable = ($data['product_type'] ?? '') === 'variable';

        unset(
            $data['product_type'],
            $data['save_action'],
            $data['spec_labels'],
            $data['spec_values'],
            $data['size_variants'],
            $data['color_variants'],
            $data['weight_variants'],
            $data['custom_variant_groups'],
            $data['images'],
            $data['images_b64'],
            $data['images_name'],
            $data['make_uploaded_primary'],
            $data['replace_broken_images']
        );

        $data['sale_price'] = array_key_exists('sale_price', $data)
            ? (($data['sale_price'] !== null && trim((string) $data['sale_price']) !== '') ? (float) $data['sale_price'] : null)
            : $product?->sale_price;

        $regularPrice = (float) ($data['regular_price'] ?? $product?->regular_price ?? 0);
        $stockQuantity = max(0, (int) ($data['stock_quantity'] ?? $product?->stock_quantity ?? 0));

        // For variable products: calculate total variant stock if not explicitly set
        if ($isVariable && $request) {
            $totalVarStock = 0;
            $hasVarStock = false;
            foreach (['color_variants', 'size_variants', 'weight_variants'] as $k) {
                foreach ($request->input($k, []) as $r) {
                    if (! empty($r['value'])) {
                        $totalVarStock += max(0, (int) ($r['stock'] ?? 0));
                        $hasVarStock = true;
                    }
                }
            }
            foreach ($request->input('custom_variant_groups', []) as $g) {
                foreach ($g['options'] ?? [] as $opt) {
                    if (! empty($opt['value'])) {
                        $totalVarStock += max(0, (int) ($opt['stock'] ?? 0));
                        $hasVarStock = true;
                    }
                }
            }
            if ($hasVarStock && $stockQuantity === 0) {
                $stockQuantity = $totalVarStock;
            }
        }

        $data['regular_price'] = $regularPrice;
        $data['stock_quantity'] = $stockQuantity;

        foreach (['sku', 'brand', 'unit', 'short_description', 'description', 'meta_title', 'meta_description', 'meta_keywords'] as $field) {
            if (isset($data[$field])) {
                $trimmed = trim((string) $data[$field]);
                if ($trimmed !== '' && in_array($field, ['short_description', 'description'], true)) {
                    $trimmed = (string) \App\Support\HtmlSanitizer::sanitize($trimmed);
                }
                $data[$field] = $trimmed !== '' ? $trimmed : null;
            }
        }

        return $data;
    }

    private function supplierOptions(?int $currentSupplierId = null): array
    {
        return DropshipSupplier::withTrashed()->where(fn ($query) => $query->whereNull('deleted_at')->when($currentSupplierId, fn ($query) => $query->orWhere('id', $currentSupplierId)))
            ->orderByDesc('is_active')
            ->orderBy('name')
            ->get(['id', 'name', 'key', 'supplier_code', 'supplier_type', 'is_active', 'deleted_at'])
            ->map(fn (DropshipSupplier $supplier): array => [
                'id' => $supplier->id,
                'name' => $supplier->name,
                'key' => $supplier->key,
                'supplier_code' => $supplier->supplier_code ?: 'SUP-'.str_pad((string) $supplier->id, 5, '0', STR_PAD_LEFT),
                'supplier_type' => $supplier->supplier_type,
                'is_active' => $supplier->is_active && ! $supplier->trashed(),
            ])->values()->all();
    }

    private function validateSupplierAssignment(?int $supplierId, bool $lock = false): void
    {
        if ($supplierId === null) {
            return;
        }
        $supplier = DropshipSupplier::query()->when($lock, fn ($query) => $query->lockForUpdate())->find($supplierId);
        if (! $supplier || ! $supplier->is_active) {
            throw ValidationException::withMessages(['supplier_id' => 'Select an active supplier.']);
        }
    }

    private function assignmentContext(Product $product): array
    {
        $product->loadMissing('supplierLinks.supplierProduct.supplier:id,name,key,supplier_code');
        $integrationLinks = $product->supplierLinks->filter(fn ($link) => $link->supplierProduct !== null && $link->product_created_by_integration);
        $allLinks = $product->supplierLinks->filter(fn ($link) => $link->supplierProduct !== null);
        $primaryLink = $integrationLinks->first() ?? $allLinks->first();
        $supplierIds = $integrationLinks->pluck('supplierProduct.supplier_id')->unique()->values();
        $conflict = $integrationLinks->count() > 1 || ($supplierIds->isNotEmpty() && $product->supplier_id !== null && (int) $product->supplier_id !== (int) $supplierIds->first());
        $source = $primaryLink?->supplierProduct;

        return [
            'locked' => $integrationLinks->isNotEmpty(),
            'has_link' => $primaryLink !== null,
            'supplier_id' => $supplierIds->first() ?? $source?->supplier_id,
            'conflict' => $conflict,
            'integration' => $source?->supplier?->name,
            'supplier_code' => $source?->supplier?->supplier_code,
            'external_product_id' => $source?->supplier_product_id,
            'external_product_code' => $source?->product_code,
            'sync_status' => $primaryLink?->sync_status,
            'stock_source' => $integrationLinks->isNotEmpty() ? 'Supplier-managed availability' : 'Local inventory',
        ];
    }

    /**
     * Persist optional admin edits to the product's external supplier ID (`supplier_product_id`)
     * and supplier product code (`product_code`) inside an already-locked transaction.
     */
    private function syncSupplierProductReference(Product $product, array $data, ?\App\Models\User $actor): void
    {
        $hasExternalId = array_key_exists('external_product_id', $data);
        $hasCode = array_key_exists('supplier_product_code', $data);
        if (! $hasExternalId && ! $hasCode) {
            return;
        }

        $nextExternalId = $hasExternalId ? trim((string) ($data['external_product_id'] ?? '')) : null;
        $nextCode = $hasCode ? trim((string) ($data['supplier_product_code'] ?? '')) : null;

        $primaryLink = $product->supplierLinks()
            ->where('product_created_by_integration', true)
            ->orderBy('id')
            ->lockForUpdate()
            ->first()
            ?? $product->supplierLinks()->orderBy('id')->lockForUpdate()->first();

        if ($primaryLink !== null) {
            $sourceRow = DropshipSupplierProduct::query()->lockForUpdate()->find($primaryLink->supplier_product_row_id);
            if ($sourceRow === null) {
                return;
            }

            $resolvedExternalId = $nextExternalId !== null ? $nextExternalId : (string) $sourceRow->supplier_product_id;
            if ($hasExternalId && $resolvedExternalId === '') {
                throw ValidationException::withMessages([
                    'external_product_id' => 'External product ID cannot be empty for a supplier-linked product.',
                ]);
            }

            $resolvedCode = $hasCode ? ($nextCode !== '' ? $nextCode : null) : $sourceRow->product_code;
            if ($resolvedExternalId === (string) $sourceRow->supplier_product_id && $resolvedCode === $sourceRow->product_code) {
                return;
            }

            if ($resolvedExternalId !== (string) $sourceRow->supplier_product_id) {
                $collision = DropshipSupplierProduct::query()
                    ->where('supplier_id', $sourceRow->supplier_id)
                    ->where('supplier_product_id', $resolvedExternalId)
                    ->whereKeyNot($sourceRow->id)
                    ->exists();
                if ($collision) {
                    throw ValidationException::withMessages([
                        'external_product_id' => "External product ID \"{$resolvedExternalId}\" already exists for this supplier. Use Re-link & Sync in Dropshipping instead.",
                    ]);
                }
            }

            $before = [
                'supplier_product_row_id' => $sourceRow->id,
                'external_product_id' => $sourceRow->supplier_product_id,
                'product_code' => $sourceRow->product_code,
            ];

            $sourceRow->forceFill([
                'supplier_product_id' => $resolvedExternalId,
                'product_code' => $resolvedCode,
            ])->save();

            SupplierAudit::create([
                'supplier_id' => $sourceRow->supplier_id,
                'actor_id' => $actor?->id,
                'actor_name' => $actor?->name,
                'event' => 'supplier_product_reference_updated',
                'before' => $before,
                'after' => [
                    'supplier_product_row_id' => $sourceRow->id,
                    'external_product_id' => $resolvedExternalId,
                    'product_code' => $resolvedCode,
                ],
                'metadata' => ['product_id' => $product->id],
                'created_at' => now(),
            ]);

            return;
        }

        if (($nextExternalId ?? '') === '' && ($nextCode ?? '') === '') {
            return;
        }

        if (! $product->supplier_id) {
            throw ValidationException::withMessages([
                'external_product_id' => 'Select a supplier before saving an external product ID or supplier code.',
            ]);
        }

        $resolvedExternalId = ($nextExternalId !== null && $nextExternalId !== '') ? $nextExternalId : (string) $nextCode;
        $resolvedCode = ($nextCode !== null && $nextCode !== '') ? $nextCode : null;

        $existingSource = DropshipSupplierProduct::query()
            ->where('supplier_id', $product->supplier_id)
            ->where('supplier_product_id', $resolvedExternalId)
            ->lockForUpdate()
            ->first();

        if ($existingSource !== null) {
            $existingLink = $existingSource->productLink()->lockForUpdate()->first();
            if ($existingLink !== null && $existingLink->product_id !== null && (int) $existingLink->product_id !== (int) $product->id) {
                throw ValidationException::withMessages([
                    'external_product_id' => "External product ID \"{$resolvedExternalId}\" is already linked to another product.",
                ]);
            }

            if ($resolvedCode !== null && $existingSource->product_code !== $resolvedCode) {
                $existingSource->forceFill(['product_code' => $resolvedCode])->save();
            }
            $sourceRow = $existingSource;
        } else {
            $sourceRow = DropshipSupplierProduct::create([
                'supplier_id' => $product->supplier_id,
                'supplier_product_id' => $resolvedExternalId,
                'product_code' => $resolvedCode,
                'name' => $product->name,
                'currency' => 'BDT',
                'raw_payload' => ['source' => 'manual_product_edit'],
                'fetched_at' => now(),
            ]);
        }

        DropshipProductLink::updateOrCreate(
            ['supplier_product_row_id' => $sourceRow->id],
            ['product_id' => $product->id, 'sync_status' => 'disabled', 'product_created_by_integration' => false]
        );

        SupplierAudit::create([
            'supplier_id' => $product->supplier_id,
            'actor_id' => $actor?->id,
            'actor_name' => $actor?->name,
            'event' => 'supplier_product_reference_updated',
            'before' => ['external_product_id' => null, 'product_code' => null],
            'after' => [
                'supplier_product_row_id' => $sourceRow->id,
                'external_product_id' => $resolvedExternalId,
                'product_code' => $resolvedCode,
            ],
            'metadata' => ['product_id' => $product->id],
            'created_at' => now(),
        ]);
    }

    private function normalizeSpecifications(Request $request): array
    {
        $labels = $request->input('spec_labels', []);
        $values = $request->input('spec_values', []);
        if (! is_array($labels) || ! is_array($values)) {
            return [];
        }

        $rows = [];
        foreach ($labels as $i => $label) {
            $label = trim((string) $label);
            $value = trim((string) ($values[$i] ?? ''));
            if ($label === '' && $value === '') {
                continue;
            }
            $rows[] = [
                'label' => $label,
                'value' => $value,
            ];
        }

        return $rows;
    }

    private function applyFlags(Request $request, array &$data, ?Product $product = null): void
    {
        $data['is_published'] = $request->boolean('is_published');
        $data['is_featured'] = $request->boolean('is_featured');
        $data['is_new_arrival'] = $request->boolean('is_new_arrival');
        $data['is_best_seller'] = $request->boolean('is_best_seller');
        $data['is_flash_sale'] = $request->boolean('is_flash_sale');
        $data['is_free_shipping'] = $request->boolean('is_free_shipping');

        if ($data['is_flash_sale']) {
            $wasFlash = $product?->is_flash_sale ?? false;
            if (! $wasFlash) {
                $data['flash_sale_position'] = (int) Product::where('is_flash_sale', true)->max('flash_sale_position') + 1;
            }
        } else {
            $data['flash_sale_position'] = 0;
        }
    }

    private function skuConfigSummary(): array
    {
        $config = app(SkuConfigurationService::class)->config();

        return [
            'enabled' => (bool) ($config['enabled'] ?? false),
            'components' => $config['components'] ?? [],
            'separator' => $config['separator'] ?? '-',
            'case' => $config['case'] ?? 'upper',
        ];
    }

    private function syncVariants(Product $product, Request $request): void
    {
        $existing = $product->variants()->orderBy('id')->get();
        $existingById = $existing->keyBy('id');
        $previousImagePaths = $existing
            ->pluck('image_path')
            ->filter(fn ($path) => is_string($path) && trim($path) !== '')
            ->unique()
            ->values()
            ->all();

        if ($request->input('product_type') === 'simple') {
            $product->variants()->delete();
            if ($previousImagePaths !== []) {
                DB::afterCommit(static fn () => app(MediaLifecycleService::class)->releaseMany($previousImagePaths));
            }

            return;
        }

        $pos = 0;
        $retainedIds = [];

        foreach (['Color' => 'color_variants', 'Size' => 'size_variants', 'Weight' => 'weight_variants'] as $type => $field) {
            foreach (collect($request->input($field, [])) as $i => $row) {
                $variant = $this->storeVariantRow($product, $type, (array) $row, strtolower($type).'_'.$i, $pos, $type === 'Color', $existing, $existingById, $retainedIds);
                if ($variant) {
                    $retainedIds[] = (int) $variant->id;
                }
            }
        }

        foreach (collect($request->input('custom_variant_groups', [])) as $gIndex => $group) {
            $groupName = trim((string) ($group['name'] ?? ''));
            if ($groupName === '') {
                continue;
            }

            foreach (collect($group['options'] ?? []) as $optIndex => $opt) {
                $variant = $this->storeVariantRow($product, $groupName, (array) $opt, "custom_{$gIndex}_{$optIndex}", $pos, false, $existing, $existingById, $retainedIds);
                if ($variant) {
                    $retainedIds[] = (int) $variant->id;
                }
            }
        }

        if ($retainedIds === []) {
            $product->variants()->delete();
        } else {
            $product->variants()->whereNotIn('id', $retainedIds)->delete();
        }

        $currentImagePaths = $product->variants()
            ->whereNotNull('image_path')
            ->where('image_path', '!=', '')
            ->pluck('image_path')
            ->unique()
            ->values()
            ->all();
        $removedPaths = array_values(array_diff($previousImagePaths, $currentImagePaths));
        if ($removedPaths !== []) {
            DB::afterCommit(static fn () => app(MediaLifecycleService::class)->releaseMany($removedPaths));
        }
    }

    /**
     * @param  \Illuminate\Support\Collection<int, ProductVariant>  $existing
     * @param  \Illuminate\Support\Collection<int, ProductVariant>  $existingById
     * @param  list<int>  $retainedIds
     */
    private function storeVariantRow(
        Product $product,
        string $type,
        array $row,
        string $fallbackPrefix,
        int &$position,
        bool $includeColor,
        $existing,
        $existingById,
        array $retainedIds
    ): ?ProductVariant {
        $val = trim((string) ($row['value'] ?? ''));
        if ($val === '') {
            return null;
        }

        $imagePath = ! empty($row['image_path']) ? trim((string) $row['image_path']) : null;
        if (! empty($row['image_b64'])) {
            $name = (string) ($row['image_name'] ?? ($fallbackPrefix.'.jpg'));
            $decoded = PublicUploader::decodeBase64Payload((string) $row['image_b64'], $name, 'variant_image');
            if ($decoded) {
                $imagePath = PublicUploader::storeBytes($decoded[0], 'products/variants', $decoded[1], 'variant_image');
            }
        }

        $attributes = [
            'type' => $type,
            'value' => $val,
            'color_code' => $includeColor && ! empty($row['color_code']) ? trim((string) $row['color_code']) : null,
            'price_delta' => (float) ($row['price_delta'] ?? 0),
            'stock' => max(0, (int) ($row['stock'] ?? 0)),
            'image_path' => $imagePath,
            'position' => $position++,
        ];

        $matched = null;
        $requestedId = (int) ($row['id'] ?? 0);
        if ($requestedId > 0 && ! in_array($requestedId, $retainedIds, true)) {
            $candidate = $existingById->get($requestedId);
            if ($candidate && mb_strtolower((string) $candidate->type) === mb_strtolower($type)) {
                $matched = $candidate;
            }
        }

        if (! $matched) {
            $matched = $existing->first(function (ProductVariant $candidate) use ($type, $val, $retainedIds): bool {
                return ! in_array((int) $candidate->id, $retainedIds, true)
                    && mb_strtolower(trim((string) $candidate->type)) === mb_strtolower($type)
                    && mb_strtolower(trim((string) $candidate->value)) === mb_strtolower($val);
            });
        }

        if ($matched) {
            $matched->update($attributes);

            return $matched;
        }

        return ProductVariant::create([
            'product_id' => $product->id,
            ...$attributes,
        ]);
    }

    /** Format product gallery images with live broken/missing status for the Edit page and JSON uploader. */
    /** @return list<array<string, mixed>> */
    private function serializeEditImages(Product $product): array
    {
        $healthService = app(ProductImageHealthService::class);
        $product->loadMissing('images');

        return $product->images->map(function (ProductImage $img) use ($healthService): array {
            $rawStatus = (string) ($img->health_status ?: ProductImageHealthService::STATUS_PENDING);
            $isBroken = in_array($rawStatus, ProductImageHealthService::BROKEN_STATUSES, true);
            $error = $img->health_error;
            if (! $isBroken) {
                $classified = $healthService->classifyPath($img->path);
                if (in_array($classified['status'], ProductImageHealthService::BROKEN_STATUSES, true)) {
                    $isBroken = true;
                    $rawStatus = $classified['status'];
                    $error = $error ?: $classified['error'];
                }
            }

            return [
                'id' => $img->id,
                'path' => $img->path,
                'alt' => $img->alt,
                'is_primary' => (bool) $img->is_primary,
                'health_status' => $rawStatus,
                'health_error' => $error,
                'is_broken' => $isBroken,
            ];
        })->values()->all();
    }

    /** Log unexpected persistence/upload exceptions and convert them into explicit user-facing messages. */
    private function productSaveFailure(\Throwable $e, string $actionLabel, ?int $productId, ?int $actorId, string $errorField = 'images'): ValidationException
    {
        $ref = strtoupper(substr(bin2hex(random_bytes(3)), 0, 6));
        Log::error("Product {$actionLabel} failed [#{$ref}]", [
            'product_id' => $productId,
            'user_id' => $actorId,
            'exception' => $e::class,
            'message' => $e->getMessage(),
        ]);

        $lower = mb_strtolower($e->getMessage());
        $hint = match (true) {
            str_contains($lower, 'permission') || str_contains($lower, 'writable') || str_contains($lower, 'mkdir') || str_contains($lower, 'failed to open stream') => 'Upload folder public/uploads/products is not writable on the server (check chmod 775).',
            str_contains($lower, 'memory') => 'Server PHP memory limit reached while processing the image. Try a smaller JPG or WebP file.',
            str_contains($lower, 'no space') || str_contains($lower, 'disk full') => 'Server disk space is full. Free storage space and retry.',
            str_contains($lower, 'gd') || str_contains($lower, 'webp') || str_contains($lower, 'imagecreate') => 'The server image library could not decode this image. Re-save as a standard JPG or PNG and retry.',
            $e instanceof \Illuminate\Database\QueryException => 'Database error while saving product records. Verify SKU/fields and retry.',
            default => trim((string) preg_replace('/\s+/', ' ', strip_tags(mb_substr($e->getMessage(), 0, 140)))) ?: 'Unexpected server error.',
        };

        return ValidationException::withMessages([
            $errorField => "Unable to {$actionLabel}: {$hint} (Ref: #{$ref})",
        ]);
    }

    private function storeImages(Product $product, Request $request): void
    {
        $paths = PublicUploader::storeManyFromRequest($request, 'images', 'products');
        if ($paths === []) {
            return;
        }

        $healthService = app(ProductImageHealthService::class);
        $replaceBroken = $request->boolean('replace_broken_images');
        $makePrimary = $request->boolean('make_uploaded_primary');

        if ($replaceBroken) {
            $brokenIds = [];
            $brokenPaths = [];
            foreach ($product->images()->get(['id', 'path', 'health_status']) as $existing) {
                $status = (string) ($existing->health_status ?: ProductImageHealthService::STATUS_PENDING);
                $isBroken = in_array($status, ProductImageHealthService::BROKEN_STATUSES, true)
                    || in_array($healthService->classifyPath($existing->path)['status'], ProductImageHealthService::BROKEN_STATUSES, true);
                if ($isBroken) {
                    $brokenIds[] = (int) $existing->id;
                    $brokenPaths[] = (string) $existing->path;
                }
            }
            if ($brokenIds !== []) {
                ProductImage::query()->whereIn('id', $brokenIds)->delete();
                DB::afterCommit(static fn () => app(MediaLifecycleService::class)->releaseMany($brokenPaths, ['product_image_ids' => $brokenIds]));
            }
        }

        $currentPrimary = $product->images()->where('is_primary', true)->first(['id', 'path', 'health_status']);
        $primaryIsHealthy = $currentPrimary !== null
            && ! in_array((string) $currentPrimary->health_status, ProductImageHealthService::BROKEN_STATUSES, true)
            && ! in_array($healthService->classifyPath($currentPrimary->path)['status'], ProductImageHealthService::BROKEN_STATUSES, true);

        if ($makePrimary || ($currentPrimary !== null && ! $primaryIsHealthy)) {
            $product->images()->where('is_primary', true)->update(['is_primary' => false]);
            $hasPrimary = false;
        } else {
            $hasPrimary = $currentPrimary !== null;
        }

        $position = (int) $product->images()->max('position');

        foreach ($paths as $path) {
            ProductImage::create([
                'product_id' => $product->id,
                'path' => $path,
                'alt' => mb_substr((string) $product->name, 0, 250),
                'is_primary' => ! $hasPrimary,
                'position' => ++$position,
                'health_status' => ProductImageHealthService::STATUS_OK,
                'health_checked_at' => now(),
                'health_error' => null,
            ]);
            $hasPrimary = true;
        }
    }

    private function deletePublicUpload(?string $path): void
    {
        PublicUploader::delete($path);
    }
}
