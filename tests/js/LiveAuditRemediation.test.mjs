import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function collectText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children);
}

test('Track.jsx imports Link and renders lookup result cleanly without ReferenceError', async () => {
  const filename = new URL('../../resources/js/Pages/Storefront/Track.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  assert.match(raw, /import\s*\{[^}]*\bLink\b[^}]*\}\s*from\s*'@inertiajs\/react'/);

  const codeSource = raw.replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
  const { code } = await transformWithOxc(codeSource, filename.pathname, { jsx: { runtime: 'classic' } });

  const context = vm.createContext({
    React,
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    SourcingNotice: () => null,
    imageUrl: p => p || '',
    usePage: () => ({ props: { app: { name: 'TAQI LIFE' } } }),
    useForm: () => ({ data: { order_number: '', phone: '' }, setData() {}, post() {}, processing: false, errors: {} }),
  });

  vm.runInContext(`${code}\nglobalThis.Component = TrackPage;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      order: {
        order_number: 'ORD-261208-0001',
        created_at: '2026-12-08T00:00:00Z',
        status: 'confirmed',
        subtotal: 1200,
        shipping_charge: 60,
        total: 1260,
        items: [],
      },
    }));
  });

  const links = renderer.root.findAllByType('a').map(a => a.props.href);
  assert.equal(links.includes('/track'), true);

  await act(async () => renderer.unmount());
});

test('OrderConfirmation.jsx renders signed invoiceUrl, masked banking fields, and pickup zone label', async () => {
  const filename = new URL('../../resources/js/Pages/Storefront/OrderConfirmation.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const codeSource = raw.replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
  const { code } = await transformWithOxc(codeSource, filename.pathname, { jsx: { runtime: 'classic' } });

  const context = vm.createContext({
    React,
    useEffect,
    useState,
    setTimeout: () => 1,
    clearTimeout() {},
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    SourcingNotice: () => null,
    Confetti: () => null,
    useWindowSize: () => ({ width: 1024, height: 768 }),
    trackPurchase: () => {},
    money: v => `৳${v}`,
    usePage: () => ({ props: { app: { settings: { cod_delivery_upfront: false, ship_pickup_label: 'Dhaka Pickup Hub' } } } }),
  });

  vm.runInContext(`${code}\nglobalThis.Component = OrderConfirmationPage;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      invoiceUrl: 'https://shop.test/order/ORD-1/invoice?token=abc',
      order: {
        order_number: 'ORD-1',
        created_at: '2026-12-08T00:00:00Z',
        shipping_zone: 'pickup',
        payment_method: 'bkash',
        payment_sender_masked: '017*****344',
        payment_txn_masked: 'TX***99',
        payment_status: 'pending',
        subtotal: 500,
        shipping_charge: 0,
        total: 500,
        items: [],
      },
    }));
  });

  const text = collectText(renderer.toJSON());
  assert.match(text, /Dhaka Pickup Hub/);
  assert.match(text, /017\*\*\*\*\*344/);
  assert.match(text, /TX\*\*\*99/);
  assert.equal(text.includes('undefined'), false);

  const invoiceLink = renderer.root.findAllByType('a').find(a => collectText(a).includes('Print / Download Invoice'));
  assert.equal(invoiceLink.props.href, 'https://shop.test/order/ORD-1/invoice?token=abc');

  await act(async () => renderer.unmount());
});

