import React, { useState, useMemo, useEffect, useRef } from 'react';
import StorefrontLayout from '@/Layouts/StorefrontLayout';
import ProductAvailability from '@/Components/Storefront/ProductAvailability';
import { productAvailability } from '@/lib/productAvailability';
import { Head, Link, useForm, usePage, router } from '@inertiajs/react';
import ProductCard from '@/Components/Storefront/ProductCard';
import ProductRating from '@/Components/Storefront/ProductRating';
import { money, imageUrl, whatsappNumber } from '@/lib/utils';
import { extractYoutubeId, parseFacebookVideo } from '@/lib/productVideo';
import { subscribeWishlist, toggleWishlistItem } from '@/lib/wishlist';
import { sanitizeHtml } from '@/lib/sanitizeHtml';
import { trackViewItem, trackAddToCart } from '@/lib/tracking';
import { addCartItem, optimisticAddCartItem } from '@/lib/cartStore';

const LazyCodOrderModal = typeof React?.lazy === 'function' && typeof CodOrderModal === 'undefined'
  ? React.lazy(() => import('@/Components/Storefront/CodOrderModal'))
  : null;

const productGalleryImageUrl = (image, width = 960) => {
  if (image?.urls?.[width]) return image.urls[width];
  if (image?.id) {
    const version = image?.updated_at ? `?v=${encodeURIComponent(image.updated_at)}` : '';
    return `/media/product/${image.id}/${width}${version}`;
  }
  return image?.path ? imageUrl(image.path, image?.alt || 'Product') : '';
};

const productGallerySrcSet = (image) => {
  if (!image?.id) return undefined;
  return `${productGalleryImageUrl(image, 320)} 320w, ${productGalleryImageUrl(image, 640)} 640w, ${productGalleryImageUrl(image, 960)} 960w`;
};

const videoThumbBadgeClass = (kind) => {
  if (kind === 'youtube') return 'bg-red-600';
  if (kind === 'facebook') return 'bg-[#1877F2]';
  return 'bg-black/70 border border-white/40';
};

const escapeDescriptionHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const descriptionFieldLabels = [
  'Dial window material type', 'Water resistance depth', 'Band material type',
  'Movement brand', 'Movement', 'Brand Name', 'Model Number', 'Dial diameter', 'Case thickness',
  'Case material', 'Dial display', 'Case shape', 'Band length', 'Band width',
  'Clasp type', 'Water resistance', 'Master Copy', 'Package includes',
  'Specification', 'Master Chip', 'Screen Display', 'Product Size', 'Body Material',
  'Strap Material', 'Charging Type', 'Battery Capacity', 'Waterproof Level', 'Functions',
  'Certification', 'Origin', 'Style', 'Boxes & Cases Material', 'APP',
  'Wash & Care', 'Main Material', 'Measurement', 'Warranty', 'Feature',
  'Pointer', 'Quality', 'Stretch', 'Pocket', 'Gender', 'Brand', 'Waist',
  'Products details', 'Product details', 'Product Name', 'Size Measurement',
  'Fabrics', 'Type', 'Model', 'Material', 'Size',
];

const descriptionBenefitPhrases = [
  '100% Authentic Satisfied Product', '100% Money Back Refund Policy',
  '10 Days Easy Return & Replace Policy', '1 Year Service Warranty',
  'Safe Online Payment & COD Available', 'Quick Priority Support 24/7 Days',
  'Fastest Home Delivery For All orders',
];

const descriptionFieldPattern = new RegExp(
  `(?<![\\s,])(${descriptionFieldLabels
    .slice()
    .sort((first, second) => second.length - first.length)
    .map(label => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})(?=\\s*(?::|[A-Z#])|$)`,
  'giu',
);

