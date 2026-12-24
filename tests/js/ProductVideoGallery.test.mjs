import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { useForm, router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';
import { fileToBase64, imageUrl, optimizeImageUpload } from '../../resources/js/lib/utils.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function collectText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children);
}

async function mountProductPage(template, productOverrides = {}) {
  const filename = new URL('../../resources/js/Pages/Storefront/Product.jsx', import.meta.url);
  const raw = await readFile(filename, 'utf8');
  const codeSource = raw
    .replace(/^import .*;\r?\n/gm, '')
    .replace('const LazyCodOrderModal =', 'const CodOrderModal = () => null; const LazyCodOrderModal =')
    .replace('export default function', 'function');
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
            storefront_template: template,
            product_page_hover_zoom_enabled: true,
            product_page_lightbox_enabled: true,
            product_page_zoom_scale: '2.5',
          },
        },
      },
    }),
    window: {
      location: { origin: 'http://127.0.0.1:8000', pathname: '/product/export-brand-summer-t-shirt-white-7104' },
      matchMedia: (q) => ({ matches: q.includes('hover: hover') }),
      setTimeout: () => 0,
      clearTimeout() {},
      addEventListener() {},
      removeEventListener() {},
    },
    URL: globalThis.URL,
    document: { activeElement: null },
    StorefrontLayout: ({ children }) => React.createElement('div', null, children),
    ProductCard: () => null,
    CodOrderModal: () => null,
    ProductAvailability: ({ product }) => React.createElement('span', null, product.availability_label || 'In Stock'),
    ProductRating: () => null,
    ProductShareButton: () => null,
    PulseHeart: () => null,
    subscribeWishlist: () => () => {},
    toggleWishlistItem: () => true,
    productAvailability: (p) => ({ canOrder: p.can_order ?? true, stock: Number(p.stock_quantity || 10) }),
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
        id: 1053,
        name: 'Export Brand Summer T-Shirt White',
        slug: 'export-brand-summer-t-shirt-white',
        sku: '7104',
        regular_price: 450,
        sale_price: 414,
        stock_quantity: 16,
        allow_backorder: false,
        category: { id: 1, name: 'Apparel', slug: 'apparel' },
        images: [
          { id: 3414, path: 'uploads/products/shirt-white.webp', is_primary: true },
        ],
        youtube_video_url: 'https://youtu.be/dQw4w9WgXcQ',
        video_path: 'uploads/products/videos/demo.mp4',
        video_url: '/uploads/products/videos/demo.mp4',
        ...productOverrides,
      },
      variantGroups: [
        {
          name: 'Color',
          options: [
            { id: 1, value: 'White', color_code: '#ffffff', stock: 10, price_delta: 0, image_path: 'uploads/products/shirt-white.webp' },
          ],
        },
      ],
      related: [],
      reviews: { total: 0, data: [] },
      auth: { user: null },
      seo: {},
    }));
  });

  return {
    renderer,
    close: async () => act(async () => renderer.unmount()),
  };
}

for (const template of ['template-2', 'template-1']) {
  test(`VID-PDP (${template}): switches between image, HTML5 video, click-to-play YouTube facade, suppresses zoom on video, and resets on color swatch`, async () => {
    const app = await mountProductPage(template);
    try {
      const stage = () => app.renderer.root.findAll(n => typeof n.props?.className === 'string' && n.props.className.includes('pdp-zoom-stage'))[0];

      // Initially active slide is image with zoom enabled
      assert.equal(stage().props['data-media-kind'], 'image');
      assert.equal(stage().props['data-zoom-enabled'], 'true');
      assert.equal(app.renderer.root.findAllByType('iframe').length, 0);

      // Video thumbnails render even when product only has 1 image + videos
      const videoBtn = app.renderer.root.findByProps({ 'aria-label': 'Play Product video' });
      const ytBtn = app.renderer.root.findByProps({ 'aria-label': 'Play YouTube video' });
      assert.ok(videoBtn);
      assert.ok(ytBtn);

      // Clicking uploaded video thumbnail renders <video> and suppresses zoom & lightbox button
      await act(async () => videoBtn.props.onClick());
      assert.equal(stage().props['data-media-kind'], 'video');
      assert.equal(stage().props['data-zoom-enabled'], 'false');
      assert.equal(app.renderer.root.findAllByType('video').length, 1);
      assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Open product image zoom viewer' }).length, 0);

      // Clicking YouTube thumbnail renders lightweight facade first, then mounts youtube-nocookie iframe only on click
      await act(async () => ytBtn.props.onClick());
      assert.equal(stage().props['data-media-kind'], 'youtube');
      assert.equal(app.renderer.root.findAllByType('iframe').length, 0);
      const playFacadeBtn = app.renderer.root.findByProps({ 'aria-label': 'Play Export Brand Summer T-Shirt White YouTube video' });
      await act(async () => playFacadeBtn.props.onClick({ stopPropagation() {} }));
      const iframe = app.renderer.root.findAllByType('iframe')[0];
      assert.ok(iframe);
      assert.match(iframe.props.src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1/);

      // Clicking Color variant swatch returns gallery stage to image slide cleanly
      const colorBtn = app.renderer.root.findAllByType('button').find(b => typeof b.props?.className === 'string' && b.props.className.includes('storefront-variant-option') && collectText(b).includes('White'));
      assert.ok(colorBtn);
      await act(async () => colorBtn.props.onClick());
      assert.equal(stage().props['data-media-kind'], 'image');
      assert.equal(app.renderer.root.findAllByType('iframe').length, 0);
    } finally {
      await app.close();
    }
  });
}

