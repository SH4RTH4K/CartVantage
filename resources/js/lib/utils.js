export function money(amount) {
  return '৳' + Number(amount).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export function classNames(...classes) {
  return classes.filter(Boolean).join(' ');
}

// Browser storage can be unavailable (private mode, blocked cookies, or a
// mobile WebView policy). Never let a storage exception prevent the storefront
// React tree from mounting.
export function readBrowserStorage(area, key, fallback = null) {
  try {
    if (typeof window === 'undefined' || !window[area]) return fallback;
    const value = window[area].getItem(key);
    return value === null ? fallback : value;
  } catch {
    return fallback;
  }
}

export function writeBrowserStorage(area, key, value) {
  try {
    if (typeof window === 'undefined' || !window[area]) return false;
    window[area].setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
}

export function removeBrowserStorage(area, key) {
  try {
    if (typeof window === 'undefined' || !window[area]) return false;
    window[area].removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function readStoredJson(area, key, fallback = null) {
  const raw = readBrowserStorage(area, key, null);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function imageUrl(path, seed = 'SHARTHAK') {
  if (path) {
    const value = String(path).trim();

    if (value.startsWith('data:')) {
      return value;
    }

    if (value.startsWith('//')) {
      return 'https:' + value;
    }

    if (value.startsWith('http://') || value.startsWith('https://')) {
      return value.replace(/^http:\/\//i, 'https://');
    }

    if (/^\/?(uploads|storage|media|templates|theme|images)\//i.test(value)) {
      return value.startsWith('/') ? value : '/' + value;
    }

    if (value.startsWith('/public/storage/') || value.startsWith('public/storage/')) {
      return '/' + value.replace(/^\/?public\//, '');
    }

    return value.startsWith('/') ? '/storage' + value : '/storage/' + value;
  }
  
  const label = (seed || 'No image').substring(0, 28);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="720" viewBox="0 0 600 720">
  <rect width="600" height="720" fill="#f5f5f4"/>
  <rect x="40" y="40" width="520" height="640" rx="24" fill="#e7e5e4"/>
  <text x="300" y="370" text-anchor="middle" fill="#a8a29e" font-family="system-ui,sans-serif" font-size="26">${label}</text>
</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/**
 * Converts common Bangladesh phone formats to WhatsApp's international digits.
 * Examples: 01516199674, 8801516199674 and +880 1516-199674 all become
 * 8801516199674. Other already-international numbers are left unchanged.
 */
export function whatsappNumber(phone) {
  let digits = String(phone || '').replace(/\D/g, '');

  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0') && digits.length === 11) return `880${digits.slice(1)}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;

  return digits;
}

export function normalizeBdMobile(phone) {
  let digits = String(phone || '').replace(/\D/g, '');

  if (digits.startsWith('0088')) digits = digits.slice(4);
  else if (digits.length === 13 && digits.startsWith('88')) digits = digits.slice(2);

  return digits;
}

export function isValidBdMobile(phone) {
  const value = String(phone || '').trim();
  if (!/^\+?[0-9][0-9\s\-()]*$/.test(value)) return false;

  return /^01[3-9]\d{8}$/.test(normalizeBdMobile(value));
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = (error) => reject(error);
    reader.readAsDataURL(file);
  });
}
