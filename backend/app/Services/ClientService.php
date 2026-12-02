<?php

namespace App\Services;

use App\Exceptions\BusinessRuleException;
use App\Models\Activity;
use App\Models\Client;
use App\Models\ClientTag;
use App\Models\Document;
use App\Models\NewBusinessCase;
use App\Models\Policy;
use App\Models\Task;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Paging;
use App\Support\Phone;
use App\Support\Premiums;
use App\Support\StoredFiles;
use App\Support\Uploads;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Clients and prospects (port of the React mock API, src/services/adapters/mock/clients.ts).
 * Rules: duplicate detection (BR-CLI-03), archive protection for clients with active policies (BR-POL-05),
 * prospect → client conversion (BR-CLI-02), beneficiary shares ≤ 100%, upload checks.
 * Every query is limited to the signed-in advisor.
 */
final class ClientService
{
    public const FIRST_ISSUE_YEAR = 2015;

    /** Orphaned clients (inherited from an advisor who left) can have policies from before the advisor started. */
    public const ORPHANED_FIRST_ISSUE_YEAR = 1980;

    public const STATUSES = ['prospect', 'active', 'orphaned', 'inactive'];

    /** Earliest issue year for this client: 2015 (orphaned: 1980); a year already saved for the client always counts. */
    public static function firstIssueYear(string $status, ?Client $existing = null): int
    {
        $base = $status === 'orphaned' ? self::ORPHANED_FIRST_ISSUE_YEAR : self::FIRST_ISSUE_YEAR;
        $saved = $existing && $existing->status !== 'prospect' ? $existing->client_since?->year : null;

        return $saved ? min($base, $saved) : $base;
    }

    public function __construct(private readonly User $user) {}

    public function find(int|string $id): Client
    {
        $client = Client::ownedBy($this->user)->find($id);
        if (! $client) {
            throw (new ModelNotFoundException)->setModel(Client::class);
        }

        return $client;
    }

    public static function fullName(Client $c): string
    {
        return trim($c->first_name.' '.$c->last_name);
    }

    // ------------------------------------------------------------------ listing

    /** @return Collection<int, Client> clients with the relations needed to build list rows */
    private function loadAll(): Collection
    {
        return Client::ownedBy($this->user)->with(['tags', 'policies'])->get();
    }

    /** @return array<string, mixed> */
    public function row(Client $c): array
    {
        $policies = $c->policies;
        $active = $policies->filter(fn (Policy $p) => $p->isActive());
        $occ = $c->birth_date ? Manila::nextOccurrence($c->birth_date->toDateString()) : null;

        return [
            'id' => (string) $c->id,
            'fullName' => self::fullName($c),
            'status' => $c->status,
            'phone' => $c->phone ?? '',
            'email' => $c->email ?? '',
            'occupation' => $c->occupation,
            'tags' => $c->tags->pluck('tag')->values()->all(),
            'policyCount' => $policies->count(),
            'activePolicyCount' => $active->count(),
            'annualPremiumCents' => (int) $active->sum(fn (Policy $p) => Premiums::annual($p->premium_cents, $p->mode)),
            'nextBirthday' => $occ['date'] ?? '',
            'turningAge' => $occ['count'] ?? 0,
            'lastContactedAt' => $c->last_contacted_at?->toDateString(),
            'clientSince' => $c->client_since?->toDateString() ?? $c->created_at->toDateString(),
            'archived' => $c->archived_at !== null,
        ];
    }

