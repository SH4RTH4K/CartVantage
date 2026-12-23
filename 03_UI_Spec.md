# 03_UI_Spec.md — User Interface & Design Specification

## 1. Design System & Tokens

### 1.1 Color Palette
- **Primary Brand / Accent:** `#f15a24` / `#f2541c` (Tailwind `orange-500` / `--template-2-orange`), dark hover/pill ink `#9c2f0d`, soft highlight `#fff4ee` / `#fff3ed`.
- **Deep Contrast Ink / Secondary CTA:** `#0b1c21` (dark slate-teal for primary Buy/Order actions), `#1e2430` (`--template-2-ink`).
- **Muted Text & Borders:** `#687282` (`--template-2-muted`), `#747d8c` (`--template-2-charcoal` topbar), `#e6e9ee` (`--template-2-line`), `#f5f5f4` / `#f8fafc` neutral surfaces.
- **Semantic Status Colors:**
  - Discount / Promo badges: `#f2541c` (amount off) or `#00D06C` (`-%` badge).
  - Free Delivery / COD / Verified / Delivered: Emerald/Green (`#16a34a`, `bg-green-100 text-green-700`).
  - WhatsApp CTA: `#25D366`; Call CTA: `#294294`.
  - Pending Payment / Warning: Amber (`bg-amber-100 text-amber-700`).
  - Rejected / Cancelled / Error: Red (`bg-red-100 text-red-700`).
  - Wishlist Liked Heart: `#ff4d6d`; idle `#8b8b93`.

### 1.2 Typography
- **Font Families:**
  - `Inter Tight` (loaded from Google Fonts in `app.blade.php`) as `--font-sans` in Tailwind v4 (`resources/css/app.css`).
  - `CozaPoppins` (`@font-face` TTF weights `400`, `500`, `600`, `700-900` from `/templates/template-1/fonts/Poppins/`).
  - Template 2 defaults to `Arial, Helvetica, sans-serif` unless overridden by admin theme typography settings.
- **Runtime CSS Variables (injected by `StorefrontLayout`):**
  For areas `body`, `header`, `hero`, `section`, `product`, `button`, `footer`:
  `--theme-{area}-font`, `--theme-{area}-color`, `--theme-{area}-size`, `--theme-{area}-weight`, `--theme-{area}-style`, `--theme-{area}-transform`.

### 1.3 Progress & Transitions
- Inertia progress bar: `#f15a24`.
- Navigation loading state (`PageTransition.jsx` + `resources/css/app.css`): Displays `.storefront-navigation-status` spinner and responsive `.storefront-category-loading` shimmer skeleton (`1 col` mobile, `2 cols` >=640px, configurable tablet/desktop columns + 220px filter sidebar at >=1024px) respecting `prefers-reduced-motion`.

---

## 2. Storefront Architecture (`StorefrontLayout.jsx`)

### 2.1 Dual Template System
Controlled via `app.settings.storefront_template` (`template-1` | `template-2`, default `template-2`):
- **Template 1 (`template-1`):** Classic Coza-inspired layout (`public/theme/css/template-1-storefront.css`), optional search bar (`template_1_show_search`), configurable navbar menu style (`template_1_navbar_menu`), and tabbed Product Overview counts (`All`, `Featured`, `New`, `Best`).
- **Template 2 (`template-2`):** Marketplace layout featuring charcoal topbar, full-width white header with search bar + orange submit button, full-width `#f2541c` category navigation bar with pill active indicator and multi-level hover/focus dropdown panels (`.storefront-category-panel`), category-grouped homepage sections, and rich configurable footer (`template_2_footer_config`).

