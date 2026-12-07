<?php

namespace App\Http\Controllers;

use App\Models\Order;
use App\Support\BdPhoneValidator;
use App\Support\CustomerOrderPayload;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;

class AccountController extends Controller
{
    public function index()
    {
        $user = Auth::user();

        $orders = Order::query()
            ->with(['items.product.images'])
            ->where('user_id', $user->id)
            ->latest()
            ->get()
            ->map(fn (Order $order): array => CustomerOrderPayload::from($order));

        return Inertia::render('Storefront/Account/Index', compact('user', 'orders'));
    }

    public function showOrder(Order $order)
    {
        $this->authorizeOrder($order);
        $order->load(['items.product.images']);

        return Inertia::render('Storefront/Account/Show', ['order' => CustomerOrderPayload::from($order)]);
    }

    public function cancelOrder(Request $request, Order $order)
    {
        $this->authorizeOrder($order);

        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:250'],
        ]);

        DB::transaction(function () use ($order, $data): void {
            $locked = Order::whereKey($order->id)->lockForUpdate()->firstOrFail();

            if ((int) $locked->user_id !== (int) Auth::id()) {
                abort(403);
            }

            if (! $locked->canBeCancelledByCustomer()) {
                throw ValidationException::withMessages([
                    'order' => 'Only pending orders before courier dispatch can be cancelled.',
                ]);
            }

            if ($locked->shouldRestoreStockOnCancel()) {
                $locked->restoreStock();
            }

            $locked->releaseCoupon();

            $reason = trim((string) ($data['reason'] ?? ''));
            $auditNote = 'Customer cancelled order on ' . now()->format('d M Y H:i')
                . ($reason !== '' ? ': ' . $reason : '.');
            $internalNote = trim(implode("\n", array_filter([$locked->internal_note, $auditNote])));

            $locked->update([
                'status' => 'cancelled',
                'internal_note' => $internalNote,
            ]);
        });

        return back()->with('status', 'Order #' . $order->order_number . ' has been cancelled.');
    }

    private function authorizeOrder(Order $order): void
    {
        $user = Auth::user();

        $owns = $user !== null
            && $order->user_id !== null
            && (int) $order->user_id === (int) $user->id;

        abort_unless($owns, 403);
    }

    public function updateProfile(Request $request)
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120'],
            'phone' => ['nullable', 'string', 'max:40'],
            'address' => ['nullable', 'string', 'max:255'],
            'city' => ['nullable', 'string', 'max:80'],
            'postal_code' => ['nullable', 'string', 'max:20'],
        ]);

        if (isset($data['phone']) && trim((string) $data['phone']) !== '') {
            $data['phone'] = BdPhoneValidator::normalize((string) $data['phone']) ?: trim((string) $data['phone']);
        } else {
            $data['phone'] = null;
        }

        Auth::user()->update($data);

        return back()->with('status', 'Profile updated.');
    }

    public function updatePassword(Request $request)
    {
        $request->validate([
            'current_password' => ['required', 'current_password'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        Auth::user()->update(['password' => $request->input('password')]);

        return back()->with('status', 'Password changed.');
    }
}
