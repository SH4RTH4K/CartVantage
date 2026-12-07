<?php

namespace Tests\Feature;

use App\Models\Feature;
use App\Models\User;
use App\Services\StorefrontPageCache;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class FeatureAdminTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    #[Test]
    public function index_supports_escaped_multi_token_search_filters_sort_summary_and_top_five_live_ids(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $f1 = Feature::create(['title' => '100% Genuine Express Delivery', 'subtitle' => 'Fast shipping', 'icon' => 'M3 7h11v8H3z', 'position' => 1, 'is_active' => true]);
        $f2 = Feature::create(['title' => 'Easy 7-Day Returns', 'icon' => '🔄', 'position' => 2, 'is_active' => true]);
        $f3 = Feature::create(['title' => '24/7 Support', 'icon' => '<svg viewBox="0 0 24 24"><path d="M1 1h2"/></svg>', 'position' => 3, 'is_active' => true]);
        $f4 = Feature::create(['title' => 'Secure COD', 'icon' => null, 'position' => 4, 'is_active' => true]);
        $f5 = Feature::create(['title' => 'Best Price', 'icon' => '💳', 'position' => 5, 'is_active' => true]);
        $standby = Feature::create(['title' => 'Alpha Standby Perk', 'icon' => '✨', 'position' => 6, 'is_active' => true]);
        $hidden = Feature::create(['title' => 'Hidden Promo', 'subtitle' => 'Weekend only', 'icon' => '<svg><circle cx="12" cy="12" r="5"/></svg>', 'position' => 0, 'is_active' => false]);

        $this->actingAs($admin)
            ->get('/admin/features?q='.urlencode('100% Delivery'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('features', 1)
                ->where('features.0.id', $f1->id)
                ->has('liveIds', 5)
                ->where('summary.total', 7)
                ->where('summary.active', 6)
                ->where('summary.hidden', 1)
                ->where('summary.live_slots', 5));

        // 6th active feature is NOT in top 5 liveIds
        $this->actingAs($admin)
            ->get('/admin/features?icon_type=svg&status=hidden&q='.urlencode('#'.$hidden->id))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('features', 1)
                ->where('features.0.id', $hidden->id)
                ->where('liveIds', [$f1->id, $f2->id, $f3->id, $f4->id, $f5->id]));

        // Title A-Z sort
        $this->actingAs($admin)
            ->get('/admin/features?sort=title_asc&status=active')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('features', 6)
                ->where('features.0.id', $f1->id)); // '100%...' comes before '24/7...' and 'Alpha...'

        // Path icon filter
        $this->actingAs($admin)
            ->get('/admin/features?icon_type=path')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('features', 1)
                ->where('features.0.id', $f1->id));
    }

    #[Test]
    public function svg_xss_sanitization_and_storefront_cache_invalidation(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $cache = app(StorefrontPageCache::class);
        $v0 = $cache->version();

        $this->actingAs($admin)->post('/admin/features', [
            'title' => 'Safe Badge',
            'icon' => '<svg onload="alert(1)" viewBox="0 0 24 24"><script>alert(2)</script><path d="M0 0h24" onclick="evil()"/></svg>',
            'position' => 1,
            'is_active' => true,
        ])->assertRedirect(route('admin.features.index'));

        $feature = Feature::firstOrFail();
        $this->assertStringNotContainsString('onload', (string) $feature->icon);
        $this->assertStringNotContainsString('onclick', (string) $feature->icon);
        $this->assertStringNotContainsString('<script', strtolower((string) $feature->icon));
        $this->assertStringContainsString('<svg', (string) $feature->icon);
        $this->assertStringContainsString('<path', (string) $feature->icon);

        $v1 = $cache->version();
        $this->assertGreaterThan($v0, $v1);

        // Toggle invalidates cache
        $this->actingAs($admin)->patch('/admin/features/'.$feature->id.'/toggle')->assertSessionHasNoErrors();
        $this->assertFalse((bool) $feature->fresh()->is_active);
        $v2 = $cache->version();
        $this->assertGreaterThan($v1, $v2);

        // Bulk activate + delete both invalidate cache
        $this->actingAs($admin)->post('/admin/features/bulk', [
            'ids' => [$feature->id],
            'bulk_action' => 'activate',
        ])->assertSessionHasNoErrors();
        $this->assertTrue((bool) $feature->fresh()->is_active);
        $v3 = $cache->version();
        $this->assertGreaterThan($v2, $v3);

        $this->actingAs($admin)->post('/admin/features/bulk', [
            'ids' => [$feature->id],
            'bulk_action' => 'delete',
        ])->assertSessionHasNoErrors();
        $this->assertDatabaseCount('features', 0);
        $this->assertGreaterThan($v3, $cache->version());
    }

    #[Test]
    public function rbac_enforces_feature_capabilities_and_routes(): void
    {
        $feature = Feature::create(['title' => 'Fast Ship', 'position' => 1, 'is_active' => true]);

        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['features.view']]);
        $this->actingAs($viewer)->get('/admin/features')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false));

        $this->actingAs($viewer)->get('/admin/features/create')->assertForbidden();
        $this->actingAs($viewer)->patch('/admin/features/'.$feature->id.'/toggle')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/features/bulk', ['ids' => [$feature->id], 'bulk_action' => 'deactivate'])->assertForbidden();

        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['features.view', 'features.edit']]);
        $this->actingAs($editor)->get('/admin/features/'.$feature->id.'/edit')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canDelete', false)
                ->where('canViewFeatures', true));

        $this->actingAs($editor)->patch('/admin/features/'.$feature->id.'/toggle')->assertSessionHasNoErrors();
        $this->actingAs($editor)->post('/admin/features/bulk', ['ids' => [$feature->id], 'bulk_action' => 'delete'])->assertForbidden();
        $this->actingAs($editor)->delete('/admin/features/'.$feature->id)->assertForbidden();
    }
}
