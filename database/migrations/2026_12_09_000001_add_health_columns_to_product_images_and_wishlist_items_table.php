<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('product_images', function (Blueprint $table) {
            if (! Schema::hasColumn('product_images', 'health_status')) {
                $table->string('health_status', 32)->default('pending')->index()->after('source_hash');
            }
            if (! Schema::hasColumn('product_images', 'health_checked_at')) {
                $table->timestamp('health_checked_at')->nullable()->after('health_status');
            }
            if (! Schema::hasColumn('product_images', 'health_error')) {
                $table->string('health_error', 255)->nullable()->after('health_checked_at');
            }
        });

        if (! Schema::hasTable('wishlist_items')) {
            Schema::create('wishlist_items', function (Blueprint $table) {
                $table->id();
                $table->foreignId('user_id')->constrained()->cascadeOnDelete();
                $table->foreignId('product_id')->constrained()->cascadeOnDelete();
                $table->string('variant_label', 120)->default('');
                $table->timestamps();

                $table->unique(['user_id', 'product_id', 'variant_label'], 'wishlist_user_product_variant_unique');
            });
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('wishlist_items');

        Schema::table('product_images', function (Blueprint $table) {
            if (Schema::hasColumn('product_images', 'health_status')) {
                $table->dropIndex(['health_status']);
                $table->dropColumn('health_status');
            }
            if (Schema::hasColumn('product_images', 'health_checked_at')) {
                $table->dropColumn('health_checked_at');
            }
            if (Schema::hasColumn('product_images', 'health_error')) {
                $table->dropColumn('health_error');
            }
        });
    }
};
