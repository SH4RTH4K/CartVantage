import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

test('cartStore performs JSON add/update/remove without X-Inertia, flushes router prefetch cache & notifies subscribers', async () => {
  const filename = new URL('../../resources/js/lib/cartStore.js', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const source = raw
    .replace(/^import .*;\r?\n/gm, '')
    .replaceAll('export function', 'function')
    .replaceAll('export async function', 'async function');

  const fetchCalls = [];
  const flushed = [];
  const events = [];
  let responseQueue = [
    {
      status: 200,
      ok: true,
      body: {
        ok: true,
        message: 'Added "Classic Mug" to cart.',
        cart: {
          count: 3,
          subtotal: 1350,
          items: [{ key: '10|', product_id: 10, name: 'Classic Mug', qty: 3, unit_price: 450, line_total: 1350 }],
        },
      },
    },
    {
      status: 422,
      ok: false,
      body: { ok: false, errors: { variant: ['Please select Size first.'] } },
    },
    {
      status: 419,
      ok: false,
      body: null,
    },
  ];

  const listeners = new Map();
  class MockCustomEvent {
    constructor(name, init) {
      this.type = name;
      this.detail = init?.detail || {};
    }
  }

  const ctx = vm.createContext({
    router: { flushAll: () => flushed.push(true) },
    document: { querySelector: () => ({ getAttribute: () => 'csrf-token-xyz' }) },
    CustomEvent: MockCustomEvent,
    window: {
      CustomEvent: MockCustomEvent,
      addEventListener: (name, fn) => {
        if (!listeners.has(name)) listeners.set(name, new Set());
        listeners.get(name).add(fn);
      },
      removeEventListener: (name, fn) => listeners.get(name)?.delete(fn),
      dispatchEvent: (ev) => {
        events.push(ev);
        listeners.get(ev.type)?.forEach(fn => fn(ev));
      },
    },
    fetch: async (url, options) => {
      fetchCalls.push({ url, options });
      const next = responseQueue.shift();
      return {
        status: next.status,
        ok: next.ok,
        json: async () => next.body,
      };
    },
  });

  vm.runInContext(
    `${source}\nglobalThis.cartApi = { syncCartFromProps, getCartState, subscribeCart, addCartItem, optimisticAddCartItem, updateCartItem, removeCartItem };`,
    ctx,
  );

  const observed = [];
  const unsubscribe = ctx.cartApi.subscribeCart(state => observed.push(state.count));

  ctx.cartApi.syncCartFromProps({ count: 1, subtotal: 450, items: [{ key: '10|', product_id: 10, qty: 1 }] });
  assert.equal(ctx.cartApi.getCartState().count, 1);

  const res = await ctx.cartApi.addCartItem({ product_id: 10, qty: 2 });
  assert.equal(res.ok, true);
  assert.equal(fetchCalls[0].url, '/cart/add');
  assert.equal(fetchCalls[0].options.headers['X-Inertia'], undefined);
  assert.equal(fetchCalls[0].options.headers['X-CSRF-TOKEN'], 'csrf-token-xyz');
  assert.equal(ctx.cartApi.getCartState().count, 3);
  assert.equal(flushed.length, 1);
  assert.equal(observed.at(-1), 3);
  assert.ok(events.some(e => e.type === 'cart:added' && e.detail.count === 3));

  await assert.rejects(() => ctx.cartApi.addCartItem({ product_id: 99, qty: 1 }), err => {
    assert.equal(err.status, 422);
    assert.equal(err.message, 'Please select Size first.');
    return true;
  });

  await assert.rejects(() => ctx.cartApi.updateCartItem('10|', 5), err => {
    assert.equal(err.status, 419);
    assert.match(err.message, /session expired/i);
    return true;
  });

  unsubscribe();
});

test('QuickVariantModal & CodOrderModal render into document.body portal to prevent card-hover CSS transform blinking', async () => {
  const compile = async (rel, name) => {
    const filename = new URL(rel, import.meta.url);
    const source = (await readFile(filename, 'utf8'))
      .replace(/^import .*;\r?\n/gm, '')
      .replace('export default function', 'function');
    return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
  };

  const quickCode = await compile('../../resources/js/Components/Storefront/QuickVariantModal.jsx', 'QuickVariantModal');
  const codCode = await compile('../../resources/js/Components/Storefront/CodOrderModal.jsx', 'CodOrderModal');

  const portalTargets = [];
  const fakeBody = { nodeName: 'BODY', style: {} };
  const fakeCreatePortal = (node, target) => {
    portalTargets.push(target);
    return React.createElement('div', { 'data-portal-body': true }, node);
  };

  const baseCtx = vm.createContext({
    React,
    useEffect,
    useMemo,
    useRef,
    useState,
    createPortal: fakeCreatePortal,
    document: { body: fakeBody, documentElement: { style: {} }, querySelector: () => null },
    window: { addEventListener() {}, removeEventListener() {}, setTimeout: () => 0, clearTimeout() {} },
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    usePage: () => ({ props: { app: { currency_symbol: '৳', settings: {} }, auth: {} } }),
    router: { post: () => {} },
    imageUrl: p => p || '',
    money: (v, s = '৳') => `${s}${v}`,
    useModalAccessibility: () => {},
    trackInitiateCheckout: () => {},
    ProductAvailability: () => null,
    orderQuantityLimit: () => 5,
    productAvailability: () => ({ canOrder: true, isOutOfStock: false, stock: 5 }),
    getCachedProductVariants: () => ({ id: 1, name: 'Test Shirt', groups: [], regular_price: 500, available_stock_quantity: 5 }),
    prefetchProductVariants: async () => null,
  });

  vm.runInContext(`${quickCode}\n${codCode}\nglobalThis.Modals = { QuickVariantModal, CodOrderModal };`, baseCtx);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(Fragment, null,
      React.createElement(baseCtx.Modals.QuickVariantModal, {
        open: true,
        product: { id: 1, name: 'Test Shirt', regular_price: 500 },
        onClose: () => {},
      }),
      React.createElement(baseCtx.Modals.CodOrderModal, {
        open: true,
        product: { id: 2, name: 'Test Pants', regular_price: 700, stock_quantity: 3 },
        onClose: () => {},
      }),
    ));
  });

  assert.ok(portalTargets.length >= 2);
  assert.equal(portalTargets.every(target => target === fakeBody), true);
  assert.equal(renderer.root.findAllByProps({ 'data-portal-body': true }).length, 2);
  await act(async () => renderer.unmount());
});

