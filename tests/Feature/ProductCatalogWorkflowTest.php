<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\DropshipProductLink;
use App\Models\DropshipSupplier;
use App\Models\DropshipSupplierProduct;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\User;
use App\Services\InventoryStockService;
use App\Services\MediaLifecycleService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class ProductCatalogWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp(); $this->withoutVite();
        $this->actingAs(User::factory()->create(['role' => 'admin']));
    }

    private function product(array $attributes = []): Product
    {
        $category = Category::firstOrCreate(['slug' => 'catalog'], ['name' => 'Catalog']);
        return Product::create(array_merge(['name' => 'Catalog Product', 'category_id' => $category->id, 'regular_price' => 500, 'stock_quantity' => 10, 'is_published' => true], $attributes));
    }

    public function test_search_normalizes_spaces_and_matches_all_words_across_name_sku_and_brand(): void
    {
        $product = $this->product(['name' => 'Portable Wireless Speaker', 'brand' => 'JBL', 'sku' => 'FLIP-7']);
        $this->product(['name' => 'Portable Watch', 'brand' => 'JBL']);
        $this->get('/admin/products?q='.urlencode('  JBL   speaker  '))->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('filters.q', 'JBL speaker')->has('products.data', 1)->where('products.data.0.id', $product->id));
        $this->get('/admin/products?q=FLIP-7')->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 1));
    }

    public function test_supplier_code_is_exposed_and_searchable_in_the_product_catalog(): void
    {
        $supplier = DropshipSupplier::create(['key' => 'catalog-code-supplier', 'name' => 'Code Supplier', 'supplier_code' => 'CSUP', 'driver_key' => 'fake', 'base_url' => 'https://supplier.example']);
        $product = $this->product(['name' => 'Supplier Linked Product']);
        $source = DropshipSupplierProduct::create(['supplier_id' => $supplier->id, 'supplier_product_id' => '9900', 'product_code' => 'SUP-12900', 'name' => $product->name, 'currency' => 'BDT', 'cost_price' => 100, 'stock_qty' => 3, 'fetched_at' => now(), 'raw_payload' => []]);
        DropshipProductLink::create(['supplier_product_row_id' => $source->id, 'product_id' => $product->id, 'sync_status' => 'active', 'field_sync_rules' => []]);

        $this->get('/admin/products?q=SUP-12900')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 1)
            ->where('products.data.0.id', $product->id)
            ->where('products.data.0.supplier_code', 'SUP-12900')
            ->where('products.data.0.supplier_product_id', '9900')
            ->where('products.data.0.supplier_account_code', 'CSUP'));
    }

    public function test_smart_search_ranks_exact_sku_before_partial_name_matches(): void
    {
        $exact = $this->product(['sku' => 'ABC-7']); $this->product(['name' => 'New ABC-7 Accessories']);
        $this->get('/admin/products?q=ABC-7')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('filters.sort', 'relevance')->has('products.data', 2)->where('products.data.0.id', $exact->id));
    }

    #[DataProvider('literalTerms')]
    public function test_sql_wildcards_and_quotes_are_literal_search_text(string $term): void
    {
        $matching = $this->product(['name' => 'Literal '.$term.' Product']); $this->product(['name' => 'Unrelated Product']);
        $this->get('/admin/products?q='.urlencode($term))->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 1)->where('products.data.0.id', $matching->id));
    }

    public static function literalTerms(): array { return [['50%'], ['SKU_7'], ['WOW!'], ["O'Reilly"]]; }

    public function test_zero_search_term_is_retained(): void
    {
        $this->product(['sku' => '0']); $this->product(['name' => 'Different Product']);
        $this->get('/admin/products?q=0')->assertOk()->assertInertia(fn (Assert $page) => $page->where('filters.q', '0')->has('products.data', 1));
    }

    public function test_bookmarked_visibility_aliases_and_invalid_status_do_not_hide_published_products(): void
    {
        $this->product(); $this->product(['is_published' => false]);
        $this->get('/admin/products?status=active')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('filters.status', 'published')->has('products.data', 1)->where('products.data.0.is_published', true));
        $this->get('/admin/products?status=inactive')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('filters.status', 'draft')->has('products.data', 1)->where('products.data.0.is_published', false));
        $this->get('/admin/products?status=unknown')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('filters.status', '')->has('products.data', 2));
    }

    public function test_category_stock_type_and_supplier_filters_combine_with_scoped_visibility_counts(): void
    {
        $matching = $this->product(['name' => 'Filtered Product', 'stock_quantity' => 3]);
        $matching->variants()->create(['type' => 'Color', 'value' => 'Blue', 'stock' => 3]);
        $supplier = DropshipSupplier::create(['key' => 'catalog-supplier', 'name' => 'Catalog Supplier', 'driver_key' => 'fake', 'base_url' => 'https://supplier.example']);
        $source = DropshipSupplierProduct::create(['supplier_id' => $supplier->id, 'supplier_product_id' => 'catalog-1', 'name' => 'Filtered Product', 'currency' => 'BDT', 'cost_price' => 100, 'stock_qty' => 3, 'fetched_at' => now(), 'raw_payload' => []]);
        DropshipProductLink::create(['supplier_product_row_id' => $source->id, 'product_id' => $matching->id, 'sync_status' => 'active', 'field_sync_rules' => []]);
        $this->product(['stock_quantity' => 0, 'is_published' => false]);
        $this->get('/admin/products?category='.$matching->category_id.'&supplier='.$supplier->id.'&stock=low&type=variable&status=published')->assertOk()
            ->assertInertia(fn (Assert $page) => $page->has('products.data', 1)->where('products.data.0.id', $matching->id)
                ->where('summary.all', 1)->where('summary.published', 1)->where('summary.draft', 0));
    }

    public function test_customer_price_includes_zero_discount_and_images_use_resolved_storage_urls(): void
    {
        $zero = $this->product(['sale_price' => 0]); $this->product(['regular_price' => 200]);
        $zero->images()->create(['path' => 'products/catalog.jpg', 'position' => 0]);
        $this->get('/admin/products?sort=price_asc')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('products.data.0.id', $zero->id)->where('products.data.0.price', '0.00')
            ->where('products.data.0.image_url', asset('storage/products/catalog.jpg')));
    }

    public function test_pagination_carries_normalized_parameters_and_omits_unknown_inputs(): void
    {
        for ($i = 0; $i < 17; $i++) $this->product(['sku' => 'PAGE-'.$i]);
        $this->get('/admin/products?q=PAGE&status=active&per_page=15&unused=ignored')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 15)->where('products.next_page_url', fn ($url) => str_contains($url, 'q=PAGE') && str_contains($url, 'status=published') && !str_contains($url, 'unused')));
        $this->get('/admin/products?q=PAGE&status=published&page=2')->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 2));
        $this->get('/admin/products?per_page=30')->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 17)->where('filters.per_page', 30));
    }

    public function test_malformed_parameters_are_rejected_and_unsupported_sort_sizes_normalized(): void
    {
        $this->getJson('/admin/products?q%5B%5D=oops')->assertUnprocessable()->assertJsonValidationErrors('q');
        $this->getJson('/admin/products?category=not-an-id')->assertUnprocessable()->assertJsonValidationErrors('category');
        $this->get('/admin/products?sort=bad&per_page=1000')->assertOk()->assertInertia(fn (Assert $page) => $page->where('filters.sort', 'newest')->where('filters.per_page', 15));
    }

    public function test_view_only_staff_cannot_edit_publish_delete_or_bulk_change_products(): void
    {
        $product = $this->product();
        $this->actingAs(User::factory()->create(['role' => 'inventory', 'permissions' => ['products.view']]))->get('/admin/products')->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canEdit', false)->where('canDelete', false));
        $this->get('/admin/products/'.$product->id.'/edit')->assertForbidden();
        $this->patch('/admin/products/'.$product->id.'/toggle', ['is_published' => false])->assertForbidden();
        $this->delete('/admin/products/'.$product->id)->assertForbidden();
        $this->post('/admin/products/bulk', ['ids' => [$product->id], 'bulk_action' => 'deactivate'])->assertForbidden();
        $this->assertTrue($product->fresh()->is_published);
    }

    public function test_explicit_visibility_changes_are_idempotent_and_bulk_updates_invalidate_sitemap(): void
    {
        $product = $this->product();
        for ($i = 0; $i < 2; $i++) $this->patch('/admin/products/'.$product->id.'/toggle', ['is_published' => false])->assertSessionHasNoErrors();
        $this->assertFalse($product->fresh()->is_published);
        Cache::put('sitemap_urls_v2', ['stale']);
        $this->post('/admin/products/bulk', ['ids' => [$product->id], 'bulk_action' => 'activate'])->assertSessionHasNoErrors();
        $this->assertTrue($product->fresh()->is_published); $this->assertNull(Cache::get('sitemap_urls_v2'));
        $this->postJson('/admin/products/bulk', ['ids' => [$product->id, $product->id], 'bulk_action' => 'delete'])->assertUnprocessable();
        $this->assertNotNull($product->fresh());
    }

    public function test_creating_a_product_redirects_to_numeric_admin_editor_and_retains_list_context(): void
    {
        $category = Category::create(['name' => 'New Products', 'slug' => 'new-products']);
        $return = '/admin/products?q=New&status=draft';
        $response = $this->post('/admin/products', ['category_id' => $category->id, 'name' => 'New Product', 'regular_price' => 100, 'stock_quantity' => 1, 'return_to' => $return])->assertSessionHasNoErrors();
        $product = Product::firstOrFail();
        $response->assertRedirect(route('admin.products.edit', ['product' => $product->id, 'return_to' => $return]));
        $this->get($response->headers->get('Location'))->assertOk();
        $this->get('/admin/products/'.$product->id.'/edit?return_to='.urlencode($return))->assertOk()->assertInertia(fn (Assert $page) => $page->where('returnTo', $return));
        $this->put('/admin/products/'.$product->id, ['name' => $product->name, 'category_id' => $category->id, 'regular_price' => 100, 'stock_quantity' => 1, 'return_to' => $return])
            ->assertRedirect(route('admin.products.edit', ['product' => $product->id, 'return_to' => $return]));
    }

    public function test_search_matches_storefront_urls_slug_aliases_variants_category_and_explicit_id(): void
    {
        $wearables = Category::create(['name' => 'Wearables', 'slug' => 'wearables']);
        $watch = $this->product([
            'name' => 'Chrono Watch',
            'slug' => 'chrono-watch',
            'sku' => 'CW-90',
            'category_id' => $wearables->id,
        ]);
        $watch->variants()->create(['type' => 'Color', 'value' => 'Midnight', 'stock' => 2]);
        \Illuminate\Support\Facades\DB::table('product_slug_aliases')->insert([
            'product_id' => $watch->id,
            'slug' => 'legacy-watch-url',
        ]);
        $other = $this->product(['name' => 'Studio Lamp', 'sku' => 'LP-1']);

        $this->get('/admin/products?q='.urlencode('https://shop.test/product/chrono-watch-CW-90'))
            ->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 1)->where('products.data.0.id', $watch->id));
        $this->get('/admin/products?q=legacy-watch-url')
            ->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 1)->where('products.data.0.id', $watch->id));
        $this->get('/admin/products?q=Midnight')
            ->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 1)->where('products.data.0.id', $watch->id));
        $this->get('/admin/products?q=Wearables')
            ->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 1)->where('products.data.0.id', $watch->id));
        $this->get('/admin/products?q='.urlencode('#'.$other->id))
            ->assertOk()->assertInertia(fn (Assert $page) => $page->has('products.data', 1)->where('products.data.0.id', $other->id));
    }

    public function test_promotion_health_and_price_range_filters_and_discount_sort(): void
    {
        $bestDiscount = $this->product([
            'name' => 'Mega Deal', 'regular_price' => 1000, 'sale_price' => 500,
            'is_featured' => true, 'is_flash_sale' => true, 'is_free_shipping' => true,
            'meta_title' => 'Deal SEO', 'meta_description' => 'Deal SEO description',
        ]);
        $bestDiscount->images()->create(['path' => 'products/deal.jpg', 'position' => 0]);

        $smallDiscount = $this->product(['name' => 'Small Deal', 'regular_price' => 500, 'sale_price' => 450]);
        $zeroPrice = $this->product(['name' => 'Free Sample', 'regular_price' => 0, 'stock_quantity' => 0, 'is_published' => true]);

        $this->get('/admin/products?flag=on_sale&sort=discount_desc')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 2)->where('products.data.0.id', $bestDiscount->id)->where('products.data.0.discount_percent', 50));
        $this->get('/admin/products?flag=flash_sale')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 1)->where('products.data.0.id', $bestDiscount->id));
        $this->get('/admin/products?health=missing_seo')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 2));
        $this->get('/admin/products?health=zero_price')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 1)->where('products.data.0.id', $zeroPrice->id));
        $this->get('/admin/products?health=missing_image&min_price=400&max_price=500')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('products.data', 1)->where('products.data.0.id', $smallDiscount->id));
    }

    public function test_filtered_csv_export_respects_filters_rbac_and_excludes_purchase_price(): void
    {
        $exported = $this->product(['name' => '=SUM(A1) Exported Item', 'sku' => 'EXP-1', 'regular_price' => 800, 'sale_price' => 600, 'purchase_price' => 315]);
        $this->product(['name' => 'Excluded Draft', 'is_published' => false]);

        $response = $this->get('/admin/products/export?status=published');
        $response->assertOk();
        $this->assertStringContainsString('text/csv', (string) $response->headers->get('Content-Type'));
        $csv = $response->streamedContent();
        $this->assertStringContainsString("'=SUM(A1) Exported Item", $csv);
        $this->assertStringContainsString('EXP-1', $csv);
        $this->assertStringNotContainsString('Excluded Draft', $csv);
        $this->assertStringNotContainsString('315', $csv);
        $this->assertStringNotContainsString('purchase_price', strtolower($csv));

        $noAccess = User::factory()->create(['role' => 'staff', 'permissions' => ['orders.view']]);
        $this->actingAs($noAccess)->get('/admin/products/export')->assertForbidden();
    }

    public function test_duplicating_product_preloads_non_unique_catalog_fields_in_draft_for_add_staff(): void
    {
        $source = $this->product([
            'name' => 'Original Backpack',
            'sku' => 'BP-100',
            'regular_price' => 1200,
            'is_published' => true,
            'is_featured' => true,
            'stock_quantity' => 25,
        ]);
        $source->variants()->create(['type' => 'Color', 'value' => 'Olive', 'color_code' => '#556b2f', 'stock' => 5]);

        $addOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.add']]);
        $this->actingAs($addOnly)->get('/admin/products/create?duplicate='.$source->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('product.name', 'Original Backpack (Copy)')
                ->where('product.sku', '')
                ->where('product.slug', '')
                ->where('product.is_published', false)
                ->where('product.is_featured', true)
                ->where('product.stock_quantity', 0)
                ->where('product.variants.0.value', 'Olive')
                ->where('product.variants.0.id', null));
    }

    public function test_bulk_merchandising_flags_toggle_featured_and_free_shipping_with_edit_permission(): void
    {
        $product = $this->product(['is_featured' => false, 'is_free_shipping' => false]);
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['products.edit']]);

        $this->actingAs($editor)->post('/admin/products/bulk', ['ids' => [$product->id], 'bulk_action' => 'feature'])
            ->assertSessionHas('status', '1 product(s) marked as Featured.');
        $this->assertTrue($product->fresh()->is_featured);

        $this->post('/admin/products/bulk', ['ids' => [$product->id], 'bulk_action' => 'free_shipping_on'])
            ->assertSessionHas('status', 'Free shipping enabled for 1 product(s).');
        $this->assertTrue($product->fresh()->is_free_shipping);

        $viewOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view']]);
        $this->actingAs($viewOnly)->post('/admin/products/bulk', ['ids' => [$product->id], 'bulk_action' => 'unfeature'])
            ->assertForbidden();
    }

    public function test_create_supports_category_preselection_save_and_new_and_safe_add_only_redirect(): void
    {
        $category = Category::create(['name' => 'Gadgets', 'slug' => 'gadgets']);
        $addOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.add']]);

        $this->actingAs($addOnly)->get('/admin/products/create?category='.$category->id.'&return_to='.urlencode('/admin/products?category='.$category->id))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('product.category_id', $category->id)
                ->where('canDelete', false)
                ->has('skuConfig.enabled'));

        $this->post('/admin/products', [
            'category_id' => $category->id,
            'name' => 'Add Only Item',
            'regular_price' => 350,
            'stock_quantity' => 4,
            'return_to' => '/admin/products?category='.$category->id,
        ])->assertRedirect('/admin/products?category='.$category->id)->assertSessionHasNoErrors();

        $this->post('/admin/products', [
            'category_id' => $category->id,
            'name' => 'Second Item',
            'regular_price' => 450,
            'stock_quantity' => 5,
            'save_action' => 'save_and_new',
            'return_to' => '/admin/products?category='.$category->id,
        ])->assertRedirect(route('admin.products.create', ['return_to' => '/admin/products?category='.$category->id]));

        $created = Product::where('name', 'Add Only Item')->firstOrFail();
        $editOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['products.edit']]);
        $this->actingAs($editOnly)->get('/admin/products/'.$created->id.'/edit')
            ->assertOk()->assertInertia(fn (Assert $page) => $page->where('canDelete', false));
    }

    public function test_variable_product_saves_all_variant_groups_cleanly(): void
    {
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel']);
        $this->post('/admin/products', [
            'category_id' => $category->id,
            'name' => 'Hoodie',
            'regular_price' => 950,
            'product_type' => 'variable',
            'stock_quantity' => 12,
            'color_variants' => [['value' => 'Charcoal', 'color_code' => '#333333', 'price_delta' => 50, 'stock' => 7]],
            'size_variants' => [['value' => 'XL', 'price_delta' => 0, 'stock' => 5]],
            'custom_variant_groups' => [['name' => 'Edition', 'options' => [['value' => 'Winter', 'price_delta' => 100, 'stock' => 3]]]],
        ])->assertSessionHasNoErrors();

        $product = Product::where('name', 'Hoodie')->with('variants')->firstOrFail();
        $this->assertSame(12, (int) $product->stock_quantity);
        $this->assertCount(3, $product->variants);
        $this->assertSame(['Color:Charcoal', 'Size:XL', 'Edition:Winter'], $product->variants->map(fn ($v) => $v->type.':'.$v->value)->all());
    }

    public function test_admin_shortlists_missing_broken_and_external_images_exports_health_and_enforces_audit_rbac(): void
    {
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel-health']);
        $noImg = Product::create(['category_id' => $category->id, 'name' => 'No Image Shirt', 'regular_price' => 500, 'stock_quantity' => 5, 'is_published' => true]);
        $brokenImg = Product::create(['category_id' => $category->id, 'name' => 'Broken Image Shirt', 'regular_price' => 600, 'stock_quantity' => 5, 'is_published' => true]);
        $brokenImg->images()->create([
            'path' => 'https://cdn.example.com/404.png',
            'is_primary' => true,
            'health_status' => 'remote_error',
            'health_error' => 'Image fetch failed (HTTP 404).',
        ]);
        $healthyImgFile = 'uploads/products/healthy-'.bin2hex(random_bytes(4)).'.png';
        if (! is_dir(public_path('uploads/products'))) mkdir(public_path('uploads/products'), 0775, true);
        $bmp = imagecreatetruecolor(100, 100);
        imagepng($bmp, public_path($healthyImgFile));
        imagedestroy($bmp);

        $healthy = Product::create(['category_id' => $category->id, 'name' => 'Healthy Shirt', 'regular_price' => 700, 'stock_quantity' => 5, 'is_published' => true]);
        $healthy->images()->create(['path' => $healthyImgFile, 'is_primary' => true, 'health_status' => 'ok']);

        try {
            // health=image_issues catches BOTH 0-row noImg and brokenImg (previously missed!)
            $this->get('/admin/products?health=image_issues')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('summary.image_issues', 2)
                    ->has('products.data', 2));

            $this->get('/admin/products?image_status=broken_image')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->has('products.data', 1)
                    ->where('products.data.0.id', $brokenImg->id)
                    ->where('products.data.0.image_health.status', 'broken'));

            $this->get('/admin/products?image_status=external_unmirrored')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->has('products.data', 1)
                    ->where('products.data.0.id', $brokenImg->id));

            // CSV export includes Image Health and Primary Image Path columns
            $csvResponse = $this->get('/admin/products/export?health=image_issues')->assertOk();
            $csvContent = $csvResponse->streamedContent();
            $this->assertStringContainsString('Image Health', $csvContent);
            $this->assertStringContainsString('https://cdn.example.com/404.png', $csvContent);

            // RBAC: products.view cannot run POST /admin/products/audit-images (403); products.edit succeeds
            $viewOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view']]);
            $this->actingAs($viewOnly)->post('/admin/products/audit-images')->assertForbidden();

            $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.edit']]);
            $this->actingAs($editor)->post('/admin/products/audit-images', ['verify_remote' => false])->assertRedirect();

            // /admin/media?filter=broken filters broken images
            $this->actingAs(User::factory()->create(['role' => 'admin']))
                ->get('/admin/media?filter=broken')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->has('images.data', 1)
                    ->where('images.data.0.health_status', 'remote_error'));
        } finally {
            if (is_file(public_path($healthyImgFile))) unlink(public_path($healthyImgFile));
        }
    }

    public function test_wishlist_resolve_endpoint_and_authenticated_sync_work_and_suggestions_backfill_globally(): void
    {
        $winter = Category::create(['name' => 'Winter', 'slug' => 'winter', 'is_active' => true, 'show_in_menu' => true]);
        $watches = Category::create(['name' => 'Watches', 'slug' => 'watches', 'is_active' => true, 'show_in_menu' => true]);
        $watch = Product::create(['category_id' => $watches->id, 'name' => 'Classic Watch', 'slug' => 'classic-watch', 'regular_price' => 1500, 'stock_quantity' => 4, 'is_published' => true]);
        $draft = Product::create(['category_id' => $watches->id, 'name' => 'Draft Watch', 'slug' => 'draft-watch', 'regular_price' => 1200, 'stock_quantity' => 2, 'is_published' => false]);

        // Public resolve returns live published items only (excludes draft)
        $resolved = $this->getJson('/api/wishlist/resolve?ids='.$watch->id.','.$draft->id)
            ->assertOk()
            ->json();
        $this->assertCount(1, $resolved['items']);
        $this->assertSame($watch->id, $resolved['items'][0]['id']);

        // Searching "watch" while on "winter" PDP backfills global matches cleanly instead of returning empty []
        $suggest = $this->getJson('/search/suggestions?q=watch&category=winter')
            ->assertOk()
            ->json();
        $this->assertCount(1, $suggest['products']);
        $this->assertSame($watch->id, $suggest['products'][0]['id']);
        $this->assertFalse($suggest['products'][0]['in_category']);

        // Authenticated wishlist toggle & clear persist in wishlist_items
        $customer = User::factory()->create(['role' => 'customer', 'is_active' => true]);
        $this->actingAs($customer)
            ->postJson('/wishlist/toggle', ['product_id' => $watch->id])
            ->assertOk()
            ->assertJson(['saved' => true, 'count' => 1]);
        $this->actingAs($customer)
            ->deleteJson('/wishlist/clear')
            ->assertOk()
            ->assertJson(['cleared' => true, 'count' => 0]);
    }

    public function test_incremental_json_audit_prioritizes_pending_rows_uses_cursor_pagination_and_exposes_can_view_media(): void
    {
        $category = Category::create(['name' => 'Audit Apparel', 'slug' => 'audit-apparel']);
        $healthyFile = 'uploads/products/audit-ok-'.bin2hex(random_bytes(4)).'.png';
        if (! is_dir(public_path('uploads/products'))) {
            mkdir(public_path('uploads/products'), 0775, true);
        }
        $bmp = imagecreatetruecolor(64, 64);
        imagepng($bmp, public_path($healthyFile));
        imagedestroy($bmp);

        try {
            $alreadyOk = Product::create(['category_id' => $category->id, 'name' => 'Already OK Item', 'regular_price' => 500, 'stock_quantity' => 5, 'is_published' => true]);
            $alreadyOk->images()->create([
                'path' => $healthyFile,
                'is_primary' => true,
                'health_status' => 'ok',
                'health_checked_at' => now()->subDay(),
            ]);

            $pendingMissing = Product::create(['category_id' => $category->id, 'name' => 'Pending Missing Item', 'regular_price' => 600, 'stock_quantity' => 5, 'is_published' => true]);
            $imgMissing = $pendingMissing->images()->create([
                'path' => 'uploads/products/missing-'.bin2hex(random_bytes(4)).'.jpg',
                'is_primary' => true,
            ]);

            $pendingValid = Product::create(['category_id' => $category->id, 'name' => 'Pending Valid Item', 'regular_price' => 700, 'stock_quantity' => 5, 'is_published' => true]);
            $imgValid = $pendingValid->images()->create([
                'path' => $healthyFile,
                'is_primary' => true,
            ]);

            $viewNoMedia = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view']]);
            $this->actingAs($viewNoMedia)->get('/admin/products')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page->where('canViewMedia', false));

            $editorWithMedia = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.edit', 'media.view']]);
            $this->actingAs($editorWithMedia)->get('/admin/products')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page->where('canViewMedia', true));

            // Pending scope skips already-checked OK image and processes batch 1 (limit=1 -> remaining=1)
            $batch1 = $this->actingAs($editorWithMedia)
                ->postJson('/admin/products/audit-images', [
                    'verify_remote' => false,
                    'repair' => false,
                    'scope' => 'pending',
                    'after_id' => 0,
                    'limit' => 1,
                ])
                ->assertOk()
                ->json();

            $this->assertSame(1, $batch1['checked']);
            $this->assertSame(1, $batch1['broken']);
            $this->assertSame(1, $batch1['remaining']);
            $this->assertSame($imgMissing->id, $batch1['next_after_id']);
            $this->assertSame('missing_file', $imgMissing->fresh()->health_status);

            // Batch 2 advances past cursor and completes remaining pending image
            $batch2 = $this->actingAs($editorWithMedia)
                ->postJson('/admin/products/audit-images', [
                    'verify_remote' => false,
                    'repair' => false,
                    'scope' => 'pending',
                    'after_id' => $batch1['next_after_id'],
                    'limit' => 10,
                ])
                ->assertOk()
                ->json();

            $this->assertSame(1, $batch2['checked']);
            $this->assertSame(1, $batch2['ok']);
            $this->assertSame(0, $batch2['remaining']);
            $this->assertSame('ok', $imgValid->fresh()->health_status);
        } finally {
            if (is_file(public_path($healthyFile))) {
                unlink(public_path($healthyFile));
            }
        }
    }

    public function test_uploading_new_image_to_broken_image_product_promotes_primary_clears_broken_images_and_marks_ok(): void
    {
        $category = Category::create(['name' => 'Replace Apparel', 'slug' => 'replace-apparel']);
        $product = Product::create([
            'category_id' => $category->id,
            'name' => 'Broken Primary Shirt',
            'regular_price' => 850,
            'stock_quantity' => 4,
            'is_published' => true,
        ]);
        $broken = $product->images()->create([
            'path' => 'https://cdn.example.com/missing-404.jpg',
            'is_primary' => true,
            'health_status' => 'remote_error',
            'health_error' => 'Image fetch failed (HTTP 404).',
        ]);

        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.edit']]);
        $viewOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view']]);

        // Edit page exposes broken image attribution
        $this->actingAs($editor)->get("/admin/products/{$product->id}/edit")
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('product.images.0.is_broken', true)
                ->where('product.images.0.health_status', 'remote_error')
                ->where('product.images.0.health_error', 'Image fetch failed (HTTP 404).'));

        $bmp = imagecreatetruecolor(80, 80);
        ob_start();
        imagepng($bmp);
        $pngBytes = (string) ob_get_clean();
        imagedestroy($bmp);
        $b64 = 'data:image/png;base64,'.base64_encode($pngBytes);

        $savedPath = null;
        try {
            $this->actingAs($editor)->put("/admin/products/{$product->id}", [
                'category_id' => $category->id,
                'name' => 'Broken Primary Shirt',
                'regular_price' => 850,
                'stock_quantity' => 4,
                'product_type' => 'simple',
                'images_b64' => [$b64],
                'images_name' => ['replacement.png'],
                'make_uploaded_primary' => true,
                'replace_broken_images' => true,
            ])->assertRedirect()->assertSessionHasNoErrors();

            $freshImages = $product->fresh()->images()->get();
            $this->assertCount(1, $freshImages);
            $uploaded = $freshImages->first();
            $this->assertNotSame($broken->id, $uploaded->id);
            $this->assertTrue((bool) $uploaded->is_primary);
            $this->assertSame('ok', $uploaded->health_status);
            $savedPath = public_path(ltrim($uploaded->path, '/'));
            $this->assertFileExists($savedPath);

            // Product is no longer flagged under ?health=image_issues
            $this->actingAs($editor)->get('/admin/products?health=image_issues')
                ->assertOk()
                ->assertInertia(fn (Assert $page) => $page
                    ->where('summary.image_issues', 0)
                    ->has('products.data', 0));

            // Manual primary promotion works with products.edit and rejects products.view
            $second = $product->images()->create([
                'path' => $uploaded->path,
                'is_primary' => false,
                'health_status' => 'ok',
            ]);
            $this->actingAs($viewOnly)->patch("/admin/products/{$product->id}/images/{$second->id}/primary")->assertForbidden();
            $this->actingAs($editor)->patch("/admin/products/{$product->id}/images/{$second->id}/primary")
                ->assertRedirect()
                ->assertSessionHasNoErrors();
            $this->assertTrue((bool) $second->fresh()->is_primary);
            $this->assertFalse((bool) $uploaded->fresh()->is_primary);
        } finally {
            if ($savedPath && is_file($savedPath)) {
                @unlink($savedPath);
            }
        }
    }

    public function test_audit_images_supports_unchecked_and_issues_scopes_and_mixed_remote_budget(): void
    {
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.edit']]);
        $product = $this->product(['name' => 'Mixed Audit Product']);

        $localRel = '/uploads/test-audit-ok-' . uniqid() . '.png';
        $localAbs = public_path(ltrim($localRel, '/'));
        if (!is_dir(dirname($localAbs))) {
            mkdir(dirname($localAbs), 0775, true);
        }
        $localBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');
        file_put_contents($localAbs, $localBytes);

        try {
            $this->partialMock(\App\Services\StorefrontImageService::class, function ($mock) {
                $mock->shouldReceive('optimized')->andReturn('/uploads/mock-optimized.webp');
            });

            // Already-checked OK and already-flagged remote_error images should be skipped by scope=unchecked
            $alreadyOk = $product->images()->create([
                'path' => $localRel,
                'is_primary' => true,
                'health_status' => 'ok',
                'health_checked_at' => now(),
            ]);
            $alreadyRemoteErr = $product->images()->create([
                'path' => 'https://cdn.example.test/already-broken.jpg',
                'is_primary' => false,
                'health_status' => 'remote_error',
                'health_checked_at' => now(),
            ]);

            // Pending local OK + 2 pending remote images to test mixed remote_limit=1 stopping cleanly
            $pendingLocal = $product->images()->create([
                'path' => $localRel,
                'is_primary' => false,
                'health_status' => 'pending',
                'health_checked_at' => null,
            ]);
            $pendingRemote1 = $product->images()->create([
                'path' => 'https://cdn.example.test/pending-1.jpg',
                'is_primary' => false,
                'health_status' => 'pending',
                'health_checked_at' => null,
            ]);
            $pendingRemote2 = $product->images()->create([
                'path' => 'https://cdn.example.test/pending-2.jpg',
                'is_primary' => false,
                'health_status' => 'pending',
                'health_checked_at' => null,
            ]);

            // 1) scope=unchecked with verify_remote=true and remote_limit=1 checks pendingLocal + pendingRemote1, then stops early before pendingRemote2
            $res1 = $this->actingAs($editor)
                ->postJson('/admin/products/audit-images', [
                    'verify_remote' => true,
                    'repair' => false,
                    'scope' => 'unchecked',
                    'after_id' => 0,
                    'limit' => 80,
                    'remote_limit' => 1,
                ])
                ->assertOk()
                ->json();

            $this->assertSame(2, $res1['checked']);
            $this->assertSame(2, $res1['ok']);
            $this->assertSame(0, $res1['broken']);
            $this->assertSame(1, $res1['remote_fetched']);
            $this->assertSame(1, $res1['remaining']);
            $this->assertTrue((bool) $res1['stopped_early']);
            $this->assertSame($pendingRemote1->id, $res1['next_after_id']);
            $this->assertSame('remote_error', $alreadyRemoteErr->fresh()->health_status);
            $this->assertSame('ok', $pendingLocal->fresh()->health_status);
            $this->assertSame('ok', $pendingRemote1->fresh()->health_status);
            $this->assertSame('pending', $pendingRemote2->fresh()->health_status);

            // 2) Resuming scope=unchecked finishes pendingRemote2 and skips alreadyOk + alreadyRemoteErr
            $res2 = $this->actingAs($editor)
                ->postJson('/admin/products/audit-images', [
                    'verify_remote' => true,
                    'repair' => false,
                    'scope' => 'unchecked',
                    'after_id' => $res1['next_after_id'],
                    'limit' => 80,
                    'remote_limit' => 1,
                ])
                ->assertOk()
                ->json();

            $this->assertSame(1, $res2['checked']);
            $this->assertSame(1, $res2['ok']);
            $this->assertSame(0, $res2['remaining']);
            $this->assertSame('ok', $pendingRemote2->fresh()->health_status);

            // 3) scope=issues only re-audits alreadyRemoteErr (broken) and skips ok rows
            $resIssues = $this->actingAs($editor)
                ->postJson('/admin/products/audit-images', [
                    'verify_remote' => true,
                    'repair' => false,
                    'scope' => 'issues',
                    'after_id' => 0,
                    'limit' => 80,
                    'remote_limit' => 10,
                ])
                ->assertOk()
                ->json();

            $this->assertSame(1, $resIssues['checked']);
            $this->assertSame(1, $resIssues['ok']);
            $this->assertSame(0, $resIssues['broken']);
            $this->assertSame('ok', $alreadyRemoteErr->fresh()->health_status);
            $this->assertSame('ok', $alreadyOk->fresh()->health_status);
        } finally {
            if (is_file($localAbs)) {
                @unlink($localAbs);
            }
        }
    }

    public function test_upload_images_endpoint_and_product_save_surface_explicit_errors_and_isolate_cleanup_failures(): void
    {
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view']]);
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['products.view', 'products.edit']]);

        $product = $this->product(['name' => 'Upload Guard Product', 'stock_quantity' => 5]);
        ProductImage::create([
            'product_id' => $product->id,
            'path' => '../unsafe\\broken\\path.jpg',
            'is_primary' => true,
            'position' => 0,
            'health_status' => 'broken_missing_file',
            'health_error' => 'Original missing',
        ]);

        // 1) Fail-closed permission & empty upload validation
        $this->actingAs($viewer)
            ->postJson("/admin/products/{$product->id}/images", [])
            ->assertForbidden();

        $this->actingAs($editor)
            ->postJson("/admin/products/{$product->id}/images", [])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['images']);

        // 2) Direct MediaLifecycleService call on traversal/backslash path must never throw
        app(MediaLifecycleService::class)->release('../unsafe\\broken\\path.jpg');

        // 3) Replacing broken image with valid PNG base64 succeeds without Flysystem cleanup 500
        $pngB64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
        $uploadedPath = null;
        try {
            $res = $this->actingAs($editor)
                ->postJson("/admin/products/{$product->id}/images", [
                    'images_b64' => [$pngB64],
                    'images_name' => ['replacement.png'],
                    'make_uploaded_primary' => true,
                    'replace_broken_images' => true,
                ])
                ->assertOk()
                ->json();

            $this->assertSame('1 image(s) uploaded and saved.', $res['message']);
            $this->assertCount(1, $res['images']);
            $this->assertTrue($res['images'][0]['is_primary']);
            $this->assertSame('ok', $res['images'][0]['health_status']);
            $this->assertFalse($res['images'][0]['is_broken']);
            $uploadedPath = $res['images'][0]['path'] ?? null;

            // 4) Unexpected save exception maps to explicit actionable 422 message with ref code
            $this->mock(InventoryStockService::class, function ($mock): void {
                $mock->shouldReceive('recordProductEdit')
                    ->once()
                    ->andThrow(new \RuntimeException('Simulated disk full error'));
            });

            $err = $this->actingAs($editor)
                ->putJson("/admin/products/{$product->id}", [
                    'name' => $product->name,
                    'category_id' => $product->category_id,
                    'regular_price' => 500,
                    'stock_quantity' => 5,
                ])
                ->assertStatus(422)
                ->json();

            $msg = (string) ($err['errors']['images'][0] ?? '');
            $this->assertStringContainsString('Unable to update product:', $msg);
            $this->assertStringContainsString('Server disk space is full', $msg);
            $this->assertMatchesRegularExpression('/Ref: #[0-9A-F]{6}/', $msg);
        } finally {
            if (is_string($uploadedPath) && str_starts_with($uploadedPath, '/uploads/')) {
                $abs = public_path(ltrim($uploadedPath, '/'));
                if (is_file($abs)) {
                    @unlink($abs);
                }
            }
        }
    }
}
