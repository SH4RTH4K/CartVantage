import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { Fragment, act, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function collectText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children);
}

async function compileShopComponent() {
  const filename = new URL('../../resources/js/Pages/Storefront/Shop.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const codeSource = raw
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  return (await transformWithOxc(codeSource, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}

test('Shop.jsx persists indexed variant[Type][0] checkboxes, splits Availability from Deals, normalizes swapped price bounds, and preserves category on empty resets', async () => {
  const code = await compileShopComponent();
  const routerGets = [];
  const searchQuery = '?variants%5BSize%5D%5B0%5D=M&variants%5BSize%5D%5B1%5D=L&availability%5B%5D=backorder&q=shirt';

  const context = vm.createContext({
    React,
    Fragment,
    useEffect,
    useRef,
    useState,
    URLSearchParams,
    FormData: class {
      constructor() {
        this.items = [
          ['min', '1500'],
          ['max', '500'],
          ['availability[]', 'in_stock'],
          ['variants[Size][]', 'M'],
        ];
      }
      forEach(cb) {
        this.items.forEach(([k, v]) => cb(v, k));
      }
    },
    window: {
      location: { pathname: '/category/katua', search: searchQuery },
      addEventListener() {},
      removeEventListener() {},
    },
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    router: { get: (u) => routerGets.push(u) },
    usePage: () => ({ url: `/category/katua${searchQuery}` }),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: ({ product }) => React.createElement('div', null, product.name),
    CategoryLink: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    CategoryTrail: () => null,
  });

  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      products: { data: [], total: 0, next_page_url: null },
      activeCategory: { id: 5, name: 'Katua', slug: 'katua', description: 'Stylish Katua' },
      filterCategories: [],
      brands: [],
      brandCounts: [],
      selectedAvailability: ['backorder'],
      availabilityCounts: { in_stock: 14, backorder: 5, out_of_stock: 0, on_sale: 19, free_shipping: 0 },
      ratingCounts: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
      scopePriceRange: { min: 441, max: 711 },
      variantFilters: [
        { type: 'Size', options: [{ value: 'M', products_count: 6 }, { value: 'L', products_count: 11 }, { value: 'XL', products_count: 11 }] },
      ],
      sort: 'popular',
      perPage: 15,
      defaultPerPage: 15,
      q: 'shirt',
      priceCeiling: 10800,
      app: { settings: { storefront_template: 'template-2', shop_show_availability_counts: true } },
      seo: {},
    }));
  });

  const checkboxes = renderer.root.findAllByType('input').filter(i => i.props.type === 'checkbox');
  const sizeM = checkboxes.find(i => i.props.name === 'variants[Size][]' && i.props.value === 'M');
  const sizeL = checkboxes.find(i => i.props.name === 'variants[Size][]' && i.props.value === 'L');
  const sizeXL = checkboxes.find(i => i.props.name === 'variants[Size][]' && i.props.value === 'XL');
  assert.equal(sizeM.props.defaultChecked, true);
  assert.equal(sizeL.props.defaultChecked, true);
  assert.equal(sizeXL.props.defaultChecked, false);

  // Separated Availability checkboxes (In Stock, Available to order, Out of Stock)
  const availInStock = checkboxes.find(i => i.props.name === 'availability[]' && i.props.value === 'in_stock');
  const availBackorder = checkboxes.find(i => i.props.name === 'availability[]' && i.props.value === 'backorder');
  const availOut = checkboxes.find(i => i.props.name === 'availability[]' && i.props.value === 'out_of_stock');
  assert.ok(availInStock && availBackorder && availOut);
  assert.equal(availInStock.props.defaultChecked, false);
  assert.equal(availBackorder.props.defaultChecked, true);
  assert.equal(availOut.props.disabled, true);

  const text = collectText(renderer.toJSON());
  assert.match(text, /Deals & Delivery/);
  assert.match(text, /Category range: ৳441 – ৳711/);
  assert.doesNotMatch(text, /Average Rating/);
  assert.match(text, /Default \(\s*15\s*\)/);

  // Empty-state & Clear all preserve /category/katua instead of jumping to /shop or self-looping ?q=shirt
  const links = renderer.root.findAllByType('a');
  const clearAllChipLink = links.find(a => collectText(a) === 'Clear all');
  const emptyClearLink = links.find(a => collectText(a) === 'Clear all filters');
  const allStoreSearchLink = links.find(a => /Search .*shirt.* in all products/.test(collectText(a)));
  assert.equal(clearAllChipLink.props.href, '/category/katua');
  assert.equal(emptyClearLink.props.href, '/category/katua');
  assert.equal(allStoreSearchLink.props.href, '/shop?q=shirt');

  // Removing Size: M chip normalizes remaining L to variants[Size][]=L (no sparse [1])
  const sizeMChip = links.find(a => collectText(a).includes('Size: M'));
  assert.ok(sizeMChip);
  assert.equal(decodeURIComponent(sizeMChip.props.href).includes('variants[Size][]=L'), true);
  assert.equal(decodeURIComponent(sizeMChip.props.href).includes('[1]'), false);

  // Swapped price submit normalizes min=500&max=1500 before router.get
  const form = renderer.root.findByType('form');
  await act(async () => {
    form.props.onSubmit({ preventDefault() {}, target: form });
  });
  assert.equal(routerGets.length, 1);
  assert.match(routerGets[0], /min=500/);
  assert.match(routerGets[0], /max=1500/);

  await act(async () => renderer.unmount());
});

