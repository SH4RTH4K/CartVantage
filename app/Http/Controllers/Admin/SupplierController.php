<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\DropshipSupplier;
use App\Models\InventoryAdjustment;
use App\Models\Product;
use App\Models\SupplierAudit;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class SupplierController extends Controller
{
    private const TYPES = ['local', 'wholesale', 'manufacturer', 'dropshipping', 'other'];

    private const SORTS = ['name_asc', 'name_desc', 'products_desc', 'products_asc', 'stock_desc', 'dropshipping_desc', 'inventory_refs_desc', 'out_of_stock_desc', 'units_in_desc', 'newest', 'code'];

    private const REPORT_ONLY_SORTS = ['stock_desc', 'dropshipping_desc', 'inventory_refs_desc', 'out_of_stock_desc', 'units_in_desc'];

    private const PER_PAGES = [15, 25, 50, 100];

    // Integration credentials and settings never enter core supplier payloads or audits.
    private const FIELDS = [
        'name', 'supplier_code', 'supplier_type', 'contact_person', 'mobile', 'whatsapp', 'email',
        'website', 'business_address', 'city', 'district', 'division', 'country', 'business_name',
        'trade_license', 'tax_vat_bin', 'payment_terms', 'notes',
    ];

    public function index(Request $request)
    {
        $filters = $this->filters($request);
        $query = $this->supplierQuery($filters)->withCount('localProducts');
        $this->applySort($query, $filters['sort']);
        $suppliers = $query->paginate($filters['per_page'])->withQueryString()
            ->through(fn (DropshipSupplier $supplier) => $this->summary($supplier));

        return Inertia::render('Admin/Suppliers/Index', [
            'suppliers' => $suppliers,
            'filters' => $filters,
            'types' => self::TYPES,
            'cities' => DropshipSupplier::query()->whereNotNull('city')->where('city', '!=', '')
                ->distinct()->orderBy('city')->pluck('city')->values()->all(),
            'summary' => [
                'total' => DropshipSupplier::count(),
                'active' => DropshipSupplier::where('is_active', true)->count(),
                'inactive' => DropshipSupplier::where('is_active', false)->count(),
                'dropshipping' => DropshipSupplier::where('supplier_type', 'dropshipping')->count(),
                'connected' => DropshipSupplier::withIntegration()->count(),
                'with_products' => DropshipSupplier::has('localProducts')->count(),
                'linked_products' => Product::whereNotNull('supplier_id')->count(),
            ],
            'canAdd' => $request->user()->hasPermission('suppliers.add'),
            'canManage' => $request->user()->hasPermission('suppliers.edit'),
            'canViewProducts' => $request->user()->hasPermission('products.view'),
            'canViewReports' => $request->user()->hasPermission('supplier_reports.view'),
            'canManageDropshipping' => $this->canManageDropshipping($request),
        ]);
    }

    public function create(Request $request)
    {
        $requestedType = $request->string('type')->toString();
        $requestedName = trim($request->string('name')->toString() ?: $request->string('q')->toString());

        return Inertia::render('Admin/Suppliers/Form', [
            'supplier' => null,
            'types' => self::TYPES,
            'defaultType' => in_array($requestedType, self::TYPES, true) ? $requestedType : 'local',
            'defaultName' => mb_substr($requestedName, 0, 120),
            'canViewSuppliers' => $request->user()->hasPermission('suppliers.view'),
            'canSetStatus' => $request->user()->hasPermission('suppliers.edit'),
            'canManageDropshipping' => $this->canManageDropshipping($request),
        ]);
    }

    public function lookup(Request $request)
    {
        $term = trim($request->string('q')->toString());
        if (mb_strlen($term) < 2) {
            return response()->json(['matches' => []]);
        }

        $excludeId = $request->integer('exclude_id') ?: null;
        $tokens = $this->searchTokens($term);

        $matches = DropshipSupplier::query()
            ->when($excludeId, fn (Builder $q) => $q->whereKeyNot($excludeId))
            ->when($tokens !== [], function (Builder $query) use ($tokens) {
                foreach ($tokens as $token) {
                    $like = '%'.$this->escapeLike($token).'%';
                    $digits = preg_replace('/\D+/', '', $token);
                    $localPhoneDigits = strlen($digits) >= 11 && str_starts_with($digits, '880')
                        ? substr($digits, 2)
                        : $digits;
                    $query->where(function (Builder $q) use ($token, $like, $digits, $localPhoneDigits) {
                        if (preg_match('/^#?(\d+)$/', $token, $match)) {
                            $q->whereKey((int) $match[1])->orWhereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]);
                        } else {
                            $q->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]);
                        }
                        $q->orWhereRaw("LOWER(COALESCE(supplier_code, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(business_name, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(mobile, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(whatsapp, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(email, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(city, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(district, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(trade_license, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(tax_vat_bin, '')) LIKE ? ESCAPE '!'", [$like]);
                        if (strlen($digits) >= 4) {
                            $digitLike = '%'.$this->escapeLike($localPhoneDigits).'%';
                            $q->orWhereRaw("REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(mobile, ''), '-', ''), ' ', ''), '+', ''), '(', ''), ')', '') LIKE ? ESCAPE '!'", [$digitLike])
                                ->orWhereRaw("REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(COALESCE(whatsapp, ''), '-', ''), ' ', ''), '+', ''), '(', ''), ')', '') LIKE ? ESCAPE '!'", [$digitLike]);
                        }
                    });
                }
            })
            ->orderByDesc('is_active')
            ->orderBy('name')
            ->limit(5)
            ->get(['id', 'name', 'supplier_code', 'supplier_type', 'business_name', 'mobile', 'whatsapp', 'email', 'city', 'trade_license', 'tax_vat_bin', 'is_active'])
            ->map(fn (DropshipSupplier $supplier) => [
                'id' => $supplier->id,
                'name' => $supplier->name,
                'supplier_code' => $this->code($supplier),
                'supplier_type' => $this->type($supplier),
                'business_name' => $supplier->business_name,
                'mobile' => $supplier->mobile,
                'whatsapp' => $supplier->whatsapp,
                'email' => $supplier->email,
                'city' => $supplier->city,
                'trade_license' => $supplier->trade_license,
                'tax_vat_bin' => $supplier->tax_vat_bin,
                'is_active' => (bool) $supplier->is_active,
            ])
            ->values();

        return response()->json(['matches' => $matches]);
    }

    public function store(Request $request)
    {
        $data = $this->validated($request);
        $request->validate(['is_active' => ['sometimes', 'boolean']]);
        $isActive = $request->user()->hasPermission('suppliers.edit') && $request->has('is_active')
            ? $request->boolean('is_active')
            : true;

        $supplier = DB::transaction(function () use ($data, $isActive, $request) {
            $supplier = new DropshipSupplier();
            $supplier->forceFill([
                ...$data, 'key' => 'supplier-'.Str::lower((string) Str::ulid()),
                'driver_key' => 'manual', 'base_url' => null, 'is_active' => $isActive,
                'created_by' => $request->user()->id, 'updated_by' => $request->user()->id,
            ])->save();

            if (! $supplier->supplier_code) {
                $base = 'SUP-'.str_pad((string) $supplier->id, 5, '0', STR_PAD_LEFT);
                $code = $base;
                $suffix = 2;
                while (DropshipSupplier::withTrashed()->where('supplier_code', $code)->exists()) {
                    $code = $base.'-'.$suffix++;
                }
                $supplier->forceFill(['supplier_code' => $code])->save();
            }
            $this->audit($supplier, $request, 'created', null);

            return $supplier;
        });

        if ($request->expectsJson()) {
            return response()->json(['supplier' => $this->summary($supplier)], 201);
        }

        if ($request->input('save_action') === 'save_and_new') {
            $typeQuery = in_array($request->string('supplier_type')->toString(), self::TYPES, true)
                ? ['type' => $request->string('supplier_type')->toString()]
                : [];

            return redirect()->route('admin.suppliers.create', $typeQuery)
                ->with('status', "Supplier \"{$supplier->name}\" created. Ready to add the next supplier.");
        }

        if (! $request->user()->hasPermission('suppliers.view')) {
            return redirect()->route('admin.suppliers.create')
                ->with('status', "Supplier \"{$supplier->name}\" ({$supplier->supplier_code}) created.");
        }

        return redirect()->route('admin.suppliers.show', $supplier)->with('status', 'Supplier created.');
    }

    public function show(Request $request, DropshipSupplier $supplier)
    {
        $supplier->loadCount('localProducts');
        $pq = trim($request->string('pq')->toString());
        $psource = in_array($request->string('psource')->toString(), ['manual', 'dropshipping', 'other'], true)
            ? $request->string('psource')->toString() : '';
        $hq = trim($request->string('hq')->toString());

        $productsQuery = Product::query()->where('supplier_id', $supplier->id)->with('category')->latest('id');
        foreach ($this->searchTokens($pq) as $token) {
            $like = '%'.$this->escapeLike($token).'%';
            $productsQuery->where(function (Builder $q) use ($token, $like) {
                if (preg_match('/^#?(\d+)$/', $token, $match)) {
                    $q->where('id', (int) $match[1])->orWhereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]);
                } else {
                    $q->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]);
                }
                $q->orWhereRaw("LOWER(COALESCE(sku, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereHas('category', fn (Builder $cq) => $cq->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]));
            });
        }
        if ($psource !== '') {
            $productsQuery->where('source_type', $psource);
        }

        $products = $productsQuery
            ->paginate(20, ['*'], 'products_page')->withQueryString()->through(fn (Product $product) => [
                'id' => $product->id, 'name' => $product->name, 'sku' => $product->sku,
                'source_type' => $product->source_type, 'stock_quantity' => (int) $product->stock_quantity,
                'category' => $product->category?->name,
            ]);

        $historyQuery = InventoryAdjustment::query()->where('supplier_id', $supplier->id)->with('user:id,name')->latest('id');
        foreach ($this->searchTokens($hq) as $token) {
            $like = '%'.$this->escapeLike($token).'%';
            $historyQuery->where(function (Builder $q) use ($token, $like) {
                if (preg_match('/^#?(\d+)$/', $token, $match)) {
                    $q->where('id', (int) $match[1])
                        ->orWhereRaw("LOWER(COALESCE(product_name, '')) LIKE ? ESCAPE '!'", [$like]);
                } else {
                    $q->whereRaw("LOWER(COALESCE(product_name, '')) LIKE ? ESCAPE '!'", [$like]);
                }
                $q->orWhereRaw("LOWER(COALESCE(sku, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(reason, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(reference, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(actor_name, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(operation, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(movement_type, '')) LIKE ? ESCAPE '!'", [$like]);
            });
        }

        $history = $historyQuery
            ->paginate(20, ['*'], 'history_page')->withQueryString()->through(fn ($item) => [
                'id' => $item->id, 'product_id' => $item->product_id, 'product_name' => $item->product_name, 'sku' => $item->sku,
                'operation' => $item->operation, 'change' => $item->change, 'stock_before' => $item->stock_before,
                'stock_after' => $item->stock_after, 'reason' => $item->reason, 'performed_by' => $item->actor_name ?: $item->user?->name,
                'movement_type' => $item->movement_type, 'reference' => $item->reference, 'stock_scope' => $item->stock_scope,
                'created_at' => $item->created_at?->toIso8601String(),
            ]);

        $audits = SupplierAudit::query()->where('supplier_id', $supplier->id)->with('actor:id,name')->latest('id')
            ->paginate(15, ['*'], 'audit_page')->withQueryString()->through(fn (SupplierAudit $audit) => [
                'id' => $audit->id, 'event' => $audit->event, 'actor' => $audit->actor_name ?: $audit->actor?->name,
                'changed_fields' => array_values(array_intersect(array_keys($audit->after ?? []), [...self::FIELDS, 'is_active', 'supplier_id'])),
                'created_at' => $audit->created_at?->toIso8601String(),
            ]);

        return Inertia::render('Admin/Suppliers/Show', [
            'supplier' => $this->details($supplier),
            'products' => $products,
            'history' => $history,
            'audits' => $audits,
            'metrics' => $this->metrics($supplier),
            'filters' => ['pq' => $pq, 'psource' => $psource, 'hq' => $hq],
            'canManage' => $request->user()->hasPermission('suppliers.edit'),
            'canViewProducts' => $request->user()->hasPermission('products.view'),
            'canViewReports' => $request->user()->hasPermission('supplier_reports.view'),
            'canViewStockHistory' => $request->user()->hasPermission('stock_history.view'),
            'canManageDropshipping' => $this->canManageDropshipping($request),
        ]);
    }

    public function edit(Request $request, DropshipSupplier $supplier)
    {
        return Inertia::render('Admin/Suppliers/Form', [
            'supplier' => $this->details($supplier),
            'types' => self::TYPES,
            'defaultType' => $this->type($supplier),
            'canViewSuppliers' => $request->user()->hasPermission('suppliers.view'),
            'canSetStatus' => $request->user()->hasPermission('suppliers.edit'),
            'canManageDropshipping' => $this->canManageDropshipping($request),
        ]);
    }

    public function update(Request $request, DropshipSupplier $supplier)
    {
        $data = $this->validated($request, $supplier);
        DB::transaction(function () use ($supplier, $data, $request) {
            $supplier = DropshipSupplier::query()->whereKey($supplier->id)->lockForUpdate()->firstOrFail();
            $before = $this->auditValues($supplier);
            $supplier->forceFill([...$data, 'updated_by' => $request->user()->id])->save();
            $this->audit($supplier, $request, 'updated', $before);
        });

        return redirect()->route('admin.suppliers.show', $supplier)->with('status', 'Supplier updated.');
    }

    public function toggle(Request $request, DropshipSupplier $supplier)
    {
        $active = DB::transaction(function () use ($supplier, $request) {
            $supplier = DropshipSupplier::query()->whereKey($supplier->id)->lockForUpdate()->firstOrFail();
            $before = $this->auditValues($supplier);
            $supplier->forceFill(['is_active' => ! $supplier->is_active, 'updated_by' => $request->user()->id])->save();
            $this->audit($supplier, $request, $supplier->is_active ? 'activated' : 'deactivated', $before);

            return $supplier->is_active;
        });

        return back()->with('status', $active ? 'Supplier activated.' : 'Supplier deactivated.');
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'bulk_action' => ['required', Rule::in(['activate', 'deactivate'])],
            'ids' => ['required', 'array', 'min:1', 'max:200'],
            'ids.*' => ['integer', 'exists:dropship_suppliers,id'],
        ]);

        $activate = $data['bulk_action'] === 'activate';
        $changed = DB::transaction(function () use ($data, $activate, $request) {
            $suppliers = DropshipSupplier::query()->whereIn('id', $data['ids'])->lockForUpdate()->get();
            $updated = 0;
            foreach ($suppliers as $supplier) {
                if ((bool) $supplier->is_active === $activate) {
                    continue;
                }
                $before = $this->auditValues($supplier);
                $supplier->forceFill(['is_active' => $activate, 'updated_by' => $request->user()->id])->save();
                $this->audit($supplier, $request, $activate ? 'activated' : 'deactivated', $before);
                $updated++;
            }

            return $updated;
        });

        $verb = $activate ? 'activated' : 'deactivated';

        return back()->with('status', $changed > 0
            ? "{$changed} supplier(s) {$verb}."
            : 'Selected suppliers already matched that status.');
    }

    public function report(Request $request)
    {
        $filters = $this->filters($request);
        $dateFrom = $filters['date_from'];
        $dateTo = $filters['date_to'];

        $inventoryWindow = fn (Builder $q) => $q
            ->when($dateFrom !== '', fn (Builder $inner) => $inner->where('created_at', '>=', $dateFrom.' 00:00:00'))
            ->when($dateTo !== '', fn (Builder $inner) => $inner->where('created_at', '<=', $dateTo.' 23:59:59'));

        $baseQuery = $this->supplierQuery($filters);
        $query = (clone $baseQuery)->withCount([
            'localProducts',
            'localProducts as manual_products_count' => fn (Builder $q) => $q->where('source_type', 'manual'),
            'localProducts as dropshipping_products_count' => fn (Builder $q) => $q->where('source_type', 'dropshipping'),
            'localProducts as other_products_count' => fn (Builder $q) => $q->where('source_type', 'other'),
            'localProducts as out_of_stock_count' => fn (Builder $q) => $q->whereRaw('(stock_quantity + sourced_stock_quantity) = 0'),
        ])->withSum('localProducts as stock_units', 'stock_quantity')
            ->withSum('localProducts as sourced_stock_units', 'sourced_stock_quantity')
            ->addSelect([
                'inventory_references_count' => InventoryAdjustment::query()->selectRaw('COUNT(*)')
                    ->whereColumn('supplier_id', 'dropship_suppliers.id')
                    ->tap($inventoryWindow),
                'units_in' => InventoryAdjustment::query()->selectRaw('COALESCE(SUM(CASE WHEN inventory_adjustments.change > 0 THEN inventory_adjustments.change ELSE 0 END), 0)')
                    ->whereColumn('supplier_id', 'dropship_suppliers.id')
                    ->tap($inventoryWindow),
                'units_out' => InventoryAdjustment::query()->selectRaw('COALESCE(SUM(CASE WHEN inventory_adjustments.change < 0 THEN ABS(inventory_adjustments.change) ELSE 0 END), 0)')
                    ->whereColumn('supplier_id', 'dropship_suppliers.id')
                    ->tap($inventoryWindow),
            ]);
        $this->applySort($query, $filters['sort'], isReport: true);

        if ($request->string('format')->toString() === 'csv') {
            return response()->streamDownload(function () use ($query) {
                $stream = fopen('php://output', 'w');
                fputcsv($stream, ['Code', 'Supplier', 'Type', 'Status', 'Linked products', 'Manual products', 'Dropshipping products', 'Other products', 'Stock units', 'Inventory references', 'Sourced units', 'Out-of-stock SKUs', 'Units received', 'Units out']);
                foreach ($query->cursor() as $supplier) {
                    fputcsv($stream, array_map($this->csvValue(...), [
                        $this->code($supplier), $supplier->name, $this->type($supplier), $supplier->is_active ? 'Active' : 'Inactive',
                        $supplier->local_products_count, $supplier->manual_products_count, $supplier->dropshipping_products_count,
                        $supplier->other_products_count, (int) ($supplier->stock_units ?? 0), $supplier->inventory_references_count,
                        (int) ($supplier->sourced_stock_units ?? 0), (int) $supplier->out_of_stock_count,
                        (int) ($supplier->units_in ?? 0), (int) ($supplier->units_out ?? 0),
                    ]));
                }
                fclose($stream);
            }, 'supplier-report-'.now()->format('Y-m-d').'.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
        }

        $matchingSupplierIds = (clone $baseQuery)->select('dropship_suppliers.id');
        $matchedSuppliersCount = (clone $baseQuery)->count();
        $productTotals = Product::query()
            ->whereIn('supplier_id', $matchingSupplierIds)
            ->selectRaw("COUNT(*) as total_products, COALESCE(SUM(stock_quantity), 0) as stock_units, COALESCE(SUM(sourced_stock_quantity), 0) as sourced_stock_units, SUM(CASE WHEN source_type = 'manual' THEN 1 ELSE 0 END) as manual_count, SUM(CASE WHEN source_type = 'dropshipping' THEN 1 ELSE 0 END) as dropshipping_count, SUM(CASE WHEN source_type = 'other' THEN 1 ELSE 0 END) as other_count, SUM(CASE WHEN (stock_quantity + sourced_stock_quantity) = 0 THEN 1 ELSE 0 END) as out_of_stock_count")
            ->first();
        $movementTotals = InventoryAdjustment::query()
            ->whereIn('supplier_id', $matchingSupplierIds)
            ->tap($inventoryWindow)
            ->selectRaw('COUNT(*) as refs_count, COALESCE(SUM(CASE WHEN inventory_adjustments.change > 0 THEN inventory_adjustments.change ELSE 0 END), 0) as units_in, COALESCE(SUM(CASE WHEN inventory_adjustments.change < 0 THEN ABS(inventory_adjustments.change) ELSE 0 END), 0) as units_out')
            ->first();

        return Inertia::render('Admin/Suppliers/Report', [
            'suppliers' => $query->paginate($filters['per_page'])->withQueryString()->through(fn ($supplier) => [
                ...$this->summary($supplier),
                'manual_products_count' => (int) $supplier->manual_products_count,
                'dropshipping_products_count' => (int) $supplier->dropshipping_products_count,
                'other_products_count' => (int) $supplier->other_products_count,
                'out_of_stock_count' => (int) $supplier->out_of_stock_count,
                'stock_units' => (int) ($supplier->stock_units ?? 0),
                'sourced_stock_units' => (int) ($supplier->sourced_stock_units ?? 0),
                'inventory_references_count' => (int) $supplier->inventory_references_count,
                'units_in' => (int) ($supplier->units_in ?? 0),
                'units_out' => (int) ($supplier->units_out ?? 0),
            ]),
            'reportSummary' => [
                'suppliers' => $matchedSuppliersCount,
                'products' => (int) ($productTotals?->total_products ?? 0),
                'manual' => (int) ($productTotals?->manual_count ?? 0),
                'dropshipping' => (int) ($productTotals?->dropshipping_count ?? 0),
                'other' => (int) ($productTotals?->other_count ?? 0),
                'out_of_stock' => (int) ($productTotals?->out_of_stock_count ?? 0),
                'stock_units' => (int) ($productTotals?->stock_units ?? 0),
                'sourced_stock_units' => (int) ($productTotals?->sourced_stock_units ?? 0),
                'inventory_references' => (int) ($movementTotals?->refs_count ?? 0),
                'units_in' => (int) ($movementTotals?->units_in ?? 0),
                'units_out' => (int) ($movementTotals?->units_out ?? 0),
            ],
            'filters' => $filters,
            'types' => self::TYPES,
            'cities' => DropshipSupplier::query()->whereNotNull('city')->where('city', '!=', '')
                ->distinct()->orderBy('city')->pluck('city')->values()->all(),
            'supplierOptions' => DropshipSupplier::orderBy('name')->get(['id', 'name', 'supplier_code']),
            'canExport' => $request->user()->hasPermission('supplier_reports.execute'),
            'canViewSuppliers' => $request->user()->hasPermission('suppliers.view'),
            'canViewProducts' => $request->user()->hasPermission('products.view'),
            'canViewStockHistory' => $request->user()->hasPermission('stock_history.view'),
        ]);
    }

    private function validated(Request $request, ?DropshipSupplier $supplier = null): array
    {
        if ($request->filled('supplier_code')) {
            $request->merge(['supplier_code' => strtoupper(trim($request->string('supplier_code')->toString()))]);
        }
        if ($request->filled('website')) {
            $website = trim($request->string('website')->toString());
            if ($website !== '' && ! str_contains($website, '://') && ! preg_match('/\s/', $website) && str_contains($website, '.')) {
                $request->merge(['website' => 'https://'.$website]);
            }
        }
        $rules = [
            'name' => ['required', 'string', 'max:120'], 'supplier_type' => ['required', Rule::in(self::TYPES)],
            'supplier_code' => [$supplier ? 'sometimes' : 'nullable', $supplier ? 'required' : 'nullable', 'string', 'max:40', 'regex:/^[A-Za-z0-9][A-Za-z0-9_-]*$/', Rule::unique('dropship_suppliers', 'supplier_code')->ignore($supplier?->id)],
            'contact_person' => ['nullable', 'string', 'max:120'], 'mobile' => ['nullable', 'string', 'max:40'], 'whatsapp' => ['nullable', 'string', 'max:40'],
            'email' => ['nullable', 'email', 'max:180'], 'website' => ['nullable', 'url:http,https', 'max:255'], 'business_address' => ['nullable', 'string', 'max:2000'],
            'city' => ['nullable', 'string', 'max:80'], 'district' => ['nullable', 'string', 'max:80'], 'division' => ['nullable', 'string', 'max:80'], 'country' => ['nullable', 'string', 'max:80'],
            'business_name' => ['nullable', 'string', 'max:160'], 'trade_license' => ['nullable', 'string', 'max:120'], 'tax_vat_bin' => ['nullable', 'string', 'max:120'], 'payment_terms' => ['nullable', 'string', 'max:120'], 'notes' => ['nullable', 'string', 'max:5000'],
        ];
        $data = $request->validate($rules);
        if (array_key_exists('country', $data) && ! $data['country']) $data['country'] = 'Bangladesh';

        return $data;
    }

    private function filters(Request $request): array
    {
        $sort = $request->string('sort')->toString();
        $perPage = $request->integer('per_page');
        $rawFrom = trim($request->string('date_from')->toString());
        $rawTo = trim($request->string('date_to')->toString());
        $dateFrom = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawFrom) && strtotime($rawFrom) !== false ? $rawFrom : '';
        $dateTo = preg_match('/^\d{4}-\d{2}-\d{2}$/', $rawTo) && strtotime($rawTo) !== false ? $rawTo : '';
        if ($dateFrom !== '' && $dateTo !== '' && $dateFrom > $dateTo) {
            [$dateFrom, $dateTo] = [$dateTo, $dateFrom];
        }

        return [
            'q' => trim($request->string('q')->toString()),
            'type' => in_array($request->string('type')->toString(), self::TYPES, true) ? $request->string('type')->toString() : '',
            'status' => in_array($request->string('status')->toString(), ['active', 'inactive'], true) ? $request->string('status')->toString() : '',
            'integration' => in_array($request->string('integration')->toString(), ['connected', 'manual'], true) ? $request->string('integration')->toString() : '',
            'products' => in_array($request->string('products')->toString(), ['with_products', 'empty'], true) ? $request->string('products')->toString() : '',
            'inventory_activity' => in_array($request->string('inventory_activity')->toString(), ['with_refs', 'without_refs'], true) ? $request->string('inventory_activity')->toString() : '',
            'city' => trim($request->string('city')->toString()),
            'date_from' => $dateFrom,
            'date_to' => $dateTo,
            'sort' => in_array($sort, self::SORTS, true) ? $sort : 'name_asc',
            'per_page' => in_array($perPage, self::PER_PAGES, true) ? $perPage : 25,
            'supplier_id' => $request->integer('supplier_id') ?: '',
        ];
    }

    private function supplierQuery(array $filters): Builder
    {
        $tokens = $this->searchTokens($filters['q'] ?? '');

        return DropshipSupplier::query()
            ->when($tokens !== [], function (Builder $query) use ($tokens) {
                foreach ($tokens as $token) {
                    $like = '%'.$this->escapeLike($token).'%';
                    $query->where(function (Builder $q) use ($token, $like) {
                        if (preg_match('/^#?(\d+)$/', $token, $match)) {
                            $q->whereKey((int) $match[1])->orWhereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]);
                        } else {
                            $q->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]);
                        }
                        $q->orWhereRaw("LOWER(COALESCE(supplier_code, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(business_name, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(contact_person, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(mobile, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(whatsapp, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(email, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(city, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(district, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(division, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(business_address, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(payment_terms, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(trade_license, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(tax_vat_bin, '')) LIKE ? ESCAPE '!'", [$like]);
                    });
                }
            })
            ->when(in_array($filters['type'], self::TYPES, true), fn (Builder $q) => $filters['type'] === 'local'
                ? $q->whereIn('supplier_type', ['local', 'manual']) : $q->where('supplier_type', $filters['type']))
            ->when(in_array($filters['status'], ['active', 'inactive'], true), fn (Builder $q) => $q->where('is_active', $filters['status'] === 'active'))
            ->when($filters['integration'] === 'connected', fn (Builder $q) => $q->withIntegration())
            ->when($filters['integration'] === 'manual', fn (Builder $q) => $q->where(fn (Builder $inner) => $inner
                ->whereNull('driver_key')->orWhere('driver_key', '')->orWhere('driver_key', 'manual')))
            ->when($filters['products'] === 'with_products', fn (Builder $q) => $q->has('localProducts'))
            ->when($filters['products'] === 'empty', fn (Builder $q) => $q->doesntHave('localProducts'))
            ->when($filters['city'] !== '', function (Builder $q) use ($filters) {
                $cityLike = '%'.$this->escapeLike($filters['city']).'%';
                $q->where(fn (Builder $inner) => $inner
                    ->whereRaw("LOWER(COALESCE(city, '')) LIKE ? ESCAPE '!'", [$cityLike])
                    ->orWhereRaw("LOWER(COALESCE(district, '')) LIKE ? ESCAPE '!'", [$cityLike]));
            })
            ->when(in_array($filters['inventory_activity'] ?? '', ['with_refs', 'without_refs'], true), function (Builder $q) use ($filters) {
                $exists = InventoryAdjustment::query()
                    ->selectRaw('1')
                    ->whereColumn('supplier_id', 'dropship_suppliers.id')
                    ->when(($filters['date_from'] ?? '') !== '', fn (Builder $inner) => $inner->where('created_at', '>=', $filters['date_from'].' 00:00:00'))
                    ->when(($filters['date_to'] ?? '') !== '', fn (Builder $inner) => $inner->where('created_at', '<=', $filters['date_to'].' 23:59:59'));

                $filters['inventory_activity'] === 'with_refs'
                    ? $q->whereExists($exists)
                    : $q->whereNotExists($exists);
            })
            ->when($filters['supplier_id'], fn (Builder $q) => $q->whereKey($filters['supplier_id']));
    }

    private function applySort(Builder $query, string $sort, bool $isReport = false): void
    {
        if (! $isReport && in_array($sort, self::REPORT_ONLY_SORTS, true)) {
            $sort = 'name_asc';
        }

        match ($sort) {
            'name_desc' => $query->orderByDesc('name'),
            'products_desc' => $query->orderByDesc('local_products_count')->orderBy('name'),
            'products_asc' => $query->orderBy('local_products_count')->orderBy('name'),
            'stock_desc' => $query->orderByDesc('stock_units')->orderBy('name'),
            'dropshipping_desc' => $query->orderByDesc('dropshipping_products_count')->orderBy('name'),
            'inventory_refs_desc' => $query->orderByDesc('inventory_references_count')->orderBy('name'),
            'out_of_stock_desc' => $query->orderByDesc('out_of_stock_count')->orderBy('name'),
            'units_in_desc' => $query->orderByDesc('units_in')->orderBy('name'),
            'newest' => $query->orderByDesc('id'),
            'code' => $query->orderBy('supplier_code')->orderBy('name'),
            default => $query->orderBy('name'),
        };
    }

    private function summary(DropshipSupplier $supplier): array
    {
        return [
            'id' => $supplier->id,
            'name' => $supplier->name,
            'supplier_code' => $this->code($supplier),
            'supplier_type' => $this->type($supplier),
            'business_name' => $supplier->business_name,
            'contact_person' => $supplier->contact_person,
            'mobile' => $supplier->mobile,
            'whatsapp' => $supplier->whatsapp,
            'email' => $supplier->email,
            'city' => $supplier->city,
            'district' => $supplier->district,
            'is_active' => (bool) $supplier->is_active,
            'products_count' => (int) ($supplier->local_products_count ?? $supplier->localProducts()->count()),
            'integration' => $this->integration($supplier),
        ];
    }

    private function details(DropshipSupplier $supplier): array
    {
        return [...$supplier->only(self::FIELDS), ...$this->summary($supplier),
            'created_at' => $supplier->created_at?->toIso8601String(), 'updated_at' => $supplier->updated_at?->toIso8601String(),
            'created_by' => $supplier->created_by ? User::find($supplier->created_by)?->name : null,
            'updated_by' => $supplier->updated_by ? User::find($supplier->updated_by)?->name : null];
    }

    private function metrics(DropshipSupplier $supplier): array
    {
        $counts = $supplier->localProducts()->selectRaw('source_type, COUNT(*) AS total')->groupBy('source_type')->pluck('total', 'source_type');

        return ['products' => (int) $supplier->local_products_count, 'manual' => (int) ($counts['manual'] ?? 0),
            'dropshipping' => (int) ($counts['dropshipping'] ?? 0), 'other' => (int) ($counts['other'] ?? 0),
            'inventory_references' => InventoryAdjustment::where('supplier_id', $supplier->id)->count()];
    }

    private function code(DropshipSupplier $supplier): string
    {
        return $supplier->supplier_code ?: 'SUP-'.str_pad((string) $supplier->id, 5, '0', STR_PAD_LEFT);
    }

    private function type(DropshipSupplier $supplier): string
    {
        return $supplier->supplier_type === 'manual' ? 'local' : $supplier->supplier_type;
    }

    private function integration(DropshipSupplier $supplier): ?string
    {
        return $supplier->hasIntegration()
            ? $supplier->driver_key.' Dropshipping' : null;
    }

    private function canManageDropshipping(Request $request): bool
    {
        return config('dropshipping.enabled') && $request->user()->hasPermission('supplier_connections.edit');
    }

    private function auditValues(DropshipSupplier $supplier): array
    {
        return [...$supplier->only(self::FIELDS), 'is_active' => (bool) $supplier->is_active];
    }

    private function audit(DropshipSupplier $supplier, Request $request, string $event, ?array $before): void
    {
        $after = $this->auditValues($supplier);
        if ($before !== null) {
            $changed = array_keys(array_filter($after, fn ($value, $key) => ($before[$key] ?? null) !== $value, ARRAY_FILTER_USE_BOTH));
            $before = array_intersect_key($before, array_flip($changed));
            $after = array_intersect_key($after, array_flip($changed));
            if (! $changed) return;
        }
        SupplierAudit::create(['supplier_id' => $supplier->id, 'actor_id' => $request->user()->id, 'actor_name' => $request->user()->name,
            'event' => $event, 'before' => $before, 'after' => $after, 'created_at' => now()]);
    }

    private function csvValue(mixed $value): mixed
    {
        return is_string($value) && preg_match('/^[=+@\-\t\r]/', $value) ? "'".$value : $value;
    }

    private function searchTokens(string $search): array
    {
        $trimmed = trim($search);
        if ($trimmed === '') {
            return [];
        }

        return preg_split('/\s+/u', $trimmed, -1, PREG_SPLIT_NO_EMPTY) ?: [];
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value));
    }
}
