<?php

namespace Tests\Feature;

use App\Models\Product;
use App\Models\Category;
use App\Services\Dropshipping\Security\SupplierImageUrlValidator;
use App\Services\StorefrontImageService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class StorefrontImageTest extends TestCase
{
    use RefreshDatabase;

    public function test_published_image_is_resized_cached_and_keeps_aspect_ratio(): void
    {
        $name = 'uploads/seo-test-'.bin2hex(random_bytes(6)).'.png';
        if (! is_dir(public_path('uploads'))) mkdir(public_path('uploads'), 0775, true);
        $bitmap = imagecreatetruecolor(1200, 800);
        imagepng($bitmap, public_path($name)); imagedestroy($bitmap);
        $category = Category::create(['name' => 'Test', 'slug' => 'test', 'is_active' => true]);
        $product = Product::create(['category_id' => $category->id, 'name' => 'Image test', 'regular_price' => 10, 'stock_quantity' => 1, 'is_published' => true]);
        $image = $product->images()->create(['path' => $name]);
        $optimized = null;
        try {
            $first = $this->get('/media/product/'.$image->id.'/640')->assertRedirect();
            $optimized = public_path(ltrim(parse_url($first->headers->get('Location'), PHP_URL_PATH), '/'));
            $this->assertStringContainsString('/uploads/optimized/', str_replace('\\', '/', $optimized));
            $dimensions = getimagesize($optimized);
            $this->assertSame([640, 427, IMAGETYPE_WEBP], array_slice($dimensions, 0, 3));
            $this->get('/media/product/'.$image->id.'/640')->assertRedirect($first->headers->get('Location'));
            $this->get('/media/product/'.$image->id.'/99999')->assertNotFound();
            $product->update(['is_published' => false]);
            $this->get('/media/product/'.$image->id.'/640')->assertNotFound();
        } finally {
            unlink(public_path($name));
            if ($optimized && is_file($optimized) && str_contains(str_replace('\\', '/', $optimized), '/uploads/optimized/')) unlink($optimized);
        }
    }

    public function test_private_supplier_address_is_never_fetched_by_the_server(): void
    {
        Http::fake();
        $this->app->instance(SupplierImageUrlValidator::class, new SupplierImageUrlValidator(fn ($host) => ['127.0.0.1']));
        $category = Category::create(['name' => 'Test', 'slug' => 'test', 'is_active' => true]);
        $product = Product::create(['category_id' => $category->id, 'name' => 'Private URL test', 'regular_price' => 10, 'stock_quantity' => 1, 'is_published' => true]);
        $image = $product->images()->create(['path' => 'https://supplier.example.com/private.png']);
        $this->get('/media/product/'.$image->id.'/320')->assertRedirect('https://supplier.example.com/private.png');
        Http::assertNothingSent();
    }

    public function test_generated_variants_for_a_replaced_source_can_be_removed(): void
    {
        $name = 'uploads/categories/cleanup-test-'.bin2hex(random_bytes(6)).'.png';
        if (! is_dir(public_path('uploads/categories'))) mkdir(public_path('uploads/categories'), 0775, true);
        $bitmap = imagecreatetruecolor(320, 240);
        imagepng($bitmap, public_path($name));
        imagedestroy($bitmap);

        $images = app(StorefrontImageService::class);
        $paths = [];
        try {
            foreach ([160, 320] as $width) {
                $response = $images->optimized($name, $width);
                $paths[] = public_path(ltrim($response, '/'));
                $this->assertFileExists(end($paths));
            }

            $this->assertSame(2, $images->forgetOptimizedVariants($name));
            foreach ($paths as $path) {
                $this->assertFileDoesNotExist($path);
            }
        } finally {
            if (is_file(public_path($name))) unlink(public_path($name));
            foreach ($paths as $path) {
                if (is_file($path)) unlink($path);
            }
        }
    }

    public function test_image_health_audit_shortlists_missing_files_and_marks_dead_remote_404_sources(): void
    {
        Http::fake([
            'https://cdn.example.com/missing.jpg' => Http::response('<html>404 Not Found</html>', 404, ['Content-Type' => 'text/html']),
        ]);

        $this->app->instance(SupplierImageUrlValidator::class, new SupplierImageUrlValidator(fn ($host) => ['93.184.216.34']));

        $category = Category::create(['name' => 'Test', 'slug' => 'test-health', 'is_active' => true]);
        $missingDiskProduct = Product::create(['category_id' => $category->id, 'name' => 'Missing File Item', 'regular_price' => 100, 'stock_quantity' => 2, 'is_published' => true]);
        $deadRemoteProduct = Product::create(['category_id' => $category->id, 'name' => 'Dead Remote Item', 'regular_price' => 200, 'stock_quantity' => 3, 'is_published' => true]);

        $missingImg = $missingDiskProduct->images()->create(['path' => 'uploads/products/does-not-exist-999.jpg', 'is_primary' => true]);
        $remoteImg = $deadRemoteProduct->images()->create(['path' => 'https://cdn.example.com/missing.jpg', 'is_primary' => true]);

        // Requesting dead external image aborts 404 instead of 302 looping into ERR_BLOCKED_BY_ORB HTML and flags health_status
        $this->get('/media/product/'.$remoteImg->id.'/640')->assertNotFound();
        $this->assertSame('remote_error', $remoteImg->fresh()->health_status);

        // Requesting missing local file aborts 404 and flags missing_file
        $this->get('/media/product/'.$missingImg->id.'/640')->assertNotFound();
        $this->assertSame('missing_file', $missingImg->fresh()->health_status);

        // Running CLI audit summarizes counts cleanly
        $this->artisan('storefront:audit-images --verify-remote')->assertSuccessful();
        $this->assertSame('missing_file', $missingImg->fresh()->health_status);
        $this->assertSame('remote_error', $remoteImg->fresh()->health_status);
    }

    public function test_image_health_service_scrubs_invalid_utf8_errors_and_supports_storage_fallback(): void
    {
        $dir = storage_path('app/public/products');
        if (! is_dir($dir)) {
            mkdir($dir, 0775, true);
        }
        $rel = 'products/storage-fallback-'.bin2hex(random_bytes(4)).'.png';
        $full = storage_path('app/public/'.$rel);
        $img = imagecreatetruecolor(40, 40);
        imagepng($img, $full);
        imagedestroy($img);

        try {
            $health = app(\App\Services\ProductImageHealthService::class);
            $classified = $health->classifyPath('storage/'.$rel);
            $this->assertSame('local', $classified['kind']);
            $this->assertSame('ok', $classified['status']);

            $category = Category::create(['name' => 'Fallback Cat', 'slug' => 'fallback-cat', 'is_active' => true]);
            $product = Product::create(['category_id' => $category->id, 'name' => 'UTF8 Safe Item', 'regular_price' => 300, 'stock_quantity' => 2, 'is_published' => true]);
            $record = $product->images()->create(['path' => 'https://cdn.example.com/corrupt.jpg', 'is_primary' => true]);

            $status = $health->recordFailure($record, new \RuntimeException("Upstream error \xFF\xFE\x80 details"));
            $this->assertSame('remote_error', $status);
            $this->assertTrue(mb_check_encoding((string) $record->fresh()->health_error, 'UTF-8'));
        } finally {
            if (is_file($full)) {
                unlink($full);
            }
        }
    }

    public function test_public_uploader_decodes_base64_without_pcre_and_rejects_corrupt_non_image_payloads(): void
    {
        $bmp = imagecreatetruecolor(60, 60);
        ob_start();
        imagepng($bmp);
        $pngBytes = (string) ob_get_clean();
        imagedestroy($bmp);

        // Wrapped data URI with whitespace succeeds
        $chunkedB64 = 'data:image/png;base64,'.chunk_split(base64_encode($pngBytes), 16, "\n");
        $decoded = \App\Support\PublicUploader::decodeBase64Payload($chunkedB64, 'sample.png', 'images.0');
        $this->assertNotNull($decoded);
        $stored = \App\Support\PublicUploader::storeBytes($decoded[0], 'products', $decoded[1], 'images.0');
        $this->assertFileExists(public_path($stored));
        @unlink(public_path($stored));

        // Corrupt / PHP payload pretending to be .jpg fails validation cleanly
        $maliciousB64 = 'data:image/jpeg;base64,'.base64_encode('<?php echo "hello"; ?>');
        $badDecoded = \App\Support\PublicUploader::decodeBase64Payload($maliciousB64, 'evil.jpg', 'images.0');
        $this->expectException(\Illuminate\Validation\ValidationException::class);
        \App\Support\PublicUploader::storeBytes($badDecoded[0], 'products', $badDecoded[1], 'images.0');
    }
}
