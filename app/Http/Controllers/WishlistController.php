<?php

namespace App\Http\Controllers;

use App\Models\Product;
use App\Models\WishlistItem;
use App\Services\StorefrontImageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class WishlistController extends Controller
{
    public function index(Request $request): Response
    {
        $items = [];
        if ($request->user()) {
            $rows = WishlistItem::query()
                ->where('user_id', $request->user()->id)
                ->latest('id')
                ->limit(50)
                ->get();

            $resolved = $this->resolveProductsMap($rows->pluck('product_id')->all());
            foreach ($rows as $row) {
                if (isset($resolved[$row->product_id])) {
                    $items[] = [
                        ...$resolved[$row->product_id],
                        'variant_label' => $row->variant_label ?: null,
                    ];
                }
            }
        }

        return Inertia::render('Storefront/Wishlist', [
            'serverWishlist' => $items,
        ]);
    }

    public function resolve(Request $request): JsonResponse
    {
        $rawIds = $request->input('ids', []);
        if (is_string($rawIds)) {
            $rawIds = explode(',', $rawIds);
        }

        $ids = collect(is_array($rawIds) ? $rawIds : [])
            ->map(fn ($id) => (int) $id)
            ->filter(fn (int $id) => $id > 0)
            ->unique()
            ->take(50)
            ->values()
            ->all();

        if ($ids === []) {
            return response()->json(['items' => []]);
        }

        $resolved = $this->resolveProductsMap($ids);
        $ordered = [];
        foreach ($ids as $id) {
            if (isset($resolved[$id])) {
                $ordered[] = $resolved[$id];
            }
        }

        return response()->json(['items' => $ordered])
            ->header('Cache-Control', 'no-store');
    }

    public function toggle(Request $request): JsonResponse
    {
        $data = $request->validate([
            'product_id' => ['required', 'integer', 'exists:products,id'],
            'variant_label' => ['nullable', 'string', 'max:120'],
        ]);

        $variant = trim((string) ($data['variant_label'] ?? ''));
        $existing = WishlistItem::query()
            ->where('user_id', $request->user()->id)
            ->where('product_id', $data['product_id'])
            ->where('variant_label', $variant)
            ->first();

        if ($existing) {
            $existing->delete();
            $saved = false;
        } else {
            WishlistItem::create([
                'user_id' => $request->user()->id,
                'product_id' => $data['product_id'],
                'variant_label' => $variant,
            ]);
            $saved = true;
        }

        return response()->json([
            'saved' => $saved,
            'count' => WishlistItem::where('user_id', $request->user()->id)->count(),
        ]);
    }

    public function sync(Request $request): JsonResponse
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'max:50'],
            'ids.*' => ['integer', 'min:1'],
        ]);

        $publishedIds = Product::published()
            ->whereIn('id', $data['ids'])
            ->pluck('id')
            ->all();

        foreach ($publishedIds as $productId) {
            WishlistItem::firstOrCreate([
                'user_id' => $request->user()->id,
                'product_id' => $productId,
                'variant_label' => '',
            ]);
        }

        $savedIds = WishlistItem::query()
            ->where('user_id', $request->user()->id)
            ->latest('id')
            ->limit(50)
            ->pluck('product_id')
            ->all();

        $resolved = $this->resolveProductsMap($savedIds);
        $items = [];
        foreach ($savedIds as $id) {
            if (isset($resolved[$id])) {
                $items[] = $resolved[$id];
            }
        }

        return response()->json(['items' => $items]);
    }

    public function clear(Request $request): JsonResponse
    {
        WishlistItem::where('user_id', $request->user()->id)->delete();

        return response()->json(['cleared' => true, 'count' => 0]);
    }

    /** @param list<int> $productIds @return array<int, array<string, mixed>> */
    private function resolveProductsMap(array $productIds): array
    {
        if ($productIds === []) {
            return [];
        }

        $products = Product::published()
            ->with([
                'images:id,product_id,path,is_primary,position,updated_at',
                'category:id,name,slug',
                'supplierLinks:id,product_id,supplier_product_row_id',
                'supplierLinks.supplierProduct:id,product_code,supplier_product_id',
            ])
            ->withExists('variants')
            ->withExists([
                'variants as variants_in_stock_exists' => fn ($q) => $q->where('stock', '>', 0),
            ])
            ->whereIn('id', $productIds)
            ->get();

        app(StorefrontImageService::class)->attachProductImageUrls($products, [320, 640], true);

        $map = [];
        foreach ($products as $product) {
            $supplierProduct = $product->supplierLinks->first()?->supplierProduct;
            $sku = $product->sku ?: $supplierProduct?->product_code ?: $supplierProduct?->supplier_product_id;
            $primary = $product->images->first();

            $map[(int) $product->id] = [
                'id' => $product->id,
                'name' => $product->name,
                'slug' => $product->slug,
                'url_key' => $product->url_key,
                'sku' => $sku,
                'regular_price' => $product->regular_price,
                'sale_price' => $product->sale_price,
                'is_free_shipping' => (bool) $product->is_free_shipping,
                'allow_backorder' => (bool) $product->allow_backorder,
                'available_stock_quantity' => $product->available_stock_quantity,
                'can_order' => $product->can_order,
                'availability_label' => $product->availability_label,
                'hide_stock_quantity' => $product->hide_stock_quantity,
                'variants_exists' => (bool) $product->variants_exists,
                'variants_in_stock_exists' => (bool) $product->variants_in_stock_exists,
                'category' => $product->category ? [
                    'id' => $product->category->id,
                    'name' => $product->category->name,
                    'slug' => $product->category->slug,
                ] : null,
                'images' => $primary ? [[
                    'id' => $primary->id,
                    'path' => $primary->path,
                    'urls' => $primary->urls ?? null,
                    'is_primary' => (bool) $primary->is_primary,
                    'updated_at' => $primary->updated_at?->toISOString(),
                ]] : [],
            ];
        }

        return $map;
    }
}
