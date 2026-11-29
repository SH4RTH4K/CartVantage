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
| **SEC-06** | **Medium** | **Production CSP Coverage Gaps (`SecurityHeaders.php` L41–L46, `welcome.blade.php` L16):** `style-src` uses `'unsafe-inline'`; `script-src` allows `static.hotjar.com` without `script.hotjar.com` and `connect-src` omits `*.hotjar.com` / `*.hotjar.io`; `welcome.blade.php` has an un-nonced `<style>` tag. | Weakens style CSP enforcement; Hotjar script/telemetry requests can be blocked in strict production CSP; leftover `welcome.blade.php` violates project CSP rules. | Add Hotjar script/connect origins when Hotjar is configured, add `nonce="{{ csp_nonce() }}"` (or remove unused `welcome.blade.php`), and plan style-attribute extraction. |
| **SEC-07** | **Low** | **DomPDF Remote Fetching Enabled (`AdminInvoiceController.php` L39):** `$options->setIsRemoteEnabled(true)` allows DomPDF to perform outbound HTTP fetches for external `<img>` URLs during PDF generation. | Potential SSRF vector if an unvalidated external image URL reaches invoice rendering. | Validate image URLs through `SupplierImageUrlValidator` / local disk paths before embedding in DomPDF HTML. |

---

## 3. Business Logic & Workflow Gaps (`02_AppFlow.md` Alignment)

| ID | Severity | Gap & Evidence | Business Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **BIZ-01** | **High** | **3 Order Entry Points Diverge (`CheckoutController.php` vs `QuickOrderController.php` vs `LandingPageController.php`):**<br>1. `QuickOrder` (L40) and `LandingPage` (L87) use loose regex `/^[\+\d][\d\s\-]{7,19}$/` instead of `BdPhoneValidator::isValid()` + `normalize()`, storing unnormalized phones.<br>2. `LandingPage::order()` (L50–L173) skips `$product->is_published` and `$product->canOrderQuantity($qty)` checks and forces `allowPartial: true`.<br>3. `QuickOrder` and `LandingPage` skip `MetaConversionsApiService::sendPurchase()`. | Unnormalized phones break `/track`, phone cooldowns, and CRM customer grouping; unpublished or zero-stock non-backorder products can be ordered via `/lp/{slug}`; CAPI loses conversion data on Quick COD & Landing Pages. | Extract a shared `OrderPlacementService` used by all 3 controllers enforcing `BdPhoneValidator`, publish/stock checks, and `MetaConversionsApiService::sendPurchase()`. |
| **BIZ-02** | **High** | **Per-Variant Stock (`product_variants.stock`) Ignored (`Product.php` L182–L190, `InventoryStockService.php` L78–L118):** Orders validate and decrement `products.stock_quantity` / `sourced_stock_quantity` only; individual `product_variants.stock` values are never checked or deducted. | Customers can order out-of-stock sizes/colors as long as aggregate product stock > 0, causing overselling and manual fulfillment errors. | Validate and atomically reserve/restore `product_variants.stock` alongside `Product` stock when variants are selected. |
| **BIZ-03** | **Medium** | **Abandoned Checkout Conversion Trusts Client Prices (`Admin/AbandonedCheckoutController.php` L119–L138):** `createOrder()` uses `cart_items[].price` posted earlier by client `POST /checkout/ping` (if `> 0`) and allows arbitrary non-catalog line items. | Admin-recovered orders can inherit stale or tampered client-submitted prices instead of current server catalog pricing. | Always recompute unit price via `Product::unitPriceForVariant()` when converting abandoned carts (or flag price discrepancies explicitly for admin review). |
| **BIZ-04** | **Medium** | **Contact Form File `accept` vs `PublicUploader` Mismatch (`ContactController.php` L110–L113 vs `PublicUploader.php` L18–L58):** `ContactFormField` stores an `accept` filter, but `ContactController` omits `mimes:` validation and delegates to `PublicUploader`, which hard-blocks non-image extensions (`.pdf`, `.doc`, `.docx`). | Admins configuring document/PDF upload fields on `/contact` experience silent rejection at submission time. | Either validate & store safe document types in private storage (`storage/app/contact`) or restrict `ContactFormField` UI `accept` options to images only. |
| **BIZ-05** | **Low** | **Courier Dispatch Note Field Mismatch (`CourierController.php` L59):** Reads `$order->note`, while the `orders` schema defines `delivery_note` and `internal_note`. | Default order delivery instructions are never forwarded to Steadfast/Pathao/RedX unless re-entered in the modal. | Read `$order->delivery_note` (fallback `null`). |
| **BIZ-06** | **Low** | **No Customer Cancellation / RMA Workflow (`AccountController.php`):** Customers can view orders and invoices but cannot request cancellation (before shipping) or submit return/refund requests. | Increases manual WhatsApp/phone support load and lacks structured return tracking. | Add pre-ship cancellation request or RMA request workflow in `/account/orders/{order}`. |

---

## 4. Design & UI/UX Gaps (`03_UI_Spec.md` Alignment)

