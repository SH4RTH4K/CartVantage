const BLOCKED_TAGS = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed',
  'applet', 'form', 'input', 'button', 'textarea', 'select', 'option',
  'meta', 'link', 'base', 'noscript', 'template', 'svg', 'math',
]);

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'ins',
  'sub', 'sup', 'small', 'mark', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'code', 'hr',
  'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'caption', 'div', 'span', 'figure', 'figcaption',
]);

const GLOBAL_ATTRS = new Set(['class', 'title', 'dir', 'lang', 'style']);
const TAG_ATTRS = {
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading']),
  td: new Set(['colspan', 'rowspan', 'align']),
  th: new Set(['colspan', 'rowspan', 'align']),
};
const SAFE_STYLE_PROPS = new Set([
  'text-align', 'color', 'background-color', 'font-weight', 'font-style',
  'text-decoration', 'list-style-type',
  'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
]);

function isSafeUrl(url, { allowMailTel = false, allowDataImage = false } = {}) {
  const value = String(url || '').trim();
  if (!value) return false;
  const collapsed = value.replace(/[\x00-\x20\x7f]+/g, '');
  if ((value.startsWith('/') && !value.startsWith('//')) || value.startsWith('#')) return true;
  if (/^https?:\/\//i.test(collapsed)) return true;
  if (allowMailTel && /^(mailto|tel):/i.test(collapsed)) return true;
  if (allowDataImage && /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=]+$/i.test(collapsed)) return true;
  return false;
}

function sanitizeStyle(style) {
  const lower = String(style || '').toLowerCase();
  if (lower.includes('url(') || lower.includes('expression(') || lower.includes('@import') || lower.includes('javascript:')) {
    return '';
  }

  return String(style || '')
    .split(';')
    .map((decl) => {
      const idx = decl.indexOf(':');
      if (idx === -1) return null;
      const prop = decl.slice(0, idx).trim().toLowerCase();
      const val = decl.slice(idx + 1).trim();
      if (!val || !SAFE_STYLE_PROPS.has(prop)) return null;
      return /^[#a-z0-9\s.,()%_-]+$/i.test(val) ? `${prop}: ${val}` : null;
    })
    .filter(Boolean)
    .join('; ');
}

function sanitizeNodeChildren(parent) {
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === 8) {
      parent.removeChild(child);
      continue;
    }
    if (child.nodeType !== 1) continue;

    const tag = child.tagName.toLowerCase();
    if (BLOCKED_TAGS.has(tag)) {
      parent.removeChild(child);
      continue;
    }

    sanitizeNodeChildren(child);

    if (!ALLOWED_TAGS.has(tag)) {
      while (child.firstChild) {
        parent.insertBefore(child.firstChild, child);
      }
      parent.removeChild(child);
      continue;
    }

    const allowed = TAG_ATTRS[tag] || new Set();
    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || (!GLOBAL_ATTRS.has(name) && !allowed.has(name))) {
        child.removeAttribute(attr.name);
      }
    }

    if (child.hasAttribute('style')) {
      const clean = sanitizeStyle(child.getAttribute('style'));
      if (clean) child.setAttribute('style', clean);
      else child.removeAttribute('style');
    }

    if (tag === 'a' && child.hasAttribute('href')) {
      if (!isSafeUrl(child.getAttribute('href'), { allowMailTel: true })) {
        child.removeAttribute('href');
      }
      if ((child.getAttribute('target') || '').toLowerCase() === '_blank') {
        child.setAttribute('rel', 'noopener noreferrer');
      }
    }

    if (tag === 'img' && child.hasAttribute('src')) {
      if (!isSafeUrl(child.getAttribute('src'), { allowDataImage: true })) {
        parent.removeChild(child);
      }
    }
  }
}

export function sanitizeHtml(html) {
  const raw = String(html ?? '');
  if (!raw || !/<[a-z/!?]/i.test(raw)) return raw;

  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(raw, 'text/html');
      sanitizeNodeChildren(doc.body);
      return doc.body.innerHTML;
    } catch {
      // Fall through to conservative stripping.
    }
  }

  return raw
    .replace(/<(script|style|iframe|object|embed|svg|math|form|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(href|src)\s*=\s*(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*')/gi, '');
}
