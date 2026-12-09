<?php

namespace App\Services;

use App\Http\Requests\IndexProductRequest;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;

class ProductCatalogService
{
    public function filters(IndexProductRequest $request): array
    {
        $data = $request->validated();
        $term = preg_replace('/\s+/u', ' ', trim($data['q'] ?? '')) ?? trim($data['q'] ?? '');
        $status = match ($data['status'] ?? '') {
            'active' => 'published', 'inactive' => 'draft', default => $data['status'] ?? ''
        };
        $stock = $data['stock'] ?? $data['stock_level'] ?? '';
        $minPrice = isset($data['min_price']) && $data['min_price'] !== '' ? (string) (0 + (float) $data['min_price']) : '';
        $maxPrice = isset($data['max_price']) && $data['max_price'] !== '' ? (string) (0 + (float) $data['max_price']) : '';

        return [
            'q' => $term, 'category' => isset($data['category']) ? (int) $data['category'] : '',
            'category_scope' => isset($data['category']) && ($data['category_scope'] ?? '') === 'direct' ? 'direct' : 'all',
            'exclude_category' => isset($data['exclude_category']) ? (int) $data['exclude_category'] : '',
            'supplier' => isset($data['supplier']) ? (int) $data['supplier'] : '',
            'status' => in_array($status, ['published', 'draft'], true) ? $status : '',
            'stock' => in_array($stock, ['out', 'low', 'in'], true) ? $stock : '',
            'type' => in_array($data['type'] ?? '', ['simple', 'variable'], true) ? $data['type'] : '',
            'source' => in_array($data['source'] ?? '', ['manual', 'dropshipping', 'other'], true) ? $data['source'] : '',
            'sourcing' => $data['sourcing'] ?? '',
            'flag' => in_array($data['flag'] ?? '', ['on_sale', 'flash_sale', 'featured', 'new_arrival', 'best_seller', 'free_shipping'], true) ? $data['flag'] : '',
            'health' => in_array($data['health'] ?? '', ['missing_image', 'broken_image', 'image_issues', 'external_image', 'missing_seo', 'uncategorized', 'zero_price'], true) ? $data['health'] : '',
            'image_status' => in_array($data['image_status'] ?? '', ['image_issues', 'missing_image', 'broken_image', 'external_unmirrored', 'healthy'], true) ? $data['image_status'] : '',
            'min_price' => $minPrice,
            'max_price' => $maxPrice,
            'sort' => in_array($data['sort'] ?? '', ['relevance', 'newest', 'oldest', 'updated', 'name', 'price_asc', 'price_desc', 'discount_desc', 'stock_asc', 'stock_desc'], true) ? $data['sort'] : ($term !== '' ? 'relevance' : 'newest'),
            'per_page' => in_array((int) ($data['per_page'] ?? 15), [15, 30, 50, 100], true) ? (int) ($data['per_page'] ?? 15) : 15,
        ];
    }

    /** Treat wildcard characters as literal search text, with all words required. */
    public function query(array $filters): Builder
    {
        $query = Product::query();
        $this->applySearch($query, (string) ($filters['q'] ?? ''));
        $this->applyCategory($query, $filters['category'] ?? '', (string) ($filters['category_scope'] ?? 'all'));
        $this->applyExcludeCategory($query, $filters['exclude_category'] ?? '');
        if ($filters['supplier'] !== '') {
            $query->where(fn ($supplierQuery) => $supplierQuery
                ->where('supplier_id', $filters['supplier'])
                ->orWhere(fn ($legacyQuery) => $legacyQuery->whereNull('supplier_id')->whereHas('supplierLinks.supplierProduct', fn ($linkQuery) => $linkQuery->where('supplier_id', $filters['supplier'])))
            );
        }
        if ($filters['type'] === 'variable') {
            $query->has('variants');
        }
        if ($filters['type'] === 'simple') {
            $query->doesntHave('variants');
        }
        if ($filters['source'] === 'dropshipping') {
            $query->where(fn (Builder $src) => $src->where('source_type', 'dropshipping')->orWhereHas('supplierLinks'));
        } elseif ($filters['source'] !== '') {
            $query->where('source_type', $filters['source']);
        }
        if (($filters['sourcing'] ?? '') !== '') {
            $query->where('allow_backorder', $filters['sourcing'] === 'enabled');
        }
        match ($filters['flag'] ?? '') {
            'on_sale' => $query->whereNotNull('sale_price')->whereColumn('sale_price', '<', 'regular_price'),
            'flash_sale' => $query->where('is_flash_sale', true),
            'featured' => $query->where('is_featured', true),
            'new_arrival' => $query->where('is_new_arrival', true),
            'best_seller' => $query->where('is_best_seller', true),
            'free_shipping' => $query->where('is_free_shipping', true),
            default => null,
        };
        match ($filters['health'] ?? '') {
            'missing_image' => $query->doesntHave('images'),
            'broken_image' => $this->applyImageStatus($query, 'broken_image'),
            'image_issues' => $this->applyImageStatus($query, 'image_issues'),
            'external_image' => $query->whereHas('images', fn (Builder $img) => $img->external()),
            'missing_seo' => $query->where(fn (Builder $seo) => $seo
                ->whereNull('meta_title')->orWhere('meta_title', '')
                ->orWhereNull('meta_description')->orWhere('meta_description', '')),
            'uncategorized' => $query->whereNull('category_id'),
            'zero_price' => $query->whereRaw('COALESCE(sale_price, regular_price) <= 0'),
            default => null,
        };
        if (($filters['image_status'] ?? '') !== '') {
            $this->applyImageStatus($query, $filters['image_status']);
        }
        if (($filters['min_price'] ?? '') !== '') {
            $query->whereRaw('(COALESCE(sale_price, regular_price) + 0.0) >= (? + 0.0)', [(float) $filters['min_price']]);
        }
        if (($filters['max_price'] ?? '') !== '') {
            $query->whereRaw('(COALESCE(sale_price, regular_price) + 0.0) <= (? + 0.0)', [(float) $filters['max_price']]);
        }
        match ($filters['stock']) {
            'out' => $query->whereRaw('(stock_quantity + sourced_stock_quantity) = 0'), 'low' => $query->whereRaw('(stock_quantity + sourced_stock_quantity) BETWEEN 1 AND 5'),
            'in' => $query->whereRaw('(stock_quantity + sourced_stock_quantity) > 5'), default => null,
        };

        return $query;
    }

