import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

function confirmAction(message, callback) {
  if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
    window.showConfirm(message, callback);
    return;
  }
  callback();
}

const STATUS_BADGE = {
  new:      { label: 'New',      tone: 'bg-blue-100 text-blue-700' },
  read:     { label: 'Read',     tone: 'bg-green-100 text-green-700' },
  archived: { label: 'Archived', tone: 'bg-gray-100 text-gray-600' },
};

function formatDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function MessagesIndex({
  messages,
  status = 'new',
  q = '',
  filters = {},
  counts = {},
  errors = {},
  canEdit = false,
  canDelete = false,
  canManageFields = false,
  canViewOrders = false,
  canViewCustomers = false,
}) {
  const activeStatus = filters.status ?? status ?? 'new';
  const initialQ = filters.q ?? q ?? '';
  const initialAttachment = filters.attachment ?? 'all';
  const initialPeriod = filters.period ?? 'all';
  const initialSort = filters.sort ?? 'newest';
  const initialPerPage = String(filters.per_page ?? 20);

  const [search, setSearch] = useState(initialQ);
  const [attachment, setAttachment] = useState(initialAttachment);
  const [period, setPeriod] = useState(initialPeriod);
  const [sort, setSort] = useState(initialSort);
  const [perPage, setPerPage] = useState(initialPerPage);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');

  useEffect(() => {
    setSearch(initialQ);
    setAttachment(initialAttachment);
    setPeriod(initialPeriod);
    setSort(initialSort);
    setPerPage(initialPerPage);
    setSelected([]);
    setBulkAction('');
  }, [initialQ, activeStatus, initialAttachment, initialPeriod, initialSort, initialPerPage]);

  const rows = messages?.data || [];
  const hasSelectionPerm = canEdit || canDelete;

  const tabs = [
    { key: 'new',      label: 'New' },
    { key: 'read',     label: 'Read' },
    { key: 'archived', label: 'Archived' },
    { key: 'all',      label: 'All' },
  ];

  const visitWithParams = (overrides = {}) => {
    const next = {
      status:     overrides.status ?? activeStatus,
      q:          overrides.q !== undefined ? overrides.q : search,
      attachment: overrides.attachment ?? attachment,
      period:     overrides.period ?? period,
      sort:       overrides.sort ?? sort,
      per_page:   overrides.per_page ?? perPage,
    };

    const query = {};
    if (next.status) query.status = next.status;
    if (next.q && next.q.trim() !== '') query.q = next.q.trim();
    if (next.attachment && next.attachment !== 'all') query.attachment = next.attachment;
    if (next.period && next.period !== 'all') query.period = next.period;
    if (next.sort && next.sort !== 'newest') query.sort = next.sort;
    if (next.per_page && String(next.per_page) !== '20') query.per_page = next.per_page;

    router.get('/admin/messages', query, { preserveState: true, preserveScroll: true });
  };

  const resetFilters = () => {
    setSearch('');
    setAttachment('all');
    setPeriod('all');
    setSort('newest');
    setPerPage('20');
    router.get('/admin/messages', { status: activeStatus }, { preserveState: true });
  };

  const toggleSelect = (id) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleAll = (e) => setSelected(e.target.checked ? rows.map(m => m.id) : []);

  const handleBulk = () => {
    if (!hasSelectionPerm || !bulkAction || selected.length === 0) return;
    if (bulkAction === 'delete' && !canDelete) return;
    if (bulkAction !== 'delete' && !canEdit) return;

    const submitBulk = () => router.post('/admin/messages/bulk', {
      ids: selected,
      bulk_action: bulkAction,
    }, {
      preserveScroll: true,
      onSuccess: () => {
        setSelected([]);
        setBulkAction('');
      },
    });

    if (bulkAction === 'delete') {
      confirmAction(`Delete ${selected.length} message(s)? Uploaded attachments will be removed permanently.`, submitBulk);
      return;
    }
    submitBulk();
  };

  const handleRowDelete = (msg) => {
    if (!canDelete) return;
    confirmAction(`Delete message #${msg.id} from ${msg.name || 'this sender'}?`, () => {
      router.delete(`/admin/messages/${msg.id}`, { preserveScroll: true });
    });
  };

  const advancedCount = [
    attachment !== 'all',
    period !== 'all',
    sort !== 'newest',
    perPage !== '20',
  ].filter(Boolean).length;

  const activeChips = [
    initialQ ? { key: 'q', label: `Search: "${initialQ}"`, clear: () => { setSearch(''); visitWithParams({ q: '' }); } } : null,
    initialAttachment !== 'all' ? { key: 'attachment', label: `Files: ${initialAttachment === 'with_files' ? 'With attachments' : 'No attachments'}`, clear: () => { setAttachment('all'); visitWithParams({ attachment: 'all' }); } } : null,
    initialPeriod !== 'all' ? { key: 'period', label: `Period: ${initialPeriod}`, clear: () => { setPeriod('all'); visitWithParams({ period: 'all' }); } } : null,
    initialSort !== 'newest' ? { key: 'sort', label: `Sort: ${initialSort.replace('_', ' ')}`, clear: () => { setSort('newest'); visitWithParams({ sort: 'newest' }); } } : null,
  ].filter(Boolean);

  return (
    <>
      <Head title="Messages" />
      <AdminLayout title="Messages">
        <div className="space-y-5">
          {/* Header & Cross-Module Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="overflow-x-auto max-w-full">
              <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-max">
                {tabs.map(tab => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => visitWithParams({ status: tab.key })}
                    className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      activeStatus === tab.key ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
                    }`}
                  >
                    {tab.label}
                    {(counts?.[tab.key] ?? 0) > 0 && (
                      <span className="ml-1.5 px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-orange-100 text-orange-600">
                        {counts[tab.key]}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!hasSelectionPerm && (
                <span className="px-3 py-1.5 text-xs font-medium rounded-xl bg-gray-100 text-gray-600">
                  Read-only view
                </span>
              )}
              {(counts?.with_files ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const next = attachment === 'with_files' ? 'all' : 'with_files';
                    setAttachment(next);
                    visitWithParams({ attachment: next });
                  }}
                  className={`px-3 py-2 text-xs font-medium rounded-xl border transition-colors ${
                    attachment === 'with_files'
                      ? 'bg-orange-50 border-orange-300 text-orange-700'
                      : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
                  }`}
                >
                  With Files ({counts.with_files})
                </button>
              )}
              {canManageFields && (
                <a
                  href="/admin/contact-fields"
                  className="px-3.5 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs sm:text-sm font-medium rounded-xl transition-colors"
                >
                  Form Fields
                </a>
              )}
            </div>
          </div>

          {(errors.testing_mode || errors.contact_message) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
              {errors.testing_mode || errors.contact_message}
            </div>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            {/* Search & Multi-Parameter Filter Bar */}
            <form
              onSubmit={e => {
                e.preventDefault();
                visitWithParams();
              }}
              className="p-4 border-b border-gray-100 space-y-3"
            >
              <div className="flex flex-wrap gap-2.5 items-center">
                <input
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search name, email, phone, #id, IP, or message text..."
                  className="flex-1 min-w-[200px] border border-gray-200 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300"
                />
                <button
                  type="button"
                  onClick={() => setFiltersOpen(prev => !prev)}
                  className="md:hidden px-3.5 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100"
                >
                  Filters{advancedCount > 0 ? ` (${advancedCount})` : ''}
                </button>
                <button type="submit" className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white text-sm font-medium rounded-xl">
                  Apply
                </button>
                {activeChips.length > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-3 py-2 text-xs font-medium text-gray-500 hover:text-gray-700"
                  >
                    Clear all
                  </button>
                )}
              </div>

              <div className={`${filtersOpen ? 'grid' : 'hidden'} md:grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5`}>
                <select
                  aria-label="Attachment filter"
                  value={attachment}
                  onChange={e => { setAttachment(e.target.value); visitWithParams({ attachment: e.target.value }); }}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All Messages</option>
                  <option value="with_files">With Attachments</option>
                  <option value="without_files">No Attachments</option>
                </select>
                <select
                  aria-label="Period filter"
                  value={period}
                  onChange={e => { setPeriod(e.target.value); visitWithParams({ period: e.target.value }); }}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">Any Time</option>
                  <option value="today">Today</option>
                  <option value="7d">Last 7 Days</option>
                  <option value="30d">Last 30 Days</option>
                </select>
                <select
                  aria-label="Sort order"
                  value={sort}
                  onChange={e => { setSort(e.target.value); visitWithParams({ sort: e.target.value }); }}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="newest">Newest First</option>
                  <option value="oldest">Oldest First</option>
                  <option value="unread_first">Unread First</option>
                  <option value="name_asc">Sender A–Z</option>
                </select>
                <select
                  aria-label="Per page"
                  value={perPage}
                  onChange={e => { setPerPage(e.target.value); visitWithParams({ per_page: e.target.value }); }}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="20">20 per page</option>
                  <option value="40">40 per page</option>
                  <option value="60">60 per page</option>
                </select>
              </div>

              {activeChips.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {activeChips.map(chip => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.clear}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-50 text-orange-700 text-xs font-medium hover:bg-orange-100"
                    >
                      <span>{chip.label}</span>
                      <span aria-hidden="true">&times;</span>
                    </button>
                  ))}
                </div>
              )}
            </form>

            {/* Bulk Toolbar */}
            {hasSelectionPerm && selected.length > 0 && (
              <div className="px-5 py-3 border-b border-gray-50 bg-orange-50 flex flex-wrap items-center gap-3">
                <span className="text-sm font-medium text-orange-700">{selected.length} selected</span>
                <select value={bulkAction} onChange={e => setBulkAction(e.target.value)} className="border border-orange-200 rounded-xl px-3 py-1.5 text-sm bg-white focus:outline-none">
                  <option value="">Choose action…</option>
                  {canEdit && <option value="read">Mark as Read</option>}
                  {canEdit && <option value="new">Mark as Unread</option>}
                  {canEdit && <option value="archive">Archive</option>}
                  {canEdit && <option value="unarchive">Restore from Archive</option>}
                  {canDelete && <option value="delete">Delete</option>}
                </select>
                <button type="button" onClick={handleBulk} disabled={!bulkAction} className="px-4 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-medium rounded-xl">Apply</button>
                <button type="button" onClick={() => setSelected([])} className="text-sm text-gray-500 ml-auto">Clear</button>
              </div>
            )}

            {/* Mobile/Tablet Select-All (<1024px) */}
            {hasSelectionPerm && rows.length > 0 && (
              <div className="lg:hidden px-4 py-2.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between text-xs text-gray-600">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    onChange={toggleAll}
                    checked={selected.length === rows.length && rows.length > 0}
                    className="h-4 w-4 accent-orange-500 rounded"
                  />
                  <span>Select all ({rows.length})</span>
                </label>
                <span>{messages?.total ?? rows.length} total</span>
              </div>
            )}

            {/* Mobile & Tablet Cards (<1024px) */}
            <div className="lg:hidden divide-y divide-gray-100">
              {rows.length === 0 ? (
                <div className="px-5 py-12 text-center space-y-3">
                  <p className="text-sm text-gray-400">No messages found.</p>
                  {activeChips.length > 0 && (
                    <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                      Reset filters
                    </button>
                  )}
                </div>
              ) : rows.map(msg => {
                const badge = STATUS_BADGE[msg.status] || STATUS_BADGE.read;
                const summaryLine = msg.display_subject || msg.subject || `Contact inquiry #${msg.id}`;
                return (
                  <div key={msg.id} className={`p-4 space-y-2.5 ${selected.includes(msg.id) ? 'bg-orange-50/40' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {hasSelectionPerm && (
                          <input
                            type="checkbox"
                            checked={selected.includes(msg.id)}
                            onChange={() => toggleSelect(msg.id)}
                            className="h-4 w-4 accent-orange-500 mt-1 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <a href={`/admin/messages/${msg.id}`} className="text-sm font-semibold text-gray-900 hover:text-orange-600 block truncate">
                            {msg.name || `Inquiry #${msg.id}`}
                          </a>
                          <p className="text-xs text-gray-500 truncate">
                            {[msg.email, msg.phone].filter(Boolean).join(' · ') || 'No contact info'}
                          </p>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 text-[11px] font-semibold rounded-full shrink-0 ${badge.tone}`}>
                        {badge.label}
                      </span>
                    </div>

                    <p className="text-xs font-medium text-gray-800 line-clamp-1">{summaryLine}</p>
                    {msg.message_preview && msg.message_preview !== summaryLine && (
                      <p className="text-xs text-gray-500 line-clamp-2">{msg.message_preview}</p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex items-center gap-2 text-[11px] text-gray-400">
                        <span>#{msg.id}</span>
                        <span>{formatDate(msg.created_at)}</span>
                        {(msg.attachments_count ?? 0) > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-orange-50 text-orange-700 font-medium">
                            {msg.attachments_count} file{msg.attachments_count > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a href={`/admin/messages/${msg.id}`} className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-medium">View</a>
                        {canEdit && msg.status === 'new' && (
                          <button type="button" onClick={() => router.post(`/admin/messages/${msg.id}/read`, {}, { preserveScroll: true })} className="px-2.5 py-1 text-xs bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg font-medium">Read</button>
                        )}
                        {canEdit && msg.status !== 'archived' && (
                          <button type="button" onClick={() => router.post(`/admin/messages/${msg.id}/archive`, {}, { preserveScroll: true })} className="px-2.5 py-1 text-xs bg-gray-50 hover:bg-gray-100 text-gray-600 rounded-lg font-medium">Archive</button>
                        )}
                        {canEdit && msg.status === 'archived' && (
                          <button type="button" onClick={() => router.post(`/admin/messages/${msg.id}/unarchive`, {}, { preserveScroll: true })} className="px-2.5 py-1 text-xs bg-green-50 hover:bg-green-100 text-green-700 rounded-lg font-medium">Restore</button>
                        )}
                        {canDelete && (
                          <button type="button" onClick={() => handleRowDelete(msg)} className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-medium">Delete</button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table (>=1024px) */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50/60">
                    {hasSelectionPerm && (
                      <th className="px-5 py-3 w-10">
                        <input
                          type="checkbox"
                          onChange={toggleAll}
                          checked={selected.length === rows.length && rows.length > 0}
                          className="h-4 w-4 accent-orange-500"
                        />
                      </th>
                    )}
                    {['Sender', 'Contact', 'Subject & Preview', 'Status', 'Date', 'Actions'].map(h => (
                      <th key={h} className={`px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide ${h === 'Actions' ? 'text-right' : 'text-left'}`}>
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={hasSelectionPerm ? 7 : 6} className="px-5 py-12 text-center text-gray-400">
                        <div className="space-y-3">
                          <p>No messages found.</p>
                          {activeChips.length > 0 && (
                            <button type="button" onClick={resetFilters} className="px-3.5 py-1.5 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                              Reset filters
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : rows.map(msg => {
                    const badge = STATUS_BADGE[msg.status] || STATUS_BADGE.read;
                    const summaryLine = msg.display_subject || msg.subject || `Contact inquiry #${msg.id}`;
                    return (
                      <tr key={msg.id} className={`hover:bg-gray-50/50 transition-colors ${selected.includes(msg.id) ? 'bg-orange-50/30' : ''} ${msg.status === 'new' ? 'font-medium' : ''}`}>
                        {hasSelectionPerm && (
                          <td className="px-5 py-3.5">
                            <input
                              type="checkbox"
                              checked={selected.includes(msg.id)}
                              onChange={() => toggleSelect(msg.id)}
                              className="h-4 w-4 accent-orange-500"
                            />
                          </td>
                        )}
                        <td className="px-5 py-3.5">
                          <a href={`/admin/messages/${msg.id}`} className="text-gray-800 hover:text-orange-500 font-semibold block">
                            {msg.name || `Inquiry #${msg.id}`}
                          </a>
                          <span className="text-[11px] text-gray-400">#{msg.id}</span>
                        </td>
                        <td className="px-5 py-3.5 text-gray-600 text-xs space-y-0.5">
                          <div>{msg.email || '—'}</div>
                          <div className="text-gray-400">{msg.phone || '—'}</div>
                        </td>
                        <td className="px-5 py-3.5 max-w-[280px]">
                          <div className="text-gray-800 truncate">{summaryLine}</div>
                          {msg.message_preview && msg.message_preview !== summaryLine && (
                            <div className="text-xs text-gray-400 truncate mt-0.5">{msg.message_preview}</div>
                          )}
                          {(msg.attachments_count ?? 0) > 0 && (
                            <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] font-medium rounded bg-orange-50 text-orange-700">
                              {msg.attachments_count} attachment{msg.attachments_count > 1 ? 's' : ''}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${badge.tone}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-gray-400 text-xs whitespace-nowrap">
                          {formatDate(msg.created_at)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <a href={`/admin/messages/${msg.id}`} className="px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg font-medium transition-colors">View</a>
                            {canEdit && msg.status === 'new' && (
                              <button type="button" onClick={() => router.post(`/admin/messages/${msg.id}/read`, {}, { preserveScroll: true })} className="px-2 py-1 text-xs bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-lg font-medium transition-colors">Read</button>
                            )}
                            {canEdit && msg.status !== 'archived' && (
                              <button type="button" onClick={() => router.post(`/admin/messages/${msg.id}/archive`, {}, { preserveScroll: true })} className="px-2 py-1 text-xs bg-gray-50 hover:bg-gray-100 text-gray-600 rounded-lg font-medium transition-colors">Archive</button>
                            )}
                            {canEdit && msg.status === 'archived' && (
                              <button type="button" onClick={() => router.post(`/admin/messages/${msg.id}/unarchive`, {}, { preserveScroll: true })} className="px-2 py-1 text-xs bg-green-50 hover:bg-green-100 text-green-700 rounded-lg font-medium transition-colors">Restore</button>
                            )}
                            {canDelete && (
                              <button type="button" onClick={() => handleRowDelete(msg)} className="px-2 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 rounded-lg font-medium transition-colors">Delete</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {messages?.links && messages.links.length > 3 && (
              <div className="p-4 border-t border-gray-50 flex flex-wrap gap-1.5 items-center justify-center">
                {messages.links.map((link, i) => (
                  link.url ? (
                    <button
                      key={i}
                      type="button"
                      onClick={() => router.get(link.url, {}, { preserveState: true })}
                      className={`min-w-[36px] h-9 px-3 rounded-xl text-sm font-medium transition-colors ${link.active ? 'bg-orange-500 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}
                      dangerouslySetInnerHTML={{ __html: link.label }}
                    />
                  ) : (
                    <span
                      key={i}
                      className="min-w-[36px] h-9 px-3 flex items-center justify-center text-sm text-gray-300"
                      dangerouslySetInnerHTML={{ __html: link.label }}
                    />
                  )
                ))}
              </div>
            )}
          </div>
        </div>
      </AdminLayout>
    </>
  );
}
