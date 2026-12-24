import AdminLayout from '@/Layouts/AdminLayout';
import { Head, useForm, router } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { fileToBase64, imageUrl, optimizeImageUpload } from '@/lib/utils';
import { extractYoutubeId, parseFacebookVideo } from '@/lib/productVideo';
import RichTextEditor from '@/Components/Admin/RichTextEditor';
import CategoryPicker from '@/Components/Admin/CategoryPicker';
import ProductPricingFields, { pricingConflicts, pricingValues } from '@/Components/Admin/ProductPricingFields';
import QuickSupplierDialog from '@/Components/Admin/QuickSupplierDialog';

function FormSection({ title, subtitle, children, action, className = '' }) {
  return (
    <div className={`bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-5 ${className}`}>
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5 pb-3 border-b border-gray-50">
          <div>
            <h3 className="font-semibold text-gray-900">{title}</h3>
            {subtitle && <p className="text-xs text-gray-500 mt-0.5">{subtitle}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

function Field({ label, error, children, required, hint }) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
        <label className="block text-sm font-medium text-gray-700">
          {label}
          {required && <span className="text-red-400 ml-0.5">*</span>}
        </label>
        {hint && <span className="text-[11px] text-gray-400 font-normal">{hint}</span>}
      </div>
      {children}
      {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
    </div>
  );
}

function VariantOptionRow({
  option,
  placeholder,
  error = '',
  accentRing = 'focus:ring-orange-300',
  accentBorder = 'border-orange-200',
  showColor = false,
  onColorChange,
  onValueChange,
  onPriceChange,
  onStockChange,
  onImageChange,
  onRemoveImage,
  onDelete,
}) {
  return (
    <div className="space-y-1">
      <div className={`grid grid-cols-[auto_auto_1fr] sm:flex sm:flex-nowrap gap-2 sm:gap-2.5 items-center p-2.5 rounded-xl border shadow-2xs ${error ? 'border-red-300 bg-red-50/30' : 'border-gray-200 bg-white'}`}>
        {showColor && (
          <div className="flex items-center shrink-0" title="Click to pick color">
            <input
              type="color"
              aria-label={`Color picker for ${option.value || 'color variant'}`}
              value={option.color_code || '#000000'}
              onChange={e => onColorChange(e.target.value)}
              className="w-9 h-9 p-0 rounded-lg border border-gray-200 cursor-pointer overflow-hidden"
            />
          </div>
        )}

        <div className="relative shrink-0">
          {option.image_preview ? (
            <div className={`relative group w-9 h-9 rounded-lg overflow-hidden border ${accentBorder} bg-white`}>
              <img src={option.image_preview} alt="" className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={onRemoveImage}
                aria-label={`Remove image for ${option.value || 'variant'}`}
                className="absolute inset-0 bg-red-600/80 text-white flex sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 items-center justify-center text-xs font-bold transition-opacity cursor-pointer"
                title="Remove image"
              >
                <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          ) : (
            <label
              className="w-9 h-9 rounded-lg border-2 border-dashed border-gray-200 hover:border-orange-400 bg-white flex flex-col items-center justify-center cursor-pointer transition-colors"
              title="Upload variant image"
            >
              <svg className="w-3.5 h-3.5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
              <span className="text-[7.5px] text-gray-400 font-bold uppercase">Img</span>
              <input type="file" accept="image/*" aria-label={`Upload image for ${option.value || placeholder}`} className="hidden" onChange={e => onImageChange(e.target.files?.[0])} />
            </label>
          )}
        </div>

        <div className={showColor ? 'col-span-1 sm:flex-1 min-w-0' : 'col-span-2 sm:flex-1 min-w-0'}>
          <input
            value={option.value}
            onChange={e => onValueChange(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className={`w-full border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 ${accentRing}`}
          />
        </div>

        <div className="col-span-3 sm:col-span-1 flex items-center gap-2 sm:contents">
          <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-xl px-2 py-1.5 flex-1 sm:flex-none sm:w-28" title="Extra price">
            <span className="text-[11px] font-bold text-orange-500">+৳</span>
            <input
              type="number"
              aria-label={`Price delta for ${option.value || placeholder}`}
              value={option.price_delta}
              onChange={e => onPriceChange(e.target.value)}
              placeholder="0"
              className="w-full text-xs font-semibold text-gray-800 bg-transparent border-0 p-0 focus:ring-0 focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-1 bg-gray-50 border border-gray-200 rounded-xl px-2 py-1.5 flex-1 sm:flex-none sm:w-24" title="Variant stock">
            <span className="text-[10px] text-gray-400 font-medium">Qty:</span>
            <input
              type="number"
              min="0"
              aria-label={`Stock quantity for ${option.value || placeholder}`}
              value={option.stock}
              onChange={e => onStockChange(e.target.value)}
              placeholder="0"
              className="w-full text-xs font-semibold text-gray-800 bg-transparent border-0 p-0 focus:ring-0 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onDelete}
            aria-label={`Remove ${option.value || 'option'}`}
            className="h-8 w-8 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            title="Remove option"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="text-[11px] font-medium text-red-600 px-1">
          {Array.isArray(error) ? error[0] : error}
        </p>
      )}
    </div>
  );
}

function ExistingProductImageTile({ img, productName, canDelete, busy, onSetPrimary, onDelete }) {
  const [loadFailed, setLoadFailed] = useState(false);
  const broken = Boolean(img.is_broken || loadFailed);

  return (
    <div
      className={`w-full rounded-xl border bg-white p-1.5 shadow-2xs flex flex-col gap-1.5 ${
        broken ? 'border-red-300 bg-red-50/40' : img.is_primary ? 'border-orange-300' : 'border-gray-200'
      }`}
      title={img.health_error || undefined}
    >
      <div className="relative h-20 w-full rounded-lg overflow-hidden bg-gray-50">
        <img
          src={imageUrl(img.path, productName || 'product')}
          alt={img.alt || productName || ''}
          onError={() => setLoadFailed(true)}
          className="h-full w-full object-cover"
        />
        {img.is_primary && (
          <span className="absolute top-1 left-1 bg-orange-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
            Primary
          </span>
        )}
        {broken && (
          <span className="absolute bottom-1 left-1 bg-red-600 text-white text-[9px] font-bold px-1.5 py-0.5 rounded">
            Broken
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-1">
        {!img.is_primary && !broken ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onSetPrimary(img.id)}
            className="flex-1 rounded-lg border border-orange-200 bg-orange-50 px-1.5 py-1 text-[10px] font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
          >
            Set primary
          </button>
        ) : (
          <span className="text-[10px] font-medium text-gray-500 px-1 truncate">
            {broken ? (img.health_status === 'missing_file' ? 'Missing' : 'Dead URL') : 'Default'}
          </span>
        )}
        {canDelete && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onDelete(img.id)}
            aria-label="Remove existing image"
            className="h-7 w-7 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 flex items-center justify-center shrink-0 disabled:opacity-50 cursor-pointer"
            title="Remove existing image"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}

const inputClass = 'w-full border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300';
const checkboxClass = 'h-4 w-4 accent-orange-500 rounded';

const COLOR_PRESETS = [
  { name: 'Black', hex: '#000000' },
  { name: 'White', hex: '#ffffff' },
  { name: 'Red', hex: '#e11d48' },
  { name: 'Blue', hex: '#2563eb' },
  { name: 'Navy', hex: '#1e3a8a' },
  { name: 'Green', hex: '#16a34a' },
  { name: 'Emerald', hex: '#059669' },
  { name: 'Pink', hex: '#ec4899' },
  { name: 'Purple', hex: '#7c3aed' },
  { name: 'Yellow', hex: '#eab308' },
  { name: 'Orange', hex: '#f97316' },
  { name: 'Gold', hex: '#d97706' },
  { name: 'Brown', hex: '#78350f' },
  { name: 'Grey', hex: '#64748b' },
];

const SIZE_PRESETS = ['S', 'M', 'L', 'XL', 'XXL', '3XL', '30', '32', '34', '36', '38', '40', '42'];

function objectPreview(file) {
  return typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : '';
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export default function ProductForm({
  product,
  categories = [],
  suppliers = [],
  assignment = { locked: false, stock_source: 'Local inventory' },
  canManageSuppliers = false,
  canViewSuppliers = false,
  canViewImportedProducts = false,
  canViewSupplierProducts = false,
  canDelete = false,
  canConfigureSku = false,
  canConfigureVariants = false,
  canViewReviews = false,
  canViewSettings = false,
  variantPresets = null,
  skuConfig = { enabled: false, components: [], separator: '-', case: 'upper' },
  isDuplicate = false,
  maxVideoUploadMb = 20,
  pricing = { linked: false, mode: 'manual' },
  returnTo = '/admin/products',
}) {
  const colorPresets = Array.isArray(variantPresets?.colors) ? variantPresets.colors : COLOR_PRESETS;
  const sizePresets = Array.isArray(variantPresets?.sizes) ? variantPresets.sizes : SIZE_PRESETS;
  const customTemplates = Array.isArray(variantPresets?.custom_templates) ? variantPresets.custom_templates : [];
  const isEdit = !!product.id;
  const [galleryImages, setGalleryImages] = useState(product.images || []);
  const brokenImagesCount = galleryImages.filter(img => img.is_broken).length;
  const [submitting, setSubmitting] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [supplierOptions, setSupplierOptions] = useState(suppliers);
  const [supplierFilter, setSupplierFilter] = useState('');
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [queuedImages, setQueuedImages] = useState([]);
  const [uploadNotice, setUploadNotice] = useState('');
  const [uploadStatus, setUploadStatus] = useState('');
  const [serverError, setServerError] = useState('');
  const [makeUploadedPrimary, setMakeUploadedPrimary] = useState(brokenImagesCount > 0 || (product.images || []).length === 0);
  const [replaceBrokenImages, setReplaceBrokenImages] = useState(brokenImagesCount > 0);
  const [currentVideoPath, setCurrentVideoPath] = useState(product.video_path || '');
  const [currentVideoUrl, setCurrentVideoUrl] = useState(
    product.video_url || (product.video_path ? imageUrl(product.video_path, product?.name || 'video') : '')
  );
  const [queuedVideoFile, setQueuedVideoFile] = useState(null);
  const [queuedVideoPreview, setQueuedVideoPreview] = useState('');
  const [removeExistingVideo, setRemoveExistingVideo] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [videoNotice, setVideoNotice] = useState('');
  const [videoStatus, setVideoStatus] = useState('');
  const [showYoutubePreview, setShowYoutubePreview] = useState(false);
  const [showFacebookPreview, setShowFacebookPreview] = useState(false);
  const activeSaveRef = useRef(false);

  useEffect(() => {
    setGalleryImages(product.images || []);
    setCurrentVideoPath(product.video_path || '');
    setCurrentVideoUrl(
      product.video_url || (product.video_path ? imageUrl(product.video_path, product?.name || 'video') : '')
    );
    setRemoveExistingVideo(false);
  }, [product.images, product.video_path, product.video_url, product.name]);

  useEffect(() => {
    return () => {
      if (queuedVideoPreview && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(queuedVideoPreview);
      }
    };
  }, [queuedVideoPreview]);

  useEffect(() => {
    if (typeof router?.on !== 'function') return undefined;
    const describeHttpStatus = status => {
      if (status === 413) return 'Upload failed (HTTP 413): Selected file(s) exceed server upload limit. Try a smaller image under 2 MB.';
      if (status === 419) return 'Session expired (HTTP 419): Please refresh the page and try again.';
      if (status === 403) return 'Permission denied (HTTP 403): You do not have permission to edit product images.';
      if (status === 502 || status === 503 || status === 504) return `Server timeout/unavailable (HTTP ${status}): Please retry with smaller or fewer images.`;
      if (status >= 500) return `Server error (HTTP ${status}) while saving product changes or images. Check upload folder permissions / PHP memory or try a smaller JPG/WebP image.`;
      return `Unexpected server response (HTTP ${status}). Please try again.`;
    };
    const offInvalid = router.on('invalid', event => {
      if (!activeSaveRef.current) return;
      event.preventDefault();
      activeSaveRef.current = false;
      setSubmitting(false);
      const status = Number(event?.detail?.response?.status || 500);
      const message = describeHttpStatus(status);
      setServerError(message);
      setUploadNotice(message);
    });
    const offException = router.on('exception', () => {
      if (!activeSaveRef.current) return;
      activeSaveRef.current = false;
      setSubmitting(false);
      const message = 'Network error or interrupted upload before the server responded. Please retry.';
      setServerError(message);
      setUploadNotice(message);
    });
    return () => {
      offInvalid?.();
      offException?.();
    };
  }, []);

  const existingVariants = product.variants || [];
  const existingCustomGroups = product.custom_variant_groups || [];

  const [productType, setProductType] = useState(
    existingVariants.length > 0 || existingCustomGroups.length > 0 ? 'variable' : 'simple'
  );

  const { data, setData, processing, errors, setError, clearErrors } = useForm({
    category_id: product.category_id || '',
    supplier_id: product.supplier_id || '',
    external_product_id: assignment.external_product_id || '',
    supplier_product_code: assignment.external_product_code || '',
    source_type: product.source_type || 'manual',
    purchase_price: product.purchase_price ?? '',
    name: product.name || '',
    slug: product.slug || '',
    sku: product.sku || '',
    brand: product.brand || '',
    short_description: product.short_description || '',
    description: product.description || '',
    ...pricingValues(product, pricing),
    stock_quantity: product.stock_quantity ?? 0,
    allow_backorder: product.allow_backorder ?? false,
    unit: product.unit || '',
    is_published: product.is_published ?? true,
    is_featured: product.is_featured ?? false,
    is_new_arrival: product.is_new_arrival ?? false,
    is_best_seller: product.is_best_seller ?? false,
    is_flash_sale: product.is_flash_sale ?? false,
    is_free_shipping: product.is_free_shipping ?? false,
    meta_title: product.meta_title || '',
    meta_description: product.meta_description || '',
    meta_keywords: product.meta_keywords || '',
    youtube_video_url: product.youtube_video_url || '',
    facebook_video_url: product.facebook_video_url || '',
    images: [],
  });

  const mapExistingVariant = (v, withColor = false) => ({
    id: v.id,
    value: v.value || '',
    ...(withColor ? { color_code: v.color_code || '#000000' } : {}),
    price_delta: v.price_delta || 0,
    stock: v.stock || 0,
    image_path: v.image_path || '',
    image_file: null,
    image_preview: v.image_path ? imageUrl(v.image_path, v.value || product?.name || 'variant') : '',
  });

  const [colors, setColors] = useState(existingVariants.filter(v => v.type === 'Color').map(v => mapExistingVariant(v, true)));
  const [sizes, setSizes] = useState(existingVariants.filter(v => v.type === 'Size').map(v => mapExistingVariant(v)));
  const [customGroups, setCustomGroups] = useState(
    existingCustomGroups.map(g => ({
      name: g.name || '',
      options: (g.options || []).map(opt => mapExistingVariant(opt)),
    }))
  );
  const [specs, setSpecs] = useState(Array.isArray(product.specifications) ? product.specifications : []);

  const pricingInvalid = data.pricing_mode === 'auto' ? !pricing.suggested : pricingConflicts(data).length > 0;
  const saveBlocked = processing || submitting || pricingInvalid || assignment.conflict;
  const customerPrice = data.sale_price !== '' && data.sale_price != null ? Number(data.sale_price) : Number(data.regular_price || 0);
  const manualMargin =
    !assignment.locked && data.purchase_price !== '' && data.purchase_price != null && Number.isFinite(Number(data.purchase_price))
      ? customerPrice - Number(data.purchase_price)
      : null;
  const manualMarginPct =
    manualMargin !== null && customerPrice > 0 ? Math.round((manualMargin / customerPrice) * 100) : null;

  const variantStockSum =
    colors.filter(c => String(c.value || '').trim() !== '').reduce((sum, c) => sum + Math.max(0, Number(c.stock || 0)), 0) +
    sizes.filter(s => String(s.value || '').trim() !== '').reduce((sum, s) => sum + Math.max(0, Number(s.stock || 0)), 0) +
    customGroups.reduce(
      (groupSum, g) =>
        groupSum + g.options.filter(o => String(o.value || '').trim() !== '').reduce((sum, o) => sum + Math.max(0, Number(o.stock || 0)), 0),
      0
    );

  const visibleSuppliers = supplierOptions.filter(supplier => {
    const allowed = supplier.is_active || String(supplier.id) === String(data.supplier_id);
    if (!allowed) return false;
    const term = supplierFilter.trim().toLowerCase();
    if (!term) return true;
    return (
      String(supplier.name || '').toLowerCase().includes(term) ||
      String(supplier.supplier_code || '').toLowerCase().includes(term)
    );
  });

  const appendVariantPayload = async (formData, prefix, row, defaultName, includeColor = false) => {
    if (row.id) {
      formData.append(`${prefix}[id]`, row.id);
    }
    formData.append(`${prefix}[value]`, row.value || '');
    if (includeColor) {
      formData.append(`${prefix}[color_code]`, row.color_code || '');
    }
    formData.append(`${prefix}[price_delta]`, row.price_delta || 0);
    formData.append(`${prefix}[stock]`, row.stock || 0);
    if (row.image_file) {
      const prepared = await optimizeImageUpload(row.image_file);
      formData.append(`${prefix}[image_b64]`, prepared.b64);
      formData.append(`${prefix}[image_name]`, prepared.name || defaultName);
    } else if (row.image_path) {
      formData.append(`${prefix}[image_path]`, row.image_path);
    }
  };

  const submit = async (e, forcedAction = null) => {
    if (e?.preventDefault) e.preventDefault();
    if (pricingInvalid || assignment.conflict) return;
    const saveAction = forcedAction || e?.nativeEvent?.submitter?.dataset?.saveAction || 'save';
    clearErrors();
    setUploadNotice('');
    setUploadStatus('');
    setServerError('');
    setSubmitting(true);
    try {
      const formData = new FormData();
      Object.entries(data).forEach(([k, v]) => {
        if (k === 'images') return;
        if (typeof v === 'boolean') formData.append(k, v ? '1' : '0');
        else formData.append(k, v ?? '');
      });

      formData.append('product_type', productType);
      formData.append('save_action', saveAction);
      formData.append('make_uploaded_primary', makeUploadedPrimary ? '1' : '0');
      formData.append('replace_broken_images', replaceBrokenImages ? '1' : '0');

      const uploadList = queuedImages.length ? queuedImages.map(item => item.file) : Array.from(data.images || []);
      let encodedPayloadBytes = 0;
      for (let i = 0; i < uploadList.length; i++) {
        const file = uploadList[i];
        const prepared = await optimizeImageUpload(file);
        encodedPayloadBytes += prepared.b64.length;
        formData.append('images_b64[]', prepared.b64);
        formData.append('images_name[]', prepared.name || `image_${i}.jpg`);
      }

      if (encodedPayloadBytes > 7.5 * 1024 * 1024) {
        setUploadNotice('Selected images exceed the 7.5 MB single-request upload limit. Upload fewer images per save to avoid server timeout.');
        setSubmitting(false);
        return;
      }

      if (productType === 'variable') {
        for (let i = 0; i < colors.length; i++) {
          await appendVariantPayload(formData, `color_variants[${i}]`, colors[i], `color_${i}.jpg`, true);
        }
        for (let i = 0; i < sizes.length; i++) {
          await appendVariantPayload(formData, `size_variants[${i}]`, sizes[i], `size_${i}.jpg`);
        }
        for (let g = 0; g < customGroups.length; g++) {
          const grp = customGroups[g];
          formData.append(`custom_variant_groups[${g}][name]`, grp.name || '');
          const opts = grp.options || [];
          for (let o = 0; o < opts.length; o++) {
            await appendVariantPayload(formData, `custom_variant_groups[${g}][options][${o}]`, opts[o], `custom_${g}_${o}.jpg`);
          }
        }
      }

      specs.forEach((s, i) => {
        formData.append(`spec_labels[${i}]`, s.label || '');
        formData.append(`spec_values[${i}]`, s.value || '');
      });

      if (queuedVideoFile) {
        formData.append('video', queuedVideoFile);
      } else if (removeExistingVideo && isEdit && canDelete) {
        formData.append('remove_video', '1');
      }

      const options = {
        forceFormData: true,
        onFinish: () => {
          activeSaveRef.current = false;
          setSubmitting(false);
        },
        onError: validationErrors => {
          setError(validationErrors);
          const variantErr = Object.entries(validationErrors || {}).find(([field]) =>
            /^(color_variants|size_variants|weight_variants|custom_variant_groups)/.test(field)
          )?.[1];
          const videoErr = validationErrors?.video || validationErrors?.youtube_video_url || validationErrors?.facebook_video_url || '';
          const specific = validationErrors?.images || validationErrors?.['images.0'] || validationErrors?.variant_image || variantErr || '';
          if (videoErr) {
            setVideoNotice(videoErr);
            setServerError(videoErr);
          }
          if (specific) {
            setUploadNotice(specific);
            setServerError(specific);
          }
          setSubmitting(false);
        },
        onSuccess: page => {
          const nextProduct = page?.props?.product || {};
          const nextImages = nextProduct.images || [];
          const nextBroken = nextImages.filter(img => img.is_broken).length;
          setGalleryImages(nextImages);
          setQueuedImages([]);
          setUploadNotice('');
          setServerError('');
          setCurrentVideoPath(nextProduct.video_path || '');
          setCurrentVideoUrl(
            nextProduct.video_url || (nextProduct.video_path ? imageUrl(nextProduct.video_path, nextProduct.name || 'video') : '')
          );
          setQueuedVideoFile(null);
          setQueuedVideoPreview('');
          setRemoveExistingVideo(false);
          setVideoNotice('');
          setMakeUploadedPrimary(nextBroken > 0 || nextImages.length === 0);
          setReplaceBrokenImages(nextBroken > 0);
          setData(current => ({
            ...current,
            images: [],
            youtube_video_url: nextProduct.youtube_video_url ?? current.youtube_video_url,
            facebook_video_url: nextProduct.facebook_video_url ?? current.facebook_video_url,
            ...pricingValues(nextProduct, page?.props?.pricing),
            ...(page?.props?.assignment
              ? {
                  external_product_id: page.props.assignment.external_product_id ?? current.external_product_id,
                  supplier_product_code: page.props.assignment.external_product_code ?? current.supplier_product_code,
                }
              : {}),
          }));
        },
      };

      formData.append('return_to', returnTo);
      activeSaveRef.current = true;
      if (isEdit) {
        formData.append('_method', 'PUT');
        router.post(`/admin/products/${product.id}`, formData, options);
      } else {
        router.post('/admin/products', formData, options);
      }
    } catch (err) {
      activeSaveRef.current = false;
      setSubmitting(false);
      setError('images', err?.message || 'Unable to process the selected image file. Try a smaller JPG, PNG, or WebP.');
    }
  };

  const uploadGalleryOnly = async () => {
    if (!isEdit || uploadingImages) return;
    const uploadList = queuedImages.length ? queuedImages.map(item => item.file) : Array.from(data.images || []);
    if (uploadList.length === 0) {
      setUploadNotice('Please select at least one image before clicking Upload.');
      return;
    }

    clearErrors('images');
    setUploadNotice('');
    setUploadStatus('');
    setServerError('');
    setUploadingImages(true);

    try {
      const formData = new FormData();
      formData.append('make_uploaded_primary', makeUploadedPrimary ? '1' : '0');
      formData.append('replace_broken_images', replaceBrokenImages ? '1' : '0');
      let encodedBytes = 0;
      for (let i = 0; i < uploadList.length; i++) {
        const prepared = await optimizeImageUpload(uploadList[i]);
        encodedBytes += prepared.b64.length;
        formData.append('images_b64[]', prepared.b64);
        formData.append('images_name[]', prepared.name || `image_${i}.jpg`);
      }

      if (encodedBytes > 7.5 * 1024 * 1024) {
        setUploadNotice('Selected images exceed the 7.5 MB single-request upload limit. Upload fewer images at once.');
        setUploadingImages(false);
        return;
      }

      const csrfToken =
        typeof document !== 'undefined'
          ? document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
          : '';

      const res = await fetch(`/admin/products/${product.id}/images`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {}),
        },
        body: formData,
      });

      let payload = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }

      if (!res.ok) {
        const firstValidationError = payload?.errors ? Object.values(payload.errors).flat()[0] : '';
        const msg =
          firstValidationError ||
          payload?.message ||
          (res.status === 413
            ? 'Upload failed (HTTP 413): File payload exceeded server limit. Try a smaller JPG/WebP image.'
            : res.status === 419
              ? 'Session expired (HTTP 419): Refresh the page and try again.'
              : `Image upload failed (HTTP ${res.status}). Check file size/format and server folder permissions.`);
        setUploadNotice(msg);
        setServerError(msg);
        return;
      }

      const nextImages = Array.isArray(payload?.images) ? payload.images : galleryImages;
      const nextBroken = nextImages.filter(img => img.is_broken).length;
      setGalleryImages(nextImages);
      setQueuedImages([]);
      setData('images', []);
      setMakeUploadedPrimary(nextBroken > 0 || nextImages.length === 0);
      setReplaceBrokenImages(nextBroken > 0);
      setUploadStatus(payload?.message || 'Image(s) uploaded successfully.');
    } catch (err) {
      const msg = err?.message || 'Network or browser error while uploading image(s). Please retry.';
      setUploadNotice(msg);
      setServerError(msg);
    } finally {
      setUploadingImages(false);
    }
  };

  const parsedYoutubeId = extractYoutubeId(data.youtube_video_url);
  const parsedFacebookVideo = parseFacebookVideo(data.facebook_video_url, false);
  const attachedVideoLabels = [
    parsedYoutubeId ? 'YouTube' : null,
    parsedFacebookVideo ? (parsedFacebookVideo.isReel ? 'FB Reel' : 'Facebook') : null,
    queuedVideoFile ? 'Video queued' : (currentVideoUrl && !removeExistingVideo ? 'Video' : null),
  ].filter(Boolean);
  const safeMaxVideoMb = Math.max(1, Number(maxVideoUploadMb) || 20);

  const pickVideoFile = file => {
    setVideoNotice('');
    setVideoStatus('');
    clearErrors('video');
    if (!file) return;

    const lowerName = String(file.name || '').toLowerCase();
    const mime = String(file.type || '').toLowerCase();
    const validExt = lowerName.endsWith('.mp4') || lowerName.endsWith('.webm');
    const validMime = !mime || mime === 'video/mp4' || mime === 'video/webm' || mime === 'application/mp4' || mime === 'video/x-m4v';
    if (!validExt || !validMime) {
      setVideoNotice('Only MP4 (.mp4) and WebM (.webm) product videos are supported.');
      return;
    }

    if ((file.size || 0) > safeMaxVideoMb * 1024 * 1024) {
      setVideoNotice(`Selected video (${Math.ceil((file.size || 0) / (1024 * 1024))} MB) exceeds the ${safeMaxVideoMb} MB server limit. Compress the video or paste a YouTube link instead.`);
      return;
    }

    setQueuedVideoFile(file);
    setQueuedVideoPreview(objectPreview(file));
    setRemoveExistingVideo(false);
  };

  const uploadVideoOnly = async () => {
    if (!isEdit || uploadingVideo) return;
    if (!queuedVideoFile) {
      setVideoNotice('Please choose an MP4 or WebM video before uploading.');
      return;
    }

    clearErrors('video');
    setVideoNotice('');
    setVideoStatus('');
    setServerError('');
    setUploadingVideo(true);

    try {
      const formData = new FormData();
      formData.append('video', queuedVideoFile);
      const csrfToken =
        typeof document !== 'undefined'
          ? document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
          : '';

      const res = await fetch(`/admin/products/${product.id}/video`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...(csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {}),
        },
        body: formData,
      });

      let payload = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }

      if (!res.ok) {
        const firstValidationError = payload?.errors ? Object.values(payload.errors).flat()[0] : '';
        const msg =
          firstValidationError ||
          payload?.message ||
          (res.status === 413
            ? `Upload failed (HTTP 413): Video exceeds server limit (${safeMaxVideoMb} MB). Compress the video or use a YouTube link.`
            : res.status === 419
              ? 'Session expired (HTTP 419): Refresh the page and retry.'
              : res.status === 403
                ? 'Permission denied (HTTP 403): You do not have permission to upload product videos.'
                : `Video upload failed (HTTP ${res.status}). Check file size/format and server folder permissions.`);
        setVideoNotice(msg);
        setServerError(msg);
        return;
      }

      setCurrentVideoPath(payload?.video_path || '');
      setCurrentVideoUrl(payload?.video_url || '');
      setQueuedVideoFile(null);
      setQueuedVideoPreview('');
      setRemoveExistingVideo(false);
      setVideoStatus(payload?.message || 'Product video uploaded and saved.');
    } catch (err) {
      const msg = err?.message || 'Network or browser error while uploading video. Please retry.';
      setVideoNotice(msg);
      setServerError(msg);
    } finally {
      setUploadingVideo(false);
    }
  };

  const removeExistingVideoNow = async () => {
    if (!isEdit || !canDelete || uploadingVideo) return;

    const performDelete = async () => {
      clearErrors('video');
      setVideoNotice('');
      setVideoStatus('');
      setServerError('');
      setUploadingVideo(true);

      try {
        const csrfToken =
          typeof document !== 'undefined'
            ? document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || ''
            : '';

        const res = await fetch(`/admin/products/${product.id}/video`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: {
            Accept: 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(csrfToken ? { 'X-CSRF-TOKEN': csrfToken } : {}),
          },
        });

        let payload = null;
        try {
          payload = await res.json();
        } catch {
          payload = null;
        }

        if (!res.ok) {
          const msg = payload?.message || `Unable to remove video (HTTP ${res.status}).`;
          setVideoNotice(msg);
          setServerError(msg);
          return;
        }

        setCurrentVideoPath('');
        setCurrentVideoUrl('');
        setRemoveExistingVideo(false);
        setVideoStatus(payload?.message || 'Product video removed.');
      } catch (err) {
        setVideoNotice(err?.message || 'Network error while removing product video.');
      } finally {
        setUploadingVideo(false);
      }
    };

    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm('Remove the uploaded product video file from this product?', performDelete);
    } else {
      await performDelete();
    }
  };

  // Gallery upload queue handlers
  const appendGalleryFiles = fileList => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const tooLarge = incoming.filter(file => (file.size || 0) > 10 * 1024 * 1024);
    const accepted = incoming.filter(file => (file.size || 0) <= 10 * 1024 * 1024);
    if (tooLarge.length > 0) {
      setUploadNotice(`Skipped ${tooLarge.length} file(s) over 10 MB. Upload images under 10 MB.`);
    } else {
      setUploadNotice('');
    }
    if (!accepted.length) return;
    setQueuedImages(prev => {
      const next = [...prev, ...accepted.map(file => ({ file, preview: objectPreview(file), name: file.name, size: file.size }))].slice(0, 20);
      setData('images', next.map(item => item.file));
      return next;
    });
  };
  const removeQueuedImage = index => {
    setQueuedImages(prev => {
      const next = prev.filter((_, i) => i !== index);
      setData('images', next.map(item => item.file));
      return next;
    });
  };

  const pickVariantImage = (file, applyFn) => {
    if (!file) return;
    if ((file.size || 0) > 10 * 1024 * 1024) {
      setUploadNotice('Variant image exceeds the 10 MB upload limit. Use an image under 10 MB.');
      return;
    }
    setUploadNotice('');
    applyFn(file);
  };

  // Variant Handlers
  const addColor = (presetName = '', presetHex = '#000000') => {
    if (presetName && colors.some(c => c.value.toLowerCase() === presetName.toLowerCase())) return;
    setColors(prev => [...prev, { value: presetName, color_code: presetHex, price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }]);
  };
  const addAllPresetColors = () => {
    setColors(prev => {
      const existing = new Set(prev.map(c => String(c.value || '').trim().toLowerCase()));
      const additions = colorPresets
        .filter(p => p?.name && !existing.has(String(p.name).trim().toLowerCase()))
        .map(p => ({ value: p.name, color_code: p.hex || '#000000', price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }));
      return [...prev, ...additions];
    });
  };
  const addSize = (val = '') => {
    if (val && sizes.some(s => s.value.toLowerCase() === val.toLowerCase())) return;
    setSizes(prev => [...prev, { value: val, price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }]);
  };
  const addAllPresetSizes = () => {
    setSizes(prev => {
      const existing = new Set(prev.map(s => String(s.value || '').trim().toLowerCase()));
      const additions = sizePresets
        .filter(sz => sz && !existing.has(String(sz).trim().toLowerCase()))
        .map(sz => ({ value: sz, price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }));
      return [...prev, ...additions];
    });
  };
  const addCustomTemplateGroup = template => {
    const groupName = String(template?.name || '').trim();
    if (!groupName) return;
    setCustomGroups(prev => {
      if (prev.some(g => String(g.name || '').trim().toLowerCase() === groupName.toLowerCase())) return prev;
      const options = (template.options || []).length
        ? template.options.map(opt => ({ value: opt, price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }))
        : [{ value: '', price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }];
      return [...prev, { name: groupName, options }];
    });
  };
  const switchToSimpleProduct = () => {
    if (colors.length === 0 && sizes.length === 0 && customGroups.length === 0) {
      setProductType('simple');
      return;
    }
    const clearAndSwitch = () => {
      setColors([]);
      setSizes([]);
      setCustomGroups([]);
      setProductType('simple');
    };
    if (typeof window !== 'undefined' && typeof window.showConfirm === 'function') {
      window.showConfirm(
        'Switching to Simple Product will clear Color, Size, and Custom Variant options when saved. Continue?',
        clearAndSwitch
      );
    } else {
      clearAndSwitch();
    }
  };
  const updateList = (setter, index, patch) => setter(prev => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  const addCustomGroup = () => {
    setCustomGroups(prev => [...prev, { name: '', options: [{ value: '', price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }] }]);
  };
  const updateCustomOption = (gIdx, optIdx, patch) => {
    setCustomGroups(prev =>
      prev.map((g, gi) =>
        gi === gIdx ? { ...g, options: g.options.map((opt, oi) => (oi === optIdx ? { ...opt, ...patch } : opt)) } : g
      )
    );
  };

  // Specs Handlers
  const addSpec = () => setSpecs(prev => [...prev, { label: '', value: '' }]);
  const removeSpec = i => setSpecs(prev => prev.filter((_, idx) => idx !== i));
  const updateSpec = (i, field, val) => setSpecs(prev => prev.map((s, idx) => (idx === i ? { ...s, [field]: val } : s)));

  const handleDeleteImage = imageId => {
    window.showConfirm('Remove this image?', () => {
      router.delete(`/admin/products/${product.id}/images/${imageId}`, { preserveScroll: true });
    });
  };

  const handleSetPrimaryImage = imageId => {
    router.patch(`/admin/products/${product.id}/images/${imageId}/primary`, {}, { preserveScroll: true });
  };

  const autoFillSeo = () => {
    const selectedCategory = categories.find(c => String(c.id) === String(data.category_id));
    const title = [data.name?.trim(), data.brand?.trim()].filter(Boolean).join(' — ').slice(0, 65);
    const plain = stripHtml(data.short_description) || stripHtml(data.description);
    const fallbackDesc = `${data.name?.trim() || 'Product'}${selectedCategory ? ` in ${selectedCategory.name}` : ''}. Order online with fast home delivery.`;
    const desc = (plain || fallbackDesc).slice(0, 160);
    const keywords = [data.name?.trim(), data.brand?.trim(), selectedCategory?.name].filter(Boolean).join(', ');
    setData(current => ({
      ...current,
      meta_title: current.meta_title?.trim() ? current.meta_title : title,
      meta_description: current.meta_description?.trim() ? current.meta_description : desc,
      meta_keywords: current.meta_keywords?.trim() ? current.meta_keywords : keywords,
    }));
  };

  const errorEntries = Object.entries(errors || {});
  const totalImagesCount = galleryImages.length + queuedImages.length;
  const hasAnyVideo = Boolean(
    parsedYoutubeId || parsedFacebookVideo || queuedVideoFile || (currentVideoUrl && !removeExistingVideo),
  );
  const readiness = [
    ['Product name', Boolean(String(data.name || '').trim())],
    ['Category', Boolean(data.category_id)],
    ['Valid pricing', !pricingInvalid],
    ['Images', totalImagesCount > 0],
    ['Video', hasAnyVideo, 'Uploaded MP4/WebM video, YouTube link, or Facebook Video/Reel URL'],
    ['SEO tags', Boolean(String(data.meta_title || '').trim() && String(data.meta_description || '').trim())],
  ];

  const skuPatternPreview = skuConfig.enabled
    ? `Auto-SKU active (${(skuConfig.components || []).join(skuConfig.separator ?? '-') || 'custom'}). Leave blank to auto-generate on save.`
    : 'Leave blank on new products to save without auto-SKU, or enter your own code.';

  return (
    <>
      <Head title={isEdit ? `Edit: ${product.name}` : 'Add Product'} />
      <AdminLayout title={isEdit ? 'Edit Product' : 'Add Product'}>
        <form onSubmit={e => submit(e)} className="max-w-6xl space-y-5 pb-24 lg:pb-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <a href={returnTo} className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1 w-fit">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M19 12H5M12 5l-7 7 7 7" />
              </svg>
              Products
            </a>
            {isEdit && (canViewReviews || (product.is_published && product.url_key)) && (
              <div className="flex flex-wrap items-center gap-4">
                {canViewReviews && product.id && (
                  <a
                    href={`/admin/reviews?product_id=${product.id}&status=all`}
                    className="text-xs font-semibold text-slate-600 hover:text-orange-600"
                  >
                    Customer reviews ({Number(product.reviews_count || 0)}) →
                  </a>
                )}
                {product.is_published && product.url_key && (
                  <a
                    href={`/product/${product.url_key}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-orange-600 hover:text-orange-700"
                  >
                    View on storefront ↗
                  </a>
                )}
              </div>
            )}
          </div>

          {isDuplicate && (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-xs text-blue-900">
              Duplicating existing product: SKU, slug, stock quantities, and gallery images were cleared, and visibility defaults to Draft.
            </div>
          )}

          {serverError && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 flex items-start justify-between gap-3">
              <span className="break-words">{serverError}</span>
              <button
                type="button"
                onClick={() => setServerError('')}
                className="text-xs font-semibold text-red-600 hover:underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {errorEntries.length > 0 && (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-700 space-y-1">
              <p className="font-semibold text-sm text-red-800">Please fix {errorEntries.length} validation error(s) before saving:</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {errorEntries.map(([field, msg]) => (
                  <li key={field}>{Array.isArray(msg) ? msg[0] : msg}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 space-y-5">
              {/* 1. Basic info */}
              <FormSection title="Basic Information">
                <div className="space-y-4">
                  <Field label="Product Name" required error={errors.name}>
                    <input
                      value={data.name}
                      onChange={e => setData('name', e.target.value)}
                      className={inputClass}
                      required
                      placeholder="e.g. Premium Cotton Casual Shirt"
                    />
                  </Field>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Slug (URL)" error={errors.slug} hint="Automatically shortened. Existing links keep working after changes.">
                      <input value={data.slug} onChange={e => setData('slug', e.target.value)} className={inputClass} placeholder="auto-generated" />
                    </Field>
                    <Field
                      label="SKU"
                      error={errors.sku}
                      hint={
                        <>
                          {skuPatternPreview}{' '}
                          {canConfigureSku && (
                            <a href="/admin/sku-configuration" target="_blank" rel="noreferrer" className="text-orange-600 underline">
                              Configure ↗
                            </a>
                          )}
                        </>
                      }
                    >
                      <input value={data.sku} onChange={e => setData('sku', e.target.value)} className={inputClass} placeholder="Automatic when configured" />
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field label="Brand" error={errors.brand}>
                      <input value={data.brand} onChange={e => setData('brand', e.target.value)} className={inputClass} placeholder="e.g. Nike, Apple, Local" />
                    </Field>
                    <Field label="Category" required error={errors.category_id}>
                      <CategoryPicker categories={categories} value={data.category_id} onChange={value => setData('category_id', value)} className={inputClass} />
                    </Field>
                  </div>
                  <Field label="Short Highlights / Short Description" error={errors.short_description}>
                    <RichTextEditor
                      value={data.short_description}
                      onChange={val => setData('short_description', val)}
                      placeholder="Write short product highlights with bold, bullet points, and formatting..."
                      minHeight="120px"
                    />
                  </Field>
                  <Field label="Full Description" error={errors.description}>
                    <RichTextEditor
                      value={data.description}
                      onChange={val => setData('description', val)}
                      placeholder="Write rich product description with alignment, headings, images, and formatting..."
                      minHeight="220px"
                    />
                  </Field>
                </div>
              </FormSection>

              <FormSection title="Source & Supplier">
                {assignment.conflict && (
                  <p role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-700">
                    Supplier ownership conflicts with an external mapping. Review and relink the product in Dropshipping before saving.
                  </p>
                )}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Product source" error={errors.source_type}>
                    <select
                      aria-label="Product source"
                      value={data.source_type}
                      disabled={assignment.locked}
                      onChange={e => setData('source_type', e.target.value)}
                      className={`${inputClass} bg-white disabled:bg-gray-50`}
                    >
                      <option value="manual">Manual</option>
                      <option value="other">Other</option>
                      {assignment.locked && <option value="dropshipping">Dropshipping</option>}
                    </select>
                    <p className="mt-1.5 text-xs text-gray-500">
                      {assignment.locked ? 'Assigned automatically by the integration.' : 'Choosing a supplier does not change the product source.'}
                    </p>
                  </Field>
                  <Field label="Supplier" error={errors.supplier_id}>
                    {!assignment.locked && supplierOptions.length > 5 && (
                      <input
                        type="search"
                        aria-label="Filter suppliers"
                        value={supplierFilter}
                        onChange={e => setSupplierFilter(e.target.value)}
                        placeholder="Filter suppliers by name or code…"
                        className="mb-2 w-full rounded-xl border border-gray-200 bg-gray-50/70 px-3 py-2 text-xs focus:bg-white focus:outline-none focus:ring-2 focus:ring-orange-300"
                      />
                    )}
                    <select
                      aria-label="Product supplier"
                      value={data.supplier_id}
                      disabled={assignment.locked}
                      onChange={e => setData('supplier_id', e.target.value)}
                      className={`${inputClass} bg-white disabled:bg-gray-50`}
                    >
                      <option value="">Own inventory / no supplier</option>
                      {visibleSuppliers.map(supplier => (
                        <option key={supplier.id} value={supplier.id} disabled={!supplier.is_active}>
                          {supplier.name}
                          {supplier.is_active ? '' : ' (inactive)'}
                          {supplier.supplier_code ? ` / ${supplier.supplier_code}` : ''}
                        </option>
                      ))}
                    </select>
                    <div className="mt-2 flex flex-wrap gap-4 text-xs font-semibold text-orange-600">
                      {canManageSuppliers && !assignment.locked && (
                        <button type="button" onClick={() => setAddingSupplier(true)}>
                          + Add New Supplier
                        </button>
                      )}
                      {canViewSuppliers && data.supplier_id && (
                        <a href={`/admin/suppliers/${data.supplier_id}`} target="_blank" rel="noopener noreferrer">
                          View supplier
                        </a>
                      )}
                    </div>
                  </Field>
                </div>

                {(assignment.locked || assignment.has_link || Boolean(data.supplier_id)) && (
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field
                      label="Supplier code"
                      error={errors.supplier_product_code}
                      hint="Catalog / invoice code"
                    >
                      <input
                        type="text"
                        aria-label="Supplier product code"
                        maxLength={255}
                        placeholder="e.g. 6668 or vendor code"
                        value={data.supplier_product_code}
                        onChange={e => setData('supplier_product_code', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </Field>
                    <Field
                      label="External product ID"
                      error={errors.external_product_id}
                      hint={assignment.locked || assignment.has_link ? 'Integration product ID' : 'External ID (optional)'}
                    >
                      <input
                        type="text"
                        aria-label="External product ID"
                        maxLength={255}
                        placeholder="e.g. 3604"
                        value={data.external_product_id}
                        onChange={e => setData('external_product_id', e.target.value)}
                        className={`${inputClass} font-mono`}
                      />
                    </Field>
                  </div>
                )}

                <div className="mt-4 rounded-xl bg-gray-50 p-3.5 text-xs text-gray-600 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Stock source</span>
                      <p className="mt-0.5 font-medium text-gray-800">{assignment.stock_source}</p>
                    </div>
                    {(assignment.locked || assignment.has_link) && (
                      <>
                        <div>
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Integration / supplier</span>
                          <p className="mt-0.5 font-medium text-gray-800 break-words">
                            {assignment.integration || 'Linked supplier'}
                            {assignment.supplier_code ? ` (${assignment.supplier_code})` : ''}
                          </p>
                        </div>
                        <div>
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">Supplier code</span>
                          <p className="mt-0.5 font-mono font-semibold text-indigo-700 break-all">
                            {assignment.external_product_code || 'Not provided'}
                          </p>
                        </div>
                        <div>
                          <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">External product ID</span>
                          <p className="mt-0.5 font-mono font-semibold text-gray-900 break-all">
                            {assignment.external_product_id || '—'}
                          </p>
                        </div>
                      </>
                    )}
                  </div>
                  {assignment.locked && (
                    <div className="pt-2 border-t border-gray-200/80 space-y-1.5">
                      <p className="text-gray-600">Supplier changes require the validated relink action in Dropshipping.</p>
                      {(canViewImportedProducts || canViewSupplierProducts) && (
                        <div className="flex flex-wrap gap-3 font-semibold text-orange-600">
                          {canViewImportedProducts && (
                            <a
                              href={`/admin/dropshipping/imported?${[
                                assignment.supplier_id ? `supplier_id=${encodeURIComponent(String(assignment.supplier_id))}` : '',
                                data.sku || assignment.external_product_code || assignment.external_product_id
                                  ? `q=${encodeURIComponent(String(data.sku || assignment.external_product_code || assignment.external_product_id))}`
                                  : '',
                              ].filter(Boolean).join('&')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline"
                            >
                              Manage / Re-link in Dropshipping
                            </a>
                          )}
                          {canViewSupplierProducts && (
                            <a
                              href={`/admin/dropshipping/products?${[
                                assignment.supplier_id ? `supplier_id=${encodeURIComponent(String(assignment.supplier_id))}` : '',
                                assignment.external_product_code || assignment.external_product_id
                                  ? `q=${encodeURIComponent(String(assignment.external_product_code || assignment.external_product_id))}`
                                  : '',
                              ].filter(Boolean).join('&')}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:underline"
                            >
                              View in Supplier Catalog
                            </a>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {!assignment.locked && (
                  <div className="mt-4 space-y-2">
                    <Field label="Purchase / cost price" error={errors.purchase_price} hint="Optional, for internal reporting">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label="Purchase price"
                        value={data.purchase_price}
                        onChange={e => setData('purchase_price', e.target.value)}
                        className={inputClass}
                      />
                    </Field>
                    {manualMargin !== null && (
                      <p className={`text-xs font-medium ${manualMargin < 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                        Estimated unit margin: ৳{manualMargin.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                        {manualMarginPct !== null ? ` (${manualMarginPct}%)` : ''}
                        {manualMargin < 0 ? ' — Customer price is below cost!' : ''}
                      </p>
                    )}
                  </div>
                )}
              </FormSection>

              {/* 2. Product Type & Pricing / Variant Management */}
              <div id="variants" className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 sm:p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-100">
                  <div>
                    <h3 className="font-bold text-gray-900 text-base">Product Type & Pricing (প্রোডাক্ট ধরণ ও মূল্য)</h3>
                    <p className="text-xs text-gray-500 mt-0.5">
                      একক প্রোডাক্ট হলে <strong>Simple</strong>, আর সাইজ/কালার ভ্যারিয়েন্ট থাকলে <strong>Variable</strong> সিলেক্ট করুন।
                      {canConfigureVariants && (
                        <>
                          {' '}
                          <a href="/admin/variant-configuration" className="font-semibold text-orange-600 hover:underline">
                            Configure Global Color &amp; Size Presets →
                          </a>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center bg-gray-100 p-1 rounded-xl w-full sm:w-auto shrink-0">
                    <button
                      type="button"
                      onClick={switchToSimpleProduct}
                      className={`flex-1 sm:flex-none justify-center px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        productType === 'simple' ? 'bg-white text-gray-900 shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-900'
                      }`}
                    >
                      <svg className="w-3.5 h-3.5 text-orange-500 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
                      </svg>
                      <span>Simple Product (একক)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setProductType('variable')}
                      className={`flex-1 sm:flex-none justify-center px-3 sm:px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        productType === 'variable' ? 'bg-orange-500 text-white shadow-sm shadow-orange-500/20' : 'text-gray-500 hover:text-gray-900'
                      }`}
                    >
                      <svg className={`w-3.5 h-3.5 shrink-0 ${productType === 'variable' ? 'text-white' : 'text-amber-500'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16m-7 6h7" />
                      </svg>
                      <span>Variable Product (ভ্যারিয়েন্ট)</span>
                    </button>
                  </div>
                </div>

                <ProductPricingFields data={data} setData={setData} errors={errors} pricing={pricing} />

                <div className="space-y-3 rounded-2xl border border-amber-100 bg-amber-50/50 p-4">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      aria-label="Allow orders when out of stock"
                      checked={data.allow_backorder}
                      onChange={event => setData('allow_backorder', event.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded accent-orange-500"
                    />
                    <span>
                      <span className="block text-sm font-semibold text-gray-900">Allow orders when out of stock</span>
                      <span className="mt-1 block text-xs leading-relaxed text-gray-600">
                        Customers can order at zero stock and see “Available to order”. Stock quantities are hidden on the storefront while enabled. Actual inventory stays accurate, and supplier sync preserves this setting.
                      </span>
                    </span>
                  </label>
                  <p className="text-xs text-gray-500">
                    Locally received stock available: <strong className="font-mono text-gray-800">{Number(product.sourced_stock_quantity || 0).toLocaleString()}</strong>. Receive and allocate sourced items from the order details before confirming the order.
                  </p>
                  {errors.allow_backorder && (
                    <p role="alert" className="text-xs text-red-600">
                      {errors.allow_backorder}
                    </p>
                  )}
                </div>

                {productType === 'simple' ? (
                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      <Field label="Stock Quantity" required error={errors.stock_quantity} hint="Total Qty">
                        <input
                          type="number"
                          min="0"
                          value={data.stock_quantity}
                          onChange={e => setData('stock_quantity', e.target.value)}
                          onFocus={e => e.target.select()}
                          className={inputClass}
                          required
                          placeholder="0"
                        />
                      </Field>
                      <Field label="Unit" error={errors.unit} hint="e.g. pcs, pair, kg">
                        <input value={data.unit} onChange={e => setData('unit', e.target.value)} className={inputClass} placeholder="pcs, kg, box" />
                      </Field>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-6 pt-1">
                    <div className="p-4 bg-orange-50/40 border border-orange-100 rounded-2xl space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <span className="text-xs font-bold text-gray-900">Inventory & Unit (স্টক ও একক)</span>
                        <span className="text-[11px] text-gray-500">প্রতিটি ভ্যারিয়েন্টে আলাদা দাম দিতে পারেন; মোট স্টক এখান থেকে বা ভ্যারিয়েন্ট যোগফলে সেট করুন</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                        <Field label="Total Stock Quantity" error={errors.stock_quantity}>
                          <input
                            type="number"
                            min="0"
                            aria-label="Total stock quantity"
                            value={data.stock_quantity}
                            onChange={e => setData('stock_quantity', e.target.value)}
                            className={inputClass}
                            placeholder="Total stock"
                          />
                        </Field>
                        <div>
                          <label className="block text-sm font-medium text-gray-700 mb-1.5">Unit (একক)</label>
                          <input value={data.unit} onChange={e => setData('unit', e.target.value)} className={inputClass} placeholder="pcs, pair, kg" />
                        </div>
                        <button
                          type="button"
                          onClick={() => setData('stock_quantity', variantStockSum)}
                          className="rounded-xl border border-orange-200 bg-white px-3 py-2.5 text-xs font-semibold text-orange-700 hover:bg-orange-50"
                        >
                          Use variant sum ({variantStockSum})
                        </button>
                      </div>
                    </div>

                    {/* 1. Color Variants */}
                    <div className="border border-gray-100 rounded-2xl p-4 bg-gray-50/40 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span>
                            Color Variants (কালার অপশন)
                          </h4>
                          <p className="text-[11px] text-gray-500">
                            কালার পিকার দিয়ে কালার সিলেক্ট করুন এবং প্রতিটি কালারের আলাদা ছবি, দাম ও স্টক যুক্ত করুন।
                            {canConfigureVariants && (
                              <>
                                {' '}
                                <a href="/admin/variant-configuration" className="font-semibold text-orange-600 hover:underline">
                                  Manage Color Presets →
                                </a>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 self-start sm:self-auto">
                          {colorPresets.length > 0 && (
                            <button
                              type="button"
                              onClick={addAllPresetColors}
                              className="px-2.5 py-1.5 bg-white border border-gray-200 hover:border-orange-300 text-gray-600 text-xs font-semibold rounded-xl transition-all cursor-pointer"
                            >
                              + Add All ({colorPresets.length})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => addColor()}
                            className="px-3 py-1.5 bg-white border border-gray-200 hover:border-orange-400 text-gray-700 text-xs font-semibold rounded-xl transition-all cursor-pointer shadow-sm"
                          >
                            + Add Color
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap pt-1 max-h-28 overflow-y-auto pr-1">
                        <span className="text-[10.5px] text-gray-400 font-medium">Quick Add:</span>
                        {colorPresets.map(p => {
                          const alreadyAdded = colors.some(c => String(c.value || '').trim().toLowerCase() === String(p.name || '').trim().toLowerCase());
                          return (
                            <button
                              key={p.name}
                              type="button"
                              disabled={alreadyAdded}
                              onClick={() => addColor(p.name, p.hex)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 border rounded-lg text-[10.5px] font-semibold transition-colors shadow-2xs ${
                                alreadyAdded
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 cursor-default'
                                  : 'bg-white border-gray-200 hover:border-orange-400 text-gray-700 cursor-pointer'
                              }`}
                            >
                              <span className="w-2.5 h-2.5 rounded-full border border-gray-300 shrink-0" style={{ backgroundColor: p.hex }}></span>
                              <span>{alreadyAdded ? `✓ ${p.name}` : p.name}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2 pt-2">
                        {colors.map((c, i) => {
                          const rowErr =
                            errors?.[`color_variants.${i}.value`] ||
                            errors?.[`color_variants.${i}.color_code`] ||
                            errors?.[`color_variants.${i}.stock`] ||
                            errors?.[`color_variants.${i}.price_delta`] ||
                            errors?.[`color_variants.${i}.image_path`] ||
                            '';
                          return (
                            <VariantOptionRow
                              key={i}
                              option={c}
                              error={rowErr}
                              placeholder="Color name (e.g. Royal Blue)"
                              showColor
                              onColorChange={val => updateList(setColors, i, { color_code: val })}
                              onValueChange={val => updateList(setColors, i, { value: val })}
                              onPriceChange={val => updateList(setColors, i, { price_delta: val })}
                              onStockChange={val => updateList(setColors, i, { stock: val })}
                              onImageChange={file => pickVariantImage(file, f => updateList(setColors, i, { image_file: f, image_preview: objectPreview(f) }))}
                              onRemoveImage={() => updateList(setColors, i, { image_path: '', image_file: null, image_preview: '' })}
                              onDelete={() => setColors(prev => prev.filter((_, idx) => idx !== i))}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* 2. Size Variants */}
                    <div className="border border-gray-100 rounded-2xl p-4 bg-gray-50/40 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <h4 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span>
                            Size Variants (সাইজ অপশন)
                          </h4>
                          <p className="text-[11px] text-gray-500">
                            প্রোডাক্টের সাইজ (যেমন M, L, XL, 32, 42) যুক্ত করুন।
                            {canConfigureVariants && (
                              <>
                                {' '}
                                <a href="/admin/variant-configuration" className="font-semibold text-orange-600 hover:underline">
                                  Manage Size Presets →
                                </a>
                              </>
                            )}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 self-start sm:self-auto">
                          {sizePresets.length > 0 && (
                            <button
                              type="button"
                              onClick={addAllPresetSizes}
                              className="px-2.5 py-1.5 bg-white border border-gray-200 hover:border-blue-300 text-gray-600 text-xs font-semibold rounded-xl transition-all cursor-pointer"
                            >
                              + Add All ({sizePresets.length})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => addSize()}
                            className="px-3 py-1.5 bg-white border border-gray-200 hover:border-orange-400 text-gray-700 text-xs font-semibold rounded-xl transition-all cursor-pointer shadow-sm"
                          >
                            + Add Size
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap pt-1 max-h-28 overflow-y-auto pr-1">
                        <span className="text-[10.5px] text-gray-400 font-medium">Quick Add:</span>
                        {sizePresets.map(sz => {
                          const alreadyAdded = sizes.some(s => String(s.value || '').trim().toLowerCase() === String(sz || '').trim().toLowerCase());
                          return (
                            <button
                              key={sz}
                              type="button"
                              disabled={alreadyAdded}
                              onClick={() => addSize(sz)}
                              className={`px-2 py-0.5 border rounded-lg text-[10.5px] font-semibold transition-colors shadow-2xs ${
                                alreadyAdded
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700 cursor-default'
                                  : 'bg-white border-gray-200 hover:border-orange-400 text-gray-700 cursor-pointer'
                              }`}
                            >
                              {alreadyAdded ? `✓ ${sz}` : sz}
                            </button>
                          );
                        })}
                      </div>

                      <div className="space-y-2 pt-2">
                        {sizes.map((s, i) => {
                          const rowErr =
                            errors?.[`size_variants.${i}.value`] ||
                            errors?.[`size_variants.${i}.stock`] ||
                            errors?.[`size_variants.${i}.price_delta`] ||
                            errors?.[`size_variants.${i}.image_path`] ||
                            '';
                          return (
                            <VariantOptionRow
                              key={i}
                              option={s}
                              error={rowErr}
                              placeholder="Size (e.g. M, XL, 42)"
                              onValueChange={val => updateList(setSizes, i, { value: val })}
                              onPriceChange={val => updateList(setSizes, i, { price_delta: val })}
                              onStockChange={val => updateList(setSizes, i, { stock: val })}
                              onImageChange={file => pickVariantImage(file, f => updateList(setSizes, i, { image_file: f, image_preview: objectPreview(f) }))}
                              onRemoveImage={() => updateList(setSizes, i, { image_path: '', image_file: null, image_preview: '' })}
                              onDelete={() => setSizes(prev => prev.filter((_, idx) => idx !== i))}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* 3. Custom Variant Groups */}
                    <div className="space-y-4">
                      {customGroups.map((group, gIdx) => (
                        <div key={gIdx} className="border border-purple-100 rounded-2xl p-4 bg-purple-50/30 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-purple-100">
                            <div className="flex items-center gap-2 flex-1 max-w-sm">
                              <span className="w-2.5 h-2.5 rounded-full bg-purple-500 shrink-0"></span>
                              <input
                                value={group.name}
                                onChange={e => setCustomGroups(prev => prev.map((g, gi) => (gi === gIdx ? { ...g, name: e.target.value } : g)))}
                                placeholder="Variant Type Name (e.g. Storage, Pack, Material)"
                                className="w-full bg-white border border-purple-200 rounded-xl px-3 py-1.5 text-xs font-bold text-purple-950 focus:outline-none focus:ring-2 focus:ring-purple-300"
                              />
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setCustomGroups(prev =>
                                    prev.map((g, gi) =>
                                      gi === gIdx
                                        ? { ...g, options: [...g.options, { value: '', price_delta: 0, stock: 0, image_path: '', image_file: null, image_preview: '' }] }
                                        : g
                                    )
                                  )
                                }
                                className="px-2.5 py-1 bg-white border border-purple-200 hover:border-purple-400 text-purple-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
                              >
                                + Add Option
                              </button>
                              <button
                                type="button"
                                onClick={() => setCustomGroups(prev => prev.filter((_, gi) => gi !== gIdx))}
                                className="text-xs text-red-500 hover:text-red-700 font-semibold px-2 py-1 rounded hover:bg-red-50 transition-colors cursor-pointer"
                              >
                                Delete Group
                              </button>
                            </div>
                          </div>

                          <div className="space-y-2">
                            {group.options.map((opt, optIdx) => {
                              const rowErr =
                                errors?.[`custom_variant_groups.${gIdx}.options.${optIdx}.value`] ||
                                errors?.[`custom_variant_groups.${gIdx}.options.${optIdx}.stock`] ||
                                errors?.[`custom_variant_groups.${gIdx}.options.${optIdx}.price_delta`] ||
                                '';
                              return (
                                <VariantOptionRow
                                  key={optIdx}
                                  option={opt}
                                  error={rowErr}
                                  placeholder="Option Value (e.g. 128GB, Pack of 3)"
                                  accentRing="focus:ring-purple-300"
                                  accentBorder="border-purple-200"
                                  onValueChange={val => updateCustomOption(gIdx, optIdx, { value: val })}
                                  onPriceChange={val => updateCustomOption(gIdx, optIdx, { price_delta: val })}
                                  onStockChange={val => updateCustomOption(gIdx, optIdx, { stock: val })}
                                  onImageChange={file => pickVariantImage(file, f => updateCustomOption(gIdx, optIdx, { image_file: f, image_preview: objectPreview(f) }))}
                                  onRemoveImage={() => updateCustomOption(gIdx, optIdx, { image_path: '', image_file: null, image_preview: '' })}
                                  onDelete={() =>
                                    setCustomGroups(prev =>
                                      prev.map((g, gi) => (gi === gIdx ? { ...g, options: g.options.filter((_, oi) => oi !== optIdx) } : g))
                                    )
                                  }
                                />
                              );
                            })}
                          </div>
                        </div>
                      ))}

                      {customTemplates.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-purple-100 bg-purple-50/30 p-3">
                          <span className="text-[11px] font-semibold text-purple-800 mr-1">Insert template:</span>
                          {customTemplates.map(tpl => {
                            const exists = customGroups.some(g => String(g.name || '').trim().toLowerCase() === String(tpl.name || '').trim().toLowerCase());
                            return (
                              <button
                                key={tpl.name}
                                type="button"
                                disabled={exists}
                                onClick={() => addCustomTemplateGroup(tpl)}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                  exists
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700 cursor-default'
                                    : 'border-purple-200 bg-white text-purple-800 hover:border-purple-400 cursor-pointer'
                                }`}
                              >
                                {exists ? `✓ ${tpl.name}` : `+ ${tpl.name}`}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={addCustomGroup}
                        className="w-full py-3 border-2 border-dashed border-purple-200 hover:border-purple-400 text-purple-700 hover:bg-purple-50/50 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer bg-white"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M12 5v14M5 12h14" />
                        </svg>
                        + Add Custom Variant Type (যেমন: Storage, Pack, Material, Flavour)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Product Gallery Images */}
              <FormSection
                title="Product Gallery Images"
                subtitle={`${totalImagesCount} / 20 image(s) attached`}
                action={
                  queuedImages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setQueuedImages([]);
                        setData('images', []);
                      }}
                      className="text-xs font-medium text-red-600 hover:underline"
                    >
                      Clear new picks
                    </button>
                  )
                }
              >
                {brokenImagesCount > 0 && (
                  <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
                    This product has <strong>{brokenImagesCount}</strong> broken or unreachable image(s). Upload a healthy image below — it will be marked <strong>Primary</strong> and clean up the broken record cleanly.
                  </div>
                )}
                {galleryImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3 mb-4">
                    {galleryImages.map(img => (
                      <ExistingProductImageTile
                        key={img.id}
                        img={img}
                        productName={product?.name}
                        canDelete={canDelete}
                        busy={processing || submitting || uploadingImages}
                        onSetPrimary={handleSetPrimaryImage}
                        onDelete={handleDeleteImage}
                      />
                    ))}
                  </div>
                )}
                {uploadStatus && (
                  <p role="status" className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 break-words">
                    {uploadStatus}
                  </p>
                )}
                {(uploadNotice || errors.images || errors['images.0']) && (
                  <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 break-words">
                    {uploadNotice || errors.images || errors['images.0']}
                  </p>
                )}
                <label className="flex items-center gap-3 p-4 border-2 border-dashed border-gray-200 rounded-xl hover:border-orange-300 cursor-pointer transition-colors">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="2" className="shrink-0">
                    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                  </svg>
                  <span className="text-sm text-gray-500">Click to select product gallery images (auto-optimized, max 10 MB each, up to 20)</span>
                  <input type="file" multiple accept="image/*" className="hidden" onChange={e => appendGalleryFiles(e.target.files)} />
                </label>
                {queuedImages.length > 0 && isEdit && (
                  <div className="mt-3 rounded-xl border border-gray-100 bg-gray-50/80 px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-gray-700">
                    {galleryImages.length > 0 ? (
                      <div className="flex flex-wrap gap-4">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={makeUploadedPrimary}
                            onChange={e => setMakeUploadedPrimary(e.target.checked)}
                            className={checkboxClass}
                          />
                          <span>Make first uploaded image Primary</span>
                        </label>
                        {brokenImagesCount > 0 && (
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={replaceBrokenImages}
                              onChange={e => setReplaceBrokenImages(e.target.checked)}
                              className={checkboxClass}
                            />
                            <span>Remove broken image(s) after upload</span>
                          </label>
                        )}
                      </div>
                    ) : (
                      <span className="text-gray-500">First uploaded image will be saved as Primary.</span>
                    )}
                    <button
                      type="button"
                      disabled={uploadingImages || processing || submitting}
                      onClick={uploadGalleryOnly}
                      className="w-full sm:w-auto rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-60 px-3.5 py-2 text-xs font-semibold text-white transition-colors shrink-0 cursor-pointer"
                    >
                      {uploadingImages ? 'Uploading…' : `Upload selected (${queuedImages.length})`}
                    </button>
                  </div>
                )}
                {queuedImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                    {queuedImages.map((item, i) => (
                      <div key={i} className="relative rounded-xl border border-orange-100 bg-orange-50/40 p-2 flex items-center gap-2">
                        {item.preview ? (
                          <img src={item.preview} alt="" className="h-10 w-10 rounded-lg object-cover border border-orange-100 shrink-0" />
                        ) : (
                          <div className="h-10 w-10 rounded-lg bg-orange-100 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-medium text-gray-700 truncate">{item.name}</p>
                          <p className="text-[10px] text-gray-400">{Math.max(1, Math.round((item.size || 0) / 1024))} KB</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeQueuedImage(i)}
                          aria-label={`Remove ${item.name}`}
                          className="h-6 w-6 rounded-full text-gray-400 hover:bg-red-50 hover:text-red-600 flex items-center justify-center shrink-0"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </FormSection>

              {/* 3b. Product Video (YouTube, Facebook & Uploaded Video) */}
              <FormSection
                title="Product Video (YouTube, Facebook & Upload)"
                subtitle={`Optional YouTube link, Facebook Video/Reel link, and/or direct MP4/WebM upload (max ${safeMaxVideoMb} MB)`}
                action={
                  attachedVideoLabels.length > 0 && (
                    <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700">
                      {attachedVideoLabels.join(' + ')} attached
                    </span>
                  )
                }
              >
                <div className="space-y-5">
                  <div className="space-y-2.5">
                    <Field
                      label="YouTube Video URL"
                      error={errors.youtube_video_url}
                      hint="Supports watch, youtu.be, shorts, live, or embed links"
                    >
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="url"
                          inputMode="url"
                          aria-label="YouTube video URL"
                          value={data.youtube_video_url}
                          onChange={e => {
                            setData('youtube_video_url', e.target.value);
                            setShowYoutubePreview(false);
                          }}
                          placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                          className={`${inputClass} flex-1`}
                        />
                        {data.youtube_video_url && (
                          <button
                            type="button"
                            onClick={() => {
                              setData('youtube_video_url', '');
                              setShowYoutubePreview(false);
                            }}
                            className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 shrink-0 cursor-pointer"
                          >
                            Clear link
                          </button>
                        )}
                      </div>
                    </Field>

                    {String(data.youtube_video_url || '').trim() !== '' && (
                      parsedYoutubeId ? (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <span className="text-emerald-800 font-medium">
                            Valid YouTube ID: <code className="font-mono font-bold">{parsedYoutubeId}</code> (privacy-enhanced click-to-play on storefront)
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowYoutubePreview(v => !v)}
                            className="self-start sm:self-auto px-3 py-1 rounded-lg bg-white border border-emerald-200 text-emerald-700 font-semibold hover:bg-emerald-50 cursor-pointer"
                          >
                            {showYoutubePreview ? 'Hide preview' : 'Preview YouTube'}
                          </button>
                        </div>
                      ) : (
                        <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-800">
                          Enter a full YouTube URL (e.g. youtube.com/watch?v=..., youtu.be/..., or youtube.com/shorts/...).
                        </p>
                      )
                    )}

                    {showYoutubePreview && parsedYoutubeId && (
                      <div className="max-w-md aspect-video rounded-xl overflow-hidden border border-gray-200 bg-black">
                        <iframe
                          src={`https://www.youtube-nocookie.com/embed/${parsedYoutubeId}?rel=0`}
                          title="YouTube video preview"
                          className="w-full h-full border-0"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    )}
                  </div>

                  <div className="border-t border-gray-100 pt-4 space-y-2.5">
                    <Field
                      label="Facebook Video / Reel URL"
                      error={errors.facebook_video_url}
                      hint="Supports public facebook.com/watch?v=..., /videos/..., /reel/..., or /share/v/..."
                    >
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="url"
                          inputMode="url"
                          aria-label="Facebook video URL"
                          value={data.facebook_video_url}
                          onChange={e => {
                            setData('facebook_video_url', e.target.value);
                            setShowFacebookPreview(false);
                          }}
                          placeholder="https://www.facebook.com/watch/?v=... or https://www.facebook.com/reel/..."
                          className={`${inputClass} flex-1`}
                        />
                        {data.facebook_video_url && (
                          <button
                            type="button"
                            onClick={() => {
                              setData('facebook_video_url', '');
                              setShowFacebookPreview(false);
                            }}
                            className="px-3 py-2 rounded-xl border border-gray-200 text-xs font-semibold text-gray-600 hover:bg-gray-50 shrink-0 cursor-pointer"
                          >
                            Clear link
                          </button>
                        )}
                      </div>
                    </Field>

                    {String(data.facebook_video_url || '').trim() !== '' && (
                      parsedFacebookVideo ? (
                        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                          <span className="text-blue-900 font-medium break-all">
                            {parsedFacebookVideo.isReel ? 'Valid Facebook Reel' : 'Valid Facebook Video'} (public www.facebook.com click-to-play on storefront)
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowFacebookPreview(v => !v)}
                            className="self-start sm:self-auto px-3 py-1 rounded-lg bg-white border border-blue-200 text-blue-700 font-semibold hover:bg-blue-50 cursor-pointer shrink-0"
                          >
                            {showFacebookPreview ? 'Hide preview' : 'Preview Facebook'}
                          </button>
                        </div>
                      ) : (
                        <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs font-medium text-amber-800">
                          Enter a full public Facebook Video/Reel URL (e.g. facebook.com/watch/?v=..., facebook.com/page/videos/..., facebook.com/reel/..., or facebook.com/share/v/...). Short fb.watch links are not supported.
                        </p>
                      )
                    )}

                    {showFacebookPreview && parsedFacebookVideo && (
                      <div className={parsedFacebookVideo.isReel
                        ? 'w-full max-w-[260px] aspect-[9/16] rounded-xl overflow-hidden border border-gray-200 bg-black'
                        : 'max-w-md aspect-video rounded-xl overflow-hidden border border-gray-200 bg-black'}
                      >
                        <iframe
                          src={parsedFacebookVideo.embedUrl}
                          title="Facebook video preview"
                          className="w-full h-full border-0"
                          scrolling="no"
                          allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share"
                          allowFullScreen
                        />
                      </div>
                    )}
                  </div>

                  <div className="border-t border-gray-100 pt-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-gray-700">Upload Product Video (MP4 / WebM)</p>
                        <p className="text-[11px] text-gray-400">
                          Recommended under {safeMaxVideoMb} MB for fast playback & cPanel storage headroom. Storefront displays videos prominently via gallery thumbnail Slot #2 &amp; top-right badge.
                          {canViewSettings && (
                            <>
                              {' '}
                              <a href="/admin/settings?tab=template" className="font-semibold text-orange-600 hover:underline">
                                Gallery display settings ↗
                              </a>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    {videoStatus && (
                      <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 break-words">
                        {videoStatus}
                      </p>
                    )}

                    {(videoNotice || errors.video) && (
                      <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 break-words">
                        {videoNotice || errors.video}
                      </p>
                    )}

                    {(queuedVideoPreview || (currentVideoUrl && !removeExistingVideo)) && (
                      <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-gray-800 truncate">
                            {queuedVideoFile
                              ? `New video ready: ${queuedVideoFile.name} (${Math.max(1, Math.round((queuedVideoFile.size || 0) / 1024))} KB)`
                              : `Attached file: ${currentVideoPath}`}
                          </span>
                          <div className="flex items-center gap-2">
                            {queuedVideoFile ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setQueuedVideoFile(null);
                                  setQueuedVideoPreview('');
                                }}
                                className="px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-gray-600 font-semibold hover:bg-gray-100 cursor-pointer"
                              >
                                Discard pick
                              </button>
                            ) : (
                              isEdit &&
                              canDelete && (
                                <button
                                  type="button"
                                  disabled={uploadingVideo || processing || submitting}
                                  onClick={removeExistingVideoNow}
                                  className="px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-600 font-semibold hover:bg-red-100 disabled:opacity-50 cursor-pointer"
                                >
                                  Remove video
                                </button>
                              )
                            )}
                          </div>
                        </div>

                        <div className="max-w-md aspect-video rounded-xl overflow-hidden bg-black border border-gray-200">
                          <video
                            key={queuedVideoPreview || currentVideoUrl}
                            src={queuedVideoPreview || currentVideoUrl}
                            controls
                            playsInline
                            preload="metadata"
                            className="w-full h-full object-contain bg-black"
                          />
                        </div>
                      </div>
                    )}

                    <label className="flex items-center gap-3 p-4 border-2 border-dashed border-gray-200 rounded-xl hover:border-orange-300 cursor-pointer transition-colors">
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" strokeWidth="2" className="shrink-0">
                        <rect x="2" y="5" width="14" height="14" rx="2" />
                        <path d="m16 10 6-3v10l-6-3z" />
                      </svg>
                      <span className="text-sm text-gray-500">
                        {queuedVideoFile || currentVideoUrl
                          ? `Replace video (MP4 or WebM, max ${safeMaxVideoMb} MB)`
                          : `Click to select an MP4 or WebM video (max ${safeMaxVideoMb} MB)`}
                      </span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm,.mp4,.webm"
                        aria-label="Upload product video"
                        className="hidden"
                        onChange={e => pickVideoFile(e.target.files?.[0] || null)}
                      />
                    </label>

                    {queuedVideoFile && isEdit && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={uploadingVideo || processing || submitting}
                          onClick={uploadVideoOnly}
                          className="w-full sm:w-auto rounded-lg bg-orange-500 hover:bg-orange-600 disabled:opacity-60 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
                        >
                          {uploadingVideo ? 'Uploading video…' : 'Upload video now'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </FormSection>

              {/* 4. Specifications */}
              <FormSection title="Specifications (প্রোডাক্টের স্পেসিফিকেশন)">
                <p className="text-xs text-gray-500 mb-3 -mt-2">
                  প্রোডাক্টের স্পেসিফিকেশন যেমন: Material, Warranty, Weight, Dimensions ইত্যাদি যুক্ত করুন। ফাঁকা রাখলে স্টোরফ্রন্টে স্পেসিফিকেশন টেবিল দেখাবে না।
                </p>
                <div className="space-y-2.5">
                  {specs.map((s, i) => (
                    <div key={i} className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2 items-center">
                      <input
                        value={s.label}
                        onChange={e => updateSpec(i, 'label', e.target.value)}
                        placeholder="Label (e.g. Material, Warranty, Origin)"
                        className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300"
                      />
                      <input
                        value={s.value}
                        onChange={e => updateSpec(i, 'value', e.target.value)}
                        placeholder="Value (e.g. 100% Cotton, 1 Year, China)"
                        className="border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300"
                      />
                      <button
                        type="button"
                        onClick={() => removeSpec(i)}
                        className="h-8 w-8 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 flex items-center justify-center transition-colors justify-self-end cursor-pointer"
                        title="Remove specification"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  ))}
                  <button type="button" onClick={addSpec} className="text-sm text-orange-500 hover:text-orange-600 font-medium flex items-center gap-1 cursor-pointer pt-1">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M12 5v14M5 12h14" />
                    </svg>
                    Add Specification
                  </button>
                </div>
              </FormSection>

              {/* 5. SEO */}
              <FormSection
                title="SEO Meta Tags"
                action={
                  <button type="button" onClick={autoFillSeo} className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-xs font-semibold text-orange-700 hover:bg-orange-100">
                    Auto-fill SEO
                  </button>
                }
              >
                <div className="space-y-4">
                  <Field label="Meta Title" error={errors.meta_title} hint={`${(data.meta_title || '').length} / 60 recommended`}>
                    <input value={data.meta_title} onChange={e => setData('meta_title', e.target.value)} className={inputClass} placeholder="Custom SEO Title" />
                  </Field>
                  <Field label="Meta Description" error={errors.meta_description} hint={`${(data.meta_description || '').length} / 160 recommended`}>
                    <textarea value={data.meta_description} onChange={e => setData('meta_description', e.target.value)} rows={2} className={inputClass} placeholder="SEO summary for search engines" />
                  </Field>
                  <Field label="Meta Keywords" error={errors.meta_keywords}>
                    <input value={data.meta_keywords} onChange={e => setData('meta_keywords', e.target.value)} className={inputClass} placeholder="comma-separated keywords" />
                  </Field>
                  <div className="rounded-xl border border-gray-100 bg-gray-50/70 p-3 text-xs space-y-1">
                    <p className="text-[10px] uppercase tracking-wider text-gray-400 font-semibold">Search snippet preview</p>
                    <p className="text-sm font-medium text-blue-700 truncate">{data.meta_title || data.name || 'Product title preview'}</p>
                    <p className="text-gray-600 line-clamp-2">{data.meta_description || stripHtml(data.short_description) || 'Add a meta description to control search engine snippets.'}</p>
                  </div>
                </div>
              </FormSection>
            </div>

            {/* Right sidebar */}
            <div className="space-y-5 lg:sticky lg:top-6 self-start">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 gap-5">
                {/* Status */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
                  <h3 className="font-semibold text-gray-900 mb-4 pb-3 border-b border-gray-50">Visibility</h3>
                  <div className="space-y-3">
                    {[
                      { key: 'is_published', label: 'Published (visible on store)' },
                      { key: 'is_featured', label: 'Featured / Trending' },
                      { key: 'is_new_arrival', label: 'New Arrival' },
                      { key: 'is_best_seller', label: 'Best Seller' },
                      { key: 'is_flash_sale', label: 'Flash Sale' },
                    ].map(({ key, label }) => (
                      <label key={key} className="flex items-center gap-3 cursor-pointer">
                        <input type="checkbox" checked={!!data[key]} onChange={e => setData(key, e.target.checked)} className={checkboxClass} />
                        <span className="text-sm text-gray-700">{label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Shipping & Delivery */}
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
                  <h3 className="font-semibold text-gray-900 mb-4 pb-3 border-b border-gray-50 flex items-center gap-2">
                    <svg className="w-4 h-4 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h1m8-1a1 1 0 01-1 1H9m4-1V8a1 1 0 011-1h2.586a1 1 0 01.707.293l3.414 3.414a1 1 0 01.293.707V16a1 1 0 01-1 1h-1m-6-1a1 1 0 001 1h1M5 17a2 2 0 104 0m-4 0a2 2 0 114 0m6 0a2 2 0 104 0m-4 0a2 2 0 114 0" />
                    </svg>
                    Delivery & Shipping
                  </h3>
                  <label className="flex items-start gap-3 cursor-pointer p-3 rounded-xl bg-emerald-50/70 border border-emerald-200/80 hover:bg-emerald-50 transition-colors">
                    <input
                      type="checkbox"
                      checked={!!data.is_free_shipping}
                      onChange={e => setData('is_free_shipping', e.target.checked)}
                      className="h-4 w-4 accent-emerald-600 rounded mt-0.5"
                    />
                    <div>
                      <span className="text-sm font-bold text-emerald-950 block">Free Home Delivery</span>
                      <span className="text-xs text-emerald-700 block mt-0.5 leading-relaxed">
                        টিক দিলে এই প্রোডাক্টে কোনো শিপিং চার্জ (ঢাকা / ঢাকার বাইরে) যোগ হবে না এবং ফ্রি ডেলিভারি ব্যানার দেখাবে।
                      </span>
                    </div>
                  </label>
                </div>
              </div>

              {/* Readiness Checklist */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 space-y-2">
                <p className="text-xs font-semibold text-gray-700">Catalog readiness</p>
                <div className="flex flex-wrap gap-1.5">
                  {readiness.map(([label, ok, title]) => (
                    <span
                      key={label}
                      title={title || undefined}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        ok ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      <span>{ok ? '✓' : '·'}</span>
                      {label}
                    </span>
                  ))}
                </div>
              </div>

              {/* Desktop Submit */}
              <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-2.5">
                {pricingInvalid && (
                  <p className="text-xs text-red-600 font-medium">Resolve pricing conflicts before saving.</p>
                )}
                <button
                  type="submit"
                  data-save-action="save"
                  disabled={saveBlocked}
                  className="w-full py-3 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white font-semibold rounded-xl transition-colors cursor-pointer"
                >
                  {processing || submitting ? 'Saving…' : isEdit ? 'Update Product' : 'Create Product'}
                </button>
                {!isEdit && (
                  <button
                    type="submit"
                    data-save-action="save_and_new"
                    disabled={saveBlocked}
                    className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    Create & Add Another
                  </button>
                )}
                {isEdit && canDelete && (
                  <button
                    type="button"
                    onClick={() => {
                      window.showConfirm(`Delete "${product.name}"?`, () => router.delete(`/admin/products/${product.id}`));
                    }}
                    className="w-full py-2.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-sm font-medium rounded-xl transition-colors cursor-pointer"
                  >
                    Delete Product
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Sticky Mobile / Tablet Save Bar */}
          <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-gray-200 bg-white/95 backdrop-blur px-4 py-3 space-y-2 shadow-lg">
            {(errorEntries.length > 0 || serverError || uploadNotice || videoNotice) && (
              <p className="text-[11px] font-medium text-red-600 truncate">
                {serverError || uploadNotice || videoNotice || `${errorEntries.length} validation error(s) — scroll up to review.`}
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="submit"
                data-save-action="save"
                disabled={saveBlocked}
                className="flex-1 py-2.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-60 text-white text-sm font-semibold rounded-xl"
              >
                {processing || submitting ? 'Saving…' : isEdit ? 'Update' : 'Create Product'}
              </button>
              {!isEdit && (
                <button
                  type="submit"
                  data-save-action="save_and_new"
                  disabled={saveBlocked}
                  className="px-3.5 py-2.5 bg-slate-900 disabled:opacity-60 text-white text-xs font-semibold rounded-xl"
                >
                  Save & New
                </button>
              )}
            </div>
          </div>
        </form>
        {addingSupplier && (
          <QuickSupplierDialog
            onClose={() => setAddingSupplier(false)}
            onCreated={supplier => {
              setSupplierOptions(current => [...current.filter(item => item.id !== supplier.id), supplier]);
              setData('supplier_id', supplier.id);
              setAddingSupplier(false);
            }}
          />
        )}
      </AdminLayout>
    </>
  );
}
