<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Feature;
use App\Services\StorefrontPageCache;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;

class FeatureController extends Controller
{
    private const SORTS = ['position_asc', 'newest', 'title_asc'];

    public function index(Request $request)
    {
        $search = trim((string) $request->input('q', ''));
        $status = (string) $request->input('status', 'all');
        $iconType = (string) $request->input('icon_type', 'all');
        $sort = in_array($request->input('sort', ''), self::SORTS, true)
            ? (string) $request->input('sort')
            : 'position_asc';

        $status = in_array($status, ['all', 'active', 'hidden'], true) ? $status : 'all';
        $iconType = in_array($iconType, ['all', 'svg', 'path', 'emoji', 'none'], true) ? $iconType : 'all';

        $tokens = $search !== '' ? (preg_split('/\s+/u', $search, 20, PREG_SPLIT_NO_EMPTY) ?: []) : [];

        $query = Feature::query()
            ->when($status === 'active', fn ($q) => $q->where('is_active', true))
            ->when($status === 'hidden', fn ($q) => $q->where('is_active', false))
            ->when($iconType === 'none', fn ($q) => $q->where(fn ($sub) => $sub->whereNull('icon')->orWhere('icon', '')))
            ->when($iconType === 'svg', fn ($q) => $q->whereRaw("LOWER(TRIM(COALESCE(icon, ''))) LIKE '<svg%'"))
            ->when($iconType === 'path', fn ($q) => $q->whereRaw("TRIM(COALESCE(icon, '')) != '' AND LOWER(TRIM(COALESCE(icon, ''))) NOT LIKE '<svg%' AND (LOWER(TRIM(COALESCE(icon, ''))) LIKE 'm%' AND LENGTH(TRIM(COALESCE(icon, ''))) > 5)"))
            ->when($iconType === 'emoji', fn ($q) => $q->whereRaw("TRIM(COALESCE(icon, '')) != '' AND LOWER(TRIM(COALESCE(icon, ''))) NOT LIKE '<svg%' AND NOT (LOWER(TRIM(COALESCE(icon, ''))) LIKE 'm%' AND LENGTH(TRIM(COALESCE(icon, ''))) > 5)"))
            ->when($tokens !== [], function ($q) use ($tokens) {
                foreach ($tokens as $token) {
                    $like = '%' . $this->escapeLike($token) . '%';
                    $q->where(function ($inner) use ($token, $like) {
                        if (preg_match('/^#?(\d+)$/', $token, $m)) {
                            $inner->where('id', (int) $m[1])
                                ->orWhereRaw("LOWER(COALESCE(title, '')) LIKE ? ESCAPE '!'", [$like]);
                        } else {
                            $inner->whereRaw("LOWER(COALESCE(title, '')) LIKE ? ESCAPE '!'", [$like]);
                        }
                        $inner->orWhereRaw("LOWER(COALESCE(subtitle, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(icon, '')) LIKE ? ESCAPE '!'", [$like]);
                    });
                }
            });

        match ($sort) {
            'newest'    => $query->orderByDesc('id'),
            'title_asc' => $query->orderByRaw("LOWER(COALESCE(title, '')) ASC")->orderBy('id'),
            default     => $query->orderBy('position')->orderBy('id'),
        };

        $features = $query->get();

        // Storefront shares at most 5 active features ordered by (position, id)
        $liveIds = Feature::query()
            ->where('is_active', true)
            ->whereNotNull('title')
            ->where('title', '!=', '')
            ->orderBy('position')
            ->orderBy('id')
            ->limit(5)
            ->pluck('id')
            ->all();

        $summary = [
            'total'       => Feature::count(),
            'active'      => Feature::where('is_active', true)->count(),
            'hidden'      => Feature::where('is_active', false)->count(),
            'live_slots'  => count($liveIds),
        ];

        $user = $request->user();

        return Inertia::render('Admin/Features/Index', [
            'features'        => $features,
            'liveIds'         => $liveIds,
            'summary'         => $summary,
            'q'               => $search,
            'filters'         => [
                'q'         => $search,
                'status'    => $status,
                'icon_type' => $iconType,
                'sort'      => $sort,
            ],
            'canAdd'          => $user->hasPermission('features.add'),
            'canEdit'         => $user->hasPermission('features.edit'),
            'canDelete'       => $user->hasPermission('features.delete'),
        ]);
    }

    public function create(Request $request)
    {
        $user = $request->user();

        return Inertia::render('Admin/Features/Form', [
            'feature'         => new Feature(['is_active' => true, 'position' => 0]),
            'canDelete'       => $user->hasPermission('features.delete'),
            'canViewFeatures' => $user->hasPermission('features.view'),
        ]);
    }

