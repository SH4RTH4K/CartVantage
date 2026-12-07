<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\IndexInventoryRequest;
use App\Models\Category;
use App\Models\DropshipSupplier;
use App\Models\InventoryAdjustment;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use App\Services\CategoryHierarchyService;
use App\Services\InventoryStockService;
use App\Services\ProductCatalogService;
use App\Services\ProductPricingService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Inertia\Inertia;
use Inertia\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;

class InventoryController extends Controller
{
    public function index(IndexInventoryRequest $request): Response
    {
        [$query, $filters] = $this->filteredQuery($request, false);
        $totals = (clone $query)->selectRaw('COUNT(*) AS total, SUM(CASE WHEN (stock_quantity + sourced_stock_quantity) > 5 THEN 1 ELSE 0 END) AS in_stock, SUM(CASE WHEN (stock_quantity + sourced_stock_quantity) BETWEEN 1 AND 5 THEN 1 ELSE 0 END) AS low_stock, SUM(CASE WHEN (stock_quantity + sourced_stock_quantity) = 0 THEN 1 ELSE 0 END) AS out_stock')->first();
        $localUnits = (clone $query)->where('source_type', '!=', 'dropshipping')->whereDoesntHave('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true))->sum('stock_quantity');
        $localUnits += (clone $query)->sum('sourced_stock_quantity');
        $supplierUnits = (clone $query)->where(fn ($q) => $q->where('source_type', 'dropshipping')->orWhereHas('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true)))->sum('stock_quantity');
        $this->applyStockFilter($query, $filters['stock_level']);
        $matchingUnits = (clone $query)->where('source_type', '!=', 'dropshipping')->whereDoesntHave('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true))->sum('stock_quantity');
        $matchingUnits += (clone $query)->sum('sourced_stock_quantity');
        $matchingSupplierUnits = (clone $query)->where(fn ($q) => $q->where('source_type', 'dropshipping')->orWhereHas('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true)))->sum('stock_quantity');
        $this->applySort($query, $filters['order']);
        $query->with('category', 'images', 'variants', 'supplier', 'supplierLinks.supplierProduct.supplier')->withCount('variants');

        $products = $query->paginate($filters['per_page'])->withQueryString();
        $awaitingByProduct = $this->awaitingSourcingCounts($products->pluck('id')->all());
        $products->through(fn ($product) => $this->row($product, $awaitingByProduct[$product->id] ?? 0));

        $user = $request->user();

        return Inertia::render('Admin/Inventory/Index', [
            ...$filters,
            'products' => $products,
            'categories' => app(CategoryHierarchyService::class)->options(),
            'suppliers' => DropshipSupplier::orderBy('name')->get(['id', 'name', 'is_active']),
            'summary' => [...collect(['total', 'in_stock', 'low_stock', 'out_stock'])->mapWithKeys(fn ($key) => [$key => (int) $totals->$key])->all(), 'units' => (int) $localUnits, 'supplier_units' => (int) $supplierUnits],
            'matching_units' => (int) $matchingUnits,
            'matching_supplier_units' => (int) $matchingSupplierUnits,
            'can_adjust' => $user->hasPermission('inventory.edit'),
            'can_resume' => $user->hasPermission('inventory.execute'),
            'can_export' => $user->hasPermission('inventory.execute'),
            'can_view_history' => $user->hasPermission('stock_history.view'),
            'can_add_product' => $user->hasPermission('products.add'),
            'can_edit_product' => $user->hasPermission('products.edit'),
            'can_toggle_sourcing' => $user->hasPermission('products.edit'),
        ]);
    }

    public function adjust(Request $request, InventoryStockService $stock)
    {
        $data = $request->validate([
            'items' => ['required', 'array', 'min:1', 'max:100'],
            'items.*.product_id' => ['required', 'integer', 'distinct', 'exists:products,id'],
            'items.*.expected_stock' => ['required', 'integer', 'min:0', 'max:4294967295'],
            'operation' => ['required', 'in:add,remove,set'],
            'quantity' => ['required', 'integer', 'min:'.($request->input('operation') === 'set' ? 0 : 1), 'max:4294967295'],
            'reason' => ['required', 'string', 'max:500'],
            'protect_supplier_stock' => ['required', 'boolean'],
            'movement_type' => ['sometimes', 'in:opening,stock_in,stock_out,adjustment,return_in,damaged'],
            'reference' => ['nullable', 'string', 'max:120'],
            'supplier_id' => ['sometimes', 'nullable', 'integer', Rule::exists('dropship_suppliers', 'id')->where('is_active', true)],
        ]);
        $count = $stock->adjust($request->user(), $data['items'], $data['operation'], $data['quantity'], $data['reason'], (bool) $data['protect_supplier_stock'], array_intersect_key($data, array_flip(['movement_type', 'reference', 'supplier_id'])));

        return back()->with('status', "Stock adjusted for {$count} product(s).");
    }

    public function updateStock(Request $request, Product $product, InventoryStockService $stock)
    {
        $data = $request->validate([
            'stock_quantity' => ['required', 'integer', 'min:0', 'max:4294967295'],
            'expected_stock' => ['required', 'integer', 'min:0', 'max:4294967295'],
            'reason' => ['required', 'string', 'max:500'], 'protect_supplier_stock' => ['required', 'boolean'],
            'reference' => ['nullable', 'string', 'max:120'],
        ]);
        $stock->adjust($request->user(), [['product_id' => $product->id, 'expected_stock' => $data['expected_stock']]], 'set', $data['stock_quantity'], $data['reason'], (bool) $data['protect_supplier_stock'], ['reference' => $data['reference'] ?? null]);

        return back()->with('status', 'Stock adjustment saved.');
    }

    public function history(Product $product)
    {
        return response()->json(InventoryAdjustment::where('product_id', $product->id)->with('user:id,name', 'supplier:id,name,supplier_code')->latest('id')->paginate(15)->through(fn ($adjustment) => [
            'id' => $adjustment->id, 'operation' => $adjustment->operation,
            'before' => $adjustment->stock_before, 'after' => $adjustment->stock_after, 'change' => $adjustment->change,
            'reason' => $adjustment->reason, 'actor' => $adjustment->actor_name ?? $adjustment->user?->name ?? 'Former staff member',
            'supplier_sync_paused' => $adjustment->supplier_sync_paused,
            'supplier' => $adjustment->supplier?->name,
            'supplier_id' => $adjustment->supplier_id, 'supplier_code' => $adjustment->supplier?->supplier_code,
            'movement_type' => $adjustment->movement_type, 'reference' => $adjustment->reference, 'stock_scope' => $adjustment->stock_scope,
            'created_at' => $adjustment->created_at->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
        ]))->header('Cache-Control', 'private, no-store');
    }

    public function resume(Request $request, Product $product, InventoryStockService $stock)
    {
        $stock->resume($request->user(), $product);

        return back()->with('status', 'Supplier stock sync resumed. The next sync will refresh stock from the supplier.');
    }

    public function movements(Request $request)
    {
        [$query, $filters] = $this->movementQuery($request);
        $totals = (clone $query)->selectRaw(
            'COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN inventory_adjustments.change > 0 THEN inventory_adjustments.change ELSE 0 END), 0) AS units_in,
            COALESCE(SUM(CASE WHEN inventory_adjustments.change < 0 THEN ABS(inventory_adjustments.change) ELSE 0 END), 0) AS units_out,
            COALESCE(SUM(inventory_adjustments.change), 0) AS net_change,
            COALESCE(SUM(CASE WHEN supplier_sync_paused = 1 THEN 1 ELSE 0 END), 0) AS sync_paused'
        )->first();
        $this->applyMovementSort($query, $filters['order']);
        $movements = $query->paginate($filters['per_page'])->withQueryString();

        $orderNumbers = $movements->getCollection()
            ->map(fn ($item) => $this->extractOrderNumber($item->reference))
            ->filter()
            ->unique()
            ->values()
            ->all();
        $orderIds = $orderNumbers !== []
            ? Order::whereIn('order_number', $orderNumbers)->pluck('id', 'order_number')->all()
            : [];

        $movements->through(fn ($item) => $this->movementRow($item, $orderIds));

        $actorIds = InventoryAdjustment::whereNotNull('user_id')->distinct()->pluck('user_id');
        $user = $request->user();

        return Inertia::render('Admin/Inventory/History', [
            ...$filters,
            'movements' => $movements,
            'suppliers' => DropshipSupplier::orderBy('name')->get(['id', 'name', 'supplier_code']),
            'actors' => $actorIds->isNotEmpty() ? User::whereIn('id', $actorIds)->orderBy('name')->get(['id', 'name']) : [],
            'summary' => [
                'total' => (int) ($totals->total ?? 0),
                'units_in' => (int) ($totals->units_in ?? 0),
                'units_out' => (int) ($totals->units_out ?? 0),
                'net_change' => (int) ($totals->net_change ?? 0),
                'sync_paused' => (int) ($totals->sync_paused ?? 0),
            ],
            'can_export' => $user->hasPermission('stock_history.execute'),
            'can_view_inventory' => $user->hasPermission('inventory.view'),
            'can_edit_product' => $user->hasPermission('products.edit'),
            'can_view_orders' => $user->hasPermission('orders.view'),
        ]);
    }

    public function exportHistory(Request $request)
    {
        [$query, $filters] = $this->movementQuery($request);
        $this->applyMovementSort($query, $filters['order']);

        return response()->streamDownload(function () use ($query) {
            $output = fopen('php://output', 'w');
            fwrite($output, "\xEF\xBB\xBF");
            fputcsv($output, ['Movement ID', 'Product', 'SKU', 'Supplier', 'Supplier code', 'Movement type', 'Stock ownership', 'Before', 'Change', 'After', 'Supplier sync paused', 'Reference', 'Reason', 'Performed by', 'Date (Dhaka)'], ',', '"', '');
            foreach ($query->lazy(200) as $item) {
                $row = $this->movementRow($item);
                $values = [$row['id'], $row['product_name'], $row['sku'], $row['supplier'], $row['supplier_code'], $row['movement_type'] ?? $row['operation'], $row['stock_scope'], $row['before'], $row['change'], $row['after'], $row['supplier_sync_paused'] ? 'Yes' : 'No', $row['reference'], $row['reason'], $row['actor'], $row['created_at']];
                fputcsv($output, array_map(fn ($value) => is_string($value) && preg_match('/^[=+@\-\t\r]/', $value) ? "'".$value : $value, $values), ',', '"', '');
            }
            fclose($output);
        }, 'stock-history-'.now('Asia/Dhaka')->format('Y-m-d').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
    }

    private function movementQuery(Request $request): array
    {
        $rawTerm = mb_substr(trim((string) $request->input('q', '')), 0, 200);
        $filters = [
            'q' => preg_replace('/\s+/u', ' ', $rawTerm) ?? $rawTerm,
            'supplier' => $request->integer('supplier') ?: ($request->integer('supplier_id') ?: null),
            'stock_scope' => in_array($request->input('stock_scope'), ['local', 'supplier'], true) ? $request->input('stock_scope') : '',
            'movement_type' => in_array($request->input('movement_type'), ['opening', 'stock_in', 'stock_out', 'adjustment', 'return_in', 'damaged', 'sync_resume'], true) ? $request->input('movement_type') : '',
            'direction' => in_array($request->input('direction'), ['in', 'out', 'neutral'], true) ? $request->input('direction') : '',
            'sync_paused' => in_array((string) $request->input('sync_paused', ''), ['1', 'true'], true) ? '1' : '',
            'actor' => $request->integer('actor') ?: null,
            'product_id' => $request->integer('product_id') ?: null,
            'date_from' => $this->validDhakaDate($request->input('date_from') ?: $request->input('from')),
            'date_to' => $this->validDhakaDate($request->input('date_to') ?: $request->input('to')),
            'order' => in_array($request->input('order'), ['newest', 'oldest', 'largest_gain', 'largest_drop'], true) ? $request->input('order') : 'newest',
            'per_page' => in_array($request->integer('per_page', 25), [25, 50, 100], true) ? $request->integer('per_page', 25) : 25,
        ];

        $query = InventoryAdjustment::query()->with('user:id,name', 'supplier:id,name,supplier_code');
        if ($filters['q'] !== '') {
            foreach (preg_split('/\s+/u', $filters['q'], 20) ?: [$filters['q']] as $word) {
                $pattern = '%'.ProductCatalogService::escapeLike($word).'%';
                $query->where(function (Builder $q) use ($word, $pattern) {
                    $q->whereRaw("product_name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("COALESCE(sku, '') LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("COALESCE(reference, '') LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("COALESCE(reason, '') LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("COALESCE(actor_name, '') LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereHas('user', fn (Builder $u) => $u->whereRaw("name LIKE ? ESCAPE '!'", [$pattern]))
                        ->orWhereHas('supplier', fn (Builder $s) => $s->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])->orWhereRaw("COALESCE(supplier_code, '') LIKE ? ESCAPE '!'", [$pattern]));
                    if (preg_match('/^#(\d+)$/', $word, $m)) {
                        $q->orWhere('id', (int) $m[1]);
                    }
                });
            }
        }
        if ($filters['supplier']) {
            $query->where('supplier_id', $filters['supplier']);
        }
        if ($filters['stock_scope']) {
            $query->where('stock_scope', $filters['stock_scope']);
        }
        if ($filters['movement_type']) {
            $type = $filters['movement_type'];
            $query->where(fn ($q) => $q->where('movement_type', $type)->orWhere(fn ($q) => $q->whereNull('movement_type')->where('operation', match ($type) {
                'stock_in' => 'add', 'stock_out' => 'remove', 'adjustment' => 'set', default => $type
            })));
        }
        match ($filters['direction']) {
            'in' => $query->where('change', '>', 0),
            'out' => $query->where('change', '<', 0),
            'neutral' => $query->where('change', 0),
            default => null,
        };
        if ($filters['sync_paused'] === '1') {
            $query->where('supplier_sync_paused', true);
        }
        if ($filters['actor']) {
            $query->where('user_id', $filters['actor']);
        }
        if ($filters['product_id']) {
            $query->where('product_id', $filters['product_id']);
        }
        if ($filters['date_from'] !== '') {
            $start = Carbon::createFromFormat('Y-m-d', $filters['date_from'], 'Asia/Dhaka')->startOfDay()->setTimezone(config('app.timezone'));
            $query->where('created_at', '>=', $start);
        }
        if ($filters['date_to'] !== '') {
            $end = Carbon::createFromFormat('Y-m-d', $filters['date_to'], 'Asia/Dhaka')->endOfDay()->setTimezone(config('app.timezone'));
            $query->where('created_at', '<=', $end);
        }

        return [$query, $filters];
    }

    private function applyMovementSort(Builder $query, string $order): void
    {
        match ($order) {
            'oldest' => $query->orderBy('id'),
            'largest_gain' => $query->orderByDesc('change')->orderByDesc('id'),
            'largest_drop' => $query->orderBy('change')->orderByDesc('id'),
            default => $query->latest('id'),
        };
    }

    private function validDhakaDate(mixed $value): string
    {
        if (! is_string($value) || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', trim($value))) {
            return '';
        }
        $date = Carbon::createFromFormat('Y-m-d', trim($value), 'Asia/Dhaka');

        return $date && $date->format('Y-m-d') === trim($value) ? $date->format('Y-m-d') : '';
    }

    private function extractOrderNumber(?string $reference): ?string
    {
        return is_string($reference) && preg_match('/^Order\s+([A-Z0-9\-]+)/i', trim($reference), $m) ? $m[1] : null;
    }

    private function movementRow(InventoryAdjustment $item, array $orderIds = []): array
    {
        $orderNumber = $this->extractOrderNumber($item->reference);

        return [
            'id' => $item->id, 'product_id' => $item->product_id, 'product_name' => $item->product_name, 'sku' => $item->sku,
            'supplier_id' => $item->supplier_id, 'supplier' => $item->supplier?->name, 'supplier_code' => $item->supplier?->supplier_code,
            'operation' => $item->operation, 'movement_type' => $item->movement_type,
            'stock_scope' => $item->stock_scope, 'before' => $item->stock_before, 'change' => $item->change, 'after' => $item->stock_after,
            'supplier_sync_paused' => (bool) $item->supplier_sync_paused,
            'order_number' => $orderNumber,
            'order_id' => $orderNumber ? ($orderIds[$orderNumber] ?? null) : null,
            'reference' => $item->reference, 'reason' => $item->reason, 'actor' => $item->actor_name ?? $item->user?->name ?? 'Former staff member',
            'created_at' => $item->created_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
        ];
    }

    public function export(IndexInventoryRequest $request): StreamedResponse
    {
        [$query, $filters] = $this->filteredQuery($request);
        $this->applySort($query, $filters['order']);
        $query->with('category', 'images', 'supplier', 'supplierLinks.supplierProduct.supplier')->withCount('variants');

        return response()->streamDownload(function () use ($query) {
            $output = fopen('php://output', 'w');
            fwrite($output, "\xEF\xBB\xBF");
            fputcsv($output, ['SKU', 'Product', 'Category', 'Type', 'Stock', 'Stock status', 'Visibility', 'Stock source', 'Supplier', 'Customer price', 'Regular price', 'Selling price', 'Minimum price', 'Maximum price', 'Product source', 'Stock ownership', 'Local warehouse units', 'Supplier availability', 'Received sourcing units', 'Awaiting sourcing demand', 'Allow ordering without stock', 'Storefront availability'], ',', '"', '');
            $query->chunk(200, function ($chunk) use ($output) {
                $awaiting = $this->awaitingSourcingCounts($chunk->pluck('id')->all());
                foreach ($chunk as $product) {
                    $row = $this->row($product, $awaiting[$product->id] ?? 0);
                    $values = [$product->sku, $product->name, $product->category?->name, $row['has_variants'] ? 'Variable' : 'Simple', $product->stock_quantity, $product->availableStockQuantity() === 0 ? 'Out of stock' : ($product->availableStockQuantity() <= 5 ? 'Low stock' : 'Healthy stock'), $product->is_published ? 'Published' : 'Draft', $row['stock_source'], $row['supplier'], $product->sale_price ?? $product->regular_price, $product->regular_price, $row['selling_price'], $row['minimum_price'], $row['maximum_price'], $row['source_type'], $row['stock_type'] === 'supplier' ? 'Supplier-managed availability' : 'Local inventory', $row['local_stock_quantity'], $row['supplier_stock_quantity'], $row['sourced_stock_quantity'], $row['awaiting_sourcing_units'], $row['allow_backorder'] ? 'Yes' : 'No', $row['availability_label']];
                    fputcsv($output, array_map(fn ($value) => is_string($value) && preg_match('/^[=+@\-\t\r]/', $value) ? "'".$value : $value, $values), ',', '"', '');
                }
            });
            fclose($output);
        }, 'inventory-'.now('Asia/Dhaka')->format('Y-m-d').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
    }

    private function filteredQuery(IndexInventoryRequest $request, bool $includeStock = true): array
    {
        $filters = [
            'q' => mb_substr(trim((string) $request->input('q', '')), 0, 200),
            'category' => $request->integer('category') ?: null,
            'category_scope' => $request->integer('category') && $request->input('category_scope') === 'direct' ? 'direct' : 'all',
            'exclude_category' => $request->integer('exclude_category') ?: null,
            'supplier' => $request->integer('supplier') ?: null,
            'stock_level' => $request->input('stock_level', $request->input('stock', '')),
            'visibility' => $request->input('visibility', ''), 'source' => $request->input('source', ''),
            'product_source' => $request->input('product_source', ''),
            'sourcing' => $request->validated('sourcing') ?? '',
            'type' => $request->input('type', ''),
            'sync_state' => $request->input('sync_state', ''),
            'demand' => $request->input('demand', ''),
            'order' => $request->input('order', 'stock_asc'),
            'per_page' => in_array($request->integer('per_page', 20), [20, 50, 100], true) ? $request->integer('per_page', 20) : 20,
        ];
        foreach ([
            'stock_level' => ['out', 'low', 'in'],
            'visibility' => ['published', 'draft'],
            'source' => ['local', 'supplier', 'manual'],
            'product_source' => ['manual', 'dropshipping', 'other'],
            'type' => ['simple', 'variable'],
            'sync_state' => ['paused', 'auto'],
            'demand' => ['awaiting_sourcing', 'has_sourced_stock'],
        ] as $key => $allowed) {
            if (! in_array($filters[$key], $allowed, true)) {
                $filters[$key] = '';
            }
        }
        if (! in_array($filters['order'], ['stock_asc', 'stock_desc', 'name_asc', 'name_desc', 'price_asc', 'price_desc', 'updated'], true)) {
            $filters['order'] = 'stock_asc';
        }

        $catalog = app(ProductCatalogService::class);
        $query = Product::query();
        $catalog->applySearch($query, $filters['q']);
        $catalog->applyCategory($query, $filters['category'], $filters['category_scope']);
        $catalog->applyExcludeCategory($query, $filters['exclude_category']);

        if ($filters['supplier']) {
            $query->where(fn ($q) => $q->where('supplier_id', $filters['supplier'])->orWhere(fn ($q) => $q->whereNull('supplier_id')->whereHas('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true)->whereHas('supplierProduct', fn ($q) => $q->where('supplier_id', $filters['supplier'])))));
        }
        if ($filters['product_source']) {
            $query->where('source_type', $filters['product_source']);
        }
        if ($filters['sourcing'] !== '') {
            $query->where('allow_backorder', $filters['sourcing'] === 'enabled');
        }
        if ($filters['visibility']) {
            $query->where('is_published', $filters['visibility'] === 'published');
        }
        if ($filters['type'] === 'variable') {
            $query->has('variants');
        }
        if ($filters['type'] === 'simple') {
            $query->doesntHave('variants');
        }
        $automatic = fn ($q) => $q->where('product_created_by_integration', true)->where('sync_status', 'active')->where('field_sync_rules->stock', true);
        if ($filters['source'] === 'local') {
            $query->where('source_type', '!=', 'dropshipping')->whereDoesntHave('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true));
        }
        if ($filters['source'] === 'supplier') {
            $query->where(fn ($q) => $q->where('source_type', 'dropshipping')->orWhereHas('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true)));
        }
        if ($filters['source'] === 'manual') {
            $query->whereHas('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true))->whereDoesntHave('supplierLinks', $automatic);
        }
        if ($filters['sync_state'] === 'auto') {
            $query->whereHas('supplierLinks', $automatic);
        }
        if ($filters['sync_state'] === 'paused') {
            $query->whereHas('supplierLinks', fn ($link) => $link->where('product_created_by_integration', true)->where('sync_status', 'active'))->whereDoesntHave('supplierLinks', $automatic);
        }
        if ($filters['demand'] === 'awaiting_sourcing') {
            $query->whereHas('orderItems', $this->openSourcingOrderItemConstraint());
        }
        if ($filters['demand'] === 'has_sourced_stock') {
            $query->where('sourced_stock_quantity', '>', 0);
        }
        if ($includeStock) {
            $this->applyStockFilter($query, $filters['stock_level']);
        }

        return [$query, $filters];
    }

    private function openSourcingOrderItemConstraint(): \Closure
    {
        return fn (Builder $item) => $item
            ->where('sourcing_required', true)
            ->whereRaw('quantity > COALESCE(reserved_stock_quantity, 0)')
            ->whereHas('order', fn (Builder $order) => $order->whereNotIn('status', ['cancelled', 'delivered', 'returned']));
    }

    /** @return array<int, int> */
    private function awaitingSourcingCounts(array $productIds): array
    {
        if ($productIds === []) {
            return [];
        }

        return OrderItem::query()
            ->whereIn('product_id', $productIds)
            ->tap($this->openSourcingOrderItemConstraint())
            ->get(['product_id', 'quantity', 'reserved_stock_quantity'])
            ->groupBy('product_id')
            ->map(fn ($items) => $items->sum(fn ($item) => max(0, (int) $item->quantity - (int) $item->reserved_stock_quantity)))
            ->all();
    }

    private function applyStockFilter($query, string $level): void
    {
        match ($level) {
            'out' => $query->whereRaw('(stock_quantity + sourced_stock_quantity) = 0'), 'low' => $query->whereRaw('(stock_quantity + sourced_stock_quantity) BETWEEN 1 AND 5'),
            'in' => $query->whereRaw('(stock_quantity + sourced_stock_quantity) > 5'), default => null,
        };
    }

    private function applySort($query, string $order): void
    {
        match ($order) {
            'stock_desc' => $query->orderByRaw('(stock_quantity + sourced_stock_quantity) DESC')->orderBy('name'),
            'name_asc' => $query->orderBy('name'), 'name_desc' => $query->orderByDesc('name'),
            'price_asc' => $query->orderByRaw('COALESCE(sale_price, regular_price) ASC'),
            'price_desc' => $query->orderByRaw('COALESCE(sale_price, regular_price) DESC'),
            'updated' => $query->latest('updated_at'), default => $query->orderByRaw('(stock_quantity + sourced_stock_quantity) ASC')->orderBy('name'),
        };
        $query->orderBy('id');
    }

    private function row(Product $product, int $awaitingSourcingUnits = 0): array
    {
        $ownedLinks = $product->supplierLinks->where('product_created_by_integration', true);
        $automatic = $ownedLinks->first(fn ($link) => $link->sync_status === 'active' && ($link->field_sync_rules['stock'] ?? false) === true);
        $link = $automatic ?? $ownedLinks->first();
        $supplierManaged = $product->source_type === 'dropshipping' || $product->supplierLinks->contains('product_created_by_integration', true);
        $variantStocks = $product->relationLoaded('variants')
            ? $product->variants->map(fn ($variant) => [
                'id' => $variant->id,
                'type' => $variant->type,
                'value' => $variant->value,
                'stock' => (int) $variant->stock,
            ])->values()->all()
            : [];

        return [
            'id' => $product->id, 'name' => $product->name, 'slug' => $product->slug, 'url_key' => $product->url_key,
            'sku' => $product->sku, 'category' => $product->category ? ['name' => $product->category->name] : null,
            'image_url' => $product->imageUrl(), 'stock_quantity' => (int) $product->stock_quantity,
            'is_published' => $product->is_published, 'has_variants' => $product->variants_count > 0, 'variants_count' => $product->variants_count,
            'variant_stocks' => $variantStocks,
            'awaiting_sourcing_units' => $awaitingSourcingUnits,
            'price' => $product->sale_price ?? $product->regular_price, 'regular_price' => $product->regular_price,
            'sale_price' => $product->sale_price,
            ...app(ProductPricingService::class)->inventoryDetails($product),
            'pricing_mode' => $product->pricing_mode,
            'stock_source' => $automatic ? 'supplier' : ($supplierManaged ? 'manual' : 'local'),
            'supplier' => $product->supplier?->name ?? $link?->supplierProduct?->supplier?->name,
            'supplier_id' => $product->supplier_id ?? $link?->supplierProduct?->supplier_id,
            'source_type' => $product->source_type, 'stock_type' => $supplierManaged ? 'supplier' : 'local',
            'local_stock_quantity' => ($supplierManaged ? 0 : (int) $product->stock_quantity) + (int) $product->sourced_stock_quantity,
            ...$product->only(['allow_backorder', 'sourced_stock_quantity', 'available_stock_quantity', 'can_order', 'availability_label', 'hide_stock_quantity']),
            'supplier_stock_quantity' => $supplierManaged ? (int) $product->stock_quantity : null,
            'has_supplier_link' => $ownedLinks->isNotEmpty(),
            'can_resume_sync' => ! $automatic && $ownedLinks->contains('sync_status', 'active'),
            'last_synced' => $link?->last_stock_synced_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
            'updated_at' => $product->updated_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
        ];
    }
}
