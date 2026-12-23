# AGENTS.md

Repository guidance for AI coding agents working in **CartVantage** (default application brand: **CartVantage** / dynamic DB `site_name`, Bangladesh BDT `৳` commerce platform).

## 1. Project Overview & Tech Stack

- **Backend:** PHP 8.3+, Laravel 13 (`laravel/framework` 13.20.0), Inertia.js Laravel (`inertiajs/inertia-laravel` ^3.3), DomPDF (`dompdf/dompdf` ^3.1).
- **Frontend:** React 19 (`^19.2.8`), Inertia.js React (`@inertiajs/react` ^3.6.1), Tailwind CSS 4 (`@tailwindcss/vite` ^4.0.0), Vite 8 (`^8.0.0`), `motion`, `recharts`, `react-confetti`, `react-use`.
- **Database:** MySQL 8.x / MariaDB in production & local; PHPUnit runs against in-memory SQLite (`phpunit.xml`).
- **Queues & Cache:** Database queue (`jobs`, `job_batches`, `failed_jobs`) and database cache (`cache`, `cache_locks`), plus `StorefrontPageCache` / `GuestPageCache` for public HTML routes.
- **Deployment Target:** Shared hosting / cPanel (`ea-php83`) with pre-built `public/build/` assets and in-app Git deployment (`/admin/system/git-repository`).

## 2. Key Commands

```bash
# Development (PHP server, queue listener, pail logs, Vite HMR)
composer dev
# or
npm start

# Frontend build (required before committing frontend changes for cPanel)
npm run build

# Tests
php artisan test              # PHPUnit Unit + Feature suites
npm run test:components       # Node test runner: tests/js/*.test.mjs
composer audit && npm audit   # Security audits
php artisan route:list        # Inspect registered routes
```

> **Note:** Check `php -m` in Windows/local environments if `pdo_sqlite` is missing; `phpunit.xml` uses `DB_CONNECTION=sqlite` (`:memory:`).

## 3. Repository Architecture & Boundaries

- `routes/web.php`: Storefront, customer auth/account, SEO feeds/sitemaps, admin panel (`/admin/*`), legacy `/system-health` aliases, and CSRF-exempt `/webhooks/courier-status`.
- `routes/console.php` & `bootstrap/app.php`: Scheduled jobs (backups at `02:00`, sitemap rebuild `03:00`, DB cache prune `03:15`, file cache prune `03:20`, optimized image prewarm `03:45` / cleanup `04:00` / trash purge `04:30`, and dropshipping catalog/price-stock sync crons when `DROPSHIPPING_ENABLED=true`).
- `app/Support/AdminPermissions.php`: **Single source of truth** for RBAC modules, actions (`view`, `add`, `edit`, `delete`, `execute`), and controller-method-to-permission mappings.
- `app/Http/Middleware/`:
  - `EnsureAdmin` + `EnsurePermission`: Fail-closed authorization on all `/admin/*` routes. **Every new admin controller method MUST be mapped in `AdminPermissions::OPERATIONS` or `AdminPermissions::RESOURCES`**, or the permission coverage tests (`AdminFunctionPermissionsTest`) will fail.
  - `BlockMutationsInTestingMode` (`testing.readonly`): Blocks admin mutations when `TESTING_MODE=true`.
  - `EnsureDropshippingEnabled`: Gates `/admin/dropshipping/*` via `config('dropshipping.enabled')`.
  - `SecurityHeaders`: Injects per-request CSP nonce (`csp_nonce()`), `X-Frame-Options`, HSTS, and `X-Robots-Tag: noindex, nofollow` on private pages.
  - `GuestPageCache`: Caches anonymous GET HTML responses with CSRF token dehydration/hydration (`StorefrontPageCache::CSRF_PLACEHOLDER`).
  - `CanonicalRedirect` & `EnsureActiveCustomer`.
