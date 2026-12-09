# 01_PRD.md — Product Requirements Document

## 1. Product Vision & Overview
**CartVantage** (storefront defaults: **SHARTHAK** / **TAQI LIFE**) is a full-stack Bangladesh-first e-commerce marketplace and operations platform. It unifies a high-conversion customer storefront (with dual selectable templates, quick COD checkout, and standalone campaign landing pages) with an operational back-office covering catalog, multi-supplier & dropshipping sync, warehouse & sourcing inventory, order verification, local courier dispatch, fraud prevention, customer CRM, SEO automation, and in-app Git deployment.

---

## 2. Target Personas

| Persona | Primary Goals | Key Surfaces |
| :--- | :--- | :--- |
| **Guest / Registered Shopper** | Discover products fast, verify availability/variants, order via Cart Checkout, Quick COD Modal, or Campaign Landing Page, and track deliveries. | Storefront (`/`), Shop (`/shop`, `/category/{slug}`), PDP (`/product/{url_key}`), Cart/Checkout, `/lp/{slug}`, `/track`, `/account` |
| **Store Operations / Fulfillment Staff** | Process pending orders, verify mobile banking payments (bKash/Nagad/Rocket), receive backordered/sourced stock, dispatch via Steadfast/Pathao/RedX, and print PDF invoices. | `/admin/orders`, `/admin/abandoned-checkouts`, `/admin/inventory` |
| **Catalog & Merchandising Manager** | Manage local & supplier products, categories, navbar menu ordering, flash sales, banners, landing pages, coupons, reviews, and SEO metadata. | `/admin/products`, `/admin/categories`, `/admin/banners`, `/admin/flash-sale`, `/admin/landing-pages`, `/admin/settings/seo-completion` |
| **Sourcing & Dropshipping Manager** | Connect supplier REST APIs (e.g., Mohasagor), configure formula-based pricing rules, map categories & variants, mirror supplier catalogs, import & review draft products. | `/admin/suppliers`, `/admin/dropshipping/*`, `/admin/sku-configuration` |
| **Fraud & Risk Analyst** | Monitor BD Courier delivery success ratios, block abusive IPs/devices/phones, and enforce order cooldowns/caps. | `/admin/fake-order-guard/*`, `/admin/blocked-*` |
| **Super Admin / System Owner** | Manage staff users and granular RBAC roles, configure store/payment/tracking/translation settings, create/restore backups, and deploy fast-forward GitHub updates. | `/admin/roles`, `/admin/admins`, `/admin/settings`, `/admin/system-health`, `/admin/system/git-repository` |

---

## 3. Core Functional Modules & Requirements

### 3.1 Storefront & Conversion
- **Dual Storefront Templates:** Configurable `template-1` (Coza-inspired) and `template-2` (default marketplace layout) sharing unified routes and data props, plus catalog availability controls (`shop_show_availability_counts`, `shop_hide_out_of_stock`).
- **Discovery, Availability Filtering & Merchandising:** Multi-level category navigation (`show_in_menu`, `menu_order`), distinct 3-state storefront availability filtering (`In Stock`, `Available to order` for zero-stock `allow_backorder`, and `Out of Stock` via `availability[]`) separated from `Deals & Delivery` (`On Sale`, `Free Shipping` including threshold-qualified items), multi-brand filtering (`brands[]`), dynamic facet counts, category-scoped search, hero & promo banners (with 9-point text/image positioning and orientation-aware blur fill), Flash Sale countdown & product carousel/grid, Featured/New Arrival/Best Seller tabs, and infinite/load-more pagination (`/home/*/load-more`).
- **Product Detail Page (PDP):** Multi-image gallery with responsive `/media/product/{id}/{width}` optimization (`160|320|640|960|1280`), variant selectors (`Size`, `Color` with `color_code` & `image_path`) with server-calculated `price_delta`, availability badge (`In Stock`, `Available to order` for `allow_backorder`, `Out of Stock`), specifications list, verified-purchase customer reviews, and configurable CTAs (`Add to Cart`, `Order Now`, `Quick COD Modal`, `WhatsApp Order`, `Call For Order`).
- **Shopping Cart & Wishlist:** Session-backed cart (`CartService`) storing only `{product_id, qty, variant}` with slide-over `CartDrawer` and `/cart` page; localStorage-backed wishlist (`sharthak_wishlist`) at `/wishlist`.
- **Checkout & Quick Orders:**
  - Full Checkout (`/checkout`) supporting Inside Dhaka / Outside Dhaka shipping zones, product-level `is_free_shipping`, coupon validation (`percentage` | `fixed` with `min_order_amount`, `max_discount`, `max_uses`, date window), and payment methods (`cod`, `bkash`, `nagad`, `rocket` with sender number + transaction ID).
  - Quick COD Modal (`/quick-order`) directly from Product Cards or PDP.
  - Standalone Campaign Landing Pages (`/lp/{slug}`, `/campaign/{slug}`) supporting `chilora`, `nuraya`, `campaign`, and `product` Blade templates with package pricing, honeypot anti-bot fields, and direct COD order submission.
