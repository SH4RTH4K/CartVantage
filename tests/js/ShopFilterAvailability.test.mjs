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
  assert.match(consentBlade, /right:\s*92px/);
});
