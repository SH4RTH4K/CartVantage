<?php

namespace App\Services;

use App\Models\ProductVariant;
use App\Models\Setting;

/**
 * Manages global Color Variants (কালার অপশন), Size Variants (সাইজ অপশন),
 * and reusable custom variant group templates backed by the settings store.
 */
class VariantConfigurationService
{
    public const KEY_COLORS = 'variant_color_presets';

    public const KEY_SIZES = 'variant_size_presets';

    public const KEY_TEMPLATES = 'variant_custom_templates';

    /** @var list<array{name: string, hex: string}> */
    public const DEFAULT_COLORS = [
        ['name' => 'Black', 'hex' => '#000000'],
        ['name' => 'White', 'hex' => '#ffffff'],
        ['name' => 'Red', 'hex' => '#e11d48'],
        ['name' => 'Blue', 'hex' => '#2563eb'],
        ['name' => 'Navy', 'hex' => '#1e3a8a'],
        ['name' => 'Green', 'hex' => '#16a34a'],
        ['name' => 'Emerald', 'hex' => '#059669'],
        ['name' => 'Pink', 'hex' => '#ec4899'],
        ['name' => 'Purple', 'hex' => '#7c3aed'],
        ['name' => 'Yellow', 'hex' => '#eab308'],
        ['name' => 'Orange', 'hex' => '#f97316'],
        ['name' => 'Gold', 'hex' => '#d97706'],
        ['name' => 'Brown', 'hex' => '#78350f'],
        ['name' => 'Grey', 'hex' => '#64748b'],
    ];

    /** @var list<string> */
    public const DEFAULT_SIZES = ['S', 'M', 'L', 'XL', 'XXL', '3XL', '30', '32', '34', '36', '38', '40', '42'];

    /** @return array{colors: list<array{name: string, hex: string}>, sizes: list<string>, custom_templates: list<array{name: string, options: list<string>}>} */
    public function defaultPresets(): array
    {
        return [
            'colors' => self::DEFAULT_COLORS,
            'sizes' => self::DEFAULT_SIZES,
            'custom_templates' => [],
        ];
    }

    /** @return array{colors: list<array{name: string, hex: string}>, sizes: list<string>, custom_templates: list<array{name: string, options: list<string>}>} */
    public function presets(): array
    {
        $rawColors = Setting::get(self::KEY_COLORS);
        $rawSizes = Setting::get(self::KEY_SIZES);
        $rawTemplates = Setting::get(self::KEY_TEMPLATES);

        $decodedColors = is_string($rawColors) ? json_decode($rawColors, true) : null;
        $decodedSizes = is_string($rawSizes) ? json_decode($rawSizes, true) : null;
        $decodedTemplates = is_string($rawTemplates) ? json_decode($rawTemplates, true) : null;

        return [
            'colors' => is_array($decodedColors) ? $this->normalizeColors($decodedColors) : self::DEFAULT_COLORS,
            'sizes' => is_array($decodedSizes) ? $this->normalizeSizes($decodedSizes) : self::DEFAULT_SIZES,
            'custom_templates' => is_array($decodedTemplates) ? $this->normalizeTemplates($decodedTemplates) : [],
        ];
    }

    /**
     * Persist validated Color Variants, Size Variants, and Custom Templates.
     *
     * @param  array<string, mixed>  $payload
     * @return array{colors: list<array{name: string, hex: string}>, sizes: list<string>, custom_templates: list<array{name: string, options: list<string>}>}
     */
    public function save(array $payload): array
    {
        $colors = $this->normalizeColors((array) ($payload['colors'] ?? []));
        $sizes = $this->normalizeSizes((array) ($payload['sizes'] ?? []));
        $templates = $this->normalizeTemplates((array) ($payload['custom_templates'] ?? []));

        Setting::putMany([
            self::KEY_COLORS => json_encode($colors, JSON_UNESCAPED_UNICODE),
            self::KEY_SIZES => json_encode($sizes, JSON_UNESCAPED_UNICODE),
            self::KEY_TEMPLATES => json_encode($templates, JSON_UNESCAPED_UNICODE),
        ]);

        return [
            'colors' => $colors,
            'sizes' => $sizes,
            'custom_templates' => $templates,
        ];
    }

    /** @return array{colors: list<array{name: string, hex: string}>, sizes: list<string>, custom_templates: list<array{name: string, options: list<string>}>} */
    public function resetDefaults(): array
    {
        return $this->save($this->defaultPresets());
    }

