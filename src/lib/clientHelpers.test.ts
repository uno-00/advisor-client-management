import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv';
import { MAX_UPLOAD_BYTES, formatBytes, validateUpload } from './files';
import { formatPhone, isPhMobile, normalizePhone } from './phone';

describe('phone', () => {
  it.each([
    ['0917 123 4567', '09171234567'],
    ['+63 917 123 4567', '09171234567'],
    ['+639171234567', '09171234567'],
    ['639171234567', '09171234567'],
    ['9171234567', '09171234567'],
    ['0917-123-4567', '09171234567'],
    ['', ''],
  ])('normalizes %j → %j', (input, expected) => expect(normalizePhone(input)).toBe(expected));

  it('recognizes PH mobiles only', () => {
    expect(isPhMobile('0917 123 4567')).toBe(true);
    expect(isPhMobile('+63 998 765 4321')).toBe(true);
    expect(isPhMobile('02 8123 4567')).toBe(false); // landline
    expect(isPhMobile('0817 123 4567')).toBe(false);
    expect(isPhMobile('0917 123 456')).toBe(false); // too short
  });

  it('formats for display', () => {
    expect(formatPhone('09171234567')).toBe('0917 123 4567');
    expect(formatPhone('+639171234567')).toBe('0917 123 4567');
    expect(formatPhone('n/a')).toBe('n/a');
  });
});

describe('validateUpload', () => {
  const ok = { name: 'valid-id.pdf', size: 200_000, type: 'application/pdf' };

  it('accepts allowed types within the size limit', () => {
    expect(validateUpload(ok).ok).toBe(true);
    expect(validateUpload({ name: 'Photo.JPG', size: 1000, type: 'image/jpeg' }).ok).toBe(true);
    expect(validateUpload({ name: 'scan.png', size: 1000, type: '' }).ok).toBe(true); // browser gave no type
  });

  it.each(['malware.exe', 'script.js', 'page.html', 'vector.svg', 'archive.zip', 'macro.xlsm', 'noextension'])('rejects %s', (name) => {
    expect(validateUpload({ ...ok, name }).ok).toBe(false);
  });

  it('rejects double-extension tricks', () => {
    expect(validateUpload({ ...ok, name: 'receipt.exe.pdf' }).ok).toBe(false);
    expect(validateUpload({ ...ok, name: 'invoice.php.png', type: 'image/png' }).ok).toBe(false);
  });

  it('rejects a declared type that contradicts the extension', () => {
    expect(validateUpload({ name: 'fake.pdf', size: 1000, type: 'image/png' }).ok).toBe(false);
  });

  it('enforces the 5 MB limit and empty files', () => {
    expect(validateUpload({ ...ok, size: MAX_UPLOAD_BYTES }).ok).toBe(true);
    const big = validateUpload({ ...ok, size: MAX_UPLOAD_BYTES + 1 });
    expect(big.ok).toBe(false);
    expect(big.error).toMatch(/too large/i);
    expect(validateUpload({ ...ok, size: 0 }).ok).toBe(false);
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(240_000)).toBe('234 KB');
    expect(formatBytes(2.5 * 1024 * 1024)).toBe('2.5 MB');
  });
});

describe('CSV export safety (formula injection)', () => {
  it.each(['=SUM(A1:A9)', '+1+1', '-2+3', '@cmd', '\tTAB'])('neutralizes %j', (input) => {
    expect(csvCell(input).replace(/^"/, '')).toMatch(/^'/);
  });

  it('quotes cells containing commas, quotes and newlines', () => {
    expect(csvCell('Santos, Maria')).toBe('"Santos, Maria"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it('leaves plain values and numbers alone, and blanks null/undefined', () => {
    expect(csvCell('Maria')).toBe('Maria');
    expect(csvCell(1250)).toBe('1250');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('builds a header + rows document', () => {
    expect(toCsv(['Name', 'Note'], [['Maria', '=1+1'], ['Jose', 'ok']])).toBe("Name,Note\r\nMaria,'=1+1\r\nJose,ok");
  });
});
