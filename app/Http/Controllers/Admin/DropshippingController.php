<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Jobs\Dropshipping\StartImportedProductSync;
use App\Jobs\Dropshipping\StartSupplierCatalogSync;
use App\Jobs\Dropshipping\StartSupplierPriceStockSync;
use App\Jobs\Dropshipping\SyncImportedProductItem;
use App\Jobs\Dropshipping\SyncSupplierCatalogPage;
use App\Jobs\Dropshipping\TestSupplierConnection;
use App\Models\Category;
use App\Models\DropshipDriverProfile;
use App\Models\DropshipProductLink;
use App\Models\DropshipSupplier;
use App\Models\DropshipSupplierCategory;
use App\Models\DropshipSupplierProduct;
use App\Models\DropshipSupplierVariant;
use App\Models\DropshipSyncRun;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use App\Models\SupplierAudit;
use App\Services\Dropshipping\CategoryMapper;
use App\Services\Dropshipping\PricingEngine;
use App\Services\Dropshipping\ProductImportResult;
use App\Services\Dropshipping\ProductImportService;
use App\Services\Dropshipping\SupplierAssociationService;
use App\Services\Dropshipping\SupplierImageCleanupService;
use App\Services\Dropshipping\SupplierOwnershipException;
use App\Services\Dropshipping\SupplierProductImageResolver;
use App\Services\Dropshipping\SupplierRegistry;
use App\Services\Dropshipping\SupplierVariantAutoMapper;
use App\Services\Dropshipping\Support\SyncRunState;
use App\Services\Dropshipping\SyncRunService;
use App\Services\StorageDiagnosticsService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Throwable;

class DropshippingController extends Controller
{
    public function index(Request $request, SupplierRegistry $registry)
    {
        $suppliers = DropshipSupplier::query()->withIntegration()
            ->withCount([
                'products', 'syncRuns', 'categories', 'categoryMappings', 'variants',
                'variants as mapped_variants_count' => fn ($query) => $query->whereHas('variantLink'),
                'products as imported_products_count' => fn ($query) => $query->whereHas('productLink', fn ($link) => $link->where('product_created_by_integration', true)->whereHas('product')),
                'products as published_products_count' => fn ($query) => $query->whereHas('productLink', fn ($link) => $link->where('product_created_by_integration', true)->whereHas('product', fn ($product) => $product->where('is_published', true))),
            ])
            ->latest('id')
            ->get()
            ->map(fn (DropshipSupplier $supplier): array => [
                'id' => $supplier->id,
                'key' => $supplier->key,
                'name' => $supplier->name,
                'supplier_type' => $supplier->supplier_type,
                'driver_key' => $supplier->driver_key,
                'base_url' => $supplier->base_url,
                'is_active' => $supplier->is_active,
                'last_connection_status' => $supplier->last_connection_status,
                'last_connection_message' => $supplier->last_connection_message,
                'last_connection_tested_at' => $supplier->last_connection_tested_at?->toIso8601String(),
                'last_connection_success_at' => $supplier->last_connection_success_at?->toIso8601String(),
                'capabilities' => $supplier->capabilities ?? [],
                'price_field_mapping' => $supplier->price_field_mapping ?? [],
                'pricing_rules' => $supplier->pricing_rules ?? [],
                'categories_count' => $supplier->categories_count,
                'category_mappings_count' => $supplier->category_mappings_count,
                'variants_count' => $supplier->variants_count,
                'mapped_variants_count' => $supplier->mapped_variants_count,
                'products_count' => $supplier->products_count,
                'imported_products_count' => $supplier->imported_products_count,
                'published_products_count' => $supplier->published_products_count,
                'sync_runs_count' => $supplier->sync_runs_count,
            ])
            ->values();

        return Inertia::render('Admin/Dropshipping/Index', [
            'suppliers' => $suppliers,
            'unconnected_suppliers' => DropshipSupplier::query()->where('is_active', true)->where('supplier_type', 'dropshipping')
                ->where(fn ($query) => $query->whereNull('driver_key')->orWhereIn('driver_key', ['', 'manual']))
                ->orderBy('name')->get(['id', 'name', 'supplier_code', 'supplier_type']),
            'available_drivers' => $registry->driverKeys(),
            'selected_supplier_id' => $this->selectedSupplierId($request),
        ]);
    }

    private function selectedSupplierId(Request $request, bool $allowAll = false): ?int
    {
        $value = $request->query('supplier_id');
        if ($allowAll && (string) $value === '0') {
            return null;
        }
        if ($value !== null && $value !== '') {
            $data = $request->validate(['supplier_id' => ['integer', 'min:1']]);
            $supplier = DropshipSupplier::query()->withIntegration()->find($data['supplier_id']);
            if (! $supplier) {
                throw ValidationException::withMessages(['supplier_id' => 'Select a configured dropshipping supplier.']);
            }

            return $supplier->id;
        }
        $suppliers = DropshipSupplier::query()->withIntegration()->orderByDesc('is_active')->orderBy('id')->pluck('id');

        return $allowAll ? null : $suppliers->first();
    }

    public function syncRuns(Request $request)
    {
        $search = trim($request->string('q')->toString());
        $supplierId = $request->integer('supplier_id') ?: null;
        $runs = DropshipSyncRun::query()
            ->with([
                'supplier:id,name,key',
                'items' => fn ($query) => $query->where('status', 'failed')->select(['id', 'sync_run_id', 'item_key', 'status', 'error_summary'])->limit(10),
            ])
            ->when($supplierId, fn ($query) => $query->where('supplier_id', $supplierId))
            ->when($search !== '', fn ($query) => $query->whereHas('supplier', fn ($supplierQuery) => $supplierQuery->where('name', 'like', "%{$search}%")->orWhere('key', 'like', "%{$search}%")))
            ->latest('id')->paginate(50)->withQueryString();

        return Inertia::render('Admin/Dropshipping/SyncRuns', [
            'runs' => $runs->through(fn (DropshipSyncRun $run): array => [
                'id' => $run->id, 'supplier_id' => $run->supplier_id,
                'supplier' => $run->supplier ? ['name' => $run->supplier->name, 'key' => $run->supplier->key] : null,
                'type' => $run->type, 'status' => $run->status, 'total_items' => $run->total_items,
                'processed_items' => $run->processed_items, 'success_items' => $run->success_items,
                'failed_items' => $run->failed_items,
                'error_summary' => $run->error_summary ?: $run->items->first(fn ($item) => ! empty($item->error_summary))?->error_summary,
                'failed_items_list' => $run->items->map(fn ($item) => [
                    'id' => $item->id,
                    'key' => $item->item_key,
                    'error' => $item->error_summary,
                ])->values()->all(),
                'started_at' => $run->started_at?->toIso8601String(),
                'finished_at' => $run->finished_at?->toIso8601String(),
            ]),
            'suppliers' => DropshipSupplier::query()->withIntegration()->orderBy('name')->get(['id', 'name', 'key']),
            'filters' => ['q' => $search, 'supplier_id' => $supplierId],
        ]);
    }

    public function supplierProducts(Request $request, PricingEngine $pricing, SupplierProductImageResolver $imageResolver)
    {
        $supplierId = $this->selectedSupplierId($request, true);
        $stockFilter = $request->string('stock')->toString();
        $stockOperator = $request->string('stock_operator')->toString();
        $stockValue = $request->input('stock_value');
        $categoryFilter = $request->string('category')->toString();
        $search = trim($request->string('q')->toString());
        $importStatusFilter = $request->string('status')->toString();
        if ($importStatusFilter === '') {
            $importStatusFilter = $request->string('import_status')->toString();
        }
        $requestedPerPage = $request->input('per_page', 100);
        $perPage = is_numeric($requestedPerPage) && in_array((int) $requestedPerPage, [25, 50, 100], true)
            ? (int) $requestedPerPage
            : 100;
        $orderBy = $this->dropshippingProductOrder($request->string('order_by')->toString());

        $productQuery = DropshipSupplierProduct::query()
            ->when($supplierId, fn ($query) => $query->where('supplier_id', $supplierId))
            ->when($search !== '', fn ($query) => $query->where(function ($searchQuery) use ($search) {
                $searchQuery->where('name', 'like', "%{$search}%")
                    ->orWhere('supplier_product_id', 'like', "%{$search}%")
                    ->orWhere('product_code', 'like', "%{$search}%")
                    ->orWhereHas('productLink.product', fn ($productQuery) => $productQuery->where('sku', 'like', "%{$search}%"))
                    ->orWhereHas('variants', fn ($variantQuery) => $variantQuery->where('sku', 'like', "%{$search}%"));
            }))
            ->when($stockFilter === 'positive', fn ($query) => $query->where('stock_qty', '>', 0))
            ->when($categoryFilter !== '', fn ($query) => $query->where('supplier_category_key', $categoryFilter))
            ->when(in_array($stockOperator, ['gt', 'lt', 'eq'], true) && is_numeric($stockValue), function ($query) use ($stockOperator, $stockValue) {
                $operator = ['gt' => '>', 'lt' => '<', 'eq' => '='][$stockOperator];
                $query->where('stock_qty', $operator, (float) $stockValue);
            })
            ->when($importStatusFilter === 'imported', fn ($query) => $query->has('productLink'))
            ->when($importStatusFilter === 'not_imported', fn ($query) => $query->doesntHave('productLink'));

        match ($orderBy) {
            'oldest' => $productQuery->oldest('id'),
            'name_asc' => $productQuery->orderBy('name')->orderBy('id'),
            'name_desc' => $productQuery->orderByDesc('name')->orderByDesc('id'),
            'price_asc' => $productQuery->orderBy('cost_price')->orderBy('id'),
            'price_desc' => $productQuery->orderByDesc('cost_price')->orderByDesc('id'),
            'stock_asc' => $productQuery->orderBy('stock_qty')->orderBy('id'),
            'stock_desc' => $productQuery->orderByDesc('stock_qty')->orderByDesc('id'),
            default => $productQuery->latest('id'),
        };

        $products = $productQuery
            ->with(['supplier:id,name,key,pricing_rules', 'productLink.product:id,name,sku,is_published', 'variants:id,supplier_product_row_id,sku'])
            ->paginate($perPage)
            ->withQueryString();

        $productRows = $products->getCollection()
            ->map(function (DropshipSupplierProduct $product) use ($pricing, $imageResolver): array {
                $price = $pricing->calculate(
                    $product->cost_price,
                    $product->max_price,
                    $product->supplier->pricing_rules ?? []
                );

                return [
                    'id' => $product->id,
                    'supplier' => $product->supplier ? ['name' => $product->supplier->name, 'key' => $product->supplier->key] : null,
                    'supplier_product_id' => $product->supplier_product_id,
                    'image_url' => $imageResolver->resolve($product->raw_payload ?? [])[0] ?? null,
                    'product_code' => $product->product_code ?: $product->supplier_product_id,
                    'variant_skus' => $product->variants->pluck('sku')->filter()->values()->all(),
                    'name' => $product->name,
                    'category' => $product->supplier_category_key,
                    'currency' => $product->currency,
                    'cost_price' => $product->cost_price,
                    'max_price' => $product->max_price,
                    'calculated_selling' => $price->rawSellingPrice ?? $price->targetSellingPrice,
                    'calculated_minimum' => $price->calculatedMinimumPrice ?? $price->minimumPrice,
                    'calculated_maximum' => $price->calculatedMaximumPrice ?? $price->ceilingPrice,
                    'calculated_discounted' => $price->finalSalePrice,
                    'stock_qty' => $product->stock_qty,
                    'is_available' => $product->is_available,
                    'linked_product' => $product->productLink?->product ? [
                        'id' => $product->productLink->product->id,
                        'name' => $product->productLink->product->name,
                        'sku' => $product->productLink->product->sku,
                        'is_published' => $product->productLink->product->is_published,
                    ] : null,
                    'fetched_at' => $product->fetched_at?->toIso8601String(),
                ];
            })->values();

        return Inertia::render('Admin/Dropshipping/SupplierProducts', [
            'selected_supplier_id' => $supplierId,
            'products' => $productRows,
            'stock_filter' => $stockFilter === 'positive' ? 'positive' : 'all',
            'stock_operator' => in_array($stockOperator, ['gt', 'lt', 'eq'], true) ? $stockOperator : '',
            'stock_value' => is_numeric($stockValue) ? (string) $stockValue : '',
            'category_filter' => $categoryFilter,
            'search_filter' => $search,
            'status_filter' => in_array($importStatusFilter, ['imported', 'not_imported'], true) ? $importStatusFilter : '',
            'import_status_filter' => in_array($importStatusFilter, ['imported', 'not_imported']) ? $importStatusFilter : '',
            'order_by' => $orderBy,
            'categories' => DropshipSupplierProduct::query()->when($supplierId, fn ($query) => $query->where('supplier_id', $supplierId))->whereNotNull('supplier_category_key')->distinct()->orderBy('supplier_category_key')->pluck('supplier_category_key')->values(),
            'pagination' => [
                'current_page' => $products->currentPage(),
                'last_page' => $products->lastPage(),
                'per_page' => $products->perPage(),
                'total' => $products->total(),
            ],
            'suppliers' => DropshipSupplier::query()->withIntegration()
                ->withCount(['products', 'variants'])
                ->latest('id')
                ->get(['id', 'name', 'key', 'is_active', 'last_connection_status', 'last_connection_message']),
        ]);
    }