### 2.2 Global Storefront Shell Components
- **Header:** Brand logo (`header_logo_height`: 24–160px) / animated `ParticleText` & `TrueFocus` site title, `Cmd/Ctrl + K` shortcut to focus `#desktop-search`, Account link/dropdown, Cart button with live badge opening `CartDrawer`, and mobile drawer menu.
- **Category Navigation (`CategoryNavigation.jsx` & `StorefrontLayout.jsx`):** Desktop top-level bar (`overflow: visible` wrapped compact pills at `1024–1279px` so hover/focus `.storefront-category-panel` dropdowns and `⚡ Offer Zone` never clip), mobile/tablet drawer category links including `⚡ Offer Zone` (`/shop?flash=1`) with bottom `pb-6` clearance, and active menu-ordered category lists in both Template 1 and Template 2 footers (`show_categories` + `categories_title` + `include_offer_zone`).
- **Cart Drawer (`CartDrawer.jsx`):** Slide-over panel showing resolved `cartItems`, quantity steppers, item removal, subtotal, and direct Checkout / View Cart CTAs.
- **Floating Chat & Back-to-Top:** Configurable bottom-right launcher (`chat_enabled`) for WhatsApp, Phone Call, and Facebook Messenger (`m.me/{page}`), paired with scroll-triggered (>480px) Back-to-Top button.
- **Visitor Popup (`VisitorPopupModal.jsx`):** Delay-triggered (`popup_delay_seconds`) promotional modal with `once_per_session` or recurring frequency.
- **SEO & Consent:**
  - Server-rendered `.seo-crawler-fallback` in `app.blade.php` hidden automatically once React mounts (`document.documentElement.classList.add('js')`).
  - Marketing consent banner (`partials/meta-pixel-consent.blade.php`) writing `taqi_marketing_consent` cookie.

---

## 3. Key Storefront Screens

| Screen | Component (`resources/js/Pages/Storefront/`) | Key UI Elements & Interactions |
| :--- | :--- | :--- |
| **Home** | `Home.jsx` | Hero slider (`BlurFillImage` with 9-point `text_position`/`image_position`, portrait/square blur-fill & `h-6 w-6` `24px` target-safe `HeroDots`), Feature strip (up to 5 active features), Category strip/grid, isolated `<FlashSaleCountdown>` + product row (`#c83e0b` accessible CTA contrast), SSR-hydrated Category Sections with "Load more" (`home/*/load-more`), Promo banners. |
| **Shop / Category** | `Shop.jsx` | Breadcrumb trail, active category child-pills, category-search scope notice (`"Searching inside {Category}"` + `"Switch to all store products"` CTA when `?q=` runs inside a category), dynamically offset `--storefront-sticky-h` desktop single-scroll `.custom-scrollbar` sidebar (`@supports` Chromium 5px fidelity) & tablet/mobile `Filters` drawer (`>= 40–44px` tap targets), contextual Categories (`full tree` on `/shop`, `Subcategories` only on parent categories, hidden on leaf categories even with `?q=`), labeled `Min`/`Max` price range inputs with category min–max hints & auto-normalized swapped bounds, contextual Average Rating (auto-hidden when unrated) with active contrast & star counts, multi-select `Brands` (`brands[]`) with `"All Brands"` reset, separated `Availability` (`In Stock`, `Available to order`, `Out of Stock`) & `Deals & Delivery` (`On Sale`, `Free Shipping`, `discount_min`) with disabled 0-count options & live facet counts, case-insensitive deduplicated `variants[Type][*]` checkboxes, removable filter chips + `Clear all` / empty-state category preservation, stacked full-width-title `ProductCard` (`Choose Options` vs `Order Now`), `most_reviewed` sort + `Per-Page` partial reloads (`only: ['products', 'sort', 'perPage', 'seo']`), and pagination. |
| **Checkout / Auth / Track** | `Checkout.jsx`, `Track.jsx`, `Login.jsx` | Checkout uses `320px` WebP thumbnails, `hideMobileBottomNav` for uncluttered mobile completion, and an optional `"Edit items"` bulk-remove toggle; `Track` & `Login` enforce `htmlFor`/`id`/`name` form label associations and remove public admin username hints from customer `/login`. |
| **Product Detail** | `Product.jsx` | Breadcrumb, ID-tracked thumbnail rail (`aria-label`/`aria-current`, variant image sync & hover preload), `ProductGalleryStage` (`/media/product/{id}/640` base + lazy `/media/product/{id}/1280` pointer-origin hover zoom gated for fine pointer & reduced-motion, `Aspect-square` Laptop fit, `"No Image Available"` fallback), fullscreen accessible `ProductZoomLightbox` (`Escape`/Arrow/swipe/`44px` controls, `1×`/`2×` pan), inline `ProductShortlistButton` + `ProductShareButton`, clickable Brand/SKU `/shop` links, `ProductAvailability` + `SourcingNotice`, variant chips/color swatches, accessible `#product-quantity`, CTAs (`ADD TO CART`, `ORDER NOW`, `CodOrderModal`, WhatsApp, Call), structured description/size-table formatter + specs table, reviews & related products. |
| **Product Card** | `ProductCard.jsx` | Square (`aspect-square`, `rounded-[14px]`) image with `srcSet` (`320w`, `640w`), top-left discount/Free Delivery badge, top-right `PulseHeart` wishlist toggle with count pill, title, star rating, price + strikethrough regular price, and dynamic CTA button (`Order Now` / `Already Ordered` / disabled `#b7bfed` when out of stock). |
| **Cart & Checkout** | `Cart.jsx`, `Checkout.jsx` | Line-item multi-select removal, shipping zone radio (`inside_dhaka` / `outside_dhaka`), coupon apply/remove box, payment method selector (`COD`, `bKash`, `Nagad`, `Rocket` with merchant number display + sender/TxnID inputs), delivery note field, order summary (`payLater` split when `cod_delivery_upfront` is enabled), debounced abandoned-checkout ping. |
| **Confirmation & Track** | `OrderConfirmation.jsx`, `Track.jsx` | Order number, status timeline, payment/delivery breakdown, printable invoice link (`/order/{order}/invoice?token=...`), confetti celebration; `/track` search form by order number + phone. |
| **Customer Account & Auth** | `Account/Index.jsx`, `Account/Show.jsx`, `Auth/*.jsx` | Order list, single order detail, profile/password forms; Login, Register, OTP Verify, Forgot/Reset Password. |
| **Landing Pages (Blade)** | `resources/views/landing/{chilora,nuraya,campaign,product}.blade.php` | Standalone high-conversion campaign pages (`resources/css/landing.css`) with embedded package selector, `partials/sourcing-notice`, and `partials/buy-now` COD order form. |

