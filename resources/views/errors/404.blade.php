@include('errors.layout', [
    'defaultStatus' => 404,
    'defaultBadge' => 'Not Found',
    'defaultHeadline' => 'Oops! That link could not be found',
    'defaultMessage' => 'The link you followed may have expired, been moved, or removed.',
    'defaultActionMode' => $actionMode ?? 'home',
    'defaultAutoRedirect' => true,
    'defaultSeconds' => 6,
    'showSearch' => $showSearch ?? true,
])