- **Customer Account & Order Tracking:** Registration/login with optional Email OTP verification (`/verify`) and admin approval flag; `/account` profile, password update, and order history; public `/track` by order number + phone; customer invoice view (`/order/{order}/invoice?token=...`).
- **Content & Lead Capture:** Dynamic Contact Form (`/contact`) backed by admin-configurable `contact_form_fields`, Shopping Guides (`/blog`, `/blog/{slug}`), legal pages (`/about`, `/terms`, `/privacy`, `/refund-policy`, `/shipping`, `/page/{slug}`), floating chat widget (WhatsApp/Call/Messenger), and visitor popup modal.

### 3.2 Order, Fulfillment & Courier Operations
- **Order Lifecycle:** `pending` -> `confirmed` -> `processing` -> `shipped` -> `delivered` (or `cancelled`).
- **Payment Verification:** Mobile banking orders (`bkash`, `nagad`, `rocket`) start with `payment_status = pending` and appear in the `pending_verification` queue until verified or rejected by staff (`orders.execute`).
- **Backorder / Source-on-Order Allocation:** Orders containing items with `sourcing_required = true` (`reserved_stock_quantity < quantity`) are segmented into `awaiting_sourcing`. Staff receive physical sourced stock per item (`orders.items.receive-stock`), which increments and immediately allocates `sourced_stock_quantity`. Orders cannot transition past `pending` or be sent to a courier until all sourced quantities are fulfilled.
- **Courier Dispatch & Webhooks:** One-click dispatch to **Steadfast**, **Pathao**, or **RedX** via `CourierManagerService`, storing `courier_provider`, `courier_tracking_code`, `courier_consignment_id`, `courier_status`, and advancing status to `shipped`. Inbound CSRF-exempt `/webhooks/courier-status` updates delivery status and automatically restores stock/releases coupons when a courier marks an order cancelled/returned.
- **Invoicing & Abandoned Carts:** Printable HTML and DomPDF invoices (single and bulk); real-time checkout ping (`/checkout/ping`) capturing abandoned checkouts for admin notes, recovery flagging, or one-click conversion into an order.

### 3.3 Catalog, Inventory, Suppliers & Dropshipping
- **Catalog & SKU Configuration:** Products support local or supplier-backed sourcing, variant options, managed SKU generation (`/admin/sku-configuration`) using composable components (`static_prefix`, `category`, `subcategory`, `subsubcategory`, `sequence`, `local_id`, `supplier_code`, `supplier_product_id`, `supplier_sku`, `date`, `suffix`), and historical slug alias preservation (`product_slug_aliases`).
- **Inventory & Movement Audit:** Multi-product stock adjustments (`opening`, `stock_in`, `return_in`, `stock_out`, `damaged`, `adjustment`) with optimistic concurrency (`expected_stock`), optional supplier stock-sync pause (`protect`), and full audit ledger (`inventory_adjustments`) with CSV exports.
- **Supplier Management (`/admin/suppliers`):** Unified directory for `manual` and `dropshipping` suppliers with contact, tax/trade license, payment terms, audit history (`supplier_audits`), and supplier performance reports.
- **Dropshipping Engine (`/admin/dropshipping/*`, feature-flagged by `DROPSHIPPING_ENABLED`):**
  - Driver-based REST architecture (`SupplierClient`, `ConfigurableRestClient`, `MohasagorClient`, `DropshipDriverProfile`) with encrypted credentials.
  - Queued, idempotent `DropshipSyncRun` + `DropshipSyncRunItem` jobs for catalog mirroring, price/stock sync, and batch imported-product sync (with browser queue fallback for shared hosting).
  - Structured `PricingEngine` supporting cost/max base formulas, min/max caps, rounding increments, discount rules, and minimum-price protection.
  - Draft-first import (`is_published = false`), category mapping, variant auto-mapping, field-level sync rules (`price`, `stock`, `name`, `sku`, `category`, `images`), and explicit publish/unpublish review workflow.

