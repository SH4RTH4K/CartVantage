@include('errors.layout', [
    'defaultStatus' => 401,
    'defaultBadge' => 'Unauthorized',
    'defaultHeadline' => 'Sign in required to continue',
    'defaultMessage' => 'Please sign in to access this page.',
    'defaultActionMode' => 'login',
    'defaultCtaLabel' => 'Sign In Now',
    'defaultSeconds' => 5,
])
