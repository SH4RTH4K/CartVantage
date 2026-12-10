<?php

namespace App\Services\Dropshipping;

use App\Models\ProductImage;
use App\Services\StorefrontImageService;

/**
 * Mirrors external dropshipping supplier images once into compact, deduplicated
 * WebP masters under `public/uploads/suppliers/` (`<= 1280px`). Keeps SSRF protection
 * via StorefrontImageService::fetchRemoteBytes and prevents re-import duplication.
 */
class SupplierImageMirrorService
{
    public const MASTER_DIRECTORY = 'uploads/suppliers';

    public const MASTER_MAX_WIDTH = 1280;

    public const MASTER_QUALITY = 86;

    public function __construct(private readonly StorefrontImageService $images) {}

    public function enabled(): bool
    {
        return (bool) config('dropshipping.mirror_images', true);
    }

    /**
     * Return an existing mirrored master path for a remote URL if previously saved in DB,
     * so re-imports never issue duplicate downloads or duplicate files.
     */
    public function findExistingLocalPathForUrl(string $remoteUrl): ?string
    {
        $sourceHash = hash('sha256', trim($remoteUrl));
        $existing = ProductImage::query()
            ->where('source_hash', $sourceHash)
            ->where('path', 'like', self::MASTER_DIRECTORY.'/%')
            ->value('path');

        if (is_string($existing) && is_file(public_path(ltrim($existing, '/')))) {
            return ltrim($existing, '/');
        }

        return null;
    }

    /**
     * Mirror a remote ProductImage to a compact deduplicated WebP master if enabled.
     * Returns true when the ProductImage was upgraded to a local master.
     */
    public function mirror(ProductImage $image, int $connectTimeout = 5, int $timeout = 20): bool
    {
        if (! $this->enabled() || ! function_exists('imagewebp')) {
            return false;
        }

        $path = trim((string) $image->path);
        if (! str_starts_with($path, 'http://') && ! str_starts_with($path, 'https://')) {
            return false;
        }

        if (! $this->images->hasSufficientDiskSpace()) {
            return false;
        }

        $sourceHash = hash('sha256', $path);
        $already = $this->findExistingLocalPathForUrl($path);
        if ($already !== null) {
            $image->forceFill([
                'path' => $already,
                'source_url' => $image->source_url ?: $path,
                'source_hash' => $sourceHash,
                'health_status' => 'ok',
                'health_checked_at' => now(),
                'health_error' => null,
            ])->saveQuietly();

            return true;
        }

        $bytes = $this->images->fetchRemoteBytes($path, $connectTimeout, $timeout);
        $webp = $this->images->encodeResizedWebp($bytes, self::MASTER_MAX_WIDTH, self::MASTER_QUALITY, true);
        $contentHash = hash('sha256', $webp);
        $relative = self::MASTER_DIRECTORY.'/'.$contentHash.'.webp';
        $target = public_path($relative);

        if (! is_file($target)) {
            $this->images->writeAtomic($target, $webp);
        }

        $image->forceFill([
            'path' => $relative,
            'source_url' => $path,
            'source_hash' => $sourceHash,
            'health_status' => 'ok',
            'health_checked_at' => now(),
            'health_error' => null,
        ])->saveQuietly();

        return true;
    }
}
