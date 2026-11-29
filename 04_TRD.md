# 04_TRD.md — Technical Requirements & Architecture Document

## 1. System Architecture Overview
**CartVantage** is a monolithic full-stack web application built on **Laravel 13** (`^8.3` PHP) serving **React 19** pages through **Inertia.js 3**, compiled with **Vite 8** and **Tailwind CSS 4**. Standalone marketing landing pages (`/lp/{slug}`, `/campaign/{slug}`), transactional emails, and DomPDF invoices render via server-side Blade templates.

```text
Browser / Crawler
   │
   ▼
Apache / LiteSpeed / Nginx (DocumentRoot: /public)
   │
   ▼
Laravel Web Middleware Stack (bootstrap/app.php)
   ├── TrustProxies (TRUSTED_PROXIES)
   ├── CanonicalRedirect (HTTPS & canonical host enforcement)
   ├── SecurityHeaders (Per-request CSP nonce, HSTS, X-Frame-Options, X-Robots-Tag)
   ├── HandleInertiaRequests (Shared props, settings, cart, category tree, admin badges)
   ├── EnsureActiveCustomer (Logs out deactivated users)
   └── GuestPageCache (GET HTML cache with CSRF placeholder hydration)
         │
         ├── Storefront Routes ──► Inertia React Pages + StorefrontImageController (/media/*)
         ├── Admin Routes (/admin/*) ──► EnsureAdmin + BlockMutationsInTestingMode
         │      └── AdminPermissions::forRoute() (Fail-closed RBAC)
         ├── Dropshipping Routes (/admin/dropshipping/*) ──► EnsureDropshippingEnabled + Queue Jobs
         └── Webhook (/webhooks/courier-status) ──► CSRF-exempt, throttled 120/min, X-Webhook-Token
```

---

## 2. Backend Technical Design

### 2.1 Middleware & Security Controls
- **CSP & Nonces (`SecurityHeaders`):** Generates a 16-byte random base64 nonce (`csp_nonce`) per request, registers it on `Vite::useCspNonce($nonce)`, and enforces strict `Content-Security-Policy` in `production` (or `Content-Security-Policy-Report-Only` when `CSP_REPORT_ONLY=true`).
- **Exception Handling (`bootstrap/app.php`):** Strips `api_key` from flashed old input; returns JSON instead of HTML for non-Inertia AJAX/`Accept: application/json` requests.
- **Authorization (`App\Support\AdminPermissions` + `EnsureAdmin`):**
  - Super Admin (`normalisedRole() === 'admin'`) has unrestricted access.
  - Staff roles (`manager`, `support`, `inventory`, `staff`, or custom rows in `roles`) resolve `effectivePermissions()` (user-level override array or role definition array, expanding legacy aliases).
  - Unmapped admin routes fail closed (`403`/`404`). Bulk actions map dynamically based on `bulk_action`.
- **Testing Mode Guard (`BlockMutationsInTestingMode`):** When `TESTING_MODE=true`, blocks admin mutating requests while allowing read access.
- **Credential Encryption:** `DropshipSupplier` (`api_key`, `secret_key`), `ApplicationUpdateSetting` (`encrypted_secret`), and Meta CAPI access token (`tracking_meta_capi_access_token`) use Laravel `Crypt` / `encrypted` model casts and are hidden from JSON serialization.

### 2.2 Caching & Media Pipeline
- **HTML Page Cache (`GuestPageCache` + `StorefrontPageCache`):** Caches anonymous `GET` `text/html` responses for public routes when the session has no dynamic state (cart, flash, auth). Replaces the CSRF meta token with `StorefrontPageCache::CSRF_PLACEHOLDER` before storage and re-hydrates the visitor's token on `HIT`. Invalidated automatically on `Product` and `Category` model save/delete.
- **Responsive Storefront Images (`StorefrontImageController` + `StorefrontImageService`):**
  - Serves `/media/{kind}/{id}/{width}` where `kind` in `product|banner|category|logo` and `width` in `160|320|640|960|1280`.
  - Generates content-hashed optimized variants and redirects with `Cache-Control: public, max-age=31536000, immutable`.
  - Falls back automatically to sibling product images if a supplier image URL fails.
- **Image Lifecycle Commands:** `storefront:cleanup-optimized-images` (`04:00`), `storefront:purge-optimized-image-trash` (`04:30`), `storefront:prewarm-images`, and `WarmProductImageVariants` job.

### 2.3 Inventory, Sourcing & Concurrency Control
- **`InventoryStockService`:**
  - All mutations execute inside `DB::transaction()` with `lockForUpdate()` on `Product`, `Order`, `OrderItem`, and `DropshipProductLink`.
  - **Optimistic Concurrency:** Manual `adjust()` requires `expected_stock` matching current `stock_quantity` per item.
  - **Two Stock Pools:** `stock_quantity` (standard/supplier stock) and `sourced_stock_quantity` (locally received physical stock for backorders). `availableStockQuantity()` returns the sum.
  - **Sourcing Flow:** Orders placed with `allow_backorder = true` when stock is insufficient set `order_items.sourcing_required = true` and `reserved_stock_quantity < quantity`. Receiving stock (`receiveForOrder`) validates `expectedOutstanding`, records `stock_in` + immediate `stock_out`, and increments `reserved_stock_quantity`.
  - **Idempotent Restock:** `restoreOrderStock()` checks `inventory_adjustments` (`movement_type = 'return_in'`, `reference = "Order {num} / item {id}"`) under row lock to prevent double-restoration on repeated cancel/webhook calls.

