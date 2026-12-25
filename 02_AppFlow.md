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
   ├─► Storefront Template 2 Modernization & Discovery (`StorefrontLayout.jsx`, `Home.jsx`, `Shop.jsx`, `ProductCard.jsx`):
   │      ├─ Sticky frosted header flush on scroll with dynamic `ResizeObserver` `--storefront-sticky-h` tracking (keeping Tablet/Desktop sticky bars & sidebars unobstructed), laptop single-row scrollable category nav (`1024–1279px`) + responsive logo scale (`md:max-h-14 lg:max-h-16`), promo-only topbar, fixed `/media/` + `data:` URI preservation in `imageUrl()`, rectangular desktop `role="combobox"` + `[role="listbox"]` autocomplete (`width="40" height="40"` thumbnails + `"Search in {Category}"` option on category views + `max-age=60` response header), `<Link prefetch="hover" cacheFor="30s">` SPA navigation across header/drawer/footer using pre-resolved `app.logo_url`, `#c83e0b` WCAG AA accessible navigation/button contrast, inline SVG social links, persisted `POST /newsletter/subscribe`, inline footer `[data-consent-open]` Cookie settings button (hiding fixed floating pill collisions across Desktop/Tablet/Mobile), keyboard `:focus-within` newsletter styling, & elevated drawer/popup layering (`z-[1100]`)
   │      ├─ Homepage renders Hero Slider (mobile top-image arrows clear of copy, clamped headlines, & responsive/compact `h-6 w-6` `<HeroDots>` `24px` targets when `banners.length > 6`) + Right Side Promo above the fold, isolated `<FlashSaleCountdown>` (preventing 1s full-page re-renders), `document.hidden`/reduced-motion guarded carousels, 4-column Features Trust Strip, Category Carousel, initial SSR Template-2 Category Product Sections (eliminating post-mount XHR round trips while keeping AJAX Load More), & Middle Banners
   │      ├─ ProductCard shares a single module-level wishlist listener, stacks titles/SKU/availability full width cleanly above horizontal price/save rows across Desktop/Tablet/Mobile cards, hides zero wishlist counts (`PulseHeart`), aligns `Free Delivery` badges with `free_shipping_min_amount` threshold, honors `product_cta_action` (`checkout` vs `cart` drawer) & `'Choose Options'` default (`product_card_options_text`), and routes multi-variant cards cleanly to `/product/{url_key}`
   │      ├─ Cart, PDP & Checkout (`CartService.php`, `Product.jsx`, `CartDrawer.jsx`, `CodOrderModal.jsx`, `Checkout.jsx`): Serves pre-resolved local `320px` WebP thumbnails (`image_url`/`image_id`) with explicit `width`/`height` across Cart Drawer, Checkout & Quick COD modal, lazy-splits `CodOrderModal` in Vite builds, relies cleanly on `<img srcSet fetchPriority="high">` without eager `960px` mobile preloads, focuses mobile Checkout (`hideMobileBottomNav`), and gates bulk item deletion behind `"Edit items"` so order totals stay unambiguous
   │      └─ Catalog `/shop` & `/category/{slug}` separates **Availability** (`availability[]`: `in_stock` physical stock, `backorder` zero-stock `allow_backorder` `"Available to order"`, `out_of_stock`, while retaining legacy `?in_stock=1` orderable support without variant false positives) from **Deals & Delivery** (`on_sale=1` orthogonal to `flash=1`, `discount_min` 1–99%, `free_shipping=1` threshold-aware), supports `most_reviewed` sorting, `only:` partial reloads on sort/per-page switches, `FULLTEXT` + synonym-expanded (`panjabi ↔ punjabi`) single-pass search ID resolution, cached facets, `brands[]` multi-select + live facet counts (`availabilityCounts`, `ratingCounts`, `brandCounts`, `scopePriceRange`), merges variant facets case-insensitively (`LOWER(TRIM(value))`), fixes indexed `variants[Type][0]` checkbox persistence + dense chip cleanup, normalizes swapped `min`/`max` bounds before submit, preserves category context during `?q=` search (`"Searching inside {Category}"` header scope + `"Switch to all store products"` toggle without dumping the sitewide category tree on leaf categories), applies `shop_hide_out_of_stock` / `shop_show_availability_counts` capabilities, and maintains Template-1 parity (`>= 40–44px` drawer touch targets)
   │
   └─► Product Detail Page (/product/{url_key})
          ├─ Resolves slug, {slug}-{sku}, or product_slug_aliases (no broken links on SKU edit)
          ├─ Displays responsive /media/product/{id}/{width} images (fallback to next product image on error), **Slot #2** Video/YouTube thumbnails + top-right **`Watch Video`** pill badge, and **1-click autoplay** playback (`youtube-nocookie.com` `playsinline=1` / HTML5 `<video playsInline>`)
          ├─ Selects Variants (Size/Color) ──► Computes live price + delta (Color swatch selection returns to image slide)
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
          └─► Upserts abandoned_checkouts keyed by session_id (`is_recovered = false`)
                ├─ Auto-Recovery: Submitting `/checkout`, `/quick-order`, or `/lp/{slug}/order` calls `AbandonedCheckout::markRecoveredForOrder()` (`is_recovered = true`)
                ├─ Admin Index (`/admin/abandoned-checkouts`, `abandoned_carts.view`): KPI strip (`total_abandoned`, `callable_active`, `total_recovered`), search (`q` across contact, address, note & cart items), `phone_status` (`callable` | `invalid` | `missing_phone`), `date_filter`, `sort`, `has_recent_order` detection, responsive mobile/tablet cards + desktop table, `tel:` links & error banners
                ├─ Recovery Notes & Cleanup (`abandoned_carts.edit` / `abandoned_carts.delete`): `PATCH .../note`, `PATCH .../recover`, `POST .../bulk-recover`, `POST .../bulk-delete`
                ├─ CSV Export (`abandoned_carts.execute`): `GET /admin/abandoned-checkouts/export` (filtered & injection-safe)
                └─ Convert to Order (`POST .../create-order`, requires `abandoned_carts.execute` + `orders.add`): Locks row with `lockForUpdate()`, rejects already-recovered or empty carts, resolves catalog prices & reserves stock atomically
```

### 3b. Admin Manual Order & Counter POS Flow (`/admin/orders/create`)

```text
Staff (requires `orders.add`) opens /admin/orders/create (optional ?from_order={id} Reorder prefill)
   │
   ├─► Product Search & Cart (`GET /admin/orders/product-search?q=...&stock_filter=all|in_stock|orderable|sourcing&with_meta=1`)
   │      ├─ Matches name, SKU (exact match first), variant type/value, category & supplier; sorts exact SKU then physical stock first
   │      ├─ `in_stock=1` / `Ready in stock` strictly requires ready units (`stock_quantity > 0 OR sourced_stock_quantity > 0`), excluding 0-stock `allow_backorder` sourcing items; supports `Showing X of Y · Load more` pagination (`limit` / `offset` / `X-Total-Count`) & `AbortController` race/retry guards
   │      ├─ Press Enter to quick-add exact SKU; `addProductToCart` selects first in-stock variant
   │      └─ Supports numeric quantity typing, variant switches, custom price, optimized `image_url`, and mobile `z-40` dropdown clarity (`AddOrderProducts.jsx` shares `In stock only` toggle)
   │
   ├─► Customer Lookup (`GET /admin/orders/customer-lookup?q=...`, `orders.add` / `orders.view`)
   │      ├─ Resolves exact/partial phone, name, or email; replaces `"Walk-in Customer"` cleanly
   │      └─ Returns `orders_count` / `delivered_count` / `cancelled_count`, `blocked_phones` alert & saved BD Courier ratio (`orders.execute`)
   │
   └─► Submit (`POST /admin/orders`) inside `DB::transaction` + `lockForUpdate()`
          ├─ Validates `discount_amount <= subtotal`; resolves customer `user_id` & variant/local stock via `InventoryStockService`
          ├─ Keeps `awaiting_sourcing` orders `pending` with flash warning even if `confirmed`/`delivered` selected
          └─ Respects `invoices.view` before routing/opening invoice & `orders.view` before routing to `/admin/orders` (`orders.add`-only staff safely stay on `/admin/orders/create` & `reloads initialProducts` on `stay`)
```

### 3c. Admin Customer CRM Flow (`/admin/customers`)

```text
Staff (`customers.view`) opens /admin/customers (or /admin/customers/profiles/{key})
   │
   ├─► Unified Identity & Filtering (`CustomerCrmService`)
   │      ├─ Unions registered accounts (`users` excluding staff/roles) with guest buyers (`orders` normalized phone/order fallback)
   │      ├─ Exposes `email_verified`, `email_verified_at_formatted`, `username`, `avg_order_value`, `delivery_rate`, `is_vip` (≥5 delivered), `latest_reorder_id`, and `abandoned_count`/`abandoned_value` (`abandoned_carts.view`); computes `registeredSummary`, `guestSummary`, `repeatSummary`, `noOrdersSummary`, and `inactiveSummary` (`pending_approval`, `unverified`, `deactivated_buyers`, `blocked`, `stale_30d`)
   │      ├─ Segments: `all`, `registered`, `guest`, `repeat` (≥2 delivered), `no_orders`, `inactive`
   │      ├─ Upgraded Search & Filters: Multi-token `q` (escaped `%`/`_`/`!`) matching name, `username`, `#id`/`account-{id}`, `phone-{digits}`/`order-{id}`, `orders.order_number`, `orders.coupon_code`, `order_items.product_name`, `products.sku`, `customer_notes.body`, phone/`phone_key` digits, email, address, city & postal code; contextual segment filters (`registered`: `account_status`/`joined`; `guest`: `guest_stage`; `repeat`: `buyer_type`, `repeat_tier`, `min_spent`; `no_orders`: `account_status`, `joined` incl. `older_30d`/`older_90d`, `phone_status`, gated `abandoned=open`; `inactive`: `inactive_reason`, `joined`, `phone_status`, hiding `account_status` & `guest_stage`); `risk` (`open_orders` | `high_cancel` | `blocked`); sort includes `delivered`, `aov`, and `registered_oldest`
   │      └─ List (`lg:hidden` mobile/tablet cards with AOV/Joined/Since + `hidden lg:block` table) surfaces `VIP (N delivered)`, `Active`/`Pending approval`/`Unverified email`/`No phone`/`No valid phone`, `abandoned cart` pills (`abandoned_carts.view`), `Blocked`, `High cancel`, saved `bdcourier` ratio (`orders.execute`), clickable `tel:` links, inline `Block phone`/`Unblock phone` (`blocked_phones.add`/`delete`), `Repeat last order` (`orders.add`), active filter chips, `POST /admin/customers/bulk` (hiding redundant `Deactivate` on `inactive` + warning on blocked/unverified activation), and expanded `Export CSV` (`Avg order value`, `Delivery rate`, `First order (Dhaka)`, `Open orders`, `Email verified`, `Blocked`, `Joined (Dhaka)`)
   │
   ├─► Profile & Order History (`/admin/customers/profiles/{key}` & `/{account_id}/edit`)
   │      ├─ Resolves latest address/city/postal_code fallback, `@username`, email OTP verification state, Purchase Summary (`avg_order_value`, `delivery_rate`), order-scoped phone warning (`order-{id}`), open `abandoned_checkouts` match count (`abandoned_carts.view`), + status-filtered order history (`sm:hidden` cards + desktop table) with `View order` (`orders.view`), per-order `Reorder` (`orders.add`), & empty-state `Create first order` CTA (`orders.add`)
   │      ├─ Private staff notes (`CustomerNotes`, `customers.add`), account edit (`customers.edit`), delete (`customers.delete`), inline `Block phone` (`blocked_phones.add`) / `Unblock phone` (`blocked_phones.delete`)
   │      └─ `+ Repeat Last Order` (`orders.add`) routes to `/admin/orders/create?from_order=...`; `+ New Order` (`orders.add`) routes to `/admin/orders/create?customer_id=...` (registered) or `?customer_phone=...` (`customerPrefill`)
