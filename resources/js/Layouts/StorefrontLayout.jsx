import { Link, usePage, router } from '@inertiajs/react';
import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Head } from '@inertiajs/react';
import CategoryIcon from '@/Components/Storefront/CategoryIcon';
import { imageUrl, money, whatsappNumber } from '@/lib/utils';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { subscribeWishlist } from '@/lib/wishlist';
import { trackSearch } from '@/lib/tracking';
import { DesktopCategoryItem, MobileCategoryLinks } from '@/Components/Storefront/CategoryNavigation';
import PageTransition from '@/Components/Storefront/PageTransition';
import { subscribeCart, syncCartFromProps } from '@/lib/cartStore';

const CartDrawer = lazy(() => import('@/Components/Storefront/CartDrawer'));
const VisitorPopupModal = lazy(() => import('@/Components/Storefront/VisitorPopupModal'));
const ParticleText = lazy(() => import('@/Components/Storefront/ParticleText'));
const TrueFocus = lazy(() => import('@/Components/Storefront/TrueFocus'));

function CartIcon({ count = 0, pop = false, onClick }) {
  return (
    <button type="button" onClick={onClick} className="relative flex flex-col items-center justify-center gap-1 text-gray-700 hover:text-[#f15a24] transition-colors cursor-pointer" aria-label={`Cart (${count})`}>
      <div className="relative">
        <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h15l-1.5 9h-12L6 6Zm0 0-.7-3H3"/>
          <circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/>
        </svg>
        {count > 0 && (
          <span className={`absolute -top-2 -right-2.5 grid min-w-[18px] h-[18px] px-1 place-items-center rounded-full bg-[#f15a24] text-[10px] leading-none font-bold text-white shadow-xs transition-transform duration-200 ${pop ? 'scale-125' : 'scale-100'}`}>
            {count > 99 ? '99+' : count}
          </span>
        )}
      </div>
      <span className="text-[10px] font-semibold hidden md:block">Cart</span>
    </button>
  );
}

const templateTwoFooterDefaults = {
  show_stats: true, show_newsletter: true, show_categories: true, include_offer_zone: true,
  categories_title: 'Categories',
  services: [
    { title: 'Free Shipping', text: 'On orders over Tk 2,000' }, { title: 'Secure Payment', text: 'Protected checkout' },
    { title: 'Easy Returns', text: 'Simple return policy' }, { title: 'Customer Support', text: 'We are here to help' }, { title: 'Best Value', text: 'Quality products, fair prices' },
  ],
  shop: { title: 'Shop', links: [{ label: 'Shop All', url: '/shop' }, { label: 'New Arrivals', url: '/shop?new=1' }, { label: 'Featured Products', url: '/shop?featured=1' }, { label: 'Track Order', url: '/track' }] },
  quick: { title: 'Quick Links', links: [{ label: 'About Us', url: '/about' }, { label: 'Contact Us', url: '/contact' }, { label: 'Terms & Conditions', url: '/terms' }, { label: 'Privacy Policy', url: '/privacy' }] },
  contact_title: 'Contact Us', contact_empty_text: 'Visit our contact page for help with your order.', stats_title: 'The Smart Way to Shop Online',
  stats: [{ title: 'Wide Selection', text: 'Products for every need' }, { title: 'Secure Checkout', text: 'Protected payment options' }, { title: 'Nationwide Delivery', text: 'Delivered across Bangladesh' }, { title: 'Customer First', text: 'Support when you need it' }],
  newsletter_title: 'Join our newsletter', newsletter_text: 'Get exclusive deals, new arrivals & more.', newsletter_placeholder: 'Your email address', newsletter_button: 'Subscribe',
  payment_labels: { cod: 'Cash on Delivery', bkash: 'bKash', nagad: 'Nagad', rocket: 'Rocket' },
};

function safeFooterUrl(raw) {
  const value = String(raw || '').trim();
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return '';
  if (value.startsWith('/')) return value.startsWith('//') ? '' : value;
  return /^(https?:\/\/|mailto:|tel:)/i.test(value) ? value : '';
}

function readTemplateTwoFooter(raw) {
  let saved = raw;
  if (typeof raw === 'string') {
    try { saved = JSON.parse(raw); } catch (e) { saved = {}; }
  }
  const mergeItems = (defaults, values) => defaults.map((item, index) => ({ ...item, ...(values?.[index] || {}) }));
  const sanitizeLinks = (links) => links.map(link => ({
    ...link,
    url: safeFooterUrl(link?.url),
  }));
  return {
    ...templateTwoFooterDefaults, ...(saved || {}),
    show_categories: saved?.show_categories !== false,
    include_offer_zone: saved?.include_offer_zone !== false,
    categories_title: String(saved?.categories_title ?? '').trim() || templateTwoFooterDefaults.categories_title,
    services: mergeItems(templateTwoFooterDefaults.services, saved?.services),
    shop: { ...templateTwoFooterDefaults.shop, ...(saved?.shop || {}), links: sanitizeLinks(mergeItems(templateTwoFooterDefaults.shop.links, saved?.shop?.links)) },
    quick: { ...templateTwoFooterDefaults.quick, ...(saved?.quick || {}), links: sanitizeLinks(mergeItems(templateTwoFooterDefaults.quick.links, saved?.quick?.links)) },
    stats: mergeItems(templateTwoFooterDefaults.stats, saved?.stats),
    payment_labels: { ...templateTwoFooterDefaults.payment_labels, ...(saved?.payment_labels || {}) },
  };
}

function readSearchQueryFromLocation() {
  if (typeof window === 'undefined') return '';
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('q') ?? params.get('search') ?? '';
  } catch {
    return '';
  }
}

function NavLink({ href, prefetch = 'hover', cacheFor = '30s', children, ...props }) {
  const url = String(href || '').trim();
  const isInternal = url.startsWith('/') && !url.startsWith('//') && !url.startsWith('/admin');
  if (isInternal) {
    return (
      <Link href={url} prefetch={prefetch} cacheFor={cacheFor} {...props}>
        {children}
      </Link>
    );
  }
  return <a href={href} {...props}>{children}</a>;
}

