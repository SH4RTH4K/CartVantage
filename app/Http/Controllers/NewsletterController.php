<?php

namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class NewsletterController extends Controller
{
    public function store(Request $request)
    {
        $validated = $request->validate([
            'email' => ['required', 'email', 'max:160'],
        ]);

        $email = strtolower(trim((string) $validated['email']));

        if (Schema::hasTable('newsletter_subscribers')) {
            DB::table('newsletter_subscribers')->updateOrInsert(
                ['email' => $email],
                [
                    'ip_address' => $request->ip(),
                    'updated_at' => now(),
                    'created_at' => now(),
                ]
            );
        }

        $message = "Thanks for subscribing with {$email}.";

        if ($request->wantsJson() || $request->ajax()) {
            return response()->json([
                'ok' => true,
                'email' => $email,
                'message' => $message,
            ]);
        }

        return back()->with('status', $message);
    }
}
