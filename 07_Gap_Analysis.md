# 07_Gap_Analysis.md — Business Analyst Gap Analysis (Design, Style, Security & Operations)

**Audit Date:** 2026-11-30  
**Scope:** Full-stack audit of **CartVantage** (`routes/`, `app/`, `config/`, `resources/`, `public/`, `tests/`, and `01_PRD.md`–`06_Plan.md`).  
**Verification Baseline:** `php artisan test` (569 passed, 5 failed) and `npm run test:components` (114 passed, 3 failed).

---

## 1. Executive Summary

| Domain | Critical | High | Medium | Low | Key Theme |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **Security & Privacy** | 1 | 2 | 3 | 1 | Customer phone-lookup IDOR, CSP nonce mismatch on cached HTML, unsanitized `dangerouslySetInnerHTML`. |
| **Business Logic & Workflow** | 0 | 2 | 2 | 2 | Divergence across the 3 order entry points (`Checkout` / `QuickOrder` / `LandingPage`) & variant stock ignored. |
| **Design & UX** | 0 | 1 | 2 | 1 | Incomplete rebrand (`CartVantage` vs `TAQI LIFE` / `SHARTHAK` / `Shopzy`), mixed EN/BN copy, native `confirm()`. |
| **Styling & CSS Architecture** | 0 | 1 | 1 | 0 | 4 competing CSS layers (`app.css` `!important` overrides, `landing.css`, `public/theme/css/*`, inline `style=`). |
| **Engineering, Testing & Ops** | 0 | 2 | 1 | 1 | 8 failing tests, MySQL-only `HOUR()`/`DATE_FORMAT()` in Analytics, tracked `tmp/` + root scratch artifacts. |

---

## 2. Security & Compliance Gaps

| ID | Severity | Gap & Evidence | Business / Security Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **SEC-01** | **Critical (Resolved)** | **Customer Account Phone-Lookup IDOR (`AccountController.php` L18–L64):** Fixed by scoping `index()` and `authorizeOrder()` strictly to authenticated `user_id`. | Previously allowed profile phone edits to expose another customer's orders. | **Resolved** (verified in `SecurityHardeningTest`). |
| **SEC-02** | **High (Resolved)** | **CSP Nonce Mismatch on `GuestPageCache` Hits (`SecurityHeaders.php` vs `GuestPageCache.php`):** Fixed by dehydrating `CSP_NONCE_PLACEHOLDER` and hydrating the live request's `csp_nonce` on cache `HIT`. | Previously caused cached guest HTML to fail production CSP script nonces. | **Resolved** (verified in `SecurityHardeningTest`). |
| **SEC-03** | **High (Resolved)** | **Unsanitized `dangerouslySetInnerHTML` on Storefront (`Product.jsx`, `Page.jsx`, `StorefrontLayout.jsx`):** Added server-side `App\Support\HtmlSanitizer` and client-side `resources/js/lib/sanitizeHtml.js`. | Previously risked stored XSS via supplier/CMS/promo HTML. | **Resolved** (verified in `SecurityHardeningTest`). |
| **SEC-04** | **Medium (Resolved)** | **Mass-Assignable `role` & `permissions` on `User` (`User.php` L15):** Removed `'role'` and `'permissions'` from `#[Fillable]` and updated assignment sites to `forceFill()`. | Previously exposed mass-assignment privilege escalation surface. | **Resolved** (verified in `SecurityHardeningTest`). |
| **SEC-05** | **Medium (Resolved)** | **Email Enumeration in Password Reset (`PasswordResetController.php` L24–L27, `OtpController.php`):** Normalized redirect and flash response for existing and non-existent emails. | Previously allowed email enumeration on `/forgot-password`. | **Resolved** (verified in `SecurityHardeningTest`). |
| **SEC-06** | **Medium (Mostly Resolved)** | **Production CSP Coverage (`SecurityHeaders.php` L41–L46, `welcome.blade.php` L16):** Added `nonce="{{ csp_nonce() }}"` to `welcome.blade.php` and Hotjar `script-src` (`https://script.hotjar.com`) / `connect-src` (`https://*.hotjar.com`, `https://*.hotjar.io`, `wss://*.hotjar.com`) origins; `style-src 'unsafe-inline'` remains intentionally deferred for dynamic theme `--theme-*` variables and RichText preview HTML. | Enables Hotjar tracking under strict production script CSP. | Verified in `GapRemediationVerificationTest`; full `style-src` nonce migration deferred cleanly. |
| **SEC-07** | **Low (Resolved)** | **DomPDF SSRF Hardening (`AdminInvoiceController.php`):** Disabled `$options->setIsRemoteEnabled(false)` with strict `chroot`, enforced `realpath` containment for local images, and validated external HTTPS image fetches through `SupplierImageUrlValidator` + pinned `CurlHandler` before data-URI embedding. | Eliminates DomPDF SSRF and path-traversal surface during PDF generation. | **Resolved** (verified in `GapRemediationVerificationTest`). |

---

## 3. Business Logic & Workflow Gaps (`02_AppFlow.md` Alignment)

