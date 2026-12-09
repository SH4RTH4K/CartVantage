import { useState, useEffect } from 'react';
import { Link, usePage, router } from '@inertiajs/react';
import { money, imageUrl } from '@/lib/utils';
import PulseHeart from './PulseHeart';
import { trackAddToCart } from '@/lib/tracking';
import ProductAvailability from './ProductAvailability';
import { productAvailability } from '@/lib/productAvailability';

let productPageModule;
const readStoredJson = (area, key, fallback = null) => {
  try {
    if (typeof window === 'undefined' || !window[area]) return fallback;
    const raw = window[area].getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
};
const writeBrowserStorage = (area, key, value) => {
  try {
    if (typeof window === 'undefined' || !window[area]) return false;
    window[area].setItem(key, String(value));
    return true;
  } catch {
    return false;
  }
};
const preloadProductPage = () => {
  productPageModule ??= import('@/Pages/Storefront/Product.jsx');
  return productPageModule;
};

let wishlistCache = null;
const wishlistListeners = new Set();
let wishlistBound = false;

const syncWishlistListeners = () => {
  try {
    const raw = typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem('sharthak_wishlist') : null;
    const parsed = raw ? JSON.parse(raw) : [];
    wishlistCache = Array.isArray(parsed) ? parsed : [];
  } catch {
    wishlistCache = [];
  }
  wishlistListeners.forEach((listener) => listener(wishlistCache));
};

const subscribeWishlist = (listener) => {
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

export default function ProductCard({ product, highlightDiscount = true, priority = false }) {
  const { app, cartItems = [] } = usePage().props;
  const isTemplateOne = app?.settings?.storefront_template === 'template-1';
  const [imageError, setImageError] = useState(false);
  const [inWishlist, setInWishlist] = useState(false);
  const [wishlistCount, setWishlistCount] = useState(0);

  useEffect(() => subscribeWishlist((wishlist) => {
    setInWishlist(wishlist.some(p => p.id === product.id));
    setWishlistCount(wishlist.length);
  }), [product.id]);

  const toggleWishlist = (nextLiked) => {
    let list = Array.isArray(wishlistCache) ? [...wishlistCache] : readStoredJson('localStorage', 'sharthak_wishlist', []);
    if (!Array.isArray(list)) list = [];

    if (!nextLiked) {
      list = list.filter(p => p.id !== product.id);
    } else {
      if (!list.some(p => p.id === product.id)) list.push(product);
    }

    wishlistCache = list;
    writeBrowserStorage('localStorage', 'sharthak_wishlist', JSON.stringify(list));
    wishlistListeners.forEach((listener) => listener(list));
    window.dispatchEvent(new Event('wishlist-updated'));
  };
  
  const regularPrice = Number(product.regular_price) || 0;
  const salePrice = Number(product.sale_price) || 0;
  const hasDiscount = salePrice > 0 && regularPrice > salePrice;
  const discountAmount = hasDiscount ? regularPrice - salePrice : 0;
  const discount = hasDiscount ? Math.round((discountAmount / regularPrice) * 100) : 0;
  const unitPrice = hasDiscount ? salePrice : regularPrice;
  const freeShippingMin = Math.max(0, Number(app?.settings?.free_shipping_min_amount) || 0);
  const qualifiesFreeShipping = Boolean(product.is_free_shipping) || (freeShippingMin > 0 && unitPrice >= freeShippingMin);

  const primaryImage = product.images?.find(img => img.is_primary) || product.images?.[0];
  const productLinkLabel = String(product.name || '').length > 72
    ? `${String(product.name).slice(0, 69).trim()}…`
    : product.name;
  const versionQuery = primaryImage?.updated_at ? `?v=${encodeURIComponent(primaryImage.updated_at)}` : '';
  const url320 = primaryImage?.urls?.[320] || (primaryImage?.id ? `/media/product/${primaryImage.id}/320${versionQuery}` : null);
  const url640 = primaryImage?.urls?.[640] || (primaryImage?.id ? `/media/product/${primaryImage.id}/640${versionQuery}` : null);
  const imageSrc = url640 || imageUrl(primaryImage?.path, product.name);
  const imageSrcSet = url320 && url640 ? `${url320} 320w, ${url640} 640w` : undefined;
  const rating = Math.max(0, Math.min(5, Math.round(parseFloat(product.rating) || 0)));
  const cardBg = app.settings?.product_card_bg_color || '#FFFFFF';
  const cardText = app.settings?.product_card_text_color || '#111827';
  const btnBg = app.settings?.product_card_btn_bg_color || '#f15a24';
  const btnTextColor = app.settings?.product_card_btn_text_color || '#ffffff';
  const alreadyOrdered = cartItems.some(item => Number(item.product_id) === Number(product.id));
  const buyText = alreadyOrdered ? 'Already Ordered' : (app.settings?.product_card_buy_text || 'Order Now');
  const optionsText = app.settings?.product_card_options_text || buyText;
  const ctaAction = app.settings?.product_cta_action === 'checkout' ? 'checkout' : 'cart';
  const hasVariants = Boolean(product.variants_exists);
  const { canOrder: inStock } = productAvailability(product);
  const buttonStyle = {
    backgroundColor: inStock ? btnBg : '#b7bfed',
    color: btnTextColor,
  };
  const buttonClassName = 'storefront-product-button w-full min-w-0 rounded-xl text-[11px] sm:text-[13px] font-bold py-2.5 sm:py-3 transition-all hover:brightness-95 active:scale-[0.99] flex items-center justify-center gap-1.5 shadow-sm text-center';
  const previewCart = (e) => {
    e.preventDefault();
    window.dispatchEvent(new Event('open-cart-drawer'));
  };

  return (
    <article 
      className={`product-card storefront-product-card relative flex flex-col h-full min-w-0 max-w-full overflow-hidden transition-all group ${isTemplateOne ? 'template-1-product-card' : 'rounded-[20px] border border-gray-100 shadow-sm p-2 hover:shadow-[0_8px_30px_rgb(0,0,0,0.08)]'}`}
      style={{ backgroundColor: cardBg }}
    >
      <div className="relative shrink-0 aspect-square">
        <Link
          href={`/product/${product.url_key || product.slug || product.id}`}
          prefetch="hover"
          cacheFor="10s"
          onPointerEnter={preloadProductPage}
          className="block w-full h-full overflow-hidden bg-gray-50 rounded-[14px]"
        >
          {discount > 0 && (
            <span className={`absolute left-2.5 top-2.5 z-10 text-white font-bold rounded-md shadow-sm ${highlightDiscount ? 'bg-[#c83e0b] px-2.5 py-1 text-[10px] sm:text-[11px]' : 'bg-[#047857] px-2 py-0.5 text-[10px] sm:text-[11px]'}`}>
              {highlightDiscount ? `${money(discountAmount)} OFF` : `-${discount}%`}
            </span>
          )}
          {!discount && qualifiesFreeShipping && (
            <span className="absolute left-2.5 top-2.5 z-10 bg-emerald-600 text-white text-[9px] sm:text-[10px] font-bold px-2 py-0.5 rounded-md shadow-xs">
              Free Delivery
            </span>
          )}
          {discount > 0 && qualifiesFreeShipping && (
            <span className="absolute left-2.5 bottom-2.5 z-10 bg-emerald-700 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-md shadow-xs">
              Free Delivery
            </span>
          )}
          {imageSrc && !imageError ? (
            <img src={imageSrc} srcSet={imageSrcSet} sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw" width="640" height="640" decoding="async" fetchPriority={priority ? 'high' : 'auto'} onError={() => setImageError(true)} className="product-img w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" alt={product.name} loading={priority ? 'eager' : 'lazy'} />
          ) : (
            <div className="product-img w-full h-full flex items-center justify-center text-gray-300">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
            </div>
          )}
        </Link>
        <PulseHeart
          liked={inWishlist}
          count={wishlistCount}
          onChange={toggleWishlist}
          showCount={wishlistCount > 0}
          icon="heart"
          idleOutline
          size={20}
          corner={32}
          likedColor="#ff4d6d"
          idleColor="#8b8b93"
          pillColor="#232326"
          textColor="#f5f5f5"
          duration={560}
          dotSize={0.3}
          overshoot={1.7}
          beat={3}
          rollDuration={350}
          disabled={false}
          label={inWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
          description={product.name}
          className="product-card-pulse-heart absolute right-2.5 top-2.5 z-10"
        />
      </div>
      
      <div className="p-3 sm:p-4 flex-1 flex flex-col min-w-0">
        <span className="product-card-category text-[9px] sm:text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1.5 block">
          {product.category?.name || 'Category'}
        </span>
        
        <div className="flex flex-col min-w-0 gap-1.5 mb-3 sm:mb-4">
          <div className="min-w-0">
            <Link
              href={`/product/${product.url_key || product.slug || product.id}`}
              prefetch="hover"
              cacheFor="10s"
              onPointerEnter={preloadProductPage}
              className="storefront-product-title block text-[13px] sm:text-[14px] hover:opacity-80 font-bold transition-colors leading-tight line-clamp-2"
              style={{ color: cardText }}
            >
              {productLinkLabel}
            </Link>
            <p className="mt-1 text-[10px] font-medium text-gray-500 truncate">SKU: <span className="font-mono text-gray-600">{product.sku || '—'}</span></p>
            <ProductAvailability product={product} className="mt-1" />
          </div>
          
          <div className="flex flex-row items-baseline justify-between flex-wrap gap-x-2 gap-y-1 leading-tight mt-0.5">
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="storefront-product-price whitespace-nowrap font-bold text-gray-900 text-[13px] sm:text-[14px]">
                {money(product.sale_price || product.regular_price)}
              </span>
              {product.sale_price && product.regular_price > product.sale_price && (
                <span className="storefront-product-compare-price whitespace-nowrap text-[10px] sm:text-[11px] text-gray-500 line-through">
                  {money(product.regular_price)}
                </span>
              )}
            </div>
            {highlightDiscount && discount > 0 && (
              <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[9px] sm:text-[10px] font-extrabold text-[#c2410c] ring-1 ring-orange-200">
                Save {money(discountAmount)} ({discount}%)
              </span>
            )}
          </div>
        </div>
        
        <div className="mt-auto flex items-center">
          {hasVariants && inStock ? (
            <Link 
              href={`/product/${product.url_key || product.slug || product.id}`}
              prefetch="hover"
              cacheFor="10s"
              onPointerEnter={preloadProductPage}
              style={buttonStyle}
              className={buttonClassName}
            >
              <svg className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/>
              </svg>
              <span className="min-w-0 truncate">{alreadyOrdered ? optionsText : (app.settings?.product_card_options_text || buyText)}</span>
            </Link>
          ) : (
            <button 
              type="button"
              disabled={!inStock}
              onClick={(e) => {
                 e.preventDefault();
                 if (alreadyOrdered) {
                   if (ctaAction === 'checkout') {
                     router.visit('/checkout');
                   } else {
                     previewCart(e);
                   }
                   return;
                 }
                 router.post('/cart/add', {
                     product_id: product.id,
                     qty: 1
                 }, {
                   preserveScroll: true,
                   onSuccess: () => {
                     trackAddToCart({ id: product.id, name: product.name, price: product.sale_price ?? product.regular_price, category: product.category?.name });
                     if (ctaAction === 'checkout') {
                       router.visit('/checkout');
                     }
                   },
                 });
              }}
              style={buttonStyle}
              className={`${buttonClassName} disabled:hover:brightness-100 disabled:active:scale-100 disabled:cursor-not-allowed cursor-pointer`}
            >
              <svg className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/>
              </svg>
              <span className="min-w-0 truncate">{inStock ? buyText : 'Out of Stock'}</span>
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
