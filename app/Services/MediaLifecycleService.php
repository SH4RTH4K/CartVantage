<?php

namespace App\Services;

use App\Models\Banner;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImage;
use App\Models\ProductVariant;
use App\Models\Setting;
use App\Support\PublicUploader;
use Illuminate\Support\Facades\Storage;

/**
 * Reference-counted cleanup for uploaded/mirrored media files and their generated WebP variants.
 * Prevents deleting shared images while guaranteeing zero orphan files remain after last reference is gone.
 */
class MediaLifecycleService
{
    private const IMAGE_SETTING_KEYS = ['logo', 'favicon', 'seo_share_image', 'popup_image'];

    public function __construct(private readonly StorefrontImageService $images) {}

    /**
     * Count remaining database/setting references pointing at the same image source.
     *
     * @param  array{product_image_ids?:array<int>,product_ids?:array<int>,category_ids?:array<int>,banner_ids?:array<int>,setting_keys?:array<string>}  $ignore
     */
    public function countReferences(?string $path, array $ignore = []): int
    {
        $candidates = $this->pathCandidates($path);
        if ($candidates === []) {
            return 0;
        }

        $total = ProductImage::query()
            ->whereIn('path', $candidates)
            ->when(! empty($ignore['product_image_ids']), fn ($q) => $q->whereNotIn('id', $ignore['product_image_ids']))
            ->when(! empty($ignore['product_ids']), fn ($q) => $q->whereNotIn('product_id', $ignore['product_ids']))
            ->count();

        $total += ProductVariant::query()
            ->whereIn('image_path', $candidates)
            ->when(! empty($ignore['product_ids']), fn ($q) => $q->whereNotIn('product_id', $ignore['product_ids']))
            ->count();

        $total += Product::query()
            ->whereIn('video_path', $candidates)
            ->when(! empty($ignore['product_ids']), fn ($q) => $q->whereNotIn('id', $ignore['product_ids']))
            ->count();

        $total += Category::query()
            ->whereIn('image', $candidates)
            ->when(! empty($ignore['category_ids']), fn ($q) => $q->whereNotIn('id', $ignore['category_ids']))
            ->count();

        $total += Banner::query()
            ->whereIn('image', $candidates)
            ->when(! empty($ignore['banner_ids']), fn ($q) => $q->whereNotIn('id', $ignore['banner_ids']))
            ->count();

        $ignoreSettings = array_flip($ignore['setting_keys'] ?? []);
        foreach (self::IMAGE_SETTING_KEYS as $key) {
            if (isset($ignoreSettings[$key])) {
                continue;
            }
            $value = trim((string) Setting::get($key, ''));
            if ($value !== '' && in_array($value, $candidates, true)) {
                $total++;
            }
        }

        return $total;
    }

    /**
     * Release a media source if no other active record still points to it:
     * forgets its optimized WebP variants first, then removes local uploaded/mirrored file.
     *
     * @param  array{product_image_ids?:array<int>,product_ids?:array<int>,category_ids?:array<int>,banner_ids?:array<int>,setting_keys?:array<string>}  $ignore
     */
    public function release(?string $path, array $ignore = []): bool
    {
        $trimmed = trim((string) $path);
        if ($trimmed === '') {
            return false;
        }

        if ($this->countReferences($trimmed, $ignore) > 0) {
            return false;
        }

        $localVersion = null;
        $relative = ltrim(str_replace('\\', '/', $trimmed), '/');
        if (! str_starts_with($trimmed, 'http://') && ! str_starts_with($trimmed, 'https://')) {
            if (str_starts_with($relative, 'uploads/') && ! str_contains($relative, '..')) {
                $full = public_path($relative);
                if (is_file($full)) {
                    $localVersion = (int) @filemtime($full);
                }
            }
        }

        try {
            $this->images->forgetOptimizedVariants($trimmed, $localVersion);
        } catch (\Throwable) {
            // Best-effort variant cleanup must not fail a committed product save.
        }

        if (! str_starts_with($trimmed, 'http://') && ! str_starts_with($trimmed, 'https://')) {
            if ($relative === '' || str_contains($relative, '..')) {
                return false;
            }
            try {
                if (str_starts_with($relative, 'uploads/')) {
                    PublicUploader::delete($relative);
                } else {
                    Storage::disk('public')->delete($relative);
                }
            } catch (\Throwable) {
                return false;
            }
        }

        return true;
    }

    /**
     * @param  iterable<int, ?string>  $paths
     * @param  array{product_image_ids?:array<int>,product_ids?:array<int>,category_ids?:array<int>,banner_ids?:array<int>,setting_keys?:array<string>}  $ignore
     */
    public function releaseMany(iterable $paths, array $ignore = []): int
    {
        $seen = [];
        $released = 0;
        foreach ($paths as $path) {
            $normalized = trim((string) $path);
            if ($normalized === '' || isset($seen[$normalized])) {
                continue;
            }
            $seen[$normalized] = true;
            if ($this->release($normalized, $ignore)) {
                $released++;
            }
        }

        return $released;
    }

    /** @return list<string> */
    private function pathCandidates(?string $path): array
    {
        $trimmed = trim((string) $path);
        if ($trimmed === '') {
            return [];
        }

        if (str_starts_with($trimmed, 'http://') || str_starts_with($trimmed, 'https://')) {
            return [$trimmed];
        }

        $clean = ltrim($trimmed, '/');

        return array_values(array_unique([$clean, '/'.$clean]));
    }
}
