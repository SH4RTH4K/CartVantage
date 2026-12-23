import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, Fragment, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { router, useForm } from '@inertiajs/react';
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
const gitRepoCode = await compile('../../resources/js/Pages/Admin/GitRepository.jsx', 'GitRepository');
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
    useForm: useForm || (initial => {
      const [data, setDataState] = useState(typeof initial === 'function' ? initial() : initial);
      return {
        data,
        setData: (k, v) => setDataState(prev => (typeof k === 'string' ? { ...prev, [k]: v } : k)),
        post: (url, opts) => posts.push({ url, data: { ...data }, options: opts }),
        processing: false,
        errors: {},
      };
    }),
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

test('SystemHealth, GitRepository, and MediaCleanup enforce quota diagnostics, RBAC gating, and cleanup actions', async () => {
  const prevShowConfirm = globalThis.window?.showConfirm;
  const prevConfirm = globalThis.window?.confirm;
  const confirmCalls = [];
  if (globalThis.window) {
    globalThis.window.showConfirm = (opts, ok) => {
      confirmCalls.push(opts);
      if (typeof ok === 'function') {
        return ok();
      }
      if (typeof opts?.onConfirm === 'function') {
        return opts.onConfirm();
      }
      return true;
    };
    globalThis.window.confirm = (msg) => {
      confirmCalls.push(msg);
      return true;
    };
  }

  try {
    const sysViewOnly = mount(systemHealthCode, 'SystemHealth', {
      health: { disk: { ok: false, low_space_warning: true, free_formatted: '0 B', minimum_free_formatted: '512.0 MB', quota_limit_bytes: 2147483648, quota_limit_formatted: '2.0 GB', account_used_formatted: '2.1 GB', quota_percent: 103.1, quota_exceeded: true, message: 'Quota exceeded', breakdown: [] } },
      fileCache: { available: true, active: true, total_files: 5345, expired_files: 4000, active_files: 1345, size_formatted: '251.9 MB', message: 'Expired entries found' },
      databaseCache: { available: true, active: false, total_rows: 16, expired_rows: 14, active_rows: 2, allocated_formatted: '2.0 MB', message: 'Expired rows found' },
      databaseStorage: { available: true, driver: 'mysql', database_name: 'taqilife_db', total_formatted: '63.4 MB', tables: [{ name: 'dropship_supplier_products', rows: 3418, data_bytes: 10485760, index_bytes: 2097152, formatted: '12.0 MB' }] },
      logStats: { file_count: 1, total_bytes: 13762560, total_formatted: '13.1 MB', channel: 'single', files: [{ name: 'laravel.log', formatted: '13.1 MB' }] },
      strayArtifacts: { responsive_check: { exists: true, files: 95, formatted: '12.7 MB' } },
      unregisteredBackups: [{ filename: 'ecommerce-2026-11-20-092309.full.tar', size_bytes: 81000000, is_incomplete_tar: true, modified_at: '2026-11-20', age_hours: 40 }],
      backups: [],
      backupScheduleEnabled: true,
      capabilities: { can_execute: false, can_add_backup: false, can_delete_backup: false, can_restore_backup: false, can_view_backups: true, can_view_optimized: true, can_view_trash: false },
    });
    const sysViewText = textOf(sysViewOnly.renderer.root);
    assert.ok(sysViewText.includes('251.9 MB'));
    assert.ok(sysViewText.includes('dropship_supplier_products'));
    assert.ok(sysViewText.includes('ecommerce-2026-11-20-092309.full.tar'));
    assert.equal(sysViewText.includes('`storefront:prune-file-cache`'), false, 'SystemHealth should not render raw markdown backticks');
    assert.equal(sysViewText.includes('`.tar`'), false, 'SystemHealth should not render raw .tar backticks');
    assert.equal(sysViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Prune expired')), false);
    assert.equal(sysViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Truncate logs')), false);
    assert.equal(sysViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Purge all unregistered')), false);
    assert.equal(sysViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).trim() === 'Database'), false);
    assert.equal(sysViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Pause daily backups') || textOf(b).includes('Enable daily backups')), false);
    sysViewOnly.cleanup();

    const sysExec = mount(systemHealthCode, 'SystemHealth', {
      health: { disk: { ok: true, low_space_warning: false, free_formatted: '400.0 MB', minimum_free_formatted: '150.0 MB', breakdown: [] } },
      backups: [],
      backupScheduleEnabled: false,
      capabilities: { can_execute: true, can_add_backup: true, can_delete_backup: false, can_restore_backup: false, can_view_backups: true, can_view_optimized: true, can_view_trash: false },
    });
    const sysExecText = textOf(sysExec.renderer.root);
    assert.ok(sysExecText.includes('Paused'));
    assert.ok(sysExecText.includes('Git source deployments skip backups by default.'));
    const enableBackupBtn = sysExec.renderer.root.findAllByType('button').find(b => textOf(b).includes('Enable daily backups'));
    assert.ok(enableBackupBtn, 'Authorized operator sees Enable daily backups toggle when paused');
    await act(async () => {
      await enableBackupBtn.props.onClick();
    });
    assert.equal(sysExec.posts[0]?.url, '/admin/system-health/backup-schedule');
    assert.deepEqual(sysExec.posts[0]?.data, { enabled: true });
    sysExec.cleanup();

    const mediaDenied = mount(dropshipMediaCode, 'MediaCleanup', {
      audit: { supplier_products: 10, supplier_masters_files: 20, supplier_masters_formatted: '5.0 MB' },
      orphan_scan: { orphaned_count: 3, orphaned_formatted: '1.2 MB', total_files: 20, total_formatted: '5.0 MB', files: [{ filename: 'orphan1.webp', formatted: '400 KB', age_days: 5, modified_at: '2026-12-10' }] },
      capabilities: { can_execute: false, can_view_storage: false, can_view_system_health: false, can_view_optimized_images: false },
    });
    assert.equal(mediaDenied.renderer.root.findAllByType('button').some(b => textOf(b).includes('Clean Unreferenced Masters')), false);
    assert.ok(textOf(mediaDenied.renderer.root).includes('Read-only view'));
    mediaDenied.cleanup();

    const gitViewOnly = mount(gitRepoCode, 'GitRepository', {
      settings: { enabled: true, repository_url: 'https://github.com/SH4RTH4K/CartVantage.git', branch: 'main', remote_name: 'origin', authentication: 'none' },
      status: { status: 'Update Available', local: 'aaaa', remote: 'bbbb', commits: [] },
      history: [{ id: 1, status: 'success', commit_subject: 'Test deploy', deployed_commit: 'aaaa', migration_status: 'successful', health_status: 'passed' }],
      gitStorage: { exists: true, formatted: '155.0 MB', pack_formatted: '148.5 MB', low_space_warning: true, free_formatted: '0 B', quota_percent: 103.1 },
      capabilities: { can_edit: false, can_execute: false, can_view_system_health: true },
    });
    const gitText = textOf(gitViewOnly.renderer.root);
    assert.ok(gitText.includes('155.0 MB'));
    assert.ok(gitText.includes('Low free disk headroom'));
    assert.ok(gitText.includes('Source-only deploy (no pre-deploy backup created)'));
    assert.equal(gitViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Save settings')), false);
    assert.equal(gitViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Rollback')), false);
    assert.equal(gitViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Optimize .git pack')), false);
    assert.equal(gitViewOnly.renderer.root.findAllByType('button').some(b => textOf(b).includes('Prune recovery branches')), false);
    gitViewOnly.cleanup();

    const gitExec = mount(gitRepoCode, 'GitRepository', {
      settings: { enabled: true, repository_url: 'https://github.com/SH4RTH4K/CartVantage.git', branch: 'main', remote_name: 'origin', authentication: 'none' },
      status: { status: 'Up to date', local: 'aaaa1111', remote: 'aaaa1111', commits: [] },
      history: [],
      gitStorage: {
        exists: true,
        formatted: '120 MB',
        pack_formatted: '115 MB',
        low_space_warning: false,
        recovery_branches: [{ name: 'deployment-recovery/20261223', commit: 'abc1234' }],
      },
      capabilities: { can_edit: true, can_execute: true, can_view_system_health: true },
    });
    const pullBtn = gitExec.renderer.root.findAllByType('button').find(b => textOf(b).includes('Pull latest'));
    assert.ok(pullBtn);
    assert.equal(Boolean(pullBtn.props.disabled), true, 'Pull latest stays disabled unless status is Update Available');

    const beforeConfirms = confirmCalls.length;
    const optimizeBtn = gitExec.renderer.root.findAllByType('button').find(b => textOf(b).includes('Optimize .git pack'));
    assert.ok(optimizeBtn);
    assert.equal(Boolean(optimizeBtn.props.disabled), false);
    await act(async () => {
      await optimizeBtn.props.onClick();
    });
    assert.equal(confirmCalls.length > beforeConfirms, true);
    assert.equal(gitExec.posts.some(p => p.url === '/admin/system/git-repository/optimize'), true);

    const beforePruneConfirms = confirmCalls.length;
    const pruneBtn = gitExec.renderer.root.findAllByType('button').find(b => textOf(b).includes('Prune recovery branches (1)'));
    assert.ok(pruneBtn);
    await act(async () => {
      await pruneBtn.props.onClick();
    });
    assert.equal(confirmCalls.length > beforePruneConfirms, true);
    assert.equal(gitExec.posts.some(p => p.url === '/admin/system/git-repository/prune-recovery'), true);
    gitExec.cleanup();

    // Responsive layout regression checks for OptimizedImages/Index (xl), GitRepository (xl), & MediaCleanup (no shrink-0 wrap lock).
    assert.equal(optIndexCode.includes('xl:hidden'), true);
    assert.equal(optIndexCode.includes('hidden xl:block'), true);
    assert.equal(gitRepoCode.includes('xl:hidden'), true);
    assert.equal(gitRepoCode.includes('hidden xl:block'), true);
    assert.equal(gitRepoCode.includes('hidden lg:block'), false, 'GitRepository tables should use xl breakpoint so 1024px laptops render full-width cards without horizontal table clipping');
    assert.equal(dropshipMediaCode.includes('lg:flex-row') && dropshipMediaCode.includes('min-w-0'), true);
    assert.equal(/className="flex flex-wrap items-center gap-2 shrink-0"/.test(dropshipMediaCode), false);
  } finally {
    if (globalThis.window) {
      globalThis.window.showConfirm = prevShowConfirm;
      globalThis.window.confirm = prevConfirm;
    }
  }
});
