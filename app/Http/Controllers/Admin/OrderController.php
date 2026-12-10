<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\BdCourierCheck;
use App\Models\BlockedPhone;
use App\Models\DropshipSupplier;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use App\Services\BdCourierService;
use App\Services\InventoryStockService;
use App\Services\OrderListService;
use App\Services\ShippingService;
use App\Support\BdPhoneValidator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

class OrderController extends Controller
{
    public function index(Request $request, OrderListService $lists)
    {
        $filters = $lists->filters($request);
        $query = $lists->query($filters);
        $counts = Order::segmentCounts($query);
        $lists->segment($query, $filters['status']);
        $listedTotal = (clone $query)->sum('total');
        $lists->sort($query, $filters['sort']);
        $orders = $query->withCount('items')
            ->with(['items.product:id,sku,supplier_id', 'items.product.supplier:id,name,supplier_code'])
            ->paginate($filters['per_page'])
            ->withQueryString();

        $serializeItem = fn (OrderItem $item): array => [
            'id' => $item->id,
            'product_id' => $item->product_id,
            'sku' => $item->product?->sku,
            'name' => $item->product_name,
            'product_name' => $item->product_name,
            'variant' => $item->variant,
            'qty' => (int) $item->quantity,
            'quantity' => (int) $item->quantity,
            'sourcing_required' => (bool) $item->sourcing_required,
            'reserved_stock_quantity' => (int) ($item->reserved_stock_quantity ?? 0),
            'sourcing_outstanding' => (int) $item->sourcing_outstanding,
            'supplier_name' => $item->product?->supplier?->name,
        ];

        $txnCounts = $lists->transactionOccurrenceCounts(
            $orders->getCollection()
                ->pluck('payment_txn_id')
                ->map(fn ($txn) => $lists->normalizeTxnId($txn))
                ->all()
        );

        $ordersData = $orders->through(function (Order $o) use ($serializeItem, $lists, $txnCounts): array {
            $prioritizedItems = $o->items->sortByDesc(fn (OrderItem $item) => $item->sourcing_outstanding > 0 ? 1 : 0)->values();
            $sourcingItems = $o->items->filter(fn (OrderItem $item) => $item->sourcing_outstanding > 0)->map($serializeItem)->values()->all();
            $sourcingRows = $o->items->where('sourcing_required', true);
            $normTxn = $lists->normalizeTxnId($o->payment_txn_id);

            return [
                'id' => $o->id, 'order_number' => $o->order_number, 'customer_name' => $o->customer_name,
                'customer_phone' => $o->customer_phone, 'total' => $o->total, 'status' => $o->status,
                'payment_status' => $o->payment_status, 'payment_method' => $o->payment_method,
                'payment_txn_id' => $o->payment_txn_id,
                'payment_sender_number' => $o->payment_sender_number,
                'duplicate_txn_count' => $normTxn !== '' ? (int) ($txnCounts[$normTxn] ?? 0) : 0,
                'awaiting_sourcing' => $o->awaiting_sourcing,
                'payment_method_label' => $o->paymentMethodLabel(),
                'internal_note' => $o->internal_note,
                'delivery_note' => $o->delivery_note,
                'items_count' => $o->items_count,
                'items_preview' => $prioritizedItems->take(8)->map($serializeItem)->values()->all(),
                'sourcing_items' => $sourcingItems,
                'sourcing_outstanding_units' => (int) $o->items->sum('sourcing_outstanding'),
                'sourcing_reserved_units' => (int) $sourcingRows->sum(fn (OrderItem $i) => (int) ($i->reserved_stock_quantity ?? 0)),
                'sourcing_total_units' => (int) $sourcingRows->sum(fn (OrderItem $i) => (int) $i->quantity),
                'created_at_formatted' => $o->created_at?->setTimezone('Asia/Dhaka')->format('d M Y'),
                'created_at_time' => $o->created_at?->setTimezone('Asia/Dhaka')->format('h:i A'),
                'created_at_full' => $o->created_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
                'created_at_human' => $o->created_at?->setTimezone('Asia/Dhaka')->diffForHumans(),
                'created_at' => $o->created_at,
                'courier_provider' => $o->courier_provider,
                'courier_tracking_code' => $o->courier_tracking_code,
                'courier_consignment_id' => $o->courier_consignment_id,
                'courier_status' => $o->courier_status,
                'shipping_zone' => $o->shipping_zone,
                'shipping_address' => $o->shipping_address,
                'city' => $o->city,
            ];
        });

        $baseFilterOverrides = [...$filters, 'sourcing' => '', 'allocation' => '', 'sla' => '', 'dispatch' => '', 'transit' => '', 'settlement' => '', 'closure' => '', 'verification' => '', 'pack_size' => ''];

        $pendingBase = $lists->query($baseFilterOverrides)->where('status', 'pending');
        $pendingAwaiting = (clone $pendingBase)->awaitingSourcing()->count();
        $pendingTotalInScope = (clone $pendingBase)->count();
        $pendingSummary = [
            'total' => $pendingTotalInScope,
            'awaiting_sourcing' => $pendingAwaiting,
            'ready' => max(0, $pendingTotalInScope - $pendingAwaiting),
            'unverified_mobile' => (clone $pendingBase)->awaitingPaymentVerification()->count(),
            'over_24h' => (clone $pendingBase)->where('created_at', '<=', now()->subHours(24))->count(),
        ];

        $sourcingBase = $lists->query($baseFilterOverrides)->awaitingSourcing();
        $sourcingSummary = [
            'total_orders' => (clone $sourcingBase)->count(),
            'outstanding_units' => (int) OrderItem::query()
                ->whereIn('order_id', (clone $sourcingBase)->select('orders.id'))
                ->where('sourcing_required', true)
                ->whereColumn('reserved_stock_quantity', '<', 'quantity')
                ->selectRaw('COALESCE(SUM(quantity - COALESCE(reserved_stock_quantity, 0)), 0) as total')
                ->value('total'),
            'partially_allocated' => (clone $sourcingBase)->whereHas('items', fn ($q) => $q->where('reserved_stock_quantity', '>', 0))->count(),
            'payment_verified' => (clone $sourcingBase)->where('payment_status', 'verified')->count(),
            'over_24h' => (clone $sourcingBase)->where('created_at', '<=', now()->subHours(24))->count(),
        ];

        $confirmedSummary = $this->dispatchStageSummary($lists->query($baseFilterOverrides)->where('status', 'confirmed'), 'total_confirmed');
        $processingSummary = $this->dispatchStageSummary($lists->query($baseFilterOverrides)->where('status', 'processing'), 'total_processing');

        $shippedBase = $lists->query($baseFilterOverrides)->where('status', 'shipped');
        $shippedSummary = [
            'total_shipped' => (clone $shippedBase)->count(),
            'cod_in_custody' => (clone $shippedBase)
                ->where(fn ($q) => $q->whereIn('payment_method', ['cod', 'cash'])->orWhere('payment_status', 'pending'))
                ->count(),
            'untracked' => (clone $shippedBase)
                ->where(fn ($q) => $q->whereNull('courier_tracking_code')->orWhere('courier_tracking_code', ''))
                ->count(),
            'over_72h' => (clone $shippedBase)->where('created_at', '<=', now()->subHours(72))->count(),
        ];

        $deliveredBase = $lists->query($baseFilterOverrides)->where('status', 'delivered');
        $deliveredSummary = [
            'total_delivered' => (clone $deliveredBase)->count(),
            'settled' => (clone $deliveredBase)->where('payment_status', 'verified')->count(),
            'unsettled' => (clone $deliveredBase)->where('payment_status', 'pending')->count(),
            'unsettled_cod' => (clone $deliveredBase)->where('payment_status', 'pending')->whereIn('payment_method', ['cod', 'cash'])->count(),
            'unsettled_amount' => round((float) (clone $deliveredBase)->where('payment_status', 'pending')->sum('total'), 2),
            'courier_delivered' => (clone $deliveredBase)->where(fn ($q) => $q
                ->where(fn ($sub) => $sub->whereNotNull('courier_tracking_code')->where('courier_tracking_code', '!=', ''))
                ->orWhere(fn ($sub) => $sub->whereNotNull('courier_provider')->where('courier_provider', '!=', '')))->count(),
            'pickup_delivered' => (clone $deliveredBase)->where('shipping_zone', 'pickup')->count(),
        ];

        $cancelledBase = $lists->query($baseFilterOverrides)->where('status', 'cancelled');
        $cancelledSummary = [
            'total_cancelled' => (clone $cancelledBase)->count(),
            'cancelled_value' => round((float) (clone $cancelledBase)->sum('total'), 2),
            'refund_review' => (clone $cancelledBase)->where('payment_status', 'verified')->count(),
            'refund_review_amount' => round((float) (clone $cancelledBase)->where('payment_status', 'verified')->sum('total'), 2),
            'courier_return' => (clone $cancelledBase)->where(fn ($q) => $q
                ->where(fn ($sub) => $sub->whereNotNull('courier_tracking_code')->where('courier_tracking_code', '!=', ''))
                ->orWhere(fn ($sub) => $sub->whereNotNull('courier_provider')->where('courier_provider', '!=', '')))->count(),
            'payment_rejected' => (clone $cancelledBase)->where('payment_status', 'rejected')->count(),
        ];

        $verificationBase = $lists->query($baseFilterOverrides)->awaitingPaymentVerification();
        $pendingTxns = (clone $verificationBase)
            ->whereNotNull('payment_txn_id')
            ->whereRaw("TRIM(payment_txn_id) != ''")
            ->pluck('payment_txn_id')
            ->map(fn ($txn) => $lists->normalizeTxnId($txn))
            ->filter()
            ->unique()
            ->values()
            ->all();
        $collidingPendingTxns = $lists->duplicateNormalizedTxnIds($pendingTxns);
        $verificationSummary = [
            'total_pending' => (clone $verificationBase)->count(),
            'pending_amount' => round((float) (clone $verificationBase)->sum('total'), 2),
            'with_trx' => (clone $verificationBase)->whereNotNull('payment_txn_id')->whereRaw("TRIM(payment_txn_id) != ''")->count(),
            'missing_trx' => (clone $verificationBase)->where(fn ($q) => $q->whereNull('payment_txn_id')->orWhereRaw("TRIM(payment_txn_id) = ''"))->count(),
            'duplicate_trx' => $collidingPendingTxns === []
                ? 0
                : (clone $verificationBase)->whereNotNull('payment_txn_id')->whereIn(DB::raw('LOWER(TRIM(payment_txn_id))'), $collidingPendingTxns)->count(),
            'in_fulfilment' => (clone $verificationBase)->whereIn('status', ['confirmed', 'processing', 'shipped'])->count(),
            'bkash_count' => (clone $verificationBase)->where('payment_method', 'bkash')->count(),
            'nagad_count' => (clone $verificationBase)->where('payment_method', 'nagad')->count(),
            'rocket_count' => (clone $verificationBase)->where('payment_method', 'rocket')->count(),
            'over_24h' => (clone $verificationBase)->where('created_at', '<=', now()->subHours(24))->count(),
        ];

        $suppliers = DropshipSupplier::query()
            ->orderBy('name')
            ->get(['id', 'name', 'supplier_code'])
            ->map(fn (DropshipSupplier $supplier) => [
                'id' => $supplier->id,
                'name' => $supplier->name,
                'supplier_code' => $supplier->supplier_code,
            ])
            ->values()
            ->all();

        // Reuse only saved checkout checks. Loading the orders page must never
        // trigger a new BD Courier API request or consume phone-lookup quota.
        $courierRatios = [];
        if (Schema::hasTable('bd_courier_checks')) {
            $phones = $orders->getCollection()
                ->pluck('customer_phone')
                ->filter()
                ->map(fn ($phone) => BdCourierCheck::normalizePhone((string) $phone))
                ->filter()
                ->unique()
                ->values();

            if ($phones->isNotEmpty()) {
                $courierRatios = BdCourierCheck::query()
                    ->whereIn('phone', $phones)
                    ->get([
                        'phone', 'success_ratio', 'risk_level', 'total_parcels',
                        'successful_parcels', 'cancelled_parcels', 'last_checked_at',
                    ])
                    ->keyBy('phone')
                    ->map(fn ($check) => [
                        'success_ratio' => (float) $check->success_ratio,
                        'risk_level' => $check->risk_level,
                        'total_parcels' => (int) $check->total_parcels,
                        'successful_parcels' => (int) $check->successful_parcels,
                        'cancelled_parcels' => (int) $check->cancelled_parcels,
                        'last_checked_at' => $check->last_checked_at?->toIso8601String(),
                    ])
                    ->all();
            }
        }

        $courierStats = [
            'total_shipped' => 0,
            'total_delivered' => 0,
            'total_returned' => 0,
            'total_in_transit' => 0,
            'total_unassigned' => 0,
            'providers' => [
                'steadfast' => ['total' => 0, 'delivered' => 0, 'cancelled' => 0, 'in_transit' => 0],
                'pathao' => ['total' => 0, 'delivered' => 0, 'cancelled' => 0, 'in_transit' => 0],
                'redx' => ['total' => 0, 'delivered' => 0, 'cancelled' => 0, 'in_transit' => 0],
            ],
        ];
        foreach (Order::query()->selectRaw('courier_provider, status, COUNT(*) as aggregate')->groupBy('courier_provider', 'status')->get() as $row) {
            $agg = (int) $row->aggregate;
            $provider = trim((string) ($row->courier_provider ?? ''));
            if ($provider === '') {
                $courierStats['total_unassigned'] += $agg;
                continue;
            }
            $courierStats['total_shipped'] += $agg;
            if ($row->status === 'delivered') {
                $courierStats['total_delivered'] += $agg;
            } elseif ($row->status === 'cancelled') {
                $courierStats['total_returned'] += $agg;
            } elseif (in_array($row->status, ['shipped', 'confirmed'], true)) {
                $courierStats['total_in_transit'] += $agg;
            }
            if (isset($courierStats['providers'][$provider])) {
                $courierStats['providers'][$provider]['total'] += $agg;
                if ($row->status === 'delivered') {
                    $courierStats['providers'][$provider]['delivered'] += $agg;
                } elseif ($row->status === 'cancelled') {
                    $courierStats['providers'][$provider]['cancelled'] += $agg;
                } elseif (in_array($row->status, ['shipped', 'confirmed'], true)) {
                    $courierStats['providers'][$provider]['in_transit'] += $agg;
                }
            }
        }

        $user = $request->user();

        return Inertia::render('Admin/Orders/Index', [
            'orders' => $ordersData,
            'status' => $filters['status'],
            'counts' => $counts,
            'method' => $filters['method'],
            'paymentStatus' => $filters['payment_status'],
            'shippingZone' => $filters['shipping_zone'],
            'courier' => $filters['courier'],
            'sourcing' => $filters['sourcing'],
            'supplierId' => $filters['supplier_id'],
            'allocation' => $filters['allocation'],
            'sla' => $filters['sla'],
            'dispatch' => $filters['dispatch'],
            'transit' => $filters['transit'],
            'settlement' => $filters['settlement'],
            'closure' => $filters['closure'],
            'verification' => $filters['verification'],
            'packSize' => $filters['pack_size'],
            'pendingSummary' => $pendingSummary,
            'sourcingSummary' => $sourcingSummary,
            'confirmedSummary' => $confirmedSummary,
            'processingSummary' => $processingSummary,
            'shippedSummary' => $shippedSummary,
            'deliveredSummary' => $deliveredSummary,
            'cancelledSummary' => $cancelledSummary,
            'verificationSummary' => $verificationSummary,
            'suppliers' => $suppliers,
            'dateFilter' => $filters['date_filter'],
            'fromDate' => $filters['from_date'],
            'toDate' => $filters['to_date'],
            'q' => $filters['q'],
            'sort' => $filters['sort'],
            'per_page' => $filters['per_page'],
            'listedTotal' => $listedTotal,
            'paymentMethods' => Order::PAYMENT_METHOD_LABELS,
            'courierStats' => $courierStats,
            'courierRatios' => $courierRatios,
            'bdcourierConfigured' => (string) setting('fog_enabled', '1') === '1'
                && (string) setting('fog_bdcourier_enabled', '0') === '1'
                && (bool) ! empty(setting('fog_bdcourier_api_key', ''))
                && Schema::hasTable('bd_courier_checks'),
            'canAdd' => $user->hasPermission('orders.add'),
            'canEdit' => $user->hasPermission('orders.edit'),
            'canExecute' => $user->hasPermission('orders.execute'),
            'canReceiveStock' => $user->hasPermission('orders.execute') && $user->hasPermission('inventory.edit'),
            'canDelete' => $user->hasPermission('orders.delete'),
            'canViewInvoice' => $user->hasPermission('invoices.view'),
            'canBulkInvoice' => $user->hasPermission('invoices.execute'),
            'canExport' => $user->hasPermission('orders.execute'),
        ]);
    }

