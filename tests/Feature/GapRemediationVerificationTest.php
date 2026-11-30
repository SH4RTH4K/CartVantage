<?php

namespace Tests\Feature;

use App\Http\Controllers\Admin\AdminInvoiceController;
use App\Models\Category;
use App\Models\ContactFormField;
use App\Models\ContactMessage;
use App\Models\Coupon;
use App\Models\Order;
use App\Models\Product;
use App\Models\User;
use App\Services\InventoryStockService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use ReflectionMethod;
use Tests\TestCase;

class GapRemediationVerificationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_production_csp_includes_hotjar_script_and_connect_origins(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        config(['app.env' => 'production', 'security.csp_report_only' => false]);

        $response = $this->withHeader('X-Forwarded-Proto', 'https')->get('/');
        $csp = (string) $response->headers->get('Content-Security-Policy');

        $scriptDirective = collect(explode(';', $csp))
            ->first(fn (string $directive): bool => str_starts_with(trim($directive), 'script-src'));
        $connectDirective = collect(explode(';', $csp))
            ->first(fn (string $directive): bool => str_starts_with(trim($directive), 'connect-src'));

        $this->assertNotEmpty($scriptDirective);
        $this->assertNotEmpty($connectDirective);
        $this->assertStringContainsString('https://static.hotjar.com', $scriptDirective);
        $this->assertStringContainsString('https://script.hotjar.com', $scriptDirective);
        $this->assertStringContainsString('https://*.hotjar.com', $connectDirective);
        $this->assertStringContainsString('https://*.hotjar.io', $connectDirective);
        $this->assertStringContainsString('wss://*.hotjar.com', $connectDirective);
    }

    public function test_invoice_pdf_blocks_unsafe_remote_or_traversal_image_sources_and_renders_pdf(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $category = Category::create(['name' => 'Audio', 'slug' => 'audio', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Studio Headset',
            'regular_price' => 2500,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        $order = Order::create([
            'order_number' => 'INV-SSRF-1',
            'customer_name' => 'Nadia Karim',
            'customer_phone' => '01712345678',
            'shipping_address' => 'Road 11, Banani, Dhaka',
            'city' => 'Dhaka',
            'subtotal' => 2500,
            'shipping_charge' => 60,
            'total' => 2560,
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'status' => 'pending',
        ]);

        $order->items()->create([
            'product_id' => $product->id,
            'product_name' => $product->name,
            'image' => 'http://127.0.0.1/internal-secret.png',
            'unit_price' => 2500,
            'quantity' => 1,
            'line_total' => 2500,
        ]);

        $controller = new AdminInvoiceController();
        $readBytes = new ReflectionMethod($controller, 'readPdfImageBytes');
        $readBytes->setAccessible(true);

        $this->assertNull($readBytes->invoke($controller, 'http://127.0.0.1/internal-secret.png'));
        $this->assertNull($readBytes->invoke($controller, 'https://169.254.169.254/latest/meta-data'));
        $this->assertNull($readBytes->invoke($controller, '../../.env'));

        $response = $this->actingAs($admin)->get("/admin/orders/{$order->id}/invoice/pdf");
        $response->assertOk();
        $this->assertSame('application/pdf', $response->headers->get('Content-Type'));
        $this->assertStringStartsWith('%PDF-', (string) $response->getContent());
    }

    public function test_contact_field_admin_and_submission_enforce_supported_image_accept_rules(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin)->post('/admin/contact-fields', [
            'label' => 'Receipt',
            'type' => 'file',
            'accept' => '.pdf,.docx',
            'max_size_kb' => 2048,
        ])->assertSessionHasErrors('accept');

        $this->actingAs($admin)->post('/admin/contact-fields', [
            'label' => 'Screenshot',
            'type' => 'file',
            'accept' => '.png',
            'max_size_kb' => 2048,
            'is_required' => true,
            'is_active' => true,
        ])->assertRedirect('/admin/contact-fields');

        ContactFormField::create([
            'key' => 'name',
            'label' => 'Name',
            'type' => 'text',
            'is_required' => true,
            'is_system' => true,
            'is_active' => true,
            'position' => 1,
        ]);
        ContactFormField::create([
            'key' => 'email',
            'label' => 'Email',
            'type' => 'email',
            'is_required' => true,
            'is_system' => true,
            'is_active' => true,
            'position' => 2,
        ]);
        ContactFormField::create([
            'key' => 'message',
            'label' => 'Message',
            'type' => 'textarea',
            'is_required' => true,
            'is_system' => true,
            'is_active' => true,
            'position' => 3,
        ]);

        // Disallowed jpg when field only accepts .png
        $this->post('/contact', [
            'fields' => [
                'name' => 'Hasan Ali',
                'email' => 'hasan@example.com',
                'message' => 'Please check screenshot',
                'screenshot' => UploadedFile::fake()->image('photo.jpg', 80, 80),
            ],
        ])->assertSessionHasErrors('fields.screenshot');

        // Allowed png succeeds and stores in uploads/contact/
        $this->post('/contact', [
            'fields' => [
                'name' => 'Hasan Ali',
                'email' => 'hasan@example.com',
                'message' => 'Please check screenshot',
                'screenshot' => UploadedFile::fake()->image('screen.png', 80, 80),
            ],
        ])->assertRedirect();

        $message = ContactMessage::with('values')->latest('id')->firstOrFail();
        $fileRow = $message->values->firstWhere('field_key', 'screenshot');
        $this->assertNotNull($fileRow);
        $this->assertStringStartsWith('uploads/contact/', (string) $fileRow->file_path);
        $this->assertFileExists(public_path((string) $fileRow->file_path));

        @unlink(public_path((string) $fileRow->file_path));
    }

    public function test_customer_can_cancel_own_pending_order_and_restore_stock_and_coupon(): void
    {
        $owner = User::factory()->create(['role' => 'customer']);
        $otherUser = User::factory()->create(['role' => 'customer']);

        $category = Category::create(['name' => 'Accessories', 'slug' => 'accessories', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Laptop Stand',
            'regular_price' => 1500,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);

        $coupon = Coupon::create([
            'code' => 'SAVE10',
            'type' => 'fixed',
            'value' => 100,
            'used_count' => 1,
            'is_active' => true,
        ]);

        $order = Order::create([
            'order_number' => 'ORD-CUST-1',
            'user_id' => $owner->id,
            'customer_name' => $owner->name,
            'customer_phone' => '01712345678',
            'shipping_address' => 'House 4, Dhanmondi',
            'city' => 'Dhaka',
            'subtotal' => 3000,
            'discount_amount' => 100,
            'shipping_charge' => 60,
            'total' => 2960,
            'coupon_id' => $coupon->id,
            'coupon_code' => $coupon->code,
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'status' => 'pending',
        ]);

        $orderItem = $order->items()->create([
            'product_id' => $product->id,
            'product_name' => $product->name,
            'unit_price' => 1500,
            'quantity' => 2,
            'line_total' => 3000,
        ]);

        app(InventoryStockService::class)->reserveOrderStock($owner, $product, $order, $orderItem);
        $this->assertSame(8, $product->fresh()->stock_quantity);

        // Other customer cannot cancel another user's order
        $this->actingAs($otherUser)
            ->post("/account/orders/{$order->order_number}/cancel")
            ->assertForbidden();

        // Owner cancels pending order
        $this->actingAs($owner)
            ->post("/account/orders/{$order->order_number}/cancel", ['reason' => 'Ordered wrong model'])
            ->assertRedirect();

        $order->refresh();
        $this->assertSame('cancelled', $order->status);
        $this->assertStringContainsString('Ordered wrong model', (string) $order->internal_note);
        $this->assertSame(10, $product->fresh()->stock_quantity);
        $this->assertSame(0, $coupon->fresh()->used_count);

        // Cannot cancel an already cancelled or shipped order
        $this->actingAs($owner)
            ->post("/account/orders/{$order->order_number}/cancel")
            ->assertSessionHasErrors('order');

        $shippedOrder = Order::create([
            'order_number' => 'ORD-SHIP-1',
            'user_id' => $owner->id,
            'customer_name' => $owner->name,
            'customer_phone' => '01712345678',
            'shipping_address' => 'House 4, Dhanmondi',
            'city' => 'Dhaka',
            'subtotal' => 1500,
            'shipping_charge' => 60,
            'total' => 1560,
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'status' => 'shipped',
            'courier_tracking_code' => 'SF-9991',
        ]);

        $this->actingAs($owner)
            ->post("/account/orders/{$shippedOrder->order_number}/cancel")
            ->assertSessionHasErrors('order');
        $this->assertSame('shipped', $shippedOrder->fresh()->status);
    }
}
