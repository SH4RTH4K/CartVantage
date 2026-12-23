<?php

namespace App\Console\Commands;

use App\Services\BrandConsistencyService;
use Illuminate\Console\Command;

class SyncBrandCommand extends Command
{
    protected $signature = 'brand:sync
        {--target= : Target brand name (defaults to APP_NAME)}
        {--keep-site-name : Keep current site_name and only rewrite mismatched dependent fields}';

    protected $description = 'Audit and synchronize inconsistent legacy brand names (SHARTHAK / TAQI LIFE / Shopzy) in Settings.';

    public function handle(BrandConsistencyService $brands): int
    {
        $keepSiteName = (bool) $this->option('keep-site-name');
        $target = trim((string) $this->option('target'));

        if ($target === '') {
            $target = $keepSiteName ? site_name() : $brands->appName();
        }

        $result = $brands->sync($target, updateSiteName: ! $keepSiteName);
        if ($result['updated'] === []) {
            $this->info("Brand settings are already aligned with \"{$result['target']}\".");

            return self::SUCCESS;
        }

        $this->info("Synchronized " . count($result['updated']) . " setting(s) to \"{$result['target']}\": " . implode(', ', $result['updated']));

        return self::SUCCESS;
    }
}
