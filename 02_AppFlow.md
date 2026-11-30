# 02_AppFlow.md — Application & Business Workflows

This document maps the end-to-end user journeys and system state transitions across the storefront, fulfillment, inventory, dropshipping, and system operations.

---

## 1. Storefront Discovery & Shopping Flow

```text
Visitor lands on / (or /shop, /category/{slug}, /lp/{slug})
   │
   ├─► GuestPageCache (GET HTML, guest session without cart/flash)
   │      ├─ HIT  ──► Hydrate {{CSRF}} placeholder ──► Return cached HTML
   │      └─ MISS ──► Render Inertia view ──► Store dehydrated HTML in cache
   │
   ├─► Category Navigation (CategoryHierarchyService tree)
   │      └─ /category/{slug} ──► Filters by selfAndDescendantIds(), price, sort, availability
   │
   └─► Product Detail Page (/product/{url_key})
          ├─ Resolves slug, {slug}-{sku}, or product_slug_aliases (no broken links on SKU edit)
          ├─ Displays responsive /media/product/{id}/{width} images (fallback to next product image on error)
          ├─ Selects Variants (Size/Color) ──► Computes live price + delta
          └─ Actions:
                ├─ Add to Cart (POST /cart/add) ──► Opens CartDrawer
                ├─ Buy Now (POST /cart/buy-now) ──► Redirects to /checkout
                └─ Quick COD Modal ──► POST /quick-order
```

---

## 2. Order Placement & Fraud Guard Flow (3 Entry Points)

All three order entry points (**Cart Checkout** `POST /checkout`, **Quick COD Modal** `POST /quick-order`, and **Landing Page** `POST /lp/{slug}/order`) converge on the same server-authoritative pipeline:

1. **Pre-checks & Anti-Bot:**
   - Landing page checks honeypot fields (`b_trap`, `website_url`) and minimum name/address quality.
   - Phone validated and normalized via `BdPhoneValidator`.
2. **8-Step Fake Order Guard (`FakeOrderGuardService::check`):**
   - Step 1: IP in `blocked_ips`? -> Block.
   - Step 2: SHA-256 User-Agent in `blocked_devices`? -> Block.
   - Step 3: Normalized phone in `blocked_phones`? -> Block.
   - Step 4: Valid BD mobile & not fake pattern (`BdPhoneValidator::isFake`)? -> Block if invalid/fake.
   - Step 5: Total orders for phone >= `fog_max_orders_per_phone`? -> Block.
   - Step 6: Recent order from same IP within `fog_ip_cooldown_minutes`? -> Block.
   - Step 7: Recent order from same phone within `fog_phone_cooldown_minutes`? -> Block.
   - Step 8: If `fog_bdcourier_enabled` + `fog_bdcourier_auto_check_checkout`, check `bd_courier_checks` cache or query `BdCourierService` (fail-open & review-only; never auto-rejects valid customer).
3. **Atomic Transaction (`DB::transaction`):**
   - Re-reads `Product` with `lockForUpdate()`, verifies `is_published` and `canOrderQuantity()`.
   - Resolves authoritative prices, variant adjustments, coupon discounts, shipping zone fee (`inside_dhaka` / `outside_dhaka`, waived if `is_free_shipping`), and tax.
   - Creates `Order` with unique `order_number` (`ORD-YYMMDD-XXXX`) and 48-char `confirmation_token`.
   - Calls `InventoryStockService::reserveOrderStock()`:
     - Deducts `sourced_stock_quantity` first, then `stock_quantity`.
     - If `allow_backorder = true` and available stock < requested quantity, sets `order_items.sourcing_required = true` and records `reserved_stock_quantity < quantity`.
     - Writes `stock_out` rows in `inventory_adjustments`.
   - Increments coupon `used_count`.
4. **Post-Commit Side Effects:**
   - Clears session cart & coupon (on `/checkout`).
   - Sends **Meta Conversions API** `Purchase` event (if enabled and `taqi_marketing_consent=granted` or consent not required), recording `meta_purchase_capi_sent_at`.
   - Sends transactional emails (`emails.order_placed`, `emails.admin_new_order`) swallowing transport errors.
   - Redirects to `/order/{order_number}?token={confirmation_token}`.

---

## 3. Abandoned Checkout Recovery Flow

