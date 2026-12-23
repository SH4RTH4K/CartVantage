<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;

/**
 * Shared filesystem, quota, log, Git, and database footprint diagnostics used
 * across System Health, Git Repository, Optimized Images, and Dropshipping Storage.
 */
class StorageDiagnosticsService
{
    /**
     * Resolve effective quota limit in bytes from saved DB settings (MB) or config (.env).
     */
    public function resolveQuotaBytes(string $configKey, string $settingKey): ?int
    {
        try {
            $rawSetting = function_exists('setting') ? setting($settingKey, null) : null;
        } catch (\Throwable) {
            $rawSetting = null;
        }
        if ($rawSetting !== null && trim((string) $rawSetting) !== '') {
            $mb = (int) $rawSetting;

            return $mb > 0 ? $mb * 1024 * 1024 : null;
        }

        $configured = config("system-health.{$configKey}");
        if (is_numeric($configured) && (int) $configured > 0) {
            return (int) $configured;
        }

        return null;
    }

    /**
     * Return full non-double-counted project disk breakdown, including repo/vendor/stray folders.
     *
     * @return list<array{label:string, path:string, bytes:int, formatted:string, files:int}>
     */
    public function projectBreakdown(): array
    {
        $breakdown = [];

        $uploadsSourcePath = base_path('public/uploads');
        if (is_dir($uploadsSourcePath)) {
            $usage = $this->scanDirectory($uploadsSourcePath, ['optimized', 'suppliers']);
            $breakdown[] = [
                'label' => 'Uploads (Source Media)',
                'path' => 'public/uploads',
                'bytes' => $usage[0],
                'formatted' => $this->formatBytes((float) $usage[0]),
                'files' => $usage[1],
            ];
        }

        $directories = [
            'public/uploads/suppliers' => ['label' => 'Supplier Image Masters', 'exclude' => []],
            'public/uploads/optimized' => ['label' => 'Optimized Image Cache', 'exclude' => []],
            'storage/app/private/optimized-image-trash' => ['label' => 'Image Recovery Trash', 'exclude' => []],
            'storage/app/private/backups' => ['label' => 'System Backups', 'exclude' => []],
            'public/build' => ['label' => 'Build assets', 'exclude' => []],
            'storage/app' => ['label' => 'Private storage', 'exclude' => ['backups', 'optimized-image-trash']],
            'storage/logs' => ['label' => 'Logs', 'exclude' => []],
            'storage/framework' => ['label' => 'Framework cache', 'exclude' => []],
            'database' => ['label' => 'Database files', 'exclude' => []],
            '.git' => ['label' => 'Git repository (.git)', 'exclude' => []],
            'vendor' => ['label' => 'Vendor dependencies', 'exclude' => []],
            '.responsive-check' => ['label' => 'Debug screenshots (.responsive-check)', 'exclude' => [], 'optional' => true],
            'wp-content' => ['label' => 'Legacy wp-content / WAF', 'exclude' => [], 'optional' => true],
            'public/templates' => ['label' => 'Static templates', 'exclude' => [], 'optional' => true],
        ];

        foreach ($directories as $relative => $meta) {
            $path = base_path($relative);
            if (! is_dir($path) && ! is_file($path)) {
                continue;
            }

            $usage = is_dir($path)
                ? $this->scanDirectory($path, $meta['exclude'])
                : [max(0, (int) (@filesize($path) ?: 0)), 1, 0];

            if (($meta['optional'] ?? false) && $usage[0] === 0 && $usage[1] === 0) {
                continue;
            }

            $breakdown[] = [
                'label' => $meta['label'],
                'path' => $relative,
                'bytes' => $usage[0],
                'formatted' => $this->formatBytes((float) $usage[0]),
                'files' => $usage[1],
            ];
        }

        return $breakdown;
    }

    /**
     * Evaluate cached filesystem usage + optional hosting quota & MySQL database footprint.
     *
     * @return array<string, mixed>
     */
    public function cachedDiskHealth(?int $databaseBytes = null): array
    {
        return \Illuminate\Support\Facades\Cache::remember(
            'system-health.project-storage',
            now()->addSeconds(60),
            fn (): array => $this->diskHealth($databaseBytes),
        );
    }