const descriptionBenefitPattern = new RegExp(
  `(${descriptionBenefitPhrases.map(phrase => phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
  'gi',
);

const isSpecificationLabel = (value) => /^[A-Z][A-Za-z0-9&/(). -]{0,48}$/.test(value);

const compactDescriptionLines = (text) => text
  // Imported supplier descriptions often omit separators between fields.
  .replace(descriptionFieldPattern, (_, label) => `\n${label}`)
  .replace(/(?<=[a-z]{4})(?=[A-Z][a-z]{2,})/g, '\n')
  .replace(/(?<=[A-Za-z0-9])(?=(?:[A-Z][a-z0-9]*[ \t]+){1,3}[A-Z][a-z0-9]*:)/g, '\n')
  .replace(/(?<=[\p{L}])(?=\d{1,3}%)/gu, '\n')
  .replace(/:[ \t]*(?=(?:[A-Z][a-z0-9]*[ \t]+){1,3}[A-Z][a-z0-9]*:)/g, ':\n')
  .replace(/(")(?=[A-Z]{1,4}\s*=)/g, '$1\n')
  .replace(descriptionBenefitPattern, (_, phrase) => `\n${phrase}`)
  .replace(/(?<=\.\d)(?=\d{2}\s*=)/g, '\n')
  .replace(/(?<=-\s*\d{2,3})(?=(?:3[468]|4[02468])\s*=)/g, '\n')
  .replace(/(?<!\s)#(?=[A-Za-z])/g, '\n#')
  .split(/\r?\n+/)
  .map(line => line.trim().replace(/:\s*/g, ': '))
  .filter(Boolean);

const compactSpecificationFieldCount = (text) => compactDescriptionLines(text)
  .filter(line => {
    const [label] = line.split(':', 1);
    return line.includes(':') && isSpecificationLabel(label.trim());
  })
  .length;

const hasSpecificationHeading = (text) => /\bSpecifications?\s*:/i.test(text);
const hasStructuredHtml = (text) => /<(?:ul|ol|li|h[1-6]|blockquote)\b/i.test(text)
  || (text.match(/<p\b[^>]*>/gi) || []).length > 1;

const formatPlainDescription = (text) => compactDescriptionLines(text)
  .map(line => {
    const field = line.match(/^(.+?):\s*(.*)$/);
    const isKnownField = field && descriptionFieldLabels.some(label => label.toLowerCase() === field[1].trim().toLowerCase());

    if (field && field[1].trim().toLowerCase() === 'functions') {
      const functionItems = field[2].trim().split(/(?<=\.)\s*(?=[A-Z])/).filter(Boolean);
      if (functionItems.length >= 2) {
        return `<p><strong>Functions:</strong></p><ul>${functionItems.map(item => `<li>${escapeDescriptionHtml(item.trim())}</li>`).join('')}</ul>`;
      }
    }

    if (isKnownField) {
      return `<p><strong>${escapeDescriptionHtml(field[1].trim())}:</strong>${field[2] ? ` ${escapeDescriptionHtml(field[2])}` : ''}</p>`;
    }

    const isStandaloneField = descriptionFieldLabels.some(label => label.toLowerCase() === line.toLowerCase());
    if (isStandaloneField) {
      return `<p><strong>${escapeDescriptionHtml(line)}</strong></p>`;
    }

    if (field && isSpecificationLabel(field[1].trim())) {
      return `<p><strong>${escapeDescriptionHtml(field[1].trim())}:</strong>${field[2] ? ` ${escapeDescriptionHtml(field[2].trim())}` : ''}</p>`;
    }

    return `<p>${escapeDescriptionHtml(line)}</p>`;
  })
  .join('');

const decodeDescriptionEntities = (value) => {
  let decoded = String(value || '');

  // Older imports can contain one or two rounds of HTML entity encoding.
  // Decode before escaping for display so apostrophes and ampersands do not
  // appear as literal entity text on the storefront.
  for (let pass = 0; pass < 2; pass += 1) {
    decoded = decoded
      .replace(/&nbsp;/gi, ' ')
      .replace(/&quot;/gi, '"')
      .replace(/&#0*39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&amp;/gi, '&');
  }

  return decoded;
};

const htmlDescriptionToText = (value) => decodeDescriptionEntities(
  String(value)
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<\/?p[^>]*>/gi, '')
    .replace(/<[^>]*>/g, '')
    .trim(),
);

const formatDescriptionHtml = (value) => {
  const text = String(value || '').trim();

  if (!text) return '<p>No description available.</p>';

  // Some supplier imports wrap one joined text string in <p> tags. Detect
  // several known fields and format that text instead of treating it as rich
  // content. Genuine rich-text descriptions are left unchanged.
  const plainText = htmlDescriptionToText(text);
  const fieldCount = [...plainText.matchAll(descriptionFieldPattern)].length;
  const benefitCount = [...plainText.matchAll(descriptionBenefitPattern)].length;
  const compactFieldCount = compactSpecificationFieldCount(plainText);
  const hasHtmlMarkup = /<\/?[a-z][\s\S]*>/i.test(text);
  const structuredHtml = hasHtmlMarkup && hasStructuredHtml(text);
  const shouldFormatCompactText = (!hasHtmlMarkup && fieldCount >= 3)
    || benefitCount >= 2
    || (!structuredHtml && (hasSpecificationHeading(plainText) || compactFieldCount >= 5));
  if (hasHtmlMarkup && !shouldFormatCompactText) return sanitizeHtml(text);

  return formatPlainDescription(plainText);
};

// Rich-text editors commonly store an empty value as <p><br></p> or &nbsp;.
// Treat that as empty so imported products can correctly fall back to their
// short description instead of showing a blank product-description section.
const hasDescriptionContent = (value) => String(value || '')
  .replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/gi, '')
  .trim().length > 0;

function ProductShareButton({ productName, productUrl, price, className = '' }) {
  const [copied, setCopied] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const dialogCloseRef = useRef(null);

  useEffect(() => {
    if (!shareDialogOpen) return undefined;

    dialogCloseRef.current?.focus();
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setShareDialogOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [shareDialogOpen]);

  const copyProductLink = async () => {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(productUrl);
        return;
      } catch {
        // Fall back when async clipboard access is denied by the browser.
      }
    }

    const input = document.createElement('textarea');
    input.value = productUrl;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.appendChild(input);
    input.select();
    const didCopy = document.execCommand('copy');
    input.remove();
    if (!didCopy) throw new Error('Clipboard is unavailable');
  };

  const shareProduct = async () => {
    const shareData = { title: productName, text: productName + ' — ' + price, url: productUrl };
    try {
      if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
        await navigator.share(shareData);
        return;
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }

    setCopied(false);
    setCopyError(false);
    setShareDialogOpen(true);
  };

  const copyLinkFromDialog = async () => {
    try {
      await copyProductLink();
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  const shareText = productName + ' — ' + price;
  const encodedShareText = encodeURIComponent(shareText + ' ' + productUrl);
  const encodedProductUrl = encodeURIComponent(productUrl);
  const shareOptions = [
    { label: 'WhatsApp', href: 'https://wa.me/?text=' + encodedShareText },
    { label: 'Facebook', href: 'https://www.facebook.com/sharer/sharer.php?u=' + encodedProductUrl },
    { label: 'Telegram', href: 'https://t.me/share/url?url=' + encodedProductUrl + '&text=' + encodeURIComponent(shareText) },
    { label: 'Email', href: 'mailto:?subject=' + encodeURIComponent(productName) + '&body=' + encodedShareText },
  ];

  return (
    <>
      <button
        type="button"
        onClick={shareProduct}
        aria-label={copied ? 'Product link copied' : 'Share ' + productName}
        aria-haspopup="dialog"
        className={'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold !text-gray-700 transition-colors hover:border-orange-300 hover:!text-[#f15a24] ' + className}
        style={{ color: copied ? '#15803d' : '#374151', backgroundColor: '#fff', borderColor: copied ? '#bbf7d0' : '#e5e7eb' }}
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4" />
        </svg>
        <span aria-live="polite">{copied ? 'Link copied' : 'Share product'}</span>
      </button>

      {shareDialogOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm" onClick={() => setShareDialogOpen(false)}>
          <div className="w-full max-w-md rounded-2xl border border-gray-100 bg-white p-5 shadow-2xl sm:p-6" role="dialog" aria-modal="true" aria-labelledby="product-share-title" onClick={(event) => event.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between gap-4">
              <div>
                <h2 id="product-share-title" className="text-lg font-bold text-gray-900">Share this product</h2>
                <p className="mt-1 text-sm text-gray-500">Send the product link to someone.</p>
              </div>
              <button ref={dialogCloseRef} type="button" onClick={() => setShareDialogOpen(false)} aria-label="Close share dialog" className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900">
                <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" /></svg>
              </button>
            </div>

            <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 p-3">
              <p className="truncate text-sm font-semibold text-gray-900">{productName}</p>
              <p className="mt-1 text-sm text-gray-600">{price}</p>
              <div className="mt-3 flex gap-2">
                <input aria-label="Product link" readOnly value={productUrl} onFocus={(event) => event.currentTarget.select()} className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600 outline-none focus:border-orange-400" />
                <button type="button" onClick={copyLinkFromDialog} className="shrink-0 rounded-lg bg-[#f15a24] px-3 py-2 text-sm font-semibold text-white hover:bg-[#d6431a]">{copied ? 'Copied' : 'Copy link'}</button>
              </div>
              {copyError && <p className="mt-2 text-xs text-red-600" role="status">Copy was blocked. Select the link above and copy it.</p>}
            </div>

            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Share using</p>
            <div className="grid grid-cols-2 gap-2">
              {shareOptions.map((option) => (
                <a key={option.label} href={option.href} target={option.label === 'Email' ? undefined : '_blank'} rel={option.label === 'Email' ? undefined : 'noopener noreferrer'} className="rounded-xl border border-gray-200 px-3 py-2.5 text-center text-sm font-semibold text-gray-700 transition-colors hover:border-orange-300 hover:bg-orange-50 hover:text-[#f15a24]">
                  {option.label}
                </a>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ProductShortlistButton({ shortlisted, onClick, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={shortlisted}
      aria-label={shortlisted ? 'Remove from shortlist' : 'Add to shortlist'}
      className={'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs sm:text-sm font-semibold transition-colors ' + className}
      style={{
        color: shortlisted ? '#be123c' : '#374151',
        backgroundColor: shortlisted ? '#fff1f2' : '#ffffff',
        borderColor: shortlisted ? '#fda4af' : '#e5e7eb',
      }}
    >
      <svg
        width="16"
        height="16"
        className="h-4 w-4 shrink-0"
        viewBox="0 0 24 24"
        fill={shortlisted ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
      </svg>
      <span>{shortlisted ? 'Shortlisted' : 'Shortlist'}</span>
    </button>
  );
}

const supportsFinePointerHover = (pointerType) => {
  if (pointerType === 'touch') return false;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return pointerType === 'mouse' || pointerType === '';
  }
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  if (pointerType === 'mouse') return true;
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
};

function ProductGalleryStage({
  isTemplateOne = false,
  productName,
  priceData,
  mainImageUrl,
  zoomImageUrl,
  primaryImageThumbUrl = '',
  activeImageRecord,
  activeVideoSlide = null,
  youtubeActivated = false,
  facebookActivated = false,
  videoAutoplay = false,
  showVideoBadge = false,
  onActivateYoutube,
  onActivateFacebook,
  onWatchVideo,
  imageError,
  imageLoaded,
  mainImgRef,
  onImageLoad,
  onImageError,
  hoverZoomEnabled,
  lightboxEnabled,
  zoomScale,
  onOpenLightbox,
}) {
  const [isHoverZooming, setIsHoverZooming] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [zoomActivated, setZoomActivated] = useState(false);
  const [zoomFallback, setZoomFallback] = useState(false);
  const videoElRef = useRef(null);
  const isVideoActive = Boolean(activeVideoSlide);

  useEffect(() => {
    setIsHoverZooming(false);
    setZoomOrigin({ x: 50, y: 50 });
    setZoomFallback(false);
  }, [mainImageUrl, activeImageRecord?.id, activeVideoSlide?.key]);

  useEffect(() => {
    if (!videoAutoplay || activeVideoSlide?.kind !== 'video') return;
    const video = videoElRef.current;
    if (video && typeof video.play === 'function') {
      try {
        const res = video.play();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // Ignore playback rejection in strict/synthetic environments.
      }
    }
  }, [activeVideoSlide?.key, activeVideoSlide?.src, videoAutoplay]);

  const canHoverZoom = Boolean(!isVideoActive && hoverZoomEnabled && mainImageUrl && !imageError && supportsFinePointerHover(''));

  const updateZoomOrigin = (clientX, clientY, target) => {
    if (!target || typeof target.getBoundingClientRect !== 'function') return;
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    setZoomOrigin({ x, y });
  };

  const handlePointerEnter = (event) => {
    if (isVideoActive || !hoverZoomEnabled || !mainImageUrl || imageError || !supportsFinePointerHover(event.pointerType)) return;
    setZoomActivated(true);
    setIsHoverZooming(true);
    updateZoomOrigin(event.clientX, event.clientY, event.currentTarget);
  };

  const handlePointerMove = (event) => {
    if (isVideoActive || !hoverZoomEnabled || !mainImageUrl || imageError || !supportsFinePointerHover(event.pointerType)) {
      if (isHoverZooming) setIsHoverZooming(false);
      return;
    }
    setZoomActivated(true);
    if (!isHoverZooming) setIsHoverZooming(true);
    updateZoomOrigin(event.clientX, event.clientY, event.currentTarget);
  };

  const handlePointerLeave = () => {
    setIsHoverZooming(false);
  };

  const resolvedZoomSrc = zoomFallback ? mainImageUrl : (zoomImageUrl || mainImageUrl);
  const containerClass = isTemplateOne
    ? 'template-1-gallery-main pdp-zoom-stage'
    : `pdp-zoom-stage flex-1 min-w-0 w-full md:w-auto self-start relative rounded-2xl border border-gray-100 ${isVideoActive ? 'bg-black p-0 sm:p-2' : 'bg-white p-6'} aspect-square flex items-center justify-center overflow-hidden group`;

  return (
    <div
      className={containerClass}
      data-zoom-enabled={hoverZoomEnabled && !isVideoActive ? 'true' : 'false'}
      data-zoom-active={isHoverZooming ? 'true' : 'false'}
      data-media-kind={activeVideoSlide?.kind || 'image'}
      style={{ cursor: !isVideoActive && mainImageUrl && !imageError && (hoverZoomEnabled || lightboxEnabled) ? 'zoom-in' : 'default' }}
      onPointerEnter={handlePointerEnter}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={() => {
        if (!isVideoActive && lightboxEnabled && mainImageUrl && !imageError) onOpenLightbox?.();
      }}
    >
      {!isTemplateOne && !isVideoActive && priceData.onSale && (
        <span className={`absolute top-4 left-4 z-10 bg-[#c83e0b] text-white text-xs font-black px-2.5 py-1 rounded-md shadow-sm shadow-[#c83e0b]/30 transition-opacity duration-200 ${isHoverZooming ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
          {money(priceData.discountAmount)} OFF
        </span>
      )}

      {!isVideoActive && showVideoBadge && mainImageUrl && !imageError && (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onWatchVideo?.();
          }}
          aria-label="Watch product video"
          className={isTemplateOne
            ? 'pdp-video-cta-pill'
            : `pdp-video-cta-pill absolute top-3 right-3 sm:top-3.5 sm:right-3.5 z-10 inline-flex items-center gap-1.5 rounded-full bg-slate-900/90 hover:bg-[#c83e0b] text-white text-xs font-bold px-3 py-1.5 min-h-[34px] shadow-md transition-all cursor-pointer ${isHoverZooming ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
          <span>Watch Video</span>
        </button>
      )}

      {isVideoActive ? (
        activeVideoSlide.kind === 'video' ? (
          <div className="pdp-video-frame relative w-full h-full flex items-center justify-center rounded-xl bg-black overflow-hidden">
            <video
              ref={videoElRef}
              key={activeVideoSlide.src}
              controls
              playsInline
              autoPlay={Boolean(videoAutoplay)}
              preload="metadata"
              poster={activeVideoSlide.poster || primaryImageThumbUrl || undefined}
              aria-label={`${productName} product video`}
              className="w-full h-full max-h-full object-contain bg-black"
            >
              <source src={activeVideoSlide.src} />
              Your browser does not support embedded video playback.
            </video>
          </div>
        ) : activeVideoSlide.kind === 'facebook' ? (
          facebookActivated ? (
            <div className="pdp-video-frame relative w-full h-full flex items-center justify-center rounded-xl bg-black overflow-hidden">
              <div className={activeVideoSlide.isReel ? 'h-full max-h-full aspect-[9/16] max-w-full bg-black' : 'w-full aspect-video max-h-full bg-black'}>
                <iframe
                  key={activeVideoSlide.embedUrl}
                  src={activeVideoSlide.embedUrl}
                  title={`${productName} ${activeVideoSlide.label}`}
                  className="w-full h-full border-0"
                  scrolling="no"
                  allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                  allowFullScreen
                />
              </div>
            </div>
          ) : (
            <div className="pdp-facebook-facade relative w-full h-full flex items-center justify-center rounded-xl bg-slate-950 overflow-hidden">
              <div className={`relative overflow-hidden bg-slate-900 ${activeVideoSlide.isReel ? 'h-full max-h-full aspect-[9/16] max-w-full' : 'w-full aspect-video max-h-full'}`}>
                {(activeVideoSlide.poster || primaryImageThumbUrl) && (
                  <img
                    src={activeVideoSlide.poster || primaryImageThumbUrl}
                    alt={`${productName} ${activeVideoSlide.label} preview`}
                    className="pdp-zoom-base w-full h-full object-cover opacity-85"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/30 to-black/20 flex flex-col items-center justify-center p-4">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onActivateFacebook?.();
                    }}
                    aria-label={`Play ${productName} ${activeVideoSlide.label}`}
                    className="pdp-video-play-btn inline-flex items-center gap-2.5 rounded-full bg-[#1877F2] hover:bg-[#166fe5] text-white font-bold px-5 py-3 min-h-[48px] shadow-xl transition-transform hover:scale-105 cursor-pointer"
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                      <path d="M8 5v14l11-7z" />
                    </svg>
                    <span className="text-sm">{activeVideoSlide.isReel ? 'Play Facebook Reel' : 'Play Facebook Video'}</span>
                  </button>
                </div>
              </div>
            </div>
          )
        ) : youtubeActivated ? (
          <div className="pdp-video-frame relative w-full h-full flex items-center justify-center rounded-xl bg-black overflow-hidden">
            <div className="w-full aspect-video max-h-full">
              <iframe
                key={activeVideoSlide.embedUrl}
                src={activeVideoSlide.embedUrl}
                title={`${productName} YouTube video`}
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          </div>
        ) : (
          <div className="pdp-youtube-facade relative w-full h-full flex items-center justify-center rounded-xl bg-slate-950 overflow-hidden">
            <div className="relative w-full aspect-video max-h-full overflow-hidden bg-slate-900">
              {(activeVideoSlide.poster || primaryImageThumbUrl) && (
                <img
                  src={activeVideoSlide.poster || primaryImageThumbUrl}
                  alt={`${productName} YouTube video preview`}
                  onError={(e) => {
                    if (primaryImageThumbUrl && e.currentTarget.src !== primaryImageThumbUrl) {
                      e.currentTarget.src = primaryImageThumbUrl;
                    }
                  }}
                  className="pdp-zoom-base w-full h-full object-cover opacity-90"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/25 to-black/20 flex flex-col items-center justify-center p-4">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onActivateYoutube?.();
                  }}
                  aria-label={`Play ${productName} YouTube video`}
                  className="pdp-video-play-btn inline-flex items-center gap-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-3 min-h-[48px] shadow-xl transition-transform hover:scale-105 cursor-pointer"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <span className="text-sm">Play YouTube Video</span>
                </button>
              </div>
            </div>
          </div>
        )
      ) : mainImageUrl && !imageError ? (
        <>
          {!imageLoaded && (
            <div className="absolute inset-0 pointer-events-none bg-gray-100/70 animate-pulse" aria-hidden="true" />
          )}
          <img
            ref={mainImgRef}
            src={mainImageUrl}
            srcSet={productGallerySrcSet(activeImageRecord)}
            sizes="(max-width: 768px) 100vw, 600px"
            width="960"
            height="960"
            fetchPriority="high"
            decoding="async"
            onLoad={onImageLoad}
            onError={onImageError}
            className={isTemplateOne
              ? 'pdp-zoom-base'
              : `pdp-zoom-base w-full h-full object-contain object-center transition-transform duration-500 ${canHoverZoom ? '' : 'group-hover:scale-105'}`}
            alt={productName}
          />
          {hoverZoomEnabled && zoomActivated && (
            <img
              src={resolvedZoomSrc}
              alt=""
              aria-hidden="true"
              decoding="async"
              onError={() => setZoomFallback(true)}
              className={`pdp-zoom-layer pointer-events-none absolute inset-0 w-full h-full object-contain ${isTemplateOne ? 'p-[10px]' : 'p-6'}`}
              style={{
                opacity: isHoverZooming ? 1 : 0,
                transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                transform: isHoverZooming ? `scale(${zoomScale})` : 'scale(1)',
                transition: 'opacity 140ms ease',
                willChange: isHoverZooming ? 'transform' : 'auto',
              }}
            />
          )}
          {hoverZoomEnabled && !isTemplateOne && (
            <span className={`hidden lg:inline-flex items-center gap-1 absolute bottom-3 left-3 z-10 rounded-full bg-white/90 border border-gray-200 px-2.5 py-1 text-[11px] font-semibold text-gray-600 shadow-xs pointer-events-none transition-opacity duration-200 ${isHoverZooming ? 'opacity-0' : 'opacity-100'}`}>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5M11 8v6M8 11h6" strokeLinecap="round" /></svg>
              Hover to zoom
            </span>
          )}
          {lightboxEnabled && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpenLightbox?.();
              }}
              aria-label="Open product image zoom viewer"
              title="View full-size image"
              className={isTemplateOne
                ? 'pdp-zoom-trigger-btn'
                : 'pdp-zoom-trigger-btn absolute bottom-3 right-3 z-10 inline-flex h-10 w-10 items-center justify-center rounded-full border border-gray-200 bg-white/95 text-gray-700 shadow-sm transition hover:border-orange-300 hover:text-[#c83e0b]'}
            >
              <svg width="16" height="16" className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5M11 8v6M8 11h6" />
              </svg>
            </button>
          )}
        </>
      ) : isTemplateOne ? (
        <span>No image available</span>
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center text-gray-300">
          <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
          <span className="text-sm mt-3 font-medium text-gray-400">No Image Available</span>
        </div>
      )}
    </div>
  );
}

function ProductZoomLightbox({
  open,
  images = [],
  activeImageId,
  activeImage,
  productName,
  onSelectImage,
  onClose,
}) {
  const [zoomed, setZoomed] = useState(false);
  const [panOrigin, setPanOrigin] = useState({ x: 50, y: 50 });
  const [hiResFailedIds, setHiResFailedIds] = useState(() => new Set());
  const closeButtonRef = useRef(null);
  const touchStartX = useRef(null);

  const safeImages = images.length > 0 ? images : (activeImage ? [{ id: activeImageId || null, path: activeImage }] : []);
  const currentIndex = Math.max(0, safeImages.findIndex(img => (
    (img?.id && activeImageId) ? Number(img.id) === Number(activeImageId) : img?.path === activeImage
  )));
  const currentImage = safeImages[currentIndex] || safeImages[0];

  useEffect(() => {
    if (!open) {
      setZoomed(false);
      setPanOrigin({ x: 50, y: 50 });
      return undefined;
    }

    const previousFocus = typeof document !== 'undefined' ? document.activeElement : null;
    const focusTimer = typeof window !== 'undefined'
      ? window.setTimeout(() => closeButtonRef.current?.focus(), 0)
      : null;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      } else if (event.key === 'ArrowRight' && safeImages.length > 1) {
        event.preventDefault();
        setZoomed(false);
        onSelectImage(safeImages[(currentIndex + 1) % safeImages.length]);
      } else if (event.key === 'ArrowLeft' && safeImages.length > 1) {
        event.preventDefault();
        setZoomed(false);
        onSelectImage(safeImages[(currentIndex - 1 + safeImages.length) % safeImages.length]);
      }
    };

    if (typeof window !== 'undefined') window.addEventListener('keydown', handleKeyDown);
    return () => {
      if (focusTimer !== null && typeof window !== 'undefined') window.clearTimeout(focusTimer);
      if (typeof window !== 'undefined') window.removeEventListener('keydown', handleKeyDown);
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
    };
  }, [open, currentIndex, safeImages.length]);

  if (!open || !currentImage) return null;

  const keyId = currentImage?.id ? `id:${currentImage.id}` : `path:${currentImage?.path}`;
  const fullSrc = hiResFailedIds.has(keyId)
    ? productGalleryImageUrl(currentImage, 640)
    : productGalleryImageUrl(currentImage, 1280);

  const updatePan = (clientX, clientY, target) => {
    if (!zoomed || !target || typeof target.getBoundingClientRect !== 'function') return;
    const rect = target.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setPanOrigin({
      x: Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100)),
      y: Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100)),
    });
  };

  return (
    <div
      className="pdp-lightbox-overlay fixed inset-0 z-[10050] flex flex-col bg-slate-950/92 text-white backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`${productName} image zoom viewer`}
      onClick={onClose}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 border-b border-white/10" onClick={(e) => e.stopPropagation()}>
        <div className="min-w-0 flex items-center gap-3">
          <span className="truncate text-sm font-semibold text-white">{productName}</span>
          {safeImages.length > 1 && (
            <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-semibold text-gray-200">
              {currentIndex + 1} / {safeImages.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setZoomed(z => !z)}
            aria-pressed={zoomed}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
          >
            {zoomed ? 'Reset 1×' : 'Zoom 2×'}
          </button>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close zoom viewer"
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white hover:bg-white/20"
          >
            <svg width="20" height="20" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path strokeLinecap="round" d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
      </div>

      <div
        className="relative flex-1 min-h-0 flex items-center justify-center p-3 sm:p-6 overflow-hidden select-none"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => {
          touchStartX.current = e.touches?.[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (zoomed || touchStartX.current === null || safeImages.length <= 1) {
            touchStartX.current = null;
            return;
          }
          const deltaX = (e.changedTouches?.[0]?.clientX ?? touchStartX.current) - touchStartX.current;
          touchStartX.current = null;
          if (Math.abs(deltaX) >= 45) {
            setZoomed(false);
            const step = deltaX < 0 ? 1 : -1;
            onSelectImage(safeImages[(currentIndex + step + safeImages.length) % safeImages.length]);
          }
        }}
      >
        {safeImages.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setZoomed(false);
              onSelectImage(safeImages[(currentIndex - 1 + safeImages.length) % safeImages.length]);
            }}
            aria-label="Previous product image"
            className="absolute left-3 sm:left-5 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-slate-900/75 text-white hover:bg-slate-800"
          >
            ‹
          </button>
        )}

        <div
          className="relative max-w-4xl max-h-full w-full h-full flex items-center justify-center overflow-hidden rounded-2xl bg-white/5"
          style={{ cursor: zoomed ? 'zoom-out' : 'zoom-in' }}
          onPointerMove={(e) => updatePan(e.clientX, e.clientY, e.currentTarget)}
          onClick={() => setZoomed(z => !z)}
        >
          <img
            src={fullSrc}
            alt={productName}
            decoding="async"
            onError={() => {
              if (!hiResFailedIds.has(keyId)) {
                setHiResFailedIds(prev => new Set(prev).add(keyId));
              }
            }}
            className="max-w-full max-h-full object-contain transition-transform duration-200"
            style={{
              transformOrigin: `${panOrigin.x}% ${panOrigin.y}%`,
              transform: zoomed ? 'scale(2)' : 'scale(1)',
            }}
          />
        </div>

        {safeImages.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setZoomed(false);
              onSelectImage(safeImages[(currentIndex + 1) % safeImages.length]);
            }}
            aria-label="Next product image"
            className="absolute right-3 sm:right-5 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-slate-900/75 text-white hover:bg-slate-800"
          >
            ›
          </button>
        )}
      </div>

      {safeImages.length > 1 && (
        <div className="flex items-center justify-center gap-2.5 px-4 py-3 border-t border-white/10 overflow-x-auto" onClick={(e) => e.stopPropagation()}>
          {safeImages.map((img, idx) => {
            const active = idx === currentIndex;
            return (
              <button
                key={img.id || img.path || idx}
                type="button"
                aria-label={`View image ${idx + 1} of ${safeImages.length}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => {
                  setZoomed(false);
                  onSelectImage(img);
                }}
                className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 bg-white p-0.5 transition ${active ? 'border-[#f15a24]' : 'border-white/20 opacity-75 hover:opacity-100'}`}
              >
                <img src={productGalleryImageUrl(img, 320)} alt="" className="h-full w-full object-contain" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ProductPage(props) {
  return <ProductDetail key={`${props.product.id}:${JSON.stringify(props.initialVariants || {})}`} {...props} />;
}

function ProductDetail({ product, related, sizes, colors, weights, variantGroups = [], initialVariants = {}, features, reviews, canReview, auth, seo, categoryPath = [] }) {
  const { app, errors: pageErrors } = usePage().props;
  const settings = app?.settings || {};
  const isTemplateOne = settings.storefront_template === 'template-1';

  // Button customization settings
  const isCodEnabled = settings.product_page_cod_enabled !== false && settings.pay_cod_enabled !== false;
  const codText = settings.product_page_cod_text || 'ক্যাশ অন ডেলিভারিতে অর্ডার করুন';
  const codBgColor = settings.product_page_cod_bg_color || '#16a34a';
  const codTextColor = settings.product_page_cod_text_color || '#ffffff';

  const isWhatsappEnabled = settings.product_page_whatsapp_enabled !== false;
  const whatsappText = settings.product_page_whatsapp_text || 'WhatsApp Order';
  const configuredWhatsappNumber = settings.product_page_whatsapp_number || settings.whatsapp_number || '';
  const whatsappDigits = whatsappNumber(configuredWhatsappNumber);
  const whatsappBgColor = settings.product_page_whatsapp_bg_color || '#25D366';
  const whatsappTextColor = settings.product_page_whatsapp_text_color || '#ffffff';
  const productShareUrl = seo?.canonical || (typeof window !== 'undefined'
    ? `${window.location.origin}${window.location.pathname}`
    : '');

  const isCallEnabled = settings.product_page_call_enabled !== false;
  const callText = settings.product_page_call_text || 'Call For Order';
  const callNumber = settings.product_page_call_number || settings.call_number || settings.contact_phone || '';
  const callBgColor = settings.product_page_call_bg_color || '#294294';
  const callTextColor = settings.product_page_call_text_color || '#ffffff';

  const addCartText = settings.product_page_add_cart_text || 'ADD TO CART';
  const addCartBgColor = settings.product_page_add_cart_bg_color || '#f15a24';
  const addCartTextColor = settings.product_page_add_cart_text_color || '#ffffff';

  const buyText = settings.product_page_buy_text || 'ORDER NOW';
  const buyBgColor = settings.product_page_buy_bg_color || '#0b1c21';
  const buyTextColor = settings.product_page_buy_text_color || '#ffffff';
  const hoverZoomEnabled = settings.product_page_hover_zoom_enabled !== false && settings.product_page_hover_zoom_enabled !== '0';
  const lightboxEnabled = settings.product_page_lightbox_enabled !== false && settings.product_page_lightbox_enabled !== '0';
  const parsedZoomScale = Number(settings.product_page_zoom_scale || 2.5);
  const zoomScale = Number.isFinite(parsedZoomScale) && parsedZoomScale >= 1.5 && parsedZoomScale <= 4 ? parsedZoomScale : 2.5;
  const videoPosition = settings.product_page_video_position === 'end' ? 'end' : 'after_primary';
  const videoAutoplayOnClick = settings.product_page_video_autoplay !== false && settings.product_page_video_autoplay !== '0';
  const videoBadgeEnabled = settings.product_page_video_badge_enabled !== false && settings.product_page_video_badge_enabled !== '0';
  const productButtonClass = 'storefront-product-button w-full rounded-xl text-[11px] sm:text-[13px] font-bold py-2.5 sm:py-3 transition-all hover:brightness-95 active:scale-[0.99] flex items-center justify-center gap-1.5 shadow-sm text-center cursor-pointer disabled:cursor-not-allowed disabled:opacity-50';

  const initialImage = product.images?.find(image => image.is_primary) || product.images?.[0];
  const [activeImage, setActiveImage] = useState(initialImage?.path || '');
  const [activeImageId, setActiveImageId] = useState(initialImage?.id || null);
  const [activeTab, setActiveTab] = useState('desc');
  const productDescription = hasDescriptionContent(product.description)
    ? product.description
    : (hasDescriptionContent(product.short_description) ? product.short_description : product.meta_description);
  
  const tracksVariantStock = useMemo(() => {
    const groups = variantGroups?.length ? variantGroups : [
      ...(colors?.length ? [{ name: 'Color', options: colors }] : []),
      ...(sizes?.length ? [{ name: 'Size', options: sizes }] : []),
      ...(weights?.length ? [{ name: 'Weight', options: weights }] : []),
    ];
    return groups.some(grp => (grp.options || []).some(opt => Number(opt.stock || 0) > 0));
  }, [variantGroups, colors, sizes, weights]);

  // Dynamic variant state
  const [selectedVariants, setSelectedVariants] = useState(() => {
    const pickDefault = (options = [], preferred) => {
      if (preferred) {
        const match = options.find(option => option.value === preferred);
        if (match) return match.value;
      }
      if (tracksVariantStock) {
        const firstInStock = options.find(option => Number(option.stock || 0) > 0);
        if (firstInStock) return firstInStock.value;
      }
      return options[0]?.value;
    };

    const init = {};
    if (variantGroups && variantGroups.length > 0) {
      variantGroups.forEach(grp => {
        if (grp.options && grp.options.length > 0) {
          init[grp.name] = pickDefault(grp.options, initialVariants[grp.name]);
        }
      });
    } else {
      if (colors?.length > 0) init['Color'] = pickDefault(colors);
      if (sizes?.length > 0) init['Size'] = pickDefault(sizes);
      if (weights?.length > 0) init['Weight'] = pickDefault(weights);
    }
    return init;
  });

  const [qty, setQty] = useState(1);
  const [imageError, setImageError] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [activeMediaKey, setActiveMediaKey] = useState(null);
  const [youtubeActivated, setYoutubeActivated] = useState(false);
  const [facebookActivated, setFacebookActivated] = useState(false);
  const [videoAutoplayRequested, setVideoAutoplayRequested] = useState(false);
  const [inWishlist, setInWishlist] = useState(false);
  const [showQuickOrder, setShowQuickOrder] = useState(false);
  const failedImageKeys = useRef(new Set());
  const preloadedImageUrls = useRef(new Set());
  const mainImgRef = useRef(null);

  useEffect(() => subscribeWishlist((wishlist) => {
    setInWishlist(wishlist.some(item => Number(item?.id) === Number(product.id)));
  }), [product.id]);

  const handleToggleWishlist = (nextLiked) => {
    toggleWishlistItem(product, nextLiked, Boolean(auth?.user));
  };

  const preloadGalleryImage = (image) => {
    if (typeof window === 'undefined' || typeof window.Image !== 'function' || !image) return;

    const url = productGalleryImageUrl(image);
    if (!url || preloadedImageUrls.current.has(url)) return;

    preloadedImageUrls.current.add(url);
    const preload = new window.Image();
    preload.decoding = 'async';
    preload.fetchPriority = 'low';
    preload.src = url;
  };

  const selectImage = imageOrPath => {
    const matchedImage = typeof imageOrPath === 'string'
      ? (product.images || []).find(image => image?.path === imageOrPath || (image?.path && imageOrPath.endsWith(image.path)))
      : imageOrPath;
    const resolved = matchedImage || imageOrPath;
    const nextPath = typeof resolved === 'string' ? resolved : (resolved?.path || '');
    const nextId = typeof resolved === 'object' ? (resolved?.id || null) : null;
    setActiveMediaKey(null);
    setYoutubeActivated(false);
    setFacebookActivated(false);
    setVideoAutoplayRequested(false);
    setActiveImage(nextPath);
    setActiveImageId(nextId);
    setImageError(false);
    setImageLoaded(false);
    if (typeof resolved === 'object') preloadGalleryImage(resolved);
  };

  const selectVideoSlide = slide => {
    if (!slide) return;
    const shouldAutoplay = Boolean(videoAutoplayOnClick);
    setActiveMediaKey(slide.key);
    setYoutubeActivated(slide.kind === 'youtube' ? shouldAutoplay : false);
    setFacebookActivated(slide.kind === 'facebook' ? shouldAutoplay : false);
    setVideoAutoplayRequested(shouldAutoplay);
  };

  const handleMainImageError = () => {
    if (activeImageId) failedImageKeys.current.add(`id:${activeImageId}`);
    if (activeImage) failedImageKeys.current.add(`path:${activeImage}`);

    const nextImage = (product.images || []).find(image => {
      if (!image?.path) return false;
      if (image.id && failedImageKeys.current.has(`id:${image.id}`)) return false;
      return !failedImageKeys.current.has(`path:${image.path}`);
    });
    if (nextImage) {
      setActiveImage(nextImage.path);
      setActiveImageId(nextImage.id || null);
      setImageError(false);
      setImageLoaded(false);
      return;
    }

    setImageError(true);
  };

  useEffect(() => {
    const imgEl = mainImgRef.current;
    if (imgEl && imgEl.complete) {
      if (imgEl.naturalWidth > 0) {
        setImageLoaded(true);
      } else if (activeImage) {
        handleMainImageError();
      }
    }
  }, [activeImage, activeImageId]);

  const getVariantString = () => {
    if (variantGroups && variantGroups.length > 0) {
      return Object.entries(selectedVariants)
        .filter(([_, v]) => Boolean(v))
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
    }
    const parts = [];
    if (selectedVariants['Color']) parts.push(`Color: ${selectedVariants['Color']}`);
    if (selectedVariants['Size']) parts.push(`Size: ${selectedVariants['Size']}`);
    if (selectedVariants['Weight']) parts.push(`Weight: ${selectedVariants['Weight']}`);
    return parts.join(', ');
  };

  // Parse specifications
  const specRows = useMemo(() => {
    if (!product.specifications) return [];
    return product.specifications.map(row => {
      if (typeof row === 'string') {
        if (!row.trim()) return null;
        if (row.includes(':')) {
          const [label, ...val] = row.split(':');
          return { label: label.trim(), value: val.join(':').trim() };
        }
        return { label: 'Detail', value: row.trim() };
      }
      const label = row.label?.trim();
      const value = row.value?.trim();
      if (!label && !value) return null;
      return { label: label || 'Detail', value };
    }).filter(Boolean);
  }, [product.specifications]);

  const bulletSpecs = useMemo(() => {
    return specRows.slice(0, 6).map(row => {
      if (row.label && row.label !== 'Detail' && row.value) return `${row.label}: ${row.value}`;
      return row.label && row.label !== 'Detail' ? row.label : row.value;
    });
  }, [specRows]);

  // Pricing Logic
  const priceData = useMemo(() => {
    let delta = 0;
    
    if (variantGroups && variantGroups.length > 0) {
      variantGroups.forEach(grp => {
        const val = selectedVariants[grp.name];
        if (val) {
          const opt = (grp.options || []).find(x => x.value === val);
          if (opt) delta += parseFloat(opt.price_delta) || 0;
        }
      });
    } else {
      if (selectedVariants['Color']) {
        const c = colors?.find(x => x.value === selectedVariants['Color']);
        if (c) delta += parseFloat(c.price_delta) || 0;
      }
      if (selectedVariants['Size']) {
        const s = sizes?.find(x => x.value === selectedVariants['Size']);
        if (s) delta += parseFloat(s.price_delta) || 0;
      }
      if (selectedVariants['Weight']) {
        const w = weights?.find(x => x.value === selectedVariants['Weight']);
        if (w) delta += parseFloat(w.price_delta) || 0;
      }
    }

    const basePrice = parseFloat(product.sale_price ?? product.regular_price) || 0;
    const regularPrice = parseFloat(product.regular_price) || 0;
    const onSale = product.sale_price !== null && product.sale_price !== undefined && parseFloat(product.sale_price) < regularPrice;

    return {
      price: Math.max(0, basePrice + delta),
      comparePrice: onSale ? Math.max(0, regularPrice + delta) : null,
      onSale,
      discountPercent: onSale ? Math.round(((regularPrice - basePrice) / regularPrice) * 100) : 0,
      discountAmount: onSale ? Math.max(0, regularPrice - basePrice) : 0
    };
  }, [product, selectedVariants, variantGroups, colors, sizes, weights]);

  // Review Form
  const reviewForm = useForm({
    author_name: auth?.user?.name || '',
    rating: 5,
    title: '',
    body: ''
  });

  const submitReview = (e) => {
    e.preventDefault();
    reviewForm.post(`/product/${product.url_key || product.slug || product.id}/reviews`, {
      preserveScroll: true,
      onSuccess: () => {
        reviewForm.reset('title', 'body');
        setActiveTab('rev');
      }
    });
  };

  const handleAddToCart = async () => {
    const variant = getVariantString();
    const payload = {
      product_id: product.id,
      variant: variant || null,
      qty,
    };

    if (typeof optimisticAddCartItem === 'function') {
      try {
        await optimisticAddCartItem(payload, {
          product,
          unitPrice: priceData.price,
        });
        trackAddToCart(
          { id: product.id, name: product.name, price: priceData.price, category: product.category?.name }, qty, variant || null
        );
      } catch {
        // Error alert already emitted cleanly by cartStore rollback
      }
      return;
    }

    if (typeof addCartItem === 'function') {
      try {
        await addCartItem({
          product_id: product.id,
          variant: variant || null,
          qty,
        });
        trackAddToCart(
          { id: product.id, name: product.name, price: priceData.price, category: product.category?.name }, qty, variant || null
        );
      } catch (err) {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && err?.message) {
          const EventCtor = typeof window.CustomEvent === 'function' ? window.CustomEvent : null;
          if (EventCtor) {
            window.dispatchEvent(new EventCtor('cart:error', { detail: { message: err.message } }));
          }
        }
      }
      return;
    }

    router.post('/cart/add', {
      product_id: product.id,
      variant: variant || null,
      qty
    }, { preserveScroll: true, onSuccess: () => trackAddToCart(
      { id: product.id, name: product.name, price: priceData.price, category: product.category?.name }, qty, variant || null
    ) });
  };

  const handleBuyNow = () => {
    const variant = getVariantString();

    router.post('/cart/buy-now', {
      product_id: product.id,
      variant: variant || null,
      qty
    }, { preserveScroll: true, onSuccess: () => trackAddToCart(
      { id: product.id, name: product.name, price: priceData.price, category: product.category?.name }, qty, variant || null
    ) });
  };

  const selectedVariantAvailableStock = useMemo(() => {
    const parentAvail = productAvailability(product);
    if (!tracksVariantStock) return parentAvail.stock;
    const groups = variantGroups?.length ? variantGroups : [
      ...(colors?.length ? [{ name: 'Color', options: colors }] : []),
      ...(sizes?.length ? [{ name: 'Size', options: sizes }] : []),
      ...(weights?.length ? [{ name: 'Weight', options: weights }] : []),
    ];
    const selectedStocks = groups
      .map(grp => {
        const val = selectedVariants[grp.name];
        const opt = (grp.options || []).find(item => item.value === val);
        return opt ? Math.max(0, Number(opt.stock || 0)) : null;
      })
      .filter(stock => stock !== null);
    if (selectedStocks.length === 0) return parentAvail.stock;
    return Math.min(parentAvail.stock, ...selectedStocks);
  }, [product, tracksVariantStock, variantGroups, colors, sizes, weights, selectedVariants]);

  const effectiveProduct = useMemo(() => {
    if (!tracksVariantStock || product.allow_backorder) return product;
    return {
      ...product,
      available_stock_quantity: selectedVariantAvailableStock,
      can_order: selectedVariantAvailableStock > 0,
      availability_label: selectedVariantAvailableStock > 0 ? 'In Stock' : 'Out of Stock',
    };
  }, [product, tracksVariantStock, selectedVariantAvailableStock]);

  const { canOrder: inStock } = productAvailability(effectiveProduct);
  const activeImageRecord = (product.images || []).find(image =>
    (image.id && activeImageId) ? image.id === activeImageId : image.path === activeImage
  );
  const hasValidMainSource = Boolean(activeImageRecord?.path || (activeImage && String(activeImage).trim() !== ''));
  const mainImageUrl = hasValidMainSource
    ? productGalleryImageUrl(activeImageRecord || { path: activeImage, alt: product.name }, 640)
    : '';
  const zoomImageUrl = activeImageRecord?.id
    ? productGalleryImageUrl(activeImageRecord, 1280)
    : mainImageUrl;
  const primaryImageThumbUrl = useMemo(() => {
    const first = product.images?.find(image => image.is_primary) || product.images?.[0];
    return first ? productGalleryImageUrl(first, 640) : '';
  }, [product.images]);
  const videoSlides = useMemo(() => {
    const items = [];
    const uploadedPath = product.video_url || (product.video_path ? imageUrl(product.video_path, product.name) : '');
    if (uploadedPath) {
      items.push({
        key: 'uploaded-video',
        kind: 'video',
        label: 'Product video',
        badge: 'VIDEO',
        src: uploadedPath,
        poster: primaryImageThumbUrl,
        thumbUrl: product.images?.[0] ? productGalleryImageUrl(product.images[0], 320) : '',
      });
    }
    const ytId = product.youtube_video_id || extractYoutubeId(product.youtube_video_url);
    if (ytId) {
      const ytPoster = product.youtube_poster_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
      items.push({
        key: 'youtube-video',
        kind: 'youtube',
        label: 'YouTube video',
        badge: 'YouTube',
        youtubeId: ytId,
        embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1&rel=0&playsinline=1`,
        poster: ytPoster,
        thumbUrl: ytPoster || (product.images?.[0] ? productGalleryImageUrl(product.images[0], 320) : ''),
      });
    }
    const parsedFacebook = product.facebook_embed_url
      ? { embedUrl: product.facebook_embed_url, isReel: Boolean(product.facebook_is_reel) }
      : parseFacebookVideo(product.facebook_video_url, true);
    if (parsedFacebook?.embedUrl) {
      items.push({
        key: 'facebook-video',
        kind: 'facebook',
        label: parsedFacebook.isReel ? 'Facebook Reel' : 'Facebook video',
        badge: parsedFacebook.isReel ? 'FB Reel' : 'FB Video',
        embedUrl: parsedFacebook.embedUrl,
        isReel: parsedFacebook.isReel,
        poster: primaryImageThumbUrl,
        thumbUrl: product.images?.[0] ? productGalleryImageUrl(product.images[0], 320) : '',
      });
    }
    return items;
  }, [product.video_url, product.video_path, product.youtube_video_id, product.youtube_video_url, product.youtube_poster_url, product.facebook_embed_url, product.facebook_is_reel, product.facebook_video_url, product.name, product.images, primaryImageThumbUrl]);
  const orderedGalleryItems = useMemo(() => {
    const imageItems = (product.images || []).map((image, idx) => ({
      kind: 'image',
      key: image.id ? `img-${image.id}` : `img-idx-${idx}-${image.path || ''}`,
      image,
      imageIndex: idx,
    }));
    const mediaItems = videoSlides.map(slide => ({
      kind: slide.kind,
      key: slide.key,
      slide,
    }));
    if (mediaItems.length === 0) return imageItems;
    if (videoPosition === 'end' || imageItems.length === 0) {
      return [...imageItems, ...mediaItems];
    }
    return [imageItems[0], ...mediaItems, ...imageItems.slice(1)];
  }, [product.images, videoSlides, videoPosition]);
  const activeVideoSlide = useMemo(() => {
    const selected = videoSlides.find(slide => slide.key === activeMediaKey);
    if (selected) return selected;
    if (!hasValidMainSource && videoSlides.length > 0) return videoSlides[0];
    return null;
  }, [videoSlides, activeMediaKey, hasValidMainSource]);
  const reviewCount = reviews?.total ?? product.reviews_count ?? 0;

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if (typeof window.setTimeout !== 'function') return undefined;
    if (typeof navigator !== 'undefined' && navigator.connection?.saveData) return undefined;

    const images = (product.images || []).filter(img => img.path !== activeImage).slice(0, 3);
    const timer = window.setTimeout(() => {
      images.forEach((image, index) => {
        window.setTimeout(() => preloadGalleryImage(image), index * 180);
      });
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [product.id]);

  // Track product view once on mount
  useEffect(() => {
    trackViewItem({
      id: product.id,
      name: product.name,
      price: priceData.price,
      category: product.category?.name,
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.id]);

  if (isTemplateOne) {
    const description = productDescription || 'No description available.';
    const descriptionMarkup = formatDescriptionHtml(description);
    return (
      <StorefrontLayout activeCategory={product.category}>
        <Head title={seo?.title || product.name} />
        <div className="template-1-breadcrumb">
          <Link href="/">Home</Link> <span>&nbsp; / &nbsp;</span>
          {(categoryPath.length ? categoryPath : product.category ? [product.category] : []).map(category => <span key={category.id}><Link href={`/category/${category.slug}`}>{category.name}</Link> <span>&nbsp; / &nbsp;</span></span>)}
          {product.name}
        </div>
        <main className="template-1-detail">
          <div className="template-1-detail-grid">
            <div className="template-1-gallery">
              <div className="template-1-gallery-thumbs">
                {orderedGalleryItems.map(item => {
                  if (item.kind === 'image') {
                    const image = item.image;
                    const isCurrent = !activeVideoSlide && ((image.id && activeImageId) ? image.id === activeImageId : activeImage === image.path);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-label={`View image ${item.imageIndex + 1} of ${(product.images || []).length}`}
                        aria-current={isCurrent && !imageError ? 'true' : undefined}
                        className={isCurrent && !imageError ? 'is-active' : ''}
                        onClick={() => selectImage(image)}
                        onMouseEnter={() => preloadGalleryImage(image)}
                        onFocus={() => preloadGalleryImage(image)}
                      >
                        <img src={productGalleryImageUrl(image, 320)} alt="" width="320" height="320" loading="lazy" decoding="async" />
                      </button>
                    );
                  }
                  const slide = item.slide;
                  const isCurrent = activeVideoSlide?.key === slide.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-label={`Play ${slide.label}`}
                      aria-current={isCurrent ? 'true' : undefined}
                      className={isCurrent ? 'is-active' : ''}
                      onClick={() => selectVideoSlide(slide)}
                    >
                      {slide.thumbUrl ? (
                        <img src={slide.thumbUrl} alt="" width="320" height="320" loading="lazy" decoding="async" />
                      ) : (
                        <div className="w-full h-full bg-slate-900" />
                      )}
                      <span className="absolute inset-0 bg-black/35 flex flex-col items-center justify-center text-white gap-0.5 pointer-events-none">
                        <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full ${videoThumbBadgeClass(slide.kind)}`}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <path d="M8 5v14l11-7z" />
                          </svg>
                        </span>
                        <span className="text-[9px] font-bold uppercase tracking-wider">{slide.badge}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <ProductGalleryStage
                isTemplateOne
                productName={product.name}
                priceData={priceData}
                mainImageUrl={mainImageUrl}
                zoomImageUrl={zoomImageUrl}
                primaryImageThumbUrl={primaryImageThumbUrl}
                activeImageRecord={activeImageRecord}
                activeVideoSlide={activeVideoSlide}
                youtubeActivated={youtubeActivated}
                facebookActivated={facebookActivated}
                videoAutoplay={videoAutoplayRequested}
                showVideoBadge={videoBadgeEnabled && videoSlides.length > 0}
                onActivateYoutube={() => setYoutubeActivated(true)}
                onActivateFacebook={() => setFacebookActivated(true)}
                onWatchVideo={() => selectVideoSlide(videoSlides[0])}
                imageError={imageError}
                imageLoaded={imageLoaded}
                mainImgRef={mainImgRef}
                onImageLoad={() => setImageLoaded(true)}
                onImageError={handleMainImageError}
                hoverZoomEnabled={hoverZoomEnabled}
                lightboxEnabled={lightboxEnabled}
                zoomScale={zoomScale}
                onOpenLightbox={() => setLightboxOpen(true)}
              />
            </div>

            <div className="template-1-product-info">
              <h1>{product.name}</h1>
              <span className="template-1-product-price">
                {money(priceData.price)}
                {priceData.comparePrice !== null && <del>{money(priceData.comparePrice)}</del>}
              </span>
              {priceData.onSale && (
                <span className="mt-2 inline-flex w-fit rounded-full bg-orange-50 px-3 py-1 text-xs font-extrabold text-[#f2541c] ring-1 ring-orange-100">
                  Save {money(priceData.discountAmount)} ({priceData.discountPercent}%)
                </span>
              )}
              <p className="mt-2 text-sm text-gray-500">SKU: {product.sku ? <Link href={`/shop?q=${encodeURIComponent(product.sku)}`} className="font-mono font-semibold text-gray-700 hover:text-[#f2541c] underline-offset-2 hover:underline">{product.sku}</Link> : <span className="font-mono font-semibold text-gray-700">—</span>}</p>
              <ProductAvailability product={product} quantity={qty} showMessage className="mt-2" />
              <ProductRating rating={product.rating} reviewCount={reviewCount} className="template-1-product-rating" />
              <ProductShareButton productName={product.name} productUrl={productShareUrl} price={money(priceData.price)} className="mt-3 w-fit" />
              <div className="template-1-product-description" dangerouslySetInnerHTML={{ __html: descriptionMarkup }} />

              {(variantGroups || []).map(group => {
                const isColorGroup = group.name.toLowerCase() === 'color' || (group.options || []).some(opt => opt.color_code);
                const currentVal = selectedVariants[group.name] || '';
                return (
                  <div className="template-1-variant-row" key={group.name}>
                    <label htmlFor={isColorGroup ? undefined : `template-1-${group.name}`}>
                      {group.name}
                      {currentVal ? <span className="block text-[11px] font-semibold normal-case text-[#c83e0b]">{currentVal}</span> : null}
                    </label>
                    {isColorGroup ? (
                      <div className="flex flex-wrap gap-2 min-w-0" role="radiogroup" aria-label={group.name}>
                        {(group.options || []).map(option => {
                          const selected = currentVal === option.value;
                          const outOfStock = tracksVariantStock && !product.allow_backorder && Number(option.stock || 0) <= 0;
                          return (
                            <button
                              key={option.id || option.value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              onClick={() => {
                                setSelectedVariants(prev => ({ ...prev, [group.name]: option.value }));
                                if (option.image_path) selectImage(option.image_path);
                              }}
                              className={`storefront-variant-option px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer ${
                                selected
                                  ? 'storefront-variant-option--selected bg-[#c83e0b] border-[#c83e0b] text-white'
                                  : outOfStock
                                    ? 'bg-gray-50 border-gray-200 text-gray-400'
                                    : 'bg-white border-gray-300 text-gray-700 hover:border-[#c83e0b]'
                              }`}
                            >
                              {option.color_code && (
                                <span
                                  className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0"
                                  style={{ backgroundColor: option.color_code }}
                                />
                              )}
                              <span>{option.value}</span>
                              {parseFloat(option.price_delta) > 0 && (
                                <span className={selected ? 'text-white/90' : 'text-[#c83e0b]'}>+{money(option.price_delta)}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <select
                        id={`template-1-${group.name}`}
                        value={currentVal}
                        onChange={event => {
                          const val = event.target.value;
                          setSelectedVariants(prev => ({ ...prev, [group.name]: val }));
                          const matchedOpt = (group.options || []).find(option => option.value === val);
                          if (matchedOpt?.image_path) selectImage(matchedOpt.image_path);
                        }}
                      >
                        {(group.options || []).map(option => {
                          const outOfStock = tracksVariantStock && !product.allow_backorder && Number(option.stock || 0) <= 0;
                          const deltaText = parseFloat(option.price_delta) > 0 ? ` (+${money(option.price_delta)})` : '';
                          return (
                            <option key={option.id || option.value} value={option.value}>
                              {`${option.value}${deltaText}${outOfStock ? ' — Out of stock' : ''}`}
                            </option>
                          );
                        })}
                      </select>
                    )}
                  </div>
                );
              })}

              <div className="template-1-buy-row">
                <div className="template-1-qty">
                  <button type="button" onClick={() => setQty(value => Math.max(1, value - 1))} aria-label="Decrease quantity">-</button>
                  <output>{qty}</output>
                  <button type="button" onClick={() => setQty(value => value + 1)} aria-label="Increase quantity">+</button>
                </div>
                <div className="template-1-buy-actions">
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={handleAddToCart}
                    className={`${productButtonClass} template-1-reference-action-button`}
                    style={{
                      backgroundColor: addCartBgColor || '#717fe0',
                      color: addCartTextColor || '#ffffff',
                      boxShadow: '0 4px 6px rgba(0, 0, 0, 0.18)'
                    }}
                  >
                    <svg className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                    <span>{addCartText}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={handleBuyNow}
                    className={`${productButtonClass} template-1-reference-action-button`}
                    style={{
                      backgroundColor: buyBgColor || '#222222',
                      color: buyTextColor || '#ffffff',
                      boxShadow: '0 4px 6px rgba(0, 0, 0, 0.18)'
                    }}
                  >
                    <svg className="w-4 h-4 sm:w-[18px] sm:h-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                    <span>{buyText}</span>
                  </button>
                </div>
              </div>
              {pageErrors?.cart && (
                <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{pageErrors.cart}</p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                {isCodEnabled && (
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={() => setShowQuickOrder(true)}
                    className="rounded-lg px-4 py-2.5 text-xs font-bold shadow-sm transition hover:opacity-95 disabled:opacity-50"
                    style={{ backgroundColor: codBgColor, color: codTextColor }}
                  >
                    {codText}
                  </button>
                )}
                {isWhatsappEnabled && whatsappDigits && (
                  <a
                    href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Assalamu Alaikum! I would like to order:\n*${product.name}*\nPrice: ${money(priceData.price)}${productShareUrl ? `\nLink: ${productShareUrl}` : ''}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg px-4 py-2.5 text-xs font-bold shadow-sm transition hover:opacity-95"
                    style={{ backgroundColor: whatsappBgColor, color: whatsappTextColor }}
                  >
                    {whatsappText}
                  </a>
                )}
                {isCallEnabled && callNumber && (
                  <a
                    href={`tel:${callNumber}`}
                    className="rounded-lg px-4 py-2.5 text-xs font-bold shadow-sm transition hover:opacity-95"
                    style={{ backgroundColor: callBgColor, color: callTextColor }}
                  >
                    {callText}
                  </a>
                )}
                <ProductShortlistButton shortlisted={inWishlist} onClick={() => handleToggleWishlist(!inWishlist)} />
              </div>
            </div>
          </div>

          <section className="template-1-detail-tabs">
            <div className="template-1-detail-tab-list">
              <button type="button" className={activeTab === 'desc' ? 'is-active' : ''} onClick={() => setActiveTab('desc')}>Description</button>
              <button type="button" className={activeTab === 'info' ? 'is-active' : ''} onClick={() => setActiveTab('info')}>Additional information</button>
              <button type="button" className={activeTab === 'rev' ? 'is-active' : ''} onClick={() => setActiveTab('rev')}>Reviews ({reviews?.total || 0})</button>
            </div>
            {activeTab === 'desc' && <div className="template-1-detail-tab-content template-1-richtext" dangerouslySetInnerHTML={{ __html: descriptionMarkup }} />}
            {activeTab === 'info' && (
              <table className="template-1-spec-table"><tbody>
                {product.brand && <tr><td>Brand</td><td>{product.brand}</td></tr>}
                {product.sku && <tr><td>SKU</td><td>{product.sku}</td></tr>}
                {specRows.map((row, index) => <tr key={index}><td>{row.label}</td><td>{row.value}</td></tr>)}
              </tbody></table>
            )}
            {activeTab === 'rev' && (
              <div className="template-1-review-list space-y-6">
                {(reviews?.data || []).length === 0 ? <p>No reviews yet. Be the first to review this product.</p> : reviews.data.map(review => (
                  <article key={review.id}>
                    <div className="template-1-product-rating">
                      {'★'.repeat(review.rating)}<span>{'★'.repeat(5 - review.rating)}</span> <small>{review.author_name}</small>
                      {review.is_verified_purchase && (
                        <span className="ml-2 inline-block rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">Verified purchase</span>
                      )}
                    </div>
                    {review.title && <strong>{review.title}</strong>}
                    <p>{review.body}</p>
                  </article>
                ))}
                {reviews?.last_page > 1 && (
                  <nav className="flex flex-wrap gap-1.5 pt-2" aria-label="Review pages">
                    {reviews.links.map((link, idx) => link.url ? (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => router.get(link.url, {}, { preserveScroll: true })}
                        className={`px-3 py-1 rounded border text-xs font-semibold ${link.active ? 'bg-[#222] text-white border-[#222]' : 'bg-white text-gray-700 border-gray-300'}`}
                      >
                        {link.label.replace(/&laquo;\s*Previous/i, 'Prev').replace(/Next\s*&raquo;/i, 'Next').replace(/&laquo;/g, '«').replace(/&raquo;/g, '»')}
                      </button>
                    ) : null)}
                  </nav>
                )}
                <div className="border-t border-gray-200 pt-5 max-w-lg">
                  <h3 className="text-base font-bold text-gray-900 mb-3">Write a review</h3>
                  {!auth?.user ? (
                    <p className="text-sm text-gray-600"><Link href="/login" className="font-bold underline">Sign in</Link> to submit a review.</p>
                  ) : !canReview ? (
                    <p className="text-sm text-gray-600">You have already submitted a review for this product. Thank you!</p>
                  ) : (
                    <form onSubmit={submitReview} className="space-y-3">
                      <select value={reviewForm.data.rating} onChange={e => reviewForm.setData('rating', Number(e.target.value))} className="border border-gray-300 rounded px-3 py-2 text-sm">
                        {[5, 4, 3, 2, 1].map(star => <option key={star} value={star}>{star === 1 ? '1 Star' : `${star} Stars`}</option>)}
                      </select>
                      <input type="text" placeholder="Title (optional)" value={reviewForm.data.title} onChange={e => reviewForm.setData('title', e.target.value)} className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
                      <textarea rows="3" required placeholder="Share your experience..." value={reviewForm.data.body} onChange={e => reviewForm.setData('body', e.target.value)} className="w-full border border-gray-300 rounded px-3 py-2 text-sm" />
                      <button type="submit" disabled={reviewForm.processing} className="template-1-primary-button">{reviewForm.processing ? 'Submitting...' : 'Submit Review'}</button>
                    </form>
                  )}
                </div>
              </div>
            )}
          </section>

          {related?.length > 0 && <section className="template-1-related"><h2>Related Products</h2><div className="template-1-related-grid">{related.slice(0, 4).map(item => <ProductCard key={item.id} product={item} />)}</div></section>}
          <ProductZoomLightbox
            open={lightboxOpen}
            images={product.images || []}
            activeImageId={activeImageId}
            activeImage={activeImage}
            productName={product.name}
            onSelectImage={selectImage}
            onClose={() => setLightboxOpen(false)}
          />
        </main>
        {typeof CodOrderModal === 'function' ? (
          <CodOrderModal open={showQuickOrder} onClose={() => setShowQuickOrder(false)} product={product} qty={qty} variant={getVariantString() || null} unitPrice={priceData.price} imageUrl={imageUrl} />
        ) : showQuickOrder && LazyCodOrderModal ? (
          <React.Suspense fallback={null}>
            <LazyCodOrderModal open={showQuickOrder} onClose={() => setShowQuickOrder(false)} product={product} qty={qty} variant={getVariantString() || null} unitPrice={priceData.price} imageUrl={imageUrl} />
          </React.Suspense>
        ) : null}
      </StorefrontLayout>
    );
  }

  return (
    <StorefrontLayout activeCategory={product.category}>
      <Head title={seo?.title || product.name} />
      
      <main className="storefront-product-page max-w-[1440px] mx-auto w-full px-4 sm:px-5 py-6 overflow-x-hidden">
        {/* Breadcrumb */}
        <nav className="text-sm text-gray-500 mb-5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 break-words">
          <Link href="/" className="shrink-0 hover:text-[#f15a24] transition-colors">Home</Link>
          <span className="text-gray-300">/</span>
          {(categoryPath.length ? categoryPath : product.category ? [product.category] : []).map(category => (
            <span key={category.id} className="inline-flex min-w-0 items-center gap-2">
              <Link href={`/category/${category.slug}`} className="min-w-0 max-w-full break-words hover:text-[#f15a24] transition-colors">{category.name}</Link>
              <span className="text-gray-300">/</span>
            </span>
          ))}
          <span className="storefront-product-breadcrumb-name basis-full min-w-0 max-w-full text-gray-900 font-medium break-words whitespace-normal sm:basis-auto sm:max-w-md">{product.name}</span>
        </nav>

        {/* Product Details Grid */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 sm:p-6 lg:p-8 grid lg:grid-cols-2 gap-8 lg:gap-12 shadow-sm mb-8">
          
          {/* Gallery */}
          <div className="flex flex-col-reverse md:flex-row gap-4 select-none min-w-0 lg:self-start">
            
            {orderedGalleryItems.length > 1 && (
              <div className="flex md:flex-col gap-3 overflow-x-auto md:overflow-y-auto pb-2 md:pb-0 md:pr-2 custom-scrollbar shrink-0 md:max-h-[420px] lg:max-h-[340px] xl:max-h-[500px] w-full md:w-auto min-w-0">
                {orderedGalleryItems.map(item => {
                  if (item.kind === 'image') {
                    const img = item.image;
                    const isCurrent = !activeVideoSlide && ((img.id && activeImageId) ? img.id === activeImageId : activeImage === img.path);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-label={`View image ${item.imageIndex + 1} of ${(product.images || []).length}`}
                        aria-current={isCurrent && !imageError ? 'true' : undefined}
                        onClick={() => selectImage(img)}
                        onMouseEnter={() => preloadGalleryImage(img)}
                        onFocus={() => preloadGalleryImage(img)}
                        className={`relative rounded-xl border-2 shrink-0 overflow-hidden w-20 h-20 bg-white transition-all ${isCurrent && !imageError ? 'border-[#f15a24]' : 'border-gray-100 hover:border-[#f15a24]/50'}`}
                      >
                        <img
                          src={productGalleryImageUrl(img, 320)}
                          width="320" height="320" loading="lazy" decoding="async"
                          onError={(e) => {
                            e.target.style.display = 'none';
                            if (e.target.nextElementSibling) e.target.nextElementSibling.style.display = 'flex';
                          }}
                          className="w-full h-full object-contain p-1"
                          alt=""
                        />
                        <div className="hidden absolute inset-0 flex items-center justify-center text-gray-300">
                          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>
                        </div>
                      </button>
                    );
                  }
                  const slide = item.slide;
                  const isCurrent = activeVideoSlide?.key === slide.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      aria-label={`Play ${slide.label}`}
                      aria-current={isCurrent ? 'true' : undefined}
                      onClick={() => selectVideoSlide(slide)}
                      className={`relative rounded-xl border-2 shrink-0 overflow-hidden w-20 h-20 bg-slate-900 transition-all cursor-pointer ${isCurrent ? 'border-[#f15a24]' : 'border-gray-100 hover:border-[#f15a24]/50'}`}
                    >
                      {slide.thumbUrl && (
                        <img
                          src={slide.thumbUrl}
                          width="320"
                          height="320"
                          loading="lazy"
                          decoding="async"
                          className="w-full h-full object-cover opacity-80"
                          alt=""
                        />
                      )}
                      <span className="absolute inset-0 bg-black/35 flex flex-col items-center justify-center text-white gap-0.5 pointer-events-none">
                        <span className={`inline-flex h-7 w-7 items-center justify-center rounded-full ${videoThumbBadgeClass(slide.kind)}`}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                            <path d="M8 5v14l11-7z" />
                          </svg>
                        </span>
                        <span className="text-[9px] font-bold uppercase tracking-wide">{slide.badge}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <ProductGalleryStage
              productName={product.name}
              priceData={priceData}
              mainImageUrl={mainImageUrl}
              zoomImageUrl={zoomImageUrl}
              primaryImageThumbUrl={primaryImageThumbUrl}
              activeImageRecord={activeImageRecord}
              activeVideoSlide={activeVideoSlide}
              youtubeActivated={youtubeActivated}
              facebookActivated={facebookActivated}
              videoAutoplay={videoAutoplayRequested}
              showVideoBadge={videoBadgeEnabled && videoSlides.length > 0}
              onActivateYoutube={() => setYoutubeActivated(true)}
              onActivateFacebook={() => setFacebookActivated(true)}
              onWatchVideo={() => selectVideoSlide(videoSlides[0])}
              imageError={imageError}
              imageLoaded={imageLoaded}
              mainImgRef={mainImgRef}
              onImageLoad={() => setImageLoaded(true)}
              onImageError={handleMainImageError}
              hoverZoomEnabled={hoverZoomEnabled}
              lightboxEnabled={lightboxEnabled}
              zoomScale={zoomScale}
              onOpenLightbox={() => setLightboxOpen(true)}
            />
          </div>

          {/* Info */}
          <div className="flex flex-col min-w-0">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <ProductAvailability product={product} quantity={qty} showMessage />
              {product.is_free_shipping && (
                <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-700 text-xs font-bold px-2.5 py-1 rounded-full border border-emerald-200 shadow-2xs">
                  <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>
                  Free Delivery (ফ্রি ডেলিভারি)
                </span>
              )}
            </div>
            <h1 className="text-2xl sm:text-[28px] font-semibold text-gray-800 tracking-tight leading-tight mb-2">{product.name}</h1>
            
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <ProductRating rating={product.rating} reviewCount={reviewCount} />
              <ProductShareButton productName={product.name} productUrl={productShareUrl} price={money(priceData.price)} />
              <ProductShortlistButton shortlisted={inWishlist} onClick={() => handleToggleWishlist(!inWishlist)} />
              <span className="inline-flex items-center gap-2 text-sm text-gray-500">
                <span className="text-gray-300" aria-hidden="true">|</span>
                <span>SKU: {product.sku ? <Link href={`/shop?q=${encodeURIComponent(product.sku)}`} className="font-semibold text-gray-900 hover:text-[#f15a24] underline-offset-2 hover:underline">{product.sku}</Link> : <span className="font-semibold text-gray-900">—</span>}</span>
              </span>
            </div>

            <div className="flex items-baseline gap-3 mb-5 mt-3">
              <span className="text-3xl font-bold text-[#f15a24]">{money(priceData.price)}</span>
              {priceData.comparePrice !== null && (
                <span className="text-base text-gray-400 font-medium line-through decoration-gray-300">{money(priceData.comparePrice)}</span>
              )}
              {priceData.onSale && (
                <span className="rounded-full bg-orange-50 px-3 py-1 text-xs font-extrabold text-[#f15a24] ring-1 ring-orange-100">
                  Save {money(priceData.discountAmount)} ({priceData.discountPercent}%)
                </span>
              )}
            </div>
            
            <hr className="border-gray-100 mb-6" />

            {product.short_description && (
              <div 
                className="mt-2 mb-6 text-gray-700 leading-relaxed text-sm prose prose-sm max-w-none [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2 [&_strong]:text-gray-900 [&_blockquote]:border-l-4 [&_blockquote]:border-orange-400 [&_blockquote]:pl-3 [&_blockquote]:italic [&_h2]:text-lg [&_h2]:font-bold [&_h3]:text-base [&_h3]:font-bold"
                dangerouslySetInnerHTML={{ __html: sanitizeHtml(product.short_description) }}
              />
            )}

            {bulletSpecs.length > 0 && (
              <div className="bg-gray-50/50 rounded-xl p-5 border border-gray-100 mb-8">
                <ul className="text-sm text-gray-600 space-y-2">
                  {bulletSpecs.map((spec, i) => (
                    <li key={i} className="flex gap-2">
                      <span className="text-[#f15a24] mt-0.5">•</span>
                      <span>{spec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Dynamic Variant Groups (Color with swatch/picker, Size, Custom options) */}
            {variantGroups && variantGroups.length > 0 ? (
              <div className="space-y-5 mt-2 border-t border-gray-100 pt-5">
                {variantGroups.map((grp) => {
                  const currentVal = selectedVariants[grp.name];
                  const isColor = grp.name.toLowerCase() === 'color';

                  return (
                    <div key={grp.name}>
                      <div className="flex items-center gap-2 mb-2">
                        <p className="text-sm font-bold text-gray-900">{grp.name}</p>
                        {currentVal && <span className="rounded-md bg-orange-50 px-2 py-0.5 text-xs font-semibold text-orange-700">{currentVal}</span>}
                      </div>
                      <div className="flex flex-wrap gap-2.5">
                        {(grp.options || []).map(opt => {
                          const isSelected = currentVal === opt.value;
                          const optOutOfStock = tracksVariantStock && !product.allow_backorder && Number(opt.stock || 0) <= 0;
                          return (
                            <button
                              key={opt.id || opt.value}
                              type="button"
                              onClick={() => {
                                setSelectedVariants(prev => ({ ...prev, [grp.name]: opt.value }));
                                if (opt.image_path) {
                                  selectImage(opt.image_path);
                                }
                              }}
                              className={`storefront-variant-option px-3.5 py-2 rounded-xl text-sm font-semibold transition-all flex items-center gap-2 border cursor-pointer ${isSelected ? 'storefront-variant-option--selected' : ''} ${
                                isSelected
                                  ? 'bg-[#c83e0b] text-white shadow-md shadow-[#c83e0b]/20 border-[#c83e0b] ring-2 ring-orange-200'
                                  : optOutOfStock
                                    ? 'bg-gray-50 border-gray-200 text-gray-400 hover:border-gray-300'
                                    : 'bg-white border-gray-200 text-gray-700 hover:border-[#c83e0b] hover:text-[#c83e0b]'
                              }`}
                            >
                              {/* Color Swatch Circle for color attributes */}
                              {isColor && opt.color_code && (
                                <span
                                  className="w-3.5 h-3.5 rounded-full border border-black/15 shrink-0 shadow-2xs"
                                  style={{ backgroundColor: opt.color_code }}
                                />
                              )}
                              {/* Thumbnail image if available */}
                              {opt.image_path && (
                                <img
                                  src={imageUrl(opt.image_path, opt.value)}
                                  alt={opt.value}
                                  className="w-5 h-5 rounded-md object-cover border border-white/50 shrink-0"
                                />
                              )}
                              <span>{opt.value}</span>
                              {parseFloat(opt.price_delta) > 0 && (
                                <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-md ${
                                  isSelected ? 'bg-white/20 text-white' : 'bg-orange-50 text-orange-600'
                                }`}>
                                  +{money(opt.price_delta)}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}

              <div className="flex flex-col gap-4 pt-2">
                
                {/* Quantity and Actions */}
                <div className="flex flex-col gap-5 mt-2">
                  <div className="flex items-center gap-4">
                    <label htmlFor="product-quantity" className="text-[15px] font-medium text-gray-800">Quantity:</label>
                    <div className="flex items-center border border-gray-200 rounded-md overflow-hidden bg-white h-[42px] shrink-0 w-32">
                      <button 
                        type="button" 
                        onClick={() => setQty(Math.max(1, qty - 1))}
                        aria-label="Decrease quantity"
                        className="w-10 h-full flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors disabled:opacity-50"
                        disabled={!inStock}
                      >−</button>
                      <input
                        id="product-quantity"
                        name="quantity"
                        type="number"
                        aria-label="Quantity"
                        min="1"
                        max="99"
                        value={qty}
                        onChange={(e) => setQty(Math.max(1, Math.min(99, parseInt(e.target.value) || 1)))}
                        className="flex-1 w-full h-full text-center border-0 bg-transparent p-0 font-medium text-gray-900 focus:ring-0"
                        disabled={!inStock}
                      />
                      <button 
                        type="button" 
                        onClick={() => setQty(Math.min(99, qty + 1))}
                        aria-label="Increase quantity"
                        className="w-10 h-full flex items-center justify-center text-gray-500 hover:bg-gray-100 hover:text-gray-900 transition-colors disabled:opacity-50"
                        disabled={!inStock}
                      >+</button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3">
                    {pageErrors?.cart && (
                      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-red-700">
                        {pageErrors.cart}
                      </div>
                    )}
                    {/* Free Delivery Banner */}
                    {product.is_free_shipping && (
                      <div className="flex items-center gap-2.5 px-3.5 py-2.5 bg-emerald-50/90 border border-emerald-200/80 rounded-xl text-emerald-800 text-xs sm:text-sm font-semibold">
                        <div className="w-6 h-6 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-2xs">
                          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a1 1 0 01-1 1H9m4-1V8a1 1 0 011-1h2.586a1 1 0 01.707.293l3.414 3.414a1 1 0 01.293.707V16a1 1 0 01-1 1h-1m-6-1a1 1 0 001 1h1M5 17a2 2 0 104 0m-4 0a2 2 0 114 0m6 0a2 2 0 104 0m-4 0a2 2 0 114 0" /></svg>
                        </div>
                        <span>এই প্রোডাক্টে রয়েছে <strong>ফ্রি হোম ডেলিভারি</strong> (সারা দেশে কোনো ডেলিভারি চার্জ নেই)!</span>
                      </div>
                    )}

                    {/* COD Quick Order Button — full width, prominent */}
                    {isCodEnabled && (
                      <button
                        type="button"
                        onClick={() => setShowQuickOrder(true)}
                        disabled={!inStock}
                        className="w-full h-[50px] sm:h-[54px] active:scale-[0.98] font-extrabold rounded-xl shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2.5 text-sm sm:text-base cursor-pointer hover:opacity-95"
                        style={{
                          backgroundColor: codBgColor,
                          color: codTextColor,
                          boxShadow: `0 10px 25px -5px ${codBgColor}40`
                        }}
                      >
                        <svg className="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M17 9V7a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h10a2 2 0 002-2v-6a2 2 0 00-2-2H9a2 2 0 00-2 2v6a2 2 0 002 2zm7-5a2 2 0 11-4 0 2 2 0 014 0z" />
                        </svg>
                        {codText}
                      </button>
                    )}

                    {/* Dynamic Grid for Actions: Add to Cart, Order Now, WhatsApp, Call */}
                    <div className="grid grid-cols-2 gap-2 sm:gap-3 w-full max-w-full">
                      <button
                        type="button"
                        onClick={handleAddToCart}
                        disabled={!inStock}
                        className="font-semibold rounded-md shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 h-[40px] sm:h-[46px] flex items-center justify-center gap-1.5 sm:gap-2 px-1 sm:px-2 min-w-0 overflow-hidden cursor-pointer"
                        style={{
                          backgroundColor: addCartBgColor,
                          color: addCartTextColor
                        }}
                      >
                        <svg className="w-4 h-4 sm:w-5 sm:h-5 hidden sm:block shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>
                        <span className="text-[10px] sm:text-[14px] leading-tight text-center truncate">{addCartText}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleBuyNow}
                        disabled={!inStock}
                        className="font-semibold rounded-md shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-90 h-[40px] sm:h-[46px] flex items-center justify-center px-1 sm:px-2 min-w-0 overflow-hidden cursor-pointer"
                        style={{
                          backgroundColor: buyBgColor,
                          color: buyTextColor
                        }}
                      >
                        <span className="text-[10px] sm:text-[14px] leading-tight text-center truncate">{buyText}</span>
                      </button>

                      {isWhatsappEnabled && whatsappDigits && (
                        <a
                          href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(`Hi, I want to order ${product.name}. Link: ${productShareUrl}`)}`}
                          target="_blank"
                          rel="noreferrer"
                          className={`font-semibold rounded-md shadow-sm transition-all hover:opacity-90 h-[40px] sm:h-[46px] flex items-center justify-center gap-1.5 sm:gap-2 px-1 sm:px-2 min-w-0 overflow-hidden ${!(isCallEnabled && callNumber) ? 'col-span-2' : ''}`}
                          style={{
                            backgroundColor: whatsappBgColor,
                            color: whatsappTextColor
                          }}
                        >
                          <svg className="w-3.5 h-3.5 sm:w-5 sm:h-5 hidden sm:block shrink-0" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 00-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                          <span className="text-[10px] sm:text-[14px] leading-tight text-center truncate">{whatsappText}</span>
                        </a>
                      )}

                      {isCallEnabled && callNumber && (
                        <a
                          href={`tel:${callNumber}`}
                          className={`font-semibold rounded-md shadow-sm transition-all hover:opacity-90 h-[40px] sm:h-[46px] flex items-center justify-center gap-1.5 sm:gap-2 px-1 sm:px-2 min-w-0 overflow-hidden ${!(isWhatsappEnabled && whatsappDigits) ? 'col-span-2' : ''}`}
                          style={{
                            backgroundColor: callBgColor,
                            color: callTextColor
                          }}
                        >
                          <svg className="w-4 h-4 sm:w-5 sm:h-5 hidden sm:block shrink-0" fill="currentColor" viewBox="0 0 24 24"><path d="M20.01 15.38c-1.23 0-2.42-.2-3.53-.56a.977.977 0 00-1.01.24l-1.57 1.97c-2.83-1.35-5.48-3.9-6.89-6.83l1.95-1.66c.27-.28.35-.67.24-1.02-.37-1.11-.56-2.3-.56-3.53 0-.54-.45-.99-.99-.99H4.19C3.65 3 3 3.24 3 3.99 3 13.28 10.73 21 20.01 21c.71 0 .99-.63.99-1.18v-3.45c0-.54-.45-.99-.99-.99z"/></svg>
                          <span className="text-[10px] sm:text-[14px] leading-tight text-center truncate">{callText}</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

        {/* Tabs section */}
        <div className="bg-white rounded-2xl border border-gray-100 p-4 sm:p-6 lg:p-8 shadow-sm mb-8">
          <div className="border-b border-gray-200 flex gap-6 sm:gap-8 overflow-x-auto overflow-y-hidden no-scrollbar">
            <button 
              type="button" 
              onClick={() => setActiveTab('desc')}
              className={`storefront-product-detail-tab py-4 -mb-px border-b-2 font-bold whitespace-nowrap transition-colors cursor-pointer ${activeTab === 'desc' ? 'storefront-product-detail-tab--active border-[#f15a24] text-[#f15a24]' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
            >
              {specRows.length > 0 ? 'Description & Specs' : 'Description'}
            </button>
            <button 
              type="button" 
              onClick={() => setActiveTab('rev')}
              className={`storefront-product-detail-tab py-4 -mb-px border-b-2 font-bold whitespace-nowrap transition-colors cursor-pointer ${activeTab === 'rev' ? 'storefront-product-detail-tab--active border-[#f15a24] text-[#f15a24]' : 'border-transparent text-gray-500 hover:text-gray-900'}`}
            >
              Reviews ({reviews?.total || 0})
            </button>
          </div>

          <div className="pt-8">
            {activeTab === 'desc' && (
              <div className={specRows.length > 0 ? "grid lg:grid-cols-3 gap-10" : "max-w-4xl"}>
                <div className={specRows.length > 0 ? "lg:col-span-2 min-w-0 break-words" : "w-full min-w-0 break-words"}>
                  <h3 className="text-xl font-extrabold text-gray-900 mb-6">Product Description</h3>
                  <div className="product-description-content text-gray-700 leading-relaxed max-w-none prose prose-slate [&_p]:mb-4 [&_h2]:text-2xl [&_h2]:font-bold [&_h2]:my-4 [&_h3]:text-xl [&_h3]:font-bold [&_h3]:my-3 [&_h4]:text-lg [&_h4]:font-semibold [&_h4]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:my-3 [&_li]:mb-1.5 [&_blockquote]:border-l-4 [&_blockquote]:border-orange-500 [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-gray-600 [&_blockquote]:my-4 [&_a]:text-orange-600 [&_a]:underline [&_hr]:my-6 [&_hr]:border-gray-200">
                    <div dangerouslySetInnerHTML={{ __html: formatDescriptionHtml(productDescription) }} />
                  </div>
                </div>
                
                {specRows.length > 0 && (
                  <div className="lg:col-span-1 min-w-0 break-words">
                    <div className="bg-gray-50 rounded-xl p-5 border border-gray-100 overflow-hidden">
                      <h3 className="text-lg font-extrabold text-gray-900 mb-4">Specifications</h3>
                      <table className="w-full text-sm">
                        <tbody className="divide-y divide-gray-200">
                          {product.brand && (
                            <tr>
                              <td className="py-3 text-gray-500 font-medium">Brand</td>
                              <td className="py-3 text-gray-900 font-semibold text-right">
                                <Link href={`/shop?brands[]=${encodeURIComponent(product.brand)}`} className="hover:text-[#f15a24] underline-offset-2 hover:underline">
                                  {product.brand}
                                </Link>
                              </td>
                            </tr>
                          )}
                          {product.sku && (
                            <tr>
                              <td className="py-3 text-gray-500 font-medium">SKU</td>
                              <td className="py-3 text-gray-900 font-semibold text-right">
                                <Link href={`/shop?q=${encodeURIComponent(product.sku)}`} className="hover:text-[#f15a24] underline-offset-2 hover:underline">
                                  {product.sku}
                                </Link>
                              </td>
                            </tr>
                          )}
                          {specRows.map((row, i) => (
                            <tr key={i}>
                              <td className="py-3 text-gray-500 font-medium">{row.label}</td>
                              <td className="py-3 text-gray-900 font-semibold text-right">{row.value || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'rev' && (
              <div className="grid lg:grid-cols-12 gap-10">
                <div className="lg:col-span-7 space-y-6">
                  {reviews?.data?.length === 0 ? (
                    <div className="text-center py-12 bg-gray-50 rounded-xl border border-gray-100">
                      <div className="text-4xl mb-3">⭐</div>
                      <p className="text-gray-900 font-bold">No reviews yet</p>
                      <p className="text-gray-500 text-sm mt-1">Be the first to review this product!</p>
                    </div>
                  ) : (
                    reviews.data.map(review => (
                      <article key={review.id} className="border-b border-gray-100 pb-6 last:border-0 last:pb-0">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="flex text-amber-400 text-sm">
                            {'★'.repeat(review.rating)}<span className="text-gray-200">{'★'.repeat(5 - review.rating)}</span>
                          </div>
                          <span className="text-gray-400 text-xs font-medium">•</span>
                          <span className="text-gray-500 text-xs font-medium">{new Date(review.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        </div>
                        {review.title && <h3 className="font-bold text-gray-900 mb-1">{review.title}</h3>}
                        <p className="text-gray-600 text-sm whitespace-pre-line leading-relaxed">{review.body}</p>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <p className="text-xs font-bold text-gray-900">{review.author_name}</p>
                          {review.is_verified_purchase && (
                            <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 border border-blue-100">
                              Verified purchase
                            </span>
                          )}
                        </div>
                      </article>
                    ))
                  )}
                  
                  {reviews?.last_page > 1 && (
                    <nav className="flex justify-center pt-4">
                      <ul className="flex items-center gap-1">
                        {reviews.links.map((link, idx) => {
                          const label = link.label
                            .replace(/&laquo;\s*Previous/i, 'Prev')
                            .replace(/Next\s*&raquo;/i, 'Next')
                            .replace(/&laquo;/g, '«')
                            .replace(/&raquo;/g, '»');
                          
                          if (!link.url) return null;

                          return (
                            <li key={idx}>
                              <button 
                                type="button"
                                onClick={(e) => {
                                  e.preventDefault();
                                  router.get(link.url, {}, { preserveScroll: true });
                                }}
                                className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                                  link.active 
                                    ? 'bg-[#f15a24] text-white' 
                                    : 'bg-white border border-gray-200 text-gray-700 hover:border-[#f15a24] hover:text-[#f15a24]'
                                }`}
                              >
                                {label}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </nav>
                  )}
                </div>

                <div className="lg:col-span-5">
                  <div className="bg-gray-50 rounded-xl p-6 border border-gray-100 sticky top-24">
                    <h3 className="font-extrabold text-gray-900 text-lg mb-1">Write a Review</h3>
                    <p className="text-sm text-gray-500 mb-6">Share your thoughts with other customers</p>
                    
                    {!auth?.user ? (
                      <div className="text-center">
                        <Link href={`/login?redirect=/product/${product.url_key || product.slug}#reviews`} className="block w-full bg-[#f15a24] hover:bg-[#d94a1a] text-white font-bold px-5 py-3 rounded-xl transition-colors">
                          Sign in to review
                        </Link>
                      </div>
                    ) : !canReview ? (
                      <div className="bg-blue-50 border border-blue-100 rounded-lg p-4 text-sm text-blue-700 font-medium">
                        You have already submitted a review for this product. Thank you!
                      </div>
                    ) : (
                      <form onSubmit={submitReview} className="space-y-4">
                        <div>
                          <label className="block text-sm font-bold text-gray-900 mb-1.5">Your Name <span className="text-gray-400 font-normal">(Optional)</span></label>
                          <input 
                            type="text" 
                            value={reviewForm.data.author_name}
                            onChange={e => reviewForm.setData('author_name', e.target.value)}
                            placeholder={auth?.user?.name || "Your display name"}
                            className="w-full border-gray-200 rounded-lg text-sm focus:ring-[#f15a24] focus:border-[#f15a24] placeholder-gray-400" 
                          />
                          {reviewForm.errors.author_name && (
                            <p className="text-xs text-red-500 mt-1 font-medium">{reviewForm.errors.author_name}</p>
                          )}
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-gray-900 mb-1.5">Rating</label>
                          <select 
                            value={reviewForm.data.rating}
                            onChange={e => reviewForm.setData('rating', e.target.value)}
                            className="w-full border-gray-200 rounded-lg text-sm focus:ring-[#f15a24] focus:border-[#f15a24] bg-white font-medium"
                          >
                            {[5, 4, 3, 2, 1].map(num => (
                              <option key={num} value={num}>{num === 1 ? '1 Star' : `${num} Stars`}</option>
                            ))}
                          </select>
                          {reviewForm.errors.rating && (
                            <p className="text-xs text-red-500 mt-1 font-medium">{reviewForm.errors.rating}</p>
                          )}
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-gray-900 mb-1.5">Title <span className="text-gray-400 font-normal">(Optional)</span></label>
                          <input 
                            type="text" 
                            value={reviewForm.data.title}
                            onChange={e => reviewForm.setData('title', e.target.value)}
                            placeholder="Sum up your experience"
                            className="w-full border-gray-200 rounded-lg text-sm focus:ring-[#f15a24] focus:border-[#f15a24] placeholder-gray-400" 
                          />
                          {reviewForm.errors.title && (
                            <p className="text-xs text-red-500 mt-1 font-medium">{reviewForm.errors.title}</p>
                          )}
                        </div>
                        <div>
                          <label className="block text-sm font-bold text-gray-900 mb-1.5">Review</label>
                          <textarea 
                            rows="4" 
                            required 
                            value={reviewForm.data.body}
                            onChange={e => reviewForm.setData('body', e.target.value)}
                            placeholder="What did you like or dislike?"
                            className="w-full border-gray-200 rounded-lg text-sm focus:ring-[#f15a24] focus:border-[#f15a24] placeholder-gray-400 resize-none"
                          ></textarea>
                          {reviewForm.errors.body && (
                            <p className="text-xs text-red-500 mt-1 font-medium">{reviewForm.errors.body}</p>
                          )}
                        </div>
                        <button 
                          type="submit" 
                          disabled={reviewForm.processing}
                          className="w-full bg-gray-900 hover:bg-gray-800 text-white font-bold py-3 rounded-xl transition-colors disabled:opacity-70 disabled:cursor-not-allowed cursor-pointer"
                        >
                          {reviewForm.processing ? 'Submitting...' : 'Submit Review'}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Related Products */}
        {related?.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-2xl font-extrabold text-gray-900 tracking-tight">You Might Also Like</h2>
              {product.category?.slug && (
                <Link href={`/category/${product.category.slug}`} className="text-sm font-bold text-[#c83e0b] hover:text-[#a83207] transition-colors">
                  View more <span aria-hidden="true">&rarr;</span>
                </Link>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 lg:gap-5">
              {related.map(rel => (
                <ProductCard key={rel.id} product={rel} />
              ))}
            </div>
          </div>
        )}
      </main>

      {typeof CodOrderModal === 'function' ? (
        <CodOrderModal
          open={showQuickOrder}
          onClose={() => setShowQuickOrder(false)}
          product={product}
          qty={qty}
          variant={getVariantString() || null}
          unitPrice={priceData.price}
          imageUrl={imageUrl}
        />
      ) : showQuickOrder && LazyCodOrderModal ? (
        <React.Suspense fallback={null}>
          <LazyCodOrderModal
            open={showQuickOrder}
            onClose={() => setShowQuickOrder(false)}
            product={product}
            qty={qty}
            variant={getVariantString() || null}
            unitPrice={priceData.price}
            imageUrl={imageUrl}
          />
        </React.Suspense>
      ) : null}

      <ProductZoomLightbox
        open={lightboxOpen}
        images={product.images || []}
        activeImageId={activeImageId}
        activeImage={activeImage}
        productName={product.name}
        onSelectImage={selectImage}
        onClose={() => setLightboxOpen(false)}
      />
    </StorefrontLayout>
  );
}
