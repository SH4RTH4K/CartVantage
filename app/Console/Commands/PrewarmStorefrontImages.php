<?php

namespace App\Console\Commands;

use App\Models\Banner;
use App\Models\Category;
use App\Models\ProductImage;
use App\Services\Dropshipping\SupplierImageMirrorService;
use App\Services\ProductImageHealthService;
use App\Services\StorefrontImageService;
use Illuminate\Console\Command;

class PrewarmStorefrontImages extends Command
{
    protected $signature = 'storefront:prewarm-images
        {--kind=all : Target kind: all, product, banner, category, or logo}
        {--product= : Only warm images belonging to this product ID}
        {--include-drafts : Also prewarm images belonging to unpublished/draft products}
        {--limit= : Maximum number of source records per kind to warm}
        {--width= : Warm one specific width instead of kind-scoped defaults}
        {--chunk=100 : Batch size when iterating large product image sets}
        {--no-mirror : Skip compact WebP mirroring for remote supplier product images}';

    protected $description = 'Mirror supplier images cleanly and generate cached storefront WebP variants before visitors request them';

    public function handle(StorefrontImageService $images, SupplierImageMirrorService $mirror, ProductImageHealthService $health): int
    {
        $kindOption = strtolower(trim((string) ($this->option('kind') ?: 'all')));
        $validKinds = ['all', 'product', 'banner', 'category', 'logo'];
        if (! in_array($kindOption, $validKinds, true)) {
            $this->error('Kind must be one of: all, product, banner, category, logo.');

            return self::FAILURE;
        }

        $overrideWidth = $this->option('width') !== null ? (int) $this->option('width') : null;
        if ($overrideWidth !== null && ! in_array($overrideWidth, StorefrontImageService::WIDTHS, true)) {
            $this->error('Width must be one of: 160, 320, 640, 960, 1280.');

            return self::FAILURE;
        }

        if (! $images->hasSufficientDiskSpace()) {
            $this->warn('Aborting image prewarm: free disk space is below the configured safety threshold.');

            return self::FAILURE;
        }

        $limit = $this->option('limit') !== null ? max(1, (int) $this->option('limit')) : null;
        $chunkSize = max(10, min(500, (int) ($this->option('chunk') ?: 100)));
        $shouldMirror = ! $this->option('no-mirror');
        $warmed = 0;
        $mirrored = 0;
        $failed = 0;

        $kinds = $kindOption === 'all' ? ['banner', 'category', 'logo', 'product'] : [$kindOption];

        if (in_array('banner', $kinds, true)) {
            $widths = $overrideWidth ? [$overrideWidth] : $images->widthsForKind('banner');
            Banner::active()
                ->whereNotNull('image')
                ->where('image', '!=', '')
                ->when($limit, fn ($q) => $q->limit($limit))
                ->orderBy('id')
                ->get()
                ->each(function (Banner $banner) use ($images, $widths, &$warmed, &$failed): void {
                    $this->warmSource($images, (string) $banner->image, $widths, "Banner {$banner->id}", $warmed, $failed);
                });
        }

        if (in_array('category', $kinds, true)) {
            $widths = $overrideWidth ? [$overrideWidth] : $images->widthsForKind('category');
            Category::query()
                ->where('is_active', true)
                ->whereNotNull('image')
                ->where('image', '!=', '')
                ->when($limit, fn ($q) => $q->limit($limit))
                ->orderBy('id')
                ->get()
                ->each(function (Category $category) use ($images, $widths, &$warmed, &$failed): void {
                    $this->warmSource($images, (string) $category->image, $widths, "Category {$category->id}", $warmed, $failed);
                });
        }

        if (in_array('logo', $kinds, true)) {
            $logo = trim((string) setting('logo', ''));
            if ($logo !== '') {
                $widths = $overrideWidth ? [$overrideWidth] : $images->widthsForKind('logo');
                $this->warmSource($images, $logo, $widths, 'Site logo', $warmed, $failed);
            }

            $favicon = trim((string) setting('favicon', ''));
            if ($favicon !== '' && ! str_ends_with(strtolower($favicon), '.svg') && ! str_ends_with(strtolower($favicon), '.ico')) {
                $favWidths = $overrideWidth ? [$overrideWidth] : [160];
                $this->warmSource($images, $favicon, $favWidths, 'Site favicon', $warmed, $failed);
            }
        }

        if (in_array('product', $kinds, true)) {
            $widths = $overrideWidth ? [$overrideWidth] : $images->widthsForKind('product');
            $query = ProductImage::query()
                ->when(! $this->option('include-drafts'), fn ($q) => $q->whereHas('product', fn ($products) => $products->published()))
                ->when($this->option('product'), fn ($imagesQuery, $productId) => $imagesQuery->where('product_id', (int) $productId))
                ->orderBy('id');

            $processed = 0;
            $query->chunkById($chunkSize, function ($batch) use ($images, $mirror, $health, $widths, $shouldMirror, $limit, &$processed, &$warmed, &$mirrored, &$failed) {
                foreach ($batch as $image) {
                    if ($limit !== null && $processed >= $limit) {
                        return false;
                    }
                    if (! $images->hasSufficientDiskSpace()) {
                        $this->warn('Stopping product prewarm early: free disk space dropped below safety threshold.');

                        return false;
                    }

                    $processed++;
                    if ($shouldMirror) {
                        try {
                            if ($mirror->mirror($image)) {
                                $mirrored++;
                            }
                        } catch (\Throwable $exception) {
                            $health->recordFailure($image, $exception);
                            $this->warn("Mirror image {$image->getKey()}: {$exception->getMessage()}");
                        }
                    }

                    $this->warmSource($images, (string) $image->path, $widths, "Image {$image->getKey()}", $warmed, $failed, $health, $image);
                }

                return true;
            });
        }

        $this->info("Prewarmed {$warmed} variants (mirrored {$mirrored} supplier masters); {$failed} failed.");

        return self::SUCCESS;
    }

    /** @param list<int> $widths */
    private function warmSource(
        StorefrontImageService $images,
        string $source,
        array $widths,
        string $label,
        int &$warmed,
        int &$failed,
        ?ProductImageHealthService $health = null,
        ?ProductImage $record = null,
    ): void {
        $lastError = null;
        $anyWarmed = false;
        foreach ($widths as $width) {
            try {
                $images->optimized($source, $width);
                $warmed++;
                $anyWarmed = true;
            } catch (\Throwable $exception) {
                $failed++;
                $lastError = $exception;
                $this->warn("{$label} ({$width}px): {$exception->getMessage()}");
            }
        }

        if ($record && $health) {
            if ($anyWarmed && $lastError === null) {
                $health->markStatus($record, ProductImageHealthService::STATUS_OK);
            } elseif ($lastError !== null) {
                $health->recordFailure($record, $lastError);
            }
        }
    }
}
