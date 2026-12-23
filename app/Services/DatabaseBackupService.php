<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use PharData;
use RuntimeException;

/**
 * Creates and restores private, administrator-triggered store backups.
 *
 * Backup archives never live below public/ and media restores are limited to
 * the application's known public media roots.
 */
class DatabaseBackupService
{
    private const MEDIA_DIRECTORIES = [
        'uploads',
        'asset/front-end/img',
    ];

    /** Determine whether automatic daily 02:00 backups are enabled via UI setting or env config. */
    public function scheduledBackupEnabled(): bool
    {
        try {
            $rawSetting = function_exists('setting') ? setting('system_auto_backup_enabled', null) : null;
        } catch (\Throwable) {
            $rawSetting = null;
        }

        if ($rawSetting !== null && trim((string) $rawSetting) !== '') {
            return (string) $rawSetting === '1';
        }

        return (bool) config('system-health.backup_schedule_enabled', true);
    }

    public function queue(string $type, ?string $createdBy = 'scheduler'): int
    {
        $filename = match ($type) {
            'database', 'full' => 'ecommerce-'.now()->format('Y-m-d-His').'.sql.gz',
            'media' => 'ecommerce-'.now()->format('Y-m-d-His').'.media.tar.gz',
            default => throw new RuntimeException('Unsupported backup type.'),
        };

        return $this->startRecord($filename, $createdBy, 'queued');
    }

    public function runQueued(int $id, string $type): int
    {
        $record = DB::table('system_backups')->find($id);
        if (! $record) {
            throw new RuntimeException('The queued backup is no longer available.');
        }
        if ($record->status === 'completed') {
            return $id;
        }
        if ($record->status !== 'queued') {
            throw new RuntimeException('The queued backup is already being processed.');
        }

        DB::table('system_backups')->where('id', $id)->update([
            'status' => 'creating',
            'error' => null,
            'updated_at' => now(),
        ]);

        return match ($type) {
            'database' => $this->create($record->created_by, $id),
            'media' => $this->createMedia($record->created_by, $id),
            'full' => $this->createFull($record->created_by, $id),
            default => throw new RuntimeException('Unsupported backup type.'),
        };
    }

    public function failQueued(int $id, string $message): void
    {
        if (DB::table('system_backups')->where('id', $id)->exists()) {
            $this->failRecord($id, $message);
        }
    }

    public function create(?string $createdBy = 'scheduler', ?int $existingId = null, bool $complete = true): int
    {
        $record = $existingId ? DB::table('system_backups')->find($existingId) : null;
        $filename = $record?->filename ?: 'ecommerce-'.now()->format('Y-m-d-His').'.sql.gz';
        $id = $existingId ?: $this->startRecord($filename, $createdBy);
        $absolute = $this->backupPath($filename);
        $handle = null;

        try {
            $this->ensureBackupDirectory();
            // Level 6 keeps the archive compact while avoiding the CPU cost of
            // maximum compression, which is especially important on shared
            // hosting where this operation can otherwise hit the HTTP timeout.
            $handle = gzopen($absolute, 'wb'.(int) config('system-health.backup_compression_level', 6));
            if ($handle === false) {
                throw new RuntimeException('Unable to create the compressed backup file.');
            }

            $this->write($handle, "-- Ecommerce database backup\n-- Created: ".now()->toIso8601String()."\n");
            $this->write($handle, $this->foreignKeyChecks(false));

            foreach ($this->tables() as $table) {
                $definition = $this->tableDefinition($table);
                if ($definition !== null) {
                    $this->write($handle, 'DROP TABLE IF EXISTS '.$this->quoteIdentifier($table).";\n");
                    $this->write($handle, rtrim($definition, ';').";\n");
                }

                DB::table($table)->orderByRaw('1')->chunk(250, function ($rows) use ($handle, $table): void {
                    foreach ($rows as $row) {
                        $values = array_map(
                            fn ($value) => $this->quoteValue($value),
                            array_values((array) $row),
                        );

                        $columns = array_map(
                            fn ($column) => $this->quoteIdentifier((string) $column),
                            array_keys((array) $row),
                        );

                        $this->write(
                            $handle,
                            'INSERT INTO '.$this->quoteIdentifier($table).' ('.implode(',', $columns).') VALUES ('.implode(',', $values).');'."\n",
                        );
                    }
                });

                $this->write($handle, "\n");
            }

            $this->write($handle, $this->foreignKeyChecks(true));
            gzclose($handle);
            $handle = null;

            $size = filesize($absolute);
            if ($size === false) {
                throw new RuntimeException('The backup file was created but its size could not be read.');
            }

            if ($complete) {
                $this->completeRecord($id, (int) $size);
                $this->prune();
            }

            return $id;
        } catch (\Throwable $exception) {
            if (is_resource($handle)) {
                gzclose($handle);
            }
            @unlink($absolute);
            $this->failRecord($id, $exception->getMessage());
            throw $exception;
        }
    }

