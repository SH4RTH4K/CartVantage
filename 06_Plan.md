# 06_Plan.md — Engineering Roadmap, Verification & Operational Plan

## 1. Current State Summary
The repository contains a feature-complete Laravel 13 + Inertia 3 + React 19 + Tailwind CSS 4 e-commerce marketplace with:
- Dual-template storefront (`template-1`, `template-2`), responsive `/media/*` image optimizer, `GuestPageCache`, and crawler/SEO fallback.
- Full checkout, Quick COD modal, and 4 Blade campaign landing page templates protected by an 8-step `FakeOrderGuardService`.
- Granular RBAC (`AdminPermissions`), sourcing-aware inventory & order fulfillment, Steadfast/Pathao/RedX courier integrations, and BD Courier risk scoring.
- Feature-flagged dropshipping & supplier management suite (`MohasagorClient`, `ConfigurableRestClient`, `PricingEngine`, durable `SyncRunService`).
- System Health backup/restore, Optimized Image trash recovery, and fast-forward in-app GitHub deployment.

---

## 2. Verification & Quality Gates

Before any release or PR merge, execute the following checks from the repository root:

```bash
# 1. Backend PHPUnit suites (Unit + Feature)
php artisan test

# 2. Frontend React component tests
npm run test:components

# 3. Production asset bundle (required for cPanel deployments)
npm run build

# 4. Route & dependency hygiene
php artisan route:list
composer validate --no-check-publish
composer audit
npm audit
```

> **Windows / Local PHP Environment Note:** `phpunit.xml` runs against `sqlite` `:memory:`. Ensure the `pdo_sqlite` extension is enabled in your PHP CLI installation when running `php artisan test` locally.

---

## 3. Recommended Hardening & Cleanup Backlog

Based on inspecting the workspace root and existing architecture docs:

### Phase 1: Workspace Hygiene & Pre-Launch Checks
- [x] **Clean Root Scratch Artifacts:** Removed temporary root scripts/archives (`check_*.php`, `fix_*.php`, `fix-*.cjs`, `fix.ps1`, `temp_*`, `test_*`, `test.jpg`, `tmp_*`, `tmp/`, `__MACOSX/`, `trigger.php`, `update_tables2.cjs`, `*.zip`) so the workspace stays clean.
- [ ] **Verify PHP `pdo_sqlite` in Local Dev:** Ensure local dev machines/CI have `pdo_sqlite` enabled so `php artisan test` runs smoothly alongside MySQL.
- [ ] **Production Security Audit (`README.md` / `DEPLOY.md`):**
  - Confirm `APP_ENV=production`, `APP_DEBUG=false`, unique `APP_KEY`.
  - Set a strong random `COURIER_WEBHOOK_SECRET` (production webhooks reject missing/invalid `X-Webhook-Token` with `401`).
  - Verify `DROPSHIPPING_ENABLED=false` until queue workers and supplier API fixtures/credentials are verified.
  - Ensure `public/` is the web server document root and `public/hot` does not exist.

### Phase 2: Operational Readiness (cPanel / Production)
- [ ] **Queue Worker Supervision:** Configure a persistent queue worker (`php artisan queue:work --tries=3`) or cron-managed queue runner before enabling automated dropshipping syncs or heavy background backups.
- [ ] **Cron Scheduler:** Ensure `* * * * * cd /path/to/app && php artisan schedule:run >> /dev/null 2>&1` is active for daily DB backups (`02:00`), sitemaps (`03:00`), cache pruning (`03:15`), image cleanup/purge (`04:00`/`04:30`), and dropshipping syncs.
- [x] **CI Pipeline:** Added `.github/workflows/ci.yml` running `composer validate`, `php artisan test`, `npm run test:components`, `npm run build`, and `public/hot` hygiene verification on push and pull requests to `main`.

### Phase 3: Feature & Architecture Evolution Guidelines
- **Adding New Admin Endpoints:**
  1. Add route under `Route::prefix('admin')` in `routes/web.php`.
  2. Map controller method(s) in `App\Support\AdminPermissions` (`MODULES` + `OPERATIONS` or `RESOURCES`).
  3. Gate sidebar/UI controls in `AdminLayout.jsx` using `perm`.
  4. Verify `tests/Feature/AdminFunctionPermissionsTest.php` passes.