    public function bulkImportSupplierProducts(Request $request, ProductImportService $imports)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:dropship_supplier_products,id'],
        ]);

        $imported = 0;
        $alreadyLinked = 0;
        $blocked = 0;

        foreach (DropshipSupplierProduct::query()->whereIn('id', $data['ids'])->get() as $supplierProduct) {
            $result = $imports->import($supplierProduct);
            $imported += $result->status === ProductImportResult::IMPORTED ? 1 : 0;
            $alreadyLinked += $result->status === ProductImportResult::ALREADY_LINKED ? 1 : 0;
            $blocked += $result->status === ProductImportResult::BLOCKED ? 1 : 0;
        }

        return back()->with('status', "Batch import complete: {$imported} imported, {$alreadyLinked} already linked, {$blocked} blocked for review.");
    }

    public function importedProducts(Request $request)
    {
        $supplierId = $this->selectedSupplierId($request, true);
        $categoryFilter = $request->string('category')->toString();
        $statusFilter = $request->string('status')->toString();
        $search = trim($request->string('q')->toString());
        $stockOperator = $request->string('stock_operator')->toString();
        $stockValue = $request->input('stock_value');
        $profitOperator = $request->string('profit_operator')->toString();
        $profitValue = $request->input('profit_value');
        $priceAdjustmentFilter = $request->string('price_adjustment')->toString();
        $requestedPerPage = $request->input('per_page', 100);
        $perPage = is_numeric($requestedPerPage) && in_array((int) $requestedPerPage, [25, 50, 100], true)
            ? (int) $requestedPerPage
            : 100;
        $orderBy = $this->dropshippingProductOrder($request->string('order_by')->toString());

        $productQuery = Product::query()
            ->whereHas('supplierLinks.supplierProduct', fn ($query) => $query
                ->when($supplierId, fn ($supplierQuery) => $supplierQuery->where('supplier_id', $supplierId))
                ->when($categoryFilter !== '', fn ($categoryQuery) => $categoryQuery->where('supplier_category_key', $categoryFilter)))
            ->when($search !== '', fn ($query) => $query->where(function ($searchQuery) use ($search) {
                $searchQuery->where('name', 'like', "%{$search}%")
                    ->orWhere('sku', 'like', "%{$search}%")
                    ->orWhereHas('supplierLinks.supplierProduct', fn ($supplierProductQuery) => $supplierProductQuery
                        ->where('supplier_product_id', 'like', "%{$search}%")
                        ->orWhere('product_code', 'like', "%{$search}%")
                        ->orWhereHas('variants', fn ($variantQuery) => $variantQuery->where('sku', 'like', "%{$search}%")));
            }))
            ->when($statusFilter === 'published', fn ($query) => $query->where('is_published', true))
            ->when($statusFilter === 'draft', fn ($query) => $query->where('is_published', false))
            ->when($priceAdjustmentFilter === 'custom', fn ($query) => $query->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery->whereNotNull('price_override')))
            ->when($priceAdjustmentFilter === 'fixed', fn ($query) => $query->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery->where('price_override->discount_mode', 'fixed')))
            ->when($priceAdjustmentFilter === 'percent', fn ($query) => $query->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery->where('price_override->discount_mode', 'percent')))
            ->when($priceAdjustmentFilter === 'regular', fn ($query) => $query->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery
                ->whereNotNull('price_override')
                ->where('price_override->regular_mode', '!=', 'none')))
            ->when($priceAdjustmentFilter === 'untracked_discount', fn ($query) => $query
                ->whereNotNull('sale_price')
                ->whereColumn('sale_price', '<', 'regular_price')
                ->whereDoesntHave('supplierLinks', fn ($linkQuery) => $linkQuery->whereNotNull('price_override')))
            ->when($priceAdjustmentFilter === 'none', fn ($query) => $query->whereDoesntHave('supplierLinks', fn ($linkQuery) => $linkQuery->whereNotNull('price_override')))
            ->when(in_array($stockOperator, ['gt', 'lt', 'eq'], true) && is_numeric($stockValue), function ($query) use ($stockOperator, $stockValue) {
                $operator = ['gt' => '>', 'lt' => '<', 'eq' => '='][$stockOperator];
                $query->where('stock_quantity', $operator, (float) $stockValue);
            })
            ->when(in_array($profitOperator, ['gt', 'lt', 'eq'], true) && is_numeric($profitValue), function ($query) use ($profitOperator, $profitValue) {
                $operator = ['gt' => '>', 'lt' => '<', 'eq' => '='][$profitOperator];
                $query->whereHas('supplierLinks.supplierProduct', function ($supplierProductQuery) use ($operator, $profitValue) {
                    $supplierProductQuery->whereRaw('(COALESCE(products.sale_price, products.regular_price, 0) - COALESCE(dropship_supplier_products.cost_price, 0)) '.$operator.' ?', [(float) $profitValue]);
                });
            });

        match ($orderBy) {
            'oldest' => $productQuery->oldest('id'),
            'name_asc' => $productQuery->orderBy('name')->orderBy('id'),
            'name_desc' => $productQuery->orderByDesc('name')->orderByDesc('id'),
            'price_asc' => $productQuery->orderBy('regular_price')->orderBy('id'),
            'price_desc' => $productQuery->orderByDesc('regular_price')->orderByDesc('id'),
            'profit_asc' => $productQuery->orderByRaw('(COALESCE(products.sale_price, products.regular_price, 0) - COALESCE((select dsp.cost_price from dropship_product_links dpl inner join dropship_supplier_products dsp on dsp.id = dpl.supplier_product_row_id where dpl.product_id = products.id and dpl.product_created_by_integration = 1 and dpl.sync_status = ? order by dpl.id asc limit 1), 0)) asc', ['active'])->orderBy('id'),
            'profit_desc' => $productQuery->orderByRaw('(COALESCE(products.sale_price, products.regular_price, 0) - COALESCE((select dsp.cost_price from dropship_product_links dpl inner join dropship_supplier_products dsp on dsp.id = dpl.supplier_product_row_id where dpl.product_id = products.id and dpl.product_created_by_integration = 1 and dpl.sync_status = ? order by dpl.id asc limit 1), 0)) desc', ['active'])->orderByDesc('id'),
            'stock_asc' => $productQuery->orderBy('stock_quantity')->orderBy('id'),
            'stock_desc' => $productQuery->orderByDesc('stock_quantity')->orderByDesc('id'),
            default => $productQuery->latest('id'),
        };

        $products = $productQuery
            ->with([
                'images' => fn ($query) => $query
                    ->select(['id', 'product_id', 'path', 'alt', 'is_primary', 'position'])
                    ->orderByDesc('is_primary')
                    ->orderBy('position'),
                'supplierLinks.supplierProduct.supplier:id,name,key',
                'supplierLinks.supplierProduct.variants.variantLink',
            ])
            ->paginate($perPage)
            ->withQueryString();

        $productRows = $products->getCollection()
            ->map(function (Product $product): array {
                $primaryImage = $product->images->first();
                $supplierLink = $product->supplierLinks->first();
                $supplierProduct = $supplierLink?->supplierProduct;
                $pricing = $supplierLink?->pricing_snapshot;
                $supplierCost = is_array($pricing) ? ($pricing['costPrice'] ?? null) : null;
                $supplierCost ??= $supplierProduct?->cost_price;
                $sellingPrice = $product->sale_price ?? $product->regular_price;
                $profit = is_numeric($sellingPrice) && is_numeric($supplierCost)
                    ? round((float) $sellingPrice - (float) $supplierCost, 2)
                    : null;
                $profitPercent = $profit !== null && is_numeric($supplierCost) && (float) $supplierCost > 0
                    ? round(($profit / (float) $supplierCost) * 100, 2)
                    : null;

                return [
                    'id' => $product->id,
                    'name' => $product->name,
                    'sku' => $product->sku,
                    'supplier_product_row_id' => $supplierProduct?->id,
                    'external_product_id' => $supplierProduct?->supplier_product_id,
                    'image_url' => $primaryImage?->url(),
                    'image_alt' => $primaryImage?->alt ?: $product->name,
                    'image_count' => $product->images->count(),
                    'is_published' => $product->is_published,
                    'regular_price' => $product->regular_price,
                    'sale_price' => $product->sale_price,
                    'stock_quantity' => $product->stock_quantity,
                    'pricing' => $pricing,
                    'price_override' => $supplierLink?->price_override,
                    'cost_price' => $supplierProduct?->cost_price,
                    'max_price' => $supplierProduct?->max_price,
                    'supplier_cost' => $supplierCost,
                    'standard_profit' => $profit,
                    'standard_profit_percent' => $profitPercent,
                    'category' => $supplierProduct?->supplier_category_key,
                    'supplier' => $supplierProduct?->supplier?->name,
                    'product_code' => $supplierProduct?->product_code
                        ?: $supplierProduct?->supplier_product_id,
                    'supplier_variants' => $supplierProduct?->variants->count() ?? 0,
                    'mapped_variants' => $supplierProduct?->variants->filter(fn ($variant) => $variant->variantLink !== null)->count() ?? 0,
                ];
            })
            ->values();

        $retriedRunIds = DropshipSyncRun::query()
            ->where('type', 'imported_product_sync')
            ->whereNotNull('filters')
            ->get(['filters'])
            ->map(fn (DropshipSyncRun $run): ?int => ((array) $run->filters)['retry_of_run_id'] ?? null)
            ->filter()
            ->all();

        return Inertia::render('Admin/Dropshipping/ImportedProducts', [
            'selected_supplier_id' => $supplierId,
            'suppliers' => DropshipSupplier::query()->withIntegration()->orderBy('name')->get(['id', 'name', 'key']),
            'products' => $productRows,
            'relink_suppliers' => DropshipSupplier::query()->withIntegration()->where('is_active', true)->orderBy('name')->get(['id', 'name']),
            'sync_runs' => DropshipSyncRun::query()
                ->when($supplierId, fn ($query) => $query->where('supplier_id', $supplierId))
                ->with('supplier:id,name,key')
                ->where('type', 'imported_product_sync')
                ->whereIn('status', [SyncRunState::QUEUED, SyncRunState::RUNNING])
                ->latest('id')
                ->get()
                ->map(fn (DropshipSyncRun $run): array => [
                    'id' => $run->id,
                    'supplier_id' => $run->supplier_id,
                    'supplier' => $run->supplier ? [
                        'name' => $run->supplier->name,
                        'key' => $run->supplier->key,
                    ] : null,
                    'status' => $run->status,
                    'total_items' => $run->total_items,
                    'requested_items' => count(((array) $run->filters)['supplier_product_ids'] ?? []),
                    'processed_items' => $run->processed_items,
                    'success_items' => $run->success_items,
                    'failed_items' => $run->failed_items,
                    'started_at' => $run->started_at?->toIso8601String(),
                    'created_at' => $run->created_at?->toIso8601String(),
                ])
                ->values(),
            'failed_sync_runs' => DropshipSyncRun::query()
                ->when($supplierId, fn ($query) => $query->where('supplier_id', $supplierId))
                ->with('supplier:id,name,key')
                ->where('type', 'imported_product_sync')
                ->whereIn('status', [SyncRunState::FAILED, SyncRunState::COMPLETED_WITH_ERRORS])
                ->where('failed_items', '>', 0)
                ->latest('id')
                ->limit(30)
                ->get()
                ->reject(fn (DropshipSyncRun $run): bool => in_array($run->id, $retriedRunIds, true))
                ->take(10)
                ->map(fn (DropshipSyncRun $run): array => [
                    'id' => $run->id,
                    'supplier' => $run->supplier ? ['name' => $run->supplier->name] : null,
                    'failed_items' => $run->failed_items,
                    'processed_items' => $run->processed_items,
                    'total_items' => $run->total_items,
                    'error_summary' => $run->error_summary,
                ])
                ->values(),
            'sync_suppliers' => DropshipSupplier::query()->withIntegration()
                ->when($supplierId, fn ($query) => $query->whereKey($supplierId))
                ->withCount([
                    'products as imported_products_count' => fn ($query) => $query->whereHas('productLink', fn ($linkQuery) => $linkQuery
                        ->where('product_created_by_integration', true)
                        ->where('sync_status', 'active')),
                ])
                ->latest('id')
                ->get(['id', 'name', 'key', 'is_active', 'last_connection_status'])
                ->map(fn (DropshipSupplier $supplier): array => [
                    'id' => $supplier->id,
                    'name' => $supplier->name,
                    'key' => $supplier->key,
                    'is_active' => $supplier->is_active,
                    'last_connection_status' => $supplier->last_connection_status,
                    'imported_products_count' => $supplier->imported_products_count,
                ])
                ->values(),
            'search_filter' => $search,
            'category_filter' => $categoryFilter,
            'status_filter' => $statusFilter,
            'stock_operator' => in_array($stockOperator, ['gt', 'lt', 'eq'], true) ? $stockOperator : '',
            'stock_value' => is_numeric($stockValue) ? (string) $stockValue : '',
            'profit_operator' => in_array($profitOperator, ['gt', 'lt', 'eq'], true) ? $profitOperator : '',
            'profit_value' => is_numeric($profitValue) ? (string) $profitValue : '',
            'price_adjustment_filter' => in_array($priceAdjustmentFilter, ['custom', 'fixed', 'percent', 'regular', 'untracked_discount', 'none'], true) ? $priceAdjustmentFilter : '',
            'order_by' => $orderBy,
            'categories' => DropshipSupplierProduct::query()
                ->when($supplierId, fn ($query) => $query->where('supplier_id', $supplierId))
                ->whereNotNull('supplier_category_key')
                ->distinct()
                ->orderBy('supplier_category_key')
                ->pluck('supplier_category_key')
                ->values(),
            'pagination' => [
                'current_page' => $products->currentPage(),
                'last_page' => $products->lastPage(),
                'per_page' => $products->perPage(),
                'total' => $products->total(),
            ],
        ]);
    }

    public function mediaCleanup(Request $request, SupplierImageCleanupService $cleanup)
    {
        $linkedProductIds = DropshipProductLink::query()
            ->whereNotNull('product_id')
            ->select('product_id');

        $linkedImages = ProductImage::query()->whereIn('product_id', $linkedProductIds);
        $externalImages = (clone $linkedImages)->where(function ($query) {
            $query->where('path', 'like', 'http://%')
                ->orWhere('path', 'like', 'https://%');
        });
        $mirroredImages = (clone $linkedImages)->where('path', 'like', 'uploads/suppliers/%');
        $merchantLinkedImages = (clone $linkedImages)
            ->where('path', 'not like', 'http://%')
            ->where('path', 'not like', 'https://%')
            ->where('path', 'not like', 'uploads/suppliers/%');
        $orphanScan = $cleanup->scanOrphans(100);
        $user = $request->user();

        return Inertia::render('Admin/Dropshipping/MediaCleanup', [
            'audit' => [
                'supplier_products' => DropshipSupplierProduct::query()->whereHas('productLink')->count(),
                'supplier_image_references' => $linkedImages->count(),
                'external_image_references' => $externalImages->count(),
                'mirrored_image_references' => $mirroredImages->count(),
                'local_image_references' => $merchantLinkedImages->count(),
                'unlinked_image_references' => ProductImage::query()
                    ->whereDoesntHave('product.supplierLinks')
                    ->count(),
                'mirror_enabled' => (bool) config('dropshipping.mirror_images', true),
                'supplier_masters_files' => $orphanScan['total_files'],
                'supplier_masters_formatted' => $orphanScan['total_formatted'],
            ],
            'orphan_scan' => $orphanScan,
            'capabilities' => [
                'can_execute' => (bool) $user?->hasPermission('media_cleanup.execute'),
                'can_view_storage' => (bool) $user?->hasPermission('storage_usage.view'),
                'can_view_system_health' => (bool) $user?->hasPermission('system_health.view'),
                'can_view_optimized_images' => (bool) $user?->hasPermission('optimized_images.view'),
            ],
        ]);
    }

    public function cleanupOrphanedSupplierMedia(Request $request, SupplierImageCleanupService $cleanup)
    {
        $data = $request->validate([
            'filenames' => ['nullable', 'array', 'max:500'],
            'filenames.*' => ['required', 'string', 'regex:/^[A-Za-z0-9._-]+\.(webp|jpg|jpeg|png|gif)$/i'],
        ]);

        $result = $cleanup->deleteOrphans($data['filenames'] ?? null, 500);

        return back()->with('status', $result['deleted'] > 0
            ? 'Removed '.$result['deleted'].' unreferenced supplier image(s) (freed '.$result['deleted_formatted'].'). Remaining unreferenced: '.$result['remaining_orphans'].'.'
            : 'No unreferenced supplier images were removed.');
    }

    public function storageUsage(Request $request, StorageDiagnosticsService $diagnostics)
    {
        $supplierMasters = $this->directoryDiskStats($diagnostics, 'public/uploads/suppliers');
        $optimizedCache = $this->directoryDiskStats($diagnostics, 'public/uploads/optimized');
        $totalSourceUploads = $this->directoryDiskStats($diagnostics, 'public/uploads', ['optimized', 'suppliers']);
        $user = $request->user();

        return Inertia::render('Admin/Dropshipping/StorageUsage', [
            'suppliers' => DropshipSupplier::query()->withIntegration()->withCount(['products', 'categories'])->get(['id', 'name', 'key']),
            'products' => DropshipSupplierProduct::query()->count(),
            'variants' => DropshipSupplierVariant::query()->count(),
            'categories' => DropshipSupplierCategory::query()->count(),
            'disk' => [
                'mirror_enabled' => (bool) config('dropshipping.mirror_images', true),
                'supplier_masters_files' => $supplierMasters['files'],
                'supplier_masters_formatted' => $supplierMasters['formatted'],
                'optimized_cache_files' => $optimizedCache['files'],
                'optimized_cache_formatted' => $optimizedCache['formatted'],
                'merchant_uploads_files' => $totalSourceUploads['files'],
                'merchant_uploads_formatted' => $totalSourceUploads['formatted'],
            ],
            'database_storage' => $diagnostics->databaseTables(12, 'dropship_'),
            'database_overview' => $diagnostics->databaseTables(8),
            'capabilities' => [
                'can_view_media_cleanup' => (bool) $user?->hasPermission('media_cleanup.view'),
                'can_view_system_health' => (bool) $user?->hasPermission('system_health.view'),
                'can_view_optimized_images' => (bool) $user?->hasPermission('optimized_images.view'),
            ],
        ]);
    }

    /** @return array{bytes:int, files:int, formatted:string} */
    private function directoryDiskStats(StorageDiagnosticsService $diagnostics, string $relative, array $excludeDirs = []): array
    {
        $path = base_path($relative);
        if (! is_dir($path)) {
            return ['bytes' => 0, 'files' => 0, 'formatted' => '0 B'];
        }

        [$bytes, $files] = $diagnostics->scanDirectory($path, $excludeDirs);

        return [
            'bytes' => $bytes,
            'files' => $files,
            'formatted' => $diagnostics->formatBytes((float) $bytes),
        ];
    }

    public function databaseMigration()
    {
        $tables = collect([
            'dropship_driver_profiles',
            'dropship_suppliers',
            'dropship_supplier_categories',
            'dropship_category_mappings',
            'dropship_supplier_products',
            'dropship_supplier_variants',
            'dropship_product_links',
            'dropship_variant_links',
            'dropship_sync_runs',
            'dropship_sync_run_items',
        ])->map(fn (string $table): array => ['table' => $table, 'exists' => Schema::hasTable($table)])->values();

        return Inertia::render('Admin/Dropshipping/DatabaseMigration', ['tables' => $tables]);
    }

    public function categoryMapping(Request $request)
    {
        $supplierId = $this->selectedSupplierId($request, true);
        $profiles = DropshipDriverProfile::query()->get(['key', 'categories_path']);
        $mappings = DropshipSupplierCategory::query()
            ->when($supplierId, fn ($query) => $query->where('supplier_id', $supplierId))
            ->with(['supplier:id,name,key', 'supplier.categoryMappings.category:id,name'])
            ->latest('id')
            ->limit(100)
            ->get()
            ->map(function (DropshipSupplierCategory $category): array {
                $mapping = $category->supplier?->categoryMappings?->firstWhere('supplier_category_key', $category->supplier_category_key);

                return [
                    'id' => $category->id,
                    'supplier' => $category->supplier?->name,
                    'key' => $category->supplier_category_key,
                    'name' => $category->name,
                    'path' => $category->path,
                    'image' => $category->image ? Storage::url($category->image) : null,
                    'local_category' => $mapping?->category?->name,
                ];
            })
            ->values();

        return Inertia::render('Admin/Dropshipping/CategoryMapping', [
            'selected_supplier_id' => $supplierId,
            'mappings' => $mappings,
            'local_categories' => Category::query()->orderBy('name')->get(['id', 'name']),
            'suppliers' => DropshipSupplier::query()->withIntegration()
                ->withCount(['categories', 'categoryMappings'])
                ->latest('id')
                ->get(['id', 'name', 'key', 'driver_key', 'is_active', 'last_connection_status'])
                ->map(function (DropshipSupplier $supplier) use ($profiles): array {
                    return [
                        'id' => $supplier->id,
                        'name' => $supplier->name,
                        'key' => $supplier->key,
                        'driver_key' => $supplier->driver_key,
                        'is_active' => $supplier->is_active,
                        'last_connection_status' => $supplier->last_connection_status,
                        'categories_count' => $supplier->categories_count,
                        'category_endpoint' => $profiles->firstWhere('key', $supplier->driver_key)?->categories_path,
                    ];
                })->values(),
        ]);
    }

    public function variationMapping(Request $request)
    {
        $search = trim((string) $request->input('q', ''));
        $supplierId = $request->integer('supplier_id') ?: null;
        $status = in_array($request->input('status'), ['mapped', 'unmapped', 'ready', 'awaiting_import'], true)
            ? $request->input('status')
            : 'all';
        $perPage = in_array($request->integer('per_page'), [25, 50, 100], true)
            ? $request->integer('per_page')
            : 50;

        $query = DropshipSupplierVariant::query()
            ->with([
                'supplierProduct.supplier:id,name,key',
                'supplierProduct.productLink.product:id,name',
                'variantLink.productVariant:id,product_id,type,value',
            ]);

        if ($search !== '') {
            $query->where(function ($variantQuery) use ($search): void {
                $variantQuery->where('supplier_variant_id', 'like', "%{$search}%")
                    ->orWhere('sku', 'like', "%{$search}%")
                    ->orWhere('attributes', 'like', "%{$search}%")
                    ->orWhereHas('supplierProduct', fn ($productQuery) => $productQuery->where('name', 'like', "%{$search}%"));
            });
        }

        if ($supplierId) {
            $query->whereHas('supplierProduct', fn ($productQuery) => $productQuery->where('supplier_id', $supplierId));
        }

        if ($status === 'mapped') {
            $query->whereHas('variantLink', fn ($linkQuery) => $linkQuery->whereNotNull('product_variant_id'));
        } elseif ($status === 'unmapped') {
            $query->whereDoesntHave('variantLink', fn ($linkQuery) => $linkQuery->whereNotNull('product_variant_id'));
        } elseif ($status === 'ready') {
            $query->whereHas('supplierProduct.productLink', fn ($linkQuery) => $linkQuery->whereNotNull('product_id'))
                ->whereDoesntHave('variantLink', fn ($linkQuery) => $linkQuery->whereNotNull('product_variant_id'));
        } elseif ($status === 'awaiting_import') {
            $query->whereDoesntHave('supplierProduct.productLink', fn ($linkQuery) => $linkQuery->whereNotNull('product_id'))
                ->whereDoesntHave('variantLink', fn ($linkQuery) => $linkQuery->whereNotNull('product_variant_id'));
        }

        $variants = $query
            ->latest('id')
            ->paginate($perPage)
            ->withQueryString();

        $variantRows = $variants->getCollection()
            ->map(function (DropshipSupplierVariant $variant): array {
                $localProductId = $variant->supplierProduct?->productLink?->product_id;
                $localVariant = $variant->variantLink?->productVariant;

                return [
                    'id' => $variant->id,
                    'supplier_id' => $variant->supplierProduct?->supplier_id,
                    'supplier' => $variant->supplierProduct?->supplier?->name,
                    'product' => $variant->supplierProduct?->name,
                    'variant_id' => $variant->supplier_variant_id,
                    'sku' => $variant->sku,
                    'attributes' => $variant->attributes ?? [],
                    'stock_qty' => $variant->stock_qty,
                    'local_product_id' => $localProductId,
                    'local_product_name' => $variant->supplierProduct?->productLink?->product?->name,
                    'mapped_variant_id' => $localVariant?->id,
                    'mapped_variant_label' => $localVariant ? "{$localVariant->type}: {$localVariant->value}" : null,
                    'linked' => $localVariant !== null,
                    'mapping_status' => $localVariant ? 'mapped' : ($localProductId ? 'ready' : 'awaiting_import'),
                ];
            })
            ->values();

        $productIds = $variantRows->pluck('local_product_id')->filter()->unique()->values();

        return Inertia::render('Admin/Dropshipping/VariationMapping', [
            'variants' => $variantRows,
            'pagination' => [
                'current_page' => $variants->currentPage(),
                'last_page' => $variants->lastPage(),
                'total' => $variants->total(),
            ],
            'filters' => [
                'q' => $search,
                'supplier_id' => $supplierId,
                'status' => $status,
                'per_page' => $perPage,
            ],
            'counts' => $this->variationMappingCounts($supplierId),
            'local_variants' => ProductVariant::query()->with('product:id,name')->whereIn('product_id', $productIds)->latest('id')->get(['id', 'product_id', 'type', 'value']),
            'suppliers' => DropshipSupplier::query()->withIntegration()
                ->withCount(['variants', 'products'])
                ->latest('id')
                ->get(['id', 'name', 'key', 'is_active', 'last_connection_status']),
            'canConfigureVariants' => $request->user()->hasPermission('variant_configuration.view'),
            'canEditProducts' => $request->user()->hasPermission('products.edit'),
        ]);
    }

    public function autoMapVariations(Request $request, SupplierVariantAutoMapper $mapper)
    {
        $data = $request->validate([
            'supplier_id' => ['nullable', 'integer', 'exists:dropship_suppliers,id'],
        ]);

        $products = DropshipSupplierProduct::query()
            ->with(['variants.variantLink', 'productLink'])
            ->whereHas('productLink', fn ($query) => $query->whereNotNull('product_id'))
            ->whereHas('variants', fn ($query) => $query
                ->whereDoesntHave('variantLink', fn ($linkQuery) => $linkQuery->whereNotNull('product_variant_id')));

        if (! empty($data['supplier_id'])) {
            $products->where('supplier_id', $data['supplier_id']);
        }

        $mapped = 0;
        $products->chunkById(100, function ($supplierProducts) use ($mapper, &$mapped): void {
            foreach ($supplierProducts as $supplierProduct) {
                $before = $supplierProduct->variants
                    ->filter(fn (DropshipSupplierVariant $variant) => ! $variant->variantLink?->product_variant_id)
                    ->count();
                if ($before === 0) {
                    continue;
                }

                $mapper->sync($supplierProduct);
                $remaining = $supplierProduct->variants()
                    ->whereDoesntHave('variantLink', fn ($query) => $query->whereNotNull('product_variant_id'))
                    ->count();
                $mapped += max(0, $before - $remaining);
            }
        });

        return back()->with('status', $mapped > 0
            ? "{$mapped} ready supplier variation(s) mapped automatically."
            : 'No ready variations needed automatic mapping. Import supplier products first for the remaining variations.');
    }

    private function variationMappingCounts(?int $supplierId = null): array
    {
        $baseQuery = DropshipSupplierVariant::query();
        if ($supplierId) {
            $baseQuery->whereHas('supplierProduct', fn ($query) => $query->where('supplier_id', $supplierId));
        }

        $mapped = (clone $baseQuery)
            ->whereHas('variantLink', fn ($query) => $query->whereNotNull('product_variant_id'))
            ->count();
        $ready = (clone $baseQuery)
            ->whereHas('supplierProduct.productLink', fn ($query) => $query->whereNotNull('product_id'))
            ->whereDoesntHave('variantLink', fn ($query) => $query->whereNotNull('product_variant_id'))
            ->count();
        $total = (clone $baseQuery)->count();

        return [
            'total' => $total,
            'mapped' => $mapped,
            'ready' => $ready,
            'awaiting_import' => max(0, $total - $mapped - $ready),
        ];
    }

    public function pricingRules(Request $request)
    {
        $supplierId = $this->selectedSupplierId($request, true);
        $suppliers = DropshipSupplier::query()->withIntegration()->when($supplierId, fn ($query) => $query->whereKey($supplierId))->latest('id')->get(['id', 'name', 'key', 'driver_key', 'pricing_rules', 'price_field_mapping']);
        $profiles = DropshipDriverProfile::query()->get(['key', 'field_mapping']);

        return Inertia::render('Admin/Dropshipping/PricingRules', [
            'selected_supplier_id' => $supplierId,
            'suppliers' => $suppliers->map(function (DropshipSupplier $supplier) use ($profiles): array {
                $profile = $profiles->firstWhere('key', $supplier->driver_key);
                $fields = is_array($profile?->field_mapping['fields'] ?? null) ? $profile->field_mapping['fields'] : [];
                $options = collect(array_values(array_filter($fields, 'is_string')))
                    ->merge([$supplier->price_field_mapping['cost_field'] ?? null, $supplier->price_field_mapping['maximum_field'] ?? null, 'sale_price', 'price', 'cost', 'max_price', 'dealer_price', 'mrp', 'wholesale_price', 'retail_price'])
                    ->filter(fn ($field): bool => is_string($field) && $field !== '')
                    ->unique()->values();
                $sample = $supplier->products()->latest('id')->first(['cost_price', 'max_price']);

                return [
                    'id' => $supplier->id, 'name' => $supplier->name, 'key' => $supplier->key,
                    'driver_key' => $supplier->driver_key, 'pricing_rules' => $supplier->pricing_rules ?? [],
                    'price_field_mapping' => $supplier->price_field_mapping ?? [],
                    'price_field_options' => $options,
                    'sample_cost' => $sample?->cost_price, 'sample_maximum' => $sample?->max_price,
                ];
            })->values(),
        ]);
    }

    public function updatePricing(Request $request, DropshipSupplier $supplier)
    {
        $data = $request->validate([
            'selling_base' => ['required', 'in:supplier_cost,supplier_maximum'],
            'selling_adjustment_type' => ['required', 'in:none,plus_fixed,minus_fixed,plus_percent,minus_percent'],
            'selling_adjustment_value' => ['required', 'numeric', 'min:0'],
            'minimum_base' => ['required', 'in:supplier_cost,supplier_maximum'],
            'minimum_adjustment_type' => ['required', 'in:none,plus_fixed,minus_fixed,plus_percent,minus_percent'],
            'minimum_adjustment_value' => ['required', 'numeric', 'min:0'],
            'minimum_cap_enabled' => ['nullable', 'boolean'],
            'maximum_base' => ['required', 'in:supplier_cost,supplier_maximum'],
            'maximum_adjustment_type' => ['required', 'in:none,plus_fixed,minus_fixed,plus_percent,minus_percent'],
            'maximum_adjustment_value' => ['required', 'numeric', 'min:0'],
            'maximum_cap_enabled' => ['nullable', 'boolean'],
            'regular_price_source' => ['required', 'in:capped_selling,raw_selling,minimum,maximum,supplier_cost,supplier_maximum'],
            'discount_type' => ['required', 'in:fixed,percent'],
            'discount_value' => ['required', 'numeric', 'min:0'],
            'protect_minimum' => ['nullable', 'boolean'],
            'selling_rounding_mode' => ['required', 'in:none,up,down,nearest'],
            'selling_rounding_increment' => ['required', 'numeric', 'gt:0'],
            'minimum_rounding_mode' => ['required', 'in:none,up,down,nearest'],
            'minimum_rounding_increment' => ['required', 'numeric', 'gt:0'],
            'maximum_rounding_mode' => ['required', 'in:none,up,down,nearest'],
            'maximum_rounding_increment' => ['required', 'numeric', 'gt:0'],
            'discount_rounding_mode' => ['required', 'in:none,up,down,nearest'],
            'discount_rounding_increment' => ['required', 'numeric', 'gt:0'],
        ]);

        $supplier->forceFill([
            'pricing_rules' => [
                'selling' => ['base' => $data['selling_base'], 'adjustment_type' => $data['selling_adjustment_type'], 'adjustment_value' => (float) $data['selling_adjustment_value'], 'rounding' => ['mode' => $data['selling_rounding_mode'], 'increment' => (float) $data['selling_rounding_increment']]],
                'minimum' => ['base' => $data['minimum_base'], 'adjustment_type' => $data['minimum_adjustment_type'], 'adjustment_value' => (float) $data['minimum_adjustment_value'], 'cap_enabled' => (bool) ($data['minimum_cap_enabled'] ?? false), 'rounding' => ['mode' => $data['minimum_rounding_mode'], 'increment' => (float) $data['minimum_rounding_increment']]],
                'maximum' => ['base' => $data['maximum_base'], 'adjustment_type' => $data['maximum_adjustment_type'], 'adjustment_value' => (float) $data['maximum_adjustment_value'], 'cap_enabled' => (bool) ($data['maximum_cap_enabled'] ?? false), 'rounding' => ['mode' => $data['maximum_rounding_mode'], 'increment' => (float) $data['maximum_rounding_increment']]],
                'regular_price_source' => $data['regular_price_source'],
                'discount' => ['type' => $data['discount_type'], 'value' => (float) $data['discount_value'], 'protect_minimum' => (bool) ($data['protect_minimum'] ?? false)],
                'discount_rounding' => ['mode' => $data['discount_rounding_mode'], 'increment' => (float) $data['discount_rounding_increment']],
            ],
        ])->save();

        return back()->with('status', 'Pricing rules saved.');
    }

    public function updatePriceMapping(Request $request, DropshipSupplier $supplier)
    {
        $data = $request->validate([
            'cost_field' => ['required', 'string', 'max:255', 'regex:/^[A-Za-z0-9_.\[\]-]+$/'],
            'maximum_field' => ['required', 'string', 'max:255', 'regex:/^[A-Za-z0-9_.\[\]-]+$/'],
        ]);
        $supplier->forceFill(['price_field_mapping' => [
            'cost_field' => $data['cost_field'],
            'maximum_field' => $data['maximum_field'],
        ]])->save();

        return back()->with('status', 'Supplier price field mapping saved.');
    }

    public function previewPricing(Request $request, DropshipSupplier $supplier, PricingEngine $engine)
    {
        $data = $request->validate([
            'cost' => ['nullable', 'numeric', 'min:0'],
            'maximum' => ['nullable', 'numeric', 'min:0'],
            'rules' => ['required', 'array'],
        ]);

        return response()->json($engine->calculate($data['cost'] ?? null, $data['maximum'] ?? null, $data['rules'])->toArray());
    }

    public function mapCategory(Request $request, DropshipSupplierCategory $supplierCategory, CategoryMapper $mapper)
    {
        $data = $request->validate([
            'category_id' => ['nullable', 'integer', 'exists:categories,id'],
            'new_category_name' => ['nullable', 'string', 'max:120'],
        ]);

        if (empty($data['category_id']) && empty($data['new_category_name'])) {
            return back()->withErrors(['category_id' => 'Select a category or enter a new name.']);
        }

        if (! empty($data['new_category_name'])) {
            $category = Category::create([
                'name' => $data['new_category_name'],
                'slug' => Str::slug($data['new_category_name']),
                'is_active' => true,
            ]);
        } else {
            $category = Category::query()->findOrFail($data['category_id']);
        }

        $mapper->mapManually($supplierCategory->supplier, $supplierCategory->supplier_category_key, $category);

        return back()->with('status', 'Category mapping saved.');
    }

    public function uploadCategoryImage(Request $request, DropshipSupplierCategory $supplierCategory)
    {
        $request->validate([
            'image' => ['required', 'image', 'max:2048'],
        ]);

        if ($supplierCategory->image) {
            Storage::disk('public')->delete($supplierCategory->image);
        }

        $path = $request->file('image')->store('supplier_categories', 'public');
        $supplierCategory->forceFill(['image' => $path])->save();

        return back()->with('status', 'Supplier category image updated.');
    }

    public function importSupplierProduct(DropshipSupplierProduct $supplierProduct, ProductImportService $imports)
    {
        $result = $imports->import($supplierProduct);

        if ($result->status === ProductImportResult::BLOCKED) {
            return back()->withErrors(['product' => 'Product import blocked: '.str_replace('_', ' ', $result->reason ?? 'review required').'. Review the supplier connection and product mapping before retrying. Imported products can be repaired with Re-link & Sync.']);
        }

        return back()->with('status', $result->status === ProductImportResult::ALREADY_LINKED
            ? 'Product is already linked.'
            : 'Product imported as a draft.');
    }

    public function relinkSupplierProduct(Request $request, DropshipSupplierProduct $supplierProduct, SupplierAssociationService $associations, SyncRunService $syncRuns)
    {
        $data = $request->validate([
            'target_supplier_id' => ['required', 'integer', 'exists:dropship_suppliers,id'],
            'external_product_id' => ['required', 'string', 'max:255'],
            'reason' => ['required', 'string', 'min:10', 'max:2000'],
            'confirmed' => ['accepted'],
        ]);

        $source = DB::transaction(function () use ($supplierProduct, $data, $request, $associations): DropshipSupplierProduct {
            $current = DropshipSupplierProduct::query()->lockForUpdate()->findOrFail($supplierProduct->id);
            $currentLink = $current->productLink()->lockForUpdate()->first();
            $product = $currentLink?->product_id ? Product::query()->lockForUpdate()->find($currentLink->product_id) : null;
            if ($product === null || ! $currentLink->product_created_by_integration || $product->source_type !== 'dropshipping') {
                throw ValidationException::withMessages(['product' => 'Only an existing imported dropshipping product can be relinked. Manual product inventory is protected.']);
            }
            if ($product->supplierLinks()->whereKeyNot($currentLink->id)->exists()) {
                throw ValidationException::withMessages(['product' => 'This product has multiple external mappings. Resolve the conflict before relinking.']);
            }
            $target = DropshipSupplierProduct::query()->with('supplier')->where('supplier_id', $data['target_supplier_id'])
                ->where('supplier_product_id', $data['external_product_id'])->lockForUpdate()->first();
            if ($target === null) {
                throw ValidationException::withMessages(['external_product_id' => 'No mirrored product matches this supplier and external product ID. Synchronize the supplier catalog first.']);
            }
            try {
                $associations->resolve($target);
            } catch (SupplierOwnershipException $exception) {
                throw ValidationException::withMessages(['target_supplier_id' => $exception->getMessage()]);
            }
            if (DropshipSyncRun::query()->whereIn('supplier_id', [$current->supplier_id, $target->supplier_id])->whereIn('status', ['queued', 'running'])->exists()) {
                throw ValidationException::withMessages(['product' => 'Cancel or finish active supplier sync runs before relinking.']);
            }
            $targetLink = $target->productLink()->lockForUpdate()->first();
            if ($targetLink?->product_id !== null && (int) $targetLink->product_id !== (int) $product->id) {
                throw ValidationException::withMessages(['external_product_id' => 'That external product is already linked to another local product.']);
            }
            $before = ['product_id' => $product->id, 'supplier_id' => $product->supplier_id, 'source_row_id' => $current->id, 'external_product_id' => $current->supplier_product_id];
            if ($target->id !== $current->id) {
                $currentLink->forceFill(['product_id' => null, 'sync_status' => 'disabled'])->save();
                // External rows remain for history; stale variation mappings must no longer target this product.
                DB::table('dropship_variant_links')->whereIn('supplier_variant_row_id', $current->variants()->select('id'))->delete();
                $targetLink ??= new DropshipProductLink(['supplier_product_row_id' => $target->id]);
            }
            $targetLink->forceFill(['product_id' => $product->id, 'sync_status' => 'active', 'product_created_by_integration' => true,
                'field_sync_rules' => $currentLink->field_sync_rules, 'price_override' => $currentLink->price_override])->save();
            $product->forceFill(['supplier_id' => $target->supplier_id])->saveQuietly();
            SupplierAudit::create(['supplier_id' => $target->supplier_id, 'actor_id' => $request->user()?->id, 'actor_name' => $request->user()?->name, 'event' => 'product_relinked',
                'before' => $before, 'after' => ['product_id' => $product->id, 'supplier_id' => $target->supplier_id, 'source_row_id' => $target->id, 'external_product_id' => $target->supplier_product_id],
                'metadata' => ['reason' => $data['reason'], 'confirmed' => true]]);

            return $target;
        });

        $run = $syncRuns->createRun($source->supplier, 'imported_product_sync', $request->user(), ['supplier_product_ids' => [$source->id]]);
        StartImportedProductSync::dispatch($run->id);

        return back()->with('status', 'Product relinked with an audit record. Synchronization queued.');
    }

    public function publishImportedProduct(Request $request, Product $product)
    {
        abort_unless($product->supplierLinks()->where('product_created_by_integration', true)->exists(), 404);

        $flags = $this->publishFlags($request, $product);
        $product->forceFill(['is_published' => true, ...$flags]);

        if ($request->has('regular_price')) {
            $product->regular_price = $request->input('regular_price');
        }
        if ($request->has('sale_price')) {
            $product->sale_price = $request->input('sale_price');
        }

        $product->save();

        return back()->with('status', 'Imported product published.');
    }

    public function bulkPublishImportedProducts(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:products,id'],
            'prices' => ['nullable', 'array'],
            'prices.*.regular_price' => ['nullable', 'numeric', 'min:0'],
            'prices.*.sale_price' => ['nullable', 'numeric', 'min:0'],
        ]);

        $products = Product::query()
            ->whereIn('id', $data['ids'])
            ->where('is_published', false)
            ->whereHas('supplierLinks', fn ($query) => $query->where('product_created_by_integration', true))
            ->get();

        $published = 0;
        foreach ($products as $product) {
            $product->forceFill(['is_published' => true, ...$this->publishFlags($request, $product)]);

            if (isset($data['prices'][$product->id])) {
                if (isset($data['prices'][$product->id]['regular_price'])) {
                    $product->regular_price = $data['prices'][$product->id]['regular_price'];
                }
                if (array_key_exists('sale_price', $data['prices'][$product->id])) {
                    $product->sale_price = $data['prices'][$product->id]['sale_price'];
                }
            }

            $product->save();
            $published++;
        }

        return back()->with('status', "{$published} imported product(s) published.");
    }

    public function bulkUpdateImportedProductPrices(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:products,id'],
            'prices' => ['required', 'array'],
            'prices.*.regular_price' => ['nullable', 'numeric', 'min:0'],
            'prices.*.sale_price' => ['nullable', 'numeric', 'min:0'],
            'adjustment' => ['required', 'array'],
            'adjustment.source' => ['required', 'in:current,selling,discounted,minimum,maximum'],
            'adjustment.regular_mode' => ['required', 'in:none,plus_fixed,minus_fixed,plus_percent,minus_percent'],
            'adjustment.regular_value' => ['nullable', 'numeric', 'min:0'],
            'adjustment.discount_mode' => ['required', 'in:keep,none,fixed,percent'],
            'adjustment.discount_value' => ['nullable', 'numeric', 'min:0'],
        ]);

        $adjustment = $data['adjustment'];
        $isNoOp = $adjustment['source'] === 'current'
            && $adjustment['regular_mode'] === 'none'
            && $adjustment['discount_mode'] === 'keep';
        if ($isNoOp) {
            return back()->with('status', 'No price change was selected. Existing prices were kept.');
        }

        $products = Product::query()
            ->whereIn('id', $data['ids'])
            ->whereHas('supplierLinks', fn ($query) => $query->where('product_created_by_integration', true))
            ->get();

        $updated = 0;
        foreach ($products as $product) {
            $price = $data['prices'][$product->id] ?? null;
            if (! is_array($price)) {
                continue;
            }

            $previousRegular = $product->regular_price;
            $previousSale = $product->sale_price;

            if (array_key_exists('regular_price', $price)) {
                $product->regular_price = $price['regular_price'];
            }
            if (array_key_exists('sale_price', $price)) {
                $product->sale_price = $price['sale_price'];
            }

            $product->save();

            $link = $product->supplierLinks()
                ->where('product_created_by_integration', true)
                ->first();
            if ($link) {
                $currentOverride = $link->price_override;
                $history = is_array($currentOverride) ? ($currentOverride['history'] ?? []) : [];
                if (is_array($currentOverride)) {
                    unset($currentOverride['history']);
                    $history[] = $currentOverride;
                }
                $link->price_override = [
                    ...$data['adjustment'],
                    'previous_regular_price' => $previousRegular,
                    'previous_sale_price' => $previousSale,
                    'result_regular_price' => $product->regular_price,
                    'result_sale_price' => $product->sale_price,
                    'applied_at' => now()->toIso8601String(),
                    'history' => $history,
                ];
                $link->save();
            }
            $updated++;
        }

        return back()->with('status', "{$updated} imported product price(s) updated.");
    }

    public function restoreImportedProductPrices(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:products,id'],
        ]);

        $products = Product::query()
            ->whereIn('id', $data['ids'])
            ->whereHas('supplierLinks', fn ($query) => $query
                ->where('product_created_by_integration', true)
                ->whereNotNull('price_override'))
            ->get();

        $restored = 0;
        foreach ($products as $product) {
            $link = $product->supplierLinks()
                ->where('product_created_by_integration', true)
                ->whereNotNull('price_override')
                ->first();
            $override = $link?->price_override;
            if (! $link || ! is_array($override)) {
                continue;
            }

            $product->regular_price = $override['previous_regular_price'] ?? $product->regular_price;
            $product->sale_price = $override['previous_sale_price'] ?? null;
            $product->save();

            $history = is_array($override['history'] ?? null) ? $override['history'] : [];
            $previousOverride = array_pop($history);
            if (is_array($previousOverride)) {
                $previousOverride['history'] = $history;
                $link->price_override = $previousOverride;
            } else {
                $link->price_override = null;
            }
            $link->save();
            $restored++;
        }

        return back()->with('status', "{$restored} custom product price(s) restored.");
    }

    public function bulkUnpublishImportedProducts(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:products,id'],
        ]);

        $unpublished = Product::query()
            ->whereIn('id', $data['ids'])
            ->where('is_published', true)
            ->whereHas('supplierLinks', fn ($query) => $query->where('product_created_by_integration', true))
            ->update(['is_published' => false, 'updated_at' => now()]);

        return back()->with('status', "{$unpublished} imported product(s) unpublished.");
    }

    public function bulkSyncImportedProducts(Request $request, SyncRunService $syncRuns)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:products,id'],
        ]);

        $sources = DropshipSupplierProduct::query()
            ->whereHas('productLink', fn ($query) => $query
                ->whereIn('product_id', $data['ids'])
                ->where('product_created_by_integration', true)
                ->where('sync_status', 'active'))
            ->with(['supplier', 'productLink'])
            ->get();

        return $this->queueImportedProductSyncs($sources, $request, $syncRuns);
    }

    public function bulkSyncFilteredImportedProducts(Request $request, SyncRunService $syncRuns)
    {
        $data = $request->validate([
            'q' => ['nullable', 'string', 'max:255'],
            'category' => ['nullable', 'string', 'max:255'],
            'status' => ['nullable', 'in:published,draft'],
            'stock_operator' => ['nullable', 'in:gt,lt,eq'],
            'stock_value' => ['nullable', 'numeric'],
            'profit_operator' => ['nullable', 'in:gt,lt,eq'],
            'profit_value' => ['nullable', 'numeric'],
            'supplier_id' => ['nullable', 'integer', 'exists:dropship_suppliers,id'],
        ]);

        $search = trim($data['q'] ?? '');
        $category = trim($data['category'] ?? '');
        $status = $data['status'] ?? '';
        $stockOperator = $data['stock_operator'] ?? '';
        $stockValue = $data['stock_value'] ?? null;
        $profitOperator = $data['profit_operator'] ?? '';
        $profitValue = $data['profit_value'] ?? null;
        $supplierId = $data['supplier_id'] ?? null;

        $productIds = Product::query()
            ->whereHas('supplierLinks', fn ($query) => $query
                ->where('product_created_by_integration', true)
                ->where('sync_status', 'active')
                ->whereHas('supplierProduct', fn ($supplierProductQuery) => $supplierProductQuery
                    ->when($supplierId !== null, fn ($supplierQuery) => $supplierQuery->where('supplier_id', $supplierId))
                    ->when($category !== '', fn ($categoryQuery) => $categoryQuery->where('supplier_category_key', $category))))
            ->when($search !== '', fn ($query) => $query->where(function ($searchQuery) use ($search) {
                $searchQuery->where('name', 'like', "%{$search}%")
                    ->orWhere('sku', 'like', "%{$search}%");
            }))
            ->when($status === 'published', fn ($query) => $query->where('is_published', true))
            ->when($status === 'draft', fn ($query) => $query->where('is_published', false))
            ->when($stockOperator !== '' && is_numeric($stockValue), function ($query) use ($stockOperator, $stockValue) {
                $operator = ['gt' => '>', 'lt' => '<', 'eq' => '='][$stockOperator];
                $query->where('stock_quantity', $operator, (float) $stockValue);
            })
            ->when($profitOperator !== '' && is_numeric($profitValue), function ($query) use ($profitOperator, $profitValue) {
                $operator = ['gt' => '>', 'lt' => '<', 'eq' => '='][$profitOperator];
                $query->whereHas('supplierLinks.supplierProduct', function ($supplierProductQuery) use ($operator, $profitValue) {
                    $supplierProductQuery->whereRaw('(COALESCE(products.sale_price, products.regular_price, 0) - COALESCE(dropship_supplier_products.cost_price, 0)) '.$operator.' ?', [(float) $profitValue]);
                });
            })
            ->pluck('id');

        $sources = DropshipSupplierProduct::query()
            ->whereHas('productLink', fn ($query) => $query
                ->whereIn('product_id', $productIds)
                ->where('product_created_by_integration', true)
                ->where('sync_status', 'active'))
            ->with(['supplier', 'productLink'])
            ->get();

        return $this->queueImportedProductSyncs($sources, $request, $syncRuns);
    }

    private function queueImportedProductSyncs($sources, Request $request, SyncRunService $syncRuns)
    {
        $runs = 0;
        $alreadyRunning = 0;
        $queuedProducts = 0;
        foreach ($sources->groupBy('supplier_id') as $supplierSources) {
            $supplier = $supplierSources->first()->supplier;
            if ($supplier === null || ! $supplier->is_active) {
                continue;
            }

            $hasActiveRun = $supplier->syncRuns()
                ->where('type', 'imported_product_sync')
                ->whereIn('status', [SyncRunState::QUEUED, SyncRunState::RUNNING])
                ->exists();
            if ($hasActiveRun) {
                $alreadyRunning++;

                continue;
            }

            $run = $syncRuns->createRun(
                $supplier,
                'imported_product_sync',
                $request->user(),
                ['supplier_product_ids' => $supplierSources->modelKeys()],
            );
            StartImportedProductSync::dispatch($run->id);
            $runs++;
            $queuedProducts += $supplierSources->count();
        }

        if ($runs === 0) {
            return back()->with('status', $alreadyRunning > 0
                ? 'A price and data synchronization is already running for the selected supplier(s).'
                : 'No active imported products were available to synchronize.');
        }

        $message = "Queued {$queuedProducts} imported product(s) for price and data synchronization.";
        if ($alreadyRunning > 0) {
            $message .= " {$alreadyRunning} supplier(s) already had a sync in progress and were skipped.";
        }

        return back()->with('status', $message);
    }

    private function publishFlags(Request $request, Product $product): array
    {
        $flags = [
            'is_featured' => $request->boolean('is_featured'),
            'is_new_arrival' => $request->boolean('is_new_arrival'),
            'is_best_seller' => $request->boolean('is_best_seller'),
            'is_flash_sale' => $request->boolean('is_flash_sale'),
        ];
        if ($flags['is_flash_sale'] && ! $product->is_flash_sale) {
            $flags['flash_sale_position'] = (int) Product::where('is_flash_sale', true)->max('flash_sale_position') + 1;
        } elseif (! $flags['is_flash_sale']) {
            $flags['flash_sale_position'] = 0;
        }

        return $flags;
    }

    public function mapVariation(Request $request, DropshipSupplierVariant $variant)
    {
        $data = $request->validate(['product_variant_id' => ['required', 'integer', 'exists:product_variants,id']]);
        $variant->load('supplierProduct.productLink');
        $localVariant = ProductVariant::query()->findOrFail($data['product_variant_id']);
        abort_unless($variant->supplierProduct?->productLink?->product_id === $localVariant->product_id, 422, 'Variant must belong to the linked local product.');

        $variant->variantLink()->updateOrCreate([], ['product_variant_id' => $localVariant->id]);

        return back()->with('status', 'Variation mapping saved.');
    }

    public function apiSettings(Request $request, SupplierRegistry $registry)
    {
        $connectSupplierId = null;
        if ($request->filled('connect_supplier_id')) {
            $data = $request->validate(['connect_supplier_id' => ['integer', 'min:1']]);
            $supplier = DropshipSupplier::query()->find($data['connect_supplier_id']);
            if (! $supplier || ! $supplier->is_active || $supplier->hasIntegration()) {
                throw ValidationException::withMessages(['connect_supplier_id' => 'Choose an active supplier without an existing API connection. Existing connections can be edited from the dropshipping overview.']);
            }
            $connectSupplierId = $supplier->id;
        }

        return Inertia::render('Admin/Dropshipping/ApiSettings', [
            'selected_supplier_id' => $connectSupplierId ? null : $this->selectedSupplierId($request),
            'connect_supplier_id' => $connectSupplierId,
            'suppliers' => DropshipSupplier::query()->withIntegration()->latest('id')->get([
                'id', 'key', 'name', 'supplier_type', 'driver_key', 'base_url', 'sync_rules', 'is_active',
                'last_connection_status', 'last_connection_message', 'last_connection_tested_at', 'api_key', 'secret_key',
            ])->map(function (DropshipSupplier $supplier): array {
                return [...$supplier->toArray(),
                    'has_api_key' => filled($supplier->getRawOriginal('api_key')),
                    'has_secret_key' => filled($supplier->getRawOriginal('secret_key')),
                ];
            }),
            'unconnected_suppliers' => DropshipSupplier::query()->where('is_active', true)
                ->where(fn ($query) => $query->whereNull('driver_key')->orWhereIn('driver_key', ['', 'manual']))
                ->orderBy('name')->get(['id', 'name', 'supplier_code', 'supplier_type']),
            'available_drivers' => $registry->driverKeys(),
            'driver_profiles' => DropshipDriverProfile::query()->latest('id')->get([
                'id', 'key', 'name', 'auth_key_header', 'auth_secret_header', 'products_path',
                'categories_path', 'collection_path', 'pagination_param', 'default_currency',
                'field_mapping', 'is_active',
            ]),
        ]);
    }

    public function storeDriverProfile(Request $request, SupplierRegistry $registry)
    {
        $data = $request->validate([
            'key' => ['required', 'string', 'max:80', 'regex:/^[a-z0-9][a-z0-9_-]*$/', 'unique:dropship_driver_profiles,key'],
            'name' => ['required', 'string', 'max:120'],
            'auth_key_header' => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]*$/'],
            'auth_secret_header' => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]*$/'],
            'products_path' => ['required', 'string', 'max:255'],
            'categories_path' => ['nullable', 'string', 'max:255'],
            'collection_path' => ['nullable', 'string', 'max:255'],
            'pagination_param' => ['required', 'string', 'max:80', 'regex:/^[A-Za-z0-9_-]+$/'],
            'default_currency' => ['required', 'string', 'size:3', 'regex:/^[A-Za-z]{3}$/'],
            'field_mapping' => ['nullable', 'string', 'max:20000'],
        ]);
        if ($registry->hasDriver($data['key'])) {
            throw ValidationException::withMessages(['key' => 'This driver key is already registered. Choose a new key.']);
        }
        foreach (['products_path', 'categories_path', 'collection_path'] as $path) {
            if (($data[$path] ?? null) !== null && ! $this->isSafeRelativePath($data[$path])) {
                throw ValidationException::withMessages([$path => 'Use a relative API path without a leading slash, query string, or .. traversal.']);
            }
        }
        $mapping = $this->decodeFieldMapping($data['field_mapping'] ?? null);

        DropshipDriverProfile::create([
            'key' => $data['key'],
            'name' => $data['name'],
            'auth_key_header' => $data['auth_key_header'],
            'auth_secret_header' => $data['auth_secret_header'],
            'products_path' => $data['products_path'],
            'categories_path' => $data['categories_path'] ?? null,
            'collection_path' => $data['collection_path'] ?? null,
            'pagination_param' => $data['pagination_param'],
            'default_currency' => strtoupper($data['default_currency']),
            'field_mapping' => $mapping,
            'is_active' => true,
        ]);

        return back()->with('status', 'REST driver profile saved. It is now available as a supplier driver.');
    }

    public function toggleDriverProfile(DropshipDriverProfile $profile)
    {
        $profile->forceFill(['is_active' => ! $profile->is_active])->save();

        return back()->with('status', $profile->is_active ? 'REST driver profile enabled.' : 'REST driver profile disabled.');
    }

    public function updateDriverProfile(Request $request, DropshipDriverProfile $profile)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'auth_key_header' => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]*$/'],
            'auth_secret_header' => ['required', 'string', 'max:100', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]*$/'],
            'products_path' => ['required', 'string', 'max:255'],
            'categories_path' => ['nullable', 'string', 'max:255'],
            'collection_path' => ['nullable', 'string', 'max:255'],
            'pagination_param' => ['required', 'string', 'max:80', 'regex:/^[A-Za-z0-9_-]+$/'],
            'default_currency' => ['required', 'string', 'size:3', 'regex:/^[A-Za-z]{3}$/'],
            'field_mapping' => ['nullable', 'string', 'max:20000'],
        ]);
        foreach (['products_path', 'categories_path', 'collection_path'] as $path) {
            if (($data[$path] ?? null) !== null && $data[$path] !== '' && ! $this->isSafeRelativePath($data[$path])) {
                throw ValidationException::withMessages([$path => 'Use a relative API path without a leading slash, query string, or .. traversal.']);
            }
        }

        $profile->forceFill([
            'name' => $data['name'],
            'auth_key_header' => $data['auth_key_header'],
            'auth_secret_header' => $data['auth_secret_header'],
            'products_path' => $data['products_path'],
            'categories_path' => $data['categories_path'] ?? null,
            'collection_path' => $data['collection_path'] ?? null,
            'pagination_param' => $data['pagination_param'],
            'default_currency' => strtoupper($data['default_currency']),
            'field_mapping' => $this->decodeFieldMapping($data['field_mapping'] ?? null),
        ])->save();

        return back()->with('status', 'Supplier API profile updated.');
    }

    private function decodeFieldMapping(?string $json): ?array
    {
        if (trim((string) $json) === '') {
            return null;
        }
        $mapping = json_decode($json, true);
        if (! is_array($mapping)) {
            throw ValidationException::withMessages(['field_mapping' => 'Field mapping must be valid JSON.']);
        }

        return $mapping;
    }

    private function isSafeRelativePath(?string $path): bool
    {
        return is_string($path) && $path !== '' && ! str_starts_with($path, '/') && ! str_contains($path, '..') && ! preg_match('/[?#]/', $path);
    }

    private function uniqueSupplierKey(?string $requested, string $name, string $driverKey): string
    {
        $base = Str::slug(trim((string) ($requested ?: $name ?: $driverKey)), '-');
        $base = substr($base !== '' ? $base : 'supplier', 0, 70);
        $candidate = $base;
        $suffix = 2;
        while (DropshipSupplier::withTrashed()->where('key', $candidate)->exists()) {
            $candidate = substr($base, 0, 70 - strlen((string) $suffix) - 1).'-'.$suffix++;
        }

        return $candidate;
    }

    public function store(Request $request, SupplierRegistry $registry)
    {
        $data = $request->validate([
            'supplier_id' => ['nullable', 'integer', 'exists:dropship_suppliers,id'],
            'key' => ['nullable', 'string', 'max:80', 'regex:/^[a-z0-9][a-z0-9_-]*$/', 'unique:dropship_suppliers,key'],
            'name' => ['required_without:supplier_id', 'nullable', 'string', 'max:120'],
            'driver_key' => ['required', 'string', 'max:80'],
            'base_url' => ['required', 'url:https', 'max:255'],
            'category_endpoint' => ['nullable', 'string', 'max:255'],
            'api_key' => ['nullable', 'string', 'max:1000'],
            'secret_key' => ['nullable', 'string', 'max:1000'],
            'import_status' => ['nullable', 'in:draft,publish,pending,private'],
            'import_images' => ['nullable', 'boolean'],
            'import_variations' => ['nullable', 'boolean'],
        ]);
        if (! $registry->hasDriver($data['driver_key'])) {
            throw ValidationException::withMessages(['driver_key' => 'This supplier driver is not registered by the application.']);
        }
        $supplier = DB::transaction(function () use ($request, $data): DropshipSupplier {
            $supplier = isset($data['supplier_id']) ? DropshipSupplier::query()->lockForUpdate()->find($data['supplier_id']) : null;
            if (isset($data['supplier_id']) && ($supplier === null || ! $supplier->is_active || app(SupplierAssociationService::class)->hasIntegration($supplier))) {
                throw ValidationException::withMessages(['supplier_id' => 'Choose an active supplier without an existing API connection. Edit an existing connection instead of creating another one.']);
            }
            $before = $supplier ? ['driver_key' => $supplier->driver_key] : null;
            $fields = [
                'driver_key' => $data['driver_key'],
                'base_url' => $data['base_url'],
                'api_key' => $data['api_key'] ?? null,
                'secret_key' => $data['secret_key'] ?? null,
                'sync_rules' => [
                    'category_endpoint' => $data['category_endpoint'] ?? null,
                    'import_status' => $data['import_status'] ?? 'draft',
                    'import_images' => (bool) ($data['import_images'] ?? false),
                    'import_variations' => (bool) ($data['import_variations'] ?? false),
                ],
            ];
            if ($supplier) {
                $supplier->forceFill([...$fields, 'updated_by' => $request->user()?->id])->save();
            } else {
                $supplier = DropshipSupplier::create([
                    ...$fields, 'name' => $data['name'], 'supplier_type' => 'dropshipping',
                    'key' => $this->uniqueSupplierKey($data['key'] ?? null, $data['name'], $data['driver_key']),
                    'is_active' => false,
                ]);
                $supplier->forceFill(['supplier_code' => 'SUP-'.str_pad((string) $supplier->id, 5, '0', STR_PAD_LEFT), 'created_by' => $request->user()?->id, 'updated_by' => $request->user()?->id])->saveQuietly();
            }
            SupplierAudit::create(['supplier_id' => $supplier->id, 'actor_id' => $request->user()?->id, 'actor_name' => $request->user()?->name, 'event' => 'integration_connected', 'before' => $before, 'after' => ['driver_key' => $supplier->driver_key], 'metadata' => ['integration_key' => $supplier->key]]);

            return $supplier;
        });

        return redirect()->route('admin.dropshipping.settings', ['supplier_id' => $supplier->id])
            ->with('status', 'Supplier connection saved. Test the connection before importing products.');
    }

    public function update(Request $request, DropshipSupplier $supplier, SupplierRegistry $registry)
    {
        abort_unless(app(SupplierAssociationService::class)->hasIntegration($supplier), 422, 'Connect this supplier using New connection first.');
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'driver_key' => ['required', 'string', 'max:80'],
            'base_url' => ['required', 'url:https', 'max:255'],
            'category_endpoint' => ['nullable', 'string', 'max:255'],
            'api_key' => ['nullable', 'string', 'max:1000'],
            'secret_key' => ['nullable', 'string', 'max:1000'],
            'import_status' => ['nullable', 'in:draft,publish,pending,private'],
            'import_images' => ['nullable', 'boolean'],
            'import_variations' => ['nullable', 'boolean'],
        ]);
        if (! $registry->hasDriver($data['driver_key'])) {
            throw ValidationException::withMessages(['driver_key' => 'This supplier driver is not registered by the application.']);
        }

        foreach (['api_key', 'secret_key'] as $credential) {
            if (trim((string) ($data[$credential] ?? '')) === '') {
                unset($data[$credential]);
            }
        }
        DB::transaction(function () use ($request, $supplier, $data): void {
            $supplier = DropshipSupplier::query()->lockForUpdate()->findOrFail($supplier->id);
            if ($data['driver_key'] !== $supplier->driver_key && (
                $supplier->products()->exists() || $supplier->categories()->exists() || $supplier->categoryMappings()->exists()
                || $supplier->syncRuns()->whereIn('status', ['queued', 'running', 'paused'])->exists()
            )) {
                throw ValidationException::withMessages(['driver_key' => 'This integration already has supplier catalog data or an unfinished sync. Keep its provider profile. Configure the new provider separately and use Re-link & Sync for a validated product transfer.']);
            }
            $before = ['driver_key' => $supplier->driver_key];
            $syncRules = is_array($supplier->sync_rules) ? $supplier->sync_rules : [];
            if (array_key_exists('category_endpoint', $data)) {
                $syncRules['category_endpoint'] = $data['category_endpoint'];
            }
            $syncRules['import_status'] = $data['import_status'] ?? ($syncRules['import_status'] ?? 'draft');
            $syncRules['import_images'] = (bool) ($data['import_images'] ?? ($syncRules['import_images'] ?? false));
            $syncRules['import_variations'] = (bool) ($data['import_variations'] ?? ($syncRules['import_variations'] ?? false));

            $supplier->forceFill([
                'driver_key' => $data['driver_key'],
                'base_url' => $data['base_url'],
                'sync_rules' => $syncRules,
                'updated_by' => $request->user()?->id,
                ...array_intersect_key($data, array_flip(['api_key', 'secret_key'])),
            ])->save();
            SupplierAudit::create(['supplier_id' => $supplier->id, 'actor_id' => $request->user()?->id, 'actor_name' => $request->user()?->name,
                'event' => 'integration_updated', 'before' => $before, 'after' => ['driver_key' => $supplier->driver_key],
                'metadata' => ['integration_key' => $supplier->key]]);
        });

        return back()->with('status', 'Supplier updated.');
    }

    public function toggle(Request $request, DropshipSupplier $supplier)
    {
        abort_unless($supplier->hasIntegration(), 422, 'Manage ordinary supplier status in Supplier Management.');
        DB::transaction(function () use ($supplier, $request): void {
            $supplier = DropshipSupplier::query()->lockForUpdate()->findOrFail($supplier->id);
            $before = (bool) $supplier->is_active;
            $supplier->forceFill(['is_active' => ! $before, 'updated_by' => $request->user()?->id])->save();
            SupplierAudit::create(['supplier_id' => $supplier->id, 'actor_id' => $request->user()?->id, 'actor_name' => $request->user()?->name,
                'event' => $before ? 'deactivated' : 'activated', 'before' => ['is_active' => $before], 'after' => ['is_active' => ! $before],
                'metadata' => ['integration_key' => $supplier->key]]);
        });
        $supplier->refresh();

        return back()->with('status', $supplier->is_active ? 'Supplier activated.' : 'Supplier disabled.');
    }

    public function testConnection(DropshipSupplier $supplier)
    {
        // A connection check is a short interactive action. Run this one
        // synchronously so the admin sees success/failure on the next page
        // load; catalog and price/stock syncs remain queued operations.
        try {
            TestSupplierConnection::dispatchSync($supplier->id);
        } catch (Throwable) {
            $supplier->forceFill([
                'last_connection_status' => 'failed',
                'last_connection_message' => 'Supplier connection check could not be completed.',
                'last_connection_tested_at' => now(),
            ])->save();
        }

        $supplier->refresh();
        $message = $supplier->last_connection_message ?: ($supplier->last_connection_status === 'success'
            ? 'Connection succeeded.'
            : 'Supplier connection failed.');

        return back()->with('status', $message);
    }

    public function catalog(DropshipSupplier $supplier, SyncRunService $syncRuns)
    {
        $existing = $this->unfinishedCatalogRun($supplier);
        if ($existing !== null) {
            return $this->resumeCatalogRun($existing);
        }

        $run = $syncRuns->createRun($supplier, 'catalog', request()->user());
        StartSupplierCatalogSync::dispatch($run->id);

        return back();
    }

    public function priceStock(DropshipSupplier $supplier, SyncRunService $syncRuns)
    {
        $run = $syncRuns->createRun($supplier, 'price_stock', request()->user());
        StartSupplierPriceStockSync::dispatch($run->id);

        return back();
    }

    public function cancelRun(DropshipSyncRun $run, SyncRunService $syncRuns)
    {
        abort_unless($syncRuns->cancel($run), 409, 'This sync run is no longer cancellable.');

        return back()->with('status', 'Sync run cancellation requested.');
    }

    public function runDetails(DropshipSyncRun $run)
    {
        $run->load([
            'supplier:id,name,key',
            'items' => fn ($query) => $query->latest('id')->limit(100),
        ]);

        return response()->json([
            'id' => $run->id,
            'supplier' => $run->supplier ? ['name' => $run->supplier->name, 'key' => $run->supplier->key] : null,
            'type' => $run->type,
            'status' => $run->status,
            'total_items' => $run->total_items,
            'processed_items' => $run->processed_items,
            'success_items' => $run->success_items,
            'failed_items' => $run->failed_items,
            'error_summary' => $run->error_summary ?: $run->items->first(fn ($item) => ! empty($item->error_summary))?->error_summary,
            'started_at' => $run->started_at?->toIso8601String(),
            'finished_at' => $run->finished_at?->toIso8601String(),
            'items' => $run->items->map(fn ($item) => [
                'id' => $item->id,
                'key' => $item->item_key,
                'status' => $item->status,
                'error' => $item->error_summary,
                'started_at' => $item->started_at?->toIso8601String(),
                'finished_at' => $item->finished_at?->toIso8601String(),
            ])->values(),
        ]);
    }

    public function workImportedProductQueue(Request $request, DropshipSyncRun $run, SyncRunService $syncRuns)
    {
        $data = $request->validate([
            'batch_size' => ['nullable', 'integer', 'min:1', 'max:25'],
        ]);
        abort_unless($run->type === 'imported_product_sync', 404);
        abort_unless(in_array($run->status, [SyncRunState::QUEUED, SyncRunState::RUNNING], true), 409, 'No active imported-product sync run exists.');

        if ($run->status === SyncRunState::QUEUED) {
            StartImportedProductSync::dispatchSync($run->id, false);
            $run->refresh();
        }

        $processed = 0;
        $batchSize = $data['batch_size'] ?? config('dropshipping.imported_sync.browser_batch_size', 10);
        while ($processed < $batchSize && $run->status === SyncRunState::RUNNING) {
            $next = $run->items()
                ->where('status', SyncRunState::ITEM_QUEUED)
                ->orderBy('id')
                ->first(['item_key']);

            if ($next === null || ! preg_match('/^product:(\d+)$/', $next->item_key, $matches)) {
                $syncRuns->finalize($run);
                break;
            }

            SyncImportedProductItem::dispatchSync($run->id, (int) $matches[1], false);
            $processed++;
            $run->refresh();
        }

        return response()->json(['run' => $run->fresh(), 'processed' => $processed]);
    }

    public function retryFailedImportedProductSync(DropshipSyncRun $run, SyncRunService $syncRuns)
    {
        abort_unless($run->type === 'imported_product_sync', 404);
        abort_unless($run->supplier !== null, 409, 'The supplier for this sync run is no longer available.');

        $ids = $run->items()
            ->where('status', SyncRunState::ITEM_FAILED)
            ->pluck('item_key')
            ->map(fn (string $key): ?int => preg_match('/^product:(\d+)$/', $key, $matches) ? (int) $matches[1] : null)
            ->filter()
            ->values()
            ->all();
        abort_if($ids === [], 409, 'This run has no failed imported products to retry.');

        $hasActiveRun = $run->supplier->syncRuns()
            ->where('type', 'imported_product_sync')
            ->whereIn('status', [SyncRunState::QUEUED, SyncRunState::RUNNING])
            ->exists();
        if ($hasActiveRun) {
            return back()->with('status', 'A price and data synchronization is already running for the selected supplier(s).');
        }

        $retry = $syncRuns->createRun(
            $run->supplier,
            'imported_product_sync',
            request()->user(),
            ['supplier_product_ids' => $ids, 'retry_of_run_id' => $run->id],
        );
        StartImportedProductSync::dispatch($retry->id);

        return back()->with('status', count($ids).' failed imported product(s) were queued for retry.');
    }

    public function pauseCatalogRun(DropshipSyncRun $run)
    {
        abort_unless($run->type === 'catalog', 404);
        abort_unless(in_array($run->status, [SyncRunState::QUEUED, SyncRunState::RUNNING], true), 409, 'Only active catalog sync runs can be stopped.');

        DropshipSyncRun::query()
            ->where('supplier_id', $run->supplier_id)
            ->where('type', 'catalog')
            ->whereIn('status', [SyncRunState::QUEUED, SyncRunState::RUNNING])
            ->update(['status' => SyncRunState::PAUSED, 'updated_at' => now()]);

        return back()->with('status', 'Catalog sync stopped. You can resume unfinished pages.');
    }

    public function resumeCatalogRun(DropshipSyncRun $run)
    {
        abort_unless($run->type === 'catalog', 404);
        abort_unless(in_array($run->status, [SyncRunState::QUEUED, SyncRunState::RUNNING, SyncRunState::PAUSED], true), 409, 'Only unfinished catalog sync runs can be resumed.');

        if ($run->status === SyncRunState::PAUSED) {
            $run->forceFill(['status' => SyncRunState::RUNNING])->save();
        }

        $unfinishedItems = $run->items()
            ->whereIn('status', [SyncRunState::ITEM_QUEUED, SyncRunState::ITEM_RUNNING])
            ->get(['id', 'item_key', 'status']);

        if ($unfinishedItems->isEmpty()) {
            StartSupplierCatalogSync::dispatch($run->id);

            return back()->with('status', 'Catalog sync resume queued.');
        }

        foreach ($unfinishedItems as $item) {
            if ($item->status === SyncRunState::ITEM_RUNNING) {
                $item->forceFill([
                    'status' => SyncRunState::ITEM_QUEUED,
                    'started_at' => null,
                ])->save();
            }

            if (preg_match('/^page:(\d+)$/', $item->item_key, $matches)) {
                SyncSupplierCatalogPage::dispatch($run->id, (int) $matches[1]);
            }
        }

        DropshipSyncRun::query()
            ->where('supplier_id', $run->supplier_id)
            ->where('type', 'catalog')
            ->where('id', '!=', $run->id)
            ->whereIn('status', [SyncRunState::QUEUED, SyncRunState::RUNNING])
            ->update(['status' => SyncRunState::PAUSED, 'updated_at' => now()]);

        return back()->with('status', 'Unfinished catalog sync pages were queued again.');
    }

    public function workCatalogQueue(DropshipSupplier $supplier)
    {
        $run = $this->unfinishedCatalogRun($supplier);
        abort_unless($run !== null, 409, 'No unfinished catalog sync run exists.');
        abort_unless($run->status !== SyncRunState::PAUSED, 409, 'Catalog sync is stopped.');

        $item = $run->items()
            ->whereIn('status', [SyncRunState::ITEM_QUEUED, SyncRunState::ITEM_RUNNING])
            ->orderBy('id')
            ->first(['id', 'item_key', 'status']);

        try {
            if ($item === null) {
                StartSupplierCatalogSync::dispatchSync($run->id);
            } elseif (preg_match('/^page:(\d+)$/', $item->item_key, $matches)) {
                if ($item->status === SyncRunState::ITEM_RUNNING) {
                    $item->forceFill([
                        'status' => SyncRunState::ITEM_QUEUED,
                        'started_at' => null,
                    ])->save();
                }

                SyncSupplierCatalogPage::dispatchSync($run->id, (int) $matches[1]);
            }
        } catch (Throwable $exception) {
            report($exception);
            $errorMsg = trim($exception->getMessage());
            $errorSummary = $errorMsg !== '' ? $errorMsg : 'Catalog sync failed.';
            if ($item !== null) {
                app(SyncRunService::class)->failPendingItem($run, $item->item_key, $errorSummary);
            }
            $run->update(['error_summary' => $errorSummary]);
            app(SyncRunService::class)->finalize($run);
        }

        return response()->json([
            'status' => 'processed',
            'progress' => $this->catalogProgressData($supplier),
            'run' => $this->unfinishedCatalogRun($supplier),
        ]);
    }

    public function activeRun(DropshipSupplier $supplier)
    {
        $run = $this->unfinishedCatalogRun($supplier);

        return response()->json($run);
    }

    public function catalogProgress(DropshipSupplier $supplier)
    {
        return response()->json($this->catalogProgressData($supplier));
    }

    private function unfinishedCatalogRun(DropshipSupplier $supplier): ?DropshipSyncRun
    {
        return $supplier->syncRuns()
            ->where('type', 'catalog')
            ->whereIn('status', [SyncRunState::QUEUED, SyncRunState::RUNNING, SyncRunState::PAUSED])
            ->orderByDesc('processed_items')
            ->orderByRaw("case when status = 'running' then 0 when status = 'paused' then 1 else 2 end")
            ->orderByDesc('id')
            ->first();
    }

    private function catalogProgressData(DropshipSupplier $supplier): array
    {
        $run = $this->unfinishedCatalogRun($supplier);
        if ($run === null) {
            return [
                'run' => null,
                'items' => [],
                'queue_jobs' => DB::table('jobs')->count(),
                'mirrored_products' => $supplier->products()->count(),
                'mirrored_variants' => $supplier->variants()->count(),
            ];
        }

        return [
            'run' => $run,
            'items' => $run->items()
                ->orderBy('id')
                ->get(['item_key', 'status', 'error_summary', 'started_at', 'finished_at', 'updated_at']),
            'queue_jobs' => DB::table('jobs')->count(),
            'mirrored_products' => $supplier->products()->count(),
            'mirrored_variants' => $supplier->variants()->count(),
        ];
    }

    private function dropshippingProductOrder(string $orderBy): string
    {
        return in_array($orderBy, [
            'newest', 'oldest', 'name_asc', 'name_desc', 'price_asc', 'price_desc', 'profit_asc', 'profit_desc', 'stock_asc', 'stock_desc',
        ], true) ? $orderBy : 'newest';
    }
}
