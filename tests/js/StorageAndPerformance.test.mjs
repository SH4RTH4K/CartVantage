import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, Fragment, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.window = {
  confirm: () => true,
  showConfirm: () => {},
  dispatchEvent: () => {},
  addEventListener: () => {},
  removeEventListener: () => {},
  matchMedia: () => ({ matches: false }),
  localStorage: { getItem: () => null, setItem: () => {} },
  location: { search: '?q=item&sort=relevance' },
};

const utilsSource = (await readFile(new URL('../../resources/js/lib/utils.js', import.meta.url), 'utf8')).replaceAll('export ', '');
const availabilitySource = (await readFile(new URL('../../resources/js/lib/productAvailability.js', import.meta.url), 'utf8')).replaceAll('export ', '');

async function compile(relative, component) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace(`export default function ${component}`, `function ${component}`);
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}

const optIndexCode = await compile('../../resources/js/Pages/Admin/OptimizedImages/Index.jsx', 'OptimizedImagesIndex');
const optTrashCode = await compile('../../resources/js/Pages/Admin/OptimizedImages/Trash.jsx', 'OptimizedImagesTrash');
const dropshipStorageCode = await compile('../../resources/js/Pages/Admin/Dropshipping/StorageUsage.jsx', 'StorageUsage');
const dropshipMediaCode = await compile('../../resources/js/Pages/Admin/Dropshipping/MediaCleanup.jsx', 'MediaCleanup');
const systemHealthCode = await compile('../../resources/js/Pages/Admin/SystemHealth.jsx', 'SystemHealth');
const productCardCode = await compile('../../resources/js/Components/Storefront/ProductCard.jsx', 'ProductCard');
const shopCode = await compile('../../resources/js/Pages/Storefront/Shop.jsx', 'ShopPage');
const storeLayoutSource = (await readFile(new URL('../../resources/js/Layouts/StorefrontLayout.jsx', import.meta.url), 'utf8'))
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
  .replace(/lazy\(\(\) => import\([^)]+\)\)/g, '(() => null)')
  .replace('export default function StorefrontLayout', 'function StorefrontLayout');
const storeLayoutCode = (await transformWithOxc(storeLayoutSource, 'StorefrontLayout.jsx', { jsx: { runtime: 'classic' } })).code;

function textOf(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || !Array.isArray(node.children)) return '';
  return node.children
    .map(child => (typeof child === 'object' ? ` ${textOf(child)} ` : String(child)))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

function mount(code, name, props, extras = {}) {
  const posts = [];
  const gets = [];
  const originalPost = router.post;
  const originalGet = router.get;
  router.post = (url, data, options) => posts.push({ url, data: JSON.parse(JSON.stringify(data || {})), options });
  router.get = (url, data, options) => gets.push({ url, data: JSON.parse(JSON.stringify(data || {})), options });

  const page = extras.page || { url: '/', props: { app: { name: 'CartVantage', settings: {} }, cartItems: [], ...(extras.pageProps || {}) } };
  const context = vm.createContext({
    React,
    Fragment,
    useEffect,
    useRef,
    useState,
    URLSearchParams,
    Event: globalThis.Event || function Event(t) { this.type = t; },
    router,
    usePage: () => page,
    Head: () => null,
    Link: ({ children, ...p }) => React.createElement('a', p, children),
    AdminLayout: ({ children }) => React.createElement('div', { 'data-layout': 'admin' }, children),
    StorefrontLayout: ({ children }) => React.createElement('div', { 'data-layout': 'storefront' }, children),
    DropshippingSubpage: ({ children, title }) => React.createElement('div', { 'data-dropship': title }, children),
    PulseHeart: () => null,
    subscribeWishlist: () => () => {},
    toggleWishlistItem: () => true,
    ProductAvailability: () => null,
    CategoryLink: ({ children, ...p }) => React.createElement('a', p, children),
    CategoryTrail: () => null,
    window: globalThis.window,
    ...extras.globals,
  });

  vm.runInContext(
    `const { money, imageUrl } = (() => { ${utilsSource}; return { money, imageUrl }; })();\n${availabilitySource}\n${code}\nglobalThis.Component = ${name};`,
    context
  );

  let renderer;
  act(() => {
    renderer = create(React.createElement(context.Component, props));
  });

  const cleanup = () => {
    act(() => renderer.unmount());
    router.post = originalPost;
    router.get = originalGet;
  };

  return { renderer, posts, gets, cleanup };
}

