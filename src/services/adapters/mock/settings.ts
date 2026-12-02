// Mock Settings API: profile, automation rules, targets, client import (CSV), backups, activity log, password.
// Import never overwrites existing clients: duplicates are skipped and reported (Phase 4 import rule).
import type { SettingsApi } from '@/services/contracts';
import type { Client } from '@/types/domain';
import type { ImportJob, ImportPreview, ImportPreviewRow, ImportRowInput, ReminderRule } from '@/types/modules';
import { ageOn, daysFromToday, isValidISODate, todayManila } from '@/lib/manila';
import { isPhMobile, normalizePhone } from '@/lib/phone';
import { uid } from '@/lib/utils';
import { CALENDLY_RE } from '@/lib/calendly';
import { simulate } from './db';
import { invalid } from './common';
import { getState, pushActivity, pushAudit } from './store';

export const MAX_IMPORT_ROWS = 1000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NAME_RE = /^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u;

function checkRule(name: string, r: ReminderRule, e: Record<string, string[]>) {
  if (!Array.isArray(r.days) || r.days.some((d) => !Number.isInteger(d) || d < 0 || d > 60)) e[name] = ['Use whole days from 0 to 60.'];
  else if (new Set(r.days).size !== r.days.length) e[name] = ['Remove the duplicate day.'];
  else if (r.enabled && r.days.length === 0) e[name] = ['Add at least one reminder day, or turn this off.'];
  else if (r.days.length > 6) e[name] = ['Use at most 6 reminder days.'];
}

function previewRows(rows: ImportRowInput[]): ImportPreview {
  const s = getState();
  const seenPhone = new Set<string>();
  const seenEmail = new Set<string>();
  const out: ImportPreviewRow[] = rows.map((r, idx) => {
    const messages: string[] = [];
    const name = `${r.firstName} ${r.lastName}`.trim() || '(no name)';
    if (!r.firstName.trim() || !NAME_RE.test(r.firstName.trim())) messages.push('First name is missing or has invalid characters.');
    if (!r.lastName.trim() || !NAME_RE.test(r.lastName.trim())) messages.push('Last name is missing or has invalid characters.');
    if (!r.phone.trim() && !r.email.trim()) messages.push('Provide a mobile number or an email.');
    if (r.phone.trim() && !isPhMobile(r.phone)) messages.push('Mobile number is not a valid PH mobile.');
    if (r.email.trim() && !EMAIL_RE.test(r.email.trim())) messages.push('Email is not valid.');
    if (!['prospect', 'active', 'orphaned', 'inactive'].includes(r.status)) messages.push('Status must be prospect, active, orphaned or inactive.');
    if (r.birthDate) {
      if (!isValidISODate(r.birthDate) || daysFromToday(r.birthDate) >= 0) messages.push('Birth date must be a valid past date (YYYY-MM-DD).');
      else if (ageOn(r.birthDate) > 110) messages.push('Birth date looks wrong.');
    } else if (r.status !== 'prospect') messages.push('Birth date is required for clients.');
    if (messages.length) return { row: idx + 1, outcome: 'error' as const, name, messages };

    const phone = normalizePhone(r.phone);
    const email = r.email.trim().toLowerCase();
    const first = r.firstName.trim().toLowerCase();
    const last = r.lastName.trim().toLowerCase();
    const existing = s.clients.find((c) => !c.archivedAt && ((phone && normalizePhone(c.phone) === phone) || (email && c.email.toLowerCase() === email) || (!!r.birthDate && c.birthDate === r.birthDate && c.firstName.toLowerCase() === first && c.lastName.toLowerCase() === last)));
    const inFile = (phone && seenPhone.has(phone)) || (email && seenEmail.has(email));
    if (phone) seenPhone.add(phone);
    if (email) seenEmail.add(email);
    if (existing) return { row: idx + 1, outcome: 'duplicate' as const, name, messages: [`Matches existing client ${existing.firstName} ${existing.lastName}. It will be skipped, not overwritten.`] };
    if (inFile) return { row: idx + 1, outcome: 'duplicate' as const, name, messages: ['The same mobile or email appears earlier in this file. It will be skipped.'] };
    return { row: idx + 1, outcome: 'create' as const, name, messages: [] };
  });
  return { total: rows.length, create: out.filter((r) => r.outcome === 'create').length, duplicate: out.filter((r) => r.outcome === 'duplicate').length, error: out.filter((r) => r.outcome === 'error').length, rows: out };
}

