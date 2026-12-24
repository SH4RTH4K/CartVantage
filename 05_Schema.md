# 05_Schema.md — Database Schema Reference

All tables are defined via Laravel migrations in `database/migrations/` (target engine: MySQL 8.x / MariaDB; SQLite `:memory:` for PHPUnit).

---

## 1. Domain Entity Relationship Overview

```text
users ──< orders ──< order_items >── products >── categories (self-referencing parent_id)
  │         │                          │   │
  │         └──> coupons               │   ├──< product_images
  └──< roles (via role -> key)         │   ├──< product_variants
                                       │   ├──< product_reviews
                                       │   ├──< product_slug_aliases
                                       │   ├──< inventory_adjustments >── dropship_suppliers
                                       │   └──< dropship_product_links >── dropship_supplier_products
                                                                                  │
dropship_suppliers ──< dropship_supplier_categories ──> dropship_category_mappings ──> categories
       ├──< dropship_supplier_products ──< dropship_supplier_variants ──> dropship_variant_links ──> product_variants
       ├──< dropship_sync_runs ──< dropship_sync_run_items
       └──< supplier_audits
```

---

## 2. Core Commerce & Catalog Tables

### `users`
- `id` (PK), `name`, `username` (varchar 60, nullable, unique), `email` (unique), `email_verified_at` (timestamp, nullable), `password`, `role` (default `'customer'`), `is_active` (boolean, default `true`, indexed), `permissions` (json, nullable), `phone` (nullable), `address`, `city`, `postal_code`, `remember_token`, `timestamps`.

### `roles`
- `id` (PK), `key` (varchar 60, unique), `name` (varchar 120), `description` (varchar 255, nullable), `permissions` (json, nullable), `is_system` (boolean, default `false`), `timestamps`.

### `email_otps`
- `id` (PK), `email` (indexed), `code` (hashed string), `purpose` (default `'register'`: `register|login|reset`), `expires_at`, `consumed_at` (nullable), `timestamps`.

### `categories`
- `id` (PK), `parent_id` (FK `categories.id`, `nullOnDelete`), `name`, `slug` (unique), `icon`, `image`, `description` (text), `position` (uint, default `0`), `menu_order` (uint, default `0`), `is_active` (boolean, default `true`), `show_in_menu` (boolean, default `true`), `meta_title`, `meta_description` (500), `meta_keywords` (500), `timestamps`.
- Indexes: `['is_active', 'position']`, `['is_active', 'show_in_menu', 'menu_order']`.

### `products`
- `id` (PK), `category_id` (FK `categories.id`, `cascadeOnDelete`), `supplier_id` (FK `dropship_suppliers.id`, nullable, indexed), `source_type` (varchar 20, default `'manual'`, indexed), `name`, `slug` (unique), `sku` (nullable), `sku_managed` (boolean, default `false`), `sku_sequence` (ubigint, nullable), `brand`, `short_description` (text), `description` (longText), `specifications` (json),
- Pricing: `purchase_price` (12,2 nullable), `regular_price` (12,2 default `0`), `sale_price` (12,2 nullable), `selling_price` (12,2 nullable), `minimum_price` (12,2 nullable), `maximum_price` (12,2 nullable), `pricing_mode` (varchar 16, default `'auto'`), `enforce_minimum_price` (bool `false`), `enforce_maximum_price` (bool `false`), `protect_minimum_price` (bool `true`),
- Stock & Flags: `stock_quantity` (uint, default `0`), `allow_backorder` (bool `false`), `sourced_stock_quantity` (uint, default `0`), `unit`, `is_published` (bool `true`), `is_featured`, `is_new_arrival`, `is_best_seller`, `is_flash_sale`, `flash_sale_position` (uint `0`), `flash_sale_progress` (utinyint `50`), `is_free_shipping` (bool `false`), `rating` (3,2 `0`), `reviews_count` (uint `0`),
- **Media & SEO:** `youtube_video_url` (varchar 255, nullable — normalized canonical `watch?v={id}` link), `facebook_video_url` (varchar 255, nullable — canonical `https://www.facebook.com/...` Video/Watch/Reel link), `video_path` (varchar 255, nullable — `public/uploads/products/videos/*.mp4|webm`), `meta_title`, `meta_description` (500), `meta_keywords` (500), `timestamps`.

