import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function collectText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children);
}

async function mountProductCard(props, settings = {}) {
  const filename = new URL('../../resources/js/Components/Storefront/ProductCard.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const posts = [];
  const variantModalCalls = [];
  const codModalCalls = [];
  const prefetched = [];

  const ctx = vm.createContext({
    React,
    useState,
    useEffect,
    window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, setTimeout: () => 0 },
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    usePage: () => ({ props: { cartItems: [], app: { currency_symbol: '৳', settings } } }),
    router: {
      post: (url, data, opts) => {
        posts.push({ url, data });
        opts?.onSuccess?.();
        opts?.onFinish?.();
      },
      visit: () => {},
    },
    money: v => `৳${v}`,
    imageUrl: p => p || '/placeholder.png',
    PulseHeart: () => null,
    subscribeWishlist: () => () => {},
    toggleWishlistItem: () => true,
    ProductAvailability: () => null,
    trackAddToCart: () => {},
    productAvailability: p => ({
      canOrder: Boolean(p.allow_backorder || Number(p.stock_quantity || 0) > 0),
    }),
    prefetchProductVariants: (p) => prefetched.push(p.id),
    QuickVariantModal: (modalProps) => {
      variantModalCalls.push(modalProps);
      return React.createElement('div', { 'data-quick-variant': modalProps.actionMode });
    },
    CodOrderModal: (codProps) => {
      codModalCalls.push(codProps);
      return React.createElement('div', { 'data-cod-modal': codProps.variant || 'simple' });
    },
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductCard;`, ctx);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(ctx.Component, props));
  });

  return {
    renderer,
    posts,
    variantModalCalls,
    codModalCalls,
    prefetched,
    async unmount() {
      await act(async () => renderer.unmount());
    },
  };
}

test('ProductCard renders Add to Cart, Order Now, and Details for simple products and executes 1-click actions', async () => {
  const simpleProduct = {
    id: 10,
    name: 'Classic Mug',
    slug: 'classic-mug',
    url_key: 'classic-mug-10',
    regular_price: 450,
    stock_quantity: 5,
    variants_exists: false,
  };

  const quick = await mountProductCard({ product: simpleProduct }, { product_card_order_now_mode: 'quick_cod' });
  const buttons = quick.renderer.root.findAllByType('button');
  const links = quick.renderer.root.findAllByType('a');

  const addBtn = buttons.find(b => collectText(b).includes('Add to Cart'));
  const orderBtn = buttons.find(b => collectText(b).includes('Order Now'));
  const detailsLink = links.find(a => collectText(a).includes('Details') && a.props.href === '/product/classic-mug-10');

  assert.ok(addBtn && !addBtn.props.disabled);
  assert.ok(orderBtn && !orderBtn.props.disabled);
  assert.ok(detailsLink);

  await act(async () => addBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }));
  assert.equal(quick.posts.length, 1);
  assert.equal(quick.posts[0].url, '/cart/add');

  await act(async () => orderBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }));
  assert.equal(quick.codModalCalls.at(-1).open, true);
  assert.equal(quick.codModalCalls.at(-1).variant, null);
  await quick.unmount();

  const checkoutMode = await mountProductCard({ product: simpleProduct }, { product_card_order_now_mode: 'checkout' });
  const orderCheckoutBtn = checkoutMode.renderer.root.findAllByType('button').find(b => collectText(b).includes('Order Now'));
  await act(async () => orderCheckoutBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }));
  assert.equal(checkoutMode.posts[0].url, '/cart/buy-now');
  await checkoutMode.unmount();
});

test('ProductCard opens QuickVariantModal on variable products and keeps Details clickable when out of stock', async () => {
  const variableProduct = {
    id: 22,
    name: 'Luxury Panjabi',
    slug: 'luxury-panjabi',
    url_key: 'luxury-panjabi-22',
    regular_price: 1500,
    stock_quantity: 4,
    variants_exists: true,
  };

  const variable = await mountProductCard({ product: variableProduct });
  const [addBtn, orderBtn] = variable.renderer.root.findAllByType('button');

  await act(async () => addBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }));
  assert.equal(variable.variantModalCalls.at(-1).open, true);
  assert.equal(variable.variantModalCalls.at(-1).actionMode, 'cart');
  assert.equal(variable.prefetched.includes(22), true);

  await act(async () => orderBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }));
  assert.equal(variable.variantModalCalls.at(-1).actionMode, 'order');

  // Completing order inside QuickVariantModal chains smoothly to CodOrderModal
  await act(async () => {
    variable.variantModalCalls.at(-1).onConfirmOrder({
      product: variableProduct,
      variant: 'Color: Black, Size: L',
      qty: 2,
      unitPrice: 1600,
    });
  });
  assert.equal(variable.codModalCalls.at(-1).open, true);
  assert.equal(variable.codModalCalls.at(-1).variant, 'Color: Black, Size: L');
  assert.equal(variable.codModalCalls.at(-1).qty, 2);
  await variable.unmount();

  const outOfStock = await mountProductCard({ product: { ...variableProduct, stock_quantity: 0, allow_backorder: false } });
  const oosButtons = outOfStock.renderer.root.findAllByType('button');
  assert.equal(oosButtons.every(b => b.props.disabled === true), true);
  const detailsLink = outOfStock.renderer.root.findAllByType('a').find(a => collectText(a).includes('Details'));
  assert.ok(detailsLink);
  assert.equal(detailsLink.props.href, '/product/luxury-panjabi-22');
  await outOfStock.unmount();
});

test('ProductCard uses addCartItem JSON helper when present and syncs live alreadyOrdered state without reload', async () => {
  const filename = new URL('../../resources/js/Components/Storefront/ProductCard.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const jsonAdds = [];
  const subscribers = new Set();
  const routerPosts = [];

  const ctx = vm.createContext({
    React,
    useState,
    useEffect,
    window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, setTimeout: () => 0 },
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    usePage: () => ({ props: { cartItems: [], app: { currency_symbol: '৳', settings: {} } } }),
    router: { post: (...args) => routerPosts.push(args), visit: () => {} },
    money: v => `৳${v}`,
    imageUrl: p => p || '/placeholder.png',
    PulseHeart: () => null,
    subscribeWishlist: () => () => {},
    toggleWishlistItem: () => true,
    ProductAvailability: () => null,
    trackAddToCart: () => {},
    productAvailability: () => ({ canOrder: true }),
    subscribeCart: (cb) => {
      subscribers.add(cb);
      return () => subscribers.delete(cb);
    },
    addCartItem: async (payload) => {
      jsonAdds.push(payload);
      subscribers.forEach(cb => cb({ count: 1, subtotal: 450, items: [{ product_id: payload.product_id, qty: 1 }] }));
      return { ok: true };
    },
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductCard;`, ctx);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(ctx.Component, {
      product: { id: 77, name: 'Zero Reload Mug', slug: 'mug-77', regular_price: 450, stock_quantity: 5 },
    }));
  });

  const addBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Add to Cart'));
  await act(async () => addBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }));

  assert.equal(routerPosts.length, 0);
  assert.equal(jsonAdds.length, 1);
  assert.equal(jsonAdds[0].product_id, 77);
  assert.match(collectText(renderer.root), /Already Ordered/);
  await act(async () => renderer.unmount());
});

