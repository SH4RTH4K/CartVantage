<?php

namespace App\Jobs;

use App\Models\ProductImage;
use App\Services\Dropshipping\SupplierImageMirrorService;
use App\Services\ProductImageHealthService;
use App\Services\StorefrontImageService;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;

class WarmProductImageVariants implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, SerializesModels;

    public int $tries = 3;

    /** @var list<int> */
    public array $backoff = [10, 60];

    public int $timeout = 60;

    public function __construct(public readonly int $productImageId) {}

    public function handle(StorefrontImageService $images, SupplierImageMirrorService $mirror, ProductImageHealthService $health): void
    {
        $image = ProductImage::find($this->productImageId);
        if ($image === null) {
            return;
        }
        if (trim((string) $image->path) === '') {
            $health->markStatus($image, ProductImageHealthService::STATUS_EMPTY, 'Image path is empty.');

            return;
        }

        if (! $images->hasSufficientDiskSpace()) {
            return;
        }

        try {
            $mirror->mirror($image);
            $image->refresh();
        } catch (\Throwable $e) {
            $health->recordFailure($image, $e);
        }

        $anySucceeded = false;
        $lastError = null;
        foreach ($images->widthsForKind('product') as $width) {
            try {
                $images->optimized((string) $image->path, $width);
                $anySucceeded = true;
            } catch (\Throwable $e) {
                $lastError = $e;
            }
        }

        if ($anySucceeded) {
            $health->markStatus($image, ProductImageHealthService::STATUS_OK, null);
        } elseif ($lastError !== null) {
            $health->recordFailure($image, $lastError);
        }
    }
}
