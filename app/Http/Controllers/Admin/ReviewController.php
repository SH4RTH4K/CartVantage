<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Product;
use App\Models\ProductReview;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class ReviewController extends Controller
{
    public function index(Request $request)
    {
        $data = $request->validate([
            'q' => ['nullable', 'string', 'max:200'],
            'status' => ['nullable', 'string'],
            'rating' => ['nullable', Rule::in(['1', '2', '3', '4', '5', 'low', 1, 2, 3, 4, 5])],
            'purchase' => ['nullable', 'string'],
            'date_filter' => ['nullable', 'string'],
            'product_id' => ['nullable', 'integer', 'min:1'],
            'sort' => ['nullable', 'string'],
            'per_page' => ['nullable', 'integer'],
        ]);

        $ratingFilter = (string) ($data['rating'] ?? '');
        $productId = (int) ($data['product_id'] ?? 0);

        $filters = [
            'q' => trim((string) ($data['q'] ?? '')),
            'status' => in_array($data['status'] ?? '', ['pending', 'approved', 'rejected', 'all'], true) ? $data['status'] : 'pending',
            'rating' => $ratingFilter === 'low' || in_array($ratingFilter, ['1', '2', '3', '4', '5'], true) ? $ratingFilter : '',
            'purchase' => in_array($data['purchase'] ?? '', ['verified', 'unverified'], true) ? $data['purchase'] : '',
            'date_filter' => in_array($data['date_filter'] ?? '', ['today', '7d', '30d', 'older_30d'], true) ? $data['date_filter'] : '',
            'product_id' => $productId > 0 ? $productId : '',
            'sort' => in_array($data['sort'] ?? '', ['newest', 'oldest', 'lowest', 'highest'], true) ? $data['sort'] : 'newest',
            'per_page' => in_array((int) ($data['per_page'] ?? 20), [20, 50, 100], true) ? (int) ($data['per_page'] ?? 20) : 20,
        ];

        $query = ProductReview::query();

        if ($filters['q'] !== '') {
            $tokens = preg_split('/\s+/', $filters['q'], -1, PREG_SPLIT_NO_EMPTY) ?: [];
            foreach ($tokens as $term) {
                $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $term);
                $pattern = '%'.$escaped.'%';

                $query->where(function ($sub) use ($term, $pattern): void {
                    $sub->whereRaw("author_name LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("author_email LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("title LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereRaw("body LIKE ? ESCAPE '!'", [$pattern])
                        ->orWhereHas('product', function ($p) use ($pattern): void {
                            $p->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("sku LIKE ? ESCAPE '!'", [$pattern]);
                        })
                        ->orWhereHas('user', function ($u) use ($pattern): void {
                            $u->whereRaw("name LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("email LIKE ? ESCAPE '!'", [$pattern])
                                ->orWhereRaw("phone LIKE ? ESCAPE '!'", [$pattern]);
                        });
                    if (preg_match('/^#?(\d+)$/', $term, $idMatch)) {
                        $sub->orWhere('id', (int) $idMatch[1]);
                    }
                });
            }
        }

        if ($filters['rating'] === 'low') {
            $query->whereIn('rating', [1, 2]);
        } elseif ($filters['rating'] !== '') {
            $query->where('rating', (int) $filters['rating']);
        }

        if ($filters['purchase'] !== '') {
            $query->where('is_verified_purchase', $filters['purchase'] === 'verified');
        }

        if ($filters['product_id'] !== '') {
            $query->where('product_id', (int) $filters['product_id']);
        }

        match ($filters['date_filter']) {
            'today' => $query->where('created_at', '>=', now('Asia/Dhaka')->startOfDay()->utc()->toDateTimeString()),
            '7d' => $query->where('created_at', '>=', now('Asia/Dhaka')->subDays(7)->startOfDay()->utc()->toDateTimeString()),
            '30d' => $query->where('created_at', '>=', now('Asia/Dhaka')->subDays(30)->startOfDay()->utc()->toDateTimeString()),
            'older_30d' => $query->where('created_at', '<', now('Asia/Dhaka')->subDays(30)->startOfDay()->utc()->toDateTimeString()),
            default => null,
        };

        $counts = array_fill_keys(['pending', 'approved', 'rejected', 'all'], 0);
        foreach ((clone $query)->selectRaw('status, COUNT(*) AS aggregate')->groupBy('status')->get() as $group) {
            $counts[$group->status] = (int) $group->aggregate;
            $counts['all'] += (int) $group->aggregate;
        }

        if ($filters['status'] !== 'all') {
            $query->where('status', $filters['status']);
        }

        $sevenDaysAgo = now('Asia/Dhaka')->subDays(7)->startOfDay()->utc()->toDateTimeString();
        $summaryAgg = (clone $query)
            ->selectRaw('COUNT(*) AS total')
            ->selectRaw('COALESCE(AVG(rating), 0) AS avg_rating')
            ->selectRaw('SUM(CASE WHEN is_verified_purchase = 1 THEN 1 ELSE 0 END) AS verified_count')
            ->selectRaw('SUM(CASE WHEN rating <= 2 THEN 1 ELSE 0 END) AS low_rating_count')
            ->selectRaw('SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS recent_7d', [$sevenDaysAgo])
            ->first();

        $reviewSummary = [
            'total' => (int) ($summaryAgg->total ?? 0),
            'avg_rating' => round((float) ($summaryAgg->avg_rating ?? 0), 1),
            'verified_count' => (int) ($summaryAgg->verified_count ?? 0),
            'low_rating_count' => (int) ($summaryAgg->low_rating_count ?? 0),
            'recent_7d' => (int) ($summaryAgg->recent_7d ?? 0),
        ];

        match ($filters['sort']) {
            'oldest' => $query->oldest('created_at')->orderBy('id'),
            'lowest' => $query->orderBy('rating')->latest('id'),
            'highest' => $query->orderByDesc('rating')->latest('id'),
            default => $query->latest('created_at')->latest('id'),
        };

        $user = $request->user();
        $productFilter = $filters['product_id'] !== ''
            ? Product::find((int) $filters['product_id'])?->only(['id', 'name', 'sku'])
            : null;

        return Inertia::render('Admin/Reviews/Index', [
            'reviews' => $query->with(['product.images', 'user'])->paginate($filters['per_page'])->withQueryString()->through(fn ($review) => [
                'id' => $review->id,
                'user_id' => $review->user_id,
                'author_name' => $review->author_name ?: $review->user?->name,
                'author_email' => $review->author_email ?: $review->user?->email,
                'rating' => $review->rating,
                'title' => $review->title,
                'body' => $review->body,
                'status' => $review->status,
                'is_verified_purchase' => $review->is_verified_purchase,
                'created_at_formatted' => $review->created_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
                'approved_at_formatted' => $review->approved_at?->setTimezone('Asia/Dhaka')->format('d M Y, h:i A'),
                'product' => $review->product ? [
                    'id' => $review->product->id,
                    'name' => $review->product->name,
                    'sku' => $review->product->sku,
                    'url_key' => $review->product->is_published ? $review->product->url_key : null,
                    'image_url' => $review->product->imageUrl(),
                ] : null,
            ]),
            'filters' => $filters,
            'status' => $filters['status'],
            'q' => $filters['q'],
            'counts' => $counts,
            'reviewSummary' => $reviewSummary,
            'productFilter' => $productFilter,
            'canExecute' => $user?->hasPermission('reviews.execute') ?? false,
            'canDelete' => $user?->hasPermission('reviews.delete') ?? false,
            'canViewProducts' => $user?->hasPermission('products.view') ?? false,
            'canViewCustomers' => $user?->hasPermission('customers.view') ?? false,
        ]);
    }

    public function approve(ProductReview $review)
    {
        $review->approve();

        return back()->with('status', 'Review approved.');
    }

    public function reject(ProductReview $review)
    {
        $review->reject();

        return back()->with('status', 'Review rejected.');
    }

    public function destroy(ProductReview $review)
    {
        DB::transaction(function () use ($review): void {
            $product = $review->product;
            $review->delete();
            $product?->recalculateRatingFromReviews();
        });

        return back()->with('status', 'Review deleted.');
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:100'],
            'ids.*' => ['integer', 'distinct', 'exists:product_reviews,id'],
            'bulk_action' => ['required', 'in:approve,reject,delete'],
        ]);

        $reviews = ProductReview::whereIn('id', $data['ids'])->get();
        $affectedProductIds = $reviews->pluck('product_id')->filter()->unique()->values()->all();
        $count = $reviews->count();

        DB::transaction(function () use ($reviews, $data, $affectedProductIds): void {
            if ($data['bulk_action'] === 'approve') {
                foreach ($reviews as $review) {
                    $review->approve(false);
                }
            } elseif ($data['bulk_action'] === 'reject') {
                foreach ($reviews as $review) {
                    $review->reject(false);
                }
            } else {
                ProductReview::whereIn('id', $reviews->pluck('id')->all())->delete();
            }

            if ($affectedProductIds !== []) {
                Product::whereIn('id', $affectedProductIds)->get()->each->recalculateRatingFromReviews();
            }
        });

        $label = match ($data['bulk_action']) {
            'approve' => 'approved',
            'reject' => 'rejected',
            default => 'deleted',
        };

        return back()->with('status', "{$count} review(s) {$label}.");
    }
}
