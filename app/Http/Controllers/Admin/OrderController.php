<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\BdCourierCheck;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use App\Services\BdCourierService;
use App\Services\InventoryStockService;
use App\Services\OrderListService;
use App\Services\ShippingService;
use App\Support\BdPhoneValidator;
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
        $orders = $query->withCount('items')->with('items')->paginate($filters['per_page'])->withQueryString();

        $ordersData = $orders->through(fn ($o) => [
            'id' => $o->id, 'order_number' => $o->order_number, 'customer_name' => $o->customer_name,
            'customer_phone' => $o->customer_phone, 'total' => $o->total, 'status' => $o->status,
            'payment_status' => $o->payment_status, 'payment_method' => $o->payment_method,
            'awaiting_sourcing' => $o->awaiting_sourcing,
            'payment_method_label' => $o->paymentMethodLabel(),
            'internal_note' => $o->internal_note,
            'delivery_note' => $o->delivery_note,
            'items_count' => $o->items_count,
            'created_at_formatted' => $o->created_at?->setTimezone('Asia/Dhaka')->format('d M Y'),
            'created_at_time' => $o->created_at?->setTimezone('Asia/Dhaka')->format('h:i A'),
            'created_at_full' => $o->created_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
            'created_at_human' => $o->created_at?->setTimezone('Asia/Dhaka')->diffForHumans(),
            'created_at' => $o->created_at,
            'courier_provider' => $o->courier_provider,
            'courier_tracking_code' => $o->courier_tracking_code,
            'ip_address' => $o->ip_address,
            'device_hash' => $o->device_hash,
        ]);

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
            'total_shipped' => Order::whereNotNull('courier_provider')->where('courier_provider', '!=', '')->count(),
            'total_delivered' => Order::whereNotNull('courier_provider')->where('courier_provider', '!=', '')->where('status', 'delivered')->count(),
            'total_returned' => Order::whereNotNull('courier_provider')->where('courier_provider', '!=', '')->where('status', 'cancelled')->count(),
            'total_in_transit' => Order::whereNotNull('courier_provider')->where('courier_provider', '!=', '')->whereIn('status', ['shipped', 'confirmed'])->count(),
            'providers' => [
                'steadfast' => [
                    'total' => Order::where('courier_provider', 'steadfast')->count(),
                    'delivered' => Order::where('courier_provider', 'steadfast')->where('status', 'delivered')->count(),
                    'cancelled' => Order::where('courier_provider', 'steadfast')->where('status', 'cancelled')->count(),
                    'in_transit' => Order::where('courier_provider', 'steadfast')->whereIn('status', ['shipped', 'confirmed'])->count(),
                ],
                'pathao' => [
                    'total' => Order::where('courier_provider', 'pathao')->count(),
                    'delivered' => Order::where('courier_provider', 'pathao')->where('status', 'delivered')->count(),
                    'cancelled' => Order::where('courier_provider', 'pathao')->where('status', 'cancelled')->count(),
                    'in_transit' => Order::where('courier_provider', 'pathao')->whereIn('status', ['shipped', 'confirmed'])->count(),
                ],
                'redx' => [
                    'total' => Order::where('courier_provider', 'redx')->count(),
                    'delivered' => Order::where('courier_provider', 'redx')->where('status', 'delivered')->count(),
                    'cancelled' => Order::where('courier_provider', 'redx')->where('status', 'cancelled')->count(),
                    'in_transit' => Order::where('courier_provider', 'redx')->whereIn('status', ['shipped', 'confirmed'])->count(),
                ],
            ],
        ];

        return Inertia::render('Admin/Orders/Index', [
            'orders' => $ordersData,
            'status' => $filters['status'],
            'counts' => $counts,
            'method' => $filters['method'],
            'paymentStatus' => $filters['payment_status'],
            'shippingZone' => $filters['shipping_zone'],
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
        ]);
    }

    public function create()
    {
        $initialProducts = Product::where('is_published', true)
            ->with(['images', 'variants'])
            ->orderBy('id', 'desc')
            ->limit(50)
            ->get()
            ->map(fn (Product $p) => $this->formatPosProduct($p));

        return Inertia::render('Admin/Orders/Create', [
            'initialProducts' => $initialProducts,
            'paymentMethods' => Order::PAYMENT_METHOD_LABELS,
            'shipInside' => (float) setting('shipping_inside_dhaka', 60),
            'shipOutside' => (float) setting('shipping_outside_dhaka', 120),
            'pickupEnabled' => ShippingService::pickupEnabled(),
            'pickupLabel' => setting('shipping_pickup_label', 'Store Pickup'),
            'freeShippingMinSubtotal' => ShippingService::freeShippingMinSubtotal(),
            'taxPercent' => (float) setting('tax_percent', 0),
        ]);
    }

    public function productSearch(Request $request): JsonResponse
    {
        $term = trim((string) $request->input('q', ''));

        $query = Product::where('is_published', true)->with(['images', 'variants']);

        if ($term !== '') {
            $query->where(function ($q) use ($term) {
                $q->where('name', 'like', "%{$term}%")
                    ->orWhere('sku', 'like', "%{$term}%");
            })->orderByRaw('CASE WHEN LOWER(sku) = ? THEN 0 ELSE 1 END', [strtolower($term)]);
        }

        $products = $query->orderBy('id', 'desc')
            ->limit(25)
            ->get()
            ->map(fn (Product $p) => $this->formatPosProduct($p));

        return response()->json($products)->header('Cache-Control', 'private, no-store');
    }

    public function customerLookup(Request $request): JsonResponse
    {
        $rawPhone = trim((string) $request->query('phone', ''));
        if ($rawPhone === '' || ! BdPhoneValidator::isValid($rawPhone)) {
            return response()->json(['found' => false])->header('Cache-Control', 'private, no-store');
        }

        $phone = BdPhoneValidator::normalize($rawPhone);
        $user = User::query()->where('role', 'customer')->where('phone', $phone)->first();
        $lastOrder = Order::query()->where('customer_phone', $phone)->latest('id')->first();

        if (! $user && ! $lastOrder) {
            return response()->json(['found' => false, 'phone' => $phone])->header('Cache-Control', 'private, no-store');
        }

        return response()->json([
            'found' => true,
            'phone' => $phone,
            'name' => $lastOrder?->customer_name ?: $user?->name,
            'email' => $lastOrder?->customer_email ?: $user?->email,
            'shipping_address' => $lastOrder?->shipping_address ?: $user?->address,
            'city' => $lastOrder?->city ?: $user?->city,
            'postal_code' => $lastOrder?->postal_code ?: $user?->postal_code,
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
            'price' => $p->unitPriceForVariant(),
            'is_free_shipping' => (bool) $p->is_free_shipping,
            'stock_quantity' => $p->stock_quantity,
            'sourced_stock_quantity' => $p->sourced_stock_quantity,
            'available_stock_quantity' => $p->availableStockQuantity(),
            'allow_backorder' => $p->allow_backorder,
            'image' => $p->images->where('is_primary', true)->first()?->path,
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

            $afterAction = $validated['after_action'] ?? 'list';
            if ($afterAction === 'invoice') {
                return redirect()->route('admin.orders.invoice', $order)->with('status', "Order {$order->order_number} created.");
            }
            if (in_array($afterAction, ['stay', 'stay_invoice'], true)) {
                return back()
                    ->with('status', "Order {$order->order_number} created successfully.")
                    ->with('created_order', [
                        'id' => $order->id,
                        'order_number' => $order->order_number,
                        'invoice_url' => route('admin.orders.invoice', $order),
                        'show_url' => route('admin.orders.show', $order),
                        'open_invoice' => $afterAction === 'stay_invoice',
                    ]);
            }

            return redirect()->route('admin.orders.index')->with('status', "Order {$order->order_number} created successfully.");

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
            'canReceiveStock' => auth()->user()?->hasPermission('orders.execute') && auth()->user()?->hasPermission('inventory.edit'),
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
            $order->update([
                'payment_status' => 'verified',
                'status' => $order->status === 'pending' && ! $order->awaiting_sourcing ? 'confirmed' : $order->status,
            ]);

            return $order;
        });

        // Send payment-verified confirmation to customer (silent on error)
        $order->load('items');
        send_order_email(
            $order,
            'emails.order_verified',
            ($order->awaiting_sourcing ? 'Payment verified - Awaiting sourcing - ' : 'Payment confirmed — ').$order->order_number.' | '.site_name()
        );

        return back()->with('status', "Payment verified for {$order->order_number}.");
    }

    /** Reject the manual payment. */
    public function reject(Order $order)
    {
        DB::transaction(function () use ($order): void {
            $order = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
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
            'shipping_zone' => ['sometimes', 'nullable', Rule::in(['inside_dhaka', 'outside_dhaka'])],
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
            'bulk_action' => ['required', 'in:verify,reject,delete'],
        ]);

        $orders = Order::whereIn('id', $data['ids'])->get();
        $count = 0;

        foreach ($orders as $order) {
            $order = DB::transaction(function () use ($order, $data): ?Order {
                $order = Order::whereKey($order->id)->lockForUpdate()->first();
                if (! $order || ($data['bulk_action'] !== 'delete' && $order->payment_status !== 'pending')) {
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
            if (! $order) {
                continue;
            }

            if ($data['bulk_action'] === 'verify') {
                // Send payment-verified confirmation to customer (silent on error)
                $order->load('items');
                send_order_email(
                    $order,
                    'emails.order_verified',
                    ($order->awaiting_sourcing ? 'Payment verified - Awaiting sourcing - ' : 'Payment confirmed — ').$order->order_number.' | '.site_name()
                );
            }
            $count++;
        }

        $label = match ($data['bulk_action']) {
            'verify' => 'verified',
            'reject' => 'rejected',
            default => 'deleted',
        };

        return back()->with('status', "{$count} order(s) {$label}.");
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
