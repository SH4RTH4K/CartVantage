@include('errors.layout', [
    'defaultStatus' => 500,
    'defaultBadge' => 'Server Error',
    'defaultHeadline' => 'Something went wrong on our side',
    'defaultMessage' => 'We encountered an unexpected server issue. Please return home or try again shortly.',
    'defaultActionMode' => 'home',
    'defaultCtaLabel' => 'Go to Home Now',
    'defaultSeconds' => 10,
])
