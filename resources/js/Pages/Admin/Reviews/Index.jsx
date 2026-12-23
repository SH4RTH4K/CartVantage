import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router, usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { CrmFlashBanner, CrmPagination, crmInput } from '@/Components/Admin/CustomerCrm';

const REVIEW_TABS = [
  ['pending', 'Pending Review'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['all', 'All Reviews'],
];

const REVIEW_DATE_OPTIONS = [
  ['', 'All dates'],
  ['today', 'Today'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['older_30d', 'Older than 30 days'],
];

const REVIEW_STATUS_TONES = {
  approved: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-red-50 text-red-700',
  pending: 'bg-amber-50 text-amber-800',
};

function ReviewSummaryStrip({ reviewSummary, filters, disabled, onSelect }) {
  if (!reviewSummary) return null;
  const cards = [
    { key: 'avg', label: 'Average Rating', value: `${Number(reviewSummary.avg_rating || 0).toFixed(1)} / 5`, active: false, onClick: null },
    { key: 'verified', label: 'Verified Purchases', value: Number(reviewSummary.verified_count || 0).toLocaleString(), active: filters.purchase === 'verified', onClick: () => onSelect({ purchase: filters.purchase === 'verified' ? '' : 'verified' }) },
    { key: 'low', label: 'Low Ratings (1–2★)', value: Number(reviewSummary.low_rating_count || 0).toLocaleString(), active: filters.rating === 'low', onClick: () => onSelect({ rating: filters.rating === 'low' ? '' : 'low' }) },
    { key: 'recent', label: 'Last 7 Days', value: Number(reviewSummary.recent_7d || 0).toLocaleString(), active: filters.date_filter === '7d', onClick: () => onSelect({ date_filter: filters.date_filter === '7d' ? '' : '7d' }) },
  ];

  return (
    <section aria-label="Review moderation summary" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {cards.map(card => (
        <button
          key={card.key}
          type="button"
          disabled={disabled || !card.onClick}
          onClick={card.onClick || undefined}
          className={`text-left rounded-2xl border p-3.5 bg-white shadow-sm ${card.onClick ? 'hover:border-gray-200 disabled:opacity-60' : 'cursor-default'} ${card.active ? 'border-orange-300 ring-1 ring-orange-100' : 'border-gray-100'}`}
        >
          <p className="text-[11px] font-semibold text-gray-500">{card.label}</p>
          <p className="text-xl font-bold text-slate-900 mt-1">{card.value}</p>
        </button>
      ))}
    </section>
  );
}

export default function ReviewsIndex({
  reviews,
  filters = {},
  counts = {},
  reviewSummary = null,
  productFilter = null,
  canExecute: canExecuteProp,
  canDelete: canDeleteProp,
  canViewProducts: canViewProductsProp,
  canViewCustomers: canViewCustomersProp,
}) {
  const { auth = {}, flash = {} } = usePage().props || {};
  const user = auth?.user;
  const isAdmin = Boolean(user?.is_super_admin || user?.role === 'admin');
  const hasPerm = perm => Boolean(isAdmin || (user?.permissions || []).includes(perm));
  const canExecute = canExecuteProp ?? (user ? hasPerm('reviews.execute') : true);
  const canDelete = canDeleteProp ?? (user ? hasPerm('reviews.delete') : true);
  const canViewProducts = canViewProductsProp ?? (user ? hasPerm('products.view') : false);
  const canViewCustomers = canViewCustomersProp ?? (user ? hasPerm('customers.view') : false);
  const canBulk = canExecute || canDelete;

  const [draft, setDraft] = useState({ q: '', rating: '', purchase: '', date_filter: '', ...filters });
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');
  const [loading, setLoading] = useState(false);

  const resultIds = (reviews.data || []).map(review => review.id).join(',');

  useEffect(() => {
    setDraft({ q: '', rating: '', purchase: '', date_filter: '', ...filters });
  }, [filters.q, filters.rating, filters.purchase, filters.date_filter, filters.product_id, filters.status, filters.sort, filters.per_page]);

  useEffect(() => {
    setSelected([]);
    setBulkAction('');
  }, [filters.q, filters.rating, filters.purchase, filters.date_filter, filters.product_id, filters.status, filters.sort, filters.per_page, reviews.current_page, resultIds]);

  const navigate = (url, data = {}) => {
    setSelected([]);
    setBulkAction('');
    const cleaned = Object.fromEntries(
      Object.entries(data).filter(([key, value]) => {
        if (value === '' || value === null || value === undefined) return false;
        if (key === 'sort' && value === 'newest') return false;
        if (key === 'per_page' && String(value) === '20') return false;
        return true;
      })
    );
    router.get(url, cleaned, { preserveState: true, preserveScroll: true, onStart: () => setLoading(true), onFinish: () => setLoading(false) });
  };

  const visit = overrides => navigate('/admin/reviews', { ...filters, ...draft, ...overrides });

  const mutateReview = (method, url) => {
    if (loading) return;
    const options = { preserveScroll: true, onStart: () => setLoading(true), onFinish: () => setLoading(false) };
    if (method === 'delete') {
      router.delete(url, options);
      return;
    }
    router.post(url, {}, options);
  };

  const bulk = () => {
    if (!bulkAction || !selected.length || loading) return;
    if (bulkAction === 'delete' && !canDelete) return;
    if (['approve', 'reject'].includes(bulkAction) && !canExecute) return;

    const action = () => router.post(
      '/admin/reviews/bulk',
      { ids: selected, bulk_action: bulkAction },
      {
        preserveScroll: true,
        onStart: () => setLoading(true),
        onFinish: () => setLoading(false),
        onSuccess: () => { setSelected([]); setBulkAction(''); },
      },
    );
    bulkAction === 'delete'
      ? window.showConfirm(`Delete ${selected.length} selected reviews? Their ratings will be removed from the products.`, action)
      : action();
  };

  const hasActiveFilters = Boolean(filters.q || filters.rating || filters.purchase || filters.date_filter || filters.product_id);
  const dateLabel = REVIEW_DATE_OPTIONS.find(([key]) => key === filters.date_filter)?.[1] || filters.date_filter;
  const activeTabLabel = REVIEW_TABS.find(([key]) => key === (filters.status || 'pending'))?.[1] || 'Pending Review';
  const formatRatingLabel = rating => (Number(rating) === 1 ? '1 star' : `${rating} stars`);

  return (
    <>
      <Head title="Customer reviews" />
      <AdminLayout title="Customer reviews">
        <div className="space-y-5 max-w-[1600px]">
          <CrmFlashBanner flash={flash} />

          <header>
            <p className="text-[10px] uppercase tracking-widest text-orange-600 font-semibold mb-1">Customer feedback</p>
            <h2 className="text-2xl font-bold text-slate-900">Review moderation</h2>
            <p className="text-sm text-gray-500 mt-1">Read customer feedback and choose which reviews appear on the storefront.</p>
          </header>

          <nav aria-label="Review segments" className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
            {REVIEW_TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                disabled={loading}
                onClick={() => visit({ status: key })}
                aria-current={filters.status === key ? 'page' : undefined}
                className={`rounded-xl border px-4 py-2.5 text-sm font-semibold disabled:opacity-50 text-left sm:text-center ${filters.status === key ? 'border-orange-500 bg-orange-500 text-white' : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'}`}
              >
                {label}
                <span className="ml-2 text-xs opacity-70">{Number(counts[key] || 0).toLocaleString()}</span>
              </button>
            ))}
          </nav>

          <ReviewSummaryStrip reviewSummary={reviewSummary} filters={filters} disabled={loading} onSelect={visit} />

          <section className="rounded-2xl border border-gray-100 bg-white shadow-sm overflow-hidden" aria-busy={loading}>
            <div className="p-4 sm:p-5 border-b border-gray-100">
              <form onSubmit={event => { event.preventDefault(); visit(); }} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-3">
                <input
                  id="reviews-filter-q"
                  name="q"
                  type="search"
                  maxLength={200}
                  aria-label="Search reviews"
                  value={draft.q}
                  onChange={event => setDraft(current => ({ ...current, q: event.target.value }))}
                  className={`${crmInput} sm:col-span-2 xl:col-span-4`}
                  placeholder="Search reviewer, product, SKU, or text…"
                />
                <select
                  id="reviews-filter-rating"
                  name="rating"
                  aria-label="Review rating"
                  value={draft.rating}
                  onChange={event => setDraft(current => ({ ...current, rating: event.target.value }))}
                  className={`${crmInput} xl:col-span-2`}
                >
                  <option value="">All ratings</option>
                  <option value="low">Low ratings (1–2 stars)</option>
                  {[5, 4, 3, 2, 1].map(rating => (
                    <option key={rating} value={String(rating)}>{formatRatingLabel(rating)}</option>
                  ))}
                </select>
                <select
                  id="reviews-filter-purchase"
                  name="purchase"
                  aria-label="Purchase verification"
                  value={draft.purchase}
                  onChange={event => setDraft(current => ({ ...current, purchase: event.target.value }))}
                  className={`${crmInput} xl:col-span-2`}
                >
                  <option value="">All purchases</option>
                  <option value="verified">Verified purchase</option>
                  <option value="unverified">Unverified purchase</option>
                </select>
                <select
                  id="reviews-filter-date"
                  name="date_filter"
                  aria-label="Review date"
                  value={draft.date_filter || ''}
                  onChange={event => setDraft(current => ({ ...current, date_filter: event.target.value }))}
                  className={`${crmInput} xl:col-span-2`}
                >
                  {REVIEW_DATE_OPTIONS.map(([key, label]) => (
                    <option key={key || 'all'} value={key}>{label}</option>
                  ))}
                </select>
                <button disabled={loading} className="sm:col-span-2 xl:col-span-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                  Apply filters
                </button>
              </form>

              {hasActiveFilters && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {filters.q && (
                    <button type="button" onClick={() => visit({ q: '' })} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200">
                      Search: {filters.q} ×
                    </button>
                  )}
                  {filters.rating && (
                    <button type="button" onClick={() => visit({ rating: '' })} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs text-amber-800 hover:bg-amber-100">
                      Rating: {filters.rating === 'low' ? '1–2 stars' : formatRatingLabel(filters.rating)} ×
                    </button>
                  )}
                  {filters.purchase && (
                    <button type="button" onClick={() => visit({ purchase: '' })} className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-1 text-xs text-blue-800 hover:bg-blue-100">
                      Purchase: {filters.purchase} ×
                    </button>
                  )}
                  {filters.date_filter && (
                    <button type="button" onClick={() => visit({ date_filter: '' })} className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700 hover:bg-slate-200">
                      Date: {dateLabel} ×
                    </button>
                  )}
                  {filters.product_id && (
                    <button type="button" onClick={() => visit({ product_id: '' })} className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs text-orange-800 hover:bg-orange-100">
                      Product: {productFilter?.name || `#${filters.product_id}`} ×
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
                <p className="text-xs text-gray-400">{reviews.total || 0} reviews in {activeTabLabel}. Tab &amp; summary metrics reflect applied filters.</p>
                <div className="flex items-center gap-3">
                  {hasActiveFilters && (
                    <button type="button" onClick={() => visit({ q: '', rating: '', purchase: '', date_filter: '', product_id: '' })} className="text-xs text-orange-600 font-semibold">
                      Reset filters
                    </button>
                  )}
                  <select
                    id="reviews-sort"
                    name="sort"
                    aria-label="Sort reviews"
                    value={filters.sort || 'newest'}
                    onChange={event => visit({ sort: event.target.value })}
                    className="rounded-lg border border-gray-200 px-2 py-2 text-xs"
                  >
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="lowest">Lowest rating first</option>
                    <option value="highest">Highest rating first</option>
                  </select>
                  <label htmlFor="reviews-per-page" className="text-xs text-gray-500">
                    Rows{' '}
                    <select
                      id="reviews-per-page"
                      name="per_page"
                      aria-label="Reviews per page"
                      value={filters.per_page || 20}
                      onChange={event => visit({ per_page: event.target.value })}
                      className="ml-1 rounded-lg border border-gray-200 px-2 py-2"
                    >
                      <option>20</option>
                      <option>50</option>
                      <option>100</option>
                    </select>
                  </label>
                </div>
              </div>
            </div>

            {canBulk && selected.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 bg-orange-50 px-4 py-3 border-b border-orange-100">
                <span className="text-xs font-semibold text-orange-800">{selected.length} selected on this page</span>
                <select
                  id="reviews-bulk-action"
                  name="bulk_action"
                  aria-label="Review bulk action"
                  value={bulkAction}
                  onChange={event => setBulkAction(event.target.value)}
                  className="rounded-lg border border-orange-200 px-2 py-2 text-xs bg-white"
                >
                  <option value="">Choose action…</option>
                  {canExecute && <option value="approve">Approve</option>}
                  {canExecute && <option value="reject">Reject</option>}
                  {canDelete && <option value="delete">Delete</option>}
                </select>
                <button
                  type="button"
                  onClick={bulk}
                  disabled={!bulkAction || loading}
                  className="rounded-lg bg-orange-500 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Apply to selected
                </button>
                <button
                  type="button"
                  onClick={() => { setSelected([]); setBulkAction(''); }}
                  className="text-xs text-gray-500 ml-auto"
                >
                  Clear selection
                </button>
              </div>
            )}

            {canBulk && reviews.data.length > 0 && (
              <div className="px-4 py-3 border-b border-gray-100">
                <label htmlFor="reviews-select-all" className="flex items-center gap-2 text-xs text-gray-500">
                  <input
                    id="reviews-select-all"
                    name="select_all"
                    type="checkbox"
                    aria-label="Select reviews on this page"
                    disabled={loading}
                    checked={reviews.data.length > 0 && selected.length === reviews.data.length}
                    onChange={event => setSelected(event.target.checked ? reviews.data.map(review => review.id) : [])}
                  />
                  Select reviews on this page
                </label>
              </div>
            )}

            <div className="divide-y divide-gray-100">
              {!reviews.data.length ? (
                <p className="py-14 text-center text-gray-400 text-sm">No reviews match this view.</p>
              ) : reviews.data.map(review => {
                const bodyText = String(review.body || '');
                const hasLongBody = bodyText.length > 180 || bodyText.split('\n').length > 3;

                return (
                <article key={review.id} className={`p-4 sm:p-5 ${selected.includes(review.id) ? 'bg-orange-50/30' : ''}`}>
                  <div className="flex items-start gap-3">
                    {canBulk && (
                      <input
                        id={`review-select-${review.id}`}
                        name="ids[]"
                        type="checkbox"
                        aria-label={`Select review ${review.id}`}
                        disabled={loading}
                        checked={selected.includes(review.id)}
                        onChange={() => setSelected(current => current.includes(review.id) ? current.filter(id => id !== review.id) : [...current, review.id])}
                        className="mt-1 shrink-0"
                      />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {review.product?.image_url && (
                            <img
                              src={review.product.image_url}
                              alt={review.product.name}
                              className="h-12 w-12 rounded-xl object-cover border border-gray-100 shrink-0 bg-slate-50"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-800 text-sm break-words">
                              {review.product && canViewProducts && review.product.id ? (
                                <a href={`/admin/products/${review.product.id}/edit`} className="hover:text-orange-600">
                                  {review.product.name}
                                </a>
                              ) : (review.product?.name || 'Unavailable product')}
                              {review.product?.sku && (
                                <span className="ml-2 text-[11px] font-normal text-gray-400">({review.product.sku})</span>
                              )}
                            </p>
                            {(review.product?.id && (String(filters.product_id || '') !== String(review.product.id) || review.product.url_key)) && (
                              <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-medium">
                                {String(filters.product_id || '') !== String(review.product.id) && (
                                  <button
                                    type="button"
                                    disabled={loading}
                                    onClick={() => visit({ product_id: String(review.product.id) })}
                                    className="text-orange-600 hover:underline disabled:opacity-50"
                                  >
                                    Filter this product
                                  </button>
                                )}
                                {review.product.url_key && (
                                  <a
                                    href={`/product/${review.product.url_key}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-slate-500 hover:text-orange-600"
                                  >
                                    View on store ↗
                                  </a>
                                )}
                              </div>
                            )}
                            <p className="text-xs text-gray-500 mt-1">
                              {canViewCustomers && review.user_id ? (
                                <a href={`/admin/customers/profiles/account-${review.user_id}`} className="font-medium text-slate-700 hover:text-orange-600">
                                  {review.author_name}
                                </a>
                              ) : review.author_name}
                              {review.author_email && <span className="text-gray-400"> · {review.author_email}</span>}
                            </p>
                            <p className="text-[10px] text-gray-400 mt-1">
                              Submitted {review.created_at_formatted} (Dhaka)
                              {review.status === 'approved' && review.approved_at_formatted && ` · Approved ${review.approved_at_formatted}`}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 self-start">
                          <span aria-label={`${review.rating} out of 5 stars`} className="text-orange-400 text-sm tracking-wide">
                            {'★'.repeat(Math.max(0, Math.min(5, review.rating || 0)))}{'☆'.repeat(5 - Math.max(0, Math.min(5, review.rating || 0)))}
                          </span>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${review.is_verified_purchase ? 'bg-blue-50 text-blue-700' : 'bg-gray-100 text-gray-500'}`}>
                            {review.is_verified_purchase ? 'Verified purchase' : 'Unverified purchase'}
                          </span>
                          <span className={`rounded-full px-2 py-1 text-[10px] font-semibold capitalize ${REVIEW_STATUS_TONES[review.status] || 'bg-amber-50 text-amber-800'}`}>
                            {review.status}
                          </span>
                        </div>
                      </div>

                      {review.title && <h3 className="text-sm font-semibold text-gray-800 mt-4">{review.title}</h3>}
                      <p className={`text-sm text-gray-600 mt-2 whitespace-pre-wrap break-words ${hasLongBody ? 'line-clamp-3' : ''}`}>{bodyText}</p>
                      {hasLongBody && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs font-semibold text-orange-600">Read full review</summary>
                          <p className="text-sm text-gray-600 mt-3 whitespace-pre-wrap break-words">{bodyText}</p>
                        </details>
                      )}

                      {(canExecute || canDelete) && (
                        <div className="flex flex-wrap gap-2 mt-4">
                          {canExecute && review.status !== 'approved' && (
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => mutateReview('post', `/admin/reviews/${review.id}/approve`)}
                              className="rounded-lg bg-emerald-50 hover:bg-emerald-100 px-3 py-2 text-xs font-semibold text-emerald-700 disabled:opacity-50"
                            >
                              Approve
                            </button>
                          )}
                          {canExecute && review.status !== 'rejected' && (
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => mutateReview('post', `/admin/reviews/${review.id}/reject`)}
                              className="rounded-lg bg-amber-50 hover:bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-800 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              disabled={loading}
                              onClick={() => window.showConfirm('Delete this review and remove its rating from the product?', () => mutateReview('delete', `/admin/reviews/${review.id}`))}
                              className="rounded-lg bg-gray-50 hover:bg-red-50 hover:text-red-600 px-3 py-2 text-xs font-semibold text-gray-500 disabled:opacity-50"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </article>
                );
              })}
            </div>

            <CrmPagination pagination={reviews} label="Review pagination" onVisit={url => navigate(url)} />
          </section>
        </div>
      </AdminLayout>
    </>
  );
}
