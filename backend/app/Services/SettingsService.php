<?php

namespace App\Services;

use App\Models\AdvisorSetting;
use App\Models\AfterSale;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Backup;
use App\Models\Client;
use App\Models\EmailTemplate;
use App\Models\ImportJob;
use App\Models\NewBusinessCase;
use App\Models\Opportunity;
use App\Models\Policy;
use App\Models\Task;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Phone;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Settings (port of src/services/adapters/mock/settings.ts): profile, automation rules, monthly target, client import,
 * backups and the activity log. Import never overwrites existing clients: duplicates are skipped and reported.
 */
final class SettingsService
{
    public const MAX_IMPORT_ROWS = 1000;

    private const NAME_RE = "/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u";

    public function __construct(private readonly User $user, private readonly AuditLogger $audit) {}

    public function get(): array
    {
        $s = $this->user->settingsOrDefault();
        $u = User::query()->findOrFail($this->user->id); // every profile column, fresh from the database
        $rules = array_replace(AdvisorSetting::DEFAULT_REMINDER_RULES, array_filter((array) ($s->reminder_rules ?? []), 'is_array')); // per rule, never merge day lists

        return [
            'profile' => array_filter(['name' => $u->name, 'email' => $u->email, 'phone' => $u->phone ?? '', 'agency' => $u->agency ?? '', 'licenseNo' => $u->license_no, 'calendlyUrl' => $u->calendly_url], fn ($v) => $v !== null),
            'automation' => [
                'birthdays' => $rules['birthdays'], 'anniversaries' => $rules['anniversaries'], 'premiumReminders' => $rules['premiumReminders'], 'policyReviews' => $rules['policyReviews'],
                'lapseThresholdDays' => $s->lapse_threshold_days, 'requireApproval' => true,
            ],
            'targets' => ['monthlyApeCents' => $s->monthly_ape_target_cents],
            // Estimated monthly charges per plan without contract details (PAA Plus uses its contract), until a client has two reports.
            'planCharges' => collect(FundProjectionService::SCHEDULES)->reject(fn ($sch) => isset($sch['contract']))->map(fn ($sch) => array_merge(
                ['plan' => $sch['plan'], 'type' => 'none', 'value' => 0],
                array_intersect_key((array) (($s->plan_charges ?? [])[$sch['plan']] ?? []), ['type' => 1, 'value' => 1]),
            ))->values()->all(),
        ];
    }