### 2.4 Dropshipping & External Integrations
- **Driver Contract (`App\Services\Dropshipping\Contracts\SupplierClient`):**
  - `SupplierRegistry` resolves registered keys (`configurable_rest`, `mohasagor`, etc.) via `DropshipDriverProfile` or concrete clients (`MohasagorClient`, `ConfigurableRestClient`).
  - DTOs (`SupplierProduct`, `SupplierProductPage`, `SupplierVariant`, `SupplierCategory`, `SupplierCapabilities`, `SupplierConnectionResult`) enforce strict types and non-advancing pagination guards.
- **SSRF Boundary (`SupplierImageUrlValidator` + `ValidatedRemoteUrl`):** Allows HTTPS only, forbids userinfo/non-default ports, enforces exact driver host allow-list, and resolves/rejects private/reserved DNS IPs.
- **Queue Architecture (`app/Jobs/Dropshipping/*`):**
  - `TestSupplierConnection`, `StartSupplierCatalogSync` -> `SyncSupplierCatalogPage`, `StartSupplierPriceStockSync` -> `SyncSupplierPriceStockItem`, `StartImportedProductSync` -> `SyncImportedProductItem`.
  - `SyncRunService` provides durable item-level idempotency via `dropship_sync_run_items` (`UNIQUE(sync_run_id, item_key)` + `insertOrIgnore`), row-locked progress counters, pause/resume/cancel states, and browser-driven batch fallback (`dropshipping.imported_sync.browser_batch_size`, max 25).
- **Courier Adapters (`CourierInterface` + `CourierManagerService`):**
  - `SteadfastService`, `PathaoService`, `RedxService` implement `createOrder()`.
  - `BdCourierService` queries BD Courier API and caches results in `bd_courier_checks` (checked once per normalized phone during checkout).
- **Analytics & SEO:**
  - Client-side tracking (`resources/js/lib/tracking.js`) + server-side `MetaConversionsApiService` (Graph API `v26.0`, SHA-256 hashed user PII, deterministic `event_id` for pixel/CAPI deduplication).
  - `SitemapService` generates `/sitemap.xml` and split sitemaps (`/sitemaps/products.xml`, `categories`, `pages`, `blogs`). `MerchantFeedController` outputs Google Merchant XML (`/merchant-feed.xml`).
  - `SeoNameTranslationService` supports configurable translation provider keys in `/admin/settings/translation`.

### 2.5 Backup, Health & In-App Git Deployment
- **Backups (`DatabaseBackupService`):** Runs `store:backup` daily at `02:00`, creates SQL/media/full archives in private storage, records `system_backups`, and supports restore via `/admin/system-health`.
- **Git Deployment (`ApplicationUpdateService`):** Serialized via `application-update.lock`, validates fast-forward state against GitHub remote, preserves untracked `public/uploads/`, runs optional Composer/migration/cache steps, logs deployments in `application_deployments`, and supports commit-pointer rollback.

---

## 3. Scheduled Tasks (`routes/console.php` & `bootstrap/app.php`)

| Schedule | Command / Job | Notes |
| :--- | :--- | :--- |
| Daily `02:00` | `store:backup` | Automated store backup (`bootstrap/app.php`) |
| Daily `03:00` | `sitemap:rebuild` | Rebuilds XML sitemaps |
| Daily `03:15` | `DatabaseCacheService::pruneExpired()` | Cleans expired rows from `cache` table |
| Daily `04:00` | `storefront:cleanup-optimized-images` | Moves unused optimized images to recovery trash |
| Daily `04:30` | `storefront:purge-optimized-image-trash` | Permanently purges expired trash |
| Cron (`0 2 * * *`) | `StartSupplierCatalogSync` | Active suppliers, when `DROPSHIPPING_ENABLED=true` |
| Cron (`0 * * * *`) | `StartSupplierPriceStockSync` | Active suppliers, when `DROPSHIPPING_ENABLED=true` |
| Daily `03:30` | `dropship:prune` | Prunes old sync runs (`DROPSHIPPING_RUN_RETENTION_DAYS=90`) |

---

## 4. Environment & Build Configuration
- **Build (`vite.config.js`):** Inputs `resources/js/app.jsx` and `resources/css/landing.css`; React + Tailwind v4 plugins; `@` alias to `resources/js`; `vendor-react` manual chunk; outputs to `public/build/`.
- **Tests (`phpunit.xml` + `package.json`):**
  - PHPUnit (`php artisan test`): `tests/Unit` and `tests/Feature` using SQLite `:memory:`, array cache/session/mail, and `sync` queue.
  - Component tests (`npm run test:components`): `node --test tests/js/*.test.mjs` using `react-test-renderer`.
- **cPanel Production Constraints:** Document root must point to `public/`; `storage/`, `bootstrap/cache/`, and `public/uploads/` must be writable; `COURIER_WEBHOOK_SECRET` is mandatory in `APP_ENV=production` (returns `401` otherwise).
