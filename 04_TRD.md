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
- **HTML & Inertia Page Cache (`GuestPageCache` + `StorefrontPageCache`):** Defaults to file-backed `STOREFRONT_PAGE_CACHE_STORE=file` (`config/storefront.php`) to minimize DB lock contention; caches both anonymous `GET` `text/html` AND version-aligned `X-Inertia: true` JSON GET responses when the session has no dynamic state (cart, flash, auth), strips marketing attribution params (`utm_*`, `fbclid`, `gclid`, etc.) from cache keys, emits `Vary: X-Inertia, Accept-Encoding` (preserved under Apache/LiteSpeed via `.htaccess` `Header setIfEmpty`), replaces CSRF & CSP nonces with placeholders, emits `Server-Timing: page-cache;desc=...;dur=...`, and invalidates automatically on `Product`, `Category`, `Banner`, `Feature`, and `Setting` updates.
- **Responsive Storefront Images, Entry Splitting & Lifecycle (`app.blade.php`, `vite.config.js`, `StorefrontImageController`, `StorefrontImageService`, `MediaLifecycleService`, `SupplierImageMirrorService`):**
  - Preloads page/component Vite chunks directly (`@vite([$cssEntry, 'resources/js/app.jsx', ...])`), splits `resources/css/storefront.css` cleanly from Admin `app.css` while sharing `storefront-base.css`, adds synchronous inline `js` `<head>` flag eliminating `.seo-crawler-fallback` FCP/LCP delays & CLS, serves resized `160px` optimized WebP favicons via `favicon_url()`/`/media/favicon/0/160`, preloads Template-2 `Mulish.woff2`/`Outfit.woff2` webfonts cleanly, configures LiteSpeed/Apache `[T=application/javascript,E=no-gzip:1,L]` precompressed `.br`/`.gz` rewrites in `public/.htaccess`, and supports Admin `tracking_load_mode` (`idle`/`immediate`/`interaction`) deferred GTM/GA4 injection.
  - Emits direct `/uploads/optimized/*.webp` URLs (`attachProductImageUrls(..., primaryOnly: true)`, `resolvedUrl()`, `logo_url()`) when variants exist; falls back to stateless `/media/{kind}/{id}/{width}` registered outside the `web` middleware stack (`product: 320,640,960`, `banner: 640,960,1280`, `category: 320,640`, `logo: 160,320`, `favicon: 160`).
  - Uses deterministic `REMOTE_VERSION = 0` (no weekly rotation churn) and guards writes against `minimum_free_bytes`.
  - `SupplierImageMirrorService` (`DROPSHIPPING_MIRROR_IMAGES=true`) downloads SSRF-validated supplier images as deduplicated compact `<=1280px` quality-`86` WebP masters under `public/uploads/suppliers/` (`product_images.source_url`, `source_hash`); `PublicUploader` normalizes oversized merchant uploads (`<=1920px` Q86 WebP).
  - `MediaLifecycleService` reference-counts `ProductImage`, `ProductVariant`, `Category`, `Banner`, and `Setting` references before unlinking local media and optimized variants on delete/replace.