- **Adding New Order Entry Points:**
  1. Validate phone via `BdPhoneValidator`.
  2. Invoke `FakeOrderGuardService::check($request, $phone)`.
  3. Wrap creation and `InventoryStockService::reserveOrderStock()` inside `DB::transaction()` with `lockForUpdate()`.
- **Adding New Supplier Drivers:**
  1. Implement `App\Services\Dropshipping\Contracts\SupplierClient` (or configure `DropshipDriverProfile` for `ConfigurableRestClient`).
  2. Register driver key in `SupplierRegistry` and host allow-list in `SupplierImageUrlValidator`.
  3. Store sanitized fixtures under `tests/Fixtures/dropshipping/<driver>/` and cover with unit/feature tests.

---

## 4. Gap Remediation Roadmap (Synced with `07_Gap_Analysis.md`)

- **P0 — Immediate Security & Data Integrity:**
  - [x] Fix `AccountController` phone-lookup IDOR (`SEC-01`): scope customer orders strictly to `user_id`.
  - [x] Hydrate CSP nonces on `GuestPageCache` hits (`SEC-02`) and sanitize storefront `dangerouslySetInnerHTML` payloads (`SEC-03`).
  - [x] Remove `role` and `permissions` from `User::$fillable` (`SEC-04`) and prevent email enumeration on `/forgot-password` (`SEC-05`).
- **P1 — Order Parity, Inventory & Test Baseline:**
  - [x] Unify `CheckoutController`, `QuickOrderController`, and `LandingPageController` on `BdPhoneValidator`, publish checks, variant stock reservation (`order_items.reserved_variant_quantities`), and Meta CAPI `Purchase` (`BIZ-01`, `BIZ-02`).
  - [x] Re-resolve catalog prices server-side in `Admin\AbandonedCheckoutController::createOrder()` (`BIZ-03`) and fix `$order->delivery_note` in `CourierController` (`BIZ-05`).
  - [x] Fix MySQL-only `HOUR()` / `DATE_FORMAT()` in `AnalyticsController` (`OPS-01`) and resolve all 5 PHPUnit + 3 JS component test failures (`OPS-02`: 582 PHPUnit & 117 JS tests passing).
- **P2 — Rebrand, Localization, UX & Hygiene:**
  - [x] Replace remaining `TAQI LIFE` / `SHARTHAK` / `Shopzy` hardcoded fallbacks with `CartVantage` / `site_name()` (`DES-01`) and unify EN/BN messages via `lang/{en,bn}/storefront.php` (`DES-02`).
  - [x] Replace `window.confirm()` in `Checkout.jsx` / `Account/Show.jsx` and add focus-trapping & `Escape` handling across `CartDrawer`, `CodOrderModal`, and `VisitorPopupModal` (`DES-03`), align invoice palette (`DES-04`), add CSP nonce to `welcome.blade.php` (`SEC-06` partial), and remove tracked `tmp/` + root scratch artifacts (`OPS-03`).
  - [x] Clean up redundant `!important` overrides in `resources/css/app.css` and extract static inline styles in `About.jsx` / `Cart.jsx` while keeping active `template-1` / `template-2` & theme CSS variables intact (`STY-01`, `STY-02`).
  - [x] Harden Hotjar CSP origins (`SEC-06`), DomPDF SSRF protection (`SEC-07`), contact attachment validation (`BIZ-04`), customer pre-dispatch cancellation (`BIZ-06`), and GitHub Actions CI (`OPS-04`).
- **Pre-Launch Hardening, Shipping & POS Upgrade:**
  - [x] Update `laravel/framework` (`^13.40`) + `composer update` & `npm audit fix` (0 Composer / 0 npm advisories) and harden `.env.example` production defaults.
  - [x] Update `StorefrontImageService::download()` to follow up to 3 validated HTTPS redirects via `SupplierImageUrlValidator` so remote supplier images cache locally without `ERR_BLOCKED_BY_ORB`.
  - [x] Implement unified Option A shipping (`ShippingService`, `pickup` zone, `free_shipping_min_amount` threshold, consistent `is_free_shipping` across Checkout, QuickOrder, LandingPage, and AbandonedCart).
  - [x] Upgrade `/admin/orders/create` for POS/counter sales (customer phone lookup, variant selection & stock reservation, `cash`/`cod`/`bkash`/`nagad`/`rocket`, `verified`/`pending` payment status, walk-in `pickup`/`delivered` preset, invoice redirect, and customer `user_id` linking on both manual and recovered abandoned orders).
