<?php

namespace App\Http\Controllers\Auth;

use Inertia\Inertia;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\OtpService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rules\Password;

class PasswordResetController extends Controller
{
    public function showRequest()
    {
        return Inertia::render('Storefront/Auth/ForgotPassword');
    }

    public function sendCode(Request $request, OtpService $otp)
    {
        $request->validate(['email' => ['required', 'email']]);

        $email = (string) $request->input('email');
        $user = User::where('email', $email)->first();
        $code = null;
        if ($user) {
            $code = $otp->send($user->email, 'reset', $user->name);
        }

        // Always redirect identically whether or not the email exists to prevent
        // account enumeration on password reset.
        $request->session()->put('otp_email', $user?->email ?? $email);
        $request->session()->put('otp_purpose', 'reset');

        return redirect()->route('verify')
            ->with('status', 'If an account matches that email, a password reset code has been sent.')
            ->with('dev_otp', (app()->environment('local') && ! app()->isProduction()) ? $code : null);
    }

    public function showReset(Request $request)
    {
        if (! $request->session()->has('reset_verified')) {
            return redirect()->route('password.request');
        }

        return Inertia::render('Storefront/Auth/ResetPassword', [
            'email' => $request->session()->get('reset_verified'),
        ]);
    }

    public function reset(Request $request)
    {
        $email = $request->session()->get('reset_verified');
        if (! $email) {
            return redirect()->route('password.request');
        }

        $request->validate(['password' => ['required', 'confirmed', Password::min(8)]]);

        $user = User::where('email', $email)->firstOrFail();
        $user->update(['password' => $request->input('password')]); // hashed by cast
        $request->session()->forget('reset_verified');

        Auth::login($user);

        return redirect()->route('account')->with('status', 'Your password has been updated.');
    }
}
