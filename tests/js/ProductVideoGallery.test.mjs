import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { useForm, router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';
import { fileToBase64, imageUrl, optimizeImageUpload } from '../../resources/js/lib/utils.js';
import { extractYoutubeId, parseFacebookVideo } from '../../resources/js/lib/productVideo.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function collectText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(' ');
  return collectText(node.children);
}

async function mountProductPage(template, productOverrides = {}, settingOverrides = {}) {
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
            product_page_video_position: 'after_primary',
            product_page_video_autoplay: true,
            product_page_video_badge_enabled: true,
            ...settingOverrides,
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
    extractYoutubeId,
    parseFacebookVideo,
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

test('parseFacebookVideo normalizes approved Facebook Video & Reel links and rejects unsafe URLs', () => {
  const watch = parseFacebookVideo('https://fb.com/watch?v=10153231379946729&mibextid=foo');
  assert.equal(watch?.canonicalUrl, 'https://www.facebook.com/watch/?v=10153231379946729');
  assert.equal(watch?.isReel, false);
  assert.equal(
    watch?.embedUrl,
    'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fwatch%2F%3Fv%3D10153231379946729&show_text=false&autoplay=true',
  );

  const reel = parseFacebookVideo('m.facebook.com/reel/1535656380759655?s=share', false);
  assert.equal(reel?.canonicalUrl, 'https://www.facebook.com/reel/1535656380759655');
  assert.equal(reel?.isReel, true);
  assert.match(reel?.embedUrl || '', /^https:\/\/www\.facebook\.com\/plugins\/video\.php\?.*autoplay=false$/);

  assert.equal(parseFacebookVideo('https://fb.watch/abc123/'), null);
  assert.equal(parseFacebookVideo('javascript:alert(1)'), null);
  assert.equal(parseFacebookVideo('https://user@facebook.com/watch/?v=10153231379946729'), null);
});

for (const template of ['template-2', 'template-1']) {
  test(`VID-PDP (${template}): places video after primary photo (Slot #2), shows top-right Watch Video pill, autoplays on 1 click, suppresses zoom, and resets on color swatch`, async () => {
    const sevenImages = Array.from({ length: 7 }, (_, i) => ({
      id: 4863 + i,
      path: `uploads/products/jbl-${i}.webp`,
      is_primary: i === 0,
    }));
    const app = await mountProductPage(template, { images: sevenImages });
    try {
      const stage = () => app.renderer.root.findAll(n => typeof n.props?.className === 'string' && n.props.className.includes('pdp-zoom-stage'))[0];

      // Initially active slide is image with zoom enabled and top-right Watch Video badge visible
      assert.equal(stage().props['data-media-kind'], 'image');
      assert.equal(stage().props['data-zoom-enabled'], 'true');
      assert.equal(app.renderer.root.findAllByType('iframe').length, 0);
      const watchPill = app.renderer.root.findByProps({ 'aria-label': 'Watch product video' });
      assert.ok(watchPill);

      // Slot #2/#3 place uploaded video + YouTube immediately after Primary photo (index 0) even with 7 images
      const thumbAriaLabels = app.renderer.root
        .findAllByType('button')
        .map(b => b.props['aria-label'])
        .filter(label => typeof label === 'string' && (label.startsWith('View image ') || label.startsWith('Play ')));
      assert.equal(thumbAriaLabels[0], 'View image 1 of 7');
      assert.equal(thumbAriaLabels[1], 'Play Product video');
      assert.equal(thumbAriaLabels[2], 'Play YouTube video');
      assert.equal(thumbAriaLabels[3], 'View image 2 of 7');

      // Clicking uploaded video thumbnail mounts <video autoPlay playsInline> and suppresses zoom & lightbox button
      const videoBtn = app.renderer.root.findByProps({ 'aria-label': 'Play Product video' });
      await act(async () => videoBtn.props.onClick());
      assert.equal(stage().props['data-media-kind'], 'video');
      assert.equal(stage().props['data-zoom-enabled'], 'false');
      const videoEl = app.renderer.root.findAllByType('video')[0];
      assert.ok(videoEl);
      assert.equal(videoEl.props.autoPlay, true);
      assert.equal(videoEl.props.playsInline, true);
      assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Open product image zoom viewer' }).length, 0);
      assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Watch product video' }).length, 0);

      // Clicking YouTube thumbnail starts playback in 1 single click (youtube-nocookie iframe with autoplay=1&playsinline=1)
      const ytBtn = app.renderer.root.findByProps({ 'aria-label': 'Play YouTube video' });
      await act(async () => ytBtn.props.onClick());
      assert.equal(stage().props['data-media-kind'], 'youtube');
      const iframe = app.renderer.root.findAllByType('iframe')[0];
      assert.ok(iframe);
      assert.match(iframe.props.src, /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?autoplay=1.*&playsinline=1/);

      // Clicking Color variant swatch returns gallery stage to image slide cleanly
      const colorBtn = app.renderer.root.findAllByType('button').find(b => typeof b.props?.className === 'string' && b.props.className.includes('storefront-variant-option') && collectText(b).includes('White'));
      assert.ok(colorBtn);
      await act(async () => colorBtn.props.onClick());
      assert.equal(stage().props['data-media-kind'], 'image');
      assert.equal(app.renderer.root.findAllByType('iframe').length, 0);

      // Clicking top-right Watch Video pill jumps straight to video and autoplays in 1 click
      await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Watch product video' }).props.onClick({ stopPropagation() {} }));
      assert.equal(stage().props['data-media-kind'], 'video');
      assert.equal(app.renderer.root.findAllByType('video')[0].props.autoPlay, true);
    } finally {
      await app.close();
    }
  });
}

test('VID-PDP respects product_page_video_position=end, video_autoplay=false (2-step facade), and badge_enabled=false', async () => {
  const twoImages = [
    { id: 1, path: 'uploads/products/p1.webp', is_primary: true },
    { id: 2, path: 'uploads/products/p2.webp', is_primary: false },
  ];
  const app = await mountProductPage(
    'template-2',
    { images: twoImages, video_path: '', video_url: '' },
    { product_page_video_position: 'end', product_page_video_autoplay: false, product_page_video_badge_enabled: false },
  );
  try {
    const labels = app.renderer.root
      .findAllByType('button')
      .map(b => b.props['aria-label'])
      .filter(label => typeof label === 'string' && (label.startsWith('View image ') || label.startsWith('Play ')));
    assert.deepEqual(labels, ['View image 1 of 2', 'View image 2 of 2', 'Play YouTube video']);
    assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Watch product video' }).length, 0);

    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Play YouTube video' }).props.onClick());
    assert.equal(app.renderer.root.findAllByType('iframe').length, 0);
    await act(async () => app.renderer.root.findByProps({ 'aria-label': 'Play Export Brand Summer T-Shirt White YouTube video' }).props.onClick({ stopPropagation() {} }));
    assert.equal(app.renderer.root.findAllByType('iframe').length, 1);
  } finally {
    await app.close();
  }
});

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

for (const template of ['template-2', 'template-1']) {
  test(`VID-FB (${template}): renders Facebook Reel in Slot #2, mounts plugins/video.php on 1 click, respects 2-step facade, and resets on color swatch`, async () => {
    const twoImages = [
      { id: 1, path: 'uploads/products/jbl-1.webp', is_primary: true },
      { id: 2, path: 'uploads/products/jbl-2.webp', is_primary: false },
    ];
    const fbProduct = {
      images: twoImages,
      youtube_video_url: '',
      video_path: '',
      video_url: '',
      facebook_video_url: 'https://www.facebook.com/reel/1535656380759655',
    };

    // Default autoplay-on-click mounts www.facebook.com/plugins/video.php in 1 click with portrait 9:16 Reel container
    const app = await mountProductPage(template, fbProduct);
    try {
      const thumbLabels = app.renderer.root
        .findAllByType('button')
        .map(b => b.props['aria-label'])
        .filter(label => typeof label === 'string' && (label.startsWith('View image ') || label.startsWith('Play ')));
      assert.deepEqual(thumbLabels, ['View image 1 of 2', 'Play Facebook Reel', 'View image 2 of 2']);

      const fbThumb = app.renderer.root.findByProps({ 'aria-label': 'Play Facebook Reel' });
      await act(async () => fbThumb.props.onClick());

      const stage = app.renderer.root.findAll(n => typeof n.props?.className === 'string' && n.props.className.includes('pdp-zoom-stage'))[0];
      assert.equal(stage.props['data-media-kind'], 'facebook');
      assert.equal(stage.props['data-zoom-enabled'], 'false');
      assert.equal(app.renderer.root.findAllByProps({ 'aria-label': 'Open product image zoom viewer' }).length, 0);

      const iframe = app.renderer.root.findAllByType('iframe')[0];
      assert.ok(iframe);
      assert.equal(iframe.props.scrolling, 'no');
      assert.equal(
        iframe.props.src,
        'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F1535656380759655&show_text=false&autoplay=true',
      );
      assert.ok(iframe.parent.props.className.includes('aspect-[9/16]'));

      // Swatch click returns stage to image slide cleanly
      const colorBtn = app.renderer.root.findAllByType('button').find(b => typeof b.props?.className === 'string' && b.props.className.includes('storefront-variant-option') && collectText(b).includes('White'));
      assert.ok(colorBtn);
      await act(async () => colorBtn.props.onClick());
      assert.equal(app.renderer.root.findAllByType('iframe').length, 0);
    } finally {
      await app.close();
    }

    // 2-step facade when autoplay=false or 0 images
    const facadeApp = await mountProductPage(
      template,
      { ...fbProduct, images: [] },
      { product_page_video_autoplay: false },
    );
    try {
      assert.equal(facadeApp.renderer.root.findAllByType('iframe').length, 0);
      const playFacadeBtn = facadeApp.renderer.root.findByProps({ 'aria-label': 'Play Export Brand Summer T-Shirt White Facebook Reel' });
      assert.match(collectText(playFacadeBtn), /Play Facebook Reel/);
      await act(async () => playFacadeBtn.props.onClick({ stopPropagation() {} }));
      assert.equal(facadeApp.renderer.root.findAllByType('iframe').length, 1);
    } finally {
      await facadeApp.close();
    }
  });
}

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
    imageUrl, fileToBase64, optimizeImageUpload, extractYoutubeId, parseFacebookVideo,
    pricingValues: () => ({ pricing_mode: 'manual', regular_price: 450, sale_price: '', selling_price: 450 }),
    pricingConflicts: () => [],
  });

  vm.runInContext(`${code}\nglobalThis.Component = ProductForm;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, {
      product: { id: 1053, name: 'Summer Tee', stock_quantity: 10, source_type: 'manual', images: [], variants: [], youtube_video_url: '', facebook_video_url: '', video_path: '', video_url: '' },
      categories: [],
      suppliers: [],
      canDelete: true,
      maxVideoUploadMb: 20,
    }));
  });

  try {
    const videoChecklistPill = () => renderer.root
      .findAllByType('span')
      .find(s => collectText(s).trim().endsWith('Video') && typeof s.props?.className === 'string' && s.props.className.includes('rounded-full'));

    assert.match(collectText(videoChecklistPill()), /·\s*Video/);

    const ytInput = renderer.root.findByProps({ 'aria-label': 'YouTube video URL' });
    await act(async () => ytInput.props.onChange({ target: { value: 'https://www.youtube.com/shorts/abcDEF12345' } }));
    assert.match(collectText(renderer.toJSON()), /Valid YouTube ID:\s*abcDEF12345/);
    assert.match(collectText(videoChecklistPill()), /✓\s*Video/);

    await act(async () => ytInput.props.onChange({ target: { value: '' } }));
    assert.match(collectText(videoChecklistPill()), /·\s*Video/);

    const fbInput = renderer.root.findByProps({ 'aria-label': 'Facebook video URL' });
    await act(async () => fbInput.props.onChange({ target: { value: 'https://www.facebook.com/reel/1535656380759655' } }));
    assert.match(collectText(renderer.toJSON()), /Valid Facebook Reel/);
    assert.match(collectText(videoChecklistPill()), /✓\s*Video/);
    const previewFbBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Preview Facebook'));
    assert.ok(previewFbBtn);
    await act(async () => previewFbBtn.props.onClick());
    const fbIframe = renderer.root.findByProps({ title: 'Facebook video preview' });
    assert.equal(
      fbIframe.props.src,
      'https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Freel%2F1535656380759655&show_text=false&autoplay=false',
    );
    await act(async () => fbInput.props.onChange({ target: { value: '' } }));
    assert.match(collectText(videoChecklistPill()), /·\s*Video/);

    const videoInput = renderer.root.findByProps({ 'aria-label': 'Upload product video' });
    await act(async () => videoInput.props.onChange({ target: { files: [{ name: 'clip.mp4', type: 'video/mp4', size: 1024 * 1024 }] } }));
    assert.match(collectText(videoChecklistPill()), /✓\s*Video/);

    const uploadNowBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Upload video now'));
    assert.ok(uploadNowBtn);
    await act(async () => uploadNowBtn.props.onClick());
    assert.deepEqual(fetchCalls[0], { url: '/admin/products/1053/video', method: 'POST' });
    assert.match(collectText(videoChecklistPill()), /✓\s*Video/);

    const removeVideoBtn = renderer.root.findAllByType('button').find(b => collectText(b).includes('Remove video'));
    assert.ok(removeVideoBtn);
    await act(async () => removeVideoBtn.props.onClick());
    assert.deepEqual(fetchCalls[1], { url: '/admin/products/1053/video', method: 'DELETE' });
    assert.match(collectText(videoChecklistPill()), /·\s*Video/);
  } finally {
    await act(async () => renderer.unmount());
  }
});
