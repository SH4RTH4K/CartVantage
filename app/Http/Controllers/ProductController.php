<?php

namespace App\Http\Controllers;

use App\Models\Feature;
use App\Models\Product;
use App\Models\ProductReview;
use App\Services\CategoryHierarchyService;
use App\Services\ProductMetaDescriptionService;
use App\Services\ProductMetaTitleService;
use App\Services\ProductOfferService;
use App\Services\StorefrontImageService;
use App\Services\StorefrontPageCache;
use App\Services\StorefrontSeoService;
use App\Support\HtmlSanitizer;
use App\Support\ProductVideo;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Inertia\Inertia;

class ProductController extends Controller
{
    public function show(Request $request, Product $product)
    {
        abort_unless($product->is_published, 404);

        $product->load('images', 'variants', 'category', 'supplierLinks.supplierProduct');
        // Store SKUs belong to this store. Supplier codes only fill a missing
        // legacy SKU and remain available on the supplier mapping for sync.
        $product->sku = $product->sku
            ?: $product->supplierLinks->first()?->supplierProduct?->product_code
            ?: $product->supplierLinks->first()?->supplierProduct?->supplier_product_id;

        $canonical = route('product.show', $product);
        if ((string) $request->route()->originalParameter('product') !== $product->url_key) {
            $query = $request->server('QUERY_STRING');

            return redirect()->to($canonical.($query ? '?'.$query : ''), 301);
        }
        $product->unsetRelation('supplierLinks');
        $product->description = HtmlSanitizer::sanitize($product->description);
        $product->short_description = HtmlSanitizer::sanitize($product->short_description);
        $product->setAttribute('youtube_video_id', ProductVideo::extractYoutubeId($product->youtube_video_url));
        $product->setAttribute('youtube_embed_url', ProductVideo::embedUrl($product->youtube_video_url));
        $product->setAttribute('youtube_poster_url', ProductVideo::posterUrl($product->youtube_video_url));
        $product->setAttribute('facebook_embed_url', ProductVideo::facebookEmbedUrl($product->facebook_video_url, true));
        $product->setAttribute('facebook_is_reel', ProductVideo::isFacebookReel($product->facebook_video_url));
        $product->setAttribute('video_url', $product->video_path ? asset(ltrim((string) $product->video_path, '/')) : null);

        $related = Product::published()
            ->orderByRaw('CASE WHEN stock_quantity > 0 OR sourced_stock_quantity > 0 THEN 0 WHEN allow_backorder = 1 THEN 1 ELSE 2 END')
            ->with('images', 'supplierLinks.supplierProduct')
            ->withExists('variants')
            ->withExists([
                'variants as variants_in_stock_exists' => fn ($variantQuery) => $variantQuery->where('stock', '>', 0),
            ])
            ->where('category_id', $product->category_id)
            ->where('id', '!=', $product->id)
            ->take(5)
            ->get()
            ->each(static function (Product $relatedProduct): void {
                $supplierProduct = $relatedProduct->supplierLinks->first()?->supplierProduct;
                $relatedProduct->sku = $relatedProduct->sku
                    ?: $supplierProduct?->product_code
                    ?: $supplierProduct?->supplier_product_id;
                $relatedProduct->unsetRelation('supplierLinks');
            });

        $sizes = $product->variants->where('type', 'Size')->values();
        $colors = $product->variants->where('type', 'Color')->values();
        $weights = $product->variants->where('type', 'Weight')->values();
        $variantGroups = $product->variants->groupBy('type')->map(fn ($items, $type) => [
            'name' => $type,
            'options' => $items->values(),
        ])->values();
        $features = Feature::where('is_active', true)->orderBy('position')->take(4)->get();

        $reviews = $product->approvedReviews()
            ->with('user:id,name')
            ->paginate(8, ['*'], 'reviews_page')
            ->withQueryString()
            ->through(fn (ProductReview $review): array => [
                'id' => $review->id,
                'rating' => $review->rating,
                'title' => $review->title,
                'body' => $review->body,
                'author_name' => $review->author_name ?: ($review->user?->name ?: 'Customer'),
                'is_verified_purchase' => (bool) $review->is_verified_purchase,
                'created_at' => $review->created_at?->toIso8601String(),
            ]);

        $canReview = true;
        if ($user = auth()->user()) {
            $canReview = ! ProductReview::query()
                ->where('product_id', $product->id)
                ->where('user_id', $user->id)
                ->whereIn('status', [ProductReview::STATUS_PENDING, ProductReview::STATUS_APPROVED])
                ->exists();
        }

        $categoryPath = $product->category ? app(CategoryHierarchyService::class)->path($product->category) : [];
        if ($request->filled('variant')) {
            try {
                $initialVariants = app(ProductOfferService::class)->selected($product, (string) $request->query('variant'))['selection'];
            } catch (\InvalidArgumentException|\TypeError) {
                abort(404);
            }
        } else {
            $initialVariants = app(ProductOfferService::class)->resolveSelection(
                $product,
                null,
                $request->query()
            );
        }
        $primaryImage = $product->primaryImage();
        $imagesService = app(\App\Services\StorefrontImageService::class);
        $imagesService->attachProductImageUrls([$product], [320, 640, 960]);
        $imagesService->attachProductImageUrls($related, [320, 640]);

        return Inertia::render('Storefront/Product', array_merge(compact(
            'product',
            'related',
            'sizes',
            'colors',
            'weights',
            'variantGroups',
            'features',
            'reviews',
            'canReview'
        ), [
            'initialVariants' => $initialVariants,
            'categoryPath' => array_map(fn ($item) => collect($item)->only(['id', 'name', 'slug'])->all(), $categoryPath),
            'structuredData' => app(StorefrontSeoService::class)->product($product, $categoryPath),
            'seo' => [
                'title' => app(ProductMetaTitleService::class)->generate($product),
                'description' => app(ProductMetaDescriptionService::class)->generate($product),
                'description_is_generated' => true,
                'keywords' => $product->meta_keywords,
                // Keep share previews on this storefront's host. Some product
                // images still store their original supplier URL, which social
                // crawlers may reject or display with the supplier's domain.
                'image' => $primaryImage
                    ? route('storefront.image', ['kind' => 'product', 'id' => $primaryImage->id, 'width' => 1280])
                    : null,
                'type' => 'product',
                'canonical' => $canonical,
            ],
        ]));
    }