- **Bottom Category Completeness, Ordering Parity, Multi-Viewport Nav & Search Upgrades (`CAT-01..09`):**
  - [x] Uncap Homepage Bottom Category Product Sections (`homepage_category_sections_limit` = `'0'` All active ordered categories up to `50`), render all menu-ordered categories (+ `⚡ Offer Zone`) in Template 1 & Template 2 Footers, fit all 9 Featured Categories on desktop (`1440px`) + restore mobile arrows, and sync `menu_order`/`position` on `Category` creation & seed.
  - [x] Fix Laptop (`1024–1279px`) dropdown clipping & off-screen `Winter`/`Offer Zone` (`overflow: visible` wrapped compact pills) and add `⚡ Offer Zone` + `pb-6` bottom clearance to Tablet/Mobile hamburger drawer.
  - [x] Upgrade `/shop` `?category=` / `categories[]` & scoped collection sidebar counts, add `parent_name` + `menu_order` sorting + active category context to `/search/suggestions`, emit `WebSite` `SearchAction` JSON-LD, and wire `menu_ordering.view`/`settings.view` cross-links across `Settings.jsx` & `Categories/Ordering.jsx`.
- **Product Detail Image Health, Admin Shortlisting & Wishlist Sync (`IMG-01..10`):**
  - [x] Add `product_images.health_status` (`ok`/`missing_file`/`remote_error`/`unsupported`/`empty`), `ProductImageHealthService`, `storefront:audit-images` CLI command, safe `User-Agent`/HTML guards, stop `ERR_BLOCKED_BY_ORB` 404 redirect loops, harden `WarmProductImageVariants` retries & `syncVariants()` cleanup, and fix `Product.jsx` Template-1 `displayedImageUrl`, 2s timer, empty SVG leak, & `Form.jsx` `imageUrl()`.
  - [x] Add `/admin/products` `image_status`/`health` broken-image shortlist filters, `Image issues` KPI card, `Audit images` & bulk `audit_images`/`mirror_images` (`products.edit`), CSV health columns, and `/admin/media` + `/admin/dropshipping/media` drill-downs.
  - [x] Add PDP `Shortlist` button (`Product.jsx`), `/api/wishlist/resolve` + `wishlist_items` (`WishlistController`), header Wishlist badge, Laptop `1024px` chat clearance, accessible quantity IDs, deduplicated category autocomplete with global backfill, and `/shop` `discount_min`/collection filter chips.
- **PDP Interactive Hover Zoom, Capabilities & Search Upgrades (`ZOOM-01..05`, `CAP-01..02`, `SRCH-01..06`):**
  - [x] Build shared `ProductGalleryStage` & accessible `ProductZoomLightbox` across Template 1 & Template 2 using lazy `/media/product/{id}/1280` hover magnification/zoom, fine-pointer & `prefers-reduced-motion` guards, variant image sync, Laptop `1024px` gallery `aspect-square` + chat clearance, clickable SKU/Brand links, and size-chart line formatting (`Product.jsx`, `storefront-base.css`, `StorefrontLayout.jsx`).
  - [x] Add `product_page_hover_zoom_enabled`, `product_page_lightbox_enabled`, and `product_page_zoom_scale` to `SettingController` `'theme'`, `HandleInertiaRequests`, and `Settings.jsx` (`canViewProductCta` link + stale CTA field cleanup).
  - [x] Upgrade `ShopController` symmetric compound synonym tokenization, `NULLIF(sale_price, 0)` sorts/stats, spec/description/parent-category search, stock-aware `#SKU` suggestions, `Shop.jsx` `discount_min`/`flash=1`/`min_price`/`max_price` persistence, and graceful `ProductOfferService::resolveSelection()` PDP variant deep links.
