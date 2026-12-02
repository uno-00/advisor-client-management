import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Database, Download, FileUp, History, KeyRound, LogOut, ShieldCheck, Upload, UserRound, Zap } from 'lucide-react';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Field, Input } from '@/components/ui/FormField';
import { Skeleton } from '@/components/ui/Feedback';
import { Switch } from '@/components/ui/Switch';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { Notice, PageHeader } from '@/components/layout/PageParts';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useAudit, useAutomationStatus, useBackups, useChangePassword, usePauseAutomation, useRunAutomation, useCreateBackup, useImports, usePreviewImport, useRunImport, useSettings, useUpdateAutomation, useUpdateProfile, useUpdateTarget } from '@/features/modules/hooks';
import { userMessage, isLiveApi } from '@/services';
import { IMPORT_TEMPLATE, mapClientRows, parseCsv, readFileText } from '@/lib/csvParse';
import { formatBytes } from '@/lib/files';
import { toFieldErrors } from '@/lib/formErrors';
import { centsToPesos, pesosToCents } from '@/lib/money';
import { formatPhone } from '@/lib/phone';
import { cn, timeAgo } from '@/lib/utils';
import { PlanChargesCard } from '@/features/policies/components/PlanChargesCard';
import type { AdvisorSettings, ImportPreview, ImportRowInput, ReminderRule } from '@/types/modules';
import { TwoFactorCard } from '@/features/settings/TwoFactorCard';

type Section = 'profile' | 'automation' | 'import' | 'backup' | 'activity' | 'security';
const SECTIONS: { key: Section; label: string; icon: typeof UserRound }[] = [
  { key: 'profile', label: 'Profile & targets', icon: UserRound },
  { key: 'automation', label: 'Automation', icon: Zap },
  { key: 'import', label: 'Import & export', icon: Upload },
  { key: 'backup', label: 'Backup', icon: Database },
  { key: 'activity', label: 'Activity log', icon: History },
  { key: 'security', label: 'Security', icon: ShieldCheck },
];

