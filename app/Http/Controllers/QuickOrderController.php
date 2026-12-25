<?php

namespace App\Http\Controllers;

use App\Models\Coupon;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Services\CouponService;
use App\Services\FakeOrderGuardService;
use App\Services\InventoryStockService;
use App\Services\MetaConversionsApiService;
use App\Services\ShippingService;
use App\Support\BdPhoneValidator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class QuickOrderController extends Controller
{
    public function __construct(
        private CouponService $coupons,
        private FakeOrderGuardService $fraudGuard,
        private MetaConversionsApiService $metaConversions,
    ) {}

    public function validateCoupon(Request $request)
    {
        $validated = $request->validate([
            'product_id' => ['required', 'integer', 'exists:products,id'],
            'qty' => ['required', 'integer', 'min:1', 'max:100'],
            'variant' => ['nullable', 'string', 'max:120'],
            'coupon_code' => ['required', 'string', 'max:50'],
        ]);

        $product = Product::published()->with('variants')->findOrFail($validated['product_id']);
        try {
            $variant = $product->validateRequestedVariant($validated['variant'] ?? null);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['errors' => ['variant' => $e->getMessage()]], 422);
        }
        $subtotal = $product->unitPriceForVariant($variant) * (int) $validated['qty'];
        $code = strtoupper(trim((string) $validated['coupon_code']));

        $coupon = Coupon::whereRaw('UPPER(code) = ?', [$code])->first();
        if (! $coupon) {
            return response()->json(['errors' => ['coupon_code' => 'Invalid coupon code.']], 422);
        }

        if ($error = $coupon->validateForSubtotal($subtotal)) {
            return response()->json(['errors' => ['coupon_code' => $error]], 422);
        }

        return response()->json([
            'ok' => true,
            'code' => $coupon->code,
            'discount' => (float) $coupon->calculateDiscount($subtotal),
        ]);
    }

    public function store(Request $request)
    {
        $isPickup = $request->input('shipping_zone') === 'pickup';
        $validated = $request->validate([
            'product_id' => ['required', 'integer', 'exists:products,id'],
            'qty' => ['required', 'integer', 'min:1', 'max:100'],
            'variant' => ['nullable', 'string', 'max:120'],
            'customer_name' => ['required', 'string', 'max:120'],
            'customer_phone' => ['required', 'string', 'max:20'],
            'shipping_address' => [$isPickup ? 'nullable' : 'required', 'string', 'max:255'],
            'shipping_zone' => ['required', Rule::in(ShippingService::allowedZones())],
            'coupon_code' => ['nullable', 'string', 'max:40'],
            'delivery_note' => ['nullable', 'string', 'max:500'],
        ]);

        if ($isPickup) {
            $validated['shipping_address'] = ShippingService::defaultAddressForPickup($validated['shipping_address'] ?? null);
        }

        // ─── Phone validation & normalization ─────────────────────────────────
        $rawPhone = trim((string) ($validated['customer_phone'] ?? ''));
        if (! BdPhoneValidator::isValid($rawPhone)) {
            return response()->json(['errors' => [
                'customer_phone' => __('storefront.invalid_bd_phone'),
            ]], 422);
        }
        $validated['customer_phone'] = BdPhoneValidator::normalize($rawPhone);
        $rawPhone = $validated['customer_phone'];

        // ─── Fake Order Guard ─────────────────────────────────────────────────
        $blockError = $this->fraudGuard->check($request, $rawPhone);
        if ($blockError) {
            return response()->json(['errors' => [
                $blockError['field'] => $blockError['message'],
            ]], 422);
        }
        // ─────────────────────────────────────────────────────────────────────

        $clientIp = $request->ip();
        $deviceHash = hash('sha256', $request->userAgent() ?? '');

        // ─── Coupon ───────────────────────────────────────────────────────────
        $discount = 0.0;
        $coupon = null;
        if (! empty($validated['coupon_code'])) {
            $result = $this->coupons->apply($validated['coupon_code'], 0); // subtotal TBD below
            if (! $result['ok']) {
                return response()->json(['errors' => ['coupon_code' => $result['message']]], 422);
            }
            $coupon = $this->coupons->coupon();
        }

        // ─── Product & Pricing ────────────────────────────────────────────────
        $product = Product::published()->with('variants')->findOrFail($validated['product_id']);
        try {
            $variant = $product->validateRequestedVariant($validated['variant'] ?? null);
        } catch (\InvalidArgumentException $e) {
            return response()->json(['errors' => [
                'variant' => $e->getMessage(),
                'form' => $e->getMessage(),
            ]], 422);
        }
        $validated['variant'] = $variant;
        $price = $product->unitPriceForVariant($variant);
        $qty = (int) $validated['qty'];
        $subtotal = $price * $qty;

        if ($coupon) {
            $couponError = $coupon->validateForSubtotal($subtotal);
            if ($couponError) {
                $this->coupons->remove();

                return response()->json(['errors' => ['coupon_code' => $couponError]], 422);
            }
            $discount = $coupon->calculateDiscount($subtotal);
        }

        $shippingZone = $validated['shipping_zone'];
        $isFreeShipping = (bool) ($product->is_free_shipping ?? false);
        $shipping = ShippingService::charge($shippingZone, (float) $subtotal, $isFreeShipping);
        $taxPercent = (float) setting('tax_percent', 0);
        $taxable = max(0, $subtotal - $discount);
        $tax = round($taxable * $taxPercent / 100, 2);
        $total = $taxable + $shipping + $tax;

        // ─── Stock check ──────────────────────────────────────────────────────
        if (! $product->canOrderQuantityForVariant($qty, $variant)) {
            return response()->json(['errors' => [
                'form' => __('storefront.out_of_stock_qty', ['available' => $product->availableStockForVariant($variant)]),
            ]], 422);
        }

        // ─── Create Order ─────────────────────────────────────────────────────
        try {
            $order = DB::transaction(function () use (
                $validated, $product, $price, $qty, $subtotal, $discount,
                $shipping, $tax, $total, $coupon, $clientIp, $deviceHash, $request, $shippingZone, $variant
            ) {
                $product = Product::published()->whereKey($product->id)->lockForUpdate()->firstOrFail();
                if (! $product->canOrderQuantityForVariant($qty, $variant)) {
                    throw new \RuntimeException(__('storefront.out_of_stock_qty', ['available' => $product->availableStockForVariant($variant)]));
                }

                $order = Order::create([
                    'order_number' => $this->generateOrderNumber(),
                    'user_id' => Auth::id(),
                    'customer_name' => $validated['customer_name'],
                    'customer_phone' => $validated['customer_phone'],
                    'customer_email' => Auth::user()?->email,
                    'shipping_address' => $validated['shipping_address'],
                    'city' => ShippingService::defaultCityForZone($shippingZone),
                    'shipping_zone' => $shippingZone,
                    'coupon_id' => $coupon?->id,
                    'coupon_code' => $coupon?->code,
                    'ip_address' => $clientIp,
                    'user_agent' => $request->userAgent(),
                    'device_hash' => $deviceHash,
                    'subtotal' => $subtotal,
                    'discount_amount' => $discount,
                    'shipping_charge' => $shipping,
                    'tax' => $tax,
                    'total' => $total,
                    'payment_method' => 'cod',
                    'payment_status' => 'pending',
                    'status' => 'pending',
                    'internal_note' => ! empty($validated['variant']) ? 'Variant: '.$validated['variant'] : null,
                    'delivery_note' => $validated['delivery_note'] ?? null,
                ]);

                $orderItem = OrderItem::create([
                    'order_id' => $order->id,
                    'product_id' => $product->id,
                    'product_name' => $product->name,
                    'image' => $product->primaryImage()?->path,
                    'variant' => $validated['variant'] ?? null,
                    'unit_price' => $price,
                    'quantity' => $qty,
                    'line_total' => $price * $qty,
                ]);

                app(InventoryStockService::class)->reserveOrderStock($request->user(), $product, $order, $orderItem);

                if ($coupon) {
                    $coupon->incrementUsage();
                }

                return $order;
            });
        } catch (\RuntimeException $e) {
            return response()->json(['errors' => ['form' => $e->getMessage()]], 422);
        }

        app(\App\Services\StorefrontPageCache::class)->invalidate();

        // Emails & Conversions API
        \App\Models\AbandonedCheckout::markRecoveredForOrder($request->session()->getId(), $order->customer_phone);
        $order->load('items');
        try {
            $this->metaConversions->sendPurchase($order, $request);
        } catch (\Throwable $exception) {
            Log::warning('Meta CAPI Purchase processing failed on quick order.', [
                'order_id' => $order->getKey(),
                'exception' => get_class($exception),
            ]);
        }
        send_order_email($order, 'emails.order_placed', 'Order received — '.$order->order_number.' | '.site_name());
        send_admin_order_alert($order);

        if ($coupon) {
            $this->coupons->remove();
        }

        return response()->json([
            'success' => true,
            'order_number' => $order->order_number,
            'total' => $total,
            'redirect' => route('order.confirmation', [
                'order' => $order->order_number,
                'token' => $order->confirmation_token,
            ]),
        ]);
    }

    private function generateOrderNumber(): string
    {
        $attempts = 0;
        do {
            if (++$attempts > 15) {
                return 'ORD-'.now()->format('ymd').'-'.strtoupper(Str::random(8));
            }
            $number = 'ORD-'.now()->format('ymd').'-'.strtoupper(Str::random(4));
        } while (Order::where('order_number', $number)->exists());

        return $number;
    }
}
