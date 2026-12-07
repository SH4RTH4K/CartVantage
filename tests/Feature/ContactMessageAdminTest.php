<?php

namespace Tests\Feature;

use App\Models\ContactMessage;
use App\Models\ContactMessageValue;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class ContactMessageAdminTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    #[Test]
    public function index_supports_escaped_multi_token_search_across_values_attachment_period_sort_and_counts(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $matchMsg = ContactMessage::create([
            'status'     => ContactMessage::STATUS_NEW,
            'name'       => 'Nadia Karim',
            'email'      => 'nadia@example.com',
            'phone'      => '01711111111',
            'subject'    => null,
            'ip_address' => '103.10.20.30',
        ]);
        ContactMessageValue::create([
            'contact_message_id' => $matchMsg->id,
            'field_key'          => 'message',
            'field_label'        => 'Message',
            'field_type'         => 'textarea',
            'value'              => 'Need 100% Cotton shirt replacement asap',
            'position'           => 1,
        ]);
        ContactMessageValue::create([
            'contact_message_id' => $matchMsg->id,
            'field_key'          => 'photo',
            'field_label'        => 'Defect Photo',
            'field_type'         => 'file',
            'value'              => 'defect.jpg',
            'file_path'          => 'uploads/contact/defect.jpg',
            'file_name'          => 'defect.jpg',
            'position'           => 2,
        ]);

        $olderMsg = ContactMessage::create([
            'status'     => ContactMessage::STATUS_ARCHIVED,
            'name'       => 'Tariq Hasan',
            'email'      => 'tariq@example.com',
            'phone'      => '01822222222',
            'subject'    => 'Wholesale order',
            'created_at' => now()->subDays(15),
        ]);

        // Search inside contact_message_values with escaped '%' + attachment filter + counts
        $this->actingAs($admin)
            ->get('/admin/messages?status=all&attachment=with_files&period=today&q='.urlencode('100% shirt'))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('messages.data', 1)
                ->where('messages.data.0.id', $matchMsg->id)
                ->where('messages.data.0.attachments_count', 1)
                ->where('messages.data.0.display_subject', 'Need 100% Cotton shirt replacement asap')
                ->where('counts.new', 1)
                ->where('counts.archived', 1)
                ->where('counts.all', 2)
                ->where('counts.with_files', 1));

        // #id search + archived tab
        $this->actingAs($admin)
            ->get('/admin/messages?status=archived&q='.urlencode('#'.$olderMsg->id))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('messages.data', 1)
                ->where('messages.data.0.id', $olderMsg->id));
    }

    #[Test]
    public function show_returns_normalized_body_labels_and_supports_bidirectional_lifecycle_actions(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $msg = ContactMessage::create([
            'status'  => ContactMessage::STATUS_NEW,
            'name'    => 'Rafi Ahmed',
            'email'   => 'rafi@example.com',
            'phone'   => '01933333333',
            'subject' => 'Return Claim',
        ]);
        ContactMessageValue::create([
            'contact_message_id' => $msg->id,
            'field_key'          => 'message',
            'field_label'        => 'Your Message',
            'field_type'         => 'textarea',
            'value'              => 'Parcel arrived torn.',
            'position'           => 1,
        ]);
        ContactMessageValue::create([
            'contact_message_id' => $msg->id,
            'field_key'          => 'consent',
            'field_label'        => 'Callback Agreed',
            'field_type'         => 'checkbox',
            'value'              => '1',
            'position'           => 2,
        ]);
        ContactMessageValue::create([
            'contact_message_id' => $msg->id,
            'field_key'          => 'receipt',
            'field_label'        => 'Receipt Photo',
            'field_type'         => 'file',
            'value'              => 'receipt.png',
            'file_path'          => 'uploads/contact/receipt.png',
            'file_name'          => 'receipt.png',
            'position'           => 3,
        ]);

        // Show auto-marks new -> read and formats values cleanly
        $this->actingAs($admin)
            ->get('/admin/messages/'.$msg->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('message.status', 'read')
                ->where('message.message_body', 'Parcel arrived torn.')
                ->where('message.values.1.field_label', 'Callback Agreed')
                ->where('message.values.1.display_value', 'Yes')
                ->where('message.values.2.is_image', true));

        $this->assertNotNull($msg->fresh()->read_at);

        // Bidirectional unread -> archive -> unarchive lifecycle
        $this->actingAs($admin)->post('/admin/messages/'.$msg->id.'/unread')->assertSessionHasNoErrors();
        $this->assertSame('new', $msg->fresh()->status);
        $this->assertNull($msg->fresh()->read_at);

        $this->actingAs($admin)->post('/admin/messages/'.$msg->id.'/archive')->assertSessionHasNoErrors();
        $this->assertSame('archived', $msg->fresh()->status);

        $this->actingAs($admin)->post('/admin/messages/'.$msg->id.'/unarchive')->assertSessionHasNoErrors();
        $this->assertSame('read', $msg->fresh()->status);
    }

    #[Test]
    public function rbac_enforces_message_capabilities_cross_links_and_transactional_bulk(): void
    {
        $m1 = ContactMessage::create(['status' => 'new', 'name' => 'Asha', 'email' => 'asha@example.com']);
        $m2 = ContactMessage::create(['status' => 'new', 'name' => 'Babu', 'phone' => '01755555555']);

        // View-only staff: cannot auto-mark read on show() and gets 403 on mutations
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['messages.view']]);
        $this->actingAs($viewer)->get('/admin/messages')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canManageFields', false)
                ->where('canViewOrders', false)
                ->where('canViewCustomers', false));

        $this->actingAs($viewer)->get('/admin/messages/'.$m1->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('message.status', 'new')
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canViewOrders', false)
                ->where('canViewCustomers', false));
        $this->assertSame('new', $m1->fresh()->status);

        $this->actingAs($viewer)->post('/admin/messages/'.$m1->id.'/read')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/messages/'.$m1->id.'/unread')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/messages/'.$m1->id.'/archive')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/messages/'.$m1->id.'/unarchive')->assertForbidden();
        $this->actingAs($viewer)->post('/admin/messages/bulk', ['ids' => [$m1->id], 'bulk_action' => 'read'])->assertForbidden();
        $this->actingAs($viewer)->delete('/admin/messages/'.$m1->id)->assertForbidden();

        // Editor + contact_fields.view + orders.view can bulk archive/unarchive/new, blocked from delete
        $editor = User::factory()->create([
            'role'        => 'staff',
            'permissions' => ['messages.view', 'messages.edit', 'contact_fields.view', 'orders.view'],
        ]);
        $this->actingAs($editor)->get('/admin/messages')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canEdit', true)
                ->where('canDelete', false)
                ->where('canManageFields', true)
                ->where('canViewOrders', true));

        $this->actingAs($editor)->post('/admin/messages/bulk', [
            'ids'         => [$m1->id, $m2->id],
            'bulk_action' => 'archive',
        ])->assertSessionHasNoErrors();
        $this->assertSame('archived', $m1->fresh()->status);
        $this->assertSame('archived', $m2->fresh()->status);

        $this->actingAs($editor)->post('/admin/messages/bulk', [
            'ids'         => [$m1->id],
            'bulk_action' => 'delete',
        ])->assertForbidden();

        // Deleter can bulk delete cleanly inside transaction
        $deleter = User::factory()->create(['role' => 'staff', 'permissions' => ['messages.view', 'messages.delete']]);
        $this->actingAs($deleter)->post('/admin/messages/bulk', [
            'ids'         => [$m1->id],
            'bulk_action' => 'delete',
        ])->assertSessionHasNoErrors();

        $this->assertDatabaseMissing('contact_messages', ['id' => $m1->id]);
        $this->assertDatabaseHas('contact_messages', ['id' => $m2->id]);
    }
}