    /**
     * Evaluate filesystem usage + optional hosting quota & MySQL database footprint.
     *
     * @return array<string, mixed>
     */
    public function diskHealth(?int $databaseBytes = null): array
    {
        $root = realpath(base_path());
        if ($root === false || ! is_dir($root)) {
            return ['ok' => false, 'message' => 'Project directory unavailable', 'breakdown' => []];
        }

        // Sum project totals in one pass without double-walking large directories already measured in breakdown.
        $breakdown = $this->projectBreakdown();
        $breakdownBytes = 0;
        $breakdownFiles = 0;
        foreach ($breakdown as $entry) {
            $breakdownBytes += (int) ($entry['bytes'] ?? 0);
            $breakdownFiles += (int) ($entry['files'] ?? 0);
        }

        $rootOther = $this->scanDirectory($root, ['node_modules', '.git', 'vendor', 'public', 'storage', 'database', '.responsive-check', 'wp-content']);
        $publicOther = is_dir($root.DIRECTORY_SEPARATOR.'public')
            ? $this->scanDirectory($root.DIRECTORY_SEPARATOR.'public', ['uploads', 'build', 'templates'])
            : [0, 0, 0];
        $storageOther = is_dir($root.DIRECTORY_SEPARATOR.'storage')
            ? $this->scanDirectory($root.DIRECTORY_SEPARATOR.'storage', ['app', 'logs', 'framework'])
            : [0, 0, 0];

        $project = [
            $breakdownBytes + $rootOther[0] + $publicOther[0] + $storageOther[0],
            $breakdownFiles + $rootOther[1] + $publicOther[1] + $storageOther[1],
            0,
        ];
        $dbBytes = max(0, (int) ($databaseBytes ?? 0));
        $accountUsedBytes = $project[0] + $dbBytes;

        $freeRaw = @disk_free_space($root);
        $totalRaw = @disk_total_space($root);
        $partitionFreeBytes = is_numeric($freeRaw) ? (int) $freeRaw : null;
        $partitionTotalBytes = is_numeric($totalRaw) ? (int) $totalRaw : null;

        $minimumFree = max(0, (int) config('system-health.minimum_free_bytes', 0));
        $quotaBytes = $this->resolveQuotaBytes('disk_quota_bytes', 'system_disk_quota_mb');

        $effectiveFreeBytes = $partitionFreeBytes;
        $quotaPercent = null;
        $quotaExceeded = false;

        if ($quotaBytes !== null && $quotaBytes > 0) {
            $quotaRemaining = max(0, $quotaBytes - $accountUsedBytes);
            $effectiveFreeBytes = $partitionFreeBytes !== null
                ? min($partitionFreeBytes, $quotaRemaining)
                : $quotaRemaining;
            $quotaPercent = round(($accountUsedBytes / $quotaBytes) * 100, 1);
            $quotaExceeded = $accountUsedBytes >= $quotaBytes;
        }

        $lowSpaceWarning = $quotaExceeded
            || ($effectiveFreeBytes !== null && $minimumFree > 0 && $effectiveFreeBytes < $minimumFree);

        $freeLabel = $effectiveFreeBytes !== null ? $this->formatBytes((float) $effectiveFreeBytes) : null;
        $quotaNote = $quotaBytes !== null
            ? ' · Quota: '.$this->formatBytes((float) $accountUsedBytes).' / '.$this->formatBytes((float) $quotaBytes).' ('.$quotaPercent.'%)'
            : ($freeLabel !== null ? ' · Free disk: '.$freeLabel : '');

        return [
            'ok' => ! $lowSpaceWarning,
            'message' => 'Project files use '.$this->formatBytes((float) $project[0]).' across '.number_format($project[1]).' files'.$quotaNote,
            'project_bytes' => $project[0],
            'project_formatted' => $this->formatBytes((float) $project[0]),
            'project_files' => $project[1],
            'account_used_bytes' => $accountUsedBytes,
            'account_used_formatted' => $this->formatBytes((float) $accountUsedBytes),
            'free_bytes' => $effectiveFreeBytes,
            'free_formatted' => $freeLabel,
            'partition_free_bytes' => $partitionFreeBytes,
            'partition_free_formatted' => $partitionFreeBytes !== null ? $this->formatBytes((float) $partitionFreeBytes) : null,
            'total_bytes' => $quotaBytes ?? $partitionTotalBytes,
            'total_formatted' => ($quotaBytes ?? $partitionTotalBytes) !== null ? $this->formatBytes((float) ($quotaBytes ?? $partitionTotalBytes)) : null,
            'quota_limit_bytes' => $quotaBytes,
            'quota_limit_formatted' => $quotaBytes !== null ? $this->formatBytes((float) $quotaBytes) : null,
            'quota_percent' => $quotaPercent,
            'quota_exceeded' => $quotaExceeded,
            'minimum_free_bytes' => $minimumFree,
            'minimum_free_formatted' => $this->formatBytes((float) $minimumFree),
            'low_space_warning' => $lowSpaceWarning,
            'breakdown' => $breakdown,
        ];
    }