| ID | Severity | Gap & Evidence | Business Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **BIZ-01** | **High (Resolved)** | **3 Order Entry Points Diverge (`CheckoutController.php` vs `QuickOrderController.php` vs `LandingPageController.php`):** `QuickOrder` and `LandingPage` now validate/normalize phones with `BdPhoneValidator`, `LandingPage` enforces active page + published product, and both invoke `MetaConversionsApiService::sendPurchase()`. | Previously risked unnormalized phone data, unpublished campaign orders, and missing CAPI purchases. | **Resolved** (verified in `OrderParityAndVariantStockTest`). |
| **BIZ-02** | **High (Resolved)** | **Per-Variant Stock (`product_variants.stock`) Enforced & Reserved:** Added `Product::canOrderQuantityForVariant()`, `order_items.reserved_variant_quantities`, and atomic variant decrement/restore in `InventoryStockService`. | Previously allowed ordering sold-out variants when aggregate product stock > 0. | **Resolved** (verified in `OrderParityAndVariantStockTest`). |
| **BIZ-03** | **Medium (Resolved)** | **Abandoned Checkout Conversion Authoritative Pricing (`Admin/AbandonedCheckoutController.php`):** `createOrder()` now always resolves `Product::unitPriceForVariant()` and checks `canOrderQuantityForVariant()`. | Previously reused client-submitted `cart_items[].price` values. | **Resolved** (verified in `OrderParityAndVariantStockTest`). |
| **BIZ-04** | **Medium (Resolved)** | **Contact Form `accept`, Controller Validation & Storefront Rendering Aligned (`ContactFormField.php`, `ContactFormFieldController.php`, `ContactController.php`, `ContactFields/Form.jsx`, `Contact.jsx`):** Restricted file upload `accept` configuration to supported image extensions (`jpg,jpeg,png,gif,webp`), enforced `'mimes:...'` in `ContactController::rulesForField()`, and added full `file`/`select`/`checkbox` rendering in `Contact.jsx` with `forceFormData: true`. | Prevents silent upload mismatches across admin settings and storefront submissions. | **Resolved** (verified in `GapRemediationVerificationTest`). |
| **BIZ-05** | **Low (Resolved)** | **Courier Dispatch Note Field (`CourierController.php` L59):** Updated from `$order->note` to `$order->delivery_note`. | Previously omitted order delivery notes on courier dispatch. | **Resolved**. |
| **BIZ-06** | **Low (Resolved)** | **Customer Pre-Dispatch Cancellation (`AccountController.php`, `Order.php`, `CustomerOrderPayload.php`, `Account/Show.jsx`):** Added `POST /account/orders/{order}/cancel` with `user_id` ownership check, `pending` + no-courier guard, `DB::transaction` + `lockForUpdate()`, stock/coupon restoration, audit logging in `internal_note`, and an inline confirmation UI. | Lets customers cancel unshipped pending orders self-service without support intervention. | **Resolved** (verified in `GapRemediationVerificationTest`). |

---

## 4. Design & UI/UX Gaps (`03_UI_Spec.md` Alignment)

| ID | Severity | Gap & Evidence | User / Brand Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **DES-01** | **High (Resolved)** | **Rebrand Fallbacks Unified to `CartVantage` / `site_name()`:** Replaced hardcoded `Shopzy` / `SHARTHAK` / `TAQI LIFE` fallbacks across `helpers.php`, `AdminInvoiceController.php`, `CategorySeoService.php`, `SeoCompletionService.php`, `LandingPageDesigns.php`, `app.blade.php`, `meta-pixel-consent.blade.php`, `AdminLayout.jsx`, `StorefrontLayout.jsx`, `Checkout.jsx`, and `Home.jsx`. | Previously showed mixed brand names when settings were unpopulated. | **Resolved** (`manifest.webmanifest` kept aligned with `MobileMetadataTest`). |
| **DES-02** | **Medium (Resolved)** | **Localized Validation & Error Messages (`lang/{en,bn}/storefront.php`):** Extracted Bengali/English strings in `FakeOrderGuardService.php`, `QuickOrderController.php`, and `LandingPageController.php` into `lang/en/storefront.php` and `lang/bn/storefront.php` and unified city labels. | Previously mixed hardcoded Bengali errors into English storefront flows. | **Resolved**. |
| **DES-03** | **Medium (Resolved)** | **Accessible Confirmation & Modal Focus-Trapping (`Checkout.jsx`, `Account/Show.jsx`, `useModalAccessibility.js`, `CartDrawer.jsx`, `CodOrderModal.jsx`, `VisitorPopupModal.jsx`):** Replaced `window.confirm()` with inline dialogs and added shared keyboard focus-trapping, `Escape` dismissal, and trigger focus restoration across storefront modals. | Prevents keyboard focus escape and intrusive browser confirm prompts. | **Resolved** (verified in `ModalAccessibility.test.mjs`). |
| **DES-04** | **Low (Resolved)** | **Invoice Palette Aligned (`invoice.blade.php` L17–L32):** Updated `--ink` and `--accent` tokens from `#087861` teal to CartVantage `#f15a24` orange / `#0b1c21` slate. | Previously diverged visually from storefront branding. | **Resolved**. |