```

### 3d. Customer Review Submission & Admin Moderation Flow (`/admin/reviews`)

```text
Storefront Product Page ─► POST `/product/{product}/reviews` (`ReviewController@store`, `auth`)
   ├─ Validates `author_name`, `author_email` (optional), `rating` (1–5), `title`, `body`
   ├─ Checks non-cancelled `OrderItem` rows by `user_id`, `phone`, or `email` ─► sets `is_verified_purchase`
   └─ Creates pending `ProductReview` (`status = pending`, hidden from public product pages; public `ProductController::show` serializes only `id`, `rating`, `title`, `body`, `author_name`, `is_verified_purchase`, `created_at` with `Verified purchase` trust badges)

Admin Review Queue (`/admin/reviews`, `reviews.view` / `reviews.execute` / `reviews.delete`)
   ├─ Segment tabs (`Pending`, `Approved`, `Rejected`, `All Reviews`) + tab-scoped `reviewSummary` KPI strip (`Average Rating`, `Verified Purchases`, `Low Ratings (1–2★)`, `Last 7 Days`)
   ├─ Multi-token `!`-escaped `LIKE` search (`author_name`, `author_email`, `title`, `body`, `product.name`/`sku`, `user.name`/`email`/`phone`, `#id`/numeric ID) + 12-column responsive filters (`status`, `rating` 1–5 or `low`, `date_filter` `today`/`7d`/`30d`/`older_30d`, `product_id`, `verified`, `sort`, `per_page`, clean non-empty URL params) + active filter chips
   ├─ Product thumbnail + SKU/name link (`products.view`), `Filter this product` quick action, `View on store` link (`url_key`), Customer CRM profile link (`customers.view`), and reverse `Customer reviews (N)` link from `Products/Form.jsx` (`reviews.view`)
   └─ Moderation Actions (`reviews.execute` for single/bulk Approve & Reject; `reviews.delete` for single/bulk Delete with `loading` double-submit lock)
         └─ `DB::transaction()` deduplicates `Product::recalculateRatingFromReviews()` per affected `product_id` & invalidates `StorefrontPageCache` (clearing stale public product ratings/reviews)
```

---

## 4. Admin Order Fulfillment, Sourcing & Courier Flow

```text
Order Created (status = pending)
   │
   ├─► [Mobile Banking: bkash/nagad/rocket]
   │      └─ Queue / Segment: GET /admin/orders?status=pending_verification
   │         ├─ KPI Strip (`verificationSummary`): Pending review (`total_pending` / `pending_amount` + wallet breakdown), TrxID submitted (`with_trx` / `missing_trx`), Duplicate TrxID (`duplicate_trx`), In fulfilment unpaid (`in_fulfilment` / `over_24h`)
   │         ├─ Filters & Search (`OrderListService`): `verification` (`has_trx` | `missing_trx` | `duplicate_trx` | `in_fulfilment`), mobile-wallet scoped `method` filter, normalized `payment_sender_number` & `payment_txn_id` search (`q`), plus `Payment Sender` & `Payment Txn ID` CSV export columns
   │         ├─ Inline Proof & Alerts: Serializes `payment_txn_id`, `payment_sender_number` (`tel:` link), `Duplicate (Nx)` collision badge, `Missing TrxID` badge, and `Unpaid in fulfilment` badge across mobile cards and desktop table; hides bulk `status_*` bypasses
   │         ├─ POST /admin/orders/{id}/verify ──► payment_status = verified (auto-confirms non-sourcing `pending` orders; blocked on `cancelled`)
   │         └─ POST /admin/orders/{id}/reject ──► payment_status = rejected + cancelled & restocked (blocked on `delivered`)
   │
   ├─► [Sourcing Required: reserved_stock_quantity < quantity]
   │      └─ Queue / Segment: GET /admin/orders?status=awaiting_sourcing
   │         ├─ KPI Strip (`sourcingSummary`): Units to source, Partially allocated, Payment verified, Over 24h SLA
   │         ├─ Filters (`OrderListService`): `supplier_id` (<id> | unassigned), `allocation` (partial | unallocated), `sla` (over_24h), keyword search (`q` includes SKU, supplier name & supplier code), CSV procurement export (`Awaiting Sourcing`, `Outstanding Units`, `Sourcing Items`)
   │         ├─ Order CANNOT move to confirmed/processing/shipped/delivered or send-to-courier
   │         └─ Staff (requires `orders.execute` + `inventory.edit`) submits POST /admin/orders/{id}/items/{item}/receive-stock from queue modal or order detail
   │               └─ InventoryStockService::receiveForOrder() locks order, item & product
   │                  └─ Records stock_in -> stock_out on sourced_stock_quantity & increments reserved_stock_quantity
   │                     └─ Once outstanding hits 0 across all items: leaves `awaiting_sourcing`, enters Ready-to-Confirm `pending` queue
   │
   ├─► [Ready for Dispatch: Confirmed / Processing]
   │      ├─ Queue / Segment: GET /admin/orders?status=confirmed and GET /admin/orders?status=processing
   │      │    ├─ KPI Strips (`confirmedSummary` / `processingSummary`): Ready for courier (`ready_to_ship`, excluding Store Pickup), Store pickup ready (`pickup_ready`), Courier unassigned, Payment hold, Over 24h SLA
   │      │    ├─ Filters (`OrderListService`): `dispatch` (ready_to_ship | pickup_ready | payment_hold | assigned), `pack_size` (single | multi), and keyword search (`q` includes `delivery_note` & `postal_code`) + CSV export (`Shipping Address`, `Delivery Note`, `Items Summary`, `Consignment ID`, `Courier Status`)
   │      │    ├─ Row actions: `Process` (`confirmed -> processing`, `orders.edit`), inline `Ship` (`CourierShipModal`, `orders.execute`), `Mark Shipped` (`orders.edit` fallback or booked parcel), and `Complete Pickup` (`shipping_zone = pickup` -> `delivered`, `orders.edit`)
   │      │    └─ Multi-item & Safety UX: Expandable `ItemsSummary` up to 8 items inline; `CourierShipModal` defaults prepaid verified `cod_amount = 0`, prefills `delivery_note`, and warns on Store Pickup orders
   │      └─ POST /admin/orders/{id}/send-to-courier (Steadfast | Pathao | RedX)
   │            ├─ Calls CourierManagerService->resolve($provider)->createOrder(...)
   │            └─ Saves tracking_code, consignment_id, courier_status; sets status = shipped
   │
   ├─► [In Transit: Shipped Queue & Courier Reconciliation]
   │      ├─ Queue / Segment: GET /admin/orders?status=shipped
   │      │    ├─ KPI Strip (`shippedSummary`): In transit (`total_shipped`), COD in custody (`cod_in_custody`), Untracked / manual (`untracked`), Over 72h SLA (`over_72h`)
   │      │    ├─ Filters (`OrderListService`): `transit` (`tracked` | `manual` | `cod_due` | `hold`), `sla` (`over_24h` | `over_72h`), and tracking/consignment display (`courier_tracking_code`, `courier_consignment_id`, `courier_status`)
   │      │    ├─ Single & Bulk Actions: `Sync` (`POST /admin/orders/{id}/sync-courier-status`, `POST /admin/orders/courier-bulk-sync` via `CourierInterface::checkStatus()`, gated on `orders.execute`), `Delivered` (`orders.edit`), and `Return` (`status = cancelled`, restores stock & coupon, gated on `orders.edit`)
   ├─► [Post-Delivery Settlement & Returns: Delivered Queue]
   │      ├─ Queue / Segment: GET /admin/orders?status=delivered
   │      │    ├─ KPI Strip (`deliveredSummary`): Delivered orders (`courier_delivered` / `pickup_delivered`), Settled / Paid (`settled`), Unsettled COD / due (`unsettled`, `unsettled_amount`, `unsettled_cod`), Store pickup (`pickup_delivered`)
   │      │    ├─ Filter (`OrderListService`): `settlement` (`settled` | `unsettled` | `unsettled_cod` | `courier` | `pickup`) + tab-switch cleanup of inapplicable stage filters
   │      │    ├─ Row & Bulk Controls: `Settle COD` / `Mark Paid` (`POST /admin/orders/{id}/verify`, `orders.execute`, skips sending pre-delivery "Payment confirmed" email), `Return` (`orders.edit`, cancels & restocks with confirmation), and `PDF` receipt (`invoices.execute`)
   │      │    └─ Payment-Rejection Guard: `OrderController::reject()` and `bulk('reject')` block cancelling/restocking already-`delivered` orders
   │      │
   │      └─ Courier Status Webhook: POST /webhooks/courier-status
   │            ├─ Validates X-Webhook-Token via hash_equals() (mandatory 401 in production if missing/invalid)
   │            ├─ Shares `applyCourierStatusUpdate()` normalization (including underscored/hyphenated `pickup_cancelled`, `delivery_failed`, `return`, `delivered`)
   │            └─ On cancelled/returned: restores reserved stock (idempotent return_in) & releases coupon
   │
   └─► [Terminal Closure & Refund Review: Cancelled Queue]
          └─ Queue / Segment: GET /admin/orders?status=cancelled
               ├─ KPI Strip (`cancelledSummary`): Cancelled orders (`total_cancelled` / `cancelled_value`), Refund review (`refund_review` / `refund_review_amount` for prepaid verified payments), Courier returned (`courier_return`), Payment rejected (`payment_rejected`)
               ├─ Filter & Search (`OrderListService`): `closure` (`refund_review` | `courier_return` | `payment_rejected` | `manual`) + extended keyword search (`q` includes `coupon_code` & `courier_status`)
               ├─ Row & Show Guards: Hides packing/tax invoices and dispatch/verify/reject transitions; shows `Refund Review` indicator when `payment_status = verified`
               ├─ Reorder Flow (`orders.add`): `GET /admin/orders/create?from_order={id}` pre-fills customer profile, shipping zone, and published/in-stock line items while skipping unavailable/out-of-stock SKUs
               └─ Terminal Invariant Guards: `Order::saving` blocks reopening any `cancelled` order; `CourierController::sendToCourier()` blocks cancelled dispatch; `OrderController::verify()` / `bulk('verify')` block verifying cancelled orders
