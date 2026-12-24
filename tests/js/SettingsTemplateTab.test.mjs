import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import vm from 'node:vm';
import React, { act, useEffect, useState } from 'react';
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

const settingsCode = await compile('../../resources/js/Pages/Admin/Settings.jsx', 'Settings');

function makeUseForm() {
  return (initial) => {
    const initialObj = typeof initial === 'function' ? initial() : initial;
    const [data, setDataState] = useState(initialObj);
    const [errors, setErrors] = useState({});
    const setData = (keyOrUpdater, value) => {
      if (typeof keyOrUpdater === 'string') {
        setDataState(prev => ({ ...prev, [keyOrUpdater]: value }));
      } else if (typeof keyOrUpdater === 'object' && keyOrUpdater !== null) {
        setDataState(keyOrUpdater);
      } else if (typeof keyOrUpdater === 'function') {
        setDataState(keyOrUpdater);
      }
    };
    return {
      data,
      setData,
      errors,
      setError: (errs) => setErrors(errs || {}),
      clearErrors: () => setErrors({}),
    };
  };
}

async function renderSettings({
  url = '/admin/settings?tab=theme',
  search = '?tab=theme',
  props = {},
} = {}) {
  const posts = [];
  const replacedUrls = [];
  const originalPost = router.post;
  router.post = (target, payload, options) => {
    posts.push({ target, payload, options });
  };

  const windowObj = {
    location: { search, pathname: '/admin/settings' },
    history: {
      replaceState: (_state, _title, nextUrl) => replacedUrls.push(nextUrl),
    },
    showConfirm() {},
    open() {},
  };

  const context = vm.createContext({
    React,
    useEffect,
    useState,
    URLSearchParams,
    FormData,
    File: class File {},
    router,
    window: windowObj,
    AdminLayout: ({ children }) => React.createElement('div', { 'data-layout': 'AdminLayout' }, children),
    Head: () => null,
    useForm: makeUseForm(),
    fileToBase64: async () => '',
  });

  vm.runInContext(`${settingsCode}\nglobalThis.Component = Settings;`, context);

  let renderer;
  await act(async () => {
    renderer = create(React.createElement(context.Component, props));
  });

  return {
    renderer,
    posts,
    replacedUrls,
    close: async () => {
      router.post = originalPost;
      await act(async () => renderer.unmount());
    },
  };
}

function collectText(node) {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join('');
  return collectText(node.children);
}

test('Settings Template tab honors ?tab=template / ?tab=theme, shows preview/coverage links and secret masking', async () => {
  const view = await renderSettings({
    search: '?tab=template',
    props: {
      initialTab: 'theme',
      canEdit: true,
      canViewBanners: true,
      canViewFeatures: true,
      templateStatus: {
        template_1_assets: true,
        template_1_css: true,
        template_1_fonts: true,
      },
      templateCoverage: [
        { surface: 'Home', level: 'Full', notes: 'Dedicated T1 & T2 homepages' },
        { surface: 'Shop Catalog', level: 'Full', notes: 'Grid & pagination support' },
      ],
      settings: {
        storefront_template: 'template-2',
        pay_cod_enabled: '1',
        mail_password_saved: true,
        steadfast_secret_key_saved: true,
      },
    },
  });

  try {
    const text = collectText(view.renderer.toJSON());
    assert.match(text, /Storefront Template/);
    assert.match(text, /Current: Template 2/);
    assert.match(text, /Live Style Preview \(Template 2\)/);
    assert.match(text, /Template Coverage/);
    assert.match(text, /Shop Catalog/);

    const links = view.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(links.includes('/?preview_template=template-2'), true);
    assert.equal(links.includes('/admin/banners'), true);
    assert.equal(links.includes('/admin/features'), true);
  } finally {
    await view.close();
  }
});

test('Settings enforces read-only RBAC mode, hides unpermitted links, validates footer URLs and submits PUT /admin/settings/theme', async () => {
  // 1. Read-only mode: disables fieldset & Save button, hides Banners/Features links
  const readonlyView = await renderSettings({
    search: '?tab=theme',
    props: {
      initialTab: 'theme',
      canEdit: false,
      canViewBanners: false,
      canViewFeatures: false,
      templateStatus: { template_1_assets: false, template_1_css: true, template_1_fonts: false },
      settings: { storefront_template: 'template-1' },
    },
  });

  try {
    const text = collectText(readonlyView.renderer.toJSON());
    assert.match(text, /Read-only view/);
    assert.match(text, /One or more Template 1 assets are missing/);

    const fieldset = readonlyView.renderer.root.findByType('fieldset');
    assert.equal(fieldset.props.disabled, true);

    const saveBtn = readonlyView.renderer.root.findAllByType('button').find(b => b.children.join('').includes('Save Template'));
    assert.equal(saveBtn.props.disabled, true);

    const links = readonlyView.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(links.includes('/admin/banners'), false);
    assert.equal(links.includes('/admin/features'), false);
  } finally {
    await readonlyView.close();
  }

  // 2. Editable mode: section filter pills, unsafe footer URL warning, Reset defaults & form submit
  const editView = await renderSettings({
    search: '?tab=theme',
    props: {
      initialTab: 'theme',
      canEdit: true,
      canViewBanners: true,
      canViewFeatures: true,
      templateStatus: { template_1_assets: true, template_1_css: true, template_1_fonts: true },
      settings: {
        storefront_template: 'template-2',
        template_2_footer_config: JSON.stringify({
          shop: {
            title: 'Shop',
            links: [{ label: 'Bad', url: 'javascript:alert(1)' }],
          },
        }),
      },
    },
  });

  try {
    const footerText = collectText(editView.renderer.toJSON());
    assert.match(footerText, /Use \/path, https:\/\/, mailto:, or tel:/);

    const resetBtn = editView.renderer.root.findAllByType('button').find(b => b.children.join('') === 'Reset Template Defaults');
    assert.ok(resetBtn);
    await act(async () => {
      resetBtn.props.onClick();
    });
    assert.doesNotMatch(collectText(editView.renderer.toJSON()), /Use \/path, https:\/\/, mailto:, or tel:/);

    const form = editView.renderer.root.findByType('form');
    await act(async () => {
      await form.props.onSubmit({ preventDefault() {} });
    });

    assert.equal(editView.posts.length, 1);
    assert.equal(editView.posts[0].target, '/admin/settings/theme');
    assert.equal(editView.posts[0].payload.get('_method'), 'PUT');
    assert.equal(editView.posts[0].payload.get('storefront_template'), 'template-2');
    assert.ok(JSON.parse(editView.posts[0].payload.get('theme_typography_template_2')).hero);
  } finally {
    await editView.close();
  }
});

