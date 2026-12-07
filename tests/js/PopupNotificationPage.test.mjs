import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useRef, useState } from 'react';
import { create } from 'react-test-renderer';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function loadPopupComponent() {
  const filename = new URL('../../resources/js/Pages/Admin/Marketing/PopupNotification.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const posts = [];
  function fakeUseForm(initial) {
    const [data, setDataState] = useState(initial);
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
      post: (url, opts) => posts.push({ url, data: { ...data }, opts }),
      processing: false,
      errors: contextErrors,
      recentlySuccessful: false,
    };
  }

  let contextErrors = {};
  const context = vm.createContext({
    React,
    useEffect,
    useRef,
    useState,
    Head: () => null,
    AdminLayout: ({ children }) => React.createElement('main', {}, children),
    fileToBase64: async () => 'data:image/png;base64,AAAA',
    useForm: fakeUseForm,
  });

  vm.runInContext(`${code}\nglobalThis.Component = PopupNotification;`, context);
  return {
    Component: context.Component,
    posts,
    setErrors: e => { contextErrors = e; },
  };
}

async function loadVisitorModal() {
  const filename = new URL('../../resources/js/Components/Storefront/VisitorPopupModal.jsx', import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import .*;\r?\n/gm, '')
    .replace('export default function', 'function');
  const { code } = await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } });

  const store = { sessionStorage: {}, localStorage: {} };
  const context = vm.createContext({
    React,
    useEffect,
    useRef,
    useState,
    Link: ({ href, children, ...rest }) => React.createElement('a', { href, ...rest }, children),
    useModalAccessibility: () => {},
    readBrowserStorage: (kind, key) => store[kind][key] ?? null,
    writeBrowserStorage: (kind, key, val) => { store[kind][key] = val; },
    setTimeout,
    clearTimeout,
  });

  vm.runInContext(`${code}\nglobalThis.Component = VisitorPopupModal;`, context);
  return { Component: context.Component, store };
}

function collectText(node) {
  if (!node) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node.children)) return node.children.map(collectText).join(' ');
  return '';
}

test('popup notification hides save, upload dropzone, presets, and disables inputs when canEdit is false', async () => {
  const { Component } = await loadPopupComponent();
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        canEdit: false,
        settings: {
          popup_enabled: true,
          popup_title: 'Eid Offer',
          popup_text: 'Save 15%',
          popup_image: '/uploads/popups/banner.jpg',
          popup_link: '/shop',
          popup_btn_label: 'Shop Now',
          popup_delay_seconds: 45,
          popup_frequency: 'every_24h',
          popup_version: 2,
        },
      }));
    });

    const text = collectText(renderer.root);
    assert.match(text, /Read-only view/);
    assert.match(text, /Campaign v\s*2/);
    assert.match(text, /Custom \(\s*45\s*s\)/);

    const buttons = renderer.root.findAllByType('button').map(b => collectText(b).trim());
    assert.equal(buttons.includes('Save Popup Settings'), false);
    assert.equal(buttons.includes('Remove Image'), false);
    assert.equal(buttons.includes('Flash Sale Deals'), false);

    const inputs = renderer.root.findAllByType('input');
    assert.equal(inputs.every(i => i.props.disabled === true), true);
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('popup notification surfaces validation errors, applies quick link presets, and posts versioned form', async () => {
  const { Component, posts, setErrors } = await loadPopupComponent();
  setErrors({ popup_link: 'Enter a valid storefront path starting with / or an http(s):// URL.' });
  let renderer;
  try {
    await act(async () => {
      renderer = create(React.createElement(Component, {
        canEdit: true,
        settings: {
          popup_enabled: true,
          popup_title: 'Flash Offer',
          popup_delay_seconds: 3,
          popup_frequency: 'once_per_session',
          popup_version: 3,
        },
      }));
    });

    const text = collectText(renderer.root);
    assert.match(text, /Enter a valid storefront path starting with \//);
    assert.match(text, /Don't show again/);

    const presetBtn = renderer.root.findAllByType('button').find(b => collectText(b).trim() === 'Flash Sale Deals');
    assert.ok(presetBtn);
    await act(async () => {
      presetBtn.props.onClick();
    });

    const form = renderer.root.findByType('form');
    await act(async () => {
      form.props.onSubmit({ preventDefault: () => {} });
    });

    assert.equal(posts.length, 1);
    assert.equal(posts[0].url, '/admin/popup-notification');
    assert.equal(posts[0].data.popup_link, '/shop?flash_sale=1');
  } finally {
    if (renderer) await act(async () => renderer.unmount());
  }
});

test('visitor popup modal skips blank popups, blocks javascript links, and respects versioned session storage', async () => {
  const { Component, store } = await loadVisitorModal();

  // Blank popup never opens even when enabled
  let blankRenderer;
  await act(async () => {
    blankRenderer = create(React.createElement(Component, {
      popup: { enabled: true, title: '', text: '', image: '', btn_label: '', delay_seconds: 0 },
    }));
  });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(blankRenderer.toJSON(), null);
  await act(async () => blankRenderer.unmount());

  // Already dismissed under version 2 does not re-open
  store.sessionStorage.cartvantage_popup_seen_v2 = '1';
  let seenRenderer;
  await act(async () => {
    seenRenderer = create(React.createElement(Component, {
      popup: { enabled: true, title: 'Offer', btn_label: 'Go', delay_seconds: 0, frequency: 'once_per_session', version: 2 },
    }));
  });
  await new Promise(r => setTimeout(r, 25));
  assert.equal(seenRenderer.toJSON(), null);
  await act(async () => seenRenderer.unmount());

  // Bumped to version 3 opens & neutralizes javascript: href
  let liveRenderer;
  await act(async () => {
    liveRenderer = create(React.createElement(Component, {
      popup: {
        enabled: true,
        title: 'Fresh V3 Offer',
        btn_label: 'Claim',
        link: 'javascript:alert(1)',
        delay_seconds: 0,
        frequency: 'once_per_session',
        version: 3,
      },
    }));
  });
  await new Promise(r => setTimeout(r, 25));
  assert.match(collectText(liveRenderer.root), /Fresh V3 Offer/);
  assert.equal(liveRenderer.root.findAllByType('a').length, 0);
  await act(async () => liveRenderer.unmount());
});
