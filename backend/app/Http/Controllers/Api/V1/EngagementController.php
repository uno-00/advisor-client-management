<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\AuditLogger;
use App\Services\CelebrationService;
use App\Services\ClientService;
use App\Services\EmailService;
use App\Services\LapseService;
use App\Services\ReplyService;
use App\Support\ApiResponse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpFoundation\Response as SymfonyResponse;

/** Email Center, Greetings (birthdays & anniversaries) and Anticipated Lapses. */
class EngagementController extends Controller
{
    private function email(Request $r): EmailService
    {
        return new EmailService($r->user(), app(AuditLogger::class));
    }

    // ---- Replies (clients answering emails sent from AdvisorDesk)

    private function replies(Request $r): ReplyService
    {
        return new ReplyService($r->user());
    }

    public function listReplies(Request $r): JsonResponse
    {
        $s = $this->replies($r);

        return ApiResponse::success($s->list($r->query()), 200, ['mailbox' => ReplyService::lastCheck($r->user()), 'unread' => $s->unreadCount()]);
    }

    public function readReply(Request $r, string $id): Response
    {
        $s = $this->replies($r);
        $s->markRead($s->find($id));

        return ApiResponse::noContent();
    }

    public function answerReply(Request $r, string $id): JsonResponse
    {
        $s = $this->replies($r);
        $d = $s->reply($s->find($id), $r->all(), $this->email($r));

        return ApiResponse::created(['id' => (string) $d->id, 'status' => $d->status]);
    }

    /**
     * GET /email/replies/{id}/attachments/{index} — opens a client's attachment, read from the mailbox on request
     * (not stored). PDFs and pictures open in the browser; anything else only downloads.
     */
    public function replyAttachment(Request $r, string $id, string $index): SymfonyResponse
    {
        $s = $this->replies($r);
        $f = $s->attachment($s->find($id), (int) $index);
        $safe = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif', 'image/webp'];
        $inline = in_array($f['type'], $safe, true);
        $name = str_replace(['/', '\\', "\0"], '-', $f['name']);
        $fallback = preg_replace('/[^\x20-\x7E]|%/', '_', $name) ?: 'attachment';

        return response($f['bytes'], 200, [
            'Content-Type' => $inline ? $f['type'] : 'application/octet-stream',
            'Content-Disposition' => HeaderUtils::makeDisposition($inline ? 'inline' : 'attachment', $name, $fallback),
            'X-Content-Type-Options' => 'nosniff',
            'Cache-Control' => 'private, no-store',
        ]);
    }

    /** POST /email/replies/{id}/attachments/{index}/save {category} — keeps a copy in the client's documents. */
    public function saveReplyAttachment(Request $r, string $id, string $index): JsonResponse
    {
        $s = $this->replies($r);

        return ApiResponse::created($s->saveAttachment($s->find($id), (int) $index, (string) $r->input('category', 'other')));
    }

    /** "Check now": looks for new replies right away (the scheduled check runs every 5 minutes). */
    public function checkReplies(Request $r): JsonResponse
    {
        $res = $this->replies($r)->fetch(null, (int) $r->input('minSeconds', 0));

        return ApiResponse::success($res + ['mailbox' => ReplyService::lastCheck($r->user()->fresh())]);
    }

    /** GET /messages — every conversation in which a client wrote, newest first. */
    public function messages(Request $r): JsonResponse
    {
        $s = $this->replies($r);

        return ApiResponse::success($s->messageThreads($r->query()), 200, ['mailbox' => ReplyService::lastCheck($r->user()), 'unread' => $s->unreadCount()]);
    }

    /** GET /messages/thread?key=… */
    public function messageThread(Request $r): JsonResponse
    {
        return ApiResponse::success($this->replies($r)->messageThread((string) $r->query('key', '')));
    }

    /** POST /messages/thread/read {key} */
    public function readMessageThread(Request $r): Response
    {
        $this->replies($r)->markThreadRead((string) $r->input('key', ''));

        return ApiResponse::noContent();
    }

    public function conversations(Request $r, string $id): JsonResponse
    {
        $client = (new ClientService($r->user()))->find($id);

        return ApiResponse::success($this->replies($r)->conversations($client));
    }

    public function readConversations(Request $r, string $id): Response
    {
        $client = (new ClientService($r->user()))->find($id);
        $this->replies($r)->markClientRead($client);

        return ApiResponse::noContent();
    }

    // ---- Email Center

    public function drafts(Request $r): JsonResponse
    {
        return ApiResponse::success($this->email($r)->drafts($r->query()));
    }

    public function compose(Request $r): JsonResponse
    {
        return ApiResponse::created($this->email($r)->compose($r->all()));
    }

    public function updateDraft(Request $r, string $id): Response
    {
        $s = $this->email($r);
        $s->updateDraft($s->find($id), $r->all());

        return ApiResponse::noContent();
    }

    public function approve(Request $r, string $id): Response
    {
        $s = $this->email($r);
        $s->approve($s->find($id), $r->input('scheduledFor'));

        return ApiResponse::noContent();
    }

    public function reject(Request $r, string $id): Response
    {
        $s = $this->email($r);
        $s->reject($s->find($id), $r->input('reason'));

        return ApiResponse::noContent();
    }

    public function cancel(Request $r, string $id): Response
    {
        $s = $this->email($r);
        $s->cancel($s->find($id));

        return ApiResponse::noContent();
    }

    public function send(Request $r, string $id): Response
    {
        $s = $this->email($r);
        $s->send($s->find($id));

        return ApiResponse::noContent();
    }

    public function templates(Request $r): JsonResponse
    {
        return ApiResponse::success($this->email($r)->templates());
    }

    public function saveTemplate(Request $r): JsonResponse
    {
        return ApiResponse::success(EmailService::presentTemplate($this->email($r)->saveTemplate($r->all())));
    }

    public function removeTemplate(Request $r, string $id): Response
    {
        $this->email($r)->removeTemplate($id);

        return ApiResponse::noContent();
    }

    public function reminderDraft(Request $r, string $installmentId): JsonResponse
    {
        return ApiResponse::success(EmailService::present($this->email($r)->prepareReminderDraft($installmentId)));
    }

    // ---- Greetings

    public function celebrations(Request $r): JsonResponse
    {
        return ApiResponse::success((new CelebrationService($r->user(), $this->email($r)))->list($r->query()));
    }

    public function prepareGreeting(Request $r): JsonResponse
    {
        $d = (new CelebrationService($r->user(), $this->email($r)))->prepareGreeting((string) $r->input('key', ''));

        return ApiResponse::success(EmailService::present($d));
    }

    // ---- Anticipated lapses (flag-only)

    public function lapses(Request $r): JsonResponse
    {
        return ApiResponse::success((new LapseService($r->user()))->rows($r->query()));
    }

    public function followUps(Request $r, string $installmentId): JsonResponse
    {
        return ApiResponse::success((new LapseService($r->user()))->followUps($installmentId));
    }

    public function addFollowUp(Request $r, string $installmentId): JsonResponse
    {
        return ApiResponse::created((new LapseService($r->user()))->addFollowUp($installmentId, $r->all()));
    }
}