### `product_slug_aliases`
- `id` (PK), `product_id` (FK `products.id`, `cascadeOnDelete`), `slug` (unique).

### `product_images`
- `id` (PK), `product_id` (FK `products.id`, nullable, `cascadeOnDelete`), `path`, `source_url` (text nullable), `source_hash` (varchar 64 nullable indexed), `health_status` (varchar 32 default `'pending'` indexed: `pending|ok|missing_file|remote_error|unsupported|empty`), `health_checked_at` (timestamp nullable), `health_error` (varchar 255 nullable), `alt`, `is_primary` (bool `false`), `position` (uint `0`), `timestamps`. Also referenced by `product_variants.image_path`, `categories.image`, `banners.image`, and branding keys in `settings` (queried dynamically by `MediaController` and `MediaLifecycleService`).

### `wishlist_items`
- `id` (PK), `user_id` (FK `users.id`, `cascadeOnDelete`), `product_id` (FK `products.id`, `cascadeOnDelete`), `variant_label` (varchar 120 default `''`), `timestamps`; unique `(user_id, product_id, variant_label)`.

### `product_variants`
- `id` (PK), `product_id` (FK `products.id`, `cascadeOnDelete`), `type` (`Size|Color`), `value`, `color_code` (varchar 30, nullable), `image_path` (nullable), `price_delta` (12,2 default `0`), `stock` (uint `0`), `position` (uint `0`), `timestamps`.

### `product_reviews`
- `id` (PK), `product_id` (FK `products.id`, `cascadeOnDelete`), `user_id` (FK `users.id`, `nullOnDelete`), `author_name` (120), `author_email` (120), `rating` (utinyint 1–5), `title` (180), `body` (text), `status` (`pending|approved|rejected`), `is_verified_purchase` (bool), `approved_at`, `timestamps`.

---

## 3. Orders, Fulfillment, Coupons & CRM Tables

### `coupons`
- `id` (PK), `code` (unique), `description`, `type` (`percentage|fixed`), `value` (12,2), `min_order_amount` (12,2), `max_discount` (12,2), `max_uses` (uint), `used_count` (uint `0`), `starts_at`, `expires_at` (indexed), `is_active` (bool `true`, indexed), `timestamps`.

### `orders`
- `id` (PK), `order_number` (unique), `confirmation_token` (varchar 64), `user_id` (FK `users.id`, `nullOnDelete`),
- Customer & Address: `customer_name`, `customer_phone`, `customer_email`, `shipping_address`, `city`, `postal_code`, `shipping_zone` (`inside_dhaka|outside_dhaka`),
- Financials: `subtotal` (12,2), `discount_amount` (12,2), `shipping_charge` (12,2), `tax` (12,2), `total` (12,2), `coupon_id` (FK `coupons.id`, `nullOnDelete`), `coupon_code`,
- Payment & Status: `payment_method` (`cod|bkash|nagad|rocket`), `payment_sender_number`, `payment_txn_id`, `payment_status` (`pending|verified|rejected`, indexed), `status` (`pending|confirmed|processing|shipped|delivered|cancelled`, indexed), `internal_note` (text), `delivery_note` (text),
- Courier & Tracking: `courier_provider` (`steadfast|pathao|redx`), `courier_tracking_code`, `courier_consignment_id`, `courier_status`, `ip_address` (45), `user_agent` (text), `device_hash` (64), `meta_purchase_capi_sent_at` (timestamp), `timestamps`.

### `order_items`
- `id` (PK), `order_id` (FK `orders.id`, `cascadeOnDelete`), `product_id` (FK `products.id`, `nullOnDelete`), `product_name`, `image`, `variant`, `unit_price` (12,2), `unit_discount` (12,2 default `0`), `quantity` (uint `1`), `line_total` (12,2), `sourcing_required` (bool `false`), `reserved_stock_quantity` (uint nullable), `reserved_sourced_quantity` (uint `0`), `reserved_variant_quantities` (json nullable), `timestamps`.

