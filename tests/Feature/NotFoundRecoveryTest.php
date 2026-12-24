<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Setting;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class NotFoundRecoveryTest extends TestCase
{
    use RefreshDatabase;

    public function test_deleted_or_missing_product_url_renders_404_recovery_page_with_security_and_robots_headers(): void
    {
        $category = Category::create([
            'name' => 'Kids Zone',
            'slug' => 'kids-zone',
            'is_active' => true,
            'show_in_menu' => true,
            'menu_order' => 1,
        ]);

        $matchingProduct = Product::create([
            'category_id' => $category->id,
            'name' => 'Kids Soft Cotton T Shirt Blue',
            'slug' => 'kids-soft-cotton-t-shirt-blue',
            'sku' => 'KID-001',
            'regular_price' => 450,
            'sale_price' => 390,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        $unpublishedProduct = Product::create([
            'category_id' => $category->id,
            'name' => 'Kids Cotton T Shirt Draft',
            'slug' => 'kids-cotton-t-shirt-draft',
            'sku' => 'KID-999',
            'regular_price' => 400,
            'stock_quantity' => 10,
            'is_published' => false,
        ]);

        $response = $this->get('/product/kids-cotton-t-shirt-5-000862');

        $response->assertNotFound();
        $response->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $response->assertHeader('X-Frame-Options', 'SAMEORIGIN');
        $response->assertHeader('X-Content-Type-Options', 'nosniff');
        $this->assertStringContainsString('X-Inertia', (string) $response->headers->get('Vary'));
        $this->assertStringContainsString('no-store', (string) $response->headers->get('Cache-Control'));
        $response->assertSee('name="robots" content="noindex, nofollow"', false);

        $response->assertInertia(fn (Assert $page) => $page
            ->component('Storefront/NotFound')
            ->where('contextType', 'product')
            ->where('requestedPath', '/product/kids-cotton-t-shirt-5-000862')
            ->where('suggestedQuery', 'kids cotton t shirt')
            ->where('autoRedirectEnabled', true)
            ->where('redirectSeconds', 6)
            ->where('homeUrl', '/')
            ->where('shopUrl', '/shop')
            ->has('suggestedCategories', 1)
            ->where('suggestedCategories.0.slug', 'kids-zone')
            ->has('suggestedProducts', 1)
            ->where('suggestedProducts.0.id', $matchingProduct->id)
        );

        $content = $response->getContent() ?: '';
        $this->assertStringNotContainsString($unpublishedProduct->slug, $content);
    }

    public function test_inertia_spa_navigation_to_broken_product_returns_inertia_404_instead_of_error_modal_html(): void
    {
        $response = $this->get('/product/broken-spa-product-000777', [
            'X-Inertia' => 'true',
        ]);

        $response->assertNotFound();
        $response->assertHeader('X-Inertia', 'true');
        $response->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $response->assertJsonPath('component', 'Storefront/NotFound');
        $response->assertJsonPath('props.contextType', 'product');
        $response->assertJsonPath('props.suggestedQuery', 'broken spa product');
    }

    public function test_deleted_category_and_arbitrary_fallback_url_render_context_aware_404_recovery(): void
    {
        $categoryResponse = $this->get('/category/deleted-winter-collection');
        $categoryResponse->assertNotFound();
        $categoryResponse->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $categoryResponse->assertInertia(fn (Assert $page) => $page
            ->component('Storefront/NotFound')
            ->where('contextType', 'category')
            ->where('suggestedQuery', 'deleted winter collection')
        );

        $fallbackResponse = $this->get('/non-existent-campaign-offer');
        $fallbackResponse->assertNotFound();
        $fallbackResponse->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $fallbackResponse->assertInertia(fn (Assert $page) => $page
            ->component('Storefront/NotFound')
            ->where('contextType', 'page')
            ->where('requestedPath', '/non-existent-campaign-offer')
        );
    }

    public function test_admin_settings_control_not_found_auto_redirect_behavior_and_excluded_routes_stay_non_inertia(): void
    {
        Setting::put('not_found_auto_redirect_enabled', '0');
        Setting::put('not_found_redirect_seconds', '15');

        $response = $this->get('/product/missing-disabled-redirect-000111');
        $response->assertNotFound();
        $response->assertInertia(fn (Assert $page) => $page
            ->component('Storefront/NotFound')
            ->where('autoRedirectEnabled', false)
            ->where('redirectSeconds', 15)
        );

        // API, media, and static asset extensions must NOT render Storefront/NotFound HTML
        $apiResponse = $this->getJson('/api/missing-endpoint');
        $apiResponse->assertNotFound();
        $this->assertStringNotContainsString('Storefront/NotFound', (string) $apiResponse->getContent());

        $assetResponse = $this->get('/images/missing-banner.webp');
        $assetResponse->assertNotFound();
        $this->assertStringNotContainsString('Storefront/NotFound', (string) $assetResponse->getContent());
    }

    public function test_production_404_responses_preserve_strict_csp_nonce_and_hsts_headers(): void
    {
        config(['app.env' => 'production']);
        $this->app['env'] = 'production';

        $response = $this->get('/product/production-csp-check-000999');

        $response->assertNotFound();
        $response->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $this->assertStringContainsString("script-src 'self' 'nonce-", (string) $response->headers->get('Content-Security-Policy'));
        $this->assertStringContainsString('max-age=31536000', (string) $response->headers->get('Strict-Transport-Security'));
    }
}