```

**Order Cancellation Invariant:** Once an order enters `cancelled` (whether sourcing or regular stock), reserved stock and coupon usage are released idempotently and `Order::saving` blocks reopening it so inventory cannot drift; staff must use `Reorder` (`GET /admin/orders/create?from_order={id}`) to create a fresh order.

---

## 5. Inventory & Supplier Sourcing Flow

- **Manual Adjustments (`/admin/inventory`):** Staff select products + operation (`opening`, `stock_in`, `return_in`, `stock_out`, `damaged`, `adjustment`) with `expected_stock` optimistic lock. Optionally checks `protect` to disable automatic supplier stock sync (`field_sync_rules.stock = false`) on dropshipped items.
- **Resume Supplier Sync:** `POST /admin/inventory/{product}/resume-sync` re-enables `field_sync_rules.stock = true` and logs `sync_resume`.
- **Audit Trail (`/admin/inventory/history`):** Every adjustment, order reservation, order receipt, and cancellation release writes an immutable row to `inventory_adjustments` with `stock_scope` (`local` | `supplier`), `movement_type`, `reference`, and `actor_name`.

### 5b. SKU Configuration & Bulk Standardization Flow (`/admin/sku-configuration`)

```text
Admin opens `/admin/sku-configuration` (`sku_configuration.view` | `edit` | `execute`)
   ├─ KPI Strip (`Total Products`, `Missing SKUs`, `Unmanaged SKUs`, `SKU-Managed`, `Missing Prefixes`, `Next Sequence`)
   ├─ Tab 1 — `format` (`sku_configuration.edit`): Configure `enabled`, ordered `components`, `static_prefix`/`suffix`, `separator`, `case`, `sequence_start`/`padding`, live Example SKU; `PATCH /admin/sku-configuration` saves config under `lockForUpdate()` for future manual products & dropshipping imports without changing existing SKUs
   ├─ Tab 2 — `prefixes` (`sku_configuration.edit`): Independent per-level category prefix codes with multi-token search (`cq`), `clevel`, `cstatus` (`missing` | `assigned` | `duplicate` | `unused`), duplicate detection, filter chips, & `products.view`-gated category product links (`/admin/products?category=...`)
   ├─ Tab 3 — `existing` (`sku_configuration.execute` only): Filter `scope` (`missing` | `unmanaged` | `all`), `source`, `category_id` subtree & multi-token `!`-escaped `q` ─► `POST /preview` (uses saved config unless `sku_configuration.edit` is also held) generates SHA-256 fingerprint + 48-char token ─► `POST /apply` atomically updates products (`Product::booted()` preserves `product_slug_aliases` & invalidates `StorefrontPageCache` + `SitemapService`)
   └─ Tab 4 — `history` (`sku_configuration.view`): Filter audit runs by multi-token `hq` (run `#id`, actor, scope, config, SKU/product/category), `haction`, `hscope` (`future` | `missing` | `unmanaged` | `all_products` | `filtered`), & `hdate` (`today` | `7d` | `30d` | `older_30d`); `GET /runs/{run}` modal searches items & cross-links to product editor (`products.view`)
```

### 5c. Supplier Directory, Profile & Ownership Report Flow (`/admin/suppliers`)

```text
Admin opens `/admin/suppliers` (`suppliers.view`, independent of `DROPSHIPPING_ENABLED`)
   ├─ KPI Summary (`total`, `active`, `inactive`, `dropshipping`, `connected`, `with_products` / `linked_products`)
   ├─ Multi-token `!`-escaped `LIKE` Search (`q` across name, code, business, contact, mobile, WhatsApp, email, city/district/division, address, payment_terms, trade_license, BIN, `#id`) + synced `SupplierFilters` (`type`, `status`, `integration`, `products`, `city`, `sort`, `per_page`) + active filter chips + clickable `tel:` / WhatsApp / `products.view`-gated `Catalog` links & `suppliers.edit` bulk Activate/Deactivate
   ├─ Create / Edit (`/admin/suppliers/create`, `/{supplier}/edit`, `suppliers.add` / `suppliers.edit`):
   │     ├─ Prefills `?type=` & `?name=`/`?q=` (forwarded from directory empty state); `suppliers.edit` controls initial `is_active` staging (`false` to hold pending verification)
   │     ├─ Live duplicate check (`GET /admin/suppliers/lookup` multi-token `!`-escaped across `name`, `supplier_code`, `business_name`, `trade_license`, `tax_vat_bin`, normalized phone digits stripping `+88`/`-`/spaces on `mobile`/`whatsapp`) triggered from manual lookup or last-edited signal field (`lastLookupField`) with non-destructive `target="_blank"` `View`/`Edit` links
   │     └─ Validation & Save: Auto-prefixes bare `website` domains with `https://`, auto-expands collapsed groups with errors, generates unique `SUP-XXXXX` code, logs `SupplierAudit`, supports `save_and_new`, & redirects `suppliers.add`-only staff safely back to `/create`
   ├─ Supplier Profile (`/admin/suppliers/{supplier}`, `suppliers.view`): Source-type metrics, business record details, Associated Products (`pq` multi-token incl. category + `psource`), Inventory History (`hq` multi-token incl. movement/reference + `products.view` / `stock_history.view` links), & immutable `SupplierAudit` log (no `DELETE`; deactivation via `PATCH /{id}/toggle` preserves history)
   └─ Ownership Report (`/admin/suppliers/report`, `supplier_reports.view` / `supplier_reports.execute`):
         ├─ Interactive KPI Strip (`Matching Suppliers`, `Linked Products`, `Out of Stock`, `Dropshipping`, `Stock Units` + `sourced_stock_units`, `Inventory Refs` + `units_in`/`units_out`)
         ├─ Filters (`SupplierFilters` with quick presets `Last 7d`/`Last 30d`/`This month`, normalized `date_from`/`date_to` bounds, key-safe cleanup preserving `supplier_id=25`/`q=25`, & `out_of_stock_desc` / `units_in_desc` sorts)
         └─ Canonical Cross-Links & Export: `/admin/products?supplier={id}&stock=out` (`products.view`), `/admin/inventory/history?supplier={id}&date_from=...&date_to=...` (`stock_history.view`, fallback `#inventory-history`), & 14-column formula-safe CSV export (`supplier_reports.execute`)
```

### 5d. Category Menu Ordering Flow (`/admin/categories/ordering`)

```text
Admin opens `/admin/categories/ordering` (`menu_ordering.view` / `menu_ordering.edit`)
   ├─ KPI Strip (`Total Categories`, `Menu Visible`, `Top-Level Roots`, `Hidden in Menus`, `Inactive`) + Live Storefront Navbar Preview (`allCategories` sorted by draft priority)
   ├─ Search & Filter Bar: Multi-token `q` (`name`, `slug`, `label`, `#id`), `root_id` branch, `depth` (`1`/`2`/`3`), & `visibility` (`visible` | `hidden_menu` | `inactive`) + removable filter chips (`preserveState` retains unsaved edits)
   ├─ Priority Reordering (`menu_ordering.edit`): Direct numeric `menu_order`, sibling `↑`/`↓` swap controls (auto-spacing equal priorities `10, 20, 30…`), `Auto-space`, `Discard`, & `<768px` responsive cards / sticky dirty-save bar (`categories.view`/`categories.edit`/`products.view`-gated cross-links)
   └─ `POST /admin/categories/ordering` (`menu_ordering.edit`): Validated (`distinct` IDs, `min:1`) inside `DB::transaction()`, updates `menu_order` + `position`, invalidates `StorefrontPageCache` & `SitemapService`, and redirects back to `/admin/categories/ordering` preserving filters
```

---

### 5e. Storefront Banners & Sliders Flow (`/admin/banners`)

```text
Admin opens `/admin/banners` (`banners.view`)
   ├─ KPI Summary Strip (`Total`, `Active`, `Hidden`, `Hero Slides`, `Hero Side`, `Middle Banners`, `Linked Products`) — clickable presets filter the table
   ├─ Upgraded Multi-Token Search & Filter Bar (`Filters (N)` toggle drawer on mobile):
   │     ├─ `q`: `!`-escaped multi-token `LIKE` across title, badge, subtitle, link, style, `#id`, image path, `ProductImage.alt`, `product.name`/`sku`/`brand`, & `product.category.name`
   │     ├─ `banner_status` (`all` | `active` | `hidden`), `banner_usage` (`hero` | `hero_side` | `middle`), `style`, `category` (descendant-aware via `selfAndDescendantIds()`), `stock_operator` (`in_stock`/`out_of_stock`/`gt`/`gte`/`eq`/`lte`/`lt` using `stock_quantity + sourced_stock_quantity`), & `sort` (`placement_position` | `newest` | `position_asc` | `title_asc`)
   │     └─ Removable filter chips (`Clear filters`) + responsive `<768px` mobile cards (`md:hidden`) and desktop table (`md:block`)
   ├─ RBAC Capability Gating (`canAdd`, `canEdit`, `canDelete`, `canViewProducts` on index; `canViewBanners`, `canDelete` on Create/Edit Form):
   │     ├─ `banners.add` -> `Add Banner` (`/admin/banners/create`), `banners.edit` -> bulk status/position, inline status toggle, & `Edit`, `banners.delete` -> `Delete` & `Bulk Delete`, `products.view` -> linked product `/admin/products/{id}/edit` navigation
   │     └─ `Banner::booted()` + `bulkStatus()`/`bulkPosition()`/`bulkDelete()` invalidate `StorefrontPageCache`; `bulkDelete()` deletes stored `uploads/` files inside `DB::transaction()`
```

---

### 5f. Landing Pages Builder & Management Flow (`/admin/landing-pages`)

```text
Admin opens `/admin/landing-pages` (`landing_pages.view`)
   ├─ KPI Summary Strip (`Total Pages`, `Published`, `Drafts`, `Needs Attention` for unpublished or zero-stock linked products) — clickable presets filter rows
   ├─ Multi-Token Search & Filter Bar (`Filters (N)` mobile drawer + removable chips):
   │     ├─ `q`: `!`-escaped multi-token `LIKE` across `title`, `slug`, `design`, `#id`, `product.name`, and `product.sku`
   │     ├─ `status` (`all` | `published` | `draft`), `design` (`campaign`, `chilora`, `nuraya`, `product`), `product_status` (`published` | `unpublished` | `in_stock` | `out_of_stock` using `stock_quantity + sourced_stock_quantity`), `sort` (`newest` | `updated` | `title_asc` | `oldest`), & `per_page` (`20` | `48` | `100`)
   │     └─ `<768px` responsive card list (`md:hidden`) and desktop table (`hidden md:block`) with linked product health alerts & `products.view`-gated product links
   ├─ Create Design Chooser (`GET /admin/landing-pages/create` read-only -> `POST /admin/landing-pages` `landing_pages.add` or `PATCH .../toggle` `landing_pages.edit`):
   │     └─ Selecting a visible design creates a Draft (`is_active = false`) via POST (respecting `BlockMutationsInTestingMode`) & redirects to section editor (`/admin/landing-pages/{id}/edit`)
   ├─ Section Editor & Setup (`landing_pages.edit`):
   │     ├─ Individual `SectionEditor` cards save via `PUT/POST .../sections/{section}` (`landing_pages.edit`); right-column `Page Setup` (`md:sticky md:top-24`) updates title, slug, linked product (`Unpublished`/`0 stock` alert banner), SEO meta & publish state
   │     ├─ Draft preview links use `LandingPage::publicUrl()` (`?preview=1` when draft); `GET /lp/{slug}` enforces `landing_pages.view` permission for inactive draft preview
   │     └─ `Duplicate as Draft` (`landing_pages.add`) clones content & isolated `uploads/landing/{id}/` assets inside `DB::transaction()`
   └─ Status & Cleanup Controls: Inline `Published`/`Draft` toggle (`landing_pages.edit`), `PATCH .../bulk-status` (`landing_pages.edit`), `DELETE .../bulk-delete` & `DELETE .../landing-pages/{id}` (`landing_pages.delete`) clean up `uploads/landing/{id}` media inside `DB::transaction()`