- **Search, Filtering, Category Ordering, Cart Thumbnails & Availability (`Category` + `HomeController` + `ShopController` + `CategoryHierarchyService` + `TemplateConfig` + `StorefrontSeoService` + `CartService` + `StorefrontLayout.jsx` + `Home.jsx` + `Shop.jsx`):** `Category::creating` & `DatabaseSeeder` keep `menu_order` and `position` synchronized; `HomeController::index()` treats `homepage_category_sections_limit = 0` (default) as all active menu-ordered root categories (capped at `50`) and sizes Template-2 Featured Categories compactly without desktop #9 clipping while keeping mobile arrows interactive; `TemplateConfig::sanitizeFooterConfig()` validates `show_categories`, `include_offer_zone`, and `categories_title` for Template-2 Footer Categories alongside full Template-1 footer category listing; `GET /search/suggestions` (`throttle:60,1`, cached 120s per page-cache version + `Cache-Control: public, max-age=60`, supporting `?category=`, `?flash=1`, `&limit=1..8`) returns `menu_order, name`-sorted categories with `parent_name`/`display_name` branch disambiguation and `/media/` & `data:` thumbnails preserved cleanly via `imageUrl()`, paired with `"Search in {Category}"` deep links; `/shop` & `/category/{slug}` resolve `?category=<slug|id>`, `?categories[]=` multi-category selection, and `?in_stock_only=1` alongside `availability[]`, compute `scopedCategoryCounts`/`scopedAllProductsCount` for flash/featured/new/best/search views, tokenize multi-word queries (`AND`) with MySQL/MariaDB `MATCH ... AGAINST` boolean `FULLTEXT` + Bangladesh retail synonym expansion + `!`-escaped `LIKE` fallback via single-pass cached matched ID reuse across queries & facets, enforce input caps (`brands <= 20`, `categories <= 20`, `variants <= 5×20`, `page <= 500`), emit `WebSite` `SearchAction` JSON-LD (`StorefrontSeoService`), keep laptop (`1024–1279px`) category nav wrapping cleanly (`overflow: visible`, positioned after base `.storefront-category-list`), and expose RBAC-gated `canViewOrdering` (`menu_ordering.view`) / `canViewSettings` (`settings.view`) cross-links across `Settings.jsx` and `Categories/Ordering.jsx`.
- **Template Presentation, Security & Operations (`TemplateConfig`, `SecurityHeaders`, `ApplicationUpdateService`, `NewsletterController`):** `storefront-typography.css` scopes button styling to explicit CTA classes and wraps header overrides in `:where()`; `app.css` & `meta-pixel-consent.blade.php` enforce `>= 4.5:1` WCAG AA CTA/footer contrast and bottom-left consent offset (`z-index: 40`); `SecurityHeaders` conditionally includes `https://www.facebook.com` in `form-action` when Meta Pixel is enabled; `ApplicationUpdateService::deploy()`/`rollback()` and `SystemHealthController::clearCache()` explicitly invalidate `file`-backed `StorefrontPageCache`; `POST /newsletter/subscribe` stores normalized subscriber emails in `newsletter_subscribers`.
- **Image Lifecycle, Health Audits & Wishlist Sync (`ProductImageHealthService`, `StorefrontImageService`, `StorefrontImageController`, `WishlistController`, `AuditStorefrontImages`):** `StorefrontImageService::fetchRemoteBytes()` attaches safe `User-Agent`/`Accept` headers and rejects non-image `text/html` payloads; `localPath()` falls back safely to `storage_path('app/public/...')`; `StorefrontImageController` records per-row `product_images.health_status` (`ok`/`missing_file`/`remote_error`/`unsupported`/`empty`), falls back to sibling product images, and aborts `404` on confirmed dead/HTML/missing sources (stopping `ERR_BLOCKED_BY_ORB` loops) while keeping SSRF/GIF redirects intact; `WarmProductImageVariants` (`$tries=3`, backoff) & `PrewarmStorefrontImages` (`--include-drafts`) persist health status cleanly alongside `storefront:audit-images` (`--verify-remote`, `--repair`, `--json`); `Admin\ProductController::syncVariants()` releases only unreferenced removed variant `image_path` files via `MediaLifecycleService`, and `Admin\ProductController::auditImages()`/`bulk()` + `ProductCatalogService` (`health=image_issues|broken_image|external_image`, `image_status`, `source=dropshipping` union) run under strict `products.view`/`products.edit` RBAC (`AdminPermissions`). `WishlistController` provides `/api/wishlist/resolve` live hydration plus authenticated `wishlist_items` toggle/sync/clear paired with `@/lib/wishlist.js`.
- **PDP Interactive Zoom, Capabilities & Search Upgrades (`ProductGalleryStage`, `ProductZoomLightbox`, `SettingController`, `ShopController`, `ProductOfferService`):** PDP gallery lazily fetches `/media/product/{id}/1280?v=...` on fine-pointer hover-intent or Lightbox open while keeping `StorefrontImageService::WIDTHS_BY_KIND['product']` at `[320, 640, 960]` for prewarm (1280px variants remain protected from `04:00` cleanup via `OptimizedImageCleanupService::protectedVariants()` iteration over `StorefrontImageService::WIDTHS`). `SettingController::updateSection('theme')` & `HandleInertiaRequests` govern `product_page_hover_zoom_enabled`, `product_page_lightbox_enabled`, and `product_page_zoom_scale` (`2|2.5|3`) under `settings.edit` RBAC. `ShopController` tokenizes multi-word compound phrases before splitting (`SYNONYM_GROUPS` bidirectional normalization across `t-shirt`/`sweatshirt`/`smartwatch`/apparel variants), includes `description`/`specifications`/`meta_keywords`/`slug`/parent-category/variant-type matching, enforces `COALESCE(NULLIF(sale_price, 0), regular_price)` across `price_low`/`price_high` sorts and stats, respects parent-vs-variant stock on `variants[]` filters, exposes `#sku`/`in_stock` in stock-ranked suggestions, and `ProductOfferService::resolveSelection()` resolves group-named (`?Size=`) PDP parameters gracefully while preserving explicit `?variant=` 404 validation.
- **Media Manager Reference Serialization & Bulk Cleanup (`MediaController`, `AdminPermissions`, `MediaLifecycleService`):** `MediaController::index()` batch-queries normalized path candidates across `Banner`, `Category`, `ProductVariant`, `ProductImage` (sibling shared products), and branding `Setting` rows (`logo`, `favicon`, `seo_share_image`, `popup_image`) to avoid N+1 overhead while resolving explicit `source_origin` (`mirrored_supplier`, `remote_supplier_url`, `remote_external`, `product_override`, `product_upload`, `library_upload`); supports multi-token `!`-escaped SKU/`#id`/supplier/banner search, `source`/`usage` filters, descendant-aware categories, and combined stock queries; `POST /admin/media/bulk-delete` (`MediaController@bulkDestroy`, mapped to `media.delete`) atomically deletes non-banner media rows inside `DB::transaction()` and releases unreferenced local files/variants via `MediaLifecycleService::releaseMany()`.
- **Image Lifecycle & Upload Pipeline:** `storefront:audit-images --chunk=100` (`03:30`), `storefront:prewarm-images --kind=all --limit=250` (`03:45`), `storefront:cleanup-optimized-images` (`04:00`), `storefront:purge-optimized-image-trash` (`04:30`), and `WarmProductImageVariants` job; web `POST /admin/products/audit-images` & bulk `audit_images`/`mirror_images` enforce `12s` wall-clock budgets, incremental `after_id` cursor with distinct `unchecked` (`pending`/null checked, default in UI), `issues`, `pending`, and `all` scopes (`limit = 80` mixed repair / `150` local, capped at `10` remote HTTP fetches per batch + per-batch `failedHosts` dead-host fast-fail), `4s/10s` remote timeouts, `storage_path('app/public/...')` fallback parity, UTF-8 `health_error` sanitization, and GD `memory_limit` headroom guards (`assertMemoryBudgetForGd()`). `PublicUploader::decodeBase64Payload()` uses O(1) `str_starts_with`/`strpos`/`substr` slicing (eliminating multi-MB PCRE JIT risks), verifies decoded bytes via `assertValidImageBinary()`, frees temporary upload buffers iteratively, and pairs with `optimizeImageUpload()` (`<=1920px` client `<canvas>` WebP/JPEG pre-compression), atomic `ProductController::update()` persistence (`DB::afterCommit()` media cleanup, immediate `'ok'` health status on uploaded local files, automatic broken-primary promotion/replacement via `make_uploaded_primary`/`replace_broken_images`), and `PATCH /admin/products/{product:id}/images/{image}/primary` (`products.edit`).
- **SEO Completion Routing, Scale & Cache Sync (`SeoCompletionController`, `SeoCompletionService`):** Canonical `/admin/settings/seo-completion` paired with `GET /admin/seo-completion` (`redirectAlias`, mapped to `seo_completion.view` in `AdminPermissions`), chunked `englishNames()` inspection (`chunkById(500)`), and `SitemapService::invalidate()` + `StorefrontPageCache::invalidate()` on completion runs.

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
- **Backups (`DatabaseBackupService`):** Runs `store:backup` daily at `02:00`, creates SQL/media/full archives in private storage (excluding regenerable `uploads/optimized/` cache files from new archives while guarding free disk space against `minimum_free_bytes`), records `system_backups`, and supports restore via `/admin/system-health`.
- **Git Deployment (`ApplicationUpdateService`):** Serialized via `application-update.lock`, validates fast-forward state against GitHub remote, preserves untracked `public/uploads/`, runs optional Composer/migration/cache steps, logs deployments in `application_deployments`, and supports commit-pointer rollback.

