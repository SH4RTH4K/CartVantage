<?php

namespace App\Services\Dropshipping;

use App\Models\DropshipProductLink;
use App\Models\DropshipSupplierProduct;
use App\Models\Product;
use App\Models\ProductImage;
use App\Services\ProductPricingService;
use App\Services\SkuConfigurationService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ProductImportService
{
    public function __construct(
        private readonly CategoryMapper $categoryMapper,
        private readonly PricingEngine $pricingEngine,
        private readonly SupplierVariantAutoMapper $variantMapper,
        private readonly SupplierDescriptionFormatter $descriptionFormatter,
        private readonly SupplierAssociationService $associations,
        private readonly SupplierProductImageResolver $imageResolver,
        private readonly SupplierImageMirrorService $imageMirror,
    ) {}

    public function import(DropshipSupplierProduct $supplierProduct): ProductImportResult
    {
        return DB::transaction(function () use ($supplierProduct): ProductImportResult {
            $source = DropshipSupplierProduct::query()
                ->with(['supplier', 'variants'])
                ->lockForUpdate()
                ->findOrFail($supplierProduct->getKey());

            try {
                $this->associations->resolve($source);
            } catch (SupplierOwnershipException $exception) {
                return new ProductImportResult(ProductImportResult::BLOCKED, reason: $exception->reason);
            }
            $link = $source->productLink()->lockForUpdate()->first();
            $product = $link?->product_id ? Product::query()->lockForUpdate()->find($link->product_id) : null;
            if ($product) {
                if ($link->sync_status !== 'active') {
                    return new ProductImportResult(ProductImportResult::BLOCKED, reason: 'supplier_sync_disabled');
                }
                try {
                    $this->associations->assertOwned($source, $product, $link);
                } catch (SupplierOwnershipException $exception) {
                    return new ProductImportResult(ProductImportResult::BLOCKED, reason: $exception->reason);
                }
                $this->syncProductContent($source, $product);

                return new ProductImportResult(ProductImportResult::ALREADY_LINKED, $product);
            }

            if ($source->currency !== 'BDT') {
                return new ProductImportResult(ProductImportResult::BLOCKED, reason: 'unsupported_currency');
            }
            if ($source->supplier_category_key === null || $source->supplier === null) {
                return new ProductImportResult(ProductImportResult::BLOCKED, reason: 'missing_category_mapping');
            }

            $category = $this->categoryMapper->localCategoryFor($source->supplier, $source->supplier_category_key);
            if ($category === null) {
                return new ProductImportResult(ProductImportResult::BLOCKED, reason: 'missing_category_mapping');
            }

            $price = $this->pricingEngine->calculate(
                $source->cost_price,
                $source->max_price,
                $source->supplier->pricing_rules ?? [],
            );

            $product = Product::create([
                'category_id' => $category->getKey(),
                'supplier_id' => $source->supplier->getKey(),
                'source_type' => 'dropshipping',
                'name' => Str::limit(trim($source->name), 255, ''),
                'sku' => $source->product_code
                    ?: $source->variants->pluck('sku')->filter()->first()
                    ?: $source->supplier_product_id,
                'description' => $this->descriptionFormatter->format($source),
                'regular_price' => $price->regularSellingPrice ?? $price->finalPrice ?? $source->max_price ?? $source->cost_price ?? 0,
                'sale_price' => $this->salePrice($price),
                'stock_quantity' => $this->stockQuantity($source),
                'is_published' => false,
                ...($price->isValid() ? ProductPricingService::fields($price, $source->supplier->pricing_rules ?? []) : []),
                'pricing_mode' => 'auto',
            ]);

            if ($link === null) {
                $link = new DropshipProductLink([
                    'supplier_product_row_id' => $source->getKey(),
                ]);
            }
            $link->fill([
                'product_id' => $product->getKey(),
                'sync_status' => 'active',
                'product_created_by_integration' => true,
                // Initial import populates the product. Later sync is restricted
                // to supplier-owned price and stock fields until an admin opts in.
                'field_sync_rules' => [
                    'price' => true,
                    'stock' => true,
                    'name' => false,
                    'sku' => false,
                    'category' => false,
                    'images' => false,
                ],
                'pricing_snapshot' => $price->toArray(),
                'last_data_synced_at' => now(),
                'last_price_synced_at' => now(),
                'last_stock_synced_at' => now(),
            ]);
            $link->save();
            app(SkuConfigurationService::class)->assignNew($product, imported: true);
            $this->syncProductContent($source, $product);
            $this->variantMapper->sync($source->load('variants', 'productLink'));

            return new ProductImportResult(ProductImportResult::IMPORTED, $product);
        });
    }

    private function stockQuantity(DropshipSupplierProduct $source): int
    {
        if ($source->is_available === false || $source->stock_qty === null) {
            return 0;
        }

        return min(4_294_967_295, max(0, (int) floor((float) $source->stock_qty)));
    }

    private function salePrice(PriceBreakdown $price): ?float
    {
        return $price->finalSalePrice !== null
            && $price->regularSellingPrice !== null
            && $price->finalSalePrice < $price->regularSellingPrice
            ? $price->finalSalePrice
            : null;
    }

    private function syncProductContent(DropshipSupplierProduct $source, Product $product): void
    {
        $payload = is_array($source->raw_payload) ? $source->raw_payload : [];
        $updates = [];
        $sourceSku = trim((string) ($source->product_code
            ?: $source->variants->pluck('sku')->filter()->first()
            ?: $source->supplier_product_id));
        if (! $product->sku_managed && $sourceSku !== '' && $product->sku !== $sourceSku) {
            $updates['sku'] = $sourceSku;
        }
        $description = $this->descriptionFormatter->format($source);
        if ($description && $product->description !== $description) {
            $updates['description'] = $description;
        }
        if ($updates !== []) {
            $product->forceFill($updates)->save();
        }

        $images = $this->imageResolver->resolve($payload);
        foreach ($images as $position => $image) {
            $existingLocal = $this->imageMirror->findExistingLocalPathForUrl($image);
            $sourceHash = hash('sha256', trim($image));
            $alreadyExists = ProductImage::query()
                ->where('product_id', $product->getKey())
                ->where(function ($query) use ($image, $existingLocal, $sourceHash): void {
                    $query->where('path', $image)
                        ->orWhere('source_url', $image)
                        ->orWhere('source_hash', $sourceHash);
                    if ($existingLocal !== null) {
                        $query->orWhere('path', $existingLocal);
                    }
                })
                ->exists();

            if ($alreadyExists) {
                continue;
            }

            ProductImage::query()->create([
                'product_id' => $product->getKey(),
                'path' => $existingLocal ?: $image,
                'source_url' => (str_starts_with($image, 'http://') || str_starts_with($image, 'https://')) ? $image : null,
                'source_hash' => (str_starts_with($image, 'http://') || str_starts_with($image, 'https://')) ? $sourceHash : null,
                'alt' => $product->name,
                'is_primary' => $position === 0 && ! $product->images()->where('is_primary', true)->exists(),
                'position' => $position,
            ]);
        }
    }
}
