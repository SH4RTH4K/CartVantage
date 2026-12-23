<?php

namespace App\Services;

use Illuminate\Support\Facades\Cache;

/**
 * Inspects and prunes Laravel's filesystem cache store (`storage/framework/cache/data`)
 * so expired HTML page-cache entries never accumulate indefinitely on shared hosting.
 */
class FileCacheService
{
    private const FOREVER_TIMESTAMP = 9999999999;

    public function __construct(private readonly StorageDiagnosticsService $diagnostics) {}

    public function stats(): array
    {
        $path = $this->path();
        $active = $this->isActive();

        if (! is_dir($path)) {
            return [
                'available' => false,
                'active' => $active,
                'path' => 'storage/framework/cache/data',
                'driver' => 'file',
                'total_files' => 0,
                'active_files' => 0,
                'expired_files' => 0,
                'size_bytes' => 0,
                'size_formatted' => '0 B',
                'expired_bytes' => 0,
                'expired_formatted' => '0 B',
                'message' => 'File cache directory does not exist.',
            ];
        }

        $now = now()->timestamp;
        $totalFiles = 0;
        $expiredFiles = 0;
        $totalBytes = 0;
        $expiredBytes = 0;

        foreach ($this->iterateEntries($path) as $filePath => $size) {
            $totalFiles++;
            $totalBytes += $size;

            if ($this->isExpiredEntry($filePath, $now)) {
                $expiredFiles++;
                $expiredBytes += $size;
            }
        }

        $activeFiles = max(0, $totalFiles - $expiredFiles);

        return [
            'available' => true,
            'active' => $active,
            'path' => 'storage/framework/cache/data',
            'driver' => 'file',
            'total_files' => $totalFiles,
            'active_files' => $activeFiles,
            'expired_files' => $expiredFiles,
            'size_bytes' => $totalBytes,
            'size_formatted' => $this->diagnostics->formatBytes((float) $totalBytes),
            'expired_bytes' => $expiredBytes,
            'expired_formatted' => $this->diagnostics->formatBytes((float) $expiredBytes),
            'message' => $expiredFiles > 0
                ? number_format($expiredFiles).' expired file-cache entry(s) ('.$this->diagnostics->formatBytes((float) $expiredBytes).') can be removed safely.'
                : 'No expired file-cache entries need cleanup.',
        ];
    }

    /**
     * Delete only expired file-cache entries while preserving active and forever keys.
     *
     * @return array{deleted:int, freed_bytes:int, freed_formatted:string}
     */
    public function pruneExpired(): array
    {
        return $this->sweep(false);
    }

    /**
     * Delete every cache entry file below the file cache root and invalidate storefront cache keys.
     *
     * @return array{deleted:int, freed_bytes:int, freed_formatted:string}
     */
    public function clear(): array
    {
        $result = $this->sweep(true);
        app(StorefrontPageCache::class)->invalidate();

        return $result;
    }

    /** @return array{deleted:int, freed_bytes:int, freed_formatted:string} */
    private function sweep(bool $all): array
    {
        $root = $this->path();
        if (! is_dir($root)) {
            return ['deleted' => 0, 'freed_bytes' => 0, 'freed_formatted' => '0 B'];
        }

        $now = now()->timestamp;
        $deleted = 0;
        $freedBytes = 0;

        $iterator = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST
        );

        foreach ($iterator as $item) {
            if ($item->isLink()) {
                continue;
            }

            if ($item->isDir()) {
                $this->removeEmptySubdirectory($item->getPathname());
                continue;
            }

            if (! $item->isFile() || $this->isProtectedFile($item->getFilename())) {
                continue;
            }

            $filePath = $item->getPathname();
            if (! $all && ! $this->isExpiredEntry($filePath, $now)) {
                continue;
            }

            $size = max(0, (int) $item->getSize());
            if (@unlink($filePath)) {
                $deleted++;
                $freedBytes += $size;
            }
        }

        Cache::forget('system-health.project-storage');

        return [
            'deleted' => $deleted,
            'freed_bytes' => $freedBytes,
            'freed_formatted' => $this->diagnostics->formatBytes((float) $freedBytes),
        ];
    }

    /** @return \Generator<string, int> */
    private function iterateEntries(string $root): \Generator
    {
        try {
            $iterator = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS)
            );
            foreach ($iterator as $item) {
                if (! $item->isFile() || $item->isLink() || $this->isProtectedFile($item->getFilename())) {
                    continue;
                }
                yield $item->getPathname() => max(0, (int) $item->getSize());
            }
        } catch (\Throwable) {
            // Gracefully handle transient file removals while scanning.
        }
    }

    private function isExpiredEntry(string $path, int $now): bool
    {
        $handle = @fopen($path, 'rb');
        if ($handle === false) {
            return false;
        }

        $header = @fread($handle, 10);
        @fclose($handle);

        if (! is_string($header) || preg_match('/^\d{10}$/', $header) !== 1) {
            return false;
        }

        $expireAt = (int) $header;
        if ($expireAt >= self::FOREVER_TIMESTAMP) {
            return false;
        }

        return $now >= $expireAt;
    }

    private function isProtectedFile(string $filename): bool
    {
        return in_array($filename, ['.gitignore', '.gitkeep', '.htaccess'], true);
    }

    private function removeEmptySubdirectory(string $directory): void
    {
        try {
            $scan = @scandir($directory);
            if ($scan !== false && count($scan) === 2) {
                @rmdir($directory);
            }
        } catch (\Throwable) {
            // Ignore directory busy state.
        }
    }

    private function path(): string
    {
        return (string) config('cache.stores.file.path', storage_path('framework/cache/data'));
    }

    private function isActive(): bool
    {
        $defaultStore = (string) config('cache.default', 'database');
        $pageStore = (string) (config('storefront.page_cache.store') ?: $defaultStore);

        return config("cache.stores.{$defaultStore}.driver") === 'file'
            || config("cache.stores.{$pageStore}.driver") === 'file';
    }
}