    public function visibility(Builder $query, string $status): Builder
    {
        if ($status !== '') {
            $query->where('is_published', $status === 'published');
        }

        return $query;
    }

    public function sort(Builder $query, array $filters): Builder
    {
        $relevanceTerm = preg_match('~(?:https?://[^/\s]+)?/product/([^/?#\s]+)~i', (string) ($filters['q'] ?? ''), $m)
            ? urldecode($m[1])
            : (string) ($filters['q'] ?? '');

        match ($filters['sort']) {
            'oldest' => $query->oldest('created_at'),
            'updated' => $query->latest('updated_at'), 'name' => $query->orderBy('name'),
            'price_asc' => $query->orderByRaw('COALESCE(sale_price, regular_price) ASC'),
            'price_desc' => $query->orderByRaw('COALESCE(sale_price, regular_price) DESC'),
            'discount_desc' => $query->orderByRaw('CASE WHEN sale_price IS NOT NULL AND regular_price > 0 AND sale_price < regular_price THEN ((regular_price - sale_price) * 1.0 / regular_price) ELSE 0 END DESC'),
            'stock_asc' => $query->orderByRaw('(stock_quantity + sourced_stock_quantity) ASC'), 'stock_desc' => $query->orderByRaw('(stock_quantity + sourced_stock_quantity) DESC'),
            'relevance' => $relevanceTerm !== '' ? $query->orderByRaw("CASE WHEN LOWER(sku) = ? THEN 0 WHEN LOWER(name) = ? OR LOWER(slug) = ? THEN 1 WHEN LOWER(sku) LIKE ? ESCAPE '!' THEN 2 WHEN LOWER(name) LIKE ? ESCAPE '!' THEN 3 ELSE 4 END", [mb_strtolower($relevanceTerm), mb_strtolower($relevanceTerm), mb_strtolower($relevanceTerm), $this->escapeLike(mb_strtolower($relevanceTerm)).'%', $this->escapeLike(mb_strtolower($relevanceTerm)).'%']) : $query->latest('created_at'),
            default => $query->latest('created_at'),
        };

        return $query->orderByDesc('id');
    }

    public function parameters(array $filters): array
    {
        return array_filter($filters, fn ($value, $key) => $value !== '' && $value !== null && ! ($key === 'category_scope' && $value === 'all'), ARRAY_FILTER_USE_BOTH);
    }

    public static function returnUrl(mixed $url): string
    {
        return is_string($url) && preg_match('/^\/admin\/products(?:\?[^#\x00-\x1f\x7f]*)?$/', $url) ? $url : '/admin/products';
    }

    public function applySearch(Builder $query, string $term): void
    {
        $term = preg_replace('/\s+/u', ' ', trim($term)) ?? trim($term);
        if ($term === '') {
            return;
        }

        foreach (preg_split('/\s+/u', $term, 20) ?: [$term] as $word) {
            $this->applyWordSearch($query, $word);
        }
    }