const tooMany = () => invalid({ file: [`A file can have at most ${MAX_IMPORT_ROWS} rows. Split it and import in parts.`] });
const empty = () => invalid({ file: ['The file has no data rows.'] });

export const mockSettings: SettingsApi = {
  get: () => simulate(() => structuredClone(getState().settings), 200),

  updateProfile: (profile) =>
    simulate(() => {
      const e: Record<string, string[]> = {};
      if (profile.name.trim().length < 2 || profile.name.length > 80) e.name = ['Enter your full name (2–80 characters).'];
      if (!EMAIL_RE.test(profile.email.trim())) e.email = ['Enter a valid email address.'];
      if (!isPhMobile(profile.phone)) e.phone = ['Use a PH mobile number, e.g. 0917 123 4567.'];
      if (profile.agency.length > 80) e.agency = ['Keep it under 80 characters.'];
      if ((profile.licenseNo ?? '').length > 30) e.licenseNo = ['Keep it under 30 characters.'];
      const calendly = (profile.calendlyUrl ?? '').trim();
      if (calendly && (calendly.length > 255 || !CALENDLY_RE.test(calendly))) e.calendlyUrl = ['Paste your Calendly link, e.g. https://calendly.com/your-name/30min'];
      if (Object.keys(e).length) throw invalid(e);
      getState().settings.profile = { name: profile.name.trim(), email: profile.email.trim().toLowerCase(), phone: normalizePhone(profile.phone), agency: profile.agency.trim(), licenseNo: profile.licenseNo?.trim() || undefined, calendlyUrl: calendly || undefined };
      pushAudit('Updated profile', profile.email.trim());
    }, 300),

  updateAutomation: (a) =>
    simulate(() => {
      const e: Record<string, string[]> = {};
      checkRule('birthdays', a.birthdays, e);
      checkRule('anniversaries', a.anniversaries, e);
      checkRule('premiumReminders', a.premiumReminders, e);
      checkRule('policyReviews', a.policyReviews, e);
      if (!Number.isInteger(a.lapseThresholdDays) || a.lapseThresholdDays < 1 || a.lapseThresholdDays > 30) e.lapseThresholdDays = ['Use 1 to 30 days.'];
      if (Object.keys(e).length) throw invalid(e);
      const sort = (r: ReminderRule): ReminderRule => ({ enabled: r.enabled, days: [...r.days].sort((x, y) => y - x) });
      // Approval is always required; it is not part of the editable input.
      getState().settings.automation = { birthdays: sort(a.birthdays), anniversaries: sort(a.anniversaries), premiumReminders: sort(a.premiumReminders), policyReviews: sort(a.policyReviews), lapseThresholdDays: a.lapseThresholdDays, requireApproval: true };
      pushAudit('Updated automation rules', `Lapse threshold ${a.lapseThresholdDays} days`);
    }, 300),

  // Demo mode: the switch works; "Run now" prepares nothing (the real automation runs on the server).
  automationStatus: () => simulate(() => ({ paused: getState().automationPaused, lastRun: null }), 150),
  runAutomation: () => simulate(() => ({ ranAt: new Date().toISOString(), paused: getState().automationPaused, drafts: 0, tasks: 0, sent: 0, cancelled: 0, skipped: 0, notes: ['Demo mode: the automation runs on the real server.'] }), 300),
  pauseAutomation: (paused) =>
    simulate(() => {
      getState().automationPaused = paused;
      pushAudit(paused ? 'Paused automation' : 'Resumed automation', '');
    }, 200),

  updatePlanCharges: (rows) =>
    simulate(() => {
      const e: Record<string, string[]> = {};
      rows.forEach((r, i) => {
        if (r.type === 'pct_premium' && (r.value < 0 || r.value > 100)) e[`planCharges.${i}.value`] = ['Use a percentage from 0 to 100.'];
        if (r.type === 'monthly_amount' && (!Number.isInteger(r.value) || r.value < 0)) e[`planCharges.${i}.value`] = ['Enter a valid amount.'];
      });
      if (Object.keys(e).length) throw invalid(e);
      getState().settings.planCharges = rows.map((r) => ({ ...r, value: r.type === 'none' ? 0 : r.value }));
      pushAudit('Updated fund projection charges', rows.map((r) => r.plan).join(', '));
    }, 250),

  updateTarget: (cents) =>
    simulate(() => {
      if (!Number.isInteger(cents) || cents < 10_000_00) throw invalid({ monthlyApeCents: ['The monthly target must be at least ₱10,000.'] });
      if (cents > 1_000_000_000_00) throw invalid({ monthlyApeCents: ['The monthly target looks too large.'] });
      getState().settings.targets.monthlyApeCents = cents;
      pushAudit('Updated monthly sales target', `₱${(cents / 100).toLocaleString('en-PH')}`);
    }, 250),

  imports: () => simulate(() => [...getState().imports].sort((a, b) => b.at.localeCompare(a.at)), 200),

  previewImport: (rows) =>
    simulate(() => {
      if (rows.length === 0) throw empty();
      if (rows.length > MAX_IMPORT_ROWS) throw tooMany();
      return previewRows(rows);
    }, 350),

  runImport: (fileName, rows) =>
    simulate(() => {
      const s = getState();
      if (rows.length === 0) throw empty();
      if (rows.length > MAX_IMPORT_ROWS) throw tooMany();
      const preview = previewRows(rows);
      const today = todayManila();
      preview.rows.forEach((p) => {
        if (p.outcome !== 'create') return;
        const r = rows[p.row - 1];
        const client: Client = {
          id: uid('c'),
          firstName: r.firstName.trim(),
          lastName: r.lastName.trim(),
          email: r.email.trim().toLowerCase(),
          phone: normalizePhone(r.phone),
          birthDate: r.birthDate,
          status: r.status,
          clientSince: today,
          source: 'Import',
          tags: ['Imported'],
          dependents: [],
          documents: [],
          notes: [],
        };
        s.clients.unshift(client);
      });
      const job: ImportJob = {
        id: uid('imp'),
        fileName: fileName.slice(0, 120),
        kind: 'clients',
        status: preview.error > 0 ? 'completed_with_errors' : 'completed',
        total: preview.total,
        created: preview.create,
        updated: 0,
        skipped: preview.duplicate,
        errors: preview.error,
        at: new Date().toISOString(),
      };
      s.imports.unshift(job);
      pushActivity('client', `Imported ${job.created} clients from ${job.fileName}`);
      pushAudit('Imported clients', `${job.fileName} · ${job.created} created, ${job.skipped} skipped, ${job.errors} errors`);
      return job;
    }, 600),

  backups: () => simulate(() => [...getState().backups].sort((a, b) => b.at.localeCompare(a.at)), 200),

  createBackup: () =>
    simulate(() => {
      const s = getState();
      const json = JSON.stringify({ exportedAt: new Date().toISOString(), note: 'Demo data only', clients: s.clients, policies: s.policies, installments: s.installments, tasks: s.tasks, opportunities: s.opportunities, appointments: s.appointments, afterSales: s.afterSales, newBusiness: s.newBusiness, templates: s.templates }, null, 2);
      const record = { id: uid('bk'), at: new Date().toISOString(), kind: 'manual' as const, sizeBytes: new Blob([json]).size };
      s.backups.unshift(record);
      pushAudit('Created manual backup', `${(record.sizeBytes / 1024).toFixed(0)} KB`);
      return { record, json };
    }, 500),

  audit: () => simulate(() => [...getState().audit].sort((a, b) => b.at.localeCompare(a.at)), 200),

  changePassword: ({ current, next }) =>
    simulate(() => {
      const e: Record<string, string[]> = {};
      if (current.length < 6) e.current = ['Enter your current password.'];
      if (next.length < 10) e.next = ['Use at least 10 characters.'];
      else if (!/[A-Za-z]/.test(next) || !/\d/.test(next)) e.next = ['Include at least one letter and one number.'];
      else if (next === current) e.next = ['Choose a password you have not used here.'];
      if (Object.keys(e).length) throw invalid(e);
      pushAudit('Changed password', 'Demo mode: nothing was stored');
    }, 500),
};