test('optimisticAddCartItem updates corner count instantly and rolls back cleanly on 422 or abort timeout', async () => {
  const filename = new URL('../../resources/js/lib/cartStore.js', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const source = raw
    .replace(/^import .*;\r?\n/gm, '')
    .replaceAll('export function', 'function')
    .replaceAll('export async function', 'async function');

  const events = [];
  let mode = 'success';
  class MockCustomEvent {
    constructor(name, init) {
      this.type = name;
      this.detail = init?.detail || {};
    }
  }
  class MockAbortController {
    constructor() {
      this.signal = { aborted: false };
    }
    abort() {
      this.signal.aborted = true;
    }
  }

  const ctx = vm.createContext({
    router: { flushAll: () => {} },
    document: { querySelector: () => ({ getAttribute: () => 'csrf-opt' }) },
    AbortController: MockAbortController,
    setTimeout: (fn) => {
      if (mode === 'timeout') fn();
      return 1;
    },
    clearTimeout: () => {},
    CustomEvent: MockCustomEvent,
    window: {
      CustomEvent: MockCustomEvent,
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: (ev) => events.push(ev),
    },
    fetch: async (_url, opts) => {
      if (opts?.signal?.aborted) {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        throw err;
      }
      if (mode === 'reject422') {
        return {
          status: 422,
          ok: false,
          json: async () => ({ ok: false, errors: { cart: ['Only 1 available.'] } }),
        };
      }
      return {
        status: 200,
        ok: true,
        json: async () => ({
          ok: true,
          message: 'Added',
          cart: {
            count: 2,
            subtotal: 1564,
            items: [{ key: '5|Size: S', product_id: 5, name: 'Half Shirt', qty: 2, unit_price: 782, line_total: 1564 }],
          },
        }),
      };
    },
  });

  vm.runInContext(`${source}\nglobalThis.optApi = { syncCartFromProps, getCartState, optimisticAddCartItem };`, ctx);
  ctx.optApi.syncCartFromProps({
    count: 1,
    subtotal: 782,
    items: [{ key: '5|Size: S', product_id: 5, name: 'Half Shirt', qty: 1, unit_price: 782, line_total: 782 }],
  });

  // 1. Instant optimistic success + server reconcile
  const p = ctx.optApi.optimisticAddCartItem(
    { product_id: 5, qty: 1, variant: 'Size: S' },
    { product: { id: 5, name: 'Half Shirt', regular_price: 782 }, unitPrice: 782 },
  );
  assert.equal(ctx.optApi.getCartState().count, 2);
  assert.ok(events.some(e => e.type === 'cart:added' && e.detail.optimistic === true && e.detail.count === 2));
  await p;
  assert.equal(ctx.optApi.getCartState().count, 2);

  // 2. Server 422 rejection rolls back to 2 and emits cart:error
  mode = 'reject422';
  await assert.rejects(
    () => ctx.optApi.optimisticAddCartItem(
      { product_id: 5, qty: 3, variant: 'Size: S' },
      { product: { id: 5, name: 'Half Shirt', regular_price: 782 }, unitPrice: 782 },
    ),
    err => err.status === 422,
  );
  assert.equal(ctx.optApi.getCartState().count, 2);
  assert.ok(events.some(e => e.type === 'cart:error' && /Only 1 available/.test(e.detail.message)));

  // 3. Request timeout rolls back cleanly with status 408
  mode = 'timeout';
  await assert.rejects(
    () => ctx.optApi.optimisticAddCartItem(
      { product_id: 9, qty: 1 },
      { product: { id: 9, name: 'Timeout Item', regular_price: 100 }, unitPrice: 100 },
    ),
    err => err.status === 408,
  );
  assert.equal(ctx.optApi.getCartState().count, 2);
});