### 3.4 Fraud Guard, CRM, Analytics & System Administration
- **8-Step Fake Order Guard:** IP blocklist, Device SHA-256 blocklist, Phone blocklist, BD mobile format & fake-pattern validation (`BdPhoneValidator`), max orders per phone, IP cooldown, Phone cooldown, and cached **BD Courier** delivery-ratio lookup (`bd_courier_checks`) for admin risk review.
- **Customer CRM:** Unified customer segmentation (`orderSegments` / `customerSegments`), private `customer_notes`, lifetime order history, and CSV export.
- **SEO, Feeds & Marketing Tracking:** Dynamic XML sitemaps (`/sitemap.xml`, `/sitemaps/*.xml`), Google Merchant Feed (`/merchant-feed.xml`), `/robots.txt`, `/llms.txt`, `/.well-known/security.txt`, AI/API-assisted product SEO completion (`/admin/settings/seo-completion` + `/admin/settings/translation`), GTM/GA4/Hotjar/Meta Pixel (with `taqi_marketing_consent` gate), and server-side **Meta Conversions API (CAPI)** deduplicated via `event_id`.
- **RBAC & Security:** Granular `module.action` (`view`, `add`, `edit`, `delete`, `execute`) permissions managed at `/admin/roles` by Super Admin, enforced fail-closed by `EnsureAdmin`.
- **Operations & Deployment:** System Health dashboard, DB/Media/Full backup & restore (`system_backups`), Optimized Image Manager & Recovery Trash, and in-app GitHub fast-forward deploy & rollback (`/admin/system/git-repository`).

---

## 4. Non-Functional Requirements
- **Performance:** `GuestPageCache` caches anonymous storefront HTML responses with per-request CSRF token hydration; `StorefrontImageController` redirects to content-hashed cached image variants with `immutable` 1-year `Cache-Control`.
- **Security:** Strict production CSP with per-request nonces, HSTS, `X-Frame-Options: SAMEORIGIN`, SSRF IP-pinning/validation on supplier images, encrypted API credentials, and atomic DB transactions with `lockForUpdate()` for stock/order mutations.
- **Hosting Compatibility:** Operates cleanly on cPanel (`ea-php83`) without requiring Node.js in production (`public/build` committed/deployed) and supports browser-assisted queue stepping when no persistent queue daemon is running.
- **Multi-Viewport Storefront & Search/Filter Parity:** Ensures Desktop (`1440px`), Laptop (`1024px`), Tablet (`768px`), and Mobile (`375px`) viewports maintain unobstructed above-the-fold navigation, inline footer cookie-preferences access, local cached WebP product/cart thumbnails, contextual category scoping even during `?q=` search, case-insensitive variant facets, `most_reviewed` and `discount_min` catalog search parameters, clean checkout UX (`Edit items` toggle & focused mobile view), and WCAG-compliant accessible form/auth labels.
- **Fast First-Load & Sub-Second Navigation:** Eliminates fallback LCP hijacks and multi-megabyte raw favicon/branding downloads via synchronous `js` flag & resized favicon WebPs, enforces Brotli/Gzip delivery across JS/CSS/JSON and clean HTTP cache headers, caches anonymous `X-Inertia` SPA & HTML visits ignoring marketing tracking params (`utm_*`, `fbclid`, `gclid`), preloads active-template fonts & route Vite chunks, defers non-critical GTM/GA4 tags (`tracking_load_mode`), wires `FULLTEXT` + Bangladesh synonym search (`panjabi ↔ punjabi`), and splits Storefront vs Admin Tailwind CSS.
- **End-to-End Category Ordering & Discovery Parity (`CAT-01..09`):** Synchronizes `Category.menu_order` (falling back from `position` on create) across header menus, Featured Categories carousel (responsive desktop fit & mobile navigation arrows), Homepage Bottom Category Product Sections (defaulting `'0'` = show all active ordered categories up to `50`), Template 1 & Template 2 Footer Categories (`show_categories` + `include_offer_zone`), Laptop `1024px` non-clipping dropdown nav & Tablet/Mobile drawer `⚡ Offer Zone`, `/shop?category=` / `categories[]` & scoped `/shop?flash=1` sidebar counts, parent-disambiguated `/search/suggestions` ordered by `menu_order`, `WebSite` `SearchAction` JSON-LD, and RBAC-gated Admin cross-links between `Menu Ordering` (`menu_ordering.view`) and `Settings` (`settings.view`).
