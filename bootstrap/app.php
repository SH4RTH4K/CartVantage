<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Console\Scheduling\Schedule;

use Illuminate\Support\Facades\Route;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        then: function (): void {
            // Serve on-demand storefront image fallback outside the `web` middleware group:
            // avoids PHP session locks, CSRF tokens, Set-Cookie headers, Inertia shared queries,
            // and database rate-limit writes on every image miss/redirect.
            Route::get('/media/{kind}/{id}/{width}', \App\Http\Controllers\StorefrontImageController::class)
                ->where('kind', 'product|banner|category|logo|favicon')
                ->whereNumber('id')
                ->whereNumber('width')
                ->name('storefront.image');
        },
    )
    ->withSchedule(function (Schedule $schedule): void {
        $schedule->command('store:backup')
            ->dailyAt('02:00')
            ->withoutOverlapping()
            ->when(fn (): bool => app(\App\Services\DatabaseBackupService::class)->scheduledBackupEnabled());
    })
    ->withMiddleware(function (Middleware $middleware): void {
        // This cookie is written by storefront JavaScript so the consent choice is
        // available to the server during checkout. It is intentionally plain and
        // must bypass Laravel's default cookie decryption middleware.
        $middleware->encryptCookies(except: [
            'taqi_marketing_consent',
        ]);

        // Reverse-proxy trust: read from TRUSTED_PROXIES env var.
        // Use '*' only for shared hosting / Cloudflare.
        // For a direct VPS set TRUSTED_PROXIES=127.0.0.1
        // For Cloudflare set TRUSTED_PROXIES=CLOUDFLARE (or their IP ranges).
        $trustedProxies = env('TRUSTED_PROXIES', '127.0.0.1');
        $middleware->trustProxies(at: $trustedProxies);

        $middleware->web(append: [
            \App\Http\Middleware\CanonicalRedirect::class,
            \App\Http\Middleware\SecurityHeaders::class,
            \App\Http\Middleware\HandleInertiaRequests::class,
            \App\Http\Middleware\EnsureActiveCustomer::class,
            \App\Http\Middleware\GuestPageCache::class,
        ]);

        // Exempt courier webhooks from CSRF verification
        $middleware->validateCsrfTokens(except: [
            '/webhooks/courier-status',
        ]);

        $middleware->alias([
            'admin' => \App\Http\Middleware\EnsureAdmin::class,
            'permission' => \App\Http\Middleware\EnsurePermission::class,
            'dropshipping.enabled' => \App\Http\Middleware\EnsureDropshippingEnabled::class,
            'testing.readonly' => \App\Http\Middleware\BlockMutationsInTestingMode::class,
        ]);

        // Guests hitting an auth-protected storefront page go to the customer login.
        $middleware->redirectGuestsTo(fn () => route('login'));
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Translation credentials must never be copied into the session's old-input bag.
        $exceptions->dontFlash(['api_key']);

        // Admin settings/fetch calls send Accept: application/json but are not under /api.
        // Without this, validation/upload errors return HTML and the UI shows "Unexpected token '<'".
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => ! $request->header('X-Inertia') && (
                $request->expectsJson()
                || ($request->ajax() && ! $request->header('X-Inertia'))
                || $request->is('api/*')
            ),
        );

        // Render branded Storefront 404 recovery page (preserving HTTP 404 + X-Robots-Tag + CSP)
        // for broken storefront links, deleted products/categories, and Inertia SPA visits.
        $exceptions->render(function (\Symfony\Component\HttpKernel\Exception\NotFoundHttpException $e, Request $request) {
            $service = app(\App\Services\StorefrontNotFoundService::class);

            if (! $service->shouldRenderStorefrontNotFound($request)) {
                return null;
            }

            return $service->render($request);
        });
    })->create();
