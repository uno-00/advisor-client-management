import { describe, expect, it } from 'vitest';
import { IMPORT_TEMPLATE, mapClientRows, normalizeDate, parseCsv } from './csvParse';
import { renderTemplate, unknownPlaceholders } from './templates';

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, commas and newlines inside cells, CRLF and a BOM', () => {
    const text = '﻿Name,Note\r\n"Santos, Maria","He said ""hi"""\r\n"Multi\nline",x\r\n';
    expect(parseCsv(text)).toEqual([['Name', 'Note'], ['Santos, Maria', 'He said "hi"'], ['Multi\nline', 'x']]);
  });
  it('skips blank lines and keeps a last row without a newline', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([['a', 'b'], ['1', '2']]);
  });
});

describe('mapClientRows', () => {
  it('maps common header names in any order and defaults status to prospect', () => {
    const { rows, missing } = mapClientRows(parseCsv('Email,Surname,Given name,DOB\nana@example.test,Cruz,Ana,03/14/1988'));
    expect(missing).toEqual([]);
    expect(rows[0]).toEqual({ firstName: 'Ana', lastName: 'Cruz', phone: '', email: 'ana@example.test', birthDate: '1988-03-14', status: 'prospect' });
  });
  it('reports missing required columns', () => {
    expect(mapClientRows(parseCsv('Name,City\nAna,Makati')).missing).toEqual(['First name', 'Last name', 'Mobile or Email']);
  });
  it('the downloadable template maps cleanly', () => {
    const { rows, missing } = mapClientRows(parseCsv(IMPORT_TEMPLATE));
    expect(missing).toEqual([]);
    expect(rows).toHaveLength(2);
    expect(rows[1].status).toBe('prospect');
  });
  it('normalizes dates', () => {
    expect(normalizeDate('1/2/1990')).toBe('1990-01-02');
    expect(normalizeDate('1990-01-02')).toBe('1990-01-02');
    expect(normalizeDate('Jan 2')).toBe('Jan 2');
  });
});

describe('email templates', () => {
  it('fills known placeholders, leaves unknown ones visible, and never interprets HTML', () => {
    expect(renderTemplate('Hi {{first_name}}, {{ policy_number }} {{oops}}', { first_name: '<b>Ana</b>', policy_number: 'PL-1' })).toBe('Hi <b>Ana</b>, PL-1 {{oops}}');
    expect(unknownPlaceholders('{{first_name}} {{firstname}} {{x}} {{x}}')).toEqual(['firstname', 'x']);
  });
});
