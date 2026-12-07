<?php

namespace App\Http\Controllers\Admin;

use Inertia\Inertia;


use App\Http\Controllers\Controller;
use App\Models\Banner;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImage;
use App\Services\CategoryHierarchyService;
use App\Services\MediaLifecycleService;
use App\Services\StorefrontPageCache;
use App\Support\PublicUploader;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class BannerController extends Controller
{
    private const SORTS = ['placement_position', 'newest', 'position_asc', 'title_asc'];

    public function index(Request $request)
    {
        $search = trim((string) $request->input('q', ''));
        $category = $request->input('category');
        $productStatus = $request->input('status', $request->input('product_status', 'all'));
        $bannerStatus = $request->input('banner_status', 'all');
        $styleFilter = $request->input('style', 'all');
        $imageType = $request->input('image_type', $request->input('filter', 'all'));
        $bannerUsageFilter = $request->input('banner_usage', $request->input('placement', 'all'));
        $stockOperator = $request->input('stock_operator', 'any');
        $stockValue = $request->input('stock_value');
        $sort = in_array($request->input('sort', ''), self::SORTS, true) ? (string) $request->input('sort') : 'placement_position';
        $perPage = (int) $request->input('per_page', 24);

        $category = is_numeric($category) ? (int) $category : null;
        $categoryIds = $category
            ? (Category::find($category)?->selfAndDescendantIds() ?? [$category])
            : [];
        $productStatus = match ($productStatus) {
            'active', 'published' => 'published',
            'inactive', 'unpublished' => 'unpublished',
            default => 'all',
        };
        $bannerStatus = in_array($bannerStatus, ['all', 'active', 'hidden'], true) ? $bannerStatus : 'all';
        $styleFilter = in_array($styleFilter, array_keys(Banner::STYLES), true) ? $styleFilter : 'all';
        $imageType = in_array($imageType, ['all', 'primary'], true) ? $imageType : 'all';
        $bannerUsageFilter = in_array($bannerUsageFilter, array_keys(Banner::PLACEMENTS), true) ? $bannerUsageFilter : 'all';
        $stockOperator = in_array($stockOperator, ['any', 'in_stock', 'out_of_stock', 'gt', 'gte', 'eq', 'lte', 'lt'], true)
            ? $stockOperator
            : 'any';
        $stockValue = is_numeric($stockValue) ? max(0, min(1000000, (int) $stockValue)) : null;
        $perPage = in_array($perPage, [24, 48, 100], true) ? $perPage : 24;

        $tokens = $search !== '' ? (preg_split('/\s+/u', $search, 20, PREG_SPLIT_NO_EMPTY) ?: []) : [];

        $query = Banner::with('product:id,name,sku,slug,is_published,category_id', 'product.category:id,name')
            ->when($tokens !== [], function ($q) use ($tokens) {
                foreach ($tokens as $token) {
                    $like = '%'.$this->escapeLike($token).'%';
                    $q->where(function ($inner) use ($token, $like) {
                        if (preg_match('/^#?(\d+)$/', $token, $m)) {
                            $inner->where('id', (int) $m[1])
                                ->orWhereRaw("LOWER(COALESCE(title, '')) LIKE ? ESCAPE '!'", [$like]);
                        } else {
                            $inner->whereRaw("LOWER(COALESCE(title, '')) LIKE ? ESCAPE '!'", [$like]);
                        }
                        $inner->orWhereRaw("LOWER(COALESCE(subtitle, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(badge, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(button_text, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(link_url, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(image, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(style, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereIn('image', ProductImage::query()
                                ->select('path')
                                ->whereRaw("LOWER(COALESCE(alt, '')) LIKE ? ESCAPE '!'", [$like]))
                            ->orWhereHas('product', function ($product) use ($like) {
                                $product->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(sku, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(brand, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereHas('category', fn ($cat) => $cat->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$like]));
                            });
                    });
                }
            })
            ->when($categoryIds !== [], fn ($q) => $q->whereHas('product', fn ($product) => $product->whereIn('category_id', $categoryIds)))
            ->when($productStatus === 'published', fn ($q) => $q->whereHas('product', fn ($product) => $product->where('is_published', true)))
            ->when($productStatus === 'unpublished', fn ($q) => $q->whereHas('product', fn ($product) => $product->where('is_published', false)))
            ->when($bannerStatus === 'active', fn ($q) => $q->where('is_active', true))
            ->when($bannerStatus === 'hidden', fn ($q) => $q->where('is_active', false))
            ->when($styleFilter !== 'all', fn ($q) => $q->where('style', $styleFilter))
            ->when($imageType === 'primary', fn ($q) => $q->whereIn('image', ProductImage::query()
                ->select('path')
                ->where('is_primary', true)))
            ->when($bannerUsageFilter !== 'all', fn ($q) => $q->where('placement', $bannerUsageFilter))
            ->when($stockOperator === 'in_stock', function ($q) {
                $q->whereHas('product', fn ($product) => $product->where(function ($stockQuery) {
                    $stockQuery->whereRaw('(stock_quantity + sourced_stock_quantity) > 0')
                        ->orWhereHas('variants', fn ($variantQuery) => $variantQuery->where('stock', '>', 0));
                }));
            })
            ->when($stockOperator === 'out_of_stock', function ($q) {
                $q->whereHas('product', fn ($product) => $product
                    ->whereRaw('(stock_quantity + sourced_stock_quantity) <= 0')
                    ->whereDoesntHave('variants', fn ($variantQuery) => $variantQuery->where('stock', '>', 0)));
            })
            ->when($stockValue !== null && in_array($stockOperator, ['gt', 'gte', 'eq', 'lte', 'lt'], true), function ($q) use ($stockOperator, $stockValue) {
                $operator = ['gt' => '>', 'gte' => '>=', 'eq' => '=', 'lte' => '<=', 'lt' => '<'][$stockOperator];
                $q->whereHas('product', fn ($product) => $product->whereRaw("(stock_quantity + sourced_stock_quantity) {$operator} ?", [$stockValue]));
            });

        match ($sort) {
            'newest' => $query->orderByDesc('id'),
            'position_asc' => $query->orderBy('position')->orderBy('id'),
            'title_asc' => $query->orderByRaw("LOWER(COALESCE(title, '')) ASC")->orderBy('id'),
            default => $query->orderBy('placement')->orderBy('position')->orderBy('id'),
        };

        $banners = $query->paginate($perPage)->withQueryString();
        $user = $request->user();

        return Inertia::render('Admin/Banners/Index', [
            'banners'    => $banners,
            'placements' => Banner::PLACEMENTS,
            'styles'     => Banner::STYLES,
            'categories' => array_map(fn (array $cat): array => [
                'id' => $cat['id'],
                'name' => $cat['name'],
                'label' => $cat['label'] ?? $cat['name'],
            ], app(CategoryHierarchyService::class)->options()),
            'filters'    => [
                'q'              => $search,
                'category'       => $category,
                'product_status' => $productStatus,
                'banner_status'  => $bannerStatus,
                'style'          => $styleFilter,
                'image_type'     => $imageType,
                'banner_usage'   => $bannerUsageFilter,
                'stock_operator' => $stockOperator,
                'stock_value'    => $stockValue,
                'sort'           => $sort,
                'per_page'       => $perPage,
            ],
            'summary'    => [
                'total' => Banner::count(),
                'active' => Banner::where('is_active', true)->count(),
                'hidden' => Banner::where('is_active', false)->count(),
                'hero' => Banner::where('placement', 'hero')->count(),
                'hero_side' => Banner::where('placement', 'hero_side')->count(),
                'middle' => Banner::where('placement', 'middle')->count(),
                'with_product' => Banner::whereNotNull('product_id')->count(),
            ],
            'total'           => Banner::count(),
            'canAdd'          => $user->hasPermission('banners.add'),
            'canEdit'         => $user->hasPermission('banners.edit'),
            'canDelete'       => $user->hasPermission('banners.delete'),
            'canViewProducts' => $user->hasPermission('products.view'),
        ]);
    }

    public function create(Request $request)
    {
        return Inertia::render('Admin/Banners/Form', [
            'banner'         => new Banner(['is_active' => true, 'placement' => 'hero', 'style' => 'brand', 'position' => 0]),
            'placements'     => Banner::PLACEMENTS,
            'styles'         => Banner::STYLES,
            'products'       => $this->bannerProducts(),
            'canViewBanners' => $request->user()->hasPermission('banners.view'),
            'canDelete'      => false,
        ]);
    }

    public function store(Request $request)
    {
        $data = $this->validateData($request);
        $data = $this->sanitizeBannerData($data);
        $data['is_active'] = $request->boolean('is_active');
        $this->handleImage($request, $data);

        Banner::create($data);

        return redirect()->route('admin.banners.index')->with('status', 'Banner created.');
    }

    public function edit(Request $request, Banner $banner)
    {
        return Inertia::render('Admin/Banners/Form', [
            'banner'         => $banner,
            'placements'     => Banner::PLACEMENTS,
            'styles'         => Banner::STYLES,
            'products'       => $this->bannerProducts(),
            'canViewBanners' => $request->user()->hasPermission('banners.view'),
            'canDelete'      => $request->user()->hasPermission('banners.delete'),
        ]);
    }

    public function update(Request $request, Banner $banner)
    {
        $data = $this->validateData($request);
        $data = $this->sanitizeBannerData($data);
        $data['is_active'] = $request->boolean('is_active');
        $this->handleImage($request, $data, $banner);

        $banner->update($data);

        return redirect()->route('admin.banners.index')->with('status', 'Banner updated.');
    }

    public function toggle(Banner $banner)
    {
        $banner->update(['is_active' => ! $banner->is_active]);

        return back()->with('status', $banner->is_active ? 'Banner is now visible on the storefront.' : 'Banner hidden from the storefront.');
    }

    /** Update visibility for several banner records at once. */
    public function bulkStatus(Request $request)
    {
        $data = $request->validate([
            'ids'         => ['required', 'array', 'min:1', 'max:200'],
            'ids.*'       => ['integer', 'distinct', 'exists:banners,id'],
            'bulk_action' => ['required', 'in:activate,deactivate'],
        ]);

        $active = $data['bulk_action'] === 'activate';
        Banner::whereIn('id', $data['ids'])->update(['is_active' => $active]);
        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', count($data['ids']) . ' banner(s) ' . ($active ? 'activated.' : 'hidden.'));
    }

    /** Apply display placement settings to several banners at once. */
    public function bulkPosition(Request $request)
    {
        $positions = 'top-left,top-center,top-right,center-left,center-center,center-right,bottom-left,bottom-center,bottom-right';
        $data = $request->validate([
            'ids'               => ['required', 'array', 'min:1', 'max:200'],
            'ids.*'             => ['integer', 'distinct', 'exists:banners,id'],
            'text_position'     => ['required', 'in:' . $positions],
            'image_position'    => ['required', 'in:' . $positions],
            'image_orientation' => ['required', 'in:landscape,portrait,square'],
        ]);

        Banner::whereIn('id', $data['ids'])->update([
            'text_position'     => $data['text_position'],
            'image_position'    => $data['image_position'],
            'image_orientation' => $data['image_orientation'],
        ]);
        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', count($data['ids']) . ' banner(s) display position updated.');
    }

    /** Delete several banners at once. */
    public function bulkDelete(Request $request)
    {
        $data = $request->validate([
            'ids'   => ['required', 'array', 'min:1', 'max:200'],
            'ids.*' => ['integer', 'distinct', 'exists:banners,id'],
        ]);

        $banners = DB::transaction(function () use ($data) {
            $rows = Banner::whereIn('id', $data['ids'])->get(['id', 'image']);
            Banner::whereIn('id', $data['ids'])->delete();
            return $rows;
        });

        foreach ($banners as $banner) {
            app(MediaLifecycleService::class)->release($banner->image, ['banner_ids' => [$banner->id]]);
        }
        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', count($data['ids']) . ' banner(s) deleted.');
    }

    public function destroy(Banner $banner)
    {
        $image = $banner->image;
        $bannerId = $banner->id;
        $banner->delete();
        app(MediaLifecycleService::class)->release($image, ['banner_ids' => [$bannerId]]);

        return redirect()->route('admin.banners.index')->with('status', 'Banner deleted.');
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value));
    }

    private function validateData(Request $request): array
    {
        return $request->validate([
            'title'       => ['nullable', 'string', 'max:180'],
            'subtitle'    => ['nullable', 'string', 'max:400'],
            'badge'       => ['nullable', 'string', 'max:60'],
            'link_url'    => ['nullable', 'string', 'max:255', 'regex:#^(?:https?://[^\s]+|/[^\s]*)$#i'],
            'product_id'  => ['nullable', 'integer', 'exists:products,id'],
            'button_text' => ['nullable', 'string', 'max:60'],
            'placement'   => ['required', 'in:' . implode(',', array_keys(Banner::PLACEMENTS))],
            'style'       => ['required', 'in:' . implode(',', array_keys(Banner::STYLES))],
            'text_position'  => ['nullable', 'in:top-left,top-center,top-right,center-left,center-center,center-right,bottom-left,bottom-center,bottom-right,left,center,right'],
            'image_position' => ['nullable', 'in:top-left,top-center,top-right,center-left,center-center,center-right,bottom-left,bottom-center,bottom-right,left,center,right'],
            'image_orientation' => ['nullable', 'in:landscape,portrait,square'],
            'position'    => ['nullable', 'integer', 'min:0'],
            'image_file'  => ['nullable', 'file', 'mimes:jpg,jpeg,png,webp,gif', 'max:5120'],
            'image_url'   => ['nullable', 'url', 'max:255'],
        ]);
    }

    private function handleImage(Request $request, array &$data, ?Banner $banner = null): void
    {
        unset($data['image_file'], $data['image_url']);

        if ($request->boolean('remove_image')) {
            if ($banner?->image) {
                app(MediaLifecycleService::class)->release($banner->image, ['banner_ids' => [$banner->id]]);
            }
            $data['image'] = null;
        } elseif ($path = PublicUploader::storeFromRequest($request, 'image_file', 'banners', 'jpg')) {
            if ($banner?->image) {
                app(MediaLifecycleService::class)->release($banner->image, ['banner_ids' => [$banner->id]]);
            }
            $data['image'] = $path;
        } elseif ($request->filled('image_url')) {
            if ($banner?->image && $banner->image !== $request->input('image_url')) {
                app(MediaLifecycleService::class)->release($banner->image, ['banner_ids' => [$banner->id]]);
            }
            $data['image'] = $request->input('image_url');
        }
    }

    private function deleteStoredImage(?string $path): void
    {
        if (! $path || str_starts_with($path, 'http')) {
            return;
        }

        $relative = ltrim($path, '/');
        if (str_starts_with($relative, 'uploads/')) {
            PublicUploader::delete($relative);

            return;
        }

        Storage::disk('public')->delete($relative);
    }

    private function sanitizeBannerData(array $data): array
    {
        $data['position'] = (isset($data['position']) && trim((string) $data['position']) !== '')
            ? max(0, (int) $data['position'])
            : 0;

        foreach (['title', 'subtitle', 'badge', 'link_url', 'button_text'] as $field) {
            if (isset($data[$field])) {
                $trimmed = trim((string) $data[$field]);
                $data[$field] = $trimmed !== '' ? $trimmed : null;
            }
        }

        $positions = ['top-left', 'top-center', 'top-right', 'center-left', 'center-center', 'center-right', 'bottom-left', 'bottom-center', 'bottom-right'];
        $legacyPositions = ['left' => 'center-left', 'center' => 'center-center', 'right' => 'center-right'];
        foreach (['text_position' => 'center-left', 'image_position' => 'center-center'] as $field => $default) {
            if (array_key_exists($field, $data)) {
                $raw = (string) ($data[$field] ?? '');
                $value = $legacyPositions[$raw] ?? $raw;
                $data[$field] = in_array($value, $positions, true) ? $value : $default;
            }
        }

        if (array_key_exists('image_orientation', $data)) {
            $data['image_orientation'] = in_array($data['image_orientation'], ['landscape', 'portrait', 'square'], true)
                ? $data['image_orientation']
                : 'landscape';
        }

        return $data;
    }

    private function bannerProducts()
    {
        return Product::query()
            ->orderBy('name')
            ->get(['id', 'name', 'slug', 'is_published', 'regular_price', 'sale_price']);
    }
}
