<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        $driver = DB::getDriverName();

        if (in_array($driver, ['mysql', 'mariadb'], true)) {
            $productIndexes = collect(DB::select('SHOW INDEX FROM products'))->pluck('Key_name')->all();
            if (! in_array('products_pub_cat_id_idx', $productIndexes, true)) {
                DB::statement('ALTER TABLE products ADD INDEX products_pub_cat_id_idx (is_published, category_id, id)');
            }
            if (! in_array('products_pub_brand_idx', $productIndexes, true)) {
                DB::statement('ALTER TABLE products ADD INDEX products_pub_brand_idx (is_published, brand(100))');
            }
            if (! in_array('products_pub_created_idx', $productIndexes, true)) {
                DB::statement('ALTER TABLE products ADD INDEX products_pub_created_idx (is_published, created_at)');
            }
            if (! in_array('products_pub_rating_idx', $productIndexes, true)) {
                DB::statement('ALTER TABLE products ADD INDEX products_pub_rating_idx (is_published, rating, reviews_count)');
            }
            if (! in_array('products_pub_stock_idx', $productIndexes, true)) {
                DB::statement('ALTER TABLE products ADD INDEX products_pub_stock_idx (is_published, stock_quantity, sourced_stock_quantity, allow_backorder)');
            }

            $variantIndexes = collect(DB::select('SHOW INDEX FROM product_variants'))->pluck('Key_name')->all();
            if (! in_array('pv_type_value_product_idx', $variantIndexes, true)) {
                DB::statement('ALTER TABLE product_variants ADD INDEX pv_type_value_product_idx (type(64), value(128), product_id)');
            }
            if (! in_array('pv_product_type_idx', $variantIndexes, true)) {
                DB::statement('ALTER TABLE product_variants ADD INDEX pv_product_type_idx (product_id, type(64))');
            }

            return;
        }

        Schema::table('products', function (Blueprint $table): void {
            $table->index(['is_published', 'category_id', 'id'], 'products_pub_cat_id_idx');
            $table->index(['is_published', 'brand'], 'products_pub_brand_idx');
            $table->index(['is_published', 'created_at'], 'products_pub_created_idx');
            $table->index(['is_published', 'rating', 'reviews_count'], 'products_pub_rating_idx');
            $table->index(['is_published', 'stock_quantity', 'sourced_stock_quantity', 'allow_backorder'], 'products_pub_stock_idx');
        });

        Schema::table('product_variants', function (Blueprint $table): void {
            $table->index(['type', 'value', 'product_id'], 'pv_type_value_product_idx');
            $table->index(['product_id', 'type'], 'pv_product_type_idx');
        });
    }

    public function down(): void
    {
        $driver = DB::getDriverName();

        if (in_array($driver, ['mysql', 'mariadb'], true)) {
            $productIndexes = collect(DB::select('SHOW INDEX FROM products'))->pluck('Key_name')->all();
            foreach (['products_pub_cat_id_idx', 'products_pub_brand_idx', 'products_pub_created_idx', 'products_pub_rating_idx', 'products_pub_stock_idx'] as $idx) {
                if (in_array($idx, $productIndexes, true)) {
                    DB::statement("ALTER TABLE products DROP INDEX {$idx}");
                }
            }

            $variantIndexes = collect(DB::select('SHOW INDEX FROM product_variants'))->pluck('Key_name')->all();
            foreach (['pv_type_value_product_idx', 'pv_product_type_idx'] as $idx) {
                if (in_array($idx, $variantIndexes, true)) {
                    DB::statement("ALTER TABLE product_variants DROP INDEX {$idx}");
                }
            }

            return;
        }

        Schema::table('products', function (Blueprint $table): void {
            $table->dropIndex('products_pub_cat_id_idx');
            $table->dropIndex('products_pub_brand_idx');
            $table->dropIndex('products_pub_created_idx');
            $table->dropIndex('products_pub_rating_idx');
            $table->dropIndex('products_pub_stock_idx');
        });

        Schema::table('product_variants', function (Blueprint $table): void {
            $table->dropIndex('pv_type_value_product_idx');
            $table->dropIndex('pv_product_type_idx');
        });
    }
};
