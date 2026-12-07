<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ContactFormField;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class ContactFormFieldController extends Controller
{
    private const CORE_KEYS = ['name', 'email', 'message'];
    private const SORTS = ['position_asc', 'newest', 'label_asc'];

    public function index(Request $request)
    {
        $search = trim((string) $request->input('q', ''));
        $status = (string) $request->input('status', 'all');
        $type = (string) $request->input('type', 'all');
        $required = (string) $request->input('required', 'all');
        $origin = (string) $request->input('origin', 'all');
        $sort = in_array($request->input('sort', ''), self::SORTS, true)
            ? (string) $request->input('sort')
            : 'position_asc';

        $status = in_array($status, ['all', 'active', 'hidden'], true) ? $status : 'all';
        $type = ($type === 'all' || array_key_exists($type, ContactFormField::TYPES)) ? $type : 'all';
        $required = in_array($required, ['all', 'required', 'optional'], true) ? $required : 'all';
        $origin = in_array($origin, ['all', 'system', 'custom'], true) ? $origin : 'all';

        $tokens = $search !== '' ? (preg_split('/\s+/u', $search, 20, PREG_SPLIT_NO_EMPTY) ?: []) : [];

        $query = ContactFormField::query()
            ->when($status === 'active', fn ($q) => $q->where('is_active', true))
            ->when($status === 'hidden', fn ($q) => $q->where('is_active', false))
            ->when($type !== 'all', fn ($q) => $q->where('type', $type))
            ->when($required === 'required', fn ($q) => $q->where('is_required', true))
            ->when($required === 'optional', fn ($q) => $q->where('is_required', false))
            ->when($origin === 'system', fn ($q) => $q->where('is_system', true))
            ->when($origin === 'custom', fn ($q) => $q->where('is_system', false))
            ->when($tokens !== [], function ($q) use ($tokens) {
                foreach ($tokens as $token) {
                    $like = '%' . $this->escapeLike($token) . '%';
                    $q->where(function ($inner) use ($token, $like) {
                        if (preg_match('/^#?(\d+)$/', $token, $m)) {
                            $inner->where('id', (int) $m[1])
                                ->orWhereRaw("LOWER(COALESCE(label, '')) LIKE ? ESCAPE '!'", [$like]);
                        } else {
                            $inner->whereRaw("LOWER(COALESCE(label, '')) LIKE ? ESCAPE '!'", [$like]);
                        }
                        $inner->orWhereRaw("LOWER(COALESCE(contact_form_fields.key, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(type, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(placeholder, '')) LIKE ? ESCAPE '!'", [$like])
                            ->orWhereRaw("LOWER(COALESCE(help_text, '')) LIKE ? ESCAPE '!'", [$like]);
                    });
                }
            });

        match ($sort) {
            'newest'    => $query->orderByDesc('id'),
            'label_asc' => $query->orderByRaw("LOWER(COALESCE(label, '')) ASC")->orderBy('id'),
            default     => $query->orderBy('position')->orderBy('id'),
        };

        $fields = $query->get();

        $summary = [
            'total'    => ContactFormField::count(),
            'active'   => ContactFormField::where('is_active', true)->count(),
            'hidden'   => ContactFormField::where('is_active', false)->count(),
            'required' => ContactFormField::where('is_required', true)->count(),
            'custom'   => ContactFormField::where('is_system', false)->count(),
            'system'   => ContactFormField::where('is_system', true)->count(),
        ];

        $user = $request->user();

        return Inertia::render('Admin/ContactFields/Index', [
            'fields'          => $fields,
            'types'           => ContactFormField::TYPES,
            'summary'         => $summary,
            'q'               => $search,
            'filters'         => [
                'q'        => $search,
                'status'   => $status,
                'type'     => $type,
                'required' => $required,
                'origin'   => $origin,
                'sort'     => $sort,
            ],
            'canAdd'          => $user->hasPermission('contact_fields.add'),
            'canEdit'         => $user->hasPermission('contact_fields.edit'),
            'canDelete'       => $user->hasPermission('contact_fields.delete'),
            'canViewMessages' => $user->hasPermission('messages.view'),
        ]);
    }

    public function create(Request $request)
    {
        $user = $request->user();

        return Inertia::render('Admin/ContactFields/Form', [
            'field'           => new ContactFormField([
                'type'        => 'text',
                'is_required' => false,
                'is_active'   => true,
                'position'    => (int) ContactFormField::max('position') + 1,
                'max_size_kb' => 4096,
                'accept'      => ContactFormField::DEFAULT_FILE_ACCEPT,
            ]),
            'types'           => ContactFormField::TYPES,
            'canDelete'       => $user->hasPermission('contact_fields.delete'),
            'canViewFields'   => $user->hasPermission('contact_fields.view'),
        ]);
    }

    public function store(Request $request)
    {
        $data = $this->validateData($request);
        unset($data['options_text']);
        $data['key'] = ContactFormField::uniqueKey($data['label']);
        $data['is_system'] = false;
        $data['is_active'] = $request->boolean('is_active', true);
        $data['is_required'] = $request->boolean('is_required');
        $data['options'] = $this->parseOptions($request, $data['type']);

        ContactFormField::create($data);

        return redirect()->route('admin.contact-fields.index')->with('status', 'Field added to the contact form.');
    }

    public function edit(Request $request, ContactFormField $contact_field)
    {
        $user = $request->user();

        return Inertia::render('Admin/ContactFields/Form', [
            'field'           => $contact_field,
            'types'           => ContactFormField::TYPES,
            'canDelete'       => $user->hasPermission('contact_fields.delete'),
            'canViewFields'   => $user->hasPermission('contact_fields.view'),
        ]);
    }

    public function update(Request $request, ContactFormField $contact_field)
    {
        $data = $this->validateData($request, $contact_field);
        unset($data['options_text']);
        $data['is_active'] = $request->boolean('is_active', true);
        $data['is_required'] = $request->boolean('is_required');
        $effectiveType = $contact_field->is_system ? $contact_field->type : ($data['type'] ?? $contact_field->type);
        $data['options'] = $this->parseOptions($request, $effectiveType);

        // System fields keep their key and type; core inbox fields always remain active & required.
        if ($contact_field->is_system) {
            unset($data['type']);
            if (in_array($contact_field->key, self::CORE_KEYS, true)) {
                $data['is_required'] = true;
                $data['is_active'] = true;
            }
        }

        $contact_field->update($data);

        return redirect()->route('admin.contact-fields.index')->with('status', 'Field updated.');
    }

    public function destroy(ContactFormField $contact_field)
    {
        if ($contact_field->is_system) {
            return back()->withErrors(['contact_field' => 'Default fields cannot be deleted. You can deactivate optional ones instead.']);
        }

        $contact_field->delete();

        return redirect()->route('admin.contact-fields.index')->with('status', 'Extra field removed.');
    }

    public function toggle(ContactFormField $contact_field)
    {
        if ($contact_field->is_system && in_array($contact_field->key, self::CORE_KEYS, true) && $contact_field->is_active) {
            return back()->withErrors(['contact_field' => 'Name, Email, and Message stay active by default.']);
        }

        $contact_field->update(['is_active' => ! $contact_field->is_active]);

        return back()->with('status', $contact_field->is_active ? 'Field is now visible on the form.' : 'Field hidden from the form.');
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids'         => ['required', 'array', 'min:1', 'max:200'],
            'ids.*'       => ['integer', 'distinct', 'exists:contact_form_fields,id'],
            'bulk_action' => ['required', 'in:activate,deactivate,delete'],
        ]);

        $ids = $data['ids'];

        if ($data['bulk_action'] === 'activate') {
            $updated = DB::transaction(fn () => ContactFormField::whereIn('id', $ids)->update(['is_active' => true]));

            return back()->with('status', "{$updated} field(s) activated.");
        }

        if ($data['bulk_action'] === 'deactivate') {
            $coreIds = ContactFormField::whereIn('id', $ids)
                ->where('is_system', true)
                ->whereIn('key', self::CORE_KEYS)
                ->pluck('id')
                ->all();
            $targetIds = array_values(array_diff($ids, $coreIds));

            if ($targetIds === []) {
                return back()->withErrors(['contact_field' => 'Name, Email, and Message stay active by default.']);
            }

            $updated = DB::transaction(fn () => ContactFormField::whereIn('id', $targetIds)->update(['is_active' => false]));

            return back()->with('status', "{$updated} field(s) hidden from the form.");
        }

        $targetIds = ContactFormField::whereIn('id', $ids)->where('is_system', false)->pluck('id')->all();
        if ($targetIds === []) {
            return back()->withErrors(['contact_field' => 'Default system fields cannot be deleted.']);
        }

        $deleted = DB::transaction(fn () => ContactFormField::whereIn('id', $targetIds)->delete());

        return back()->with('status', "{$deleted} custom field(s) removed.");
    }

    private function validateData(Request $request, ?ContactFormField $field = null): array
    {
        $types = array_keys(ContactFormField::TYPES);
        $effectiveType = ($field && $field->is_system)
            ? $field->type
            : (string) $request->input('type', '');

        return $request->validate([
            'label'        => ['required', 'string', 'max:120'],
            'type'         => ['required', Rule::in($types)],
            'placeholder'  => ['nullable', 'string', 'max:180'],
            'help_text'    => ['nullable', 'string', 'max:255'],
            'position'     => ['nullable', 'integer', 'min:0'],
            'accept'       => [
                'nullable',
                'string',
                'max:120',
                function (string $attribute, mixed $value, \Closure $fail) use ($effectiveType): void {
                    if ($effectiveType === 'file' && ! ContactFormField::hasValidAcceptSpec(is_string($value) ? $value : null)) {
                        $fail('Contact file uploads only support image formats (.jpg, .jpeg, .png, .gif, .webp).');
                    }
                },
            ],
            'max_size_kb'  => ['nullable', 'integer', 'min:64', 'max:10240'],
            'options_text' => [
                Rule::requiredIf(fn () => $effectiveType === 'select'),
                'nullable',
                'string',
                'max:2000',
                function (string $attribute, mixed $value, \Closure $fail) use ($effectiveType): void {
                    if ($effectiveType === 'select') {
                        $lines = preg_split('/\r\n|\r|\n/', (string) ($value ?? '')) ?: [];
                        $opts = array_values(array_filter(array_map('trim', $lines)));
                        if ($opts === []) {
                            $fail('Add at least one option line for a dropdown field.');
                        }
                    }
                },
            ],
        ]);
    }

    private function parseOptions(Request $request, string $type): ?array
    {
        if ($type !== 'select') {
            return null;
        }

        $lines = preg_split('/\r\n|\r|\n/', (string) $request->input('options_text', '')) ?: [];
        $opts = array_values(array_filter(array_map('trim', $lines)));

        return $opts ?: null;
    }

    private function escapeLike(string $value): string
    {
        return str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($value));
    }
}