    /**
     * Inspect database footprint and top tables without failing on SQLite test environments.
     *
     * @return array<string, mixed>
     */
    public function databaseTables(int $limit = 12, ?string $prefixFilter = null): array
    {
        $limit = max(1, min(50, $limit));
        $dbQuotaBytes = $this->resolveQuotaBytes('db_quota_bytes', 'system_db_quota_mb');

        try {
            $connection = DB::connection();
            $driver = $connection->getDriverName();
            $databaseName = (string) $connection->getDatabaseName();
            $tables = [];
            $totalBytes = 0;

            if (in_array($driver, ['mysql', 'mariadb'], true)) {
                $totalRow = $connection->selectOne(
                    'SELECT COALESCE(SUM(COALESCE(DATA_LENGTH, 0) + COALESCE(INDEX_LENGTH, 0)), 0) AS total_bytes
                     FROM information_schema.TABLES
                     WHERE TABLE_SCHEMA = ?',
                    [$databaseName]
                );
                $totalBytes = max(0, (int) ($totalRow->total_bytes ?? 0));

                $sql = 'SELECT TABLE_NAME AS name, COALESCE(TABLE_ROWS, 0) AS row_estimate,
                               COALESCE(DATA_LENGTH, 0) AS data_bytes,
                               COALESCE(INDEX_LENGTH, 0) AS index_bytes,
                               (COALESCE(DATA_LENGTH, 0) + COALESCE(INDEX_LENGTH, 0)) AS total_bytes
                        FROM information_schema.TABLES
                        WHERE TABLE_SCHEMA = ?';
                $bindings = [$databaseName];

                if ($prefixFilter !== null && $prefixFilter !== '') {
                    $escapedPrefix = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $prefixFilter);
                    $sql .= " AND TABLE_NAME LIKE ? ESCAPE '!'";
                    $bindings[] = $escapedPrefix.'%';
                }

                $sql .= ' ORDER BY total_bytes DESC, row_estimate DESC LIMIT '.(int) $limit;

                foreach ($connection->select($sql, $bindings) as $row) {
                    $bytes = max(0, (int) ($row->total_bytes ?? 0));
                    $tables[] = [
                        'name' => (string) $row->name,
                        'rows' => max(0, (int) ($row->row_estimate ?? 0)),
                        'data_bytes' => max(0, (int) ($row->data_bytes ?? 0)),
                        'index_bytes' => max(0, (int) ($row->index_bytes ?? 0)),
                        'total_bytes' => $bytes,
                        'formatted' => $this->formatBytes((float) $bytes),
                    ];
                }
            } elseif ($driver === 'sqlite') {
                $rows = $connection->select("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
                foreach ($rows as $row) {
                    $name = (string) $row->name;
                    if ($prefixFilter !== null && $prefixFilter !== '' && ! str_starts_with($name, $prefixFilter)) {
                        continue;
                    }
                    $count = Schema::hasTable($name) ? (int) $connection->table($name)->count() : 0;
                    $tables[] = [
                        'name' => $name,
                        'rows' => $count,
                        'data_bytes' => 0,
                        'index_bytes' => 0,
                        'total_bytes' => 0,
                        'formatted' => '—',
                    ];
                }

                usort($tables, static fn (array $a, array $b): int => $b['rows'] <=> $a['rows']);
                $tables = array_slice($tables, 0, $limit);
            }

            $quotaPercent = ($dbQuotaBytes !== null && $dbQuotaBytes > 0)
                ? round(($totalBytes / $dbQuotaBytes) * 100, 1)
                : null;

            return [
                'available' => true,
                'driver' => $driver,
                'database_name' => $databaseName,
                'total_bytes' => $totalBytes,
                'total_formatted' => $this->formatBytes((float) $totalBytes),
                'quota_limit_bytes' => $dbQuotaBytes,
                'quota_limit_formatted' => $dbQuotaBytes !== null ? $this->formatBytes((float) $dbQuotaBytes) : null,
                'quota_percent' => $quotaPercent,
                'quota_exceeded' => $dbQuotaBytes !== null && $dbQuotaBytes > 0 && $totalBytes >= $dbQuotaBytes,
                'tables' => $tables,
            ];
        } catch (\Throwable $exception) {
            return [
                'available' => false,
                'driver' => 'unknown',
                'database_name' => '',
                'total_bytes' => 0,
                'total_formatted' => '0 B',
                'quota_limit_bytes' => $dbQuotaBytes,
                'quota_limit_formatted' => $dbQuotaBytes !== null ? $this->formatBytes((float) $dbQuotaBytes) : null,
                'quota_percent' => null,
                'quota_exceeded' => false,
                'tables' => [],
                'message' => 'Unable to inspect database table footprint.',
            ];
        }
    }

