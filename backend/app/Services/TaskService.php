<?php

namespace App\Services;

use App\Models\Appointment;
use App\Models\Client;
use App\Models\Task;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/** Tasks/follow-ups and appointments (port of the mock in src/services/adapters/mock/index.ts). */
final class TaskService
{
    public const PRIORITIES = ['High', 'Medium', 'Low'];

    public const CATEGORIES = ['Follow-up', 'Policy Review', 'Delivery', 'After Sales', 'Meeting', 'Admin'];

    /** Delivery is kept for older appointments; policy delivery is followed up in After Sales now. */
    public const APPOINTMENT_TYPES = ['Meeting', 'Consultation', 'Policy Review', 'Delivery'];

    /** Appointments/Meetings/Consultation: scheduled until the advisor sets what happened. */
    public const APPOINTMENT_STATUSES = ['scheduled', 'done', 'rescheduled', 'cancelled', 'no_show'];

    /** Closed: it no longer needs doing (shows as ticked off in Tasks and the Calendar). */
    public const CLOSED_STATUSES = ['done', 'cancelled', 'no_show'];

    public function __construct(private readonly User $user) {}

    public static function present(Task $t): array
    {
        $name = $t->client ? ClientService::fullName($t->client) : $t->contact_name;

        return array_filter([
            'id' => (string) $t->id,
            'title' => $t->title,
            'clientName' => $name ?: null,
            'clientId' => $t->client_id ? (string) $t->client_id : null,
            'dueDate' => $t->due_date->toDateString(),
            'dueTime' => $t->due_time ? substr($t->due_time, 0, 5) : null,
            'priority' => $t->priority,
            'status' => $t->status,
            'category' => $t->category,
        ], fn ($v) => $v !== null);
    }

    public static function presentAppointment(Appointment $a): array
    {
        return array_filter([
            'id' => (string) $a->id,
            'type' => $a->type,
            'clientName' => $a->client ? ClientService::fullName($a->client) : (string) $a->contact_name,
            'clientId' => $a->client_id ? (string) $a->client_id : null,
            'title' => $a->title,
            'date' => $a->date->toDateString(),
            'time' => $a->time ? substr((string) $a->time, 0, 5) : null,
            'detail' => $a->detail,
            'status' => $a->status ?? 'scheduled',
            'completed' => in_array($a->status, self::CLOSED_STATUSES, true),
        ], fn ($v) => $v !== null);
    }

    /** Appointments for Tasks & Follow-ups (they show next to the tasks), optionally searched; oldest first. */
    public function listAppointments(array $p): array
    {
        $q = mb_strtolower(trim((string) ($p['q'] ?? '')));

        return Appointment::ownedBy($this->user)->with('client')->orderBy('date')->orderBy('time')->get()
            ->map(fn (Appointment $a) => self::presentAppointment($a))
            ->filter(fn (array $r) => $q === '' || str_contains(mb_strtolower($r['title'].' '.$r['clientName'].' '.$r['type'].' '.($r['detail'] ?? '')), $q))
            ->values()->all();
    }

    public function findAppointment(int|string $id): Appointment
    {
        return Appointment::ownedBy($this->user)->with('client')->find($id) ?? throw (new ModelNotFoundException)->setModel(Appointment::class);
    }

    /** Ticks the appointment off (it took place), or back on (scheduled again). */
    public function setAppointmentDone(Appointment $a, bool $done): Appointment
    {
        return $this->setAppointmentStatus($a, ['status' => $done ? 'done' : 'scheduled']);
    }

    /**
     * Sets what happened: done, cancelled or no-show close it; "rescheduled" moves it to a new date (and time);
     * "scheduled" opens it again.
     */
    public function setAppointmentStatus(Appointment $a, array $in): Appointment
    {
        $status = (string) ($in['status'] ?? '');
        $e = new Errors;
        if (! in_array($status, self::APPOINTMENT_STATUSES, true)) {
            $e->add('status', 'Choose a status.');
        }
        if ($status === 'rescheduled') {
            $date = (string) ($in['date'] ?? '');
            if (! Manila::isValidDate($date)) {
                $e->add('date', 'Choose the new date.');
            } elseif (Manila::daysFromToday($date) < 0) {
                $e->add('date', 'Choose today or a future date.');
            }
            $time = (string) ($in['time'] ?? '');
            if ($time !== '' && ! preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
                $e->add('time', 'Enter a valid time.');
            }
        }
        $e->throwIfAny();
        $closed = in_array($status, self::CLOSED_STATUSES, true);
        $was = $a->status;
        $a->status = $status;
        $a->completed_at = $closed ? ($a->completed_at ?? now()) : null;
        if ($status === 'rescheduled') {
            $a->date = $in['date'];
            $a->time = ($in['time'] ?? '') !== '' ? $in['time'] : null;
        }
        $a->save();
        if ($was !== $status) {
            $label = ['done' => 'Completed', 'cancelled' => 'Cancelled', 'no_show' => 'No show', 'rescheduled' => 'Rescheduled', 'scheduled' => 'Reopened'][$status];
            ActivityFeed::push($this->user, 'task', "{$label} {$a->type}: {$a->title}", $a->client_id);
        }
        if ($status === 'done' && $a->client) {
            $a->client->update(['last_contacted_at' => Manila::today()]);
        }

        return $a;
    }

    public function find(int|string $id): Task
    {
        return Task::ownedBy($this->user)->with('client')->find($id)
            ?? throw (new ModelNotFoundException)->setModel(Task::class);
    }