- **Admin Media Manager Attribution, Filters & RBAC (`MED-01..07`):**
  - [x] Serialize cross-module usage (`Banner`, `Category`, `ProductVariant`, `ProductImage` shared siblings, branding `Setting` keys) and explicit `source_origin` / supplier metadata in `MediaController::index()`, plus `!`-escaped multi-token SKU/`#id`/supplier/banner search, `source`/`usage` filters, descendant categories, sourced stock filters, and clickable KPIs.
  - [x] Rebuild `Admin/Media/Index.jsx` with sticky Desktop/Laptop Inspector Pane + Mobile/Tablet detail sheet, always-visible 2-line product/SKU/source caption on cards, `Filters (N)` toggle + chips, non-blocking multi-select with banner deduplication on submit, `POST /admin/media/bulk-delete` (`media.delete`), inline notifications replacing `alert()`, and fail-closed `media.*` + cross-module RBAC gating.
- **Time-Budgeted Product Image Audit & Shared-Hosting Resilience (`AUD-01..08`):**
  - [x] Harden `StorefrontImageService` (`assertMemoryBudgetForGd()`, `fetchRemoteBytes` dynamic port + shorter audit timeouts) & `ProductImageHealthService` (row-level `try/catch`, UTF-8 `sanitizeError()`, `storage_path` fallback, `prewarmAllWidths: false` audit fast path).
  - [x] Make `Admin\ProductController::auditImages()` & `bulk()` (`audit_images`/`mirror_images`) incremental (`after_id`, `scope=pending|all`), `12s` time-budgeted, GC-managed, and JSON/Redirect dual-compatible, add `canViewMedia` (`media.view`), schedule `03:30` `storefront:audit-images --chunk=100`, and upgrade `Admin/Products/Index.jsx` with `Audit image mode`, progressive batch progress + Stop/Shortlist/inline error banner, and `lg:` tablet collapsible filter parity.
- **Product Edit Broken-Image Replacement & Safe Upload Pipeline (`UPL-01..07`):**
  - [x] Harden `PublicUploader::decodeBase64Payload()` with O(1) prefix slicing (no multi-MB PCRE), `assertValidImageBinary()` signature verification, and buffer cleanup; add `optimizeImageUpload()` client `<canvas>` resize/WebP pre-compression & size guards in `utils.js` + `Products/Form.jsx`.
  - [x] Expose `health_status`/`health_error` in `ProductController::edit()`, move `syncVariants()`/`storeImages()` inside `DB::transaction()` with `DB::afterCommit()` releases, mark freshly uploaded files `'ok'`, support `make_uploaded_primary` & `replace_broken_images`, add `PATCH /admin/products/{product:id}/images/{image}/primary` (`products.edit`), and render touch-visible `Broken`/`Primary`/`Set primary`/`Remove` controls across all viewports.
- **Catalog SEO Completion Routing, Capabilities & Multi-Viewport Polish (`SEO-01..06`):**
  - [x] Fix `Products/Index.jsx` **SEO audit** button href (`/admin/settings/seo-completion`), add `GET /admin/seo-completion` redirect alias (`seo_completion.view`), add full RBAC props in `SeoCompletionController::index()`, chunk `englishNames()` + add `StorefrontPageCache::invalidate()` in `SeoCompletionService`, and fix accessible `htmlFor`/`id` + responsive multi-viewport layout in `SeoCompletion.jsx`.
- **Incomplete Image Audit Resume, Mixed-Batch Throughput & Flagged Resolution (`CONT-01..06`):**
  - [x] Split `ProductController::auditImages()` scopes (`unchecked`, `issues`, `pending`, `all`), increase mixed-batch row window (`80` / max `10` remote IO per `12s` budget) with intra-batch `failedHosts` fast-fail, lift 200-step client loop cap (`step < 2000`), add cumulative cursor `Continue audit (N left)` + single `502`/`503`/`504` retry + amber paused banner whenever `remaining > 0`, and link `Media manager` (`canViewMedia`) + resolution guidance inside `Admin/Products/Index.jsx`.