test('OptimizedImagesIndex computes paginated SL numbers, filters, and gates actions by RBAC', () => {
  const fileRow = {
    filename: 'abcd1234abcd1234.webp',
    size_formatted: '24.5 KB',
    size: 25088,
    modified_at: '2026-12-01 10:00',
    status: 'orphaned',
    preview_url: '/uploads/optimized/abcd1234abcd1234.webp',
  };

  const limited = mount(optIndexCode, 'OptimizedImagesIndex', {
    files: [fileRow],
    orphaned_count: 51,
    orphaned_formatted: '1.2 MB',
    protected_count: 10,
    pagination: { current_page: 2, last_page: 2, per_page: 50, total: 51 },
    cache_summary: { total_files: 61, total_formatted: '2.5 MB' },
    filters: { q: 'abcd', min_kb: 10, min_age_days: 3 },
    capabilities: { can_delete: false, can_execute: false, can_view_trash: false },
  });

  const limitedText = textOf(limited.renderer.root);
  assert.ok(limitedText.includes('51'), 'Page 2 row 1 should render SL 51 instead of 1');
  assert.equal(limited.renderer.root.findAllByType('button').some(b => textOf(b).includes('Warm Missing Variants')), false);
  assert.equal(limited.renderer.root.findAllByType('a').some(a => a.props.href === '/admin/system/recovery-trash'), false);
  limited.cleanup();

  const full = mount(optIndexCode, 'OptimizedImagesIndex', {
    files: [fileRow],
    orphaned_count: 1,
    orphaned_formatted: '24.5 KB',
    protected_count: 10,
    pagination: { current_page: 1, last_page: 1, per_page: 50, total: 1 },
    cache_summary: { total_files: 11, total_formatted: '1.2 MB' },
    filters: {},
    capabilities: { can_delete: true, can_execute: true, can_view_trash: true },
  });

  const warmBtn = full.renderer.root.findAllByType('button').find(b => textOf(b).includes('Warm Missing Variants'));
  assert.ok(warmBtn, 'Admin with optimized_images.execute sees Warm Missing Variants button');
  act(() => warmBtn.props.onClick());
  assert.equal(full.posts[0]?.url, '/admin/system/optimized-images/prewarm');

  // Verify both delete options (Move to Recovery Trash vs Skip Recovery Trash) in dialog and RBAC gating.
  const trashBtn = full.renderer.root.findAllByType('button').find(b => textOf(b) === 'Move to trash');
  assert.ok(trashBtn);
  act(() => trashBtn.props.onClick());

  const dialog = full.renderer.root.findByProps({ role: 'dialog', 'aria-label': 'Delete orphaned images' });
  assert.ok(textOf(dialog).includes('Move to Recovery Trash'));
  assert.equal(textOf(dialog).includes('Skip Recovery Trash'), false, 'Option 2 should stay hidden when can_skip_trash is false');
  full.cleanup();

  const superAdmin = mount(optIndexCode, 'OptimizedImagesIndex', {
    files: [fileRow],
    orphaned_count: 1,
    orphaned_formatted: '24.5 KB',
    protected_count: 10,
    pagination: { current_page: 1, last_page: 1, per_page: 50, total: 1 },
    cache_summary: { total_files: 11, total_formatted: '1.2 MB' },
    filters: {},
    capabilities: { can_delete: true, can_skip_trash: true, can_execute: true, can_view_trash: true },
  });

  const skipTrigger = superAdmin.renderer.root.findAllByType('button').find(b => textOf(b) === 'Skip trash');
  assert.ok(skipTrigger);
  act(() => skipTrigger.props.onClick());

  const skipDialog = superAdmin.renderer.root.findByProps({ role: 'dialog', 'aria-label': 'Delete orphaned images' });
  assert.ok(textOf(skipDialog).includes('Move to Recovery Trash'));
  assert.ok(textOf(skipDialog).includes('Skip Recovery Trash (Delete permanently)'));

  const confirmSkipBtn = skipDialog.findAllByType('button').find(b => textOf(b).includes('Delete permanently (Skip trash)'));
  assert.ok(confirmSkipBtn);
  act(() => confirmSkipBtn.props.onClick());
  assert.equal(superAdmin.posts[0]?.url, '/admin/system/optimized-images/delete');
  assert.deepEqual(superAdmin.posts[0]?.data, { filenames: [fileRow.filename], skip_trash: true });

  // Switch radio to Option 1 (Move to Recovery Trash) and verify skip_trash: false.
  const trashTrigger = superAdmin.renderer.root.findAllByType('button').find(b => textOf(b) === 'Move to trash');
  act(() => trashTrigger.props.onClick());
  const trashDialog = superAdmin.renderer.root.findByProps({ role: 'dialog', 'aria-label': 'Delete orphaned images' });
  const confirmTrashBtn = trashDialog.findAllByType('button').find(b => textOf(b) === 'Move to recovery trash');
  act(() => confirmTrashBtn.props.onClick());
  assert.deepEqual(superAdmin.posts[1]?.data, { filenames: [fileRow.filename], skip_trash: false });
  superAdmin.cleanup();
});