test('VID-PDP fallback: product with 0 images and 1 YouTube link shows YouTube facade immediately', async () => {
  const app = await mountProductPage('template-2', { images: [], video_path: '', video_url: '' });
  try {
    const stage = app.renderer.root.findAll(n => typeof n.props?.className === 'string' && n.props.className.includes('pdp-zoom-stage'))[0];
    assert.equal(stage.props['data-media-kind'], 'youtube');
    assert.ok(app.renderer.root.findByProps({ 'aria-label': 'Play Export Brand Summer T-Shirt White YouTube video' }));
  } finally {
    await app.close();
  }
});

test('VID-ADMIN: Product Form validates YouTube link preview and executes standalone MP4 video upload & removal', async () => {
  const filename = new URL('../../resources/js/Pages/Admin/Products/Form.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8')).replace(/^import .*;\r?\n/gm, '').replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const fetchCalls = [];
  const context = vm.createContext({
    React, useEffect, useRef, useState, useForm, router,
    window: { showConfirm: (_msg, cb) => cb(), setTimeout: () => 0 },
    document: { querySelector: () => ({ getAttribute: () => 'csrf-test-token' }) },
    URLSearchParams,
    URL: Object.assign(function (...args) { return new globalThis.URL(...args); }, {
      createObjectURL: () => 'blob:http://127.0.0.1:8000/test-clip',
      revokeObjectURL() {},
    }),
    FormData: class { constructor() { this.entries = []; } append(k, v) { this.entries.push([k, v]); } },
    fetch: async (url, init) => {
      fetchCalls.push({ url, method: init.method });
      if (init.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ message: 'Product video uploaded and saved.', video_path: 'uploads/products/videos/new.mp4', video_url: '/uploads/products/videos/new.mp4' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ message: 'Product video removed.', video_path: null, video_url: null }),
      };
    },
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
    RichTextEditor: () => null,
    CategoryPicker: () => null,
    ProductPricingFields: () => null,
    QuickSupplierDialog: () => null,
    imageUrl, fileToBase64, optimizeImageUpload,
    pricingValues: () => ({ pricing_mode: 'manual', regular_price: 450, sale_price: '', selling_price: 450 }),
    pricingConflicts: () => [],
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductForm;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      product: { id: 1053, name: 'Summer Tee', stock_quantity: 10, source_type: 'manual', images: [], variants: [], youtube_video_url: '', video_path: '', video_url: '' },
      categories: [],
      suppliers: [],
      canDelete: true,
      maxVideoUploadMb: 20,
    }));
  });

  try {
    const ytInput = renderer.root.findByProps({ 'aria-label': 'YouTube video URL' });
    await act(async () => ytInput.props.onChange({ target: { value: 'https://www.youtube.com/shorts/abcDEF12345' } }));
    assert.match(collectText(renderer.toJSON()), /Valid YouTube ID:\s*abcDEF12345/);

    const videoInput = renderer.root.findByProps({ 'aria-label': 'Upload product video' });
    await act(async () => videoInput.props.onChange({ target: { files: [{ name: 'clip.mp4', type: 'video/mp4', size: 1024 * 1024 }] } }));

    const uploadNowBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Upload video now'));
    assert.ok(uploadNowBtn);
    await act(async () => uploadNowBtn.props.onClick());
    assert.deepEqual(fetchCalls[0], { url: '/admin/products/1053/video', method: 'POST' });

    const removeVideoBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Remove video'));
    assert.ok(removeVideoBtn);
    await act(async () => removeVideoBtn.props.onClick());
    assert.deepEqual(fetchCalls[1], { url: '/admin/products/1053/video', method: 'DELETE' });
  } finally {
    await act(async () => renderer.unmount());
  }
});