    /** Links a typed name to one of the advisor's clients when it matches exactly (case-insensitive). */
    private function matchClient(?string $name): ?Client
    {
        $n = mb_strtolower(trim((string) $name));
        if ($n === '') {
            return null;
        }

        return Client::ownedBy($this->user)->whereNull('archived_at')->get()
            ->first(fn (Client $c) => mb_strtolower(ClientService::fullName($c)) === $n);
    }

    /** @return array<int, array> */
    public function list(array $p): array
    {
        $status = $p['status'] ?? 'all';
        $q = mb_strtolower(trim((string) ($p['q'] ?? '')));
        $category = $p['category'] ?? 'all';
        $priority = $p['priority'] ?? 'all';

        $rows = Task::ownedBy($this->user)->with('client')->get()
            ->filter(fn (Task $t) => $status === 'all' || ($status === 'pending' ? $t->status === 'Pending' : $t->status === 'Completed'))
            ->filter(fn (Task $t) => ! $category || $category === 'all' || $t->category === $category)
            ->filter(fn (Task $t) => ! $priority || $priority === 'all' || $t->priority === $priority)
            ->map(fn (Task $t) => self::present($t))
            ->filter(fn (array $r) => $q === '' || str_contains(mb_strtolower($r['title'].' '.($r['clientName'] ?? '')), $q))
            ->values()->all();

        usort($rows, fn ($a, $b) => $status === 'completed'
            ? strcmp($b['dueDate'], $a['dueDate'])
            : (strcmp($a['dueDate'], $b['dueDate']) ?: strcmp($a['dueTime'] ?? '99', $b['dueTime'] ?? '99')));

        return $rows;
    }

    public function create(array $in): Task
    {
        $e = new Errors;
        $title = trim((string) ($in['title'] ?? ''));
        if ($title === '') {
            $e->add('title', 'Enter a task title.');
        } elseif (mb_strlen($title) > 160) {
            $e->add('title', 'Keep it under 160 characters.');
        }
        $due = (string) ($in['dueDate'] ?? '');
        if (! Manila::isValidDate($due)) {
            $e->add('dueDate', 'Choose a due date.');
        }
        $time = $in['dueTime'] ?? null;
        if ($time && ! preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            $e->add('dueTime', 'Use a time like 14:30.');
        }
        if (! in_array($in['priority'] ?? '', self::PRIORITIES, true)) {
            $e->add('priority', 'Choose a priority.');
        }
        if (! in_array($in['category'] ?? '', self::CATEGORIES, true)) {
            $e->add('category', 'Choose a category.');
        }
        $contact = trim((string) ($in['clientName'] ?? ''));
        if (mb_strlen($contact) > 120) {
            $e->add('clientName', 'Keep it under 120 characters.');
        }
        $e->throwIfAny();

        $client = $this->matchClient($contact);
        $t = new Task(['title' => $title, 'due_date' => $due, 'due_time' => $time ?: null, 'priority' => $in['priority'], 'category' => $in['category'], 'status' => 'Pending', 'contact_name' => $client ? null : ($contact ?: null), 'client_id' => $client?->id]);
        $t->user_id = $this->user->id;
        $t->save();
        ActivityFeed::push($this->user, 'task', 'New task created: '.$t->title, $client?->id);

        return $t->load('client');
    }

    public function complete(Task $t): Task
    {
        $t->status = 'Completed';
        $t->completed_at = now();
        $t->save();
        ActivityFeed::push($this->user, 'task', 'Completed task: '.$t->title, $t->client_id);

        return $t;
    }

    public function reopen(Task $t): Task
    {
        $t->status = 'Pending';
        $t->completed_at = null;
        $t->save();

        return $t;
    }

    public function reschedule(Task $t, string $date): Task
    {
        if (! Manila::isValidDate($date) || Manila::daysFromToday($date) < 0) {
            Errors::fail('dueDate', 'Choose today or a future date.');
        }
        $t->due_date = $date;
        $t->save();

        return $t;
    }

    public function createAppointment(array $in): Appointment
    {
        $e = new Errors;
        if (! in_array($in['type'] ?? '', self::APPOINTMENT_TYPES, true)) {
            $e->add('type', 'Choose a type.');
        }
        $title = trim((string) ($in['title'] ?? ''));
        if ($title === '' || mb_strlen($title) > 160) {
            $e->add('title', 'Enter a title (up to 160 characters).');
        }
        $name = trim((string) ($in['clientName'] ?? ''));
        if ($name === '' || mb_strlen($name) > 120) {
            $e->add('clientName', 'Enter who the appointment is with.');
        }
        if (! Manila::isValidDate((string) ($in['date'] ?? ''))) {
            $e->add('date', 'Choose a date.');
        }
        $time = (string) ($in['time'] ?? '');
        if ($time !== '' && ! preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $time)) {
            $e->add('time', 'Enter a valid time.');
        }
        if (mb_strlen((string) ($in['detail'] ?? '')) > 300) {
            $e->add('detail', 'Keep it under 300 characters.');
        }
        $e->throwIfAny();
        $client = $this->matchClient($name);
        $a = new Appointment(['type' => $in['type'], 'title' => $title, 'date' => $in['date'], 'time' => $time !== '' ? $time : null, 'detail' => trim((string) ($in['detail'] ?? '')) ?: null, 'client_id' => $client?->id, 'contact_name' => $client ? null : $name]);
        $a->user_id = $this->user->id;
        $a->save();
        ActivityFeed::push($this->user, 'client', "{$a->type} scheduled with {$name}", $client?->id);

        return $a->load('client');
    }

    public function deleteAppointment(int|string $id): void
    {
        $a = $this->findAppointment($id);
        $who = $a->client_id ? ClientService::fullName($a->client) : (string) $a->contact_name;
        $a->delete();
        ActivityFeed::push($this->user, 'client', "{$a->type} with {$who} removed", $a->client_id);
    }
}
