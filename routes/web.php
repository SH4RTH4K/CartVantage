<?php

use App\Http\Controllers\AbandonedCheckoutController;
use App\Http\Controllers\AccountController;
use App\Http\Controllers\Admin\AdminInvoiceController;
use App\Http\Controllers\Admin\AdminPopupController;
use App\Http\Controllers\Admin\AdminUserController;
use App\Http\Controllers\Admin\AnalyticsController;
use App\Http\Controllers\Admin\ApplicationUpdateController;
use App\Http\Controllers\Admin\AuthController;
use App\Http\Controllers\Admin\BannerController as AdminBannerController;
use App\Http\Controllers\Admin\BlockedDeviceController;
use App\Http\Controllers\Admin\BlockedIpController;
use App\Http\Controllers\Admin\BlockedPhoneController;
use App\Http\Controllers\Admin\CategoryController as AdminCategoryController;
use App\Http\Controllers\Admin\ContactFormFieldController as AdminContactFormFieldController;
use App\Http\Controllers\Admin\ContactMessageController as AdminContactMessageController;
use App\Http\Controllers\Admin\CouponController as AdminCouponController;
use App\Http\Controllers\Admin\CourierController;
use App\Http\Controllers\Admin\CustomerController as AdminCustomerController;
use App\Http\Controllers\Admin\DashboardController;
use App\Http\Controllers\Admin\DropshippingController;
use App\Http\Controllers\Admin\ErrorRedirectController;
use App\Http\Controllers\Admin\FakeOrderGuardController;
use App\Http\Controllers\Admin\FeatureController as AdminFeatureController;
use App\Http\Controllers\Admin\FlashSaleController as AdminFlashSaleController;
use App\Http\Controllers\Admin\InventoryController as AdminInventoryController;
use App\Http\Controllers\Admin\LandingPageController as AdminLandingPageController;
use App\Http\Controllers\Admin\MediaController as AdminMediaController;
use App\Http\Controllers\Admin\OrderController as AdminOrderController;
use App\Http\Controllers\Admin\OrderSourcingController;
use App\Http\Controllers\Admin\OptimizedImageController;
use App\Http\Controllers\Admin\ProductController as AdminProductController;
use App\Http\Controllers\Admin\ProductCtaController;
use App\Http\Controllers\Admin\ReviewController as AdminReviewController;
use App\Http\Controllers\Admin\RoleController;
use App\Http\Controllers\Admin\SeoCompletionController;
use App\Http\Controllers\Admin\SettingController;
use App\Http\Controllers\Admin\SkuConfigurationController;
use App\Http\Controllers\Admin\SupplierController;
use App\Http\Controllers\Admin\SystemHealthController;
use App\Http\Controllers\Admin\TranslationSettingsController;
use App\Http\Controllers\Admin\VariantConfigurationController;
use App\Http\Controllers\Auth\LoginController;
use App\Http\Controllers\Auth\OtpController;
use App\Http\Controllers\Auth\PasswordResetController;
use App\Http\Controllers\Auth\RegisterController;
use App\Http\Controllers\CartController;
use App\Http\Controllers\CheckoutController;
use App\Http\Controllers\ContactController;
use App\Http\Controllers\HomeController;
use App\Http\Controllers\LandingPageController;
use App\Http\Controllers\LegacyStorefrontUrlController;
use App\Http\Controllers\MerchantFeedController;
use App\Http\Controllers\NewsletterController;
use App\Http\Controllers\PageController;
use App\Http\Controllers\ProductController;
use App\Http\Controllers\QuickOrderController;
use App\Http\Controllers\ReviewController;
use App\Http\Controllers\ShopController;
use App\Http\Controllers\SecurityTxtController;
use App\Http\Controllers\ShoppingGuideController;
use App\Http\Controllers\SitemapController;
use App\Http\Controllers\StorefrontImageController;
use App\Http\Controllers\TrackOrderController;
use App\Http\Controllers\WishlistController;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

/*
|--------------------------------------------------------------------------
| Storefront
|--------------------------------------------------------------------------
*/
Route::get('/', [HomeController::class, 'index'])->name('home');
Route::get('/home/products/load-more', [HomeController::class, 'loadMore'])->name('home.products.load-more');
Route::get('/home/category-products/load-more', [HomeController::class, 'loadMoreCategoryProducts'])->name('home.category-products.load-more');
Route::get('/home/flash-sale/load-more', [HomeController::class, 'loadMoreFlashProducts'])->name('home.flash-sale.load-more');
Route::get('/lp/{slug}', [LandingPageController::class, 'show'])->name('landing.show');
Route::get('/campaign/{slug}', [LandingPageController::class, 'show'])->name('campaign.show');
Route::post('/lp/{slug}/order', [LandingPageController::class, 'order'])->middleware('throttle:60,1')->name('landing.order');
Route::post('/campaign/{slug}/order', [LandingPageController::class, 'order'])->middleware('throttle:60,1');
Route::get('/shop', [ShopController::class, 'index'])->name('shop');
Route::get('/search/suggestions', [ShopController::class, 'suggestions'])->middleware('throttle:60,1')->name('search.suggestions');
Route::get('/product-category/{legacyCategory}', [LegacyStorefrontUrlController::class, 'category'])->name('legacy.category');
Route::redirect('/category/watch', '/category/watches', 301);
Route::redirect('/category/airpod', '/category/airpods', 301);
Route::redirect('/category/others', '/category/miscellaneous-products', 301);
Route::get('/category/{category}', [ShopController::class, 'index'])->name('shop.category');
Route::get('/product/{product}/variants', [ProductController::class, 'variants'])->name('product.variants');
Route::get('/product/{product}', [ProductController::class, 'show'])->name('product.show');
Route::permanentRedirect('/home-02', '/')->name('home.two');
Route::permanentRedirect('/home-03', '/')->name('home.three');
Route::get('/about', [PageController::class, 'about'])->name('about');
Route::get('/blog', [ShoppingGuideController::class, 'index'])->name('blog');
Route::get('/blog/{slug}', [ShoppingGuideController::class, 'show'])->name('blog.detail');
Route::post('/newsletter/subscribe', [NewsletterController::class, 'store'])->middleware('throttle:20,1')->name('newsletter.subscribe');
Route::post('/product/{product}/reviews', [ReviewController::class, 'store'])
    ->middleware('auth')
    ->name('product.reviews.store');