    public function export(Request $request, OrderListService $lists)
    {
        $filters = $lists->filters($request);
        $query = $lists->query($filters);
        $lists->segment($query, $filters['status']);
        $lists->sort($query, $filters['sort']);
        $query->withCount('items')->with(['items.product:id,sku,supplier_id', 'items.product.supplier:id,name']);

        $csvSafe = fn (mixed $value): mixed => is_string($value) && preg_match('/^[=+@\-\t\r]/', $value) ? "'".$value : $value;

        return response()->streamDownload(function () use ($query, $csvSafe): void {
            $out = fopen('php://output', 'w');
            fputcsv($out, [
                'Order #', 'Customer', 'Phone', 'Email', 'Shipping Address', 'City', 'Shipping Zone', 'Delivery Note',
                'Items', 'Items Summary', 'Subtotal', 'Discount', 'Shipping', 'Tax', 'Total',
                'Payment Method', 'Payment Status', 'Payment Sender', 'Payment Txn ID', 'Order Status', 'Awaiting Sourcing',
                'Outstanding Units', 'Sourcing Items', 'Courier', 'Tracking Code', 'Consignment ID', 'Courier Status', 'Created At',
            ]);
            foreach ($query->lazy(200) as $order) {
                $itemsSummaryText = $order->items->map(function (OrderItem $item): string {
                    $label = $item->product_name;
                    if ($item->variant) {
                        $label .= ' ('.$item->variant.')';
                    }
                    if ($item->product?->sku) {
                        $label .= ' ['.$item->product->sku.']';
                    }

                    return $label.' x'.(int) $item->quantity;
                })->implode('; ');
                $sourcingItems = $order->items->filter(fn (OrderItem $item) => $item->sourcing_outstanding > 0);
                $outstandingUnits = (int) $sourcingItems->sum('sourcing_outstanding');
                $sourcingSummaryText = $sourcingItems->map(function (OrderItem $item): string {
                    $label = $item->product_name;
                    if ($item->variant) {
                        $label .= ' ('.$item->variant.')';
                    }
                    if ($item->product?->sku) {
                        $label .= ' ['.$item->product->sku.']';
                    }
                    $label .= ' x'.$item->sourcing_outstanding.' short';
                    if ($item->product?->supplier?->name) {
                        $label .= ' - '.$item->product->supplier->name;
                    }

                    return $label;
                })->implode('; ');

                fputcsv($out, array_map($csvSafe, [
                    $order->order_number,
                    $order->customer_name,
                    $order->customer_phone,
                    $order->customer_email,
                    $order->shipping_address,
                    $order->city,
                    $order->shipping_zone,
                    $order->delivery_note,
                    (int) $order->items_count,
                    $itemsSummaryText,
                    $order->subtotal,
                    $order->discount_amount,
                    $order->shipping_charge,
                    $order->tax,
                    $order->total,
                    $order->paymentMethodLabel(),
                    $order->payment_status,
                    $order->payment_sender_number,
                    $order->payment_txn_id,
                    $order->status,
                    $outstandingUnits > 0 ? 'Yes' : 'No',
                    $outstandingUnits,
                    $sourcingSummaryText,
                    $order->courier_provider,
                    $order->courier_tracking_code,
                    $order->courier_consignment_id,
                    $order->courier_status,
                    $order->created_at?->setTimezone('Asia/Dhaka')->format('Y-m-d H:i:s'),
                ]));
            }
            fclose($out);
        }, 'orders-export-'.now('Asia/Dhaka')->format('Y-m-d').'.csv', [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /** @return array<string, int> */
    private function dispatchStageSummary(Builder $base, string $totalKey): array
    {
        return [
            $totalKey => (clone $base)->count(),
            'ready_to_ship' => (clone $base)
                ->where(fn ($q) => $q->whereNull('shipping_zone')->orWhere('shipping_zone', '!=', 'pickup'))
                ->where(fn ($q) => $q->whereNull('courier_tracking_code')->orWhere('courier_tracking_code', ''))
                ->where(fn ($q) => $q->whereNull('courier_provider')->orWhere('courier_provider', ''))
                ->where(fn ($q) => $q->where('payment_status', 'verified')->orWhereIn('payment_method', ['cod', 'cash']))
                ->count(),
            'pickup_ready' => (clone $base)
                ->where('shipping_zone', 'pickup')
                ->where(fn ($q) => $q->where('payment_status', 'verified')->orWhereIn('payment_method', ['cod', 'cash']))
                ->count(),
            'unassigned_courier' => (clone $base)
                ->where(fn ($q) => $q->whereNull('courier_tracking_code')->orWhere('courier_tracking_code', ''))
                ->where(fn ($q) => $q->whereNull('courier_provider')->orWhere('courier_provider', ''))
                ->count(),
            'payment_hold' => (clone $base)
                ->where('payment_status', 'pending')
                ->whereNotIn('payment_method', ['cod', 'cash'])
                ->count(),
            'over_24h' => (clone $base)->where('created_at', '<=', now()->subHours(24))->count(),
        ];
    }

    public function create(Request $request)
    {
        $publishedQuery = Product::where('is_published', true);
        $initialTotalCount = (clone $publishedQuery)->count();
        $initialInStockCount = (clone $publishedQuery)
            ->where(fn (Builder $q) => $q
                ->where('stock_quantity', '>', 0)
                ->orWhere('sourced_stock_quantity', '>', 0))
            ->count();

        $initialProducts = (clone $publishedQuery)
            ->with(['images', 'variants', 'supplier:id,name,supplier_code', 'category:id,name'])
            ->orderByRaw('CASE WHEN (COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) > 0 THEN 0 WHEN allow_backorder = 1 THEN 1 ELSE 2 END')
            ->orderBy('id', 'desc')
            ->limit(50)
            ->get()
            ->map(fn (Product $p) => $this->formatPosProduct($p));

        $reorderPrefill = null;
        $fromOrderId = $request->integer('from_order');
        if ($fromOrderId > 0) {
            $source = Order::with(['items.product.images', 'items.product.variants', 'items.product.supplier:id,name,supplier_code', 'items.product.category:id,name'])->find($fromOrderId);
            if ($source) {
                $prefillItems = [];
                $skippedItems = [];
                foreach ($source->items as $item) {
                    $product = $item->product;
                    $qty = max(1, (int) $item->quantity);
                    $variantLabel = $item->variant ?: null;
                    if (! $product || ! $product->is_published || ! $product->canOrderQuantityForVariant($qty, $variantLabel)) {
                        $skippedItems[] = trim($item->product_name.($variantLabel ? " ({$variantLabel})" : ''));

                        continue;
                    }
                    $prefillItems[] = [
                        'product' => $this->formatPosProduct($product),
                        'variant' => $variantLabel,
                        'qty' => $qty,
                    ];
                }

                $reorderPrefill = [
                    'source_order_number' => $source->order_number,
                    'customer_name' => $source->customer_name,
                    'customer_phone' => $source->customer_phone,
                    'customer_email' => $source->customer_email ?? '',
                    'shipping_address' => $source->shipping_address,
                    'city' => $source->city ?? '',
                    'postal_code' => $source->postal_code ?? '',
                    'shipping_zone' => in_array($source->shipping_zone, Order::SHIPPING_ZONES, true) ? $source->shipping_zone : 'inside_dhaka',
                    'payment_method' => in_array($source->payment_method, Order::PAYMENT_METHODS, true) ? $source->payment_method : 'cod',
                    'delivery_note' => $source->delivery_note ?? '',
                    'items' => $prefillItems,
                    'skipped_items' => $skippedItems,
                ];
            }
        }

        $customerPrefill = null;
        if (! $reorderPrefill && $request->integer('customer_id') > 0) {
            $customerUser = User::find($request->integer('customer_id'));
            if ($customerUser && $customerUser->isCustomer()) {
                $rawUserPhone = trim((string) ($customerUser->phone ?? ''));
                $normPhone = $rawUserPhone !== '' && BdPhoneValidator::isValid($rawUserPhone)
                    ? BdPhoneValidator::normalize($rawUserPhone)
                    : $rawUserPhone;
                $latestOrder = Order::where('user_id', $customerUser->id)
                    ->when($normPhone !== '', fn (Builder $q) => $q->orWhere('customer_phone', $normPhone))
                    ->latest('id')
                    ->first();

                $customerPrefill = [
                    'customer_name' => $customerUser->name ?: ($latestOrder?->customer_name ?? ''),
                    'customer_phone' => $normPhone,
                    'customer_email' => $customerUser->email ?: ($latestOrder?->customer_email ?? ''),
                    'shipping_address' => $customerUser->address ?: ($latestOrder?->shipping_address ?? ''),
                    'city' => $customerUser->city ?: ($latestOrder?->city ?? ''),
                    'postal_code' => $customerUser->postal_code ?: ($latestOrder?->postal_code ?? ''),
                ];
            }
        } elseif (! $reorderPrefill && $request->filled('customer_phone')) {
            $rawPhone = trim((string) $request->query('customer_phone', ''));
            if (BdPhoneValidator::isValid($rawPhone)) {
                $norm = BdPhoneValidator::normalize($rawPhone);
                $phoneVariants = array_values(array_unique([$norm, '88'.$norm, '+88'.$norm, $rawPhone]));
                $customerUser = User::whereIn('phone', $phoneVariants)
                    ->get()
                    ->first(fn (User $candidate) => $candidate->isCustomer());
                $latestOrder = Order::where('customer_phone', $norm)->latest('id')->first();

                $customerPrefill = [
                    'customer_name' => $customerUser?->name ?: ($latestOrder?->customer_name ?? ''),
                    'customer_phone' => $norm,
                    'customer_email' => $customerUser?->email ?: ($latestOrder?->customer_email ?? ''),
                    'shipping_address' => $customerUser?->address ?: ($latestOrder?->shipping_address ?? ''),
                    'city' => $customerUser?->city ?: ($latestOrder?->city ?? ''),
                    'postal_code' => $customerUser?->postal_code ?: ($latestOrder?->postal_code ?? ''),
                ];
            }
        }

        return Inertia::render('Admin/Orders/Create', [
            'initialProducts' => $initialProducts,
            'initialTotalCount' => $initialTotalCount,
            'initialInStockCount' => $initialInStockCount,
            'reorderPrefill' => $reorderPrefill,
            'customerPrefill' => $customerPrefill,
            'paymentMethods' => Order::PAYMENT_METHOD_LABELS,
            'shipInside' => (float) setting('shipping_inside_dhaka', 60),
            'shipOutside' => (float) setting('shipping_outside_dhaka', 120),
            'pickupEnabled' => ShippingService::pickupEnabled(),
            'pickupLabel' => setting('shipping_pickup_label', 'Store Pickup'),
            'freeShippingMinSubtotal' => ShippingService::freeShippingMinSubtotal(),
            'taxPercent' => (float) setting('tax_percent', 0),
            'canViewOrders' => $request->user()?->hasPermission('orders.view') ?? false,
            'canViewInvoice' => $request->user()?->hasPermission('invoices.view') ?? false,
            'canExecute' => $request->user()?->hasPermission('orders.execute') ?? false,
            'canViewInventory' => $request->user()?->hasPermission('inventory.view') ?? false,
            'canViewProducts' => $request->user()?->hasPermission('products.view') ?? false,
            'bdcourierConfigured' => (string) setting('fog_enabled', '1') === '1'
                && (string) setting('fog_bdcourier_enabled', '0') === '1'
                && (bool) ! empty(setting('fog_bdcourier_api_key', ''))
                && Schema::hasTable('bd_courier_checks'),
        ]);
    }

    public function productSearch(Request $request): JsonResponse
    {
        $term = trim((string) $request->input('q', ''));
        $rawStockFilter = strtolower(trim((string) $request->input('stock_filter', '')));
        $stockFilter = in_array($rawStockFilter, ['all', 'in_stock', 'orderable', 'sourcing', 'out_of_stock'], true)
            ? $rawStockFilter
            : ($request->boolean('in_stock') ? 'in_stock' : 'all');
        $limit = max(1, min(50, $request->integer('limit', 25)));
        $offset = max(0, $request->integer('offset', 0));

        $query = Product::where('is_published', true)
            ->with(['images', 'variants', 'supplier:id,name,supplier_code', 'category:id,name']);

        match ($stockFilter) {
            'in_stock' => $query->where(fn (Builder $q) => $q
                ->where('stock_quantity', '>', 0)
                ->orWhere('sourced_stock_quantity', '>', 0)),
            'orderable' => $query->orderable(),
            'sourcing' => $query
                ->where('stock_quantity', '<=', 0)
                ->where('sourced_stock_quantity', '<=', 0)
                ->where('allow_backorder', true),
            'out_of_stock' => $query
                ->where('stock_quantity', '<=', 0)
                ->where('sourced_stock_quantity', '<=', 0)
                ->where('allow_backorder', false),
            default => null,
        };

        if ($term !== '') {
            $tokens = preg_split('/\s+/', $term, -1, PREG_SPLIT_NO_EMPTY) ?: [];
            foreach ($tokens as $token) {
                $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $token);
                $pattern = '%'.$escaped.'%';
                $query->where(function (Builder $q) use ($pattern): void {
                    $q->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("sku LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereHas('variants', fn (Builder $v) => $v
                            ->whereRaw("value LIKE ? ESCAPE '!'", [$pattern])
                            ->orWhereRaw("type LIKE ? ESCAPE '!'", [$pattern]))
                        ->orWhereHas('category', fn (Builder $c) => $c
                            ->whereRaw("name LIKE ? ESCAPE '!'", [$pattern]))
                        ->orWhereHas('supplier', fn (Builder $s) => $s
                            ->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                            ->orWhereRaw("supplier_code LIKE ? ESCAPE '!'", [$pattern]));
                });
            }
            $query->orderByRaw('CASE WHEN LOWER(sku) = ? THEN 0 ELSE 1 END', [mb_strtolower($term)]);
        }

        $total = (clone $query)->count();

        $products = $query
            ->orderByRaw('CASE WHEN (COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) > 0 THEN 0 WHEN allow_backorder = 1 THEN 1 ELSE 2 END')
            ->orderBy('id', 'desc')
            ->offset($offset)
            ->limit($limit)
            ->get()
            ->map(fn (Product $p) => $this->formatPosProduct($p))
            ->values();

        $hasMore = ($offset + $products->count()) < $total;
        $headers = [
            'Cache-Control' => 'private, no-store',
            'X-Total-Count' => (string) $total,
            'X-Has-More' => $hasMore ? '1' : '0',
        ];

        if ($request->boolean('with_meta')) {
            return response()->json([
                'items' => $products,
                'total' => $total,
                'has_more' => $hasMore,
                'offset' => $offset,
                'limit' => $limit,
                'stock_filter' => $stockFilter,
            ])->withHeaders($headers);
        }

        return response()->json($products)->withHeaders($headers);
    }

    public function customerLookup(Request $request): JsonResponse
    {
        $rawTerm = trim((string) ($request->query('q') ?: $request->query('phone', '')));
        if ($rawTerm === '') {
            return response()->json(['found' => false])->header('Cache-Control', 'private, no-store');
        }

        $phone = BdPhoneValidator::isValid($rawTerm) ? BdPhoneValidator::normalize($rawTerm) : '';
        $user = null;
        $lastOrder = null;

        if ($phone !== '') {
            $user = User::query()->where('role', 'customer')->where('phone', $phone)->first();
            $lastOrder = Order::query()->where('customer_phone', $phone)->latest('id')->first();
        } else {
            $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $rawTerm);
            $pattern = '%'.$escaped.'%';
            $digits = preg_replace('/\D+/', '', $rawTerm) ?: '';
            $lastOrder = Order::query()
                ->where(function (Builder $q) use ($pattern, $digits): void {
                    $q->whereRaw("customer_name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_email LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_phone LIKE ? ESCAPE '!'", [$pattern]);
                    if (strlen($digits) >= 4) {
                        $q->orWhere('customer_phone', 'like', '%'.$digits.'%');
                    }
                })
                ->latest('id')
                ->first();

            $user = User::query()
                ->where('role', 'customer')
                ->where(function (Builder $q) use ($pattern, $digits): void {
                    $q->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("email LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("phone LIKE ? ESCAPE '!'", [$pattern]);
                    if (strlen($digits) >= 4) {
                        $q->orWhere('phone', 'like', '%'.$digits.'%');
                    }
                })
                ->latest('id')
                ->first();

            $resolvedPhone = $lastOrder?->customer_phone ?: ($user?->phone ?: '');
            if ($resolvedPhone !== '' && BdPhoneValidator::isValid($resolvedPhone)) {
                $phone = BdPhoneValidator::normalize($resolvedPhone);
            } else {
                $phone = $resolvedPhone;
            }
        }

        if (! $user && ! $lastOrder) {
            return response()->json(['found' => false, 'phone' => $phone])->header('Cache-Control', 'private, no-store');
        }

        $orderStats = ['orders_count' => 0, 'delivered_count' => 0, 'cancelled_count' => 0];
        $isBlocked = false;
        $bdcourier = null;

        if ($phone !== '') {
            $normCheck = BdPhoneValidator::isValid($phone) ? BdPhoneValidator::normalize($phone) : $phone;
            $statsRow = Order::query()
                ->where('customer_phone', $normCheck)
                ->selectRaw("COUNT(*) as orders_count, SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered_count, SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled_count")
                ->first();
            if ($statsRow) {
                $orderStats = [
                    'orders_count' => (int) ($statsRow->orders_count ?? 0),
                    'delivered_count' => (int) ($statsRow->delivered_count ?? 0),
                    'cancelled_count' => (int) ($statsRow->cancelled_count ?? 0),
                ];
            }
            if (Schema::hasTable('blocked_phones')) {
                $isBlocked = BlockedPhone::query()->where('phone', $normCheck)->exists();
            }
            if (Schema::hasTable('bd_courier_checks') && $request->user()?->hasPermission('orders.execute')) {
                $savedCheck = BdCourierCheck::query()
                    ->where('phone', BdCourierCheck::normalizePhone($normCheck))
                    ->first();
                if ($savedCheck) {
                    $bdcourier = [
                        'success_ratio' => (float) $savedCheck->success_ratio,
                        'risk_level' => $savedCheck->risk_level,
                        'total_parcels' => (int) $savedCheck->total_parcels,
                        'cancelled_parcels' => (int) $savedCheck->cancelled_parcels,
                    ];
                }
            }
        }

        return response()->json([
            'found' => true,
            'phone' => $phone,
            'name' => $lastOrder?->customer_name ?: $user?->name,
            'email' => $lastOrder?->customer_email ?: $user?->email,
            'shipping_address' => $lastOrder?->shipping_address ?: $user?->address,
            'city' => $lastOrder?->city ?: $user?->city,
            'postal_code' => $lastOrder?->postal_code ?: $user?->postal_code,
            'is_blocked' => $isBlocked,
            'bdcourier' => $bdcourier,
            ...$orderStats,
        ])->header('Cache-Control', 'private, no-store');
    }

    /** @return array<string, mixed> */
    private function formatPosProduct(Product $p): array
    {
        $variants = $p->variants->map(fn ($v) => [
            'id' => $v->id,
            'type' => $v->type,
            'value' => $v->value,
            'label' => trim("{$v->type}: {$v->value}"),
            'price_delta' => (float) $v->price_delta,
            'stock' => (int) $v->stock,
        ])->values()->all();

        return [
            'id' => $p->id,
            'name' => $p->name,
            'sku' => $p->sku,
            'supplier_name' => $p->supplier?->name,
            'category_name' => $p->category?->name,
            'price' => $p->unitPriceForVariant(),
            'is_free_shipping' => (bool) $p->is_free_shipping,
            'stock_quantity' => $p->stock_quantity,
            'sourced_stock_quantity' => $p->sourced_stock_quantity,
            'available_stock_quantity' => $p->availableStockQuantity(),
            'allow_backorder' => $p->allow_backorder,
            'image' => $p->primaryImage()?->path,
            'image_url' => $p->imageUrl(),
            'variants' => $variants,
            'tracks_variant_stock' => $p->tracksVariantStock(),
        ];
    }

    public function store(Request $request)
    {
        $isPickup = $request->input('shipping_zone') === 'pickup';
        $validated = $request->validate([
            'customer_name' => ['required', 'string', 'max:120'],
            'customer_phone' => ['required', 'string', 'max:20'],
            'customer_email' => ['nullable', 'email', 'max:120'],
            'shipping_address' => [$isPickup ? 'nullable' : 'required', 'string', 'max:255'],
            'city' => [$isPickup ? 'nullable' : 'required', 'string', 'max:80'],
            'postal_code' => ['nullable', 'string', 'max:20'],
            'shipping_zone' => ['required', Rule::in(Order::SHIPPING_ZONES)],
            'payment_method' => ['nullable', Rule::in(Order::PAYMENT_METHODS)],
            'payment_status' => ['nullable', Rule::in(['pending', 'verified'])],
            'payment_txn_id' => ['nullable', 'string', 'max:80'],
            'payment_sender_number' => ['nullable', 'string', 'max:40'],
            'status' => ['nullable', Rule::in(['pending', 'confirmed', 'processing', 'delivered'])],
            'after_action' => ['nullable', Rule::in(['list', 'invoice', 'stay', 'stay_invoice'])],
            'internal_note' => ['nullable', 'string', 'max:2000'],
            'delivery_note' => ['nullable', 'string', 'max:2000'],

            'items' => ['required', 'array', 'min:1'],
            'items.*.product_id' => ['required', 'integer', 'exists:products,id'],
            'items.*.qty' => ['required', 'integer', 'min:1'],
            'items.*.variant' => ['nullable', 'string', 'max:120'],
            'items.*.price' => ['nullable', 'numeric', 'min:0', 'max:10000000'],

            'discount_amount' => ['nullable', 'numeric', 'min:0'],
            'shipping_charge' => ['nullable', 'numeric', 'min:0'],
        ]);

        $rawPhone = trim((string) $validated['customer_phone']);
        $normalizedPhone = BdPhoneValidator::isValid($rawPhone)
            ? BdPhoneValidator::normalize($rawPhone)
            : $rawPhone;

        if ($isPickup) {
            $validated['shipping_address'] = ShippingService::defaultAddressForPickup($validated['shipping_address'] ?? null);
            $validated['city'] = trim((string) ($validated['city'] ?? '')) ?: ShippingService::defaultCityForZone('pickup');
        }

        try {
            $order = DB::transaction(function () use ($validated, $normalizedPhone, $request) {
                $subtotal = 0;
                $orderItems = [];

                foreach ($validated['items'] as $item) {
                    $product = Product::with('variants')->where('id', $item['product_id'])->lockForUpdate()->first();
                    $variant = isset($item['variant']) && is_string($item['variant']) && trim($item['variant']) !== ''
                        ? trim($item['variant'])
                        : null;

                    if (! $product || ! $product->canOrderQuantityForVariant((int) $item['qty'], $variant)) {
                        $name = $product ? "\"{$product->name}\"" : "Product ID {$item['product_id']}";
                        $avail = $product ? $product->availableStockForVariant($variant) : 0;
                        throw new \RuntimeException("{$name} only has {$avail} in stock.");
                    }

                    $customPrice = isset($item['price']) && is_numeric($item['price']) && (float) $item['price'] >= 0
                        ? (float) $item['price']
                        : null;

                    $price = $customPrice !== null
                        ? $customPrice
                        : $product->unitPriceForVariant($variant);

                    $lineTotal = round($price * $item['qty'], 2);
                    $subtotal += $lineTotal;

                    $orderItems[] = [
                        'product' => $product,
                        'qty' => $item['qty'],
                        'variant' => $variant,
                        'price' => $price,
                        'lineTotal' => $lineTotal,
                    ];
                }

                $discount = (float) ($validated['discount_amount'] ?? 0);
                if ($discount > $subtotal) {
                    throw ValidationException::withMessages([
                        'discount_amount' => 'Order discount cannot exceed the product subtotal (৳'.number_format($subtotal, 2).').',
                    ]);
                }
                $taxable = max(0, $subtotal - $discount);

                $allFreeShipping = collect($orderItems)->every(fn ($row) => (bool) ($row['product']->is_free_shipping ?? false));
                $shipping = isset($validated['shipping_charge']) && $validated['shipping_charge'] !== null && $validated['shipping_charge'] !== ''
                    ? (float) $validated['shipping_charge']
                    : ShippingService::charge($validated['shipping_zone'], (float) $subtotal, $allFreeShipping);

                $tax = round($taxable * (float) setting('tax_percent', 0) / 100, 2);
                $total = $taxable + $shipping + $tax;

                // Generate Order Number
                $attempts = 0;
                do {
                    $number = 'ORD-'.now()->format('ymd').'-'.strtoupper(Str::random(4));
                } while (++$attempts <= 15 && Order::where('order_number', $number)->exists());

                $paymentMethod = $validated['payment_method'] ?? 'cod';
                $paymentStatus = $validated['payment_status'] ?? (in_array($paymentMethod, ['cash', 'card'], true) ? 'verified' : 'pending');

                $order = Order::create([
                    'order_number' => $number,
                    'user_id' => Order::resolveCustomerUserId($normalizedPhone),
                    'customer_name' => $validated['customer_name'],
                    'customer_phone' => $normalizedPhone,
                    'customer_email' => $validated['customer_email'] ?? null,
                    'shipping_address' => $validated['shipping_address'],
                    'city' => $validated['city'],
                    'postal_code' => $validated['postal_code'] ?? null,
                    'shipping_zone' => $validated['shipping_zone'],
                    'internal_note' => $validated['internal_note'] ?? null,
                    'delivery_note' => $validated['delivery_note'] ?? null,
                    'ip_address' => $request->ip(),
                    'user_agent' => $request->userAgent(),
                    'device_hash' => hash('sha256', $request->userAgent() ?? ''),
                    'subtotal' => $subtotal,
                    'discount_amount' => $discount,
                    'shipping_charge' => $shipping,
                    'tax' => $tax,
                    'total' => $total,
                    'payment_method' => $paymentMethod,
                    'payment_sender_number' => $validated['payment_sender_number'] ?? null,
                    'payment_txn_id' => $validated['payment_txn_id'] ?? null,
                    'payment_status' => $paymentStatus,
                    'status' => 'pending',
                ]);

                foreach ($orderItems as $itemData) {
                    $p = $itemData['product'];
                    $orderItem = OrderItem::create([
                        'order_id' => $order->id,
                        'product_id' => $p->id,
                        'product_name' => $p->name,
                        'image' => $p->primaryImage()?->path,
                        'variant' => $itemData['variant'],
                        'unit_price' => $itemData['price'],
                        'quantity' => $itemData['qty'],
                        'line_total' => $itemData['lineTotal'],
                    ]);
                    app(InventoryStockService::class)->reserveOrderStock($request->user(), $p, $order, $orderItem);
                }

                if (! $order->awaiting_sourcing) {
                    $requestedStatus = $validated['status'] ?? 'confirmed';
                    if (in_array($requestedStatus, ['confirmed', 'processing', 'delivered'], true)) {
                        $order->update(['status' => $requestedStatus]);
                    }
                }

                return $order;
            });

            $sourcingHeld = (bool) $order->awaiting_sourcing;
            $statusMessage = $sourcingHeld
                ? "Order {$order->order_number} created — kept Pending (Awaiting sourcing)."
                : "Order {$order->order_number} created successfully.";

            $afterAction = $validated['after_action'] ?? 'list';
            $canViewInvoice = $request->user()?->hasPermission('invoices.view') ?? false;
            $canViewOrders = $request->user()?->hasPermission('orders.view') ?? false;
            if ($afterAction === 'invoice' && $canViewInvoice) {
                return redirect()->route('admin.orders.invoice', $order)->with('status', $statusMessage);
            }
            if (in_array($afterAction, ['stay', 'stay_invoice'], true) || ! $canViewOrders) {
                return redirect()->route('admin.orders.create')
                    ->with('status', $statusMessage)
                    ->with('created_order', [
                        'id' => $order->id,
                        'order_number' => $order->order_number,
                        'invoice_url' => $canViewInvoice ? route('admin.orders.invoice', $order) : null,
                        'show_url' => $canViewOrders ? route('admin.orders.show', $order) : null,
                        'open_invoice' => $canViewInvoice && $afterAction === 'stay_invoice',
                        'awaiting_sourcing' => $sourcingHeld,
                    ]);
            }

            return redirect()->route('admin.orders.index')->with('status', $statusMessage);

        } catch (\RuntimeException $e) {
            return back()->withInput()->withErrors(['items' => $e->getMessage()]);
        }
    }

    public function show(Order $order)
    {
        $order->load('items.product.images');
        $items = $order->items->map(fn ($item) => [
            'id' => $item->id,
            'product_name' => $item->product_name ?: ($item->product?->name ?? 'Product'),
            'image_url' => image_url($item->image ?: $item->product?->primaryImage()?->path, $item->product_name ?: ($item->product?->name ?? 'Product')),
            'product_url' => $item->product ? route('product.show', $item->product) : null,
            'sku' => $item->product?->sku,
            'variant_label' => $item->variant,
            'quantity' => $item->quantity,
            'sourcing_required' => $item->sourcing_required,
            'reserved_stock_quantity' => $item->reserved_stock_quantity,
            'sourcing_outstanding' => $item->sourcing_outstanding,
            'unit_price' => $item->unit_price,
            'unit_discount' => $item->unit_discount ?? '0.00',
            'line_total' => $item->effectiveLineTotal(),
        ]);

        // Load the latest saved result without making an API call on every page view.
        $bdcourier = null;
        if ((string) setting('fog_bdcourier_enabled', '0') === '1'
            && $order->customer_phone
            && Schema::hasTable('bd_courier_checks')) {
            $savedCheck = BdCourierCheck::query()
                ->where('phone', BdCourierCheck::normalizePhone($order->customer_phone))
                ->first();
            $bdcourier = $savedCheck?->response;

            // Older saved responses may contain labels such as "HIGH RISK".
            // Normalize them before sending the payload to the UI so every
            // client version receives the same canonical risk value.
            if (is_array($bdcourier)) {
                $riskLevel = BdCourierService::canonicalRiskLevel($bdcourier['_risk_level'] ?? null)
                    ?? BdCourierService::canonicalRiskLevel($bdcourier['_risk_label'] ?? null);

                if ($riskLevel !== null) {
                    $bdcourier['_risk_level'] = $riskLevel;
                    $bdcourier['_risk_label'] = ucfirst($riskLevel);
                }
            }
        }

        return Inertia::render('Admin/Orders/Show', [
            'order' => array_merge($order->toArray(), [
                'payment_method_label' => $order->paymentMethodLabel(),
                'items' => $items,
                'created_at_formatted' => $order->created_at->format('d M Y, h:i A'),
                'courier_provider' => $order->courier_provider,
                'courier_tracking_code' => $order->courier_tracking_code,
                'courier_consignment_id' => $order->courier_consignment_id,
                'courier_status' => $order->courier_status,
            ]),
            'bdcourier' => $bdcourier,
            'canAdd' => auth()->user()?->hasPermission('orders.add') ?? false,
            'canEdit' => auth()->user()?->hasPermission('orders.edit') ?? false,
            'canExecute' => auth()->user()?->hasPermission('orders.execute') ?? false,
            'canReceiveStock' => auth()->user()?->hasPermission('orders.execute') && auth()->user()?->hasPermission('inventory.edit'),
            'canViewInvoice' => auth()->user()?->hasPermission('invoices.view') ?? false,
            'taxPercent' => (float) setting('tax_percent', 0),
        ]);
    }

    public function addItems(Request $request, Order $order)
    {
        $data = $request->validate([
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.product_id' => ['required', 'integer', 'distinct', Rule::exists('products', 'id')->where('is_published', true)],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:100000'],
        ]);

        DB::transaction(function () use ($order, $data) {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();

            if ($order->status !== 'pending') {
                throw ValidationException::withMessages(['items' => 'Products can only be added to pending orders.']);
            }

            $products = Product::with('images')
                ->whereIn('id', array_column($data['items'], 'product_id'))
                ->orderBy('id')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            $addedSubtotal = 0;
            foreach ($data['items'] as $index => $item) {
                $product = $products->get($item['product_id']);
                if (! $product || ! $product->is_published) {
                    throw ValidationException::withMessages(["items.{$index}.product_id" => 'This product is no longer available.']);
                }
                if (! $product->canOrderQuantity((int) $item['quantity'])) {
                    throw ValidationException::withMessages(["items.{$index}.quantity" => "{$product->name} only has {$product->availableStockQuantity()} in stock."]);
                }

                $price = round($product->unitPriceForVariant(), 2);
                $lineTotal = round($price * $item['quantity'], 2);
                $orderItem = $order->items()->create([
                    'product_id' => $product->id,
                    'product_name' => $product->name,
                    'image' => $product->primaryImage()?->path,
                    'unit_price' => $price,
                    'quantity' => $item['quantity'],
                    'line_total' => $lineTotal,
                ]);
                app(InventoryStockService::class)->reserveOrderStock(auth()->user(), $product, $order, $orderItem);
                $addedSubtotal += $lineTotal;
            }

            $subtotal = round((float) $order->subtotal + $addedSubtotal, 2);
            $taxable = max(0, $subtotal - (float) $order->discount_amount);
            $tax = round($taxable * (float) setting('tax_percent', 0) / 100, 2);
            $order->update([
                'subtotal' => $subtotal,
                'tax' => $tax,
                'total' => round($taxable + (float) $order->shipping_charge + $tax, 2),
            ]);
        });

        return back()->with('status', "Products added to order {$order->order_number}.");
    }

    public function updateItemDiscount(Request $request, Order $order, OrderItem $item)
    {
        abort_unless($item->order_id === $order->id, 404);
        $data = $request->validate([
            'unit_discount' => ['required', 'numeric', 'min:0', 'max:'.$item->unit_price, 'decimal:0,2'],
        ]);

        DB::transaction(function () use ($order, $item, $data) {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            $item = $order->items()->whereKey($item->id)->lockForUpdate()->firstOrFail();
            if ((float) $item->unit_discount === (float) $data['unit_discount']) {
                return;
            }

            $lineTotal = round(((float) $item->unit_price - (float) $data['unit_discount']) * (int) $item->quantity, 2);
            $subtotal = round((float) $order->subtotal - $item->effectiveLineTotal() + $lineTotal, 2);
            if ($subtotal < (float) $order->discount_amount) {
                throw ValidationException::withMessages(['unit_discount' => 'Reduce the order discount first so combined discounts do not exceed the product subtotal.']);
            }

            $taxable = max(0, $subtotal - (float) $order->discount_amount);
            $tax = round($taxable * (float) setting('tax_percent', 0) / 100, 2);
            $item->update(['unit_discount' => $data['unit_discount'], 'line_total' => $lineTotal]);
            $order->update([
                'subtotal' => $subtotal,
                'tax' => $tax,
                'total' => round($taxable + (float) $order->shipping_charge + $tax, 2),
            ]);
        });

        return back()->with('status', "Product discount updated for order {$order->order_number}.");
    }

    /** Verify the manual payment (accept the order). */
    public function verify(Order $order)
    {
        $order = DB::transaction(function () use ($order): Order {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($order->status === 'cancelled') {
                throw ValidationException::withMessages([
                    'payment_status' => 'Cancelled orders cannot be verified. Create a new order instead.',
                ]);
            }
            $order->update([
                'payment_status' => 'verified',
                'status' => $order->status === 'pending' && ! $order->awaiting_sourcing ? 'confirmed' : $order->status,
            ]);

            return $order;
        });

        // Delivered orders settle COD quietly; pre-delivery orders send payment confirmation.
        if ($order->status !== 'delivered') {
            $order->load('items');
            send_order_email(
                $order,
                'emails.order_verified',
                ($order->awaiting_sourcing ? 'Payment verified - Awaiting sourcing - ' : 'Payment confirmed — ').$order->order_number.' | '.site_name()
            );
        }

        return back()->with('status', "Payment verified for {$order->order_number}.");
    }

    /** Reject the manual payment. */
    public function reject(Order $order)
    {
        DB::transaction(function () use ($order): void {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($order->status === 'delivered') {
                throw ValidationException::withMessages([
                    'payment_status' => 'Delivered orders cannot be cancelled by payment rejection. Use Return / Cancel after receiving returned goods.',
                ]);
            }
            if ($order->shouldRestoreStockOnCancel()) {
                $order->restoreStock();
                $order->releaseCoupon();
            }

            $order->update([
                'payment_status' => 'rejected',
                'status' => 'cancelled',
            ]);
        });

        return back()->with('status', "Payment rejected for {$order->order_number}.");
    }

    /** Update status, customer details, discount and notes from the detail page. */
    public function update(Request $request, Order $order)
    {
        $data = $request->validate([
            'status' => ['sometimes', 'required', Rule::in(Order::STATUSES)],
            'payment_status' => ['sometimes', 'required', Rule::in(Order::PAYMENT_STATUSES)],
            'internal_note' => ['nullable', 'string', 'max:2000'],
            'customer_name' => ['sometimes', 'required', 'string', 'max:120'],
            'customer_phone' => ['sometimes', 'required', 'string', 'max:20'],
            'customer_email' => ['nullable', 'email', 'max:120'],
            'shipping_address' => ['sometimes', 'required', 'string', 'max:255'],
            'city' => ['sometimes', 'nullable', 'string', 'max:80'],
            'postal_code' => ['nullable', 'string', 'max:20'],
            'shipping_zone' => ['sometimes', 'nullable', Rule::in(Order::SHIPPING_ZONES)],
            'delivery_note' => ['nullable', 'string', 'max:2000'],
            'discount_amount' => ['sometimes', 'required', 'numeric', 'min:0', 'max:'.$order->subtotal, 'decimal:0,2'],
        ]);

        DB::transaction(function () use ($order, $data) {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();

            if (isset($data['discount_amount'])
                && (float) $data['discount_amount'] !== (float) $order->discount_amount) {
                $data['discount_amount'] = round((float) $data['discount_amount'], 2);
                $taxable = max(0, (float) $order->subtotal - $data['discount_amount']);
                $data['tax'] = round($taxable * (float) setting('tax_percent', 0) / 100, 2);
                $data['total'] = round($taxable + (float) $order->shipping_charge + $data['tax'], 2);
            }

            if (isset($data['status'])) {
                $becomingCancelled = $data['status'] === 'cancelled' && $order->status !== 'cancelled';

                if ($becomingCancelled) {
                    $order->restoreStock();
                    $order->releaseCoupon();
                }
            }

            $order->update($data);
        });

        return back()->with('status', "Order {$order->order_number} updated.");
    }

    /** Permanently delete an order (restores stock/coupon if still active). */
    public function destroy(Order $order)
    {
        $number = $order->order_number;

        DB::transaction(function () use ($order): void {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if ($order->shouldRestoreStockOnCancel()) {
                $order->restoreStock();
                $order->releaseCoupon();
            }

            $order->delete();
        });

        return redirect()->route('admin.orders.index')->with('status', "Order {$number} deleted.");
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['integer', 'exists:orders,id'],
            'bulk_action' => ['required', Rule::in([
                'verify', 'reject', 'delete',
                'status_confirmed', 'status_processing', 'status_shipped', 'status_delivered',
            ])],
        ]);