| ID | Severity | Gap & Evidence | User / Brand Impact | Recommended Remediation |
| :--- | :---: | :--- | :--- | :--- |
| **DES-01** | **High** | **Incomplete Rebrand (`CartVantage` vs `TAQI LIFE` / `SHARTHAK` / `Shopzy`):** Legacy brand names remain hardcoded across code and fallbacks: `AdminLayout.jsx:438` (`'Shopzy'`), `AdminInvoiceController.php:148,152,627` (`'Shopzy'`, `'support@shopzy.com'`, `'TAQI LIFE invoice PDF'`), `StorefrontLayout.jsx:98` (`'SHARTHAK'`), `Checkout.jsx:149` (`'SHARTHAK'`), `Home.jsx:121` (`'TAQI LIFE'`), `helpers.php:225,488` (`'SHARTHAK'`), `app.blade.php:156–186` (`TAQI LIFE`), `meta-pixel-consent.blade.php:38` (`TAQI LIFE`), `CategorySeoService.php`, `SeoCompletionService.php`, `LandingPageDesigns.php`, and `DatabaseBackupService.php` (`ecommerce-*.sql.gz`). | Inconsistent brand presentation in admin shell, invoices, SEO crawler fallback, consent banner, and backups whenever settings are unpopulated or reset. | Centralize brand fallbacks to `config('app.name', 'CartVantage')`, replace hardcoded copy in `app.blade.php` / `meta-pixel-consent.blade.php` with `site_name()`, and rename design labels/defaults. |
| **DES-02** | **Medium** | **Mixed Language (English & Bengali) Without Localization Layer:** `FakeOrderGuardService.php`, `QuickOrderController.php`, and `LandingPageController.php` return hardcoded Bengali error messages and city strings (`'ঢাকা'`, `'ঢাকার বাইরে'`), while `CheckoutController.php` and storefront React components are in English. | Jarring bilingual UX when English storefront shoppers trigger Fraud Guard or Quick Order errors, and impossible to configure store language centrally. | Extract validation/error messages into `lang/{en,bn}/` translation files driven by `app.locale` / store language setting. |
| **DES-03** | **Medium** | **UX Friction & Accessibility Gaps:** `Checkout.jsx:109` uses blocking `window.confirm()`; custom modals/drawers (`CartDrawer`, `CodOrderModal`, `VisitorPopupModal`) lack consistent focus-trapping, Escape-key handling, and `aria-modal` attributes; `StorefrontLayout.jsx:99` hardcodes a regex for `taqi life` letter-spacing. | Suboptimal keyboard/screen-reader accessibility and dated browser-native confirmation prompts during checkout. | Replace `window.confirm()` with an inline or accessible modal confirmation and standardize a shared accessible `Modal`/`Drawer` primitive. |
| **DES-04** | **Low** | **Invoice Visual Palette Divergence (`invoice.blade.php` L17–L32):** Invoices use `#087861` teal + `#d29a35` gold (`DM Sans` / `Space Grotesk`) instead of the storefront `#f15a24` / `#0b1c21` identity (`Inter Tight`). | Disconnected brand experience between storefront/emails and printed/PDF invoices. | Align invoice CSS tokens (`--accent`, `--ink`) with configured brand theme colors. |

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
| **OPS-01** | **High** | **MySQL-Only SQL Functions in `AnalyticsController.php` (L190–L191, L228):** Uses `HOUR(created_at)` and `DATE_FORMAT(created_at, ...)`, throwing `SQLSTATE[HY000]: no such function: HOUR` under SQLite. | Crashes `/admin/analytics` in SQLite test/local environments and causes `SupplierInventoryTrackingTest` to fail. | Branch date-grouping expressions by `DB::connection()->getDriverName()` (`strftime('%H', ...)` for SQLite vs `HOUR()`/`DATE_FORMAT()` for MySQL) or aggregate in PHP/driver-agnostic helper. |
| **OPS-02** | **High** | **8 Failing Automated Tests Across Backend & Frontend:**<br>- **PHPUnit (`5` failures):** `BulkProductSourcingTest:76`, `OptimizedImageCleanupTest:74`, `ProductUrlTest:240`, `SourceOnOrderPresentationTest:108`, `SupplierInventoryTrackingTest:136`.<br>- **Node component tests (`3` failures):** `OrderSegments.test.mjs:97` (`window.setInterval is not a function`), `SourcingAvailability.test.mjs:45,149` (stale stock expectation & `isValidBdMobile` undefined). | Erodes CI/release confidence and masks genuine regressions. | Fix all 8 failing test cases/runtime mismatches and enforce a green test baseline before releases. |
| **OPS-03** | **Medium** | **Tracked `tmp/` Directory & Workspace Root Scratch Clutter:** `tmp/order-products-views/` is tracked in Git (containing stale compiled Blade views referencing `E:\Project\e_commerce_marketplace\`), while the local root contains `__MACOSX/`, `shopzy_full.sql`, `*.zip`, `check_*.php`, `fix_*.php`, `temp_*`, `test_*`, `tmp_*`, `trigger.php`, and `.responsive-check/`. | Bloats repo checkout, leaves stale old-path artifacts in Git history, and risks leaking SQL dumps or debug scripts into manual cPanel archives. | `git rm -r tmp/` and add `/tmp/` to `.gitignore`; delete or archive untracked local scratch scripts, SQL dumps, and zip files outside the workspace. |
| **OPS-04** | **Low** | **No Automated CI Workflow:** No `.github/workflows/` pipeline validates `php artisan test`, `npm run test:components`, `npm run build`, or `composer/npm audit` on push/PR. | Broken builds or permission regressions can reach `main` and cPanel auto-deploys undetected. | Add `.github/workflows/ci.yml` running PHPUnit, JS component tests, Vite build verification, and security audits. |