Route::get('/cart', [CartController::class, 'index'])->name('cart.index');
Route::post('/cart/add', [CartController::class, 'add'])->middleware('throttle:120,1')->name('cart.add');
Route::post('/cart/buy-now', [CartController::class, 'buyNow'])->middleware('throttle:120,1')->name('cart.buy-now');
Route::post('/cart/update', [CartController::class, 'update'])->middleware('throttle:120,1')->name('cart.update');
Route::post('/cart/remove', [CartController::class, 'remove'])->middleware('throttle:120,1')->name('cart.remove');
Route::post('/cart/remove-many', [CartController::class, 'removeMany'])->middleware('throttle:120,1')->name('cart.remove-many');

Route::get('/checkout', [CheckoutController::class, 'show'])->name('checkout.show');
Route::post('/checkout', [CheckoutController::class, 'store'])->middleware('throttle:60,1')->name('checkout.store');
Route::post('/quick-order', [QuickOrderController::class, 'store'])->middleware('throttle:60,1')->name('quick-order.store');
Route::post('/quick-order/coupon', [QuickOrderController::class, 'validateCoupon'])->middleware('throttle:60,1')->name('quick-order.coupon');
Route::post('/checkout/coupon', [CheckoutController::class, 'applyCoupon'])->middleware('throttle:60,1')->name('checkout.coupon.apply');
Route::post('/checkout/coupon/remove', [CheckoutController::class, 'removeCoupon'])->middleware('throttle:60,1')->name('checkout.coupon.remove');
Route::get('/order/{order}', [CheckoutController::class, 'confirmation'])->name('order.confirmation');
Route::get('/order/{order}/invoice', [AdminInvoiceController::class, 'customerInvoice'])->name('order.invoice');

// Order tracking (public)
Route::get('/track', [TrackOrderController::class, 'show'])->name('track');
Route::post('/track', [TrackOrderController::class, 'find'])->middleware('throttle:60,1')->name('track.find');

// Abandoned Checkout Tracking
Route::post('/checkout/ping', [AbandonedCheckoutController::class, 'ping'])->middleware('throttle:120,1');

// Wishlist
Route::get('/wishlist', [WishlistController::class, 'index'])->name('wishlist');
Route::get('/api/wishlist/resolve', [WishlistController::class, 'resolve'])->middleware('throttle:60,1')->name('wishlist.resolve');

// Legal & pages
Route::get('/terms', [PageController::class, 'terms'])->name('terms');
Route::get('/privacy', [PageController::class, 'privacy'])->name('privacy');
Route::get('/refund-policy', [PageController::class, 'refund'])->name('refund');
Route::get('/return-policy', [PageController::class, 'refund'])->name('return-policy');
Route::get('/shipping', [PageController::class, 'shipping'])->name('shipping');
Route::get('/contact', [PageController::class, 'contact'])->name('contact');
Route::post('/contact', [ContactController::class, 'store'])->middleware('throttle:30,1')->name('contact.store');
Route::get('/page/{slug}', [PageController::class, 'show'])->name('page');

