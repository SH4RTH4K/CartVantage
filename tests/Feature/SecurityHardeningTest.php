<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Order;
use App\Models\Product;
use App\Models\Setting;
use App\Models\User;
use App\Support\HtmlSanitizer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class SecurityHardeningTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_customer_cannot_view_another_customers_orders_by_changing_profile_phone(): void
    {
        $victimPhone = '01712345678';
        $victimOrder = Order::create([
            'order_number' => 'ORD-261130-VCTM',
            'customer_name' => 'Victim Customer',
            'customer_phone' => $victimPhone,
            'shipping_address' => 'Road 1, Dhaka',
            'city' => 'Dhaka',
            'shipping_zone' => 'inside_dhaka',
            'subtotal' => 1000,
            'discount_amount' => 0,
            'shipping_charge' => 60,
            'tax' => 0,
            'total' => 1060,
            'payment_method' => 'cod',
            'payment_status' => 'pending',
            'status' => 'pending',
        ]);

        $attacker = User::factory()->create(['phone' => null]);
        $this->actingAs($attacker);

        $this->put('/account/profile', [
            'name' => $attacker->name,
            'phone' => $victimPhone,
        ])->assertRedirect();

        $this->assertSame($victimPhone, $attacker->fresh()->phone);

        $this->get('/account')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('orders', 0));

        $this->get('/account/orders/'.$victimOrder->order_number)
            ->assertForbidden();
    }

    public function test_guest_page_cache_hydrates_fresh_csp_nonce_on_cache_hit(): void
    {
        $this->app->detectEnvironment(fn () => 'production');
        config([
            'app.env' => 'production',
            'security.csp_report_only' => false,
            'storefront.page_cache.enabled' => true,
        ]);
        Setting::put('seo_keyword_consistency_enabled', '0');

        $first = $this->withHeader('X-Forwarded-Proto', 'https')->get('/about')->assertOk();
        $second = $this->withHeader('X-Forwarded-Proto', 'https')->get('/about')->assertOk();

        $first->assertHeader('X-Page-Cache', 'MISS');
        $second->assertHeader('X-Page-Cache', 'HIT');

        preg_match("/'nonce-([^']+)'/", (string) $first->headers->get('Content-Security-Policy'), $firstMatch);
        preg_match("/'nonce-([^']+)'/", (string) $second->headers->get('Content-Security-Policy'), $secondMatch);

        $firstNonce = $firstMatch[1] ?? '';
        $secondNonce = $secondMatch[1] ?? '';

        $this->assertNotSame('', $firstNonce);
        $this->assertNotSame('', $secondNonce);
        $this->assertNotSame($firstNonce, $secondNonce);

        $secondBody = $second->getContent();
        $this->assertStringNotContainsString('__STOREFRONT_CSP_NONCE__', $secondBody);
        $this->assertStringNotContainsString('nonce="'.$firstNonce.'"', $secondBody);
        $this->assertStringContainsString('nonce="'.$secondNonce.'"', $secondBody);

        preg_match_all('/<(?:script|style)\b[^>]*>/i', $secondBody, $tags);
        foreach ($tags[0] as $tag) {
            if (preg_match('/\bnonce="([^"]+)"/i', $tag, $tagNonce)) {
                $this->assertSame($secondNonce, $tagNonce[1]);
            }
        }
    }

    public function test_html_sanitizer_strips_xss_vectors_on_storefront_content(): void
    {
        $dirty = '<p style="text-align: center">Safe</p>'
            .'<span style="background: url(javascript:alert(1))">Styled</span>'
            .'<script>alert(1)</script>'
            .'<img src="https://example.com/ok.jpg" onerror="alert(2)">'
            .'<a href="javascript:alert(3)" target="_blank">Bad</a>'
            .'<a href="https://example.com" target="_blank">Good</a>';

        $clean = HtmlSanitizer::sanitize($dirty);

        $this->assertStringNotContainsString('<script', (string) $clean);
        $this->assertStringNotContainsString('onerror', (string) $clean);
        $this->assertStringNotContainsString('javascript:', (string) $clean);
        $this->assertStringNotContainsString('url(', (string) $clean);
        $this->assertStringContainsString('text-align: center', (string) $clean);
        $this->assertStringContainsString('rel="noopener noreferrer"', (string) $clean);

        $category = Category::create(['name' => 'Gadgets', 'slug' => 'gadgets', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Sanitized Product',
            'slug' => 'sanitized-product',
            'sku' => 'SAN-1',
            'regular_price' => 500,
            'stock_quantity' => 5,
            'is_published' => true,
            'short_description' => '<p>Intro</p><script>alert(1)</script>',
            'description' => '<p>Body</p><img src="x" onerror="alert(1)">',
        ]);

        $this->get(route('product.show', $product))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('product.short_description', '<p>Intro</p>')
                ->where('product.description', fn (string $desc) => ! str_contains($desc, 'onerror') && str_contains($desc, '<p>Body</p>')));
    }

    public function test_user_role_and_permissions_cannot_be_mass_assigned(): void
    {
        $user = User::create([
            'name' => 'Test User',
            'email' => 'massassign@example.test',
            'password' => 'password123',
            'role' => 'admin',
            'permissions' => ['admins.delete'],
        ]);

        $this->assertNotSame('admin', $user->fresh()->role);
        $this->assertNull($user->fresh()->permissions);

        $user->update([
            'role' => 'admin',
            'permissions' => ['admins.delete'],
        ]);

        $this->assertNotSame('admin', $user->fresh()->role);
        $this->assertNull($user->fresh()->permissions);
    }

    public function test_forgot_password_response_is_identical_for_existing_and_unknown_emails(): void
    {
        $existing = User::factory()->create(['email' => 'known@example.test']);

        $knownResponse = $this->post('/forgot-password', ['email' => $existing->email]);
        $knownResponse->assertRedirect(route('verify'));
        $knownStatus = session('status');

        $unknownResponse = $this->post('/forgot-password', ['email' => 'missing@example.test']);
        $unknownResponse->assertRedirect(route('verify'));
        $unknownResponse->assertSessionDoesntHaveErrors();
        $this->assertSame($knownStatus, session('status'));
    }
}