```text
Shopper types phone/email on /checkout
   └─► Debounced (2.5s) POST /checkout/ping
          └─► Upserts abandoned_checkouts keyed by session_id
                ├─ Admin views notifications & list at /admin/abandoned-checkouts
                ├─ Admin adds notes (PATCH .../note) or marks recovered (PATCH .../recover)
                └─ Admin converts to live Order (POST .../create-order; requires abandoned_carts.execute + orders.add)
```

---

## 4. Admin Order Fulfillment, Sourcing & Courier Flow

```text
Order Created (status = pending)
   │
   ├─► [Mobile Banking: bkash/nagad/rocket]
   │      └─ Segment: pending_verification
   │         ├─ POST /admin/orders/{id}/verify ──► payment_status = verified
   │         └─ POST /admin/orders/{id}/reject ──► payment_status = rejected (+ optional cancel & restock)
   │
   ├─► [Sourcing Required: reserved_stock_quantity < quantity]
   │      └─ Segment: awaiting_sourcing
   │         ├─ Order CANNOT move to confirmed/processing/shipped/delivered or send-to-courier
   │         └─ Staff submits POST /admin/orders/{id}/items/{item}/receive-stock
   │               └─ InventoryStockService::receiveForOrder() locks order, item & product
   │                  └─ Records stock_in -> stock_out on sourced_stock_quantity & increments reserved_stock_quantity
   │
   ├─► [Ready for Dispatch]
   │      └─ POST /admin/orders/{id}/send-to-courier (Steadfast | Pathao | RedX)
   │            ├─ Calls CourierManagerService->resolve($provider)->createOrder(...)
   │            └─ Saves tracking_code, consignment_id, courier_status; sets status = shipped
   │
   └─► [Courier Status Webhook: POST /webhooks/courier-status]
          ├─ Validates X-Webhook-Token via hash_equals() (mandatory 401 in production if missing/invalid)
          ├─ Maps courier status -> delivered | cancelled
          └─ On cancelled/returned: restores reserved stock (idempotent return_in) & releases coupon
```

**Order Cancellation Invariant:** If a `sourcing_required` order is `cancelled`, `Order::saving` blocks reopening it so stock allocations cannot drift; staff must create a new order.

---

## 5. Inventory & Supplier Sourcing Flow

- **Manual Adjustments (`/admin/inventory`):** Staff select products + operation (`opening`, `stock_in`, `return_in`, `stock_out`, `damaged`, `adjustment`) with `expected_stock` optimistic lock. Optionally checks `protect` to disable automatic supplier stock sync (`field_sync_rules.stock = false`) on dropshipped items.
- **Resume Supplier Sync:** `POST /admin/inventory/{product}/resume-sync` re-enables `field_sync_rules.stock = true` and logs `sync_resume`.
- **Audit Trail (`/admin/inventory/history`):** Every adjustment, order reservation, order receipt, and cancellation release writes an immutable row to `inventory_adjustments` with `stock_scope` (`local` | `supplier`), `movement_type`, `reference`, and `actor_name`.

---

## 6. Dropshipping & Catalog Review Workflow

Requires `DROPSHIPPING_ENABLED=true` and `dropshipping.manage` / granular `dropshipping` permissions:

1. **Supplier Connection (`/admin/dropshipping/settings`):** Configure `DropshipSupplier` + `DropshipDriverProfile` (e.g., `mohasagor` or configurable REST) and dispatch `TestSupplierConnection` job.
2. **Catalog Mirroring (`/admin/dropshipping/sync-runs`):** `StartSupplierCatalogSync` -> `SyncSupplierCatalogPage` mirrors categories into `dropship_supplier_categories` and products/variants into `dropship_supplier_products` / `dropship_supplier_variants` using `SyncRunService` (`insertOrIgnore` item idempotency). Can pause/resume/cancel or step via browser queue (`workCatalogQueue`).
3. **Mapping & Pricing Rules:**
   - `/admin/dropshipping/categories`: Map supplier categories to local `categories` (`manual` or auto-created).
   - `/admin/dropshipping/variations`: Map supplier variant attributes to local `product_variants`.
   - `/admin/dropshipping/pricing`: Define structured `PricingEngine` formulas (`selling`, `minimum`, `maximum`, caps, rounding, discount rules) and preview calculations.
