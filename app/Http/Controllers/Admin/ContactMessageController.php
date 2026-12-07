<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ContactMessage;
use App\Models\ContactMessageValue;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Inertia\Inertia;

class ContactMessageController extends Controller
{
    public function index(Request $request)
    {
        $status = (string) $request->input('status', 'new');
        if (! in_array($status, ['new', 'read', 'archived', 'all'], true)) {
            $status = 'new';
        }

        $attachment = (string) $request->input('attachment', 'all');
        if (! in_array($attachment, ['all', 'with_files', 'without_files'], true)) {
            $attachment = 'all';
        }

        $period = (string) $request->input('period', 'all');
        if (! in_array($period, ['all', 'today', '7d', '30d'], true)) {
            $period = 'all';
        }

        $sort = (string) $request->input('sort', 'newest');
        if (! in_array($sort, ['newest', 'oldest', 'unread_first', 'name_asc'], true)) {
            $sort = 'newest';
        }

        $perPage = (int) $request->input('per_page', 20);
        if (! in_array($perPage, [20, 40, 60], true)) {
            $perPage = 20;
        }

        $query = ContactMessage::with('values');

        if ($status !== 'all') {
            $query->where('status', $status);
        }

        if ($attachment === 'with_files') {
            $query->whereHas('values', fn ($q) => $q->whereNotNull('file_path')->where('file_path', '!=', ''));
        } elseif ($attachment === 'without_files') {
            $query->whereDoesntHave('values', fn ($q) => $q->whereNotNull('file_path')->where('file_path', '!=', ''));
        }

        if ($period === 'today') {
            $query->where('created_at', '>=', now()->startOfDay());
        } elseif ($period === '7d') {
            $query->where('created_at', '>=', now()->subDays(7));
        } elseif ($period === '30d') {
            $query->where('created_at', '>=', now()->subDays(30));
        }

        $term = trim((string) $request->input('q', ''));
        if ($term !== '') {
            $tokens = array_values(array_filter(preg_split('/\s+/', $term) ?: [], fn ($t) => $t !== ''));
            foreach ($tokens as $token) {
                if (preg_match('/^#(\d+)$/', $token, $m)) {
                    $query->where('id', (int) $m[1]);
                    continue;
                }

                $escaped = str_replace(['!', '%', '_'], ['!!', '!%', '!_'], $token);
                $like = "%{$escaped}%";
                $query->where(function ($q) use ($like) {
                    $q->whereRaw("name LIKE ? ESCAPE '!'", [$like])
                        ->orWhereRaw("email LIKE ? ESCAPE '!'", [$like])
                        ->orWhereRaw("phone LIKE ? ESCAPE '!'", [$like])
                        ->orWhereRaw("subject LIKE ? ESCAPE '!'", [$like])
                        ->orWhereRaw("ip_address LIKE ? ESCAPE '!'", [$like])
                        ->orWhereHas('values', function ($vq) use ($like) {
                            $vq->whereRaw("value LIKE ? ESCAPE '!'", [$like]);
                        });
                });
            }
        }

        match ($sort) {
            'oldest'       => $query->orderBy('created_at')->orderBy('id'),
            'unread_first' => $query->orderByRaw("CASE WHEN status = 'new' THEN 0 WHEN status = 'read' THEN 1 ELSE 2 END ASC")
                ->orderByDesc('created_at')
                ->orderByDesc('id'),
            'name_asc'     => $query->orderBy('name')->orderByDesc('id'),
            default        => $query->orderByDesc('created_at')->orderByDesc('id'),
        };

        $counts = [
            'new'        => ContactMessage::where('status', ContactMessage::STATUS_NEW)->count(),
            'read'       => ContactMessage::where('status', ContactMessage::STATUS_READ)->count(),
            'archived'   => ContactMessage::where('status', ContactMessage::STATUS_ARCHIVED)->count(),
            'all'        => ContactMessage::count(),
            'with_files' => ContactMessage::whereHas('values', fn ($q) => $q->whereNotNull('file_path')->where('file_path', '!=', ''))->count(),
        ];

        $messages = $query->paginate($perPage)->withQueryString()->through(function (ContactMessage $msg) {
            return [
                'id'                => $msg->id,
                'status'            => $msg->status,
                'name'              => $msg->name,
                'email'             => $msg->email,
                'phone'             => $msg->phone,
                'subject'           => $msg->subject,
                'display_subject'   => $msg->displaySubject(),
                'message_preview'   => $msg->messagePreview(),
                'attachments_count' => $msg->attachmentCount(),
                'ip_address'        => $msg->ip_address,
                'read_at'           => $msg->read_at,
                'created_at'        => $msg->created_at,
            ];
        });

        $user = $request->user();

        return Inertia::render('Admin/Messages/Index', [
            'messages' => $messages,
            'status'   => $status,
            'q'        => $term,
            'filters'  => [
                'status'     => $status,
                'q'          => $term,
                'attachment' => $attachment,
                'period'     => $period,
                'sort'       => $sort,
                'per_page'   => $perPage,
            ],
            'counts'           => $counts,
            'canEdit'          => $user->hasPermission('messages.edit'),
            'canDelete'        => $user->hasPermission('messages.delete'),
            'canManageFields'  => $user->hasPermission('contact_fields.view'),
            'canViewOrders'    => $user->hasPermission('orders.view'),
            'canViewCustomers' => $user->hasPermission('customers.view'),
        ]);
    }

