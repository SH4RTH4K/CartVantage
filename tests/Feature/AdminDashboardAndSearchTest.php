<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\ContactMessage;
use App\Models\Coupon;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\ProductReview;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class AdminDashboardAndSearchTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_dashboard_metrics_and_capabilities_are_strictly_scoped_by_permissions(): void
    {
        $category = Category::create(['name' => 'Electronics', 'slug' => 'electronics', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Smart Watch',
            'sku' => 'SW-01',
            'regular_price' => 2500,
            'stock_quantity' => 3,
            'is_published' => true,
        ]);

        Order::factory()->create([
            'customer_name' => 'Paid Buyer',
            'customer_phone' => '01711000001',
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'status' => 'confirmed',
            'total' => 2500,
        ]);

        // Dashboard-only staff must NOT receive revenue, order counts, customer counts, or inventory alerts
        $dashboardOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['dashboard.view']]);
        $this->actingAs($dashboardOnly)
            ->get('/admin')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Dashboard')
                ->where('capabilities.analytics', false)
                ->where('capabilities.orders', false)
                ->where('capabilities.orders_verify', false)
                ->where('capabilities.products', false)
                ->where('capabilities.customers', false)
                ->where('revenue', null)
                ->where('ordersCount', null)
                ->where('productsCount', null)
                ->where('insights', null)
                ->where('stats.users', null)
                ->where('stats.low_stock', null)
                ->has('pendingOrders', 0)
                ->has('recentOrders', 0));

        // Orders-view staff sees orders but NOT revenue/analytics or verify execute capability
        $ordersViewer = User::factory()->create(['role' => 'staff', 'permissions' => ['dashboard.view', 'orders.view']]);
        $this->actingAs($ordersViewer)
            ->get('/admin')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('capabilities.orders', true)
                ->where('capabilities.orders_verify', false)
                ->where('capabilities.analytics', false)
                ->where('ordersCount', 1)
                ->where('revenue', null)
                ->has('recentOrders', 1));
    }

    public function test_dashboard_pending_payments_matches_active_mobile_banking_and_range_and_operations(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $category = Category::create(['name' => 'Home', 'slug' => 'home', 'is_active' => true]);
        Product::create([
            'category_id' => $category->id,
            'name' => 'Zero Stock Item',
            'sku' => 'ZS-1',
            'regular_price' => 500,
            'stock_quantity' => 0,
            'is_published' => true,
        ]);
        $lowProduct = Product::create([
            'category_id' => $category->id,
            'name' => 'Low Stock Item',
            'sku' => 'LS-1',
            'regular_price' => 900,
            'stock_quantity' => 2,
            'is_published' => true,
        ]);

        ProductReview::create([
            'product_id' => $lowProduct->id,
            'rating' => 5,
            'author_name' => 'Nadia',
            'body' => 'Great item',
            'status' => 'pending',
        ]);
        ContactMessage::create([
            'name' => 'Kamrul',
            'email' => 'kamrul@example.test',
            'subject' => 'Need support',
            'status' => 'new',
        ]);

        // Active bKash pending verification SHOULD appear
        $activeMfs = Order::factory()->create([
            'order_number' => 'ORD-MFS-1',
            'payment_method' => 'bkash',
            'payment_status' => 'pending',
            'payment_txn_id' => 'TRX-MFS-99',
            'status' => 'pending',
        ]);
        // COD pending or cancelled bKash MUST NOT appear in Payment Verification widget
        Order::factory()->create([
            'order_number' => 'ORD-COD-1',
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'status' => 'pending',
        ]);
        Order::factory()->create([
            'order_number' => 'ORD-CANC-1',
            'payment_method' => 'bkash',
            'payment_status' => 'pending',
            'status' => 'cancelled',
        ]);

        $this->actingAs($admin)
            ->get('/admin?range=30d')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('range', '30d')
                ->has('series', 30)
                ->where('pendingCount', 1)
                ->has('pendingOrders', 1)
                ->where('pendingOrders.0.order_number', $activeMfs->order_number)
                ->where('pendingOrders.0.payment_method_label', 'bKash')
                ->where('pendingOrders.0.payment_txn_id', 'TRX-MFS-99')
                ->where('stats.out_of_stock', 1)
                ->where('stats.low_stock', 1)
                ->where('stats.pending_reviews', 1)
                ->where('stats.new_messages', 1));
    }

    public function test_quick_search_and_upgraded_order_and_inventory_search_parameters(): void
    {
        $category = Category::create(['name' => 'Tech', 'slug' => 'tech', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Wireless Mouse 100% Pro',
            'sku' => 'WM-PRO-9',
            'brand' => 'LogiGear',
            'regular_price' => 1500,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);

        $order = Order::factory()->create([
            'order_number' => 'ORD-SRCH-1',
            'customer_name' => 'Tariq Ahmed',
            'customer_phone' => '01722334455',
            'shipping_zone' => 'pickup',
            'payment_method' => 'bank',
            'payment_status' => 'verified',
            'payment_sender_number' => 'BRAC *9988',
            'payment_txn_id' => 'FT-5566',
            'courier_tracking_code' => 'SF-TRACK-777',
            'status' => 'shipped',
        ]);
        OrderItem::create([
            'order_id' => $order->id,
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 1500,
            'quantity' => 1,
            'line_total' => 1500,
        ]);

        // 1. Orders-only staff sees matched order in quick-search, never products or customers
        $ordersStaff = User::factory()->create(['role' => 'staff', 'permissions' => ['dashboard.view', 'orders.view']]);
        $this->actingAs($ordersStaff)
            ->getJson('/admin/quick-search?q='.urlencode('+880 1722-334455'))
            ->assertOk()
            ->assertJsonCount(1, 'orders')
            ->assertJsonPath('orders.0.order_number', 'ORD-SRCH-1')
            ->assertJsonCount(0, 'products')
            ->assertJsonCount(0, 'customers');

        // 2. Super admin searches across order tracking code, product SKU/brand, customer
        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->getJson('/admin/quick-search?q=SF-TRACK-777')
            ->assertOk()
            ->assertJsonPath('orders.0.order_number', 'ORD-SRCH-1');

        $this->actingAs($admin)
            ->getJson('/admin/quick-search?q=LogiGear')
            ->assertOk()
            ->assertJsonPath('products.0.sku', 'WM-PRO-9');

        // 3. Upgraded Orders filters & search (tracking code, sender number, item name, normalized phone, payment_status, shipping_zone)
        foreach (['SF-TRACK-777', 'BRAC *9988', 'Wireless Mouse', '+880 1722-334455'] as $queryTerm) {
            $this->actingAs($admin)
                ->get('/admin/orders?q='.urlencode($queryTerm).'&payment_status=verified&shipping_zone=pickup')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('paymentStatus', 'verified')
                    ->where('shippingZone', 'pickup')
                    ->has('orders.data', 1)
                    ->where('orders.data.0.order_number', 'ORD-SRCH-1'));
        }

        // 4. Upgraded Inventory search supports brand + multi-word + literal %
        $this->actingAs($admin)
            ->get('/admin/inventory?q='.urlencode('LogiGear 100%'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 1)
                ->where('products.data.0.sku', 'WM-PRO-9'));
    }

    public function test_quick_search_supports_coupons_messages_scope_and_permission_gating(): void
    {
        Coupon::create([
            'code'        => 'VIP25',
            'description' => 'Loyalty discount',
            'type'        => 'percentage',
            'value'       => 25,
            'is_active'   => true,
        ]);

        ContactMessage::create([
            'status'  => 'new',
            'name'    => 'Zara Khan',
            'email'   => 'zara@example.com',
            'phone'   => '01844556677',
            'subject' => 'VIP25 promo help',
        ]);

        // Coupons-only staff sees coupon match, zero messages
        $couponStaff = User::factory()->create(['role' => 'staff', 'permissions' => ['coupons.view']]);
        $this->actingAs($couponStaff)
            ->getJson('/admin/quick-search?q=VIP25')
            ->assertOk()
            ->assertJsonCount(1, 'coupons')
            ->assertJsonPath('coupons.0.code', 'VIP25')
            ->assertJsonCount(0, 'messages');

        // Super admin with scope=messages only queries messages
        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->getJson('/admin/quick-search?q=VIP25&scope=messages')
            ->assertOk()
            ->assertJsonCount(0, 'coupons')
            ->assertJsonCount(1, 'messages')
            ->assertJsonPath('messages.0.name', 'Zara Khan');
    }
}
