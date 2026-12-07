<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AbandonedCheckout;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Services\InventoryStockService;
use App\Services\ShippingService;
use App\Support\BdPhoneValidator;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

class AbandonedCheckoutController extends Controller
{
    public function notifications(Request $request)
    {
        $afterId = max(0, (int) $request->query('after', 0));
        $checkouts = AbandonedCheckout::query()
            ->where('id', '>', $afterId)
            ->orderBy('id')
            ->limit(20)
            ->get(['id', 'customer_name', 'cart_total']);

        return response()->json([
            'latest_id' => (int) (AbandonedCheckout::max('id') ?? $afterId),
            'active_count' => AbandonedCheckout::where('is_recovered', false)->count(),
            'checkouts' => $checkouts,
        ]);
    }

    public function index(Request $request)
    {
        $filters = $this->filters($request);
        $query = $this->filteredQuery($filters);
        $this->applySort($query, $filters['sort']);

        $checkouts = $query->paginate($filters['per_page'])->withQueryString();

        $normalizedPhones = $checkouts->getCollection()
            ->pluck('customer_phone')
            ->filter()
            ->map(fn ($phone) => BdPhoneValidator::isValid((string) $phone) ? BdPhoneValidator::normalize((string) $phone) : '')
            ->filter()
            ->unique()
            ->values()
            ->all();

        $latestOrderDates = $normalizedPhones === []
            ? []
            : Order::query()
                ->whereIn('customer_phone', $normalizedPhones)
                ->selectRaw('customer_phone, MAX(created_at) as latest_order_at')
                ->groupBy('customer_phone')
                ->pluck('latest_order_at', 'customer_phone')
                ->all();

        $checkouts->through(function (AbandonedCheckout $checkout) use ($latestOrderDates) {
            $phone = (string) ($checkout->customer_phone ?? '');
            $isValidPhone = BdPhoneValidator::isValid($phone);
            $normPhone = $isValidPhone ? BdPhoneValidator::normalize($phone) : '';
            $latestOrderAt = $normPhone !== '' ? ($latestOrderDates[$normPhone] ?? null) : null;
            $activityAt = $checkout->last_active_at ?? $checkout->created_at;

            $checkout->setAttribute('phone_is_valid', $isValidPhone);
            $checkout->setAttribute(
                'has_recent_order',
                ! $checkout->is_recovered
                    && $latestOrderAt !== null
                    && $activityAt !== null
                    && Carbon::parse($latestOrderAt)->greaterThanOrEqualTo($activityAt)
            );
            $checkout->setAttribute(
                'last_active_formatted',
                $activityAt?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A')
            );
            $checkout->setAttribute('last_active_human', $activityAt?->diffForHumans());

            return $checkout;
        });

        $callableActive = AbandonedCheckout::query()
            ->where('is_recovered', false)
            ->whereNotNull('customer_phone')
            ->whereRaw("TRIM(customer_phone) != ''")
            ->get(['customer_phone'])
            ->filter(fn (AbandonedCheckout $c) => BdPhoneValidator::isValid((string) $c->customer_phone))
            ->count();

        $stats = [
            'total_abandoned' => AbandonedCheckout::where('is_recovered', false)->count(),
            'total_abandoned_amount' => AbandonedCheckout::where('is_recovered', false)->sum('cart_total'),
            'total_recovered' => AbandonedCheckout::where('is_recovered', true)->count(),
            'total_recovered_amount' => AbandonedCheckout::where('is_recovered', true)->sum('cart_total'),
            'callable_active' => $callableActive,
        ];

        $user = $request->user();

        return Inertia::render('Admin/AbandonedCheckouts/Index', [
            'checkouts' => $checkouts,
            'stats' => $stats,
            'filter' => $filters['filter'],
            'q' => $filters['q'],
            'phoneStatus' => $filters['phone_status'],
            'dateFilter' => $filters['date_filter'],
            'fromDate' => $filters['from_date'],
            'toDate' => $filters['to_date'],
            'sort' => $filters['sort'],
            'per_page' => $filters['per_page'],
            'canEdit' => $user?->hasPermission('abandoned_carts.edit') ?? false,
            'canExecute' => $user?->hasPermission('abandoned_carts.execute') ?? false,
            'canDelete' => $user?->hasPermission('abandoned_carts.delete') ?? false,
            'canAddOrder' => $user?->hasPermission('orders.add') ?? false,
        ]);
    }

