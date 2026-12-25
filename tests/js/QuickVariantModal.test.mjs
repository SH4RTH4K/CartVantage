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

const samplePayload = {
  id: 55,
  name: 'Mens Luxury Panjabi',
  url_key: 'mens-luxury-panjabi-000260',
  regular_price: 1500,
  sale_price: 1200,
  on_sale: true,
  allow_backorder: false,
  available_stock_quantity: 10,
  tracks_variant_stock: true,
  default_image_url: '/img/main.webp',
  groups: [
    {
      name: 'Color',
      options: [
        { id: 1, value: 'Black', color_code: '#111827', image_url: '/img/black.webp', price_delta: 0, stock: 5, in_stock: true },
        { id: 2, value: 'Navy', color_code: '#1e3a8a', image_url: '/img/navy.webp', price_delta: 50, stock: 0, in_stock: false },
      ],
    },
    {
      name: 'Size',
      options: [
        { id: 3, value: 'M', price_delta: 0, stock: 4, in_stock: true },
        { id: 4, value: 'L', price_delta: 100, stock: 3, in_stock: true },
      ],
    },
  ],
};

async function mountQuickVariantModal(props) {
  const filename = new URL('../../resources/js/Components/Storefront/QuickVariantModal.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const ctx = vm.createContext({
    React,
    useEffect,
    useMemo,
    useRef,
    useState,
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    usePage: () => ({ props: { app: { currency_symbol: '৳' } } }),
    imageUrl: p => p || '',
    money: (v, sym = '৳') => `${sym}${v}`,
    useModalAccessibility: () => {},
    getCachedProductVariants: () => samplePayload,
    prefetchProductVariants: async () => samplePayload,
  });

  vm.runInContext(`${code}\nglobalThis.Component = QuickVariantModal;`, ctx);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(ctx.Component, { open: true, product: samplePayload, ...props }));
  });

  return {
    renderer,
    async unmount() {
      await act(async () => renderer.unmount());
    },
  };
}

test('QuickVariantModal requires variant selection, swaps color photo, adjusts price delta & submits', async () => {
  const confirmedCart = [];
  const modal = await mountQuickVariantModal({
    actionMode: 'cart',
    onClose: () => {},
    onConfirmCart: payload => confirmedCart.push(payload),
  });

  const allButtons = modal.renderer.root.findAllByType('button');
  const navyBtn = allButtons.find(b => collectText(b).includes('Navy'));
  const blackBtn = allButtons.find(b => collectText(b).includes('Black'));
  const sizeLBtn = allButtons.find(b => collectText(b).includes('L'));
  const plusBtn = modal.renderer.root.findByProps({ 'aria-label': 'Increase quantity' });
  const form = modal.renderer.root.findByType('form');

  // Black is auto-selected because only 1 Color is in_stock, Navy is disabled (out of stock), Size requires manual pick
  assert.equal(navyBtn.props.disabled, true);
  assert.equal(Boolean(blackBtn), true);

  await act(async () => form.props.onSubmit({ preventDefault() {} }));
  assert.equal(confirmedCart.length, 0);
  assert.match(collectText(modal.renderer.root), /Please choose Size first/);

  await act(async () => blackBtn.props.onClick());
  const previewImg = modal.renderer.root.findAllByType('img').find(img => img.props.src === '/img/black.webp');
  assert.ok(previewImg);

  await act(async () => sizeLBtn.props.onClick());
  assert.match(collectText(modal.renderer.root), /৳1300/);

  await act(async () => plusBtn.props.onClick());
  await act(async () => form.props.onSubmit({ preventDefault() {} }));

  assert.equal(confirmedCart.length, 1);
  assert.equal(confirmedCart[0].variant, 'Color: Black, Size: L');
  assert.equal(confirmedCart[0].qty, 2);
  assert.equal(confirmedCart[0].unitPrice, 1300);

  await modal.unmount();
});
