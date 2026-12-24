import { useEffect, useState } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import StorefrontLayout from '@/Layouts/StorefrontLayout';
import ProductCard from '@/Components/Storefront/ProductCard';

const CONTEXT_BADGES = {
  product: '404 • Product Unavailable',
  category: '404 • Category Not Found',
  blog: '404 • Article Not Found',
  page: '404 • Link Not Found',
};

export default function NotFound({
  contextType = 'page',
  requestedPath = '',
  suggestedQuery = '',
  headline = 'Oops! That link could not be found',
  message = 'The link you followed appears to be broken or removed. Explore the items below or continue to the home page.',
  suggestedProducts = [],
  suggestedCategories = [],
  autoRedirectEnabled = true,
  redirectSeconds = 6,
  redirectUrl = '',
  redirectMode = 'home',
  ctaLabel = 'Go to Home Now',
  showSearch = true,
  showSupportCta = false,
  homeUrl = '/',
  shopUrl = '/shop',
  seo = null,
}) {
  const { app } = usePage().props;
  const isTemplateOne = app?.settings?.storefront_template === 'template-1';
  const configuredEnabled = app?.settings?.not_found_auto_redirect_enabled;
  const configuredSeconds = app?.settings?.not_found_redirect_seconds;
  const targetDestination = redirectUrl || homeUrl || '/';

  const effectiveSeconds = Math.max(
    0,
    Math.min(
      30,
      Number.isFinite(Number(configuredSeconds)) ? Number(configuredSeconds) : Number(redirectSeconds || 0),
    ),
  );
  const canAutoRedirect = Boolean(
    (configuredEnabled === undefined ? autoRedirectEnabled : Boolean(configuredEnabled)) && effectiveSeconds > 0,
  );

  const [searchQuery, setSearchQuery] = useState(suggestedQuery || '');
  const [secondsLeft, setSecondsLeft] = useState(effectiveSeconds);
  const [isPaused, setIsPaused] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  useEffect(() => {
    setSearchQuery(suggestedQuery || '');
    setSecondsLeft(effectiveSeconds);
    setIsPaused(false);
    setRedirecting(false);
  }, [requestedPath, suggestedQuery, effectiveSeconds, canAutoRedirect]);

  useEffect(() => {
    if (!canAutoRedirect || isPaused || redirecting) {
      return undefined;
    }

    if (secondsLeft <= 0) {
      setRedirecting(true);
      router.visit(targetDestination);
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [canAutoRedirect, isPaused, redirecting, secondsLeft, targetDestination]);

  const pauseCountdown = () => {
    if (canAutoRedirect && !isPaused) {
      setIsPaused(true);
    }
  };

  const togglePause = () => {
    if (!canAutoRedirect) return;
    if (isPaused && secondsLeft <= 0) {
      setSecondsLeft(1);
    }
    setIsPaused((prev) => !prev);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    pauseCountdown();
    const trimmed = String(searchQuery || '').trim();
    router.get(shopUrl || '/shop', trimmed ? { q: trimmed } : {});
  };

  const primaryAccentClass = isTemplateOne
    ? 'bg-[#717fe0] hover:bg-[#5e6cd0] text-white'
    : 'bg-[#f15a24] hover:bg-[#d94d1a] text-white';
  const badgeClass = isTemplateOne
    ? 'bg-[#717fe0]/10 text-[#4f5bd5] border-[#717fe0]/25'
    : 'bg-[#f15a24]/10 text-[#c2410c] border-[#f15a24]/25';
  const progressClass = isTemplateOne ? 'bg-[#717fe0]' : 'bg-[#f15a24]';
  const progressPercent = effectiveSeconds > 0
    ? Math.max(0, Math.min(100, Math.round(((effectiveSeconds - secondsLeft) / effectiveSeconds) * 100)))
    : 100;

  return (
    <StorefrontLayout title={seo?.title || headline} app={app}>
      <Head title={seo?.title || headline} />

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-8 overflow-x-hidden">
        <section
          aria-labelledby="not-found-heading"
          className="bg-white rounded-2xl sm:rounded-3xl border border-gray-200/80 shadow-sm p-5 sm:p-8 lg:p-10"
        >
          <div className="max-w-3xl space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${badgeClass}`}>
                {CONTEXT_BADGES[contextType] || CONTEXT_BADGES.page}
              </span>
              {requestedPath && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-600 break-all">
                  {requestedPath}
                </span>
              )}
            </div>

            <h1 id="not-found-heading" className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-gray-900 tracking-tight">
              {headline}
            </h1>

            <p className="text-sm sm:text-base text-gray-600 leading-relaxed">
              {message}
            </p>

            {canAutoRedirect && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-2xl border border-gray-200 bg-gray-50/90 p-3.5 sm:p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs sm:text-sm font-semibold text-gray-800">
                    {redirecting
                      ? 'Redirecting to Home Page now...'
                      : isPaused
                        ? `Auto-redirect to Home Page paused (${secondsLeft}s remaining)`
                        : `Smart redirect to Home Page in ${secondsLeft} second${secondsLeft === 1 ? '' : 's'}...`}
                  </p>
                  {!redirecting && (
                    <button
                      type="button"
                      onClick={togglePause}
                      className="px-3.5 py-2 min-h-[44px] rounded-lg text-xs font-bold border border-gray-300 bg-white text-gray-700 hover:bg-gray-100 transition-colors shrink-0"
                    >
                      {isPaused ? 'Resume Redirect' : 'Pause Redirect'}
                    </button>
                  )}
                </div>
                <div className="w-full h-1.5 rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-500 ${progressClass}`}
                    style={{ width: `${redirecting ? 100 : progressPercent}%` }}
                  />
                </div>
              </div>
            )}

            {showSearch && (
              <form onSubmit={handleSearchSubmit} className="pt-1 flex flex-col sm:flex-row gap-2.5">
                <label htmlFor="not-found-search" className="sr-only">Search available products</label>
                <input
                  id="not-found-search"
                  type="search"
                  value={searchQuery}
                  onFocus={pauseCountdown}
                  onChange={(e) => {
                    pauseCountdown();
                    setSearchQuery(e.target.value);
                  }}
                  placeholder="Search products, brands, or categories..."
                  className="w-full flex-1 rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/15 focus:border-gray-500"
                />
                <button
                  type="submit"
                  className="px-5 py-3 rounded-xl text-sm font-bold bg-gray-900 hover:bg-gray-800 text-white transition-colors shrink-0"
                >
                  Search Products
                </button>
              </form>
            )}

            <div className="pt-1 flex flex-wrap items-center gap-2.5 sm:gap-3">
              <Link
                href={targetDestination}
                className={`inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-bold shadow-sm transition-colors ${primaryAccentClass}`}
              >
                {ctaLabel || 'Go to Home Now'}
              </Link>
              <Link
                href={shopUrl || '/shop'}
                onClick={pauseCountdown}
                className="inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-bold border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 transition-colors"
              >
                Browse Shop
              </Link>
              {showSupportCta && (
                <Link
                  href="/contact"
                  onClick={pauseCountdown}
                  className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 transition-colors"
                >
                  Contact Support
                </Link>
              )}
              {suggestedQuery && (
                <Link
                  href={`${shopUrl || '/shop'}?q=${encodeURIComponent(suggestedQuery)}`}
                  onClick={pauseCountdown}
                  className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold bg-gray-100 text-gray-700 hover:bg-gray-200 transition-colors"
                >
                  Search &ldquo;{suggestedQuery}&rdquo;
                </Link>
              )}
            </div>
          </div>
        </section>

        {Array.isArray(suggestedCategories) && suggestedCategories.length > 0 && (
          <section aria-label="Active categories" className="space-y-3" onClick={pauseCountdown}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base sm:text-lg font-extrabold text-gray-900">
                Explore Active Categories
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestedCategories.map((category) => (
                <Link
                  key={category.id}
                  href={`/category/${category.slug}`}
                  className="px-4 py-2 rounded-full text-xs sm:text-sm font-semibold bg-white border border-gray-200 text-gray-700 hover:border-gray-400 hover:text-gray-900 transition-colors shadow-xs"
                >
                  {category.name}
                </Link>
              ))}
            </div>
          </section>
        )}

        {Array.isArray(suggestedProducts) && suggestedProducts.length > 0 && (
          <section aria-label="Similar available products" className="space-y-4" onClick={pauseCountdown}>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <h2 className="text-lg sm:text-xl font-extrabold text-gray-900">
                  {suggestedQuery ? 'Similar Available Products' : 'Popular Products You May Like'}
                </h2>
                <p className="text-xs sm:text-sm text-gray-500">
                  In-stock &amp; ready-to-order alternatives curated for you
                </p>
              </div>
              <Link
                href={suggestedQuery ? `${shopUrl || '/shop'}?q=${encodeURIComponent(suggestedQuery)}` : (shopUrl || '/shop')}
                className="text-xs sm:text-sm font-bold text-[#f15a24] hover:underline"
              >
                View all &rarr;
              </Link>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5">
              {suggestedProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          </section>
        )}
      </div>
    </StorefrontLayout>
  );
}
