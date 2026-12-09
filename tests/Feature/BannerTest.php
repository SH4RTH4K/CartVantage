<?php

namespace Tests\Feature;

use App\Models\Banner;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\User;
use App\Services\StorefrontPageCache;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class BannerTest extends TestCase
{
    use RefreshDatabase;

    #[Test]
    public function a_homepage_banner_can_link_to_a_published_product(): void
    {
        $category = Category::create([
            'name' => 'Featured',
            'slug' => 'featured',
            'is_active' => true,
            'show_in_menu' => true,
        ]);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Featured Product',
            'slug' => 'featured-product',
            'is_published' => true,
            'stock_quantity' => 5,
        ]);
        Banner::create([
            'title' => 'Featured Product Banner',
            'placement' => 'hero',
            'style' => 'brand',
            'product_id' => $product->id,
            'is_active' => true,
        ]);

        $response = $this->get('/');

        $response->assertOk();
        $response->assertInertia(fn ($page) => $page
            ->where('heroBanners.0.product.slug', 'featured-product')
            ->where('heroBanners.0.link', '/product/featured-product'));
    }

    #[Test]
    public function media_manager_identifies_images_already_used_by_banners(): void
    {
        $image = ProductImage::create([
            'path' => 'uploads/media/hero-image.jpg',
            'alt' => 'Hero image',
        ]);
        $banner = Banner::create([
            'title' => 'Existing hero slide',
            'image' => $image->path,
            'placement' => 'hero',
            'position' => 3,
            'is_active' => true,
        ]);

        $response = $this->actingAs(User::factory()->create(['role' => 'admin']))
            ->get('/admin/media');

        $response->assertOk();
        $response->assertInertia(fn ($page) => $page
            ->where('images.data.0.id', $image->id)
            ->where('images.data.0.banner_usage.0.id', $banner->id)
            ->where('images.data.0.banner_usage.0.placement', 'hero')
            ->where('images.data.0.banner_usage.0.position', 3)
            ->where('images.data.0.banner_usage.0.is_active', true));
    }

    #[Test]
    public function media_manager_does_not_create_duplicate_banners_for_the_same_placement(): void
    {
        $image = ProductImage::create([
            'path' => 'uploads/media/reused-image.jpg',
            'alt' => 'Reused image',
        ]);
        Banner::create([
            'title' => 'Existing hero slide',
            'image' => $image->path,
            'placement' => 'hero',
            'position' => 1,
            'is_active' => false,
        ]);

        $response = $this->actingAs(User::factory()->create(['role' => 'admin']))
            ->post('/admin/media/banners', [
                'image_ids' => [$image->id],
                'placement' => 'hero',
            ]);

        $response->assertRedirect();
        $response->assertSessionHasErrors('image_ids');
        $this->assertDatabaseCount('banners', 1);
    }

    #[Test]
    public function media_manager_can_filter_images_by_banner_placement(): void
    {
        $heroImage = ProductImage::create(['path' => 'uploads/media/hero.jpg', 'alt' => 'Hero']);
        $middleImage = ProductImage::create(['path' => 'uploads/media/middle.jpg', 'alt' => 'Middle']);
        ProductImage::create(['path' => 'uploads/media/unused.jpg', 'alt' => 'Unused']);

        Banner::create(['image' => $heroImage->path, 'placement' => 'hero']);
        Banner::create(['image' => $middleImage->path, 'placement' => 'middle']);

        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin)->get('/admin/media?banner_usage=hero')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('bannerUsageFilter', 'hero')
                ->has('images.data', 1)
                ->where('images.data.0.id', $heroImage->id));

        $this->actingAs($admin)->get('/admin/media?banner_usage=middle')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('bannerUsageFilter', 'middle')
                ->has('images.data', 1)
                ->where('images.data.0.id', $middleImage->id));
    }

    #[Test]
    public function banner_index_supports_multi_token_search_descendant_category_status_style_sourced_stock_and_sort(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $parent = Category::create(['name' => 'Fashion', 'slug' => 'fashion', 'is_active' => true, 'show_in_menu' => true]);
        $child = Category::create(['name' => 'Panjabi', 'slug' => 'panjabi', 'parent_id' => $parent->id, 'is_active' => true, 'show_in_menu' => true]);
        $otherCat = Category::create(['name' => 'Watches', 'slug' => 'watches', 'is_active' => true, 'show_in_menu' => true]);

        $sourcedProduct = Product::create([
            'name' => '100% Cotton Panjabi',
            'category_id' => $child->id,
            'regular_price' => 1950,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 6,
            'is_published' => true,
        ]);

        $oosProduct = Product::create([
            'name' => 'Classic Watch',
            'category_id' => $otherCat->id,
            'regular_price' => 2500,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 0,
            'is_published' => true,
        ]);

        $betaBanner = Banner::create([
            'title' => 'Beta Rose Sourced',
            'placement' => 'hero',
            'style' => 'rose',
            'position' => 10,
            'is_active' => true,
            'product_id' => $sourcedProduct->id,
        ]);

        $alphaBanner = Banner::create([
            'title' => 'Alpha Hidden Deal',
            'placement' => 'middle',
            'style' => 'emerald',
            'position' => 20,
            'is_active' => false,
            'product_id' => $oosProduct->id,
        ]);

        // Multi-token + wildcard '%' escaped search + descendant parent category + combined sourced stock
        $this->actingAs($admin)
            ->get('/admin/banners?q='.urlencode('100% Panjabi').'&category='.$parent->id.'&stock_operator=in_stock')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('banners.data', 1)
                ->where('banners.data.0.id', $betaBanner->id)
                ->where('summary.total', 2)
                ->where('summary.active', 1)
                ->where('summary.hidden', 1)
                ->where('summary.hero', 1)
                ->where('summary.middle', 1)
                ->where('summary.with_product', 2));

        // #id search + style + hidden status filter
        $this->actingAs($admin)
            ->get('/admin/banners?q='.urlencode('#'.$alphaBanner->id).'&banner_status=hidden')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('banners.data', 1)
                ->where('banners.data.0.id', $alphaBanner->id));

        // Style filter + alphabetical title sort
        $this->actingAs($admin)
            ->get('/admin/banners?style=rose')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('banners.data', 1)
                ->where('banners.data.0.id', $betaBanner->id));

        $this->actingAs($admin)
            ->get('/admin/banners?sort=title_asc')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('banners.data', 2)
                ->where('banners.data.0.id', $alphaBanner->id)
                ->where('banners.data.1.id', $betaBanner->id));
    }

    #[Test]
    public function banner_rbac_capabilities_storefront_cache_invalidation_and_bulk_image_cleanup(): void
    {
        Storage::fake('public');
        Storage::disk('public')->put('banners/temp-del.jpg', 'img');

        $cache = app(StorefrontPageCache::class);
        $v0 = $cache->version();

        $banner = Banner::create([
            'title' => 'Cache Test Banner',
            'image' => 'banners/temp-del.jpg',
            'placement' => 'hero',
            'style' => 'emerald',
            'position' => 5,
            'is_active' => true,
        ]);

        // Banner::booted() invalidated storefront cache on create
        $v1 = $cache->version();
        $this->assertGreaterThan($v0, $v1);

        // banners.view only -> read-only caps & mutations blocked
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['banners.view']]);
        $this->actingAs($viewer)->get('/admin/banners')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canViewProducts', false));

        $this->actingAs($viewer)->get('/admin/banners/create')->assertForbidden();
        $this->actingAs($viewer)->patch('/admin/banners/'.$banner->id.'/toggle', ['is_active' => false])->assertForbidden();
        $this->actingAs($viewer)->patch('/admin/banners/bulk-status', ['ids' => [$banner->id], 'is_active' => false])->assertForbidden();
        $this->actingAs($viewer)->delete('/admin/banners/bulk-delete', ['ids' => [$banner->id]])->assertForbidden();

        // banners.edit without delete -> bulkStatus + bulkPosition succeed & invalidate cache; bulkDelete 403
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['banners.view', 'banners.edit']]);
        $this->actingAs($editor)->get('/admin/banners/'.$banner->id.'/edit')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canViewBanners', true)
                ->where('canDelete', false));

        $this->actingAs($editor)->patch('/admin/banners/bulk-status', ['ids' => [$banner->id], 'bulk_action' => 'deactivate'])->assertSessionHasNoErrors();
        $this->assertFalse((bool) $banner->fresh()->is_active);
        $v2 = $cache->version();
        $this->assertGreaterThan($v1, $v2);

        $this->actingAs($editor)->patch('/admin/banners/bulk-position', [
            'ids' => [$banner->id],
            'text_position' => 'bottom-right',
            'image_position' => 'top-center',
            'image_orientation' => 'square',
        ])->assertSessionHasNoErrors();
        $this->assertSame('bottom-right', $banner->fresh()->text_position);
        $this->assertSame('square', $banner->fresh()->image_orientation);
        $v3 = $cache->version();
        $this->assertGreaterThan($v2, $v3);

        $this->actingAs($editor)->delete('/admin/banners/bulk-delete', ['ids' => [$banner->id]])->assertForbidden();
        Storage::disk('public')->assertExists('banners/temp-del.jpg');

        // banners.delete -> bulkDelete removes DB row, deletes stored image, & invalidates cache
        $deleter = User::factory()->create(['role' => 'staff', 'permissions' => ['banners.view', 'banners.delete']]);
        $this->actingAs($deleter)->delete('/admin/banners/bulk-delete', ['ids' => [$banner->id]])->assertSessionHasNoErrors();
        $this->assertDatabaseMissing('banners', ['id' => $banner->id]);
        Storage::disk('public')->assertMissing('banners/temp-del.jpg');
        $this->assertGreaterThan($v3, $cache->version());
    }

    #[Test]
    public function media_manager_serializes_source_origin_product_sku_and_cross_module_usage_with_filters_and_rbac(): void
    {
        Storage::fake('public');

        $parent = Category::create(['name' => 'Fashion', 'slug' => 'fashion', 'is_active' => true, 'show_in_menu' => true]);
        $child = Category::create(['name' => 'Panjabi', 'slug' => 'panjabi', 'parent_id' => $parent->id, 'is_active' => true, 'show_in_menu' => true, 'image' => 'uploads/suppliers/sup-master.webp']);

        $supplier = \App\Models\DropshipSupplier::create(['key' => 'moha', 'name' => 'Mohasagor API', 'supplier_type' => 'dropshipping', 'is_active' => true]);
        $supProd = \App\Models\DropshipSupplierProduct::create([
            'supplier_id' => $supplier->id,
            'supplier_product_id' => 'SUP-909',
            'product_code' => 'SUP-CODE-909',
            'name' => 'Luxury Mirrored Panjabi',
            'cost_price' => 1100,
            'max_price' => 1500,
            'raw_payload' => [],
            'fetched_at' => now(),
        ]);

        $dropProduct = Product::create([
            'category_id' => $child->id,
            'supplier_id' => $supplier->id,
            'source_type' => 'dropshipping',
            'name' => 'Luxury Mirrored Panjabi',
            'slug' => 'luxury-mirrored-panjabi',
            'sku' => 'PNJ-909',
            'regular_price' => 1500,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 7,
            'is_published' => true,
        ]);
        \App\Models\DropshipProductLink::create([
            'product_id' => $dropProduct->id,
            'supplier_product_row_id' => $supProd->id,
        ]);
        \App\Models\ProductVariant::create([
            'product_id' => $dropProduct->id,
            'type' => 'Color',
            'value' => 'Navy',
            'image_path' => 'uploads/suppliers/sup-master.webp',
            'stock' => 4,
        ]);

        $siblingProduct = Product::create([
            'category_id' => $parent->id,
            'name' => 'Sibling Cotton Panjabi',
            'slug' => 'sibling-cotton-panjabi',
            'sku' => 'SIB-101',
            'regular_price' => 1200,
            'stock_quantity' => 3,
            'is_published' => true,
        ]);

        $mirroredImg = ProductImage::create([
            'product_id' => $dropProduct->id,
            'path' => 'uploads/suppliers/sup-master.webp',
            'source_url' => 'https://cdn.supplier.test/p/909.jpg',
            'is_primary' => true,
        ]);
        ProductImage::create([
            'product_id' => $siblingProduct->id,
            'path' => 'uploads/suppliers/sup-master.webp',
            'is_primary' => false,
        ]);
        $unassignedImg = ProductImage::create([
            'path' => 'uploads/media/standalone-banner.jpg',
            'alt' => 'Standalone promo asset',
        ]);

        Banner::create([
            'title' => 'Sup Banner Locked',
            'image' => 'uploads/suppliers/sup-master.webp',
            'placement' => 'hero',
            'position' => 1,
            'is_active' => true,
        ]);
        \App\Models\Setting::put('logo', 'uploads/suppliers/sup-master.webp');

        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->get('/admin/media?q=PNJ-909&category='.$parent->id.'&source=mirrored&usage=variant')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('images.data', 1)
                ->where('images.data.0.id', $mirroredImg->id)
                ->where('images.data.0.source_origin', 'mirrored_supplier')
                ->where('images.data.0.source_label', 'Mirrored Supplier Master')
                ->where('images.data.0.supplier_name', 'Mohasagor API')
                ->where('images.data.0.supplier_code', 'SUP-CODE-909')
                ->where('images.data.0.source_url', 'https://cdn.supplier.test/p/909.jpg')
                ->where('images.data.0.product.sku', 'PNJ-909')
                ->where('images.data.0.product.category_name', 'Fashion › Panjabi')
                ->where('images.data.0.product.stock_quantity', 7)
                ->where('images.data.0.variant_usage.0.value', 'Navy')
                ->where('images.data.0.category_usage.0.id', $child->id)
                ->where('images.data.0.banner_usage.0.title', 'Sup Banner Locked')
                ->where('images.data.0.setting_usage.0.key', 'logo')
                ->where('images.data.0.shared_products.0.product_id', $siblingProduct->id)
                ->where('summary.total', 3)
                ->where('summary.unassigned', 1)
                ->where('canAdd', true)
                ->where('canDelete', true)
                ->where('canExecute', true)
                ->where('canViewProducts', true)
                ->where('canViewBanners', true)
                ->where('canViewCategories', true));

        // media.view-only hides mutation controls and blocks bulk-delete
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['media.view']]);
        $this->actingAs($viewer)
            ->get('/admin/media?usage=unassigned')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('images.data', 1)
                ->where('images.data.0.id', $unassignedImg->id)
                ->where('images.data.0.source_origin', 'library_upload')
                ->where('canAdd', false)
                ->where('canDelete', false)
                ->where('canExecute', false)
                ->where('canViewProducts', false)
                ->where('canViewBanners', false));

        $this->actingAs($viewer)->post('/admin/media/bulk-delete', ['ids' => [$unassignedImg->id]])->assertForbidden();

        // media.delete skips banner-locked image and removes unassigned image cleanly
        $deleter = User::factory()->create(['role' => 'staff', 'permissions' => ['media.view', 'media.delete']]);
        $this->actingAs($deleter)
            ->post('/admin/media/bulk-delete', ['ids' => [$mirroredImg->id, $unassignedImg->id]])
            ->assertSessionHas('status', '1 image deleted. 1 banner-linked image skipped.');
        $this->assertDatabaseHas('product_images', ['id' => $mirroredImg->id]);
        $this->assertDatabaseMissing('product_images', ['id' => $unassignedImg->id]);
    }
}