    /** @return array<int, array<string, mixed>> */
    public function filteredRows(array $p): array
    {
        $q = mb_strtolower(trim((string) ($p['q'] ?? '')));
        $qDigits = $q !== '' ? Phone::normalize($q) : '';
        $showArchived = filter_var($p['showArchived'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $status = $p['status'] ?? 'all';
        $tag = $p['tag'] ?? '';
        $birthMonth = (int) ($p['birthMonth'] ?? 0);
        $sinceYear = (int) ($p['sinceYear'] ?? 0);
        $hasPolicy = $p['hasPolicy'] ?? 'all';

        $rows = $this->loadAll()
            ->filter(fn (Client $c) => $showArchived ? $c->archived_at !== null : $c->archived_at === null)
            ->filter(fn (Client $c) => ! $status || $status === 'all' || $c->status === $status)
            ->filter(fn (Client $c) => ! $tag || $c->tags->contains('tag', $tag))
            ->filter(fn (Client $c) => ! $birthMonth || ($c->birth_date && (int) $c->birth_date->format('n') === $birthMonth))
            ->filter(fn (Client $c) => ! $sinceYear || ($c->status !== 'prospect' && $c->client_since && (int) $c->client_since->format('Y') === $sinceYear))
            ->filter(function (Client $c) use ($q, $qDigits) {
                if ($q === '') {
                    return true;
                }
                $hay = mb_strtolower(implode(' ', [self::fullName($c), $c->email, $c->phone, $c->policies->pluck('policy_number')->implode(' ')]));

                return str_contains($hay, $q) || (strlen($qDigits) >= 4 && str_contains(Phone::normalize($c->phone), $qDigits));
            })
            ->map(fn (Client $c) => $this->row($c))
            ->filter(fn (array $r) => ! $hasPolicy || $hasPolicy === 'all' || ($hasPolicy === 'yes' ? $r['activePolicyCount'] > 0 : $r['activePolicyCount'] === 0))
            ->values()
            ->all();

        $sort = $p['sort'] ?? 'name';
        $dir = ($p['dir'] ?? 'asc') === 'desc' ? -1 : 1;
        $cmp = match ($sort) {
            'status' => fn ($a, $b) => strcmp($a['status'], $b['status']) ?: strcmp($a['fullName'], $b['fullName']),
            'policies' => fn ($a, $b) => $a['activePolicyCount'] <=> $b['activePolicyCount'],
            'premium' => fn ($a, $b) => $a['annualPremiumCents'] <=> $b['annualPremiumCents'],
            'birthday' => fn ($a, $b) => strcmp($a['nextBirthday'] ?: '9999', $b['nextBirthday'] ?: '9999'),
            'since' => fn ($a, $b) => strcmp($a['clientSince'], $b['clientSince']),
            'contacted' => fn ($a, $b) => strcmp($a['lastContactedAt'] ?? '', $b['lastContactedAt'] ?? ''),
            default => fn ($a, $b) => strcmp($a['fullName'], $b['fullName']),
        };
        usort($rows, fn ($a, $b) => ($cmp($a, $b) * $dir) ?: strcmp($a['fullName'], $b['fullName']));

        return $rows;
    }

    /** @return array{data: array, meta: array} */
    public function paginate(array $rows, int $page, int $perPage): array
    {
        return Paging::slice($rows, $page, $perPage);
    }

    /** @return array<string, mixed> */
    public function detail(Client $c): array
    {
        $c->policies()->whereIn('status', Policy::ACTIVE_STATUSES)->get()->each(fn (Policy $p) => PolicyService::generateInstallments($p));
        $c->load(['tags', 'dependents', 'documents', 'notes', 'policies.installments.payments']);
        $row = $this->row($c);
        $today = Manila::today();

        $policies = $c->policies->map(function (Policy $p) use ($today) {
            $occ = $p->isActive() ? Manila::nextOccurrence($p->issue_date->toDateString()) : null;

            return [
                'id' => (string) $p->id,
                'policyNumber' => $p->policy_number,
                'productName' => $p->product_name,
                'productType' => $p->product_type,
                'status' => $p->status,
                'mode' => $p->mode,
                'premiumCents' => $p->premium_cents,
                'issueDate' => $p->issue_date->toDateString(),
                'nextAnniversary' => $occ && $occ['count'] >= 1 ? $occ['date'] : null,
                'overdueCount' => $p->installments->filter(fn ($i) => Premiums::isOverdue($i, $today))->count(),
            ];
        })->values()->all();

        $overdueCents = $c->policies->filter(fn (Policy $p) => $p->isActive())
            ->flatMap(fn (Policy $p) => $p->installments)
            ->filter(fn ($i) => Premiums::isOverdue($i, $today))
            ->sum(fn ($i) => Premiums::balance($i));

        // Every task here belongs to this client: attach it instead of loading it again per task.
        $tasks = Task::ownedBy($this->user)->where('client_id', $c->id)->orderBy('due_date')->get()
            ->map(fn (Task $t) => TaskService::present($t->setRelation('client', $c)))->all();
        $timeline = $c->hasMany(Activity::class)->latest('created_at')->limit(50)->get()->map(fn ($a) => ActivityFeed::present($a))->all();

        return [
            'id' => (string) $c->id,
            'firstName' => $c->first_name,
            'middleName' => $c->middle_name,
            'lastName' => $c->last_name,
            'suffix' => $c->suffix,
            'sex' => $c->sex,
            'civilStatus' => $c->civil_status,
            'email' => $c->email ?? '',
            'phone' => $c->phone ?? '',
            'birthDate' => $c->birth_date?->toDateString() ?? '',
            'address' => ($c->address_line1 || $c->city || $c->province || $c->zip)
                ? array_filter(['line1' => $c->address_line1, 'city' => $c->city, 'province' => $c->province, 'zip' => $c->zip], fn ($v) => $v !== null)
                : null,
            // Mailing address, when it differs from the residence address (from the insurer's report)
            'mailingAddress' => ($c->mailing_line1 || $c->mailing_city || $c->mailing_province || $c->mailing_zip)
                ? array_filter(['line1' => $c->mailing_line1, 'city' => $c->mailing_city, 'province' => $c->mailing_province, 'zip' => $c->mailing_zip], fn ($v) => $v !== null)
                : null,
            'occupation' => $c->occupation,
            'employer' => $c->employer,
            'incomeBand' => $c->income_band,
            'status' => $c->status,
            'source' => $c->source,
            'tags' => $row['tags'],
            'clientSince' => $row['clientSince'],
            'lastContactedAt' => $row['lastContactedAt'],
            'dependents' => $c->dependents->map(fn ($d) => self::presentDependent($d))->values()->all(),
            'documents' => $c->documents->sortByDesc('created_at')->map(fn ($d) => self::presentDocument($d))->values()->all(),
            'notes' => $c->notes->map(fn ($n) => ['id' => (string) $n->id, 'body' => $n->body, 'createdAt' => $n->created_at->toIso8601String()])->values()->all(),
            'archivedAt' => $c->archived_at?->toIso8601String(),
            'fullName' => $row['fullName'],
            'archived' => $row['archived'],
            'age' => $c->birth_date ? Manila::ageOn($c->birth_date->toDateString()) : 0,
            'nextBirthday' => $row['nextBirthday'],
            'turningAge' => $row['turningAge'],
            'annualPremiumCents' => $row['annualPremiumCents'],
            'overdueCents' => (int) $overdueCents,
            'policies' => $policies,
            'tasks' => $tasks,
            'timeline' => $timeline,
        ];
    }

    public static function presentDependent($d): array
    {
        return ['id' => (string) $d->id, 'name' => $d->name, 'relationship' => $d->relationship, 'birthDate' => $d->birth_date?->toDateString(), 'isBeneficiary' => (bool) $d->is_beneficiary, 'percent' => (int) $d->percent];
    }

    public static function presentDocument(Document $d): array
    {
        return array_filter([
            'id' => (string) $d->id, 'name' => $d->original_name, 'category' => $d->category, 'sizeBytes' => $d->size_bytes, 'mimeType' => $d->mime_type, 'uploadedAt' => $d->created_at->toIso8601String(),
            'fileUrl' => StoredFiles::url($d),
        ], fn ($v) => $v !== null);
    }

    // ------------------------------------------------------------------ writes

    /** Server-side re-validation (never trust the form). Keys match the frontend's fields. */
    private function validate(array $in, ?Client $existing = null): void
    {
        $e = new Errors;
        $first = trim((string) ($in['firstName'] ?? ''));
        $last = trim((string) ($in['lastName'] ?? ''));
        $phone = trim((string) ($in['phone'] ?? ''));
        $email = trim((string) ($in['email'] ?? ''));
        $status = $in['status'] ?? 'prospect';
        $birth = (string) ($in['birthDate'] ?? '');

        if ($first === '') {
            $e->add('firstName', 'First name is required.');
        } elseif (mb_strlen($first) > 60) {
            $e->add('firstName', 'Keep it under 60 characters.');
        }
        if ($last === '') {
            $e->add('lastName', 'Last name is required.');
        } elseif (mb_strlen($last) > 60) {
            $e->add('lastName', 'Keep it under 60 characters.');
        }
        if ($phone === '' && $email === '') {
            $e->add('phone', 'Provide a mobile number or an email.');
        }
        if ($phone !== '' && ! Phone::isPhMobile($phone)) {
            $e->add('phone', 'Use a PH mobile number, e.g. 0917 123 4567.');
        }
        if ($email !== '' && ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $e->add('email', 'Enter a valid email address.');
        }
        if (! in_array($status, self::STATUSES, true)) {
            $e->add('status', 'Choose a valid status.');
        }
        if ($birth !== '') {
            if (! Manila::isValidDate($birth) || Manila::daysFromToday($birth) >= 0) {
                $e->add('birthDate', 'Birth date must be a valid date in the past.');
            } elseif (Manila::ageOn($birth) > 110) {
                $e->add('birthDate', 'Birth date looks wrong (over 110 years).');
            }
        } elseif ($status !== 'prospect') {
            $e->add('birthDate', 'Birth date is required for clients.');
        }
        $zip = $in['address']['zip'] ?? null;
        if ($zip && ! preg_match('/^\d{4}$/', (string) $zip)) {
            $e->add('address.zip', 'ZIP code must be 4 digits.');
        }
        $mzip = $in['mailingAddress']['zip'] ?? null;
        if ($mzip && ! preg_match('/^\d{4}$/', (string) $mzip)) {
            $e->add('mailingAddress.zip', 'ZIP code must be 4 digits.');
        }
        foreach (['address', 'mailingAddress'] as $a) {
            if (mb_strlen((string) ($in[$a]['line1'] ?? '')) > 120) {
                $e->add("{$a}.line1", 'Keep it under 120 characters.');
            }
        }
        $since = $in['clientSince'] ?? null;
        if ($status !== 'prospect' && $since) {
            if (! Manila::isValidDate($since) || Manila::daysFromToday($since) > 0) {
                $e->add('clientSince', 'The issue year can’t be in the future.');
            } elseif ($since < ($first = self::firstIssueYear($status, $existing)).'-01-01') {
                $e->add('clientSince', "The issue year can go back to {$first} at the earliest.");
            }
        }
        foreach (['sex' => ['male', 'female', 'other'], 'civilStatus' => ['single', 'married', 'widowed', 'separated', 'other'], 'incomeBand' => ['below_20k', '20k_50k', '50k_100k', '100k_250k', 'above_250k']] as $f => $allowed) {
            if (! empty($in[$f]) && ! in_array($in[$f], $allowed, true)) {
                $e->add($f, 'Choose a valid option.');
            }
        }
        $tags = $in['tags'] ?? [];
        if (! is_array($tags) || count($tags) > 20) {
            $e->add('tags', 'Use at most 20 tags.');
        } elseif (collect($tags)->contains(fn ($t) => ! is_string($t) || mb_strlen(trim($t)) > 30)) {
            $e->add('tags', 'Each tag must be 30 characters or fewer.');
        }
        $e->throwIfAny();
    }

    /** Likely duplicates among the advisor's active (not archived) clients. @return array<int, array> */
    public function duplicates(array $in, ?int $excludeId = null): array
    {
        $phone = Phone::normalize($in['phone'] ?? '');
        $email = mb_strtolower(trim((string) ($in['email'] ?? '')));
        $first = mb_strtolower(trim((string) ($in['firstName'] ?? '')));
        $last = mb_strtolower(trim((string) ($in['lastName'] ?? '')));
        $birth = (string) ($in['birthDate'] ?? '');

        return $this->loadAll()
            ->filter(fn (Client $c) => $c->id !== $excludeId && $c->archived_at === null)
            ->filter(fn (Client $c) => ($phone !== '' && Phone::normalize($c->phone) === $phone)
                || ($email !== '' && mb_strtolower((string) $c->email) === $email)
                || ($birth !== '' && $c->birth_date?->toDateString() === $birth && mb_strtolower($c->first_name) === $first && mb_strtolower($c->last_name) === $last))
            ->map(fn (Client $c) => $this->row($c))
            ->values()
            ->all();
    }

    private function fill(Client $c, array $in): void
    {
        $c->fill([
            'first_name' => trim($in['firstName']),
            'middle_name' => trim((string) ($in['middleName'] ?? '')) ?: null,
            'last_name' => trim($in['lastName']),
            'suffix' => trim((string) ($in['suffix'] ?? '')) ?: null,
            'sex' => $in['sex'] ?? null ?: null,
            'civil_status' => $in['civilStatus'] ?? null ?: null,
            'birth_date' => ($in['birthDate'] ?? '') ?: null,
            'phone' => Phone::normalize($in['phone'] ?? '') ?: null,
            'email' => mb_strtolower(trim((string) ($in['email'] ?? ''))) ?: null,
            'address_line1' => $in['address']['line1'] ?? null,
            'city' => $in['address']['city'] ?? null,
            'province' => $in['address']['province'] ?? null,
            'zip' => $in['address']['zip'] ?? null,
            'mailing_line1' => trim((string) ($in['mailingAddress']['line1'] ?? '')) ?: null,
            'mailing_city' => trim((string) ($in['mailingAddress']['city'] ?? '')) ?: null,
            'mailing_province' => trim((string) ($in['mailingAddress']['province'] ?? '')) ?: null,
            'mailing_zip' => trim((string) ($in['mailingAddress']['zip'] ?? '')) ?: null,
            'occupation' => trim((string) ($in['occupation'] ?? '')) ?: null,
            'employer' => trim((string) ($in['employer'] ?? '')) ?: null,
            'income_band' => $in['incomeBand'] ?? null ?: null,
            'status' => $in['status'],
            'source' => trim((string) ($in['source'] ?? '')) ?: null,
        ]);
    }

    private function syncTags(Client $c, array $tags): void
    {
        $tags = collect($tags)->map(fn ($t) => trim((string) $t))->filter()->unique()->take(20)->values();
        $c->tags()->whereNotIn('tag', $tags->all())->delete();
        $existing = $c->tags()->pluck('tag');
        $tags->diff($existing)->each(fn ($t) => $c->tags()->create(['tag' => $t]));
    }

    public function create(array $in, bool $allowDuplicate): Client
    {
        $this->validate($in);
        $dupes = $this->duplicates($in);
        if ($dupes && ! $allowDuplicate) {
            throw new BusinessRuleException('BR-CLI-03', 'This looks like an existing client: '.collect($dupes)->pluck('fullName')->implode(', ').'.', 409, $dupes, 'duplicate');
        }
        $c = new Client;
        $this->fill($c, $in);
        $c->user_id = $this->user->id;
        $c->client_since = $c->status !== 'prospect' && ! empty($in['clientSince']) ? $in['clientSince'] : Manila::today();
        $c->save();
        $this->syncTags($c, $in['tags'] ?? []);
        ActivityFeed::push($this->user, 'client', 'New '.($c->status === 'prospect' ? 'prospect' : 'client').' added: '.self::fullName($c), $c->id);

        return $c;
    }

    public function quickCreate(array $in): Client
    {
        $parts = preg_split('/\s+/', trim((string) ($in['fullName'] ?? ''))) ?: [];
        $parts = array_values(array_filter($parts));
        $e = new Errors;
        if (count($parts) === 0) {
            $e->add('fullName', 'Enter the full name.');
        }
        $status = in_array($in['status'] ?? '', ['prospect', 'active'], true) ? $in['status'] : 'prospect';
        $email = trim((string) ($in['email'] ?? ''));
        $phone = trim((string) ($in['phone'] ?? ''));
        if ($email !== '' && ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $e->add('email', 'Enter a valid email address.');
        }
        if ($phone !== '' && ! Phone::isPhMobile($phone)) {
            $e->add('phone', 'Use a PH mobile number, e.g. 0917 123 4567.');
        }
        $birth = (string) ($in['birthDate'] ?? '');
        if ($birth !== '' && (! Manila::isValidDate($birth) || Manila::daysFromToday($birth) >= 0)) {
            $e->add('birthDate', 'Birth date must be a valid date in the past.');
        }
        $e->throwIfAny();
        $last = count($parts) > 1 ? array_pop($parts) : $parts[0];
        $first = count($parts) ? implode(' ', $parts) : $last;

        $dupes = $this->duplicates(['phone' => $phone, 'email' => $email, 'firstName' => $first, 'lastName' => $last, 'birthDate' => $birth]);
        if ($dupes) {
            throw new BusinessRuleException('BR-CLI-03', 'A client with the same email, mobile number or name and birth date already exists: '.$dupes[0]['fullName'].'.', 409, $dupes, 'duplicate');
        }
        $c = new Client(['first_name' => mb_substr($first, 0, 60), 'last_name' => mb_substr($last, 0, 60), 'email' => mb_strtolower($email) ?: null, 'phone' => Phone::normalize($phone) ?: null, 'birth_date' => $birth ?: null, 'status' => $status, 'client_since' => Manila::today()]);
        $c->user_id = $this->user->id;
        $c->save();
        ActivityFeed::push($this->user, 'client', 'New '.($status === 'prospect' ? 'prospect' : 'client').' added: '.self::fullName($c), $c->id);

        return $c;
    }

    public function update(Client $c, array $in): void
    {
        $this->validate($in, $c);
        $phone = Phone::normalize($in['phone'] ?? '');
        if ($phone !== '') {
            $clash = collect($this->duplicates($in, $c->id))->first(fn ($d) => Phone::normalize($d['phone']) === $phone);
            if ($clash) {
                Errors::fail('phone', "This mobile number already belongs to {$clash['fullName']}.");
            }
        }
        $wasProspect = $c->status === 'prospect';
        $this->fill($c, $in);
        if ($c->status !== 'prospect' && ! empty($in['clientSince'])) {
            $c->client_since = $in['clientSince'];
        } elseif ($wasProspect && $c->status !== 'prospect') {
            $c->client_since = Manila::today();
        }
        $c->save();
        $this->syncTags($c, $in['tags'] ?? []);
        ActivityFeed::push($this->user, 'client', 'Profile updated: '.self::fullName($c), $c->id);
    }

    public function archive(Client $c, bool $force): void
    {
        $active = $c->policies()->whereIn('status', Policy::ACTIVE_STATUSES)->count();
        if ($active > 0 && ! $force) {
            throw new BusinessRuleException('BR-POL-05', self::fullName($c)." has {$active} active ".($active === 1 ? 'policy' : 'policies').'. Archiving hides the client, but their policies stay in force.', 409, ['activePolicies' => $active]);
        }
        $c->archived_at = now();
        $c->save();
        ActivityFeed::push($this->user, 'client', 'Client archived: '.self::fullName($c), $c->id);
    }

    /**
     * Permanently delete an archived client and their own records (notes, dependents, tags, document records,
     * opportunities, reviews, emails). Refused while the client has policies or New Business cases, so no
     * policy, premium or payment history is ever lost (those clients stay archived instead).
     */
    public function destroy(Client $c): string
    {
        if (! $c->archived_at) {
            throw new BusinessRuleException('BR-CLI-05', 'Archive the client first; only archived clients can be deleted permanently.');
        }
        $policies = $c->policies()->count();
        $cases = NewBusinessCase::query()->where('client_id', $c->id)->count();
        if ($policies > 0 || $cases > 0) {
            $what = $policies > 0 ? "{$policies} ".($policies === 1 ? 'policy' : 'policies') : "{$cases} New Business ".($cases === 1 ? 'case' : 'cases');
            throw new BusinessRuleException('BR-CLI-05', self::fullName($c)." has {$what} on record, so the client can’t be deleted. Keep them archived instead.", 409, ['policies' => $policies, 'newBusinessCases' => $cases]);
        }
        $name = self::fullName($c);
        DB::transaction(function () use ($c) {
            $c->documents()->get()->each->delete(); // through the model, so the stored files go too
            $c->delete(); // notes, dependents, tags, opportunities, reviews, emails cascade; tasks/activities keep a null client
        });
        ActivityFeed::push($this->user, 'client', 'Client deleted: '.$name, null);

        return $name;
    }

    public function restore(Client $c): void
    {
        $c->archived_at = null;
        $c->save();
        ActivityFeed::push($this->user, 'client', 'Client restored: '.self::fullName($c), $c->id);
    }

    public function convert(Client $c): void
    {
        if ($c->status !== 'prospect') {
            throw new BusinessRuleException('BR-CLI-02', 'Only prospects can be converted to clients.');
        }
        if (! $c->birth_date) {
            Errors::fail('birthDate', 'Add the birth date before converting to a client.');
        }
        $c->status = 'active';
        $c->client_since = Manila::today();
        $c->save();
        ActivityFeed::push($this->user, 'client', self::fullName($c).' became a client', $c->id);
    }

    public function addNote(Client $c, string $body): array
    {
        $text = trim($body);
        if ($text === '') {
            Errors::fail('body', 'Write something before saving.');
        }
        if (mb_strlen($text) > 2000) {
            Errors::fail('body', 'Notes are limited to 2,000 characters.');
        }
        $note = $c->notes()->create(['body' => $text]);
        ActivityFeed::push($this->user, 'client', 'Note added for '.self::fullName($c), $c->id);

        return ['id' => (string) $note->id, 'body' => $note->body, 'createdAt' => $note->created_at->toIso8601String()];
    }

    public function addDependent(Client $c, array $in): array
    {
        $e = new Errors;
        $name = trim((string) ($in['name'] ?? ''));
        $percent = $in['percent'] ?? 0;
        $isBeneficiary = filter_var($in['isBeneficiary'] ?? false, FILTER_VALIDATE_BOOLEAN);
        $birth = (string) ($in['birthDate'] ?? '');
        if (mb_strlen($name) < 2 || mb_strlen($name) > 80) {
            $e->add('name', 'Enter the full name.');
        }
        if (! in_array($in['relationship'] ?? '', ['spouse', 'child', 'parent', 'sibling', 'other'], true)) {
            $e->add('relationship', 'Choose a relationship.');
        }
        if (! is_numeric($percent) || $percent < 0 || $percent > 100) {
            $e->add('percent', 'Share must be between 0 and 100%.');
        } elseif ($isBeneficiary && $percent <= 0) {
            $e->add('percent', 'A beneficiary needs a share above 0%.');
        }
        if ($birth !== '' && (! Manila::isValidDate($birth) || Manila::daysFromToday($birth) >= 0)) {
            $e->add('birthDate', 'Birth date must be a valid date in the past.');
        }
        $current = (int) $c->dependents()->where('is_beneficiary', true)->sum('percent');
        if ($isBeneficiary && ! $e->has('percent') && $current + (int) $percent > 100) {
            $e->add('percent', 'Beneficiary shares would total '.($current + (int) $percent).'%. Only '.(100 - $current).'% is left.');
        }
        $e->throwIfAny();
        $dep = $c->dependents()->create(['name' => $name, 'relationship' => $in['relationship'], 'birth_date' => $birth ?: null, 'is_beneficiary' => $isBeneficiary, 'percent' => $isBeneficiary ? (int) $percent : 0]);
        ActivityFeed::push($this->user, 'client', ($isBeneficiary ? 'Beneficiary' : 'Dependent').' added for '.self::fullName($c).': '.$name, $c->id);

        return self::presentDependent($dep);
    }

    /** Stage A/B: records the file's details only; the file bytes are not stored yet. */
    public function addDocument(Client $c, array $in): array
    {
        $name = (string) ($in['name'] ?? '');
        $error = Uploads::check($name, (int) ($in['sizeBytes'] ?? 0), $in['mimeType'] ?? null);
        if ($error) {
            Errors::fail('file', $error);
        }
        if (! in_array($in['category'] ?? '', ['id', 'application', 'medical', 'financial', 'other'], true)) {
            Errors::fail('category', 'Choose a category.');
        }
        $bytes = StoredFiles::decode($in['content'] ?? null, $name);
        $doc = new Document(['category' => $in['category'], 'original_name' => mb_substr($name, 0, 160), 'mime_type' => $in['mimeType'] ?: 'application/pdf', 'size_bytes' => (int) $in['sizeBytes']]);
        $doc->user_id = $this->user->id;
        if ($bytes !== null) {
            StoredFiles::put($doc, $bytes, $name);
        }
        $c->documents()->save($doc);
        ActivityFeed::push($this->user, 'client', 'Document added for '.self::fullName($c).': '.$doc->original_name, $c->id);

        return self::presentDocument($doc);
    }

    public function removeNote(Client $c, string $noteId): void
    {
        $c->notes()->whereKey($noteId)->delete();
    }

    public function removeDependent(Client $c, string $dependentId): void
    {
        $c->dependents()->whereKey($dependentId)->delete();
    }

    public function removeDocument(Client $c, string $documentId): void
    {
        $c->documents()->where('user_id', $this->user->id)->whereKey($documentId)->get()->each->delete();
    }

    public function bulkAddTag(array $ids, string $tag): int
    {
        $t = trim($tag);
        if ($t === '' || mb_strlen($t) > 30) {
            Errors::fail('tag', 'Enter a tag of 1–30 characters.');
        }
        $updated = 0;
        Client::ownedBy($this->user)->whereIn('id', $ids)->with('tags')->get()->each(function (Client $c) use ($t, &$updated) {
            if (! $c->tags->contains('tag', $t) && $c->tags->count() < 20) {
                $c->tags()->create(['tag' => $t]);
                $updated++;
            }
        });

        return $updated;
    }

    /** @return array<int, string> */
    public function tags(): array
    {
        return ClientTag::query()
            ->whereIn('client_id', Client::ownedBy($this->user)->select('id'))
            ->distinct()->orderBy('tag')->pluck('tag')->all();
    }
}
