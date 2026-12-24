<?php

namespace Tests\Feature;

use App\Models\User;
use App\Services\ErrorRedirectConfigService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Session\TokenMismatchException;
use Illuminate\Support\Facades\Route;
use Inertia\Testing\AssertableInertia as Assert;
use Tests\TestCase;

class HttpErrorRecoveryTest extends TestCase
{
    use RefreshDatabase;

    public function test_non_404_http_errors_render_branded_inertia_and_preserve_status_and_headers(): void
    {
        Route::middleware('web')->group(function (): void {
            Route::get('/_test/err/401', fn () => abort(401));
            Route::get('/_test/err/403', fn () => abort(403));
            Route::get('/_test/err/419', function (): void {
                throw new TokenMismatchException('CSRF token mismatch.');
            });
            Route::get('/_test/err/429', function (): void {
                throw new ThrottleRequestsException('Too Many Attempts.', null, ['Retry-After' => '18']);
            });
            Route::get('/_test/err/500', fn () => abort(500));
            Route::get('/_test/err/503', fn () => abort(503));
        });

        // 405 Method Not Allowed on POST-only endpoint (/logout) using PUT
        $res405 = $this->put('/logout');
        $res405->assertStatus(405);
        $res405->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res405->assertHeader('X-Frame-Options', 'SAMEORIGIN');
        $res405->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 405)
            ->where('scope', 'storefront')
            ->where('actionMode', 'home')
            ->where('targetUrl', '/')
        );

        // 401 Unauthorized -> targets /login
        $res401 = $this->get('/_test/err/401');
        $res401->assertStatus(401);
        $res401->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res401->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 401)
            ->where('actionMode', 'login')
            ->where('targetUrl', '/login')
        );

        // 403 Forbidden -> targets /
        $res403 = $this->get('/_test/err/403');
        $res403->assertForbidden();
        $res403->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res403->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 403)
            ->where('targetUrl', '/')
        );

        // 419 Page Expired -> reload current GET page
        $res419 = $this->get('/_test/err/419');
        $res419->assertStatus(419);
        $res419->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res419->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 419)
            ->where('actionMode', 'reload')
            ->where('actionKind', 'reload')
        );

        // 429 Too Many Requests -> respects Retry-After floor cleanly
        $res429 = $this->get('/_test/err/429');
        $res429->assertStatus(429);
        $res429->assertHeader('Retry-After', '18');
        $res429->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res429->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 429)
            ->where('redirectSeconds', 18)
            ->where('actionKind', 'reload')
        );

        // 500 Server Error -> recovery page
        $res500 = $this->get('/_test/err/500');
        $res500->assertStatus(500);
        $res500->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res500->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 500)
            ->where('targetUrl', '/')
        );

        // 503 Service Unavailable -> lightweight Blade maintenance fallback, zero redirect loop to /
        $res503 = $this->get('/_test/err/503');
        $res503->assertStatus(503);
        $res503->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res503->assertHeader('X-Frame-Options', 'SAMEORIGIN');
        $res503->assertSee('name="robots" content="noindex, nofollow"', false);
        $res503->assertSee('503 • Maintenance', false);
    }

    public function test_inertia_spa_non_404_errors_return_inertia_json_without_triggering_error_modal(): void
    {
        $res405 = $this->put('/logout', [], ['X-Inertia' => 'true']);
        $res405->assertStatus(405);
        $res405->assertHeader('X-Inertia', 'true');
        $res405->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res405->assertJsonPath('component', 'Errors/HttpError');
        $res405->assertJsonPath('props.statusCode', 405);
        $this->assertNotEmpty($res405->json('version'));
        $this->assertNotEmpty($res405->json('props.app.name'));
    }

    public function test_admin_errors_and_unauth_redirects_preserve_admin_scope_and_security_headers(): void
    {
        // Unauthenticated /account 302 redirect gains SecurityHeaders
        $unauthAccount = $this->get('/account');
        $unauthAccount->assertRedirect('/login');
        $unauthAccount->assertHeader('X-Frame-Options', 'SAMEORIGIN');
        $unauthAccount->assertHeader('X-Content-Type-Options', 'nosniff');

        // Staff lacking dashboard.view / roles.view hitting /admin/roles stays inside /admin portal
        $staff = User::factory()->create([
            'role' => 'staff',
            'permissions' => ['orders.view'],
        ]);

        $res403 = $this->actingAs($staff)->get('/admin/roles');
        $res403->assertForbidden();
        $res403->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $res403->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 403)
            ->where('scope', 'admin')
            ->where('targetUrl', '/admin/orders')
        );

        // Admin missing page returns Admin-scoped 404 (not storefront / redirect)
        $resAdmin404 = $this->actingAs($staff)->get('/admin/non-existent-admin-section');
        $resAdmin404->assertNotFound();
        $resAdmin404->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $resAdmin404->assertInertia(fn (Assert $page) => $page
            ->component('Errors/HttpError')
            ->where('statusCode', 404)
            ->where('scope', 'admin')
            ->where('targetUrl', '/admin/orders')
        );
    }

    public function test_production_errors_emit_strict_csp_and_hsts_even_on_server_errors(): void
    {
        config(['app.env' => 'production', 'app.debug' => false]);
        $this->app['env'] = 'production';

        Route::middleware('web')->get('/_test/err/prod-500', function (): void {
            throw new \RuntimeException('Simulated failure');
        });

        $res = $this->get('https://127.0.0.1/_test/err/prod-500');
        $res->assertStatus(500);
        $res->assertHeader('X-Robots-Tag', 'noindex, nofollow');
        $this->assertStringContainsString("script-src 'self' 'nonce-", (string) $res->headers->get('Content-Security-Policy'));
        $this->assertStringContainsString('max-age=31536000', (string) $res->headers->get('Strict-Transport-Security'));
    }

    public function test_admin_error_redirects_panel_enforces_rbac_validates_loop_and_xss_safety_and_syncs_theme(): void
    {
        $viewer = User::factory()->create(['role' => 'staff', 'permissions' => ['error_redirects.view']]);
        $editor = User::factory()->create(['role' => 'staff', 'permissions' => ['error_redirects.view', 'error_redirects.edit']]);

        $this->actingAs($viewer)
            ->get('/admin/settings/error-redirects')
            ->assertOk()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Admin/ErrorRedirects')
                ->where('canEdit', false)
            );

        $defaults = ErrorRedirectConfigService::defaults();

        $this->actingAs($viewer)
            ->put('/admin/settings/error-redirects', $defaults)
            ->assertForbidden();

        $this->actingAs($viewer)
            ->post('/admin/settings/error-redirects/reset')
            ->assertForbidden();

        // Reject external URL open-redirect in custom_url & reject 'home' mode on 503
        $invalid = $defaults;
        $invalid['rules']['404']['target_mode'] = 'custom';
        $invalid['rules']['404']['custom_url'] = 'https://evil.example/phish';
        $invalid['rules']['503']['target_mode'] = 'home';

        $this->actingAs($editor)
            ->put('/admin/settings/error-redirects', $invalid)
            ->assertSessionHasErrors(['rules.404.custom_url', 'rules.503.target_mode']);

        // Valid save updates rules and synchronizes Theme's 404 flags bi-directionally
        $valid = $defaults;
        $valid['global']['admin_stay_in_portal'] = true;
        $valid['rules']['404']['enabled'] = true;
        $valid['rules']['404']['delay_seconds'] = 11;
        $valid['rules']['404']['target_mode'] = 'shop';
        $valid['rules']['403']['enabled'] = true;
        $valid['rules']['403']['target_mode'] = 'custom';
        $valid['rules']['403']['custom_url'] = '/contact';

        $this->actingAs($editor)
            ->put('/admin/settings/error-redirects', $valid)
            ->assertRedirect();

        $this->assertSame('1', setting('not_found_auto_redirect_enabled'));
        $this->assertSame('11', setting('not_found_redirect_seconds'));

        // Verify live storefront 404 now honors delay=11 & targetUrl=/shop
        $this->get('/product/missing-synced-check-000123')
            ->assertNotFound()
            ->assertInertia(fn (Assert $page) => $page
                ->component('Storefront/NotFound')
                ->where('redirectSeconds', 11)
                ->where('redirectUrl', '/shop')
            );

        // Reset restores defaults cleanly
        $this->actingAs($editor)
            ->post('/admin/settings/error-redirects/reset')
            ->assertRedirect();

        $this->assertSame('6', setting('not_found_redirect_seconds'));
    }
}