    public function store(Request $request)
    {
        $data = $this->validateData($request);
        $data = $this->sanitizeFeatureData($data);
        $data['is_active'] = $request->boolean('is_active');
        Feature::create($data);

        return redirect()->route('admin.features.index')->with('status', 'Feature created.');
    }

    public function edit(Request $request, Feature $feature)
    {
        $user = $request->user();

        return Inertia::render('Admin/Features/Form', [
            'feature'         => $feature,
            'canDelete'       => $user->hasPermission('features.delete'),
            'canViewFeatures' => $user->hasPermission('features.view'),
        ]);
    }

    public function update(Request $request, Feature $feature)
    {
        $data = $this->validateData($request);
        $data = $this->sanitizeFeatureData($data);
        $data['is_active'] = $request->boolean('is_active');
        $feature->update($data);

        return redirect()->route('admin.features.index')->with('status', 'Feature updated.');
    }

    public function toggle(Feature $feature)
    {
        $feature->update(['is_active' => ! $feature->is_active]);

        return back()->with('status', $feature->is_active ? 'Feature is now active on storefront.' : 'Feature hidden from storefront.');
    }

    public function destroy(Feature $feature)
    {
        $feature->delete();

        return redirect()->route('admin.features.index')->with('status', 'Feature deleted.');
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids'         => ['required', 'array', 'min:1', 'max:200'],
            'ids.*'       => ['integer', 'distinct', 'exists:features,id'],
            'bulk_action' => ['required', 'in:activate,deactivate,delete'],
        ]);

        $ids = $data['ids'];
        $count = count($ids);

        if ($data['bulk_action'] === 'activate') {
            DB::transaction(function () use ($ids) {
                Feature::whereIn('id', $ids)->update(['is_active' => true]);
            });
            app(StorefrontPageCache::class)->invalidate();

            return back()->with('status', "{$count} feature(s) set to Active.");
        }

        if ($data['bulk_action'] === 'deactivate') {
            DB::transaction(function () use ($ids) {
                Feature::whereIn('id', $ids)->update(['is_active' => false]);
            });
            app(StorefrontPageCache::class)->invalidate();

            return back()->with('status', "{$count} feature(s) set to Hidden.");
        }

        DB::transaction(function () use ($ids) {
            Feature::whereIn('id', $ids)->delete();
        });
        app(StorefrontPageCache::class)->invalidate();

        return back()->with('status', "{$count} feature(s) deleted.");
    }

    private function validateData(Request $request): array
    {
        return $request->validate([
            'title'    => ['required', 'string', 'max:120'],
            'subtitle' => ['nullable', 'string', 'max:160'],
            'icon'     => ['nullable', 'string', 'max:1000'],
            'position' => ['nullable', 'integer', 'min:0'],
        ]);
    }

    private function sanitizeFeatureData(array $data): array
    {
        $data['title'] = trim((string) ($data['title'] ?? ''));
        $data['position'] = (isset($data['position']) && trim((string) $data['position']) !== '')
            ? max(0, (int) $data['position'])
            : 0;

        if (isset($data['subtitle'])) {
            $trimmed = trim((string) $data['subtitle']);
            $data['subtitle'] = $trimmed !== '' ? $trimmed : null;
        }

        if (array_key_exists('icon', $data)) {
            $icon = trim((string) ($data['icon'] ?? ''));
            if ($icon === '') {
                $data['icon'] = null;
            } elseif (preg_match('/^<svg\b/i', $icon)) {
                $data['icon'] = $this->sanitizeSvg($icon);
            } else {
                $data['icon'] = $icon;
            }
        }

        return $data;
    }

    /** Remove scripts, foreign objects, event handlers, and javascript: URIs from inline SVGs. */
    private function sanitizeSvg(string $svg): ?string
    {
        $clean = preg_replace('/<\s*(script|foreignObject|iframe|object|embed)\b[^>]*>.*?<\s*\/\s*\1\s*>/is', '', $svg) ?? $svg;
        $clean = preg_replace('/<\s*(script|foreignObject|iframe|object|embed)\b[^>]*\/?>/is', '', $clean) ?? $clean;
        $clean = preg_replace('/\son[a-z0-9_-]+\s*=\s*(?:"[^"]*"|\'[^\']*\'|[^\s>]+)/i', '', $clean) ?? $clean;
        $clean = preg_replace('/(?:href|xlink:href|src)\s*=\s*(?:"\s*(?:javascript:|data:text\/html)[^"]*"|\'\s*(?:javascript:|data:text\/html)[^\']*\')/i', '', $clean) ?? $clean;
        $clean = trim($clean);

        return preg_match('/^<svg\b/i', $clean) ? $clean : null;
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value));
    }
}
