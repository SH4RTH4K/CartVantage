const STORAGE_KEY = 'cartvantage_wishlist';
const LEGACY_STORAGE_KEY = 'sharthak_wishlist';

let wishlistCache = null;
const wishlistListeners = new Set();
let wishlistBound = false;

export const readStoredWishlist = () => {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const writeStoredWishlist = (items) => {
  const normalized = Array.isArray(items) ? items : [];
  wishlistCache = normalized;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / private-browsing exceptions cleanly.
  }
  wishlistListeners.forEach((listener) => listener(normalized));
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof Event === 'function') {
    window.dispatchEvent(new Event('wishlist-updated'));
  }
};

const syncWishlistListeners = () => {
  wishlistCache = readStoredWishlist();
  wishlistListeners.forEach((listener) => listener(wishlistCache));
};

export const subscribeWishlist = (listener) => {
  wishlistListeners.add(listener);
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && !wishlistBound) {
    wishlistBound = true;
    window.addEventListener('wishlist-updated', syncWishlistListeners);
    window.addEventListener('storage', syncWishlistListeners);
  }
  if (wishlistCache === null) {
    syncWishlistListeners();
  } else {
    listener(wishlistCache);
  }
  return () => {
    wishlistListeners.delete(listener);
    if (wishlistListeners.size === 0 && wishlistBound && typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      wishlistBound = false;
      window.removeEventListener('wishlist-updated', syncWishlistListeners);
      window.removeEventListener('storage', syncWishlistListeners);
    }
  };
};

const readCsrfToken = () => (
  typeof document !== 'undefined'
    ? document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
    : ''
);

export const toggleWishlistItem = (product, nextLiked = null, isAuthenticated = false) => {
  if (!product?.id) return false;
  const list = [...readStoredWishlist()];
  const exists = list.some((item) => Number(item?.id) === Number(product.id));
  const shouldSave = nextLiked === null ? !exists : Boolean(nextLiked);

  const next = shouldSave
    ? (exists ? list : [...list, product])
    : list.filter((item) => Number(item?.id) !== Number(product.id));

  writeStoredWishlist(next);

  if (isAuthenticated && typeof fetch === 'function') {
    fetch('/wishlist/toggle', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(readCsrfToken() ? { 'X-CSRF-TOKEN': readCsrfToken() } : {}),
      },
      body: JSON.stringify({ product_id: product.id }),
    }).catch(() => {});
  }

  return shouldSave;
};

export const clearWishlistItems = (isAuthenticated = false) => {
  writeStoredWishlist([]);
  if (isAuthenticated && typeof fetch === 'function') {
    fetch('/wishlist/clear', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...(readCsrfToken() ? { 'X-CSRF-TOKEN': readCsrfToken() } : {}),
      },
    }).catch(() => {});
  }
};

export const resolveLiveWishlistItems = async (items = []) => {
  const ids = [...new Set(items.map((item) => Number(item?.id)).filter((id) => Number.isInteger(id) && id > 0))].slice(0, 50);
  if (ids.length === 0 || typeof fetch !== 'function') {
    return items;
  }

  try {
    const response = await fetch(`/api/wishlist/resolve?ids=${ids.join(',')}`, {
      headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (!response.ok) return items;
    const data = await response.json();
    if (!Array.isArray(data?.items)) return items;
    writeStoredWishlist(data.items);
    return data.items;
  } catch {
    return items;
  }
};
