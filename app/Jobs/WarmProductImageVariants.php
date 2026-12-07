<?php

namespace App\Jobs;

use App\Models\ProductImage;
use App\Services\Dropshipping\SupplierImageMirrorService;
use App\Services\StorefrontImageService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class WarmProductImageVariants implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, SerializesModels;

    public int $tries = 1;

    public int $timeout = 60;

    public function __construct(public readonly int $productImageId) {}

    public function handle(StorefrontImageService $images, SupplierImageMirrorService $mirror): void
    {
        $image = ProductImage::find($this->productImageId);
        if ($image === null || trim((string) $image->path) === '') {
            return;
        }

        if (! $images->hasSufficientDiskSpace()) {
            return;
        }

        try {
            $mirror->mirror($image);
        } catch (\Throwable) {
            // Keep original supplier URL if mirroring fails temporarily.
        }

        foreach ($images->widthsForKind('product') as $width) {
            try {
                $images->optimized((string) $image->path, $width);
            } catch (\Throwable) {
                // Storefront fallback will serve the direct/fallback URL safely.
            }
        }
    }
}
