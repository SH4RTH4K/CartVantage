<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Services\SkuConfigurationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;

class SkuConfigurationController extends Controller
{
    public function index(Request $request, SkuConfigurationService $skus)
    {
        $user = $request->user();
        $canEdit = $user->hasPermission('sku_configuration.edit');
        $canExecute = $user->hasPermission('sku_configuration.execute');

        $config = $skus->config();
        $validTabs = $canExecute ? ['format', 'prefixes', 'existing', 'history'] : ['format', 'prefixes', 'history'];
        $tab = in_array($request->query('tab'), $validTabs, true) ? $request->query('tab') : 'format';
        $clevel = in_array((string) $request->query('clevel', 'all'), ['all', '0', '1', '2'], true)
            ? (string) $request->query('clevel', 'all')
            : 'all';
        $cstatus = in_array((string) $request->query('cstatus', 'all'), ['all', 'missing', 'assigned', 'unused', 'duplicate'], true)
            ? (string) $request->query('cstatus', 'all')
            : 'all';

        $hq = trim((string) $request->query('hq', ''));
        $haction = in_array($request->query('haction'), ['all', 'configuration_saved', 'existing_updated'], true)
            ? (string) $request->query('haction')
            : 'all';
        $hscope = in_array($request->query('hscope'), ['all', 'future', 'missing', 'unmanaged', 'all_products', 'filtered'], true)
            ? (string) $request->query('hscope')
            : 'all';
        $hdate = in_array($request->query('hdate'), ['all', 'today', '7d', '30d', 'older_30d'], true)
            ? (string) $request->query('hdate')
            : 'all';

        $historyQuery = DB::table('sku_configuration_runs')->latest('id');
        if ($haction !== 'all') {
            $historyQuery->where('action', $haction);
        }
        if ($hscope === 'future') {
            $historyQuery->where('scope', 'future');
        } elseif ($hscope === 'missing') {
            $historyQuery->where('scope', 'like', 'missing:%');
        } elseif ($hscope === 'unmanaged') {
            $historyQuery->where('scope', 'like', 'unmanaged:%');
        } elseif ($hscope === 'all_products') {
            $historyQuery->where('scope', 'like', 'all:%');
        } elseif ($hscope === 'filtered') {
            $historyQuery->where(fn ($q) => $q->where('scope', 'like', '%:cat-%')->orWhere('scope', 'like', '%:filtered'));
        }
        match ($hdate) {
            'today' => $historyQuery->where('created_at', '>=', now()->startOfDay()),
            '7d' => $historyQuery->where('created_at', '>=', now()->subDays(7)),
            '30d' => $historyQuery->where('created_at', '>=', now()->subDays(30)),
            'older_30d' => $historyQuery->where('created_at', '<', now()->subDays(30)),
            default => null,
        };
        foreach ($this->searchTokens($hq) as $token) {
            $like = '%'.$this->escapeLike($token).'%';
            $historyQuery->where(function ($q) use ($token, $like) {
                if (preg_match('/^#?(\d+)$/', $token, $match)) {
                    $q->where('id', (int) $match[1])
                        ->orWhereRaw("LOWER(actor_name) LIKE ? ESCAPE '!'", [$like]);
                } else {
                    $q->whereRaw("LOWER(actor_name) LIKE ? ESCAPE '!'", [$like]);
                }
                $q->orWhereRaw("LOWER(scope) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(config_after, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereExists(function ($sub) use ($like) {
                        $sub->selectRaw('1')
                            ->from('sku_change_items')
                            ->leftJoin('products', 'products.id', '=', 'sku_change_items.product_id')
                            ->leftJoin('categories', 'categories.id', '=', 'products.category_id')
                            ->whereColumn('sku_change_items.run_id', 'sku_configuration_runs.id')
                            ->where(function ($iq) use ($like) {
                                $iq->whereRaw("LOWER(COALESCE(sku_change_items.old_sku, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(sku_change_items.new_sku) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(products.name, '')) LIKE ? ESCAPE '!'", [$like])
                                    ->orWhereRaw("LOWER(COALESCE(categories.name, '')) LIKE ? ESCAPE '!'", [$like]);
                            });
                    });
            });
        }

