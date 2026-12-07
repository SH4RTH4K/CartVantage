import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { fileToBase64 } from '@/lib/utils';

const DELAY_PRESETS = [0, 2, 3, 5, 10, 15, 30, 60, 120];
const QUICK_DESTINATIONS = [
  { label: 'Storefront Home', url: '/' },
  { label: 'All Products', url: '/shop' },
  { label: 'Flash Sale Deals', url: '/shop?flash_sale=1' },
];

export default function PopupNotification({ settings = {}, canEdit = false }) {
  const { data, setData, post, processing, errors, recentlySuccessful } = useForm({
    popup_enabled:        settings.popup_enabled || false,
    popup_title:          settings.popup_title || '',
    popup_text:           settings.popup_text || '',
    popup_link:           settings.popup_link || '',
    popup_btn_label:      settings.popup_btn_label || 'Shop Now',
    popup_delay_seconds:  settings.popup_delay_seconds ?? 3,
    popup_frequency:      settings.popup_frequency || 'once_per_session',
    popup_image_file:     null,
    popup_image_file_b64: '',
    popup_image_file_name: '',
    remove_image:         false,
    reset_views:          false,
  });

  const [imagePreview, setImagePreview] = useState(settings.popup_image || '');
  const [previewDevice, setPreviewDevice] = useState('desktop');
  const [mobileTab, setMobileTab] = useState('edit'); // edit | preview (<1024px)
  const [simulatedOpen, setSimulatedOpen] = useState(true);
  const fileInputRef = useRef(null);

  useEffect(() => {
    setData({
      popup_enabled:        settings.popup_enabled || false,
      popup_title:          settings.popup_title || '',
      popup_text:           settings.popup_text || '',
      popup_link:           settings.popup_link || '',
      popup_btn_label:      settings.popup_btn_label || 'Shop Now',
      popup_delay_seconds:  settings.popup_delay_seconds ?? 3,
      popup_frequency:      settings.popup_frequency || 'once_per_session',
      popup_image_file:     null,
      popup_image_file_b64: '',
      popup_image_file_name: '',
      remove_image:         false,
      reset_views:          false,
    });
    setImagePreview(settings.popup_image || '');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [
    settings.popup_enabled,
    settings.popup_title,
    settings.popup_text,
    settings.popup_link,
    settings.popup_btn_label,
    settings.popup_delay_seconds,
    settings.popup_frequency,
    settings.popup_image,
    settings.popup_version,
  ]);

  const handleImageChange = async (e) => {
    if (!canEdit) return;
    const file = e.target.files?.[0];
    if (!file) return;

    setData('popup_image_file', file);
    setData('remove_image', false);

    try {
      const b64 = await fileToBase64(file);
      setData('popup_image_file_b64', b64);
      setData('popup_image_file_name', file.name || 'popup.jpg');
      setImagePreview(b64);
    } catch {
      const reader = new FileReader();
      reader.onload = (ev) => setImagePreview(String(ev.target?.result || ''));
      reader.readAsDataURL(file);
    }
  };

  const handleRemoveImage = () => {
    if (!canEdit) return;
    setData('popup_image_file', null);
    setData('popup_image_file_b64', '');
    setData('popup_image_file_name', '');
    setData('remove_image', true);
    setImagePreview('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!canEdit) return;
    post('/admin/popup-notification', {
      forceFormData: true,
      preserveScroll: true,
    });
  };

  const hasAnyContent = Boolean(
    String(data.popup_title || '').trim()
    || String(data.popup_text || '').trim()
    || String(data.popup_btn_label || '').trim()
    || imagePreview
  );
  const currentDelay = Number(data.popup_delay_seconds ?? 3);
  const isCustomDelay = !DELAY_PRESETS.includes(currentDelay);

  return (
    <>
      <Head title="Popup Notification &amp; Notices — Marketing" />
      <AdminLayout title="">
        <div className="space-y-6 max-w-7xl mx-auto pb-12">

          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Popup Notification &amp; Notices</h1>
              <p className="text-xs text-gray-500 mt-0.5">
                Display engaging promotional popups, announcements, or notices to store visitors with customizable timer delays.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!canEdit && (
                <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-gray-100 text-gray-600 text-xs font-semibold">
                  Read-only view
                </span>
              )}
              <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold">
                Campaign v{settings.popup_version ?? 1}
              </span>
              {recentlySuccessful && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 text-xs font-bold border border-emerald-200">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                  Changes Saved Successfully!
                </span>
              )}
            </div>
          </div>

          {errors.testing_mode && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">
              {errors.testing_mode}
            </div>
          )}

          {/* Mobile / Tablet Switcher (<1024px) */}
          <div className="grid grid-cols-2 gap-2 lg:hidden bg-gray-100 p-1 rounded-2xl">
            <button
              type="button"
              onClick={() => setMobileTab('edit')}
              className={`py-2 rounded-xl text-xs font-bold transition-colors ${mobileTab === 'edit' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
            >
              Configure Popup
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('preview')}
              className={`py-2 rounded-xl text-xs font-bold transition-colors ${mobileTab === 'preview' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500'}`}
            >
              Live Preview
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

            {/* Left Column: Form Settings (7 cols) */}
            <div className={`${mobileTab === 'edit' ? 'block' : 'hidden'} lg:block lg:col-span-7 space-y-5`}>
              <form onSubmit={handleSubmit} className="space-y-5">

                {/* 1. Main Enable / Disable Card */}
                <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-gray-900">Enable Popup Notification</h2>
                      <p className="text-xs text-gray-500 mt-0.5">Toggle whether visitors see this popup on the storefront</p>
                    </div>
                    <label className={`relative inline-flex items-center ${canEdit ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
                      <input
                        type="checkbox"
                        checked={data.popup_enabled}
                        disabled={!canEdit}
                        onChange={e => setData('popup_enabled', e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-orange-500"></div>
                    </label>
                  </div>
                  {errors.popup_enabled && <p className="text-xs font-medium text-red-600">{errors.popup_enabled}</p>}
                  {data.popup_enabled && !hasAnyContent && (
                    <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      Add at least a title, message, image, or button label so visitors do not see an empty modal.
                    </p>
                  )}
                </div>

                {/* 2. Timer & Trigger Rules */}
                <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm space-y-4">
                  <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <svg className="w-4 h-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="10" />
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    Display Timing &amp; Frequency
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-gray-700">
                        Popup Delay Timer (0–3600 Seconds)
                      </label>
                      <div className="flex gap-2">
                        <select
                          aria-label="Popup Delay Preset"
                          value={isCustomDelay ? 'custom' : String(currentDelay)}
                          disabled={!canEdit}
                          onChange={e => {
                            if (e.target.value !== 'custom') {
                              setData('popup_delay_seconds', parseInt(e.target.value, 10));
                            }
                          }}
                          className="flex-1 text-xs border border-gray-200 rounded-xl px-3 py-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300 font-medium disabled:bg-gray-50 disabled:text-gray-500"
                        >
                          <option value="0">Immediately (0s)</option>
                          <option value="2">After 2 Seconds</option>
                          <option value="3">After 3 Seconds (Recommended)</option>
                          <option value="5">After 5 Seconds</option>
                          <option value="10">After 10 Seconds</option>
                          <option value="15">After 15 Seconds</option>
                          <option value="30">After 30 Seconds</option>
                          <option value="60">After 1 Minute (60s)</option>
                          <option value="120">After 2 Minutes (120s)</option>
                          {isCustomDelay && <option value="custom">Custom ({currentDelay}s)</option>}
                        </select>
                        <input
                          type="number"
                          min="0"
                          max="3600"
                          aria-label="Custom delay seconds"
                          value={currentDelay}
                          disabled={!canEdit}
                          onChange={e => setData('popup_delay_seconds', Math.max(0, Math.min(3600, parseInt(e.target.value || '0', 10) || 0)))}
                          className="w-20 text-xs border border-gray-200 rounded-xl px-2.5 py-2.5 text-center font-medium focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-500"
                        />
                      </div>
                      {errors.popup_delay_seconds && <p className="text-xs text-red-600">{errors.popup_delay_seconds}</p>}
                      <p className="text-[11px] text-gray-400">Visitors will see the popup after browsing for this duration.</p>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-gray-700">
                        Display Frequency
                      </label>
                      <select
                        value={data.popup_frequency}
                        disabled={!canEdit}
                        onChange={e => setData('popup_frequency', e.target.value)}
                        className="w-full text-xs border border-gray-200 rounded-xl px-3 py-2.5 bg-white focus:outline-none focus:ring-2 focus:ring-orange-300 font-medium disabled:bg-gray-50 disabled:text-gray-500"
                      >
                        <option value="once_per_session">Once per browser session (Recommended)</option>
                        <option value="every_24h">Once every 24 hours</option>
                        <option value="always">Always show on every page visit</option>
                      </select>
                      {errors.popup_frequency && <p className="text-xs text-red-600">{errors.popup_frequency}</p>}
                      <p className="text-[11px] text-gray-400">Prevents repeat popups after a visitor closes it.</p>
                    </div>
                  </div>

                  {canEdit && (
                    <label className="flex items-center gap-2.5 pt-2 border-t border-gray-50 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={data.reset_views}
                        onChange={e => setData('reset_views', e.target.checked)}
                        className="h-4 w-4 accent-orange-500 rounded"
                      />
                      <span className="text-xs text-gray-700 font-medium">
                        Reset visitor dismissal history on save (bumps to Campaign v{(settings.popup_version ?? 1) + 1} so returning visitors see this update)
                      </span>
                    </label>
                  )}
                </div>

                {/* 3. Notice Content */}
                <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm space-y-4">
                  <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <svg className="w-4 h-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                    </svg>
                    Popup Content &amp; Notice
                  </h2>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                      Headline / Notice Title (Optional)
                    </label>
                    <input
                      type="text"
                      value={data.popup_title}
                      disabled={!canEdit}
                      onChange={e => setData('popup_title', e.target.value)}
                      placeholder="e.g. 🎉 Special Weekend Offer! or জরুরি নোটিশ"
                      className="w-full text-xs border border-gray-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-500"
                    />
                    {errors.popup_title && <p className="text-xs text-red-600 mt-1">{errors.popup_title}</p>}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                      Message / Description Body (Optional)
                    </label>
                    <textarea
                      rows={4}
                      value={data.popup_text}
                      disabled={!canEdit}
                      onChange={e => setData('popup_text', e.target.value)}
                      placeholder="Enter detailed notice, coupon discount details, or promotional message..."
                      className="w-full text-xs border border-gray-200 rounded-xl p-3.5 focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-500"
                    />
                    {errors.popup_text && <p className="text-xs text-red-600 mt-1">{errors.popup_text}</p>}
                  </div>
                </div>

                {/* 4. Banner / Poster Image Upload */}
                <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm space-y-4">
                  <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <svg className="w-4 h-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                    Popup Banner Image (Optional)
                  </h2>

                  {imagePreview ? (
                    <div className="relative rounded-xl border border-gray-200 overflow-hidden bg-gray-50 max-h-56 flex items-center justify-center p-2">
                      <img src={imagePreview} alt="Popup Preview" className="max-h-52 object-contain rounded-lg shadow-sm" />
                      {canEdit && (
                        <button
                          type="button"
                          onClick={handleRemoveImage}
                          className="absolute top-3 right-3 px-2.5 py-1 bg-red-600/90 hover:bg-red-700 text-white rounded-lg text-xs font-semibold shadow-md flex items-center gap-1 transition-colors"
                        >
                          Remove Image
                        </button>
                      )}
                    </div>
                  ) : canEdit ? (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="border-2 border-dashed border-gray-200 hover:border-orange-400 rounded-2xl p-6 text-center cursor-pointer transition-colors bg-gray-50/50"
                    >
                      <p className="text-xs font-semibold text-gray-700">Click to upload popup banner image</p>
                      <p className="text-[11px] text-gray-400 mt-0.5">PNG, JPG, WEBP, AVIF, GIF up to 4MB (Recommended size: 600x400px)</p>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-gray-200 bg-gray-50 p-6 text-center text-xs text-gray-400">
                      No banner image configured.
                    </div>
                  )}

                  {canEdit && (
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handleImageChange}
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                      className="hidden"
                    />
                  )}
                  {errors.popup_image_file && <p className="text-xs text-red-600">{errors.popup_image_file}</p>}
                </div>

                {/* 5. Call To Action (Button & Link) */}
                <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm space-y-4">
                  <h2 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                    <svg className="w-4 h-4 text-orange-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                    </svg>
                    Action Button &amp; Link (Optional)
                  </h2>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                        Button Label
                      </label>
                      <input
                        type="text"
                        value={data.popup_btn_label}
                        disabled={!canEdit}
                        onChange={e => setData('popup_btn_label', e.target.value)}
                        placeholder="e.g. Shop Now / অফারটি নিন"
                        className="w-full text-xs border border-gray-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-500"
                      />
                      {errors.popup_btn_label && <p className="text-xs text-red-600 mt-1">{errors.popup_btn_label}</p>}
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                        Button Link / URL
                      </label>
                      <input
                        type="text"
                        value={data.popup_link}
                        disabled={!canEdit}
                        onChange={e => setData('popup_link', e.target.value)}
                        placeholder="e.g. /shop or https://..."
                        className="w-full text-xs border border-gray-200 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-orange-300 disabled:bg-gray-50 disabled:text-gray-500"
                      />
                      {errors.popup_link && <p className="text-xs text-red-600 mt-1">{errors.popup_link}</p>}
                      {canEdit && (
                        <div className="flex flex-wrap gap-1.5 mt-2">
                          {QUICK_DESTINATIONS.map(preset => (
                            <button
                              key={preset.url}
                              type="button"
                              onClick={() => setData('popup_link', preset.url)}
                              className="px-2 py-0.5 rounded-lg bg-gray-100 hover:bg-orange-50 text-[11px] font-medium text-gray-600 hover:text-orange-700"
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Save Button Bar */}
                {canEdit && (
                  <div className="flex items-center justify-end gap-3 pt-2">
                    <button
                      type="submit"
                      disabled={processing}
                      className="px-6 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-colors shadow-sm shadow-orange-200 flex items-center gap-2 cursor-pointer"
                    >
                      {processing ? 'Saving Settings…' : 'Save Popup Settings'}
                    </button>
                  </div>
                )}

              </form>
            </div>

            {/* Right Column: Live Interactive Storefront Preview (5 cols) */}
            <div className={`${mobileTab === 'preview' ? 'block' : 'hidden'} lg:block lg:col-span-5 space-y-4`}>
              <div className="lg:sticky lg:top-20 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${data.popup_enabled ? 'bg-emerald-500 animate-pulse' : 'bg-gray-400'}`}></span>
                    Live Visitor Preview
                  </span>
                  <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${previewDevice === 'desktop' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-800'}`}
                    >
                      Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${previewDevice === 'mobile' ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-800'}`}
                    >
                      Mobile
                    </button>
                  </div>
                </div>

                {/* Preview Frame */}
                <div className="bg-slate-900/90 rounded-2xl p-4 sm:p-6 min-h-[480px] flex items-center justify-center relative overflow-hidden shadow-inner border border-slate-800">
                  <div className="absolute inset-0 bg-black/40 backdrop-blur-sm"></div>

                  {simulatedOpen ? (
                    <div className={`relative z-10 bg-white rounded-3xl shadow-2xl overflow-hidden border border-gray-100 transition-all ${
                      previewDevice === 'mobile' ? 'max-w-[290px] w-full' : 'max-w-[380px] w-full'
                    }`}>
                      <button
                        type="button"
                        onClick={() => setSimulatedOpen(false)}
                        className="absolute top-3 right-3 z-20 w-7 h-7 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors text-xs font-bold backdrop-blur-xs"
                        title="Close (Simulate visitor dismiss)"
                      >
                        ✕
                      </button>

                      {imagePreview && (
                        <div className="w-full bg-gray-50 max-h-52 overflow-hidden flex items-center justify-center border-b border-gray-100">
                          <img
                            src={imagePreview}
                            alt="Popup Preview"
                            className="w-full h-auto object-cover max-h-52"
                          />
                        </div>
                      )}

                      <div className="p-5 text-center space-y-2.5">
                        {data.popup_title && (
                          <h3 className="text-base font-bold text-gray-900 leading-snug">
                            {data.popup_title}
                          </h3>
                        )}

                        {data.popup_text && (
                          <p className="text-xs text-gray-600 leading-relaxed whitespace-pre-line">
                            {data.popup_text}
                          </p>
                        )}

                        {!hasAnyContent && (
                          <p className="text-xs text-amber-700 bg-amber-50 rounded-xl p-2.5">
                            Empty popup preview — add a title, message, image, or button label.
                          </p>
                        )}

                        {data.popup_btn_label && (
                          <div className="pt-2">
                            <a
                              href={data.popup_link || '#'}
                              onClick={e => e.preventDefault()}
                              className="inline-block w-full py-2.5 px-4 bg-gradient-to-r from-orange-500 to-amber-500 text-white font-bold text-xs rounded-2xl shadow-md"
                            >
                              {data.popup_btn_label}
                            </a>
                          </div>
                        )}

                        <p className="text-[11px] font-medium text-gray-400 underline pt-1">
                          Don&apos;t show again
                        </p>

                        <p className="text-[10px] text-gray-400">
                          ({data.popup_enabled ? 'Enabled' : 'Disabled'} · {currentDelay === 0 ? 'immediate' : `${currentDelay}s delay`} · {data.popup_frequency})
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="relative z-10 text-center space-y-3">
                      <p className="text-xs text-slate-400">Popup dismissed by visitor.</p>
                      <button
                        type="button"
                        onClick={() => setSimulatedOpen(true)}
                        className="px-4 py-2 bg-orange-500 text-white text-xs font-bold rounded-xl shadow-sm hover:bg-orange-600 transition-colors"
                      >
                        Re-open Preview
                      </button>
                    </div>
                  )}
                </div>

                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-800 space-y-1">
                  <p className="font-bold text-amber-900">How it works for visitors:</p>
                  <p className="text-amber-800 leading-relaxed">
                    When enabled, visitors browse for {currentDelay} seconds before this popup fades in according to the selected frequency. Clicking (X), backdrop, or &ldquo;Don&apos;t show again&rdquo; stores the dismissal under Campaign v{settings.popup_version ?? 1}.
                  </p>
                </div>

              </div>
            </div>

          </div>

        </div>
      </AdminLayout>
    </>
  );
}
