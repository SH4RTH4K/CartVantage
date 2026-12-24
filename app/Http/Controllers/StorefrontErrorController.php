<?php

namespace App\Http\Controllers;

use App\Services\StorefrontNotFoundService;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class StorefrontErrorController extends Controller
{
    public function __invoke(Request $request, StorefrontNotFoundService $notFoundService): Response
    {
        if (! $notFoundService->shouldRenderStorefrontNotFound($request)) {
            abort(404);
        }

        return $notFoundService->render($request);
    }
}
