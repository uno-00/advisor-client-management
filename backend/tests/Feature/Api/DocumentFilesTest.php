<?php

namespace Tests\Feature\Api;

use App\Models\Client;
use App\Models\Document;
use App\Models\Policy;
use App\Models\User;
use App\Support\Manila;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Uploaded files are stored privately, served only to their owner, checked by content, and removed with their record. */
class DocumentFilesTest extends TestCase
{
    use RefreshDatabase;

    private const PDF = "%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n";

    private function dataUrl(string $bytes, string $type = 'application/pdf'): string
    {
        return "data:{$type};base64,".base64_encode($bytes);
    }

    private function client(User $u): Client
    {
        return $u->clients()->create(['first_name' => 'Rosa', 'last_name' => 'Lim', 'status' => 'active', 'birth_date' => '1980-01-01', 'client_since' => '2024-01-01']);
    }

    private function policyId(Client $c): string
    {
        return $this->postJson('/api/v1/policies', [
            'ownerId' => (string) $c->id, 'policyNumber' => 'PL-7001', 'productName' => 'PRULife Plan', 'productType' => 'life',
            'status' => 'in_force', 'issueDate' => '2021-06-10', 'premiumCents' => 250000, 'mode' => 'monthly', 'paymentMethod' => 'auto_debit',
            'insured' => ['name' => 'Rosa Lim', 'relationship' => 'self'], 'beneficiaries' => [['name' => 'Ana Lim', 'relationship' => 'child', 'percent' => 100]],
        ])->assertCreated()->json('data.id');
    }

    public function test_client_document_is_stored_privately_and_only_its_owner_can_open_it(): void
    {
        Storage::fake('local');
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);

        $doc = $this->postJson("/api/v1/clients/{$c->id}/documents", ['name' => 'valid-id.pdf', 'category' => 'id', 'sizeBytes' => strlen(self::PDF), 'mimeType' => 'application/pdf', 'content' => $this->dataUrl(self::PDF)])
            ->assertCreated()->json('data');
        $this->assertSame("/api/v1/documents/{$doc['id']}/file", $doc['fileUrl']);
        $path = Document::find($doc['id'])->stored_path;
        $this->assertStringStartsWith("documents/{$u->id}/", $path);
        Storage::disk('local')->assertExists($path);

        $res = $this->get($doc['fileUrl'])->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertSame(self::PDF, $res->streamedContent());
        $this->assertStringContainsString('inline', $res->headers->get('Content-Disposition'));
        $this->getJson("/api/v1/clients/{$c->id}")->assertJsonPath('data.documents.0.fileUrl', $doc['fileUrl']);

        // Another advisor cannot open it.
        $this->actingAs(User::factory()->create());
        $this->getJson($doc['fileUrl'])->assertNotFound();

