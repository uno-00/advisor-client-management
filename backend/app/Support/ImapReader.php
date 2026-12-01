<?php

namespace App\Support;

use RuntimeException;

/**
 * A minimal, READ-ONLY IMAP client over a TLS socket (no PHP imap extension needed — it is not available on PHP 8.4
 * or on web hosting). The mailbox is opened with EXAMINE and messages are read with BODY.PEEK, so nothing in the
 * mailbox changes: no message is marked as read, moved or deleted.
 */
class ImapReader
{
    /** @var resource|null */
    private $socket = null;

    private int $tag = 0;

    public function __construct(
        private readonly string $host,
        private readonly int $port,
        private readonly string $username,
        private readonly string $password,
        private readonly int $timeout = 30,
    ) {}

    /**
     * Connects, logs in and opens the inbox read-only. Returns its UIDVALIDITY (changes if the mailbox was rebuilt)
     * and UIDNEXT (the UID the next arriving message will get).
     *
     * @return array{uidvalidity: int, uidnext: int}
     */
    public function open(string $mailbox = 'INBOX'): array
    {
        $ctx = stream_context_create(['ssl' => ['verify_peer' => true, 'verify_peer_name' => true, 'SNI_enabled' => true]]);
        $s = @stream_socket_client("ssl://{$this->host}:{$this->port}", $errno, $err, $this->timeout, STREAM_CLIENT_CONNECT, $ctx);
        if (! $s) {
            throw new RuntimeException("Could not connect to {$this->host}: {$err}");
        }
        stream_set_timeout($s, $this->timeout);
        $this->socket = $s;
        $this->readLine(); // greeting
        $this->command('LOGIN '.$this->quote($this->username).' '.$this->quote($this->password), 'Could not sign in to the mailbox (check the address and App Password).');
        $r = implode("\n", array_column($this->command('EXAMINE '.$this->quote($mailbox)), 'line'));
        preg_match('/UIDVALIDITY (\d+)/', $r, $v);
        preg_match('/UIDNEXT (\d+)/', $r, $n);

        return ['uidvalidity' => (int) ($v[1] ?? 0), 'uidnext' => (int) ($n[1] ?? 0)];
    }

    public function close(): void
    {
        if ($this->socket) {
            try {
                $this->command('LOGOUT');
            } catch (\Throwable) {
            }
            @fclose($this->socket);
            $this->socket = null;
        }
    }

    /** UIDs of messages received on or after a date (Y-m-d). Only their routing headers are looked at. */
    public function uidsSince(string $date): array
    {
        $uids = [];
        foreach ($this->command('UID SEARCH SINCE '.date('j-M-Y', strtotime($date))) as $r) {
            if (preg_match('/^\* SEARCH(.*)$/', $r['line'], $m)) {
                foreach (preg_split('/\s+/', trim($m[1])) as $u) {
                    if (ctype_digit($u)) {
                        $uids[] = (int) $u;
                    }
                }
            }
        }
        sort($uids);

        return $uids;
    }

    /** UIDs of messages that arrived after $afterUid (never older mail). */
    public function newUids(int $afterUid): array
    {
        $uids = [];
        foreach ($this->command('UID SEARCH UID '.($afterUid + 1).':*') as $r) {
            if (preg_match('/^\* SEARCH(.*)$/', $r['line'], $m)) {
                foreach (preg_split('/\s+/', trim($m[1])) as $u) {
                    if (ctype_digit($u) && (int) $u > $afterUid) {
                        $uids[] = (int) $u;
                    }
                }
            }
        }
        sort($uids);

        return $uids;
    }

