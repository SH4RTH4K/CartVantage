<?php

namespace Tests\Feature;

use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class OrderSegmentsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create(['role' => 'admin']));
    }

    public function test_all_orders_includes_every_stage_and_segment_counts(): void
    {
        foreach (Order::STATUSES as $status) Order::factory()->create(['status' => $status]);
        $this->get('/admin/orders')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Orders/Index')->where('status', 'all')->has('orders.data', 6)
            ->where('counts.all', 6)->where('counts.pending', 1)->where('counts.processing', 1)
            ->where('counts.pending_verification', 0)->where('listedTotal', 6360));
    }

    #[DataProvider('statuses')]
    public function test_each_fulfilment_segment_contains_only_its_own_orders(string $status): void
    {
        foreach (Order::STATUSES as $stage) Order::factory()->create(['status' => $stage]);
        $this->get('/admin/orders?status='.$status)->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('status', $status)->has('orders.data', 1)->where('orders.data.0.status', $status)
            ->where('counts.all', 6)->where('counts.'.$status, 1));
    }

    public static function statuses(): array
    {
        return array_map(fn ($status) => [$status], Order::STATUSES);
    }

    public function test_payment_verification_excludes_cod_reviewed_and_closed_orders(): void
    {
        foreach (Order::MOBILE_BANKING_METHODS as $method) Order::factory()->create(['payment_method' => $method]);
        Order::factory()->create(['payment_method' => 'cod']);
        Order::factory()->create(['payment_method' => 'bkash', 'payment_status' => 'verified']);
        Order::factory()->create(['payment_method' => 'bkash', 'payment_status' => 'rejected']);
        Order::factory()->create(['payment_method' => 'bkash', 'status' => 'cancelled']);
        Order::factory()->create(['payment_method' => 'bkash', 'status' => 'delivered']);
        $this->get('/admin/orders?status=pending_verification')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 3)->where('counts.pending_verification', 3)->where('counts.all', 8)
            ->where('admin_badges.orders_all', 8)->where('admin_badges.orders_pending_verification', 3)
            ->where('admin_badges.pending_orders', 6));
    }

    public function test_segment_counts_follow_filters_while_sidebar_counts_remain_global(): void
    {
        $this->travelTo(Carbon::parse('2026-10-15 10:00:00', 'Asia/Dhaka'));
        foreach (['pending', 'processing'] as $status) {
            Order::factory()->create(['customer_name' => 'Matched Customer', 'status' => $status, 'payment_method' => 'bkash']);
        }
        Order::factory()->create(['customer_name' => 'Different Customer', 'payment_method' => 'bkash']);
        Order::factory()->create(['customer_name' => 'Matched Customer', 'payment_method' => 'cod']);
        Order::factory()->create(['customer_name' => 'Matched Customer', 'payment_method' => 'bkash', 'created_at' => now()->subDays(2)]);
        $this->get('/admin/orders?status=processing&q=Matched&method=bkash&date_filter=today')->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('counts.all', 2)
                ->where('counts.pending', 1)->where('counts.processing', 1)->where('counts.pending_verification', 2)
                ->where('listedTotal', 1060)->where('admin_badges.orders_all', 5));
    }

    public function test_dhaka_today_and_yesterday_use_utc_database_boundaries(): void
    {
        $this->travelTo(Carbon::parse('2026-10-15 10:00:00', 'Asia/Dhaka'));
        $before = Order::factory()->create(['created_at' => '2026-10-14 17:59:59']);
        $start = Order::factory()->create(['created_at' => '2026-10-14 18:00:00']);
        $end = Order::factory()->create(['created_at' => '2026-10-15 17:59:59']);
        Order::factory()->create(['created_at' => '2026-10-15 18:00:00']);
        $this->get('/admin/orders?date_filter=today&sort=oldest')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 2)->where('orders.data.0.id', $start->id)->where('orders.data.1.id', $end->id));
        $this->get('/admin/orders?date_filter=yesterday')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 1)->where('orders.data.0.id', $before->id));
    }

    public function test_custom_range_and_last_month_include_whole_local_days(): void
    {
        $this->travelTo(Carbon::parse('2026-10-31 10:00:00', 'Asia/Dhaka'));
        $order = Order::factory()->create(['created_at' => '2026-09-30 17:59:59']);
        Order::factory()->create(['created_at' => '2026-09-30 18:00:00']);
        $this->get('/admin/orders?date_filter=last_month')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 1)->where('orders.data.0.id', $order->id));
        $this->get('/admin/orders?from_date=2026-09-30&to_date=2026-09-30')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('dateFilter', 'custom')->has('orders.data', 1)->where('orders.data.0.id', $order->id));
    }

    public function test_transaction_id_and_email_search_work(): void
    {
        $order = Order::factory()->create(['payment_txn_id' => 'TXN-FIND-1', 'customer_email' => 'find-order@example.test']);
        Order::factory()->create();
        foreach (['TXN-FIND-1', 'find-order@example.test'] as $query) {
            $this->get('/admin/orders?q='.urlencode($query))->assertOk()->assertInertia(fn (Assert $page) => $page
                ->has('orders.data', 1)->where('orders.data.0.id', $order->id));
        }
    }

    public function test_status_updates_move_orders_between_segments_and_refresh_counts(): void
    {
        $order = Order::factory()->create(['status' => 'confirmed']);
        $this->patch('/admin/orders/'.$order->id, ['status' => 'processing'])->assertSessionHasNoErrors();
        $this->get('/admin/orders?status=confirmed')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 0)->where('counts.confirmed', 0)->where('counts.processing', 1));
        $this->get('/admin/orders?status=processing')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 1)->where('orders.data.0.id', $order->id));
    }

    public function test_sorting_page_size_and_pagination_preserve_the_segment(): void
    {
        Order::factory()->count(27)->create(['status' => 'processing', 'total' => 100]);
        $largest = Order::factory()->create(['status' => 'processing', 'total' => 5000]);
        Order::factory()->create(['status' => 'pending', 'total' => 9999]);
        $this->get('/admin/orders?status=processing&per_page=25&sort=total_desc')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 25)->where('orders.data.0.id', $largest->id)->where('orders.total', 28)
            ->where('per_page', 25)->where('orders.next_page_url', fn ($url) => str_contains($url, 'status=processing') && str_contains($url, 'sort=total_desc')));
        $this->get('/admin/orders?status=processing&per_page=25&sort=total_desc&page=2')->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 3)->where('orders.current_page', 2));
    }

    public function test_invalid_filters_are_normalized_and_invalid_dates_are_rejected(): void
    {
        Order::factory()->create();
        $this->get('/admin/orders?status=unknown&method=unsupported_method&sort=bad&per_page=1000&date_filter=invalid')->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('status', 'all')->where('method', '')
                ->where('sort', 'newest')->where('per_page', 15)->where('dateFilter', 'all')->has('orders.data', 1));
        $this->getJson('/admin/orders?date_filter=custom&from_date=not-a-date')->assertUnprocessable()->assertJsonValidationErrors('from_date');
        $this->getJson('/admin/orders?date_filter=custom&from_date=2026-10-15&to_date=2026-10-14')->assertUnprocessable()->assertJsonValidationErrors('to_date');
    }

    public function test_order_view_permission_is_required_for_segments(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'staff', 'permissions' => ['orders.view']]))
            ->get('/admin/orders?status=pending')->assertOk();
        $this->actingAs(User::factory()->create(['role' => 'staff', 'permissions' => ['products.view']]))
            ->get('/admin/orders?status=pending')->assertForbidden();
    }

    public function test_courier_filter_multi_word_sku_city_search_csv_export_bulk_status_and_rbac(): void
    {
        $category = \App\Models\Category::create(['name' => 'Apparel', 'slug' => 'apparel']);
        $product = \App\Models\Product::create(['name' => 'Oxford Shirt', 'sku' => 'SKU-OXF-99', 'category_id' => $category->id, 'regular_price' => 500, 'stock_quantity' => 5]);

        $steadfastOrder = Order::factory()->create([
            'status' => 'confirmed',
            'city' => 'Chattogram',
            'courier_provider' => 'steadfast',
            'ip_address' => '198.51.100.10',
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $steadfastOrder->id,
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 500,
            'quantity' => 1,
            'line_total' => 500,
        ]);

        $unassignedOrder = Order::factory()->create(['status' => 'pending', 'city' => 'Sylhet', 'courier_provider' => null]);
        $sourcingOrder = Order::factory()->create(['status' => 'pending', 'city' => 'Sylhet', 'courier_provider' => null]);
        \App\Models\OrderItem::create([
            'order_id' => $sourcingOrder->id,
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 500,
            'quantity' => 2,
            'line_total' => 1000,
            'sourcing_required' => true,
            'reserved_stock_quantity' => 0,
        ]);

        // Multi-word search across city + linked product SKU + courier filter + privacy strip
        $this->get('/admin/orders?q=Chattogram+SKU-OXF-99&courier=steadfast')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('courier', 'steadfast')
                ->where('courierStats.total_shipped', 1)
                ->where('courierStats.total_unassigned', 2)
                ->has('orders.data', 1)
                ->where('orders.data.0.id', $steadfastOrder->id)
                ->missing('orders.data.0.ip_address')
                ->missing('orders.data.0.device_hash'));

        $this->get('/admin/orders?courier=unassigned')->assertOk()->assertInertia(fn (Assert $page) => $page->has('orders.data', 2));

        // View-only staff: UI capability flags are false, export/bulk are forbidden
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['orders.view']]);
        $this->actingAs($viewer)->get('/admin/orders')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('canAdd', false)
            ->where('canEdit', false)
            ->where('canExecute', false)
            ->where('canDelete', false)
            ->where('canViewInvoice', false)
            ->where('canBulkInvoice', false)
            ->where('canExport', false));
        $this->actingAs($viewer)->get('/admin/orders/export')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/orders/bulk', ['ids' => [$unassignedOrder->id], 'bulk_action' => 'status_processing'])->assertForbidden();

        // Editor staff: bulk status transition works cleanly and skips sourcing-blocked orders; verify/delete stay 403
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['orders.view', 'orders.edit']]);
        $this->actingAs($editor)->post('/admin/orders/bulk', [
            'ids' => [$steadfastOrder->id, $sourcingOrder->id],
            'bulk_action' => 'status_processing',
        ])->assertSessionHasNoErrors()->assertRedirect();
        $this->assertSame('processing', $steadfastOrder->fresh()->status);
        $this->assertSame('pending', $sourcingOrder->fresh()->status);
        $this->actingAs($editor)->post('/admin/orders/bulk', ['ids' => [$unassignedOrder->id], 'bulk_action' => 'verify'])->assertForbidden();
        $this->actingAs($editor)->post('/admin/orders/bulk', ['ids' => [$unassignedOrder->id], 'bulk_action' => 'delete'])->assertForbidden();

        // Executor staff: CSV export streams filtered rows
        $executor = User::factory()->create(['role' => 'staff', 'permissions' => ['orders.view', 'orders.execute']]);
        $csv = $this->actingAs($executor)->get('/admin/orders/export?courier=steadfast')->assertOk()->streamedContent();
        $this->assertStringContainsString($steadfastOrder->order_number, $csv);
        $this->assertStringNotContainsString($unassignedOrder->order_number, $csv);
    }

    public function test_pending_queue_exposes_items_preview_sourcing_filter_and_pending_summary(): void
    {
        $category = \App\Models\Category::create(['name' => 'Shoes', 'slug' => 'shoes']);
        $product = \App\Models\Product::create(['name' => 'Leather Loafer', 'sku' => 'LOAF-1', 'category_id' => $category->id, 'regular_price' => 1200, 'stock_quantity' => 5]);

        $readyOld = Order::factory()->create([
            'status' => 'pending',
            'payment_method' => 'bkash',
            'payment_status' => 'pending',
            'shipping_address' => 'House 12 Road 4 Uttara',
            'created_at' => now()->subHours(30),
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $readyOld->id,
            'product_id' => $product->id,
            'product_name' => $product->name,
            'variant' => 'Size 42',
            'unit_price' => 1200,
            'quantity' => 2,
            'line_total' => 2400,
        ]);

        $awaiting = Order::factory()->create(['status' => 'pending', 'payment_method' => 'cod', 'shipping_address' => 'Mirpur DOHS']);
        \App\Models\OrderItem::create([
            'order_id' => $awaiting->id,
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 1200,
            'quantity' => 1,
            'line_total' => 1200,
            'sourcing_required' => true,
            'reserved_stock_quantity' => 0,
        ]);

        $this->get('/admin/orders?status=pending&sourcing=ready')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('sourcing', 'ready')
                ->where('pendingSummary.total', 2)
                ->where('pendingSummary.ready', 1)
                ->where('pendingSummary.awaiting_sourcing', 1)
                ->where('pendingSummary.unverified_mobile', 1)
                ->where('pendingSummary.over_24h', 1)
                ->has('orders.data', 1)
                ->where('orders.data.0.id', $readyOld->id)
                ->where('orders.data.0.shipping_address', 'House 12 Road 4 Uttara')
                ->where('orders.data.0.items_preview.0.name', 'Leather Loafer')
                ->where('orders.data.0.items_preview.0.qty', 2));

        $this->get('/admin/orders?status=pending&sourcing=awaiting')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('sourcing', 'awaiting')
                ->has('orders.data', 1)
                ->where('orders.data.0.id', $awaiting->id));
    }

    public function test_awaiting_sourcing_queue_filters_by_supplier_allocation_sla_exports_csv_and_gates_receive_stock(): void
    {
        $category = \App\Models\Category::create(['name' => 'Bags', 'slug' => 'bags']);
        $supplier = \App\Models\DropshipSupplier::create([
            'key' => 'dhaka-leather',
            'name' => 'Dhaka Leather Co',
            'supplier_code' => 'DLC-01',
            'driver_key' => 'manual',
            'base_url' => 'https://supplier.example',
        ]);
        $sourcedProduct = \App\Models\Product::create([
            'name' => 'Canvas Backpack',
            'sku' => 'BAG-CAN-09',
            'category_id' => $category->id,
            'supplier_id' => $supplier->id,
            'regular_price' => 1800,
            'stock_quantity' => 0,
            'allow_backorder' => true,
        ]);
        $unassignedProduct = \App\Models\Product::create([
            'name' => 'Travel Pouch',
            'sku' => 'POU-TRV-02',
            'category_id' => $category->id,
            'supplier_id' => null,
            'regular_price' => 450,
            'stock_quantity' => 0,
            'allow_backorder' => true,
        ]);

        // Order 1: Partially allocated (1/3 reserved, 2 short), verified payment, aged > 24h, linked supplier
        $partialOld = Order::factory()->create([
            'status' => 'pending',
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'created_at' => now()->subHours(30),
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $partialOld->id,
            'product_id' => $sourcedProduct->id,
            'product_name' => $sourcedProduct->name,
            'variant' => 'Olive',
            'unit_price' => 1800,
            'quantity' => 3,
            'line_total' => 5400,
            'sourcing_required' => true,
            'reserved_stock_quantity' => 1,
        ]);

        // Order 2: Unallocated (0/2 reserved, 2 short), pending payment, fresh (< 24h), unassigned supplier
        $unallocatedFresh = Order::factory()->create([
            'status' => 'pending',
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'created_at' => now()->subHours(2),
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $unallocatedFresh->id,
            'product_id' => $unassignedProduct->id,
            'product_name' => $unassignedProduct->name,
            'unit_price' => 450,
            'quantity' => 2,
            'line_total' => 900,
            'sourcing_required' => true,
            'reserved_stock_quantity' => 0,
        ]);

        $this->get('/admin/orders?status=awaiting_sourcing')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('status', 'awaiting_sourcing')
                ->where('sourcingSummary.total_orders', 2)
                ->where('sourcingSummary.outstanding_units', 4)
                ->where('sourcingSummary.partially_allocated', 1)
                ->where('sourcingSummary.payment_verified', 1)
                ->where('sourcingSummary.over_24h', 1)
                ->where('canReceiveStock', true)
                ->has('orders.data', 2)
                ->where('orders.data.0.items_preview.0.sku', 'POU-TRV-02')
                ->where('orders.data.1.items_preview.0.supplier_name', 'Dhaka Leather Co')
                ->where('orders.data.1.sourcing_items.0.sourcing_outstanding', 2));

        // Filter by supplier_id
        $this->get('/admin/orders?status=awaiting_sourcing&supplier_id='.$supplier->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('supplierId', (string) $supplier->id)
                ->has('orders.data', 1)
                ->where('orders.data.0.id', $partialOld->id));

        $this->get('/admin/orders?status=awaiting_sourcing&supplier_id=unassigned')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('supplierId', 'unassigned')
                ->has('orders.data', 1)
                ->where('orders.data.0.id', $unallocatedFresh->id));

        // Search keyword by supplier name & code
        $this->get('/admin/orders?status=awaiting_sourcing&q=DLC-01')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $partialOld->id));

        // Allocation & SLA filters
        $this->get('/admin/orders?status=awaiting_sourcing&allocation=partial&sla=over_24h')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('allocation', 'partial')
                ->where('sla', 'over_24h')
                ->has('orders.data', 1)
                ->where('orders.data.0.id', $partialOld->id));

        $this->get('/admin/orders?status=awaiting_sourcing&allocation=unallocated')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('orders.data', 1)
                ->where('orders.data.0.id', $unallocatedFresh->id));

        // CSV export contains sourcing breakdown columns
        $csv = $this->get('/admin/orders/export?status=awaiting_sourcing&supplier_id='.$supplier->id)
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('Awaiting Sourcing', $csv);
        $this->assertStringContainsString('Outstanding Units', $csv);
        $this->assertStringContainsString('Canvas Backpack (Olive) [BAG-CAN-09] x2 short - Dhaka Leather Co', $csv);
        $this->assertStringNotContainsString($unallocatedFresh->order_number, $csv);

        // Capability check: canReceiveStock requires BOTH orders.execute and inventory.edit
        $ordersOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['orders.view', 'orders.execute']]);
        $this->actingAs($ordersOnly)->get('/admin/orders?status=awaiting_sourcing')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canReceiveStock', false));

        $receiver = User::factory()->create(['role' => 'staff', 'permissions' => ['orders.view', 'orders.execute', 'inventory.edit']]);
        $this->actingAs($receiver)->get('/admin/orders?status=awaiting_sourcing')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canReceiveStock', true));
    }

    public function test_confirmed_queue_exposes_summary_dispatch_filters_pickup_update_and_packing_csv(): void
    {
        $category = \App\Models\Category::create(['name' => 'Watches', 'slug' => 'watches']);
        $watch = \App\Models\Product::create([
            'name' => 'Chrono Watch',
            'sku' => 'WCH-CHR-11',
            'category_id' => $category->id,
            'regular_price' => 3200,
            'stock_quantity' => 10,
        ]);

        // Confirmed COD ready to ship, aged > 24h
        $readyOldCod = Order::factory()->create([
            'status' => 'confirmed',
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'shipping_address' => 'Road 7 Banani',
            'delivery_note' => 'Call after 4 PM',
            'courier_provider' => null,
            'courier_tracking_code' => null,
            'created_at' => now()->subHours(30),
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $readyOldCod->id,
            'product_id' => $watch->id,
            'product_name' => $watch->name,
            'variant' => 'Silver',
            'unit_price' => 3200,
            'quantity' => 1,
            'line_total' => 3200,
        ]);

        // Confirmed prepaid verified ready to ship
        $readyPrepaid = Order::factory()->create([
            'status' => 'confirmed',
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'courier_provider' => null,
            'courier_tracking_code' => null,
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $readyPrepaid->id,
            'product_id' => $watch->id,
            'product_name' => $watch->name,
            'unit_price' => 3200,
            'quantity' => 1,
            'line_total' => 3200,
        ]);

        // Confirmed mobile payment still pending verification (payment hold)
        $paymentHold = Order::factory()->create([
            'status' => 'confirmed',
            'payment_method' => 'nagad',
            'payment_status' => 'pending',
            'courier_provider' => null,
            'courier_tracking_code' => null,
        ]);

        // Confirmed order already assigned to courier
        $assigned = Order::factory()->create([
            'status' => 'confirmed',
            'payment_method' => 'cod',
            'courier_provider' => 'steadfast',
            'courier_tracking_code' => 'SF-12345',
            'courier_status' => 'in_review',
        ]);

        $this->get('/admin/orders?status=confirmed')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('status', 'confirmed')
                ->where('confirmedSummary.total_confirmed', 4)
                ->where('confirmedSummary.ready_to_ship', 2)
                ->where('confirmedSummary.unassigned_courier', 3)
                ->where('confirmedSummary.payment_hold', 1)
                ->where('confirmedSummary.over_24h', 1));

        $this->get('/admin/orders?status=confirmed&dispatch=ready_to_ship')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('dispatch', 'ready_to_ship')->has('orders.data', 2));

        $this->get('/admin/orders?status=confirmed&dispatch=payment_hold')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $paymentHold->id));

        $this->get('/admin/orders?status=confirmed&dispatch=assigned')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $assigned->id));

        // Update shipping_zone to pickup cleanly
        $this->patch('/admin/orders/'.$readyPrepaid->id, ['shipping_zone' => 'pickup'])
            ->assertSessionHasNoErrors();
        $this->assertSame('pickup', $readyPrepaid->fresh()->shipping_zone);

        // Packing CSV contains Shipping Address, Delivery Note, and Items Summary
        $csv = $this->get('/admin/orders/export?status=confirmed&dispatch=ready_to_ship')
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('Shipping Address', $csv);
        $this->assertStringContainsString('Delivery Note', $csv);
        $this->assertStringContainsString('Items Summary', $csv);
        $this->assertStringContainsString('Road 7 Banani', $csv);
        $this->assertStringContainsString('Call after 4 PM', $csv);
        $this->assertStringContainsString('Chrono Watch (Silver) [WCH-CHR-11] x1', $csv);
    }

    public function test_processing_queue_exposes_summary_pickup_ready_pack_size_search_and_consignment_csv(): void
    {
        $category = \App\Models\Category::create(['name' => 'Gadgets', 'slug' => 'gadgets']);
        $earbud = \App\Models\Product::create(['name' => 'TWS Earbuds', 'sku' => 'TWS-10', 'category_id' => $category->id, 'regular_price' => 1500, 'stock_quantity' => 20]);
        $case = \App\Models\Product::create(['name' => 'Silicone Case', 'sku' => 'CASE-10', 'category_id' => $category->id, 'regular_price' => 300, 'stock_quantity' => 20]);
        $cable = \App\Models\Product::create(['name' => 'USB-C Cable', 'sku' => 'CBL-10', 'category_id' => $category->id, 'regular_price' => 250, 'stock_quantity' => 20]);

        // Order 1: Multi-item (3 items) delivery ready for courier
        $multiDelivery = Order::factory()->create([
            'status' => 'processing',
            'shipping_zone' => 'inside_dhaka',
            'postal_code' => '1213',
            'delivery_note' => 'Leave at reception desk',
            'payment_method' => 'cod',
            'courier_provider' => null,
            'courier_tracking_code' => null,
        ]);
        foreach ([$earbud, $case, $cable] as $p) {
            \App\Models\OrderItem::create([
                'order_id' => $multiDelivery->id,
                'product_id' => $p->id,
                'product_name' => $p->name,
                'unit_price' => $p->regular_price,
                'quantity' => 1,
                'line_total' => $p->regular_price,
            ]);
        }

        // Order 2: Store Pickup single-item aged > 24h
        $pickupOld = Order::factory()->create([
            'status' => 'processing',
            'shipping_zone' => 'pickup',
            'payment_method' => 'cash',
            'payment_status' => 'verified',
            'courier_provider' => null,
            'courier_tracking_code' => null,
            'created_at' => now()->subHours(28),
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $pickupOld->id,
            'product_id' => $earbud->id,
            'product_name' => $earbud->name,
            'unit_price' => 1500,
            'quantity' => 1,
            'line_total' => 1500,
        ]);

        $this->get('/admin/orders?status=processing')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('status', 'processing')
                ->where('processingSummary.total_processing', 2)
                ->where('processingSummary.ready_to_ship', 1)
                ->where('processingSummary.pickup_ready', 1)
                ->where('processingSummary.payment_hold', 0)
                ->where('processingSummary.over_24h', 1)
                ->has('orders.data.0.items_preview', 3));

        // ready_to_ship excludes Store Pickup; pickup_ready returns Store Pickup
        $this->get('/admin/orders?status=processing&dispatch=ready_to_ship')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $multiDelivery->id));

        $this->get('/admin/orders?status=processing&dispatch=pickup_ready')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $pickupOld->id));

        // pack_size filter
        $this->get('/admin/orders?status=processing&pack_size=multi')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('packSize', 'multi')->has('orders.data', 1)->where('orders.data.0.id', $multiDelivery->id));

        $this->get('/admin/orders?status=processing&pack_size=single')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('packSize', 'single')->has('orders.data', 1)->where('orders.data.0.id', $pickupOld->id));

        // Search matches delivery_note & postal_code
        $this->get('/admin/orders?status=processing&q=1213+reception')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $multiDelivery->id));

        // CSV contains Consignment ID and Courier Status headers
        $multiDelivery->update([
            'courier_provider' => 'steadfast',
            'courier_consignment_id' => 'CID-9001',
            'courier_status' => 'pending_pickup',
        ]);
        $csv = $this->get('/admin/orders/export?status=processing')
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('Consignment ID', $csv);
        $this->assertStringContainsString('Courier Status', $csv);
        $this->assertStringContainsString('CID-9001', $csv);
        $this->assertStringContainsString('pending_pickup', $csv);
    }

    public function test_shipped_queue_exposes_summary_transit_filters_and_over_72h_sla(): void
    {
        // Aged COD tracked order (> 72h)
        $agedCod = Order::factory()->shipped()->create([
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'courier_provider' => 'steadfast',
            'courier_tracking_code' => 'SF-OLD-9',
            'courier_consignment_id' => '99119',
            'courier_status' => 'in_review',
            'created_at' => now()->subHours(80),
        ]);

        // Prepaid verified tracked order on courier hold (< 72h)
        $holdPrepaid = Order::factory()->shipped()->create([
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'courier_provider' => 'pathao',
            'courier_tracking_code' => 'PTH-HOLD-2',
            'courier_status' => 'Pickup_On_Hold',
            'created_at' => now()->subHours(10),
        ]);

        // Untracked manual shipped order (COD)
        $manualCod = Order::factory()->shipped()->create([
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'courier_provider' => null,
            'courier_tracking_code' => null,
            'created_at' => now()->subHours(5),
        ]);

        $this->get('/admin/orders?status=shipped')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('status', 'shipped')
                ->where('shippedSummary.total_shipped', 3)
                ->where('shippedSummary.cod_in_custody', 2)
                ->where('shippedSummary.untracked', 1)
                ->where('shippedSummary.over_72h', 1)
                ->has('orders.data', 3));

        $this->get('/admin/orders?status=shipped&transit=tracked')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('transit', 'tracked')->has('orders.data', 2));

        $this->get('/admin/orders?status=shipped&transit=manual')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $manualCod->id));

        $this->get('/admin/orders?status=shipped&transit=cod_due')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 2));

        $this->get('/admin/orders?status=shipped&transit=hold')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 2));

        $this->get('/admin/orders?status=shipped&sla=over_72h')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('sla', 'over_72h')->has('orders.data', 1)->where('orders.data.0.id', $agedCod->id));
    }

    public function test_delivered_queue_exposes_settlement_summary_filters_quiet_cod_verify_and_blocks_reject(): void
    {
        \Illuminate\Support\Facades\Mail::fake();

        $settledCourier = Order::factory()->create([
            'status' => 'delivered',
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'shipping_zone' => 'inside_dhaka',
            'courier_provider' => 'steadfast',
            'courier_tracking_code' => 'SF-DELV-1',
            'total' => 2500,
        ]);
        $unsettledCod = Order::factory()->create([
            'status' => 'delivered',
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'shipping_zone' => 'outside_dhaka',
            'courier_provider' => 'pathao',
            'courier_tracking_code' => 'PTH-DELV-2',
            'total' => 1400,
        ]);
        $pickupCash = Order::factory()->create([
            'status' => 'delivered',
            'payment_method' => 'cash',
            'payment_status' => 'pending',
            'shipping_zone' => 'pickup',
            'courier_provider' => null,
            'courier_tracking_code' => null,
            'total' => 600,
        ]);

        $this->get('/admin/orders?status=delivered')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('status', 'delivered')
                ->where('deliveredSummary.total_delivered', 3)
                ->where('deliveredSummary.settled', 1)
                ->where('deliveredSummary.unsettled', 2)
                ->where('deliveredSummary.unsettled_cod', 2)
                ->where('deliveredSummary.unsettled_amount', 2000)
                ->where('deliveredSummary.courier_delivered', 2)
                ->where('deliveredSummary.pickup_delivered', 1));

        $this->get('/admin/orders?status=delivered&settlement=settled')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('settlement', 'settled')->has('orders.data', 1)->where('orders.data.0.id', $settledCourier->id));

        $this->get('/admin/orders?status=delivered&settlement=unsettled_cod')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 2));

        $this->get('/admin/orders?status=delivered&settlement=pickup')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $pickupCash->id));

        // Rejecting payment on a delivered order must be blocked so delivered orders are never cancelled/restocked via reject
        $this->postJson('/admin/orders/'.$unsettledCod->id.'/reject')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('payment_status');
        $this->assertSame('delivered', $unsettledCod->fresh()->status);
        $this->assertSame('pending', $unsettledCod->fresh()->payment_status);

        // Bulk reject skips delivered orders cleanly
        $this->post('/admin/orders/bulk', ['ids' => [$unsettledCod->id], 'bulk_action' => 'reject'])
            ->assertRedirect()
            ->assertSessionHas('status', '0 order(s) rejected. 1 skipped (delivered orders cannot be rejected).');
        $this->assertSame('delivered', $unsettledCod->fresh()->status);

        // Settling COD on delivered order marks verified without emailing pre-delivery "Payment confirmed"
        $this->post('/admin/orders/'.$unsettledCod->id.'/verify')
            ->assertRedirect()
            ->assertSessionHasNoErrors();
        $this->assertSame('verified', $unsettledCod->fresh()->payment_status);
        $this->assertSame('delivered', $unsettledCod->fresh()->status);
        \Illuminate\Support\Facades\Mail::assertNothingQueued();
        \Illuminate\Support\Facades\Mail::assertNothingSent();
    }

    public function test_cancelled_queue_provides_summary_closure_filter_terminal_guards_and_reorder_prefill(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));
        \Illuminate\Support\Facades\Mail::fake();
        \Illuminate\Support\Facades\Http::fake();

        $category = \App\Models\Category::create(['name' => 'Decor', 'slug' => 'decor']);
        $product = \App\Models\Product::create([
            'name' => 'Wall Clock',
            'sku' => 'SKU-CLK-105',
            'category_id' => $category->id,
            'regular_price' => 1500,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);
        $outOfStockProduct = \App\Models\Product::create([
            'name' => 'Sold Out Mug',
            'sku' => 'SKU-MUG-0',
            'category_id' => $category->id,
            'regular_price' => 300,
            'stock_quantity' => 0,
            'is_published' => true,
        ]);

        $refundReview = Order::factory()->create([
            'status' => 'cancelled',
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'total' => 1500,
            'coupon_code' => 'SAVE150',
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $refundReview->id,
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 1500,
            'quantity' => 2,
            'line_total' => 3000,
        ]);
        \App\Models\OrderItem::create([
            'order_id' => $refundReview->id,
            'product_id' => $outOfStockProduct->id,
            'product_name' => $outOfStockProduct->name,
            'unit_price' => 300,
            'quantity' => 1,
            'line_total' => 300,
        ]);

        $courierReturn = Order::factory()->create([
            'status' => 'cancelled',
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'courier_provider' => 'steadfast',
            'courier_tracking_code' => 'SF-RET-100',
            'courier_status' => 'Pickup_Cancelled',
            'total' => 900,
        ]);

        $paymentRejected = Order::factory()->create([
            'status' => 'cancelled',
            'payment_method' => 'nagad',
            'payment_status' => 'rejected',
            'total' => 600,
        ]);

        $manualCancelled = Order::factory()->create([
            'status' => 'cancelled',
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'total' => 450,
        ]);

        $this->get('/admin/orders?status=cancelled')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('status', 'cancelled')
                ->where('cancelledSummary.total_cancelled', 4)
                ->where('cancelledSummary.cancelled_value', 3450)
                ->where('cancelledSummary.refund_review', 1)
                ->where('cancelledSummary.refund_review_amount', 1500)
                ->where('cancelledSummary.courier_return', 1)
                ->where('cancelledSummary.payment_rejected', 1));

        $this->get('/admin/orders?status=cancelled&closure=refund_review')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('closure', 'refund_review')->has('orders.data', 1)->where('orders.data.0.id', $refundReview->id));

        $this->get('/admin/orders?status=cancelled&closure=courier_return')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $courierReturn->id));

        $this->get('/admin/orders?status=cancelled&closure=payment_rejected')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $paymentRejected->id));

        $this->get('/admin/orders?status=cancelled&closure=manual')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $manualCancelled->id));

        // Search upgrades: coupon_code and courier_status
        $this->get('/admin/orders?status=cancelled&q=SAVE150')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $refundReview->id));

        $this->get('/admin/orders?status=cancelled&q=Pickup_Cancelled')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $courierReturn->id));

        // Terminal invariant: non-sourcing cancelled orders cannot be reopened, dispatched, or payment-verified
        $this->patchJson('/admin/orders/'.$manualCancelled->id, ['status' => 'confirmed'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('status');
        $this->assertSame('cancelled', $manualCancelled->fresh()->status);

        $this->post('/admin/orders/bulk', ['ids' => [$manualCancelled->id], 'bulk_action' => 'status_confirmed'])
            ->assertRedirect()
            ->assertSessionHas('status', '0 order(s) updated to Confirmed. 1 skipped (awaiting sourcing or cancelled).');

        $this->postJson('/admin/orders/'.$manualCancelled->id.'/send-to-courier', ['courier_provider' => 'steadfast', 'cod_amount' => 450])
            ->assertUnprocessable();
        \Illuminate\Support\Facades\Http::assertNothingSent();

        $this->postJson('/admin/orders/'.$manualCancelled->id.'/verify')
            ->assertUnprocessable()
            ->assertJsonValidationErrors('payment_status');

        $this->post('/admin/orders/bulk', ['ids' => [$manualCancelled->id], 'bulk_action' => 'verify'])
            ->assertRedirect()
            ->assertSessionHas('status', '0 order(s) verified. 1 skipped (cancelled orders cannot be verified).');

        \Illuminate\Support\Facades\Mail::assertNothingQueued();
        \Illuminate\Support\Facades\Mail::assertNothingSent();

        // Reorder prefill loads available items cleanly and shares capability props on Show
        $this->get('/admin/orders/create?from_order='.$refundReview->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('reorderPrefill.source_order_number', $refundReview->order_number)
                ->where('reorderPrefill.customer_phone', $refundReview->customer_phone)
                ->has('reorderPrefill.items', 1)
                ->where('reorderPrefill.items.0.qty', 2)
                ->where('reorderPrefill.skipped_items.0', 'Sold Out Mug'));

        $this->get('/admin/orders/'.$refundReview->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', true)
                ->where('canViewInvoice', true));
    }

    public function test_pending_verification_exposes_payment_proof_duplicate_trx_filters_and_csv_columns(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));

        // Earlier verified order reusing the same TrxID to trigger duplicate collision detection
        Order::factory()->create([
            'payment_method' => 'bkash',
            'payment_status' => 'verified',
            'status' => 'delivered',
            'payment_txn_id' => 'dup-trx-999',
        ]);

        $duplicatePending = Order::factory()->create([
            'payment_method' => 'bkash',
            'payment_status' => 'pending',
            'status' => 'pending',
            'payment_txn_id' => 'DUP-TRX-999',
            'payment_sender_number' => '01712345678',
            'total' => 1400,
        ]);

        $inFulfilmentMissing = Order::factory()->create([
            'payment_method' => 'nagad',
            'payment_status' => 'pending',
            'status' => 'confirmed',
            'payment_txn_id' => null,
            'payment_sender_number' => '01811223344',
            'total' => 950,
            'created_at' => now()->subHours(30),
        ]);

        $cleanPending = Order::factory()->create([
            'payment_method' => 'rocket',
            'payment_status' => 'pending',
            'status' => 'pending',
            'payment_txn_id' => 'RKT-OK-555',
            'payment_sender_number' => '01911000111',
            'total' => 650,
        ]);

        $this->get('/admin/orders?status=pending_verification&sort=newest')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('status', 'pending_verification')
                ->where('verificationSummary.total_pending', 3)
                ->where('verificationSummary.pending_amount', 3000)
                ->where('verificationSummary.with_trx', 2)
                ->where('verificationSummary.missing_trx', 1)
                ->where('verificationSummary.duplicate_trx', 1)
                ->where('verificationSummary.in_fulfilment', 1)
                ->where('verificationSummary.bkash_count', 1)
                ->where('verificationSummary.nagad_count', 1)
                ->where('verificationSummary.rocket_count', 1)
                ->where('verificationSummary.over_24h', 1));

        // Ensure TrxID, Sender #, and duplicate count are serialized directly on rows
        $response = $this->get('/admin/orders?status=pending_verification&verification=duplicate_trx');
        $response->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('verification', 'duplicate_trx')
            ->has('orders.data', 1)
            ->where('orders.data.0.id', $duplicatePending->id)
            ->where('orders.data.0.payment_txn_id', 'DUP-TRX-999')
            ->where('orders.data.0.payment_sender_number', '01712345678')
            ->where('orders.data.0.duplicate_txn_count', 2));

        $this->get('/admin/orders?status=pending_verification&verification=missing_trx')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $inFulfilmentMissing->id));

        $this->get('/admin/orders?status=pending_verification&verification=in_fulfilment')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $inFulfilmentMissing->id));

        $this->get('/admin/orders?status=pending_verification&verification=has_trx')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 2));

        // Normalized hyphenated sender phone matches cleanly
        $this->get('/admin/orders?status=pending_verification&q=01712-345678')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders.data', 1)->where('orders.data.0.id', $duplicatePending->id));

        $this->assertSame(650.0, (float) $cleanPending->total);

        // CSV export contains Payment Sender and Payment Txn ID columns
        $csv = $this->get('/admin/orders/export?status=pending_verification')
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('Payment Sender', $csv);
        $this->assertStringContainsString('Payment Txn ID', $csv);
        $this->assertStringContainsString('DUP-TRX-999', $csv);
        $this->assertStringContainsString('01712345678', $csv);
    }
}
