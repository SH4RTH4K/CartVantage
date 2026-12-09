<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Setting;
use App\Models\User;
use App\Support\TemplateConfig;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class TemplateTwoUpgradeTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_template_two_typography_defaults_and_footer_sanitization_use_modern_contrast_rules(): void
    {
        $defaults = TemplateConfig::TYPOGRAPHY_DEFAULTS['template-2'];

        $this->assertSame('Outfit, Mulish, ui-sans-serif, system-ui, sans-serif', $defaults['hero']['font']);
        $this->assertSame('#ffffff', $defaults['hero']['color']);
        $this->assertSame('Mulish, ui-sans-serif, system-ui, sans-serif', $defaults['body']['font']);
        $this->assertSame('#0f172a', $defaults['section']['color']);
        $this->assertSame('#475569', $defaults['footer']['color']);

        $sanitized = TemplateConfig::sanitizeFooterConfig([
            'services' => [
                ['title' => '<b>Nationwide</b> Delivery', 'text' => '<script>x()</script>Fast dispatch'],
            ],
            'stats' => [
                ['title' => '<i>100%</i> Authentic', 'text' => '<u>Checked</u> items'],
            ],
            'payment_labels' => [
                'cod' => '<span>Cash</span> on Delivery',
            ],
        ]);

        $decoded = json_decode($sanitized, true);
        $this->assertSame('Nationwide Delivery', $decoded['services'][0]['title']);
        $this->assertSame('x()Fast dispatch', $decoded['services'][0]['text']);
        $this->assertSame('100% Authentic', $decoded['stats'][0]['title']);
        $this->assertSame('Cash on Delivery', $decoded['payment_labels']['cod']);
    }

    public function test_shop_filters_normalize_swapped_bounds_support_free_shipping_and_per_page(): void
    {
        Setting::put('storefront_template', 'template-2');
        $category = Category::create([
            'name' => 'Audio',
            'slug' => 'audio',
            'is_active' => true,
            'show_in_menu' => true,
        ]);

        $freeInRange = Product::create([
            'category_id' => $category->id,
            'name' => 'Free Ship Earbuds',
            'slug' => 'free-ship-earbuds',
            'regular_price' => 2500,
            'is_published' => true,
            'is_free_shipping' => true,
            'stock_quantity' => 5,
        ]);

        $paidShipping = Product::create([
            'category_id' => $category->id,
            'name' => 'Paid Ship Speaker',
            'slug' => 'paid-ship-speaker',
            'regular_price' => 2500,
            'is_published' => true,
            'is_free_shipping' => false,
            'stock_quantity' => 5,
        ]);

        Product::create([
            'category_id' => $category->id,
            'name' => 'Too Expensive Free Ship',
            'slug' => 'expensive-free-ship',
            'regular_price' => 9000,
            'is_published' => true,
            'is_free_shipping' => true,
            'stock_quantity' => 5,
        ]);

        // Swapped min=5000 & max=1000 should normalize cleanly to 1000..5000 + free_shipping=1 + per_page=24
        $response = $this->get('/shop?min=5000&max=1000&free_shipping=1&per_page=24&sort=name');

        $response->assertOk()->assertInertia(fn (Assert $page) => $page
            ->component('Storefront/Shop')
            ->where('freeShipping', true)
            ->where('perPage', 24)
            ->where('sort', 'name')
            ->has('products.data', 1)
            ->where('products.data.0.id', $freeInRange->id)
            ->where('app.settings.search_placeholder', '')
            ->where('app.settings.homepage_category_sections_limit', 0)
        );

        // Invalid per_page falls back to default 12; un-filtered includes paidShipping
        $this->get('/shop?per_page=999')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('perPage', 12)
                ->has('products.data', 3)
            );

        $this->assertNotEquals($freeInRange->id, $paidShipping->id);
    }

    public function test_admin_settings_exposes_can_view_flash_sale_and_saves_category_sections_limit(): void
    {
        $staff = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['settings.view', 'settings.edit', 'banners.view'],
            'is_active' => true,
        ]);

        $this->actingAs($staff)
            ->get('/admin/settings?tab=homepage')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Settings')
                ->where('canEdit', true)
                ->where('canViewOrdering', false)
                ->where('canViewBanners', true)
                ->where('canViewFeatures', false)
                ->where('canViewFlashSale', false)
            );

        $this->actingAs($staff)
            ->put('/admin/settings/homepage', [
                'homepage_category_sections_enabled' => true,
                'homepage_category_sections_limit' => 8,
                'homepage_category_product_order' => 'newest',
                'homepage_flash_sale_enabled' => true,
                'homepage_flash_sale_limit' => 10,
                'homepage_flash_sale_order' => 'manual',
            ])
            ->assertRedirect();

        $this->assertSame('8', Setting::get('homepage_category_sections_limit'));

        // Setting 0 enables unlimited (all active ordered categories up to 50)
        $this->actingAs($staff)
            ->put('/admin/settings/homepage', [
                'homepage_category_sections_enabled' => true,
                'homepage_category_sections_limit' => 0,
                'homepage_category_product_order' => 'newest',
                'homepage_flash_sale_enabled' => true,
                'homepage_flash_sale_limit' => 10,
                'homepage_flash_sale_order' => 'manual',
            ])
            ->assertRedirect();

        $this->assertSame('0', Setting::get('homepage_category_sections_limit'));
    }
}