- **Order Create / POS `"In stock only"` Filter Separation & Completeness (`POS-ST-01..07`):**
  - [x] Enforce strict physical ready-stock filtering (`stock_quantity > 0 OR sourced_stock_quantity > 0`, excluding 0-stock `allow_backorder`) across `OrderController::productSearch()` (`in_stock=1` / `stock_filter=in_stock|orderable|sourcing|out_of_stock`) and `Orders/Create.jsx`, add stock-first ordering + `with_meta=1` / `X-Total-Count` / `Load more` pagination, `AbortController`/retry guards, `image_url`/`primaryImage()` fallback, `canViewOrders` (`orders.view`) safe redirect & UI gating, `AddOrderProducts.jsx` `In stock only` toggle parity, orphan `•` fix, mobile `line-clamp-2`, and `z-40` dropdown stacking.
- **Product Edit `"Source & Supplier"` Code Attribution, Inline ID/Code Editing & Capabilities (`PED-SUP-01..05`):**
  - [x] Expose `external_product_code`, `external_product_id`, `supplier_code`, `has_link`, & `sync_status` in `ProductController::assignmentContext()` + `canViewImportedProducts` / `canViewSupplierProducts` capability flags; allow validated, `lockForUpdate()`-safe editing & manual attachment of `external_product_id` and `supplier_product_code` with `SupplierAudit` trail in `SaveProductRequest` + `ProductController::syncSupplierProductReference()`, and upgrade `Products/Form.jsx` `Source & Supplier` with editable fields, responsive summary grid, and RBAC-gated Dropshipping cross-links.
