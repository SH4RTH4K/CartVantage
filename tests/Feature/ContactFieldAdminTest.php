<?php

namespace Tests\Feature;

use App\Models\ContactFormField;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class ContactFieldAdminTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    #[Test]
    public function index_supports_escaped_multi_token_search_filters_sort_and_summary(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $nameField = ContactFormField::create(['key' => 'name', 'label' => 'Your Name', 'type' => 'text', 'is_system' => true, 'is_required' => true, 'is_active' => true, 'position' => 1]);
        $phoneField = ContactFormField::create(['key' => 'phone', 'label' => 'Phone', 'type' => 'tel', 'is_system' => true, 'is_required' => false, 'is_active' => false, 'position' => 2]);
        $selectField = ContactFormField::create(['key' => 'reason', 'label' => '100% Order Reason', 'type' => 'select', 'options' => ['Return', 'Track'], 'is_system' => false, 'is_required' => true, 'is_active' => true, 'position' => 3]);
        $customText = ContactFormField::create(['key' => 'order_no', 'label' => 'Alpha Order No', 'type' => 'text', 'placeholder' => 'ORD-100', 'is_system' => false, 'is_required' => false, 'is_active' => true, 'position' => 4]);

        $this->actingAs($admin)
            ->get('/admin/contact-fields?q='.urlencode('100% Reason').'&type=select&required=required&origin=custom')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('fields', 1)
                ->where('fields.0.id', $selectField->id)
                ->where('summary.total', 4)
                ->where('summary.active', 3)
                ->where('summary.hidden', 1)
                ->where('summary.required', 2)
                ->where('summary.custom', 2)
                ->where('summary.system', 2));

        // #id & hidden status filter
        $this->actingAs($admin)
            ->get('/admin/contact-fields?q='.urlencode('#'.$phoneField->id).'&status=hidden')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('fields', 1)
                ->where('fields.0.id', $phoneField->id));

        // Placeholder match & alphabetical sort
        $this->actingAs($admin)
            ->get('/admin/contact-fields?sort=label_asc')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('fields.0.id', $selectField->id) // '100% Order Reason'
                ->where('fields.1.id', $customText->id)); // 'Alpha Order No'
    }

    #[Test]
    public function system_core_fields_cannot_be_deactivated_and_select_requires_options(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $nameField = ContactFormField::create(['key' => 'name', 'label' => 'Name', 'type' => 'text', 'is_system' => true, 'is_required' => true, 'is_active' => true, 'position' => 1]);

        // Select field without non-empty option lines fails validation
        $this->actingAs($admin)->post('/admin/contact-fields', [
            'label' => 'Topic',
            'type' => 'select',
            'options_text' => "   \n  ",
            'is_active' => true,
        ])->assertSessionHasErrors('options_text');

        // Direct update attempt to deactivate or unset is_required/type on core field keeps core protections
        $this->actingAs($admin)->put('/admin/contact-fields/'.$nameField->id, [
            'label' => 'Full Name',
            'type' => 'textarea',
            'is_required' => false,
            'is_active' => false,
            'position' => 1,
        ])->assertRedirect(route('admin.contact-fields.index'));

        $fresh = $nameField->fresh();
        $this->assertSame('Full Name', $fresh->label);
        $this->assertSame('text', $fresh->type);
        $this->assertTrue((bool) $fresh->is_required);
        $this->assertTrue((bool) $fresh->is_active);

        // Toggle & destroy on system field fail cleanly with error key
        $this->actingAs($admin)->patch('/admin/contact-fields/'.$nameField->id.'/toggle')->assertSessionHasErrors('contact_field');
        $this->actingAs($admin)->delete('/admin/contact-fields/'.$nameField->id)->assertSessionHasErrors('contact_field');
    }

    #[Test]
    public function rbac_and_bulk_actions_enforce_capabilities_and_protect_system_fields(): void
    {
        $core = ContactFormField::create(['key' => 'email', 'label' => 'Email', 'type' => 'email', 'is_system' => true, 'is_required' => true, 'is_active' => true, 'position' => 1]);
        $custom = ContactFormField::create(['key' => 'ref_code', 'label' => 'Referral Code', 'type' => 'text', 'is_system' => false, 'is_required' => false, 'is_active' => true, 'position' => 2]);

        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['contact_fields.view']]);
        $this->actingAs($viewer)->get('/admin/contact-fields')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canViewMessages', false));

        $this->actingAs($viewer)->get('/admin/contact-fields/create')->assertForbidden();
        $this->actingAs($viewer)->patch('/admin/contact-fields/'.$custom->id.'/toggle')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/contact-fields/bulk', ['ids' => [$custom->id], 'bulk_action' => 'deactivate'])->assertForbidden();

        // Editor without delete can bulk deactivate custom field (core untouched), blocked from delete
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['contact_fields.view', 'contact_fields.edit', 'messages.view']]);
        $this->actingAs($editor)->get('/admin/contact-fields')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canEdit', true)
                ->where('canDelete', false)
                ->where('canViewMessages', true));

        $this->actingAs($editor)->post('/admin/contact-fields/bulk', [
            'ids' => [$core->id, $custom->id],
            'bulk_action' => 'deactivate',
        ])->assertSessionHasNoErrors();

        $this->assertTrue((bool) $core->fresh()->is_active);
        $this->assertFalse((bool) $custom->fresh()->is_active);

        $this->actingAs($editor)->post('/admin/contact-fields/bulk', [
            'ids' => [$custom->id],
            'bulk_action' => 'delete',
        ])->assertForbidden();

        // Deleter bulk-deleting mixed IDs removes custom only and keeps system field intact
        $deleter = User::factory()->create(['role' => 'staff', 'permissions' => ['contact_fields.view', 'contact_fields.delete']]);
        $this->actingAs($deleter)->post('/admin/contact-fields/bulk', [
            'ids' => [$core->id, $custom->id],
            'bulk_action' => 'delete',
        ])->assertSessionHasNoErrors();

        $this->assertDatabaseHas('contact_form_fields', ['id' => $core->id]);
        $this->assertDatabaseMissing('contact_form_fields', ['id' => $custom->id]);
    }
}
