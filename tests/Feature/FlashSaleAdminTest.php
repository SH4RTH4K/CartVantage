<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\Setting;
use App\Models\User;
use App\Services\StorefrontPageCache;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class FlashSaleAdminTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    #[Test]
    public function index_supports_escaped_multi_token_search_descendant_category_sourced_stock_and_sort(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        Setting::put('homepage_flash_sale_limit', '8');
        Setting::put('homepage_flash_sale_enabled', '0');

        $parent = Category::create(['name' => 'Fashion', 'slug' => 'fashion', 'is_active' => true, 'show_in_menu' => true]);
        $child = Category::create(['name' => 'Ethnic', 'slug' => 'ethnic', 'parent_id' => $parent->id, 'is_active' => true, 'show_in_menu' => true]);

        $sourcedDiscount = Product::create([
            'name' => '100% Cotton Panjabi',
            'sku' => 'PNJ-100',
            'category_id' => $child->id,
            'regular_price' => 2000,
            'sale_price' => 1200,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 8,
            'is_published' => true,
            'is_flash_sale' => false,
        ]);

        $mildDiscount = Product::create([
            'name' => 'Classic Leather Belt',
            'sku' => 'BLT-50',
            'category_id' => $parent->id,
            'regular_price' => 1000,
            'sale_price' => 900,
            'stock_quantity' => 3,
            'sourced_stock_quantity' => 0,
            'is_published' => true,
            'is_flash_sale' => false,
        ]);

        $flashHidden = Product::create([
            'name' => 'Draft Flash Watch',
            'sku' => 'WTC-01',
            'category_id' => $child->id,
            'regular_price' => 1500,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 0,
            'is_published' => false,
            'is_flash_sale' => true,
            'flash_sale_position' => 1,
        ]);

        $this->actingAs($admin)
            ->get('/admin/flash-sale?q='.urlencode('100% Panjabi').'&category='.$parent->id.'&stock_operator=gte&stock_value=5')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('available.data', 1)
                ->where('available.data.0.id', $sourcedDiscount->id)
                ->where('flashProducts.0.id', $flashHidden->id)
                ->where('categories.1.name', 'Fashion / Ethnic')
                ->where('summary.flash_total', 1)
                ->where('summary.flash_live', 0)
                ->where('summary.flash_needs_attention', 1)
                ->where('summary.available_total', 2)
                ->where('homepageLimit', 8)
                ->where('homepageFlashSaleEnabled', false));

        // Sort by highest discount percentage descending
        $this->actingAs($admin)
            ->get('/admin/flash-sale?sort=discount_desc')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('available.data', 2)
                ->where('available.data.0.id', $sourcedDiscount->id)
                ->where('available.data.1.id', $mildDiscount->id));
    }

    #[Test]
    public function rbac_capabilities_and_storefront_cache_invalidation_on_bulk_and_reorder(): void
    {
        $category = Category::create(['name' => 'Tech', 'slug' => 'tech', 'is_active' => true, 'show_in_menu' => true]);
        $p1 = Product::create(['name' => 'Alpha Bud', 'category_id' => $category->id, 'regular_price' => 1000, 'stock_quantity' => 5, 'is_published' => true, 'is_flash_sale' => false]);
        $p2 = Product::create(['name' => 'Beta Watch', 'category_id' => $category->id, 'regular_price' => 2000, 'stock_quantity' => 5, 'is_published' => true, 'is_flash_sale' => false]);

        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['flash_sale.view']]);
        $this->actingAs($viewer)->get('/admin/flash-sale')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canViewProducts', false)
                ->where('canViewSettings', false));

        $this->actingAs($viewer)->put('/admin/flash-sale/ends-at', ['flash_sale_ends_at' => now()->addDay()->format('Y-m-d H:i')])->assertForbidden();
        $this->actingAs($viewer)->post('/admin/flash-sale/'.$p1->id)->assertForbidden();
        $this->actingAs($viewer)->delete('/admin/flash-sale/'.$p1->id)->assertForbidden();
        $this->actingAs($viewer)->post('/admin/flash-sale/bulk', ['ids' => [$p1->id], 'bulk_action' => 'add'])->assertForbidden();
        $this->actingAs($viewer)->put('/admin/flash-sale/reorder', ['order' => [$p1->id]])->assertForbidden();

        // flash_sale.add without delete/edit can add via bulk but cannot remove
        $adder = User::factory()->create(['role' => 'staff', 'permissions' => ['flash_sale.view', 'flash_sale.add']]);
        $cache = app(StorefrontPageCache::class);
        $v0 = $cache->version();

        $this->actingAs($adder)->post('/admin/flash-sale/bulk', ['ids' => [$p1->id, $p2->id], 'bulk_action' => 'add'])->assertSessionHasNoErrors();
        $this->assertTrue((bool) $p1->fresh()->is_flash_sale);
        $this->assertTrue((bool) $p2->fresh()->is_flash_sale);
        $v1 = $cache->version();
        $this->assertGreaterThan($v0, $v1);

        $this->actingAs($adder)->post('/admin/flash-sale/bulk', ['ids' => [$p1->id], 'bulk_action' => 'remove'])->assertForbidden();

        // flash_sale.edit + delete can reorder and bulk-remove, both invalidating StorefrontPageCache
        $manager = User::factory()->create(['role' => 'staff', 'permissions' => ['flash_sale.view', 'flash_sale.edit', 'flash_sale.delete']]);
        $this->actingAs($manager)->put('/admin/flash-sale/reorder', ['order' => [$p2->id, $p1->id]])->assertSessionHasNoErrors();
        $this->assertSame(0, (int) $p2->fresh()->flash_sale_position);
        $this->assertSame(1, (int) $p1->fresh()->flash_sale_position);
        $v2 = $cache->version();
        $this->assertGreaterThan($v1, $v2);

        $this->actingAs($manager)->post('/admin/flash-sale/bulk', ['ids' => [$p1->id, $p2->id], 'bulk_action' => 'remove'])->assertSessionHasNoErrors();
        $this->assertFalse((bool) $p1->fresh()->is_flash_sale);
        $this->assertFalse((bool) $p2->fresh()->is_flash_sale);
        $this->assertGreaterThan($v2, $cache->version());
    }
}
