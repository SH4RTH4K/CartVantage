import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';
import { orderQuantityLimit } from '../../resources/js/lib/productAvailability.js';
import {
  DEFAULT_PAYMENT_METHODS,
  PAYMENT_FIELD_CONFIG,
  addProductToCart,
  calculateCashChange,
  changeCartItemVariant,
  updateCartItemQty,
} from '../../resources/js/lib/posOrderHelper.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = { open() {}, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };

const productWithVariants = {
  id: 101,
  name: 'Canvas Sneaker',
  sku: 'SNK-101',
  price: 1000,
  stock_quantity: 12,
  sourced_stock_quantity: 0,
  allow_backorder: false,
  tracks_variant_stock: true,
  variants: [
    { id: 1, label: 'Size: M', price_delta: 200, stock: 5 },
    { id: 2, label: 'Size: L', price_delta: 300, stock: 4 },
  ],
};

test('posOrderHelper preserves base price across variant switches and merges duplicate lines', () => {
  const firstAdd = addProductToCart([], productWithVariants);
  assert.equal(firstAdd.error, '');
  assert.equal(firstAdd.items[0].price, 1200);
  assert.equal(firstAdd.items[0].price_base, 1000);

  // Switch first line from Size: M (+200) -> Size: L (+300): price must become 1300, NOT 1500
  const switched = changeCartItemVariant(firstAdd.items, '101::Size: M', 'Size: L');
  assert.equal(switched.error, '');
  assert.equal(switched.items[0].price, 1300);
  assert.equal(switched.items[0].lineKey, '101::Size: L');

  // Add Size: M again so both lines exist, then switch Size: M -> Size: L to merge cleanly
  const secondAdd = addProductToCart(switched.items, productWithVariants);
  assert.equal(secondAdd.items.length, 2);
  const merged = changeCartItemVariant(secondAdd.items, '101::Size: M', 'Size: L');
  assert.equal(merged.error, '');
  assert.equal(merged.items.length, 1);
  assert.equal(merged.items[0].qty, 2);
  assert.equal(merged.items[0].lineKey, '101::Size: L');

  // Cannot exceed variant stock
  const overLimit = updateCartItemQty(merged.items, '101::Size: L', 5);
  assert.match(overLimit.error, /available stock \(4\)/);
});

test('calculateCashChange computes exact change due and remaining shortfall', () => {
  assert.deepEqual(calculateCashChange(1200, ''), { hasInput: false, received: 0, changeDue: 0, shortfall: 0 });
  assert.deepEqual(calculateCashChange(1200, '2000'), { hasInput: true, received: 2000, changeDue: 800, shortfall: 0 });
  assert.deepEqual(calculateCashChange(1200, '1000'), { hasInput: true, received: 1000, changeDue: 0, shortfall: 200 });
});

async function mountCreatePage(props = {}) {
  const filename = new URL('../../resources/js/Pages/Admin/Orders/Create.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace('export default function OrderCreate', 'function OrderCreate');
  const transformed = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  function mockUseForm(initial) {
    const [data, setFormData] = useState(initial);
    const setData = (keyOrFn, val) => {
      if (typeof keyOrFn === 'function') {
        setFormData(curr => keyOrFn(curr));
      } else {
        setFormData(curr => ({ ...curr, [keyOrFn]: val }));
      }
    };
    return { data, setData, post: () => {}, processing: false, errors: {} };
  }

  const context = vm.createContext({
    React,
    useState,
    useEffect,
    useRef,
    router: { reload() {} },
    useForm: mockUseForm,
    usePage: () => ({ props: { flash: {}, auth: { user: { role: 'admin', is_super_admin: true } } } }),
    Head: () => null,
    Link: ({ children, ...rest }) => React.createElement('a', rest, children),
    AdminLayout: ({ children }) => React.createElement('div', {}, children),
    DEFAULT_PAYMENT_METHODS,
    PAYMENT_FIELD_CONFIG,
    addProductToCart,
    calculateCashChange,
    changeCartItemVariant,
    updateCartItemQty,
    orderQuantityLimit,
    window: globalThis.window,
    document: { addEventListener() {}, removeEventListener() {} },
    URLSearchParams: globalThis.URLSearchParams,
    fetch: props.fetch || (async () => ({ json: async () => [] })),
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  });

  vm.runInContext(`${transformed.code}\nglobalThis.Component = OrderCreate;`, context);
  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      initialProducts: [productWithVariants],
      paymentMethods: DEFAULT_PAYMENT_METHODS,
      ...props,
    }));
  });
  return {
    renderer,
    close: async () => { await act(async () => renderer.unmount()); },
  };
}

