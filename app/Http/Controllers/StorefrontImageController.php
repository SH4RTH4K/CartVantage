<?php

namespace App\Http\Controllers;

use App\Models\Banner;
use App\Models\Category;
use App\Models\ProductImage;
use App\Services\CategoryHierarchyService;
use App\Services\ProductImageHealthService;
use App\Services\StorefrontImageService;
use Illuminate\Http\Request;

class StorefrontImageController extends Controller
{
    public function __invoke(Request $request, string $kind, int $id, int $width, StorefrontImageService $images, ProductImageHealthService $health)
    {
        abort_unless(in_array($width, StorefrontImageService::WIDTHS, true), 404);
        $productImage = null;
        if ($kind === 'product') {
            $productImage = ProductImage::whereHas('product', fn ($query) => $query->published())->findOrFail($id);
            $source = $productImage->path;
        } else {
            $source = match ($kind) {
                'banner' => Banner::active()->findOrFail($id)->image,
                'category' => $this->categoryImage($id),
                'logo' => $id === 0 ? setting('logo', '') : null,
                'favicon' => $id === 0 ? setting('favicon', '') : null,
                default => null,
            };
        }
        abort_unless(is_string($source) && $source !== '', 404);

        // Cache versioned `?v=` fallback redirects aggressively; unversioned fallback redirects stay
        // short-lived so image edits still reflect quickly if an older link visits `/media/*`.
        $redirectCache = $request->query->has('v') && trim((string) $request->query('v')) !== ''
            ? 'public, max-age=31536000, immutable'
            : 'public, max-age=300';

        try {
            $url = $images->optimized($source, $width);
            if ($productImage && $productImage->health_status !== ProductImageHealthService::STATUS_OK) {
                $health->markStatus($productImage, ProductImageHealthService::STATUS_OK);
            }

            return redirect($url)
                ->header('Cache-Control', $redirectCache)
                ->header('X-Content-Type-Options', 'nosniff');
        } catch (\Throwable $exception) {
            if ($productImage) {
                $health->recordFailure($productImage, $exception);
                $fallbackImages = ProductImage::query()
                    ->where('product_id', $productImage->product_id)
                    ->where('id', '!=', $productImage->getKey())
                    ->orderByDesc('is_primary')
                    ->orderBy('position')
                    ->get();

                foreach ($fallbackImages as $fallbackImage) {
                    try {
                        $fallbackUrl = $images->optimized((string) $fallbackImage->path, $width);
                        if ($fallbackImage->health_status !== ProductImageHealthService::STATUS_OK) {
                            $health->markStatus($fallbackImage, ProductImageHealthService::STATUS_OK);
                        }

                        return redirect($fallbackUrl)
                            ->header('Cache-Control', 'public, max-age=300')
                            ->header('X-Content-Type-Options', 'nosniff');
                    } catch (\Throwable $fallbackException) {
                        $health->recordFailure($fallbackImage, $fallbackException);
                        continue;
                    }
                }
            }

            $reason = $exception->getMessage();
            $confirmedDeadSource = str_contains($reason, 'HTTP ')
                || str_contains($reason, 'non-image')
                || str_contains($reason, 'Image is missing')
                || str_contains($reason, 'Image dimensions are unsupported')
                || str_contains($reason, 'Cannot decode image')
                || str_contains($reason, 'Image exceeds size limit');
            if ($confirmedDeadSource && ! str_contains($reason, 'GIF remains')) {
                abort(404);
            }

            // A transient network error, SSRF skip, or animated GIF preserves fallback redirect cleanly.
            return redirect(image_url($source))
                ->header('Cache-Control', 'public, max-age=60')
                ->header('X-Content-Type-Options', 'nosniff');
        }
    }

    private function categoryImage(int $id): ?string
    {
        $category = Category::findOrFail($id);
        $path = app(CategoryHierarchyService::class)->path($category);
        abort_unless($path !== [] && collect($path)->every(fn ($item) => $item['is_active']), 404);
        return $category->image;
    }
}
