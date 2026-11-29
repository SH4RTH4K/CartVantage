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
- [ ] **Clean Root Scratch Artifacts:** Review and remove or archive temporary root scripts/artifacts (`temp_*.php`, `temp_*.cjs`, `temp_ImportedProducts.jsx`, `check_*.php`, `fix_*.php`, `tmp_*`, `trigger.php`, `*.zip`, `test.jpg`) so production archives and Git commits stay clean.
- [ ] **Verify PHP `pdo_sqlite` in Local Dev:** Ensure local dev machines/CI have `pdo_sqlite` enabled so `php artisan test` runs smoothly alongside MySQL.
- [ ] **Production Security Audit (`README.md` / `DEPLOY.md`):**
  - Confirm `APP_ENV=production`, `APP_DEBUG=false`, unique `APP_KEY`.
  - Set a strong random `COURIER_WEBHOOK_SECRET` (production webhooks reject missing/invalid `X-Webhook-Token` with `401`).
  - Verify `DROPSHIPPING_ENABLED=false` until queue workers and supplier API fixtures/credentials are verified.
  - Ensure `public/` is the web server document root and `public/hot` does not exist.

### Phase 2: Operational Readiness (cPanel / Production)
- [ ] **Queue Worker Supervision:** Configure a persistent queue worker (`php artisan queue:work --tries=3`) or cron-managed queue runner before enabling automated dropshipping syncs or heavy background backups.
- [ ] **Cron Scheduler:** Ensure `* * * * * cd /path/to/app && php artisan schedule:run >> /dev/null 2>&1` is active for daily DB backups (`02:00`), sitemaps (`03:00`), cache pruning (`03:15`), image cleanup/purge (`04:00`/`04:30`), and dropshipping syncs.
- [ ] **CI Pipeline (Optional Enhancement):** Add a GitHub Actions workflow running `php artisan test`, `npm run test:components`, and `npm run build` on pull requests to `main`.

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
