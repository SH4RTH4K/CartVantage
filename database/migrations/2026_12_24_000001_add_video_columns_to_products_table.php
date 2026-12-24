<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('products', function (Blueprint $table): void {
            if (! Schema::hasColumn('products', 'youtube_video_url')) {
                $table->string('youtube_video_url', 255)->nullable()->after('specifications');
            }
            if (! Schema::hasColumn('products', 'video_path')) {
                $table->string('video_path', 255)->nullable()->after('youtube_video_url');
            }
        });
    }

    public function down(): void
    {
        Schema::table('products', function (Blueprint $table): void {
            foreach (['video_path', 'youtube_video_url'] as $column) {
                if (Schema::hasColumn('products', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