    /**
     * Summarize catalog adoption counts for Color, Size, and custom variants.
     *
     * @return array{colors: array<string, int>, sizes: array<string, int>, custom_types: list<array{type: string, options_count: int, products_count: int}>, total_variants: int, variable_products: int}
     */
    public function usageSummary(): array
    {
        $rows = ProductVariant::query()
            ->selectRaw('LOWER(TRIM(type)) as type_key, LOWER(TRIM(value)) as val_key, COUNT(DISTINCT product_id) as products_count')
            ->groupBy('type_key', 'val_key')
            ->get();

        $colors = [];
        $sizes = [];
        $customRaw = [];

        foreach ($rows as $row) {
            $typeKey = (string) ($row->type_key ?? '');
            $valKey = (string) ($row->val_key ?? '');
            $count = (int) ($row->products_count ?? 0);
            if ($typeKey === '' || $valKey === '') {
                continue;
            }
            if ($typeKey === 'color') {
                $colors[$valKey] = ($colors[$valKey] ?? 0) + $count;
            } elseif ($typeKey === 'size') {
                $sizes[$valKey] = ($sizes[$valKey] ?? 0) + $count;
            } else {
                $customRaw[$typeKey] = ($customRaw[$typeKey] ?? 0) + 1;
            }
        }

        $customTypes = [];
        if ($customRaw !== []) {
            $typeCounts = ProductVariant::query()
                ->selectRaw('MIN(TRIM(type)) as display_type, LOWER(TRIM(type)) as type_key, COUNT(DISTINCT product_id) as products_count, COUNT(*) as options_count')
                ->whereNotIn(\Illuminate\Support\Facades\DB::raw('LOWER(TRIM(type))'), ['color', 'size'])
                ->groupBy('type_key')
                ->orderByDesc('products_count')
                ->limit(25)
                ->get();

            foreach ($typeCounts as $typeRow) {
                $customTypes[] = [
                    'type' => (string) $typeRow->display_type,
                    'options_count' => (int) $typeRow->options_count,
                    'products_count' => (int) $typeRow->products_count,
                ];
            }
        }

        return [
            'colors' => $colors,
            'sizes' => $sizes,
            'custom_types' => $customTypes,
            'total_variants' => ProductVariant::query()->count(),
            'variable_products' => ProductVariant::query()->distinct('product_id')->count('product_id'),
        ];
    }

    /**
     * @param  array<int, mixed>  $items
     * @return list<array{name: string, hex: string}>
     */
    private function normalizeColors(array $items): array
    {
        $seen = [];
        $out = [];
        foreach ($items as $item) {
            if (! is_array($item)) {
                continue;
            }
            $name = trim((string) ($item['name'] ?? ''));
            if ($name === '') {
                continue;
            }
            $key = mb_strtolower($name);
            if (isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $hex = trim((string) ($item['hex'] ?? '#000000'));
            if (preg_match('/^#[0-9A-Fa-f]{6}$/', $hex) !== 1) {
                $hex = '#000000';
            }
            $out[] = [
                'name' => mb_substr($name, 0, 60),
                'hex' => strtolower($hex),
            ];
            if (count($out) >= 120) {
                break;
            }
        }

        return $out;
    }

    /**
     * @param  array<int, mixed>  $items
     * @return list<string>
     */
    private function normalizeSizes(array $items): array
    {
        $seen = [];
        $out = [];
        foreach ($items as $item) {
            $value = trim((string) $item);
            if ($value === '') {
                continue;
            }
            $key = mb_strtolower($value);
            if (isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $out[] = mb_substr($value, 0, 60);
            if (count($out) >= 120) {
                break;
            }
        }

        return $out;
    }

    /**
     * @param  array<int, mixed>  $templates
     * @return list<array{name: string, options: list<string>}>
     */
    private function normalizeTemplates(array $templates): array
    {
        $seen = [];
        $out = [];
        foreach ($templates as $template) {
            if (! is_array($template)) {
                continue;
            }
            $name = trim((string) ($template['name'] ?? ''));
            if ($name === '') {
                continue;
            }
            $key = mb_strtolower($name);
            if (isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $options = $this->normalizeSizes((array) ($template['options'] ?? []));
            $out[] = [
                'name' => mb_substr($name, 0, 60),
                'options' => array_slice($options, 0, 60),
            ];
            if (count($out) >= 30) {
                break;
            }
        }

        return $out;
    }
}
