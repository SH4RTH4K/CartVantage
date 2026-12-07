<?php

namespace App\Http\Controllers;

use App\Models\LandingPage;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Services\FakeOrderGuardService;
use App\Services\MetaConversionsApiService;
use App\Services\ShippingService;
use App\Support\BdPhoneValidator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class LandingPageController extends Controller
{
    public function __construct(
        private FakeOrderGuardService $fraudGuard,
        private MetaConversionsApiService $metaConversions,
    ) {}

    public function show(Request $request, string $slug)
    {
        $page = LandingPage::with(['product.images'])->where('slug', $slug)->firstOrFail();

        if (! $page->is_active) {
            $user = Auth::user();
            $canPreview = $user && method_exists($user, 'hasPermission') && $user->hasPermission('landing_pages.view');
            if (! ($request->boolean('preview') && $canPreview)) {
                abort(404);
            }
        }

        session(['from_landing_page' => $page->slug]);

        $view = match ($page->design) {
            'campaign' => 'landing.campaign',
            'nuraya'   => 'landing.nuraya',
            'product'  => 'landing.product',
            default    => 'landing.chilora',
        };

        $content = $page->content ?? [];
        $product = $page->product;
        $shippingInside = isset($content['shipping_inside']) && is_numeric($content['shipping_inside'])
            ? (float) $content['shipping_inside']
            : (float) setting('shipping_inside_dhaka', 60);
        $shippingOutside = isset($content['shipping_outside']) && is_numeric($content['shipping_outside'])
            ? (float) $content['shipping_outside']
            : (float) setting('shipping_outside_dhaka', 120);

        if ($product && $product->is_free_shipping) {
            $shippingInside = 0.0;
            $shippingOutside = 0.0;
        }

        return view($view, [
            'page'            => $page,
            'product'         => $product,
            'c'               => $content,
            'shippingInside'  => $shippingInside,
            'shippingOutside' => $shippingOutside,
        ]);
    }

    public function order(Request $request, string $slug)
    {
        $page = LandingPage::with('product')->where('slug', $slug)->firstOrFail();
        $product = $page->product;

        if (! $page->is_active || ! $product || ! $product->is_published) {
            return $this->errorResponse($request, __('storefront.campaign_no_product'));
        }

        $isPickup = $request->input('shipping_zone') === 'pickup';
        $validated = $request->validate([
            'customer_name'    => ['required', 'string', 'max:120'],
            'customer_phone'   => ['required', 'string', 'max:20'],
            'shipping_address' => [$isPickup ? 'nullable' : 'required', 'string', 'max:255'],
            'shipping_zone'    => ['required', Rule::in(ShippingService::allowedZones())],
            'city'             => ['nullable', 'string', 'max:80'],
            'package_index'    => ['nullable', 'integer'],
            'qty'              => ['nullable', 'integer', 'min:1', 'max:99'],
            'order_notes'      => ['nullable', 'string', 'max:500'],
        ]);

        // ─── 0. Anti-Bot Honeypot Trap ───
        if ($request->filled('b_trap') || $request->filled('website_url')) {
            return $this->errorResponse($request, __('storefront.invalid_request'));
        }

        $rawName = trim((string) ($validated['customer_name'] ?? ''));
        $rawAddress = $isPickup
            ? ShippingService::defaultAddressForPickup($validated['shipping_address'] ?? null)
            : trim((string) ($validated['shipping_address'] ?? ''));
        $validated['shipping_address'] = $rawAddress;

        // ─── 1. Name Quality Check ───
        if (mb_strlen($rawName) < 3 || preg_match('/^[\d\W_]+$/', $rawName) || preg_match('/^(test|fake|asdf|qwerty|12345|none|null|dummy)$/i', $rawName)) {
            return $this->errorResponse($request, __('storefront.invalid_customer_name'), 'customer_name');
        }

        // ─── 2. Address Quality Check ───
        if (! $isPickup && (mb_strlen($rawAddress) < 5 || preg_match('/^(test|fake|asdf|qwerty|12345|dhaka|bangladesh)$/i', $rawAddress))) {
            return $this->errorResponse($request, __('storefront.invalid_shipping_address'), 'shipping_address');
        }

        $rawPhone = trim((string) ($validated['customer_phone'] ?? ''));
        if (! BdPhoneValidator::isValid($rawPhone)) {
            return $this->errorResponse($request, __('storefront.invalid_bd_phone'), 'customer_phone');
        }
        $validated['customer_phone'] = BdPhoneValidator::normalize($rawPhone);
        $rawPhone = $validated['customer_phone'];

        $clientIp   = $request->ip();
        $userAgent  = $request->userAgent() ?? '';
        $deviceHash = hash('sha256', $userAgent);

        // ─── Fake Order Guard ───
        $blockError = $this->fraudGuard->check($request, $rawPhone);
        if ($blockError) {
            return $this->errorResponse($request, $blockError['message'], $blockError['field']);
        }

        $c = $page->content ?? [];

        // Determine Package, Quantity, Subtotal
        $packages = $c['package_options'] ?? [];
        $packageIndex = isset($validated['package_index']) && isset($packages[$validated['package_index']])
            ? (int) $validated['package_index']
            : null;

        $qty = 1;
        $productPrice = (float) ($product->sale_price ?: $product->regular_price);
        $configuredOffer = isset($c['offer_price']) ? (float) $c['offer_price'] : 0.0;
        $unitPrice = $configuredOffer > 0 ? $configuredOffer : $productPrice;
        $lineTotal = $unitPrice;
        $orderItemName = $product->name;

        if ($packageIndex !== null && isset($packages[$packageIndex])) {
            $selectedPkg = $packages[$packageIndex];
            $orderItemName = $selectedPkg['name'] ?? $product->name;
            $lineTotal = (float) ($selectedPkg['price'] ?? $unitPrice);
            $qty = (int) ($selectedPkg['qty'] ?? 1);
            $unitPrice = $qty > 0 ? ($lineTotal / $qty) : $lineTotal;
        } else {
            $qty = max(1, (int) ($validated['qty'] ?? 1));
            $lineTotal = $unitPrice * $qty;
        }

        // Calculate Shipping Fee
        $shippingInside = isset($c['shipping_inside']) && is_numeric($c['shipping_inside'])
            ? (float) $c['shipping_inside']
            : (float) setting('shipping_inside_dhaka', 60);
        $shippingOutside = isset($c['shipping_outside']) && is_numeric($c['shipping_outside'])
            ? (float) $c['shipping_outside']
            : (float) setting('shipping_outside_dhaka', 120);
        $subtotal = $lineTotal;
        $shippingFee = ShippingService::charge(
            $validated['shipping_zone'],
            (float) $subtotal,
            (bool) ($product->is_free_shipping ?? false),
            $shippingInside,
            $shippingOutside,
        );
        $total = $subtotal + $shippingFee;

        try {
            $order = DB::transaction(function () use ($validated, $product, $orderItemName, $qty, $unitPrice, $lineTotal, $subtotal, $shippingFee, $total, $clientIp, $deviceHash, $request, $page) {
                $order = Order::create([
                    'order_number'          => $this->generateOrderNumber(),
                    'confirmation_token'    => Str::random(32),
                    'user_id'               => Auth::id(),
                    'customer_name'         => $validated['customer_name'],
                    'customer_phone'        => $validated['customer_phone'],
                    'shipping_address'      => $validated['shipping_address'],
                    'city'                  => $validated['city'] ?? ShippingService::defaultCityForZone($validated['shipping_zone']),
                    'shipping_zone'         => $validated['shipping_zone'],
                    'ip_address'            => $clientIp,
                    'user_agent'            => $request->userAgent(),
                    'device_hash'           => $deviceHash,
                    'subtotal'              => $subtotal,
                    'discount_amount'       => 0,
                    'shipping_charge'       => $shippingFee,
                    'tax'                   => 0,
                    'total'                 => $total,
                    'payment_method'        => 'cod',
                    'payment_status'        => 'pending',
                    'status'                => 'pending',
                    'delivery_note'         => $validated['order_notes'] ?? null,
                    'internal_note'         => "Landing Page Campaign: {$page->title}",
                ]);

                // Create Order Item
                $orderItem = OrderItem::create([
                    'order_id'     => $order->id,
                    'product_id'   => $product->id,
                    'product_name' => $orderItemName,
                    'image'        => $product->primaryImage()?->path,
                    'variant'      => null,
                    'unit_price'   => $unitPrice,
                    'quantity'     => $qty,
                    'line_total'   => $lineTotal,
                ]);

                app(\App\Services\InventoryStockService::class)->reserveOrderStock($request->user(), $product, $order, $orderItem, allowPartial: true);

                return $order;
            });
        } catch (\Throwable $e) {
            return $this->errorResponse($request, __('storefront.order_process_error'));
        }

        // Transactional alerts & Conversions API
        \App\Models\AbandonedCheckout::markRecoveredForOrder($request->session()->getId(), $order->customer_phone);
        try {
            $order->load('items');
            try {
                $this->metaConversions->sendPurchase($order, $request);
            } catch (\Throwable $exception) {
                Log::warning('Meta CAPI Purchase processing failed on landing page order.', [
                    'order_id' => $order->getKey(),
                    'exception' => get_class($exception),
                ]);
            }
            send_order_email($order, 'emails.order_placed', 'Order received — ' . $order->order_number . ' | ' . site_name());
            send_admin_order_alert($order);
        } catch (\Throwable) {}

        session(['recent_order' => $order->order_number]);

        $redirectUrl = route('order.confirmation', [
            'order' => $order->order_number,
            'token' => $order->confirmation_token,
        ]);

        if ($request->wantsJson() || $request->ajax()) {
            return response()->json([
                'ok'           => true,
                'message'      => __('storefront.order_placed_success'),
                'redirect_url' => $redirectUrl,
            ]);
        }

        return redirect($redirectUrl)->with('status', __('storefront.order_placed_success'));
    }

    private function errorResponse(Request $request, string $message, string $field = 'order')
    {
        if ($request->wantsJson() || $request->ajax()) {
            return response()->json([
                'ok'      => false,
                'message' => $message,
                'errors'  => [$field => [$message]],
            ], 422);
        }

        return back()->withInput()->withErrors([$field => $message])->with('error', $message);
    }

    private function generateOrderNumber(): string
    {
        $attempts = 0;
        do {
            if (++$attempts > 15) {
                return 'ORD-' . now()->format('ymd') . '-' . strtoupper(Str::random(8));
            }
            $number = 'ORD-' . now()->format('ymd') . '-' . strtoupper(Str::random(4));
        } while (Order::where('order_number', $number)->exists());

        return $number;
    }
}