test('OptimizedImagesTrash gates Purge all now behind can_purge and runs chunked purge cleanly', async () => {
  const denied = mount(optTrashCode, 'OptimizedImagesTrash', {
    batches: [{ id: '2026-12-01', files: [], expired: false, expires_at: '2026-12-31', size_formatted: '10 KB' }],
    capabilities: { can_restore: true, can_purge: false },
  });
  assert.equal(denied.renderer.root.findAllByType('button').some(b => textOf(b).includes('Purge all now')), false);
  denied.cleanup();

  const originalReload = router.reload;
  let reloadCalls = 0;
  router.reload = () => { reloadCalls++; };
  const fetchPayloads = [];
  let remaining = 2;

  const allowed = mount(
    optTrashCode,
    'OptimizedImagesTrash',
    {
      batches: [
        { id: '2026-12-01', file_count: 500, bytes: 1024000, files: [], expired: false, expires_at: '2026-12-31', size_formatted: '1000 KB' },
        { id: '2026-12-02', file_count: 250, bytes: 512000, files: [], expired: false, expires_at: '2026-12-31', size_formatted: '500 KB' },
      ],
      capabilities: { can_restore: true, can_purge: true },
    },
    {
      globals: {
        document: { querySelector: () => ({ getAttribute: () => 'csrf-test' }) },
        fetch: async (url, init) => {
          fetchPayloads.push({ url, body: JSON.parse(init.body) });
          remaining = Math.max(0, remaining - 1);
          return { ok: true, json: async () => ({ purged: 1, remaining, bytes: 512000 }) };
        },
      },
    }
  );
  try {
    const purgeAllBtn = allowed.renderer.root.findAllByType('button').find(b => textOf(b).includes('Purge all now'));
    assert.ok(purgeAllBtn);
    act(() => purgeAllBtn.props.onClick());
    const modal = allowed.renderer.root.findByProps({ role: 'dialog', 'aria-label': 'Purge recovery trash' });
    const confirmBtn = modal.findAllByType('button').find(b => textOf(b).includes('Confirm purge all'));
    assert.ok(confirmBtn);
    await act(async () => {
      await confirmBtn.props.onClick();
    });
    assert.equal(fetchPayloads.length, 2);
    assert.equal(fetchPayloads[0].url, '/admin/system/recovery-trash/purge-all');
    assert.deepEqual(fetchPayloads[0].body, { batch_limit: 5 });
    assert.equal(reloadCalls, 1);
  } finally {
    router.reload = originalReload;
    allowed.cleanup();
  }

  const largeFiles = Array.from({ length: 30 }, (_, i) => ({
    filename: `${String(i).padStart(64, '0')}.webp`,
    formatted: '12 KB',
    bytes: 12288,
    preview_url: `/admin/system/recovery-trash/2026-12-01-aaaaaaaa/${String(i).padStart(64, '0')}.webp/preview`,
  }));
  const collapsed = mount(optTrashCode, 'OptimizedImagesTrash', {
    batches: [{ id: '2026-12-01-aaaaaaaa', file_count: 30, files: largeFiles, expired: false, expires_at: '2026-12-31', size_formatted: '360 KB', formatted: '360 KB' }],
    capabilities: { can_restore: true, can_purge: true },
  });
  assert.equal(collapsed.renderer.root.findAllByType('img').length, 0, 'Large batches should start collapsed without mounting preview img DOM nodes');
  const expandBtn = collapsed.renderer.root.findAllByType('button').find(b => textOf(b).includes('Show files (30)'));
  assert.ok(expandBtn);
  act(() => expandBtn.props.onClick());
  assert.equal(collapsed.renderer.root.findAllByType('img').length, 30);
  collapsed.cleanup();
});