    public function export(Request $request)
    {
        $filters = $this->filters($request);
        $query = $this->filteredQuery($filters);
        $this->applySort($query, $filters['sort']);

        $csvSafe = fn (mixed $value): mixed => is_string($value) && preg_match('/^[=+@\-\t\r]/', $value) ? "'".$value : $value;

        return response()->streamDownload(function () use ($query, $csvSafe): void {
            $out = fopen('php://output', 'w');
            fputcsv($out, [
                'ID', 'Customer Name', 'Phone', 'Phone Valid', 'Email', 'Shipping Address',
                'Cart Total', 'Items', 'Status', 'Admin Note', 'Last Active',
            ]);

            foreach ($query->lazy(200) as $checkout) {
                $itemsText = collect(is_array($checkout->cart_items) ? $checkout->cart_items : [])
                    ->map(fn ($item) => ((int) ($item['qty'] ?? $item['quantity'] ?? 1)).'x '.($item['name'] ?? 'Item'))
                    ->implode('; ');
                $activityAt = $checkout->last_active_at ?? $checkout->created_at;

                fputcsv($out, array_map($csvSafe, [
                    $checkout->id,
                    $checkout->customer_name,
                    $checkout->customer_phone,
                    BdPhoneValidator::isValid((string) $checkout->customer_phone) ? 'Yes' : 'No',
                    $checkout->customer_email,
                    $checkout->shipping_address,
                    $checkout->cart_total,
                    $itemsText,
                    $checkout->is_recovered ? 'Recovered' : 'Active',
                    $checkout->admin_note,
                    $activityAt?->setTimezone('Asia/Dhaka')->format('Y-m-d H:i:s'),
                ]));
            }
            fclose($out);
        }, 'abandoned-checkouts-'.now('Asia/Dhaka')->format('Y-m-d').'.csv', [
            'Content-Type' => 'text/csv; charset=UTF-8',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    public function recover($id)
    {
        AbandonedCheckout::findOrFail($id)->update(['is_recovered' => true]);

        return back()->with('status', 'Checkout marked as recovered.');
    }

    public function bulkRecover(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['integer', 'exists:abandoned_checkouts,id'],
        ]);

        $updated = AbandonedCheckout::whereIn('id', $data['ids'])
            ->where('is_recovered', false)
            ->update(['is_recovered' => true]);

        return back()->with('status', "{$updated} abandoned cart(s) marked as recovered.");
    }

    public function bulkDestroy(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1'],
            'ids.*' => ['integer', 'exists:abandoned_checkouts,id'],
        ]);

        $deleted = AbandonedCheckout::whereIn('id', $data['ids'])->delete();