test('ProductCard eliminates hover-prefetch SSR floods and uses optimisticAddCartItem to close QuickVariantModal instantly', async () => {
  const filename = new URL('../../resources/js/Components/Storefront/ProductCard.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const optimisticCalls = [];
  let resolveRequest;
  const ctx = vm.createContext({
    React,
    useState,
    useEffect,
    window: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, setTimeout: () => 0 },
    Link: ({ href, prefetch, children, ...rest }) => React.createElement('a', { href, 'data-prefetch': prefetch || 'none', ...rest }, children),
    usePage: () => ({ props: { cartItems: [], app: { currency_symbol: '৳', settings: {} } } }),
    router: { post: () => {}, visit: () => {} },
    money: v => `৳${v}`,
    imageUrl: p => p || '/placeholder.png',
    PulseHeart: () => null,
    subscribeWishlist: () => () => {},
    toggleWishlistItem: () => true,
    ProductAvailability: () => null,
    trackAddToCart: () => {},
    productAvailability: () => ({ canOrder: true }),
    prefetchProductVariants: () => {},
    QuickVariantModal: (props) => React.createElement('div', {
      'data-modal-open': String(Boolean(props.open)),
      'data-on-confirm': 'yes',
      onClick: () => props.onConfirmCart({ product: props.product, variant: 'Size: M', qty: 1, unitPrice: 782 }),
    }),
    optimisticAddCartItem: (payload, meta) => {
      optimisticCalls.push({ payload, meta });
      return new Promise(resolve => { resolveRequest = resolve; });
    },
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductCard;`, ctx);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(ctx.Component, {
      product: { id: 88, name: 'Premium Shirt', slug: 'premium-shirt', url_key: 'premium-shirt-88', regular_price: 782, stock_quantity: 5, variants_exists: true },
    }));
  });

  const links = renderer.root.findAllByType('a');
  assert.equal(links.every(a => a.props['data-prefetch'] === 'none'), true);

  const addBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Add to Cart'));
  await act(async () => addBtn.props.onClick({ preventDefault() {}, stopPropagation() {} }));
  const modal = renderer.root.findByProps({ 'data-modal-open': 'true' });

  // Clicking Confirm triggers optimistic add AND closes modal immediately before fetch resolves!
  await act(async () => modal.props.onClick());
  assert.equal(optimisticCalls.length, 1);
  assert.equal(renderer.root.findAllByProps({ 'data-modal-open': 'true' }).length, 0);

  resolveRequest({ ok: true });
  await act(async () => renderer.unmount());
});
