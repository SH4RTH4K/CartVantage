<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Models\User;
use App\Services\StorefrontPageCache;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class ProductCtaTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    #[Test]
    public function rbac_enforces_product_cta_view_vs_edit_and_exposes_cod_payment_state(): void
    {
        Setting::put('pay_cod_enabled', '0');

        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['product_cta.view']]);
        $this->actingAs($viewer)->get('/admin/product-button')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canEdit', false)
                ->where('canViewSettings', false)
                ->where('codPaymentEnabled', false));

        $this->actingAs($viewer)->put('/admin/product-button', $this->validPayload())->assertForbidden();

        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['product_cta.view', 'product_cta.edit', 'settings.view']]);
        $this->actingAs($editor)->get('/admin/product-button')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canEdit', true)
                ->where('canViewSettings', true)
                ->where('codPaymentEnabled', false));
    }

    #[Test]
    public function validation_rejects_invalid_hex_and_phone_and_persists_booleans_and_cache_invalidation(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $badHex = $this->validPayload(['product_page_cod_bg_color' => 'red']);
        $this->actingAs($admin)->put('/admin/product-button', $badHex)->assertSessionHasErrors('product_page_cod_bg_color');

        $badPhone = $this->validPayload(['product_page_whatsapp_number' => 'alert(1)']);
        $this->actingAs($admin)->put('/admin/product-button', $badPhone)->assertSessionHasErrors('product_page_whatsapp_number');

        $cache = app(StorefrontPageCache::class);
        $v0 = $cache->version();

        $payload = $this->validPayload([
            'product_page_cod_enabled' => false,
            'product_card_buy_text' => 'Buy Instantly',
            'product_cta_action' => 'cart',
        ]);

        $this->actingAs($admin)->put('/admin/product-button', $payload)->assertSessionHasNoErrors();

        $this->assertGreaterThan($v0, $cache->version());
        $this->assertSame('0', Setting::get('product_page_cod_enabled'));
        $this->assertSame('Buy Instantly', Setting::get('product_card_buy_text'));
        $this->assertSame('Buy Instantly', Setting::get('product_card_options_text'));
        $this->assertSame('cart', Setting::get('product_cta_action'));

        $this->actingAs($admin)->get('/admin/product-button')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('settings.product_page_cod_enabled', false)
                ->where('settings.product_cta_action', 'cart'));
    }

    #[Test]
    public function admin_updates_three_button_card_controls_and_rejects_invalid_values(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin)->put('/admin/product-button', $this->validPayload([
            'product_card_order_now_mode' => 'invalid_mode',
        ]))->assertSessionHasErrors('product_card_order_now_mode');

        $this->actingAs($admin)->put('/admin/product-button', $this->validPayload([
            'product_card_add_cart_behavior' => 'invalid_behavior',
        ]))->assertSessionHasErrors('product_card_add_cart_behavior');

        $this->actingAs($admin)->put('/admin/product-button', $this->validPayload([
            'product_card_show_add_to_cart' => true,
            'product_card_add_cart_text' => 'Bag It',
            'product_card_add_cart_bg_color' => '#111827',
            'product_card_add_cart_text_color' => '#ffffff',
            'product_card_add_cart_behavior' => 'open_drawer',
            'product_card_show_order_now' => true,
            'product_card_order_now_mode' => 'checkout',
            'product_card_show_details' => false,
            'product_card_details_text' => 'View Specs',
            'product_card_details_bg_color' => '#f1f5f9',
            'product_card_details_text_color' => '#0f172a',
        ]))->assertSessionHasNoErrors();

        auth()->logout();
        $this->get('/')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('app.settings.product_card_add_cart_text', 'Bag It')
                ->where('app.settings.product_card_add_cart_behavior', 'open_drawer')
                ->where('app.settings.product_card_order_now_mode', 'checkout')
                ->where('app.settings.product_card_show_details', false)
                ->where('app.settings.product_card_details_text', 'View Specs'));
    }

    #[Test]
    public function storefront_shared_settings_prioritize_dedicated_whatsapp_number_over_global(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        Setting::put('whatsapp_number', '+8801700000001');

        $this->actingAs($admin)->put('/admin/product-button', $this->validPayload([
            'product_page_whatsapp_number' => '+8801800000002',
        ]))->assertSessionHasNoErrors();

        auth()->logout();
        $this->get('/')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('app.settings.product_page_whatsapp_number', '+8801800000002'));

        // Falls back to global whatsapp_number when dedicated field is blank
        $this->actingAs($admin)->put('/admin/product-button', $this->validPayload([
            'product_page_whatsapp_number' => '',
        ]))->assertSessionHasNoErrors();

        auth()->logout();
        $this->get('/')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('app.settings.product_page_whatsapp_number', '+8801700000001'));
    }

    private function validPayload(array $overrides = []): array
    {
        return array_merge([
            'product_page_cod_enabled'         => true,
            'product_page_cod_text'            => 'Order COD',
            'product_page_cod_bg_color'        => '#16a34a',
            'product_page_cod_text_color'      => '#ffffff',
            'product_page_whatsapp_enabled'    => true,
            'product_page_whatsapp_text'       => 'WhatsApp Order',
            'product_page_whatsapp_number'     => '+8801923443872',
            'product_page_whatsapp_bg_color'   => '#25D366',
            'product_page_whatsapp_text_color' => '#ffffff',
            'product_page_call_enabled'        => true,
            'product_page_call_text'           => 'Call For Order',
            'product_page_call_number'         => '01923443872',
            'product_page_call_bg_color'       => '#294294',
            'product_page_call_text_color'     => '#ffffff',
            'product_page_add_cart_text'       => 'ADD TO CART',
            'product_page_add_cart_bg_color'   => '#f15a24',
            'product_page_add_cart_text_color' => '#ffffff',
            'product_page_buy_text'            => 'ORDER NOW',
            'product_page_buy_bg_color'        => '#0b1c21',
            'product_page_buy_text_color'      => '#ffffff',
            'product_card_bg_color'            => '#FFFFFF',
            'product_card_text_color'          => '#111827',
            'product_card_btn_bg_color'        => '#f15a24',
            'product_card_btn_text_color'      => '#ffffff',
            'product_card_buy_text'            => 'Order Now',
            'product_card_options_text'        => 'Order Now',
            'product_cta_action'               => 'checkout',
        ], $overrides);
    }
}