test('StorefrontLayout exposes ResizeObserver --storefront-sticky-h and category search suggestion, and consent docks desktop right of FAB', async () => {
  const [layoutSrc, shopSrc, consentBlade] = await Promise.all([
    readFile(new URL('../../resources/js/Layouts/StorefrontLayout.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Shop.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/views/partials/meta-pixel-consent.blade.php', import.meta.url), 'utf8'),
  ]);

  assert.match(layoutSrc, /--storefront-sticky-h/);
  assert.match(layoutSrc, /ResizeObserver/);
  assert.match(layoutSrc, /Search .*in \{activeCategory\.name\}/);
  assert.match(shopSrc, /var\(--storefront-sticky-h/);
  assert.doesNotMatch(shopSrc, /text-gray-600[^>]*font-bold text-\[#c83e0b\]/);
  assert.match(consentBlade, /body:has\(\[data-consent-open\]\)/);
});

test('Shop.jsx hides Categories on leaf category pages without search and scopes to direct Subcategories on parent categories', async () => {
  const code = await compileShopComponent();
  const baseContext = (urlPath, activeCategory) => vm.createContext({
    React,
    Fragment,
    useEffect,
    useRef,
    useState,
    URLSearchParams,
    FormData: class { forEach() {} },
    window: { location: { pathname: urlPath, search: '' }, addEventListener() {}, removeEventListener() {} },
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    router: { get() {} },
    usePage: () => ({ url: urlPath }),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: ({ product }) => React.createElement('div', null, product.name),
    CategoryLink: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    CategoryTrail: () => null,
  });

  const filterCategories = [
    {
      id: 1,
      name: "Men's Fashion",
      slug: 'mens-fashion',
      products_count: 66,
      children: [
        { id: 5, name: 'Katua', slug: 'katua', products_count: 19, children: [] },
        { id: 6, name: 'Punjabi', slug: 'punjabi', products_count: 47, children: [] },
        { id: 7, name: 'Empty Sub', slug: 'empty-sub', products_count: 0, children: [] },
      ],
    },
    { id: 2, name: "Women's Fashion", slug: 'womens-fashion', products_count: 10, children: [] },
  ];

  // 1) Leaf category (/category/katua) without q -> hides Categories/Subcategories block completely
  const leafCtx = baseContext('/category/katua', { id: 5, name: 'Katua', slug: 'katua' });
  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, leafCtx);
  let leafRenderer;
  await act(async () => {
    leafRenderer = create(React.createElement(leafCtx.Component, {
      products: { data: [], total: 19, next_page_url: null },
      activeCategory: { id: 5, name: 'Katua', slug: 'katua' },
      categoryPath: [{ id: 1, name: "Men's Fashion", slug: 'mens-fashion' }, { id: 5, name: 'Katua', slug: 'katua' }],
      filterCategories,
      allProductsCount: 76,
      app: { settings: { storefront_template: 'template-2' } },
      seo: {},
    }));
  });
  const leafSidebarText = collectText(leafRenderer.root.findByType('aside')).trim();
  assert.doesNotMatch(leafSidebarText, /Categories|Subcategories|Women's Fashion/);
  assert.match(leafSidebarText, /^Filters\s+Price Range/);
  await act(async () => leafRenderer.unmount());

  // 2) Parent category (/category/mens-fashion) without q -> shows direct non-empty subcategories only
  const parentCtx = baseContext('/category/mens-fashion', { id: 1, name: "Men's Fashion", slug: 'mens-fashion' });
  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, parentCtx);
  let parentRenderer;
  await act(async () => {
    parentRenderer = create(React.createElement(parentCtx.Component, {
      products: { data: [], total: 66, next_page_url: null },
      activeCategory: { id: 1, name: "Men's Fashion", slug: 'mens-fashion' },
      categoryPath: [{ id: 1, name: "Men's Fashion", slug: 'mens-fashion' }],
      filterCategories,
      allProductsCount: 76,
      app: { settings: { storefront_template: 'template-2' } },
      seo: {},
    }));
  });
  const parentSidebarText = collectText(parentRenderer.root.findByType('aside')).trim();
  assert.match(parentSidebarText, /Subcategories/);
  assert.match(parentSidebarText, /Katua/);
  assert.match(parentSidebarText, /Punjabi/);
  assert.doesNotMatch(parentSidebarText, /Empty Sub|Women's Fashion/);
  await act(async () => parentRenderer.unmount());
});

test('FE-01..FE-14 live audit regressions: leaf+q scope, case-insensitive variants, dense HeroDots, Checkout mode, footer consent, and Login/Track hygiene', async () => {
  const [layoutSrc, shopSrc, homeSrc, checkoutSrc, trackSrc, loginSrc, appCss, consentBlade, consentJs] = await Promise.all([
    readFile(new URL('../../resources/js/Layouts/StorefrontLayout.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Shop.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Home.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Checkout.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Track.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Auth/Login.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/css/storefront-base.css', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/views/partials/meta-pixel-consent.blade.php', import.meta.url), 'utf8'),
    readFile(new URL('../../public/theme/js/consent.js', import.meta.url), 'utf8'),
  ]);

  // FE-01: Inline footer Cookie settings triggers consent modal and hides fixed floating pill on tablet boundary
  assert.match(layoutSrc, /data-consent-open/);
  assert.match(consentJs, /data-consent-open/);
  assert.match(consentBlade, /body:has\(\[data-consent-open\]\)\s*#taqi-pixel-consent-preferences/);
  assert.match(consentBlade, /@media\s*\(max-width:\s*767px\)/);

  // FE-02 & FE-06: Laptop single-row nav rule comes AFTER base wrap rule, and @supports guards Chromium 5px scrollbar
  const baseWrapIdx = appCss.indexOf('.storefront-category-list');
  const laptopRuleIdx = appCss.indexOf('@media (min-width: 1024px) and (max-width: 1279px)');
  assert.ok(baseWrapIdx !== -1 && laptopRuleIdx > baseWrapIdx, 'Laptop category nav media query must follow base .storefront-category-list rule');
  assert.match(appCss, /@supports\s+not\s+selector\(::-webkit-scrollbar\)/);

  // FE-03 & FE-08: Dense HeroDots clamping + conditional Flash Sale copy
  assert.match(homeSrc, /isDense\s*=\s*banners\.length\s*>\s*6/);
  assert.match(homeSrc, /flashRemaining\s*\?/);
  assert.match(homeSrc, /Limited-time featured deals across our catalog\./);

  // FE-09: Focused mobile checkout + Edit items toggle
  assert.match(checkoutSrc, /hideMobileBottomNav/);
  assert.match(checkoutSrc, /Edit items/);

  // FE-13 & FE-14: Track/Login accessible label IDs and no public admin username hint
  assert.match(trackSrc, /htmlFor="track-order-number"/);
  assert.match(trackSrc, /htmlFor="track-phone"/);
  assert.match(loginSrc, /htmlFor="login-email"/);
  assert.match(loginSrc, /htmlFor="login-password"/);
  assert.doesNotMatch(loginSrc, /with username admin/i);

  // FE-07: Leaf category + ?q= hides storewide category tree and renders "Switch to all store products"
  const code = await compileShopComponent();
  const leafQueryCtx = vm.createContext({
    React,
    Fragment,
    useEffect,
    useRef,
    useState,
    URLSearchParams,
    FormData: class { forEach() {} },
    window: { location: { pathname: '/category/katua', search: '?q=Half&variants%5BColor%5D%5B0%5D=Black' }, addEventListener() {}, removeEventListener() {} },
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    router: { get() {} },
    usePage: () => ({ url: '/category/katua?q=Half&variants%5BColor%5D%5B0%5D=Black' }),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: ({ product }) => React.createElement('div', null, product.name),
    CategoryLink: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    CategoryTrail: () => null,
  });
  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, leafQueryCtx);

  let leafQueryRenderer;
  await act(async () => {
    leafQueryRenderer = create(React.createElement(leafQueryCtx.Component, {
      products: { data: [], total: 2, next_page_url: null },
      activeCategory: { id: 5, name: 'Katua', slug: 'katua' },
      categoryPath: [{ id: 1, name: "Men's Fashion", slug: 'mens-fashion' }, { id: 5, name: 'Katua', slug: 'katua' }],
      filterCategories: [
        { id: 1, name: "Men's Fashion", slug: 'mens-fashion', products_count: 66, children: [{ id: 5, name: 'Katua', slug: 'katua', products_count: 19, children: [] }] },
        { id: 2, name: "Women's Fashion", slug: 'womens-fashion', products_count: 10, children: [] },
      ],
      variantFilters: [{ type: 'Color', options: [{ value: 'black', products_count: 2 }] }],
      selectedVariants: { Color: ['Black'] },
      q: 'Half',
      allProductsCount: 76,
      app: { settings: { storefront_template: 'template-2' } },
      seo: {},
    }));
  });

  const sidebarText = collectText(leafQueryRenderer.root.findByType('aside')).trim();
  const mainText = collectText(leafQueryRenderer.root).trim();
  assert.doesNotMatch(sidebarText, /Women's Fashion/);
  assert.match(mainText, /Searching inside/);
  assert.match(mainText, /Switch to all store products/);

  const blackCheckbox = leafQueryRenderer.root.findAllByType('input').find((el) => el.props.type === 'checkbox' && el.props.value === 'black');
  assert.ok(blackCheckbox && blackCheckbox.props.defaultChecked === true, 'Case-insensitive variant selection should keep lowercase option checked');

  assert.match(shopSrc, /value="most_reviewed"/);
  await act(async () => leafQueryRenderer.unmount());
});

test('SPD-01..SPD-15 performance, prefetch, compression, CSS split & A11y upgrades', async () => {
  const [utilsSrc, layoutSrc, homeSrc, productSrc, shopSrc, cardSrc, trackSrc, viteCfg, htaccess, storefrontCss] = await Promise.all([
    readFile(new URL('../../resources/js/lib/utils.js', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Layouts/StorefrontLayout.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Home.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Product.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Shop.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Components/Storefront/ProductCard.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Track.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../vite.config.js', import.meta.url), 'utf8'),
    readFile(new URL('../../public/.htaccess', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/css/storefront.css', import.meta.url), 'utf8'),
  ]);

  // SPD-08: imageUrl preserves data: URIs so fallback SVG icons never hit /storage/data:... 403
  const utilsCtx = vm.createContext({ window: {}, encodeURIComponent });
  vm.runInContext(`${utilsSrc.replace(/^export /gm, '')}\nglobalThis.imageUrl = imageUrl;`, utilsCtx);
  assert.equal(utilsCtx.imageUrl('data:image/svg+xml;charset=utf-8,abc', 'Test'), 'data:image/svg+xml;charset=utf-8,abc');

  // SPD-02 & SPD-03: .htaccess fixes LiteSpeed/Apache JS br MIME + prevents overwriting PHP Cache-Control
  assert.match(htaccess, /\[T=application\/javascript,E=no-gzip:1,L\]/);
  assert.match(htaccess, /Header setIfEmpty Cache-Control/);

  // SPD-04, SPD-06 & SPD-13: StorefrontLayout SPA prefetch, direct app.logo_url, combobox A11y, suggestion dims
  assert.match(layoutSrc, /prefetch="hover"/);
  assert.doesNotMatch(layoutSrc, /src="\/media\/logo\/0\//);
  assert.match(layoutSrc, /role="combobox"/);
  assert.match(layoutSrc, /aria-controls=\{suggestionsOpen/);
  assert.match(layoutSrc, /width="40"\s+height="40"/);

  // SPD-11: Dedicated lightweight storefront.css entry scoped cleanly without Admin pages
  assert.match(viteCfg, /resources\/css\/storefront\.css/);
  assert.doesNotMatch(storefrontCss, /Pages\/Admin/);

  // SPD-12 & SPD-13: Isolated Home countdown + 24px dots, shared wishlist store in ProductCard, lazy CodOrderModal, Shop partial sort, Track autoComplete
  assert.match(homeSrc, /function FlashSaleCountdown/);
  assert.match(homeSrc, /\$\{isDense \? 'h-6 w-6' : 'h-7 w-7'\}/);
  assert.match(cardSrc, /subscribeWishlist/);
  assert.match(productSrc, /LazyCodOrderModal/);
  assert.match(shopSrc, /only:\s*\['products',\s*'sort',\s*'perPage',\s*'seo'\]/);
  assert.match(trackSrc, /autoComplete="tel"/);
});

test('AUTOLOAD-01..04 & SHOP-MOB-01: Shop auto-loads next pages via IntersectionObserver, prevents concurrent/error loops, respects manual setting & fixes 375px drawer gap', async () => {
  const code = await compileShopComponent();
  const calls = [];
  let observerCallback = null;
  let observerConstructedCount = 0;
  let nextBehavior = 'success';

  const makeCtx = ({ saveData = false } = {}) => vm.createContext({
    React,
    Fragment,
    useEffect,
    useRef,
    useState,
    URLSearchParams,
    FormData: class { forEach() {} },
    navigator: { connection: { saveData } },
    window: {
      location: { pathname: '/category/winter', search: '' },
      addEventListener() {},
      removeEventListener() {},
      IntersectionObserver: class {
        constructor(cb) {
          observerConstructedCount++;
          observerCallback = cb;
        }
        observe() {}
        disconnect() {}
      },
    },
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    router: {
      get: (url, _params, opts = {}) => {
        calls.push({ url, opts });
        if (nextBehavior === 'pending') return;
        if (nextBehavior === 'error') {
          opts.onError?.();
          opts.onFinish?.();
          return;
        }
        const pageNum = url.includes('page=2') ? 2 : 3;
        const pageProducts = pageNum === 2
          ? { data: [{ id: 1, name: 'Duplicate' }, { id: 3, name: 'Hoodie 3' }, { id: 4, name: 'Hoodie 4' }], total: 6, per_page: 2, next_page_url: '/category/winter?page=3' }
          : { data: [{ id: 5, name: 'Hoodie 5' }, { id: 6, name: 'Hoodie 6' }], total: 6, per_page: 2, next_page_url: null };
        opts.onSuccess?.({ props: { products: pageProducts } });
        opts.onFinish?.();
      },
    },
    usePage: () => ({ url: '/category/winter' }),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: ({ product }) => React.createElement('article', null, product.name),
    CategoryLink: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    CategoryTrail: () => null,
  });

  const ctx = makeCtx();
  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, ctx);

  let renderer;
  const pageOne = {
    data: [{ id: 1, name: 'Hoodie 1' }, { id: 2, name: 'Hoodie 2' }],
    total: 6,
    per_page: 2,
    next_page_url: '/category/winter?page=2',
  };

  await act(async () => {
    renderer = create(React.createElement(ctx.Component, {
      products: pageOne,
      activeCategory: { id: 28, name: 'Winter', slug: 'winter' },
      filterCategories: [],
      sort: 'popular',
      perPage: 2,
      defaultPerPage: 2,
      app: { settings: { storefront_template: 'template-2', shop_page_auto_load_enabled: true } },
      seo: {},
    }), { createNodeMock: () => ({}) });
  });

  try {
    // 1) Initial load shows Showing 2 of 6 products & mobile drawer removes aside p-4 gap cleanly
    assert.match(collectText(renderer.toJSON()), /Showing 2 of 6 products/);
    const asideClass = renderer.root.findByType('aside').props.className;
    assert.match(asideClass, /\bp-0\b/);
    assert.doesNotMatch(asideClass, /\bp-4\b/);

    // 2) Simulated IntersectionObserver triggers ?page=2 auto-load (deduping overlapping triggers while pending)
    nextBehavior = 'pending';
    assert.ok(observerCallback);
    await act(async () => {
      observerCallback([{ isIntersecting: true }]);
      observerCallback([{ isIntersecting: true }]);
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/category/winter?page=2');
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0].opts.only)), ['products']);

    // Complete pending page 2 cleanly via retry-reset re-mount & full success flow
    calls.length = 0;
    nextBehavior = 'success';
  } finally {
    await act(async () => renderer.unmount());
  }

  // Fresh mount testing multi-page progression & error retry circuit breaker
  let r2;
  const ctx2 = makeCtx();
  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, ctx2);
  await act(async () => {
    r2 = create(React.createElement(ctx2.Component, {
      products: pageOne,
      activeCategory: { id: 28, name: 'Winter', slug: 'winter' },
      filterCategories: [],
      sort: 'popular',
      perPage: 2,
      defaultPerPage: 2,
      app: { settings: { storefront_template: 'template-2', shop_page_auto_load_enabled: true } },
      seo: {},
    }), { createNodeMock: () => ({}) });
  });

  try {
    // Page 2 appends deduped products -> Showing 4 of 6
    await act(async () => observerCallback([{ isIntersecting: true }]));
    assert.match(collectText(r2.toJSON()), /Showing 4 of 6 products/);
    assert.equal(r2.root.findAllByType('article').length, 4);

    // Failed page 3 pauses IntersectionObserver loop and surfaces retry button until manually clicked
    nextBehavior = 'error';
    await act(async () => observerCallback([{ isIntersecting: true }]));
    const countAfterErr = calls.length;
    await act(async () => observerCallback([{ isIntersecting: true }]));
    assert.equal(calls.length, countAfterErr, 'Error state must pause auto-load loop until manual retry');
    assert.match(collectText(r2.toJSON()), /RETRY LOAD MORE/);

    nextBehavior = 'success';
    const retryBtn = r2.root.findAllByType('a').find(a => collectText(a).includes('RETRY LOAD MORE'));
    await act(async () => retryBtn.props.onClick({ button: 0, preventDefault() {} }));
    assert.equal(r2.root.findAllByType('article').length, 6);
    assert.match(collectText(r2.toJSON()), /All 6 products loaded/);
  } finally {
    await act(async () => r2.unmount());
  }

  // Respects shop_page_auto_load_enabled: false and navigator.connection.saveData: true without constructing IntersectionObserver
  observerConstructedCount = 0;
  const manualCtx = makeCtx({ saveData: false });
  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, manualCtx);
  let r3;
  await act(async () => {
    r3 = create(React.createElement(manualCtx.Component, {
      products: pageOne,
      activeCategory: { id: 28, name: 'Winter', slug: 'winter' },
      filterCategories: [],
      sort: 'popular',
      perPage: 2,
      defaultPerPage: 2,
      app: { settings: { storefront_template: 'template-2', shop_page_auto_load_enabled: false } },
      seo: {},
    }), { createNodeMock: () => ({}) });
  });
  try {
    assert.equal(observerConstructedCount, 0);
  } finally {
    await act(async () => r3.unmount());
  }

  observerConstructedCount = 0;
  const saveDataCtx = makeCtx({ saveData: true });
  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, saveDataCtx);
  let r4;
  await act(async () => {
    r4 = create(React.createElement(saveDataCtx.Component, {
      products: pageOne,
      activeCategory: { id: 28, name: 'Winter', slug: 'winter' },
      filterCategories: [],
      sort: 'popular',
      perPage: 2,
      defaultPerPage: 2,
      app: { settings: { storefront_template: 'template-2', shop_page_auto_load_enabled: true } },
      seo: {},
    }), { createNodeMock: () => ({}) });
  });
  try {
    assert.equal(observerConstructedCount, 0);
  } finally {
    await act(async () => r4.unmount());
  }
});