    public function createMedia(?string $createdBy = 'scheduler', ?int $existingId = null): int
    {
        $record = $existingId ? DB::table('system_backups')->find($existingId) : null;
        $filename = $record?->filename ?: 'ecommerce-'.now()->format('Y-m-d-His').'.media.tar.gz';
        $id = $existingId ?: $this->startRecord($filename, $createdBy);
        $tarPath = $this->backupPath(substr($filename, 0, -3));
        $archivePath = $tarPath.'.gz';
        $staging = (object) ['path' => $tarPath, 'clean' => true];
        register_shutdown_function(static function () use ($staging): void {
            if ($staging->clean && is_file($staging->path)) {
                @unlink($staging->path);
            }
        });

        try {
            $this->ensureBackupDirectory();
            $archive = new PharData($tarPath);
            $this->addMediaFiles($archive);
            $archive->compress(\Phar::GZ);
            unset($archive);
            @unlink($tarPath);
            $staging->clean = false;

            $size = filesize($archivePath);
            if ($size === false) {
                throw new RuntimeException('The media backup was created but its size could not be read.');
            }

            $this->completeRecord($id, (int) $size);
            $this->prune();

            return $id;
        } catch (\Throwable $exception) {
            @unlink($tarPath);
            @unlink($archivePath);
            $this->failRecord($id, $exception->getMessage());
            throw $exception;
        }
    }

    public function createFull(?string $createdBy = 'scheduler', ?int $existingId = null): int
    {
        $databaseId = $this->create($createdBy, $existingId, false);
        $database = DB::table('system_backups')->find($databaseId);

        if (! $database) {
            throw new RuntimeException('The database backup record could not be found.');
        }

        $filename = preg_replace('/\.sql\.gz$/', '.full.tar.gz', $database->filename);
        $filename = is_string($filename) ? $filename : $database->filename.'.full.tar.gz';
        $tarPath = $this->backupPath(substr($filename, 0, -3));
        $archivePath = $tarPath.'.gz';
        $databasePath = $this->backupPath($database->filename);
        $staging = (object) ['path' => $tarPath, 'clean' => true];
        register_shutdown_function(static function () use ($staging): void {
            if ($staging->clean && is_file($staging->path)) {
                @unlink($staging->path);
            }
        });

        try {
            $archive = new PharData($tarPath);
            $archive->addFile($databasePath, 'database.sql.gz');
            $this->addMediaFiles($archive);
            $archive->compress(\Phar::GZ);
            unset($archive);

            @unlink($tarPath);
            $staging->clean = false;
            @unlink($databasePath);

            $size = filesize($archivePath);
            if ($size === false) {
                throw new RuntimeException('The full backup was created but its size could not be read.');
            }

            DB::table('system_backups')->where('id', $databaseId)->update([
                'filename' => $filename,
                'size_bytes' => $size,
                'status' => 'completed',
                'updated_at' => now(),
            ]);
            $this->prune();

            return $databaseId;
        } catch (\Throwable $exception) {
            @unlink($tarPath);
            @unlink($archivePath);
            $this->failRecord($databaseId, $exception->getMessage());
            throw $exception;
        }
    }