    public function updateProfile(array $p): void
    {
        $e = new Errors;
        $name = trim((string) ($p['name'] ?? ''));
        $email = mb_strtolower(trim((string) ($p['email'] ?? '')));
        if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
            $e->add('name', 'Enter your full name (2–80 characters).');
        }
        if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $e->add('email', 'Enter a valid email address.');
        } elseif (User::query()->where('email', $email)->whereKeyNot($this->user->id)->exists()) {
            $e->add('email', 'This email is already used by another account.');
        }
        if (! Phone::isPhMobile($p['phone'] ?? '')) {
            $e->add('phone', 'Use a PH mobile number, e.g. 0917 123 4567.');
        }
        if (mb_strlen((string) ($p['agency'] ?? '')) > 80) {
            $e->add('agency', 'Keep it under 80 characters.');
        }
        if (mb_strlen((string) ($p['licenseNo'] ?? '')) > 30) {
            $e->add('licenseNo', 'Keep it under 30 characters.');
        }
        $calendly = trim((string) ($p['calendlyUrl'] ?? ''));
        if ($calendly !== '' && (mb_strlen($calendly) > 255 || ! preg_match('~^https://(www\.)?calendly\.com/[^\s]+$~i', $calendly))) {
            $e->add('calendlyUrl', 'Paste your Calendly link, e.g. https://calendly.com/your-name/30min');
        }
        $e->throwIfAny();
        $this->user->forceFill(['name' => $name, 'email' => $email, 'phone' => Phone::normalize($p['phone']), 'agency' => trim((string) ($p['agency'] ?? '')) ?: null, 'license_no' => trim((string) ($p['licenseNo'] ?? '')) ?: null, 'calendly_url' => $calendly ?: null])->save();
        $this->audit->log('Updated profile', $email, $this->user);
    }

    private function checkRule(Errors $e, string $name, mixed $r): ?array
    {
        $days = is_array($r) ? ($r['days'] ?? null) : null;
        $enabled = is_array($r) && filter_var($r['enabled'] ?? false, FILTER_VALIDATE_BOOLEAN);
        if (! is_array($days) || collect($days)->contains(fn ($d) => ! is_int($d) || $d < 0 || $d > 60)) {
            $e->add($name, 'Use whole days from 0 to 60.');
        } elseif (count(array_unique($days)) !== count($days)) {
            $e->add($name, 'Remove the duplicate day.');
        } elseif ($enabled && count($days) === 0) {
            $e->add($name, 'Add at least one reminder day, or turn this off.');
        } elseif (count($days) > 6) {
            $e->add($name, 'Use at most 6 reminder days.');
        } else {
            rsort($days);

            return ['enabled' => $enabled, 'days' => array_values($days)];
        }

        return null;
    }

    public function updateAutomation(array $a): void
    {
        $e = new Errors;
        $rules = [];
        foreach (['birthdays', 'anniversaries', 'premiumReminders', 'policyReviews'] as $k) {
            $rules[$k] = $this->checkRule($e, $k, $a[$k] ?? null);
        }
        $lapse = $a['lapseThresholdDays'] ?? null;
        if (! is_int($lapse) || $lapse < 1 || $lapse > 30) {
            $e->add('lapseThresholdDays', 'Use 1 to 30 days.');
        }
        $e->throwIfAny();
        // Approval is always required; it is not part of the editable input.
        $this->user->settingsOrDefault()->update(['reminder_rules' => $rules, 'lapse_threshold_days' => $lapse]);
        $this->audit->log('Updated automation rules', "Lapse threshold {$lapse} days", $this->user);
    }

    /**
     * Estimated monthly charges per plan: "pct_premium" = % of the annual premium a year, "monthly_amount" = centavos
     * a month, "none". Used until a client's own charges can be worked out from two reports.
     *
     * @param  array<int, array{plan?: string, type?: string, value?: mixed}>  $rows
     */
    public function updatePlanCharges(array $rows): void
    {
        $plans = collect(FundProjectionService::SCHEDULES)->reject(fn ($sch) => isset($sch['contract']))->pluck('plan')->all();
        $e = new Errors;
        $out = [];
        foreach (array_values($rows) as $i => $r) {
            $plan = (string) ($r['plan'] ?? '');
            $type = (string) ($r['type'] ?? 'none');
            $value = $r['value'] ?? 0;
            if (! in_array($plan, $plans, true)) {
                $e->add("planCharges.{$i}.plan", 'Unknown plan.');

                continue;
            }
            if (! in_array($type, ['none', 'pct_premium', 'monthly_amount'], true)) {
                $e->add("planCharges.{$i}.type", 'Choose how the charge is entered.');
            } elseif ($type === 'pct_premium' && (! is_numeric($value) || $value < 0 || $value > 100)) {
                $e->add("planCharges.{$i}.value", 'Use a percentage from 0 to 100.');
            } elseif ($type === 'monthly_amount' && (! is_int($value) || $value < 0 || $value > 100_000_000)) {
                $e->add("planCharges.{$i}.value", 'Enter a valid amount.');
            }
            $out[$plan] = ['type' => $type, 'value' => $type === 'none' ? 0 : ($type === 'pct_premium' ? round((float) $value, 2) : (int) $value)];
        }
        $e->throwIfAny();
        $this->user->settingsOrDefault()->update(['plan_charges' => $out]);
        $this->audit->log('Updated fund projection charges', implode(', ', array_keys($out)), $this->user);
    }

    public function updateTarget(mixed $cents): void
    {
        if (! is_int($cents) || $cents < 10_000_00) {
            Errors::fail('monthlyApeCents', 'The monthly target must be at least ₱10,000.');
        }
        if ($cents > 1_000_000_000_00) {
            Errors::fail('monthlyApeCents', 'The monthly target looks too large.');
        }
        $this->user->settingsOrDefault()->update(['monthly_ape_target_cents' => $cents]);
        $this->audit->log('Updated monthly sales target', '₱'.number_format($cents / 100), $this->user);
    }

    // ------------------------------------------------------------------ import

    public static function presentImport(ImportJob $j): array
    {
        return ['id' => (string) $j->id, 'fileName' => $j->file_name, 'kind' => $j->kind, 'status' => $j->status, 'total' => $j->total, 'created' => $j->created_count, 'updated' => $j->updated_count, 'skipped' => $j->skipped_count, 'errors' => $j->error_count, 'at' => $j->created_at->toIso8601String()];
    }

    public function imports(): array
    {
        return ImportJob::ownedBy($this->user)->orderByDesc('created_at')->orderByDesc('id')->get()->map(fn ($j) => self::presentImport($j))->all();
    }

    private function checkRows(array $rows): void
    {
        if (count($rows) === 0) {
            Errors::fail('file', 'The file has no data rows.');
        }
        if (count($rows) > self::MAX_IMPORT_ROWS) {
            Errors::fail('file', 'A file can have at most '.self::MAX_IMPORT_ROWS.' rows. Split it and import in parts.');
        }
    }

    public function preview(array $rows): array
    {
        $this->checkRows($rows);
        $existing = Client::ownedBy($this->user)->whereNull('archived_at')->get();
        $seenPhone = [];
        $seenEmail = [];
        $out = [];
        foreach (array_values($rows) as $idx => $r) {
            $first = trim((string) ($r['firstName'] ?? ''));
            $last = trim((string) ($r['lastName'] ?? ''));
            $phoneIn = trim((string) ($r['phone'] ?? ''));
            $emailIn = trim((string) ($r['email'] ?? ''));
            $birth = (string) ($r['birthDate'] ?? '');
            $status = (string) ($r['status'] ?? '');
            $name = trim("{$first} {$last}") ?: '(no name)';
            $m = [];
            if ($first === '' || ! preg_match(self::NAME_RE, $first)) {
                $m[] = 'First name is missing or has invalid characters.';
            }
            if ($last === '' || ! preg_match(self::NAME_RE, $last)) {
                $m[] = 'Last name is missing or has invalid characters.';
            }
            if ($phoneIn === '' && $emailIn === '') {
                $m[] = 'Provide a mobile number or an email.';
            }
            if ($phoneIn !== '' && ! Phone::isPhMobile($phoneIn)) {
                $m[] = 'Mobile number is not a valid PH mobile.';
            }
            if ($emailIn !== '' && ! filter_var($emailIn, FILTER_VALIDATE_EMAIL)) {
                $m[] = 'Email is not valid.';
            }
            if (! in_array($status, ClientService::STATUSES, true)) {
                $m[] = 'Status must be prospect, active, orphaned or inactive.';
            }
            if ($birth !== '') {
                if (! Manila::isValidDate($birth) || Manila::daysFromToday($birth) >= 0) {
                    $m[] = 'Birth date must be a valid past date (YYYY-MM-DD).';
                } elseif (Manila::ageOn($birth) > 110) {
                    $m[] = 'Birth date looks wrong.';
                }
            } elseif ($status !== 'prospect') {
                $m[] = 'Birth date is required for clients.';
            }
            if ($m) {
                $out[] = ['row' => $idx + 1, 'outcome' => 'error', 'name' => $name, 'messages' => $m];

                continue;
            }
            $phone = Phone::normalize($phoneIn);
            $email = mb_strtolower($emailIn);
            $match = $existing->first(fn (Client $c) => ($phone !== '' && Phone::normalize($c->phone) === $phone) || ($email !== '' && mb_strtolower((string) $c->email) === $email)
                || ($birth !== '' && $c->birth_date?->toDateString() === $birth && mb_strtolower($c->first_name) === mb_strtolower($first) && mb_strtolower($c->last_name) === mb_strtolower($last)));
            $inFile = ($phone !== '' && isset($seenPhone[$phone])) || ($email !== '' && isset($seenEmail[$email]));
            if ($phone !== '') {
                $seenPhone[$phone] = true;
            }
            if ($email !== '') {
                $seenEmail[$email] = true;
            }
            if ($match) {
                $out[] = ['row' => $idx + 1, 'outcome' => 'duplicate', 'name' => $name, 'messages' => ["Matches existing client {$match->first_name} {$match->last_name}. It will be skipped, not overwritten."]];
            } elseif ($inFile) {
                $out[] = ['row' => $idx + 1, 'outcome' => 'duplicate', 'name' => $name, 'messages' => ['The same mobile or email appears earlier in this file. It will be skipped.']];
            } else {
                $out[] = ['row' => $idx + 1, 'outcome' => 'create', 'name' => $name, 'messages' => []];
            }
        }
        $count = fn ($o) => count(array_filter($out, fn ($r) => $r['outcome'] === $o));

        return ['total' => count($rows), 'create' => $count('create'), 'duplicate' => $count('duplicate'), 'error' => $count('error'), 'rows' => $out];
    }

    public function runImport(string $fileName, array $rows): ImportJob
    {
        $preview = $this->preview($rows);
        $rows = array_values($rows);

        return DB::transaction(function () use ($preview, $rows, $fileName) {
            $today = Manila::today();
            foreach ($preview['rows'] as $p) {
                if ($p['outcome'] !== 'create') {
                    continue;
                }
                $r = $rows[$p['row'] - 1];
                $c = new Client(['first_name' => trim($r['firstName']), 'last_name' => trim($r['lastName']), 'email' => mb_strtolower(trim((string) ($r['email'] ?? ''))) ?: null, 'phone' => Phone::normalize($r['phone'] ?? '') ?: null, 'birth_date' => ($r['birthDate'] ?? '') ?: null, 'status' => $r['status'], 'client_since' => $today, 'source' => 'Import']);
                $c->user_id = $this->user->id;
                $c->save();
                $c->tags()->create(['tag' => 'Imported']);
            }
            $job = new ImportJob(['file_name' => mb_substr(trim($fileName) ?: 'import.csv', 0, 120), 'kind' => 'clients', 'status' => $preview['error'] > 0 ? 'completed_with_errors' : 'completed', 'total' => $preview['total'], 'created_count' => $preview['create'], 'updated_count' => 0, 'skipped_count' => $preview['duplicate'], 'error_count' => $preview['error']]);
            $job->user_id = $this->user->id;
            $job->save();
            ActivityFeed::push($this->user, 'client', "Imported {$job->created_count} clients from {$job->file_name}");
            $this->audit->log('Imported clients', "{$job->file_name} · {$job->created_count} created, {$job->skipped_count} skipped, {$job->error_count} errors", $this->user);

            return $job;
        });
    }

    // ------------------------------------------------------------------ backups & audit

    public static function presentBackup(Backup $b): array
    {
        return ['id' => (string) $b->id, 'at' => $b->created_at->toIso8601String(), 'kind' => $b->kind, 'sizeBytes' => (int) $b->size_bytes];
    }

    public function backups(): array
    {
        return Backup::ownedBy($this->user)->orderByDesc('created_at')->orderByDesc('id')->get()->map(fn ($b) => self::presentBackup($b))->all();
    }

    /** A JSON export of the advisor's own records for download. No server copy is kept, and no secrets are included. */
    public function createBackup(): array
    {
        $u = $this->user;
        $data = [
            'exportedAt' => now()->toIso8601String(),
            'advisor' => ['name' => $u->name, 'email' => $u->email],
            'clients' => Client::ownedBy($u)->with(['tags', 'dependents', 'notes'])->get()->map(fn ($c) => array_merge($c->makeVisible('income_band')->toArray(), ['notes' => $c->notes->map(fn ($n) => ['body' => $n->body, 'created_at' => $n->created_at])]))->all(),
            'policies' => Policy::ownedBy($u)->with(['beneficiaries', 'installments.payments'])->get()->toArray(),
            'tasks' => Task::ownedBy($u)->get()->toArray(),
            'appointments' => Appointment::ownedBy($u)->get()->toArray(),
            'opportunities' => Opportunity::ownedBy($u)->get()->toArray(),
            'newBusiness' => NewBusinessCase::ownedBy($u)->with('requirements')->get()->toArray(),
            'afterSales' => AfterSale::ownedBy($u)->get()->toArray(),
            'templates' => EmailTemplate::ownedBy($u)->get()->toArray(),
        ];
        $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $b = new Backup(['kind' => 'manual', 'size_bytes' => strlen($json)]);
        $b->user_id = $u->id;
        $b->save();
        $this->audit->log('Created manual backup', round(strlen($json) / 1024).' KB', $u);

        return ['record' => self::presentBackup($b->fresh()), 'json' => $json];
    }

    public function audit(): array
    {
        return AuditLog::query()->where('user_id', $this->user->id)->orderByDesc('created_at')->orderByDesc('id')->limit(200)->get()
            ->map(fn ($a) => ['id' => (string) $a->id, 'at' => Carbon::parse($a->created_at)->toIso8601String(), 'action' => $a->action, 'target' => (string) $a->target])->all();
    }
}
