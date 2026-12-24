import { useEffect, useState } from 'react';
import { Head, Link, router, usePage } from '@inertiajs/react';
import StorefrontLayout from '@/Layouts/StorefrontLayout';

const DESTINATION_LABELS = {
  home: 'Home Page',
  shop: 'Shop Catalog',
  login: 'Sign In Page',
  reload: 'Current Page Refresh',
  previous: 'Previous Page',
  custom: 'Recommended Page',
};

function ErrorRecoveryBody({
  statusCode = 500,
  scope = 'storefront',
  badgeText = 'Error',
  headline = 'Something went wrong',
  message = 'An error occurred while loading this page.',
  requestedPath = '',
  autoRedirectEnabled = true,
  redirectSeconds = 6,
  actionMode = 'home',
  actionKind = 'visit',
  targetUrl = '/',
  ctaLabel = 'Go to Home Now',
  secondaryUrl = '/shop',
  secondaryLabel = 'Browse Shop',
  homeUrl = '/',
  showSearch = false,
  showSupportCta = false,
  supportContact = {},
  siteName = 'CartVantage',
  isTemplateOne = false,
}) {
  const effectiveSeconds = Math.max(0, Math.min(60, Number(redirectSeconds || 0)));
  const canAutoRedirect = Boolean(autoRedirectEnabled && effectiveSeconds > 0);
  const isAdmin = scope === 'admin';

  const [secondsLeft, setSecondsLeft] = useState(effectiveSeconds);
  const [isPaused, setIsPaused] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    setSecondsLeft(effectiveSeconds);
    setIsPaused(false);
    setRedirecting(false);
  }, [statusCode, requestedPath, effectiveSeconds, canAutoRedirect, targetUrl, actionKind]);

  const executeTarget = () => {
    setRedirecting(true);
    if (actionKind === 'reload') {
      if (typeof window !== 'undefined' && window.location) {
        window.location.reload();
      }
      return;
    }
    router.visit(targetUrl || homeUrl || '/');
  };

  useEffect(() => {
    if (!canAutoRedirect || isPaused || redirecting) {
      return undefined;
    }

    if (secondsLeft <= 0) {
      executeTarget();
      return undefined;
    }

    const timer = window.setTimeout(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [canAutoRedirect, isPaused, redirecting, secondsLeft, targetUrl, actionKind]);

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
    router.get('/shop', trimmed ? { q: trimmed } : {});
  };

  const accentPrimary = isAdmin
    ? 'bg-orange-500 hover:bg-orange-600 text-white'
    : (isTemplateOne ? 'bg-[#717fe0] hover:bg-[#5e6cd0] text-white' : 'bg-[#f15a24] hover:bg-[#d94d1a] text-white');
  const badgeClass = isAdmin
    ? 'bg-orange-50 text-orange-700 border-orange-200'
    : (isTemplateOne ? 'bg-[#717fe0]/10 text-[#4f5bd5] border-[#717fe0]/25' : 'bg-[#f15a24]/10 text-[#c2410c] border-[#f15a24]/25');
  const progressClass = isAdmin ? 'bg-orange-500' : (isTemplateOne ? 'bg-[#717fe0]' : 'bg-[#f15a24]');
  const progressPercent = effectiveSeconds > 0
    ? Math.max(0, Math.min(100, Math.round(((effectiveSeconds - secondsLeft) / effectiveSeconds) * 100)))
    : 100;

  const destinationTitle = targetUrl === '/admin/login'
    ? 'Admin Login'
    : (isAdmin && actionMode === 'home'
      ? 'Admin Dashboard'
      : (DESTINATION_LABELS[actionMode] || 'Safe Page'));

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-12 overflow-x-hidden">
      <section
        aria-labelledby="http-error-heading"
        className="bg-white rounded-2xl sm:rounded-3xl border border-gray-200/80 shadow-sm p-5 sm:p-8 lg:p-10 space-y-5"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${badgeClass}`}>
            {badgeText || `${statusCode} Error`}
          </span>
          {isAdmin && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
              {siteName} Admin Portal
            </span>
          )}
          {requestedPath && (
            <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-gray-100 text-gray-600 break-all">
              {requestedPath}
            </span>
          )}
        </div>

        <h1 id="http-error-heading" className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-gray-900 tracking-tight">
          {headline}
        </h1>

        <p className="text-sm sm:text-base text-gray-600 leading-relaxed max-w-2xl">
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
                  ? `${actionKind === 'reload' ? 'Refreshing page' : `Redirecting to ${destinationTitle}`} now...`
                  : isPaused
                    ? `Auto-${actionKind === 'reload' ? 'refresh' : 'redirect'} paused (${secondsLeft}s remaining)`
                    : `${actionKind === 'reload' ? 'Refreshing page' : `Smart redirect to ${destinationTitle}`} in ${secondsLeft} second${secondsLeft === 1 ? '' : 's'}...`}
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

        {showSearch && !isAdmin && (
          <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <label htmlFor="http-error-search" className="sr-only">Search store products</label>
            <input
              id="http-error-search"
              type="search"
              value={searchQuery}
              onFocus={pauseCountdown}
              onChange={(e) => {
                pauseCountdown();
                setSearchQuery(e.target.value);
              }}
              placeholder="Search products, brands, or categories..."
              className="w-full flex-1 rounded-xl border border-gray-300 bg-white px-4 py-3 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900/15"
            />
            <button
              type="submit"
              className="px-5 py-3 min-h-[44px] rounded-xl text-sm font-bold bg-gray-900 hover:bg-gray-800 text-white transition-colors shrink-0"
            >
              Search Products
            </button>
          </form>
        )}

        <div className="pt-1 flex flex-wrap items-center gap-2.5 sm:gap-3">
          {actionKind === 'reload' ? (
            <button
              type="button"
              onClick={executeTarget}
              className={`inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-bold shadow-sm transition-colors ${accentPrimary}`}
            >
              {ctaLabel || 'Refresh Page Now'}
            </button>
          ) : (
            <Link
              href={targetUrl || homeUrl || '/'}
              className={`inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-bold shadow-sm transition-colors ${accentPrimary}`}
            >
              {ctaLabel || 'Go to Home Now'}
            </Link>
          )}

          {secondaryUrl && secondaryUrl !== targetUrl && (
            <Link
              href={secondaryUrl}
              onClick={pauseCountdown}
              className="inline-flex items-center justify-center px-5 py-2.5 min-h-[44px] rounded-xl text-sm font-bold border border-gray-300 bg-white text-gray-800 hover:bg-gray-50 transition-colors"
            >
              {secondaryLabel || (isAdmin ? 'Admin Dashboard' : 'Browse Shop')}
            </Link>
          )}

          {showSupportCta && !isAdmin && (
            <Link
              href={supportContact?.url || '/contact'}
              onClick={pauseCountdown}
              className="inline-flex items-center justify-center px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold border border-gray-200 bg-gray-50 text-gray-700 hover:bg-gray-100 transition-colors"
            >
              {supportContact?.phone ? `Support (${supportContact.phone})` : 'Contact Support'}
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}

export default function HttpError(props) {
  const pageProps = usePage().props || {};
  const app = pageProps.app;
  const isAdmin = props.scope === 'admin';
  const siteName = props.siteName || app?.name || 'CartVantage';
  const isTemplateOne = app?.settings?.storefront_template === 'template-1';
  const pageTitle = props.seo?.title || `${props.statusCode || 'Error'} | ${siteName}`;

  if (isAdmin || !app) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <Head title={pageTitle} />
        <header className="bg-white border-b border-gray-200 px-4 sm:px-6 py-4">
          <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
            <Link href={props.homeUrl || (isAdmin ? '/admin' : '/')} className="text-base sm:text-lg font-extrabold text-gray-900">
              {siteName}{isAdmin ? ' Admin' : ''}
            </Link>
            {isAdmin && (
              <Link href="/admin/login" className="text-xs font-semibold text-gray-600 hover:text-gray-900">
                Admin Login →
              </Link>
            )}
          </div>
        </header>
        <main className="flex-1">
          <ErrorRecoveryBody {...props} siteName={siteName} isTemplateOne={isTemplateOne} />
        </main>
      </div>
    );
  }

  return (
    <StorefrontLayout title={pageTitle} app={app}>
      <Head title={pageTitle} />
      <ErrorRecoveryBody {...props} siteName={siteName} isTemplateOne={isTemplateOne} />
    </StorefrontLayout>
  );
}
