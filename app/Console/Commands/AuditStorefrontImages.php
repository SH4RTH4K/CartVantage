<?php

namespace App\Console\Commands;

use App\Models\Product;
use App\Models\ProductImage;
use App\Services\Dropshipping\SupplierImageMirrorService;
use App\Services\ProductImageHealthService;
use Illuminate\Console\Command;

class AuditStorefrontImages extends Command
{
    protected $signature = 'storefront:audit-images
        {--verify-remote : Fetch/validate uncached external supplier URLs against origin HTTP response & image decoder}
        {--repair : Attempt to mirror and prewarm uncached external URLs before flagging broken rows}
        {--product= : Limit audit to a specific product ID}
        {--only-published : Audit only published products}
        {--chunk=100 : Batch size when auditing large catalogs}
        {--json : Output summary counts as JSON}';

    protected $description = 'Audit local and external product images, record broken/missing/unsupported health_status, and list affected products';

    public function handle(ProductImageHealthService $health, SupplierImageMirrorService $mirror): int
    {
        $verifyRemote = (bool) $this->option('verify-remote');
        $attemptRepair = (bool) $this->option('repair');
        $onlyPublished = (bool) $this->option('only-published');
        $productId = $this->option('product') !== null ? (int) $this->option('product') : null;
        $chunkSize = max(10, min(500, (int) ($this->option('chunk') ?: 100)));

        $counts = [
            'checked' => 0,
            'ok' => 0,
            'missing_file' => 0,
            'remote_error' => 0,
            'unsupported' => 0,
            'empty' => 0,
            'pending' => 0,
            'products_without_images' => Product::query()
                ->when($onlyPublished, fn ($q) => $q->published())
                ->when($productId, fn ($q) => $q->where('id', $productId))
                ->doesntHave('images')
                ->count(),
        ];

        ProductImage::query()
            ->when($productId, fn ($q) => $q->where('product_id', $productId))
            ->when($onlyPublished, fn ($q) => $q->whereHas('product', fn ($p) => $p->published()))
            ->orderBy('id')
            ->chunkById($chunkSize, function ($batch) use ($health, $mirror, $verifyRemote, $attemptRepair, &$counts): void {
                foreach ($batch as $image) {
                    $status = $health->evaluateAndRepair($image, $verifyRemote, $attemptRepair, $mirror);
                    $counts['checked']++;
                    $counts[$status] = ($counts[$status] ?? 0) + 1;
                }
            });

        if ($this->option('json')) {
            $this->line(json_encode($counts, JSON_THROW_ON_ERROR));

            return self::SUCCESS;
        }

        $brokenTotal = $counts['missing_file'] + $counts['remote_error'] + $counts['unsupported'] + $counts['empty'];
        $this->info("Audited {$counts['checked']} product image row(s): {$counts['ok']} ok, {$brokenTotal} broken, {$counts['pending']} pending external, {$counts['products_without_images']} product(s) without images.");

        return self::SUCCESS;
    }
}