    /**
     * The routing headers of these messages (no body): uid => [size, raw headers].
     *
     * @param  array<int, int>  $uids
     * @return array<int, array{size: int, headers: string}>
     */
    public function headers(array $uids): array
    {
        if (! $uids) {
            return [];
        }
        $out = [];
        foreach (array_chunk($uids, 100) as $chunk) {
            foreach ($this->command('UID FETCH '.implode(',', $chunk).' (UID RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID IN-REPLY-TO REFERENCES AUTO-SUBMITTED)])') as $r) {
                if (preg_match('/UID (\d+)/', $r['line'], $u)) {
                    preg_match('/RFC822\.SIZE (\d+)/', $r['line'], $sz);
                    $out[(int) $u[1]] = ['size' => (int) ($sz[1] ?? 0), 'headers' => $r['literal'] ?? ''];
                }
            }
        }

        return $out;
    }

    /** The UID of the message with this Message-ID (without angle brackets), or null when it is not in the mailbox. */
    public function uidByMessageId(string $messageId): ?int
    {
        foreach ($this->command('UID SEARCH HEADER Message-ID '.$this->quote('<'.$messageId.'>')) as $r) {
            if (preg_match('/^\* SEARCH\s+(\d+)/', $r['line'], $m)) {
                return (int) $m[1];
            }
        }

        return null;
    }

    /** The whole raw message (read without marking it as read). */
    public function message(int $uid): string
    {
        foreach ($this->command("UID FETCH {$uid} (UID BODY.PEEK[])") as $r) {
            if (isset($r['literal']) && preg_match('/UID '.$uid.'\b/', $r['line'].' '.($r['after'] ?? ''))) {
                return $r['literal'];
            }
        }
        foreach ($this->command("UID FETCH {$uid} (UID BODY.PEEK[])") as $r) {
            if (isset($r['literal'])) {
                return $r['literal'];
            }
        }

        return '';
    }

    // ---------------------------------------------------------------- protocol

    private function quote(string $s): string
    {
        return '"'.str_replace(['\\', '"'], ['\\\\', '\\"'], $s).'"';
    }

    /**
     * Sends a command and reads until its tagged reply. Each untagged response is returned as
     * ['line' => first line, 'literal' => {n} data if any, 'after' => text after the literal].
     *
     * @return array<int, array{line: string, literal?: string, after?: string}>
     */
    private function command(string $cmd, string $failMessage = 'The mailbox refused the request.'): array
    {
        if (! $this->socket) {
            throw new RuntimeException('Not connected.');
        }
        $tag = 'A'.(++$this->tag);
        fwrite($this->socket, "{$tag} {$cmd}\r\n");
        $responses = [];
        while (true) {
            $line = $this->readLine();
            if (str_starts_with($line, $tag.' ')) {
                if (! preg_match('/^'.$tag.' OK/i', $line)) {
                    throw new RuntimeException($failMessage.' ('.trim(substr($line, strlen($tag) + 1, 120)).')');
                }

                return $responses;
            }
            $entry = ['line' => rtrim($line)];
            if (preg_match('/\{(\d+)\}\r?\n?$/', $line, $m)) {
                $entry['literal'] = $this->readBytes((int) $m[1]);
                $entry['after'] = rtrim($this->readLine()); // e.g. " UID 123)"
            }
            $responses[] = $entry;
        }
    }

    private function readLine(): string
    {
        $line = fgets($this->socket);
        if ($line === false) {
            $meta = stream_get_meta_data($this->socket);
            throw new RuntimeException($meta['timed_out'] ?? false ? 'The mailbox did not answer in time.' : 'The mailbox closed the connection.');
        }

        return $line;
    }

    private function readBytes(int $n): string
    {
        $data = '';
        while (strlen($data) < $n) {
            $chunk = fread($this->socket, min(65536, $n - strlen($data)));
            if ($chunk === false || $chunk === '') {
                $meta = stream_get_meta_data($this->socket);
                if ($meta['timed_out'] ?? false) {
                    throw new RuntimeException('The mailbox did not answer in time.');
                }
                if (feof($this->socket)) {
                    throw new RuntimeException('The mailbox closed the connection.');
                }
            }
            $data .= (string) $chunk;
        }

        return $data;
    }
}