        // Removing the document removes the file.
        $this->actingAs($u);
        $this->deleteJson("/api/v1/clients/{$c->id}/documents/{$doc['id']}")->assertNoContent();
        Storage::disk('local')->assertMissing($path);
    }

    public function test_files_are_checked_by_content_not_just_by_name(): void
    {
        Storage::fake('local');
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);
        $exe = "MZ\x90\x00 fake program";

        $this->postJson("/api/v1/clients/{$c->id}/documents", ['name' => 'id.pdf', 'category' => 'id', 'sizeBytes' => strlen($exe), 'mimeType' => 'application/pdf', 'content' => $this->dataUrl($exe)])
            ->assertStatus(422)->assertJsonValidationErrors(['file']);
        $this->postJson("/api/v1/clients/{$c->id}/documents", ['name' => 'id.pdf', 'category' => 'id', 'sizeBytes' => 10, 'mimeType' => 'application/pdf', 'content' => 'data:application/pdf;base64,***'])
            ->assertStatus(422)->assertJsonValidationErrors(['file']);
        $this->assertSame(0, Document::count());
        $this->assertSame([], Storage::disk('local')->allFiles());

        // Details only (no content): still accepted, but there is nothing to open.
        $doc = $this->postJson("/api/v1/clients/{$c->id}/documents", ['name' => 'old.pdf', 'category' => 'id', 'sizeBytes' => 100, 'mimeType' => 'application/pdf'])->assertCreated()->json('data');
        $this->assertArrayNotHasKey('fileUrl', $doc);
        $this->getJson("/api/v1/documents/{$doc['id']}/file")->assertNotFound();
    }

    public function test_policy_document_receipt_and_signed_delivery_form_are_stored(): void
    {
        Storage::fake('local');
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);
        $id = $this->policyId($c);
        $png = "\x89PNG\r\n\x1A\n".str_repeat("\0", 20);

        $pdoc = $this->postJson("/api/v1/policies/{$id}/documents", ['name' => 'contract.pdf', 'category' => 'contract', 'sizeBytes' => strlen(self::PDF), 'mimeType' => 'application/pdf', 'content' => $this->dataUrl(self::PDF)])
            ->assertCreated()->json('data');
        $this->getJson("/api/v1/policies/{$id}")->assertJsonPath('data.documents.0.fileUrl', $pdoc['fileUrl']);
        $this->get($pdoc['fileUrl'])->assertOk();

        // Receipt with a payment; removing the unverified payment removes the receipt file.
        $inst = Policy::find($id)->installments()->create(['installment_no' => 99, 'due_date' => Manila::addDays(Manila::today(), -5), 'amount_cents' => 250000]);
        $pay = $this->postJson("/api/v1/payments/installments/{$inst->id}", ['amountCents' => 250000, 'date' => Manila::today(), 'method' => 'gcash', 'receipt' => ['name' => 'receipt.png', 'sizeBytes' => strlen($png), 'mimeType' => 'image/png', 'content' => $this->dataUrl($png, 'image/png')]])
            ->assertCreated()->json('data');
        $this->assertNotEmpty($pay['receiptUrl']);
        $this->get($pay['receiptUrl'])->assertOk()->assertHeader('Content-Type', 'image/png');
        $receiptPath = Document::where('category', 'receipt')->value('stored_path');
        $this->deleteJson("/api/v1/payments/installments/{$inst->id}/payments/{$pay['id']}")->assertNoContent();
        Storage::disk('local')->assertMissing($receiptPath);

        // Signed delivery acknowledgement; a new one replaces the old file.
        $dl = $this->getJson('/api/v1/deliveries')->json('data.0.id');
        $this->postJson("/api/v1/deliveries/{$dl}/delivered", ['date' => Manila::today()])->assertNoContent();
        $this->postJson("/api/v1/deliveries/{$dl}/signed", ['name' => 'ack.pdf', 'sizeBytes' => strlen(self::PDF), 'mimeType' => 'application/pdf', 'content' => $this->dataUrl(self::PDF)])->assertNoContent();
        $first = Document::where('category', 'signed_acknowledgement')->value('stored_path');
        $url = $this->getJson('/api/v1/deliveries')->json('data.0.signedDocumentUrl');
        $this->get($url)->assertOk();
        $this->postJson("/api/v1/deliveries/{$dl}/signed", ['name' => 'ack2.pdf', 'sizeBytes' => strlen(self::PDF), 'mimeType' => 'application/pdf', 'content' => $this->dataUrl(self::PDF)])->assertNoContent();
        Storage::disk('local')->assertMissing($first);
        $this->assertSame(1, Document::where('category', 'signed_acknowledgement')->count());
    }

    public function test_deleting_a_client_removes_their_stored_files(): void
    {
        Storage::fake('local');
        $this->actingAs($u = User::factory()->create());
        $c = $this->client($u);
        $doc = $this->postJson("/api/v1/clients/{$c->id}/documents", ['name' => 'id.pdf', 'category' => 'id', 'sizeBytes' => strlen(self::PDF), 'mimeType' => 'application/pdf', 'content' => $this->dataUrl(self::PDF)])->json('data');
        $path = Document::find($doc['id'])->stored_path;

        $this->postJson("/api/v1/clients/{$c->id}/archive")->assertNoContent();
        $this->deleteJson("/api/v1/clients/{$c->id}")->assertNoContent();
        Storage::disk('local')->assertMissing($path);
        $this->assertSame(0, Document::count());
    }
}