```

---

### 5g. Flash Sale Merchandising & Timer Flow (`/admin/flash-sale`)

```text
Admin opens `/admin/flash-sale` (`flash_sale.view`)
   ├─ KPI Summary Strip (`Flash Sale Items` + dynamic `homepageLimit`/`homepageFlashSaleOrder`, `Published & Live`, `Needs Attention` for unpublished or 0-stock items, & clickable `Available Pool` filter reset)
   ├─ Countdown Timer (`PUT /admin/flash-sale/ends-at` `flash_sale.edit`, invalidated via `Setting::put` -> `StorefrontPageCache`) & `settings.view`-gated `Homepage Settings` cross-link
   ├─ Curated Flash Sale List (`flashProducts` ordered by `flash_sale_position`):
   │     ├─ `<1024px` mobile/tablet cards (`lg:hidden`) & desktop table (`hidden lg:block`) showing health pills (`Unpublished`, `Out of stock`, `Sourced`) & `products.view`-gated `/admin/products/{id}/edit` links
   │     └─ RBAC-gated `↑`/`↓` manual reorder (`flash_sale.edit`), single `Remove` + `Remove selected` (`flash_sale.delete` with `window.showConfirm`), all inside `DB::transaction()` + `StorefrontPageCache::invalidate()`
   └─ Available Catalog Search & Filter Drawer (`Filters (N)` mobile/tablet toggle + removable filter chips):
         ├─ `q`: `!`-escaped multi-token `LIKE` across product `name`, `sku`, `brand`, `#id`, `category.name`, `images.alt`, & `supplierProduct`/`supplier` fields
         ├─ Descendant-aware `category` (`selfAndDescendantIds()` + `CategoryHierarchyService` paths), combined stock `(stock_quantity + sourced_stock_quantity)` + variant stock, `product_status`, `image_type`, `banner_usage`, `price_adjustment`, & `sort` (`newest` | `discount_desc` | `price_asc` | `price_desc` | `stock_desc` | `name_asc`)
         └─ RBAC-gated `+ Add` / `Add selected` (`flash_sale.add` inside `DB::transaction()` + `StorefrontPageCache::invalidate()`)
```

---

### 5h. Popup Notification & Notice Flow (`/admin/popup-notification`)

```text
Admin opens `/admin/popup-notification` (`popup.view`)
   ├─ RBAC Capability Gating (`canEdit` -> `popup.edit`): Read-only mode disables toggle/inputs/upload controls & hides Save bar
   ├─ Multi-Viewport Form & Live Preview: `<1024px` (`lg:hidden`) switches between `Configure Popup` & `Live Preview` tabs (`Desktop`/`Mobile` frame + `"Don't show again"` fidelity, empty-content warning, quick link presets `/`, `/shop`, `/shop?flash_sale=1`, & `0–3600s` delay preset + custom input)
   ├─ `POST /admin/popup-notification` (`popup.edit`):
   │     ├─ Validates safe CTA URLs (`#^(?:https?://[^\s]+|/[^\s]*)$#i`), prevents enabling blank popups, uploads image via `PublicUploader::storeFromRequest()` (`popups`, cPanel base64 fallback + `finfo` MIME validation), deletes superseded/removed upload files cleanly, & bumps `popup_version` when `reset_views` is checked inside `DB::transaction()`
   │     └─ Single source of truth: legacy `popup_*` overwrite path removed from `SettingController::updateSection('homepage')` (`Settings.jsx`)
   └─ Storefront Delivery (`HandleInertiaRequests` shared `popup` prop -> `VisitorPopupModal.jsx`):
         └─ Skips empty content, validates safe destination links, delays display, and tracks dismissal per `cartvantage_popup_seen_v{version}` (`once_per_session` | `every_24h` | `always`, with v1 fallback for legacy `shopzy_popup_seen*`)
```

---

### 5i. Features & Badges Flow (`/admin/features`)

```text
Admin opens `/admin/features` (`features.view`)
   ├─ KPI Summary Strip (`Total Features`, `Active`, `Hidden`, `Live on Store` `X / 5` cap matching `HandleInertiaRequests`)
   ├─ Multi-Token Search & Filter Bar (`Filters (N)` mobile drawer + removable chips):
   │     ├─ `q`: `!`-escaped multi-token `LIKE` across `title`, `subtitle`, `icon`, & `#id`
   │     ├─ `status` (`all` | `active` | `hidden`), `icon_type` (`all` | `path` | `svg` | `emoji` | `none`), `sort` (`position_asc` | `newest` | `title_asc`)
   │     └─ `<768px` mobile cards (`md:hidden`) & desktop table (`hidden md:block`) marking top-5 `Live on store` vs `Standby (>5 active)`
   ├─ RBAC Capability Gating (`canAdd`, `canEdit`, `canDelete` on index; `canDelete`, `canViewFeatures` on Form):
   │     ├─ Inline toggle (`PATCH /admin/features/{feature}/toggle` `features.edit`), bulk `activate`/`deactivate`/`delete` (`distinct`/`max:200` in `DB::transaction()`), & single `Delete` (`features.delete`)
   │     └─ `Feature::booted()` & `bulk()` invalidate `StorefrontPageCache` cleanly; `FeatureController::sanitizeSvg()` & UI SVG sanitizer strip `<script>`, `foreignObject`, `on*=` attributes, and `javascript:` URIs
```

---

### 5j. Quick Order & CTA Buttons Flow (`/admin/product-button`)

```text
Admin opens `/admin/product-button` (`product_cta.view`)
   ├─ RBAC Capability Gating (`canEdit` -> `product_cta.edit`, `canViewSettings` -> `settings.view`): Read-only mode hides `Save All Changes` / `Reset Defaults` & disables switches, color pickers, & inputs
   ├─ Global COD Alert & Storefront Parity: Warns when `pay_cod_enabled` is disabled in Store Settings; `HandleInertiaRequests` & `Product.jsx` prioritize `product_page_whatsapp_number` over global `whatsapp_number`
   ├─ Multi-Viewport UI & Section Navigation: `<1024px` (`lg:hidden`) switches between `Customize Buttons` & `Live Preview` (`lg:sticky lg:top-20` on desktop), plus quick section filter pills (`All Sections`, `COD Button`, `WhatsApp`, `Call Order`, `Add & Buy`, `Product Card`)
   └─ `PUT /admin/product-button` (`product_cta.edit`): Validates strict `#RGB`/`#RRGGBB` hex colors & phone digits inside `DB::transaction()`, normalizes booleans with `$request->boolean()`, syncs `product_card_options_text = product_card_buy_text`, invalidates `StorefrontPageCache` via `Setting::put()`, & surfaces inline field validation errors
```

---

### 5k. Contact Form Fields Builder Flow (`/admin/contact-fields`)

```text
Admin opens `/admin/contact-fields` (`contact_fields.view`)
   ├─ Cross-Module Actions & KPI Strip: `Preview Form` (`/contact`), `Contact Inbox` (`/admin/messages` gated on `messages.view`), & clickable KPI cards (`Total Fields`, `Active`, `Required`, `Custom Fields`)
   ├─ Multi-Token Search & Filter Bar (`Filters (N)` mobile drawer + removable chips):
   │     ├─ `q`: `!`-escaped multi-token `LIKE` across `label`, `contact_form_fields.key`, `type`, `placeholder`, `help_text`, & `#id`
   │     ├─ `status` (`all` | `active` | `hidden`), `type` (`text`/`email`/`tel`/`textarea`/`select`/`checkbox`/`file`), `required` (`all` | `required` | `optional`), `origin` (`all` | `system` | `custom`), & `sort` (`position_asc` | `newest` | `label_asc`)
   │     └─ `<768px` mobile cards (`md:hidden`) & desktop table (`hidden md:block`) + inline error banner (`errors.contact_field`, `errors.testing_mode`)
   ├─ RBAC Capability Gating (`canAdd`, `canEdit`, `canDelete`, `canViewMessages` on index; `canDelete`, `canViewFields` on Form):
   │     ├─ `toggle()` & `bulk()` (`activate`/`deactivate`/`delete` inside `DB::transaction()`) lock core inbox fields (`name`, `email`, `message`) active/required & protect `is_system` fields from deletion
   │     └─ `store()` / `update()` enforce non-empty `options_text` for `select` dropdowns, enforce image-only `accept` rules for `file` fields, & lock `is_active = true` / `is_required = true` on core keys even on direct `update()` requests

### 5l. Coupons & Discounts Flow (`/admin/coupons`)
```
Admin Coupons (/admin/coupons)
   ├─ Search, Filter & Sort Query (`q`, `state`, `type`, `sort`, `per_page`):
   │     ├─ `q`: `!`-escaped multi-token case-insensitive match on `code`, `description`, & `#id`
   │     ├─ `state`: `live` | `scheduled` | `expired` | `exhausted` | `inactive` (derived via `Coupon::effectiveStatus()`)
   │     ├─ `type`: `percentage` | `fixed`
   │     └─ `sort`: `newest` | `most_used` | `expiring_soon` | `code_asc` | `value_desc` & `per_page`: `15` | `30` | `60`
   ├─ KPI Summary Strip (`total`, `live`, `scheduled`, `expired_or_exhausted`, `inactive`, `total_redemptions`)
   ├─ Responsive Screens:
   │     ├─ Desktop (`>=1024px`, `hidden lg:block`): 7-column data table (`Code & Title`, `Discount`, `Min / Cap`, `Usage`, `Validity Window`, `Status`, `Actions`)
   │     └─ Mobile/Tablet (`<1024px`, `lg:hidden`): card list + collapsible `Filters (N)` drawer & active filter chips
   ├─ Code Normalization & Lifecycle Safety (`CouponController::store()`, `update()`, `toggle()`, `bulk()`):
   │     ├─ Normalizes `code` (`strtoupper(trim(...))`) before `Rule::unique('coupons', 'code')` & enforces `regex:/^[A-Z0-9_-]+$/` (rejects whitespace/duplicate casing cleanly as validation errors)
   │     ├─ Clears `max_discount` to `null` when `type !== 'percentage'` & passes app-timezone `starts_at_input` / `expires_at_input` for lossless datetime editing
   │     └─ `toggle()` (`PATCH /admin/coupons/{coupon}/toggle`, `coupons.edit`) & `bulk()` (`activate`/`deactivate`/`delete` in `DB::transaction()`, `'distinct'`, `'max:200'`)
   └─ RBAC Capability Gating (`canAdd`, `canEdit`, `canDelete`, `canViewOrders` on index; `canDelete`, `canViewCoupons` on Form):
         ├─ Gates `/admin/orders?q={code}` redemption drill-down links on `canViewOrders` (`orders.view`)
         └─ Hides creation, bulk selection, inline toggle, edit, and delete controls cleanly (`Read-only view` mode) while enforcing server-side `AdminPermissions` checks

