import { Fragment, useEffect, useRef, useState } from 'react';
import StorefrontLayout from '@/Layouts/StorefrontLayout';
import { Head, Link, router, usePage } from '@inertiajs/react';
import ProductCard from '@/Components/Storefront/ProductCard';
import { CategoryLink, CategoryTrail } from '@/Components/Storefront/CategoryNavigation';

function categoryChildren(category) {
  if (!category?.children) return [];

  return Array.isArray(category.children) ? category.children : Object.values(category.children);
}

function categoryHasActive(category, activeCategory) {
  return Boolean(activeCategory?.id) && (
    category?.id === activeCategory.id || categoryChildren(category).some(child => categoryHasActive(child, activeCategory))
  );
}

function findCategoryNode(categories = [], targetId) {
  if (!targetId) return null;
  for (const cat of categories) {
    if (cat?.id === targetId) return cat;
    const found = findCategoryNode(categoryChildren(cat), targetId);
    if (found) return found;
  }
  return null;
}

function TemplateOneCategoryLinks({ categories = [], activeCategory, level = 0, buildCategoryHref = null, hideEmpty = false }) {
  return categories.map(category => {
    const children = categoryChildren(category);
    if (hideEmpty && Number(category.products_count || 0) <= 0 && activeCategory?.id !== category.id) {
      return null;
    }

    return (
      <Fragment key={category.id}>
        <CategoryLink
          href={buildCategoryHref ? buildCategoryHref(category.slug) : `/category/${category.slug}`}
          className={activeCategory?.id === category.id ? 'is-active' : ''}
          style={level > 0 ? { paddingLeft: `${14 + level * 14}px` } : undefined}
        >
          <span>{category.name}</span>
          <span>{category.products_count}</span>
        </CategoryLink>
        {children.length > 0 && <TemplateOneCategoryLinks categories={children} activeCategory={activeCategory} level={level + 1} buildCategoryHref={buildCategoryHref} hideEmpty={hideEmpty} />}
      </Fragment>
    );
  });
}

function TemplateTwoCategoryLinks({ categories = [], activeCategory, level = 0, buildCategoryHref = null, hideEmpty = false }) {
  return categories.map(category => {
    const children = categoryChildren(category);
    const exactActive = activeCategory?.id === category.id;
    const branchActive = categoryHasActive(category, activeCategory);
    if (hideEmpty && Number(category.products_count || 0) <= 0 && !exactActive && !branchActive) {
      return null;
    }
    const linkClass = exactActive
      ? 'text-[#f15a24] font-bold'
      : branchActive
        ? 'text-gray-900 font-semibold'
        : 'text-gray-600 hover:text-[#f15a24]';

    return (
      <Fragment key={category.id}>
        <li>
          <CategoryLink
            href={buildCategoryHref ? buildCategoryHref(category.slug) : `/category/${category.slug}`}
            className={`flex items-center justify-between group ${linkClass}`}
            style={level > 0 ? { paddingLeft: `${level * 14}px` } : undefined}
          >
            <span className="truncate">{category.name}</span>
            <span className={`text-xs px-2 py-0.5 rounded-full ${exactActive ? 'bg-[#f15a24]/10 text-[#f15a24]' : 'bg-gray-100 text-gray-500 group-hover:bg-[#f15a24]/10 group-hover:text-[#f15a24]'}`}>
              {category.products_count}
            </span>
          </CategoryLink>
        </li>
        {children.length > 0 && <TemplateTwoCategoryLinks categories={children} activeCategory={activeCategory} level={level + 1} buildCategoryHref={buildCategoryHref} hideEmpty={hideEmpty} />}
      </Fragment>
    );
  });
}