        return Inertia::render('Admin/SkuConfiguration', [
            'config' => $config,
            'categories' => $skus->categories(),
            'next_sequence' => $skus->nextSequence($config),
            'totals' => [
                'products' => Product::count(),
                'missing' => Product::where(fn ($q) => $q->whereNull('sku')->orWhereRaw("TRIM(sku) = ''"))->count(),
                'unmanaged' => Product::where(fn ($q) => $q->whereNull('sku')->orWhereRaw("TRIM(sku) = ''")->orWhere('sku_managed', false))->count(),
                'managed' => Product::where('sku_managed', true)->count(),
                'manual' => Product::where(fn ($q) => $q->whereNull('source_type')->orWhere('source_type', 'manual'))->count(),
                'dropshipping' => Product::where('source_type', 'dropshipping')->count(),
            ],
            'history' => $historyQuery
                ->paginate(15, ['id', 'actor_name', 'action', 'scope', 'changed_count', 'created_at'])
                ->withQueryString(),
            'filters' => [
                'tab' => $tab,
                'cq' => trim((string) $request->query('cq', '')),
                'clevel' => $clevel,
                'cstatus' => $cstatus,
                'hq' => $hq,
                'haction' => $haction,
                'hscope' => $hscope,
                'hdate' => $hdate,
            ],
            'canEdit' => $canEdit,
            'canExecute' => $canExecute,
            'canViewCategories' => $user->hasPermission('categories.view'),
            'canViewProducts' => $user->hasPermission('products.view'),
            'canConfigureVariants' => $user->hasPermission('variant_configuration.view'),
        ]);
    }

    public function update(Request $request, SkuConfigurationService $skus)
    {
        $skus->save($skus->validate($request->all()), $request->user());
        return redirect()->route('admin.sku-configuration.index', array_filter([
            'tab' => in_array($request->input('tab'), ['format', 'prefixes'], true) ? $request->input('tab') : null,
        ]))->with('status', 'SKU configuration and category prefixes saved. Existing SKUs are unchanged.');
    }

    public function preview(Request $request, SkuConfigurationService $skus)
    {
        $data = $request->validate([
            'config' => ['required', 'array'],
            'scope' => ['required', 'in:all,missing,unmanaged'],
            'source' => ['required', 'in:all,manual,dropshipping'],
            'category_id' => ['nullable', 'integer', 'exists:categories,id'],
            'q' => ['nullable', 'string', 'max:100'],
        ]);

        // Only users permitted to edit SKU configuration may preview/persist unsaved format changes.
        $effectiveConfig = $request->user()->hasPermission('sku_configuration.edit')
            ? $skus->validate($data['config'])
            : $skus->config();

        return response()->json($skus->preview(
            $effectiveConfig,
            $data['scope'],
            $data['source'],
            $request->user(),
            isset($data['category_id']) ? (int) $data['category_id'] : null,
            $data['q'] ?? null,
        ));
    }

    public function apply(Request $request, SkuConfigurationService $skus)
    {
        $data = $request->validate(['token' => ['required', 'string', 'size:48'], 'confirm' => ['required', 'accepted']]);
        $count = $skus->apply($data['token'], $request->user());
        return redirect()->route('admin.sku-configuration.index', ['tab' => 'history'])
            ->with('status', "SKU configuration saved and {$count} existing local SKUs updated.");
    }

    public function runDetails(Request $request, int $run)
    {
        $entry = DB::table('sku_configuration_runs')
            ->where('id', $run)
            ->first(['id', 'actor_name', 'action', 'scope', 'changed_count', 'config_before', 'config_after', 'created_at']);
        abort_unless($entry !== null, 404);

        $search = trim((string) $request->query('q', ''));
        $itemsQuery = DB::table('sku_change_items')
            ->leftJoin('products', 'products.id', '=', 'sku_change_items.product_id')
            ->leftJoin('categories', 'categories.id', '=', 'products.category_id')
            ->where('sku_change_items.run_id', $run)
            ->orderBy('sku_change_items.id');

        foreach ($this->searchTokens($search) as $token) {
            $like = '%'.$this->escapeLike($token).'%';
            $itemsQuery->where(function ($q) use ($token, $like) {
                if (preg_match('/^#?(\d+)$/', $token, $match)) {
                    $q->where('sku_change_items.product_id', (int) $match[1])
                        ->orWhereRaw("LOWER(sku_change_items.new_sku) LIKE ? ESCAPE '!'", [$like]);
                } else {
                    $q->whereRaw("LOWER(sku_change_items.new_sku) LIKE ? ESCAPE '!'", [$like]);
                }
                $q->orWhereRaw("LOWER(COALESCE(sku_change_items.old_sku, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(products.name, '')) LIKE ? ESCAPE '!'", [$like])
                    ->orWhereRaw("LOWER(COALESCE(categories.name, '')) LIKE ? ESCAPE '!'", [$like]);
            });
        }

        $items = $itemsQuery->paginate(20, [
            'sku_change_items.id',
            'sku_change_items.product_id',
            'products.name as product_name',
            'categories.name as category_name',
            'sku_change_items.old_sku',
            'sku_change_items.new_sku',
        ]);

        return response()->json([
            'run' => [
                'id' => $entry->id,
                'actor_name' => $entry->actor_name,
                'action' => $entry->action,
                'scope' => $entry->scope,
                'changed_count' => (int) $entry->changed_count,
                'created_at' => $entry->created_at,
                'config_before' => json_decode((string) $entry->config_before, true) ?: null,
                'config_after' => json_decode((string) $entry->config_after, true) ?: null,
            ],
            'items' => $items->items(),
            'pagination' => [
                'current_page' => $items->currentPage(),
                'last_page' => $items->lastPage(),
                'total' => $items->total(),
            ],
        ]);
    }

    private function searchTokens(string $search): array
    {
        if ($search === '') {
            return [];
        }

        return array_values(array_filter(preg_split('/\s+/u', $search) ?: [], fn (string $token): bool => $token !== ''));
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value));
    }
}
