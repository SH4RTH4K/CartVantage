<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_images', function (Blueprint $table) {
            if (! Schema::hasColumn('product_images', 'source_url')) {
                $table->text('source_url')->nullable()->after('path');
            }
            if (! Schema::hasColumn('product_images', 'source_hash')) {
                $table->string('source_hash', 64)->nullable()->index()->after('source_url');
            }
        });

        if (in_array(DB::getDriverName(), ['mysql', 'mariadb'], true)) {
            $indexes = collect(DB::select('SHOW INDEX FROM products'))->pluck('Key_name')->all();
            if (! in_array('products_search_fulltext', $indexes, true)) {
                Schema::table('products', function (Blueprint $table) {
                    $table->fullText(['name', 'brand', 'short_description', 'sku'], 'products_search_fulltext');
                });
            }
        }
    }

    public function down(): void
    {
        if (in_array(DB::getDriverName(), ['mysql', 'mariadb'], true)) {
            $indexes = collect(DB::select('SHOW INDEX FROM products'))->pluck('Key_name')->all();
            if (in_array('products_search_fulltext', $indexes, true)) {
                Schema::table('products', function (Blueprint $table) {
                    $table->dropFullText('products_search_fulltext');
                });
            }
        }

        Schema::table('product_images', function (Blueprint $table) {
            if (Schema::hasColumn('product_images', 'source_hash')) {
                $table->dropIndex(['source_hash']);
                $table->dropColumn('source_hash');
            }
            if (Schema::hasColumn('product_images', 'source_url')) {
                $table->dropColumn('source_url');
            }
        });
    }
};