test('SystemHealth and Dropshipping storage pages render non-double-counted disk alerts and telemetry', () => {
  const sys = mount(systemHealthCode, 'SystemHealth', {
    health: {
      disk: {
        ok: false,
        low_space_warning: true,
        free_formatted: '80 MB',
        minimum_free_formatted: '150 MB',
        message: 'Low space',
        breakdown: [
          { path: 'public/uploads/suppliers', label: 'Supplier Image Masters', formatted: '4.2 MB', files: 18 },
        ],
      },
    },
    backups: [],
    databaseCache: {},
    diskSummary: {},
  });
  const alert = sys.renderer.root.findByProps({ role: 'alert' });
  assert.ok(textOf(alert).includes('80 MB available'));
  assert.ok(textOf(sys.renderer.root).includes('Supplier Image Masters: 4.2 MB (18 files)'));
  sys.cleanup();

  const storage = mount(dropshipStorageCode, 'StorageUsage', {
    suppliers: [],
    products: 12,
    variants: 24,
    categories: 4,
    disk: {
      supplier_masters_formatted: '4.2 MB',
      supplier_masters_files: 18,
      optimized_cache_formatted: '6.1 MB',
      optimized_cache_files: 54,
      mirror_enabled: true,
    },
  });
  const storageText = textOf(storage.renderer.root);
  assert.ok(storageText.includes('4.2 MB'));
  assert.ok(storageText.includes('Compact WebP'));
  storage.cleanup();

  const media = mount(dropshipMediaCode, 'MediaCleanup', {
    audit: {
      supplier_products: 12,
      supplier_image_references: 18,
      mirrored_image_references: 15,
      external_image_references: 3,
      supplier_masters_files: 14,
      supplier_masters_formatted: '3.9 MB',
      mirror_enabled: true,
    },
  });
  const mediaText = textOf(media.renderer.root);
  assert.ok(mediaText.includes('Mirrored WebP masters'));
  assert.ok(mediaText.includes('3.9 MB'));
  media.cleanup();
});