        if (str_starts_with($data['bulk_action'], 'status_')) {
            $targetStatus = substr($data['bulk_action'], 7);
            $count = 0;
            $skipped = 0;
            foreach ($data['ids'] as $orderId) {
                try {
                    $updated = DB::transaction(function () use ($orderId, $targetStatus): bool {
                        $order = Order::whereKey($orderId)->lockForUpdate()->first();
                        if (! $order || $order->status === $targetStatus) {
                            return false;
                        }
                        $order->update(['status' => $targetStatus]);

                        return true;
                    });
                    if ($updated) {
                        $count++;
                    }
                } catch (ValidationException) {
                    $skipped++;
                }
            }

            $message = "{$count} order(s) updated to ".ucfirst($targetStatus).'.';
            if ($skipped > 0) {
                $message .= " {$skipped} skipped (awaiting sourcing or cancelled).";
            }

            return back()->with('status', $message);
        }

        $orders = Order::whereIn('id', $data['ids'])->get();
        $count = 0;
        $skippedDelivered = 0;
        $skippedCancelled = 0;

        foreach ($orders as $order) {
            $resultOrder = DB::transaction(function () use ($order, $data, &$skippedDelivered, &$skippedCancelled): ?Order {
                $order = Order::whereKey($order->id)->lockForUpdate()->first();
                if (! $order || ($data['bulk_action'] !== 'delete' && $order->payment_status !== 'pending')) {
                    return null;
                }
                if ($data['bulk_action'] === 'verify' && $order->status === 'cancelled') {
                    $skippedCancelled++;

                    return null;
                }
                if ($data['bulk_action'] === 'reject' && $order->status === 'delivered') {
                    $skippedDelivered++;

                    return null;
                }

                if ($data['bulk_action'] === 'verify') {
                    $order->update([
                        'payment_status' => 'verified',
                        'status' => $order->status === 'pending' && ! $order->awaiting_sourcing ? 'confirmed' : $order->status,
                    ]);
                } else {
                    if ($order->shouldRestoreStockOnCancel()) {
                        $order->restoreStock();
                        $order->releaseCoupon();
                    }
                    if ($data['bulk_action'] === 'reject') {
                        $order->update(['payment_status' => 'rejected', 'status' => 'cancelled']);
                    } else {
                        $order->delete();
                    }
                }

                return $order;
            });
            if (! $resultOrder) {
                continue;
            }

            if ($data['bulk_action'] === 'verify' && $resultOrder->status !== 'delivered') {
                // Send payment-verified confirmation to customer (silent on error)
                $resultOrder->load('items');
                send_order_email(
                    $resultOrder,
                    'emails.order_verified',
                    ($resultOrder->awaiting_sourcing ? 'Payment verified - Awaiting sourcing - ' : 'Payment confirmed — ').$resultOrder->order_number.' | '.site_name()
                );
            }
            $count++;
        }

