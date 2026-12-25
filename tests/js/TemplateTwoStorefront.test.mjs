import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { Fragment, act, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function collectText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children);
}

test('storefront-typography.css scopes color/transform button rules to CTA classes without overriding raw button colors', async () => {
  const css = await readFile(new URL('../../public/theme/css/storefront-typography.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.storefront-main-area button[^{]*\{[^}]*color:/s);
  assert.match(css, /\.storefront-product-button/);
  assert.match(css, /\.storefront-cta-btn/);
  assert.match(css, /clamp\(17px,\s*2\.2vw,\s*var\(--theme-section-size,\s*28px\)\)/);
});

test('ProductCard renders Add to Cart, Order Now, Details and opens variant picker for variable products', async () => {
  const filename = new URL('../../resources/js/Components/Storefront/ProductCard.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const codeSource = raw
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(codeSource, filename.pathname, { jsx: { runtime: 'classic' } });

  const posts = [];
  const visits = [];
  const variantModals = [];
  const context = vm.createContext({
    React,
    useEffect,
    useState,
    window: {
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent() {},
      setTimeout: () => 0,
    },
    fetch: async () => ({ ok: true, json: async () => ({}) }),
    document: { querySelector: () => ({ getAttribute: () => 'csrf-123' }) },
    router: {
      post: (url, payload, opts) => {
        posts.push({ url, payload });
        opts?.onSuccess?.();
        opts?.onFinish?.();
      },
      visit: (url) => visits.push(url),
    },
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    usePage: () => ({
      props: {
        cartItems: [{ product_id: 2 }],
        app: {
          settings: {
            product_cta_action: 'checkout',
            product_card_order_now_mode: 'checkout',
            product_card_buy_text: 'Order Now',
            product_card_add_cart_text: 'Add to Cart',
            product_card_details_text: 'Details',
          },
        },
      },
    }),
    money: (val) => `৳${val}`,
    imageUrl: (p) => p || '/placeholder.png',
    PulseHeart: () => null,
    subscribeWishlist: () => () => {},
    toggleWishlistItem: () => true,
    ProductAvailability: () => null,
    trackAddToCart: () => {},
    productAvailability: (p) => ({ canOrder: true, isOutOfStock: false, label: p?.name || '' }),
    QuickVariantModal: (props) => {
      variantModals.push(props);
      return React.createElement('div', { 'data-variant-modal': props.actionMode });
    },
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductCard;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement('div', null,
      React.createElement(context.Component, {
        product: { id: 1, name: 'Simple Widget', slug: 'simple-widget', url_key: 'simple-widget-1', regular_price: 500, stock_quantity: 5 },
      }),
      React.createElement(context.Component, {
        product: { id: 2, name: 'Variant Widget', slug: 'variant-widget', url_key: 'variant-widget-2', regular_price: 800, stock_quantity: 5, variants_exists: true },
      })
    ));
  });

  const simpleAddBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Add to Cart'));
  assert.ok(simpleAddBtn);
  await act(async () => {
    simpleAddBtn.props.onClick({ preventDefault() {}, stopPropagation() {} });
  });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].url, '/cart/add');
  assert.equal(visits.length, 0);

  const variantButtons = renderer.root.findAllByType('button').filter(b => b.props['aria-label']?.includes('Variant Widget'));
  assert.equal(variantButtons.length, 2);
  await act(async () => {
    variantButtons[0].props.onClick({ preventDefault() {}, stopPropagation() {} });
  });
  assert.equal(variantModals.at(-1).open, true);
  assert.equal(variantModals.at(-1).actionMode, 'cart');

  const detailsLinks = renderer.root.findAllByType('a').filter(a => a.props.href === '/product/variant-widget-2');
  assert.ok(detailsLinks.some(a => collectText(a).includes('Details')));
  assert.equal(collectText(renderer.toJSON()).includes('Already Ordered'), true);

  await act(async () => renderer.unmount());
});