test('ProductCard prefers direct optimized URLs and Shop renders Best Match + priority cards', () => {
  const card = mount(productCardCode, 'ProductCard', {
    priority: true,
    product: {
      id: 9,
      name: 'Cotton Polo',
      slug: 'cotton-polo',
      sku: 'CP-9',
      regular_price: 800,
      stock_quantity: 5,
      images: [{
        id: 77,
        is_primary: true,
        path: 'uploads/products/polo.webp',
        urls: { 320: '/uploads/optimized/polo-320.webp', 640: '/uploads/optimized/polo-640.webp' },
      }],
    },
  });
  const img = card.renderer.root.findByType('img');
  assert.equal(img.props.src, '/uploads/optimized/polo-640.webp');
  assert.equal(img.props.srcSet, '/uploads/optimized/polo-320.webp 320w, /uploads/optimized/polo-640.webp 640w');
  assert.equal(img.props.loading, 'eager');
  assert.equal(img.props.fetchPriority, 'high');
  card.cleanup();

  const capturedProductProps = [];
  const shop = mount(
    shopCode,
    'ShopPage',
    {
      products: {
        data: [
          { id: 1, name: 'Item 1', regular_price: 100, stock_quantity: 2 },
          { id: 2, name: 'Item 2', regular_price: 100, stock_quantity: 2 },
          { id: 3, name: 'Item 3', regular_price: 100, stock_quantity: 2 },
          { id: 4, name: 'Item 4', regular_price: 100, stock_quantity: 2 },
          { id: 5, name: 'Item 5', regular_price: 100, stock_quantity: 2 },
        ],
        total: 5,
        links: [],
      },
      categories: [],
      q: 'item',
      sort: 'relevance',
    },
    {
      globals: {
        ProductCard: (p) => {
          capturedProductProps.push(p);
          return React.createElement('div', { 'data-priority': String(Boolean(p.priority)) });
        },
      },
    }
  );
  const select = shop.renderer.root.findAllByType('select').find(s => s.props['aria-label'] === 'Order products');
  assert.ok(select);
  assert.ok(textOf(select).includes('Best Match'));
  assert.equal(capturedProductProps.filter(p => p.priority === true).length > 0, true);
  assert.equal(capturedProductProps.some(p => p.priority === false), true);
  shop.cleanup();
});

test('StorefrontLayout syncs header search from URL and renders debounced autocomplete suggestions', async () => {
  const prevSearch = globalThis.window.location.search;
  globalThis.window.location.search = '?search=cotton';
  const fetchCalls = [];
  const docMock = {
    addEventListener: () => {},
    removeEventListener: () => {},
    getElementById: () => null,
  };
  let scheduledCallback = null;

  const mounted = mount(
    storeLayoutCode,
    'StorefrontLayout',
    { children: React.createElement('div', {}, 'Body') },
    {
      page: {
        url: '/shop?search=cotton',
        props: {
          auth: {},
          app: { name: 'CartVantage', settings: {}, typography_style: {} },
          flash: {},
          cartCount: 0,
          categories: [],
          storefrontFeatures: [],
          hasFlashSale: false,
          promoText: '',
          promoLink: '',
          popup: null,
          filters: { q: 'cotton' },
        },
      },
      globals: {
        Suspense: ({ children }) => children,
        AbortController,
        document: docMock,
        whatsappNumber: () => '',
        sanitizeHtml: (v) => v,
        trackSearch: () => {},
        CategoryIcon: () => null,
        DesktopCategoryItem: () => null,
        MobileCategoryLinks: () => null,
        PageTransition: ({ children }) => children,
        setTimeout: (cb) => { scheduledCallback = cb; return 1; },
        clearTimeout: () => {},
        fetch: async (url) => {
          fetchCalls.push(url);
          return {
            ok: true,
            json: async () => ({
              categories: [{ id: 3, name: 'Cotton Apparel', url: '/category/cotton-apparel' }],
              products: [{ id: 9, name: 'Cotton Polo Shirt', url: '/product/cotton-polo', price: 790, regular_price: 990, image: '/uploads/optimized/polo-320.webp' }],
            }),
          };
        },
      },
    }
  );

  try {
    const desktopInput = mounted.renderer.root.findByProps({ id: 'desktop-search' });
    assert.equal(desktopInput.props.value, 'cotton');

    act(() => {
      desktopInput.props.onChange({ target: { value: 'cot' } });
    });

    assert.equal(typeof scheduledCallback, 'function');
    await act(async () => {
      await scheduledCallback();
    });

    assert.equal(fetchCalls[0], '/search/suggestions?q=cot');
    const listbox = mounted.renderer.root.findByProps({ role: 'listbox' });
    const listText = textOf(listbox);
    assert.ok(listText.includes('Cotton Apparel'));
    assert.ok(listText.includes('Cotton Polo Shirt'));
    assert.ok(listText.includes('৳790'));
  } finally {
    globalThis.window.location.search = prevSearch;
    mounted.cleanup();
  }
});
