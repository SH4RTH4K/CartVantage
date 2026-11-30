<?php

namespace Tests\Feature;

use App\Models\AbandonedCheckout;
use App\Models\Category;
use App\Models\LandingPage;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Setting;
use App\Models\User;
use App\Services\Dropshipping\Security\SupplierImageUrlValidator;
use App\Services\StorefrontImageService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ShippingAndPosWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Setting::put('fog_enabled', '0');
        Setting::put('shipping_inside_dhaka', '60');
        Setting::put('shipping_outside_dhaka', '120');
        Setting::put('shipping_pickup_enabled', '1');
        Setting::put('free_shipping_min_amount', '0');
    }

    public function test_storefront_image_service_follows_validated_https_redirects_and_blocks_private_hops(): void
    {
        $bitmap = imagecreatetruecolor(240, 180);
        ob_start();
        imagepng($bitmap);
        $pngBytes = (string) ob_get_clean();
        imagedestroy($bitmap);

        $this->app->instance(
            SupplierImageUrlValidator::class,
            new SupplierImageUrlValidator(fn (string $host) => match ($host) {
                'source.example.com', 'cdn.example.com' => ['93.184.216.34'],
                'internal.example.com' => ['127.0.0.1'],
                default => [],
            }),
        );

        Http::fake([
            'https://source.example.com/item.png' => Http::response('', 302, ['Location' => 'https://cdn.example.com/item.png']),
            'https://cdn.example.com/item.png' => Http::response($pngBytes, 200, ['Content-Type' => 'image/png']),
            'https://source.example.com/ssrf.png' => Http::response('', 302, ['Location' => 'https://internal.example.com/secret.png']),
        ]);

        $service = app(StorefrontImageService::class);
        $optimized = null;
        try {
            $url = $service->optimized('https://source.example.com/item.png', 320);
            $optimized = public_path(ltrim($url, '/'));
            $this->assertFileExists($optimized);

            $this->expectException(\InvalidArgumentException::class);
            $service->optimized('https://source.example.com/ssrf.png', 320);
        } finally {
            if ($optimized && is_file($optimized)) {
                @unlink($optimized);
            }
        }
    }

    public function test_pickup_zone_and_free_shipping_threshold_apply_across_checkout_quick_order_and_landing_page(): void
    {
        $category = Category::create(['name' => 'Gadgets', 'slug' => 'gadgets', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Desk Lamp',
            'regular_price' => 800,
            'stock_quantity' => 20,
            'is_published' => true,
            'is_free_shipping' => false,
        ]);
        $landing = LandingPage::create([
            'title' => 'Lamp Deal',
            'slug' => 'lamp-deal',
            'design' => 'product',
            'product_id' => $product->id,
            'is_active' => true,
        ]);

        // 1. Store Pickup via QuickOrder with optional address -> ৳0 shipping
        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 1,
            'customer_name' => 'Nusrat Jahan',
            'customer_phone' => '01712345001',
            'shipping_zone' => 'pickup',
        ])->assertOk()->assertJsonPath('total', 800);

        $pickupOrder = Order::latest('id')->firstOrFail();
        $this->assertSame('pickup', $pickupOrder->shipping_zone);
        $this->assertSame(0.0, (float) $pickupOrder->shipping_charge);
        $this->assertSame('Store Pickup', $pickupOrder->city);

        // 2. Free shipping threshold >= 1500 waives outside_dhaka fee on LandingPage
        Setting::put('free_shipping_min_amount', '1500');
        $this->postJson('/lp/' . $landing->slug . '/order', [
            'customer_name' => 'Tariqul Islam',
            'customer_phone' => '01712345002',
            'shipping_address' => 'Station Road, Sylhet',
            'shipping_zone' => 'outside_dhaka',
            'qty' => 2,
        ])->assertOk();

        $thresholdOrder = Order::latest('id')->firstOrFail();
        $this->assertSame(1600.0, (float) $thresholdOrder->subtotal);
        $this->assertSame(0.0, (float) $thresholdOrder->shipping_charge);
        $this->assertSame(1600.0, (float) $thresholdOrder->total);

        // 3. Checkout below threshold charges shipping, Store Pickup charges 0
        $this->post('/cart/add', ['product_id' => $product->id, 'qty' => 1]);
        $this->post('/checkout', [
            'customer_name' => 'Samira Chowdhury',
            'customer_phone' => '01712345003',
            'shipping_address' => '',
            'city' => '',
            'shipping_zone' => 'pickup',
            'payment_method' => 'cod',
        ])->assertRedirect();

        $checkoutOrder = Order::latest('id')->firstOrFail();
        $this->assertSame('pickup', $checkoutOrder->shipping_zone);
        $this->assertSame(0.0, (float) $checkoutOrder->shipping_charge);
    }

    public function test_admin_pos_order_and_abandoned_cart_link_customer_user_id_and_reserve_variant_stock(): void
    {
        $admin = User::factory()->create(['role' => 'admin', 'phone' => '01700000000']);
        $customer = User::factory()->create([
            'role' => 'customer',
            'name' => 'Sadia Rahman',
            'phone' => '01755551234',
            'address' => 'House 7, Uttara',
            'city' => 'Dhaka',
        ]);

        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Cotton Polo',
            'regular_price' => 900,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);
        $variant = ProductVariant::create([
            'product_id' => $product->id,
            'type' => 'Size',
            'value' => 'L',
            'price_delta' => 100,
            'stock' => 4,
        ]);

        // Customer lookup endpoint resolves returning customer by normalized phone
        $this->actingAs($admin)
            ->getJson('/admin/orders/customer-lookup?phone=%2B880%201755-551234')
            ->assertOk()
            ->assertJsonPath('found', true)
            ->assertJsonPath('name', 'Sadia Rahman');

        // Counter POS creation: cash, verified, delivered, pickup, invoice redirect, customer user_id linked
        $response = $this->actingAs($admin)->post('/admin/orders', [
            'customer_name' => 'Sadia Rahman',
            'customer_phone' => '+880 1755-551234',
            'shipping_zone' => 'pickup',
            'payment_method' => 'cash',
            'payment_status' => 'verified',
            'status' => 'delivered',
            'after_action' => 'invoice',
            'items' => [
                ['product_id' => $product->id, 'qty' => 2, 'variant' => 'Size: L'],
            ],
        ]);

        $order = Order::with('items')->latest('id')->firstOrFail();
        $response->assertRedirect(route('admin.orders.invoice', $order));
        $this->assertSame($customer->id, (int) $order->user_id);
        $this->assertNotSame($admin->id, (int) $order->user_id);
        $this->assertSame('01755551234', $order->customer_phone);
        $this->assertSame('cash', $order->payment_method);
        $this->assertSame('verified', $order->payment_status);
        $this->assertSame('delivered', $order->status);
        $this->assertSame(0.0, (float) $order->shipping_charge);
        $this->assertSame(2000.0, (float) $order->subtotal);
        $this->assertSame(2, $variant->fresh()->stock);
        $this->assertSame(8, $product->fresh()->stock_quantity);

        // Abandoned checkout conversion links customer user_id instead of admin auth()->id()
        $abandoned = AbandonedCheckout::create([
            'session_id' => 'sess-ux-1',
            'customer_name' => 'Sadia Rahman',
            'customer_phone' => '01755551234',
            'shipping_address' => 'House 7, Uttara, Dhaka',
            'cart_items' => [['product_id' => $product->id, 'name' => $product->name, 'qty' => 1, 'variant' => 'Size: L', 'price' => 1]],
            'cart_total' => 1,
            'last_active_at' => now(),
        ]);

        $this->actingAs($admin)
            ->post("/admin/abandoned-checkouts/{$abandoned->id}/create-order")
            ->assertRedirect();

        $recoveredOrder = Order::latest('id')->firstOrFail();
        $this->assertSame($customer->id, (int) $recoveredOrder->user_id);
        $this->assertSame(1000.0, (float) $recoveredOrder->subtotal);
        $this->assertSame(1, $variant->fresh()->stock);
    }
}
