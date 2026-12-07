<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\LandingPage;
use App\Models\Product;
use App\Models\User;
use App\Support\LandingPageDesigns;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class LandingPageAdminTest extends TestCase
{
    use RefreshDatabase;

    private array $cleanupDirs = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    protected function tearDown(): void
    {
        foreach ($this->cleanupDirs as $dir) {
            if (is_dir($dir)) {
                File::deleteDirectory($dir);
            }
        }
        parent::tearDown();
    }

    #[Test]
    public function index_supports_multi_token_search_filters_summary_sourced_stock_and_public_url(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $category = Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true, 'show_in_menu' => true]);

        $sourcedProd = Product::create([
            'name' => '100% Silk Abaya',
            'sku' => 'ABY-100',
            'category_id' => $category->id,
            'regular_price' => 2400,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 4,
            'is_published' => true,
        ]);

        $unpubProd = Product::create([
            'name' => 'Draft Scarf',
            'sku' => 'SCF-01',
            'category_id' => $category->id,
            'regular_price' => 650,
            'stock_quantity' => 0,
            'sourced_stock_quantity' => 0,
            'is_published' => false,
        ]);

        $liveNuraya = LandingPage::create([
            'title' => 'Beta Silk Offer',
            'slug' => 'beta-silk-offer',
            'design' => 'nuraya',
            'product_id' => $sourcedProd->id,
            'is_active' => true,
            'content' => LandingPageDesigns::defaults('nuraya'),
        ]);

        $draftCampaign = LandingPage::create([
            'title' => 'Alpha Scarf Launch',
            'slug' => 'alpha-scarf-launch',
            'design' => 'campaign',
            'product_id' => $unpubProd->id,
            'is_active' => false,
            'content' => LandingPageDesigns::defaults('campaign'),
        ]);

        // Escaped '%' multi-token search + sourced stock + public_url verification
        $this->actingAs($admin)
            ->get('/admin/landing-pages?q='.urlencode('100% ABY-100').'&product_status=in_stock')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('pages.data', 1)
                ->where('pages.data.0.id', $liveNuraya->id)
                ->where('pages.data.0.public_url', '/lp/beta-silk-offer')
                ->where('summary.total', 2)
                ->where('summary.published', 1)
                ->where('summary.draft', 1)
                ->where('summary.needs_attention', 1)
                ->where('summary.by_design.nuraya', 1)
                ->where('summary.by_design.campaign', 1));

        // #id search + draft filter + ?preview=1 public_url + unpublished product filter
        $this->actingAs($admin)
            ->get('/admin/landing-pages?q='.urlencode('#'.$draftCampaign->id).'&status=draft&product_status=unpublished')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('pages.data', 1)
                ->where('pages.data.0.id', $draftCampaign->id)
                ->where('pages.data.0.public_url', '/lp/alpha-scarf-launch?preview=1'));

        // Design filter + alphabetical sort
        $this->actingAs($admin)
            ->get('/admin/landing-pages?sort=title_asc')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('pages.data', 2)
                ->where('pages.data.0.id', $draftCampaign->id)
                ->where('pages.data.1.id', $liveNuraya->id));

        $this->actingAs($admin)
            ->get('/admin/landing-pages?design=nuraya')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('pages.data', 1)
                ->where('pages.data.0.id', $liveNuraya->id));
    }

    #[Test]
    public function rbac_capabilities_draft_preview_security_and_post_only_creation(): void
    {
        $category = Category::create(['name' => 'General', 'slug' => 'general', 'is_active' => true, 'show_in_menu' => true]);
        $product = Product::create([
            'name' => 'Campaign Product',
            'category_id' => $category->id,
            'regular_price' => 990,
            'stock_quantity' => 5,
            'is_published' => true,
        ]);

        $draft = LandingPage::create([
            'title' => 'Private Draft',
            'slug' => 'private-draft',
            'design' => 'product',
            'product_id' => $product->id,
            'is_active' => false,
            'content' => LandingPageDesigns::defaults('product'),
        ]);

        // Unrelated staff without landing_pages.view cannot preview inactive drafts
        $bannerViewer = User::factory()->create(['role' => 'staff', 'permissions' => ['banners.view']]);
        $this->actingAs($bannerViewer)->get('/lp/private-draft?preview=1')->assertNotFound();

        // landing_pages.view user can preview inactive draft & sees strict read-only caps
        $lpViewer = User::factory()->create(['role' => 'staff', 'permissions' => ['landing_pages.view']]);
        $this->actingAs($lpViewer)->get('/lp/private-draft?preview=1')->assertOk();

        $this->actingAs($lpViewer)->get('/admin/landing-pages')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canViewProducts', false));

        $this->actingAs($lpViewer)->get('/admin/landing-pages/create')->assertForbidden();
        $this->actingAs($lpViewer)->post('/admin/landing-pages', ['design' => 'campaign'])->assertForbidden();
        $this->actingAs($lpViewer)->patch('/admin/landing-pages/'.$draft->id.'/toggle')->assertForbidden();
        $this->actingAs($lpViewer)->post('/admin/landing-pages/'.$draft->id.'/duplicate')->assertForbidden();
        $this->actingAs($lpViewer)->patch('/admin/landing-pages/bulk-status', ['ids' => [$draft->id], 'bulk_action' => 'publish'])->assertForbidden();
        $this->actingAs($lpViewer)->delete('/admin/landing-pages/bulk-delete', ['ids' => [$draft->id]])->assertForbidden();

        // GET /admin/landing-pages/create?design=campaign does NOT mutate DB (safe for Testing Mode)
        $creator = User::factory()->create(['role' => 'staff', 'permissions' => ['landing_pages.view', 'landing_pages.add']]);
        $this->actingAs($creator)->get('/admin/landing-pages/create?design=campaign')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('choosingDesign', true)
                ->where('preselectedDesign', 'campaign')
                ->where('canAdd', true)
                ->where('canEdit', false));

        $this->assertDatabaseCount('landing_pages', 1);

        // POST /admin/landing-pages creates Draft and redirects to edit
        $response = $this->actingAs($creator)->post('/admin/landing-pages', ['design' => 'campaign']);
        $this->assertDatabaseCount('landing_pages', 2);
        $created = LandingPage::where('id', '!=', $draft->id)->firstOrFail();
        $this->assertFalse((bool) $created->is_active);
        $response->assertRedirect(route('admin.landing-pages.edit', $created));
    }

    #[Test]
    public function duplicate_bulk_actions_and_upload_cleanup_on_delete(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $category = Category::create(['name' => 'Books', 'slug' => 'books', 'is_active' => true, 'show_in_menu' => true]);
        $product = Product::create([
            'name' => 'Masterpiece Bundle',
            'category_id' => $category->id,
            'regular_price' => 699,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);

        $page = LandingPage::create([
            'title' => 'Winning Offer',
            'slug' => 'winning-offer',
            'design' => 'campaign',
            'product_id' => $product->id,
            'is_active' => true,
            'content' => LandingPageDesigns::defaults('campaign'),
        ]);

        $srcRel = 'uploads/landing/'.$page->id.'/hero.jpg';
        $srcAbs = public_path($srcRel);
        File::ensureDirectoryExists(dirname($srcAbs));
        file_put_contents($srcAbs, 'fake-image-bytes');
        $this->cleanupDirs[] = dirname($srcAbs);

        $content = $page->content;
        $content['hero_image'] = $srcRel;
        $page->update(['content' => $content]);

        // Duplicate creates isolated upload copy
        $dupResponse = $this->actingAs($admin)->post('/admin/landing-pages/'.$page->id.'/duplicate');
        $copy = LandingPage::where('id', '!=', $page->id)->firstOrFail();
        $dupResponse->assertRedirect(route('admin.landing-pages.edit', $copy));
        $this->assertFalse((bool) $copy->is_active);

        $copyRel = 'uploads/landing/'.$copy->id.'/hero.jpg';
        $copyAbs = public_path($copyRel);
        $this->cleanupDirs[] = dirname($copyAbs);
        $this->assertSame($copyRel, $copy->content['hero_image'] ?? null);
        $this->assertTrue(is_file($copyAbs));

        // Bulk publish & draft toggle
        $this->actingAs($admin)->patch('/admin/landing-pages/bulk-status', [
            'ids' => [$copy->id],
            'bulk_action' => 'publish',
        ])->assertSessionHasNoErrors();
        $this->assertTrue((bool) $copy->fresh()->is_active);

        $this->actingAs($admin)->patch('/admin/landing-pages/bulk-status', [
            'ids' => [$page->id, $copy->id],
            'bulk_action' => 'draft',
        ])->assertSessionHasNoErrors();
        $this->assertFalse((bool) $page->fresh()->is_active);
        $this->assertFalse((bool) $copy->fresh()->is_active);

        // Bulk delete removes DB rows AND cleans up uploaded files/directories
        $this->actingAs($admin)->delete('/admin/landing-pages/bulk-delete', [
            'ids' => [$page->id, $copy->id],
        ])->assertSessionHasNoErrors();

        $this->assertDatabaseCount('landing_pages', 0);
        $this->assertFalse(is_file($srcAbs));
        $this->assertFalse(is_file($copyAbs));
    }
}
