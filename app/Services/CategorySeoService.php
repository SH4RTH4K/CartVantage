<?php

namespace App\Services;

use App\Models\Category;
use Illuminate\Support\Str;

class CategorySeoService
{
    /**
     * Search snippets for the main collections, written around the products
     * customers can actually browse in each collection.
     *
     * @var array<string, array{title: string, description: string}>
     */
    private const COLLECTIONS = [
        'airpods' => [
            'title' => 'AirPods & Earbuds Online in Bangladesh | {store}',
            'description' => 'Shop AirPods and wireless earbuds at {store} in Bangladesh. Compare key features, product details and current prices before choosing.',
        ],
        'customize-and-gift' => [
            'title' => 'Custom Gifts Online in Bangladesh | {store}',
            'description' => 'Find customizable gifts at {store} in Bangladesh. Browse available designs, product details and prices before placing an order.',
        ],
        'gadgets-electronics' => [
            'title' => 'Gadgets & Electronics Online in Bangladesh | {store}',
            'description' => 'Shop gadgets and electronics in Bangladesh at {store}. Compare product features, photos, prices and current availability before ordering.',
        ],
        'home-lifestyle' => [
            'title' => 'Home & Lifestyle Products Online in Bangladesh | {store}',
            'description' => 'Browse home and lifestyle products at {store} in Bangladesh. Compare practical everyday items by product details, price and availability.',
        ],
        'kids-zone' => [
            'title' => "Kids' Products Online in Bangladesh | {store}",
            'description' => "Shop children's products online in Bangladesh at {store}. Review product details, prices and available options before placing an order.",
        ],
        'mens-fashion' => [
            'title' => "Men's Fashion Online in Bangladesh | {store}",
            'description' => "Shop men's clothing and fashion online in Bangladesh at {store}. Browse current styles, compare product details and check available sizes.",
        ],
        'watches' => [
            'title' => 'Watches Online in Bangladesh | {store}',
            'description' => 'Browse watches at {store} in Bangladesh. Compare product styles, features and prices, then check current availability before ordering.',
        ],
        'womens-fashion' => [
            'title' => "Women's Fashion Online in Bangladesh | {store}",
            'description' => "Browse women's fashion at {store} in Bangladesh. Compare clothing and accessories by style, price, size options and current availability.",
        ],
    ];

    /** @return array{title: string, description: string, keywords: ?string} */
    public function metadata(Category $category): array
    {
        $name = $this->plainText($category->name);
        $defaults = self::COLLECTIONS[$category->slug] ?? null;
        $description = trim((string) $category->meta_description);

        if ($description === '') {
            $description = $this->plainText($category->description);
        }

        $store = site_name();

        if ($description === '') {
            $description = isset($defaults['description'])
                ? str_replace('{store}', $store, $defaults['description'])
                : "Browse {$name} online in Bangladesh at {$store}. Compare product details and prices, and check current availability before ordering.";
        }

        $title = trim((string) $category->meta_title);
        if ($title === '') {
            $title = isset($defaults['title'])
                ? str_replace('{store}', $store, $defaults['title'])
                : $name.' Online in Bangladesh | '.$store;
        }

        return [
            'title' => $title,
            'description' => $description,
            'keywords' => trim((string) $category->meta_keywords) ?: null,
        ];
    }

    private function plainText(?string $value): string
    {
        return Str::squish(html_entity_decode(strip_tags((string) $value), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    }
}
