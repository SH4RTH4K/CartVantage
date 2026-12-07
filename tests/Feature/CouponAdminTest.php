<?php

namespace Tests\Feature;

use App\Models\Coupon;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class CouponAdminTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    #[Test]
    public function index_supports_escaped_multi_token_search_lifecycle_states_type_sort_and_summary(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $live = Coupon::create([
            'code'        => 'SAVE20',
            'description' => '100% Flash Deal Promo',
            'type'        => 'percentage',
            'value'       => 20,
            'max_uses'    => 100,
            'used_count'  => 15,
            'starts_at'   => now()->subDay(),
            'expires_at'  => now()->addDays(5),
            'is_active'   => true,
        ]);

        $scheduled = Coupon::create([
            'code'        => 'FUTURE50',
            'description' => 'Upcoming Winter Launch',
            'type'        => 'fixed',
            'value'       => 50,
            'used_count'  => 0,
            'starts_at'   => now()->addDays(3),
            'expires_at'  => now()->addDays(10),
            'is_active'   => true,
        ]);

        $expired = Coupon::create([
            'code'        => 'OLD10',
            'description' => 'Last Season Deal',
            'type'        => 'percentage',
            'value'       => 10,
            'used_count'  => 5,
            'starts_at'   => now()->subDays(10),
            'expires_at'  => now()->subDay(),
            'is_active'   => true,
        ]);

        $exhausted = Coupon::create([
            'code'        => 'MAXED5',
            'description' => 'Limited Drops',
            'type'        => 'fixed',
            'value'       => 100,
            'max_uses'    => 5,
            'used_count'  => 5,
            'is_active'   => true,
        ]);

        $inactive = Coupon::create([
            'code'        => 'PAUSED30',
            'description' => 'Paused Campaign',
            'type'        => 'percentage',
            'value'       => 30,
            'used_count'  => 2,
            'is_active'   => false,
        ]);

        // Escaped '%' multi-token search + live state + percentage type + KPI summary
        $this->actingAs($admin)
            ->get('/admin/coupons?q='.urlencode('100% Deal').'&state=live&type=percentage')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('coupons.data', 1)
                ->where('coupons.data.0.id', $live->id)
                ->where('coupons.data.0.effective_status', 'live')
                ->where('summary.total', 5)
                ->where('summary.live', 1)
                ->where('summary.scheduled', 1)
                ->where('summary.expired_or_exhausted', 2)
                ->where('summary.inactive', 1)
                ->where('summary.total_redemptions', 27));

        // #id search with scheduled state
        $this->actingAs($admin)
            ->get('/admin/coupons?q='.urlencode('#'.$scheduled->id).'&state=scheduled')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('coupons.data', 1)
                ->where('coupons.data.0.id', $scheduled->id)
                ->where('coupons.data.0.effective_status', 'scheduled'));

        // Expired, exhausted, inactive states & sorting
        $this->actingAs($admin)->get('/admin/coupons?state=expired')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('coupons.data', 1)
                ->where('coupons.data.0.id', $expired->id)
                ->where('coupons.data.0.effective_status', 'expired'));

        $this->actingAs($admin)->get('/admin/coupons?state=exhausted')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('coupons.data', 1)
                ->where('coupons.data.0.id', $exhausted->id)
                ->where('coupons.data.0.effective_status', 'exhausted'));

        $this->actingAs($admin)->get('/admin/coupons?state=inactive')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('coupons.data', 1)
                ->where('coupons.data.0.id', $inactive->id)
                ->where('coupons.data.0.effective_status', 'inactive'));

        $this->actingAs($admin)->get('/admin/coupons?sort=most_used')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('coupons.data.0.id', $live->id));

        $this->actingAs($admin)->get('/admin/coupons?sort=code_asc')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('coupons.data.0.code', 'FUTURE50'));
    }

    #[Test]
    public function case_insensitive_code_uniqueness_validation_whitespace_rejection_and_toggle(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $existing = Coupon::create([
            'code'      => 'SAVE20',
            'type'      => 'percentage',
            'value'     => 20,
            'is_active' => true,
        ]);

        // Lowercase duplicate must fail validation cleanly on 'code' (not SQLite unique crash)
        $this->actingAs($admin)->post('/admin/coupons', [
            'code'      => 'save20',
            'type'      => 'percentage',
            'value'     => 15,
            'is_active' => true,
        ])->assertSessionHasErrors('code');

        // Whitespace inside code fails regex validation
        $this->actingAs($admin)->post('/admin/coupons', [
            'code'      => 'SAVE 20',
            'type'      => 'percentage',
            'value'     => 15,
            'is_active' => true,
        ])->assertSessionHasErrors('code');

        // Fixed coupon stores cleared max_discount (null) and normalizes lowercase code
        $this->actingAs($admin)->post('/admin/coupons', [
            'code'         => 'flat100',
            'type'         => 'fixed',
            'value'        => 100,
            'max_discount' => 250,
            'starts_at'    => '2026-05-01T10:30',
            'expires_at'   => '2026-06-01T23:59',
            'is_active'    => true,
        ])->assertRedirect(route('admin.coupons.index'));

        $created = Coupon::where('code', 'FLAT100')->firstOrFail();
        $this->assertNull($created->max_discount);

        // Edit page supplies lossless datetime-local input values
        $this->actingAs($admin)->get('/admin/coupons/'.$created->id.'/edit')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('coupon.starts_at_input', '2026-05-01T10:30')
                ->where('coupon.expires_at_input', '2026-06-01T23:59'));

        // Inline toggle switches is_active
        $this->actingAs($admin)->patch('/admin/coupons/'.$existing->id.'/toggle')
            ->assertSessionHasNoErrors();
        $this->assertFalse((bool) $existing->fresh()->is_active);
    }

    #[Test]
    public function rbac_enforces_coupon_capabilities_orders_link_and_bulk_operations(): void
    {
        $c1 = Coupon::create(['code' => 'ALPHA10', 'type' => 'percentage', 'value' => 10, 'is_active' => true]);
        $c2 = Coupon::create(['code' => 'BETA20', 'type' => 'fixed', 'value' => 20, 'is_active' => true]);

        // View-only staff
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['coupons.view']]);
        $this->actingAs($viewer)->get('/admin/coupons')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canViewOrders', false));

        $this->actingAs($viewer)->get('/admin/coupons/create')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/coupons', ['code' => 'NEW10', 'type' => 'fixed', 'value' => 10])->assertForbidden();
        $this->actingAs($viewer)->patch('/admin/coupons/'.$c1->id.'/toggle')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/coupons/bulk', ['ids' => [$c1->id], 'bulk_action' => 'deactivate'])->assertForbidden();
        $this->actingAs($viewer)->delete('/admin/coupons/'.$c1->id)->assertForbidden();

        // Editor + orders.view can bulk deactivate & toggle, cannot delete
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['coupons.view', 'coupons.edit', 'orders.view']]);
        $this->actingAs($editor)->get('/admin/coupons')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', true)
                ->where('canDelete', false)
                ->where('canViewOrders', true));

        $this->actingAs($editor)->post('/admin/coupons/bulk', [
            'ids'         => [$c1->id, $c2->id],
            'bulk_action' => 'deactivate',
        ])->assertSessionHasNoErrors();

        $this->assertFalse((bool) $c1->fresh()->is_active);
        $this->assertFalse((bool) $c2->fresh()->is_active);

        $this->actingAs($editor)->post('/admin/coupons/bulk', [
            'ids'         => [$c1->id],
            'bulk_action' => 'delete',
        ])->assertForbidden();

        // Deleter can bulk delete inside DB transaction
        $deleter = User::factory()->create(['role' => 'staff', 'permissions' => ['coupons.view', 'coupons.delete']]);
        $this->actingAs($deleter)->post('/admin/coupons/bulk', [
            'ids'         => [$c1->id],
            'bulk_action' => 'delete',
        ])->assertSessionHasNoErrors();

        $this->assertDatabaseMissing('coupons', ['id' => $c1->id]);
        $this->assertDatabaseHas('coupons', ['id' => $c2->id]);
    }
}