// SEO
Route::get('/manifest.webmanifest', function () {
    $siteName = site_name();
    $trimmed = trim(preg_replace('/\s+/u', ' ', $siteName) ?? $siteName);
    $shortName = mb_strlen($trimmed) <= 12
        ? $trimmed
        : (mb_strlen(explode(' ', $trimmed)[0] ?? '') >= 2 && mb_strlen(explode(' ', $trimmed)[0] ?? '') <= 12
            ? explode(' ', $trimmed)[0]
            : mb_substr($trimmed, 0, 12));

    $iconPath = null;
    foreach ([trim((string) setting('favicon', '')), trim((string) setting('logo', ''))] as $candidate) {
        if ($candidate !== '' && branding_asset_is_usable($candidate) && str_ends_with(strtolower($candidate), '.png')) {
            $rel = ltrim($candidate, '/');
            if (is_file(public_path($rel))) {
                $iconPath = asset($rel);
                break;
            }
        }
    }
    $iconUrl = $iconPath ?: asset('theme/seo-preview.png');

    return response()->json([
        'name' => $siteName,
        'short_name' => $shortName ?: 'CartVantage',
        'start_url' => '/',
        'display' => 'browser',
        'theme_color' => '#f15a24',
        'background_color' => '#ffffff',
        'icons' => [
            ['src' => $iconUrl, 'sizes' => '192x192', 'type' => 'image/png'],
            ['src' => $iconUrl, 'sizes' => '512x512', 'type' => 'image/png'],
        ],
    ], 200, [
        'Content-Type' => 'application/manifest+json; charset=utf-8',
        'Cache-Control' => 'public, max-age=3600',
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
})->name('manifest');
Route::get('/.well-known/security.txt', SecurityTxtController::class)->name('security.txt');
Route::get('/security.txt', SecurityTxtController::class)->name('security.txt.legacy');
Route::get('/merchant-feed.xml', MerchantFeedController::class)->name('merchant.feed');
Route::get('/sitemap.xml', [SitemapController::class, 'index'])->name('sitemap');
Route::get('/sitemaps/products.xml', [SitemapController::class, 'child'])->defaults('type', 'products')->name('sitemap.products');
Route::get('/sitemaps/categories.xml', [SitemapController::class, 'child'])->defaults('type', 'categories')->name('sitemap.categories');
Route::get('/sitemaps/pages.xml', [SitemapController::class, 'child'])->defaults('type', 'pages')->name('sitemap.pages');
Route::get('/sitemaps/blogs.xml', [SitemapController::class, 'child'])->defaults('type', 'blogs')->name('sitemap.blogs');
Route::get('/robots.txt', [SitemapController::class, 'robots'])->name('robots');
Route::get('/llms.txt', [SitemapController::class, 'llms'])->name('llms');

/*
|--------------------------------------------------------------------------
| Customer authentication & account
|--------------------------------------------------------------------------
*/
Route::middleware('guest')->group(function () {
    Route::get('/login', [LoginController::class, 'show'])->name('login');
    Route::post('/login', [LoginController::class, 'login'])->middleware('throttle:30,1')->name('login.store');
    Route::get('/register', [RegisterController::class, 'show'])->name('register');
    Route::post('/register', [RegisterController::class, 'store'])->middleware('throttle:30,1')->name('register.store');
    Route::get('/forgot-password', [PasswordResetController::class, 'showRequest'])->name('password.request');
    Route::post('/forgot-password', [PasswordResetController::class, 'sendCode'])->middleware('throttle:15,1')->name('password.email');
    Route::get('/reset-password', [PasswordResetController::class, 'showReset'])->name('password.reset');
    Route::post('/reset-password', [PasswordResetController::class, 'reset'])->middleware('throttle:15,1')->name('password.update');
});

// Email OTP verification (accessible mid-flow)
Route::get('/verify', [OtpController::class, 'show'])->name('verify');
Route::post('/verify', [OtpController::class, 'verify'])->middleware('throttle:30,1')->name('verify.store');
Route::post('/verify/resend', [OtpController::class, 'resend'])->middleware('throttle:15,1')->name('verify.resend');

Route::post('/logout', [LoginController::class, 'logout'])->name('logout');

Route::middleware('auth')->group(function () {
    Route::get('/account', [AccountController::class, 'index'])->name('account');
    Route::get('/account/orders/{order}', [AccountController::class, 'showOrder'])->name('account.orders.show');
    Route::post('/account/orders/{order}/cancel', [AccountController::class, 'cancelOrder'])->name('account.orders.cancel');
    Route::put('/account/profile', [AccountController::class, 'updateProfile'])->name('account.profile');
    Route::put('/account/password', [AccountController::class, 'updatePassword'])->name('account.password');
    Route::post('/wishlist/toggle', [WishlistController::class, 'toggle'])->name('wishlist.toggle');
    Route::post('/wishlist/sync', [WishlistController::class, 'sync'])->name('wishlist.sync');
    Route::delete('/wishlist/clear', [WishlistController::class, 'clear'])->name('wishlist.clear');
});

/*
|--------------------------------------------------------------------------
| Admin
|--------------------------------------------------------------------------
*/
Route::prefix('admin')->name('admin.')->group(function () {
    // Guest (login)
    Route::get('login', [AuthController::class, 'showLogin'])->name('login');
    Route::post('login', [AuthController::class, 'login'])->middleware('throttle:30,1')->name('login.attempt');
    Route::post('logout', [AuthController::class, 'logout'])->name('logout');

    // Protected (testing.readonly blocks save/delete/verify while TESTING_MODE=true)
    Route::middleware(['admin', 'testing.readonly'])->group(function () {
        Route::get('/', [DashboardController::class, 'index'])->name('dashboard');
        Route::get('quick-search', [DashboardController::class, 'quickSearch'])->name('quick-search');
        Route::get('analytics', [AnalyticsController::class, 'index'])->name('analytics.index');
        Route::get('analytics/export', [AnalyticsController::class, 'export'])->name('analytics.export');

        // SKU setup belongs to the whole catalogue, independently of supplier integrations.
        Route::prefix('sku-configuration')->name('sku-configuration.')->group(function () {
            Route::get('/', [SkuConfigurationController::class, 'index'])->middleware('permission:sku_configuration.view')->name('index');
            Route::patch('/', [SkuConfigurationController::class, 'update'])->middleware('permission:sku_configuration.edit')->name('update');
            Route::post('preview', [SkuConfigurationController::class, 'preview'])->middleware('permission:sku_configuration.execute')->name('preview');
            Route::post('apply', [SkuConfigurationController::class, 'apply'])->middleware('permission:sku_configuration.execute')->name('apply');
            Route::get('runs/{run}', [SkuConfigurationController::class, 'runDetails'])->whereNumber('run')->middleware('permission:sku_configuration.view')->name('runs.show');
        });
        Route::redirect('dropshipping/sku-configuration', '/admin/sku-configuration')->middleware('permission:sku_configuration.view');

        // Global Color Variants (কালার অপশন) & Size Variants (সাইজ অপশন) preset configuration.
        Route::prefix('variant-configuration')->name('variant-configuration.')->group(function () {
            Route::get('/', [VariantConfigurationController::class, 'index'])->middleware('permission:variant_configuration.view')->name('index');
            Route::put('/', [VariantConfigurationController::class, 'update'])->middleware('permission:variant_configuration.edit')->name('update');
        });

        // Inventory
        Route::get('inventory', [AdminInventoryController::class, 'index'])->middleware('permission:inventory.view')->name('inventory.index');
        Route::get('inventory/history', [AdminInventoryController::class, 'movements'])->middleware('permission:stock_history.view')->name('inventory.movements');
        Route::get('inventory/history/export', [AdminInventoryController::class, 'exportHistory'])->middleware('permission:stock_history.execute')->name('inventory.movements.export');
        Route::get('inventory/export', [AdminInventoryController::class, 'export'])->middleware('permission:inventory.execute')->name('inventory.export');
        Route::post('inventory/adjust', [AdminInventoryController::class, 'adjust'])->middleware('permission:inventory.edit')->name('inventory.adjust');
        Route::get('inventory/{product:id}/history', [AdminInventoryController::class, 'history'])->middleware('permission:stock_history.view')->name('inventory.history');
        Route::post('inventory/{product:id}/resume-sync', [AdminInventoryController::class, 'resume'])->middleware('permission:inventory.execute')->name('inventory.resume-sync');
        Route::patch('inventory/{product:id}/stock', [AdminInventoryController::class, 'updateStock'])->middleware('permission:inventory.edit')->name('inventory.stock');

        // Supplier management is a separate admin area. Dropshipping tools remain under Integrations.
        Route::get('suppliers', [SupplierController::class, 'index'])->middleware('permission:suppliers.view')->name('suppliers.index');
        Route::get('suppliers/create', [SupplierController::class, 'create'])->middleware('permission:suppliers.add')->name('suppliers.create');
        Route::get('suppliers/lookup', [SupplierController::class, 'lookup'])->name('suppliers.lookup');
        Route::post('suppliers/bulk', [SupplierController::class, 'bulk'])->middleware('permission:suppliers.edit')->name('suppliers.bulk');
        Route::get('suppliers/report', [SupplierController::class, 'report'])->middleware('permission:supplier_reports.view')->name('suppliers.report');
        Route::post('suppliers', [SupplierController::class, 'store'])->middleware('permission:suppliers.add')->name('suppliers.store');
        Route::get('suppliers/{supplier}/edit', [SupplierController::class, 'edit'])->middleware('permission:suppliers.edit')->name('suppliers.edit');
        Route::get('suppliers/{supplier}', [SupplierController::class, 'show'])->middleware('permission:suppliers.view')->name('suppliers.show');
        Route::patch('suppliers/{supplier}', [SupplierController::class, 'update'])->middleware('permission:suppliers.edit')->name('suppliers.update');
        Route::patch('suppliers/{supplier}/toggle', [SupplierController::class, 'toggle'])->middleware('permission:suppliers.edit')->name('suppliers.toggle');

        // Dropshipping integration (all supplier work is queued)
        Route::middleware(['dropshipping.enabled', 'permission:dropshipping.manage'])
            ->prefix('dropshipping')->name('dropshipping.')
            ->group(function () {
                Route::get('/', [DropshippingController::class, 'index'])->name('index');
                // Ordered legacy-style submenu destinations. Dedicated screens
                // can replace these aliases without changing the navigation.
                Route::get('products', [DropshippingController::class, 'supplierProducts'])->name('products');
                Route::get('imported', [DropshippingController::class, 'importedProducts'])->name('imported');
                Route::get('media', [DropshippingController::class, 'mediaCleanup'])->name('media');
                Route::post('media/cleanup-orphans', [DropshippingController::class, 'cleanupOrphanedSupplierMedia'])->name('media.cleanup-orphans');
                Route::get('storage', [DropshippingController::class, 'storageUsage'])->name('storage');
                Route::get('migrations', [DropshippingController::class, 'databaseMigration'])->name('migrations');
                Route::get('categories', [DropshippingController::class, 'categoryMapping'])->name('categories');
                Route::post('categories/{supplierCategory}/map', [DropshippingController::class, 'mapCategory'])->name('categories.map');
                Route::post('categories/{supplierCategory}/image', [DropshippingController::class, 'uploadCategoryImage'])->name('categories.image');
                Route::get('variations', [DropshippingController::class, 'variationMapping'])->name('variations');
                Route::post('variations/auto-map', [DropshippingController::class, 'autoMapVariations'])->name('variations.auto-map');
                Route::post('variations/{variant}/map', [DropshippingController::class, 'mapVariation'])->name('variations.map');
                Route::get('pricing', [DropshippingController::class, 'pricingRules'])->name('pricing');
                Route::patch('suppliers/{supplier}/pricing', [DropshippingController::class, 'updatePricing'])->name('suppliers.pricing');
                Route::patch('suppliers/{supplier}/price-mapping', [DropshippingController::class, 'updatePriceMapping'])->name('suppliers.price-mapping');
                Route::post('suppliers/{supplier}/pricing/preview', [DropshippingController::class, 'previewPricing'])->name('suppliers.pricing.preview');
                Route::get('settings', [DropshippingController::class, 'apiSettings'])->name('settings');
                Route::get('sync-runs', [DropshippingController::class, 'syncRuns'])->name('sync-runs');
                Route::post('driver-profiles', [DropshippingController::class, 'storeDriverProfile'])->name('driver-profiles.store');
                Route::patch('driver-profiles/{profile}', [DropshippingController::class, 'updateDriverProfile'])->name('driver-profiles.update');
                Route::patch('driver-profiles/{profile}/toggle', [DropshippingController::class, 'toggleDriverProfile'])->name('driver-profiles.toggle');
                Route::post('suppliers', [DropshippingController::class, 'store'])->name('suppliers.store');
                Route::post('products/{supplierProduct}/import', [DropshippingController::class, 'importSupplierProduct'])->name('products.import');
                Route::post('supplier-products/{supplierProduct}/relink', [DropshippingController::class, 'relinkSupplierProduct'])->name('supplier-products.relink');
                Route::post('products/bulk-import', [DropshippingController::class, 'bulkImportSupplierProducts'])->name('products.bulk-import');
                Route::patch('imported/{product}/publish', [DropshippingController::class, 'publishImportedProduct'])->name('imported.publish');
                Route::post('imported/bulk-publish', [DropshippingController::class, 'bulkPublishImportedProducts'])->name('imported.bulk-publish');
                Route::post('imported/bulk-prices', [DropshippingController::class, 'bulkUpdateImportedProductPrices'])->name('imported.bulk-prices');
                Route::post('imported/bulk-prices/restore', [DropshippingController::class, 'restoreImportedProductPrices'])->name('imported.bulk-prices.restore');
                Route::post('imported/bulk-unpublish', [DropshippingController::class, 'bulkUnpublishImportedProducts'])->name('imported.bulk-unpublish');
                Route::post('imported/bulk-sync', [DropshippingController::class, 'bulkSyncImportedProducts'])->name('imported.bulk-sync');
                Route::post('imported/bulk-sync-filtered', [DropshippingController::class, 'bulkSyncFilteredImportedProducts'])->name('imported.bulk-sync-filtered');
                Route::post('suppliers/{supplier}/test', [DropshippingController::class, 'testConnection'])->name('suppliers.test');
                Route::post('suppliers/{supplier}/catalog', [DropshippingController::class, 'catalog'])->name('suppliers.catalog');
                Route::post('suppliers/{supplier}/catalog/work', [DropshippingController::class, 'workCatalogQueue'])->name('suppliers.catalog.work');
                Route::get('suppliers/{supplier}/catalog/progress', [DropshippingController::class, 'catalogProgress'])->name('suppliers.catalog.progress');
                Route::post('suppliers/{supplier}/price-stock', [DropshippingController::class, 'priceStock'])->name('suppliers.price-stock');
                Route::patch('suppliers/{supplier}', [DropshippingController::class, 'update'])->name('suppliers.update');
                Route::patch('suppliers/{supplier}/toggle', [DropshippingController::class, 'toggle'])->name('suppliers.toggle');
                Route::get('suppliers/{supplier}/active-run', [DropshippingController::class, 'activeRun'])->name('suppliers.active-run');
                Route::get('runs/{run}/details', [DropshippingController::class, 'runDetails'])->name('runs.details');
                Route::post('runs/{run}/cancel', [DropshippingController::class, 'cancelRun'])->name('runs.cancel');
                Route::post('runs/{run}/work-imported', [DropshippingController::class, 'workImportedProductQueue'])->name('runs.work-imported');
                Route::post('runs/{run}/retry-imported', [DropshippingController::class, 'retryFailedImportedProductSync'])->name('runs.retry-imported');
                Route::post('runs/{run}/pause-catalog', [DropshippingController::class, 'pauseCatalogRun'])->name('runs.pause-catalog');
                Route::post('runs/{run}/resume-catalog', [DropshippingController::class, 'resumeCatalogRun'])->name('runs.resume-catalog');
            });

        // Media
        Route::get('media', [AdminMediaController::class, 'index'])->name('media.index');
        Route::post('media', [AdminMediaController::class, 'store'])->name('media.store');
        Route::post('media/banners', [AdminMediaController::class, 'createBanners'])->name('media.banners.store');
        Route::post('media/bulk-delete', [AdminMediaController::class, 'bulkDestroy'])->name('media.bulk-delete');
        Route::delete('media/{image}', [AdminMediaController::class, 'destroy'])->name('media.destroy');

        // Orders + verification workflow
        Route::get('orders', [AdminOrderController::class, 'index'])->middleware('permission:orders.view')->name('orders.index');
        Route::get('orders/export', [AdminOrderController::class, 'export'])->name('orders.export');
        Route::get('orders/create', [AdminOrderController::class, 'create'])->name('orders.create');
        Route::get('orders/invoices/bulk', [AdminInvoiceController::class, 'bulk'])->name('orders.invoices.bulk');
        Route::get('orders/product-search', [AdminOrderController::class, 'productSearch'])->name('orders.productSearch');
        Route::get('orders/customer-lookup', [AdminOrderController::class, 'customerLookup'])->name('orders.customer-lookup');
        Route::post('orders', [AdminOrderController::class, 'store'])->name('orders.store');
        Route::post('orders/bulk', [AdminOrderController::class, 'bulk'])->name('orders.bulk');
        Route::post('orders/courier-bulk-sync', [CourierController::class, 'bulkSyncStatus'])->name('orders.courier-bulk-sync');
        Route::post('orders/check-fraud', [AdminOrderController::class, 'checkFraud'])->name('orders.check-fraud');
        Route::get('orders/customer-history', [AdminOrderController::class, 'customerHistory'])->name('orders.customer-history');
        Route::get('orders/{order:id}', [AdminOrderController::class, 'show'])->name('orders.show');
        Route::get('orders/{order:id}/invoice', [AdminInvoiceController::class, 'show'])->name('orders.invoice');
        Route::get('orders/{order:id}/invoice/pdf', [AdminInvoiceController::class, 'pdf'])->name('orders.invoice.pdf');
        Route::patch('orders/{order:id}', [AdminOrderController::class, 'update'])->name('orders.update');
        Route::post('orders/{order:id}/items', [AdminOrderController::class, 'addItems'])->name('orders.items.store');
        Route::post('orders/{order:id}/items/{item}/receive-stock', [OrderSourcingController::class, 'store'])
            ->name('orders.items.receive-stock');
        Route::patch('orders/{order:id}/items/{item}/discount', [AdminOrderController::class, 'updateItemDiscount'])->name('orders.items.discount');

        // Courier integration
        Route::post('orders/{order:id}/send-to-courier', [CourierController::class, 'sendToCourier'])->name('orders.send-to-courier');
        Route::post('orders/{order:id}/sync-courier-status', [CourierController::class, 'syncStatus'])->name('orders.sync-courier-status');

        // Abandoned Checkouts
        Route::get('/abandoned-checkouts/notifications', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'notifications'])->name('abandoned-checkouts.notifications');
        Route::get('/abandoned-checkouts/export', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'export'])->name('abandoned-checkouts.export');
        Route::post('/abandoned-checkouts/bulk-recover', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'bulkRecover'])->name('abandoned-checkouts.bulk-recover');
        Route::post('/abandoned-checkouts/bulk-delete', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'bulkDestroy'])->name('abandoned-checkouts.bulk-delete');
        Route::get('/abandoned-checkouts', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'index'])->name('abandoned-checkouts.index');
        Route::delete('/abandoned-checkouts/{id}', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'destroy'])->name('abandoned-checkouts.destroy');
        Route::patch('/abandoned-checkouts/{id}/recover', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'recover'])->name('abandoned-checkouts.recover');
        Route::post('/abandoned-checkouts/{id}/create-order', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'createOrder'])->name('abandoned-checkouts.create-order');
        Route::patch('/abandoned-checkouts/{id}/note', [App\Http\Controllers\Admin\AbandonedCheckoutController::class, 'updateNote'])->name('abandoned-checkouts.note');
        Route::post('orders/{order:id}/verify', [AdminOrderController::class, 'verify'])->name('orders.verify');
        Route::post('orders/{order:id}/reject', [AdminOrderController::class, 'reject'])->name('orders.reject');
        Route::delete('orders/{order:id}', [AdminOrderController::class, 'destroy'])->name('orders.destroy');

        // Catalog — explicit {model:id} binding so admin uses numeric id, not slug
        Route::post('products/{product:id}/images', [AdminProductController::class, 'uploadImages'])->middleware('permission:products.edit')->name('products.images.store');
        Route::patch('products/{product:id}/images/{image}/primary', [AdminProductController::class, 'setPrimaryImage'])->middleware('permission:products.edit')->name('products.images.primary');
        Route::delete('products/{product:id}/images/{image}', [AdminProductController::class, 'destroyImage'])->middleware('permission:products.delete')->name('products.images.destroy');
        Route::post('products/{product:id}/video', [AdminProductController::class, 'uploadVideo'])->middleware('permission:products.edit')->name('products.video.store');
        Route::delete('products/{product:id}/video', [AdminProductController::class, 'destroyVideo'])->middleware('permission:products.delete')->name('products.video.destroy');
        Route::patch('products/{product:id}/toggle', [AdminProductController::class, 'toggle'])->middleware('permission:products.edit')->name('products.toggle');
        Route::post('products/audit-images', [AdminProductController::class, 'auditImages'])->middleware('permission:products.edit')->name('products.audit-images');
        Route::post('products/bulk', [AdminProductController::class, 'bulk'])->name('products.bulk');
        Route::get('products/export', [AdminProductController::class, 'export'])->middleware('permission:products.view')->name('products.export');
        Route::get('products', [AdminProductController::class, 'index'])->middleware('permission:products.view')->name('products.index');
        Route::get('products/create', [AdminProductController::class, 'create'])->middleware('permission:products.add')->name('products.create');
        Route::post('products', [AdminProductController::class, 'store'])->middleware('permission:products.add')->name('products.store');
        Route::get('products/{product:id}/edit', [AdminProductController::class, 'edit'])->middleware('permission:products.edit')->name('products.edit');
        Route::put('products/{product:id}', [AdminProductController::class, 'update'])->middleware('permission:products.edit')->name('products.update');
        Route::patch('products/{product:id}', [AdminProductController::class, 'update'])->middleware('permission:products.edit');
        Route::delete('products/{product:id}', [AdminProductController::class, 'destroy'])->middleware('permission:products.delete')->name('products.destroy');
        Route::get('categories/ordering', [AdminCategoryController::class, 'ordering'])->name('categories.ordering');
        Route::post('categories/ordering', [AdminCategoryController::class, 'saveOrdering'])->name('categories.save-ordering');
        Route::post('categories/bulk', [AdminCategoryController::class, 'bulk'])->name('categories.bulk');
        Route::patch('categories/{category:id}/toggle', [AdminCategoryController::class, 'toggle'])->name('categories.toggle');
        Route::get('categories', [AdminCategoryController::class, 'index'])->name('categories.index');
        Route::get('categories/create', [AdminCategoryController::class, 'create'])->name('categories.create');
        Route::get('categories/{category:id}/image/{width}', [AdminCategoryController::class, 'image'])->whereNumber('width')->name('categories.image');
        Route::post('categories', [AdminCategoryController::class, 'store'])->name('categories.store');
        Route::get('categories/{category:id}/edit', [AdminCategoryController::class, 'edit'])->name('categories.edit');
        Route::put('categories/{category:id}', [AdminCategoryController::class, 'update'])->name('categories.update');
        Route::patch('categories/{category:id}', [AdminCategoryController::class, 'update']);
        Route::delete('categories/{category:id}', [AdminCategoryController::class, 'destroy'])->name('categories.destroy');
        Route::patch('banners/{banner}/toggle', [AdminBannerController::class, 'toggle'])->name('banners.toggle');
        Route::patch('banners/bulk-status', [AdminBannerController::class, 'bulkStatus'])->name('banners.bulk-status');
        Route::patch('banners/bulk-position', [AdminBannerController::class, 'bulkPosition'])->name('banners.bulk-position');
        Route::delete('banners/bulk-delete', [AdminBannerController::class, 'bulkDelete'])->name('banners.bulk-delete');
        Route::resource('banners', AdminBannerController::class)->except('show');
        Route::patch('features/{feature}/toggle', [AdminFeatureController::class, 'toggle'])->name('features.toggle');
        Route::post('features/bulk', [AdminFeatureController::class, 'bulk'])->name('features.bulk');
        Route::resource('features', AdminFeatureController::class)->except('show');
        Route::patch('coupons/{coupon}/toggle', [AdminCouponController::class, 'toggle'])->name('coupons.toggle');
        Route::post('coupons/bulk', [AdminCouponController::class, 'bulk'])->name('coupons.bulk');
        Route::resource('coupons', AdminCouponController::class)->except('show');

        // Popup Notification
        Route::get('popup-notification', [AdminPopupController::class, 'index'])->name('popup-notification.index');
        Route::post('popup-notification', [AdminPopupController::class, 'update'])->name('popup-notification.update');

        // Landing pages
        Route::get('landing-pages/designs/{design}/preview', [AdminLandingPageController::class, 'previewDesign'])->name('landing-pages.designs.preview');
        Route::patch('landing-pages/designs/{design}/toggle', [AdminLandingPageController::class, 'toggleDesign'])->name('landing-pages.designs.toggle');
        Route::patch('landing-pages/bulk-status', [AdminLandingPageController::class, 'bulkStatus'])->name('landing-pages.bulk-status');
        Route::delete('landing-pages/bulk-delete', [AdminLandingPageController::class, 'bulkDelete'])->name('landing-pages.bulk-delete');
        Route::patch('landing-pages/{landing_page}/toggle', [AdminLandingPageController::class, 'toggle'])->name('landing-pages.toggle');
        Route::post('landing-pages/{landing_page}/duplicate', [AdminLandingPageController::class, 'duplicate'])->name('landing-pages.duplicate');
        Route::match(['put', 'post'], 'landing-pages/{landing_page}/sections/{section}', [AdminLandingPageController::class, 'updateSection'])->name('landing-pages.sections.update');
        Route::resource('landing-pages', AdminLandingPageController::class)->except('show');

        // Flash sale
        Route::get('flash-sale', [AdminFlashSaleController::class, 'index'])->name('flash-sale.index');
        Route::put('flash-sale/ends-at', [AdminFlashSaleController::class, 'updateEndsAt'])->name('flash-sale.ends-at');
        Route::put('flash-sale/reorder', [AdminFlashSaleController::class, 'reorder'])->name('flash-sale.reorder');
        Route::post('flash-sale/bulk', [AdminFlashSaleController::class, 'bulk'])->name('flash-sale.bulk');
        Route::post('flash-sale/{product:id}', [AdminFlashSaleController::class, 'add'])->name('flash-sale.add');
        Route::delete('flash-sale/{product:id}', [AdminFlashSaleController::class, 'remove'])->name('flash-sale.remove');

        // Reviews (granular authorization also enforced via EnsureAdmin -> AdminPermissions::forRoute)
        Route::get('reviews', [AdminReviewController::class, 'index'])->middleware('permission:reviews.view')->name('reviews.index');
        Route::post('reviews/bulk', [AdminReviewController::class, 'bulk'])->middleware('permission:reviews.execute')->name('reviews.bulk');
        Route::post('reviews/{review}/approve', [AdminReviewController::class, 'approve'])->middleware('permission:reviews.execute')->name('reviews.approve');
        Route::post('reviews/{review}/reject', [AdminReviewController::class, 'reject'])->middleware('permission:reviews.execute')->name('reviews.reject');
        Route::delete('reviews/{review}', [AdminReviewController::class, 'destroy'])->middleware('permission:reviews.delete')->name('reviews.destroy');

        // Contact messages + form fields
        Route::get('messages', [AdminContactMessageController::class, 'index'])->name('contact-messages.index');
        Route::post('messages/bulk', [AdminContactMessageController::class, 'bulk'])->name('contact-messages.bulk');
        Route::get('messages/{contact_message}', [AdminContactMessageController::class, 'show'])->name('contact-messages.show');
        Route::post('messages/{contact_message}/read', [AdminContactMessageController::class, 'markRead'])->name('contact-messages.read');
        Route::post('messages/{contact_message}/unread', [AdminContactMessageController::class, 'markUnread'])->name('contact-messages.unread');
        Route::post('messages/{contact_message}/archive', [AdminContactMessageController::class, 'archive'])->name('contact-messages.archive');
        Route::post('messages/{contact_message}/unarchive', [AdminContactMessageController::class, 'unarchive'])->name('contact-messages.unarchive');
        Route::delete('messages/{contact_message}', [AdminContactMessageController::class, 'destroy'])->name('contact-messages.destroy');
        Route::post('contact-fields/bulk', [AdminContactFormFieldController::class, 'bulk'])->name('contact-fields.bulk');
        Route::patch('contact-fields/{contact_field}/toggle', [AdminContactFormFieldController::class, 'toggle'])->name('contact-fields.toggle');
        Route::resource('contact-fields', AdminContactFormFieldController::class)->except('show');

        // People
        Route::get('customers', [AdminCustomerController::class, 'index'])->middleware('permission:customers.manage')->name('customers.index');
        Route::get('customers/{customer}/edit', [AdminCustomerController::class, 'edit'])->middleware('permission:customers.manage')->name('customers.edit');
        Route::put('customers/{customer}', [AdminCustomerController::class, 'update'])->middleware('permission:customers.manage')->name('customers.update');
        Route::patch('customers/{customer}/toggle', [AdminCustomerController::class, 'toggle'])->middleware('permission:customers.manage')->name('customers.toggle');
        Route::post('customers/bulk', [AdminCustomerController::class, 'bulk'])->middleware('permission:customers.manage')->name('customers.bulk');
        Route::delete('customers/{customer}', [AdminCustomerController::class, 'destroy'])->middleware('permission:customers.manage')->name('customers.destroy');
        Route::get('customers/export', [AdminCustomerController::class, 'export'])->middleware('permission:customers.manage')->name('customers.export');
        Route::get('customers/profiles/{key}', [AdminCustomerController::class, 'profile'])->middleware('permission:customers.manage')->name('customers.profile');
        Route::post('customers/profiles/{key}/notes', [AdminCustomerController::class, 'note'])->middleware('permission:customers.manage')->name('customers.notes');
        Route::post('customers/profiles/{key}/block-phone', [AdminCustomerController::class, 'blockPhone'])->middleware('permission:customers.manage')->name('customers.block-phone');
        Route::delete('customers/profiles/{key}/unblock-phone', [AdminCustomerController::class, 'unblockPhone'])->middleware('permission:customers.manage')->name('customers.unblock-phone');
        Route::get('customers/{phone}', [AdminCustomerController::class, 'show'])->middleware('permission:customers.manage')->name('customers.show');

        // Product card button (text + action)
        Route::get('product-button', [ProductCtaController::class, 'edit'])->name('product-cta.edit');
        Route::put('product-button', [ProductCtaController::class, 'update'])->name('product-cta.update');

        Route::get('admins/password', [AdminUserController::class, 'editPassword'])->name('admins.password.edit');
        Route::put('admins/password', [AdminUserController::class, 'updatePassword'])->name('admins.password.update');
        Route::resource('admins', AdminUserController::class)->except(['show']);
        Route::resource('roles', RoleController::class)->only(['index', 'store', 'update', 'destroy'])
            ->middleware('permission:admins.manage');

        // Security & Blocked IPs
        Route::resource('blocked-ips', BlockedIpController::class)->only(['index', 'store', 'destroy']);

        // Fake Order Guard
        Route::get('fake-order-guard', [FakeOrderGuardController::class, 'index'])->name('fake-order-guard.index');
        Route::get('fake-order-guard/{section}', [FakeOrderGuardController::class, 'index'])
            ->whereIn('section', ['guards', 'limits', 'bd-courier', 'blocked-orders'])
            ->name('fake-order-guard.section');
        Route::post('fake-order-guard/check-phone', [FakeOrderGuardController::class, 'checkPhone'])->name('fake-order-guard.check-phone');
        Route::post('fake-order-guard/test-connection', [FakeOrderGuardController::class, 'testConnection'])->name('fake-order-guard.test-connection');
        Route::get('fake-order-guard/plan-info', [FakeOrderGuardController::class, 'planInfo'])->name('fake-order-guard.plan-info');
        Route::resource('blocked-devices', BlockedDeviceController::class)->only(['index', 'store', 'destroy']);
        Route::resource('blocked-phones', BlockedPhoneController::class)->only(['index', 'store', 'destroy']);

        // System
        Route::get('seo-completion', [SeoCompletionController::class, 'redirectAlias'])->name('seo-completion.alias');
        Route::middleware('permission:settings.manage')->group(function () {
            Route::get('settings/seo-completion', [SeoCompletionController::class, 'index'])->name('seo-completion.index');
            Route::post('settings/seo-completion/translate', [SeoCompletionController::class, 'translate'])->middleware('throttle:30,1')->name('seo-completion.translate');
            Route::post('settings/seo-completion', [SeoCompletionController::class, 'store'])->name('seo-completion.store');
        });
        Route::get('settings', [SettingController::class, 'edit'])->name('settings.edit');
        Route::get('settings/error-redirects', [ErrorRedirectController::class, 'index'])->name('error-redirects.index');
        Route::put('settings/error-redirects', [ErrorRedirectController::class, 'update'])->name('error-redirects.update');
        Route::post('settings/error-redirects/reset', [ErrorRedirectController::class, 'reset'])->name('error-redirects.reset');
        Route::post('settings/brand/sync', [SettingController::class, 'syncBrand'])->name('settings.brand.sync');
        Route::get('settings/translation', [TranslationSettingsController::class, 'index'])->name('translation-settings.index');
        Route::put('settings/translation', [TranslationSettingsController::class, 'update'])->name('translation-settings.update');
        Route::post('settings/translation/test', [TranslationSettingsController::class, 'test'])->middleware('throttle:10,1')->name('translation-settings.test');
        Route::match(['put', 'post'], 'settings/{section}', [SettingController::class, 'updateSection'])->name('settings.update-section');
        Route::post('settings/test-mail', [SettingController::class, 'testMail'])->name('settings.test-mail');

        // System health, private backups, and recovery tools.
        Route::middleware('permission:settings.manage')->group(function () {
            Route::get('system-health', [SystemHealthController::class, 'index'])->name('system-health.index');
            Route::get('system/optimized-images', [OptimizedImageController::class, 'index'])->name('optimized-images.index');
            Route::post('system/optimized-images/delete', [OptimizedImageController::class, 'delete'])->name('optimized-images.delete');
            Route::post('system/optimized-images/prewarm', [OptimizedImageController::class, 'prewarm'])->name('optimized-images.prewarm');
            Route::get('system/recovery-trash', [OptimizedImageController::class, 'trash'])->name('optimized-images.trash');
            Route::get('system/recovery-trash/{batch}/{filename}/preview', [OptimizedImageController::class, 'previewTrash'])->name('optimized-images.trash.preview');
            Route::post('system/recovery-trash/restore', [OptimizedImageController::class, 'restoreTrash'])->name('optimized-images.trash.restore');
            Route::post('system/recovery-trash/purge', [OptimizedImageController::class, 'purgeTrash'])->name('optimized-images.trash.purge');
            Route::post('system/recovery-trash/purge-all', [OptimizedImageController::class, 'purgeAllTrash'])->name('optimized-images.trash.purge-all');
            Route::post('system-health/backup', [SystemHealthController::class, 'createBackup'])->name('system-health.backup');
            Route::post('system-health/media-backup', [SystemHealthController::class, 'createMediaBackup'])->name('system-health.media-backup');
            Route::post('system-health/full-backup', [SystemHealthController::class, 'createFullBackup'])->name('system-health.full-backup');
            Route::post('system-health/backups/process-next', [SystemHealthController::class, 'processNextBackup'])->name('system-health.backups.process-next');
            Route::post('system-health/restore', [SystemHealthController::class, 'restoreDatabase'])->name('system-health.restore');
            Route::post('system-health/media-restore', [SystemHealthController::class, 'restoreMedia'])->name('system-health.media-restore');
            Route::post('system-health/full-restore', [SystemHealthController::class, 'restoreFull'])->name('system-health.full-restore');
            Route::post('system-health/backups/unregistered/delete', [SystemHealthController::class, 'deleteUnregisteredBackup'])->name('system-health.backups.unregistered.delete');
            Route::post('system-health/backups/unregistered/purge', [SystemHealthController::class, 'purgeUnregisteredBackups'])->name('system-health.backups.unregistered.purge');
            Route::get('system-health/backups/{backup}/download', [SystemHealthController::class, 'download'])->whereNumber('backup')->name('system-health.backups.download');
            Route::delete('system-health/backups/{backup}', [SystemHealthController::class, 'destroy'])->whereNumber('backup')->name('system-health.backups.destroy');
            Route::post('system-health/backups/{backup}/delete', [SystemHealthController::class, 'destroy'])->whereNumber('backup')->name('system-health.backups.delete');
            Route::post('system-health/clear-cache', [SystemHealthController::class, 'clearCache'])->name('system-health.clear-cache');
            Route::post('system-health/cache/prune-expired', [SystemHealthController::class, 'pruneExpiredCache'])->name('system-health.cache.prune-expired');
            Route::post('system-health/cache/clear', [SystemHealthController::class, 'clearDatabaseCache'])->name('system-health.cache.clear');
            Route::post('system-health/file-cache/prune-expired', [SystemHealthController::class, 'pruneFileCache'])->name('system-health.file-cache.prune-expired');
            Route::post('system-health/file-cache/clear', [SystemHealthController::class, 'clearFileCache'])->name('system-health.file-cache.clear');
            Route::post('system-health/logs/truncate', [SystemHealthController::class, 'truncateLogs'])->name('system-health.logs.truncate');
            Route::post('system-health/artifacts/clean', [SystemHealthController::class, 'cleanResponsiveArtifacts'])->name('system-health.artifacts.clean');
            Route::post('system-health/quota-settings', [SystemHealthController::class, 'saveQuotaSettings'])->name('system-health.quota-settings');
            Route::post('system-health/backup-schedule', [SystemHealthController::class, 'toggleBackupSchedule'])->name('system-health.backup-schedule');
            Route::post('system-health/migrations/run', [SystemHealthController::class, 'runMigrations'])->name('system-health.migrations.run');

            Route::get('system/git-repository', [ApplicationUpdateController::class, 'index'])->name('git-repository.index');
            Route::post('system/git-repository', [ApplicationUpdateController::class, 'saveSettings'])->name('git-repository.settings');
            Route::post('system/git-repository/test', [ApplicationUpdateController::class, 'test'])->name('git-repository.test');
            Route::post('system/git-repository/check', [ApplicationUpdateController::class, 'check'])->name('git-repository.check');
            Route::post('system/git-repository/pull', [ApplicationUpdateController::class, 'pull'])->name('git-repository.pull');
            Route::post('system/git-repository/deploy', [ApplicationUpdateController::class, 'deploy'])->name('git-repository.deploy');
            Route::post('system/git-repository/discard-and-deploy', [ApplicationUpdateController::class, 'discardAndDeploy'])->name('git-repository.discard-and-deploy');
            Route::post('system/git-repository/reset-to-remote', [ApplicationUpdateController::class, 'resetToRemote'])->name('git-repository.reset-to-remote');
            Route::post('system/git-repository/optimize', [ApplicationUpdateController::class, 'optimizeRepository'])->name('git-repository.optimize');
            Route::post('system/git-repository/prune-recovery', [ApplicationUpdateController::class, 'pruneRecoveryBranches'])->name('git-repository.prune-recovery');
            Route::post('system/git-repository/rollback/{deployment}', [ApplicationUpdateController::class, 'rollback'])->name('git-repository.rollback');
        });
    });
});

