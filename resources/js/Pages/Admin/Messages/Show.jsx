import AdminLayout from '@/Layouts/AdminLayout';
import { Head, router } from '@inertiajs/react';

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

function formatDateTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function resolveDisplayValue(val) {
  if (typeof val.display_value === 'string' && val.display_value !== '') {
    return val.display_value;
  }
  if (val.field_type === 'checkbox') {
    return val.value === '1' || val.value === 1 || val.value === true ? 'Yes' : 'No';
  }
  return val.value || '—';
}

export default function MessageShow({
  message,
  errors = {},
  canEdit = false,
  canDelete = false,
  canViewMessages = false,
  canViewOrders = false,
  canViewCustomers = false,
}) {
  const values = message.values || [];
  const fallbackBody = values.find(v => (v.field_key || v.key) === 'message')?.value || message.message || '';
  const messageBody = (message.message_body || fallbackBody || '').trim();
  const detailValues = values.filter(v => (v.field_key || v.key) !== 'message');
  const badge = STATUS_BADGE[message.status] || STATUS_BADGE.read;
  const lookupQuery = message.phone || message.email || '';

  return (
    <>
      <Head title={`Message from ${message.name || `#${message.id}`}`} />
      <AdminLayout title="Message Detail">
        <div className="max-w-3xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {canViewMessages ? (
              <a href="/admin/messages" className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 w-fit">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
                Messages
              </a>
            ) : <span />}

            {!canEdit && !canDelete && (
              <span className="px-3 py-1 text-xs font-medium rounded-xl bg-gray-100 text-gray-600">
                Read-only view
              </span>
            )}
          </div>

          {(errors.testing_mode || errors.contact_message) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800">
              {errors.testing_mode || errors.contact_message}
            </div>
          )}

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-bold text-gray-900">{message.name || `Inquiry #${message.id}`}</h2>
                  <span className="text-xs font-mono text-gray-400">#{message.id}</span>
                </div>
                {message.email && (
                  <p className="text-sm text-gray-600">
                    <a href={`mailto:${message.email}`} className="hover:text-orange-600 underline decoration-gray-300">
                      {message.email}
                    </a>
                  </p>
                )}
                {message.phone && (
                  <p className="text-sm text-gray-600">
                    <a href={`tel:${message.phone}`} className="hover:text-orange-600">
                      {message.phone}
                    </a>
                  </p>
                )}
                {lookupQuery && (canViewOrders || canViewCustomers) && (
                  <div className="flex flex-wrap items-center gap-2 pt-1.5">
                    {canViewOrders && (
                      <a
                        href={`/admin/orders?q=${encodeURIComponent(lookupQuery)}`}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-orange-50 text-orange-700 hover:bg-orange-100"
                      >
                        Find Orders
                      </a>
                    )}
                    {canViewCustomers && (
                      <a
                        href={`/admin/customers?q=${encodeURIComponent(lookupQuery)}`}
                        className="px-2.5 py-1 text-xs font-medium rounded-lg bg-gray-100 text-gray-700 hover:bg-gray-200"
                      >
                        View Customer
                      </a>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap sm:flex-col sm:items-end gap-1.5 shrink-0">
                <span className={`px-2.5 py-1 text-xs font-semibold rounded-full w-fit ${badge.tone}`}>
                  {badge.label}
                </span>
                {message.created_at && (
                  <span className="text-xs text-gray-400">Received {formatDateTime(message.created_at)}</span>
                )}
                {message.read_at && (
                  <span className="text-[11px] text-gray-400">Read {formatDateTime(message.read_at)}</span>
                )}
                {message.ip_address && (
                  <span className="text-[11px] font-mono text-gray-400">IP: {message.ip_address}</span>
                )}
              </div>
            </div>

            {message.subject && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Subject</p>
                <p className="text-gray-800 font-medium">{message.subject}</p>
              </div>
            )}

            {messageBody && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">Message</p>
                <div className="bg-gray-50 rounded-xl p-4 text-gray-700 text-sm whitespace-pre-wrap">{messageBody}</div>
              </div>
            )}

            {/* Dynamic field values */}
            {detailValues.length > 0 && (
              <div>
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-2">Submitted Fields</p>
                <div className="space-y-3 divide-y divide-gray-50">
                  {detailValues.map((val, i) => {
                    const label = val.field_label || val.label || val.field_key || val.key || 'Field';
                    const fileUrl = val.file_url || (val.file_path ? `/${String(val.file_path).replace(/^\/+/, '')}` : null);
                    return (
                      <div key={val.id || i} className="pt-2.5 first:pt-0 flex flex-col sm:flex-row sm:gap-4 text-sm">
                        <span className="text-gray-500 font-medium sm:min-w-[160px] shrink-0">{label}:</span>
                        <div className="min-w-0 flex-1">
                          {fileUrl ? (
                            <div className="space-y-2">
                              {val.is_image && (
                                <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="block w-fit">
                                  <img
                                    src={fileUrl}
                                    alt={val.file_name || label}
                                    className="max-h-48 rounded-xl border border-gray-200 object-contain bg-gray-50"
                                  />
                                </a>
                              )}
                              <a href={fileUrl} target="_blank" rel="noopener noreferrer" className="text-orange-600 hover:text-orange-700 underline text-xs font-medium">
                                {val.file_name || 'Download file'}
                              </a>
                            </div>
                          ) : (
                            <span className="text-gray-700 break-words whitespace-pre-wrap">{resolveDisplayValue(val)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {(canEdit || canDelete) && (
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && message.status === 'new' && (
                <button
                  type="button"
                  onClick={() => router.post(`/admin/messages/${message.id}/read`, {}, { preserveScroll: true })}
                  className="px-4 py-2.5 bg-blue-500 hover:bg-blue-600 text-white text-sm font-medium rounded-xl transition-colors"
                >
                  Mark as Read
                </button>
              )}
              {canEdit && message.status !== 'new' && (
                <button
                  type="button"
                  onClick={() => router.post(`/admin/messages/${message.id}/unread`, {}, { preserveScroll: true })}
                  className="px-4 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-sm font-medium rounded-xl transition-colors"
                >
                  Mark as Unread
                </button>
              )}
              {canEdit && message.status !== 'archived' && (
                <button
                  type="button"
                  onClick={() => router.post(`/admin/messages/${message.id}/archive`, {}, { preserveScroll: true })}
                  className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-medium rounded-xl transition-colors"
                >
                  Archive
                </button>
              )}
              {canEdit && message.status === 'archived' && (
                <button
                  type="button"
                  onClick={() => router.post(`/admin/messages/${message.id}/unarchive`, {}, { preserveScroll: true })}
                  className="px-4 py-2.5 bg-green-50 hover:bg-green-100 text-green-700 text-sm font-medium rounded-xl transition-colors"
                >
                  Restore from Archive
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  onClick={() => confirmAction('Delete this message? Uploaded attachments will be removed permanently.', () => router.delete(`/admin/messages/${message.id}`))}
                  className="px-4 py-2.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-sm font-medium rounded-xl transition-colors"
                >
                  Delete
                </button>
              )}
            </div>
          )}
        </div>
      </AdminLayout>
    </>
  );
}