test('OrderCreate renders Card, Bank, Other, Cash calculator, and Enter-to-add SKU search', async () => {
  const app = await mountCreatePage();
  try {
    const methodGroup = app.renderer.root.findByProps({ role: 'group', 'aria-label': 'Payment method' });
    const methodLabels = methodGroup.findAllByType('button').map(b => b.children.join(''));
    assert.deepEqual(methodLabels, ['COD', 'Cash', 'Card', 'Bank', 'bKash', 'Nagad', 'Rocket', 'Other']);

    // Select Card -> marks Verified and displays Approval / Auth Code + Card Last 4
    const cardBtn = methodGroup.findAllByType('button').find(b => b.children.join('') === 'Card');
    await act(async () => cardBtn.props.onClick());
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Payment Status' }).props.value, 'verified');
    assert.match(JSON.stringify(app.renderer.toJSON()), /Approval \/ Auth Code/);

    // Select Bank -> defaults Pending and displays Bank Ref / Transfer ID
    const bankBtn = methodGroup.findAllByType('button').find(b => b.children.join('') === 'Bank');
    await act(async () => bankBtn.props.onClick());
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Payment Status' }).props.value, 'pending');
    assert.match(JSON.stringify(app.renderer.toJSON()), /Bank Ref \/ Transfer ID/);

    // Select Other -> displays Payment Reference & Method / Channel Name
    const otherBtn = methodGroup.findAllByType('button').find(b => b.children.join('') === 'Other');
    await act(async () => otherBtn.props.onClick());
    assert.match(JSON.stringify(app.renderer.toJSON()), /Method \/ Channel Name/);

    // Select Cash -> renders Cash Received (Counter) calculator
    const cashBtn = methodGroup.findAllByType('button').find(b => b.children.join('') === 'Cash');
    await act(async () => cashBtn.props.onClick());
    assert.match(JSON.stringify(app.renderer.toJSON()), /Cash Received \(Counter\)/);

    // Search exact SKU + Enter adds product directly to cart
    const searchInput = app.renderer.root.findByProps({ placeholder: 'Scan barcode / enter SKU or search product name...' });
    await act(async () => searchInput.props.onChange({ target: { value: 'snk-101' } }));
    await act(async () => searchInput.props.onKeyDown({ key: 'Enter', preventDefault() {} }));
    assert.match(JSON.stringify(app.renderer.toJSON()), /Canvas Sneaker/);
  } finally {
    await app.close();
  }
});

test('addProductToCart skips sold-out first variant and selects first in-stock variant cleanly', () => {
  const mixedVariantProduct = {
    ...productWithVariants,
    variants: [
      { id: 1, label: 'Size: S', price_delta: 0, stock: 0 },
      { id: 2, label: 'Size: L', price_delta: 300, stock: 4 },
    ],
  };

  const added = addProductToCart([], mixedVariantProduct);
  assert.equal(added.error, '');
  assert.equal(added.items.length, 1);
  assert.equal(added.items[0].variant, 'Size: L');
  assert.equal(added.items[0].price, 1300);
});

test('OrderCreate respects canViewInvoice=false, supports customer lookup overwrite, and renders direct quantity input', async () => {
  const app = await mountCreatePage({
    canViewInvoice: false,
    canExecute: true,
    bdcourierConfigured: true,
    fetch: async (target) => {
      if (String(target).includes('customer-lookup')) {
        return {
          json: async () => ({
            found: true,
            phone: '01755667788',
            name: 'Nadia Karim',
            email: 'nadia@example.test',
            shipping_address: 'Banani Road 11',
            city: 'Dhaka',
            postal_code: '1213',
            is_blocked: true,
            orders_count: 3,
            delivered_count: 1,
            cancelled_count: 2,
            bdcourier: { success_ratio: 33, risk_level: 'high' },
          }),
        };
      }
      return { json: async () => [] };
    },
  });

  try {
    // Invoice options hidden when user lacks invoices.view
    const afterSelect = app.renderer.root.findByProps({ 'aria-label': 'After Creating Action' });
    assert.equal(afterSelect.findAllByProps({ value: 'invoice' }).length, 0);
    assert.equal(afterSelect.findAllByProps({ value: 'stay_invoice' }).length, 0);

    // Apply Walk-in POS preset -> name becomes Walk-in Customer
    const walkInBtn = app.renderer.root.findAllByType('button').find(b => b.children.join('') === 'Walk-in POS Preset');
    await act(async () => walkInBtn.props.onClick());

    // Customer Lookup replaces "Walk-in Customer" with returning customer & displays blocked/history warnings
    const phoneInput = app.renderer.root.findByProps({ placeholder: '01XXXXXXXXX' });
    await act(async () => phoneInput.props.onChange({ target: { value: '01755667788' } }));
    const lookupBtn = app.renderer.root.findAllByType('button').find(b => b.children.join('') === 'Lookup');
    await act(async () => lookupBtn.props.onClick());
    assert.equal(app.renderer.root.findByProps({ placeholder: 'Customer Name' }).props.value, 'Nadia Karim');
    const jsonAfterLookup = JSON.stringify(app.renderer.toJSON());
    assert.ok(jsonAfterLookup.includes('BLOCKED PHONE'));
    assert.ok(jsonAfterLookup.includes('3 orders (1 delivered, 2 cancelled)'));

    // Direct quantity input works alongside SKU display
    const searchInput = app.renderer.root.findByProps({ placeholder: 'Scan barcode / enter SKU or search product name...' });
    await act(async () => searchInput.props.onChange({ target: { value: 'snk-101' } }));
    await act(async () => searchInput.props.onKeyDown({ key: 'Enter', preventDefault() {} }));
    const qtyInput = app.renderer.root.findByProps({ 'aria-label': 'Quantity for Canvas Sneaker' });
    assert.equal(qtyInput.props.value, 1);
    await act(async () => qtyInput.props.onChange({ target: { value: '3' } }));
    assert.equal(app.renderer.root.findByProps({ 'aria-label': 'Quantity for Canvas Sneaker' }).props.value, 3);
  } finally {
    await app.close();
  }
});
