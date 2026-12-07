<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Services\CourierManagerService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class CourierController extends Controller
{
    public function __construct(protected CourierManagerService $courierManager) {}

    /**
     * POST /admin/orders/{order}/send-to-courier
     * Push a single order to the selected courier.
     */
    public function sendToCourier(Request $request, Order $order): JsonResponse
    {
        abort_unless($request->user()?->hasPermission('orders.execute'), 403);
        $order->assertSourcingReady();
        if ($order->status === 'pending' && $order->items()->where('sourcing_required', true)->exists()) {
            throw ValidationException::withMessages(['status' => 'Confirm the sourced order before sending it to a courier.']);
        }

        // Block re-shipping already-shipped/delivered orders or dispatching cancelled orders.
        if (in_array($order->status, ['shipped', 'delivered', 'cancelled'], true)) {
            $reason = $order->status === 'cancelled'
                ? 'is cancelled and cannot be dispatched.'
                : "is already {$order->status} and cannot be re-shipped.";

            return response()->json([
                'success' => false,
                'message' => "Order {$order->order_number} {$reason}",
            ], 422);
        }

        $validated = $request->validate([
            'courier_provider' => ['required', Rule::in(CourierManagerService::providers())],
            'cod_amount' => ['required', 'numeric', 'min:0'],
            'item_weight' => ['nullable', 'numeric', 'min:0'],
            'note' => ['nullable', 'string', 'max:300'],
        ]);

        $order->loadMissing('items');

        $courier = $this->courierManager->resolve($validated['courier_provider']);

        $orderData = [
            'invoice' => $order->order_number,
            'recipient_name' => $order->customer_name,
            'recipient_phone' => $order->customer_phone,
            'recipient_address' => trim("{$order->shipping_address}, {$order->city}"),
            'cod_amount' => $validated['cod_amount'],
            'item_weight' => $validated['item_weight'] ?? 0.5,
            'item_quantity' => $order->items->sum('quantity'),
            'item_description' => $order->items->map(fn ($i) => "{$i->product_name} x{$i->quantity}")->join(', '),
            'note' => $validated['note'] ?? $order->delivery_note ?? null,
        ];

        // BUG-1: Catch courier API errors and return structured JSON instead of HTML 500
        try {
            $result = $courier->createOrder($orderData);
        } catch (\RuntimeException $e) {
            Log::warning('[Courier] createOrder failed', [
                'provider' => $validated['courier_provider'],
                'order' => $order->order_number,
                'error' => $e->getMessage(),
            ]);

            return response()->json([
                'success' => false,
                'message' => $e->getMessage(),
            ], 422);
        } catch (\Throwable $e) {
            Log::error('[Courier] Unexpected error in createOrder', [
                'provider' => $validated['courier_provider'],
                'order' => $order->order_number,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);

            return response()->json([
                'success' => false,
                'message' => 'Courier service is currently unavailable. Please try again shortly.',
            ], 503);
        }

        // Persist courier info on the order
        $order->update([
            'courier_provider' => $validated['courier_provider'],
            'courier_tracking_code' => $result['tracking_code'],
            'courier_consignment_id' => $result['consignment_id'],
            'courier_status' => $result['courier_status'],
            'status' => 'shipped',  // auto-advance order status
        ]);

        return response()->json([
            'success' => true,
            'message' => 'Order shipped successfully via '.ucfirst($validated['courier_provider']).'!',
            'tracking_code' => $result['tracking_code'],
            'courier_status' => $result['courier_status'],
        ]);
    }

    /**
     * POST /admin/orders/{order}/sync-courier-status
     * Poll the courier provider status API for an individual parcel and apply order transitions.
     */
    public function syncStatus(Request $request, Order $order)
    {
        abort_unless($request->user()?->hasPermission('orders.execute'), 403);

        $syncResult = $this->syncSingleOrderStatus($order);

        if ($request->expectsJson()) {
            return response()->json([
                'success' => $syncResult['ok'],
                'message' => $syncResult['message'],
                'courier_status' => $syncResult['courier_status'],
                'order_status' => $syncResult['order_status'],
            ], $syncResult['ok'] ? 200 : 422);
        }

        return $syncResult['ok']
            ? back()->with('status', $syncResult['message'])
            : back()->with('error', $syncResult['message']);
    }

    /**
     * POST /admin/orders/courier-bulk-sync
     * Poll courier status across multiple selected orders sequentially, skipping ineligible rows cleanly.
     */
    public function bulkSyncStatus(Request $request)
    {
        abort_unless($request->user()?->hasPermission('orders.execute'), 403);

        $data = $request->validate([
            'ids' => ['required', 'array', 'min:1', 'max:50'],
            'ids.*' => ['integer', 'exists:orders,id'],
        ]);

        $orders = Order::whereIn('id', $data['ids'])->get();
        $synced = 0;
        $skipped = 0;

        foreach ($orders as $order) {
            $syncResult = $this->syncSingleOrderStatus($order);
            if ($syncResult['ok']) {
                $synced++;
            } else {
                $skipped++;
            }
        }

        $message = "{$synced} order(s) synced with courier tracking.";
        if ($skipped > 0) {
            $message .= " {$skipped} skipped (missing tracking or unavailable).";
        }

        return back()->with('status', $message);
    }

    /**
     * POST /webhooks/courier-status
     * Receive delivery status updates from couriers (CSRF-exempt).
     */
    public function webhook(Request $request): JsonResponse
    {
        // Verify the shared webhook secret to prevent status spoofing. A missing
        // secret is tolerated only outside production so local/test webhooks remain usable.
        $secret = trim((string) config('services.courier_webhook_secret'));
        $providedToken = (string) $request->header('X-Webhook-Token');
        $secretMissingInProduction = config('app.env') === 'production' && $secret === '';
        $tokenInvalid = $secret !== '' && ! hash_equals($secret, $providedToken);

        if ($secretMissingInProduction || $tokenInvalid) {
            Log::warning('[Courier Webhook] Unauthorized request', [
                'ip' => $request->ip(),
                'token' => $request->header('X-Webhook-Token') ? '(present but wrong)' : '(missing)',
            ]);

            return response()->json(['status' => 'unauthorized'], 401);
        }

        $data = $request->all();

        // Each courier uses different field names for the tracking identifier
        $trackingCode = $data['tracking_code']
            ?? $data['consignment_id']
            ?? $data['tracking_id']
            ?? null;

        $newStatus = $data['status']
            ?? $data['delivery_status']
            ?? null;

        if (! $trackingCode || ! $newStatus) {
            return response()->json(['status' => 'ignored'], 200);
        }

        $order = DB::transaction(function () use ($trackingCode, $newStatus): ?Order {
            $order = Order::where('courier_tracking_code', $trackingCode)
                ->orWhere('courier_consignment_id', $trackingCode)
                ->lockForUpdate()
                ->first();
            if (! $order) {
                return null;
            }

            $this->applyCourierStatusUpdate($order, (string) $newStatus);

            return $order;
        });
        if (! $order) {
            return response()->json(['status' => 'not_found'], 200);
        }

        Log::info('[Courier Webhook] Status updated', [
            'order' => $order->order_number,
            'courier_status' => $newStatus,
            'order_status' => $order->status,
        ]);

        return response()->json(['status' => 'updated']);
    }

    /** @return array{ok: bool, message: string, courier_status: ?string, order_status: string} */
    private function syncSingleOrderStatus(Order $order): array
    {
        $provider = trim((string) ($order->courier_provider ?? ''));
        $trackingCode = trim((string) ($order->courier_tracking_code ?: $order->courier_consignment_id ?: ''));
        if (! in_array($provider, CourierManagerService::providers(), true) || $trackingCode === '') {
            return [
                'ok' => false,
                'message' => "Order {$order->order_number} has no supported courier tracking code.",
                'courier_status' => $order->courier_status,
                'order_status' => $order->status,
            ];
        }

        try {
            $result = $this->courierManager->resolve($provider)->checkStatus($trackingCode);
        } catch (\Throwable $e) {
            Log::warning('[Courier Sync] checkStatus failed', [
                'provider' => $provider,
                'order' => $order->order_number,
                'error' => $e->getMessage(),
            ]);

            return [
                'ok' => false,
                'message' => "Could not reach {$provider} for {$order->order_number}: {$e->getMessage()}",
                'courier_status' => $order->courier_status,
                'order_status' => $order->status,
            ];
        }

        $rawStatus = trim((string) ($result['courier_status'] ?? ''));
        if ($rawStatus === '' || strtolower($rawStatus) === 'unknown') {
            return [
                'ok' => false,
                'message' => "No tracking status returned yet for {$order->order_number}.",
                'courier_status' => $order->courier_status,
                'order_status' => $order->status,
            ];
        }

        $updated = DB::transaction(function () use ($order, $rawStatus): Order {
            $locked = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            $this->applyCourierStatusUpdate($locked, $rawStatus);

            return $locked;
        });

        return [
            'ok' => true,
            'message' => "Synced {$updated->order_number}: {$updated->courier_status} ({$updated->status}).",
            'courier_status' => $updated->courier_status,
            'order_status' => $updated->status,
        ];
    }

    private function applyCourierStatusUpdate(Order $order, string $newStatus): ?string
    {
        $normalized = preg_replace('/\s+/', ' ', str_replace(['_', '-'], ' ', strtolower(trim($newStatus)))) ?? '';

        $statusMap = [
            'delivered' => 'delivered',
            'cancelled' => 'cancelled',
            'cancel' => 'cancelled',
            'pickup cancelled' => 'cancelled',
            'delivery failed' => 'cancelled',
            'return' => 'cancelled',
            'returned' => 'cancelled',
            'return to courier hub' => 'cancelled',
            'return to merchant' => 'cancelled',
        ];

        $updates = ['courier_status' => $newStatus];
        $mapped = $statusMap[$normalized] ?? null;
        if ($mapped !== null) {
            try {
                if ($mapped === 'cancelled' && $order->status !== 'cancelled') {
                    $order->restoreStock();
                    $order->releaseCoupon();
                }
                $updates['status'] = $mapped;
            } catch (ValidationException $e) {
                Log::warning('[Courier Status] Blocked transition on guarded order', [
                    'order' => $order->order_number,
                    'target' => $mapped,
                    'error' => $e->getMessage(),
                ]);
                unset($updates['status']);
                $mapped = null;
            }
        }

        $order->update($updates);

        return $mapped;
    }
}
