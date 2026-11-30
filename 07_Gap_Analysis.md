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
| **SEC-06** | **Medium (Partial)** | **Production CSP Coverage Gaps (`SecurityHeaders.php` L41–L46, `welcome.blade.php` L16):** Added `nonce="{{ csp_nonce() }}"` to `welcome.blade.php`; `style-src 'unsafe-inline'` and Hotjar `script-src`/`connect-src` origins remain pending. | Weakens style CSP enforcement; Hotjar script/telemetry requests can be blocked in strict production CSP. | Add Hotjar script/connect origins when Hotjar is configured and plan style-attribute extraction. |
| **SEC-07** | **Low** | **DomPDF Remote Fetching Enabled (`AdminInvoiceController.php` L39):** `$options->setIsRemoteEnabled(true)` allows DomPDF to perform outbound HTTP fetches for external `<img>` URLs during PDF generation. | Potential SSRF vector if an unvalidated external image URL reaches invoice rendering. | Validate image URLs through `SupplierImageUrlValidator` / local disk paths before embedding in DomPDF HTML. |

---

## 3. Business Logic & Workflow Gaps (`02_AppFlow.md` Alignment)

| ID | Severity | Gap & Evidence | Business Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **BIZ-01** | **High (Resolved)** | **3 Order Entry Points Diverge (`CheckoutController.php` vs `QuickOrderController.php` vs `LandingPageController.php`):** `QuickOrder` and `LandingPage` now validate/normalize phones with `BdPhoneValidator`, `LandingPage` enforces active page + published product, and both invoke `MetaConversionsApiService::sendPurchase()`. | Previously risked unnormalized phone data, unpublished campaign orders, and missing CAPI purchases. | **Resolved** (verified in `OrderParityAndVariantStockTest`). |
| **BIZ-02** | **High (Resolved)** | **Per-Variant Stock (`product_variants.stock`) Enforced & Reserved:** Added `Product::canOrderQuantityForVariant()`, `order_items.reserved_variant_quantities`, and atomic variant decrement/restore in `InventoryStockService`. | Previously allowed ordering sold-out variants when aggregate product stock > 0. | **Resolved** (verified in `OrderParityAndVariantStockTest`). |
| **BIZ-03** | **Medium (Resolved)** | **Abandoned Checkout Conversion Authoritative Pricing (`Admin/AbandonedCheckoutController.php`):** `createOrder()` now always resolves `Product::unitPriceForVariant()` and checks `canOrderQuantityForVariant()`. | Previously reused client-submitted `cart_items[].price` values. | **Resolved** (verified in `OrderParityAndVariantStockTest`). |
| **BIZ-04** | **Medium** | **Contact Form File `accept` vs `PublicUploader` Mismatch (`ContactController.php` L110–L113 vs `PublicUploader.php` L18–L58):** `ContactFormField` stores an `accept` filter, but `ContactController` omits `mimes:` validation and delegates to `PublicUploader`, which hard-blocks non-image extensions (`.pdf`, `.doc`, `.docx`). | Admins configuring document/PDF upload fields on `/contact` experience silent rejection at submission time. | Either validate & store safe document types in private storage (`storage/app/contact`) or restrict `ContactFormField` UI `accept` options to images only. |
| **BIZ-05** | **Low (Resolved)** | **Courier Dispatch Note Field (`CourierController.php` L59):** Updated from `$order->note` to `$order->delivery_note`. | Previously omitted order delivery notes on courier dispatch. | **Resolved**. |
| **BIZ-06** | **Low** | **No Customer Cancellation / RMA Workflow (`AccountController.php`):** Customers can view orders and invoices but cannot request cancellation (before shipping) or submit return/refund requests. | Increases manual WhatsApp/phone support load and lacks structured return tracking. | Add pre-ship cancellation request or RMA request workflow in `/account/orders/{order}`. |

---

## 4. Design & UI/UX Gaps (`03_UI_Spec.md` Alignment)