    public function applyCategory(Builder $query, int|string|null $categoryId, string $scope = 'all'): void
    {
        if (! $categoryId) {
            return;
        }

        if ($scope === 'direct') {
            $query->where('category_id', (int) $categoryId);
        } else {
            $category = Category::find((int) $categoryId);
            $query->whereIn('category_id', $category?->selfAndDescendantIds() ?? []);
        }
    }

    public function applyExcludeCategory(Builder $query, int|string|null $categoryId): void
    {
        if (! $categoryId) {
            return;
        }

        $excludedCategory = Category::find((int) $categoryId);
        $excludedIds = $excludedCategory?->selfAndDescendantIds() ?? [(int) $categoryId];
        $query->where(fn (Builder $categoryQuery) => $categoryQuery
            ->whereNull('category_id')
            ->orWhereNotIn('category_id', $excludedIds));
    }

    public function applyImageStatus(Builder $query, string $imageStatus): void
    {
        match ($imageStatus) {
            'missing_image' => $query->doesntHave('images'),
            'broken_image' => $query->whereHas('images', fn (Builder $img) => $img->broken()),
            'image_issues' => $query->where(fn (Builder $p) => $p->doesntHave('images')->orWhereHas('images', fn (Builder $img) => $img->broken())),
            'external_unmirrored' => $query->whereHas('images', fn (Builder $img) => $img->external()->where(fn (Builder $s) => $s->where('health_status', '!=', ProductImageHealthService::STATUS_OK)->orWhereNull('health_status'))),
            'healthy' => $query->whereHas('images')->whereDoesntHave('images', fn (Builder $img) => $img->broken()),
            default => null,
        };
    }

    private function applyWordSearch(Builder $query, string $word): void
    {
        $candidate = preg_match('~(?:https?://[^/\s]+)?/product/([^/?#\s]+)~i', $word, $urlMatch)
            ? urldecode($urlMatch[1])
            : $word;
        $pattern = '%'.$this->escapeLike($candidate).'%';
        $urlPairs = $this->urlKeyPairs($candidate);

        $query->where(function (Builder $match) use ($word, $candidate, $pattern, $urlPairs) {
            $match->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                ->orWhereRaw("sku LIKE ? ESCAPE '!'", [$pattern])
                ->orWhereRaw("brand LIKE ? ESCAPE '!'", [$pattern])
                ->orWhereRaw("slug LIKE ? ESCAPE '!'", [$pattern])
                ->orWhereRaw("COALESCE(meta_keywords, '') LIKE ? ESCAPE '!'", [$pattern])
                ->orWhereHas('category', fn (Builder $cat) => $cat->whereRaw("name LIKE ? ESCAPE '!'", [$pattern]))
                ->orWhereHas('variants', fn (Builder $variant) => $variant->whereRaw("value LIKE ? ESCAPE '!'", [$pattern]))
                ->orWhereHas('supplier', fn (Builder $supplier) => $supplier
                    ->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("supplier_code LIKE ? ESCAPE '!'", [$pattern]))
                ->orWhereHas('supplierLinks.supplierProduct', fn (Builder $source) => $source
                    ->whereRaw("product_code LIKE ? ESCAPE '!'", [$pattern])
                    ->orWhereRaw("supplier_product_id LIKE ? ESCAPE '!'", [$pattern]))
                ->orWhereExists(fn ($alias) => $alias->selectRaw('1')->from('product_slug_aliases')
                    ->whereColumn('product_slug_aliases.product_id', 'products.id')
                    ->whereRaw("product_slug_aliases.slug LIKE ? ESCAPE '!'", [$pattern]));

            if (preg_match('/^#(\d+)$/', $word, $idMatch)) {
                $match->orWhere('products.id', (int) $idMatch[1]);
            }

            foreach ($urlPairs as [$slugCand, $skuCand]) {
                $match->orWhere(fn (Builder $pair) => $pair->where('slug', $slugCand)->where('sku', $skuCand));
            }
            if ($candidate !== $word) {
                $match->orWhere('slug', $candidate);
            }
        });
    }

    /** @return list<array{0: string, 1: string}> */
    private function urlKeyPairs(string $candidate): array
    {
        if (! str_contains($candidate, '-') || substr_count($candidate, '-') > 15) {
            return [];
        }

        $pairs = [];
        $offset = 0;
        while (($pos = strpos($candidate, '-', $offset)) !== false) {
            $slugPart = substr($candidate, 0, $pos);
            $skuPart = substr($candidate, $pos + 1);
            if ($slugPart !== '' && $skuPart !== '') {
                $pairs[] = [$slugPart, $skuPart];
            }
            $offset = $pos + 1;
        }

        return $pairs;
    }

    public static function escapeLike(string $term): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
    }
}