---

## 5. Styling & CSS Architecture Gaps

| ID | Severity | Gap & Evidence | Technical Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **STY-01** | **High (Partially Resolved)** | **CSS Overrides Simplified Without Visual Regression (`resources/css/app.css`):** Removed redundant `!important` overrides where unlayered rules already supersede Tailwind v4 `@layer utilities` (`storefront-topbar`, `storefront-header-area`, `storefront-product-breadcrumb-name`, `storefront-section.bg-gray-50`, `template-2-footer-contact-empty`, mobile hero copy), retaining only targeted overrides that compete with `storefront-typography.css` / inline prop bindings (`public/theme/css/template-1-storefront.css` remains active for `template-1`). | Reduces specificity friction while preserving exact visual parity across both storefront templates. | **Partially resolved**; future template token merge remains optional refactoring. |
| **STY-02** | **Medium (Partially Resolved)** | **Static Inline Styles Cleaned (`About.jsx`, `Cart.jsx`, `app.css`):** Moved static spacing/width styles in `About.jsx` and `Cart.jsx` into `.template-1-about-layout + .template-1-about-layout` and `.template-1-cart-total .template-1-primary-button`; dynamic inline `--theme-*` custom properties and progress/swatches remain intact. | Reduces static inline style clutter cleanly. | **Partially resolved**; dynamic theme variable CSS properties remain bound cleanly on roots. |

---

## 6. Engineering, Testing & Operational Gaps

| ID | Severity | Gap & Evidence | Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **OPS-01** | **High (Resolved)** | **Driver-Agnostic SQL in `AnalyticsController.php` (L188–L244):** Branched hourly (`HOUR` vs `strftime('%H', ...)`) and monthly (`DATE_FORMAT` vs `strftime('%Y-%m', ...)`) grouping by DB driver. | Previously crashed `/admin/analytics` on SQLite. | **Resolved** (verified in `SupplierInventoryTrackingTest` & `SourceOnOrderPresentationTest`). |
| **OPS-02** | **High (Resolved)** | **Test Baseline Restored (`582` PHPUnit & `117` JS tests passing):** Fixed `BulkProductSourcingTest`, `ProductUrlTest`, `OptimizedImageCleanupTest`, `OrderSegments.test.mjs`, and `SourcingAvailability.test.mjs`, plus `AnalyticsController` SQLite support. | Previously had 5 PHPUnit and 3 JS failures. | **Resolved** (`582/582` PHPUnit, `117/117` JS passing). |
| **OPS-03** | **Medium (Resolved)** | **Tracked `tmp/` & Root Scratch Artifacts Cleaned:** Removed tracked `tmp/` from Git, updated `.gitignore`, and deleted untracked temporary scratch scripts/zips/images (`temp_*`, `check_*`, `fix_*`, `tmp_*`, `__MACOSX/`, `*.zip`) from the workspace root. | Keeps Git history and local archive builds clean of stray scratch artifacts. | **Resolved**. |
| **OPS-04** | **Low (Resolved)** | **Automated CI Workflow Added (`.github/workflows/ci.yml`):** Configured GitHub Actions on push/PR to `main` to run `composer validate --no-check-publish`, `php artisan test`, `npm run test:components`, `npm run build`, and `public/hot` absence verification. | Catches build, RBAC, PHP, and JS regressions automatically before deploy. | **Resolved**. |
| **PRE-01** | **High (Resolved)** | **Composer & npm Dependency Advisories Patched (`composer.json`, `composer.lock`, `package-lock.json`):** Updated `laravel/framework` to `^13.40` (`v13.44.1`), `symfony/*`, and Vite build dependencies; `composer audit` & `npm audit --omit=dev` now report **0 advisories**. | Eliminates 20 Composer CVEs (incl. critical `CVE-2026-114509`) and 2 high npm advisories. | **Resolved**. |
| **PRE-02** | **Medium (Resolved)** | **Redirect-Safe Supplier Image Caching (`StorefrontImageService.php`):** Followed up to 3 HTTPS redirects re-validated via `SupplierImageUrlValidator` per hop so supplier images cache locally without `ERR_BLOCKED_BY_ORB`. | Prevents broken hotlink-blocked product cards across storefront listings. | **Resolved** (verified in `ShippingAndPosWorkflowTest`). |
| **PRE-03** | **Medium (Resolved)** | **Unified Shipping & POS Manual Ordering (`ShippingService.php`, `Admin/OrderController.php`, `AbandonedCheckoutController.php`, `Admin/Orders/Create.jsx`):** Added `pickup` (`৳0`), `free_shipping_min_amount`, customer `user_id` linking via normalized BD phone, variant selection/stock reservation, and POS counter payment/status/invoice controls. | Fixes admin `user_id` misattribution and enables counter POS + flexible free delivery. | **Resolved** (verified in `ShippingAndPosWorkflowTest`). |
