import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const source = await readFile(new URL('../../resources/js/Layouts/StorefrontLayout.jsx', import.meta.url), 'utf8');
const homeSrc = await readFile(new URL('../../resources/js/Pages/Storefront/Home.jsx', import.meta.url), 'utf8');
const shopSrc = await readFile(new URL('../../resources/js/Pages/Storefront/Shop.jsx', import.meta.url), 'utf8');
const baseCss = await readFile(new URL('../../resources/css/storefront-base.css', import.meta.url), 'utf8');

test('storefront footer exposes terms and privacy links in both template branches', () => {
  assert.match(source, /href="\/terms"[^>]*>Terms &amp; Conditions<\/(?:a|Link)>/);
  assert.match(source, /href="\/privacy"[^>]*>Privacy Policy<\/(?:a|Link)>/);
  assert.match(source, /link\.url === '\/terms'/);
  assert.match(source, /link\.url === '\/privacy'/);
});

test('CAT-02 & CAT-04..07: full ordered footer categories, laptop visible dropdowns, drawer Offer Zone & search context', () => {
  // Template 1 footer renders all menu-ordered categories without .slice(0, 4)
  assert.doesNotMatch(source, /categoryList\.slice\(0,\s*4\)/);
  assert.match(source, /template-2-footer-categories/);
  assert.match(source, /template-2-footer-columns--five/);
  assert.match(source, /show_categories/);
  assert.match(source, /⚡ Offer Zone/);
  assert.match(source, /flex-1 overflow-y-auto py-2 pb-6/);

  // Autocomplete forwards active category / flash context and shows parent disambiguation
  assert.match(source, /suggestParams\.set\('category',\s*activeCategory\.slug\)/);
  assert.match(source, /category\.display_name/);

  // Featured Categories carousel preserves mobile arrows & compact tile width
  assert.match(homeSrc, /template-two-category-prev flex/);
  assert.match(homeSrc, /w-24 sm:w-28/);

  // Laptop 1024-1279px nav allows dropdown panels to open without overflow-y clipping
  const laptopRule = baseCss.slice(baseCss.indexOf('@media (min-width: 1024px) and (max-width: 1279px)'));
  assert.match(laptopRule, /flex-wrap:\s*wrap/);
  assert.match(laptopRule, /overflow:\s*visible/);

  // Shop strips stale ?category= / categories[] in buildCategoryHref and uses scopedCategoryCounts
  assert.match(shopSrc, /nextParams\.delete\('category'\)/);
  assert.match(shopSrc, /scopedCategoryCounts/);
});
