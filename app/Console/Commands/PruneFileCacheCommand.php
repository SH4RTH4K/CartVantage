<?php

namespace App\Console\Commands;

use App\Services\FileCacheService;
use Illuminate\Console\Command;

/**
 * Prunes expired (or all with --all) Laravel file cache entries so page cache
 * never consumes unbounded disk space on shared hosting.
 */
class PruneFileCacheCommand extends Command
{
    protected $signature = 'storefront:prune-file-cache {--all : Clear every file cache entry instead of only expired entries}';

    protected $description = 'Prune expired filesystem cache entries from storage/framework/cache/data';

    public function handle(FileCacheService $fileCache): int
    {
        $result = $this->option('all') ? $fileCache->clear() : $fileCache->pruneExpired();
        $mode = $this->option('all') ? 'Cleared' : 'Pruned expired';

        $this->info("{$mode} {$result['deleted']} file-cache entry(s) and freed {$result['freed_formatted']}.");

        return self::SUCCESS;
    }
}