test('imageUrl preserves /media/ and app.css avoids oval dropdown clipping + low contrast', async () => {
  const [utilsSrc, appCss, consentBlade, landingBlade, layoutSrc, shopSrc] = await Promise.all([
    readFile(new URL('../../resources/js/lib/utils.js', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/css/storefront-base.css', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/views/partials/meta-pixel-consent.blade.php', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/views/landing/product.blade.php', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Layouts/StorefrontLayout.jsx', import.meta.url), 'utf8'),
    readFile(new URL('../../resources/js/Pages/Storefront/Shop.jsx', import.meta.url), 'utf8'),
  ]);

  const utilsContext = vm.createContext({ window: {}, encodeURIComponent });
  vm.runInContext(`${utilsSrc.replace(/^export /gm, '')}\nglobalThis.imageUrl = imageUrl;`, utilsContext);
  assert.equal(utilsContext.imageUrl('/media/product/10176/320', 'Speaker'), '/media/product/10176/320');
  assert.equal(utilsContext.imageUrl('products/abc.jpg', 'Speaker'), '/storage/products/abc.jpg');

  assert.match(appCss, /\.storefront-header-area form > div:first-child/);
  assert.match(appCss, /#c83e0b/);
  assert.match(consentBlade, /left:\s*14px;\s*right:\s*auto/);
  assert.match(consentBlade, /z-index:\s*40/);
  assert.equal(landingBlade.includes('>HH<'), false);
  assert.match(landingBlade, /id="timerHours"/);
  assert.match(landingBlade, /value="pickup"/);
  assert.match(layoutSrc, /newsletter\/subscribe/);
  assert.match(layoutSrc, /props\.errors\?\.cart/);
  assert.match(shopSrc, /key=\{urlQueryString \|\| 't2-clean'\}/);
  assert.match(shopSrc, /value="discount"/);
});

test('Product.jsx enforces selected variant stock and guards empty callNumber / category slug', async () => {
  const filename = new URL('../../resources/js/Pages/Storefront/Product.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const codeSource = raw.replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
  const { code } = await transformWithOxc(codeSource, filename.pathname, { jsx: { runtime: 'classic' } });

  const context = vm.createContext({
    React,
    useEffect,
    useMemo,
    useRef,
    useState,
    Head: () => null,
    Link: ({ href, children, ...props }) => React.createElement('a', { href, ...props }, children),
    router: { post() {}, get() {} },
    useForm: (init) => ({ data: init, setData() {}, post() {}, processing: false, errors: {}, reset() {} }),
    usePage: () => ({
      props: {
        errors: {},
        app: {
          settings: {
            storefront_template: 'template-2',
            product_page_call_enabled: true,
            product_page_call_number: '',
            call_number: '',
            contact_phone: '',
          },
        },
      },
    }),
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: () => null,
    CodOrderModal: () => null,
    ProductAvailability: ({ product }) => React.createElement('span', null, product.availability_label || 'In Stock'),
    ProductRating: () => null,
    ProductShareButton: () => null,
    productAvailability: (p) => ({ canOrder: p.can_order ?? (Number(p.stock_quantity || 0) > 0), stock: Number(p.available_stock_quantity ?? p.stock_quantity ?? 0) }),
    money: v => `৳${v}`,
    imageUrl: p => p || '',
    whatsappNumber: p => p || '',
    trackViewItem: () => {},
    trackAddToCart: () => {},
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductPage;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      product: {
        id: 55,
        name: 'Trackable Jacket',
        slug: 'trackable-jacket',
        regular_price: 1500,
        stock_quantity: 5,
        allow_backorder: false,
        category: null,
        images: [],
      },
      variantGroups: [
        {
          name: 'Size',
          options: [
            { id: 1, value: 'Medium', stock: 0, price_delta: 0 },
            { id: 2, value: 'Large', stock: 5, price_delta: 0 },
          ],
        },
      ],
      related: [{ id: 99, name: 'Other Jacket' }],
      reviews: { total: 0, data: [] },
      auth: { user: null },
      seo: {},
    }));
  });

  // Automatically defaulted to in-stock "Large" instead of sold-out "Medium"
  const addBtnBefore = renderer.root.findAllByType('button').find(b => collectText(b).includes('ADD TO CART'));
  assert.equal(addBtnBefore.props.disabled, false);

  // Clicking sold-out "Medium" disables ADD TO CART button immediately
  const mediumBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Medium'));
  await act(async () => {
    mediumBtn.props.onClick();
  });
  const addBtnAfter = renderer.root.findAllByType('button').find(b => collectText(b).includes('ADD TO CART'));
  assert.equal(addBtnAfter.props.disabled, true);

  // Never emits broken tel: or /category/undefined links
  const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
  assert.equal(hrefs.includes('tel:'), false);
  assert.equal(hrefs.includes('/category/undefined'), false);

  await act(async () => renderer.unmount());
});
