<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\Product;
use App\Models\User;
use App\Services\CategoryHierarchyService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class CategoryHierarchyWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    private function tree(): array
    {
        $root = Category::create(['name' => 'Electronics', 'slug' => 'electronics']);
        $child = Category::create(['name' => 'Audio', 'slug' => 'audio', 'parent_id' => $root->id]);
        $leaf = Category::create(['name' => 'Earbuds', 'slug' => 'earbuds', 'parent_id' => $child->id]);

        return [$root, $child, $leaf];
    }

    private function product(Category $category): Product
    {
        return Product::create(['name' => $category->name.' product', 'category_id' => $category->id, 'regular_price' => 100, 'stock_quantity' => 2, 'is_published' => true]);
    }

    private function admin(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));
    }

    public function test_every_layer_is_browsable_with_its_own_products_and_descendants(): void
    {
        [$root, $child, $leaf] = $this->tree();
        foreach ([$root, $child, $leaf] as $category) {
            $this->product($category);
        }
        foreach ([[$root, 3], [$child, 2], [$leaf, 1]] as [$category, $total]) {
            $this->get('/category/'.$category->slug)->assertOk()->assertInertia(fn (Assert $page) => $page
                ->where('activeCategory.id', $category->id)->where('products.total', $total));
        }
        $this->get('/category/audio')->assertInertia(fn (Assert $page) => $page
            ->where('categoryPath.0.slug', 'electronics')->where('categoryPath.1.slug', 'audio')
            ->has('browseCategories', 1)->where('browseCategories.0.slug', 'earbuds'));
        $this->get('/category/earbuds')->assertInertia(fn (Assert $page) => $page
            ->has('categoryPath', 3)->has('browseCategories', 0));
    }

    public function test_inactive_branch_is_not_browsable_or_counted_but_menu_hidden_active_branch_keeps_products_in_parent(): void
    {
        [$root, $child, $leaf] = $this->tree();
        $this->product($root);
        $this->product($leaf);
        $child->update(['show_in_menu' => false]);
        $this->get('/category/electronics')->assertInertia(fn (Assert $page) => $page
            ->where('products.total', 2)->where('filterCategories.0.products_count', 2)->has('browseCategories', 0));
        $this->get('/category/earbuds')->assertOk();
        $child->update(['is_active' => false]);
        $this->get('/category/earbuds')->assertNotFound();
        $this->get('/category/electronics')->assertInertia(fn (Assert $page) => $page
            ->where('products.total', 1)->where('filterCategories.0.products_count', 1));
    }

    public function test_admin_can_create_all_three_levels_and_assign_products_to_each(): void
    {
        $this->admin();
        $parent = null;
        foreach (['Main', 'Sub', 'Sub sub'] as $index => $name) {
            $this->post('/admin/categories', ['name' => $name, 'parent_id' => $parent?->id, 'is_active' => true, 'show_in_menu' => true])->assertSessionHasNoErrors();
            $parent = Category::where('name', $name)->firstOrFail();
            $this->post('/admin/products', ['name' => $name.' item', 'category_id' => $parent->id, 'regular_price' => 100, 'stock_quantity' => 2])->assertSessionHasNoErrors();
            $this->assertDatabaseHas('products', ['name' => $name.' item', 'category_id' => $parent->id]);
        }
        $this->get('/admin/products/create')->assertInertia(fn (Assert $page) => $page
            ->where('categories.2.depth', 3)->where('categories.2.label', 'Main / Sub / Sub sub'));
    }

    public function test_admin_category_thumbnails_use_a_small_cached_variant(): void
    {
        $this->admin();
        $category = Category::create([
            'name' => 'Thumbnail category',
            'slug' => 'thumbnail-category',
            'image' => 'uploads/categories/example.jpg',
        ]);

        $this->get('/admin/categories')->assertInertia(fn (Assert $page) => $page
            ->where('categories.0.image_url', route('admin.categories.image', ['category' => $category->id, 'width' => 160])));

        $this->get('/admin/categories/'.$category->id.'/image/120')->assertNotFound();
    }

    public function test_home_sections_roll_up_descendants_and_product_breadcrumbs_show_the_full_path(): void
    {
        [$root, $child, $leaf] = $this->tree();
        $product = $this->product($leaf);
        $this->get('/')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('featuredCategories', 1)->where('featuredCategories.0.products_count', 1)
            ->has('templateTwoCategorySections', 1)->where('templateTwoCategorySections.0.products.0.id', $product->id));
        $this->get('/home/category-products/load-more?category_id='.$root->id)->assertOk()->assertJsonPath('products.0.id', $product->id);
        $this->get('/product/'.$product->url_key)->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('categoryPath', 3)->where('categoryPath.2.slug', 'earbuds'));
    }

    public function test_self_parent_cycles_fourth_level_and_moves_that_deepen_a_subtree_are_rejected(): void
    {
        $this->admin();
        [$root, $child, $leaf] = $this->tree();
        foreach ([$root->id, $child->id, $leaf->id] as $parentId) {
            $this->put('/admin/categories/'.$root->id, ['name' => $root->name, 'parent_id' => $parentId])->assertSessionHasErrors('parent_id');
        }
        $this->post('/admin/categories', ['name' => 'Fourth level', 'parent_id' => $leaf->id])->assertSessionHasErrors('parent_id');
        $other = Category::create(['name' => 'Other', 'slug' => 'other']);
        $this->put('/admin/categories/'.$root->id, ['name' => $root->name, 'parent_id' => $other->id])->assertSessionHasErrors('parent_id');
        $this->assertDatabaseHas('categories', ['id' => $root->id, 'parent_id' => null]);
        $this->get('/admin/categories/'.$root->id.'/edit')->assertInertia(fn (Assert $page) => $page->has('parents', 0));
    }

    public function test_moving_a_valid_branch_updates_paths_and_browsing(): void
    {
        $this->admin();
        [$root, $child, $leaf] = $this->tree();
        $product = $this->product($leaf);
        $other = Category::create(['name' => 'Other', 'slug' => 'other']);
        $this->put('/admin/categories/'.$child->id, ['name' => 'Audio', 'parent_id' => $other->id, 'is_active' => true, 'show_in_menu' => true])->assertSessionHasNoErrors();
        $this->get('/category/electronics')->assertInertia(fn (Assert $page) => $page->where('products.total', 0));
        $this->get('/category/other')->assertInertia(fn (Assert $page) => $page->where('products.total', 1)->where('products.data.0.id', $product->id));
        $this->get('/category/earbuds')->assertInertia(fn (Assert $page) => $page->where('categoryPath.0.slug', 'other'));
    }

    public function test_category_delete_cannot_cascade_delete_products_or_detach_children(): void
    {
        $this->admin();
        [$root, $child, $leaf] = $this->tree();
        $product = $this->product($leaf);
        $this->delete('/admin/categories/'.$root->id)->assertSessionHasErrors('category');
        $this->delete('/admin/categories/'.$leaf->id)->assertSessionHasErrors('category');
        $empty = Category::create(['name' => 'Empty', 'slug' => 'empty']);
        $this->post('/admin/categories/bulk', ['ids' => [$leaf->id, $empty->id], 'bulk_action' => 'delete'])->assertSessionHasErrors('category');
        $this->assertDatabaseHas('products', ['id' => $product->id]);
        $this->assertDatabaseHas('categories', ['id' => $empty->id]);
        $this->delete('/admin/categories/'.$empty->id)->assertSessionHasNoErrors();
        $this->assertDatabaseMissing('categories', ['id' => $empty->id]);
    }

    public function test_admin_branch_filter_includes_descendants_and_leaf_filter_is_exact(): void
    {
        $this->admin();
        [$root, $child, $leaf] = $this->tree();
        foreach ([$root, $child, $leaf] as $category) {
            $this->product($category);
        }
        $this->get('/admin/products?category='.$root->id)->assertInertia(fn (Assert $page) => $page->where('products.total', 3));
        $this->get('/admin/products?category='.$leaf->id)->assertInertia(fn (Assert $page) => $page->where('products.total', 1));
        $this->get('/admin/categories/create?parent_id='.$child->id)->assertInertia(fn (Assert $page) => $page->where('category.parent_id', $child->id));
    }

    public function test_product_counts_use_two_queries_and_options_tolerate_legacy_cycles(): void
    {
        [$root, $child, $leaf] = $this->tree();
        $this->product($leaf);
        DB::enableQueryLog();
        DB::flushQueryLog();
        $tree = Category::storefrontFilterTree();
        $this->assertCount(2, DB::getQueryLog());
        DB::disableQueryLog();
        $this->assertSame(1, $tree[0]['products_count']);
        $this->assertSame(1, $tree[0]['children'][0]['children'][0]['products_count']);
        $root->update(['parent_id' => $leaf->id]);
        $options = app(CategoryHierarchyService::class)->options();
        $this->assertCount(3, $options);
        $this->assertFalse($options[0]['hierarchy_valid']);
        $this->assertSame([], Category::storefrontMenuTree());
    }

    public function test_categories_search_filters_toggle_menu_bulk_save_and_new_and_rbac(): void
    {
        [$root, $child, $leaf] = $this->tree();
        $leaf->update(['is_active' => false, 'show_in_menu' => false]);
        $other = Category::create(['name' => 'Sports', 'slug' => 'sports', 'is_active' => true, 'show_in_menu' => true]);
        $this->product($other);

        $viewOnly = User::factory()->create(['role' => 'staff', 'permissions' => ['categories.view']]);
        $this->actingAs($viewOnly)->get('/admin/categories')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canReorder', false)
                ->where('canViewProducts', false)
                ->where('summary.total', 4)
                ->where('summary.roots', 2)
                ->where('summary.active', 3)
                ->where('summary.hidden', 1)
                ->where('summary.empty', 3));

        $this->patch('/admin/categories/'.$leaf->id.'/toggle', ['is_active' => true])->assertForbidden();
        $this->post('/admin/categories/bulk', ['ids' => [$leaf->id], 'bulk_action' => 'show_in_menu'])->assertForbidden();

        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['categories.view', 'categories.edit']]);
        $this->actingAs($editor)->get('/admin/categories/'.$leaf->id.'/edit')
            ->assertOk()->assertInertia(fn (Assert $page) => $page->where('canDelete', false));
        $this->patch('/admin/categories/'.$leaf->id.'/toggle', ['is_active' => true])->assertSessionHasNoErrors();
        $this->assertTrue($leaf->fresh()->is_active);
        $this->post('/admin/categories/bulk', ['ids' => [$leaf->id], 'bulk_action' => 'show_in_menu'])->assertSessionHasNoErrors();
        $this->assertTrue($leaf->fresh()->show_in_menu);

        $this->admin();
        $this->get('/admin/categories?q=Earbuds')->assertOk()->assertInertia(fn (Assert $page) => $page->has('categories', 1)->where('categories.0.id', $leaf->id));
        $this->get('/admin/categories?depth=2')->assertOk()->assertInertia(fn (Assert $page) => $page->has('categories', 1)->where('categories.0.id', $child->id));
        $this->get('/admin/categories?root_id='.$root->id.'&products=empty')->assertOk()->assertInertia(fn (Assert $page) => $page->has('categories', 3));
        $this->get('/admin/categories?sort=products_desc')->assertOk()->assertInertia(fn (Assert $page) => $page->where('categories.0.id', $other->id));

        $this->post('/admin/categories', ['name' => 'Batch Sub', 'parent_id' => $root->id, 'save_action' => 'save_and_new', 'is_active' => true, 'show_in_menu' => true])
            ->assertRedirect(route('admin.categories.create', ['parent_id' => $root->id]));
    }

    public function test_menu_ordering_rbac_filters_atomic_save_cache_invalidation_and_redirect(): void
    {
        [$root, $child, $leaf] = $this->tree();
        $leaf->update(['is_active' => true, 'show_in_menu' => false, 'menu_order' => 5]);
        $sports = Category::create(['name' => 'Sports', 'slug' => 'sports', 'is_active' => true, 'show_in_menu' => true, 'menu_order' => 20]);
        $root->update(['menu_order' => 10]);

        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['menu_ordering.view']]);
        $this->actingAs($viewer)
            ->get('/admin/categories/ordering')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Categories/Ordering')
                ->where('canEdit', false)
                ->where('canViewCategories', false)
                ->where('canEditCategories', false)
                ->where('canViewProducts', false)
                ->where('summary.total', 4)
                ->where('summary.visible', 3)
                ->where('summary.roots', 2)
                ->where('summary.hidden_menu', 1));

        $this->post('/admin/categories/ordering', ['order' => [['id' => $sports->id, 'menu_order' => 5]]])->assertForbidden();

        // menu_ordering.edit without categories.view filters cleanly & redirects back to ordering (never 403 /categories)
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['menu_ordering.view', 'menu_ordering.edit']]);
        $this->actingAs($editor)
            ->get('/admin/categories/ordering?q=Earbuds&depth=3&visibility=hidden_menu')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canEdit', true)
                ->has('categories', 1)
                ->where('categories.0.id', $leaf->id)
                ->has('allCategories', 4));

        // Duplicate category IDs fail validation without partial updates
        $this->postJson('/admin/categories/ordering', [
            'order' => [
                ['id' => $sports->id, 'menu_order' => 1],
                ['id' => $sports->id, 'menu_order' => 2],
            ],
        ])->assertUnprocessable()->assertJsonValidationErrors('order.0.id');
        $this->assertSame(20, (int) $sports->fresh()->menu_order);

        $cache = app(\App\Services\StorefrontPageCache::class);
        $beforeVersion = $cache->version();

        $this->post('/admin/categories/ordering', [
            'order' => [
                ['id' => $sports->id, 'menu_order' => 5],
                ['id' => $root->id, 'menu_order' => 30],
            ],
            'filters' => ['visibility' => 'visible'],
        ])->assertRedirect(route('admin.categories.ordering', ['visibility' => 'visible']));

        $this->assertGreaterThan($beforeVersion, $cache->version());
        $this->assertSame(5, (int) $sports->fresh()->menu_order);
        $this->assertSame(5, (int) $sports->fresh()->position);

        $menu = Category::storefrontMenuTree();
        $this->assertSame('Sports', $menu[0]['name']);
        $this->assertSame('Electronics', $menu[1]['name']);
    }

    public function test_bottom_homepage_category_sections_render_all_ordered_categories_by_default_and_sync_creating_order(): void
    {
        $positionOnly = Category::create([
            'name' => 'Position Only Category',
            'slug' => 'position-only-category',
            'position' => 42,
            'is_active' => true,
            'show_in_menu' => true,
        ]);
        $this->assertSame(42, (int) $positionOnly->menu_order);

        $orderedNames = [
            "Men's Fashion",
            "Women's Fashion",
            'Kids Zone',
            'Gadgets',
            'Watches',
            'Home & Lifestyle',
            'Foods',
            'Customize & Gift',
            'Winter',
        ];

        $positionOnly->delete();

        foreach ($orderedNames as $idx => $name) {
            $category = Category::create([
                'name' => $name,
                'slug' => \Illuminate\Support\Str::slug($name),
                'menu_order' => $idx + 1,
                'is_active' => true,
                'show_in_menu' => true,
            ]);

            Product::create([
                'category_id' => $category->id,
                'name' => "{$name} Product",
                'slug' => \Illuminate\Support\Str::slug($name).'-item',
                'regular_price' => 500 + $idx,
                'stock_quantity' => 5,
                'is_published' => true,
            ]);
        }

        \App\Models\Setting::put('storefront_template', 'template-2');

        $this->get('/')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/Home')
                ->has('templateTwoCategorySections', 9)
                ->where('templateTwoCategorySections.0.name', "Men's Fashion")
                ->where('templateTwoCategorySections.6.name', 'Foods')
                ->where('templateTwoCategorySections.7.name', 'Customize & Gift')
                ->where('templateTwoCategorySections.8.name', 'Winter'));

        // Explicit admin cap still works when set > 0
        \App\Models\Setting::put('homepage_category_sections_limit', '6');

        $this->get('/')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('templateTwoCategorySections', 6)
                ->where('templateTwoCategorySections.5.name', 'Home & Lifestyle'));

        // Ordering view exposes canViewSettings per role permission
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['menu_ordering.view']]);
        $this->actingAs($viewer)
            ->get('/admin/categories/ordering')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canViewSettings', false));
    }
}
