<?php

namespace App\Http\Controllers\Admin;

use Inertia\Inertia;

use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Services\CategoryHierarchyService;
use App\Services\SitemapService;
use App\Services\StorefrontImageService;
use App\Services\StorefrontPageCache;
use App\Support\PublicUploader;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class CategoryController extends Controller
{
    public function index(Request $request)
    {
        $all = array_map(function (array $category): array {
            $category['image_url'] = filled($category['image'] ?? null)
                ? route('admin.categories.image', ['category' => $category['id'], 'width' => 160])
                : null;
            $category['has_seo'] = trim((string) ($category['meta_title'] ?? '')) !== ''
                && trim((string) ($category['meta_description'] ?? '')) !== '';

            return $category;
        }, app(CategoryHierarchyService::class)->options(
            Category::with('parent')->withCount('products')->orderBy('menu_order')->orderBy('name')->get()
        ));

        $rawTerm = mb_substr(trim((string) $request->input('q', '')), 0, 200);
        $filters = [
            'q' => preg_replace('/\s+/u', ' ', $rawTerm) ?? $rawTerm,
            'depth' => in_array((string) $request->input('depth', ''), ['1', '2', '3'], true) ? (string) $request->input('depth') : '',
            'status' => in_array($request->input('status', ''), ['active', 'hidden'], true) ? $request->input('status') : '',
            'menu' => in_array($request->input('menu', ''), ['in_menu', 'outside_menu'], true) ? $request->input('menu') : '',
            'products' => in_array($request->input('products', ''), ['empty', 'non_empty'], true) ? $request->input('products') : '',
            'root_id' => $request->integer('root_id') ?: '',
            'sort' => in_array($request->input('sort', ''), ['tree', 'name', 'products_desc', 'products_asc', 'position'], true) ? $request->input('sort') : 'tree',
        ];

        $allCollection = collect($all);
        $summary = [
            'total' => $allCollection->count(),
            'roots' => $allCollection->where('depth', 1)->count(),
            'active' => $allCollection->where('is_active', true)->count(),
            'hidden' => $allCollection->where('is_active', false)->count(),
            'empty' => $allCollection->filter(fn ($c) => (int) ($c['products_count'] ?? 0) === 0)->count(),
        ];

        $filtered = $allCollection->filter(function (array $cat) use ($filters): bool {
            if ($filters['q'] !== '' && ! $this->matchesCategorySearch($cat, $filters['q'])) {
                return false;
            }
            if ($filters['root_id'] !== '' && ! in_array((int) $filters['root_id'], $cat['path_ids'] ?? [], true)) {
                return false;
            }
            if ($filters['depth'] !== '' && (int) ($cat['depth'] ?? 1) !== (int) $filters['depth']) {
                return false;
            }
            if ($filters['status'] !== '' && ((bool) $cat['is_active']) !== ($filters['status'] === 'active')) {
                return false;
            }
            if ($filters['menu'] !== '' && ((bool) $cat['show_in_menu']) !== ($filters['menu'] === 'in_menu')) {
                return false;
            }
            if ($filters['products'] === 'empty' && (int) ($cat['products_count'] ?? 0) !== 0) {
                return false;
            }
            if ($filters['products'] === 'non_empty' && (int) ($cat['products_count'] ?? 0) === 0) {
                return false;
            }

            return true;
        });

        $sorted = match ($filters['sort']) {
            'name' => $filtered->sortBy('name', SORT_NATURAL | SORT_FLAG_CASE),
            'products_desc' => $filtered->sortByDesc(fn ($c) => (int) ($c['products_count'] ?? 0)),
            'products_asc' => $filtered->sortBy(fn ($c) => (int) ($c['products_count'] ?? 0)),
            'position' => $filtered->sortBy(fn ($c) => (int) ($c['menu_order'] ?? $c['position'] ?? 0)),
            default => $filtered,
        };

        $user = $request->user();

        return Inertia::render('Admin/Categories/Index', [
            'categories' => $sorted->values()->all(),
            'roots' => $allCollection->where('depth', 1)->map(fn ($c) => ['id' => $c['id'], 'name' => $c['name']])->values()->all(),
            'filters' => $filters,
            'summary' => $summary,
            'canAdd' => $user->hasPermission('categories.add'),
            'canEdit' => $user->hasPermission('categories.edit'),
            'canDelete' => $user->hasPermission('categories.delete'),
            'canReorder' => $user->hasPermission('menu_ordering.view'),
            'canViewProducts' => $user->hasPermission('products.view'),
        ]);
    }

    public function image(Category $category, int $width, StorefrontImageService $images)
    {
        abort_unless(in_array($width, [160, 320, 640, 960, 1280], true), 404);
        abort_unless(filled($category->image), 404);

        try {
            $url = $images->optimized((string) $category->image, $width);

            return redirect($url)->header('Cache-Control', 'private, max-age=31536000, immutable');
        } catch (\Throwable) {
            return redirect(image_url($category->image))->header('Cache-Control', 'private, max-age=60');
        }
    }

    public function ordering(Request $request)
    {
        $all = app(CategoryHierarchyService::class)->options(
            Category::with('parent')->withCount('products')->orderBy('menu_order')->orderBy('name')->get()
        );
        $allCollection = collect($all);

        $rawTerm = mb_substr(trim((string) $request->input('q', '')), 0, 200);
        $filters = [
            'q' => preg_replace('/\s+/u', ' ', $rawTerm) ?? $rawTerm,
            'root_id' => $request->integer('root_id') ?: '',
            'depth' => in_array((string) $request->input('depth', ''), ['1', '2', '3'], true) ? (string) $request->input('depth') : '',
            'visibility' => in_array($request->input('visibility', ''), ['visible', 'hidden_menu', 'inactive'], true) ? $request->input('visibility') : '',
        ];

        $summary = [
            'total' => $allCollection->count(),
            'visible' => $allCollection->filter(fn (array $c): bool => (bool) ($c['is_active'] ?? false) && (bool) ($c['show_in_menu'] ?? false))->count(),
            'roots' => $allCollection->where('depth', 1)->count(),
            'hidden_menu' => $allCollection->filter(fn (array $c): bool => (bool) ($c['is_active'] ?? false) && ! (bool) ($c['show_in_menu'] ?? false))->count(),
            'inactive' => $allCollection->filter(fn (array $c): bool => ! (bool) ($c['is_active'] ?? false))->count(),
        ];

        $filtered = $allCollection->filter(function (array $cat) use ($filters): bool {
            if ($filters['q'] !== '' && ! $this->matchesCategorySearch($cat, $filters['q'])) {
                return false;
            }
            if ($filters['root_id'] !== '' && ! in_array((int) $filters['root_id'], $cat['path_ids'] ?? [], true)) {
                return false;
            }
            if ($filters['depth'] !== '' && (int) ($cat['depth'] ?? 1) !== (int) $filters['depth']) {
                return false;
            }
            if ($filters['visibility'] === 'visible' && (! (bool) ($cat['is_active'] ?? false) || ! (bool) ($cat['show_in_menu'] ?? false))) {
                return false;
            }
            if ($filters['visibility'] === 'hidden_menu' && (! (bool) ($cat['is_active'] ?? false) || (bool) ($cat['show_in_menu'] ?? false))) {
                return false;
            }
            if ($filters['visibility'] === 'inactive' && (bool) ($cat['is_active'] ?? false)) {
                return false;
            }

            return true;
        });

        $user = $request->user();

        return Inertia::render('Admin/Categories/Ordering', [
            'categories' => $filtered->values()->all(),
            'allCategories' => $allCollection->map(fn (array $c): array => [
                'id' => $c['id'],
                'name' => $c['name'],
                'slug' => $c['slug'] ?? '',
                'parent_id' => $c['parent_id'] ?? null,
                'depth' => (int) ($c['depth'] ?? 1),
                'label' => $c['label'] ?? $c['name'],
                'menu_order' => (int) ($c['menu_order'] ?? 0),
                'is_active' => (bool) ($c['is_active'] ?? false),
                'show_in_menu' => (bool) ($c['show_in_menu'] ?? false),
            ])->values()->all(),
            'roots' => $allCollection->where('depth', 1)->map(fn (array $c): array => ['id' => $c['id'], 'name' => $c['name']])->values()->all(),
            'filters' => $filters,
            'summary' => $summary,
            'canEdit' => $user->hasPermission('menu_ordering.edit'),
            'canViewSettings' => $user->hasPermission('settings.view'),
            'canViewCategories' => $user->hasPermission('categories.view'),
            'canEditCategories' => $user->hasPermission('categories.edit'),
            'canViewProducts' => $user->hasPermission('products.view'),
        ]);
    }

    public function saveOrdering(Request $request)
    {
        $data = $request->validate([
            'order' => ['required', 'array', 'min:1', 'max:2000'],
            'order.*.id' => ['required', 'integer', 'distinct', 'exists:categories,id'],
            'order.*.menu_order' => ['required', 'integer', 'min:0', 'max:999999'],
            'filters' => ['nullable', 'array'],
        ]);

        DB::transaction(function () use ($data) {
            foreach ($data['order'] as $item) {
                Category::where('id', $item['id'])->update([
                    'menu_order' => (int) $item['menu_order'],
                    'position' => (int) $item['menu_order'],
                ]);
            }
        });

        app(StorefrontPageCache::class)->invalidate();
        app(SitemapService::class)->invalidate();

        $filters = is_array($data['filters'] ?? null) ? $data['filters'] : [];
        $redirectParams = array_filter([
            'q' => trim((string) ($filters['q'] ?? '')),
            'root_id' => ! empty($filters['root_id']) ? (int) $filters['root_id'] : null,
            'depth' => in_array((string) ($filters['depth'] ?? ''), ['1', '2', '3'], true) ? (string) $filters['depth'] : null,
            'visibility' => in_array((string) ($filters['visibility'] ?? ''), ['visible', 'hidden_menu', 'inactive'], true) ? (string) $filters['visibility'] : null,
        ], fn ($value) => $value !== '' && $value !== null);

        return redirect()->route('admin.categories.ordering', $redirectParams)->with('status', 'Category ordering updated.');
    }

    private function matchesCategorySearch(array $cat, string $term): bool
    {
        $haystack = mb_strtolower(implode(' ', array_filter([
            $cat['name'] ?? '',
            $cat['slug'] ?? '',
            $cat['label'] ?? '',
            $cat['description'] ?? '',
            $cat['meta_keywords'] ?? '',
        ])));

        foreach (preg_split('/\s+/u', $term, 20) ?: [$term] as $word) {
            if (preg_match('/^#?(\d+)$/', $word, $m)) {
                if ((int) $cat['id'] === (int) $m[1]) {
                    continue;
                }
            }
            if (! str_contains($haystack, mb_strtolower($word))) {
                return false;
            }
        }

        return true;
    }

    public function create(Request $request)
    {
        $parents = $this->parentOptions();
        $parentId = collect($parents)->firstWhere('id', (int) $request->input('parent_id'))['id'] ?? null;

        return Inertia::render('Admin/Categories/Form', [
            'category' => new Category(['is_active' => true, 'parent_id' => $parentId]),
            'parents' => $parents,
            'canDelete' => false,
        ]);
    }

    public function store(Request $request)
    {
        $data = $this->validateData($request);
        $data = $this->sanitizeCategoryData($data);
        $data['slug'] = $this->uniqueSlug(($data['slug'] ?? '') ?: $data['name']);
        $data['is_active'] = $request->boolean('is_active');
        $data['show_in_menu'] = $request->boolean('show_in_menu', true);
        $this->handleImage($request, $data);

        $created = Category::create($data);

        if ($request->input('save_action') === 'save_and_new') {
            return redirect()->route('admin.categories.create', $created->parent_id ? ['parent_id' => $created->parent_id] : [])
                ->with('status', "Category \"{$created->name}\" created. Ready to add another.");
        }

        return redirect()->route('admin.categories.index')->with('status', 'Category created.');
    }

    public function edit(Request $request, Category $category)
    {
        return Inertia::render('Admin/Categories/Form', [
            'category' => $category,
            'parents' => $this->parentOptions($category),
            'canDelete' => $request->user()->hasPermission('categories.delete'),
        ]);
    }

    public function update(Request $request, Category $category)
    {
        $data = $this->validateData($request, $category);
        $data = $this->sanitizeCategoryData($data);
        $data['slug'] = $this->uniqueSlug(($data['slug'] ?? '') ?: $data['name'], $category->id);
        $data['is_active'] = $request->boolean('is_active');
        $data['show_in_menu'] = $request->boolean('show_in_menu', true);
        $this->handleImage($request, $data, $category);

        $category->update($data);

        return redirect()->route('admin.categories.index')->with('status', 'Category updated.');
    }

    public function toggle(Request $request, Category $category)
    {
        $data = $request->validate(['is_active' => ['sometimes', 'required', 'boolean']]);
        $category->update(['is_active' => $data['is_active'] ?? ! $category->is_active]);

        return back()->with('status', $category->is_active
            ? "Category \"{$category->name}\" is now Active."
            : "Category \"{$category->name}\" is now Hidden.");
    }

    public function destroy(Category $category)
    {
        $this->ensureEmpty([$category->id]);
        $image = $category->image;
        $categoryId = $category->id;
        $category->delete();
        app(\App\Services\MediaLifecycleService::class)->release($image, ['category_ids' => [$categoryId]]);

        return redirect()->route('admin.categories.index')->with('status', 'Category deleted.');
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:categories,id'],
            'bulk_action' => ['required', 'in:activate,deactivate,show_in_menu,hide_from_menu,delete'],
        ]);

        $ids = $data['ids'];
        app(SitemapService::class)->invalidate();
        $count = count($ids);
        $noun = $count === 1 ? 'category' : 'categories';

        $toggles = [
            'activate' => ['is_active', true, "{$count} {$noun} set to Active."],
            'deactivate' => ['is_active', false, "{$count} {$noun} set to Hidden."],
            'show_in_menu' => ['show_in_menu', true, "{$count} {$noun} added to menus."],
            'hide_from_menu' => ['show_in_menu', false, "{$count} {$noun} hidden from menus."],
        ];
        if (isset($toggles[$data['bulk_action']])) {
            [$column, $value, $message] = $toggles[$data['bulk_action']];
            Category::whereIn('id', $ids)->update([$column => $value]);
            app(StorefrontPageCache::class)->invalidate();

            return back()->with('status', $message);
        }

        $this->ensureEmpty($ids);
        $categories = Category::whereIn('id', $ids)->get();
        foreach ($categories as $category) {
            $image = $category->image;
            $categoryId = $category->id;
            $category->delete();
            app(\App\Services\MediaLifecycleService::class)->release($image, ['category_ids' => [$categoryId]]);
        }

        return back()->with('status', "{$count} {$noun} deleted.");
    }

    private function validateData(Request $request, ?Category $category = null): array
    {
        $data = $request->validate([
            'name'             => ['required', 'string', 'max:120'],
            'slug'             => ['nullable', 'string', 'max:120'],
            'parent_id'        => ['nullable', 'integer', 'exists:categories,id'],
            'icon'             => ['nullable', 'string', 'max:16'],
            'description'      => ['nullable', 'string', 'max:500'],
            'position'         => ['nullable', 'integer', 'min:0'],
            'meta_title'       => ['nullable', 'string', 'max:180'],
            'meta_description' => ['nullable', 'string', 'max:500'],
            'meta_keywords'    => ['nullable', 'string', 'max:500'],
            'image_file'       => ['nullable', 'file', 'extensions:jpg,jpeg,png,webp,gif', 'max:5120'],
        ]);
        app(CategoryHierarchyService::class)->validateParent(! empty($data['parent_id']) ? (int) $data['parent_id'] : null, $category);
        return $data;
    }

    private function ensureEmpty(array $ids): void
    {
        if (Category::whereIn('id', $ids)->where(fn ($query) => $query->has('products')->orHas('children'))->exists()) {
            throw ValidationException::withMessages(['category' => 'Move the products and child categories before deleting this category.']);
        }
    }

    private function handleImage(Request $request, array &$data, ?Category $category = null): void
    {
        unset($data['image_file']);
        $path = PublicUploader::storeFromRequest($request, 'image_file', 'categories', 'jpg');
        if (! $path) {
            return;
        }

        if ($category?->image) {
            app(\App\Services\MediaLifecycleService::class)->release($category->image, ['category_ids' => [$category->id]]);
        }
        $data['image'] = $path;
    }

    private function deleteStoredImage(?string $path): void
    {
        if (! $path || str_starts_with($path, 'http')) {
            return;
        }

        $relative = ltrim($path, '/');
        if (str_starts_with($relative, 'uploads/')) {
            PublicUploader::delete($relative);

            return;
        }

        Storage::disk('public')->delete($relative);
    }

    private function sanitizeCategoryData(array $data): array
    {
        $data['name'] = trim((string) ($data['name'] ?? ''));
        $data['parent_id'] = (! empty($data['parent_id']) && is_numeric($data['parent_id']))
            ? (int) $data['parent_id']
            : null;
        $data['position'] = (isset($data['position']) && trim((string) $data['position']) !== '')
            ? max(0, (int) $data['position'])
            : 0;
        // Position is the public admin priority (10, 20, 30...). Keep the
        // legacy column synchronized so every storefront query uses the same order.
        $data['menu_order'] = $data['position'];

        foreach (['icon', 'description', 'meta_title', 'meta_description', 'meta_keywords'] as $field) {
            if (isset($data[$field])) {
                $trimmed = trim((string) $data[$field]);
                $data[$field] = $trimmed !== '' ? $trimmed : null;
            }
        }

        return $data;
    }

    private function parentOptions(?Category $exclude = null)
    {
        $excludedIds = $exclude
            ? $exclude->selfAndDescendantIds()
            : [];

        $options = collect(app(CategoryHierarchyService::class)->options());
        $height = 1;
        if ($exclude) foreach ($options as $option) {
            $index = array_search((int) $exclude->id, $option['path_ids'], true);
            if ($index !== false) $height = max($height, count($option['path_ids']) - $index);
        }
        return $options
            ->filter(fn ($option) => ! in_array($option['id'], $excludedIds) && $option['depth'] + $height <= 3 && $option['hierarchy_valid'])
            ->values();
    }

    private function uniqueSlug(string $value, ?int $ignoreId = null): string
    {
        $base = Str::slug($value) ?: Str::random(8);
        $base = Str::limit($base, 100, '');
        $slug = $base;
        $i = 2;
        while (Category::where('slug', $slug)->when($ignoreId, fn ($q) => $q->where('id', '!=', $ignoreId))->exists()) {
            $slug = $base . '-' . $i++;
        }

        return $slug;
    }
}
