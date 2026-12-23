<?php

namespace App\Services;

use App\Services\Dropshipping\Security\SupplierImageUrlValidator;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class StorefrontImageService
{
    public const WIDTHS = [160, 320, 640, 960, 1280];

    /** Only generate variants each entity type actually renders in storefront UI. */
    public const WIDTHS_BY_KIND = [
        'product'  => [320, 640, 960],
        'banner'   => [640, 960, 1280],
        'category' => [320, 640],
        'logo'     => [160, 320],
    ];

    public const QUALITY_BY_WIDTH = [
        160  => 82,
        320  => 82,
        640  => 80,
        960  => 76,
        1280 => 74,
    ];

    /** Stable version token for remote URLs so cached variants do not rotate weekly. */
    public const REMOTE_VERSION = 0;

    private const MAX_IMAGE_BYTES = 12 * 1024 * 1024;

    private const MAX_PIXELS = 12_000_000;

    /** @return list<int> */
    public function widthsForKind(string $kind): array
    {
        return self::WIDTHS_BY_KIND[$kind] ?? [320, 640, 960];
    }

    public function qualityForWidth(int $width): int
    {
        return self::QUALITY_BY_WIDTH[$width] ?? 80;
    }

    /**
     * Resolve a map of width => direct URL (optimized `.webp` if present on disk, else stateless `/media/*`).
     *
     * @param  list<int>|null  $widths
     * @return array<int, string>
     */
    public function urlsFor(string $kind, int $id, ?string $source, ?array $widths = null, ?string $fallbackSeed = null): array
    {
        $source = trim((string) $source);
        $targetWidths = $widths ?? $this->widthsForKind($kind);
        if ($source === '') {
            $fallback = image_url(null, $fallbackSeed ?? 'CartVantage');

            return array_fill_keys($targetWidths, $fallback);
        }

        $urls = [];
        foreach ($targetWidths as $width) {
            $urls[(int) $width] = $this->resolvedUrl($kind, $id, $source, (int) $width, $fallbackSeed);
        }

        return $urls;
    }

    /**
     * Attach direct/fallback `urls` maps to loaded Product `images` relations for storefront JSON payloads.
     *
     * @param  iterable<int, \App\Models\Product>  $products
     * @param  list<int>  $widths
     */
    public function attachProductImageUrls(iterable $products, array $widths = [320, 640], bool $primaryOnly = false): void
    {
        foreach ($products as $product) {
            if (! $product->relationLoaded('images')) {
                continue;
            }
            $images = $product->images;
            if ($primaryOnly && $images->count() > 1) {
                $primary = $images->firstWhere('is_primary', true) ?? $images->first();
                if ($primary) {
                    $images = collect([$primary]);
                    $product->setRelation('images', $images);
                }
            }
            foreach ($images as $image) {
                $image->setAttribute('urls', $this->urlsFor('product', (int) $image->id, $image->path, $widths, $product->name));
            }
        }
    }

    /**
     * Return a direct public `/uploads/optimized/*.webp` URL when already warmed,
     * falling back cleanly to the stateless `/media/{kind}/{id}/{width}` route.
     */
    public function resolvedUrl(string $kind, int $id, ?string $source, int $width, ?string $fallbackSeed = null): string
    {
        $source = trim((string) $source);
        if ($source === '') {
            return image_url(null, $fallbackSeed ?? 'CartVantage');
        }

        if ($id > 0 && in_array($width, self::WIDTHS, true)) {
            $relative = $this->currentOptimizedPath($source, $width);
            if ($relative !== null && is_file(public_path($relative))) {
                return '/'.$relative;
            }

            return "/media/{$kind}/{$id}/{$width}";
        }

        return image_url($source, $fallbackSeed ?? 'CartVantage');
    }

    public function optimized(string $source, int $width, int $connectTimeout = 5, int $timeout = 20): string
    {
        if (! function_exists('imagewebp')) {
            throw new RuntimeException('WebP is unavailable.');
        }
        if (! in_array($width, self::WIDTHS, true)) {
            throw new RuntimeException('Unsupported image width.');
        }

        $local = $this->localPath($source);
        $version = $local ? (int) filemtime($local) : self::REMOTE_VERSION;
        $relative = $this->optimizedRelativePath($source, $width, $version);
        $key = pathinfo($relative, PATHINFO_FILENAME);
        $target = public_path($relative);
        if (is_file($target)) {
            return '/'.$relative;
        }

        Cache::lock('storefront-image-'.$key, 30)->block(20, function () use ($source, $local, $width, $target, $connectTimeout, $timeout): void {
            if (is_file($target)) {
                return;
            }
            $bytes = $local ? file_get_contents($local) : $this->fetchRemoteBytes($source, $connectTimeout, $timeout);
            if (! is_string($bytes) || $bytes === '' || strlen($bytes) > self::MAX_IMAGE_BYTES) {
                throw new RuntimeException('Image exceeds size limit.');
            }

            $webp = $this->encodeResizedWebp($bytes, $width, $this->qualityForWidth($width));
            $this->writeAtomic($target, $webp);
        });

        return '/'.$relative;
    }

    /**
     * Decode raster image bytes, resize proportionally down to maxWidth without upscaling,
     * and return encoded WebP bytes. Rejects animated GIFs to preserve frames safely.
     */
    public function encodeResizedWebp(string $bytes, int $maxWidth, int $quality = 80, bool $preserveGifFallback = false): string
    {
        if (! function_exists('imagewebp')) {
            throw new RuntimeException('WebP is unavailable.');
        }
        if (strlen($bytes) > self::MAX_IMAGE_BYTES) {
            throw new RuntimeException('Image exceeds size limit.');
        }

        $info = @getimagesizefromstring($bytes);
        if (! $info || $info[0] < 1 || $info[1] < 1 || ($info[0] * $info[1]) > self::MAX_PIXELS) {
            throw new RuntimeException('Image dimensions are unsupported.');
        }

        // Preserve animated GIFs rather than silently discard their frames.
        if ($info[2] === IMAGETYPE_GIF) {
            throw new RuntimeException($preserveGifFallback ? 'GIF remains in its original format.' : 'GIF remains in its original format.');
        }

        $scale = min(1.0, $maxWidth / max($info[0], $info[1]));
        $targetWidth = max(1, (int) round($info[0] * $scale));
        $targetHeight = max(1, (int) round($info[1] * $scale));
        $this->assertMemoryBudgetForGd($info[0], $info[1], $targetWidth, $targetHeight);

        $original = @imagecreatefromstring($bytes);
        if (! $original) {
            throw new RuntimeException('Cannot decode image.');
        }

        $resized = imagecreatetruecolor($targetWidth, $targetHeight);
        imagealphablending($resized, false);
        imagesavealpha($resized, true);
        imagecopyresampled($resized, $original, 0, 0, 0, 0, $targetWidth, $targetHeight, $info[0], $info[1]);

        $tempFile = tempnam(sys_get_temp_dir(), 'webp_');
        if ($tempFile === false) {
            imagedestroy($original);
            imagedestroy($resized);
            throw new RuntimeException('Cannot allocate temporary image buffer.');
        }

        try {
            if (! imagewebp($resized, $tempFile, $quality)) {
                throw new RuntimeException('Cannot encode WebP image.');
            }
            $encoded = file_get_contents($tempFile);
            if (! is_string($encoded) || $encoded === '') {
                throw new RuntimeException('Cannot read encoded WebP image.');
            }

            return $encoded;
        } finally {
            @unlink($tempFile);
            imagedestroy($original);
            imagedestroy($resized);
        }
    }

    /** Atomically write binary image bytes to target destination path. */
    public function writeAtomic(string $target, string $bytes): void
    {
        $directory = dirname($target);
        if (! is_dir($directory) && ! @mkdir($directory, 0775, true) && ! is_dir($directory)) {
            throw new RuntimeException('Cannot create optimized image directory.');
        }

        $temporary = $target.'.'.bin2hex(random_bytes(5)).'.tmp';
        try {
            if (file_put_contents($temporary, $bytes) === false || ! @rename($temporary, $target)) {
                throw new RuntimeException('Cannot save optimized image.');
            }
        } finally {
            if (is_file($temporary)) {
                @unlink($temporary);
            }
        }
    }

    /** Return the current generated path without downloading or creating an image. */
    public function currentOptimizedPath(string $source, int $width): ?string
    {
        if (! in_array($width, self::WIDTHS, true)) {
            return null;
        }

        try {
            $local = $this->localPath($source);
            $version = $local ? (int) filemtime($local) : self::REMOTE_VERSION;

            return $this->optimizedRelativePath($source, $width, $version);
        } catch (\Throwable) {
            return null;
        }
    }

    /** Remove generated variants for a source before (or with knownVersion after) its original is deleted. */
    public function forgetOptimizedVariants(string $source, ?int $knownVersion = null): int
    {
        $versions = [];
        if ($knownVersion !== null) {
            $versions[] = $knownVersion;
        }

        try {
            $local = $this->localPath($source);
            if ($local) {
                $versions[] = (int) filemtime($local);
            } else {
                // Clean both stable v0 and recent legacy weekly variants so transitions never leak orphans.
                $currentWeek = intdiv(time(), 604800);
                $versions = array_merge($versions, [self::REMOTE_VERSION, $currentWeek, $currentWeek - 1, $currentWeek - 2]);
            }
        } catch (\Throwable) {
            if ($versions === []) {
                $currentWeek = intdiv(time(), 604800);
                $versions = [self::REMOTE_VERSION, $currentWeek, $currentWeek - 1];
            }
        }

        $deleted = 0;
        foreach (array_unique($versions) as $version) {
            foreach (self::WIDTHS as $width) {
                $target = public_path($this->optimizedRelativePath($source, $width, (int) $version));
                if (is_file($target) && @unlink($target)) {
                    $deleted++;
                }
            }
        }

        return $deleted;
    }

    /** Verify host free space and configured account disk quota meet configured safety threshold. */
    public function hasSufficientDiskSpace(?int $requiredBytes = null): bool
    {
        $minimum = $requiredBytes ?? max(0, (int) config('system-health.minimum_free_bytes', 0));

        try {
            $diagnostics = app(StorageDiagnosticsService::class);
            $quotaBytes = $diagnostics->resolveQuotaBytes('disk_quota_bytes', 'system_disk_quota_mb');
            if ($quotaBytes !== null && $quotaBytes > 0) {
                $diskHealth = $diagnostics->cachedDiskHealth();
                if (! empty($diskHealth['quota_exceeded'])) {
                    return false;
                }
                $effectiveFree = $diskHealth['free_bytes'] ?? null;
                if ($minimum > 0 && is_numeric($effectiveFree) && (float) $effectiveFree < (float) $minimum) {
                    return false;
                }
            }
        } catch (\Throwable) {
            // Ignore quota inspection failures and fall back to host disk check.
        }

        if ($minimum <= 0) {
            return true;
        }

        $root = is_dir(public_path()) ? public_path() : base_path();
        $free = @disk_free_space($root);
        if (! is_numeric($free)) {
            return true;
        }

        return (float) $free >= (float) $minimum;
    }

    public function download(string $source): string
    {
        return $this->fetchRemoteBytes($source);
    }

    /** SSRF-protected streaming download of a remote image up to 12 MB. */
    public function fetchRemoteBytes(string $source, int $connectTimeout = 5, int $timeout = 20): string
    {
        $currentUrl = image_url($source);
        $validator = app(SupplierImageUrlValidator::class);

        for ($hop = 0; $hop <= 3; $hop++) {
            $host = parse_url($currentUrl, PHP_URL_HOST);
            $port = (int) (parse_url($currentUrl, PHP_URL_PORT) ?: 443);
            $validated = $validator->validate($currentUrl, [(string) $host]);
            $ips = array_map(fn ($ip) => str_contains($ip, ':') ? '['.$ip.']' : $ip, $validated->resolvedIps);

            $response = Http::setHandler(new \GuzzleHttp\Handler\CurlHandler)
                ->withHeaders([
                    'User-Agent' => 'Mozilla/5.0 (compatible; CartVantageImageFetcher/1.0)',
                    'Accept' => 'image/avif,image/webp,image/png,image/jpeg,image/*,*/*;q=0.8',
                ])
                ->withOptions([
                    'allow_redirects' => false,
                    'stream' => true,
                    'progress' => static function ($total, $received): void {
                        if ($total > self::MAX_IMAGE_BYTES || $received > self::MAX_IMAGE_BYTES) {
                            throw new RuntimeException('Image exceeds size limit.');
                        }
                    },
                    'verify' => \Composer\CaBundle\CaBundle::getBundledCaBundlePath(),
                    'curl' => [CURLOPT_RESOLVE => [$validated->host.':'.$port.':'.implode(',', $ips)]],
                ])->connectTimeout($connectTimeout)->timeout($timeout)->get($currentUrl);

            if (in_array($response->status(), [301, 302, 303, 307, 308], true)) {
                $location = trim((string) $response->header('Location'));
                if ($location === '' || $hop === 3) {
                    throw new RuntimeException('Image redirect failed.');
                }
                $currentUrl = $this->resolveRedirectUrl($currentUrl, $location);
                continue;
            }

            if (! $response->successful()) {
                throw new RuntimeException("Image fetch failed (HTTP {$response->status()}).");
            }
            if ((int) $response->header('Content-Length') > self::MAX_IMAGE_BYTES) {
                throw new RuntimeException('Image exceeds size limit.');
            }
            $contentType = strtolower(trim((string) $response->header('Content-Type')));
            if ($contentType !== '' && (str_starts_with($contentType, 'text/') || str_contains($contentType, 'html'))) {
                throw new RuntimeException('Remote returned non-image response.');
            }

            $stream = $response->toPsrResponse()->getBody();
            $bytes = '';
            try {
                while (! $stream->eof()) {
                    $bytes .= $stream->read(65536);
                    if (strlen($bytes) > self::MAX_IMAGE_BYTES) {
                        throw new RuntimeException('Image exceeds size limit.');
                    }
                }
            } finally {
                $stream->close();
            }

            return $bytes;
        }

        throw new RuntimeException('Image fetch failed.');
    }

    private function optimizedRelativePath(string $source, int $width, int $version): string
    {
        $key = hash('sha256', $source.'|'.$width.'|'.$version);

        return 'uploads/optimized/'.$key.'.webp';
    }

    public function localPath(string $source): ?string
    {
        $url = parse_url(image_url($source));
        $ownHost = parse_url(config('app.url'), PHP_URL_HOST);
        if (isset($url['host']) && strcasecmp($url['host'], (string) $ownHost) !== 0) {
            return null;
        }
        $path = rawurldecode($url['path'] ?? '');
        if (! preg_match('~^/(uploads|storage)/~', $path)) {
            throw new RuntimeException('Only public images can be optimized.');
        }
        $absolute = realpath(public_path(ltrim($path, '/')));
        $root = realpath(public_path(explode('/', trim($path, '/'))[0]));
        if ((! $absolute || ! $root || ! str_starts_with($absolute, $root.DIRECTORY_SEPARATOR) || ! is_file($absolute))
            && str_starts_with($path, '/storage/')) {
            $storageRelative = substr($path, strlen('/storage/'));
            $storageRoot = realpath(storage_path('app/public'));
            $storageCandidate = $storageRoot ? realpath(storage_path('app/public/'.$storageRelative)) : false;
            if ($storageCandidate && $storageRoot && str_starts_with($storageCandidate, $storageRoot.DIRECTORY_SEPARATOR) && is_file($storageCandidate)) {
                $absolute = $storageCandidate;
                $root = $storageRoot;
            }
        }
        if (! $absolute || ! $root || ! str_starts_with($absolute, $root.DIRECTORY_SEPARATOR) || ! is_file($absolute)) {
            throw new RuntimeException('Image is missing.');
        }
        if (filesize($absolute) > self::MAX_IMAGE_BYTES) {
            throw new RuntimeException('Image exceeds size limit.');
        }

        return $absolute;
    }

    private function resolveRedirectUrl(string $baseUrl, string $location): string
    {
        if (preg_match('~^https?://~i', $location)) {
            return $location;
        }

        $parts = parse_url($baseUrl);
        $scheme = $parts['scheme'] ?? 'https';
        $host = $parts['host'] ?? '';
        if (str_starts_with($location, '//')) {
            return $scheme.':'.$location;
        }
        if (str_starts_with($location, '/')) {
            return $scheme.'://'.$host.$location;
        }

        $basePath = $parts['path'] ?? '/';
        $dir = rtrim(str_replace('\\', '/', dirname($basePath)), '/');

        return $scheme.'://'.$host.$dir.'/'.$location;
    }

    /** Abort GD decoding gracefully before triggering an uncatchable PHP memory_limit fatal error. */
    private function assertMemoryBudgetForGd(int $srcWidth, int $srcHeight, int $dstWidth, int $dstHeight): void
    {
        $limitBytes = $this->phpMemoryLimitBytes();
        if ($limitBytes <= 0) {
            return;
        }

        // GD uses ~5 bytes/pixel for truecolor RGBA + internal scanline overhead.
        $estimatedBytes = (($srcWidth * $srcHeight) + ($dstWidth * $dstHeight)) * 5;
        $safetyReserve = 16 * 1024 * 1024;
        if ((memory_get_usage(true) + $estimatedBytes + $safetyReserve) > $limitBytes) {
            throw new RuntimeException('Image dimensions exceed server memory budget.');
        }
    }

    private function phpMemoryLimitBytes(): int
    {
        $raw = trim((string) @ini_get('memory_limit'));
        if ($raw === '' || $raw === '-1') {
            return 0;
        }

        $unit = strtolower(substr($raw, -1));
        $value = (int) $raw;

        return match ($unit) {
            'g' => $value * 1024 * 1024 * 1024,
            'm' => $value * 1024 * 1024,
            'k' => $value * 1024,
            default => $value,
        };
    }
}
