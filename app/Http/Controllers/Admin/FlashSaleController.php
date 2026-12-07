<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Banner;
use App\Models\Category;
use App\Models\Product;
use App\Models\Setting;
use App\Services\CategoryHierarchyService;
use App\Services\StorefrontPageCache;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;
use Throwable;

class FlashSaleController extends Controller
{
    private const SORTS = ['newest', 'discount_desc', 'price_asc', 'price_desc', 'stock_desc', 'name_asc'];

    public function index(Request $request, CategoryHierarchyService $hierarchy)
    {
        $search = trim((string) $request->input('q', ''));
        $category = $request->input('category');
        $productStatus = $request->input('product_status', $request->input('status', 'all'));
        $imageType = $request->input('image_type', 'all');
        $bannerUsageFilter = $request->input('banner_usage', 'all');
        $stockOperator = $request->input('stock_operator', 'any');
        $stockValue = $request->input('stock_value');
        $priceAdjustmentFilter = $request->input('price_adjustment', '');
        $sort = in_array($request->input('sort', ''), self::SORTS, true) ? (string) $request->input('sort') : 'newest';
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
        $imageType = in_array($imageType, ['all', 'primary'], true) ? $imageType : 'all';
        $bannerUsageFilter = in_array($bannerUsageFilter, ['all', 'hero', 'hero_side', 'middle'], true)
            ? $bannerUsageFilter
            : 'all';
        $stockOperator = in_array($stockOperator, ['any', 'in_stock', 'out_of_stock', 'gt', 'gte', 'eq', 'lte', 'lt'], true)
            ? $stockOperator
            : 'any';
        $stockValue = is_numeric($stockValue) ? max(0, min(1000000, (int) $stockValue)) : null;
        $priceAdjustmentFilter = in_array($priceAdjustmentFilter, ['custom', 'fixed', 'percent', 'regular', 'untracked_discount', 'none'], true)
            ? $priceAdjustmentFilter
            : '';
        $perPage = in_array($perPage, [24, 48, 100], true) ? $perPage : 24;

        $flashProducts = Product::with(['images', 'category', 'supplierLinks.supplierProduct.supplier'])
            ->withSum('variants as variants_stock_sum', 'stock')
            ->where('is_flash_sale', true)
            ->orderBy('flash_sale_position')
            ->orderBy('id')
            ->get();

        $tokens = $search !== '' ? (preg_split('/\s+/u', $search, 20, PREG_SPLIT_NO_EMPTY) ?: []) : [];

        $availableQuery = Product::with(['images', 'category', 'supplierLinks.supplierProduct.supplier'])
            ->withSum('variants as variants_stock_sum', 'stock')
            ->where('is_flash_sale', false)
            ->when($productStatus === 'published', fn ($q) => $q->where('is_published', true))
            ->when($productStatus === 'unpublished', fn ($q) => $q->where('is_published', false))
            ->when($categoryIds !== [], fn ($q) => $q->whereIn('category_id', $categoryIds))
            ->when($imageType === 'primary', fn ($q) => $q->whereHas('images', fn ($image) => $image->where('is_primary', true)))
            ->when($priceAdjustmentFilter === 'custom', fn ($q) => $q->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery->whereNotNull('price_override')))
            ->when($priceAdjustmentFilter === 'fixed', fn ($q) => $q->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery->where('price_override->discount_mode', 'fixed')))
            ->when($priceAdjustmentFilter === 'percent', fn ($q) => $q->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery->where('price_override->discount_mode', 'percent')))
            ->when($priceAdjustmentFilter === 'regular', fn ($q) => $q->whereHas('supplierLinks', fn ($linkQuery) => $linkQuery
                ->whereNotNull('price_override')
                ->where('price_override->regular_mode', '!=', 'none')))
            ->when($priceAdjustmentFilter === 'untracked_discount', fn ($q) => $q
                ->whereNotNull('sale_price')
                ->whereColumn('sale_price', '<', 'regular_price')
                ->whereDoesntHave('supplierLinks', fn ($linkQuery) => $linkQuery->whereNotNull('price_override')))
            ->when($priceAdjustmentFilter === 'none', fn ($q) => $q->whereDoesntHave('supplierLinks', fn ($linkQuery) => $linkQuery->whereNotNull('price_override')))
            ->when($bannerUsageFilter !== 'all', function ($q) use ($bannerUsageFilter) {
                $q->whereHas('images', fn ($image) => $image->whereIn('path', Banner::query()
                    ->select('image')
                    ->where('placement', $bannerUsageFilter)
                    ->whereNotNull('image')));
            })
            ->when($stockOperator === 'in_stock', function ($q) {
                $q->where(function ($stockQuery) {
                    $stockQuery->whereRaw('(COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) > 0')
                        ->orWhereHas('variants', fn ($variantQuery) => $variantQuery->where('stock', '>', 0));
                });
            })
            ->when($stockOperator === 'out_of_stock', function ($q) {
                $q->whereRaw('(COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) <= 0')
                    ->whereDoesntHave('variants', fn ($variantQuery) => $variantQuery->where('stock', '>', 0));
            })
            ->when($stockValue !== null && in_array($stockOperator, ['gt', 'gte', 'eq', 'lte', 'lt'], true), function ($q) use ($stockOperator, $stockValue) {
                $operator = ['gt' => '>', 'gte' => '>=', 'eq' => '=', 'lte' => '<=', 'lt' => '<'][$stockOperator];
                $q->whereRaw("(COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) {$operator} ?", [$stockValue]);
            })
            ->when($tokens !== [], function ($q) use ($tokens) {
                foreach ($tokens as $token) {
                    $like = '%'.$this->escapeLike($token).'%';
                    $q->where(function ($inner) use ($token, $like) {
                        if (preg_match('/^#?(\d+)$/', $token, $m)) {
                            $inner->where('id', (int) $m[1])
                                ->orWhereRaw("LOWER(COALESCE(name, '')) LIKE ? ESCAPE '!'", [$like]);
                        } else {
                            $inner->whereRaw("LOWER(COALESCE(name, '')) LIKE ? ESCAPE '!'", [$like]);
                        }
                        $inner->orWhereRaw("LOWER(COALESCE(sku, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(brand, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereHas('category', fn ($cat) => $cat->whereRaw("LOWER(COALESCE(name, '')) LIKE ? ESCAPE '!'", [$like]))
                            ->orWhereHas('images', fn ($image) => $image->whereRaw("LOWER(COALESCE(alt, '')) LIKE ? ESCAPE '!'", [$like]))
                            ->orWhereHas('supplierLinks.supplierProduct', function ($supplierProduct) use ($like) {
                                $supplierProduct->whereRaw("LOWER(COALESCE(name, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(product_code, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(supplier_product_id, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(supplier_category_key, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(brand, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereHas('supplier', function ($supplier) use ($like) {
                                        $supplier->whereRaw("LOWER(COALESCE(name, '')) LIKE ? ESCAPE '!'", [$like])
                                            ->orWhereRaw("LOWER(COALESCE(key, '')) LIKE ? ESCAPE '!'", [$like]);
                                    });
                            });
                    });
                }
            });

        match ($sort) {
            'discount_desc' => $availableQuery->orderByRaw('CASE WHEN regular_price > 0 AND sale_price IS NOT NULL AND sale_price > 0 AND regular_price > sale_price THEN ((regular_price - sale_price) * 1.0 / regular_price) ELSE 0 END DESC')->orderByDesc('id'),
            'price_asc'     => $availableQuery->orderByRaw('COALESCE(NULLIF(sale_price, 0), regular_price) ASC')->orderByDesc('id'),
            'price_desc'    => $availableQuery->orderByRaw('COALESCE(NULLIF(sale_price, 0), regular_price) DESC')->orderByDesc('id'),
            'stock_desc'    => $availableQuery->orderByRaw('(COALESCE(stock_quantity, 0) + COALESCE(sourced_stock_quantity, 0)) DESC')->orderByDesc('id'),
            'name_asc'      => $availableQuery->orderByRaw("LOWER(COALESCE(name, '')) ASC")->orderBy('id'),
            default         => $availableQuery->latest()->orderByDesc('id'),
        };

        $available = $availableQuery->paginate($perPage)->withQueryString();

        $endsAt = setting('flash_sale_ends_at');
        $user = $request->user();

        $flashNeedsAttention = $flashProducts->filter(function (Product $p) {
            $combinedStock = (int) $p->stock_quantity + (int) $p->sourced_stock_quantity + (int) ($p->variants_stock_sum ?? 0);

            return ! $p->is_published || ($combinedStock <= 0 && ! $p->allow_backorder);
        })->count();

        $summary = [
            'flash_total'           => $flashProducts->count(),
            'flash_live'            => $flashProducts->filter(fn (Product $p) => (bool) $p->is_published)->count(),
            'flash_needs_attention' => $flashNeedsAttention,
            'available_total'       => Product::where('is_flash_sale', false)->count(),
        ];

        return Inertia::render('Admin/FlashSale/Index', [
            'flashProducts'            => $flashProducts,
            'available'                => $available,
            'categories'               => array_map(
                fn (array $opt) => ['id' => $opt['id'], 'name' => $opt['label'], 'depth' => $opt['depth']],
                $hierarchy->options()
            ),
            'q'                        => $search,
            'filters'                  => [
                'q'                => $search,
                'category'         => $category,
                'product_status'   => $productStatus,
                'image_type'       => $imageType,
                'banner_usage'     => $bannerUsageFilter,
                'stock_operator'   => $stockOperator,
                'stock_value'      => $stockValue,
                'price_adjustment' => $priceAdjustmentFilter,
                'sort'             => $sort,
                'per_page'         => $perPage,
            ],
            'summary'                  => $summary,
            'endsAt'                   => $endsAt,
            'timerExpired'             => $this->timerExpired($endsAt),
            'homepageLimit'            => min(48, max(1, (int) setting('homepage_flash_sale_limit', '10'))),
            'homepageFlashSaleEnabled' => setting('homepage_flash_sale_enabled', '1') === '1',
            'homepageFlashSaleOrder'   => setting('homepage_flash_sale_order', 'manual'),
            'canAdd'                   => $user->hasPermission('flash_sale.add'),
            'canEdit'                  => $user->hasPermission('flash_sale.edit'),
            'canDelete'                => $user->hasPermission('flash_sale.delete'),
            'canViewProducts'          => $user->hasPermission('products.view'),
            'canViewSettings'          => $user->hasPermission('settings.view'),
        ]);
    }

    public function updateEndsAt(Request $request)
    {
        $data = $request->validate([
            'flash_sale_ends_at' => ['nullable', 'date', 'after:now'],
        ]);

        $raw = (string) ($data['flash_sale_ends_at'] ?? '');
        if ($raw !== '') {
            $raw = str_replace('T', ' ', $raw);
            if (strlen($raw) === 16) {
                $raw .= ':00';
            }
        }

        Setting::put('flash_sale_ends_at', $raw);
        Setting::forgetCache();

        return back()->with('status', 'Flash sale end time saved.');
    }

    public function add(Product $product)
    {
        $nextPos = (int) Product::where('is_flash_sale', true)->max('flash_sale_position') + 1;

        $product->update([
            'is_flash_sale'       => true,
            'flash_sale_position' => $nextPos,
        ]);

        return back()->with('status', "“{$product->name}” added to Flash Sale.");
    }

    public function remove(Product $product)
    {
        $product->update([
            'is_flash_sale'       => false,
            'flash_sale_position' => 0,
        ]);

        return back()->with('status', "“{$product->name}” removed from Flash Sale.");
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids'         => ['required', 'array', 'min:1', 'max:200'],
            'ids.*'       => ['integer', 'distinct', 'exists:products,id'],
            'bulk_action' => ['required', 'in:add,remove'],
        ]);

        $ids = $data['ids'];
        $count = count($ids);

        if ($data['bulk_action'] === 'add') {
            DB::transaction(function () use ($ids) {
                $nextPos = (int) Product::where('is_flash_sale', true)->max('flash_sale_position');
                foreach (Product::whereIn('id', $ids)->where('is_flash_sale', false)->orderBy('id')->get() as $product) {
                    $product->update([
                        'is_flash_sale'       => true,
                        'flash_sale_position' => ++$nextPos,
                    ]);
                }
            });

            app(StorefrontPageCache::class)->invalidate();

            return back()->with('status', "{$count} product(s) added to Flash Sale.");
        }

        DB::transaction(function () use ($ids) {
            Product::whereIn('id', $ids)->where('is_flash_sale', true)->update([
                'is_flash_sale'       => false,
                'flash_sale_position' => 0,
            ]);
        });

        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', "{$count} product(s) removed from Flash Sale.");
    }

    public function reorder(Request $request)
    {
        $data = $request->validate([
            'order'   => ['required', 'array', 'min:1', 'max:200'],
            'order.*' => ['integer', 'distinct', 'exists:products,id'],
        ]);

        DB::transaction(function () use ($data) {
            foreach (array_values($data['order']) as $i => $id) {
                Product::where('id', $id)->where('is_flash_sale', true)->update([
                    'flash_sale_position' => $i,
                ]);
            }
        });

        app(StorefrontPageCache::class)->invalidate();

        if ($request->expectsJson()) {
            return response()->json(['message' => 'Flash sale order updated.']);
        }

        return back()->with('status', 'Flash sale order updated.');
    }

    private function timerExpired(?string $endsAt): bool
    {
        $value = trim((string) $endsAt);

        if ($value === '') {
            return false;
        }

        try {
            return Carbon::parse($value)->isPast();
        } catch (Throwable) {
            return false;
        }
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value));
    }
}