4. **Draft-First Import & Review (`/admin/dropshipping/products` -> `/admin/dropshipping/imported`):**
   - `ProductImportService::import()` verifies `currency === 'BDT'`, mapped category, and supplier ownership; calculates prices; creates local `Product` with `is_published = false`; assigns managed SKU (`SkuConfigurationService::assignNew`); creates `DropshipProductLink` with `field_sync_rules` (`price: true, stock: true`, content fields `false`).
   - Admin searches/filters imported drafts, previews images, confirms prices/stock/variants, and executes bulk publish/unpublish/price-update/sync.
5. **Scheduled Sync (`routes/console.php`):** Daily catalog sync (`02:00` default cron), hourly price/stock sync (`0 * * * *` default cron), and 90-day sync run pruning (`03:30`).

---

## 7. Customer Auth, OTP & Admin RBAC Flow

- **Customer Auth:** `/register` creates user (`role = 'customer'`), issues hashed `EmailOtp` if `otp_enabled()` is true -> `/verify` consumes OTP and sets `email_verified_at`. `EnsureActiveCustomer` logs out deactivated accounts (`is_active = false`).
- **Admin RBAC:** `/admin/login` authenticates staff (`User::isAdmin()`). Every `/admin/*` request passes `EnsureAdmin`, which resolves `AdminPermissions::forRoute($route, $request)` and checks `$user->hasPermission(...)`. Super Admin (`role === 'admin'`) bypasses checks and exclusively manages `/admin/roles`.

---

## 8. System Maintenance, Backups & Git Deployment Flow

- **Backups (`/admin/system-health`):** Create/download/restore Database SQL, Media ZIP, or Full backups (`DatabaseBackupService` + `CreateStoreBackup` job + daily `02:00` schedule).
- **Image Optimization & Recovery (`/admin/system/optimized-images`, `/admin/system/recovery-trash`):** Daily cleanup commands move orphaned optimized variants to trash (`04:00`) and purge expired trash (`04:30`); admins can inspect, restore, or purge batches.
- **Git Deployment (`/admin/system/git-repository`):** Admins with `git_repository.*` permissions configure GitHub URL/branch/encrypted PAT, test connection, inspect incoming commits & server-side tracked changes, perform fast-forward deploys (with file lock `application-update.lock`, preserving `public/uploads/`), or rollback to a recorded `previous_commit`.

---

## 9. Known Workflow & Control Gaps (Tracked in `07_Gap_Analysis.md`)

1. **Storefront Caching vs CSP (`SEC-02` — Resolved):** `GuestPageCache` now dehydrates and hydrates both `CSRF_PLACEHOLDER` and `CSP_NONCE_PLACEHOLDER` on cache `HIT`.
2. **Order Entry-Point Parity & Variant Stock (`BIZ-01`, `BIZ-02` — Resolved):** `QuickOrderController` and `LandingPageController` now validate/normalize phones via `BdPhoneValidator` and invoke `MetaConversionsApiService::sendPurchase()`; `LandingPageController::order()` requires active landing pages and published products; `Product::canOrderQuantityForVariant()` and `InventoryStockService` enforce, decrement, and restore `product_variants.stock` via `order_items.reserved_variant_quantities` when variant stock is configured.
3. **Abandoned Checkout Pricing (`BIZ-03` — Resolved):** `Admin\AbandonedCheckoutController::createOrder()` now always resolves authoritative catalog prices via `Product::unitPriceForVariant()`.
4. **Customer Order Access (`SEC-01` — Resolved):** `AccountController` now scopes customer order history and order details strictly to `user_id`.
5. **Courier Dispatch Note (`BIZ-05` — Resolved):** `CourierController::sendToCourier()` now forwards `$order->delivery_note`.
6. **Contact Attachment Config Mismatch (`BIZ-04` — Resolved):** `ContactFormField` and `ContactFormFieldController` now restrict file upload `accept` specs to safe image types supported by `PublicUploader`, `ContactController` enforces `'mimes:...'` against `$field->allowedExtensions()`, and `Contact.jsx` renders all dynamic field types (`select`, `checkbox`, `file`, `textarea`, `text`, `email`, `tel`).
7. **Pre-Dispatch Customer Cancellation (`BIZ-06` — Resolved):** `/account/orders/{order}` exposes an inline accessible cancellation dialog (`POST /account/orders/{order}/cancel`) that permits owners to cancel `pending` orders before courier dispatch inside a `DB::transaction` + `lockForUpdate()`, restoring reserved stock and releasing coupon usage cleanly.
