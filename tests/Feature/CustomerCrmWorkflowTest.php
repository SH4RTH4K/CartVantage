<?php

namespace Tests\Feature;

use App\Models\BdCourierCheck;
use App\Models\BlockedPhone;
use App\Models\CustomerNote;
use App\Models\Order;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class CustomerCrmWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
        $this->actingAs(User::factory()->create(['role' => 'admin']));
    }

    public function test_guest_orders_with_different_names_and_phone_formats_form_one_profile(): void
    {
        Order::factory()->create(['customer_name' => 'First Name', 'customer_phone' => '01712345678', 'status' => 'delivered', 'total' => 500]);
        Order::factory()->create(['customer_name' => 'Latest Name', 'customer_phone' => '+88 017-1234-5678', 'status' => 'delivered', 'total' => 700]);
        Order::factory()->create(['customer_phone' => '008801712345678', 'status' => 'cancelled', 'total' => 900]);
        $this->get('/admin/customers')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('customers.data', 1)->where('customers.data.0.key', 'phone-01712345678')
            ->where('customers.data.0.orders_count', 3)->where('customers.data.0.total_spent', 1200)
            ->where('summary.repeat', 1));
        $this->get('/admin/customers/profiles/phone-01712345678')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 3)->where('customer.cancelled_count', 1)->where('customer.total_spent', 1200));
    }

    public function test_registered_account_merges_unique_phone_guest_checkouts_and_supports_changed_order_contacts(): void
    {
        $account = User::factory()->create(['phone' => '01712345678']);
        Order::factory()->create(['user_id' => $account->id, 'customer_phone' => '01812345678']);
        Order::factory()->create(['customer_phone' => '+8801712345678']);
        $this->get('/admin/customers')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('customers.data', 1)->where('customers.data.0.account_id', $account->id)->where('customers.data.0.orders_count', 2));
        $this->get('/admin/customers/profiles/account-'.$account->id)->assertOk()->assertInertia(fn (Assert $page) => $page->has('orders.data', 2));
        $this->get('/admin/customers/01712345678')->assertRedirect('/admin/customers/profiles/account-'.$account->id);
    }

    public function test_guest_profile_keeps_last_available_email_and_edit_returns_only_to_crm(): void
    {
        Order::factory()->create(['customer_phone' => '01712345678', 'customer_email' => 'known@example.test']);
        Order::factory()->create(['customer_phone' => '01712345678', 'customer_email' => null]);
        $this->get('/admin/customers/profiles/phone-01712345678')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('customer.customer_email', 'known@example.test'));
        $account = User::factory()->create();
        $payload = ['name' => $account->name, 'email' => $account->email, 'is_active' => true, 'return_to' => 'https://example.com'];
        $this->put('/admin/customers/'.$account->id, $payload)->assertRedirect('/admin/customers');
        $payload['return_to'] = '/admin/customers?segment=registered';
        $this->put('/admin/customers/'.$account->id, $payload)->assertRedirect('/admin/customers?segment=registered');
    }

    public function test_staff_created_orders_are_customer_guests_and_never_staff_accounts(): void
    {
        Order::factory()->create(['user_id' => auth()->id(), 'customer_phone' => '01712345678']);
        $this->get('/admin/customers')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('customers.data', 1)->where('customers.data.0.account_id', null)->where('customers.data.0.key', 'phone-01712345678'));
        $this->get('/admin/customers/profiles/account-'.auth()->id())->assertNotFound();
    }

    public function test_shared_phone_accounts_remain_separate_from_unattributed_guest_orders(): void
    {
        $first = User::factory()->create(['phone' => '01712345678']);
        $second = User::factory()->create(['phone' => '+8801712345678']);
        Order::factory()->create(['user_id' => $first->id, 'customer_phone' => '01712345678']);
        Order::factory()->create(['customer_phone' => '01712345678']);
        $this->get('/admin/customers')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('customers.data', 3)->where('summary.registered', 2)->where('summary.guest', 1));
        $this->get('/admin/customers/profiles/account-'.$second->id)->assertOk()->assertInertia(fn (Assert $page) => $page->has('orders.data', 0));
        $this->get('/admin/customers/profiles/phone-01712345678')->assertOk()->assertInertia(fn (Assert $page) => $page->has('orders.data', 1));
    }

    public function test_missing_or_invalid_phone_orders_do_not_merge_unrelated_buyers(): void
    {
        $first = Order::factory()->create(['customer_phone' => '']);
        Order::factory()->create(['customer_phone' => 'Unknown']);
        $this->get('/admin/customers')->assertOk()->assertInertia(fn (Assert $page) => $page->has('customers.data', 2));
        $this->get('/admin/customers/profiles/order-'.$first->id)->assertOk()->assertInertia(fn (Assert $page) => $page->has('orders.data', 1));
    }

    public function test_accounts_without_orders_have_real_registration_dates_and_no_last_order(): void
    {
        $account = User::factory()->create(['is_active' => false]);
        $this->get('/admin/customers?segment=no_orders')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('customers.data', 1)->where('customers.data.0.last_order_at', null)->where('summary.inactive', 1));
        $this->get('/admin/customers/profiles/account-'.$account->id)->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 0)->where('customer.is_active', false));
    }

    public function test_search_segments_and_activity_scope_summary_and_delivered_value(): void
    {
        $account = User::factory()->create(['name' => 'Search Person', 'email' => 'find@example.test', 'phone' => '01712345678', 'is_active' => false]);
        Order::factory()->create(['user_id' => $account->id, 'customer_phone' => '01712345678', 'status' => 'delivered', 'total' => 500]);
        Order::factory()->create(['customer_phone' => '01812345678', 'created_at' => now()->subDays(100)]);
        $this->get('/admin/customers?q=find%40example.test&segment=inactive&activity=recent')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('customers.data', 1)->where('summary.all', 1)->where('deliveredValue', 500));
        $this->get('/admin/customers?q=%2B8801712345678')->assertOk()->assertInertia(fn (Assert $page) => $page->has('customers.data', 1));
        $this->get('/admin/customers?activity=dormant')->assertOk()->assertInertia(fn (Assert $page) => $page->has('customers.data', 1)->where('summary.guest', 1));
    }

    public function test_profile_orders_are_paginated_and_status_filter_preserves_customer_totals(): void
    {
        Order::factory()->count(17)->create(['customer_phone' => '01712345678', 'status' => 'processing']);
        Order::factory()->create(['customer_phone' => '01712345678', 'status' => 'cancelled']);
        $this->get('/admin/customers/profiles/phone-01712345678?order_status=processing')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('orders.data', 15)->where('orders.total', 17)->where('customer.orders_count', 18));
        $this->get('/admin/customers/profiles/phone-01712345678?order_status=processing&page=2')->assertOk()->assertInertia(fn (Assert $page) => $page->has('orders.data', 2));
    }

    public function test_private_notes_record_actor_and_follow_unique_guest_to_account_link(): void
    {
        Order::factory()->create(['customer_phone' => '01712345678']);
        $this->post('/admin/customers/profiles/phone-01712345678/notes', ['body' => 'Customer requested afternoon delivery.', 'user_id' => 999])->assertSessionHasNoErrors();
        $this->assertDatabaseHas('customer_notes', ['customer_key' => 'phone-01712345678', 'user_id' => auth()->id(), 'author_name' => auth()->user()->name]);
        $account = User::factory()->create(['phone' => '01712345678']);
        $this->get('/admin/customers/profiles/account-'.$account->id)->assertOk()->assertInertia(fn (Assert $page) => $page
            ->has('notes.data', 1)->where('notes.data.0.body', 'Customer requested afternoon delivery.'));
        $this->postJson('/admin/customers/profiles/account-'.$account->id.'/notes', ['body' => '  '])->assertUnprocessable()->assertJsonValidationErrors('body');
        $this->postJson('/admin/customers/profiles/account-'.$account->id.'/notes', ['body' => str_repeat('a', 2001)])->assertUnprocessable();
    }

    public function test_explicit_account_activation_is_idempotent_and_deletion_keeps_orders(): void
    {
        $account = User::factory()->create(['is_active' => false]);
        $order = Order::factory()->create(['user_id' => $account->id]);
        for ($i = 0; $i < 2; $i++) $this->patch('/admin/customers/'.$account->id.'/toggle', ['is_active' => true])->assertSessionHasNoErrors();
        $this->assertTrue($account->fresh()->isActive());
        CustomerNote::create(['customer_key' => 'account-'.$account->id, 'author_name' => 'Admin', 'body' => 'Account-only note']);
        $this->delete('/admin/customers/'.$account->id)->assertRedirect('/admin/customers');
        $this->assertNotNull($order->fresh());
        $this->assertNull($order->fresh()->user_id);
        $this->assertSame(0, CustomerNote::count());
    }

    public function test_export_uses_filtered_customers_and_neutralizes_formulas(): void
    {
        User::factory()->create(['name' => '=1+1', 'email' => 'export@example.test']);
        Order::factory()->create(['customer_phone' => '01712345678']);
        $csv = $this->get('/admin/customers/export?segment=no_orders')->assertOk()->assertHeader('Cache-Control', 'no-store, private')->streamedContent();
        $this->assertStringStartsWith("\xEF\xBB\xBF", $csv);
        $this->assertStringContainsString("'=1+1", $csv);
        $this->assertStringNotContainsString('01712345678', $csv);
    }

    public function test_customer_management_requires_permission_and_blocks_staff_account_edits(): void
    {
        $staff = User::factory()->create(['role' => 'support', 'permissions' => ['customers.manage']]);
        $this->actingAs($staff)->get('/admin/customers')->assertOk();
        $this->get('/admin/customers/'.$staff->id.'/edit')->assertNotFound();
        $this->actingAs(User::factory()->create(['role' => 'inventory', 'permissions' => ['products.view']]))->get('/admin/customers')->assertForbidden();
        $this->get('/admin/customers/export')->assertForbidden();
        $this->post('/admin/customers/profiles/phone-01712345678/notes', ['body' => 'No access'])->assertForbidden();
    }

    public function test_crm_search_matches_address_postal_multi_token_and_risk_filters_with_courier_context(): void
    {
        BlockedPhone::create(['phone' => '01799998888', 'reason' => 'Fake order']);
        BdCourierCheck::create([
            'phone' => '01799998888',
            'total_parcels' => 10,
            'successful_parcels' => 3,
            'cancelled_parcels' => 7,
            'success_ratio' => 30.0,
            'risk_level' => 'high',
            'response' => ['status' => 'ok'],
            'last_checked_at' => now(),
        ]);

        Order::factory()->create([
            'customer_name' => 'Blocked Buyer',
            'customer_phone' => '01799998888',
            'shipping_address' => 'Old Address',
            'city' => 'Dhaka',
            'postal_code' => '1200',
            'status' => 'cancelled',
        ]);
        Order::factory()->create([
            'customer_name' => 'Blocked Buyer',
            'customer_phone' => '01799998888',
            'shipping_address' => 'House 12 Banani Road',
            'city' => 'Dhaka',
            'postal_code' => '1213',
            'status' => 'cancelled',
        ]);
        Order::factory()->create([
            'customer_name' => 'Good Buyer',
            'customer_phone' => '01711112222',
            'shipping_address' => 'Agrabad C/A',
            'city' => 'Chattogram',
            'postal_code' => '4100',
            'status' => 'processing',
        ]);

        $this->get('/admin/customers?q=Banani%201213')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Blocked Buyer')
                ->where('customers.data.0.is_blocked', true)
                ->where('customers.data.0.bdcourier.risk_level', 'high')
            );

        $this->get('/admin/customers?risk=blocked')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_phone', '01799998888')
            );

        $this->get('/admin/customers?risk=high_cancel')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.cancelled_count', 2)
            );

        $this->get('/admin/customers?risk=open_orders')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Good Buyer')
            );
    }

    public function test_crm_exposes_capability_flags_and_new_order_prefill_for_customer_phone(): void
    {
        $customer = User::factory()->create([
            'role' => 'customer',
            'name' => 'Nadia Karim',
            'phone' => '01711112222',
            'email' => 'nadia@example.test',
            'address' => 'Flat 4B, Dhanmondi 27',
            'city' => 'Dhaka',
            'postal_code' => '1209',
        ]);

        $viewer = User::factory()->create([
            'role' => 'support',
            'permissions' => ['customers.view'],
        ]);

        $this->actingAs($viewer)
            ->get('/admin/customers')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canAdd', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canExecute', false)
                ->where('canAddOrder', false)
                ->where('customers.data.0.bdcourier', null)
            );

        $this->actingAs($viewer)
            ->get('/admin/customers/profiles/account-'.$customer->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('canViewOrders', false)
                ->where('canAddNote', false)
                ->where('canEdit', false)
                ->where('canDelete', false)
                ->where('canAddOrder', false)
            );

        $orderStaff = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['orders.add', 'customers.view'],
        ]);

        $this->actingAs($orderStaff)
            ->get('/admin/orders/create?customer_phone=01711112222')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('reorderPrefill', null)
                ->where('customerPrefill.customer_name', 'Nadia Karim')
                ->where('customerPrefill.customer_phone', '01711112222')
                ->where('customerPrefill.customer_email', 'nadia@example.test')
                ->where('customerPrefill.shipping_address', 'Flat 4B, Dhanmondi 27')
                ->where('customerPrefill.city', 'Dhaka')
                ->where('customerPrefill.postal_code', '1209')
            );
    }

    public function test_registered_segment_surfaces_verification_filters_summary_bulk_actions_and_export(): void
    {
        $activeVerified = User::factory()->create([
            'role' => 'customer',
            'name' => 'Verified Active',
            'username' => 'vip_nadia',
            'phone' => '01710001001',
            'address' => 'Road 5 Mirpur',
            'postal_code' => '1216',
            'email_verified_at' => now(),
            'is_active' => true,
        ]);
        $pendingApproval = User::factory()->create([
            'role' => 'customer',
            'name' => 'Awaiting Approval',
            'phone' => '01710001002',
            'email_verified_at' => now(),
            'is_active' => false,
        ]);
        $unverified = User::factory()->create([
            'role' => 'customer',
            'name' => 'Unverified Signup',
            'phone' => '01710001003',
            'email_verified_at' => null,
            'is_active' => false,
        ]);

        $this->get('/admin/customers?segment=registered')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('registeredSummary.total', 3)
                ->where('registeredSummary.active', 1)
                ->where('registeredSummary.pending_approval', 1)
                ->where('registeredSummary.unverified', 1)
                ->where('registeredSummary.inactive', 2)
                ->where('registeredSummary.joined_7d', 3)
            );

        $this->get('/admin/customers?segment=registered&account_status=pending_approval')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.account_id', $pendingApproval->id)
                ->where('customers.data.0.email_verified', true)
            );

        $this->get('/admin/customers?segment=registered&account_status=unverified&joined=today')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.account_id', $unverified->id)
                ->where('customers.data.0.email_verified', false)
            );

        $this->get('/admin/customers?segment=registered&q=vip_nadia')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.account_id', $activeVerified->id)
            );

        $this->get('/admin/customers?segment=registered&q='.urlencode('#'.$pendingApproval->id))
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.account_id', $pendingApproval->id)
            );

        $editOnly = User::factory()->create([
            'role' => 'support',
            'permissions' => ['customers.view', 'customers.edit'],
        ]);

        $this->actingAs($editOnly)
            ->post('/admin/customers/bulk', [
                'ids' => [$pendingApproval->id],
                'bulk_action' => 'activate',
            ])
            ->assertSessionHasNoErrors();
        $this->assertTrue($pendingApproval->fresh()->isActive());

        $this->actingAs($editOnly)
            ->post('/admin/customers/bulk', [
                'ids' => [$unverified->id],
                'bulk_action' => 'delete',
            ])
            ->assertForbidden();

        CustomerNote::create([
            'customer_key' => 'account-'.$unverified->id,
            'author_name' => 'Admin',
            'body' => 'Spam registration',
        ]);
        $orderForUnverified = Order::factory()->create(['user_id' => $unverified->id]);

        $deleteStaff = User::factory()->create([
            'role' => 'support',
            'permissions' => ['customers.view', 'customers.delete'],
        ]);
        $this->actingAs($deleteStaff)
            ->post('/admin/customers/bulk', [
                'ids' => [$unverified->id],
                'bulk_action' => 'delete',
            ])
            ->assertRedirect()
            ->assertSessionHasNoErrors();
        $this->assertDatabaseMissing('users', ['id' => $unverified->id]);
        $this->assertDatabaseMissing('customer_notes', ['customer_key' => 'account-'.$unverified->id]);
        $this->assertNull($orderForUnverified->fresh()->user_id);

        $admin = User::factory()->create(['role' => 'admin']);
        $csv = $this->actingAs($admin)
            ->get('/admin/customers/export?segment=registered')
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('vip_nadia', $csv);
        $this->assertStringContainsString('Road 5 Mirpur', $csv);
        $this->assertStringContainsString('1216', $csv);
        $this->assertStringContainsString('Verified', $csv);
    }

    public function test_orders_create_prefills_registered_customer_by_customer_id_and_plus88_phone(): void
    {
        $emailOnly = User::factory()->create([
            'role' => 'customer',
            'name' => 'Email Only Buyer',
            'phone' => null,
            'email' => 'emailonly@example.test',
            'address' => 'Block C Bashundhara',
            'city' => 'Dhaka',
            'postal_code' => '1229',
        ]);
        $plusPhone = User::factory()->create([
            'role' => 'customer',
            'name' => 'Plus Phone Buyer',
            'phone' => '+8801722223333',
            'email' => 'plus88@example.test',
            'address' => 'Sector 7 Uttara',
            'city' => 'Dhaka',
            'postal_code' => '1230',
        ]);

        $orderStaff = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['orders.add', 'customers.view'],
        ]);

        $this->actingAs($orderStaff)
            ->get('/admin/orders/create?customer_id='.$emailOnly->id)
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('customerPrefill.customer_name', 'Email Only Buyer')
                ->where('customerPrefill.customer_email', 'emailonly@example.test')
                ->where('customerPrefill.shipping_address', 'Block C Bashundhara')
                ->where('customerPrefill.city', 'Dhaka')
                ->where('customerPrefill.postal_code', '1229')
            );

        $this->actingAs($orderStaff)
            ->get('/admin/orders/create?customer_phone=01722223333')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('customerPrefill.customer_name', 'Plus Phone Buyer')
                ->where('customerPrefill.customer_phone', '01722223333')
                ->where('customerPrefill.customer_email', 'plus88@example.test')
                ->where('customerPrefill.shipping_address', 'Sector 7 Uttara')
            );
    }

    public function test_guest_segment_supports_guest_summary_order_number_search_abandoned_count_and_phone_blocking(): void
    {
        $repeatGuest1 = Order::factory()->create([
            'order_number' => 'ORD-GUEST-771',
            'customer_name' => 'Samira Guest',
            'customer_phone' => '01811112222',
            'status' => 'delivered',
            'total' => 800,
        ]);
        Order::factory()->create([
            'order_number' => 'ORD-GUEST-772',
            'customer_name' => 'Samira Guest',
            'customer_phone' => '01811112222',
            'status' => 'delivered',
            'total' => 700,
        ]);
        Order::factory()->create([
            'order_number' => 'ORD-GUEST-880',
            'customer_name' => 'Bad Guest',
            'customer_phone' => '01911112222',
            'status' => 'cancelled',
        ]);
        $missingPhoneGuest = Order::factory()->create([
            'order_number' => 'ORD-NOPHONE-99',
            'customer_name' => 'No Phone Guest',
            'customer_phone' => 'N/A',
            'status' => 'pending',
        ]);

        \App\Models\AbandonedCheckout::create([
            'session_id' => 'guest-abn-1',
            'customer_phone' => '01811112222',
            'cart_items' => [['product_id' => 1, 'name' => 'Item', 'qty' => 1, 'price' => 500]],
            'cart_total' => 500,
            'is_recovered' => false,
            'last_active_at' => now(),
        ]);

        $this->get('/admin/customers?segment=guest')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('guestSummary.total', 3)
                ->where('guestSummary.repeat', 1)
                ->where('guestSummary.first_time', 2)
                ->where('guestSummary.with_open_orders', 1)
                ->where('guestSummary.missing_phone', 1)
            );

        $this->get('/admin/customers?segment=guest&guest_stage=repeat')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Samira Guest')
            );

        $this->get('/admin/customers?segment=guest&guest_stage=missing_phone')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.key', 'order-'.$missingPhoneGuest->id)
            );

        $this->get('/admin/customers?segment=guest&q=ORD-GUEST-880')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Bad Guest')
            );

        $crmOnlyStaff = User::factory()->create([
            'role' => 'support',
            'permissions' => ['customers.view', 'customers.edit'],
        ]);
        $this->actingAs($crmOnlyStaff)
            ->post('/admin/customers/profiles/phone-01911112222/block-phone')
            ->assertForbidden();

        $fraudStaff = User::factory()->create([
            'role' => 'support',
            'permissions' => ['customers.view', 'blocked_phones.add', 'blocked_phones.delete', 'abandoned_carts.view'],
        ]);
        $this->actingAs($fraudStaff)
            ->post('/admin/customers/profiles/phone-01911112222/block-phone', ['reason' => 'Fake order'])
            ->assertRedirect();
        $this->assertDatabaseHas('blocked_phones', ['phone' => '01911112222']);

        $this->actingAs($fraudStaff)
            ->post('/admin/customers/profiles/order-'.$missingPhoneGuest->id.'/block-phone')
            ->assertSessionHas('error');

        $this->actingAs($fraudStaff)
            ->delete('/admin/customers/profiles/phone-01911112222/unblock-phone')
            ->assertRedirect();
        $this->assertDatabaseMissing('blocked_phones', ['phone' => '01911112222']);

        $this->actingAs($fraudStaff)
            ->get('/admin/customers/profiles/phone-01811112222')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('abandonedCount', 1)
                ->where('canBlockPhone', true)
                ->where('canUnblockPhone', true)
                ->where('canViewAbandonedCarts', true)
            );

        $admin = User::factory()->create(['role' => 'admin']);
        $csv = $this->actingAs($admin)
            ->get('/admin/customers/export?segment=guest')
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('First order (Dhaka)', $csv);
        $this->assertStringContainsString('Open orders', $csv);
    }

    public function test_repeat_segment_computes_summary_aov_sorting_sku_coupon_search_and_reorder_id(): void
    {
        $category = \App\Models\Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);
        $product = \App\Models\Product::create([
            'category_id' => $category->id,
            'name' => 'Silk Panjabi',
            'sku' => 'VIP-PAN-99',
            'regular_price' => 2000,
            'stock_quantity' => 10,
        ]);

        $vipUser = User::factory()->create([
            'role' => 'customer',
            'name' => 'VIP Tariq',
            'phone' => '01755551111',
        ]);
        $lastVipOrder = null;
        for ($i = 0; $i < 5; $i++) {
            $lastVipOrder = Order::factory()->create([
                'user_id' => $vipUser->id,
                'customer_name' => 'VIP Tariq',
                'customer_phone' => '01755551111',
                'status' => 'delivered',
                'total' => 2000,
            ]);
            \App\Models\OrderItem::create([
                'order_id' => $lastVipOrder->id,
                'product_id' => $product->id,
                'product_name' => $product->name,
                'unit_price' => 2000,
                'quantity' => 1,
                'line_total' => 2000,
            ]);
        }

        $dormantDate = now()->subDays(120);
        for ($i = 0; $i < 2; $i++) {
            $guestOrder = Order::factory()->create([
                'customer_name' => 'Dormant Guest',
                'customer_phone' => '01855552222',
                'coupon_code' => 'LOYAL10',
                'status' => 'delivered',
                'total' => 1500,
                'created_at' => $dormantDate,
                'updated_at' => $dormantDate,
            ]);
        }

        $this->get('/admin/customers?segment=repeat')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('repeatSummary.total', 2)
                ->where('repeatSummary.vip', 1)
                ->where('repeatSummary.registered', 1)
                ->where('repeatSummary.guest', 1)
                ->where('repeatSummary.dormant_90d', 1)
                ->where('customers.data.0.customer_name', 'VIP Tariq')
                ->where('customers.data.0.avg_order_value', 2000)
                ->where('customers.data.0.delivery_rate', 100)
                ->where('customers.data.0.is_vip', true)
                ->where('customers.data.0.latest_reorder_id', $lastVipOrder->id)
            );

        $this->get('/admin/customers?segment=repeat&buyer_type=guest')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Dormant Guest')
            );

        $this->get('/admin/customers?segment=repeat&repeat_tier=vip_5plus&min_spent=5000')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'VIP Tariq')
            );

        $this->get('/admin/customers?segment=repeat&q=VIP-PAN-99')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'VIP Tariq')
            );

        $this->get('/admin/customers?segment=repeat&q=LOYAL10')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Dormant Guest')
            );

        $this->get('/admin/customers?segment=repeat&sort=aov')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('customers.data.0.customer_name', 'VIP Tariq')
            );

        $csv = $this->get('/admin/customers/export?segment=repeat')
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('Avg order value', $csv);
        $this->assertStringContainsString('Delivery rate', $csv);
        $this->assertStringContainsString('2000.00', $csv);
    }

    public function test_no_orders_segment_exposes_onboarding_summary_aging_phone_status_notes_search_and_gated_abandoned_carts(): void
    {
        $stalePhoneUser = User::factory()->create([
            'role' => 'customer',
            'name' => 'Stale Cart Lead',
            'phone' => '01733334444',
            'email_verified_at' => now(),
            'is_active' => true,
            'created_at' => now()->subDays(45),
        ]);
        $missingPhoneUser = User::factory()->create([
            'role' => 'customer',
            'name' => 'Email Only Prospect',
            'phone' => null,
            'email_verified_at' => null,
            'is_active' => false,
            'created_at' => now()->subDays(5),
        ]);

        CustomerNote::create([
            'customer_key' => 'account-'.$missingPhoneUser->id,
            'author_name' => 'Agent',
            'body' => 'Requested WhatsApp catalog link',
        ]);

        \App\Models\AbandonedCheckout::create([
            'session_id' => 'no-orders-abn-1',
            'customer_phone' => '01733334444',
            'cart_items' => [['product_id' => 1, 'name' => 'Hoodie', 'qty' => 1, 'price' => 1250]],
            'cart_total' => 1250,
            'is_recovered' => false,
            'last_active_at' => now(),
        ]);

        $this->get('/admin/customers?segment=no_orders')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('noOrdersSummary.total', 2)
                ->where('noOrdersSummary.active_verified', 1)
                ->where('noOrdersSummary.unverified', 1)
                ->where('noOrdersSummary.missing_phone', 1)
                ->where('noOrdersSummary.stale_30d', 1)
                ->where('noOrdersSummary.with_abandoned', 1)
                ->where('canViewAbandonedCarts', true)
            );

        $this->get('/admin/customers?segment=no_orders&joined=older_30d&abandoned=open')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Stale Cart Lead')
                ->where('customers.data.0.abandoned_count', 1)
                ->where('customers.data.0.abandoned_value', 1250)
            );

        $this->get('/admin/customers?segment=no_orders&phone_status=missing_phone&q=WhatsApp')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Email Only Prospect')
            );

        $this->get('/admin/customers?segment=no_orders&sort=registered_oldest')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('customers.data.0.customer_name', 'Stale Cart Lead')
            );

        $noAbandonedViewer = User::factory()->create([
            'role' => 'support',
            'permissions' => ['customers.view'],
        ]);
        $this->actingAs($noAbandonedViewer)
            ->get('/admin/customers?segment=no_orders&abandoned=open')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 2)
                ->where('noOrdersSummary.with_abandoned', null)
                ->where('canViewAbandonedCarts', false)
                ->where('customers.data.0.abandoned_count', 0)
            );
    }

    public function test_inactive_segment_separates_pending_unverified_and_deactivated_buyers(): void
    {
        $pendingApproval = User::factory()->create([
            'role' => 'customer',
            'name' => 'Pending Approval Applicant',
            'phone' => '01744441111',
            'email_verified_at' => now(),
            'is_active' => false,
            'created_at' => now()->subDays(40),
        ]);
        $unverified = User::factory()->create([
            'role' => 'customer',
            'name' => 'OTP Unverified Inactive',
            'phone' => null,
            'email_verified_at' => null,
            'is_active' => false,
        ]);
        $deactivatedBuyer = User::factory()->create([
            'role' => 'customer',
            'name' => 'Deactivated Past Buyer',
            'phone' => '01788887777',
            'email_verified_at' => now(),
            'is_active' => false,
        ]);
        Order::factory()->create([
            'user_id' => $deactivatedBuyer->id,
            'customer_phone' => '01788887777',
            'status' => 'cancelled',
        ]);
        BlockedPhone::create(['phone' => '01788887777', 'reason' => 'Abusive returns']);

        $this->get('/admin/customers?segment=inactive')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->where('inactiveSummary.total', 3)
                ->where('inactiveSummary.pending_approval', 1)
                ->where('inactiveSummary.unverified', 1)
                ->where('inactiveSummary.deactivated_buyers', 1)
                ->where('inactiveSummary.blocked', 1)
                ->where('inactiveSummary.stale_30d', 1)
            );

        $this->get('/admin/customers?segment=inactive&inactive_reason=pending_approval')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Pending Approval Applicant')
            );

        $this->get('/admin/customers?segment=inactive&inactive_reason=unverified')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'OTP Unverified Inactive')
            );

        $this->get('/admin/customers?segment=inactive&inactive_reason=deactivated_buyers')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->has('customers.data', 1)
                ->where('customers.data.0.customer_name', 'Deactivated Past Buyer')
            );
    }
}
