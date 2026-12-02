// Minimal RFC 4180 CSV parser (quotes, escaped quotes, commas/newlines inside quotes, CRLF, UTF-8 BOM)
// plus the client-import column mapping. Pure functions; nothing here touches the data store.
import type { ClientStatus } from '@/types/domain';
import type { ImportRowInput } from '@/types/modules';

/** Reads a file as UTF-8 text (FileReader fallback for browsers without Blob.text). */
export function readFileText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const HEADERS: Record<keyof ImportRowInput, string[]> = {
  firstName: ['first name', 'firstname', 'given name'],
  lastName: ['last name', 'lastname', 'surname', 'family name'],
  phone: ['mobile', 'mobile number', 'phone', 'phone number', 'cellphone'],
  email: ['email', 'email address', 'e-mail'],
  birthDate: ['birth date', 'birthdate', 'birthday', 'date of birth', 'dob'],
  status: ['status', 'type'],
};

export const IMPORT_TEMPLATE = 'First name,Last name,Mobile,Email,Birth date,Status\r\nMaria,Santos,0917 123 4567,maria@example.test,1988-03-14,active\r\nJose,Reyes,0918 765 4321,,1990-11-02,prospect\r\n';

/** `MM/DD/YYYY` (Excel PH default) or `YYYY-MM-DD` → `YYYY-MM-DD`. Anything else is returned unchanged so validation reports it. */
export function normalizeDate(v: string): string {
  const s = v.trim();
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  return s;
}

export interface MappedImport {
  rows: ImportRowInput[];
  /** Required columns that could not be found in the header row. */
  missing: string[];
}

export function mapClientRows(table: string[][]): MappedImport {
  if (table.length === 0) return { rows: [], missing: ['First name', 'Last name'] };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const idx = Object.fromEntries((Object.keys(HEADERS) as (keyof ImportRowInput)[]).map((k) => [k, header.findIndex((h) => HEADERS[k].includes(h))])) as Record<keyof ImportRowInput, number>;
  const missing = [idx.firstName < 0 && 'First name', idx.lastName < 0 && 'Last name', idx.phone < 0 && idx.email < 0 && 'Mobile or Email'].filter(Boolean) as string[];
  const get = (r: string[], k: keyof ImportRowInput) => (idx[k] >= 0 ? (r[idx[k]] ?? '').trim() : '');
  const rows = table.slice(1).map((r) => {
    const status = get(r, 'status').toLowerCase();
    return {
      firstName: get(r, 'firstName'),
      lastName: get(r, 'lastName'),
      phone: get(r, 'phone'),
      email: get(r, 'email'),
      birthDate: normalizeDate(get(r, 'birthDate')),
      // "client" → active; "orphaned client" / "orphan" → orphaned.
      status: (status === 'client' ? 'active' : /^orphan/.test(status) ? 'orphaned' : status || 'prospect') as ClientStatus,
    };
  });
  return { rows, missing };
}