### 5m. Contact Messages Inbox Flow (`/admin/messages`)
```
Admin Contact Messages (/admin/messages)
   ├─ Search, Filter & Sort Query (`status`, `q`, `attachment`, `period`, `sort`, `per_page`):
   │     ├─ `status`: `new` | `read` | `archived` | `all` (with status & attachment KPI counts)
   │     ├─ `q`: `!`-escaped multi-token case-insensitive match on `name`, `email`, `phone`, `subject`, `ip_address`, `#id`, & `contact_message_values.value`
   │     ├─ `attachment`: `all` | `with_files` | `without_files`; `period`: `all` | `today` | `7d` | `30d`
   │     └─ `sort`: `newest` | `oldest` | `unread_first` | `name_asc` & `per_page`: `20` | `40` | `60`
   ├─ Responsive Screens:
   │     ├─ Desktop (`>=1024px`, `hidden lg:block`): table (`Sender`, `Contact`, `Subject & Preview`, `Status`, `Date`, `Actions`) using `display_subject`, `message_preview`, & attachment counts
   │     └─ Mobile/Tablet (`<1024px`, `lg:hidden`): card list + scrollable status tabs + `Filters (N)` drawer & active filter chips
   ├─ Message Detail & Triage (`/admin/messages/{contact_message}`):
   │     ├─ Opening `show()` auto-marks `new` messages as `read` when user has `messages.edit`
   │     ├─ Renders extracted `message_body`, labeled `Submitted Fields` (`field_label` + `display_value` `'Yes'`/`'No'`), inline image previews & safe file URLs, `read_at`, and `ip_address`
   │     └─ Full bidirectional lifecycle: `markRead()` (`new -> read`), `markUnread()` (`-> new`), `archive()` (`-> archived`), `unarchive()` (`archived -> read`), transactional `bulk()` (`new`/`read`/`archive`/`unarchive`/`delete`, `'distinct'`, `'max:200'`), & upload cleanup after DB commit
   └─ RBAC Capability Gating (`canEdit`, `canDelete`, `canManageFields`, `canViewMessages`, `canViewOrders`, `canViewCustomers`):
         ├─ Gates `Form Fields` link (`/admin/contact-fields`) on `contact_fields.view`, `Find Orders` on `orders.view`, & `View Customer` on `customers.view`
         └─ Hides checkboxes, bulk toolbar, status mutation buttons, & delete controls cleanly (`Read-only view` mode) while enforcing server-side `AdminPermissions` checks

### 5n. Admin Navigation, Sidebar Menu & Global Quick Search Flow (`AdminLayout.jsx`)
```
Admin Left Menu Bar & Shell (AdminLayout)
   ├─ RBAC & Feature Visibility:
   │     ├─ Evaluates `hasPerm(item.perm)` & `featureEnabled(item.feature)` (`roles.*` Super Admin only)
   │     ├─ Exposes `SEO Completion` (`/admin/settings/seo-completion`, `seo_completion.view`) & self-service `Change Password` (`/admin/admins/password`, all authenticated admin/staff)
   │     └─ Isolates active URL regexes so `/admin/categories/ordering`, `/admin/settings/translation`, `/admin/settings/seo-completion`, & `/admin/admins/password` never double-highlight sibling links
   ├─ Sidebar Menu Filter & Collapsed Group Alerts:
   │     ├─ Live `Search menu…` filter (`menuQuery`) matches group labels, item labels, paths & keywords, auto-expanding matched groups (`Escape` clears)
   │     └─ Shows permission-gated collapsed parent header badges: `Orders` (`pending_orders`), `Customer CRM` (`pending_reviews`), & `Marketing & Comms` (`new_messages`) + `md+` topbar pills
   ├─ Multi-Screen Shell Controls:
   │     ├─ Desktop (`>=1024px`): persisted compact rail toggle (`w-60` <-> `w-16`, `admin-sidebar-collapsed`) with tooltip titles & expand-on-group-tap
   │     └─ Mobile/Tablet (`<1024px`): slide-over `w-60` drawer closing via `Escape`, close button, link tap, or backdrop
   └─ Global Quick Search (`/admin/quick-search`, `DashboardController::quickSearch()`):
         ├─ Gated on `orders.view | products.view | customers.view | coupons.view | messages.view` with `/` or `Ctrl/Cmd+K` focus, `AbortController`, & request-sequence race protection
         └─ Searches Orders, Products, Customers, Coupons (`coupons.view`), Contact Messages (`messages.view`), `?scope=` filter, & permitted client-side `Pages` shortcuts

### 5o. Storefront Template & Theme Settings Flow (`/admin/settings?tab=theme`)
- **Single Source of Truth (`app/Support/TemplateConfig.php`):**
  - Centralizes `TYPOGRAPHY_DEFAULTS`, font/size/weight/style/transform enums, `normalizeTemplate()`, `resolveActiveTemplate()`, `isPreviewingTemplate()`, `normalizeTypography()`, `isSafeFooterUrl()`, `sanitizeFooterConfig()`, and `coverageMatrix()`.
- **Routing, Preview & Caching:**
  - Sidebar entry **Template & Theme** under `Storefront & Design` links directly to `/admin/settings?tab=theme` without double-highlighting **Settings**.
  - Opening `Settings` honors `?tab=theme` / `?tab=template` (plus all settings tabs via `resolveSettingsTab`) and synchronizes browser query history cleanly.
  - Authenticated admins can preview either template safely via `/?preview_template=template-1` or `/?preview_template=template-2` (or **Preview in Storefront ↗**); `GuestPageCache` bypasses caching whenever `?preview_template=` is present, guests ignore the parameter, and `StorefrontLayout` shows a preview banner.
  - Legacy `/home-02` and `/home-03` permanently redirect (`301`) to `/`; `template_1_inner_page_banner` loads lazily only for non-admin Template 1 requests; Google Fonts (`Mulish`, `Outfit`) and `@font-face CozaPlayfair` load globally.
- **Security, RBAC & Validation:**
  - `SettingController::edit()` masks all 9 secrets (`mail_password`, `steadfast_*`, `pathao_*`, `redx_api_token`, `fog_bdcourier_api_key`) via `<key>_saved` booleans and blank-to-keep persistence; `Settings.jsx` enforces `canEdit`, `canEditFraudGuard`, `canExecuteMail`, `canViewFeatures`, `canViewBanners`, and `canViewSeoCompletion`.
  - Footer links in `template_2_footer_config` reject unsafe protocols (`javascript:`, `vbscript:`, `data:`, `//`) both on save (`TemplateConfig::sanitizeFooterConfig`) and on render (`safeFooterUrl` in `StorefrontLayout.jsx`).
  - `Setting::putMany()` wraps section writes in `DB::transaction()` with a single cache & `StorefrontPageCache::invalidate()` bump.
```

### 5p. Media Storage Lifecycle, Pre-Warming, Search & Storefront Performance Flow
```
Storefront Media, Storage Lifecycle & Search Workflow
   ├─ Source Media Ingestion & Mirroring:
   │     ├─ Merchant Uploads (`PublicUploader::normalizeOversizedUpload()`): compresses oversized (>200KB or >1920px) non-branding/non-GIF images to <=1920px quality-86 WebP when smaller
   │     └─ Supplier Imports (`SupplierImageMirrorService` + `WarmProductImageVariants`): downloads SSRF-validated remote supplier images (`DROPSHIPPING_MIRROR_IMAGES=true`), normalizes to compact <=1280px quality-86 SHA-256-deduplicated WebP masters under `public/uploads/suppliers/`, and persists `product_images.source_url` & `source_hash` idempotently
   ├─ Kind-Scoped Responsive Variants (`StorefrontImageService` + `PrewarmStorefrontImages`):
   │     ├─ Width ladders: `product` (`320, 640, 960`), `banner` (`640, 960, 1280`), `category` (`320, 640`), `logo` (`160, 320`); deterministic `REMOTE_VERSION = 0` eliminates weekly variant cache churn
   │     ├─ Direct `/uploads/optimized/*.webp` URLs (`attachProductImageUrls()`, `resolvedUrl()`, `logo_url()`) bypass PHP redirects whenever warmed; stateless `GET /media/{kind}/{id}/{width}` serves fallback generation outside the `web` middleware stack
   │     └─ Scheduled `storefront:prewarm-images --kind=all --limit=250` (`03:45` daily) + admin `POST /admin/system/optimized-images/prewarm` (`optimized_images.execute`) respect `minimum_free_bytes` disk guard
   ├─ Reference-Counted Cleanup & Backup Hygiene (`MediaLifecycleService`, `DatabaseBackupService`, `OptimizedImageController`):
   │     ├─ Single/bulk deletions and image replacements across Products, ProductImages, Banners, Categories, Media, & Settings decrement usage against all model references before removing local source files and optimized variants
   │     ├─ `media`/`full` backups exclude `uploads/optimized/` regenerable cache files and abort cleanly if free disk space falls below `minimum_free_bytes`
   │     └─ Storage Admin screens (`/admin/system-health`, `/admin/system/optimized-images`, `/admin/system/recovery-trash`, `/admin/dropshipping/storage-usage`, `/admin/dropshipping/media-cleanup`) expose non-double-counted disk breakdowns, free-disk warnings, `q`/`min_kb`/`min_age_days` filters, two orphan delete modes (`Move to Recovery Trash` vs RBAC-gated `Skip Recovery Trash` permanent delete requiring `recovery_trash.delete`), collapsed large-batch Recovery Trash previews, and RBAC-gated `Warm Missing Variants` / `Purge all now` (`recovery_trash.delete`) actions
   └─ Storefront Rendering, Precompression & Search (`GuestPageCache`, `vite.config.js`, `ShopController`, `StorefrontLayout`):
         ├─ File-backed `GuestPageCache` (`STOREFRONT_PAGE_CACHE_STORE=file`) emits `Server-Timing: page-cache;desc=...;dur=...`; Vite `precompressAssets()` generates `.br`/`.gz` alongside `public/build/` served via `public/.htaccess`
         ├─ Self-hosted `.woff2` fonts (`public/fonts/`), `InterTight.woff2` + Hero/Product `imagesrcset` `fetchpriority="high"` preloads, `BlurFillImage` single-`<img>` rendering, inactive-template prop pruning, and `React.lazy` splits reduce LCP & bundle cost
         └─ Header debounced autocomplete (`/search/suggestions`, cached 120s per page-cache version, up to 3 categories & 5 products, no secret/cost fields) + `/shop` `?q=`/`?search=` parity with tokenized `!`-escaped matching, MySQL `FULLTEXT`, & default `relevance` ranking
