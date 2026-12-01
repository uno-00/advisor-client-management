<?php

namespace App\Support;

/**
 * A small, dependency-free reader for incoming emails (RFC 5322 / MIME): headers, the readable text, attachment
 * names. Handles multipart messages, base64 and quoted-printable, any charset (converted to UTF-8) and HTML-only
 * mail (turned into plain text). Never runs HTML or scripts; attachment files are only read (files()) when the
 * advisor opens or saves one.
 */
final class MimeMessage
{
    /** @param array<string, string> $headers lower-case names */
    private function __construct(
        public readonly array $headers,
        public readonly string $text,
        public readonly array $attachments,
    ) {}

    public static function parse(string $raw): self
    {
        [$headers, $body] = self::split($raw);
        $text = null;
        $html = null;
        $attachments = [];
        $files = null;
        self::walk($headers, $body, $text, $html, $attachments, $files, 0);
        $content = $text ?? ($html !== null ? self::htmlToText($html) : '');

        return new self($headers, self::cleanText($content), $attachments);
    }

    /**
     * The attachments' files, in the same order as `attachments` (names). Only used when the advisor opens or saves
     * one; nothing is run.
     *
     * @return array<int, array{name: string, type: string, bytes: string}>
     */
    public static function files(string $raw): array
    {
        [$headers, $body] = self::split($raw);
        $text = null;
        $html = null;
        $attachments = [];
        $files = [];
        self::walk($headers, $body, $text, $html, $attachments, $files, 0);

        return $files;
    }

    /** Only the headers (for a quick look before fetching the whole message). */
    public static function parseHeaders(string $rawHeaders): array
    {
        return self::split($rawHeaders."\r\n\r\n")[0];
    }

    public function header(string $name): string
    {
        return $this->headers[strtolower($name)] ?? '';
    }

    /** "Ysa Victorio <ysa@example.com>" → ['email' => 'ysa@example.com', 'name' => 'Ysa Victorio'] */
    public static function address(string $value): array
    {
        if (preg_match('/<([^<>@\s]+@[^<>\s]+)>/', $value, $m)) {
            $name = trim(str_replace(['"', "'"], '', substr($value, 0, strpos($value, '<'))));

            return ['email' => strtolower($m[1]), 'name' => $name];
        }
        if (preg_match('/([^\s<>"]+@[^\s<>"]+)/', $value, $m)) {
            return ['email' => strtolower(trim($m[1], '.,;')), 'name' => ''];
        }

        return ['email' => '', 'name' => trim($value)];
    }

    /** All <message-id> tokens in a header (In-Reply-To, References), without the angle brackets. */
    public static function messageIds(string $value): array
    {
        preg_match_all('/<([^<>\s]+)>/', $value, $m);

        return array_values(array_unique($m[1]));
    }

    /**
     * The part of a reply the client actually wrote: everything above the quoted earlier message
     * ("On Mon, Dec 1, 2026 … wrote:", "-----Original Message-----", "From: …" blocks, "> " lines).
     */
    public static function withoutQuote(string $text): string
    {
        $lines = preg_split('/\R/', $text);
        $out = [];
        foreach ($lines as $i => $line) {
            $t = trim($line);
            $next = trim($lines[$i + 1] ?? '');
            if (preg_match('/^(On|Noong|El|Le|Am)\s.+(wrote|sumulat|escribió|a écrit|schrieb):?$/iu', $t)
                || (preg_match('/^On\s.+/i', $t) && preg_match('/wrote:$/i', $next))
                || preg_match('/^-{2,}\s*(Original Message|Forwarded message)\s*-{2,}$/i', $t)
                || (preg_match('/^From:\s/i', $t) && preg_match('/^(Sent|Date|To):\s/i', $next))
                || preg_match('/^_{20,}$/', $t)) {
                break;
            }
            if (str_starts_with($t, '>')) {
                continue;
            }
            $out[] = $line;
        }
        $clean = trim(implode("\n", $out));

        return $clean !== '' ? $clean : trim($text);
    }

    // ---------------------------------------------------------------- internals

    /** @return array{0: array<string, string>, 1: string} */
    private static function split(string $raw): array
    {
        $raw = str_replace("\r\n", "\n", $raw);
        $pos = strpos($raw, "\n\n");
        $head = $pos === false ? $raw : substr($raw, 0, $pos);
        $body = $pos === false ? '' : substr($raw, $pos + 2);
        $head = preg_replace("/\n[ \t]+/", ' ', $head); // unfold continued lines
        $headers = [];
        foreach (explode("\n", $head) as $line) {
            if (! str_contains($line, ':')) {
                continue;
            }
            [$k, $v] = explode(':', $line, 2);
            $k = strtolower(trim($k));
            if ($k !== '' && ! isset($headers[$k])) {
                $headers[$k] = self::decodeHeader(trim($v));
            }
        }

        return [$headers, $body];
    }

