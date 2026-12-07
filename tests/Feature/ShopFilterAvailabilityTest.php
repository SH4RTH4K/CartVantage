<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class ShopFilterAvailabilityTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_availability_array_cleanly_separates_in_stock_backorder_and_out_of_stock_without_variant_false_positives(): void
    {
        $katua = Category::create(['name' => 'Katua', 'slug' => 'katua', 'is_active' => true, 'show_in_menu' => true]);

        $physical = Product::create([
            'category_id' => $katua->id,
            'name' => 'Physical Cotton Katua',
            'slug' => 'physical-cotton-katua',
            'brand' => 'Taqi',
            'regular_price' => 600,
            'sale_price' => 540,
            'stock_quantity' => 5,
            'allow_backorder' => false,
            'is_published' => true,
        ]);

        $backorder = Product::create([
            'category_id' => $katua->id,
            'name' => 'Sourced Striped Katua',
            'slug' => 'sourced-striped-katua',
            'brand' => 'Aarong',
            'regular_price' => 700,
            'sale_price' => 630,
            'stock_quantity' => 0,
            'allow_backorder' => true,
            'is_published' => true,
        ]);

        // Stale positive variant stock with zero parent stock and allow_backorder=false MUST remain Out of Stock
        $outOfStockWithStaleVariant = Product::create([
            'category_id' => $katua->id,
            'name' => 'Unavailable Stale Variant Katua',
            'slug' => 'unavailable-stale-variant-katua',
            'brand' => 'Taqi',
            'regular_price' => 500,
            'sale_price' => 0,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 0,
            'allow_backorder' => false,
            'is_published' => true,
        ]);
        ProductVariant::create([
            'product_id' => $outOfStockWithStaleVariant->id,
            'type' => 'Size',
            'value' => 'M',
            'stock' => 4,
        ]);

        // Strictly physical stock
        $this->get('/category/katua?availability[]=in_stock')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('availabilityCounts.in_stock', 1)
                ->where('availabilityCounts.backorder', 1)
                ->where('availabilityCounts.out_of_stock', 1)
                ->where('availabilityCounts.on_sale', 2)
                ->where('scopePriceRange.min', 500)
                ->where('scopePriceRange.max', 630)
                ->has('products.data', 1)
                ->where('products.data.0.id', $physical->id)
            );

        // Strictly zero-stock Available to order
        $this->get('/category/katua?availability[]=backorder')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 1)
                ->where('products.data.0.id', $backorder->id)
            );

        // Strictly Out of Stock includes stale positive variant row when parent stock <= 0 & backorder disabled
        $this->get('/category/katua?availability[]=out_of_stock')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 1)
                ->where('products.data.0.id', $outOfStockWithStaleVariant->id)
            );

        // Multi-checkbox union: in_stock OR backorder
        $this->get('/category/katua?availability[]=in_stock&availability[]=backorder')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 2)
            );
    }

    public function test_flash_plus_on_sale_free_shipping_threshold_multi_brand_and_swapped_price_props(): void
    {
        Setting::put('free_shipping_min_amount', '1000');
        Setting::put('homepage_flash_sale_enabled', '1');
        Setting::put('flash_sale_ends_at', now()->addDays(2)->format('Y-m-d H:i:s'));

        $cat = Category::create(['name' => 'Gadgets', 'slug' => 'gadgets', 'is_active' => true]);

        $flashDiscounted = Product::create([
            'category_id' => $cat->id,
            'name' => 'Flash Discounted Watch',
            'slug' => 'flash-discounted-watch',
            'brand' => 'Sony',
            'regular_price' => 1500,
            'sale_price' => 1100,
            'stock_quantity' => 3,
            'is_flash_sale' => true,
            'is_free_shipping' => false,
            'rating' => 4.8,
            'is_published' => true,
        ]);

        Product::create([
            'category_id' => $cat->id,
            'name' => 'Regular Cheap Cable',
            'slug' => 'regular-cheap-cable',
            'brand' => 'Anker',
            'regular_price' => 300,
            'sale_price' => null,
            'stock_quantity' => 5,
            'is_flash_sale' => false,
            'is_free_shipping' => false,
            'rating' => 3.2,
            'is_published' => true,
        ]);

        // flash=1 & on_sale=1 applies orthogonally, free_shipping=1 includes >= 1000 threshold, brands[] supports multi-select, swapped min/max echoes normalized props
        $this->get('/category/gadgets?flash=1&on_sale=1&free_shipping=1&brands[]=Sony&brands[]=JBL&min=2000&max=500')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('appliedMin', '500')
                ->where('appliedMax', '2000')
                ->where('selectedBrands', ['Sony', 'JBL'])
                ->has('products.data', 1)
                ->where('products.data.0.id', $flashDiscounted->id)
                ->where('ratingCounts.5', 1)
            );
    }

    public function test_admin_shop_hide_out_of_stock_setting_hides_zero_stock_unless_explicitly_filtered(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $cat = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);

        $inStock = Product::create([
            'category_id' => $cat->id,
            'name' => 'In Stock Shirt',
            'slug' => 'in-stock-shirt',
            'regular_price' => 800,
            'stock_quantity' => 4,
            'is_published' => true,
        ]);
        $outStock = Product::create([
            'category_id' => $cat->id,
            'name' => 'Sold Out Shirt',
            'slug' => 'sold-out-shirt',
            'regular_price' => 800,
            'stock_quantity' => 0,
            'allow_backorder' => false,
            'is_published' => true,
        ]);

        $this->actingAs($admin)
            ->post('/admin/settings/theme', [
                'storefront_template' => 'template-2',
                'theme_typography_template_1' => '{}',
                'theme_typography_template_2' => '{}',
                'shop_hide_out_of_stock' => true,
                'shop_show_availability_counts' => true,
            ])
            ->assertRedirect();

        $this->assertSame('1', Setting::get('shop_hide_out_of_stock'));

        // Hidden on default /shop browse when enabled
        $this->get('/shop')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('app.settings.shop_hide_out_of_stock', true)
                ->where('app.settings.shop_show_availability_counts', true)
                ->has('products.data', 1)
                ->where('products.data.0.id', $inStock->id)
            );

        // Explicitly selecting Out of Stock still finds it cleanly
        $this->get('/shop?availability[]=out_of_stock')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 1)
                ->where('products.data.0.id', $outStock->id)
            );
    }

    public function test_shop_deduplicates_variant_facets_case_insensitively_and_supports_discount_min_and_most_reviewed_sort(): void
    {
        $cat = Category::create(['name' => 'Katua', 'slug' => 'katua', 'is_active' => true]);

        $blackLower = Product::create([
            'category_id' => $cat->id,
            'name' => 'Katua Charcoal',
            'slug' => 'katua-charcoal',
            'regular_price' => 1000,
            'sale_price' => 600, // 40% discount
            'stock_quantity' => 5,
            'is_published' => true,
        ]);
        \App\Models\ProductVariant::create([
            'product_id' => $blackLower->id,
            'type' => 'color',
            'value' => 'black',
            'stock' => 5,
        ]);

        $blackUpper = Product::create([
            'category_id' => $cat->id,
            'name' => 'Katua Jet',
            'slug' => 'katua-jet',
            'regular_price' => 1000,
            'sale_price' => 800, // 20% discount
            'stock_quantity' => 5,
            'is_published' => true,
        ]);
        \App\Models\ProductVariant::create([
            'product_id' => $blackUpper->id,
            'type' => 'Color',
            'value' => 'Black',
            'stock' => 5,
        ]);
        $blackUpper->reviews()->create(['author_name' => 'Ayesha', 'rating' => 5, 'body' => 'Clean fit', 'status' => 'approved']);
        $blackUpper->reviews()->create(['author_name' => 'Tariq', 'rating' => 5, 'body' => 'Very comfortable', 'status' => 'approved']);

        // Default category load merges "color/black" and "Color/Black" into 1 facet option of count 2, and most_reviewed puts Katua Jet first
        $this->get('/category/katua?sort=most_reviewed')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('variantFilters', 1)
                ->where('variantFilters.0.type', 'Color')
                ->has('variantFilters.0.options', 1)
                ->where('variantFilters.0.options.0.products_count', 2)
                ->where('products.data.0.id', $blackUpper->id)
            );

        // Case-insensitive variant filter + discount_min=30 keeps only Katua Charcoal (40% off)
        $this->get('/category/katua?variants[Color][0]=BLACK&discount_min=30')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('products.data', 1)
                ->where('products.data.0.id', $blackLower->id)
            );
    }

    public function test_cart_service_exposes_320_image_url_and_inertia_defaults_choose_options_and_consent_flag(): void
    {
        $cat = Category::create(['name' => 'Audio', 'slug' => 'audio', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $cat->id,
            'name' => 'Compact Speaker',
            'slug' => 'compact-speaker',
            'regular_price' => 1200,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);
        $image = \App\Models\ProductImage::create([
            'product_id' => $product->id,
            'path' => 'products/speaker.jpg',
            'is_primary' => true,
        ]);

        /** @var \App\Services\CartService $cart */
        $cart = app(\App\Services\CartService::class);
        $cart->add($product->id, 1);
        $items = $cart->items();

        $this->assertCount(1, $items);
        $this->assertSame($image->id, $items[0]->image_id);
        $this->assertStringContainsString('/media/product/' . $image->id . '/320', (string) $items[0]->image_url);

        Setting::putMany([
            'product_card_options_text' => '',
            'tracking_meta_pixel_id' => '1234567890',
            'tracking_meta_pixel_consent_required' => '1',
        ]);

        $this->get('/shop')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('app.settings.product_card_options_text', 'Choose Options')
                ->where('app.settings.meta_pixel_consent_active', true)
            );
    }
}