- **Product Edit Upload Explicit Diagnostics, Standalone JSON Upload & Crash Isolation (`UPL-ERR-01..06`):**
  - [x] Add `POST /admin/products/{product:id}/images` (`ProductController::uploadImages`, `products.edit`), `productSaveFailure()` diagnostic exception mapper on `store()`/`update()`/`uploadImages()`, and `try/catch` crash isolation on `MediaLifecycleService::release()` (plus `..`/`\` guard), `ProductImage::created` warmup dispatch, and `SitemapService::invalidate()`; upgrade `Form.jsx` + `utils.js` with `router.on('invalid'|'exception')` inline `role="alert"` banners, instant `Upload selected (N)` JSON upload button, sticky `<1024px` save bar error hint, responsive gallery tiles, and `1600px` / `500 KB` canvas pre-compression.
- **Global Color & Size Variants Configuration, Non-Destructive Sync & Template-1 Swatches (`VAR-CFG-01..07`):**
  - [x] Build `VariantConfigurationService` + `VariantConfigurationController` (`/admin/variant-configuration`) + `variant_configuration` RBAC module & sidebar entry; connect dynamic presets & templates into `ProductController::create/edit`, `Products/Index.jsx`, `SkuConfiguration.jsx`, `VariationMapping.jsx`, and `Settings.jsx`; upgrade `ProductController::syncVariants()`/`variantGroups()` for ID-preserving updates & legacy `Weight` preservation; upgrade `Products/Form.jsx` (`+ Add All`, templates, Variable→Simple confirm, inline variant errors & accessibility) and Storefront Template-1 `Product.jsx` color swatch buttons.
- **Application Brand Name Consistency, Dynamic Manifest & Admin Sync (`BRD-01..07`):**
  - [x] Add `BrandConsistencyService`, `php artisan brand:sync`, `POST /admin/settings/brand/sync` (`settings.edit`), `sync_brand_fields` toggle, and **Application & Brand Alignment** card in `Settings.jsx`; replace static `public/manifest.webmanifest` with dynamic `routes/web.php` JSON; clean legacy `SHARTHAK` / `TAQI LIFE` / `Shopzy` strings across `SecurityTxtController`, SEO services, Blade partials, `Admin/Auth/Login.jsx`, `utils.js`, `wishlist.js`, `StorefrontLayout.jsx`, seeders, and config; fix SPA `seo-default-title` sync in `app.jsx` and mobile Brand header / Settings responsiveness (`375px`–`1440px`).
- **cPanel Storage Quota Governance, Unpruned File Cache, Ghost `.tar` Backups & Multi-Viewport System Controls (`QUOTA-01..06`, `CAP-QUOTA-01..03`):**
  - [x] Add `StorageDiagnosticsService`, `FileCacheService`, `storefront:prune-file-cache` (`03:20` cron), and `SupplierImageCleanupService`; configure optional `APP_DISK_QUOTA_BYTES` / `DB_DISK_QUOTA_BYTES` & Admin quota threshold inputs, MySQL `information_schema` top-table metrics, unregistered/interrupted `.tar` backup scanner & purge endpoints (`DatabaseBackupService` shutdown cleanup + staging `.tar` prune), log truncation & `.responsive-check` cleanup, `media_cleanup.execute` unreferenced supplier-master cleanup, fail-closed `capabilities` props & `window.showConfirm` dialogs across `SystemHealth`, `GitRepository`, and `MediaCleanup`, `.git` storage card, wrapped `Dropshipping/Subpage.jsx` header/tabs, truncated hash columns in `OptimizedImages/Index.jsx`, and `<1024px` (`lg:hidden`) cards across all viewports.
- **Application Git Deploy Without Backup, Favicon Variant Protection & Post-Deploy Live QA (`DEP-NB-01..04`, `QUOTA-BUG-01..04`):**
  - [x] Add source-only deploy/rollback confirmation & clear `FileCacheService::pruneExpired()` cleanup in `ApplicationUpdateService`, toggleable daily `02:00` backup switch (`BACKUP_SCHEDULE_ENABLED`/`system_auto_backup_enabled`), disabled `Pull latest` when `Up to date`, headroom-guarded `.git` pack GC (`optimizeRepository`) & `deployment-recovery/*` pruning (`git_repository.execute`), `favicon`/`seo_share_image`/`ProductVariant::image` protection in `OptimizedImageCleanupService`, account-quota gating in `StorefrontImageService::hasSufficientDiskSpace()`, `xl:` card/table layout on `OptimizedImages/Index.jsx`, overflow fix on `MediaCleanup.jsx`, and `<code>` cleanup on `SystemHealth.jsx`.
- **Admin Customer Reviews Privacy, Multi-Viewport Filter UX & Cross-Links (`REV-SEC-01`, `REV-DATA-01`, `REV-UX-01..06`, `REV-CAP-01`, `REV-DOC-01`):**
  - [x] Strip `author_email` and `User` PII from public `ProductController::show` storefront review JSON, display `Verified purchase` badges & fix Template-1 `!canReview` message in `Product.jsx`, wrap `Admin\ReviewController::destroy()` in `DB::transaction()` & sync canonical `routes/web.php` route middleware (`reviews.view`/`execute`/`delete`), fix `1024px`/`1440px`/`768px` filter layout (`xl:grid-cols-12`, `sm:col-span-2`), hide empty-state select-all & short-review duplicate `<details>`, add `Filter this product`/`View on store`/`Products/Form` cross-links, `id`/`name` accessibility, row-action loading lock, clean URL query params, active sidebar `scrollIntoView`, and full workflow documentation.
- **Product YouTube Video Playback, Facebook Video/Reel, Video Upload & PDP Discovery/Autoplay (`VID-01..08`, `VID-UX-01..04`, `VID-CAP-01`, `VID-FB-01..05`):**
  - [x] Add `products.youtube_video_url`, `products.facebook_video_url`, & `products.video_path` migrations, `App\Support\ProductVideo` strict YouTube & Facebook (`www.facebook.com/plugins/video.php` + Reel detection) normalizers + shared `resources/js/lib/productVideo.js` + PHP ini cap helper, `PublicUploader::storeVideo()` MP4/WebM header + headroom validator, `MediaLifecycleService` `products.video_path` reference-counted cleanup, `SecurityHeaders` (`media-src 'self' blob:`, `youtube-nocookie.com`, `www.facebook.com`) & `public/.htaccess` video Expires headers, `POST`/`DELETE /admin/products/{product:id}/video` (`products.edit`/`products.delete` in `AdminPermissions`), `StorefrontSeoService` `VideoObject` schema, `Products/Form.jsx` YouTube/Facebook preview + standalone upload + `canViewSettings` link + `Products/Index.jsx` `Video` badge, and PDP Template 1 & 2 video thumbnails (`VIDEO`/`YouTube`/`FB Video`/`FB Reel`) prioritized into **Slot #2+** (`after_primary`) with top-right **`Watch Video`** CTA pill, **1-click autoplay** (`playsinline=1` / `<video autoPlay playsInline>` / `plugins/video.php?autoplay=true` + portrait `9:16` Reel framing), hover-zoom/lightbox suppression, `1024px` rail height trim, and Theme gallery controls (`product_page_video_position`, `product_page_video_autoplay`, `product_page_video_badge_enabled`).
- **Category & Shop Sub-Page Automatic Scroll `LOAD MORE` & Mobile Filters Drawer Fix (`AUTOLOAD-01..04`, `SHOP-MOB-01`):**
  - [x] Add `IntersectionObserver` scroll-triggered `LOAD MORE` expansion on `/category/*` & `/shop` across Templates 1 & 2 (`Shop.jsx` with `isLoadingMoreRef` mutex, error circuit-breaker & `RETRY LOAD MORE`, `Showing X of Y products` status, `saveData` guard, keeping Home `/` shelves manual), add `shop_page_auto_load_enabled` Admin Theme toggle (`SettingController`, `HandleInertiaRequests`, `Settings.jsx` under `settings.edit`), and fix the `375×812` mobile Filters drawer `bottom-0` sticky gap.
- **Branded Storefront 404 Recovery, Security/SEO Header Preservation & Smart Home Redirect (`ERR-404-01..06`):**
  - [x] Build `StorefrontNotFoundService`, `StorefrontErrorController` (`Route::fallback`), `bootstrap/app.php` `NotFoundHttpException` renderer, `SecurityHeaders::prepareNonce`/`applyHeaders`, Inertia `Storefront/NotFound.jsx`, CSP-nonced `errors/404.blade.php` fallback, and Admin Theme controls (`not_found_auto_redirect_enabled`, `not_found_redirect_seconds` under `settings.edit`) preserving HTTP `404` + `noindex, nofollow` + `Vary: X-Inertia` while fixing Inertia SPA `inertia-error-dialog` overlays and offering WCAG-pausable countdown redirects to Home (`/`) plus cleaned-slug product/category recommendations.
- **Unified Non-404 HTTP Error Recovery (`401`/`403`/`405`/`419`/`429`/`500`/`503`) & Admin Error Control Center (`ERR-ALL-01..06`):**
  - [x] Build `ErrorRedirectConfigService`, `HttpErrorRecoveryService`, `ErrorRedirectController` (`/admin/settings/error-redirects`), `error_redirects.view`/`edit` RBAC module & sidebar item (`AdminPermissions`, `AdminLayout`, `Settings.jsx` link), `$exceptions->respond(...)` pipeline in `bootstrap/app.php`, `Errors/HttpError.jsx`, zero-DB `resources/views/errors/{layout,401,403,404,405,419,429,500,503}.blade.php`, and Admin UI `ErrorRedirects.jsx` enforcing Admin/Storefront context separation, `503` loop avoidance, `429` `Retry-After` floors, open-redirect URL sanitization, and bi-directional Theme `404` sync.
- **3-Action Storefront Product Card, Quick Variant Picker, Zero-Reload Optimistic Cart & Modal Portals (`CARD-3ACT-01..FAST-04`):**
  - [x] Add `GET /product/{product}/variants` (`ProductController::variants`) + `Product::validateRequestedVariant()` enforcement across `CartController::add`/`buyNow` and `QuickOrderController::store`/`validateCoupon`, build `document.body`-portaled `QuickVariantModal.jsx` & `CodOrderModal.jsx` + `8s`-timeout `variantCache.js` prefetching, trim card `prefetch="hover"` SSR contention, omit unused Blade `'drawer'` partial on JSON cart endpoints unless `include_drawer=1`, narrow `CartService::items()` columns, wire `optimisticAddCartItem()` (`10s` `AbortController` timeout + instant close/corner badge update + fail-closed rollback) in `cartStore.js`/`ProductCard.jsx`/`Product.jsx`/`CartDrawer.jsx`/`StorefrontLayout.jsx`, extend `/admin/product-button` controls, update tests & docs (`01–07`).