```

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

- **Backups (`/admin/system-health`):** Create/download/restore Database SQL, Media ZIP/TAR, or Full backups (`DatabaseBackupService` + `CreateStoreBackup` job + toggleable daily `02:00` schedule via `system_auto_backup_enabled`/`BACKUP_SCHEDULE_ENABLED` + `system_health.execute`); regenerable `public/uploads/optimized/` variants are excluded from media/full archives, interrupted `*.tar` staging files are auto-cleaned on shutdown/24h prune & surfaced in the Unregistered Backups recovery card (`backups.delete`), and low-disk headroom (`minimum_free_bytes` + optional cPanel `APP_DISK_QUOTA_BYTES` / DB `DB_DISK_QUOTA_BYTES` ceilings) is enforced across disk, `StorefrontImageService::hasSufficientDiskSpace()`, File Cache (`FileCacheService`, daily `03:20` `storefront:prune-file-cache`), DB table (`information_schema.TABLES`), log truncation (`truncateLogs`), and `.responsive-check` cleanup under granular `system_health.*` / `backups.*` RBAC.
- **Image Optimization & Recovery (`/admin/system/optimized-images`, `/admin/system/recovery-trash`, `/admin/dropshipping/media`):** Daily jobs pre-warm missing variants (`03:45`), move orphaned optimized variants to trash (`04:00`), and purge expired trash (`04:30`); `OptimizedImageCleanupService::protectedVariants()` protects `ProductImage`, `ProductVariant::image`, `Category`, `Banner`, `logo`, `favicon`, and `seo_share_image`; admins filter truncated hash files cleanly (`xl:` table + `<1280px` cards preventing `1024px` clipping), trigger `Warm Missing Variants` (`optimized_images.execute`, with quota-warning guard), inspect non-double-counted disk & DB table breakdowns (`/admin/dropshipping/storage`), scan/clean unreferenced supplier masters (`SupplierImageCleanupService`, `media_cleanup.execute`), restore batches, or `Purge all now` (`recovery_trash.delete`).
- **Git Deployment (`/admin/system/git-repository`):** Source-only deployments fast-forward source code, run selected migrations/DB health check, prune expired File Cache (`FileCacheService::pruneExpired()`) alongside `optimize:clear`, and log `ApplicationDeployment` **without creating pre-deploy/rollback archive backups**; admins with `git_repository.*` permissions inspect `.git` footprint & `deployment-recovery/*` branches (`gitStorage`), run headroom-guarded `git gc --prune=now` (`optimizeRepository`) or branch cleanup (`pruneRecoveryBranches`), see `Pull latest` gated to `Update Available`, search mobile/tablet-friendly deployment history cards, or rollback source code without touching DB backups.

---

## 9. Known Workflow & Control Gaps (Tracked in `07_Gap_Analysis.md`)

1. **Storefront Caching vs CSP (`SEC-02` — Resolved):** `GuestPageCache` now dehydrates and hydrates both `CSRF_PLACEHOLDER` and `CSP_NONCE_PLACEHOLDER` on cache `HIT`.
2. **Order Entry-Point Parity & Variant Stock (`BIZ-01`, `BIZ-02` — Resolved):** `QuickOrderController` and `LandingPageController` now validate/normalize phones via `BdPhoneValidator` and invoke `MetaConversionsApiService::sendPurchase()`; `LandingPageController::order()` requires active landing pages and published products; `Product::canOrderQuantityForVariant()` and `InventoryStockService` enforce, decrement, and restore `product_variants.stock` via `order_items.reserved_variant_quantities` when variant stock is configured.
3. **Abandoned Checkout Pricing (`BIZ-03` — Resolved):** `Admin\AbandonedCheckoutController::createOrder()` now always resolves authoritative catalog prices via `Product::unitPriceForVariant()`.
4. **Customer Order Access (`SEC-01` — Resolved):** `AccountController` now scopes customer order history and order details strictly to `user_id`.
5. **Courier Dispatch Note (`BIZ-05` — Resolved):** `CourierController::sendToCourier()` now forwards `$order->delivery_note`.
6. **Contact Attachment Config Mismatch (`BIZ-04` — Resolved):** `ContactFormField` and `ContactFormFieldController` now restrict file upload `accept` specs to safe image types supported by `PublicUploader`, `ContactController` enforces `'mimes:...'` against `$field->allowedExtensions()`, and `Contact.jsx` renders all dynamic field types (`select`, `checkbox`, `file`, `textarea`, `text`, `email`, `tel`).
7. **Pre-Dispatch Customer Cancellation (`BIZ-06` — Resolved):** `/account/orders/{order}` exposes an inline accessible cancellation dialog (`POST /account/orders/{order}/cancel`) that permits owners to cancel `pending` orders before courier dispatch inside a `DB::transaction` + `lockForUpdate()`, restoring reserved stock and releasing coupon usage cleanly.
8. **Template 2 Storefront Modernization, Search Filter Parity & Admin Preview/RBAC (`T2-VIS`, `T2-HOME`, `T2-NAV`, `T2-SRCH`, `T2-CARD`, `T2-PAGE`, `T2-ADM` — Resolved):** Scoped `storefront-typography.css` to CTA selectors, updated `TemplateConfig::TYPOGRAPHY_DEFAULTS['template-2']` (`Outfit`/`Mulish`) & `coverageMatrix()`, refreshed `app.css` palette tokens (`#f2541c` / `#0f172a` / `#e2e8f0` / `#f8fafc`), fixed Flash Sale/Product/Cart/Checkout/Account/Wishlist/Track/BlogDetail layout & accessibility gaps, added `?free_shipping=1`/`?per_page=`/chips/drawer UX in `ShopController` + `Shop.jsx`, wired `canViewFlashSale` & `homepage_category_sections_limit` in `SettingController` + `Settings.jsx`, and upgraded `LiveTemplatePreview` for Template 2.
9. **Live Site `https://taqilife.com` & E2E Flow Remediation (`LIVE-CRIT-01..04`, `LIVE-HIGH-01..09`, `LIVE-MED-01..04` — Resolved):** Fixed `Track.jsx` missing `Link` import crash; passed signed `invoiceUrl`, masked sender/txn fields, pickup zone label & clear `cod_delivery_upfront` wording on `OrderConfirmation`; fixed `imageUrl()` `/media/` preservation & rectangular `[role="listbox"]` search suggestions; marked unreserved campaign orders `sourcing_required = true` (`InventoryStockService`) & added `StorefrontPageCache::invalidate()` + CLI PHP resolution to `ApplicationUpdateService` & `SystemHealthController::clearCache()`; fixed `768px` tablet search wrap, `375px` sticky filter bar / 2-col card stacking / hero arrows / consent pill bottom-left offset (`z-index: 40`) / empty topbar / stray `0` wishlist counter / WCAG AA contrast tokens (`#c83e0b`); added variant-level stock checks & Template-1 PDP parity (`Product.jsx`), global `flash.error`/`errors.cart` notices, `POST /quick-order/coupon` preview & tax parity (`CodOrderModal`/`Checkout`), pending-approval login fix (`RegisterController`), `+880` phone normalization & intended OTP redirect, `POST /newsletter/subscribe`, live landing timer & `free_shipping_min_amount`/`pickup` sync, and Meta Pixel `form-action` CSP allowance.
10. **Bottom Category Completeness, Menu Ordering Parity, Multi-Viewport Nav & Search Upgrades (`CAT-01..09` — Resolved):** Defaulted `homepage_category_sections_limit` to `'0'` (All active ordered categories up to `50`) so bottom homepage product shelves display every ordered category beyond #6 (`HomeController`, `SettingController`, `HandleInertiaRequests`, `Settings.jsx`); added ordered active Footer Categories + `⚡ Offer Zone` to Template 1 & Template 2 (`template_2_footer_config.show_categories` / `categories_title` / `include_offer_zone`, `TemplateConfig`); fixed Desktop `1440px` Featured Categories width & Mobile `<768px` arrows (`Home.jsx`, `storefront-base.css`); synced `menu_order`/`position` in `Category::creating` & `DatabaseSeeder`; fixed Laptop `1024px` `.storefront-category-list` dropdown clipping via wrapped compact pills (`overflow: visible`); added `⚡ Offer Zone` & `pb-6` clearance to Tablet/Mobile drawer; resolved `?category=` / `categories[]` & scoped collection counts on `/shop`, `parent_name` + `menu_order` sorting + active category context on `/search/suggestions`, `WebSite` `SearchAction` JSON-LD (`StorefrontSeoService`), and RBAC-gated cross-links (`canViewOrdering`, `canViewSettings`).
11. **Product Detail Image Health, Admin Broken-Image Shortlisting & Live Wishlist Sync (`IMG-01..10` — Resolved):** Added `health_status`/`health_checked_at`/`health_error` tracking (`ProductImageHealthService`, `StorefrontImageService`, `StorefrontImageController`) so confirmed dead/HTML/missing-disk images abort `404` instead of redirecting into `ERR_BLOCKED_BY_ORB` while preserving SSRF & animated GIF `302` redirects; added `storefront:audit-images` CLI & `/admin/products/audit-images` + `/admin/products` `health`/`image_status` shortlisting, bulk `audit_images`/`mirror_images`, `Media/Index` `broken`/`external` filters, and `MediaCleanup` links; fixed PDP Template-1 `displayedImageUrl`, premature 2s fallback timer, SVG gallery placeholder leak, key-tracked thumbnail switching, and Laptop `1024px` chat button overlap (`Product.jsx`, `Form.jsx`, `StorefrontLayout.jsx`, `storefront-base.css`); added DB-backed `/wishlist` + `/api/wishlist/resolve` (`WishlistController`, `wishlist_items`, `@/lib/wishlist`) synced across header/drawer badge, PDP `Shortlist`, `ProductCard`, and `Account`; upgraded `/search/suggestions` global fallback with `in_category`, `/shop` `#ID`/`/product/{slug}` search + removable attribute chips.
12. **PDP Interactive Hover Zoom, Accessible Lightbox, Theme Zoom Capabilities & Search Upgrades (`ZOOM-01..05`, `CAP-01..02`, `SRCH-01..06` — Resolved):** Added `ProductGalleryStage` & `ProductZoomLightbox` across Template 1 and Template 2 (`Product.jsx`, `storefront-base.css`) supporting fine-pointer cursor-origin hover magnification (`1.5x–4x`) with lazy `/media/product/{id}/1280` loading, `prefers-reduced-motion`/touch isolation, accessible thumbnail labels (`aria-label`/`aria-current`), Escape/Arrow/swipe fullscreen zoom viewer (`1x`/`2x` pan), variant image ID sync across both templates, Laptop `1024px` gallery `aspect-square` + chat clearance (`StorefrontLayout.jsx`), clickable SKU/Brand links, and size-table line breaks; added `product_page_hover_zoom_enabled`, `product_page_lightbox_enabled`, and `product_page_zoom_scale` to `SettingController` `'theme'` section + `HandleInertiaRequests` + `Settings.jsx` (`canViewProductCta` cross-link + stale CTA state cleanup); upgraded `ShopController` symmetric compound synonym tokenization (`tokenizeSearchTerm`), `NULLIF(sale_price, 0)` sort/stats fix, `description`/`specifications`/parent-category matching, stock-sorted `#SKU` suggestions, `Shop.jsx` `discount_min`/`flash=1`/`min_price`/`max_price` persistence + singular count, and `ProductOfferService::resolveSelection()` graceful named (`?Size=`) PDP deep links while keeping invalid explicit `?variant=` tokens returning 404.
13. **Admin Media Manager Product, Source & Usage Attribution (`MED-01..07` — Resolved):** Upgraded `MediaController::index()` & `Admin/Media/Index.jsx` to batch-hydrate cross-module references (`ProductImage` shared products, `ProductVariant` swatches, `Banner` slides, `Category` images, branding `Setting` slots) and source origin (`mirrored_supplier`, `remote_supplier_url`, `remote_external`, `product_override`, `product_upload`, `library_upload`), added sticky Desktop/Laptop Inspector Pane + Tablet/Mobile detail modal, always-visible card product/SKU/source captions, `!`-escaped multi-token search across SKU/`#id`/path/`source_url`/supplier/banner/variants, descendant-aware categories, `source`/`usage` filters + clickable KPIs, non-blocking multi-select with banner deduplication on submit, `POST /admin/media/bulk-delete` (`media.delete` in `AdminPermissions`), inline alerts replacing native `alert()`, and fail-closed `canAdd`/`canDelete`/`canExecute`/`canView*` gating.
14. **Time-Budgeted Product Image Audit & Fatal Error Resilience (`AUD-01..08` — Resolved):** Eliminated cPanel `30s` PHP timeout / GD `memory_limit` OOM `500` errors on `POST /admin/products/audit-images` & `POST /admin/products/bulk` (`audit_images`/`mirror_images`): `ProductController::auditImages()` now supports cursor (`after_id`), prioritized `pending`/broken scope, configurable `limit` (`15` remote / `120` local), `12s` wall-clock budget, `4s/10s` per-image remote timeouts, `prewarmAllWidths: false`, `gc_collect_cycles()`, and JSON/Redirect responses; `ProductImageHealthService` wraps row evaluation inside row-level `try/catch`, sanitizes UTF-8 `health_error` strings, and adds `storage_path('app/public/...')` fallback parity; `StorefrontImageService::encodeResizedWebp()` enforces GD `memory_limit` headroom checks before `imagecreatefromstring()`; `Products/Index.jsx` adds mode selection (`pending_repair`/`local_only`/`full_rescan`), progressive incremental batch loop with Stop/Shortlist/inline error banner, `canViewMedia` (`media.view`) drill-down link, and `lg:` tablet collapsible filter parity; `routes/console.php` schedules daily `storefront:audit-images --chunk=100` (`03:30`).
15. **Product Edit Broken-Image Replacement & Safe Upload Pipeline (`UPL-01..07` — Resolved):** Eliminated cPanel PCRE JIT stack crashes & GD/payload `500` failures when uploading replacement images on `/admin/products/{id}/edit`: `PublicUploader::decodeBase64Payload()` replaces `preg_match(.+)` over `15 MB` strings with O(1) `str_starts_with`/`strpos`/`substr` slicing, strips whitespace, frees buffers per image, and verifies real image signatures (`assertValidImageBinary()`); `Products/Form.jsx` & `utils.js` add client-side `<canvas>` resizing (`optimizeImageUpload()` <=`1920px` WebP/JPEG), per-file `10 MB` & `7.5 MB` batch guards, inline `role="alert"` error banners, `Broken`/`Primary` status tiles, touch-visible `Set primary` & `Remove` controls, and automatic Primary promotion + broken-image cleanup toggles (`make_uploaded_primary`, `replace_broken_images`); `ProductController` keeps `syncVariants()`/`storeImages()` inside `DB::transaction()` with `DB::afterCommit()` file releases, marks freshly saved uploads `'ok'` (`health_checked_at`), exposes `health_status`/`health_error` in `edit()`, and adds `PATCH /admin/products/{product:id}/images/{image}/primary` (`setPrimaryImage`, `products.edit`).
16. **Catalog SEO Completion Routing, Capabilities & Multi-Viewport Remediation (`SEO-01..06` — Resolved):** Fixed the broken `Products/Index.jsx` **SEO audit** button (`href="/admin/seo-completion"` → `/admin/settings/seo-completion`) and added RBAC-gated `GET /admin/seo-completion` → `SeoCompletionController::redirectAlias()` (`seo_completion.view`) so legacy/bookmarked URLs redirect cleanly; added explicit `canExecute` (`seo_completion.execute`), `canViewSettings`, `canViewProducts`, `canEditProducts`, `canEditCategories`, and `canViewTranslationSettings` gating in `SeoCompletionController::index()` & `SeoCompletion.jsx`; added `StorefrontPageCache::invalidate()`, `chunkById(500)` in `englishNames()`, and `gc_collect_cycles()` in `SeoCompletionService`; replaced invalid nested interactive `<label>` elements with `htmlFor`/`id`, added catalog cross-navigation & completion bars, and upgraded multi-viewport preview layout (`md:grid-cols-3`, `w-full sm:w-auto`).
17. **Incomplete Image Audit Resume, Mixed-Batch Throughput & Flagged Resolution (`CONT-01..06` — Resolved):** Eliminated the 200-step cap cutoff (`step < 2000`) & misleading green `"IMAGE AUDIT COMPLETE"` banner when `remaining > 0`; separated `ProductController::auditImages()` scopes into `unchecked` (default — skips `ok` and already-flagged dead URLs), `issues` (`broken()` retry), `pending`, and `all`; raised local/mixed row windows (`limit = 80` repair / `150` local) with a `10`-remote-IO budget & transient host failure fast-fail cache (`failedHosts`); added cumulative cursor resumption (`next_after_id`), single transient `502`/`503`/`504` batch retry, amber **`Image audit paused — N remaining`** + **`Continue audit (N left)`** / **`Shortlist image issues`** / `canViewMedia` **`Media manager`** controls, and CLI/bulk remediation guidance across Desktop, Laptop, Tablet, and Mobile.
18. **Order Create / POS `"In stock only"` Filter Separation, Search Completeness & Multi-Viewport Fix (`POS-ST-01..07` — Resolved):** Separated strictly physical ready stock (`stock_quantity > 0 OR sourced_stock_quantity > 0`) from 0-stock `allow_backorder` sourcing items on `GET /admin/orders/product-search` (`in_stock=1` & `stock_filter=all|in_stock|orderable|sourcing|out_of_stock`) and `Orders/Create.jsx`; added stock-first ordering, `with_meta=1` / `X-Total-Count` & `X-Has-More` headers with dropdown **`Showing X of Y · Load more`** pagination, `AbortController` + retry error UI, `image_url` + `primaryImage()` fallback, `orders.view` capability gating (`Back to orders` / `View Order` / `after_action` redirect safety), `AddOrderProducts.jsx` `In stock only` toggle parity, orphan `•` bullet cleanup, mobile `line-clamp-2`, and `z-40` dropdown stacking above the `z-30` mobile bottom checkout bar.
19. **Product Edit `"Source & Supplier"` Code Attribution, Inline ID/Code Editing & Capabilities (`PED-SUP-01..05` — Resolved):** Extended `ProductController::assignmentContext()` (`supplier_code`, `external_product_id`, `external_product_code`, `has_link`, `sync_status`), `SaveProductRequest`, and `syncSupplierProductReference()` inside `store()`/`update()` (`DB::transaction()` + `lockForUpdate()`, collision check against `(supplier_id, supplier_product_id)`, `SupplierAudit` `supplier_product_reference_updated` logging, and non-locking manual reference link attachment); added editable `Supplier code` + `External product ID` inputs, responsive `grid-cols-1 sm:grid-cols-2` summary grid (`font-mono break-all`), and permission-gated (`canViewImportedProducts` / `canViewSupplierProducts`) Dropshipping relink/catalog drill-down links in `Admin/Products/Form.jsx`.
20. **Product Edit Upload Explicit Diagnostics, Standalone JSON Upload & Crash Isolation (`UPL-ERR-01..06` — Resolved):** Eliminated silent `500 | Server Error` Inertia modal overlays when uploading product images on `/admin/products/{id}/edit`: added `POST /admin/products/{product:id}/images` (`ProductController::uploadImages`, `products.edit` in `AdminPermissions`), `productSaveFailure()` structured exception-to-`ValidationException` diagnostics (`#XXXXXX` log ref + writable/memory/disk/GD/DB guidance) wrapping `store()`, `update()`, and `uploadImages()`, defensive `try/catch` isolation around `MediaLifecycleService::release()` (including `..` / `\` path normalization), `ProductImage::created` `WarmProductImageVariants::dispatch()->afterCommit()`, and `SitemapService::invalidate()`; upgraded `Form.jsx` with `router.on('invalid' | 'exception')` HTTP-aware inline `role="alert"` banners (`413`/`419`/`403`/`502–504`/`500`), dedicated `Upload selected (N)` instant JSON upload button, sticky `<1024px` save bar error summary, responsive gallery grid (`grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5`), and tighter `optimizeImageUpload()` `<canvas>` compression (`1600px`, `500 KB` budget with `1280px` fallback pass).
21. **Global Color & Size Variants Configuration, Non-Destructive Variant Sync & Template-1 Swatches (`VAR-CFG-01..07` — Resolved):** Added centralized **Color & Size Variants Configuration** (`GET/PUT /admin/variant-configuration`, `VariantConfigurationService` backed by `variant_color_presets`, `variant_size_presets`, and `variant_custom_templates` settings, `VariantConfigurationController`, `variant_configuration.view`/`edit` RBAC in `AdminPermissions`, and **STORE & PRODUCTS → Color & Size Variants** sidebar item); cross-linked `/admin/variant-configuration` across `Products/Index.jsx`, `Products/Form.jsx` (`#variants` anchor + `Manage Color/Size Presets`), `SkuConfiguration.jsx`, `Settings.jsx`, and `Dropshipping/VariationMapping.jsx`; upgraded `ProductController::syncVariants()` + `SaveProductRequest` to update existing `ProductVariant` rows in place (preserving `product_variants.id` & `dropship_variant_links`) and preserve legacy `Weight` groups (`variantGroups()`); added `Products/Form.jsx` dynamic presets (`+ Add All`, `✓` already-added state, saved Custom Group template insertion), Variable→Simple confirmation guard, `VariantOptionRow` inline validation errors & `10 MB` guard + accessibility labels, and Storefront Template-1 PDP (`Product.jsx`) color swatch buttons + stock/price-delta labels across all viewports.
22. **Application Brand Name Consistency (`CartVantage`), Dynamic Manifest & Admin Brand Sync (`BRD-01..07` — Resolved):** Eliminated split brand identities where `.env` `APP_NAME=CartVantage`, header `site_name`, and browser tab `default_meta_title`/search/promo/mail/manifest displayed conflicting names (`SHARTHAK` / `TAQI LIFE` / `Shopzy`): added `BrandConsistencyService`, `php artisan brand:sync`, `POST /admin/settings/brand/sync` (`settings.edit` in `AdminPermissions`), opt-in `sync_brand_fields` on Brand saves, and the **Application & Brand Alignment** card in `Settings.jsx` (`settings.view`/`edit` gated); converted `/manifest.webmanifest` to a dynamic JSON route in `routes/web.php` (removing static `public/manifest.webmanifest` so Apache/dev serves live `site_name()` & active PNG icons); made `SecurityTxtController`, `CategorySeoService`, `SeoCompletionService`, `Admin/Auth/Login.jsx`, `utils.js`, `wishlist.js` (dual-read `sharthak_wishlist`), `tracking.js`, `brand.blade.php`, `floating-chat.blade.php`, `consent.js`, `logo.svg`, `DatabaseSeeder`, and `LandingPageSeeder` derive cleanly from `CartVantage` / `site_name()`; updated `app.jsx` SPA meta sync (`seo-default-title`), `StorefrontLayout.jsx` non-hidden responsive mobile header title, and `Settings.jsx` `grid-cols-1 sm:grid-cols-2` mobile forms.
23. **cPanel Storage Quota Governance, Unpruned File Cache, Ghost `.tar` Backups & Multi-Viewport System Controls (`QUOTA-01..06`, `CAP-QUOTA-01..03` — Resolved):** Built `StorageDiagnosticsService`, `FileCacheService`, `storefront:prune-file-cache` (scheduled daily `03:20`), and `SupplierImageCleanupService`; updated `SystemHealthController` & `SystemHealth.jsx` with configurable `APP_DISK_QUOTA_BYTES`/`DB_DISK_QUOTA_BYTES` & DB `system_*_quota_mb` account-quota checks, full `.git`/`vendor`/log/stray breakdowns, MySQL `information_schema` top-table usage, File Cache prune/clear controls, Unregistered/Interrupted `.tar` backup scanner & purge endpoints (`DatabaseBackupService` shutdown cleanup + stale staging `.tar` pruning), log truncation (`logs/truncate`), `.responsive-check` cleanup, and `Backup history` search/mobile cards; upgraded `DropshippingController` (`storageUsage`/`mediaCleanup`/`cleanupOrphanedSupplierMedia` gated by `media_cleanup.execute`), `Dropshipping/Subpage.jsx` (`<AdminLayout title={title}>`, wrapped tabs), `ApplicationUpdateController` & `GitRepository.jsx` (`.git` footprint, low-disk alert, `<1024px` cards, searchable history), `OptimizedImages/Index.jsx` (truncated hash table columns preventing `1440px`/`1024px`/`768px` clipping), `window.showConfirm` replacement, and strict fail-closed `capabilities` UI gating across `SystemHealth`, `GitRepository`, and `MediaCleanup`.
24. **Application Git Deploy Without Backup, Favicon Variant Protection & Post-Deploy Live QA (`DEP-NB-01..04`, `QUOTA-BUG-01..04` — Resolved):** Formalized source-only Git deployments (no pre-deploy/rollback archive backups) with explicit `"Source-only deploy"` badge in `GitRepository.jsx`, toggleable `BACKUP_SCHEDULE_ENABLED` / `system_auto_backup_enabled` automatic `02:00` backup switch in `bootstrap/app.php` + `SystemHealthController::toggleBackupSchedule()` (`system_health.execute`), automatic `FileCacheService::pruneExpired()` during `ApplicationUpdateService::deploy()`, `rollback()`, & `SystemHealthController::clearCache()`, disabled `Pull latest` when `Up to date`, and headroom-checked `optimizeRepository` (`git gc --prune=now`) + `pruneRecoveryBranches` (`git_repository.execute`); fixed `OptimizedImageCleanupService::protectedVariants()` to protect `setting('favicon')`, `setting('seo_share_image')`, and `ProductVariant::image` alongside `logo`; extended `StorefrontImageService::hasSufficientDiskSpace()` to enforce account disk quota limits; resolved `1024px` table clipping (`OptimizedImages/Index.jsx` `xl:` cards/table), `768px`/`1024px` banner overflow (`MediaCleanup.jsx`), and literal backtick formatting (`SystemHealth.jsx`).
25. **Admin Reviews Security, Multi-Viewport Filter UX, Cross-Links & Storefront Parity (`REV-SEC-01`, `REV-DATA-01`, `REV-UX-01..06`, `REV-CAP-01`, `REV-DOC-01` — Resolved):** Replaced raw `ProductReview::with('user')` public PDP pagination in `ProductController::show()` with strict zero-PII DTO projection (stripping `author_email` and `User` fields), surfaced `Verified purchase` badges & `"1 Star"` grammar across Template 1 & 2, fixed Template-1 `!canReview` message (`"You have already submitted a review for this product."`), wrapped `Admin\ReviewController::destroy()` in `DB::transaction()` & synced canonical `routes/web.php` route middleware (`reviews.view`/`execute`/`delete`), upgraded `Reviews/Index.jsx` to 12-col (`xl:grid-cols-12`) non-clipping filters at `1024px`/`1440px` + `sm:col-span-2` tablet CTA, hid empty-state bulk checkbox, removed unconditional duplicate short-review `<details>`, stripped blank query params, added `id`/`name` accessibility + `<h2>` header + single-row `loading` guards, wired `Filter this product`/`View on store` (`url_key`) & `Products/Form.jsx` `Customer reviews` (`reviews.view`) links, and added `scrollIntoView` active sidebar focus in `AdminLayout.jsx`.
26. **Product YouTube Playback, Facebook Video/Reel, Uploaded Video Pipeline & PDP Discovery/Autoplay (`VID-01..08`, `VID-UX-01..04`, `VID-CAP-01`, `VID-FB-01..05` — Resolved):** Added `products.youtube_video_url`, `products.facebook_video_url`, and `products.video_path`, strict `ProductVideo` YouTube + Facebook (`www.facebook.com/plugins/video.php` + Reel `9:16` detection) normalizers & shared `resources/js/lib/productVideo.js`, MP4/WebM `PublicUploader::storeVideo()` binary validation (`maxVideoUploadMb()`, disk headroom guard, `MediaLifecycleService` reference-counted cleanup), `POST`/`DELETE /admin/products/{product:id}/video` (`products.edit`/`products.delete` in `AdminPermissions`), `SecurityHeaders` (`media-src 'self' blob:` + `youtube-nocookie.com` + `www.facebook.com`) & `.htaccess` video Expires rules, `StorefrontSeoService` `VideoObject` schema, Admin `Products/Form.jsx` YouTube/Facebook preview + standalone uploader + `canViewSettings` link + `Products/Index.jsx` `Video` badge, and PDP Template 1 & 2 gallery video slides (`VIDEO`, `YouTube`, `#1877F2` `FB Video`/`FB Reel`) prioritized into **Slot #2+** (`after_primary`) with a non-colliding top-right **`Watch Video`** pill CTA, **1-click autoplay** on thumbnail/badge click (`playsinline=1` / `<video autoPlay playsInline>` / `plugins/video.php?autoplay=true`), hover-zoom/lightbox suppression, `1024px` rail height alignment, and Theme settings (`product_page_video_position`, `product_page_video_autoplay`, `product_page_video_badge_enabled`).
27. **Category & Shop Sub-Page Automatic Scroll `LOAD MORE` & Mobile Filters Drawer Fix (`AUTOLOAD-01..04`, `SHOP-MOB-01` — Resolved):** Equipped `Shop.jsx` (shared across `/category/*` & `/shop` on Templates 1 & 2) with `IntersectionObserver` scroll-proximity auto-expansion (`rootMargin: '320px 0px'`, Inertia partial `only: ['products']` with `preserveUrl: true`) while preserving manual `LOAD MORE` links on Home (`/`) shelves so stacked categories & Footer stay reachable; added synchronous `isLoadingMoreRef` mutex, `didSucceed`/`onError`/`onCancel` circuit-breaker pausing loops on transient failures (`RETRY LOAD MORE`), `Showing X of Y products` / `All X products loaded` `aria-live` status, `navigator.connection?.saveData` guard, `shop_page_auto_load_enabled` Admin Theme toggle (`SettingController`, `HandleInertiaRequests`, `Settings.jsx` under `settings.edit`), and flush `bottom-0` mobile Filters drawer footer padding eliminating the `375×812` peek-through gap.
28. **Broken Link 404 Recovery, Security/SEO Header Preservation & Smart Home Redirect (`ERR-404-01..06` — Resolved):** Added `StorefrontNotFoundService`, `StorefrontErrorController` (`Route::fallback`), `bootstrap/app.php` `NotFoundHttpException` handler, shared `SecurityHeaders::prepareNonce`/`applyHeaders`, Inertia `Storefront/NotFound.jsx` + Blade `errors/404.blade.php` fallback, and Admin Theme settings (`not_found_auto_redirect_enabled`, `not_found_redirect_seconds`); preserves true HTTP `404`, `X-Robots-Tag: noindex, nofollow`, `Vary: X-Inertia`, `Cache-Control: no-store, private`, and full CSP/HSTS headers while eliminating bare `404 | Not Found` views and Inertia SPA `inertia-error-dialog` overlays, recommending up to `4` orderable products & categories from cleaned broken slugs (`kids-cotton-t-shirt-5-000862` -> `kids cotton t shirt`), and providing a WCAG-pausable countdown redirecting to `/` (default `6s`, range `0–30s`).
29. **Unified Non-404 HTTP Error Recovery (`401`/`403`/`405`/`419`/`429`/`500`/`503`), Portal Isolation & Admin Control Center (`ERR-ALL-01..06` — Resolved):** Added `ErrorRedirectConfigService`, `HttpErrorRecoveryService`, `ErrorRedirectController` (`/admin/settings/error-redirects`), `error_redirects.view`/`edit` RBAC module in `AdminPermissions` & `AdminLayout` sidebar, `$exceptions->respond(...)` exception pipeline in `bootstrap/app.php`, unified `Errors/HttpError.jsx`, and shared zero-DB CSP-nonced `resources/views/errors/{layout,401,403,404,405,419,429,500,503}.blade.php`; preserves real HTTP codes, `noindex`, CSP/HSTS headers (including unauthenticated `302` redirects), and non-modal Inertia SPA error rendering while isolating `/admin/*` errors inside the Admin portal, honoring `Retry-After` on `429`, restricting `503` maintenance away from `/` redirect loops, and syncing bi-directionally with Theme `404` settings.
30. **3-Action Storefront Product Card, Quick Variant Picker, Zero-Reload Optimistic Cart Sync & Modal Portal Fix (`CARD-3ACT-01..FAST-04` — Resolved):** Upgraded `ProductCard.jsx` across all Storefront views & both templates (`template-1` and `template-2`) to render configurable `Add to Cart`, `Order Now` (`quick_cod` `CodOrderModal` or `checkout` `/cart/buy-now`), and `Details` (`/product/{url_key}`, active even when Out of Stock) buttons responsive across `375px`–`1440px`; portaled `QuickVariantModal.jsx` and `CodOrderModal.jsx` to `document.body` (`createPortal`) so card `:hover { transform: translateY(-3px) }`, `overflow: hidden`, and `> div:last-child` never trap or blink dialogs, while fixing narrow mobile modal header wrapping; eliminated hover-prefetch SSR floods on `ProductCard` links, skipped unused Blade `'drawer'` partial renders on JSON `CartController` mutations unless `?include_drawer=1`, narrowed `CartService::items()` columns (`id`..`updated_at` excluding heavy HTML descriptions), and added `optimisticAddCartItem()` (`10s` `AbortController` timeout + immediate modal close + instant corner `CartIcon`/mobile badge & `CartDrawer` update with automatic server reconciliation and fail-closed `422`/`419`/timeout rollback).
