<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Coupon;
use App\Models\LandingPage;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Setting;
use App\Models\User;
use App\Services\StorefrontPageCache;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class LiveAuditRemediationTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        Setting::put('fog_enabled', '0');
    }

    public function test_confirmation_provides_signed_invoice_url_and_masked_proof_without_exposing_raw_token(): void
    {
        $order = Order::factory()->create([
            'order_number' => 'ORD-261208-0001',
            'confirmation_token' => 'secret-conf-token-1234',
            'shipping_zone' => 'pickup',
            'payment_method' => 'bkash',
            'payment_sender_number' => '01711223344',
            'payment_txn_id' => 'TXN987654321',
            'status' => 'pending',
        ]);

        $this->get('/order/'.$order->order_number.'?token=secret-conf-token-1234')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/OrderConfirmation')
                ->missing('order.confirmation_token')
                ->missing('order.payment_sender_number')
                ->missing('order.payment_txn_id')
                ->where('invoiceUrl', route('order.invoice', [
                    'order' => $order->order_number,
                    'token' => 'secret-conf-token-1234',
                ]))
                ->where('order.shipping_zone', 'pickup')
                ->where('order.payment_sender_masked', '017*****344')
                ->where('order.payment_txn_masked', 'TX*******321')
            );
    }

    public function test_quick_order_coupon_endpoint_validates_and_returns_discount(): void
    {
        $category = Category::create(['name' => 'Watches', 'slug' => 'watches', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Classic Watch',
            'slug' => 'classic-watch',
            'regular_price' => 2000,
            'is_published' => true,
            'stock_quantity' => 5,
        ]);
        Coupon::create([
            'code' => 'SAVE200',
            'type' => 'fixed',
            'value' => 200,
            'min_order_amount' => 1000,
            'is_active' => true,
        ]);

        $this->postJson('/quick-order/coupon', [
            'product_id' => $product->id,
            'qty' => 1,
            'coupon_code' => 'save200',
        ])->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('code', 'SAVE200')
            ->assertJsonPath('discount', 200);

        $this->postJson('/quick-order/coupon', [
            'product_id' => $product->id,
            'qty' => 1,
            'coupon_code' => 'NOPE',
        ])->assertUnprocessable();
    }

    public function test_landing_partial_zero_stock_marks_order_awaiting_sourcing(): void
    {
        $category = Category::create(['name' => 'Campaigns', 'slug' => 'campaigns', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Promo Tripod',
            'slug' => 'promo-tripod',
            'regular_price' => 1200,
            'is_published' => true,
            'stock_quantity' => 0,
            'allow_backorder' => false,
        ]);
        LandingPage::create([
            'title' => 'Tripod Campaign',
            'slug' => 'tripod-deal',
            'design' => 'product',
            'product_id' => $product->id,
            'is_active' => true,
        ]);

        $this->postJson('/lp/tripod-deal/order', [
            'customer_name' => 'Nadia Sultana',
            'customer_phone' => '01711223344',
            'shipping_address' => 'House 10, Road 4, Uttara Dhaka',
            'shipping_zone' => 'inside_dhaka',
            'qty' => 2,
        ])->assertOk()->assertJsonPath('ok', true);

        $order = Order::firstOrFail()->load('items');
        $this->assertTrue($order->items->first()->sourcing_required);
        $this->assertTrue($order->awaiting_sourcing);
    }

    public function test_shop_demotes_out_of_stock_matches_categories_variants_scopes_brands_and_supports_discount_sort(): void
    {
        $speakers = Category::create(['name' => 'Bluetooth Speakers', 'slug' => 'bluetooth-speakers', 'is_active' => true]);
        $cables = Category::create(['name' => 'Cables', 'slug' => 'cables', 'is_active' => true]);

        $outOfStock = Product::create([
            'category_id' => $speakers->id,
            'name' => 'JBL Pulse',
            'slug' => 'jbl-pulse',
            'brand' => 'JBL',
            'regular_price' => 4000,
            'sale_price' => 3600,
            'is_published' => true,
            'stock_quantity' => 0,
        ]);
        $highDiscountInStock = Product::create([
            'category_id' => $speakers->id,
            'name' => 'Boombox Mini',
            'slug' => 'boombox-mini',
            'brand' => 'Anker',
            'regular_price' => 2000,
            'sale_price' => 1000,
            'is_published' => true,
            'stock_quantity' => 4,
        ]);
        ProductVariant::create([
            'product_id' => $highDiscountInStock->id,
            'type' => 'Color',
            'value' => 'MidnightBlue',
            'stock' => 4,
        ]);

        Product::create([
            'category_id' => $cables->id,
            'name' => 'Braided Lead',
            'slug' => 'braided-lead',
            'brand' => 'Baseus',
            'regular_price' => 500,
            'is_published' => true,
            'stock_quantity' => 10,
        ]);

        // Search matches category.name ("Bluetooth"), demotes 0-stock JBL Pulse, and excludes unrelated brand Baseus
        $this->get('/shop?q=Bluetooth&sort=discount')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('sort', 'discount')
                ->has('products.data', 2)
                ->where('products.data.0.id', $highDiscountInStock->id)
                ->where('products.data.1.id', $outOfStock->id)
                ->where('brands', ['Anker', 'JBL'])
            );

        // Search also matches variant value ("MidnightBlue") & price_asc normalizes to price_low
        $this->get('/shop?q=MidnightBlue&sort=price_asc')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('sort', 'price_low')
                ->has('products.data', 1)
                ->where('products.data.0.id', $highDiscountInStock->id)
            );
    }

    public function test_registration_pending_approval_does_not_auto_login_and_normalizes_phone(): void
    {
        Setting::put('customer_approval_required', '1');
        Setting::put('otp_enabled', '0');

        $this->post('/register', [
            'name' => 'Rafiqul Islam',
            'email' => 'rafiq@example.test',
            'phone' => '+880 1812-345678',
            'password' => 'Password123!',
            'password_confirmation' => 'Password123!',
        ])->assertRedirect(route('login'))
            ->assertSessionHas('status', 'Registration received. Your account is waiting for admin approval.');

        $this->assertGuest();
        $this->assertDatabaseHas('users', [
            'email' => 'rafiq@example.test',
            'phone' => '01812345678',
            'is_active' => false,
        ]);
    }

    public function test_system_clear_cache_invalidates_storefront_page_cache_and_newsletter_subscribes_and_refund_shows_heading(): void
    {
        $cache = app(StorefrontPageCache::class);
        $before = (int) $cache->store()->get(StorefrontPageCache::VERSION_KEY, 1);

        $admin = User::factory()->create(['role' => 'admin']);
        Artisan::shouldReceive('call')->andReturn(0);

        $this->actingAs($admin)
            ->post('/admin/system-health/clear-cache')
            ->assertRedirect();

        $after = (int) $cache->store()->get(StorefrontPageCache::VERSION_KEY, 1);
        $this->assertGreaterThan($before, $after);

        $this->postJson('/newsletter/subscribe', [
            'email' => 'Buyer@Example.com',
        ])->assertOk()->assertJsonPath('ok', true)->assertJsonPath('email', 'buyer@example.com');

        $this->assertDatabaseHas('newsletter_subscribers', [
            'email' => 'buyer@example.com',
        ]);

        $this->get('/refund-policy')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/Page')
                ->missing('showPageTitle')
            );
    }
}