        return back()->with('status', "{$deleted} abandoned cart record(s) deleted.");
    }

    public function createOrder($id)
    {
        $precheck = AbandonedCheckout::findOrFail($id);
        $precheckPhone = trim((string) $precheck->customer_phone);

        if (! BdPhoneValidator::isValid($precheckPhone)) {
            return back()->withErrors([
                'customer_phone' => 'This abandoned cart has no valid Bangladesh mobile number. Correct contact details before creating an order.',
            ]);
        }

        $newOrder = DB::transaction(function () use ($id) {
            $abandoned = AbandonedCheckout::whereKey($id)->lockForUpdate()->firstOrFail();

            if ($abandoned->is_recovered) {
                throw ValidationException::withMessages([
                    'cart' => 'This abandoned cart has already been converted or marked recovered.',
                ]);
            }

            $customerName = trim((string) ($abandoned->customer_name ?: 'Customer'));
            $customerPhone = trim((string) $abandoned->customer_phone);

            if (! BdPhoneValidator::isValid($customerPhone)) {
                throw ValidationException::withMessages([
                    'customer_phone' => 'This abandoned cart has no valid Bangladesh mobile number. Correct contact details before creating an order.',
                ]);
            }

            $customerPhone = BdPhoneValidator::normalize($customerPhone);
            $customerEmail = $abandoned->customer_email ?: null;
            $shippingAddress = trim((string) ($abandoned->shipping_address ?: 'Address not specified'));

            $isDhaka = Str::contains(mb_strtolower($shippingAddress), 'dhaka') || Str::contains(mb_strtolower($shippingAddress), 'ঢাকা');
            $shippingZone = $isDhaka ? 'inside_dhaka' : 'outside_dhaka';
            $city = $isDhaka ? 'Dhaka' : 'Other';

            $cartItems = is_array($abandoned->cart_items) ? $abandoned->cart_items : [];
            if ($cartItems === []) {
                throw ValidationException::withMessages([
                    'items' => 'This abandoned cart has no line items to convert into an order.',
                ]);
            }

            $subtotal = 0;
            $itemsToCreate = [];

            foreach ($cartItems as $item) {
                $productId = $item['product_id'] ?? $item['id'] ?? null;
                $qty = max(1, (int) ($item['qty'] ?? $item['quantity'] ?? 1));

                $product = null;
                if ($productId) {
                    $product = Product::with('images')->whereKey($productId)->lockForUpdate()->first();
                }
                if (! $product && ! empty($item['name'])) {
                    $product = Product::with('images')->where('name', $item['name'])->lockForUpdate()->first();
                }

                if ($product) {
                    $variant = isset($item['variant']) && is_string($item['variant']) && trim($item['variant']) !== ''
                        ? trim($item['variant'])
                        : null;
                    if (! $product->canOrderQuantityForVariant($qty, $variant)) {
                        throw ValidationException::withMessages(['items' => "{$product->name} only has {$product->availableStockForVariant($variant)} in stock."]);
                    }

                    $unitPrice = $product->unitPriceForVariant($variant);
                    $lineTotal = $unitPrice * $qty;
                    $subtotal += $lineTotal;

                    $itemsToCreate[] = [
                        'product_id' => $product->id,
                        'product_name' => $product->name,
                        'image' => $product->primaryImage()?->path,
                        'variant' => $variant,
                        'unit_price' => $unitPrice,
                        'quantity' => $qty,
                        'line_total' => $lineTotal,
                        'product' => $product,
                    ];
                } else {
                    $name = $item['name'] ?? 'Product Item';
                    $unitPrice = (float) ($item['price'] ?? $item['unit_price'] ?? 0);
                    $lineTotal = $unitPrice * $qty;
                    $subtotal += $lineTotal;

                    $itemsToCreate[] = [
                        'product_id' => null,
                        'product_name' => $name,
                        'image' => $item['image'] ?? null,
                        'unit_price' => $unitPrice,
                        'quantity' => $qty,
                        'line_total' => $lineTotal,
                        'product' => null,
                    ];
                }
            }

            if ($subtotal <= 0 && $abandoned->cart_total > 0) {
                $subtotal = (float) $abandoned->cart_total;
            }

            $resolvedProducts = collect($itemsToCreate)->pluck('product')->filter();
            $allFreeShipping = $resolvedProducts->isNotEmpty()
                && $resolvedProducts->count() === count($itemsToCreate)
                && $resolvedProducts->every(fn ($p) => (bool) ($p->is_free_shipping ?? false));
            $shipFee = ShippingService::charge($shippingZone, (float) $subtotal, $allFreeShipping);

            $taxPercent = (float) setting('tax_percent', 0);
            $tax = round($subtotal * $taxPercent / 100, 2);
            $total = $subtotal + $shipFee + $tax;

            // Unique order number
            $attempts = 0;
            do {
                $number = 'ORD-'.now()->format('ymd').'-'.strtoupper(Str::random(4));
            } while (++$attempts <= 15 && Order::where('order_number', $number)->exists());

            $note = 'Recovered from Abandoned Cart #'.$abandoned->id;
            if (! empty($abandoned->admin_note)) {
                $note .= ' | Note: '.$abandoned->admin_note;
            }

            $order = Order::create([
                'order_number' => $number,
                'user_id' => Order::resolveCustomerUserId($customerPhone),
                'customer_name' => $customerName,
                'customer_phone' => $customerPhone,
                'customer_email' => $customerEmail,
                'shipping_address' => $shippingAddress,
                'city' => $city,
                'postal_code' => null,
                'shipping_zone' => $shippingZone,
                'internal_note' => $note,
                'ip_address' => request()->ip(),
                'user_agent' => request()->userAgent(),
                'device_hash' => hash('sha256', request()->userAgent() ?? ''),
                'subtotal' => $subtotal,
                'discount_amount' => 0,
                'shipping_charge' => $shipFee,
                'tax' => $tax,
                'total' => $total,
                'payment_method' => 'cod',
                'payment_status' => 'pending',
                'status' => 'pending',
            ]);

            foreach ($itemsToCreate as $itemData) {
                $orderItem = OrderItem::create([
                    'order_id' => $order->id,
                    'product_id' => $itemData['product_id'],
                    'product_name' => $itemData['product_name'],
                    'image' => $itemData['image'],
                    'variant' => $itemData['variant'] ?? null,
                    'unit_price' => $itemData['unit_price'],
                    'quantity' => $itemData['quantity'],
                    'line_total' => $itemData['line_total'],
                ]);

                if ($itemData['product']) {
                    app(InventoryStockService::class)->reserveOrderStock(auth()->user(), $itemData['product'], $order, $orderItem);
                }
            }

            if (! $order->awaiting_sourcing) {
                $order->update(['status' => 'confirmed']);
            }

            $abandoned->update(['is_recovered' => true]);

            return $order;
        });

        return redirect()->route('admin.orders.show', $newOrder->id)
            ->with('status', 'Order #'.$newOrder->order_number.' successfully created and recovered from abandoned cart!');
    }

    public function destroy($id)
    {
        AbandonedCheckout::findOrFail($id)->delete();

        return back()->with('status', 'Checkout record deleted.');
    }

    public function updateNote(Request $request, $id)
    {
        $request->validate(['admin_note' => 'nullable|string|max:1000']);
        AbandonedCheckout::findOrFail($id)->update(['admin_note' => $request->admin_note]);

        return back()->with('status', 'Note updated successfully.');
    }

    /** @return array<string, mixed> */
    private function filters(Request $request): array
    {
        $data = $request->validate([
            'filter' => ['nullable', 'string'],
            'q' => ['nullable', 'string', 'max:200'],
            'phone_status' => ['nullable', 'string'],
            'date_filter' => ['nullable', 'string'],
            'from_date' => ['nullable', 'date_format:Y-m-d'],
            'to_date' => ['nullable', 'date_format:Y-m-d', Rule::when($request->filled('from_date'), ['after_or_equal:from_date'])],
            'sort' => ['nullable', 'string'],
            'per_page' => ['nullable', 'integer'],
        ]);

        $filter = $data['filter'] ?? 'all';
        $phoneStatus = $data['phone_status'] ?? '';
        $dateFilter = $data['date_filter'] ?? 'all';
        if (! in_array($dateFilter, ['all', 'today', 'yesterday', '7days', '30days', 'custom'], true)) {
            $dateFilter = 'all';
        }
        if (! $request->filled('date_filter') && ($request->filled('from_date') || $request->filled('to_date'))) {
            $dateFilter = 'custom';
        }

        return [
            'filter' => in_array($filter, ['active', 'recovered'], true) ? $filter : 'all',
            'q' => trim((string) ($data['q'] ?? '')),
            'phone_status' => in_array($phoneStatus, ['callable', 'invalid', 'missing_phone'], true) ? $phoneStatus : '',
            'date_filter' => $dateFilter,
            'from_date' => $dateFilter === 'custom' ? ($data['from_date'] ?? '') : '',
            'to_date' => $dateFilter === 'custom' ? ($data['to_date'] ?? '') : '',
            'sort' => in_array($data['sort'] ?? '', ['newest', 'oldest', 'value_desc', 'value_asc'], true) ? $data['sort'] : 'newest',
            'per_page' => in_array((int) ($data['per_page'] ?? 15), [15, 25, 50, 100], true) ? (int) ($data['per_page'] ?? 15) : 15,
        ];
    }

    /** @param array<string, mixed> $filters */
    private function filteredQuery(array $filters): Builder
    {
        $query = AbandonedCheckout::query();

        if ($filters['filter'] === 'recovered') {
            $query->where('is_recovered', true);
        } elseif ($filters['filter'] === 'active') {
            $query->where('is_recovered', false);
        }

        if ($filters['phone_status'] === 'missing_phone') {
            $query->where(fn (Builder $q) => $q->whereNull('customer_phone')->orWhereRaw("TRIM(customer_phone) = ''"));
        } elseif (in_array($filters['phone_status'], ['callable', 'invalid'], true)) {
            $wantValid = $filters['phone_status'] === 'callable';
            $matchedIds = AbandonedCheckout::query()
                ->whereNotNull('customer_phone')
                ->whereRaw("TRIM(customer_phone) != ''")
                ->get(['id', 'customer_phone'])
                ->filter(fn (AbandonedCheckout $c) => BdPhoneValidator::isValid((string) $c->customer_phone) === $wantValid)
                ->pluck('id')
                ->all();

            if ($matchedIds === []) {
                $query->whereRaw('1 = 0');
            } else {
                $query->whereIn('id', $matchedIds);
            }
        }

        if ($filters['q'] !== '') {
            $tokens = preg_split('/\s+/', $filters['q'], -1, PREG_SPLIT_NO_EMPTY) ?: [];
            foreach ($tokens as $term) {
                $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
                $pattern = '%'.$escaped.'%';
                $normalizedPhone = BdPhoneValidator::isValid($term) ? BdPhoneValidator::normalize($term) : '';
                $digits = preg_replace('/\D+/', '', $term) ?: '';

                $query->where(function (Builder $inner) use ($pattern, $normalizedPhone, $digits): void {
                    $inner->whereRaw("customer_name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_phone LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("customer_email LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("shipping_address LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("admin_note LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("CAST(cart_items AS CHAR) LIKE ? ESCAPE '!'", [$pattern]);
                    if ($normalizedPhone !== '') {
                        $inner->orWhere('customer_phone', $normalizedPhone);
                    } elseif (strlen($digits) >= 4) {
                        $inner->orWhere('customer_phone', 'like', '%'.$digits.'%');
                    }
                });
            }
        }

        $today = now('Asia/Dhaka')->startOfDay();
        [$from, $until] = match ($filters['date_filter']) {
            'today' => [$today->copy(), $today->copy()->addDay()],
            'yesterday' => [$today->copy()->subDay(), $today->copy()],
            '7days' => [$today->copy()->subDays(6), $today->copy()->addDay()],
            '30days' => [$today->copy()->subDays(29), $today->copy()->addDay()],
            'custom' => [
                $filters['from_date'] !== '' ? Carbon::parse($filters['from_date'], 'Asia/Dhaka')->startOfDay() : null,
                $filters['to_date'] !== '' ? Carbon::parse($filters['to_date'], 'Asia/Dhaka')->startOfDay()->addDay() : null,
            ],
            default => [null, null],
        };
        if ($from) {
            $query->whereRaw('COALESCE(last_active_at, created_at) >= ?', [$from->utc()->toDateTimeString()]);
        }
        if ($until) {
            $query->whereRaw('COALESCE(last_active_at, created_at) < ?', [$until->utc()->toDateTimeString()]);
        }

        return $query;
    }

    private function applySort(Builder $query, string $sort): void
    {
        match ($sort) {
            'oldest' => $query->orderByRaw('COALESCE(last_active_at, created_at) ASC')->orderBy('id'),
            'value_desc' => $query->orderByDesc('cart_total')->latest('id'),
            'value_asc' => $query->orderBy('cart_total')->latest('id'),
            default => $query->orderByRaw('COALESCE(last_active_at, created_at) DESC')->latest('id'),
        };
    }
}
