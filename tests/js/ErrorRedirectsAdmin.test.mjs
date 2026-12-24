import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useMemo, useState } from 'react';
import { create } from 'react-test-renderer';
import { router } from '@inertiajs/react';
import { transformWithOxc } from 'vite';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

async function compile(relative, component) {
  const filename = new URL(relative, import.meta.url);
  const source = (await readFile(filename, 'utf8'))
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];\r?\n/gm, '')
    .replace(`export default function ${component}`, `function ${component}`);
  return (await transformWithOxc(source, filename.pathname, { jsx: { runtime: 'classic' } })).code;
}

const errorRedirectsCode = await compile('../../resources/js/Pages/Admin/ErrorRedirects.jsx', 'ErrorRedirects');

function textContent(node) {
  return node.children
    .map(child => (typeof child === 'string' ? child : textContent(child)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SAMPLE_CONFIG = {
  global: {
    admin_stay_in_portal: true,
    show_search_on_errors: true,
    show_suggestions_on_404: true,
    show_support_cta: true,
  },
  rules: {
    '404': { code: 404, label: 'Not Found', group: '4xx', trigger_hint: 'Missing links', enabled: true, delay_seconds: 6, target_mode: 'home', custom_url: '', title: 'Missing', message: 'Gone', cta_label: 'Home' },
    '401': { code: 401, label: 'Unauthorized', group: '4xx', trigger_hint: 'Auth required', enabled: true, delay_seconds: 5, target_mode: 'login', custom_url: '', title: 'Login', message: 'Sign in', cta_label: 'Login' },
    '403': { code: 403, label: 'Forbidden', group: '4xx', trigger_hint: 'Denied', enabled: true, delay_seconds: 8, target_mode: 'home', custom_url: '', title: 'Forbidden', message: 'No access', cta_label: 'Back' },
    '405': { code: 405, label: 'Method Not Allowed', group: '4xx', trigger_hint: 'Wrong verb', enabled: true, delay_seconds: 6, target_mode: 'home', custom_url: '', title: 'Method error', message: 'Use form', cta_label: 'Home' },
    '419': { code: 419, label: 'Page Expired', group: '4xx', trigger_hint: 'CSRF timeout', enabled: true, delay_seconds: 4, target_mode: 'reload', custom_url: '', title: 'Expired', message: 'Refresh', cta_label: 'Refresh' },
    '429': { code: 429, label: 'Too Many Requests', group: '4xx', trigger_hint: 'Rate limit', enabled: true, delay_seconds: 8, target_mode: 'reload', custom_url: '', title: 'Rate limit', message: 'Wait', cta_label: 'Retry' },
    '500': { code: 500, label: 'Server Error', group: '5xx', trigger_hint: 'Server crash', enabled: true, delay_seconds: 10, target_mode: 'home', custom_url: '', title: 'Server issue', message: 'Try later', cta_label: 'Home' },
    '503': { code: 503, label: 'Service Unavailable', group: '5xx', trigger_hint: 'Maintenance', enabled: true, delay_seconds: 15, target_mode: 'reload', custom_url: '', title: 'Maintenance', message: 'Back soon', cta_label: 'Check' },
  },
};

function renderErrorRedirects({ canEdit = true, canViewSettings = true } = {}) {
  const puts = [];
  const posts = [];
  const originalPost = router.post;
  router.post = (url, data, opts) => posts.push({ url, data, opts });

  const useForm = (initial) => {
    const [data, setDataState] = useState(initial);
    const setData = (k, v) => {
      if (typeof k === 'string') {
        setDataState(prev => ({ ...prev, [k]: v }));
      } else {
        setDataState(k);
      }
    };
    return {
      data,
      setData,
      put: (url, opts) => puts.push({ url, data, opts }),
      processing: false,
      errors: {},
      isDirty: false,
    };
  };

  const context = {
    React,
    useEffect,
    useMemo,
    useState,
    window: { showConfirm: (opts) => opts.onConfirm() },
    Head: ({ children }) => React.createElement('div', null, children),
    Link: ({ href, children, className }) => React.createElement('a', { href, className }, children),
    AdminLayout: ({ children }) => React.createElement('div', { 'data-layout': 'admin' }, children),
    router,
    useForm,
    usePage: () => ({ props: { flash: {}, errors: {} } }),
  };

  vm.runInNewContext(`${errorRedirectsCode}; globalThis.__ErrorRedirects = ErrorRedirects;`, context);

  let renderer;
  act(() => {
    renderer = create(React.createElement(context.__ErrorRedirects, {
      config: SAMPLE_CONFIG,
      defaults: SAMPLE_CONFIG,
      statusOrder: [404, 401, 403, 405, 419, 429, 500, 503],
      targetOptions: [
        { value: 'home', label: 'Home Page (/)' },
        { value: 'shop', label: 'Shop Catalog (/shop)' },
        { value: 'login', label: 'Sign In (/login)' },
        { value: 'reload', label: 'Reload Current Page' },
        { value: 'previous', label: 'Previous Page' },
        { value: 'custom', label: 'Custom Internal Path' },
      ],
      canEdit,
      canViewSettings,
      canViewSystemHealth: true,
      storeContact: { phone: '01700000000' },
    }));
  });

  return {
    renderer,
    puts,
    posts,
    cleanup: () => {
      router.post = originalPost;
    },
  };
}

test('ErrorRedirects restricts 503 options to loop-safe modes, filters rules, and submits PUT /admin/settings/error-redirects', async () => {
  const ctx = renderErrorRedirects({ canEdit: true });
  try {
    const mode503 = ctx.renderer.root.findByProps({ id: 'rule-503-mode' });
    const options503 = mode503.findAllByType('option').map(o => o.props.value);
    assert.deepEqual(options503, ['reload', 'custom']);

    const delay419 = ctx.renderer.root.findByProps({ id: 'rule-419-delay' });
    await act(async () => {
      delay419.props.onChange({ target: { value: '9' } });
    });

    const form = ctx.renderer.root.findByType('form');
    await act(async () => {
      form.props.onSubmit({ preventDefault() {} });
    });

    assert.equal(ctx.puts.length, 1);
    assert.equal(ctx.puts[0].url, '/admin/settings/error-redirects');
    assert.equal(ctx.puts[0].data.rules['419'].delay_seconds, 9);

    const resetBtn = ctx.renderer.root.findAllByType('button').find(b => textContent(b) === 'Reset Defaults');
    assert.ok(resetBtn);
    await act(async () => {
      resetBtn.props.onClick();
    });
    assert.equal(ctx.posts[0].url, '/admin/settings/error-redirects/reset');
  } finally {
    ctx.cleanup();
  }
});

test('ErrorRedirects enforces read-only view and hides Save/Reset buttons when canEdit is false', () => {
  const ctx = renderErrorRedirects({ canEdit: false, canViewSettings: false });
  try {
    const text = textContent(ctx.renderer.root);
    assert.match(text, /Read-only view/);
    assert.doesNotMatch(text, /Save Error Rules/);
    assert.doesNotMatch(text, /Reset Defaults/);
    assert.equal(ctx.renderer.root.findByProps({ id: 'rule-404-enabled' }).props.disabled, true);
  } finally {
    ctx.cleanup();
  }
});