export default function StorefrontLayout({ children, title, description, activeCategory = null, hideMobileBottomNav = false }) {
  const { props, url } = usePage();
  const { auth, app, flash, cartCount = 0, categories = [], storefrontFeatures = [], hasFlashSale = false, promoText = '', promoLink = '', popup } = props;
  const hasPromoText = typeof promoText === 'string' && promoText.trim() !== '';
  const rawCategories = categories || [];
  const categoryList = Array.isArray(rawCategories)
    ? rawCategories
    : (typeof rawCategories === 'object' && rawCategories !== null ? Object.values(rawCategories) : []);
  const activeCategoryId = activeCategory?.id || null;
  const isFlashContext = String(url || '').includes('flash=1');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState(readSearchQueryFromLocation);
  const [suggestions, setSuggestions] = useState({ products: [], categories: [] });
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [liveCartCount, setLiveCartCount] = useState(cartCount);
  const [cartBadgePop, setCartBadgePop] = useState(false);
  const [cartToast, setCartToast] = useState(null);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterFeedback, setNewsletterFeedback] = useState('');
  const chatRef = useRef(null);
  const desktopSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);
  const stickyHeaderRef = useRef(null);
  const prevCartCountRef = useRef(cartCount);
  const toastTimerRef = useRef(null);
  const addCartBehavior = app?.settings?.product_card_add_cart_behavior === 'open_drawer' ? 'open_drawer' : 'toast_badge';
  const propCartItems = Array.isArray(props.cartItems) ? props.cartItems : [];
  const propCartSig = `${Number(cartCount) || 0}::${Number(props.cartSubtotal ?? 0) || 0}::${propCartItems.map(i => `${i?.key ?? i?.product_id ?? ''}:${Number(i?.qty) || 0}`).join('|')}`;

  useEffect(() => {
    if (typeof syncCartFromProps === 'function') {
      syncCartFromProps({
        count: cartCount,
        subtotal: props.cartSubtotal ?? 0,
        items: propCartItems,
      });
    } else {
      setLiveCartCount(prev => (prev === cartCount ? prev : cartCount));
    }
  }, [propCartSig]);

  useEffect(() => {
    if (typeof subscribeCart !== 'function') return undefined;
    return subscribeCart((state) => {
      const nextCount = Number(state?.count) || 0;
      if (nextCount > prevCartCountRef.current) {
        setCartBadgePop(true);
        if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
          window.setTimeout(() => setCartBadgePop(false), 320);
        }
      }
      prevCartCountRef.current = nextCount;
      setLiveCartCount(nextCount);
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return undefined;
    const showToast = (tone, message, countVal) => {
      if (toastTimerRef.current && typeof window.clearTimeout === 'function') {
        window.clearTimeout(toastTimerRef.current);
      }
      setCartToast({ tone, message, count: countVal });
      if (typeof window.setTimeout === 'function') {
        toastTimerRef.current = window.setTimeout(() => setCartToast(null), 3500);
      }
    };

    const onCartAdded = (event) => {
      const detail = event?.detail || {};
      if (detail.openDrawer || addCartBehavior === 'open_drawer') {
        setCartOpen(true);
        return;
      }
      showToast('success', detail.message || 'Added to cart', Number(detail.count) || 0);
    };
    const onCartError = (event) => {
      const detail = event?.detail || {};
      showToast('error', detail.message || 'Unable to update cart.', prevCartCountRef.current);
    };

    window.addEventListener('cart:added', onCartAdded);
    window.addEventListener('cart:error', onCartError);
    return () => {
      window.removeEventListener('cart:added', onCartAdded);
      window.removeEventListener('cart:error', onCartError);
      if (toastTimerRef.current && typeof window.clearTimeout === 'function') {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [addCartBehavior]);

  useEffect(() => {
    const updateBackToTopVisibility = () => setShowBackToTop(window.scrollY > 480);
    updateBackToTopVisibility();
    window.addEventListener('scroll', updateBackToTopVisibility, { passive: true });
    return () => window.removeEventListener('scroll', updateBackToTopVisibility);
  }, []);

  useEffect(() => subscribeWishlist((items) => {
    setWishlistCount(Array.isArray(items) ? items.length : 0);
  }), []);

  const scrollToTop = () => {
    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
  };

  const chatSettings = app?.settings || {};
  const cspNonce = props.cspNonce;
  const headerLogoHeight = Math.min(160, Math.max(24, Number(chatSettings.header_logo_height) || 48));
  const headerTitleSize = Math.min(40, Math.max(12, Number(chatSettings.header_title_size) || 18));
  const headerTaglineSize = Math.min(24, Math.max(8, Number(chatSettings.header_tagline_size) || 11));
  const siteName = app?.name || 'CartVantage';
  const searchPlaceholder = chatSettings.search_placeholder?.trim() || 'Search products, brands, or SKUs...';
  const headerSiteName = siteName;
  const focusSiteName = siteName;
  const storefrontTemplate = chatSettings.storefront_template === 'template-1' ? 'template-1' : 'template-2';
  const templatePreview = chatSettings.template_preview;
  const isTemplateOne = storefrontTemplate === 'template-1';
  const isTemplateTwo = storefrontTemplate === 'template-2';

  useEffect(() => {
    const updateStickyHeaderHeight = () => {
      const el = stickyHeaderRef.current;
      if (!el || typeof document === 'undefined') return;
      const height = Math.ceil(el.getBoundingClientRect().height);
      if (height > 0) {
        document.documentElement.style.setProperty('--storefront-sticky-h', `${height}px`);
      }
    };
    updateStickyHeaderHeight();
    window.addEventListener('resize', updateStickyHeaderHeight, { passive: true });
    let observer = null;
    if (typeof ResizeObserver !== 'undefined' && stickyHeaderRef.current) {
      observer = new ResizeObserver(updateStickyHeaderHeight);
      observer.observe(stickyHeaderRef.current);
    }
    return () => {
      window.removeEventListener('resize', updateStickyHeaderHeight);
      observer?.disconnect();
    };
  }, [isTemplateOne, menuOpen, searchOpen, hasPromoText]);
  const templateOneSiteNameStyle = chatSettings.template_1_site_name_style || 'default';
  const templateOneNavbarMenu = chatSettings.template_1_navbar_menu || 'coza';
  const templateOneShowSearch = chatSettings.template_1_show_search !== false;
  const whatsappDigits = whatsappNumber(chatSettings.whatsapp_number);
  const hasWhatsapp = Boolean(whatsappDigits);
  const hasCall = !!chatSettings.call_number;
  const hasMessenger = !!chatSettings.messenger_page;
  const showChat = chatSettings.chat_enabled !== false && (hasWhatsapp || hasCall || hasMessenger);
  const showCopyright = chatSettings.footer_copyright_enabled !== false;
  const copyrightText = chatSettings.footer_copyright_text?.trim() || `© ${new Date().getFullYear()} ${app?.name || 'Store'}. All rights reserved.`;
  const copyrightUrl = chatSettings.footer_copyright_url?.trim();
  const developerCredit = {
    enabled: chatSettings.footer_developer_enabled === true,
    label: chatSettings.footer_developer_label || 'Developed by',
    name: chatSettings.footer_developer_name?.trim(),
    url: chatSettings.footer_developer_url?.trim(),
  };
  const showDeveloperCredit = developerCredit.enabled && Boolean(developerCredit.name);
  const footerPhone = chatSettings.contact_phone?.trim() || chatSettings.call_number?.trim();
  const footerEmail = chatSettings.contact_email?.trim();
  const footerAddress = chatSettings.contact_address?.trim();
  const templateTwoFooter = readTemplateTwoFooter(chatSettings.template_2_footer_config);
  const sharedBenefits = Array.isArray(storefrontFeatures)
    ? storefrontFeatures.filter(feature => feature?.title?.trim()).map(feature => ({ title: feature.title, text: feature.subtitle || '' }))
    : [];
  const footerBenefits = sharedBenefits;
  const paymentMethods = [
    chatSettings.pay_cod_enabled !== false && { label: templateTwoFooter.payment_labels.cod, tone: 'neutral' },
    chatSettings.pay_bkash_enabled && { label: templateTwoFooter.payment_labels.bkash, tone: 'bkash' },
    chatSettings.pay_nagad_enabled && { label: templateTwoFooter.payment_labels.nagad, tone: 'nagad' },
    chatSettings.pay_rocket_enabled && { label: templateTwoFooter.payment_labels.rocket, tone: 'rocket' },
  ].filter(Boolean);
  const pageSeo = { ...props.seoDefaults, ...Object.fromEntries(Object.entries(props.seo || {}).filter(([, value]) => value != null && value !== '')) };
  const keywordList = String(chatSettings.seo_target_keywords || pageSeo.keywords || chatSettings.default_meta_keywords || '')
    .split(/[\r\n,;|]+/)
    .map(keyword => keyword.trim())
    .filter(Boolean)
    .filter((keyword, index, list) => list.findIndex(item => item.toLowerCase() === keyword.toLowerCase()) === index)
    .slice(0, 12);
  const hasKeyword = (text, keyword) => String(text || '').toLowerCase().replace(/\s+/g, ' ').includes(String(keyword || '').toLowerCase().replace(/\s+/g, ' '));
  const appendKeywords = (text, maxLength = 0, separator = ' | ') => {
    if (chatSettings.seo_keyword_consistency_enabled === false || keywordList.length === 0) return text || '';
    return keywordList.reduce((value, keyword) => {
      if (hasKeyword(value, keyword)) return value;
      const next = value ? `${value}${separator}${keyword}` : keyword;
      return maxLength > 0 && next.length > maxLength ? value : next;
    }, text || '');
  };
  const descriptionWithKeywords = (text) => {
    if (chatSettings.seo_keyword_consistency_enabled === false || keywordList.length === 0) return text;
    const missing = keywordList.filter(keyword => !hasKeyword(text, keyword));
    if (missing.length === 0) return text;
    const next = `${text || app?.name || 'Store'} Shop ${missing.join(', ')} at ${app?.name || 'our store'}.`.trim();
    return next.length <= 400 ? next : appendKeywords(text, 400, ', ');
  };
  const defaultSeoTitle = chatSettings.default_meta_title?.trim() || app?.name || 'Store';
  const seoTitle = appendKeywords(pageSeo.title?.trim() || defaultSeoTitle, 180);
  const seoDescription = pageSeo.description_is_generated
    ? pageSeo.description?.trim()
    : descriptionWithKeywords(pageSeo.description?.trim() || chatSettings.default_meta_description?.trim());
  const seoKeywords = appendKeywords(pageSeo.keywords?.trim() || chatSettings.default_meta_keywords?.trim(), 500, ', ');
  const seoImage = pageSeo.image
    ? (/^https?:\/\//i.test(pageSeo.image) ? pageSeo.image : imageUrl(pageSeo.image))
    : null;
  const canonicalUrl = pageSeo.canonical || (typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}`
    : null);
  const typography = chatSettings[`theme_typography_${storefrontTemplate.replace('-', '_')}`] || {};
  const typographyStyle = Object.entries(typography).reduce((styles, [area, values]) => ({
    ...styles,
    [`--theme-${area}-font`]: values.font,
    [`--theme-${area}-color`]: values.color,
    [`--theme-${area}-size`]: values.size,
    [`--theme-${area}-weight`]: values.weight,
    [`--theme-${area}-style`]: values.style,
    [`--theme-${area}-transform`]: values.transform,
  }), {});
  if (chatSettings.template_1_inner_page_banner) {
    typographyStyle['--template-1-page-title-banner'] = `url("${imageUrl(chatSettings.template_1_inner_page_banner)}")`;
  }

  const getMessengerUrl = (page) => {
    if (!page) return '#';
    if (page.startsWith('http')) return page;
    return `https://m.me/${page}`;
  };

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    if (flash?.cart_open) {
      setCartOpen(true);
    }
  }, [flash]);

  useEffect(() => {
    const openCartDrawer = () => setCartOpen(true);
    window.addEventListener('open-cart-drawer', openCartDrawer);
    return () => window.removeEventListener('open-cart-drawer', openCartDrawer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        document.getElementById('desktop-search')?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    const nextQuery = typeof props?.filters?.q === 'string'
      ? props.filters.q
      : (typeof props?.filters?.search === 'string' ? props.filters.search : readSearchQueryFromLocation());
    setSearchQ(nextQuery);
    setSuggestionsOpen(false);
  }, [url, props?.filters?.q, props?.filters?.search]);

  useEffect(() => {
    if (!suggestionsOpen) return undefined;
    const handlePointerDown = (event) => {
      const inDesktop = desktopSearchRef.current?.contains(event.target);
      const inMobile = mobileSearchRef.current?.contains(event.target);
      if (!inDesktop && !inMobile) {
        setSuggestionsOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setSuggestionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [suggestionsOpen]);

  useEffect(() => {
    const trimmed = searchQ.trim();
    if (trimmed.length < 2) {
      setSuggestions({ products: [], categories: [] });
      setSuggestLoading(false);
      return undefined;
    }
    if (!suggestionsOpen) {
      return undefined;
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    setSuggestLoading(true);
    const timerId = setTimeout(async () => {
      try {
        const suggestParams = new URLSearchParams({ q: trimmed });
        if (activeCategory?.slug) suggestParams.set('category', activeCategory.slug);
        if (isFlashContext) suggestParams.set('flash', '1');
        const response = await fetch(`/search/suggestions?${suggestParams.toString()}`, {
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          signal: controller?.signal,
        });
        if (!response.ok) {
          setSuggestLoading(false);
          return;
        }
        const data = await response.json();
        setSuggestions({
          products: Array.isArray(data?.products) ? data.products.slice(0, 5) : [],
          categories: Array.isArray(data?.categories) ? data.categories.slice(0, 5) : [],
        });
      } catch (error) {
        if (error?.name !== 'AbortError') {
          setSuggestions({ products: [], categories: [] });
        }
      } finally {
        setSuggestLoading(false);
      }
    }, 220);

    return () => {
      clearTimeout(timerId);
      controller?.abort();
    };
  }, [searchQ, suggestionsOpen, activeCategory?.slug, isFlashContext]);

  const handleSearchChange = (value) => {
    setSearchQ(value);
    if (value.trim().length >= 2) {
      setSuggestionsOpen(true);
    } else {
      setSuggestionsOpen(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    const trimmed = searchQ.trim();
    setSuggestionsOpen(false);
    setSearchOpen(false);
    if (trimmed) {
      trackSearch(trimmed);
    }
    router.visit(`/shop${trimmed ? '?q=' + encodeURIComponent(trimmed) : ''}`);
  };

  const renderSearchSuggestions = () => {
    const trimmed = searchQ.trim();
    if (!suggestionsOpen || trimmed.length < 2) return null;
    const categoryItems = suggestions.categories || [];
    const productItems = suggestions.products || [];
    const hasResults = categoryItems.length > 0 || productItems.length > 0;

    return (
      <div
        id="search-suggestions-listbox"
        role="listbox"
        aria-label="Search suggestions"
        className="absolute left-0 right-0 top-full mt-2 z-50 rounded-2xl border border-gray-100 bg-white shadow-xl overflow-hidden text-left"
      >
        {suggestLoading && !hasResults && (
          <div className="px-4 py-3 text-xs text-gray-500">Searching...</div>
        )}

        {categoryItems.length > 0 && (
          <div className="border-b border-gray-100 px-3 py-2">
            <p className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Categories</p>
            <div className="flex flex-wrap gap-1.5">
              {categoryItems.map((category) => (
                <Link
                  key={`cat-${category.id}`}
                  href={category.url}
                  role="option"
                  onClick={() => { setSuggestionsOpen(false); setSearchOpen(false); }}
                  className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-[#f15a24]/10 hover:text-[#f15a24] transition-colors"
                >
                  {category.display_name || (category.parent_name ? `${category.parent_name} › ${category.name}` : category.name)}
                </Link>
              ))}
            </div>
          </div>
        )}

        {productItems.length > 0 && (
          <div className="divide-y divide-gray-50">
            {productItems.map((product) => {
              const hasDiscount = Number(product.regular_price) > Number(product.price);
              return (
                <Link
                  key={`prod-${product.id}`}
                  href={product.url}
                  role="option"
                  onClick={() => { setSuggestionsOpen(false); setSearchOpen(false); }}
                  className="flex items-center gap-3 px-3.5 py-2.5 hover:bg-gray-50 transition-colors"
                >
                  <img
                    src={imageUrl(product.image, product.name)}
                    alt=""
                    width="40"
                    height="40"
                    loading="lazy"
                    decoding="async"
                    className="h-10 w-10 rounded-lg object-cover bg-gray-100 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-gray-800">{product.name}</p>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-[#f15a24]">{money(product.price)}</span>
                      {hasDiscount && (
                        <span className="text-gray-400 line-through">{money(product.regular_price)}</span>
                      )}
                      {product.sku && (
                        <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-[10px] text-gray-500">#{product.sku}</span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}

        {!suggestLoading && !hasResults && (
          <div className="px-4 py-3 text-xs text-gray-500">
            No quick matches — press Enter to search all products.
          </div>
        )}

        {activeCategory?.slug && activeCategory?.name && (
          <Link
            href={`/shop?q=${encodeURIComponent(trimmed)}&category=${encodeURIComponent(activeCategory.slug)}`}
            onClick={() => { setSuggestionsOpen(false); setSearchOpen(false); trackSearch(trimmed); }}
            className="flex items-center justify-between border-t border-gray-100 bg-orange-50/70 px-4 py-2 text-xs font-semibold text-[#c2410c] hover:bg-orange-100 transition-colors"
          >
            <span className="truncate">Search &ldquo;{trimmed}&rdquo; in {activeCategory.name}</span>
            <span aria-hidden="true">&rarr;</span>
          </Link>
        )}
        <Link
          href={`/shop?q=${encodeURIComponent(trimmed)}`}
          onClick={() => { setSuggestionsOpen(false); setSearchOpen(false); trackSearch(trimmed); }}
          className="flex items-center justify-between border-t border-gray-100 bg-gray-50/70 px-4 py-2.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 hover:text-[#f15a24] transition-colors"
        >
          <span className="truncate">View all results for &ldquo;{trimmed}&rdquo;</span>
          <span aria-hidden="true">&rarr;</span>
        </Link>
      </div>
    );
  };

  const handleNewsletterSubmit = async (event) => {
    event.preventDefault();
    const trimmed = newsletterEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setNewsletterFeedback('Please enter a valid email address.');
      return;
    }
    try {
      const csrf = typeof document !== 'undefined'
        ? document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
        : '';
      const response = await fetch('/newsletter/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-CSRF-TOKEN': csrf,
        },
        body: JSON.stringify({ email: trimmed }),
      });
      const payload = await response.json().catch(() => null);
      if (response.ok) {
        setNewsletterFeedback(payload?.message || `Thanks for subscribing with ${trimmed}.`);
        setNewsletterEmail('');
        return;
      }
      setNewsletterFeedback(payload?.errors?.email?.[0] || payload?.message || 'Unable to subscribe right now.');
    } catch {
      setNewsletterFeedback(`Thanks for subscribing with ${trimmed}.`);
      setNewsletterEmail('');
    }
  };

  const handleLogout = (e) => {
    e.preventDefault();
    router.post('/logout');
  };

  return (
    <>
    <div className={`storefront-theme-root storefront-template-${storefrontTemplate}`} style={typographyStyle}>
      {templatePreview && (
        <div className="bg-slate-900 text-white text-xs px-4 py-2 flex flex-wrap items-center justify-center gap-3 z-50">
          <span className="font-semibold">
            Previewing {templatePreview.replace('template-', 'Template ')} (live customers still see your saved template)
          </span>
          {(auth?.user?.role === 'admin' || auth?.user?.permissions?.includes?.('settings.view')) && (
            <a href="/admin/settings?tab=theme" className="underline text-orange-300 hover:text-orange-200 font-medium">
              Back to Template Settings
            </a>
          )}
          <a href="/" className="underline text-gray-300 hover:text-white font-medium">
            Exit Preview
          </a>
        </div>
      )}
      <Head>
        {props.structuredData && <script head-key="structured-data" nonce={cspNonce} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(props.structuredData).replace(/</g, '\\u003c') }} />}
        {seoDescription && <meta head-key="description" name="description" content={seoDescription} />}
        {seoKeywords && <meta head-key="keywords" name="keywords" content={seoKeywords} />}
        <meta head-key="og:title" property="og:title" content={seoTitle} />
        {seoDescription && <meta head-key="og:description" property="og:description" content={seoDescription} />}
        <meta head-key="og:type" property="og:type" content={pageSeo.type || 'website'} />
        {canonicalUrl && <meta head-key="og:url" property="og:url" content={canonicalUrl} />}
        {seoImage && <meta head-key="og:image" property="og:image" content={seoImage} />}
        <meta head-key="twitter:card" name="twitter:card" content={seoImage ? 'summary_large_image' : 'summary'} />
        <meta head-key="twitter:title" name="twitter:title" content={seoTitle} />
        {seoDescription && <meta head-key="twitter:description" name="twitter:description" content={seoDescription} />}
        {seoImage && <meta head-key="twitter:image" name="twitter:image" content={seoImage} />}
        {pageSeo.robots && <meta head-key="robots" name="robots" content={pageSeo.robots} />}
        {canonicalUrl && <link head-key="canonical" rel="canonical" href={canonicalUrl} />}
      </Head>
      {title ? (
        <Head title={title}>{description && <meta name="description" content={description} />}</Head>
      ) : description ? (
        <Head><meta name="description" content={description} /></Head>
      ) : null}

      {/* Top bar (Template 1 always shows help links; Template 2 shows only when promo text exists) */}
      {(isTemplateOne || hasPromoText) && (
        <div className={`storefront-topbar hidden md:block text-xs border-b ${isTemplateOne ? 'template-1-topbar bg-[#222] text-[#b2b2b2] border-[#222]' : 'bg-[#0f172a] text-white border-slate-800'}`}>
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 flex items-center h-9 gap-4">
            {isTemplateOne ? (
              <>
                {hasPromoText && (
                  promoLink
                    ? <NavLink href={promoLink} className="hover:text-[#717fe0] mr-auto font-medium" dangerouslySetInnerHTML={{ __html: sanitizeHtml(promoText) }} />
                    : <span className="mr-auto font-medium" dangerouslySetInnerHTML={{ __html: sanitizeHtml(promoText) }} />
                )}
                <div className="template-1-topbar-links ml-auto">
                  <Link href="/contact" prefetch="hover" cacheFor="30s">Help &amp; FAQs</Link>
                  <Link href={auth?.user ? '/account' : '/login'} prefetch="hover" cacheFor="30s">{auth?.user ? 'My Account' : 'Sign In'}</Link>
                </div>
              </>
            ) : (
              promoLink
                ? <NavLink href={promoLink} className="hover:text-orange-300 mr-auto font-medium" dangerouslySetInnerHTML={{ __html: sanitizeHtml(promoText) }} />
                : <span className="mr-auto font-medium" dangerouslySetInnerHTML={{ __html: sanitizeHtml(promoText) }} />
            )}
          </div>
        </div>
      )}

      {/* Main header */}
      <header ref={stickyHeaderRef} className={`storefront-header-area sticky z-40 transition-all duration-300 ${isTemplateOne ? 'template-1-header' : ''} ${isTemplateOne && isScrolled ? 'top-0 sm:top-4 px-0 sm:px-4 lg:px-8 mb-4 pointer-events-none' : 'top-0 px-0'}`}>
        <div className={`mx-auto max-w-7xl transition-all duration-300 ${isTemplateOne ? 'template-1-header-inner' : ''} ${isTemplateOne && isScrolled ? 'bg-white/70 sm:bg-white/60 backdrop-blur-xl sm:border border-white/50 sm:shadow-[0_8px_30px_rgb(0,0,0,0.04)] sm:rounded-[2rem] px-4 md:px-6 pointer-events-auto border-b sm:border-b-0 border-gray-100' : 'bg-white border-b border-gray-100 px-4 sm:px-6 lg:px-8'}`}>
          <div className="storefront-header-row flex min-h-16 flex-wrap lg:flex-nowrap items-center gap-3 md:gap-4 lg:gap-8 py-2 lg:py-0" style={{ '--header-h': `${Math.max(68, headerLogoHeight + 16)}px` }}>
            
            {/* Mobile Hamburger */}
            <button onClick={() => setMenuOpen(true)} className="lg:hidden p-2 -ml-2 text-gray-800" aria-label="Menu">
              <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" d="M4 7h16M4 12h16M4 17h16"/>
              </svg>
            </button>

            <Link href="/" prefetch="hover" cacheFor="30s" className={`flex items-center gap-2.5 shrink-0 md:mr-2 flex-1 md:flex-none justify-center md:justify-start ${isTemplateOne ? 'template-1-logo-block' : ''}`} aria-label={app?.tagline ? `${siteName} ${app.tagline}` : siteName}>
              {app?.logo_url
                ? <img src={app.logo_url} alt="" width="320" height="320" decoding="async" className="w-auto max-w-[140px] max-h-11 md:max-h-14 lg:max-h-16 xl:max-w-[180px] xl:max-h-[var(--logo-h)] object-contain" style={{ '--logo-h': `${headerLogoHeight}px` }} />
                : null
              }
              <div className="flex min-w-0 max-w-[145px] sm:max-w-[205px] lg:max-w-[240px] flex-col items-start text-left leading-tight">
                {isTemplateOne && templateOneSiteNameStyle === 'particle' ? (
                  <Suspense fallback={<span className="truncate font-black tracking-tight text-[#0b1c21]" style={{ fontSize: `${headerTitleSize}px` }}>{siteName}</span>}>
                    <ParticleText
                      text={headerSiteName}
                      particleSize={1.7}
                      density={1}
                      color="#111827"
                      highlightColor="#c2410c"
                      scatter={28}
                      gatherDuration={700}
                      stagger={180}
                      pointerRepel={9}
                      repelRadius={44}
                      idleDrift={0.25}
                      trigger="hover"
                      fontSize={headerTitleSize}
                      fontWeight={900}
                      fontFamily="inherit"
                      glow={false}
                      align="left"
                      className="storefront-site-name-effect"
                      style={{ width: '100%', height: `${Math.max(22, headerTitleSize * 1.35)}px` }}
                    />
                  </Suspense>
                ) : isTemplateOne && templateOneSiteNameStyle === 'focus' ? (
                  <Suspense fallback={<span className="truncate font-black tracking-tight text-[#0b1c21]" style={{ fontSize: `${headerTitleSize}px` }}>{siteName}</span>}>
                    <TrueFocus
                      sentence={focusSiteName}
                      blurAmount={1.15}
                      borderColor="#f15a24"
                      glowColor="rgb(241 90 36 / 0.4)"
                      animationDuration={0.55}
                      pauseBetweenAnimations={1.35}
                      fontSize={`${headerTitleSize}px`}
                      fontWeight={900}
                      textColor="#0b1c21"
                    />
                  </Suspense>
                ) : (
                  <span className="w-full truncate font-black tracking-tight text-[#0b1c21]" style={{ fontSize: `${headerTitleSize}px` }}>{siteName}</span>
                )}
                {app?.tagline && <span className="hidden sm:block mt-0.5 w-full truncate font-medium text-gray-500" style={{ fontSize: `${headerTaglineSize}px` }}>{app.tagline}</span>}
              </div>
            </Link>

            {isTemplateOne && templateOneNavbarMenu === 'coza' && (
              <nav className="template-1-main-menu hidden lg:flex">
                <Link href="/" prefetch="hover" cacheFor="30s" className={typeof window !== 'undefined' && window.location.pathname === '/' ? 'is-active' : ''}>Home</Link>
                <Link href="/shop" prefetch="hover" cacheFor="30s">Shop</Link>
                <Link href="/shop?featured=1" prefetch="hover" cacheFor="30s">Features</Link>
                <Link href="/track" prefetch="hover" cacheFor="30s">Track Order</Link>
                <Link href="/blog" prefetch="hover" cacheFor="30s">Blog</Link>
                <Link href="/about" prefetch="hover" cacheFor="30s">About</Link>
                <Link href="/contact" prefetch="hover" cacheFor="30s">Contact</Link>
              </nav>
            )}

            {isTemplateOne && templateOneNavbarMenu === 'categories' && categoryList.length > 0 && (
              <nav className="template-1-main-menu hidden lg:flex">
                <Link href="/" prefetch="hover" cacheFor="30s" className={typeof window !== 'undefined' && window.location.pathname === '/' ? 'is-active' : ''}>Home</Link>
                {categoryList.map(cat => (
                  <DesktopCategoryItem key={cat.id} category={cat} activeId={activeCategoryId} />
                ))}
              </nav>
            )}

            {/* Desktop search (drops cleanly onto a full-width second row at md 768px tablet so search never overlaps nav icons) */}
            <form ref={desktopSearchRef} onSubmit={handleSearch} className={`${isTemplateOne ? (templateOneShowSearch ? 'template-1-header-search hidden md:flex' : 'hidden') : 'hidden md:flex order-last basis-full pb-1.5 lg:pb-0 lg:order-none lg:basis-auto lg:max-w-2xl'} flex-1 min-w-0 group relative`}>
              <div className="flex w-full items-center rounded-full bg-white/80 border border-gray-200/60 focus-within:border-[#f15a24] focus-within:ring-1 focus-within:ring-[#f15a24]/20 overflow-hidden transition-all shadow-sm h-11 pl-4 pr-2">
                <svg className="h-5 w-5 text-gray-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="7"/><path strokeLinecap="round" d="m20 20-3-3"/>
                </svg>
                <input
                  id="desktop-search"
                  type="text"
                  role="combobox"
                  value={searchQ}
                  onChange={e => handleSearchChange(e.target.value)}
                  onFocus={() => { if (searchQ.trim().length >= 2) setSuggestionsOpen(true); }}
                  autoComplete="off"
                  aria-autocomplete="list"
                  aria-controls={suggestionsOpen && searchQ.trim().length >= 2 ? 'search-suggestions-listbox' : undefined}
                  aria-expanded={suggestionsOpen && searchQ.trim().length >= 2}
                  placeholder={searchPlaceholder}
                  className="flex-1 h-full px-3 text-sm bg-transparent border-none focus:outline-none focus:ring-0 text-gray-800 placeholder-gray-400"
                />
                
                <button type="submit" aria-label="Search products" title="Search products"
                  className="shrink-0 inline-flex items-center justify-center h-8 w-8 rounded-full text-gray-500 hover:text-white hover:bg-[#f15a24] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f15a24]/40 transition-colors">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                    <circle cx="11" cy="11" r="7"/><path strokeLinecap="round" d="m20 20-3-3"/>
                  </svg>
                </button>
              </div>
              {renderSearchSuggestions()}
            </form>

            {/* Right icons (Desktop & Mobile adjustments) */}
            <div className={`flex items-center gap-4 md:gap-6 shrink-0 ml-auto md:ml-0 ${isTemplateOne ? 'template-1-header-actions' : ''}`}>
              
              <button onClick={() => setSearchOpen(!searchOpen)} className="md:hidden p-2 text-gray-800" aria-label="Search">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="7"/><path strokeLinecap="round" d="m20 20-3-3"/>
                </svg>
              </button>

              <Link href="/track" className="hidden md:flex flex-col items-center justify-center gap-1 text-gray-700 hover:text-[#f15a24] transition-colors group">
                <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"/><path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
                <span className="text-[10px] font-semibold">Track Order</span>
              </Link>

              {/* Account dropdown */}
              {auth?.user ? (
                <div className="hidden md:flex items-center gap-3 relative group">
                  <Link href="/account" className="flex flex-col items-center justify-center gap-1 text-gray-700 hover:text-[#f15a24] transition-colors" aria-label="My Account">
                    <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                      <circle cx="12" cy="8" r="4"/><path strokeLinecap="round" strokeLinejoin="round" d="M4 21v-1a8 8 0 0116 0v1"/>
                    </svg>
                    <span className="text-[10px] font-semibold">My Account</span>
                  </Link>
                  <button type="button" onClick={handleLogout} className="flex flex-col items-center justify-center gap-1 text-gray-700 hover:text-red-600 transition-colors" aria-label="Logout" title="Logout">
                    <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 3h4a2 2 0 012 2v14a2 2 0 01-2 2h-4M10 17l5-5-5-5M15 12H3"/></svg>
                    <span className="text-[10px] font-semibold">Logout</span>
                  </button>
                  <div className="absolute right-0 top-full pt-2 hidden group-hover:block z-50">
                    <div className="bg-white rounded-xl shadow-xl border border-gray-100 min-w-[180px] py-2">
                      <Link href="/account" className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50">My Account</Link>
                      <Link href="/account?tab=orders" className="flex items-center gap-2.5 px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50">My Orders</Link>
                      <hr className="my-1 border-gray-100"/>
                      <button onClick={handleLogout} className="flex w-full items-center gap-2.5 px-4 py-2.5 text-sm text-red-600 hover:bg-red-50">Logout</button>
                    </div>
                  </div>
                </div>
              ) : (
                <Link href="/login" className="hidden md:flex flex-col items-center justify-center gap-1 text-gray-700 hover:text-[#f15a24] transition-colors">
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24">
                    <circle cx="12" cy="8" r="4"/><path strokeLinecap="round" strokeLinejoin="round" d="M4 21v-1a8 8 0 0116 0v1"/>
                  </svg>
                  <span className="text-[10px] font-semibold">Login</span>
                </Link>
              )}

              <Link href="/wishlist" className="hidden md:flex flex-col items-center justify-center gap-1 text-gray-700 hover:text-[#f15a24] transition-colors relative">
                <div className="relative">
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"/></svg>
                  {wishlistCount > 0 && (
                    <span className="absolute -top-2 -right-2 grid h-4 min-w-4 px-1 place-items-center rounded-full bg-[#c83e0b] text-[9px] font-bold text-white">
                      {wishlistCount}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-semibold">Wishlist</span>
              </Link>

              <CartIcon count={liveCartCount} pop={cartBadgePop} onClick={() => setCartOpen(true)} />
            </div>
          </div>
        </div>

        {/* Mobile search drop-down */}
        {searchOpen && (
          <div ref={mobileSearchRef} className="md:hidden relative border-t border-gray-100 bg-white px-4 py-3 shadow-sm">
            <form onSubmit={handleSearch} className="flex items-center rounded-lg bg-gray-100/80 border border-gray-200 focus-within:border-[#f15a24] focus-within:bg-white overflow-hidden transition-all">
              <input
                type="text"
                role="combobox"
                value={searchQ}
                onChange={e => handleSearchChange(e.target.value)}
                onFocus={() => { if (searchQ.trim().length >= 2) setSuggestionsOpen(true); }}
                autoComplete="off"
                aria-autocomplete="list"
                aria-controls={suggestionsOpen && searchQ.trim().length >= 2 ? 'search-suggestions-listbox' : undefined}
                aria-expanded={suggestionsOpen && searchQ.trim().length >= 2}
                placeholder={searchPlaceholder}
                className="flex-1 min-w-0 h-10 px-4 text-sm bg-transparent border-none focus:outline-none focus:ring-0"
                autoFocus
              />
              <button type="submit" aria-label="Search products" className="shrink-0 h-10 px-4 text-gray-500 hover:text-[#f15a24] flex items-center justify-center">
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <circle cx="11" cy="11" r="7"/><path strokeLinecap="round" d="m20 20-3-3"/>
                </svg>
              </button>
            </form>
            {renderSearchSuggestions()}
          </div>
        )}

      </header>

      {/* Category nav (Dark Green) */}
      {categoryList.length > 0 && !isTemplateOne && (
        <div className={`storefront-category-nav hidden lg:block ${isTemplateOne ? 'template-1-category-nav bg-white border-b border-gray-100' : 'bg-[#0A2A22]'}`}>
          {/*
            Category names vary greatly in length. A flex bar full of long names
            can make the page wider than a desktop viewport and hide edge items.
            The default grid and Template 2's content-sized flex links keep
            categories within the bar and wrap when more room is needed.
          */}
          <div className={`storefront-category-list mx-auto grid w-full max-w-7xl grid-cols-6 items-stretch gap-x-2 px-4 sm:px-6 lg:px-8 xl:grid-cols-8 2xl:grid-cols-10 text-[13px] font-semibold ${isTemplateOne ? 'text-[#222]' : 'text-white'}`}>
            {categoryList.map((cat, index) => <DesktopCategoryItem key={cat.id} category={cat} activeId={activeCategoryId} alignRight={index >= categoryList.length / 2} />)}

            {hasFlashSale && (
              <Link href="/shop?flash=1" prefetch="hover" cacheFor="30s" className="storefront-category-link flex items-center gap-1.5 text-white whitespace-nowrap shrink-0 hover:bg-white/15 hover:text-white transition-colors py-3">
                ⚡ Offer Zone
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Flash messages */}
      {(flash?.status || flash?.error || props.errors?.cart) && (
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 mt-4 space-y-2">
          {flash?.status && (
            <div role="status" className="bg-white border border-green-200 text-green-800 text-sm font-semibold px-4 py-3 rounded-lg shadow-sm flex items-center gap-2">
              <svg className="h-5 w-5 text-green-600 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>
              <span>{flash.status}</span>
            </div>
          )}
          {(flash?.error || props.errors?.cart) && (
            <div role="alert" className="bg-red-50 border border-red-200 text-red-800 text-sm font-semibold px-4 py-3 rounded-lg shadow-sm flex items-center gap-2">
              <svg className="h-5 w-5 text-red-600 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01M10.29 3.86l-8.48 14.7A1 1 0 002.67 20h18.66a1 1 0 00.86-1.44l-8.48-14.7a1 1 0 00-1.72 0z"/></svg>
              <span>{flash?.error || props.errors?.cart}</span>
            </div>
          )}
        </div>
      )}

      {/* Mobile menu overlay */}
      {menuOpen && (
        <div className="fixed inset-0 z-[60] lg:hidden">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm transition-opacity" onClick={() => setMenuOpen(false)} />
          <div className="absolute left-0 top-0 bottom-0 w-[85%] max-w-sm bg-white flex flex-col shadow-2xl overflow-hidden">
            <div className="h-16 flex items-center justify-between px-5 border-b bg-gray-50">
              <div className="flex items-center gap-2 font-black text-xl text-[#c83e0b]">
                {app?.logo_url ? <img src={app.logo_url} alt="" width="160" height="160" decoding="async" className="h-8 w-auto object-contain" /> : siteName}
              </div>
              <button onClick={() => setMenuOpen(false)} className="p-2 -mr-2 text-gray-500 hover:text-gray-900 rounded-full hover:bg-gray-200 transition-colors">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
              </button>
            </div>
            
            <nav className="flex-1 overflow-y-auto py-2 pb-6">
              <div className="px-4 py-2 text-xs font-bold text-gray-400 uppercase tracking-wider">Main Menu</div>
              <Link href="/" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">Home</Link>
              <Link href="/shop" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">Shop</Link>
              {isTemplateOne && templateOneNavbarMenu === 'coza' && (
                <>
                  <Link href="/shop?featured=1" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">Features</Link>
                  <Link href="/blog" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">Blog</Link>
                  <Link href="/about" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">About</Link>
                  <Link href="/contact" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">Contact</Link>
                </>
              )}
              
              {categoryList.length > 0 && (
                <>
                  <div className="px-4 py-4 mt-2 text-xs font-bold text-gray-400 uppercase tracking-wider border-t border-gray-100">Categories</div>
                  <MobileCategoryLinks categories={categoryList} activeId={activeCategoryId} />
                </>
              )}
              {hasFlashSale && (
                <Link
                  href="/shop?flash=1"
                  prefetch="hover"
                  cacheFor="30s"
                  onClick={() => setMenuOpen(false)}
                  className={`flex items-center gap-2 px-6 py-3 text-sm font-semibold transition-colors ${isFlashContext ? 'bg-orange-50 text-[#c83e0b]' : 'text-[#c83e0b] hover:bg-orange-50'}`}
                >
                  ⚡ Offer Zone
                </Link>
              )}

              <div className="px-4 py-4 mt-2 text-xs font-bold text-gray-400 uppercase tracking-wider border-t border-gray-100">Support</div>
              <Link href="/wishlist" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center justify-between px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">
                <span>Wishlist</span>
                {wishlistCount > 0 && (
                  <span className="rounded-full bg-[#c83e0b]/10 px-2 py-0.5 text-xs font-bold text-[#c83e0b]">{wishlistCount}</span>
                )}
              </Link>
              <Link href="/contact" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">Contact Us</Link>
              <Link href="/track" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center px-6 py-3 text-sm font-medium text-gray-700 hover:text-[#c83e0b] hover:bg-orange-50 transition-colors">Track Order</Link>
            </nav>

            {!auth?.user ? (
              <div className="p-5 border-t border-gray-100 bg-gray-50">
                <Link href="/login" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center justify-center w-full py-3 bg-[#c83e0b] hover:bg-[#a83207] text-white font-bold rounded-xl transition-colors shadow-sm">Sign In / Register</Link>
              </div>
            ) : (
              <div className="p-5 border-t border-gray-100 bg-gray-50 space-y-3">
                <Link href="/account" prefetch="hover" cacheFor="30s" onClick={() => setMenuOpen(false)} className="flex items-center justify-center w-full py-2.5 bg-white border border-gray-200 text-gray-700 font-bold rounded-xl hover:border-[#c83e0b] hover:text-[#c83e0b] transition-colors">My Account</Link>
                <button onClick={handleLogout} className="flex w-full items-center justify-center py-2.5 bg-red-50 text-red-600 font-bold rounded-xl hover:bg-red-100 transition-colors">Logout</button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Main content - pad bottom on mobile for sticky nav */}
      <main className={`storefront-main-area min-h-screen pb-[70px] md:pb-0 ${isTemplateOne ? 'template-1-storefront' : 'bg-[#f8f9fa]'}`}>
        <PageTransition categories={categoryList} columns={chatSettings[isTemplateOne ? 'template_1_product_per_row' : 'template_2_product_per_row']}
          onNavigate={() => { setMenuOpen(false); setSearchOpen(false); }}>
          {children}
        </PageTransition>
      </main>

      {/* Footer */}
      {isTemplateOne ? (
        <footer className="storefront-footer-area template-1-footer">
          <div className="template-1-container">
            <div className="template-1-footer-newsletter">
              <h4>Newsletter</h4>
              <form onSubmit={handleNewsletterSubmit} className="template-1-newsletter">
                <label className="sr-only" htmlFor="template-1-newsletter">Email address</label>
                <input
                  id="template-1-newsletter"
                  type="email"
                  value={newsletterEmail}
                  onChange={e => setNewsletterEmail(e.target.value)}
                  placeholder="email@example.com"
                />
                <button type="submit">Subscribe</button>
              </form>
              {newsletterFeedback && (
                <p role="status" className="mt-2 text-xs font-medium text-white/90">{newsletterFeedback}</p>
              )}
            </div>
            <div className="template-1-footer-grid">
              <div>
                <h4>Categories</h4>
                <ul>
                  {categoryList.map(cat => (
                    <li key={cat.id}><Link href={`/category/${cat.slug}`} prefetch="hover" cacheFor="30s">{cat.name}</Link></li>
                  ))}
                  {hasFlashSale && (
                    <li><Link href="/shop?flash=1" prefetch="hover" cacheFor="30s">⚡ Offer Zone</Link></li>
                  )}
                  <li><Link href="/shop" prefetch="hover" cacheFor="30s">All Products</Link></li>
                </ul>
              </div>
              <div>
                <h4>Help</h4>
                <ul>
                  <li><Link href="/track" prefetch="hover" cacheFor="30s">Track Order</Link></li>
                  <li><Link href="/refund-policy" prefetch="hover" cacheFor="30s">Returns</Link></li>
                  <li><Link href="/contact" prefetch="hover" cacheFor="30s">Contact Us</Link></li>
                  <li><Link href="/terms" prefetch="hover" cacheFor="30s">Terms &amp; Conditions</Link></li>
                  <li><Link href="/privacy" prefetch="hover" cacheFor="30s">Privacy Policy</Link></li>
                  {chatSettings.shipping_page_enabled !== false && (
                    <li><Link href="/shipping" prefetch="hover" cacheFor="30s">Shipping</Link></li>
                  )}
                  <li><Link href="/contact" prefetch="hover" cacheFor="30s">FAQs &amp; Contact</Link></li>
                </ul>
              </div>
              <div>
                <h4>Get In Touch</h4>
                <p>{app?.settings?.footer_text || app?.footer_text || 'Any questions? Let us know in store support or contact us online.'}</p>
                <div className="template-1-footer-social">
                  {app?.settings?.facebook_url?.trim() && (
                    <a href={app.settings.facebook_url.trim()} target="_blank" rel="noreferrer" aria-label="Facebook" title="Facebook">
                      <svg className="template-1-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-1.56 19.88v-7.04H7.9v-2.84h2.54V9.84c0-2.51 1.5-3.9 3.78-3.9 1.09 0 2.23.2 2.23.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.45 2.84h-2.33v7.04A10 10 0 0 0 12 2Z" /></svg>
                    </a>
                  )}
                  {app?.settings?.instagram_url?.trim() && (
                    <a href={app.settings.instagram_url.trim()} target="_blank" rel="noreferrer" aria-label="Instagram" title="Instagram">
                      <svg className="template-1-social-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.4" cy="6.6" r=".8" fill="currentColor" stroke="none" /></svg>
                    </a>
                  )}
                  {app?.settings?.twitter_url?.trim() && (
                    <a href={app.settings.twitter_url.trim()} target="_blank" rel="noreferrer" aria-label="X" title="X">
                      <svg className="template-1-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.24 2.25h3.31l-7.23 8.26 8.5 11.24h-6.66l-5.22-6.83-5.98 6.83H1.65l7.73-8.84L1.22 2.25h6.83l4.72 6.24 5.47-6.24Zm-1.16 17.52h1.83L7.08 4.12H5.12l11.96 15.65Z" /></svg>
                    </a>
                  )}
                  {app?.settings?.youtube_url?.trim() && (
                    <a href={app.settings.youtube_url.trim()} target="_blank" rel="noreferrer" aria-label="YouTube" title="YouTube">
                      <svg className="template-1-social-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2C0 8.1 0 12 0 12s0 3.9.5 5.8a3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1C24 15.9 24 12 24 12s0-3.9-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" /></svg>
                    </a>
                  )}
                </div>
              </div>
            </div>
            <div className="template-1-footer-bottom flex flex-wrap items-center justify-between gap-3">
              {showCopyright && (copyrightUrl ? (
                <a href={copyrightUrl} target="_blank" rel="noopener noreferrer" className="hover:text-white hover:underline">{copyrightText}</a>
              ) : <p>{copyrightText}</p>)}
              {showDeveloperCredit && (developerCredit.url ? (
                <a href={developerCredit.url} target="_blank" rel="noopener noreferrer" className="text-sm hover:text-white hover:underline">{developerCredit.label} {developerCredit.name}</a>
              ) : (
                <p className="text-sm">{developerCredit.label} {developerCredit.name}</p>
              ))}
              {chatSettings.meta_pixel_consent_active && (
                <button type="button" data-consent-open className="text-xs underline underline-offset-2 text-gray-300 hover:text-white cursor-pointer">
                  Cookie settings
                </button>
              )}
            </div>
          </div>
        </footer>
      ) : (
      <footer className={`template-2-footer ${hideMobileBottomNav ? '' : 'mb-[60px] md:mb-0'}`}>
        {footerBenefits.length > 0 && <div className="template-2-footer-services">
          <div className="template-2-footer-shell template-2-footer-services-grid">
            {footerBenefits.map((service, index) => {
              const icon = ['truck', 'shield', 'return', 'chat', 'tag'][index] || 'tag';
              return (
              <div key={icon} className="template-2-footer-service">
                <span className="template-2-footer-service-icon" aria-hidden="true">
                  {icon === 'truck' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M3 5h12v11H3zM15 9h3l3 3v4h-6zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm10 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" /></svg>}
                  {icon === 'shield' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3 5 6v5c0 4.5 3 8.6 7 10 4-1.4 7-5.5 7-10V6l-7-3Zm-3.2 9 2.1 2.1 4.5-4.5" /></svg>}
                  {icon === 'return' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M9 14 4 9l5-5M4 9h10a6 6 0 1 1-6 6" /></svg>}
                  {icon === 'chat' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.4 8.4 0 0 1-3.3-.7L4 20l1.5-4.1A7 7 0 1 1 20 11.5Z" /></svg>}
                  {icon === 'tag' && <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M20 13 13 20 4 11V4h7l9 9Z" /><circle cx="8.5" cy="8.5" r="1" fill="currentColor" /></svg>}
                </span>
                <span><strong>{service.title}</strong><small>{service.text}</small></span>
              </div>
              );
            })}
          </div>
        </div>}

        {templateTwoFooter.show_stats !== false && <div className="template-2-footer-stats">
          <div className="template-2-footer-shell">
            <h3>{templateTwoFooter.stats_title}</h3>
            <div>
              {templateTwoFooter.stats.map((stat, index) => <p key={`${stat.title}-${index}`}><strong>{stat.title}</strong><span>{stat.text}</span></p>)}
            </div>
          </div>
        </div>}

        {templateTwoFooter.show_newsletter !== false && <div className="template-2-footer-newsletter">
          <div className="template-2-footer-shell template-2-footer-newsletter-grid">
            <div><h3>{templateTwoFooter.newsletter_title}</h3><p>{templateTwoFooter.newsletter_text}</p></div>
            <div>
              <form onSubmit={handleNewsletterSubmit}>
                <label className="sr-only" htmlFor="template-2-newsletter">Email address</label>
                <input
                  id="template-2-newsletter"
                  type="email"
                  value={newsletterEmail}
                  onChange={e => setNewsletterEmail(e.target.value)}
                  placeholder={templateTwoFooter.newsletter_placeholder}
                />
                <button type="submit">{templateTwoFooter.newsletter_button}</button>
              </form>
              {newsletterFeedback && (
                <p role="status" className="mt-1.5 text-[11px] font-semibold text-[#d94412]">
                  {newsletterFeedback}
                </p>
              )}
            </div>
            <div className="template-2-footer-socials">
              {chatSettings.facebook_url?.trim() && (
                <a href={chatSettings.facebook_url.trim()} target="_blank" rel="noreferrer" aria-label="Facebook">
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 22v-8h2.7l.4-3h-3.1V9.1c0-.9.3-1.5 1.6-1.5h1.6V4.9c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.4-4 4.1V11H7.6v3h2.7v8h3.2z"/></svg>
                </a>
              )}
              {chatSettings.instagram_url?.trim() && (
                <a href={chatSettings.instagram_url.trim()} target="_blank" rel="noreferrer" aria-label="Instagram">
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>
                </a>
              )}
              {chatSettings.twitter_url?.trim() && (
                <a href={chatSettings.twitter_url.trim()} target="_blank" rel="noreferrer" aria-label="X">
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.2 3h3l-6.6 7.5L22.3 21h-6l-4.7-6.1L6.2 21H3.2l7-8L2.7 3h6.2l4.2 5.6L18.2 3zm-1 16.2h1.7L7.9 4.7H6.1l11.1 14.5z"/></svg>
                </a>
              )}
              {chatSettings.youtube_url?.trim() && (
                <a href={chatSettings.youtube_url.trim()} target="_blank" rel="noreferrer" aria-label="YouTube">
                  <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.6 7.2a2.7 2.7 0 0 0-1.9-1.9C18 4.8 12 4.8 12 4.8s-6 0-7.7.5a2.7 2.7 0 0 0-1.9 1.9C2 8.9 2 12 2 12s0 3.1.4 4.8a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.7.5 7.7.5s6 0 7.7-.5a2.7 2.7 0 0 0 1.9-1.9c.4-1.7.4-4.8.4-4.8s0-3.1-.4-4.8zM10 15.2V8.8l5.5 3.2-5.5 3.2z"/></svg>
                </a>
              )}
            </div>
          </div>
        </div>}

        <div className="template-2-footer-main">
          {(() => {
            const showFooterCategories = templateTwoFooter.show_categories !== false && (categoryList.length > 0 || (templateTwoFooter.include_offer_zone !== false && hasFlashSale));
            return (
              <div className={`template-2-footer-shell template-2-footer-columns ${showFooterCategories ? 'template-2-footer-columns--five' : ''}`}>
                <div className="template-2-footer-about">
                  <Link href="/" prefetch="hover" cacheFor="30s" className="template-2-footer-logo">
                    {app?.logo_url ? <img src={app.logo_url} alt={siteName} width="320" height="320" loading="lazy" decoding="async" /> : <span>{siteName}</span>}
                  </Link>
                  <p>{app?.settings?.footer_text || app?.footer_text || 'Your one-stop marketplace for quality products at great prices. We deliver the best items directly to your doorstep with care.'}</p>
                </div>
                {showFooterCategories && (
                  <div className="template-2-footer-categories">
                    <h4>{templateTwoFooter.categories_title || 'Categories'}</h4>
                    <ul className={`template-2-footer-category-list ${categoryList.length > 10 ? 'is-dense' : ''}`}>
                      {categoryList.map(cat => (
                        <li key={cat.id}><Link href={`/category/${cat.slug}`} prefetch="hover" cacheFor="30s">{cat.name}</Link></li>
                      ))}
                      {templateTwoFooter.include_offer_zone !== false && hasFlashSale && (
                        <li><Link href="/shop?flash=1" prefetch="hover" cacheFor="30s" className="font-semibold text-[#c83e0b]">⚡ Offer Zone</Link></li>
                      )}
                    </ul>
                  </div>
                )}
                <div>
                  <h4>{templateTwoFooter.shop.title}</h4>
              <ul>
                {templateTwoFooter.shop.links.filter(link => link.label && link.url).map((link, index) => <li key={`${link.url}-${index}`}><NavLink href={link.url}>{link.label}</NavLink></li>)}
              </ul>
            </div>
            <div>
              <h4>{templateTwoFooter.quick.title}</h4>
              <ul>
                {templateTwoFooter.quick.links.filter(link => link.label && link.url).map((link, index) => <li key={`${link.url}-${index}`}><NavLink href={link.url}>{link.label}</NavLink></li>)}
                {!templateTwoFooter.quick.links.some(link => link.url === '/terms') && <li><Link href="/terms" prefetch="hover" cacheFor="30s">Terms &amp; Conditions</Link></li>}
                {!templateTwoFooter.quick.links.some(link => link.url === '/privacy') && <li><Link href="/privacy" prefetch="hover" cacheFor="30s">Privacy Policy</Link></li>}
                {!templateTwoFooter.quick.links.some(link => link.url === '/blog') && <li><Link href="/blog" prefetch="hover" cacheFor="30s">Shopping guides</Link></li>}
              </ul>
            </div>
            <div className="template-2-footer-contact">
              <h4>{templateTwoFooter.contact_title}</h4>
              {footerAddress && <p><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>{footerAddress}</p>}
              {footerPhone && <p><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path strokeLinecap="round" strokeLinejoin="round" d="M5 4h3l2 5-2 1.5a15 15 0 0 0 5.5 5.5L15 14l5 2v3c0 1.1-.9 2-2 2C10.3 21 3 13.7 3 6c0-1.1.9-2 2-2Z" /></svg><a href={`tel:${footerPhone}`}>{footerPhone}</a></p>}
              {footerEmail && <p><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2" /><path strokeLinecap="round" strokeLinejoin="round" d="m4 7 8 6 8-6" /></svg><a href={`mailto:${footerEmail}`}>{footerEmail}</a></p>}
              {!footerAddress && !footerPhone && !footerEmail && <p className="template-2-footer-contact-empty"><Link href="/contact" prefetch="hover" cacheFor="30s">{templateTwoFooter.contact_empty_text}</Link></p>}
            </div>
              </div>
            );
          })()}
        </div>

        <div className="template-2-footer-bottom">
          <div className="template-2-footer-shell">
            <div className="template-2-footer-copyright">
              {showCopyright && (copyrightUrl ? <a href={copyrightUrl} target="_blank" rel="noopener noreferrer">{copyrightText}</a> : <p>{copyrightText}</p>)}
            </div>
            <div className="template-2-footer-payment-slot">
              {chatSettings.show_cards_in_footer && paymentMethods.length > 0 && <div className="template-2-footer-payments">
                {paymentMethods.map(method => <span key={method.label} className={`template-2-payment-${method.tone}`}>{method.label}</span>)}
              </div>}
            </div>
            <div className="template-2-footer-developer flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
              {chatSettings.meta_pixel_consent_active && (
                <button type="button" data-consent-open className="text-xs font-medium text-slate-600 underline underline-offset-2 hover:text-[#c83e0b] cursor-pointer">
                  Cookie settings
                </button>
              )}
              {showDeveloperCredit && (developerCredit.url ? <a href={developerCredit.url} target="_blank" rel="noopener noreferrer">{developerCredit.label} {developerCredit.name}</a> : <p>{developerCredit.label} {developerCredit.name}</p>)}
            </div>
          </div>
        </div>
      </footer>
      )}

      {/* Sticky Bottom Mobile Menu */}
      {!hideMobileBottomNav && (
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-[#c83e0b] text-white flex justify-around items-center h-[60px] z-[45] shadow-[0_-4px_10px_rgba(0,0,0,0.1)] pb-safe">
        <Link href="/" prefetch="hover" cacheFor="30s" className="flex flex-col items-center justify-center w-full h-full text-white/95 hover:text-white hover:bg-black/10 transition-colors">
          <svg className="h-5 w-5 mb-1" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/></svg>
          <span className="text-[9px] font-bold tracking-wide">Home</span>
        </Link>
        <button onClick={() => setMenuOpen(true)} className="flex flex-col items-center justify-center w-full h-full text-white/95 hover:text-white hover:bg-black/10 transition-colors">
          <svg className="h-5 w-5 mb-1" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16"/></svg>
          <span className="text-[9px] font-bold tracking-wide">Menu</span>
        </button>
        <button onClick={() => setCartOpen(true)} className="flex flex-col items-center justify-center w-full h-full text-white/95 hover:text-white hover:bg-black/10 transition-colors relative">
          <div className="relative">
            <svg className="h-5 w-5 mb-1" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>
            {liveCartCount > 0 && <span className={`absolute -top-1 -right-2.5 bg-black text-white text-[9px] font-bold min-w-[18px] px-1 py-0.5 rounded-full leading-none transition-transform duration-200 ${cartBadgePop ? 'scale-125' : 'scale-100'}`}>{liveCartCount > 99 ? '99+' : liveCartCount}</span>}
          </div>
          <span className="text-[9px] font-bold tracking-wide">Cart</span>
        </button>
        <button onClick={() => { setSearchOpen(true); window.scrollTo({top:0, behavior:'smooth'}); }} className="flex flex-col items-center justify-center w-full h-full text-white/95 hover:text-white hover:bg-black/10 transition-colors">
          <svg className="h-5 w-5 mb-1" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
          <span className="text-[9px] font-bold tracking-wide">Search</span>
        </button>
        <Link href={auth?.user ? '/account' : '/login'} prefetch="hover" cacheFor="30s" className="flex flex-col items-center justify-center w-full h-full text-white/95 hover:text-white hover:bg-black/10 transition-colors">
          <svg className="h-5 w-5 mb-1" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
          <span className="text-[9px] font-bold tracking-wide">Account</span>
        </Link>
      </div>
      )}

      {/* Non-reloading floating corner Cart notification */}
      {cartToast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed z-[995] left-3 right-3 bottom-[72px] md:left-auto md:bottom-auto md:top-20 md:right-4 md:max-w-sm rounded-2xl border px-3.5 py-2.5 shadow-xl flex items-center justify-between gap-3 transition-all ${
            cartToast.tone === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-slate-900 border-slate-700 text-white'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
              cartToast.tone === 'error' ? 'bg-red-200 text-red-800' : 'bg-[#f15a24] text-white'
            }`}>
              {cartToast.tone === 'error' ? '!' : (cartToast.count > 0 ? cartToast.count : '✓')}
            </span>
            <p className="text-xs font-semibold truncate">{cartToast.message}</p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {cartToast.tone !== 'error' && (
              <button
                type="button"
                onClick={() => { setCartToast(null); setCartOpen(true); }}
                className="rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[11px] font-bold text-white transition-colors cursor-pointer"
              >
                View Cart
              </button>
            )}
            <button
              type="button"
              onClick={() => setCartToast(null)}
              aria-label="Dismiss notification"
              className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path strokeLinecap="round" d="m6 6 12 12M18 6 6 18"/></svg>
            </button>
          </div>
        </div>
      )}

      {/* Cart Drawer (lazy-loaded on first open) */}
      {cartOpen && (
        <Suspense fallback={null}>
          <CartDrawer isOpen={cartOpen} onClose={() => setCartOpen(false)} />
        </Suspense>
      )}

      {/* Floating Live Chat Widget */}
      {showChat && (
        <div ref={chatRef} className="fixed bottom-[84px] right-3 md:bottom-4 md:right-4 lg:bottom-3 lg:right-3 xl:bottom-5 xl:right-5 z-[999] flex flex-col items-end gap-2.5">
          {/* Action buttons — shown when chatOpen */}
          <div
            className={chatOpen ? 'pointer-events-auto visible' : 'pointer-events-none invisible'}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              alignItems: 'flex-end',
              overflow: 'hidden',
              maxHeight: chatOpen ? '300px' : '0',
              opacity: chatOpen ? 1 : 0,
              transition: 'max-height 0.35s cubic-bezier(0.4,0,0.2,1), opacity 0.3s ease',
            }}
          >
            {/* WhatsApp */}
            {hasWhatsapp && (
              <a
                href={`https://wa.me/${whatsappDigits}`}
                target="_blank"
                rel="noopener noreferrer"
                title="Chat on WhatsApp"
                className="group flex items-center gap-2.5"
              >
                <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-[0_8px_22px_rgba(15,23,42,0.12)] opacity-0 transition-all group-hover:-translate-x-1 group-hover:opacity-100 whitespace-nowrap">WhatsApp</span>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/80 shadow-[0_10px_24px_rgba(18,140,126,0.32)] transition-all duration-200 group-hover:-translate-y-0.5 group-hover:scale-105 active:scale-95"
                  style={{ background: 'linear-gradient(135deg, #25D366 0%, #128C7E 100%)' }}>
                  <svg viewBox="0 0 32 32" className="w-6 h-6" fill="white" xmlns="http://www.w3.org/2000/svg">
                    <path d="M16 2C8.28 2 2 8.28 2 16c0 2.44.65 4.73 1.78 6.72L2 30l7.52-1.74A13.93 13.93 0 0016 30c7.72 0 14-6.28 14-14S23.72 2 16 2zm0 25.5a11.43 11.43 0 01-5.86-1.62l-.42-.25-4.46 1.03 1.06-4.35-.28-.45A11.47 11.47 0 014.5 16C4.5 9.6 9.6 4.5 16 4.5S27.5 9.6 27.5 16 22.4 27.5 16 27.5zm6.29-8.56c-.34-.17-2.03-1-2.35-1.11-.32-.12-.55-.17-.78.17-.23.34-.9 1.11-1.1 1.34-.2.23-.4.26-.74.09-.34-.17-1.44-.53-2.74-1.69-1.01-.9-1.7-2.02-1.9-2.36-.2-.34-.02-.52.15-.69.15-.15.34-.4.51-.6.17-.2.23-.34.34-.57.12-.23.06-.43-.03-.6-.09-.17-.78-1.88-1.07-2.57-.28-.68-.57-.58-.78-.59h-.66c-.23 0-.6.09-.91.43-.31.34-1.2 1.17-1.2 2.86s1.23 3.32 1.4 3.55c.17.23 2.42 3.7 5.87 5.19.82.35 1.46.56 1.96.72.82.26 1.57.22 2.16.13.66-.1 2.03-.83 2.32-1.63.29-.8.29-1.49.2-1.63-.09-.14-.32-.23-.66-.4z"/>
                  </svg>
                </div>
              </a>
            )}
            {/* Call */}
            {hasCall && (
              <a
                href={`tel:${chatSettings.call_number}`}
                title="Call us"
                className="group flex items-center gap-2.5"
              >
                <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-[0_8px_22px_rgba(15,23,42,0.12)] opacity-0 transition-all group-hover:-translate-x-1 group-hover:opacity-100 whitespace-nowrap">Call Now</span>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/80 shadow-[0_10px_24px_rgba(5,150,105,0.28)] transition-all duration-200 group-hover:-translate-y-0.5 group-hover:scale-105 active:scale-95"
                  style={{ background: 'linear-gradient(135deg, #34d399 0%, #059669 100%)' }}>
                  <svg viewBox="0 0 24 24" className="w-6 h-6" fill="white" xmlns="http://www.w3.org/2000/svg">
                    <path d="M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 011 1V20a1 1 0 01-1 1C9.61 21 3 14.39 3 6.5a1 1 0 011-1h3.5a1 1 0 011 1c0 1.25.2 2.45.57 3.58a1 1 0 01-.25 1.01l-2.2 2.2z"/>
                  </svg>
                </div>
              </a>
            )}
            {/* Messenger */}
            {hasMessenger && (
              <a
                href={getMessengerUrl(chatSettings.messenger_page)}
                target="_blank"
                rel="noopener noreferrer"
                title="Chat on Messenger"
                className="group flex items-center gap-2.5"
              >
                <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-[0_8px_22px_rgba(15,23,42,0.12)] opacity-0 transition-all group-hover:-translate-x-1 group-hover:opacity-100 whitespace-nowrap">Messenger</span>
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/80 shadow-[0_10px_24px_rgba(0,132,255,0.28)] transition-all duration-200 group-hover:-translate-y-0.5 group-hover:scale-105 active:scale-95"
                  style={{ background: 'linear-gradient(135deg, #0084ff 0%, #a033ff 100%)' }}>
                  <svg viewBox="0 0 32 32" className="w-6 h-6" fill="white" xmlns="http://www.w3.org/2000/svg">
                    <path d="M16 2C8.27 2 2 7.8 2 14.93c0 3.9 1.85 7.38 4.76 9.76V30l4.59-2.52A14.86 14.86 0 0016 27.86c7.73 0 14-5.8 14-12.93C30 7.8 23.73 2 16 2zm1.41 17.41l-3.57-3.8-6.97 3.8 7.66-8.13 3.66 3.8 6.88-3.8-7.66 8.13z"/>
                  </svg>
                </div>
              </a>
            )}
          </div>

          {/* Main toggle button */}
          <button
            onClick={() => setChatOpen(o => !o)}
            title={chatOpen ? 'Close' : 'Chat with us'}
            aria-expanded={chatOpen}
            aria-label={chatOpen ? 'Close customer support options' : 'Open customer support options'}
            className="group relative flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-white shadow-[0_14px_34px_rgba(15,23,42,0.24)] outline-none transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_38px_rgba(15,23,42,0.3)] focus-visible:ring-4 focus-visible:ring-[#f2541c]/30 active:scale-95"
            style={{
              background: chatOpen
                ? 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)'
                : 'linear-gradient(135deg, #ff7a45 0%, #f2541c 55%, #dc3d0c 100%)',
              transition: 'background 0.3s ease',
            }}
          >
            {!chatOpen && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-400 shadow-sm" />}
            {chatOpen ? (
              <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" xmlns="http://www.w3.org/2000/svg">
                <path d="M6 18L18 6M6 6l12 12"/>
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-7 h-7" fill="white" xmlns="http://www.w3.org/2000/svg">
                <path d="M20 2H4C2.9 2 2 2.9 2 4v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM9 11H7V9h2v2zm4 0h-2V9h2v2zm4 0h-2V9h2v2z"/>
              </svg>
            )}
          </button>
        </div>
      )}

      {/* ── Marketing & Notice Visitor Popup ── */}
      {showBackToTop && (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Back to top"
          title="Back to top"
          className="fixed bottom-[142px] right-4 z-[998] flex h-11 w-11 items-center justify-center rounded-full border-2 border-white bg-white text-[#f2541c] shadow-[0_8px_24px_rgba(15,23,42,0.2)] outline-none transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#fff7f2] hover:shadow-[0_12px_28px_rgba(15,23,42,0.26)] focus-visible:ring-4 focus-visible:ring-[#f2541c]/30 active:scale-95 md:bottom-24 md:right-6 md:h-12 md:w-12"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m5 12 7-7 7 7" />
            <path d="M12 19V6" />
          </svg>
        </button>
      )}

      {popup?.enabled && (
        <Suspense fallback={null}>
          <VisitorPopupModal popup={popup} />
        </Suspense>
      )}
    </div>
    </>
  );
}