// Keep the upstream /system-health URL available while the admin navigation
// uses the conventional /admin/system-health path.
Route::middleware(['admin', 'testing.readonly', 'permission:settings.manage'])->group(function () {
    Route::get('/system-health', [SystemHealthController::class, 'index']);
    Route::post('/system-health/backup', [SystemHealthController::class, 'createBackup']);
    Route::post('/system-health/media-backup', [SystemHealthController::class, 'createMediaBackup']);
    Route::post('/system-health/full-backup', [SystemHealthController::class, 'createFullBackup']);
    Route::post('/system-health/restore', [SystemHealthController::class, 'restoreDatabase']);
    Route::post('/system-health/media-restore', [SystemHealthController::class, 'restoreMedia']);
    Route::post('/system-health/full-restore', [SystemHealthController::class, 'restoreFull']);
    Route::get('/system-health/backups/{backup}/download', [SystemHealthController::class, 'download']);
    Route::delete('/system-health/backups/{backup}', [SystemHealthController::class, 'destroy']);
    Route::post('/system-health/backups/{backup}/delete', [SystemHealthController::class, 'destroy']);
    Route::post('/system-health/clear-cache', [SystemHealthController::class, 'clearCache']);
    Route::post('/system-health/cache/prune-expired', [SystemHealthController::class, 'pruneExpiredCache']);
    Route::post('/system-health/cache/clear', [SystemHealthController::class, 'clearDatabaseCache']);
    Route::post('/system-health/migrations/run', [SystemHealthController::class, 'runMigrations']);
});

/*
|--------------------------------------------------------------------------
| Courier Webhooks (CSRF exempt — added to VerifyCsrfToken $except)
|--------------------------------------------------------------------------
*/
Route::post('/webhooks/courier-status', [CourierController::class, 'webhook'])
    ->middleware('throttle:120,1')   // 120 calls/minute per IP — prevents status-spam
    ->name('webhooks.courier-status');

// Catch-all storefront 404 recovery page (must remain last so all routes match first)
Route::fallback(\App\Http\Controllers\StorefrontErrorController::class)->name('storefront.fallback');
