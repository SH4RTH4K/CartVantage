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
use App\Services\MetaConversionsApiService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Mockery;
use Tests\TestCase;

class OrderParityAndVariantStockTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Setting::put('fog_enabled', '0');
    }

    public function test_quick_order_and_landing_page_validate_normalize_phones_and_send_capi(): void
    {
        $category = Category::create(['name' => 'Gadgets', 'slug' => 'gadgets', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Wireless Charger',
            'regular_price' => 1200,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);
        $landing = LandingPage::create([
            'title' => 'Charger Offer',
            'slug' => 'charger-offer',
            'design' => 'product',
            'product_id' => $product->id,
            'is_active' => true,
        ]);

        $capi = Mockery::mock(MetaConversionsApiService::class);
        $capi->shouldReceive('sendPurchase')->twice();
        $this->app->instance(MetaConversionsApiService::class, $capi);

        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 1,
            'customer_name' => 'Invalid Phone',
            'customer_phone' => '1234567890',
            'shipping_address' => 'Road 5, Dhaka',
            'shipping_zone' => 'inside_dhaka',
        ])->assertUnprocessable()->assertJsonValidationErrors('customer_phone');

        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 1,
            'customer_name' => 'Karim Ahmed',
            'customer_phone' => '+880 1712-345678',
            'shipping_address' => 'Road 5, Dhaka',
            'shipping_zone' => 'inside_dhaka',
        ])->assertOk()->assertJsonPath('success', true);

        $this->postJson('/lp/'.$landing->slug.'/order', [
            'customer_name' => 'Salma Begum',
            'customer_phone' => '8801812345678',
            'shipping_address' => 'House 12, Banani, Dhaka',
            'shipping_zone' => 'inside_dhaka',
            'qty' => 1,
        ])->assertOk()->assertJsonPath('ok', true);

        $this->assertDatabaseHas('orders', ['customer_name' => 'Karim Ahmed', 'customer_phone' => '01712345678']);
        $this->assertDatabaseHas('orders', ['customer_name' => 'Salma Begum', 'customer_phone' => '01812345678']);

        $product->update(['is_published' => false]);
        $this->postJson('/lp/'.$landing->slug.'/order', [
            'customer_name' => 'Salma Begum',
            'customer_phone' => '01812345678',
            'shipping_address' => 'House 12, Banani, Dhaka',
            'shipping_zone' => 'inside_dhaka',
            'qty' => 1,
        ])->assertUnprocessable();
    }

    public function test_variant_stock_is_enforced_decremented_and_restored_on_cancellation(): void
    {
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Polo Shirt',
            'regular_price' => 900,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);
        $red = ProductVariant::create(['product_id' => $product->id, 'type' => 'Color', 'value' => 'Red', 'stock' => 2]);
        $blue = ProductVariant::create(['product_id' => $product->id, 'type' => 'Color', 'value' => 'Blue', 'stock' => 0]);

        $this->postJson('/cart/add', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'Color: Blue',
        ])->assertUnprocessable();

        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 3,
            'variant' => 'Color: Red',
            'customer_name' => 'Tariq Hasan',
            'customer_phone' => '01711223344',
            'shipping_address' => 'Road 2, Dhaka',
            'shipping_zone' => 'inside_dhaka',
        ])->assertUnprocessable();

        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 2,
            'variant' => 'Color: Red',
            'customer_name' => 'Tariq Hasan',
            'customer_phone' => '01711223344',
            'shipping_address' => 'Road 2, Dhaka',
            'shipping_zone' => 'inside_dhaka',
        ])->assertOk();

        $this->assertSame(0, $red->fresh()->stock);
        $this->assertSame(3, $product->fresh()->stock_quantity);

        $order = Order::firstOrFail();
        $order->restoreStock();

        $this->assertSame(2, $red->fresh()->stock);
        $this->assertSame(5, $product->fresh()->stock_quantity);
        $this->assertSame(0, $blue->fresh()->stock);
    }

    public function test_abandoned_checkout_conversion_always_uses_authoritative_catalog_price(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));

        $category = Category::create(['name' => 'Audio', 'slug' => 'audio', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Studio Headphones',
            'regular_price' => 2500,
            'sale_price' => 2000,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        $abandoned = AbandonedCheckout::create([
            'session_id' => 'tampered-price-session',
            'customer_name' => 'Nadia Islam',
            'customer_phone' => '01755667788',
            'shipping_address' => 'Dhaka',
            'cart_total' => 10,
            'cart_items' => [
                ['product_id' => $product->id, 'qty' => 2, 'price' => 5],
            ],
        ]);

        $this->post('/admin/abandoned-checkouts/'.$abandoned->id.'/create-order')
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $order = Order::firstOrFail();
        $this->assertSame('4000.00', (string) $order->subtotal);
        $this->assertSame('2000.00', (string) $order->items()->firstOrFail()->unit_price);
    }
}
