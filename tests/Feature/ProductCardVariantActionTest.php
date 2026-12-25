<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class ProductCardVariantActionTest extends TestCase
{
    use RefreshDatabase;

    private function createVariableProduct(): Product
    {
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Luxury Panjabi',
            'slug' => 'luxury-panjabi',
            'sku' => 'PJ-100',
            'regular_price' => 1500,
            'sale_price' => 1200,
            'stock_quantity' => 12,
            'is_published' => true,
        ]);

        ProductImage::create([
            'product_id' => $product->id,
            'path' => 'uploads/products/panjabi-main.webp',
            'is_primary' => true,
            'position' => 1,
        ]);

        ProductVariant::create([
            'product_id' => $product->id,
            'type' => 'Color',
            'value' => 'Black',
            'color_code' => '#111827',
            'image_path' => 'uploads/products/panjabi-black.webp',
            'price_delta' => 0,
            'stock' => 6,
            'position' => 0,
        ]);
        ProductVariant::create([
            'product_id' => $product->id,
            'type' => 'Color',
            'value' => 'White',
            'color_code' => '#f8fafc',
            'price_delta' => 50,
            'stock' => 0,
            'position' => 1,
        ]);
        ProductVariant::create([
            'product_id' => $product->id,
            'type' => 'Size',
            'value' => 'M',
            'price_delta' => 0,
            'stock' => 4,
            'position' => 2,
        ]);
        ProductVariant::create([
            'product_id' => $product->id,
            'type' => 'Size',
            'value' => 'L',
            'price_delta' => 100,
            'stock' => 3,
            'position' => 3,
        ]);

        return $product;
    }

    #[Test]
    public function public_product_variants_endpoint_returns_grouped_variants_and_blocks_drafts(): void
    {
        $product = $this->createVariableProduct();

        $this->getJson("/product/{$product->url_key}/variants")
            ->assertOk()
            ->assertHeader('Cache-Control', 'max-age=120, public')
            ->assertJsonPath('id', $product->id)
            ->assertJsonPath('tracks_variant_stock', true)
            ->assertJsonPath('groups.0.name', 'Color')
            ->assertJsonPath('groups.0.options.0.value', 'Black')
            ->assertJsonPath('groups.0.options.0.color_code', '#111827')
            ->assertJsonPath('groups.0.options.0.in_stock', true)
            ->assertJsonPath('groups.0.options.1.value', 'White')
            ->assertJsonPath('groups.0.options.1.in_stock', false)
            ->assertJsonPath('groups.1.name', 'Size')
            ->assertJsonPath('groups.1.options.1.price_delta', 100);

        $product->update(['is_published' => false]);
        $this->getJson("/product/{$product->id}/variants")->assertNotFound();
    }

    #[Test]
    public function cart_buy_now_and_quick_order_reject_missing_incomplete_or_invalid_variants(): void
    {
        $product = $this->createVariableProduct();

        // Missing variant on variable product
        $this->postJson('/cart/add', ['product_id' => $product->id, 'qty' => 1])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('variant');

        $this->postJson('/cart/buy-now', ['product_id' => $product->id, 'qty' => 1])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('variant');

        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 1,
            'customer_name' => 'Rahim Uddin',
            'customer_phone' => '01711223344',
            'shipping_address' => 'Banani, Dhaka',
            'shipping_zone' => 'inside_dhaka',
        ])->assertUnprocessable()->assertJsonValidationErrors('variant');

        // Incomplete variant (Color provided, Size missing)
        $this->postJson('/cart/add', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'Color: Black',
        ])->assertUnprocessable()->assertJsonValidationErrors('variant');

        // Non-existent option value
        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'Color: Green, Size: L',
            'customer_name' => 'Rahim Uddin',
            'customer_phone' => '01711223344',
            'shipping_address' => 'Banani, Dhaka',
            'shipping_zone' => 'inside_dhaka',
        ])->assertUnprocessable()->assertJsonValidationErrors('variant');

        // Out-of-stock variant combination (White stock = 0)
        $this->postJson('/cart/add', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'Color: White, Size: M',
        ])->assertUnprocessable();

        // Complete valid selection works, omits unused drawer partial by default & normalizes canonical label
        $this->postJson('/cart/add', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'size: l, color: black',
        ])->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonMissingPath('drawer')
            ->assertJsonPath('cart.count', 1)
            ->assertJsonPath('cart.items.0.product_id', $product->id)
            ->assertJsonPath('cart.items.0.variant', 'Color: Black, Size: L')
            ->assertJsonPath('cart.items.0.qty', 1);

        // Opt-in include_drawer returns legacy drawer HTML when requested
        $this->postJson('/cart/add?include_drawer=1', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'Color: Black, Size: M',
        ])->assertOk()
            ->assertJsonPath('ok', true)
            ->assertJsonPath('cart.count', 2)
            ->assertJsonStructure(['drawer']);

        $this->postJson('/cart/buy-now', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'Color: Black, Size: M',
        ])->assertOk()->assertJsonPath('ok', true);

        $this->postJson('/quick-order', [
            'product_id' => $product->id,
            'qty' => 1,
            'variant' => 'Color: Black, Size: L',
            'customer_name' => 'Karim Uddin',
            'customer_phone' => '01822334455',
            'shipping_address' => 'Dhanmondi, Dhaka',
            'shipping_zone' => 'inside_dhaka',
        ])->assertOk()->assertJsonPath('success', true);

        $this->assertDatabaseHas('order_items', [
            'product_id' => $product->id,
            'variant' => 'Color: Black, Size: L',
            'unit_price' => 1300,
        ]);
    }

    #[Test]
    public function storefront_shares_three_action_card_settings_by_default(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('app.settings.product_card_show_add_to_cart', true)
                ->where('app.settings.product_card_add_cart_text', 'Add to Cart')
                ->where('app.settings.product_card_add_cart_behavior', 'toast_badge')
                ->where('app.settings.product_card_show_order_now', true)
                ->where('app.settings.product_card_order_now_mode', 'quick_cod')
                ->where('app.settings.product_card_show_details', true)
                ->where('app.settings.product_card_details_text', 'Details'));
    }
}