---

## 3. Scheduled Tasks (`routes/console.php` & `bootstrap/app.php`)

| Schedule | Command / Job | Notes |
| :--- | :--- | :--- |
| Daily `02:00` | `store:backup` | Automated store backup (`bootstrap/app.php`) |
| Daily `03:00` | `sitemap:rebuild` | Rebuilds XML sitemaps |
| Daily `03:15` | `DatabaseCacheService::pruneExpired()` | Cleans expired rows from `cache` table |
| Daily `03:45` | `storefront:prewarm-images --kind=all --limit=250` | Pre-warms missing kind-scoped responsive WebP variants |
| Daily `04:00` | `storefront:cleanup-optimized-images` | Moves unused optimized images to recovery trash |
| Daily `04:30` | `storefront:purge-optimized-image-trash` | Permanently purges expired trash |
| Cron (`0 2 * * *`) | `StartSupplierCatalogSync` | Active suppliers, when `DROPSHIPPING_ENABLED=true` |
| Cron (`0 * * * *`) | `StartSupplierPriceStockSync` | Active suppliers, when `DROPSHIPPING_ENABLED=true` |
| Daily `03:30` | `dropship:prune` | Prunes old sync runs (`DROPSHIPPING_RUN_RETENTION_DAYS=90`) |

---