### `abandoned_checkouts`
- `id` (PK), `session_id` (unique), `customer_name`, `customer_phone`, `customer_email`, `shipping_address`, `cart_total` (12,2), `cart_items` (json), `is_recovered` (bool `false`), `admin_note` (text), `last_active_at`, `timestamps`.

### `customer_notes`
- `id` (PK), `customer_key` (varchar 64, indexed), `user_id` (FK `users.id`, `nullOnDelete`), `author_name`, `body` (text), `timestamps`.

### `inventory_adjustments`
- `id` (PK), `product_id` (FK `products.id`, `nullOnDelete`), `supplier_id` (FK `dropship_suppliers.id`, `nullOnDelete`), `user_id` (FK `users.id`, `nullOnDelete`), `product_name`, `sku`, `operation` (varchar 20), `movement_type` (varchar 30), `reference` (varchar 120), `actor_name`, `stock_scope` (varchar 20, default `'local'`, indexed), `stock_before` (uint), `stock_after` (uint), `change` (bigint), `reason` (500), `supplier_sync_paused` (bool `false`), `timestamps`.

### `sku_configuration_runs` & `sku_change_items`
- `sku_configuration_runs`: `id`, `actor_id`, `actor_name`, `action`, `scope`, `changed_count`, `config_before` (json), `config_after` (json), `created_at`.
- `sku_change_items`: `id`, `run_id` (FK `sku_configuration_runs.id`, `cascadeOnDelete`), `product_id` (indexed), `old_sku`, `new_sku` (60).

---

## 4. Fraud Guard & Security Tables

- `blocked_ips`: `id`, `ip_address` (45, unique), `reason`, `timestamps`.
- `blocked_devices`: `id`, `device_hash` (64, unique), `user_agent` (text), `reason`, `timestamps`.
- `blocked_phones`: `id`, `phone` (20, unique), `reason`, `timestamps`.
- `bd_courier_checks`: `id`, `phone` (20, unique), `customer_name` (120), `source` (30), `order_id` (FK `orders.id`, `nullOnDelete`), `total_parcels`, `successful_parcels`, `cancelled_parcels`, `success_ratio` (5,2), `risk_level` (20, indexed), `response` (json), `check_count`, `last_checked_at` (indexed), `timestamps`.

---

## 5. Dropshipping & Supplier Tables