    public function variants(Product $product)
    {
        abort_unless($product->is_published, 404);

        $cache = app(StorefrontPageCache::class);
        $cacheKey = 'product-variants:v'.$cache->version().':'.$product->id;

        $payload = Cache::remember($cacheKey, 120, function () use ($product): array {
            $product->load([
                'images' => fn ($q) => $q->orderByDesc('is_primary')->orderBy('position')->orderBy('id'),
                'variants' => fn ($q) => $q->orderBy('position')->orderBy('id'),
                'supplierLinks.supplierProduct',
            ]);

            $imagesService = app(StorefrontImageService::class);
            $imagesService->attachProductImageUrls([$product], [320, 640]);

            $tracksVariantStock = $product->tracksVariantStock();
            $groups = $product->variants
                ->groupBy(fn ($variant) => trim((string) $variant->type) ?: 'Option')
                ->map(fn ($items, $type): array => [
                    'name' => $type,
                    'options' => $items->values()->map(function ($variant) use ($tracksVariantStock, $product): array {
                        $stock = max(0, (int) $variant->stock);

                        return [
                            'id' => $variant->id,
                            'type' => $variant->type,
                            'value' => $variant->value,
                            'color_code' => $variant->color_code,
                            'image_path' => $variant->image_path,
                            'image_url' => $variant->imageUrl(),
                            'price_delta' => (float) $variant->price_delta,
                            'stock' => $stock,
                            'in_stock' => $product->allow_backorder || ! $tracksVariantStock || $stock > 0,
                        ];
                    })->all(),
                ])
                ->values()
                ->all();

            return [
                'id' => $product->id,
                'name' => $product->name,
                'slug' => $product->slug,
                'url_key' => $product->url_key,
                'sku' => $product->sku
                    ?: $product->supplierLinks->first()?->supplierProduct?->product_code
                    ?: $product->supplierLinks->first()?->supplierProduct?->supplier_product_id,
                'regular_price' => (float) $product->regular_price,
                'sale_price' => $product->sale_price !== null ? (float) $product->sale_price : null,
                'price' => (float) $product->price,
                'on_sale' => (bool) $product->on_sale,
                'is_free_shipping' => (bool) ($product->is_free_shipping ?? false),
                'allow_backorder' => (bool) $product->allow_backorder,
                'available_stock_quantity' => $product->availableStockQuantity(),
                'can_order' => (bool) $product->can_order,
                'availability_label' => $product->availability_label,
                'tracks_variant_stock' => $tracksVariantStock,
                'default_image_url' => $product->image_url ?? $product->imageUrl(),
                'groups' => $groups,
            ];
        });

        return response()
            ->json($payload)
            ->header('Cache-Control', 'public, max-age=120');
    }
}
