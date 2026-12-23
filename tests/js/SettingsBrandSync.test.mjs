import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
import { create } from 'react-test-renderer';
import { Link, router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';
import { imageUrl } from '../../resources/js/lib/utils.js';
import { readStoredWishlist, writeStoredWishlist } from '../../resources/js/lib/wishlist.js';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function compile(relative, component) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace(`export default function ${component}`, `function ${component}`);
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}

const settingsCode = await compile('../../resources/js/Pages/Admin/Settings.jsx', 'Settings');
const adminLoginCode = await compile('../../resources/js/Pages/Admin/Auth/Login.jsx', 'AdminLogin');

function makeUseForm(initialOverrides = {}) {
  return (initial) => {
    const initialObj = { ...(typeof initial === 'function' ? initial() : initial), ...initialOverrides };
    const [data, setDataState] = useState(initialObj);
    const [errors, setErrors] = useState({});
    return {
      data,
      setData: (keyOrUpdater, value) => {
        if (typeof keyOrUpdater === 'string') setDataState(prev => ({ ...prev, [keyOrUpdater]: value }));
        else if (typeof keyOrUpdater === 'function') setDataState(keyOrUpdater);
        else if (keyOrUpdater && typeof keyOrUpdater === 'object') setDataState(keyOrUpdater);
      },
      errors,
      setError: errs => setErrors(errs || {}),
      clearErrors: () => setErrors({}),
      post: () => {},
      processing: false,
    };
  };
}

test('Settings Brand tab renders brand alignment warnings, hides sync for view-only, and triggers sync for editors', async () => {
  const posts = [];
  const origPost = router.post;
  router.post = (url, payload, options) => {
    posts.push({ url, payload, options });
    options?.onFinish?.();
  };

  const createSettingsApp = async (props) => {
    const ctx = vm.createContext({
      React,
      useEffect,
      useState,
      URLSearchParams,
      FormData,
      File: class File {},
      router,
      window: { location: { search: '?tab=brand', pathname: '/admin/settings' }, history: { replaceState() {} }, showConfirm() {}, open() {} },
      AdminLayout: ({ children }) => React.createElement('main', {}, children),
      Head: () => null,
      useForm: makeUseForm(),
      fileToBase64: async () => '',
    });
    vm.runInContext(`${settingsCode}\nglobalThis.Component = Settings;`, ctx);
    let renderer;
    await act(async () => {
      renderer = create(React.createElement(ctx.Component, {
        initialTab: 'brand',
        appName: 'CartVantage',
        settings: { site_name: 'TAQI LIFE', default_meta_title: 'SHARTHAK - Online Shopping Marketplace', search_placeholder: 'Search in SHARTHAK...' },
        brandAudit: {
          app_name: 'CartVantage',
          site_name: 'TAQI LIFE',
          site_matches_app: false,
          conflicts: [{ key: 'default_meta_title', label: 'Default browser/SEO title', value: 'SHARTHAK - Online Shopping Marketplace', detected_brands: ['SHARTHAK'] }],
          legacy_contacts: [{ key: 'contact_email', value: 'support@sharthak.com' }],
          is_aligned: false,
        },
        ...props,
      }));
    });
    return renderer;
  };

  try {
    const viewOnly = await createSettingsApp({ canEdit: false, canViewSeoCompletion: false });
    const viewJson = JSON.stringify(viewOnly.toJSON());
    assert.match(viewJson, /Mismatched or legacy brand names detected/);
    assert.match(viewJson, /SHARTHAK - Online Shopping Marketplace/);
    assert.doesNotMatch(viewJson, /Apply & Sync/);
    assert.doesNotMatch(viewJson, /Review Catalog SEO Names/);
    await act(async () => viewOnly.unmount());

    const editor = await createSettingsApp({ canEdit: true, canViewSeoCompletion: true });
    const editorJson = JSON.stringify(editor.toJSON());
    assert.match(editorJson, /Review Catalog SEO Names/);
    const syncAppBtn = editor.root.findAllByType('button').find(b => b.children.join('').includes('Apply & Sync'));
    const syncSiteBtn = editor.root.findAllByType('button').find(b => b.children.join('').includes('Keep'));
    assert.ok(syncAppBtn);
    assert.ok(syncSiteBtn);

    await act(async () => syncAppBtn.props.onClick());
    assert.deepEqual(posts[0].url, '/admin/settings/brand/sync');
    assert.deepEqual({ ...posts[0].payload }, { mode: 'app_name' });

    await act(async () => syncSiteBtn.props.onClick());
    assert.deepEqual({ ...posts[1].payload }, { mode: 'site_name' });
    await act(async () => editor.unmount());
  } finally {
    router.post = origPost;
  }
});

test('AdminLogin defaults to CartVantage / C initial and wishlist reads legacy sharthak_wishlist fallback cleanly', async () => {
  const ctx = vm.createContext({
    React,
    Head: () => null,
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    useForm: makeUseForm({ username: '', password: '' }),
  });
  vm.runInContext(`${adminLoginCode}\nglobalThis.Component = AdminLogin;`, ctx);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(ctx.Component, { app: {} }));
  });
  const text = JSON.stringify(renderer.toJSON());
  const collectText = node => {
    if (!node) return '';
    if (typeof node === 'string' || typeof node === 'number') return String(node);
    if (Array.isArray(node.children)) return node.children.map(collectText).join('');
    return '';
  };
  const renderedText = collectText(renderer.toJSON());
  assert.match(renderedText, /CartVantage Admin/);
  assert.match(text, /"children":\["C"\]/);
  assert.doesNotMatch(text, /SHARTHAK/);
  await act(async () => renderer.unmount());

  // utils imageUrl default seed uses CartVantage
  assert.match(decodeURIComponent(imageUrl(null)), />CartVantage</);

  // wishlist reads legacy sharthak_wishlist cleanly and migrates on write
  const store = new Map([['sharthak_wishlist', JSON.stringify([{ id: 77, name: 'Demo Item' }])]]);
  const origWin = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
      removeItem: k => store.delete(k),
    },
    dispatchEvent: () => {},
  };
  try {
    assert.deepEqual(readStoredWishlist(), [{ id: 77, name: 'Demo Item' }]);
    writeStoredWishlist([{ id: 77, name: 'Demo Item' }]);
    assert.equal(store.has('cartvantage_wishlist'), true);
    assert.equal(store.has('sharthak_wishlist'), false);
  } finally {
    globalThis.window = origWin;
  }
});