export default function SettingsPage() {
  const { section } = useParams();
  const navigate = useNavigate();
  const current: Section = SECTIONS.some((s) => s.key === section) ? (section as Section) : 'profile';
  const { data: settings, isPending } = useSettings();

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <PageHeader title="Settings" subtitle="Your profile, reminder rules, data import and security." />
      <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
        <nav aria-label="Settings sections" className="flex gap-1 overflow-x-auto lg:flex-col">
          {SECTIONS.map((s) => (
            <button
              key={s.key}
              aria-current={current === s.key ? 'page' : undefined}
              onClick={() => navigate(`/settings/${s.key}`)}
              className={cn('flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors cursor-pointer', current === s.key ? 'bg-navy-50 text-navy-800' : 'text-slate-600 hover:bg-slate-100')}
            >
              <s.icon className="h-4 w-4" /> {s.label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 space-y-4">
          {isPending || !settings ? (
            <Skeleton className="h-64 w-full" />
          ) : (
            <>
              {current === 'profile' && (
                <>
                  <ProfileSection settings={settings} />
                  <PlanChargesCard settings={settings} />
                </>
              )}
              {current === 'automation' && <AutomationSection settings={settings} />}
              {current === 'import' && <ImportSection />}
              {current === 'backup' && <BackupSection />}
              {current === 'activity' && <ActivitySection />}
              {current === 'security' && <SecuritySection />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Profile & targets ------------------------------ */
function ProfileSection({ settings }: { settings: AdvisorSettings }) {
  const toast = useToast();
  const update = useUpdateProfile();
  const target = useUpdateTarget();
  const [p, setP] = useState(settings.profile);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [goal, setGoal] = useState(centsToPesos(settings.targets.monthlyApeCents));
  const [goalError, setGoalError] = useState<string>();
  const set = (k: keyof AdvisorSettings['profile']) => (e: { target: { value: string } }) => setP((v) => ({ ...v, [k]: e.target.value }));

  const save = async () => {
    setErrors({});
    try {
      await update.mutateAsync(p);
      toast({ kind: 'success', title: 'Profile saved' });
    } catch (e) {
      const fe = toFieldErrors(e);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not save', description: userMessage(e) });
    }
  };

  const saveGoal = async () => {
    const cents = pesosToCents(goal);
    if (cents === null) return setGoalError('Enter an amount, e.g. 1,200,000');
    setGoalError(undefined);
    try {
      await target.mutateAsync(cents);
      toast({ kind: 'success', title: 'Monthly target saved', description: 'The dashboard and reports now use it.' });
    } catch (e) {
      setGoalError(toFieldErrors(e)?.monthlyApeCents ?? userMessage(e));
    }
  };

  return (
    <>
      <Card>
        <CardHeader title="Profile" subtitle="Used as the signature in emails ({{advisor_name}})." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="pf-name" required error={errors.name}><Input id="pf-name" value={p.name} onChange={set('name')} error={errors.name} /></Field>
          <Field label="Email" htmlFor="pf-email" required error={errors.email}><Input id="pf-email" type="email" value={p.email} onChange={set('email')} error={errors.email} /></Field>
          <Field label="Mobile number" htmlFor="pf-phone" required error={errors.phone}><Input id="pf-phone" value={formatPhone(p.phone)} onChange={set('phone')} error={errors.phone} /></Field>
          <Field label="Agency / unit" htmlFor="pf-agency" error={errors.agency}><Input id="pf-agency" value={p.agency} onChange={set('agency')} error={errors.agency} /></Field>
          <Field label="License no." htmlFor="pf-license" error={errors.licenseNo}><Input id="pf-license" value={p.licenseNo ?? ''} onChange={set('licenseNo')} error={errors.licenseNo} /></Field>
          <div className="sm:col-span-2">
            <Field
              label="Calendly link"
              htmlFor="pf-calendly"
              error={errors.calendlyUrl}
              hint="Optional. Your Calendly scheduling link. When you write an email, “Insert Calendly link” adds it so the client can pick a schedule. Bookings stay in Calendly."
            >
              <Input id="pf-calendly" type="url" inputMode="url" placeholder="https://calendly.com/your-name/30min" value={p.calendlyUrl ?? ''} onChange={set('calendlyUrl')} error={errors.calendlyUrl} />
            </Field>
          </div>
          <div className="flex items-end justify-end sm:col-span-2"><Button loading={update.isPending} onClick={() => void save()}>Save profile</Button></div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Monthly sales target" subtitle="Annualized premium (APE) you aim to issue each month." />
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="w-60"><Field label="Target (₱ per month)" htmlFor="pf-goal" error={goalError}><Input id="pf-goal" inputMode="decimal" value={goal} onChange={(e) => setGoal(e.target.value)} error={goalError} /></Field></div>
          <Button variant="secondary" loading={target.isPending} onClick={() => void saveGoal()}>Save target</Button>
        </CardBody>
      </Card>
    </>
  );
}

/* ------------------------------ Automation ------------------------------ */
function AutomationRunCard() {
  const toast = useToast();
  const { data: status } = useAutomationStatus();
  const run = useRunAutomation();
  const pause = usePauseAutomation();
  const last = status?.lastRun;
  const paused = status?.paused ?? false;

  const runNow = () =>
    run.mutate(undefined, {
      onSuccess: (r) =>
        toast({
          kind: r.paused ? 'info' : 'success',
          title: r.paused ? 'Automation is paused' : 'Automation ran',
          description: r.paused ? 'Nothing was prepared. Resume it first.' : `${r.drafts} ${r.drafts === 1 ? 'draft' : 'drafts'} for your approval, ${r.tasks} ${r.tasks === 1 ? 'task' : 'tasks'}.`,
        }),
      onError: (e) => toast({ kind: 'error', title: 'Could not run the automation', description: userMessage(e) }),
    });
  const togglePause = (v: boolean) =>
    pause.mutate(v, {
      onSuccess: () => toast({ kind: 'info', title: v ? 'Automation paused' : 'Automation resumed', description: v ? 'No drafts or tasks are prepared and no scheduled email is sent until you resume it.' : 'It runs again from the next hour.' }),
      onError: (e) => toast({ kind: 'error', title: 'Could not change it', description: userMessage(e) }),
    });

  return (
    <Card>
      <CardHeader
        title="Daily automation"
        subtitle="Prepares greetings, premium reminders and tasks for you. Every email still waits for your approval."
        action={<Button variant="secondary" loading={run.isPending} disabled={paused} onClick={runNow}>Run now</Button>}
      />
      <CardBody className="space-y-4">
        <div className="flex items-start gap-3">
          <Switch id="automation-paused" checked={paused} disabled={pause.isPending} onChange={togglePause} label="Pause all automation" />
          <div className="text-sm">
            <p className="font-medium text-slate-800">Pause all automation</p>
            <p className="text-slate-500">While paused, nothing is prepared and no scheduled email is sent.</p>
          </div>
        </div>
        <p className="text-sm text-slate-600" aria-live="polite">
          {last
            ? `Last run ${timeAgo(last.ranAt)}: ${last.paused ? 'paused, nothing done' : `${last.drafts} ${last.drafts === 1 ? 'draft' : 'drafts'}, ${last.tasks} ${last.tasks === 1 ? 'task' : 'tasks'}, ${last.sent} scheduled ${last.sent === 1 ? 'email' : 'emails'} sent, ${last.cancelled} ${last.cancelled === 1 ? 'reminder' : 'reminders'} cancelled (paid)`}.`
            : 'It has not run yet. It runs every hour from 6:00 AM to 9:00 PM while AdvisorDesk is running.'}
        </p>
        {last?.notes?.length ? (
          <ul className="list-disc space-y-1 pl-5 text-xs text-amber-700">{last.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        ) : null}
      </CardBody>
    </Card>
  );
}

const RULES: { key: 'birthdays' | 'anniversaries' | 'premiumReminders' | 'policyReviews'; label: string; help: string }[] = [
  { key: 'birthdays', label: 'Birthday greetings', help: 'Days before the birthday to prepare a greeting draft' },
  { key: 'anniversaries', label: 'Policy anniversaries', help: 'Days before the anniversary' },
  { key: 'premiumReminders', label: 'Premium reminders', help: 'Days before the due date (also repeated after, while unpaid)' },
  { key: 'policyReviews', label: 'Policy review reminders', help: 'Days before a Policy Review appointment' },
];

const daysToText = (r: ReminderRule) => r.days.join(', ');
const textToDays = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean).map(Number);

function AutomationSection({ settings }: { settings: AdvisorSettings }) {
  const toast = useToast();
  const update = useUpdateAutomation();
  const a = settings.automation;
  const [enabled, setEnabled] = useState(() => Object.fromEntries(RULES.map((r) => [r.key, a[r.key].enabled])) as Record<string, boolean>);
  const [days, setDays] = useState(() => Object.fromEntries(RULES.map((r) => [r.key, daysToText(a[r.key])])) as Record<string, string>);
  const [threshold, setThreshold] = useState(String(a.lapseThresholdDays));
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = async () => {
    setErrors({});
    const rule = (k: string): ReminderRule => ({ enabled: enabled[k], days: textToDays(days[k]) });
    try {
      await update.mutateAsync({ birthdays: rule('birthdays'), anniversaries: rule('anniversaries'), premiumReminders: rule('premiumReminders'), policyReviews: rule('policyReviews'), lapseThresholdDays: Number(threshold) });
      toast({ kind: 'success', title: 'Automation rules saved' });
    } catch (e) {
      const fe = toFieldErrors(e);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not save', description: userMessage(e) });
    }
  };

  return (
    <>
      <AutomationRunCard />
      <Card>
        <CardHeader title="Approval" />
        <CardBody>
          <div className="flex items-start gap-3">
            <Switch checked disabled onChange={() => undefined} label="Require my approval before any email is sent" />
            <div className="text-sm">
              <p className="font-medium text-slate-800">Require my approval before any email is sent</p>
              <p className="text-slate-500">Always on. Automation only prepares drafts; you approve and send each one.</p>
            </div>
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Reminder timing" subtitle="Comma-separated days, e.g. 7, 3, 0 (0 = on the day)." />
        <CardBody className="space-y-4">
          <Notice>{isLiveApi ? "Every day from 6:00 AM, AdvisorDesk uses these timings to prepare birthday and anniversary greetings and premium reminders (as drafts in the Email Center), and tasks for policy reviews, overdue premiums and clients without an email. Each one is prepared only once." : "In this demo, reminders are not generated on a schedule yet. These rules are saved now and run once the backend is connected."}</Notice>
          {RULES.map((r) => (
            <div key={r.key} className="grid items-start gap-3 sm:grid-cols-[1fr_200px]">
              <div className="flex items-start gap-3">
                <Switch id={`rule-${r.key}`} checked={enabled[r.key]} onChange={(v) => setEnabled((s) => ({ ...s, [r.key]: v }))} label={r.label} />
                <div className="text-sm"><p className="font-medium text-slate-800">{r.label}</p><p className="text-slate-500">{r.help}</p></div>
              </div>
              <Field label="Days" htmlFor={`days-${r.key}`} error={errors[r.key]}>
                <Input id={`days-${r.key}`} value={days[r.key]} disabled={!enabled[r.key]} onChange={(e) => setDays((s) => ({ ...s, [r.key]: e.target.value }))} error={errors[r.key]} />
              </Field>
            </div>
          ))}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Anticipated lapse" subtitle="When an unpaid premium starts showing on the Anticipated Lapses list." />
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="w-48"><Field label="Days past due" htmlFor="lapse-days" error={errors.lapseThresholdDays} hint="You confirmed 5"><Input id="lapse-days" type="number" min={1} max={30} value={threshold} onChange={(e) => setThreshold(e.target.value)} error={errors.lapseThresholdDays} /></Field></div>
          <p className="pb-2 text-sm text-slate-500">This only flags the policy. It never lapses it.</p>
        </CardBody>
      </Card>
      <div className="flex justify-end"><Button loading={update.isPending} onClick={() => void save()}>Save automation rules</Button></div>
    </>
  );
}

/* ------------------------------ Import & export ------------------------------ */
const OUTCOME = { create: { tone: 'success' as const, label: 'Will be added' }, duplicate: { tone: 'warning' as const, label: 'Duplicate — skipped' }, error: { tone: 'danger' as const, label: 'Error — skipped' } };

function ImportSection() {
  const toast = useToast();
  const { data: imports = [] } = useImports();
  const preview = usePreviewImport();
  const run = useRunImport();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ImportRowInput[]>([]);
  const [result, setResult] = useState<ImportPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const resetAll = () => {
    setFileName('');
    setRows([]);
    setResult(null);
    setError(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const onFile = async (file?: File) => {
    resetAll();
    if (!file) return;
    if (/\.xlsx?$/i.test(file.name)) return setError('Excel files can be imported once the backend is connected. For now, in Excel choose File → Save As → “CSV UTF-8”, then import that file.');
    if (!/\.csv$/i.test(file.name)) return setError('Choose a .csv file.');
    if (file.size > 2 * 1024 * 1024) return setError('The file is larger than 2 MB. Split it into smaller files.');
    const mapped = mapClientRows(parseCsv(await readFileText(file)));
    if (mapped.missing.length) return setError(`Missing columns: ${mapped.missing.join(', ')}. Download the template to see the expected headers.`);
    setFileName(file.name);
    setRows(mapped.rows);
    try {
      setResult(await preview.mutateAsync(mapped.rows));
    } catch (e) {
      setError(toFieldErrors(e)?.file ?? userMessage(e));
    }
  };

  const doImport = async () => {
    try {
      const job = await run.mutateAsync({ fileName, rows });
      toast({ kind: 'success', title: 'Import finished', description: `${job.created} added, ${job.skipped} duplicates skipped, ${job.errors} rows with errors.` });
      resetAll();
    } catch (e) {
      toast({ kind: 'error', title: 'Import failed', description: userMessage(e) });
    }
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob(['﻿', IMPORT_TEMPLATE], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'client-import-template.csv' });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Card>
        <CardHeader title="Import clients" subtitle="From a CSV file. You see a preview first; nothing is saved until you confirm." />
        <CardBody className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>Download the template and fill it in (or use your own file with the same headers).</li>
            <li>Choose the file. Every row is checked and compared with your existing clients.</li>
            <li>Review the preview, then import. Duplicates are skipped. Existing clients are never overwritten.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={downloadTemplate}>Download template</Button>
            <input ref={fileRef} id="import-file" type="file" accept=".csv,.xlsx,.xls" className="sr-only" aria-label="Choose a CSV file to import" onChange={(e) => void onFile(e.target.files?.[0])} />
            <Button leftIcon={<FileUp className="h-4 w-4" />} loading={preview.isPending} onClick={() => fileRef.current?.click()}>Choose CSV file</Button>
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          {result && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 rounded-xl bg-slate-50 px-4 py-3 text-sm">
                <span className="font-medium text-slate-800">{fileName}</span>
                <span className="text-slate-600">{result.total} rows</span>
                <StatusBadge tone="success" label={`${result.create} to add`} />
                <StatusBadge tone="warning" label={`${result.duplicate} duplicates`} />
                <StatusBadge tone="danger" label={`${result.error} errors`} />
              </div>
              <div className="max-h-72 overflow-auto rounded-xl border border-line">
                <table className="w-full text-sm">
                  <caption className="sr-only">Import preview</caption>
                  <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500"><tr><th scope="col" className="px-3 py-2 font-medium">Row</th><th scope="col" className="px-3 py-2 font-medium">Name</th><th scope="col" className="px-3 py-2 font-medium">Result</th><th scope="col" className="px-3 py-2 font-medium">Details</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {result.rows.map((r) => (
                      <tr key={r.row}>
                        <td className="px-3 py-2 tabular-nums text-slate-500">{r.row + 1}</td>
                        <td className="px-3 py-2 text-slate-800">{r.name}</td>
                        <td className="px-3 py-2"><StatusBadge tone={OUTCOME[r.outcome].tone} label={OUTCOME[r.outcome].label} /></td>
                        <td className="px-3 py-2 text-xs text-slate-600">{r.messages.join(' ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={resetAll}>Cancel</Button>
                <Button disabled={result.create === 0} loading={run.isPending} onClick={() => void doImport()}>Import {result.create} {result.create === 1 ? 'client' : 'clients'}</Button>
              </div>
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Import history" />
        <CardBody>
          <ul className="divide-y divide-line">
            {imports.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1"><p className="truncate font-medium text-slate-800">{j.fileName}</p><p className="text-xs text-slate-500">{timeAgo(j.at)} · {j.created} added · {j.updated} updated · {j.skipped} skipped · {j.errors} errors</p></div>
                <StatusBadge tone={j.status === 'completed' ? 'success' : j.status === 'failed' ? 'danger' : 'warning'} label={j.status === 'completed' ? 'Completed' : j.status === 'failed' ? 'Failed' : 'Completed with errors'} />
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Export" subtitle="Clients, policies and premium data as CSV (opens in Excel)." />
        <CardBody><Link to="/reports" className="text-sm font-medium text-navy-700 hover:underline">Go to Reports &amp; Analytics → Export</Link></CardBody>
      </Card>
    </>
  );
}

/* ------------------------------ Backup ------------------------------ */
function BackupSection() {
  const toast = useToast();
  const { data: backups = [] } = useBackups();
  const create = useCreateBackup();
  const backup = () =>
    create.mutate(undefined, {
      onSuccess: ({ json, record }) => {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = Object.assign(document.createElement('a'), { href: url, download: `advisordesk-backup-${record.at.slice(0, 10)}.json` });
        a.click();
        URL.revokeObjectURL(url);
        toast({ kind: 'success', title: 'Backup downloaded', description: formatBytes(record.sizeBytes) });
      },
      onError: (e) => toast({ kind: 'error', title: 'Backup failed', description: userMessage(e) }),
    });
  return (
    <Card>
      <CardHeader title="Backups" subtitle="Download a copy of your data at any time." action={<Button loading={create.isPending} leftIcon={<Download className="h-4 w-4" />} onClick={backup}>Back up now</Button>} />
      <CardBody className="space-y-4">
        <Notice>{isLiveApi ? "AdvisorDesk makes a full backup (all records and saved files) on this computer once a day and keeps the last 14. To restore one, run restore-backup.bat in the AdvisorDesk folder: it asks you to confirm and saves your current data first. “Back up now” also downloads a copy of your records (JSON) to keep somewhere else, such as a USB drive." : "Demo mode: “Back up now” downloads your current (sample) data as a JSON file. Restoring a backup is available once the real database is connected, and will always ask you to confirm first."}</Notice>
        <ul className="divide-y divide-line">
          {backups.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="text-slate-800">{new Date(b.at).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila' })}</span>
              <span className="text-xs text-slate-500">{b.kind === 'manual' ? 'Downloaded copy (JSON)' : 'Full backup on this computer'} · {formatBytes(b.sizeBytes)}</span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

/* ------------------------------ Activity log ------------------------------ */
function ActivitySection() {
  const { data: audit = [], isPending } = useAudit();
  return (
    <Card>
      <CardHeader title="Activity log" subtitle="Sign-ins, approvals, exports, imports and other important actions." />
      <CardBody>
        {isPending ? <Skeleton className="h-40 w-full" /> : (
          <ul className="divide-y divide-line">
            {audit.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span><span className="font-medium text-slate-800">{a.action}</span> <span className="text-slate-500">· {a.target}</span></span>
                <span className="text-xs text-slate-500">{timeAgo(a.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}

/* ------------------------------ Security ------------------------------ */
function SecuritySection() {
  const toast = useToast();
  const { logout } = useAuth();
  const change = useChangePassword();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [signOut, setSignOut] = useState(false);
  useEffect(() => setErrors({}), [current, next, confirm]);

  const save = async () => {
    if (next !== confirm) return setErrors({ confirm: 'The passwords do not match.' });
    try {
      await change.mutateAsync({ current, next });
      toast({ kind: 'success', title: 'Password changed', description: isLiveApi ? 'Other devices have been signed out.' : 'Demo mode: nothing was stored.' });
      setCurrent('');
      setNext('');
      setConfirm('');
    } catch (e) {
      const fe = toFieldErrors(e);
      if (fe) setErrors(fe);
      else toast({ kind: 'error', title: 'Could not change the password', description: userMessage(e) });
    }
  };

  return (
    <>
      <TwoFactorCard />
      <Card>
        <CardHeader title="Change password" subtitle="At least 10 characters, with a letter and a number." />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Current password" htmlFor="pw-current" error={errors.current}><Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} error={errors.current} /></Field>
          <Field label="New password" htmlFor="pw-next" error={errors.next}><Input id="pw-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} error={errors.next} /></Field>
          <Field label="Repeat new password" htmlFor="pw-confirm" error={errors.confirm}><Input id="pw-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} error={errors.confirm} /></Field>
          <div className="flex justify-end sm:col-span-3"><Button leftIcon={<KeyRound className="h-4 w-4" />} loading={change.isPending} disabled={!current || !next} onClick={() => void save()}>Change password</Button></div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Session" />
        <CardBody className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="text-slate-600">You are signed in on this device. Sessions end after a period of inactivity.</p>
          <Button variant="secondary" leftIcon={<LogOut className="h-4 w-4" />} onClick={() => setSignOut(true)}>Sign out</Button>
        </CardBody>
      </Card>
      <ConfirmDialog open={signOut} onClose={() => setSignOut(false)} title="Sign out?" confirmLabel="Sign out" consequences={['Unsaved changes on open forms will be lost.']} onConfirm={() => void logout()} />
    </>
  );
}
