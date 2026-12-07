<?php

namespace Tests\Feature;

use App\Models\AbandonedCheckout;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AbandonedCheckoutPhoneValidationTest extends TestCase
{
    use RefreshDatabase;

    public function test_invalid_phone_is_not_saved_as_an_abandoned_checkout(): void
    {
        $this->postJson('/checkout/ping', [
            'customer_name' => 'Kazi Akter',
            'customer_phone' => '6502530000',
            'cart_items' => [['name' => 'Test product', 'qty' => 1]],
            'cart_total' => 831,
        ])->assertUnprocessable()->assertJsonValidationErrors('customer_phone');

        $this->assertDatabaseCount('abandoned_checkouts', 0);
    }

    public function test_letters_cannot_be_hidden_inside_an_otherwise_valid_phone(): void
    {
        $this->postJson('/checkout/ping', [
            'customer_phone' => 'abc01712345678',
            'cart_total' => 831,
        ])->assertUnprocessable()->assertJsonValidationErrors('customer_phone');

        $this->assertDatabaseCount('abandoned_checkouts', 0);
    }

    public function test_valid_international_phone_is_normalized_before_tracking(): void
    {
        $this->postJson('/checkout/ping', [
            'customer_name' => 'Kazi Akter',
            'customer_phone' => '+880 1712-345678',
            'cart_items' => [['name' => 'Test product', 'qty' => 1]],
            'cart_total' => 831,
        ])->assertOk()->assertJsonPath('status', 'tracked');

        $this->assertDatabaseHas('abandoned_checkouts', [
            'customer_phone' => '01712345678',
        ]);
    }

    public function test_email_only_abandoned_checkout_can_still_be_tracked(): void
    {
        $this->postJson('/checkout/ping', [
            'customer_name' => 'Email Customer',
            'customer_email' => 'customer@example.com',
            'cart_total' => 500,
        ])->assertOk()->assertJsonPath('status', 'tracked');

        $this->assertDatabaseHas('abandoned_checkouts', [
            'customer_email' => 'customer@example.com',
            'customer_phone' => null,
        ]);
    }

    public function test_admin_cannot_create_an_order_from_a_legacy_invalid_phone(): void
    {
        $this->actingAs(User::factory()->create(['role' => 'admin']));

        $checkout = AbandonedCheckout::create([
            'session_id' => 'legacy-invalid-phone',
            'customer_name' => 'Kazi Akter',
            'customer_phone' => '6502530000',
            'shipping_address' => 'Dhaka',
            'cart_total' => 831,
            'cart_items' => [['name' => 'Test product', 'qty' => 1, 'price' => 831]],
        ]);

        $this->post('/admin/abandoned-checkouts/'.$checkout->id.'/create-order')
            ->assertSessionHasErrors('customer_phone');

        $this->assertDatabaseCount('orders', 0);
        $this->assertFalse($checkout->fresh()->is_recovered);
    }

    public function test_completed_storefront_checkout_auto_marks_abandoned_lead_recovered(): void
    {
        $category = \App\Models\Category::create(['name' => 'Apparel', 'slug' => 'apparel', 'is_active' => true]);
        $product = \App\Models\Product::create([
            'category_id' => $category->id,
            'name' => 'Cotton Polo',
            'regular_price' => 850,
            'stock_quantity' => 10,
            'is_published' => true,
        ]);

        $this->post('/cart/add', ['product_id' => $product->id, 'qty' => 1])->assertRedirect();

        $this->postJson('/checkout/ping', [
            'customer_name' => 'Rashedul Islam',
            'customer_phone' => '01719842315',
            'cart_items' => [['product_id' => $product->id, 'name' => 'Cotton Polo', 'qty' => 1, 'price' => 850]],
            'cart_total' => 850,
        ])->assertOk()->assertJsonPath('status', 'tracked');

        $this->assertDatabaseHas('abandoned_checkouts', ['customer_phone' => '01719842315', 'is_recovered' => false]);

        $this->post('/checkout', [
            'customer_name' => 'Rashedul Islam',
            'customer_phone' => '01719842315',
            'shipping_address' => 'House 12, Road 4',
            'city' => 'Dhaka',
            'shipping_zone' => 'inside_dhaka',
            'payment_method' => 'cod',
        ])->assertRedirect()->assertSessionHasNoErrors();

        $this->assertDatabaseHas('abandoned_checkouts', ['customer_phone' => '01719842315', 'is_recovered' => true]);
    }

    public function test_abandoned_checkouts_supports_search_filters_double_conversion_lock_bulk_export_and_rbac(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $category = \App\Models\Category::create(['name' => 'Accessories', 'slug' => 'accessories', 'is_active' => true]);
        $product = \App\Models\Product::create([
            'category_id' => $category->id,
            'name' => 'Leather Wallet',
            'regular_price' => 1200,
            'stock_quantity' => 8,
            'is_published' => true,
        ]);

        $callableLead = AbandonedCheckout::create([
            'session_id' => 'callable-session',
            'customer_name' => 'Farhana Yasmin',
            'customer_phone' => '01811223344',
            'shipping_address' => 'Dhanmondi 27, Dhaka',
            'cart_total' => 1200,
            'cart_items' => [['product_id' => $product->id, 'name' => 'Leather Wallet', 'qty' => 1, 'price' => 1200]],
            'admin_note' => 'Call after 5pm',
            'last_active_at' => now()->subMinutes(20),
        ]);

        // Matching order placed after last_active_at -> triggers has_recent_order flag
        \App\Models\Order::factory()->create([
            'customer_phone' => '01811223344',
            'created_at' => now()->subMinutes(5),
        ]);

        $emptyEmailOnly = AbandonedCheckout::create([
            'session_id' => 'email-only-session',
            'customer_name' => 'Guest Email',
            'customer_phone' => null,
            'customer_email' => 'guest@example.test',
            'cart_total' => 500,
            'cart_items' => [],
            'last_active_at' => now()->subDays(3),
        ]);

        // Search, phone_status, sort, and has_recent_order flag
        $this->actingAs($admin)->get('/admin/abandoned-checkouts?filter=active&q=5pm&phone_status=callable&sort=value_desc')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->component('Admin/AbandonedCheckouts/Index')
                ->where('stats.callable_active', 1)
                ->has('checkouts.data', 1)
                ->where('checkouts.data.0.id', $callableLead->id)
                ->where('checkouts.data.0.has_recent_order', true));

        $this->actingAs($admin)->get('/admin/abandoned-checkouts?phone_status=missing_phone')
            ->assertOk()
            ->assertInertia(fn ($page) => $page->has('checkouts.data', 1)->where('checkouts.data.0.id', $emptyEmailOnly->id));

        // Double conversion lock & empty cart guard
        $this->actingAs($admin)->post('/admin/abandoned-checkouts/'.$callableLead->id.'/create-order')->assertRedirect();
        $this->assertTrue($callableLead->fresh()->is_recovered);

        $this->actingAs($admin)->post('/admin/abandoned-checkouts/'.$callableLead->id.'/create-order')
            ->assertSessionHasErrors('cart');

        // Export CSV contains expected columns & escaped data
        $csv = $this->actingAs($admin)->get('/admin/abandoned-checkouts/export?q=Wallet')
            ->assertOk()
            ->streamedContent();
        $this->assertStringContainsString('Customer Name', $csv);
        $this->assertStringContainsString('Farhana Yasmin', $csv);
        $this->assertStringContainsString('Leather Wallet', $csv);

        // Bulk recover & bulk delete
        $this->actingAs($admin)->post('/admin/abandoned-checkouts/bulk-recover', ['ids' => [$emptyEmailOnly->id]])
            ->assertRedirect()
            ->assertSessionHas('status', '1 abandoned cart(s) marked as recovered.');
        $this->assertTrue($emptyEmailOnly->fresh()->is_recovered);

        $this->actingAs($admin)->post('/admin/abandoned-checkouts/bulk-delete', ['ids' => [$emptyEmailOnly->id]])
            ->assertRedirect()
            ->assertSessionHas('status', '1 abandoned cart record(s) deleted.');
        $this->assertDatabaseMissing('abandoned_checkouts', ['id' => $emptyEmailOnly->id]);

        // RBAC check: abandoned_carts.execute WITHOUT orders.add cannot convert
        $executeOnly = User::factory()->create();
        $executeOnly->forceFill(['role' => 'staff', 'permissions' => ['abandoned_carts.view', 'abandoned_carts.execute']])->save();

        $secondLead = AbandonedCheckout::create([
            'session_id' => 'second-lead',
            'customer_name' => 'Tanvir Ahmed',
            'customer_phone' => '01911223344',
            'shipping_address' => 'Uttara, Dhaka',
            'cart_total' => 1200,
            'cart_items' => [['product_id' => $product->id, 'name' => 'Leather Wallet', 'qty' => 1]],
        ]);

        $this->actingAs($executeOnly)->get('/admin/abandoned-checkouts')
            ->assertOk()
            ->assertInertia(fn ($page) => $page
                ->where('canExecute', true)
                ->where('canAddOrder', false)
                ->where('canEdit', false)
                ->where('canDelete', false));

        $this->actingAs($executeOnly)->post('/admin/abandoned-checkouts/'.$secondLead->id.'/create-order')
            ->assertForbidden();
    }
}