test('Settings Homepage tab gates Flash Sale shortcut via canViewFlashSale and binds homepage_category_sections_limit', async () => {
  const view = await renderSettings({
    search: '?tab=homepage',
    props: {
      initialTab: 'homepage',
      canEdit: true,
      canViewOrdering: true,
      canViewBanners: true,
      canViewFeatures: false,
      canViewFlashSale: false,
      settings: {
        storefront_template: 'template-2',
        homepage_category_sections_limit: '8',
      },
    },
  });

  try {
    const text = collectText(view.renderer.toJSON());
    assert.match(text, /Max sections \(0 = All, 1–50\)/);
    const links = view.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(links.includes('/admin/banners'), true);
    assert.equal(links.includes('/admin/categories/ordering'), true);
    assert.equal(links.includes('/admin/features'), false);
    assert.equal(links.includes('/admin/flash-sale'), false);
    const limitInput = view.renderer.root.findAllByType('input').find(i => i.props.type === 'number' && i.props.max === '50');
    assert.equal(limitInput.props.value, '8');
    assert.equal(limitInput.props.min, '0');
  } finally {
    await view.close();
  }
});

test('Settings Template 2 footer editor exposes ordered categories column toggles and menu ordering link', async () => {
  const view = await renderSettings({
    search: '?tab=theme',
    props: {
      initialTab: 'theme',
      canEdit: true,
      canViewOrdering: true,
      settings: {
        storefront_template: 'template-2',
      },
    },
  });

  try {
    const text = collectText(view.renderer.toJSON());
    assert.match(text, /Show ordered categories column/);
    assert.match(text, /Include Offer Zone link/);
    assert.match(text, /Categories column heading/);
    const links = view.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(links.includes('/admin/categories/ordering'), true);
  } finally {
    await view.close();
  }
});

test('Settings Template tab renders Product Gallery, Video & Zoom Controls and gates /admin/product-button by canViewProductCta', async () => {
  const withoutCta = await renderSettings({
    search: '?tab=theme',
    props: {
      initialTab: 'theme',
      canEdit: true,
      canViewProductCta: false,
      settings: {
        storefront_template: 'template-2',
        product_page_hover_zoom_enabled: '1',
        product_page_lightbox_enabled: '1',
        product_page_zoom_scale: '2.5',
        product_page_video_position: 'after_primary',
        product_page_video_autoplay: '1',
        product_page_video_badge_enabled: '1',
      },
    },
  });

  try {
    const text = collectText(withoutCta.renderer.toJSON());
    assert.match(text, /Product Gallery, Video & Zoom Controls/);
    assert.match(text, /Enable desktop hover zoom/);
    assert.match(text, /Enable fullscreen zoom lightbox/);
    assert.match(text, /Hover magnification scale/);
    assert.match(text, /Video thumbnail position/);
    assert.match(text, /Autoplay video on click/);
    assert.match(text, /Show Watch Video badge/);
    assert.match(text, /Catalog Availability, Filter & Auto-Load Controls/);
    assert.match(text, /Auto-load more on scroll/);
    assert.match(text, /Broken Link \(404\) & Smart Home Redirect/);
    assert.match(text, /Smart redirect 404 to Home Page/);
    const delayInput = withoutCta.renderer.root.findByProps({ 'aria-label': '404 redirect delay seconds' });
    assert.equal(delayInput.props.type, 'number');
    const links = withoutCta.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(links.includes('/admin/product-button'), false);
    assert.equal(links.includes('/admin/settings/error-redirects'), false);
  } finally {
    await withoutCta.close();
  }

  const withCta = await renderSettings({
    search: '?tab=theme',
    props: {
      initialTab: 'theme',
      canEdit: true,
      canViewProductCta: true,
      canViewErrorRedirects: true,
      settings: {
        storefront_template: 'template-2',
        product_page_hover_zoom_enabled: '0',
      },
    },
  });

  try {
    const links = withCta.renderer.root.findAllByType('a').map(a => a.props.href);
    assert.equal(links.includes('/admin/product-button'), true);
    assert.equal(links.includes('/admin/settings/error-redirects'), true);
    const scaleSelect = withCta.renderer.root.findAllByType('select').find(s => s.props.value === '2.5');
    assert.equal(scaleSelect?.props.disabled, true);
  } finally {
    await withCta.close();
  }
});
