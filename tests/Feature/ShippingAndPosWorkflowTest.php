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

    public function test_admin_order_create_supports_card_bank_other_payments_and_filters(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $category = Category::create(['name' => 'POS Gear', 'slug' => 'pos-gear', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Thermal Receipt Printer',
            'sku' => 'TRP-100',
            'regular_price' => 3500,
            'stock_quantity' => 20,
            'is_published' => true,
        ]);

        // Create page exposes centralized paymentMethods including card, bank, other
        $this->actingAs($admin)
            ->get('/admin/orders/create')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('Admin/Orders/Create')
                ->where('paymentMethods.card', 'Card (POS / Bank Card)')
                ->where('paymentMethods.bank', 'Bank Transfer')
                ->where('paymentMethods.other', 'Other'));

        // Exact SKU search puts exact match first
        $this->actingAs($admin)
            ->getJson('/admin/orders/product-search?q=TRP-100')
            ->assertOk()
            ->assertJsonPath('0.sku', 'TRP-100');

        // 1. Card payment with stay_invoice + processing status + sender/auth metadata
        $cardResponse = $this->actingAs($admin)
            ->from('/admin/orders/create')
            ->post('/admin/orders', [
                'customer_name' => 'Counter Buyer',
                'customer_phone' => '01711112222',
                'shipping_zone' => 'pickup',
                'payment_method' => 'card',
                'payment_txn_id' => 'AUTH-4821',
                'payment_sender_number' => 'Visa *4242',
                'status' => 'processing',
                'after_action' => 'stay_invoice',
                'items' => [['product_id' => $product->id, 'qty' => 1]],
            ]);

        $cardOrder = Order::latest('id')->firstOrFail();
        $cardResponse
            ->assertRedirect('/admin/orders/create')
            ->assertSessionHas('created_order.order_number', $cardOrder->order_number)
            ->assertSessionHas('created_order.open_invoice', true);
        $this->assertSame('card', $cardOrder->payment_method);
        $this->assertSame('Card (POS / Bank Card)', $cardOrder->paymentMethodLabel());
        $this->assertSame('verified', $cardOrder->payment_status);
        $this->assertSame('processing', $cardOrder->status);
        $this->assertSame('AUTH-4821', $cardOrder->payment_txn_id);
        $this->assertSame('Visa *4242', $cardOrder->payment_sender_number);

        // 2. Bank Transfer defaults to pending verification if omitted
        $this->actingAs($admin)->post('/admin/orders', [
            'customer_name' => 'Corporate Client',
            'customer_phone' => '01711113333',
            'shipping_address' => 'Banani, Dhaka',
            'city' => 'Dhaka',
            'shipping_zone' => 'inside_dhaka',
            'payment_method' => 'bank',
            'payment_txn_id' => 'FT261130001',
            'payment_sender_number' => 'BRAC *7890',
            'items' => [['product_id' => $product->id, 'qty' => 1]],
        ])->assertRedirect(route('admin.orders.index'));

        $bankOrder = Order::latest('id')->firstOrFail();
        $this->assertSame('bank', $bankOrder->payment_method);
        $this->assertSame('Bank Transfer', $bankOrder->paymentMethodLabel());
        $this->assertSame('pending', $bankOrder->payment_status);

        // 3. Other payment method
        $this->actingAs($admin)->post('/admin/orders', [
            'customer_name' => 'Walk-in Voucher',
            'customer_phone' => '01711114444',
            'shipping_zone' => 'pickup',
            'payment_method' => 'other',
            'payment_status' => 'verified',
            'payment_txn_id' => 'VOUCHER-99',
            'payment_sender_number' => 'Store Credit',
            'items' => [['product_id' => $product->id, 'qty' => 1]],
        ])->assertRedirect(route('admin.orders.index'));

        $otherOrder = Order::latest('id')->firstOrFail();
        $this->assertSame('other', $otherOrder->payment_method);
        $this->assertSame('Other', $otherOrder->paymentMethodLabel());
        $this->assertSame('verified', $otherOrder->payment_status);

        // Orders list filters accurately by card & bank & exposes paymentMethods
        $this->actingAs($admin)
            ->get('/admin/orders?method=card')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('method', 'card')
                ->where('paymentMethods.card', 'Card (POS / Bank Card)')
                ->has('orders.data', 1)
                ->where('orders.data.0.order_number', $cardOrder->order_number));

        // Analytics report maps card, bank, other labels cleanly
        $this->actingAs($admin)
            ->get('/admin/analytics')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('Admin/Analytics')
                ->where('paymentMethods', fn ($methods) => collect($methods)->firstWhere('method', 'card')['label'] === 'Card (POS / Bank Card)'
                    && collect($methods)->firstWhere('method', 'bank')['label'] === 'Bank Transfer'
                    && collect($methods)->firstWhere('method', 'other')['label'] === 'Other'));
    }

    public function test_pos_create_search_lookup_fraud_discount_cap_and_capability_guards(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $cat = Category::create(['name' => 'Leather Goods', 'slug' => 'leather-goods', 'is_active' => true]);
        $supplier = \App\Models\DropshipSupplier::create([
            'key' => 'artisan-leather',
            'name' => 'Artisan Leather',
            'supplier_code' => 'SUP-ART-1',
        ]);
        $inStockBag = Product::create([
            'category_id' => $cat->id,
            'supplier_id' => $supplier->id,
            'name' => 'Executive Tote',
            'sku' => 'TOT-500',
            'regular_price' => 2200,
            'stock_quantity' => 8,
            'is_published' => true,
        ]);
        $inStockBag->variants()->create(['type' => 'Color', 'value' => 'Burgundy', 'price_delta' => 0, 'stock' => 4, 'position' => 1]);

        $outOfStock = Product::create([
            'category_id' => $cat->id,
            'name' => 'Empty Clutch',
            'sku' => 'CLT-0',
            'regular_price' => 900,
            'stock_quantity' => 0,
            'allow_backorder' => false,
            'is_published' => true,
        ]);

        // Product search matches variant value, category, and supplier + respects in_stock=1
        $this->actingAs($admin)->getJson('/admin/orders/product-search?q=Burgundy&in_stock=1')
            ->assertOk()->assertJsonCount(1)->assertJsonPath('0.sku', 'TOT-500');
        $this->actingAs($admin)->getJson('/admin/orders/product-search?q=SUP-ART-1')
            ->assertOk()->assertJsonCount(1)->assertJsonPath('0.sku', 'TOT-500');
        $this->actingAs($admin)->getJson('/admin/orders/product-search?q=Empty&in_stock=1')
            ->assertOk()->assertJsonCount(0);
        $this->assertSame(0, (int) $outOfStock->stock_quantity);

        // Customer lookup returns stats, blocked warning & courier summary
        Order::factory()->create([
            'customer_name' => 'Tariq Rahman',
            'customer_phone' => '01755667788',
            'status' => 'cancelled',
            'shipping_address' => 'Mirpur 10',
            'city' => 'Dhaka',
        ]);
        \App\Models\BlockedPhone::create(['phone' => '01755667788', 'reason' => 'Repeated cancels']);
        \App\Models\BdCourierCheck::create([
            'phone' => '01755667788',
            'success_ratio' => 25,
            'risk_level' => 'high',
            'total_parcels' => 4,
            'successful_parcels' => 1,
            'cancelled_parcels' => 3,
            'response' => ['status' => 'success'],
            'last_checked_at' => now(),
        ]);

        $this->actingAs($admin)->getJson('/admin/orders/customer-lookup?q=Tariq')
            ->assertOk()
            ->assertJsonPath('found', true)
            ->assertJsonPath('phone', '01755667788')
            ->assertJsonPath('is_blocked', true)
            ->assertJsonPath('orders_count', 1)
            ->assertJsonPath('cancelled_count', 1)
            ->assertJsonPath('bdcourier.risk_level', 'high');

        // Order discount cannot exceed product subtotal
        $this->actingAs($admin)->postJson('/admin/orders', [
            'customer_name' => 'Buyer',
            'customer_phone' => '01711000222',
            'shipping_zone' => 'pickup',
            'items' => [['product_id' => $inStockBag->id, 'qty' => 1]],
            'discount_amount' => 3000,
        ])->assertUnprocessable()->assertJsonValidationErrors('discount_amount');

        // Permission check: orders.add-only user stays safely on orders.create instead of hitting 403 on orders.index
        $staffAddOnly = User::factory()->create();
        $staffAddOnly->forceFill(['role' => 'staff', 'permissions' => ['orders.add']])->save();

        $this->actingAs($staffAddOnly)->get('/admin/orders/create')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('canViewOrders', false)
                ->where('canViewInvoice', false)
                ->where('canExecute', false));

        $this->actingAs($staffAddOnly)->post('/admin/orders', [
            'customer_name' => 'Counter Buyer',
            'customer_phone' => '01711000333',
            'shipping_zone' => 'pickup',
            'after_action' => 'list',
            'items' => [['product_id' => $inStockBag->id, 'qty' => 1]],
        ])->assertRedirect(route('admin.orders.create'));

        // orders.add + orders.view without invoices.view receives canViewInvoice=false and skips invoice redirect
        $staff = User::factory()->create();
        $staff->forceFill(['role' => 'staff', 'permissions' => ['orders.add', 'orders.view']])->save();

        $this->actingAs($staff)->get('/admin/orders/create')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('canViewOrders', true)
                ->where('canViewInvoice', false)
                ->where('canExecute', false));

        $this->actingAs($staff)->post('/admin/orders', [
            'customer_name' => 'Counter Buyer 2',
            'customer_phone' => '01711000334',
            'shipping_zone' => 'pickup',
            'after_action' => 'invoice',
            'items' => [['product_id' => $inStockBag->id, 'qty' => 1]],
        ])->assertRedirect(route('admin.orders.index'));
    }

    public function test_pos_product_search_strictly_separates_in_stock_from_zero_stock_sourcing_and_supports_pagination(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $cat = Category::create(['name' => 'Winter', 'slug' => 'winter', 'is_active' => true]);

        $inStockWarehouse = Product::create([
            'category_id' => $cat->id,
            'name' => 'Warehouse Winter Hoodie',
            'sku' => 'WH-101',
            'regular_price' => 950,
            'stock_quantity' => 5,
            'sourced_stock_quantity' => 0,
            'allow_backorder' => false,
            'is_published' => true,
        ]);
        $inStockWarehouse->images()->create(['path' => 'uploads/products/wh.jpg', 'is_primary' => false]);

        $inStockSourced = Product::create([
            'category_id' => $cat->id,
            'name' => 'Locally Received Hoodie',
            'sku' => 'LR-102',
            'regular_price' => 880,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 3,
            'allow_backorder' => true,
            'is_published' => true,
        ]);

        // Newer ID with zero physical/received stock but allow_backorder = true (dropship sourcing)
        $zeroStockSourcing = Product::create([
            'category_id' => $cat->id,
            'name' => 'Printed Sourcing Hoodie',
            'sku' => 'SRC-103',
            'regular_price' => 585,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 0,
            'allow_backorder' => true,
            'is_published' => true,
        ]);

        $outOfStock = Product::create([
            'category_id' => $cat->id,
            'name' => 'Dead Out of Stock Hoodie',
            'sku' => 'OOS-104',
            'regular_price' => 500,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 0,
            'allow_backorder' => false,
            'is_published' => true,
        ]);

        // 1) ?in_stock=1 strictly excludes zero-stock allow_backorder=true sourcing items & dead out-of-stock items
        $resInStock = $this->actingAs($admin)->getJson('/admin/orders/product-search?in_stock=1');
        $resInStock->assertOk()
            ->assertHeader('X-Total-Count', '2')
            ->assertHeader('X-Has-More', '0')
            ->assertJsonCount(2);
        $inStockSkus = collect($resInStock->json())->pluck('sku')->all();
        $this->assertEqualsCanonicalizing(['WH-101', 'LR-102'], $inStockSkus);
        $this->assertNotContains('SRC-103', $inStockSkus);
        $this->assertNotContains('OOS-104', $inStockSkus);

        // 2) ?stock_filter=sourcing isolates 0-stock allow_backorder items; orderable returns physical + sourcing
        $this->actingAs($admin)->getJson('/admin/orders/product-search?stock_filter=sourcing')
            ->assertOk()
            ->assertJsonCount(1)
            ->assertJsonPath('0.sku', 'SRC-103');

        $this->actingAs($admin)->getJson('/admin/orders/product-search?stock_filter=orderable')
            ->assertOk()
            ->assertJsonCount(3);

        // 3) Default ?stock_filter=all puts ready-stock products first ahead of newer 0-stock imports + supports with_meta pagination
        $page1 = $this->actingAs($admin)->getJson('/admin/orders/product-search?stock_filter=all&limit=2&offset=0&with_meta=1')
            ->assertOk()
            ->assertJsonPath('total', 4)
            ->assertJsonPath('has_more', true)
            ->json();
        $this->assertCount(2, $page1['items']);
        $this->assertEqualsCanonicalizing(['WH-101', 'LR-102'], collect($page1['items'])->pluck('sku')->all());
        $whRow = collect($page1['items'])->firstWhere('sku', 'WH-101');
        $this->assertSame('uploads/products/wh.jpg', $whRow['image']);

        $page2 = $this->actingAs($admin)->getJson('/admin/orders/product-search?stock_filter=all&limit=2&offset=2&with_meta=1')
            ->assertOk()
            ->assertJsonPath('total', 4)
            ->assertJsonPath('has_more', false)
            ->json();
        $this->assertCount(2, $page2['items']);
        $this->assertSame('SRC-103', $page2['items'][0]['sku']);
        $this->assertSame('OOS-104', $page2['items'][1]['sku']);

        // 4) Orders Create Inertia props expose initialInStockCount & initialTotalCount accurately
        $this->actingAs($admin)->get('/admin/orders/create')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('initialTotalCount', 4)
                ->where('initialInStockCount', 2));
    }
}