- `dropship_suppliers`: `id`, `key` (unique), `supplier_code` (40, unique), `name`, `supplier_type` (20, default `'dropshipping'`, indexed), `contact_person`, `mobile`, `whatsapp`, `email`, `website`, `business_address`, `city`, `district`, `division`, `country`, `business_name`, `trade_license`, `tax_vat_bin`, `payment_terms`, `notes`, `driver_key`, `base_url`, `api_key` (encrypted text), `secret_key` (encrypted text), `pricing_rules` (json), `sync_rules` (json), `price_field_mapping` (json), `catalog_cache_seconds` (uint `600`), `is_active` (bool `false`), `last_connection_status`, `last_connection_message` (500), `last_connection_tested_at`, `last_connection_success_at`, `capabilities` (json), `created_by`, `updated_by`, `timestamps`, `softDeletes`.
- `supplier_audits`: `id`, `supplier_id` (FK `dropship_suppliers.id`, `restrictOnDelete`), `actor_id` (FK `users.id`, `nullOnDelete`), `actor_name`, `event` (60), `before` (json), `after` (json), `metadata` (json), `created_at`.
- `dropship_driver_profiles`: `id`, `key` (80, unique), `name` (120), `auth_key_header`, `auth_secret_header`, `products_path`, `categories_path`, `collection_path`, `pagination_param`, `default_currency` (3), `field_mapping` (json), `is_active` (bool).
- `dropship_supplier_categories`: `id`, `supplier_id`, `supplier_category_key` (unique per supplier), `parent_category_key`, `name`, `path` (text), `level`, `image`, `raw_payload` (json), `last_seen_at`, `timestamps`.
- `dropship_category_mappings`: `id`, `supplier_id`, `supplier_category_key` (unique per supplier), `category_id` (FK `categories.id`, `nullOnDelete`), `mapping_mode` (`manual`...), `local_category_created_by_integration` (bool), `timestamps`.
- `dropship_supplier_products`: `id`, `supplier_id`, `supplier_product_id` (unique per supplier), `supplier_category_key`, `name`, `product_code`, `currency` (3), `cost_price` (14,2), `max_price` (14,2), `stock_qty` (14,3), `is_available` (bool), `supplier_status`, `raw_payload` (json), `payload_hash` (64), `fetched_at`, `last_seen_at`, `timestamps`.
- `dropship_supplier_variants`: `id`, `supplier_product_row_id` (FK, `cascadeOnDelete`), `supplier_variant_id` (unique per product row), `sku`, `attributes` (json), `currency`, `cost_price`, `max_price`, `stock_qty`, `is_available`, `raw_payload` (json), `last_seen_at`, `timestamps`.
- `dropship_product_links`: `id`, `supplier_product_row_id` (unique FK, `cascadeOnDelete`), `product_id` (FK `products.id`, `nullOnDelete`), `sync_status` (16), `product_created_by_integration` (bool), `field_sync_rules` (json), `pricing_snapshot` (json), `price_override` (json), `last_data_synced_at`, `last_price_synced_at`, `last_stock_synced_at`, `last_images_synced_at`, `timestamps`.
- `dropship_variant_links`: `id`, `supplier_variant_row_id` (unique FK, `cascadeOnDelete`), `product_variant_id` (FK `product_variants.id`, `nullOnDelete`), `timestamps`.
- `dropship_sync_runs`: `id`, `supplier_id`, `type` (32), `batch_id` (uuid, indexed), `status` (32), `filters` (json), `total_items`, `processed_items`, `success_items`, `failed_items`, `error_summary` (text), `requested_by` (FK `users.id`), `started_at`, `finished_at`, `timestamps`.
- `dropship_sync_run_items`: `id`, `sync_run_id` (FK `dropship_sync_runs.id`, `cascadeOnDelete`), `item_key` (unique per run), `status` (16), `error_summary` (text), `started_at`, `finished_at`, `timestamps`.

---

## 6. Storefront Content, Settings & System Tables

- `banners`: `id`, `title`, `subtitle`, `badge`, `image`, `link_url`, `button_text`, `placement` (`hero|promo`), `style` (30), `text_position` (20), `image_position` (20), `image_orientation` (12), `product_id` (FK `products.id`), `position` (uint), `is_active` (bool), `timestamps`.
- `features`: `id`, `icon` (text), `title`, `subtitle`, `position`, `is_active`, `timestamps`.
- `landing_pages`: `id`, `title`, `slug` (unique), `design` (`chilora|nuraya|campaign|product`), `product_id` (FK `products.id`, `cascadeOnDelete`), `is_active`, `content` (json), `timestamps`.
- `contact_form_fields`: `id`, `key` (unique), `label`, `type`, `placeholder`, `help_text`, `options` (json), `is_required`, `is_system`, `is_active`, `position`, `accept`, `max_size_kb`, `timestamps`.
- `contact_messages`: `id`, `status` (`new|read|archived`), `name`, `email`, `phone`, `subject`, `ip_address`, `user_agent`, `read_at`, `timestamps`.
- `contact_message_values`: `id`, `contact_message_id` (FK, `cascadeOnDelete`), `field_key`, `field_label`, `field_type`, `value`, `file_path`, `file_name`, `position`, `timestamps`.
- `settings`: `id`, `key` (unique), `value` (text), `timestamps` — stores site branding, shipping, payment, SEO/tracking toggles, template/typography JSON configs, and PDP zoom capabilities (`product_page_hover_zoom_enabled`, `product_page_lightbox_enabled`, `product_page_zoom_scale`).
- `system_backups`: `id`, `filename`, `disk`, `size_bytes`, `status`, `created_by`, `error` (text), `timestamps`.
- `application_update_settings` & `application_deployments`: GitHub repo config, encrypted secret, deployment history, failed stage, rollback links.
- Framework tables: `password_reset_tokens`, `sessions`, `cache`, `cache_locks`, `jobs`, `job_batches`, `failed_jobs`.