    public function show(Request $request, ContactMessage $contact_message)
    {
        $user = $request->user();
        $contact_message->load('values');
        if ($user->hasPermission('messages.edit')) {
            $contact_message->markRead();
        }

        $fresh = $contact_message->fresh('values');
        $messageField = $fresh->values->firstWhere('field_key', 'message');

        return Inertia::render('Admin/Messages/Show', [
            'message' => [
                'id'              => $fresh->id,
                'status'          => $fresh->status,
                'name'            => $fresh->name,
                'email'           => $fresh->email,
                'phone'           => $fresh->phone,
                'subject'         => $fresh->subject,
                'display_subject' => $fresh->displaySubject(),
                'message_body'    => trim((string) ($messageField?->value ?? '')),
                'ip_address'      => $fresh->ip_address,
                'user_agent'      => $fresh->user_agent,
                'read_at'         => $fresh->read_at,
                'created_at'      => $fresh->created_at,
                'values'          => $fresh->values->map(fn (ContactMessageValue $val) => [
                    'id'            => $val->id,
                    'field_key'     => $val->field_key,
                    'field_label'   => $val->field_label,
                    'field_type'    => $val->field_type,
                    'value'         => $val->value,
                    'display_value' => $val->displayValue(),
                    'file_path'     => $val->file_path,
                    'file_name'     => $val->file_name,
                    'file_url'      => $val->fileUrl(),
                    'is_file'       => $val->isFile(),
                    'is_image'      => $val->isImage(),
                ])->values(),
            ],
            'canEdit'          => $user->hasPermission('messages.edit'),
            'canDelete'        => $user->hasPermission('messages.delete'),
            'canViewMessages'  => $user->hasPermission('messages.view'),
            'canViewOrders'    => $user->hasPermission('orders.view'),
            'canViewCustomers' => $user->hasPermission('customers.view'),
        ]);
    }

    public function markRead(ContactMessage $contact_message)
    {
        $contact_message->markRead();

        return back()->with('status', 'Marked as read.');
    }

    public function markUnread(ContactMessage $contact_message)
    {
        $contact_message->markUnread();

        return back()->with('status', 'Marked as unread.');
    }

    public function archive(ContactMessage $contact_message)
    {
        $contact_message->archive();

        return back()->with('status', 'Message archived.');
    }

    public function unarchive(ContactMessage $contact_message)
    {
        $contact_message->unarchive();

        return back()->with('status', 'Message restored from archive.');
    }

    public function destroy(ContactMessage $contact_message)
    {
        $contact_message->load('values');
        $paths = $this->collectUploadPaths($contact_message);

        DB::transaction(function () use ($contact_message) {
            $contact_message->delete();
        });

        $this->unlinkUploadPaths($paths);

        return redirect()->route('admin.contact-messages.index')->with('status', 'Message deleted.');
    }

    public function bulk(Request $request)
    {
        $data = $request->validate([
            'ids'         => ['required', 'array', 'min:1', 'max:200'],
            'ids.*'       => ['integer', 'distinct', 'exists:contact_messages,id'],
            'bulk_action' => ['required', 'in:new,read,archive,unarchive,delete'],
        ]);

        $pathsToDelete = [];
        $count = DB::transaction(function () use ($data, &$pathsToDelete) {
            $query = ContactMessage::whereIn('id', $data['ids']);
            if ($data['bulk_action'] === 'delete') {
                $query->with('values');
            }

            $messages = $query->get();
            $affected = 0;

            foreach ($messages as $message) {
                match ($data['bulk_action']) {
                    'new'       => $message->markUnread(),
                    'read'      => $message->markRead(),
                    'archive'   => $message->archive(),
                    'unarchive' => $message->unarchive(),
                    'delete'    => (function () use ($message, &$pathsToDelete) {
                        array_push($pathsToDelete, ...$this->collectUploadPaths($message));
                        $message->delete();
                    })(),
                };
                $affected++;
            }

            return $affected;
        });

        $this->unlinkUploadPaths($pathsToDelete);

        $label = match ($data['bulk_action']) {
            'new'       => 'marked as unread',
            'read'      => 'marked as read',
            'archive'   => 'archived',
            'unarchive' => 'restored from archive',
            default     => 'deleted',
        };

        return back()->with('status', "{$count} message(s) {$label}.");
    }

    /** @return list<string> */
    private function collectUploadPaths(ContactMessage $message): array
    {
        $paths = [];
        foreach ($message->values as $value) {
            $path = (string) ($value->file_path ?? '');
            if ($path !== '' && str_starts_with($path, 'uploads/') && ! str_contains($path, '..')) {
                $paths[] = $path;
            }
        }

        return $paths;
    }

    /** @param list<string> $paths */
    private function unlinkUploadPaths(array $paths): void
    {
        foreach ($paths as $path) {
            $full = public_path($path);
            if (is_file($full)) {
                @unlink($full);
            }
        }
    }
}
