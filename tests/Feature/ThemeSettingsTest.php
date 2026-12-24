<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Setting;
use App\Models\User;
use App\Services\StorefrontPageCache;
use App\Support\TemplateConfig;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ThemeSettingsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_admin_settings_masks_credentials_and_passes_rbac_and_template_props(): void
    {
        Setting::putMany([
            'storefront_template' => 'template-2',
            'mail_password' => 'smtp-secret-999',
            'steadfast_api_key' => 'sf-key-999',
            'steadfast_secret_key' => 'sf-secret-999',
            'pathao_client_id' => 'pathao-id-999',
            'pathao_client_secret' => 'pathao-secret-999',
            'pathao_username' => 'pathao@merchant.test',
            'pathao_password' => 'pathao-pass-999',
            'redx_api_token' => 'redx-token-999',
            'fog_bdcourier_api_key' => 'bdcourier-secret-999',
        ]);

        $admin = User::factory()->create(['role' => 'admin']);

        $response = $this->actingAs($admin)
            ->get('/admin/settings?tab=template')
            ->assertOk();

        $body = $response->getContent();
        foreach ([
            'smtp-secret-999',
            'sf-key-999',
            'sf-secret-999',
            'pathao-id-999',
            'pathao-secret-999',
            'pathao@merchant.test',
            'pathao-pass-999',
            'redx-token-999',
            'bdcourier-secret-999',
        ] as $secretValue) {
            $this->assertStringNotContainsString($secretValue, $body);
        }

        $response->assertInertia(fn (Assert $page) => $page
            ->component('Admin/Settings')
            ->where('initialTab', 'theme')
            ->where('canEdit', true)
            ->where('canEditFraudGuard', true)
            ->where('canExecuteMail', true)
            ->where('canViewFeatures', true)
            ->where('canViewBanners', true)
            ->where('canViewSeoCompletion', true)
            ->where('settings.mail_password_saved', true)
            ->where('settings.steadfast_api_key_saved', true)
            ->where('settings.steadfast_secret_key_saved', true)
            ->where('settings.pathao_client_id_saved', true)
            ->where('settings.pathao_client_secret_saved', true)
            ->where('settings.pathao_username_saved', true)
            ->where('settings.pathao_password_saved', true)
            ->where('settings.redx_api_token_saved', true)
            ->where('settings.fog_bdcourier_api_key_saved', true)
            ->has('templateCoverage', count(TemplateConfig::coverageMatrix()))
        );
    }

    public function test_theme_section_validates_sanitizes_footer_links_normalizes_typography_and_invalidates_cache(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $cache = app(StorefrontPageCache::class);
        $beforeVersion = $cache->store()->get(StorefrontPageCache::VERSION_KEY, 1);

        $baseTypography = json_encode(TemplateConfig::TYPOGRAPHY_DEFAULTS['template-1']);
        $baseTypographyT2 = json_encode(TemplateConfig::TYPOGRAPHY_DEFAULTS['template-2']);

        // 1. Unsafe javascript: URL in footer config must be rejected with validation error
        $this->actingAs($admin)
            ->put('/admin/settings/theme', [
                'storefront_template' => 'template-2',
                'theme_typography_template_1' => $baseTypography,
                'theme_typography_template_2' => $baseTypographyT2,
                'template_2_footer_config' => json_encode([
                    'shop' => [
                        'title' => 'Shop',
                        'links' => [
                            ['label' => 'XSS', 'url' => 'javascript:alert(1)'],
                        ],
                    ],
                ]),
            ])
            ->assertSessionHasErrors('template_2_footer_config');

        // 2. Valid submission sanitizes links, normalizes typography, and invalidates storefront cache once
        $this->actingAs($admin)
            ->put('/admin/settings/theme', [
                'storefront_template' => 'template-1',
                'template_1_navbar_menu' => 'categories',
                'template_1_site_name_style' => 'focus',
                'template_1_show_search' => '1',
                'template_1_category_per_row' => 4,
                'template_1_product_per_row' => 5,
                'template_1_products_per_page' => 24,
                'template_1_hero_text_position' => 'center',
                'template_1_hero_overlay_color' => '#112233',
                'template_1_hero_overlay_opacity' => 15,
                'template_1_hero_text_background_color' => '#ffffff',
                'template_1_hero_text_background_opacity' => 40,
                'template_1_overview_all_count' => 16,
                'template_1_overview_featured_count' => 8,
                'template_1_overview_new_count' => 8,
                'template_1_overview_best_count' => 8,
                'homepage_product_overview_order' => 'shuffle',
                'template_2_footer_config' => json_encode([
                    'shop' => [
                        'title' => 'Shop Picks',
                        'links' => [
                            ['label' => 'Catalog', 'url' => '/shop'],
                            ['label' => 'External', 'url' => 'https://example.com/deals'],
                        ],
                    ],
                ]),
                'theme_typography_template_1' => json_encode([
                    'hero' => ['font' => 'CozaPlayfair, Georgia, serif', 'size' => '48px', 'weight' => '800', 'style' => 'italic', 'transform' => 'uppercase', 'color' => '#101010'],
                    'body' => ['font' => 'EvilUnlistedFont', 'size' => '14px', 'weight' => '400', 'style' => 'normal', 'transform' => 'none', 'color' => '#666666'],
                ]),
                'theme_typography_template_2' => $baseTypographyT2,
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        Setting::forgetCache();

        $this->assertSame('template-1', Setting::get('storefront_template'));
        $this->assertSame('categories', Setting::get('template_1_navbar_menu'));
        $this->assertSame('focus', Setting::get('template_1_site_name_style'));
        $this->assertSame('24', Setting::get('template_1_products_per_page'));
        $this->assertSame('shuffle', Setting::get('homepage_product_overview_order'));

        $savedTypography = json_decode((string) Setting::get('theme_typography_template_1'), true);
        $this->assertSame('CozaPlayfair, Georgia, serif', $savedTypography['hero']['font']);
        $this->assertSame('48px', $savedTypography['hero']['size']);
        $this->assertSame('CozaPoppins, Arial, sans-serif', $savedTypography['body']['font']);

        $afterVersion = $cache->store()->get(StorefrontPageCache::VERSION_KEY, 1);
        $this->assertGreaterThan((int) $beforeVersion, (int) $afterVersion);
    }

    public function test_courier_and_fog_preserve_saved_secrets_when_submitted_blank_and_enforce_rbac(): void
    {
        Setting::putMany([
            'courier_default' => 'steadfast',
            'steadfast_api_key' => 'keep-sf-api',
            'steadfast_secret_key' => 'keep-sf-secret',
            'fog_bdcourier_api_key' => 'keep-fog-key',
        ]);

        // View-only staff cannot mutate theme or courier settings
        $viewOnly = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['settings.view'],
        ]);

        $this->actingAs($viewOnly)
            ->get('/admin/settings?tab=theme')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canEdit', false)
                ->where('canEditFraudGuard', false)
                ->where('canViewFeatures', false)
                ->where('canViewBanners', false)
            );

        $this->actingAs($viewOnly)
            ->put('/admin/settings/theme', ['storefront_template' => 'template-1'])
            ->assertForbidden();

        // Full admin submits courier with blank secrets -> existing secrets stay intact
        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->put('/admin/settings/courier', [
                'courier_default' => 'pathao',
                'steadfast_api_key' => '',
                'steadfast_secret_key' => '',
                'pathao_client_id' => '',
                'pathao_client_secret' => '',
                'pathao_username' => '',
                'pathao_password' => '',
                'pathao_store_id' => '9988',
                'redx_api_token' => '',
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        Setting::forgetCache();
        $this->assertSame('pathao', Setting::get('courier_default'));
        $this->assertSame('9988', Setting::get('pathao_store_id'));
        $this->assertSame('keep-sf-api', Setting::get('steadfast_api_key'));
        $this->assertSame('keep-sf-secret', Setting::get('steadfast_secret_key'));
    }

    public function test_admin_preview_template_overrides_storefront_for_admin_only_and_legacy_home_redirects(): void
    {
        Setting::putMany([
            'storefront_template' => 'template-2',
            'seo_keyword_consistency_enabled' => '0',
        ]);

        $category = Category::create([
            'name' => 'Apparel',
            'slug' => 'apparel',
            'is_active' => true,
            'show_in_menu' => true,
        ]);

        Product::create([
            'category_id' => $category->id,
            'name' => 'Test Tee',
            'slug' => 'test-tee',
            'regular_price' => 500,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        // Legacy /home-02 and /home-03 301 redirect cleanly to /
        $this->get('/home-02')->assertStatus(301)->assertRedirect('/');
        $this->get('/home-03')->assertStatus(301)->assertRedirect('/');

        // Guest ?preview_template=template-1 is ignored and still renders saved template-2
        $this->get('/?preview_template=template-1')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/Home')
                ->where('app.settings.storefront_template', 'template-2')
                ->where('app.settings.template_preview', null)
            );

        // Authenticated admin sees preview override cleanly without mutating stored setting
        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->get('/?preview_template=template-1')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/Home')
                ->where('app.settings.storefront_template', 'template-1')
                ->where('app.settings.template_preview', 'template-1')
            );

        $this->assertSame('template-2', Setting::get('storefront_template'));

        // On Template-2 storefront, template_1_inner_page_banner stays null (lazy skip)
        $this->get('/')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('app.settings.template_1_inner_page_banner', null)
                ->where('app.settings.product_page_hover_zoom_enabled', true)
                ->where('app.settings.product_page_lightbox_enabled', true)
                ->where('app.settings.product_page_zoom_scale', '2.5')
                ->where('app.settings.product_page_video_position', 'after_primary')
                ->where('app.settings.product_page_video_autoplay', true)
                ->where('app.settings.product_page_video_badge_enabled', true)
                ->where('app.settings.shop_page_auto_load_enabled', true)
                ->where('app.settings.not_found_auto_redirect_enabled', true)
                ->where('app.settings.not_found_redirect_seconds', 6)
            );

        // Theme settings persist PDP zoom, video & 404 smart redirect controls
        $this->actingAs($admin)
            ->put('/admin/settings/theme', [
                'storefront_template' => 'template-2',
                'product_page_hover_zoom_enabled' => false,
                'product_page_lightbox_enabled' => true,
                'product_page_zoom_scale' => '3',
                'product_page_video_position' => 'end',
                'product_page_video_autoplay' => false,
                'product_page_video_badge_enabled' => false,
                'shop_page_auto_load_enabled' => false,
                'not_found_auto_redirect_enabled' => false,
                'not_found_redirect_seconds' => 12,
                'theme_typography_template_1' => json_encode(TemplateConfig::TYPOGRAPHY_DEFAULTS['template-1']),
                'theme_typography_template_2' => json_encode(TemplateConfig::TYPOGRAPHY_DEFAULTS['template-2']),
            ])
            ->assertRedirect();

        $this->actingAs($admin)
            ->get('/admin/settings?tab=template')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canViewProductCta', true)
                ->where('app.settings.product_page_hover_zoom_enabled', false)
                ->where('app.settings.product_page_lightbox_enabled', true)
                ->where('app.settings.product_page_zoom_scale', '3')
                ->where('app.settings.product_page_video_position', 'end')
                ->where('app.settings.product_page_video_autoplay', false)
                ->where('app.settings.product_page_video_badge_enabled', false)
                ->where('app.settings.shop_page_auto_load_enabled', false)
                ->where('app.settings.not_found_auto_redirect_enabled', false)
                ->where('app.settings.not_found_redirect_seconds', 12)
            );
    }
}