    private static function decodeHeader(string $v): string
    {
        if (! str_contains($v, '=?')) {
            return $v;
        }
        $d = @iconv_mime_decode($v, ICONV_MIME_DECODE_CONTINUE_ON_ERROR, 'UTF-8');

        return $d !== false ? $d : mb_decode_mimeheader($v);
    }

    /** Value and parameters of a header like: text/plain; charset="UTF-8"; name=x.pdf */
    private static function params(string $value): array
    {
        $parts = preg_split('/;(?=(?:[^"]*"[^"]*")*[^"]*$)/', $value);
        $out = ['_' => strtolower(trim(array_shift($parts)))];
        foreach ($parts as $p) {
            if (str_contains($p, '=')) {
                [$k, $v] = explode('=', $p, 2);
                $out[strtolower(trim(rtrim(trim($k), '*')))] = trim(trim($v), '"');
            }
        }

        return $out;
    }

    /** @param array|null $files collects the attachments' bytes when an array is given (null: names only) */
    private static function walk(array $headers, string $body, ?string &$text, ?string &$html, array &$attachments, ?array &$files, int $depth): void
    {
        if ($depth > 10) {
            return;
        }
        $type = self::params($headers['content-type'] ?? 'text/plain; charset=us-ascii');
        $disp = self::params($headers['content-disposition'] ?? 'inline');
        $name = $disp['filename'] ?? $type['name'] ?? null;

        if (str_starts_with($type['_'], 'multipart/') && ! empty($type['boundary'])) {
            $b = '--'.$type['boundary'];
            $chunks = explode("\n".$b, "\n".str_replace("\r\n", "\n", $body));
            array_shift($chunks); // preamble
            foreach ($chunks as $chunk) {
                if (str_starts_with($chunk, '--')) {
                    break; // closing boundary
                }
                [$h, $b2] = self::split(ltrim($chunk, "\n"));
                self::walk($h, $b2, $text, $html, $attachments, $files, $depth + 1);
            }

            return;
        }
        if ($disp['_'] === 'attachment' || ($name && ! str_starts_with($type['_'], 'text/'))) {
            if ($name) {
                $attachments[] = mb_substr(self::decodeHeader($name), 0, 160);
                if ($files !== null) {
                    $enc = strtolower(trim($headers['content-transfer-encoding'] ?? '7bit'));
                    $files[] = [
                        'name' => end($attachments),
                        'type' => strtolower($type['_']),
                        'bytes' => match ($enc) {
                            'base64' => (string) base64_decode(preg_replace('/\s+/', '', $body), false),
                            'quoted-printable' => quoted_printable_decode($body),
                            default => $body,
                        },
                    ];
                }
            }

            return;
        }
        if ($type['_'] === 'message/rfc822') {
            return; // a forwarded email: not part of the reply text
        }
        $content = self::decodeBody($body, strtolower($headers['content-transfer-encoding'] ?? '7bit'), $type['charset'] ?? 'UTF-8');
        if ($type['_'] === 'text/plain' && $text === null) {
            $text = $content;
        } elseif ($type['_'] === 'text/html' && $html === null) {
            $html = $content;
        }
    }

    private static function decodeBody(string $body, string $encoding, string $charset): string
    {
        $data = match (trim($encoding)) {
            'base64' => (string) base64_decode(preg_replace('/\s+/', '', $body), false),
            'quoted-printable' => quoted_printable_decode($body),
            default => $body,
        };
        $charset = strtoupper(trim($charset)) ?: 'UTF-8';
        if (! in_array($charset, ['UTF-8', 'UTF8', 'US-ASCII', 'ASCII'], true)) {
            $converted = @mb_convert_encoding($data, 'UTF-8', $charset);
            $data = is_string($converted) ? $converted : $data;
        }

        return mb_check_encoding($data, 'UTF-8') ? $data : mb_convert_encoding($data, 'UTF-8', 'UTF-8');
    }

    private static function htmlToText(string $html): string
    {
        $html = preg_replace('#<(script|style|head)\b[^>]*>.*?</\1>#is', '', $html);
        $html = preg_replace('#<br\s*/?>#i', "\n", $html);
        $html = preg_replace('#</(p|div|tr|li|h[1-6]|blockquote)>#i', "\n", $html);
        $html = preg_replace('#<blockquote\b[^>]*class="gmail_quote"[^>]*>.*$#is', '', $html); // Gmail quoted part

        return html_entity_decode(strip_tags($html), ENT_QUOTES | ENT_HTML5, 'UTF-8');
    }

    private static function cleanText(string $text): string
    {
        $text = str_replace(["\r\n", "\r", "\u{00A0}"], ["\n", "\n", ' '], $text);
        $text = preg_replace("/[ \t]+\n/", "\n", $text);
        $text = preg_replace("/\n{3,}/", "\n\n", $text);

        return mb_substr(trim($text), 0, 20000);
    }
}
