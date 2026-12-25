import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function loadProductCta(formErrors = {}) {
  const filename = new URL('../../resources/js/Pages/Admin/ProductCta.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const calls = [];
  function fakeUseForm(initial) {
    const [data, setDataState] = useState(typeof initial === 'function' ? initial() : initial);
    const setData = (k, v) => {
      if (typeof k === 'object' && k !== null) {
        setDataState(k);
        return;
      }
      setDataState(prev => ({ ...prev, [k]: v }));
    };
    return {
      data,
      setData,
      put: (url, opts) => calls.push({ url, data: { ...data }, opts }),
      processing: false,
      errors: formErrors,
      recentlySuccessful: false,
    };
  }

  const context = vm.createContext({
    React,
    useEffect,
    useState,
    useForm: fakeUseForm,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
    window: {},
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductCta;`, context);
  return { Component: context.Component, calls };
}

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node.children)) return node.children.map(collectText).join(' ');
  return '';
}

test('product cta hides save/reset, disables inputs, and shows global COD alert in read-only mode', async () => {
  const { Component } = await loadProductCta();
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        settings: {},
        codPaymentEnabled: false,
        canEdit: false,
        canViewSettings: true,
      }));
    });

    const text = collectText(renderer.root);
    assert.match(text, /Read-only view/);
    assert.match(text, /Cash on Delivery payment method is currently disabled/);

    const hrefs = renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(hrefs.includes('/admin/settings'), true);

    const buttons = renderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttons.includes('Save All Changes'), false);
    assert.equal(buttons.includes('Reset Defaults'), false);

    const inputs = renderer.root.findAllByType('input');
    assert.equal(inputs.every(i => i.props.disabled === true), true);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('product cta renders validation errors, filters sections, resets defaults, and submits PUT', async () => {
  const { Component, calls } = await loadProductCta({
    product_page_cod_bg_color: 'Enter a valid #RRGGBB hex color or valid phone digits.',
  });
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        settings: { product_card_buy_text: 'Custom Buy' },
        codPaymentEnabled: true,
        canEdit: true,
        canViewSettings: true,
      }));
    });

    const text = collectText(renderer.root);
    assert.match(text, /Enter a valid #RRGGBB hex color or valid phone digits\./);

    // Filter to WhatsApp section only -> hides COD section header
    const waTab = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'WhatsApp');
    assert.ok(waTab);
    await act(async () => {
      waTab.props.onClick();
    });
    assert.equal(collectText(renderer.root).includes('Cash on Delivery (COD) Quick Order Button'), false);
    assert.equal(collectText(renderer.root).includes('WhatsApp Order Button'), true);

    // Reset Defaults -> restores product_card_buy_text to 'Order Now'
    const resetBtn = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Reset Defaults');
    await act(async () => {
      resetBtn.props.onClick();
    });

    const saveBtn = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Save All Changes');
    await act(async () => {
      saveBtn.props.onClick();
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/admin/product-button');
    assert.equal(calls[0].data.product_card_buy_text, 'Order Now');
    assert.equal(calls[0].data.product_card_options_text, 'Order Now');
    assert.equal(calls[0].data.product_card_add_cart_text, 'Add to Cart');
    assert.equal(calls[0].data.product_card_add_cart_behavior, 'toast_badge');
    assert.equal(calls[0].data.product_card_details_text, 'Details');
    assert.equal(calls[0].data.product_card_order_now_mode, 'quick_cod');

    // Card section displays all 3 button configuration controls and live preview
    const cardTab = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Product Card');
    assert.ok(cardTab);
    await act(async () => {
      cardTab.props.onClick();
    });
    const cardText = collectText(renderer.root);
    assert.match(cardText, /Show Add to Cart Button/);
    assert.match(cardText, /Add to Cart Feedback \(No Reload\)/);
    assert.match(cardText, /Show Order Now Button/);
    assert.match(cardText, /Show Details Button/);
    assert.match(cardText, /Order Now Behavior/);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});
