<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\OtpService;
use App\Support\BdPhoneValidator;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Validation\Rules\Password;
use Inertia\Inertia;

class RegisterController extends Controller
{
    public function show()
    {
        return Inertia::render('Storefront/Auth/Register');
    }

    public function store(Request $request, OtpService $otp)
    {
        $data = $request->validate([
            'name'     => ['required', 'string', 'max:120'],
            'email'    => ['required', 'email', 'max:120', 'unique:users,email'],
            'phone'    => ['nullable', 'string', 'max:40'],
            'password' => ['required', 'confirmed', Password::min(8)],
        ]);

        $normalizedPhone = isset($data['phone']) && trim((string) $data['phone']) !== ''
            ? (BdPhoneValidator::normalize((string) $data['phone']) ?: trim((string) $data['phone']))
            : null;

        $user = new User([
            'name'      => $data['name'],
            'email'     => $data['email'],
            'phone'     => $normalizedPhone,
            'password'  => $data['password'],   // hashed by the model cast
            'is_active' => ! customer_approval_required(),
        ]);
        $user->forceFill(['role' => 'customer'])->save();

        if (otp_enabled()) {
            $code = $otp->send($user->email, 'register', $user->name);
            $request->session()->put('otp_email', $user->email);
            $request->session()->put('otp_purpose', 'register');

            return redirect()->route('verify')
                ->with('status', 'We sent a verification code to your email.')
                ->with('dev_otp', (app()->environment('local') && ! app()->isProduction()) ? $code : null);
        }

        $user->forceFill(['email_verified_at' => now()])->save();

        if (customer_approval_required() && ! $user->isActive()) {
            return redirect()->route('login')
                ->with('status', 'Registration received. Your account is waiting for admin approval.');
        }

        Auth::login($user, true);

        return redirect()->route('account')->with('status', 'Welcome to your account!');
    }
}