| ID | Severity | Gap & Evidence | User / Brand Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **DES-01** | **High (Resolved)** | **Rebrand Fallbacks Unified to `CartVantage` / `site_name()`:** Replaced hardcoded `Shopzy` / `SHARTHAK` / `TAQI LIFE` fallbacks across `helpers.php`, `AdminInvoiceController.php`, `CategorySeoService.php`, `SeoCompletionService.php`, `LandingPageDesigns.php`, `app.blade.php`, `meta-pixel-consent.blade.php`, `AdminLayout.jsx`, `StorefrontLayout.jsx`, `Checkout.jsx`, and `Home.jsx`. | Previously showed mixed brand names when settings were unpopulated. | **Resolved** (`manifest.webmanifest` kept aligned with `MobileMetadataTest`). |
| **DES-02** | **Medium (Resolved)** | **Localized Validation & Error Messages (`lang/{en,bn}/storefront.php`):** Extracted Bengali/English strings in `FakeOrderGuardService.php`, `QuickOrderController.php`, and `LandingPageController.php` into `lang/en/storefront.php` and `lang/bn/storefront.php` and unified city labels. | Previously mixed hardcoded Bengali errors into English storefront flows. | **Resolved**. |
| **DES-03** | **Medium (Partial)** | **Checkout Confirmation Dialog Replaced (`Checkout.jsx`):** Replaced blocking `window.confirm()` with an accessible inline `role="alertdialog"` confirmation bar; shared modal focus-trapping across `CartDrawer` / `CodOrderModal` / `VisitorPopupModal` remains a future enhancement. | Previously interrupted checkout removal with native browser prompts. | **Partially resolved**. |
| **DES-04** | **Low (Resolved)** | **Invoice Palette Aligned (`invoice.blade.php` L17–L32):** Updated `--ink` and `--accent` tokens from `#087861` teal to CartVantage `#f15a24` orange / `#0b1c21` slate. | Previously diverged visually from storefront branding. | **Resolved**. |

---

## 5. Styling & CSS Architecture Gaps

| ID | Severity | Gap & Evidence | Technical Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **STY-01** | **High** | **4 Competing CSS Systems & `!important` Specificity Escalation:**<br>1. `resources/css/app.css` (628 lines, Tailwind v4 + heavy `!important` overrides for `.storefront-template-template-2` at L91–L133, L209–L237).<br>2. `resources/css/landing.css` (separate `@theme` using `#ff6b00` / `#2563eb` / `#7c3aed` and `Hind Siliguri`).<br>3. Legacy static stylesheets in `public/theme/css/` (`admin.css`, `style.css`, `tailwind-local.css`, `template-1-storefront.css`, `storefront-typography.css`).<br>4. Inline `style={{...}}` across 25 JSX files and 20 Blade locations. | High maintenance cost, fragile specificity overrides when updating components, and two disconnected design token sets between storefront and landing pages. | Consolidate shared design tokens, eliminate `!important` rules in `app.css` by moving template skins into scoped Tailwind components/CSS variables, and audit/remove unused `public/theme/css/` files (`admin.css`, `tailwind-local.css`). |
| **STY-02** | **Medium** | **Inline Styles Blocking Strict `style-src` CSP:** Extensive `style=` attributes in JSX and `app.blade.php:136` prevent removing `'unsafe-inline'` from `SecurityHeaders.php`. | Keeps `style-src 'unsafe-inline'` active in production CSP. | Replace static inline `style=` attributes with utility classes and move dynamic CSS custom properties to a nonced `<style>` block or class bindings. |

---

## 6. Engineering, Testing & Operational Gaps

| ID | Severity | Gap & Evidence | Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **OPS-01** | **High (Resolved)** | **Driver-Agnostic SQL in `AnalyticsController.php` (L188–L244):** Branched hourly (`HOUR` vs `strftime('%H', ...)`) and monthly (`DATE_FORMAT` vs `strftime('%Y-%m', ...)`) grouping by DB driver. | Previously crashed `/admin/analytics` on SQLite. | **Resolved** (verified in `SupplierInventoryTrackingTest` & `SourceOnOrderPresentationTest`). |
| **OPS-02** | **High (Resolved)** | **Test Baseline Restored (`582` PHPUnit & `117` JS tests passing):** Fixed `BulkProductSourcingTest`, `ProductUrlTest`, `OptimizedImageCleanupTest`, `OrderSegments.test.mjs`, and `SourcingAvailability.test.mjs`, plus `AnalyticsController` SQLite support. | Previously had 5 PHPUnit and 3 JS failures. | **Resolved** (`582/582` PHPUnit, `117/117` JS passing). |
| **OPS-03** | **Medium (Partial)** | **Untracked `tmp/` & `.gitignore` Updated:** Removed tracked `tmp/order-products-views/*.php` from Git and added `/tmp/` to `.gitignore`; untracked local scratch scripts/archives in workspace root remain excluded via `.gitignore`. | Previously carried stale `e_commerce_marketplace` Blade cache artifacts in Git. | **Partially resolved** (`git rm -r tmp/`). |
| **OPS-04** | **Low** | **No Automated CI Workflow:** No `.github/workflows/` pipeline validates `php artisan test`, `npm run test:components`, `npm run build`, or `composer/npm audit` on push/PR. | Broken builds or permission regressions can reach `main` and cPanel auto-deploys undetected. | Add `.github/workflows/ci.yml` running PHPUnit, JS component tests, Vite build verification, and security audits. |
