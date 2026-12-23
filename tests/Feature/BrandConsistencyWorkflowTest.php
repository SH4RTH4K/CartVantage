<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Models\User;
use App\Services\BrandConsistencyService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class BrandConsistencyWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    public function test_brand_audit_detects_mismatched_legacy_names_and_sync_enforces_rbac(): void
    {
        Setting::putMany([
            'site_name' => 'TAQI LIFE',
            'default_meta_title' => 'SHARTHAK - Online Shopping Marketplace',
            'default_meta_description' => 'SHARTHAK - flash deals and vouchers.',
            'default_meta_keywords' => 'SHARTHAK, marketplace, bangladesh',
            'search_placeholder' => 'Search in SHARTHAK...',
            'header_promo_text' => 'Save more on the SHARTHAK app',
            'mail_from_name' => 'SHARTHAK',
            'contact_email' => 'support@sharthak.com',
            'mail_from_address' => 'no-reply@sharthak.com',
        ]);

        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['settings.view']]);
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['settings.view', 'settings.edit']]);

        // View-only staff sees audit warnings cleanly but cannot trigger brand sync
        $this->actingAs($viewer)
            ->get('/admin/settings?tab=brand')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/Settings')
                ->where('appName', 'CartVantage')
                ->where('brandAudit.site_name', 'TAQI LIFE')
                ->where('brandAudit.site_matches_app', false)
                ->where('brandAudit.is_aligned', false));

        $this->actingAs($viewer)
            ->postJson('/admin/settings/brand/sync', ['mode' => 'app_name'])
            ->assertForbidden();

        // Editor syncs dependent fields to current site_name first
        $this->actingAs($editor)
            ->postJson('/admin/settings/brand/sync', ['mode' => 'site_name'])
            ->assertOk()
            ->assertJsonPath('brand_audit.site_name', 'TAQI LIFE')
            ->assertJsonCount(0, 'brand_audit.conflicts');

        $this->assertSame('TAQI LIFE - Online Shopping Marketplace', Setting::get('default_meta_title'));
        $this->assertSame('Search in TAQI LIFE...', Setting::get('search_placeholder'));
        $this->assertSame('TAQI LIFE', Setting::get('mail_from_name'));

        // Editor unifies everything cleanly to application name (CartVantage)
        $this->actingAs($editor)
            ->postJson('/admin/settings/brand/sync', ['mode' => 'app_name'])
            ->assertOk()
            ->assertJsonPath('brand_audit.is_aligned', true)
            ->assertJsonPath('brand_audit.site_name', 'CartVantage');

        $this->assertSame('CartVantage', Setting::get('site_name'));
        $this->assertSame('CartVantage - Online Shopping Marketplace', Setting::get('default_meta_title'));
        $this->assertSame('Search in CartVantage...', Setting::get('search_placeholder'));
        $this->assertSame('Save more on the CartVantage app', Setting::get('header_promo_text'));
        $this->assertSame('CartVantage', Setting::get('mail_from_name'));
        $this->assertSame('support@cartvantage.test', Setting::get('contact_email'));
        $this->assertSame('no-reply@cartvantage.test', Setting::get('mail_from_address'));

        // Verify HTML renders consistent CartVantage title & metadata on Home without legacy names
        $this->get('/')
            ->assertOk()
            ->assertSee('<title data-inertia="">CartVantage - Online Shopping Marketplace', false)
            ->assertSee('<meta name="site-name" content="CartVantage" />', false)
            ->assertSee('<meta property="og:site_name" content="CartVantage" />', false)
            ->assertDontSee('SHARTHAK', false)
            ->assertDontSee('TAQI LIFE', false);
    }

    public function test_saving_brand_with_sync_flag_and_cli_command_normalize_dependent_fields(): void
    {
        Setting::putMany([
            'site_name' => 'SHARTHAK',
            'default_meta_title' => 'SHARTHAK - Store',
            'search_placeholder' => 'Search in SHARTHAK...',
            'mail_from_name' => 'SHARTHAK',
        ]);

        $admin = User::factory()->create(['role' => 'admin']);
        $this->actingAs($admin)
            ->put('/admin/settings/brand', [
                'site_name' => 'CartVantage',
                'search_placeholder' => 'Search in SHARTHAK...',
                'sync_brand_fields' => '1',
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();

        $this->assertSame('CartVantage', Setting::get('site_name'));
        $this->assertSame('CartVantage - Store', Setting::get('default_meta_title'));
        $this->assertSame('Search in CartVantage...', Setting::get('search_placeholder'));
        $this->assertSame('CartVantage', Setting::get('mail_from_name'));

        // Reintroduce stale legacy string and verify CLI command aligns cleanly
        Setting::put('default_meta_title', 'SHARTHAK - Online Shopping');
        Setting::put('site_name', 'TAQI LIFE');
        $this->artisan('brand:sync --target=CartVantage')->assertExitCode(0);
        $this->assertSame([], app(BrandConsistencyService::class)->audit()['conflicts']);
        $this->assertSame('CartVantage - Online Shopping', Setting::get('default_meta_title'));
        $this->assertSame('CartVantage', Setting::get('site_name'));
    }
}