---

## 4. Admin Panel UI (`AdminLayout.jsx` & `Pages/Admin/*`)

### 4.1 Layout & Navigation
- **Sidebar (`AdminLayout.jsx`):** Fixed left collapsible navigation grouped into 7 domains (`OVERVIEW`, `STORE & PRODUCTS`, `SUPPLIERS`, `SALES`, `STOREFRONT UI`, `MARKETING`, `INTEGRATIONS`, `SYSTEM`). Every link is filtered client-side by `auth.user.permissions` (`hasPerm`) and feature flag (`dropshipping_enabled`) while strictly enforced server-side.
- **Topbar:** Live badges for `pending_orders`, `pending_reviews`, `new_messages`, `abandoned_carts` (with real-time notification dropdown), `TESTING_MODE` read-only banner when active, and admin account menu.
- **Visual Style:** Clean SaaS cards (`bg-white rounded-2xl border border-gray-100 shadow-sm`), active nav item `bg-orange-500 text-white shadow-sm shadow-orange-200`, consistent input styling (`rounded-xl border-gray-200 focus:ring-2 focus:ring-orange-300`).

### 4.2 Core Admin Workspaces
- **Dashboard (`Dashboard.jsx`) & Analytics (`Analytics.jsx`):** KPI `StatCard`s (Revenue, Fulfillment Orders, Registered Users, etc.), `FulfillmentBar` breakdown, Recharts `ComposedChart` (Revenue bars + Order line) with custom tooltip, 7-day insight cards.
- **Orders (`Orders/Index.jsx`, `Orders/Show.jsx`, `Orders/Create.jsx`):** Segment tabs (`OrderSegments.jsx`) with live counts, BD Courier delivery success-ratio pills, inline item addition (`AddOrderProducts.jsx` with `In stock only` toggle), `Orders/Create.jsx` Counter POS (`In stock only` strict physical filter + `Product stock filter` (`all`/`in_stock`/`orderable`/`sourcing`), `Showing X of Y · Load more` paginated dropdown with `Close`, `AbortController`/retry, `z-40` mobile stacking, `line-clamp-2` responsive titles, `canViewOrders`/`canViewInvoice`/`canViewInventory` gating), per-item discount modal (`OrderItemDiscount.jsx`), physical stock receipt modal (`ReceiveOrderStock.jsx`), `CourierShipModal.jsx` (Steadfast/Pathao/RedX), and HTML/PDF invoice views.
- **Products & Inventory (`Products/*`, `Inventory/*`, `SkuConfiguration.jsx`, `Media/Index.jsx`):** Multi-filter `Products/Index.jsx` (`Image issues` KPI, `image_status` & `health` broken-image shortlist filters, progressive `Audit image mode` runner with `Unchecked pending (safe batches)`/`Retry broken & issues`/`Fast local`/`Full rescan` scopes, live progress bar, Stop/amber Paused + `Continue audit (N left)`/Shortlist/`canViewMedia` Media Manager/inline error banner, `canViewMedia` Media Manager header link, `lg:` responsive filter drawer for mobile/tablet, bulk `audit_images`/`mirror_images` actions, broken-thumbnail indicators, extended CSV health columns), `Products/Form.jsx` (`Source & Supplier` card showing & editing `Supplier code` (`product_code`) + `External product ID` (`supplier_product_id`) with responsive summary grid & `canViewImportedProducts`/`canViewSupplierProducts` Dropshipping drill-down links, `ExistingProductImageTile` responsive `grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5` cards showing `Primary`/`Broken` health pills, touch-visible `Set primary` & `Remove` controls, standalone `Upload selected (N)` instant JSON upload button calling `POST /admin/products/{id}/images`, `router.on('invalid' | 'exception')` inline dismissible `role="alert"` banners replacing blank Inertia `500` overlays, auto-checked `make_uploaded_primary` & `replace_broken_images` toggles for dead-image products, client-side `<canvas>` pre-compression `<=1600px` / `500 KB` target, `10 MB` per-file/`7.5 MB` batch guards, and sticky `<1024px` save bar error summary), `CategoryPicker.jsx`, `ProductPricingFields.jsx` (auto vs manual pricing bounds), `QuickSupplierDialog.jsx`, `RichTextEditor.jsx`, `Media/Index.jsx` (clickable KPI strip, sticky Desktop Inspector sidebar + Mobile/Tablet detail modal displaying source origin, supplier metadata, attached product/SKU & every banner/variant/category/setting reference, always-visible 2-line card caption, `Filters (N)` toggle + chips, `source`/`usage` filters, RBAC-gated Upload/Delete/Make Banners & cross-links), `InventoryDialogs.jsx` (batch stock-in/out/opening/damage + sync protection), SKU pattern builder with live preview & audit history, and `VariantConfiguration.jsx` (`/admin/variant-configuration` — global **Color Variants (`কালার অপশন`)**, **Size Variants (`সাইজ অপশন`)**, starter packs, custom group templates, catalog usage counts, `variant_configuration.view`/`edit` RBAC, and sticky mobile save bar synced to `Products/Form.jsx` Quick-Add chips, `+ Add All`, Variable→Simple confirmation, inline row errors, and `#variants` deep-links).
- **Dropshipping Suite (`Dropshipping/*`):** Overview, API Settings & Driver Profiles, Pricing Rules formula builder & simulator, Category Mapping, Supplier Products grid, Imported Products review queue (thumbnail preview modal, explicit Apply Filters button, 25/50/100 pagination, bulk publish/unpublish/price/sync), Sync Runs live monitor, Variation Mapping, Media Cleanup, Storage Usage, DB Migrations.
- **People, Fraud & Security (`Customers/*`, `Roles/Index.jsx`, `FakeOrderGuard/Index.jsx`):** Customer CRM segmentation & private notes (`CustomerCrm.jsx`), searchable `PermissionMatrix.jsx` for custom roles, Fraud Guard tabbed workspace (`guards`, `limits`, `bd-courier`, `blocked-orders`), and IP/Device/Phone blocklists.
- **System & Settings (`Settings.jsx`, `SystemHealth.jsx`, `GitRepository.jsx`, `SeoCompletion.jsx`):** Tabbed Store/Brand (with **Application & Brand Alignment** drift audit comparing `.env` `APP_NAME` `CartVantage`, active `site_name`, and browser tab `default_meta_title` + 1-click `settings.edit` sync actions, opt-in dependent field sync, `seo_completion.view` link, and `grid-cols-1 sm:grid-cols-2` mobile-safe grids)/Template/Typography/Footer (with ordered Footer Categories controls, `menu_ordering.view`-gated Menu Ordering links, Product Gallery & Zoom Controls (`product_page_hover_zoom_enabled`, `product_page_lightbox_enabled`, `product_page_zoom_scale`) & `product_cta.view`-gated Product CTA link)/Payment/Shipping/Courier/Mail/SEO/Tracking settings (`homepage_category_sections_limit` supporting `0` = All ordered categories up to `50`), Backup/Restore & Cache controls, GitHub commit diff/deploy/rollback console, and capability-gated `SeoCompletion.jsx` (`/admin/settings/seo-completion` with `/admin/seo-completion` redirect alias, `canExecute` read-only protection, completion progress bars, accessible `htmlFor`/`id` Bengali SEO translation controls, catalog/settings/translation cross-links, and `md:grid-cols-3` sample preview cards).