    public function restore(string $path): void
    {
        $handle = @gzopen($path, 'rb');
        if ($handle === false) {
            throw new RuntimeException('Unable to read the compressed database backup.');
        }

        $statement = '';
        $single = false;
        $double = false;
        $backtick = false;
        $escaped = false;

        $execute = function (string $sql): void {
            $sql = trim($sql);
            if ($sql === '' || preg_match('/^(--|#)/', $sql)) {
                return;
            }

            if (preg_match('/^(SET\s+FOREIGN_KEY_CHECKS|PRAGMA\s+foreign_keys)/i', $sql)) {
                return;
            }

            DB::unprepared(rtrim($sql, ';').';');
        };

        try {
            DB::unprepared($this->foreignKeyChecks(false));

            while (! gzeof($handle)) {
                $chunk = gzread($handle, 8192);
                if ($chunk === false) {
                    throw new RuntimeException('Unable to read the database backup stream.');
                }

                for ($index = 0, $length = strlen($chunk); $index < $length; $index++) {
                    $char = $chunk[$index];
                    $statement .= $char;

                    if ($escaped) {
                        $escaped = false;

                        continue;
                    }
                    if (($single || $double) && $char === '\\') {
                        $escaped = true;

                        continue;
                    }
                    if (! $double && ! $backtick && $char === "'") {
                        $single = ! $single;

                        continue;
                    }
                    if (! $single && ! $backtick && $char === '"') {
                        $double = ! $double;

                        continue;
                    }
                    if (! $single && ! $double && $char === '`') {
                        $backtick = ! $backtick;

                        continue;
                    }
                    if ($char === ';' && ! $single && ! $double && ! $backtick) {
                        $execute($statement);
                        $statement = '';
                    }
                }
            }

            $execute($statement);
            DB::unprepared($this->foreignKeyChecks(true));
        } catch (\Throwable $exception) {
            try {
                DB::unprepared($this->foreignKeyChecks(true));
            } catch (\Throwable) {
                // Preserve the original restore failure.
            }
            throw $exception;
        } finally {
            gzclose($handle);
        }
    }

    public function restoreMedia(string $path): void
    {
        $this->restoreArchive($path, false);
    }

    public function restoreFull(string $path): void
    {
        $this->restoreArchive($path, true);
    }

    /** @param PharData $archive */
    private function addMediaFiles($archive, bool $includeOptimized = false): void
    {
        foreach (self::MEDIA_DIRECTORIES as $directory) {
            $root = public_path($directory);
            if (! is_dir($root)) {
                continue;
            }

            $files = new \RecursiveIteratorIterator(
                new \RecursiveDirectoryIterator($root, \FilesystemIterator::SKIP_DOTS),
            );

            foreach ($files as $file) {
                if (! $file->isFile() || $file->isLink()) {
                    continue;
                }

                $relative = str_replace('\\', '/', substr($file->getPathname(), strlen(public_path()) + 1));
                // Optimized WebP variants are a rebuildable cache (restorable via storefront:prewarm-images).
                // Excluding them prevents backups from multiplying multi-GB cache archives across retention days.
                if (! $includeOptimized && ($relative === 'uploads/optimized' || str_starts_with($relative, 'uploads/optimized/'))) {
                    continue;
                }

                $archive->addFile($file->getPathname(), 'media/'.$relative);
            }
        }
    }

    private function restoreArchive(string $path, bool $full): void
    {
        $temporaryRoot = storage_path('app/private/restore-'.Str::random(24));
        $tarPath = preg_replace('/\.gz$/i', '', $path);
        if (! is_string($tarPath)) {
            throw new RuntimeException('Invalid archive path.');
        }

        try {
            $archive = new PharData($path);
            if (! is_file($tarPath)) {
                $archive->decompress();
            }
            $archive = new PharData($tarPath);
            $this->validateArchiveEntries($archive, $full);
            $archive->extractTo($temporaryRoot, null, true);

            if ($full) {
                $databasePath = $temporaryRoot.'/database.sql.gz';
                if (! is_file($databasePath)) {
                    throw new RuntimeException('The full backup does not contain a database backup.');
                }
                $this->restore($databasePath);
            }

            $this->restoreMediaDirectory($temporaryRoot.'/media');
        } finally {
            @unlink($tarPath);
            if (is_dir($temporaryRoot)) {
                File::deleteDirectory($temporaryRoot);
            }
        }
    }