    /** @return array{exists:bool, bytes:int, formatted:string, files:int, pack_bytes:int, pack_formatted:string} */
    public function gitStats(): array
    {
        $gitPath = base_path('.git');
        if (! is_dir($gitPath)) {
            return [
                'exists' => false,
                'bytes' => 0,
                'formatted' => '0 B',
                'files' => 0,
                'pack_bytes' => 0,
                'pack_formatted' => '0 B',
            ];
        }

        [$bytes, $files] = $this->scanDirectory($gitPath);
        $packPath = $gitPath.DIRECTORY_SEPARATOR.'objects'.DIRECTORY_SEPARATOR.'pack';
        [$packBytes] = is_dir($packPath) ? $this->scanDirectory($packPath) : [0, 0, 0];

        return [
            'exists' => true,
            'bytes' => $bytes,
            'formatted' => $this->formatBytes((float) $bytes),
            'files' => $files,
            'pack_bytes' => $packBytes,
            'pack_formatted' => $this->formatBytes((float) $packBytes),
        ];
    }

    /** @return array{file_count:int, total_bytes:int, total_formatted:string, channel:string, files:list<array{name:string, bytes:int, formatted:string, modified_at:string}>} */
    public function logStats(): array
    {
        $dir = storage_path('logs');
        $files = [];
        $totalBytes = 0;

        if (is_dir($dir)) {
            foreach (new \FilesystemIterator($dir, \FilesystemIterator::SKIP_DOTS) as $item) {
                if (! $item->isFile() || strtolower($item->getExtension()) !== 'log') {
                    continue;
                }
                $bytes = max(0, (int) $item->getSize());
                $totalBytes += $bytes;
                $files[] = [
                    'name' => $item->getFilename(),
                    'bytes' => $bytes,
                    'formatted' => $this->formatBytes((float) $bytes),
                    'modified_at' => date('Y-m-d H:i:s', (int) $item->getMTime()),
                ];
            }
        }

        usort($files, static fn (array $a, array $b): int => $b['bytes'] <=> $a['bytes']);

        return [
            'file_count' => count($files),
            'total_bytes' => $totalBytes,
            'total_formatted' => $this->formatBytes((float) $totalBytes),
            'channel' => (string) config('logging.default', 'stack'),
            'files' => array_slice($files, 0, 10),
        ];
    }