test('Home.jsx Template-2 removes overlapping flash bar, renders Features & Middle Banners, uses dynamic brand name & orange dots', async () => {
  const filename = new URL('../../resources/js/Pages/Storefront/Home.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const codeSource = raw
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(codeSource, filename.pathname, { jsx: { runtime: 'classic' } });

  const app = {
    name: 'MyDynamicShop',
    settings: {
      storefront_template: 'template-2',
      homepage_flash_sale_enabled: true,
      home_hot_deal_title: 'Mega Flash',
      flash_sale_ends_at: '2099-01-01 00:00:00',
    },
  };

  const context = vm.createContext({
    React,
    useEffect,
    useRef,
    useState,
    URLSearchParams,
    window: {
      addEventListener() {},
      removeEventListener() {},
      setInterval: () => 1,
      clearInterval() {},
      matchMedia: () => ({ matches: true }),
    },
    setInterval: () => 1,
    clearInterval() {},
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    router: { reload() {}, get() {}, post() {} },
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: ({ product }) => React.createElement('div', { 'data-testid': `card-${product.id}` }, product.name),
    BlurFillImage: ({ alt, className }) => React.createElement('img', { alt, className }),
    CategoryIcon: ({ name }) => React.createElement('span', null, name),
    ParticleText: ({ children }) => React.createElement('span', null, children),
    TrueFocus: ({ sentence }) => React.createElement('span', null, sentence),
    fetch: async () => ({ ok: false }),
    usePage: () => ({ props: { app } }),
    money: v => `৳${v}`,
    imageUrl: v => v || '/placeholder.png',
    clampHeroOverlayOpacity: (v, d) => Number(v ?? d ?? 0),
    clampHeroPanelOpacity: (v, d) => Number(v ?? d ?? 35),
    DEFAULT_HERO_OVERLAY_OPACITY: 0,
    DEFAULT_HERO_TEXT_PANEL_OPACITY: 35,
  });

  vm.runInContext(`${code}\nglobalThis.Component = HomePage;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      app,
      heroBanners: [
        { id: 1, title: 'Slide One', link: '/shop' },
        { id: 2, title: 'Slide Two', link: '/shop' },
      ],
      heroSideBanners: [],
      middleBanners: [{ id: 10, title: 'Mid Promo Banner', subtitle: 'Save Today', link: '/shop' }],
      features: [{ id: 20, title: 'Fast Shipping', subtitle: 'Nationwide' }],
      featuredCategories: [{ id: 30, name: 'Audio', slug: 'audio' }],
      flashProducts: [{ id: 40, name: 'Flash Watch', flash_sale_progress: 50 }],
      trending: [],
      bestSellers: [],
      newArrivals: [],
      templateTwoCategorySections: [],
      templateTwoCategorySectionMeta: [],
    }));
  });

  const tree = renderer.toJSON();
  const text = collectText(tree);
  assert.match(text, /Fast Shipping/);
  assert.match(text, /Mid Promo Banner/);
  assert.match(text, /Online shopping in Bangladesh with\s+MyDynamicShop/);
  assert.equal(text.includes('TAQI LIFE'), false);

  // Overlapping progress bar inside FlashSaleSection removed
  assert.equal(raw.includes('pointer-events-none absolute inset-x-3 bottom-3'), false);
  // HeroDots passes active orange class in Template 2
  const activeDot = renderer.root.findAllByType('span').find(s => String(s.props.className || '').includes('bg-[#f2541c]') && String(s.props.className || '').includes('scale-125'));
  assert.ok(activeDot);

  await act(async () => renderer.unmount());
});

test('Shop.jsx Template-2 renders active filter chips, mobile badge count, rating toggle without redirect, and All Brands option', async () => {
  const filename = new URL('../../resources/js/Pages/Storefront/Shop.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const codeSource = raw
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(codeSource, filename.pathname, { jsx: { runtime: 'classic' } });

  const routerGets = [];
  const context = vm.createContext({
    React,
    Fragment,
    useEffect,
    useRef,
    useState,
    URLSearchParams,
    FormData: class { entries() { return []; } forEach() {} },
    window: {
      location: { pathname: '/shop', search: '?min=500&brand=Sony&free_shipping=1&sort=name&flash=1' },
      addEventListener() {},
      removeEventListener() {},
    },
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    router: { get: (u) => routerGets.push(u) },
    usePage: () => ({ url: '/shop?min=500&brand=Sony&free_shipping=1&sort=name&flash=1' }),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: ({ product }) => React.createElement('div', null, product.name),
    CategoryLink: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    CategoryTrail: () => null,
  });

  vm.runInContext(`${code}\nglobalThis.Component = ShopPage;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      products: { data: [{ id: 1, name: 'Sony Headphones' }], total: 1, next_page_url: null },
      filterCategories: [],
      brands: ['Sony', 'Anker'],
      variantFilters: [],
      sort: 'name',
      minRating: '',
      perPage: 24,
      freeShipping: true,
      q: '',
      priceCeiling: 50000,
      app: { settings: { storefront_template: 'template-2', template_2_product_per_row: '4' } },
      seo: {},
    }));
  });

  const text = collectText(renderer.toJSON());
  assert.match(text, /Min: ৳500/);
  assert.match(text, /Brand: Sony/);
  assert.match(text, /Free Shipping/);
  assert.match(text, /Flash Sale/);
  assert.match(text, /Clear all/);
  assert.match(text, /All Brands/);
  assert.match(text, /Name: A–Z/);

  // Rating button inside form updates state without calling router.get
  const ratingBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('★★★★★'));
  assert.ok(ratingBtn);
  await act(async () => {
    ratingBtn.props.onClick();
  });
  assert.equal(routerGets.length, 0);
  const hiddenRatingInput = renderer.root.findAllByType('input').find(i => i.props.name === 'min_rating');
  assert.equal(hiddenRatingInput.props.value, '5');

  const aside = renderer.root.findByType('aside');
  assert.equal(aside.props['aria-label'], 'Product filters');

  await act(async () => renderer.unmount());
});

test('Secondary storefront pages keep fixed checkout header, account bars, confirmations, track SPA links & dynamic blog headings clean', async () => {
  const [checkoutSrc, accountSrc, cartSrc, wishlistSrc, trackSrc, blogSrc, layoutSrc] = await Promise.all([
    readFile(new URL('../../resources/js/Pages/Storefront/Checkout.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Account/Index.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Cart.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Wishlist.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Track.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/BlogDetail.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Layouts/StorefrontLayout.jsx', import.meta.url), 'utf8'),
  ]);

  assert.equal(checkoutSrc.includes('<header'), false);
  assert.equal(accountSrc.includes('lg:hidden fixed bottom-0'), false);
  assert.match(accountSrc, /aria-label="Account sections"/);
  assert.equal(cartSrc.includes('if (confirm('), false);
  assert.equal(cartSrc.includes('Fake payment icons'), false);
  assert.equal(wishlistSrc.includes('if (confirm('), false);
  assert.match(wishlistSrc, /grid-cols-2/);
  assert.equal(trackSrc.includes('window.location.href'), false);
  assert.match(trackSrc, /<Link href="\/track"/);
  assert.equal(blogSrc.includes('Compare Bluetooth speakers'), false);
  assert.match(blogSrc, /Explore \{guideCategory\.name\}/);
  assert.match(layoutSrc, /chatSettings\.search_placeholder/);
  assert.match(layoutSrc, /newsletterFeedback/);
});
