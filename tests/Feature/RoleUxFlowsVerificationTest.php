<?php

namespace Tests\Feature;

use App\Http\Controllers\Admin\AdminInvoiceController;
use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\Role;
use App\Models\User;
use App\Services\InventoryStockService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use ReflectionMethod;
use Tests\TestCase;

class RoleUxFlowsVerificationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_customer_ux_flow_login_account_orders_cancel_and_storefront_pages(): void
    {
        $customer = User::factory()->create([
            'role' => 'customer',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        $category = Category::create(['name' => 'Audio', 'slug' => 'audio', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Bluetooth Speaker',
            'regular_price' => 1800,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        $order = Order::create([
            'order_number' => 'ORD-UX-1',
            'user_id' => $customer->id,
            'customer_name' => $customer->name,
            'customer_phone' => '01712345678',
            'shipping_address' => 'Road 12, Dhanmondi',
            'city' => 'Dhaka',
            'subtotal' => 1800,
            'shipping_charge' => 60,
            'total' => 1860,
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'status' => 'pending',
        ]);

        $item = $order->items()->create([
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 1800,
            'quantity' => 1,
            'line_total' => 1800,
        ]);
        app(InventoryStockService::class)->reserveOrderStock($customer, $product, $order, $item);

        $this->get('/')->assertOk();
        $this->get('/contact')->assertOk();
        $this->get(route('product.show', $product))->assertOk();
        $this->postJson('/cart/add', ['product_id' => $product->id, 'qty' => 1])
            ->assertOk()
            ->assertJsonPath('ok', true);

        $this->actingAs($customer)
            ->get('/account?tab=orders')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/Account/Index')
                ->where('orders.0.order_number', 'ORD-UX-1')
                ->where('orders.0.can_cancel', true)
            );

        $this->actingAs($customer)
            ->get("/account/orders/{$order->order_number}")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/Account/Show')
                ->where('order.can_cancel', true)
            );

        $this->actingAs($customer)
            ->post("/account/orders/{$order->order_number}/cancel", ['reason' => 'Changed color choice'])
            ->assertRedirect();

        $this->actingAs($customer)
            ->get("/account/orders/{$order->order_number}")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('order.status', 'cancelled')
                ->where('order.can_cancel', false)
            );
    }

    public function test_restricted_staff_user_sees_scoped_permissions_and_is_blocked_from_restricted_modules(): void
    {
        $role = Role::create([
            'key' => 'ux_viewer',
            'name' => 'Limited Viewer',
            'permissions' => ['dashboard.view', 'orders.view', 'products.view'],
            'is_system' => false,
        ]);

        $staff = User::factory()->create([
            'role' => $role->key,
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        $this->actingAs($staff)
            ->get('/admin')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Dashboard')
                ->where('auth.user.role', 'ux_viewer')
                ->where('auth.user.is_super_admin', false)
            );

        $this->actingAs($staff)->get('/admin/orders')->assertOk();
        $this->actingAs($staff)->get('/admin/products')->assertOk();

        // Fail-closed on unpermitted modules
        $this->actingAs($staff)->get('/admin/roles')->assertForbidden();
        $this->actingAs($staff)->get('/admin/admins')->assertForbidden();
        $this->actingAs($staff)->get('/admin/settings')->assertForbidden();
        $this->actingAs($staff)->get('/admin/categories')->assertForbidden();
    }

    public function test_super_admin_ux_pages_and_invoice_never_leak_internal_notes_in_native_pdf(): void
    {
        $admin = User::factory()->create([
            'role' => 'admin',
            'is_active' => true,
            'email_verified_at' => now(),
        ]);

        $order = Order::create([
            'order_number' => 'ORD-ADM-1',
            'customer_name' => 'Rahim Uddin',
            'customer_phone' => '01712345679',
            'shipping_address' => 'Mirpur 10, Dhaka',
            'city' => 'Dhaka',
            'subtotal' => 950,
            'shipping_charge' => 60,
            'total' => 1010,
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'status' => 'cancelled',
            'internal_note' => 'SECRET STAFF FRAUD CHECK NOTE',
            'delivery_note' => 'Call before delivery',
        ]);

        $this->actingAs($admin)->get('/admin')->assertOk();
        $this->actingAs($admin)->get('/admin/orders')->assertOk();
        $this->actingAs($admin)->get("/admin/orders/{$order->id}")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Orders/Show')
                ->where('order.internal_note', 'SECRET STAFF FRAUD CHECK NOTE')
            );
        $this->actingAs($admin)->get('/admin/products')->assertOk();
        $this->actingAs($admin)->get('/admin/roles')->assertOk();
        $this->actingAs($admin)->get('/admin/admins')->assertOk();
        $this->actingAs($admin)->get('/admin/settings')->assertOk();

        $controller = new AdminInvoiceController();
        $nativePdf = new ReflectionMethod($controller, 'nativeInvoicePdf');
        $nativePdf->setAccessible(true);
        $pdfBytes = $nativePdf->invoke($controller, $order, [
            'name' => 'CartVantage',
            'tagline' => 'Quality Store',
            'address' => 'Dhaka',
            'phone' => '01700000000',
            'email' => 'support@cartvantage.test',
            'footer_text' => 'Thank you',
            'logo' => '',
            'currency' => 'BDT ',
        ], 'color');

        $this->assertStringStartsWith('%PDF-', $pdfBytes);
        $this->assertStringNotContainsString('SECRET STAFF FRAUD CHECK NOTE', $pdfBytes);
        $this->assertStringContainsString('Call before delivery', $pdfBytes);
    }
}
