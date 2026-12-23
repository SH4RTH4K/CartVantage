<?php

namespace App\Services\Dropshipping;

use App\Models\Banner;
use App\Models\Category;
use App\Models\ProductImage;
use App\Services\StorageDiagnosticsService;
use Illuminate\Support\Facades\Cache;

/**
 * Scans `public/uploads/suppliers/` for unreferenced WebP masters and removes
 * orphaned files cleanly without touching referenced product or storefront images.
 */
class SupplierImageCleanupService
{
    public function __construct(private readonly StorageDiagnosticsService $diagnostics) {}

    /** @return array<string, mixed> */
    public function scanOrphans(int $limit = 100): array
    {
        $directory = public_path(SupplierImageMirrorService::MASTER_DIRECTORY);
        $protected = $this->referencedBasenames();
        $files = [];
        $totalFiles = 0;
        $totalBytes = 0;
        $orphanedBytes = 0;
        $presentProtected = [];

        if (is_dir($directory)) {
            foreach (new \FilesystemIterator($directory, \FilesystemIterator::SKIP_DOTS) as $item) {
                if (! $item->isFile() || $item->isLink()) {
                    continue;
                }

                $filename = $item->getFilename();
                $size = max(0, (int) $item->getSize());
                $totalFiles++;
                $totalBytes += $size;

                if (isset($protected[$filename])) {
                    $presentProtected[$filename] = true;
                    continue;
                }

                $modified = (int) $item->getMTime();
                $orphanedBytes += $size;
                $files[] = [
                    'filename' => $filename,
                    'path' => SupplierImageMirrorService::MASTER_DIRECTORY.'/'.$filename,
                    'bytes' => $size,
                    'formatted' => $this->diagnostics->formatBytes((float) $size),
                    'modified_at' => date('Y-m-d H:i:s', $modified),
                    'age_days' => max(0, (int) floor((time() - $modified) / 86400)),
                ];
            }
        }

        usort($files, static fn (array $a, array $b): int => $b['bytes'] <=> $a['bytes']);
        $orphanedCount = count($files);

        return [
            'directory' => 'public/'.SupplierImageMirrorService::MASTER_DIRECTORY,
            'total_files' => $totalFiles,
            'total_bytes' => $totalBytes,
            'total_formatted' => $this->diagnostics->formatBytes((float) $totalBytes),
            'unique_mirrored_paths' => count($protected),
            'referenced_files_present' => count($presentProtected),
            'missing_master_refs' => max(0, count($protected) - count($presentProtected)),
            'orphaned_count' => $orphanedCount,
            'orphaned_bytes' => $orphanedBytes,
            'orphaned_formatted' => $this->diagnostics->formatBytes((float) $orphanedBytes),
            'files' => array_slice($files, 0, max(1, $limit)),
        ];
    }

    /**
     * Delete either the requested filenames or every unreferenced supplier file up to `$maxDelete`.
     *
     * @param  list<string>|null  $filenames
     * @return array{deleted:int, deleted_bytes:int, deleted_formatted:string, skipped:int, remaining_orphans:int}
     */
    public function deleteOrphans(?array $filenames = null, int $maxDelete = 500): array
    {
        $scan = $this->scanOrphans(max(100, $maxDelete));
        $protected = $this->referencedBasenames();
        $directory = public_path(SupplierImageMirrorService::MASTER_DIRECTORY);
        $realRoot = realpath($directory);
        $targets = $filenames !== null
            ? array_values(array_unique($filenames))
            : array_column($scan['files'], 'filename');

        $deleted = 0;
        $freedBytes = 0;
        $skipped = 0;

        foreach (array_slice($targets, 0, max(1, $maxDelete)) as $candidate) {
            if (! is_string($candidate) || basename($candidate) !== $candidate || preg_match('/^[A-Za-z0-9._-]+\.(webp|jpg|jpeg|png|gif)$/i', $candidate) !== 1) {
                $skipped++;
                continue;
            }

            if (isset($protected[$candidate]) || $realRoot === false) {
                $skipped++;
                continue;
            }

            $fullPath = $realRoot.DIRECTORY_SEPARATOR.$candidate;
            if (! is_file($fullPath) || is_link($fullPath)) {
                $skipped++;
                continue;
            }

            $size = max(0, (int) (@filesize($fullPath) ?: 0));
            if (@unlink($fullPath)) {
                $deleted++;
                $freedBytes += $size;
            } else {
                $skipped++;
            }
        }

        if ($deleted > 0) {
            Cache::forget('system-health.project-storage');
        }

        return [
            'deleted' => $deleted,
            'deleted_bytes' => $freedBytes,
            'deleted_formatted' => $this->diagnostics->formatBytes((float) $freedBytes),
            'skipped' => $skipped,
            'remaining_orphans' => max(0, $scan['orphaned_count'] - $deleted),
        ];
    }

    /** @return array<string, true> */
    private function referencedBasenames(): array
    {
        $protected = [];
        $prefix = SupplierImageMirrorService::MASTER_DIRECTORY.'/';

        ProductImage::query()
            ->where('path', 'like', $prefix.'%')
            ->pluck('path')
            ->each(static function (?string $path) use (&$protected, $prefix): void {
                $normalized = ltrim(str_replace('\\', '/', trim((string) $path)), '/');
                if (str_starts_with($normalized, $prefix)) {
                    $protected[basename($normalized)] = true;
                }
            });

        foreach ([Category::query()->whereNotNull('image')->pluck('image'), Banner::query()->whereNotNull('image')->pluck('image')] as $paths) {
            foreach ($paths as $path) {
                $normalized = ltrim(str_replace('\\', '/', trim((string) $path)), '/');
                if (str_starts_with($normalized, $prefix)) {
                    $protected[basename($normalized)] = true;
                }
            }
        }

        return $protected;
    }
}