    /** Truncate active `.log` files in `storage/logs` safely without altering permissions. */
    public function truncateLogs(): array
    {
        $dir = storage_path('logs');
        $truncated = 0;
        $freedBytes = 0;

        if (is_dir($dir)) {
            foreach (new \FilesystemIterator($dir, \FilesystemIterator::SKIP_DOTS) as $item) {
                if (! $item->isFile() || strtolower($item->getExtension()) !== 'log') {
                    continue;
                }

                $path = $item->getPathname();
                $size = max(0, (int) $item->getSize());
                $handle = @fopen($path, 'wb');
                if ($handle !== false) {
                    @fclose($handle);
                    $truncated++;
                    $freedBytes += $size;
                }
            }
        }

        return [
            'files' => $truncated,
            'freed_bytes' => $freedBytes,
            'freed_formatted' => $this->formatBytes((float) $freedBytes),
        ];
    }

    /** Inspect leftover debug artifacts inside docroot such as `.responsive-check/`. */
    public function strayArtifacts(): array
    {
        $responsiveDir = base_path('.responsive-check');
        $exists = is_dir($responsiveDir);
        [$bytes, $files] = $exists ? $this->scanDirectory($responsiveDir) : [0, 0, 0];

        return [
            'responsive_check' => [
                'exists' => $exists,
                'path' => '.responsive-check',
                'bytes' => $bytes,
                'formatted' => $this->formatBytes((float) $bytes),
                'files' => $files,
            ],
        ];
    }

    /** Safely remove the docroot `.responsive-check/` debug folder if present. */
    public function cleanResponsiveCheck(): array
    {
        $dir = base_path('.responsive-check');
        if (! is_dir($dir)) {
            return ['removed' => false, 'files' => 0, 'freed_bytes' => 0, 'freed_formatted' => '0 B'];
        }

        [$bytes, $files] = $this->scanDirectory($dir);
        $removed = File::deleteDirectory($dir);

        return [
            'removed' => $removed,
            'files' => $removed ? $files : 0,
            'freed_bytes' => $removed ? $bytes : 0,
            'freed_formatted' => $removed ? $this->formatBytes((float) $bytes) : '0 B',
        ];
    }

    /**
     * Directory disk statistics returning `[bytes, files, directories]`.
     *
     * @param  list<string>  $excludeDirectories
     * @return array{0:int,1:int,2:int}
     */
    public function scanDirectory(string $path, array $excludeDirectories = []): array
    {
        $bytes = 0;
        $files = 0;
        $directories = 0;
        $excluded = array_flip($excludeDirectories);

        try {
            $iterator = new \FilesystemIterator($path, \FilesystemIterator::SKIP_DOTS);
            foreach ($iterator as $item) {
                if ($item->isLink()) {
                    continue;
                }
                if ($item->isDir()) {
                    if (isset($excluded[$item->getFilename()])) {
                        continue;
                    }
                    $directories++;
                    [$childBytes, $childFiles, $childDirectories] = $this->scanDirectory($item->getPathname(), $excludeDirectories);
                    $bytes += $childBytes;
                    $files += $childFiles;
                    $directories += $childDirectories;
                } elseif ($item->isFile()) {
                    $files++;
                    $bytes += max(0, (int) $item->getSize());
                }
            }
        } catch (\Throwable) {
            // Skip unreadable entries gracefully during host quota scans.
        }

        return [$bytes, $files, $directories];
    }

    public function formatBytes(float $bytes): string
    {
        $units = ['B', 'KB', 'MB', 'GB', 'TB'];
        $index = 0;
        while ($bytes >= 1024 && $index < count($units) - 1) {
            $bytes /= 1024;
            $index++;
        }

        return number_format($bytes, $index === 0 ? 0 : 1).' '.$units[$index];
    }
}
