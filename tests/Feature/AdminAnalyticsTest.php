<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class AdminAnalyticsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_analytics_excludes_cancelled_revenue_tracks_processing_and_couriers_and_slices_by_filters(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $catAudio = Category::create(['name' => 'Audio', 'slug' => 'audio', 'is_active' => true]);
        $catWatch = Category::create(['name' => 'Watches', 'slug' => 'watches', 'is_active' => true]);

        $earbuds = Product::create([
            'category_id' => $catAudio->id,
            'name' => 'Bass Earbuds',
            'sku' => 'AUD-10',
            'regular_price' => 1000,
            'stock_quantity' => 15,
            'is_published' => true,
        ]);
        $watch = Product::create([
            'category_id' => $catWatch->id,
            'name' => 'Sport Watch',
            'sku' => 'WTC-20',
            'regular_price' => 2000,
            'stock_quantity' => 8,
            'is_published' => true,
        ]);

        // 1. Delivered pickup card order (Active revenue: 1000)
        $delivered = Order::factory()->create([
            'customer_phone' => '01711001100',
            'shipping_zone' => 'pickup',
            'payment_method' => 'card',
            'payment_status' => 'verified',
            'courier_provider' => 'steadfast',
            'status' => 'delivered',
            'subtotal' => 1100,
            'discount_amount' => 100,
            'shipping_charge' => 0,
            'total' => 1000,
        ]);
        OrderItem::create([
            'order_id' => $delivered->id,
            'product_id' => $earbuds->id,
            'product_name' => $earbuds->name,
            'unit_price' => 1100,
            'quantity' => 1,
            'line_total' => 1100,
        ]);

        // 2. Processing inside_dhaka order (Active revenue: 2060)
        $processing = Order::factory()->create([
            'customer_phone' => '01722002200',
            'shipping_zone' => 'inside_dhaka',
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'courier_provider' => 'pathao',
            'status' => 'processing',
            'subtotal' => 2000,
            'discount_amount' => 0,
            'shipping_charge' => 60,
            'total' => 2060,
        ]);
        OrderItem::create([
            'order_id' => $processing->id,
            'product_id' => $watch->id,
            'product_name' => $watch->name,
            'unit_price' => 2000,
            'quantity' => 1,
            'line_total' => 2000,
        ]);

        // 3. Cancelled order MUST NOT count in active gross_revenue, AOV, or chart revenue
        Order::factory()->create([
            'customer_phone' => '01733003300',
            'shipping_zone' => 'outside_dhaka',
            'payment_method' => 'cod',
            'courier_provider' => 'steadfast',
            'status' => 'cancelled',
            'total' => 5000,
        ]);

        $this->actingAs($admin)
            ->get('/admin/analytics?range=all')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Analytics')
                ->where('startDate', fn ($d) => $d !== '1970-01-01')
                ->where('metrics.gross_revenue', 3060)
                ->where('metrics.placed_revenue', 8060)
                ->where('metrics.cancelled_revenue', 5000)
                ->where('metrics.delivered_revenue', 1000)
                ->where('metrics.total_discount', 100)
                ->where('metrics.total_shipping', 60)
                ->where('metrics.processing_orders', 1)
                ->where('metrics.total_orders', 3)
                ->where('metrics.aov', 1530)
                ->where('courierStats', fn ($couriers) => collect($couriers)->firstWhere('provider', 'Steadfast')['total_shipped'] === 2
                    && collect($couriers)->firstWhere('provider', 'Steadfast')['delivered'] === 1
                    && collect($couriers)->firstWhere('provider', 'Steadfast')['returned'] === 1
                    && collect($couriers)->firstWhere('provider', 'Pathao')['total_shipped'] === 1));

        // Filter by shipping_zone=pickup & payment_method=card & category=Audio & q=AUD-10
        $this->actingAs($admin)
            ->get('/admin/analytics?range=30d&shipping_zone=pickup&payment_method=card&category='.$catAudio->id.'&q=AUD-10')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('filters.shipping_zone', 'pickup')
                ->where('filters.payment_method', 'card')
                ->where('filters.category', $catAudio->id)
                ->where('filters.q', 'AUD-10')
                ->where('metrics.total_orders', 1)
                ->where('metrics.gross_revenue', 1000)
                ->has('topProducts', 1)
                ->where('topProducts.0.sku', 'AUD-10'));
    }

    public function test_analytics_export_and_capabilities_enforce_execute_permission(): void
    {
        Order::factory()->create([
            'customer_name' => '=FORMULA_INJECTION',
            'shipping_zone' => 'pickup',
            'payment_method' => 'cash',
            'status' => 'delivered',
            'total' => 750,
        ]);

        // View-only analyst cannot export CSV and gets scoped capabilities
        $viewer = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['dashboard.view', 'analytics.view'],
        ]);

        $this->actingAs($viewer)
            ->get('/admin/analytics')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canPrint', false)
                ->where('canExport', false)
                ->where('capabilities.orders', false)
                ->where('capabilities.products', false));

        $this->actingAs($viewer)
            ->get('/admin/analytics/export')
            ->assertForbidden();

        // Execute permission enables CSV export with active filter slicing
        $executor = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['dashboard.view', 'analytics.view', 'analytics.execute'],
        ]);

        $csv = $this->actingAs($executor)
            ->get('/admin/analytics/export?range=30d&shipping_zone=pickup&payment_method=cash')
            ->assertOk()
            ->streamedContent();

        $this->assertStringContainsString('Analytics Summary', $csv);
        $this->assertStringContainsString('750.00', $csv);
        $this->assertStringContainsString('Cash (Counter)', $csv);
    }
}