- `app/Services/`:
  - **Commerce:** `CartService` (session stores `{product_id, qty, variant}` only; prices resolved server-side), `CouponService`, `ProductCatalogService`, `ProductPricingService`, `ProductOfferService`, `SkuConfigurationService`.
  - **Inventory & Sourcing:** `InventoryStockService` (row-locked `lockForUpdate()` stock reservations, backorder/sourcing allocations, and idempotent cancellation restocks).
  - **Fraud & Couriers:** `FakeOrderGuardService` (8-step fraud check across Checkout, QuickOrder, and LandingPage), `BdCourierService`, `CourierManagerService` (`SteadfastService`, `PathaoService`, `RedxService`).
  - **Dropshipping (`app/Services/Dropshipping/`):** `SupplierRegistry`, `ConfigurableRestClient`, `MohasagorClient`, `SupplierCatalogMirrorService`, `ProductImportService`, `PriceStockSyncService`, `PricingEngine`, `CategoryMapper`, `SupplierVariantAutoMapper`, `SupplierImageUrlValidator` (SSRF protection), `SyncRunService`.
  - **SEO & Tracking:** `StorefrontSeoService`, `SeoCompletionService`, `SeoNameTranslationService`, `SitemapService`, `MetaConversionsApiService`, `StorefrontImageService`.
  - **Ops:** `DatabaseBackupService`, `DatabaseCacheService`, `FileCacheService`, `StorageDiagnosticsService`, `SupplierImageCleanupService`, `ApplicationUpdateService`, `OptimizedImageCleanupService`.
- `resources/js/`:
  - `Layouts/StorefrontLayout.jsx` (supports `template-1` and `template-2`) & `Layouts/AdminLayout.jsx`.
  - `Pages/Storefront/*` & `Pages/Admin/*`.
  - `Components/Storefront/*` & `Components/Admin/*`.
  - `lib/`: `utils.js`, `tracking.js`, `productAvailability.js`, `orderSegments.js`, `customerCrm.js`, `seoTitle.js`.
- `resources/views/`:
  - `app.blade.php` (Inertia root + SSR/crawler fallback `.seo-crawler-fallback` + CSP nonces).
  - `landing/*.blade.php` (`chilora`, `nuraya`, `campaign`, `product` campaign landing pages).
  - `emails/*.blade.php` & `admin/orders/invoice.blade.php` (DomPDF / print).

## 4. Non-Negotiable Engineering Rules

1. **Server-Authoritative Pricing & Stock:** Never trust client-submitted prices, totals, or discounts. Use `CartService`, `Product::unitPriceForVariant()`, `Coupon::calculateDiscount()`, and `InventoryStockService` inside `DB::transaction()` with `lockForUpdate()`.
2. **Order Sourcing State Machine:** Backorder/sourcing orders (`sourcing_required = true`, `reserved_stock_quantity < quantity`) cannot transition to `confirmed`, `processing`, `shipped`, or `delivered` until `OrderSourcingController` / `InventoryStockService::receiveForOrder()` allocates all outstanding units. Cancelled sourcing orders cannot be reopened.
3. **RBAC Fail-Closed:** Never bypass `EnsureAdmin` / `AdminPermissions::forRoute()`. Bulk endpoints must authorize by `bulk_action` (e.g. `delete` requires `*.delete`). Roles management is Super Admin (`role === 'admin'`) only.
4. **Fraud Guard Consistency:** Any new order-creation entry point must invoke `FakeOrderGuardService::check($request, $phone)` and `BdPhoneValidator`.
5. **Security & CSP:** All inline `<script>` / `<style>` tags in Blade or React `<Head>` must include `nonce="{{ csp_nonce() }}"` / `nonce={cspNonce}`. Never decrypt or expose `api_key`, `secret_key`, `encrypted_secret`, `purchase_price`, or `confirmation_token` unnecessarily. Remote supplier image URLs must pass `SupplierImageUrlValidator`.
6. **Cache & Sitemap Invalidation:** Model hooks on `Product`, `Category`, and settings updates invalidate `StorefrontPageCache` and `SitemapService`; preserve these hooks when performing bulk DB updates.
7. **cPanel Build Hygiene:** Never leave a stale `public/hot` file in production builds. After editing `resources/js/**` or `resources/css/**`, run `npm run build` and `npm run test:components`.
8. **Product URL Stability:** `Product::getRouteKey()` returns `url_key` (`{slug}-{sku}`). Changing a product's `slug` or `sku` must preserve historical aliases in `product_slug_aliases` so existing links resolve cleanly.
