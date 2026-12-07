import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

const CORE_KEYS = ['name', 'email', 'message'];

function confirmAction(message, callback) {
  if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
    window.showConfirm(message, callback);
    return;
  }
  callback();
}

export default function ContactFormFieldsPage({
  fields = [],
  types = {},
  summary = {},
  q = '',
  filters = {},
  errors = {},
  canAdd = false,
  canEdit = false,
  canDelete = false,
  canViewMessages = false,
}) {
  const initialQ = filters.q ?? q ?? '';
  const initialStatus = filters.status ?? 'all';
  const initialType = filters.type ?? 'all';
  const initialRequired = filters.required ?? 'all';
  const initialOrigin = filters.origin ?? 'all';
  const initialSort = filters.sort ?? 'position_asc';

  const [search, setSearch] = useState(initialQ);
  const [statusFilter, setStatusFilter] = useState(initialStatus);
  const [typeFilter, setTypeFilter] = useState(initialType);
  const [requiredFilter, setRequiredFilter] = useState(initialRequired);
  const [originFilter, setOriginFilter] = useState(initialOrigin);
  const [sortFilter, setSortFilter] = useState(initialSort);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [bulkAction, setBulkAction] = useState('');

  const rows = Array.isArray(fields) ? fields : [];
  const hasSelectionPerm = canEdit || canDelete;

  useEffect(() => {
    setSearch(filters.q ?? q ?? '');
    setStatusFilter(filters.status ?? 'all');
    setTypeFilter(filters.type ?? 'all');
    setRequiredFilter(filters.required ?? 'all');
    setOriginFilter(filters.origin ?? 'all');
    setSortFilter(filters.sort ?? 'position_asc');
    setSelected([]);
    setBulkAction('');
  }, [q, filters.q, filters.status, filters.type, filters.required, filters.origin, filters.sort, rows]);

  const visitWithParams = (overrides = {}) => {
    const next = {
      q: overrides.q !== undefined ? overrides.q : search,
      status: overrides.status !== undefined ? overrides.status : statusFilter,
      type: overrides.type !== undefined ? overrides.type : typeFilter,
      required: overrides.required !== undefined ? overrides.required : requiredFilter,
      origin: overrides.origin !== undefined ? overrides.origin : originFilter,
      sort: overrides.sort !== undefined ? overrides.sort : sortFilter,
    };

    const query = {};
    if (String(next.q).trim() !== '') query.q = String(next.q).trim();
    if (next.status && next.status !== 'all') query.status = next.status;
    if (next.type && next.type !== 'all') query.type = next.type;
    if (next.required && next.required !== 'all') query.required = next.required;
    if (next.origin && next.origin !== 'all') query.origin = next.origin;
    if (next.sort && next.sort !== 'position_asc') query.sort = next.sort;

    router.get('/admin/contact-fields', query, { preserveState: true, preserveScroll: true });
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setTypeFilter('all');
    setRequiredFilter('all');
    setOriginFilter('all');
    setSortFilter('position_asc');
    router.get('/admin/contact-fields', {}, { preserveState: true, preserveScroll: true });
  };

  const handleToggle = (field) => {
    if (!canEdit) return;
    if (field.is_system && field.is_active && CORE_KEYS.includes(field.key)) return;
    router.patch(`/admin/contact-fields/${field.id}/toggle`, {}, { preserveScroll: true });
  };

  const handleDelete = (field) => {
    if (!canDelete || field.is_system) return;
    confirmAction(`Delete field "${field.label}"?`, () => {
      router.delete(`/admin/contact-fields/${field.id}`, { preserveScroll: true });
    });
  };

  const toggleSelect = (id) => setSelected(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  const toggleAll = (e) => setSelected(e.target.checked ? rows.map(f => f.id) : []);

  const handleBulk = () => {
    if (!bulkAction || selected.length === 0) return;
    if (bulkAction === 'delete' && !canDelete) return;
    if ((bulkAction === 'activate' || bulkAction === 'deactivate') && !canEdit) return;

    const run = () => {
      router.post('/admin/contact-fields/bulk', { ids: selected, bulk_action: bulkAction }, {
        preserveScroll: true,
        onSuccess: () => { setSelected([]); setBulkAction(''); },
      });
    };

    if (bulkAction === 'delete') {
      confirmAction(`Delete selected custom field(s)? Default system fields are kept safely.`, run);
      return;
    }
    run();
  };

  const typeLabel = (key) => types?.[key] || key;
  const isCoreLocked = (field) => Boolean(field.is_system && field.is_active && CORE_KEYS.includes(field.key));

  const activeChips = [];
  if (String(initialQ).trim() !== '') activeChips.push({ key: 'q', label: `Search: "${initialQ}"`, clear: () => visitWithParams({ q: '' }) });
  if (initialStatus !== 'all') activeChips.push({ key: 'status', label: `Status: ${initialStatus}`, clear: () => visitWithParams({ status: 'all' }) });
  if (initialType !== 'all') activeChips.push({ key: 'type', label: `Type: ${typeLabel(initialType)}`, clear: () => visitWithParams({ type: 'all' }) });
  if (initialRequired !== 'all') activeChips.push({ key: 'required', label: `Rule: ${initialRequired}`, clear: () => visitWithParams({ required: 'all' }) });
  if (initialOrigin !== 'all') activeChips.push({ key: 'origin', label: `Origin: ${initialOrigin}`, clear: () => visitWithParams({ origin: 'all' }) });
  if (initialSort !== 'position_asc') activeChips.push({ key: 'sort', label: `Sort: ${initialSort}`, clear: () => visitWithParams({ sort: 'position_asc' }) });

  const advancedCount = [
    statusFilter !== 'all',
    typeFilter !== 'all',
    requiredFilter !== 'all',
    originFilter !== 'all',
    sortFilter !== 'position_asc',
  ].filter(Boolean).length;

  const isReadOnly = !canAdd && !canEdit && !canDelete;
  const alertMessage = errors.contact_field || errors.testing_mode;

  return (
    <>
      <Head title="Contact Form Fields" />
      <AdminLayout title="Contact Form Fields">
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-gray-500">Manage the fields shown on your store&apos;s contact page.</p>
            <div className="flex flex-wrap items-center gap-2">
              {isReadOnly && (
                <span className="px-3 py-1.5 rounded-xl bg-gray-100 text-gray-600 text-xs font-semibold">
                  Read-only view
                </span>
              )}
              <a
                href="/contact"
                target="_blank"
                rel="noopener"
                className="px-3.5 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-medium rounded-xl transition-colors"
              >
                Preview Form
              </a>
              {canViewMessages && (
                <a
                  href="/admin/messages"
                  className="px-3.5 py-2 bg-white border border-gray-200 hover:bg-gray-50 text-gray-700 text-sm font-medium rounded-xl transition-colors"
                >
                  Contact Inbox
                </a>
              )}
              {canAdd && (
                <a href="/admin/contact-fields/create" className="px-4 py-2.5 bg-orange-500 hover:bg-orange-600 text-white text-sm font-semibold rounded-xl transition-colors flex items-center gap-2">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
                  Add Field
                </a>
              )}
            </div>
          </div>

          {alertMessage && (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
              {alertMessage}
            </div>
          )}

          {/* Interactive KPI Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={resetFilters}
              className="text-left bg-white rounded-2xl border border-gray-100 p-4 shadow-sm hover:border-orange-200 transition-colors cursor-pointer"
            >
              <p className="text-xs font-medium text-gray-500">Total Fields</p>
              <p className="text-2xl font-bold text-gray-900 mt-1">{summary.total ?? rows.length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{summary.system ?? 0} system · {summary.hidden ?? 0} hidden</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ status: 'active' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialStatus === 'active' ? 'border-green-400 ring-1 ring-green-200' : 'border-gray-100 hover:border-green-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Active</p>
              <p className="text-2xl font-bold text-green-600 mt-1">{summary.active ?? rows.filter(f => f.is_active).length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Shown on storefront</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ required: 'required' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialRequired === 'required' ? 'border-orange-400 ring-1 ring-orange-200' : 'border-gray-100 hover:border-orange-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Required</p>
              <p className="text-2xl font-bold text-orange-600 mt-1">{summary.required ?? rows.filter(f => f.is_required).length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Mandatory inputs</p>
            </button>
            <button
              type="button"
              onClick={() => visitWithParams({ origin: 'custom' })}
              className={`text-left bg-white rounded-2xl border p-4 shadow-sm transition-colors cursor-pointer ${initialOrigin === 'custom' ? 'border-blue-400 ring-1 ring-blue-200' : 'border-gray-100 hover:border-blue-200'}`}
            >
              <p className="text-xs font-medium text-gray-500">Custom Fields</p>
              <p className="text-2xl font-bold text-blue-600 mt-1">{summary.custom ?? rows.filter(f => !f.is_system).length}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">Added beyond defaults</p>
            </button>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
            {/* Search & Filter Bar */}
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
                  placeholder="Search label, key, type, placeholder, or #id..."
                  className="flex-1 min-w-[200px] border border-gray-200 rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300"
                />
                <button
                  type="button"
                  onClick={() => setFiltersOpen(prev => !prev)}
                  className="md:hidden px-3.5 py-2 border border-gray-200 rounded-xl text-sm font-medium text-gray-700 bg-gray-50 hover:bg-gray-100"
                >
                  Filters{advancedCount > 0 ? ` (${advancedCount})` : ''}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-orange-500 hover:bg-orange-600 text-white text-sm font-medium rounded-xl cursor-pointer"
                >
                  Apply
                </button>
                {activeChips.length > 0 && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="px-3 py-2 text-sm text-gray-500 hover:text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-xl font-medium"
                  >
                    Clear
                  </button>
                )}
              </div>

              <div className={`${filtersOpen ? 'grid' : 'hidden'} md:grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1`}>
                <select
                  aria-label="Status"
                  value={statusFilter}
                  onChange={e => setStatusFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active</option>
                  <option value="hidden">Hidden</option>
                </select>

                <select
                  aria-label="Field Type"
                  value={typeFilter}
                  onChange={e => setTypeFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">All field types</option>
                  {Object.entries(types).map(([key, label]) => (
                    <option key={key} value={key}>{label}</option>
                  ))}
                </select>

                <select
                  aria-label="Required rule"
                  value={requiredFilter}
                  onChange={e => setRequiredFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">Required &amp; Optional</option>
                  <option value="required">Required only</option>
                  <option value="optional">Optional only</option>
                </select>

                <select
                  aria-label="Field Origin"
                  value={originFilter}
                  onChange={e => setOriginFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="all">System &amp; Custom</option>
                  <option value="system">System defaults</option>
                  <option value="custom">Custom fields</option>
                </select>

                <select
                  aria-label="Sort"
                  value={sortFilter}
                  onChange={e => setSortFilter(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                >
                  <option value="position_asc">Position (low to high)</option>
                  <option value="newest">Newest first</option>
                  <option value="label_asc">Label (A-Z)</option>
                </select>
              </div>

              {activeChips.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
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
                  {canEdit && <option value="activate">Activate</option>}
                  {canEdit && <option value="deactivate">Hide (non-core)</option>}
                  {canDelete && <option value="delete">Delete custom</option>}
                </select>
                <button type="button" onClick={handleBulk} disabled={!bulkAction} className="px-4 py-1.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-sm font-medium rounded-xl">Apply</button>
                <button type="button" onClick={() => setSelected([])} className="text-sm text-gray-500 ml-auto">Clear</button>
              </div>
            )}

            {/* Mobile Select-All Bar */}
            {hasSelectionPerm && rows.length > 0 && (
              <div className="md:hidden px-4 py-2.5 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between text-xs text-gray-600">
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    onChange={toggleAll}
                    checked={selected.length === rows.length && rows.length > 0}
                    className="h-4 w-4 accent-orange-500 rounded"
                  />
                  <span>Select all ({rows.length})</span>
                </label>
              </div>
            )}

            {/* Mobile Card List (<768px) */}
            <div className="md:hidden divide-y divide-gray-100">
              {rows.length === 0 ? (
                <div className="px-5 py-12 text-center space-y-3">
                  <p className="text-sm text-gray-400">No fields found.</p>
                  {activeChips.length > 0 ? (
                    <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                      Reset filters
                    </button>
                  ) : canAdd ? (
                    <a href="/admin/contact-fields/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                      Add Field
                    </a>
                  ) : null}
                </div>
              ) : rows.map(field => (
                <div key={field.id} className={`p-4 space-y-2.5 ${selected.includes(field.id) ? 'bg-orange-50/30' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {hasSelectionPerm && (
                        <input
                          type="checkbox"
                          checked={selected.includes(field.id)}
                          onChange={() => toggleSelect(field.id)}
                          className="mt-1 h-4 w-4 accent-orange-500 rounded shrink-0"
                        />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-gray-900 truncate">{field.label}</p>
                          <span className="text-[11px] font-mono text-gray-400">#{field.id}</span>
                          {field.is_system && <span className="text-[10px] font-medium text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full">system</span>}
                        </div>
                        <p className="text-xs font-mono text-gray-400 mt-0.5">{field.key}</p>
                      </div>
                    </div>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => handleToggle(field)}
                        disabled={isCoreLocked(field)}
                        className={`shrink-0 px-2.5 py-1 text-xs font-medium rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${field.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                      >
                        {field.is_active ? 'Active' : 'Hidden'}
                      </button>
                    ) : (
                      <span className={`shrink-0 px-2.5 py-1 text-xs font-medium rounded-full ${field.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                        {field.is_active ? 'Active' : 'Hidden'}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="px-2 py-0.5 font-medium rounded-full bg-blue-50 text-blue-600">{typeLabel(field.type)}</span>
                    {field.is_required ? (
                      <span className="px-2 py-0.5 font-medium rounded-full bg-orange-50 text-orange-600">Required</span>
                    ) : (
                      <span className="text-gray-400">Optional</span>
                    )}
                    <span className="text-gray-500">Pos: {field.position ?? 0}</span>
                    {field.type === 'select' && Array.isArray(field.options) && (
                      <span className="text-gray-400">({field.options.length} options)</span>
                    )}
                  </div>

                  {(canEdit || (canDelete && !field.is_system)) && (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {canEdit && (
                        <a href={`/admin/contact-fields/${field.id}/edit`} className="px-2.5 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-medium transition-colors">Edit</a>
                      )}
                      {canDelete && !field.is_system && (
                        <button type="button" onClick={() => handleDelete(field)} className="px-2.5 py-1.5 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors">Delete</button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop Table (>=768px) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50/50">
                    {hasSelectionPerm && (
                      <th className="px-5 py-3 w-10 text-left">
                        <input
                          type="checkbox"
                          onChange={toggleAll}
                          checked={selected.length === rows.length && rows.length > 0}
                          className="h-4 w-4 accent-orange-500"
                        />
                      </th>
                    )}
                    {['Label', 'Key', 'Type', 'Required', 'Position', 'Status', 'Actions'].map(h => (
                      <th key={h} className={`px-5 py-3 text-xs font-semibold text-gray-400 uppercase tracking-wide text-left ${h === 'Actions' ? 'text-right' : ''}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={hasSelectionPerm ? 8 : 7} className="px-5 py-12 text-center">
                        <p className="text-gray-400 mb-3">No fields found.</p>
                        {activeChips.length > 0 ? (
                          <button type="button" onClick={resetFilters} className="px-3.5 py-2 text-xs font-semibold bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl">
                            Reset filters
                          </button>
                        ) : canAdd ? (
                          <a href="/admin/contact-fields/create" className="inline-block px-4 py-2 text-xs font-semibold bg-orange-500 hover:bg-orange-600 text-white rounded-xl">
                            Add Field
                          </a>
                        ) : null}
                      </td>
                    </tr>
                  ) : rows.map(field => (
                    <tr key={field.id} className={`hover:bg-gray-50/50 transition-colors ${selected.includes(field.id) ? 'bg-orange-50/30' : ''}`}>
                      {hasSelectionPerm && (
                        <td className="px-5 py-3.5">
                          <input type="checkbox" checked={selected.includes(field.id)} onChange={() => toggleSelect(field.id)} className="h-4 w-4 accent-orange-500" />
                        </td>
                      )}
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-gray-800">{field.label}</p>
                          <span className="text-xs font-mono text-gray-400">#{field.id}</span>
                          {field.is_system && <span className="text-[10px] font-medium text-gray-500 bg-gray-100 px-1.5 py-0.5 rounded-full">system</span>}
                        </div>
                        {field.help_text && <p className="text-xs text-gray-400 mt-0.5">{field.help_text}</p>}
                      </td>
                      <td className="px-5 py-3.5 text-gray-400 font-mono text-xs">{field.key}</td>
                      <td className="px-5 py-3.5">
                        <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-blue-50 text-blue-600">{typeLabel(field.type)}</span>
                        {field.type === 'select' && Array.isArray(field.options) && (
                          <span className="ml-1.5 text-[11px] text-gray-400">({field.options.length})</span>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {field.is_required
                          ? <span className="px-2 py-0.5 text-xs font-medium rounded-full bg-orange-50 text-orange-600">Required</span>
                          : <span className="text-gray-400 text-xs">Optional</span>
                        }
                      </td>
                      <td className="px-5 py-3.5 text-gray-500">{field.position ?? 0}</td>
                      <td className="px-5 py-3.5">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => handleToggle(field)}
                            disabled={isCoreLocked(field)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer ${field.is_active ? 'bg-green-100 text-green-700 hover:bg-green-200' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'}`}
                          >
                            {field.is_active ? 'Active' : 'Hidden'}
                          </button>
                        ) : (
                          <span className={`px-2.5 py-1 text-xs font-medium rounded-full ${field.is_active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                            {field.is_active ? 'Active' : 'Hidden'}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {(canEdit || (canDelete && !field.is_system)) ? (
                          <div className="flex items-center justify-end gap-1.5">
                            {canEdit && (
                              <a href={`/admin/contact-fields/${field.id}/edit`} className="px-2.5 py-1 text-xs bg-gray-100 hover:bg-gray-200 text-gray-600 rounded-lg font-medium transition-colors">Edit</a>
                            )}
                            {canDelete && !field.is_system && (
                              <button type="button" onClick={() => handleDelete(field)} className="px-2.5 py-1 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-medium transition-colors cursor-pointer">Delete</button>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs text-gray-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </AdminLayout>
    </>
  );
}