        $label = match ($data['bulk_action']) {
            'verify' => 'verified',
            'reject' => 'rejected',
            default => 'deleted',
        };
        $message = "{$count} order(s) {$label}.";
        if ($skippedDelivered > 0) {
            $message .= " {$skippedDelivered} skipped (delivered orders cannot be rejected).";
        }
        if ($skippedCancelled > 0) {
            $message .= " {$skippedCancelled} skipped (cancelled orders cannot be verified).";
        }

        return back()->with('status', $message);
    }

    /**
     * Return the saved BD Courier result for a customer phone number.
     * The external API is queried only during customer checkout.
     */
    public function checkFraud(Request $request): JsonResponse
    {
        $request->validate([
            'phone' => ['required', 'string', 'max:20'],
            'customer_name' => ['nullable', 'string', 'max:120'],
            'order_id' => ['nullable', 'integer', 'exists:orders,id'],
        ]);

        $phone = BdCourierCheck::normalizePhone($request->input('phone'));
        if (! preg_match('/^01[3-9]\d{8}$/', $phone)) {
            return response()->json(['error' => 'Enter a valid Bangladesh phone number (01XXXXXXXXX).'], 422);
        }

        if ((string) setting('fog_enabled', '1') !== '1' || (string) setting('fog_bdcourier_enabled', '0') !== '1') {
            return response()->json(['error' => 'BD Courier is disabled in Fake Order Guard settings.'], 422);
        }

        if (! Schema::hasTable('bd_courier_checks')) {
            return response()->json(['error' => 'Courier history migration is pending. Run php artisan migrate first.'], 503);
        }

        $history = BdCourierCheck::query()->where('phone', $phone)->first();
        if (! $history || ! is_array($history->response)) {
            return response()->json([
                'error' => 'No saved BD Courier result exists for this customer yet. It will be checked when the customer places an order.',
            ], 404);
        }

        $result = $history->response;
        $result['_history'] = [
            'id' => $history->id,
            'check_count' => $history->check_count,
            'last_checked_at' => $history->last_checked_at?->toIso8601String(),
        ];

        return response()->json($result);
    }

    /**
     * Return order history for the same phone number as the given order.
     * Called via fetch() from the Fraud & History tab.
     */
    public function customerHistory(Request $request): JsonResponse
    {
        $request->validate([
            'phone' => ['required', 'string', 'max:20'],
            'order_id' => ['nullable', 'integer'],
        ]);

        $phone = trim($request->input('phone'));
        $normPhone = BdPhoneValidator::normalize($phone);

        $orders = Order::where(function ($q) use ($phone, $normPhone) {
            $q->where('customer_phone', $phone)
                ->orWhere('customer_phone', $normPhone)
                ->orWhere('customer_phone', '+88'.$normPhone)
                ->orWhere('customer_phone', '88'.$normPhone);
        })
            ->latest()
            ->limit(50)
            ->get(['id', 'order_number', 'total', 'status', 'payment_status', 'created_at']);

        $total = $orders->count();
        $delivered = $orders->where('status', 'delivered')->count();
        $cancelled = $orders->where('status', 'cancelled')->count();
        $successRate = $total > 0 ? round(($delivered / $total) * 100, 1) : 0;

        return response()->json([
            'orders' => $orders->map(fn ($o) => [
                'id' => $o->id,
                'order_number' => $o->order_number,
                'total' => (float) $o->total,
                'status' => $o->status,
                'payment_status' => $o->payment_status,
                'date' => $o->created_at->format('d M Y'),
            ])->values(),
            'summary' => [
                'total' => $total,
                'delivered' => $delivered,
                'cancelled' => $cancelled,
                'success_rate' => $successRate,
            ],
        ]);
    }
}