    private function restoreMediaDirectory(string $mediaRoot): void
    {
        if (! is_dir($mediaRoot)) {
            return;
        }

        $files = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($mediaRoot, \FilesystemIterator::SKIP_DOTS),
        );

        foreach ($files as $file) {
            if (! $file->isFile()) {
                continue;
            }

            $relative = str_replace('\\', '/', substr($file->getPathname(), strlen($mediaRoot) + 1));
            $destination = $this->safeMediaDestination($relative);
            if (! is_dir(dirname($destination)) && ! mkdir(dirname($destination), 0755, true) && ! is_dir(dirname($destination))) {
                throw new RuntimeException('Unable to create the media restore directory.');
            }
            if (! copy($file->getPathname(), $destination)) {
                throw new RuntimeException('Unable to restore media file: '.$relative);
            }
        }
    }

    private function validateArchiveEntries(PharData $archive, bool $full): void
    {
        $iterator = new \RecursiveIteratorIterator($archive, \RecursiveIteratorIterator::SELF_FIRST);

        foreach ($iterator as $entry => $file) {
            $entry = $this->archiveRelativePath((string) $entry);
            if ($entry === '' || $entry === '.' || $entry === 'media') {
                continue;
            }

            if (str_contains($entry, '..') || str_starts_with($entry, '/') || preg_match('#^[A-Za-z]:/#', $entry)) {
                throw new RuntimeException('The backup contains an unsafe archive path.');
            }

            if ($full && $entry !== 'database.sql.gz' && ! str_starts_with($entry, 'media/')) {
                throw new RuntimeException('The full backup contains an unsupported file.');
            }
            if (! $full && ! str_starts_with($entry, 'media/')) {
                throw new RuntimeException('The media backup contains an unsupported file.');
            }
        }
    }

    private function safeMediaDestination(string $relative): string
    {
        $relative = ltrim(str_replace('\\', '/', $relative), '/');
        foreach (self::MEDIA_DIRECTORIES as $directory) {
            if ($relative === $directory || str_starts_with($relative, $directory.'/')) {
                $destination = public_path($relative);
                $publicRoot = realpath(public_path()) ?: public_path();
                $parent = dirname($destination);
                $parentRoot = realpath($parent);
                if ($parentRoot !== false && ! str_starts_with($parentRoot, rtrim($publicRoot, DIRECTORY_SEPARATOR).DIRECTORY_SEPARATOR) && $parentRoot !== $publicRoot) {
                    throw new RuntimeException('The backup contains an unsafe media path.');
                }

                return $destination;
            }
        }

        throw new RuntimeException('The backup contains media outside the allowed upload directories.');
    }

    private function archiveRelativePath(string $entry): string
    {
        $entry = str_replace('\\', '/', trim($entry));
        if (str_starts_with($entry, 'phar://')) {
            $mediaPosition = strpos($entry, '/media');
            $databasePosition = strpos($entry, '/database.sql.gz');
            if ($mediaPosition !== false && ($databasePosition === false || $mediaPosition < $databasePosition)) {
                $entry = substr($entry, $mediaPosition + 1);
            } elseif ($databasePosition !== false) {
                $entry = substr($entry, $databasePosition + 1);
            }
        }

        return ltrim($entry, '/');
    }

    private function tables(): array
    {
        $driver = DB::connection()->getDriverName();

        $excluded = $this->excludedTables();

        if ($driver === 'sqlite') {
            return collect(DB::select("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != 'system_backups' ORDER BY name"))
                ->map(fn ($row) => (string) $row->name)
                ->reject(fn (string $table) => in_array(strtolower($table), $excluded, true))
                ->all();
        }

        return collect(DB::select('SHOW TABLES'))
            ->map(fn ($row) => (string) array_values((array) $row)[0])
            ->reject(fn (string $table) => strtolower($table) === 'system_backups' || in_array(strtolower($table), $excluded, true))
            ->all();
    }

    /**
     * Runtime tables are deliberately omitted: Laravel recreates these through
     * migrations and the application can safely rebuild their contents.
     */
    private function excludedTables(): array
    {
        return array_values(array_unique(array_filter(array_map(
            static fn (mixed $table): string => strtolower(trim((string) $table)),
            (array) config('system-health.backup_excluded_tables', []),
        ))));
    }

    private function tableDefinition(string $table): ?string
    {
        if (DB::connection()->getDriverName() === 'sqlite') {
            $definition = DB::selectOne("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [$table]);

            return $definition?->sql;
        }

        $definition = DB::selectOne('SHOW CREATE TABLE '.$this->quoteIdentifier($table));

        return $definition ? (string) array_values((array) $definition)[1] : null;
    }

    private function quoteIdentifier(string $identifier): string
    {
        return '`'.str_replace('`', '``', $identifier).'`';
    }

    private function quoteValue(mixed $value): string
    {
        if ($value === null) {
            return 'NULL';
        }

        return DB::connection()->getPdo()->quote((string) $value);
    }

    private function foreignKeyChecks(bool $enable): string
    {
        return DB::connection()->getDriverName() === 'sqlite'
            ? 'PRAGMA foreign_keys = '.($enable ? 'ON' : 'OFF').';'
            : 'SET FOREIGN_KEY_CHECKS = '.($enable ? '1' : '0').';';
    }

    private function write($handle, string $contents): void
    {
        if (gzwrite($handle, $contents) === false) {
            throw new RuntimeException('Unable to write the database backup.');
        }
    }

    private function startRecord(string $filename, ?string $createdBy, string $status = 'creating'): int
    {
        return (int) DB::table('system_backups')->insertGetId([
            'filename' => $filename,
            'disk' => config('system-health.backup_disk', 'local'),
            'status' => $status,
            'created_by' => $createdBy,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }

    private function completeRecord(int $id, int $size): void
    {
        DB::table('system_backups')->where('id', $id)->update([
            'status' => 'completed',
            'size_bytes' => $size,
            'updated_at' => now(),
        ]);
    }

    private function failRecord(int $id, string $message): void
    {
        DB::table('system_backups')->where('id', $id)->update([
            'status' => 'failed',
            'error' => mb_substr($message, 0, 2000),
            'updated_at' => now(),
        ]);
    }

    private function ensureBackupDirectory(): void
    {
        $directory = dirname($this->backupPath('placeholder'));
        if (! is_dir($directory) && ! mkdir($directory, 0755, true) && ! is_dir($directory)) {
            throw new RuntimeException('Unable to create the private backup directory.');
        }

        $minimumFree = max(0, (int) config('system-health.minimum_free_bytes', 0));
        if ($minimumFree > 0) {
            $free = @disk_free_space($directory);
            if (is_numeric($free) && (float) $free < (float) $minimumFree) {
                throw new RuntimeException('Insufficient free disk space to safely create a backup.');
            }
        }
    }

    private function backupPath(string $filename): string
    {
        $disk = Storage::disk(config('system-health.backup_disk', 'local'));
        if (! method_exists($disk, 'path')) {
            throw new RuntimeException('The configured backup disk must be a local filesystem disk.');
        }

        return $disk->path('backups/'.$filename);
    }

    /**
     * Scan `storage/app/private/backups` for archive or interrupted staging `.tar`
     * files that have no corresponding active or completed `system_backups` row.
     *
     * @return list<array{filename:string, size_bytes:int, is_incomplete_tar:bool, modified_at:string, age_hours:int}>
     */
    public function unregisteredFiles(): array
    {
        $directory = dirname($this->backupPath('placeholder'));
        if (! is_dir($directory)) {
            return [];
        }

        $tracked = DB::table('system_backups')
            ->whereIn('status', ['queued', 'creating', 'completed'])
            ->pluck('filename')
            ->flip()
            ->all();

        $files = [];
        foreach (new \FilesystemIterator($directory, \FilesystemIterator::SKIP_DOTS) as $item) {
            if (! $item->isFile() || $item->isLink()) {
                continue;
            }
            $name = $item->getFilename();
            if (in_array($name, ['.gitignore', '.htaccess', '.gitkeep'], true) || isset($tracked[$name])) {
                continue;
            }
            if (preg_match('/^[A-Za-z0-9._-]+\.(tar|tar\.gz|sql\.gz|zip)$/i', $name) !== 1) {
                continue;
            }

            $mtime = (int) $item->getMTime();
            $files[] = [
                'filename' => $name,
                'size_bytes' => max(0, (int) $item->getSize()),
                'is_incomplete_tar' => str_ends_with(strtolower($name), '.tar'),
                'modified_at' => date('Y-m-d H:i:s', $mtime),
                'age_hours' => max(0, (int) floor((time() - $mtime) / 3600)),
            ];
        }

        usort($files, static fn (array $a, array $b): int => $b['size_bytes'] <=> $a['size_bytes']);

        return $files;
    }

    public function deleteUnregisteredFile(string $filename): int
    {
        if (basename($filename) !== $filename || preg_match('/^[A-Za-z0-9._-]+\.(tar|tar\.gz|sql\.gz|zip)$/i', $filename) !== 1) {
            throw new RuntimeException('Invalid backup filename.');
        }

        $isTrackedActive = DB::table('system_backups')
            ->where('filename', $filename)
            ->whereIn('status', ['queued', 'creating', 'completed'])
            ->exists();

        if ($isTrackedActive) {
            throw new RuntimeException('Cannot remove an active tracked backup via unregistered cleanup.');
        }

        $directory = realpath(dirname($this->backupPath('placeholder')));
        if ($directory === false) {
            return 0;
        }

        $path = $directory.DIRECTORY_SEPARATOR.$filename;
        if (! is_file($path) || is_link($path)) {
            return 0;
        }

        $size = max(0, (int) (@filesize($path) ?: 0));
        if (@unlink($path)) {
            \Illuminate\Support\Facades\Cache::forget('system-health.project-storage');

            return $size;
        }

        return 0;
    }

    /** @return array{deleted:int, freed_bytes:int} */
    public function purgeUnregisteredFiles(): array
    {
        $deleted = 0;
        $freedBytes = 0;

        foreach ($this->unregisteredFiles() as $file) {
            // Skip fresh staging .tar files under 2 hours old in case a background worker is running.
            if ($file['is_incomplete_tar'] && $file['age_hours'] < 2) {
                continue;
            }
            $freed = $this->deleteUnregisteredFile($file['filename']);
            if ($freed > 0) {
                $deleted++;
                $freedBytes += $freed;
            }
        }

        return ['deleted' => $deleted, 'freed_bytes' => $freedBytes];
    }

    private function prune(): void
    {
        $days = max(1, (int) config('system-health.retention_days', 14));
        $old = DB::table('system_backups')->where('created_at', '<', now()->subDays($days))->get();

        foreach ($old as $backup) {
            Storage::disk($backup->disk)->delete('backups/'.$backup->filename);
            DB::table('system_backups')->where('id', $backup->id)->delete();
        }

        // Remove interrupted `.tar` staging files >24h old and expired unregistered files.
        $cutoffSeconds = $days * 86400;
        foreach ($this->unregisteredFiles() as $file) {
            $ageSeconds = $file['age_hours'] * 3600;
            if (($file['is_incomplete_tar'] && $file['age_hours'] >= 24) || $ageSeconds >= $cutoffSeconds) {
                try {
                    $this->deleteUnregisteredFile($file['filename']);
                } catch (\Throwable) {
                    // Skip files locked by host process.
                }
            }
        }
    }
}
