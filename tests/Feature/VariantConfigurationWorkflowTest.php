<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\DropshipProductLink;
use App\Models\DropshipSupplier;
use App\Models\DropshipSupplierProduct;
use App\Models\DropshipSupplierVariant;
use App\Models\DropshipVariantLink;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Setting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class VariantConfigurationWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_variant_configuration_enforces_rbac_persists_global_presets_and_feeds_product_form(): void
    {
        $none = User::factory()->create(['role' => 'staff', 'permissions' => []]);
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['variant_configuration.view', 'products.add', 'products.edit']]);
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['variant_configuration.view', 'variant_configuration.edit', 'products.add', 'products.edit']]);

        $this->actingAs($none)->get('/admin/variant-configuration')->assertForbidden();
        $this->actingAs($none)->putJson('/admin/variant-configuration', ['colors' => [], 'sizes' => []])->assertForbidden();

        // View-only can inspect page (read-only) but cannot save updates
        $this->actingAs($viewer)
            ->get('/admin/variant-configuration')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/VariantConfiguration')
                ->where('canEdit', false)
                ->has('presets.colors', 14)
                ->has('presets.sizes', 13));

        $this->actingAs($viewer)
            ->putJson('/admin/variant-configuration', ['colors' => [['name' => 'Teal', 'hex' => '#0d9488']], 'sizes' => ['XS']])
            ->assertForbidden();

        // Editor validates bad hex and saves valid global presets + templates
        $this->actingAs($editor)
            ->putJson('/admin/variant-configuration', [
                'colors' => [['name' => 'Teal', 'hex' => 'invalid-hex']],
                'sizes' => ['Free Size'],
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['colors.0.hex']);

        $this->actingAs($editor)
            ->put('/admin/variant-configuration', [
                'colors' => [
                    ['name' => 'Royal Teal', 'hex' => '#0D9488'],
                    ['name' => 'Olive', 'hex' => '#4d7c0f'],
                    ['name' => 'olive', 'hex' => '#111111'], // normalized/deduped
                ],
                'sizes' => ['Free Size', 'XS', 'free size', '44'],
                'custom_templates' => [
                    ['name' => 'Storage', 'options' => ['128GB', '256GB', '128gb']],
                ],
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $this->assertNotNull(Setting::get('variant_color_presets'));

        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel']);
        $this->actingAs($editor)
            ->get('/admin/products/create')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Products/Form')
                ->where('canConfigureVariants', true)
                ->has('variantPresets.colors', 2)
                ->where('variantPresets.colors.0.name', 'Royal Teal')
                ->where('variantPresets.colors.0.hex', '#0d9488')
                ->where('variantPresets.sizes', ['Free Size', 'XS', '44'])
                ->where('variantPresets.custom_templates.0.name', 'Storage')
                ->where('variantPresets.custom_templates.0.options', ['128GB', '256GB']));

        // Reset to defaults restores all 14 colors and 13 sizes
        $this->actingAs($editor)
            ->put('/admin/variant-configuration', ['reset_defaults' => true])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $this->actingAs($editor)
            ->get('/admin/products/create')
            ->assertInertia(fn (Assert $page) => $page
                ->has('variantPresets.colors', 14)
                ->has('variantPresets.sizes', 13)
                ->has('variantPresets.custom_templates', 0));
    }

    public function test_product_update_preserves_variant_ids_dropship_variant_links_and_legacy_weight_variants(): void
    {
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.edit']]);
        $category = Category::create(['name' => 'Honey & Food', 'slug' => 'honey-food']);
        $supplier = DropshipSupplier::create([
            'name' => 'Mohasagor API',
            'key' => 'mohasagor_test',
            'driver_key' => 'mohasagor',
            'is_active' => true,
        ]);

        $product = Product::create([
            'category_id' => $category->id,
            'supplier_id' => $supplier->id,
            'source_type' => 'dropshipping',
            'name' => 'Raw Forest Honey',
            'slug' => 'raw-forest-honey',
            'sku' => 'HONEY-1',
            'regular_price' => 600,
            'stock_quantity' => 20,
            'is_published' => true,
        ]);

        $color = ProductVariant::create(['product_id' => $product->id, 'type' => 'Color', 'value' => 'Amber', 'color_code' => '#d97706', 'stock' => 10, 'position' => 0]);
        $size = ProductVariant::create(['product_id' => $product->id, 'type' => 'Size', 'value' => 'L', 'stock' => 10, 'position' => 1]);
        $weight = ProductVariant::create(['product_id' => $product->id, 'type' => 'Weight', 'value' => '500g', 'price_delta' => 150, 'stock' => 5, 'position' => 2]);

        $sp = DropshipSupplierProduct::create([
            'supplier_id' => $supplier->id,
            'supplier_product_id' => 'EXT-H-1',
            'name' => 'Raw Forest Honey',
            'currency' => 'BDT',
            'fetched_at' => now(),
            'raw_payload' => [],
        ]);
        DropshipProductLink::create([
            'supplier_product_row_id' => $sp->id,
            'product_id' => $product->id,
            'product_created_by_integration' => true,
        ]);
        $sv = DropshipSupplierVariant::create([
            'supplier_product_row_id' => $sp->id,
            'supplier_variant_id' => 'VAR-1',
            'attributes' => ['type' => 'Size', 'value' => 'L'],
        ]);
        DropshipVariantLink::create([
            'supplier_variant_row_id' => $sv->id,
            'product_variant_id' => $size->id,
        ]);

        // Edit page must include Weight inside custom_variant_groups instead of dropping it silently
        $this->actingAs($editor)
            ->get("/admin/products/{$product->id}/edit")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('product.custom_variant_groups', 1)
                ->where('product.custom_variant_groups.0.name', 'Weight')
                ->where('product.custom_variant_groups.0.options.0.id', $weight->id)
                ->where('product.custom_variant_groups.0.options.0.value', '500g'));

        // Updating product keeps original ProductVariant IDs intact so dropship_variant_links.product_variant_id stays linked
        $this->actingAs($editor)
            ->put("/admin/products/{$product->id}", [
                'name' => 'Raw Forest Honey Updated',
                'category_id' => $category->id,
                'supplier_id' => $supplier->id,
                'source_type' => 'dropshipping',
                'product_type' => 'variable',
                'regular_price' => 650,
                'stock_quantity' => 25,
                'color_variants' => [
                    ['id' => $color->id, 'value' => 'Golden Amber', 'color_code' => '#f59e0b', 'price_delta' => 0, 'stock' => 12],
                ],
                'size_variants' => [
                    ['id' => $size->id, 'value' => 'L', 'price_delta' => 0, 'stock' => 13],
                ],
                'custom_variant_groups' => [
                    ['name' => 'Weight', 'options' => [['id' => $weight->id, 'value' => '500g', 'price_delta' => 175, 'stock' => 6]]],
                ],
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $this->assertSame('Golden Amber', $color->fresh()->value);
        $this->assertSame($size->id, DropshipVariantLink::firstOrFail()->product_variant_id);
        $this->assertDatabaseHas('product_variants', [
            'id' => $weight->id,
            'product_id' => $product->id,
            'type' => 'Weight',
            'value' => '500g',
            'stock' => 6,
        ]);
    }
}
