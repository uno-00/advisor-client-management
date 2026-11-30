<?php

namespace App\Services;

use App\Models\Client;
use App\Models\User;
use App\Support\Errors;
use App\Support\Manila;
use App\Support\Phone;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\DB;

/**
 * "Import from PDF": saves what was read from a Policy Information Report, after the advisor checked it in the preview.
 * The client is an existing one (chosen in the preview) or created here; the policy is created, or updated when the
 * policy number is already registered. Everything happens in one transaction: nothing is saved if anything fails.
 */
final class PolicyImportService
{
    public function __construct(private readonly User $user, private readonly PolicyService $policies) {}

    /** @return array{policyId: string, clientId: string, policyCreated: bool, clientCreated: bool} */
    public function import(array $in): array
    {
        return DB::transaction(function () use ($in) {
            [$client, $clientCreated] = $this->resolveClient($in);
            $policyIn = array_merge((array) ($in['policy'] ?? []), ['ownerId' => (string) $client->id]);
            $result = $this->policies->importReport($policyIn);
            // Policy Delivery: an older policy imported from its report was usually delivered long ago (the advisor
            // confirms in the preview); otherwise it stays "For delivery". A delivery already in progress is kept.
            if (($in['delivery'] ?? null) === 'delivered') {
                $delivery = $result['policy']->delivery()->first();
                if ($delivery && in_array($delivery->status, ['for_delivery', 'scheduled'], true)) {
                    $delivery->update(['status' => 'delivered', 'notes' => 'Already delivered (imported from the Policy Information Report).']);
                }
            }

            return [
                'policyId' => (string) $result['policy']->id,
                'clientId' => (string) $client->id,
                'policyCreated' => $result['created'],
                'clientCreated' => $clientCreated,
            ];
        });
    }

    /** @return array{0: Client, 1: bool} */
    private function resolveClient(array $in): array
    {
        $c = (array) ($in['client'] ?? []);
        $address = trim((string) ($c['address'] ?? ''));
        $mailing = trim((string) ($c['mailingAddress'] ?? ''));

        if (! empty($in['clientId'])) {
            $client = Client::ownedBy($this->user)->find($in['clientId']) ?? throw (new ModelNotFoundException)->setModel(Client::class);
            if ($client->archived_at) {
                Errors::fail('clientId', 'This client is archived. Restore the client first, or create a new one.');
            }
            // A prospect who has a policy is a client now; fill in an address that was still empty.
            if ($client->status === 'prospect') {
                $client->status = 'active';
            }
            if ($address !== '' && ! $client->address_line1 && ! $client->city) {
                $client->address_line1 = mb_substr($address, 0, 120);
            }
            if ($mailing !== '' && $mailing !== $address && ! $client->mailing_line1) {
                $client->mailing_line1 = mb_substr($mailing, 0, 120);
            }
            $client->save();

            return [$client, false];
        }

        $e = new Errors;
        $first = trim((string) ($c['firstName'] ?? ''));
        $last = trim((string) ($c['lastName'] ?? ''));
        if ($first === '' || mb_strlen($first) > 60) {
            $e->add('client.firstName', 'Enter the first name.');
        }
        if ($last === '' || mb_strlen($last) > 60) {
            $e->add('client.lastName', 'Enter the last name.');
        }
        $phone = trim((string) ($c['phone'] ?? ''));
        $email = trim((string) ($c['email'] ?? ''));
        $birth = (string) ($c['birthDate'] ?? '');
        if ($phone !== '' && ! Phone::isPhMobile($phone)) {
            $e->add('client.phone', 'Use a PH mobile number, e.g. 0917 123 4567.');
        }
        if ($email !== '' && ! filter_var($email, FILTER_VALIDATE_EMAIL)) {
            $e->add('client.email', 'Enter a valid email address.');
        }
        if ($birth !== '' && (! Manila::isValidDate($birth) || Manila::daysFromToday($birth) >= 0)) {
            $e->add('client.birthDate', 'Birth date must be a valid date in the past.');
        }
        $e->throwIfAny();

        $client = new Client([
            'first_name' => $first,
            'middle_name' => trim((string) ($c['middleName'] ?? '')) ?: null,
            'last_name' => $last,
            'birth_date' => $birth ?: null,
            'phone' => Phone::normalize($phone) ?: null,
            'email' => mb_strtolower($email) ?: null,
            'address_line1' => $address !== '' ? mb_substr($address, 0, 120) : null,
            'mailing_line1' => $mailing !== '' && $mailing !== $address ? mb_substr($mailing, 0, 120) : null,
            'status' => 'active',
            'source' => 'Policy report import',
            'client_since' => Manila::today(),
        ]);
        $client->user_id = $this->user->id;
        $client->save();
        // The report has no birth date, mobile or email: tag the client so the missing details are easy to find.
        $client->tags()->create(['tag' => 'Imported']);
        if (! $client->birth_date) {
            $client->tags()->create(['tag' => 'Needs birth date']);
        }
        if (! $client->phone && ! $client->email) {
            $client->tags()->create(['tag' => 'Needs contact details']);
        }
        ActivityFeed::push($this->user, 'client', 'New client added from a policy report: '.ClientService::fullName($client), $client->id);

        return [$client, true];
    }
}