## 4. Environment & Build Configuration
- **Build (`vite.config.js` & `public/.htaccess`):** Inputs `resources/js/app.jsx` and `resources/css/landing.css`; React + Tailwind v4 plugins; `@` alias to `resources/js`; `vendor-react` manual chunk; outputs to `public/build/` plus pre-compressed `.br` (Brotli Q11) and `.gz` (Gzip Q9) sidecar files served with `Vary: Accept-Encoding`. Self-hosted latin variable `.woff2` fonts live in `public/fonts/`.
- **Tests (`phpunit.xml` + `package.json`):**
  - PHPUnit (`php artisan test`): `tests/Unit` and `tests/Feature` using SQLite `:memory:`, array cache/session/mail, and `sync` queue.
  - Component tests (`npm run test:components`): `node --test tests/js/*.test.mjs` using `react-test-renderer`.
- **POS Product Search Contract (`OrderController::productSearch`):** Accepts `q`, `in_stock` (strict physical `(stock_quantity + sourced_stock_quantity) > 0`), `stock_filter` (`all` | `in_stock` | `orderable` | `sourcing` | `out_of_stock`), `offset`, `limit` (`1..50`), and `with_meta`; returns flat JSON array by default with `X-Total-Count` / `X-Has-More` headers (preserving `AddOrderProducts.jsx` array compatibility) or `{ items, total, has_more, offset, limit, stock_filter }` when `with_meta=1`.
- **Product Edit Supplier Reference Contract (`ProductController::update` / `syncSupplierProductReference`):** Accepts optional `external_product_id` and `supplier_product_code` (`SaveProductRequest`, `products.edit`), updates the locked `DropshipSupplierProduct` (`supplier_product_id`, `product_code`) or attaches a manual `DropshipProductLink` (`product_created_by_integration = false`) with per-supplier `(supplier_id, supplier_product_id)` uniqueness enforcement and `SupplierAudit` (`supplier_product_reference_updated`) logging inside `DB::transaction()` + `lockForUpdate()`.
- **Product Edit Standalone Image Upload & Error Contract (`ProductController::uploadImages` / `productSaveFailure`):** `POST /admin/products/{product:id}/images` (`admin.products.images.store`, `permission:products.edit`, mapped in `AdminPermissions`) accepts `images[]` / `images_b64[]` + `make_uploaded_primary` + `replace_broken_images`, executes `storeImages()` inside `DB::transaction()` (`lockForUpdate()`), invalidates storefront & sitemap caches safely (`try/catch`), and returns `200` `{ message, images }` JSON (or `back()` for non-JSON); `store()`, `update()`, and `uploadImages()` wrap non-validation `\Throwable` failures in `productSaveFailure()` to log `Ref: #XXXXXX` and throw an explicit diagnostic `ValidationException` (`422` on `'images'`), while `MediaLifecycleService::release()`, `ProductImage::created`, and `SitemapService::invalidate()` isolate cleanup/warmup/cache exceptions from aborting image saves.
- **cPanel Production Constraints:** Document root must point to `public/`; `storage/`, `bootstrap/cache/`, and `public/uploads/` must be writable; `COURIER_WEBHOOK_SECRET` is mandatory in `APP_ENV=production` (returns `401` otherwise).