export default function ShopPage({ 
  products, 
  activeCategory, 
  selectedCategories = [],
  categoryPath = [],
  browseCategories = [],
  filterCategories = [],
  scopedCategoryCounts = null,
  scopedAllProductsCount = null,
  allProductsCount, 
  brands, 
  brandCounts = [],
  selectedBrands = [],
  selectedAvailability = [],
  variantFilters = [],
  availabilityCounts = null,
  ratingCounts = null,
  scopePriceRange = null,
  appliedMin = '',
  appliedMax = '',
  sort, 
  minRating,
  perPage,
  defaultPerPage = 12,
  freeShipping = false,
  q, 
  priceCeiling,
  app,
  seo
}) {
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [selectedMinRating, setSelectedMinRating] = useState(minRating ? String(minRating) : '');
  const [loadedProducts, setLoadedProducts] = useState(products);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [hasAppendedPages, setHasAppendedPages] = useState(false);
  const isLoadingMoreRef = useRef(false);
  const loadMoreErrorRef = useRef(false);
  const loadMoreSentinelRef = useRef(null);
  const pageUrl = usePage()?.url || (typeof window !== 'undefined' ? `${window.location.pathname}${window.location.search}` : '/shop');
  const [urlPath, urlQueryString = ''] = pageUrl.split('?');
  const isTemplateOne = app?.settings?.storefront_template === 'template-1';
  const showCounts = app?.settings?.shop_show_availability_counts !== false && availabilityCounts !== null;
  const autoLoadMoreSetting = app?.settings?.shop_page_auto_load_enabled !== false && app?.settings?.shop_page_auto_load_enabled !== '0';
  const saveDataEnabled = typeof navigator !== 'undefined' && Boolean(navigator.connection?.saveData);
  const canAutoLoadMore = Boolean(autoLoadMoreSetting && !saveDataEnabled);
  const applyScopedCounts = (nodes = []) => {
    if (!scopedCategoryCounts) return nodes;
    return nodes.map((cat) => ({
      ...cat,
      products_count: Number(scopedCategoryCounts[cat.id] ?? 0),
      children: cat.children ? applyScopedCounts(categoryChildren(cat)) : [],
    }));
  };
  const categories = applyScopedCounts(filterCategories || []);
  const displayedAllProductsCount = scopedAllProductsCount !== null
    ? Number(scopedAllProductsCount)
    : (allProductsCount || categories.reduce((acc, cat) => acc + cat.products_count, 0));

  const maxPrice = Math.max(1000, parseInt(priceCeiling || 100000));
  
  // Get query params from current URL
  const urlParams = new URLSearchParams(urlQueryString);
  const minVal = appliedMin !== '' ? String(appliedMin) : (urlParams.get('min') || urlParams.get('min_price') || '');
  const maxVal = appliedMax !== '' ? String(appliedMax) : (urlParams.get('max') || urlParams.get('max_price') || '');
  const isFlashView = urlParams.get('flash') === '1';
  const onSale = urlParams.get('on_sale') === '1';
  const isFreeShipping = Boolean(freeShipping || urlParams.get('free_shipping') === '1');
  const activePerPage = Number(urlParams.get('per_page') || perPage || 0);
  const resolvedDefaultPerPage = Math.max(1, Number(defaultPerPage || perPage || 12));
  const perPageOptions = [...new Set([12, 24, 36, 48])].sort((a, b) => a - b);
  const isFeaturedView = urlParams.get('featured') === '1';
  const isNewView = urlParams.get('new') === '1';
  const isBestView = urlParams.get('best') === '1';
  const activeCollection = isFlashView
    ? 'Flash Sale'
    : isFeaturedView
      ? 'Featured'
      : isNewView
        ? 'New Arrivals'
        : isBestView
          ? 'Best Sellers'
          : '';
  const isCollectionView = Boolean(activeCollection);
  const title = activeCategory
    ? activeCategory.name
    : q ? `Search: ${q}` : activeCollection || 'Shop All Products';

  const formAction = activeCategory ? `/category/${activeCategory.slug}` : '/shop';
  const defaultSort = q ? 'relevance' : 'popular';

  const extractArrayParam = (prefix) => {
    const collected = [];
    for (const [key, value] of urlParams.entries()) {
      if (!value) continue;
      if (key === prefix || key.startsWith(`${prefix}[`)) {
        if (value.includes(',') && (prefix === 'availability' || prefix === 'brands')) {
          value.split(',').map(v => v.trim()).filter(Boolean).forEach(v => collected.push(v));
        } else {
          collected.push(value.trim());
        }
      }
    }
    return [...new Set(collected)];
  };

  const activeAvailability = (() => {
    if (selectedAvailability?.length > 0) return selectedAvailability;
    const explicit = extractArrayParam('availability');
    if (explicit.length > 0) return explicit;
    const legacy = [];
    if (urlParams.get('in_stock_only') === '1') {
      legacy.push('in_stock');
    } else if (urlParams.get('in_stock') === '1') {
      legacy.push('in_stock', 'backorder');
    }
    if (urlParams.get('backorder') === '1' || urlParams.get('available_to_order') === '1') legacy.push('backorder');
    if (urlParams.get('out_of_stock') === '1') legacy.push('out_of_stock');
    return [...new Set(legacy)];
  })();

  const activeBrandsList = (() => {
    if (selectedBrands?.length > 0) return selectedBrands;
    const combined = [
      ...(urlParams.get('brand') ? [urlParams.get('brand').trim()] : []),
      ...extractArrayParam('brands'),
    ].filter(Boolean);
    return [...new Set(combined)];
  })();

  const brandOptions = (brandCounts?.length > 0
    ? brandCounts.map(b => ({ name: b.name, products_count: b.products_count }))
    : (brands || []).map(name => ({ name, products_count: null })));

  useEffect(() => {
    setSelectedMinRating(minRating ? String(minRating) : '');
  }, [minRating]);

  useEffect(() => {
    if (!isFilterOpen) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsFilterOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFilterOpen]);

  // Keep the accumulated list only while the customer stays in the same
  // catalogue view. A new search, filter, sort, or category starts over with
  // the server's first page.
  const listingParams = new URLSearchParams(urlQueryString);
  listingParams.delete('page');
  const listingKey = `${urlPath}?${listingParams.toString()}`;
  const listingKeyRef = useRef(listingKey);

  useEffect(() => {
    if (listingKeyRef.current === listingKey) return;

    listingKeyRef.current = listingKey;
    isLoadingMoreRef.current = false;
    loadMoreErrorRef.current = false;
    setLoadedProducts(products);
    setIsLoadingMore(false);
    setLoadMoreError(false);
    setHasAppendedPages(false);
  }, [listingKey, products]);

  const nextPageUrl = loadedProducts?.next_page_url || null;
  const loadedCount = loadedProducts?.data?.length || 0;
  const totalProductsCount = Number(loadedProducts?.total ?? loadedCount);

  const loadMoreProducts = (isManualRetry = false) => {
    if (isLoadingMoreRef.current || !nextPageUrl) return;
    if (!isManualRetry && (loadMoreError || loadMoreErrorRef.current)) return;

    let didSucceed = false;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);
    if (isManualRetry) {
      loadMoreErrorRef.current = false;
      setLoadMoreError(false);
    }

    router.get(nextPageUrl, {}, {
      only: ['products'],
      preserveState: true,
      preserveScroll: true,
      // Loading another batch should not turn the address into ?page=2. The
      // current filtered catalogue remains shareable and reload-safe.
      preserveUrl: true,
      onSuccess: (page) => {
        const nextProducts = page?.props?.products;
        if (!nextProducts) return;
        didSucceed = true;
        loadMoreErrorRef.current = false;
        setLoadMoreError(false);
        setHasAppendedPages(true);

        setLoadedProducts(currentProducts => {
          const existingIds = new Set((currentProducts?.data || []).map(product => product.id));

          return {
            ...nextProducts,
            data: [
              ...(currentProducts?.data || []),
              ...(nextProducts.data || []).filter(product => !existingIds.has(product.id)),
            ],
          };
        });
      },
      onError: () => {
        loadMoreErrorRef.current = true;
        setLoadMoreError(true);
      },
      onCancel: () => {
        loadMoreErrorRef.current = true;
        setLoadMoreError(true);
      },
      onFinish: () => {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
        if (!didSucceed) {
          loadMoreErrorRef.current = true;
          setLoadMoreError(true);
        }
      },
    });
  };

  useEffect(() => {
    if (!canAutoLoadMore || !nextPageUrl || loadMoreError) return undefined;
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel || typeof window === 'undefined' || typeof window.IntersectionObserver !== 'function') {
      return undefined;
    }

    const observer = new window.IntersectionObserver(
      (entries) => {
        if (entries.some(entry => entry.isIntersecting)) {
          loadMoreProducts(false);
        }
      },
      { rootMargin: '320px 0px', threshold: 0 },
    );
    observer.observe(sentinel);

    return () => observer.disconnect();
  // Re-arm after appended batch updates loadedCount / nextPageUrl.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canAutoLoadMore, nextPageUrl, loadedCount, loadMoreError]);

  const showLoadMoreSection = Boolean(nextPageUrl || (hasAppendedPages && loadedCount > 0));
  const loadMoreButton = showLoadMoreSection && (
    <div
      ref={loadMoreSentinelRef}
      data-autoload={canAutoLoadMore ? 'enabled' : 'manual'}
      className="mt-10 sm:mt-[45px] flex flex-col items-center gap-3 text-center"
    >
      <p className="text-xs font-medium text-gray-500" aria-live="polite">
        {nextPageUrl
          ? `Showing ${loadedCount.toLocaleString()} of ${totalProductsCount.toLocaleString()} products`
          : `All ${totalProductsCount.toLocaleString()} products loaded`}
      </p>
      {nextPageUrl && (
        <>
          {loadMoreError && (
            <p role="alert" className="text-xs font-medium text-red-600">
              Unable to load more products automatically. Click below to retry.
            </p>
          )}
          <a
            href={nextPageUrl}
            onClick={(event) => {
              if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              loadMoreProducts(true);
            }}
            aria-disabled={isLoadingMore}
            aria-busy={isLoadingMore}
            className="inline-flex h-[46px] min-w-[179px] items-center justify-center gap-2 rounded-[23px] bg-[#e6e6e6] px-5 text-[15px] font-medium uppercase leading-[1.466667] text-[#333] transition-colors duration-300 hover:bg-[#222] hover:text-white focus:outline-none focus:ring-2 focus:ring-[#222] focus:ring-offset-2 disabled:cursor-wait disabled:opacity-70"
          >
            {isLoadingMore && (
              <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z" />
              </svg>
            )}
            <span>{isLoadingMore ? 'LOADING...' : (loadMoreError ? 'RETRY LOAD MORE' : 'LOAD MORE')}</span>
          </a>
        </>
      )}
    </div>
  );

  const productGridClasses = {
    2: 'grid-cols-2 sm:grid-cols-2 md:grid-cols-2 lg:grid-cols-2',
    3: 'grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3',
    4: 'grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4',
    5: 'grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5',
    6: 'grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5 2xl:grid-cols-6',
  };
  const configuredProductPerRow = Number(app?.settings?.[isTemplateOne ? 'template_1_product_per_row' : 'template_2_product_per_row'] || 5);
  const productGridClass = productGridClasses[configuredProductPerRow] || productGridClasses[5];
  const collectionHiddenInputs = (
    <>
      {isFlashView && <input type="hidden" name="flash" value="1" />}
      {isFeaturedView && <input type="hidden" name="featured" value="1" />}
      {isNewView && <input type="hidden" name="new" value="1" />}
      {isBestView && <input type="hidden" name="best" value="1" />}
      {urlParams.get('discount_min') && <input type="hidden" name="discount_min" value={urlParams.get('discount_min')} />}
      {sort && sort !== defaultSort && <input type="hidden" name="sort" value={sort} />}
      {urlParams.get('per_page') && <input type="hidden" name="per_page" value={urlParams.get('per_page')} />}
      {!activeCategory && selectedCategories?.map((cat) => (
        <input key={`sel-cat-${cat.id}`} type="hidden" name="categories[]" value={cat.slug} />
      ))}
    </>
  );
  const activeVariantValues = (type) => extractArrayParam(`variants[${type}]`).map(v => v.toLowerCase());
  const isVariantActive = (type, optionValue) => activeVariantValues(type).includes(String(optionValue || '').trim().toLowerCase());
  const activeVariantCount = (variantFilters?.length > 0
    ? variantFilters.reduce((acc, group) => acc + activeVariantValues(group.type).length, 0)
    : [...new Set([...urlParams.entries()].filter(([k, v]) => k.startsWith('variants[') && v).map(([k, v]) => `${k.replace(/\[\d*\]$/, '')}::${v}`))].length);
  const activeFilterCount = [
    minVal ? 'min' : null,
    maxVal ? 'max' : null,
    urlParams.get('on_sale'),
    isFreeShipping ? '1' : null,
    urlParams.get('min_rating'),
    urlParams.get('discount_min'),
  ].filter(Boolean).length + activeAvailability.length + activeBrandsList.length + activeVariantCount + (activeCategory ? 0 : (selectedCategories?.length || 0));
  const hasActiveFilters = activeFilterCount > 0 || Boolean(q) || isFlashView || (!activeCategory && selectedCategories?.length > 0) || Boolean(urlParams.get('category'));

  const removeGroupValueUrl = (prefixes, valueToRemove) => {
    const nextParams = new URLSearchParams(urlQueryString);
    nextParams.delete('page');
    const kept = [];
    for (const [k, v] of [...nextParams.entries()]) {
      const matched = prefixes.some(prefix => k === prefix || k.startsWith(`${prefix}[`));
      if (matched) {
        nextParams.delete(k);
        if (v && v !== valueToRemove && !(v.includes(',') && prefixes.includes('availability'))) {
          kept.push(v);
        } else if (v && v.includes(',') && prefixes.includes('availability')) {
          v.split(',').map(x => x.trim()).filter(x => x && x !== valueToRemove).forEach(x => kept.push(x));
        }
      }
    }
    const targetKey = `${prefixes[0]}[]`;
    kept.forEach(v => nextParams.append(targetKey, v));
    const qs = nextParams.toString();
    return qs ? `${formAction}?${qs}` : formAction;
  };

  const removeAvailabilityUrl = (bucket) => {
    const nextParams = new URLSearchParams(urlQueryString);
    nextParams.delete('page');
    for (const legacyKey of ['availability', 'in_stock', 'in_stock_only', 'backorder', 'available_to_order', 'out_of_stock']) {
      for (const k of [...nextParams.keys()]) {
        if (k === legacyKey || k.startsWith(`${legacyKey}[`)) {
          nextParams.delete(k);
        }
      }
    }
    activeAvailability.filter(item => item !== bucket).forEach(item => nextParams.append('availability[]', item));
    const qs = nextParams.toString();
    return qs ? `${formAction}?${qs}` : formAction;
  };

  const removeFilterUrl = (key, valueToRemove = null) => {
    const nextParams = new URLSearchParams(urlQueryString);
    nextParams.delete('page');
    if (valueToRemove === null) {
      nextParams.delete(key);
      if (key === 'min') nextParams.delete('min_price');
      if (key === 'max') nextParams.delete('max_price');
    } else {
      const baseKey = key.replace(/\[[^\]]*\]$/, '');
      return removeGroupValueUrl([baseKey], valueToRemove);
    }
    const qs = nextParams.toString();
    return qs ? `${formAction}?${qs}` : formAction;
  };

  const activeFilterChips = [];
  if (activeCategory && urlParams.has('category')) {
    activeFilterChips.push({ key: 'param-category', label: `Category: ${activeCategory.name}`, href: removeFilterUrl('category') });
  }
  if (!activeCategory && selectedCategories?.length > 0) {
    selectedCategories.forEach((cat) => {
      activeFilterChips.push({
        key: `cat-${cat.id}`,
        label: `Category: ${cat.name}`,
        href: removeGroupValueUrl(['categories'], cat.slug),
      });
    });
  }
  if (q) activeFilterChips.push({ key: 'q', label: `${activeCategory ? `In ${activeCategory.name}` : 'Search'}: ${q}`, href: removeFilterUrl(urlParams.has('search') && !urlParams.has('q') ? 'search' : 'q') });
  if (minVal) activeFilterChips.push({ key: 'min', label: `Min: ৳${minVal}`, href: removeFilterUrl('min') });
  if (maxVal) activeFilterChips.push({ key: 'max', label: `Max: ৳${maxVal}`, href: removeFilterUrl('max') });
  activeBrandsList.forEach(brandName => {
    activeFilterChips.push({
      key: `brand-${brandName.toLowerCase()}`,
      label: `Brand: ${brandName}`,
      href: removeGroupValueUrl(['brands', 'brand'], brandName),
    });
  });
  if (urlParams.get('min_rating')) activeFilterChips.push({ key: 'min_rating', label: `${urlParams.get('min_rating')}★ & Up`, href: removeFilterUrl('min_rating') });
  if (urlParams.get('discount_min')) activeFilterChips.push({ key: 'discount_min', label: `${urlParams.get('discount_min')}%+ Off`, href: removeFilterUrl('discount_min') });
  if (onSale) activeFilterChips.push({ key: 'on_sale', label: 'On Sale', href: removeFilterUrl('on_sale') });
  if (isFeaturedView) activeFilterChips.push({ key: 'featured', label: 'Featured', href: removeFilterUrl('featured') });
  if (isNewView) activeFilterChips.push({ key: 'new', label: 'New Arrivals', href: removeFilterUrl('new') });
  if (isBestView) activeFilterChips.push({ key: 'best', label: 'Best Sellers', href: removeFilterUrl('best') });
  if (activeAvailability.includes('in_stock')) activeFilterChips.push({ key: 'avail-in_stock', label: 'In Stock', href: removeAvailabilityUrl('in_stock') });
  if (activeAvailability.includes('backorder')) activeFilterChips.push({ key: 'avail-backorder', label: 'Available to order', href: removeAvailabilityUrl('backorder') });
  if (activeAvailability.includes('out_of_stock')) activeFilterChips.push({ key: 'avail-out_of_stock', label: 'Out of Stock', href: removeAvailabilityUrl('out_of_stock') });
  if (isFreeShipping) activeFilterChips.push({ key: 'free_shipping', label: 'Free Shipping', href: removeFilterUrl('free_shipping') });
  if (isFlashView) activeFilterChips.push({ key: 'flash', label: 'Flash Sale', href: removeFilterUrl('flash') });
  const seenVariantChips = new Set();
  for (const [key, value] of urlParams.entries()) {
    const match = key.match(/^variants\[([^\]]+)\](?:\[.*\])?$/);
    if (!match || !value) continue;
    const type = match[1];
    const chipId = `${type.toLowerCase()}::${value.toLowerCase()}`;
    if (seenVariantChips.has(chipId)) continue;
    seenVariantChips.add(chipId);
    activeFilterChips.push({
      key: `variant-${chipId}`,
      label: `${type}: ${value}`,
      href: removeGroupValueUrl([`variants[${type}]`], value),
    });
  }

  const clearFiltersUrl = (() => {
    const keepParams = new URLSearchParams();
    if (q) keepParams.set('q', q);
    if (isFlashView) keepParams.set('flash', '1');
    if (isFeaturedView) keepParams.set('featured', '1');
    if (isNewView) keepParams.set('new', '1');
    if (isBestView) keepParams.set('best', '1');
    if (sort && !['relevance', 'popular'].includes(sort)) keepParams.set('sort', sort);
    if (urlParams.get('per_page')) keepParams.set('per_page', urlParams.get('per_page'));
    const qs = keepParams.toString();
    return qs ? `${formAction}?${qs}` : formAction;
  })();

  const resetAllUrl = (() => {
    const keepParams = new URLSearchParams();
    if (isFeaturedView) keepParams.set('featured', '1');
    if (isNewView) keepParams.set('new', '1');
    if (isBestView) keepParams.set('best', '1');
    const qs = keepParams.toString();
    return qs ? `${formAction}?${qs}` : formAction;
  })();

  const buildCategoryHref = (slug) => {
    const targetPath = slug ? `/category/${slug}` : '/shop';
    const nextParams = new URLSearchParams(urlQueryString);
    nextParams.delete('page');
    nextParams.delete('category');
    for (const key of [...nextParams.keys()]) {
      if (key === 'categories' || key.startsWith('categories[')) {
        nextParams.delete(key);
      }
    }
    const qs = nextParams.toString();
    return qs ? `${targetPath}?${qs}` : targetPath;
  };

  const handleFilterSubmit = (e) => {
    e.preventDefault();
    const formData = new FormData(e.target);
    const params = new URLSearchParams();
    let rawMin = null;
    let rawMax = null;

    formData.forEach((value, key) => {
      const trimmed = String(value || '').trim();
      if (!trimmed) return;
      if (key === 'min') {
        rawMin = trimmed;
      } else if (key === 'max') {
        rawMax = trimmed;
      } else {
        params.append(key, trimmed);
      }
    });

    if (rawMin !== null && rawMax !== null && Number(rawMin) > Number(rawMax)) {
      [rawMin, rawMax] = [rawMax, rawMin];
    }
    if (rawMin !== null) params.set('min', rawMin);
    if (rawMax !== null) params.set('max', rawMax);

    const qs = params.toString();
    router.get(qs ? `${formAction}?${qs}` : formAction, {}, { preserveState: true });
    setIsFilterOpen(false);
  };

  const handleSortChange = (e) => {
    const newSort = e.target.value;
    const currentParams = new URLSearchParams(urlQueryString);
    currentParams.delete('page');
    if (!newSort || newSort === defaultSort) {
      currentParams.delete('sort');
    } else {
      currentParams.set('sort', newSort);
    }
    const qs = currentParams.toString();
    router.get(qs ? `${formAction}?${qs}` : formAction, {}, { preserveState: true, only: ['products', 'sort', 'perPage', 'seo'] });
  };

  const handlePerPageChange = (e) => {
    const nextPerPage = e.target.value;
    const currentParams = new URLSearchParams(urlQueryString);
    currentParams.delete('page');
    if (nextPerPage) {
      currentParams.set('per_page', nextPerPage);
    } else {
      currentParams.delete('per_page');
    }
    const qs = currentParams.toString();
    router.get(qs ? `${formAction}?${qs}` : formAction, {}, { preserveState: true, only: ['products', 'sort', 'perPage', 'seo'] });
  };

  const availabilityOptions = [
    { value: 'in_stock', label: 'In Stock', count: availabilityCounts?.in_stock },
    { value: 'backorder', label: 'Available to order', count: availabilityCounts?.backorder },
    { value: 'out_of_stock', label: 'Out of Stock', count: availabilityCounts?.out_of_stock },
  ];
  const dealOptions = [
    { name: 'on_sale', label: 'On Sale', checked: onSale, count: availabilityCounts?.on_sale },
    { name: 'free_shipping', label: 'Free Shipping', checked: isFreeShipping, count: availabilityCounts?.free_shipping },
  ];
  const scopeRangeText = scopePriceRange?.max > 0
    ? `Category range: ৳${Number(scopePriceRange.min || 0).toLocaleString()} – ৳${Number(scopePriceRange.max).toLocaleString()}`
    : '';
  const showRatingFilter = Boolean(selectedMinRating) || ratingCounts === null || Number(ratingCounts?.[1] ?? 0) > 0;
  const activeCategoryNode = activeCategory ? findCategoryNode(categories, activeCategory.id) : null;
  const activeDirectChildren = activeCategory
    ? (activeCategoryNode
        ? categoryChildren(activeCategoryNode).filter(child => Number(child.products_count || 0) > 0)
        : (browseCategories || []))
    : [];
  const showCategoryFilter = !activeCategory || activeDirectChildren.length > 0;
  const sidebarCategories = !activeCategory ? categories : activeDirectChildren;
  const parentCategory = categoryPath.length > 1 ? categoryPath[categoryPath.length - 2] : null;
  const allProductsSearchUrl = q ? `/shop?q=${encodeURIComponent(q)}` : '/shop';

  if (isTemplateOne) {
    return (
      <StorefrontLayout title={title} app={app} activeCategory={activeCategory}>
        <Head title={seo?.title || title} />

        <main className="storefront-shop-page template-1-shop template-1-container min-w-0">
          <CategoryTrail path={categoryPath} children={browseCategories} />
          <header className="mb-6">
            <h1 className="text-2xl font-extrabold text-gray-900">{title}</h1>
            {activeCategory && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-gray-600">{String(activeCategory.description || activeCategory.meta_description || '').replace(/<[^>]*>/g, '')}</p>}
          </header>
          <div className="template-1-shop-toolbar">
              <div className="template-1-shop-actions">
              <button type="button" onClick={() => setIsFilterOpen(open => !open)} className={isFilterOpen ? 'is-active' : ''}>
                <svg aria-hidden="true" width="15" height="15" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" /></svg>
                Filter
                {activeFilterCount > 0 && <span className="template-1-filter-count">{activeFilterCount}</span>}
              </button>
              {hasActiveFilters && <Link href={resetAllUrl} className="template-1-clear-filters">Clear filters</Link>}
            </div>
            <div className="template-1-shop-nav-row">
              <div className="template-1-filter-row" role="tablist" aria-label="Shop categories">
                <Link href="/shop" className={!activeCategory && !q && !isCollectionView ? 'is-active' : ''}>All Products</Link>
                <Link href="/shop?featured=1" className={isFeaturedView ? 'is-active' : ''}>Featured</Link>
                <Link href="/shop?new=1" className={isNewView ? 'is-active' : ''}>New Arrivals</Link>
                <Link href="/shop?best=1" className={isBestView ? 'is-active' : ''}>Best Sellers</Link>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="template-1-shop-sort">
                  <span>Order by</span>
                  <select value={sort || defaultSort} onChange={handleSortChange} aria-label="Order products">
                    {q && <option value="relevance">Best Match</option>}
                    <option value="popular">Popular</option>
                    <option value="newest">Newest First</option>
                    <option value="price_low">Price: Low to High</option>
                    <option value="price_high">Price: High to Low</option>
                    <option value="discount">Biggest Discount</option>
                    <option value="rating">Top Rated</option>
                    <option value="most_reviewed">Most Reviewed</option>
                    <option value="name">Name: A–Z</option>
                  </select>
                </label>
                <select
                  aria-label="Products per page"
                  value={perPageOptions.includes(activePerPage) && urlParams.get('per_page') ? String(activePerPage) : ''}
                  onChange={handlePerPageChange}
                  className="border border-gray-200 rounded-md text-xs px-2.5 py-2 bg-white text-gray-700"
                >
                  <option value="">Default ({resolvedDefaultPerPage})</option>
                  {perPageOptions.map(count => (
                    <option key={count} value={String(count)}>{count} / page</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {isFilterOpen && (
            <>
              <button
                type="button"
                className="template-1-filter-backdrop"
                onClick={() => setIsFilterOpen(false)}
                aria-label="Close filters"
              />
              <form key={urlQueryString || 't1-clean'} onSubmit={handleFilterSubmit} className="template-1-filter-panel template-1-filter-drawer" role="dialog" aria-modal="true" aria-label="Product filters">
                <div className="template-1-filter-drawer-header">
                  <h2>Filters</h2>
                  <button type="button" onClick={() => setIsFilterOpen(false)} aria-label="Close filters" className="min-h-11 min-w-11 inline-flex items-center justify-center">
                    <svg aria-hidden="true" width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 6l12 12M18 6 6 18" /></svg>
                  </button>
                </div>
              {selectedMinRating && <input type="hidden" name="min_rating" value={selectedMinRating} />}
              {q && <input type="hidden" name="q" value={q} />}
              {collectionHiddenInputs}

              {showCategoryFilter && (
                <div className="template-1-filter-categories">
                  <h3>{activeCategory && !q ? 'Subcategories' : 'Categories'}</h3>
                  <div className="template-1-filter-category-list max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                    <Link href={buildCategoryHref(null)} className={!activeCategory && !isCollectionView ? 'is-active' : ''}>
                      <span>All Products</span>
                      <span>{displayedAllProductsCount}</span>
                    </Link>
                    {activeCategory && !q && parentCategory && (
                      <Link href={buildCategoryHref(parentCategory.slug)}>
                        <span>&larr; {parentCategory.name}</span>
                        <span>Parent</span>
                      </Link>
                    )}
                    <TemplateOneCategoryLinks categories={sidebarCategories} activeCategory={activeCategory} buildCategoryHref={buildCategoryHref} hideEmpty />
                  </div>
                </div>
              )}

              <div className="flex-1 min-w-[200px]">
                <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Price</h3>
                <div className="flex items-center gap-2">
                  <div className="flex items-center flex-1 border border-gray-300 rounded-lg overflow-hidden focus-within:border-[#717fe0] focus-within:ring-1 focus-within:ring-[#717fe0] transition-all bg-white">
                    <span className="pl-3 text-xs text-gray-400 font-medium">৳</span>
                    <input type="number" id="t1-min-price" aria-label="Minimum price" name="min" min="0" max={maxPrice} defaultValue={minVal} placeholder="Min" className="w-full min-w-0 px-2 py-2 text-sm focus:outline-none bg-transparent" />
                  </div>
                  <span className="text-gray-400 shrink-0">–</span>
                  <div className="flex items-center flex-1 border border-gray-300 rounded-lg overflow-hidden focus-within:border-[#717fe0] focus-within:ring-1 focus-within:ring-[#717fe0] transition-all bg-white">
                    <span className="pl-3 text-xs text-gray-400 font-medium">৳</span>
                    <input type="number" id="t1-max-price" aria-label="Maximum price" name="max" min="0" max={maxPrice} defaultValue={maxVal} placeholder="Max" className="w-full min-w-0 px-2 py-2 text-sm focus:outline-none bg-transparent" />
                  </div>
                </div>
                {scopeRangeText && <p className="mt-1.5 text-[11px] text-gray-500">{scopeRangeText}</p>}
              </div>

              {brandOptions.length > 0 && (
                <div className="flex-1 min-w-[200px]">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-0">Brands</h3>
                    {activeBrandsList.length > 0 && (
                      <Link href={removeGroupValueUrl(['brands', 'brand'], null)} className="text-xs font-semibold text-[#717fe0] hover:underline">All Brands</Link>
                    )}
                  </div>
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
                    {brandOptions.map(brand => (
                      <label key={brand.name} className="flex items-center justify-between gap-2 min-h-[38px] py-1 cursor-pointer group">
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            name="brands[]"
                            value={brand.name}
                            defaultChecked={activeBrandsList.includes(brand.name)}
                            className="w-4 h-4 text-[#717fe0] border-gray-300 rounded focus:ring-[#717fe0]"
                          />
                          <span className="text-gray-600 group-hover:text-[#717fe0] truncate">{brand.name}</span>
                        </span>
                        {showCounts && brand.products_count !== null && (
                          <span className="text-xs text-gray-400">{brand.products_count}</span>
                        )}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex-1 min-w-[200px]">
                <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Availability</h3>
                <div className="space-y-1">
                  {availabilityOptions.map(opt => {
                    const isChecked = activeAvailability.includes(opt.value);
                    const isMuted = showCounts && Number(opt.count || 0) === 0 && !isChecked;
                    return (
                      <label key={opt.value} className={`flex items-center justify-between gap-2 min-h-[38px] py-1 group ${isMuted ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            name="availability[]"
                            value={opt.value}
                            defaultChecked={isChecked}
                            disabled={isMuted}
                            className="w-4 h-4 text-[#717fe0] border-gray-300 rounded focus:ring-[#717fe0] disabled:cursor-not-allowed"
                          />
                          <span className={isMuted ? 'text-gray-400' : 'text-gray-600 group-hover:text-[#717fe0]'}>{opt.label}</span>
                        </span>
                        {showCounts && <span className="text-xs text-gray-400">{opt.count ?? 0}</span>}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex-1 min-w-[200px]">
                <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Deals &amp; Delivery</h3>
                <div className="space-y-1">
                  {dealOptions.map(opt => {
                    const isMuted = showCounts && Number(opt.count || 0) === 0 && !opt.checked;
                    return (
                      <label key={opt.name} className={`flex items-center justify-between gap-2 min-h-[38px] py-1 group ${isMuted ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}>
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            name={opt.name}
                            value="1"
                            defaultChecked={opt.checked}
                            disabled={isMuted}
                            className="w-4 h-4 text-[#717fe0] border-gray-300 rounded focus:ring-[#717fe0] disabled:cursor-not-allowed"
                          />
                          <span className={isMuted ? 'text-gray-400' : 'text-gray-600 group-hover:text-[#717fe0]'}>{opt.label}</span>
                        </span>
                        {showCounts && <span className="text-xs text-gray-400">{opt.count ?? 0}</span>}
                      </label>
                    );
                  })}
                </div>
              </div>

              {showRatingFilter && (
                <div className="flex-1 min-w-[200px]">
                  <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Average Rating</h3>
                  <div className="space-y-1 text-sm">
                    {[5, 4, 3, 2, 1].map((stars) => {
                      const isActive = Number(selectedMinRating) === stars;
                      const count = ratingCounts?.[stars];
                      const isMuted = showCounts && count !== undefined && Number(count) === 0 && !isActive;
                      return (
                        <button
                          key={stars}
                          type="button"
                          onClick={() => setSelectedMinRating(isActive ? '' : String(stars))}
                          aria-pressed={isActive}
                          className={`flex w-full items-center justify-between gap-2 text-left min-h-[38px] py-1 ${isActive ? 'font-bold text-[#717fe0]' : 'text-gray-600 hover:text-[#717fe0]'} ${isMuted ? 'opacity-50' : ''}`}
                        >
                          <span className="flex items-center gap-2">
                            <span>{'★'.repeat(stars)}{'☆'.repeat(5 - stars)}</span>
                            <span className="text-xs">&amp; Up</span>
                          </span>
                          {showCounts && count !== undefined && <span className="text-xs text-gray-400">{count}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {variantFilters?.length > 0 && variantFilters.map(group => (
                <div key={group.type} className="flex-1 min-w-[200px]">
                  <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">{group.type}</h3>
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-1 custom-scrollbar">
                    {group.options.map(option => (
                      <label key={option.value} className="flex items-center justify-between gap-2 min-h-[38px] py-1 cursor-pointer group">
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            name={`variants[${group.type}][]`}
                            value={option.value}
                            defaultChecked={isVariantActive(group.type, option.value)}
                            className="w-4 h-4 text-[#717fe0] border-gray-300 rounded focus:ring-[#717fe0]"
                          />
                          <span className="text-gray-600 group-hover:text-[#717fe0] truncate">{option.value}</span>
                        </span>
                        <span className="text-xs text-gray-400">{option.products_count}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}

              <div className="template-1-filter-buttons">
                <Link href={resetAllUrl}>Clear</Link>
                <button type="submit">Apply Filter</button>
              </div>
              </form>
            </>
          )}

          {activeFilterChips.length > 0 && (
            <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Active filters">
              {activeFilterChips.map(chip => (
                <Link
                  key={chip.key}
                  href={chip.href}
                  className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-800 transition hover:bg-indigo-100"
                >
                  <span>{chip.label}</span>
                  <span aria-hidden="true" className="text-sm leading-none">&times;</span>
                </Link>
              ))}
              <Link href={resetAllUrl} className="text-xs font-semibold text-gray-600 hover:underline px-2">Clear all</Link>
            </div>
          )}

          <p className="template-1-result-count">{loadedProducts.total} products found</p>

          {loadedProducts.data.length === 0 ? (
            <div className="template-1-empty">
              <h2>No products found</h2>
              <p>Try adjusting your filters or search term.</p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link href={resetAllUrl}>Clear all filters</Link>
                {activeCategory && q && (
                  <Link href={allProductsSearchUrl}>Search &ldquo;{q}&rdquo; in all products</Link>
                )}
              </div>
            </div>
          ) : (
            <>
              <div className={`grid ${productGridClass} gap-7 sm:gap-8 lg:gap-x-7 lg:gap-y-12`}>
                {loadedProducts.data.map((product, index) => (
                  <ProductCard key={product.id} product={product} priority={index < 4} />
                ))}
              </div>

              {loadMoreButton}
            </>
          )}
        </main>
      </StorefrontLayout>
    );
  }

  return (
    <StorefrontLayout activeCategory={activeCategory}>
      <Head title={seo?.title || title} />
      
      <main className="storefront-shop-page max-w-[1440px] mx-auto px-4 sm:px-5 py-5 sm:py-6">
        <CategoryTrail path={categoryPath} children={browseCategories} />
        <div className="flex flex-col lg:flex-row gap-5 lg:gap-6">
          
          {/* Overlay for mobile filter */}
          {isFilterOpen && (
            <div 
              className="fixed inset-0 bg-black/50 z-[70] lg:hidden"
              onClick={() => setIsFilterOpen(false)}
            />
          )}

          {/* ===== FILTER SIDEBAR ===== */}
          <aside
            role={isFilterOpen ? 'dialog' : undefined}
            aria-modal={isFilterOpen ? 'true' : undefined}
            aria-label="Product filters"
            className={`fixed inset-y-0 left-0 z-[80] w-[300px] max-w-[90%] bg-white p-0 shadow-2xl transition-transform duration-300 overflow-y-auto lg:static lg:z-auto lg:w-[252px] xl:w-[270px] lg:shrink-0 lg:translate-x-0 lg:overflow-visible lg:p-0 lg:shadow-none lg:bg-transparent lg:transition-none ${isFilterOpen ? 'translate-x-0 visible' : '-translate-x-full invisible lg:visible'}`}
          >
            <form
              key={urlQueryString || 't2-clean'}
              onSubmit={handleFilterSubmit}
              className="bg-white lg:rounded-xl lg:border lg:border-gray-100 p-5 pb-0 lg:pb-5 space-y-6 lg:sticky lg:top-[calc(var(--storefront-sticky-h,72px)+1rem)] lg:max-h-[calc(100vh-var(--storefront-sticky-h,72px)-2rem)] lg:overflow-y-auto custom-scrollbar"
            >
              
              {selectedMinRating && <input type="hidden" name="min_rating" value={selectedMinRating} />}
              {q && <input type="hidden" name="q" value={q} />}
              {collectionHiddenInputs}
              
              <div className="flex items-center justify-between lg:hidden border-b border-gray-100 pb-3 -mt-1">
                <span className="font-extrabold text-gray-900 text-lg">Filters</span>
                <button type="button" onClick={() => setIsFilterOpen(false)} aria-label="Close filters" className="grid h-11 w-11 place-items-center rounded-md bg-gray-50 text-gray-600 hover:bg-gray-100">
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 6l12 12M18 6 6 18"/></svg>
                </button>
              </div>

              {/* Contextual Categories (shown on /shop, search results, or parent categories with subcategories) */}
              {showCategoryFilter && (
                <>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">{activeCategory && !q ? 'Subcategories' : 'Categories'}</h3>
                    <ul className="space-y-1.5 text-sm max-h-72 lg:max-h-none overflow-y-auto lg:overflow-visible pr-1 custom-scrollbar">
                      <li>
                        <Link href={buildCategoryHref(null)} className={`flex items-center justify-between py-1 group ${!activeCategory && !isCollectionView ? 'text-[#f15a24] font-bold' : 'text-gray-600 hover:text-[#f15a24]'}`}>
                          <span className="truncate">All Products</span>
                          <span className={`text-xs px-2 py-0.5 rounded-full ${!activeCategory && !isCollectionView ? 'bg-[#f15a24]/10 text-[#f15a24]' : 'bg-gray-100 text-gray-500 group-hover:bg-[#f15a24]/10 group-hover:text-[#f15a24]'}`}>
                            {displayedAllProductsCount}
                          </span>
                        </Link>
                      </li>
                      {activeCategory && !q && parentCategory && (
                        <li>
                          <Link href={buildCategoryHref(parentCategory.slug)} className="flex items-center justify-between py-1 text-gray-600 hover:text-[#f15a24] font-medium">
                            <span className="truncate">&larr; {parentCategory.name}</span>
                          </Link>
                        </li>
                      )}
                      <TemplateTwoCategoryLinks categories={sidebarCategories} activeCategory={activeCategory} buildCategoryHref={buildCategoryHref} hideEmpty />
                    </ul>
                  </div>

                  <div className="h-px bg-gray-100"></div>
                </>
              )}

              {/* Price Range */}
              <div>
                <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Price Range</h3>
                <div className="flex items-center gap-2">
                  <div className="flex items-center flex-1 border border-gray-200 rounded-lg overflow-hidden focus-within:border-[#f15a24] focus-within:ring-1 focus-within:ring-[#f15a24] transition-all">
                    <span className="pl-3 text-xs text-gray-400 font-medium">৳</span>
                    <input type="number" id="t2-min-price" aria-label="Minimum price" name="min" min="0" max={maxPrice} defaultValue={minVal} placeholder="Min" className="w-full min-w-0 px-2 py-2 text-sm focus:outline-none bg-transparent" />
                  </div>
                  <span className="text-gray-400 shrink-0">–</span>
                  <div className="flex items-center flex-1 border border-gray-200 rounded-lg overflow-hidden focus-within:border-[#f15a24] focus-within:ring-1 focus-within:ring-[#f15a24] transition-all">
                    <span className="pl-3 text-xs text-gray-400 font-medium">৳</span>
                    <input type="number" id="t2-max-price" aria-label="Maximum price" name="max" min="0" max={maxPrice} defaultValue={maxVal} placeholder="Max" className="w-full min-w-0 px-2 py-2 text-sm focus:outline-none bg-transparent" />
                  </div>
                </div>
                {scopeRangeText && <p className="mt-1.5 text-[11px] text-gray-500">{scopeRangeText}</p>}
              </div>

              {/* Average Rating */}
              {showRatingFilter && (
                <>
                  <div className="h-px bg-gray-100"></div>
                  <div>
                    <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Average Rating</h3>
                    <ul className="space-y-1 text-sm">
                      {[5, 4, 3, 2, 1].map((stars) => {
                        const isActive = Number(selectedMinRating) === stars;
                        const count = ratingCounts?.[stars];
                        const isMuted = showCounts && count !== undefined && Number(count) === 0 && !isActive;
                        return (
                          <li key={stars}>
                            <button
                              type="button"
                              onClick={() => setSelectedMinRating(isActive ? '' : String(stars))}
                              aria-pressed={isActive}
                              className={`flex w-full items-center justify-between gap-2 text-left min-h-[40px] py-1 ${isActive ? 'font-bold text-[#c83e0b]' : 'text-gray-600 hover:text-[#c83e0b]'} ${isMuted ? 'opacity-50' : ''}`}
                            >
                              <span className="flex items-center gap-2">
                                <span className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${isActive ? 'bg-[#c83e0b] border-[#c83e0b]' : 'border-gray-300'}`}>
                                  {isActive && <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>}
                                </span>
                                <span className="flex items-center gap-0.5">
                                  <span className="text-amber-400 tracking-tight leading-none text-base">{'★'.repeat(stars)}</span>
                                  <span className="text-gray-200 tracking-tight leading-none text-base">{'★'.repeat(5 - stars)}</span>
                                </span>
                                <span className="text-xs text-gray-500">& Up</span>
                              </span>
                              {showCounts && count !== undefined && (
                                <span className="text-xs text-gray-400">{count}</span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                      {selectedMinRating && (
                        <li className="pt-1">
                          <button
                            type="button"
                            onClick={() => setSelectedMinRating('')}
                            className="text-xs font-semibold text-[#c83e0b] hover:underline pl-6"
                          >
                            Clear rating
                          </button>
                        </li>
                      )}
                    </ul>
                  </div>
                </>
              )}

              {/* Brands (multi-select) */}
              {brandOptions.length > 0 && (
                <>
                  <div className="h-px bg-gray-100"></div>
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider">Brands</h3>
                      <Link
                        href={activeBrandsList.length > 0 ? removeGroupValueUrl(['brands', 'brand'], null) : formAction}
                        className={`text-xs font-semibold ${activeBrandsList.length > 0 ? 'text-[#c83e0b] hover:underline' : 'text-gray-400 pointer-events-none'}`}
                      >
                        All Brands
                      </Link>
                    </div>
                    <ul className="space-y-1 max-h-56 lg:max-h-none overflow-y-auto lg:overflow-visible text-sm pr-1 custom-scrollbar">
                      {brandOptions.map((brand) => (
                        <li key={brand.name}>
                          <label className="flex items-center justify-between gap-2.5 min-h-[40px] py-1 cursor-pointer text-gray-600 hover:text-[#c83e0b] group">
                            <span className="flex items-center gap-2.5 min-w-0">
                              <input type="checkbox" name="brands[]" value={brand.name} defaultChecked={activeBrandsList.includes(brand.name)} className="w-4 h-4 rounded text-[#c83e0b] border-gray-300 focus:ring-[#c83e0b]" />
                              <span className="truncate group-hover:font-medium">{brand.name}</span>
                            </span>
                            {showCounts && brand.products_count !== null && (
                              <span className="text-xs text-gray-400">{brand.products_count}</span>
                            )}
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}

              <div className="h-px bg-gray-100"></div>

              {/* Stock Availability */}
              <div>
                <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Availability</h3>
                <ul className="space-y-1 text-sm">
                  {availabilityOptions.map((opt) => {
                    const isChecked = activeAvailability.includes(opt.value);
                    const isMuted = showCounts && Number(opt.count || 0) === 0 && !isChecked;
                    return (
                      <li key={opt.value}>
                        <label className={`flex items-center justify-between gap-2.5 min-h-[40px] py-1 group ${isMuted ? 'cursor-not-allowed opacity-50 text-gray-400' : 'cursor-pointer text-gray-600 hover:text-[#c83e0b]'}`}>
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              name="availability[]"
                              value={opt.value}
                              defaultChecked={isChecked}
                              disabled={isMuted}
                              className="w-4 h-4 rounded text-[#c83e0b] border-gray-300 focus:ring-[#c83e0b] disabled:cursor-not-allowed"
                            />
                            <span className={isMuted ? '' : 'group-hover:font-medium'}>{opt.label}</span>
                          </span>
                          {showCounts && <span className="text-xs text-gray-400">{opt.count ?? 0}</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="h-px bg-gray-100"></div>

              {/* Deals & Delivery */}
              <div>
                <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">Deals &amp; Delivery</h3>
                <ul className="space-y-1 text-sm">
                  {dealOptions.map((opt) => {
                    const isMuted = showCounts && Number(opt.count || 0) === 0 && !opt.checked;
                    return (
                      <li key={opt.name}>
                        <label className={`flex items-center justify-between gap-2.5 min-h-[40px] py-1 group ${isMuted ? 'cursor-not-allowed opacity-50 text-gray-400' : 'cursor-pointer text-gray-600 hover:text-[#c83e0b]'}`}>
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              name={opt.name}
                              value="1"
                              defaultChecked={opt.checked}
                              disabled={isMuted}
                              className="w-4 h-4 rounded text-[#c83e0b] border-gray-300 focus:ring-[#c83e0b] disabled:cursor-not-allowed"
                            />
                            <span className={isMuted ? '' : 'group-hover:font-medium'}>{opt.label}</span>
                          </span>
                          {showCounts && <span className="text-xs text-gray-400">{opt.count ?? 0}</span>}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {variantFilters?.length > 0 && variantFilters.map(group => (
                <div key={group.type}>
                  <div className="h-px bg-gray-100 mb-6"></div>
                  <h3 className="text-sm font-bold text-gray-900 mb-3 uppercase tracking-wider">{group.type}</h3>
                  <ul className="space-y-1 max-h-56 lg:max-h-none overflow-y-auto lg:overflow-visible text-sm pr-1 custom-scrollbar">
                    {group.options.map(option => (
                      <li key={option.value}>
                        <label className="flex items-center justify-between gap-2.5 min-h-[40px] py-1 cursor-pointer text-gray-600 hover:text-[#c83e0b] group">
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              name={`variants[${group.type}][]`}
                              value={option.value}
                              defaultChecked={isVariantActive(group.type, option.value)}
                              className="w-4 h-4 rounded text-[#c83e0b] border-gray-300 focus:ring-[#c83e0b]"
                            />
                            <span className="truncate group-hover:font-medium">{option.value}</span>
                          </span>
                          <span className="text-xs text-gray-400">{option.products_count}</span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}

              <div className="space-y-3 sticky bottom-0 lg:static bg-white border-t border-gray-100 lg:border-gray-50 -mx-5 px-5 py-4 lg:py-0 lg:pt-4 mt-6">
                <button type="submit" className="w-full rounded-full bg-[#c83e0b] text-white text-sm font-bold py-3 hover:bg-[#a83207] transition shadow-md shadow-[#c83e0b]/20">
                  Apply Filters
                </button>
                <Link href={resetAllUrl} className="block w-full text-center text-sm font-semibold text-gray-600 hover:text-gray-900 transition py-1">
                  Reset All
                </Link>
              </div>
            </form>
          </aside>

          {/* ===== RESULTS ===== */}
          <div className="flex-1 min-w-0">
            <div style={{ top: 'var(--storefront-sticky-h, 64px)' }} className="sticky z-30 -mx-4 mb-4 flex items-center justify-between gap-2 border-y border-slate-200/80 bg-white/95 px-4 py-2.5 backdrop-blur-md lg:hidden">
              <button
                type="button"
                onClick={() => setIsFilterOpen(true)}
                className="inline-flex min-h-10 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-800 shadow-xs hover:bg-slate-50"
              >
                <svg className="h-4 w-4 text-[#c83e0b]" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 6.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z"/></svg>
                Filters
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#c83e0b] px-1.5 text-[11px] font-bold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <p className="text-xs sm:text-sm text-slate-600 whitespace-nowrap"><span className="font-bold text-slate-900">{products.total}</span> items</p>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-gray-100 p-4 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
              <div>
                <h1 className="text-lg sm:text-xl font-extrabold text-gray-900 tracking-tight truncate">
                  {title}
                </h1>
                {activeCategory && q && (
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span>Searching inside <strong className="text-slate-900">{activeCategory.name}</strong> for &ldquo;{q}&rdquo;</span>
                    <Link href={allProductsSearchUrl} className="font-bold text-[#c83e0b] hover:underline">
                      Switch to all store products &rarr;
                    </Link>
                  </p>
                )}
                {activeCategory && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-gray-600">{String(activeCategory.description || activeCategory.meta_description || '').replace(/<[^>]*>/g, '')}</p>}
                <p className="text-sm text-gray-500 mt-1 hidden lg:block"><span className="font-bold text-gray-900">{products.total}</span> {Number(products.total) === 1 ? 'product' : 'products'} found</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                <select
                  aria-label="Order products"
                  value={sort || defaultSort}
                  onChange={handleSortChange} 
                  className="flex-1 sm:w-48 border-gray-200 rounded-lg text-sm px-3 py-2 focus:ring-[#f2541c] focus:border-[#f2541c] bg-gray-50 cursor-pointer font-medium text-gray-700"
                >
                  {q && <option value="relevance">Sort: Best Match</option>}
                  <option value="popular">Sort: Popular</option>
                  <option value="newest">Newest First</option>
                  <option value="price_low">Price: Low to High</option>
                  <option value="price_high">Price: High to Low</option>
                  <option value="discount">Biggest Discount</option>
                  <option value="rating">Top Rated</option>
                  <option value="most_reviewed">Most Reviewed</option>
                  <option value="name">Name: A–Z</option>
                </select>
                <select
                  aria-label="Products per page"
                  value={perPageOptions.includes(activePerPage) && urlParams.get('per_page') ? String(activePerPage) : ''}
                  onChange={handlePerPageChange}
                  className="w-32 border-gray-200 rounded-lg text-sm px-2.5 py-2 focus:ring-[#f2541c] focus:border-[#f2541c] bg-gray-50 cursor-pointer font-medium text-gray-700"
                >
                  <option value="">Default ({resolvedDefaultPerPage})</option>
                  {perPageOptions.map(count => (
                    <option key={count} value={String(count)}>{count} / page</option>
                  ))}
                </select>
              </div>
            </div>

            {activeFilterChips.length > 0 && (
              <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Active filters">
                {activeFilterChips.map(chip => (
                  <Link
                    key={chip.key}
                    href={chip.href}
                    className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-[#c2410c] transition hover:bg-orange-100"
                  >
                    <span>{chip.label}</span>
                    <span aria-hidden="true" className="text-sm leading-none">&times;</span>
                  </Link>
                ))}
                <Link
                  href={resetAllUrl}
                  className="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline"
                >
                  Clear all
                </Link>
              </div>
            )}

            {loadedProducts.data.length === 0 ? (
              <div className="bg-white rounded-xl border border-dashed border-gray-200 p-12 sm:p-20 text-center text-gray-500 flex flex-col items-center">
                <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center mb-4">
                  <svg className="w-8 h-8 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" /></svg>
                </div>
                <h3 className="text-lg font-bold text-gray-900 mb-1">No products found</h3>
                <p className="text-sm mb-6">Try adjusting your filters or search term to find what you're looking for.</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Link href={resetAllUrl} className="inline-flex bg-[#f15a24]/10 text-[#c83e0b] font-bold text-sm px-6 py-2.5 rounded-full hover:bg-[#c83e0b] hover:text-white transition-colors">
                    Clear all filters
                  </Link>
                  {activeCategory && q && (
                    <Link href={allProductsSearchUrl} className="inline-flex border border-gray-200 bg-white text-gray-700 font-bold text-sm px-6 py-2.5 rounded-full hover:border-[#c83e0b] hover:text-[#c83e0b] transition-colors">
                      Search &ldquo;{q}&rdquo; in all products
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <>
                <div className={`grid ${productGridClass} gap-3 sm:gap-4 lg:gap-5`}>
                  {loadedProducts.data.map((product, index) => (
                    <ProductCard key={product.id} product={product} priority={index < 4} />
                  ))}
                </div>

                {loadMoreButton}
              </>
            )}
          </div>
        </div>
      </main>
    </StorefrontLayout>
  );
}
