<?php

namespace Tests\Feature;

use App\Models\Setting;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Inertia\Testing\AssertableInertia as Assert;
use PHPUnit\Framework\Attributes\Test;
use Tests\TestCase;

class PopupNotificationTest extends TestCase
{
    use RefreshDatabase;

    private array $cleanupFiles = [];

    protected function setUp(): void
    {
        parent::setUp();
        $this->withoutVite();
    }

    protected function tearDown(): void
    {
        foreach ($this->cleanupFiles as $file) {
            if (is_file($file)) {
                @unlink($file);
            }
        }
        parent::tearDown();
    }

    #[Test]
    public function rbac_enforces_popup_view_vs_edit_capabilities(): void
    {
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['popup.view']]);
        $this->actingAs($viewer)->get('/admin/popup-notification')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canEdit', false));

        $this->actingAs($viewer)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => 'Blocked',
            'popup_delay_seconds' => 3,
            'popup_frequency' => 'once_per_session',
        ])->assertForbidden();

        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['popup.view', 'popup.edit']]);
        $this->actingAs($editor)->get('/admin/popup-notification')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page->where('canEdit', true));
    }

    #[Test]
    public function validation_blocks_blank_enabled_popup_and_unsafe_links(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => '',
            'popup_text' => '',
            'popup_btn_label' => '',
            'popup_delay_seconds' => 3,
            'popup_frequency' => 'once_per_session',
        ])->assertSessionHasErrors('popup_enabled');

        $this->actingAs($admin)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => 'Flash Promo',
            'popup_link' => 'javascript:alert(1)',
            'popup_delay_seconds' => 3,
            'popup_frequency' => 'once_per_session',
        ])->assertSessionHasErrors('popup_link');

        $this->actingAs($admin)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => 'Weekend Offer',
            'popup_link' => '/shop?flash_sale=1',
            'popup_btn_label' => 'Shop Deals',
            'popup_delay_seconds' => 45,
            'popup_frequency' => 'every_24h',
        ])->assertSessionHasNoErrors();

        $this->assertSame('1', Setting::get('popup_enabled'));
        $this->assertSame('/shop?flash_sale=1', Setting::get('popup_link'));
        $this->assertSame('45', Setting::get('popup_delay_seconds'));
    }

    #[Test]
    public function upload_replacement_and_removal_clean_old_files_and_bump_version(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);
        $pngB64 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

        $this->actingAs($admin)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => 'Promo V1',
            'popup_delay_seconds' => 2,
            'popup_frequency' => 'once_per_session',
            'popup_image_file_b64' => $pngB64,
            'popup_image_file_name' => 'promo1.png',
        ])->assertSessionHasNoErrors();

        $firstRel = (string) Setting::get('popup_image');
        $firstAbs = public_path($firstRel);
        $this->cleanupFiles[] = $firstAbs;
        $this->assertNotEmpty($firstRel);
        $this->assertTrue(is_file($firstAbs));

        // Replace upload -> deletes old image automatically
        $this->actingAs($admin)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => 'Promo V2',
            'popup_delay_seconds' => 5,
            'popup_frequency' => 'once_per_session',
            'popup_image_file_b64' => $pngB64,
            'popup_image_file_name' => 'promo2.png',
            'reset_views' => true,
        ])->assertSessionHasNoErrors();

        $secondRel = (string) Setting::get('popup_image');
        $secondAbs = public_path($secondRel);
        $this->cleanupFiles[] = $secondAbs;
        $this->assertNotSame($firstRel, $secondRel);
        $this->assertFalse(is_file($firstAbs));
        $this->assertTrue(is_file($secondAbs));
        $this->assertSame('2', Setting::get('popup_version'));

        // Shared storefront Inertia prop reflects new popup_version = 2
        auth()->logout();
        $this->get('/')->assertOk()->assertInertia(fn (Assert $page) => $page
            ->where('popup.enabled', true)
            ->where('popup.title', 'Promo V2')
            ->where('popup.version', 2));

        // Removing image deletes file from disk cleanly
        $this->actingAs($admin)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => 'Text Only',
            'popup_delay_seconds' => 3,
            'popup_frequency' => 'once_per_session',
            'remove_image' => true,
        ])->assertSessionHasNoErrors();

        $this->assertSame('', Setting::get('popup_image'));
        $this->assertFalse(is_file($secondAbs));
    }

    #[Test]
    public function homepage_settings_save_does_not_overwrite_popup_configuration(): void
    {
        $admin = User::factory()->create(['role' => 'admin']);

        $this->actingAs($admin)->post('/admin/popup-notification', [
            'popup_enabled' => true,
            'popup_title' => 'Protected Popup',
            'popup_text' => 'Do not overwrite',
            'popup_link' => '/shop',
            'popup_btn_label' => 'Explore',
            'popup_delay_seconds' => 10,
            'popup_frequency' => 'every_24h',
        ])->assertSessionHasNoErrors();

        $this->actingAs($admin)->put('/admin/settings/homepage', [
            'homepage_flash_sale_enabled' => true,
            'homepage_flash_sale_limit' => 8,
            'homepage_flash_sale_order' => 'manual',
            'popup_enabled' => false,
            'popup_text' => 'Stale Clobber',
            'popup_delay_seconds' => 0,
        ])->assertSessionHasNoErrors();

        $this->assertSame('1', Setting::get('popup_enabled'));
        $this->assertSame('Protected Popup', Setting::get('popup_title'));
        $this->assertSame('Do not overwrite', Setting::get('popup_text'));
        $this->assertSame('10', Setting::get('popup_delay_seconds'));
    }
}
