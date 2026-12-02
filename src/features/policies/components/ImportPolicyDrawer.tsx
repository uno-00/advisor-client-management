// "Import from PDF": choose a Policy Information Report → it is read on this computer → review → save.
// Nothing is saved until the advisor clicks Save, and the PDF itself is never uploaded.
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, FileText, Upload } from 'lucide-react';
import { Drawer } from '@/components/ui/Drawer';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/FormField';
import { Notice } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { api, isApiError, userMessage } from '@/services';
import { formatPeso } from '@/lib/money';
import { MODE_LABEL } from '@/lib/premiums';
import { dayOffset, todayManila } from '@/lib/manila';
import { formatDate } from '@/lib/utils';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import type { ClientRow } from '@/types/clients';
import type { BeneficiaryDesignation } from '@/types/domain';
import { DESIGNATION_LABEL, METHOD_LABEL, PREMIUM_PAYING_LABEL, PRODUCT_LABEL } from '../constants';
import { useImportPolicyReport } from '../hooks';
import { parsePolicyReport, type PolicyReport } from '../import/prismReport';
import { allocationPlan, blockingIssues, initialEdits, toImportInput, type ImportEdits } from '../import/importInput';
import { PdfReadError, readPdfText, type ReadProgress } from '../import/ocr';

type Step = 'pick' | 'reading' | 'review';

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z]/g, '');

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function Facts({ rows }: { rows: [string, string | undefined][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 border-b border-line/60 py-1">
          <dt className="text-slate-500">{k}</dt>
          <dd className="text-right font-medium text-slate-800">{v || <span className="font-normal text-slate-400">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

const money = (c?: number) => (c === undefined ? undefined : formatPeso(c));
const date = (d?: string) => (d ? formatDate(d) : undefined);

/** `goTo`: open the client's profile (from the Clients page) or the policy page (from the Policies page) after saving. */
export function ImportPolicyDrawer({ open, onClose, goTo = 'policy' }: { open: boolean; onClose: () => void; goTo?: 'client' | 'policy' }) {
  const toast = useToast();
  const navigate = useNavigate();
  const save = useImportPolicyReport();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('pick');
  const [fileName, setFileName] = useState('');
  const [progress, setProgress] = useState<ReadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<PolicyReport | null>(null);
  const [edits, setEdits] = useState<ImportEdits | null>(null);
  const [matches, setMatches] = useState<ClientRow[]>([]);
  const [existingPolicy, setExistingPolicy] = useState<{ id: string; ownerId: string; ownerName: string } | null>(null);

  useEffect(() => {
    if (open) {
      setStep('pick');
      setError(null);
      setReport(null);
      setEdits(null);
      setMatches([]);
      setExistingPolicy(null);
      setProgress(null);
    }
  }, [open]);

  const set = <K extends keyof ImportEdits>(k: K, v: ImportEdits[K]) => setEdits((e) => (e ? { ...e, [k]: v } : e));
  const setClient = (k: keyof ImportEdits['client'], v: string) => setEdits((e) => (e ? { ...e, client: { ...e.client, [k]: v } } : e));

  const read = async (file: File) => {
    setError(null);
    setFileName(file.name);
    setStep('reading');
    try {
      const { text, fields } = await readPdfText(file, setProgress);
      const r = parsePolicyReport(text, fields);
      if (!r.policyNumber && !r.owner && !r.productName) {
        throw new PdfReadError('This does not look like a Policy Information Report. Nothing could be read from it.');
      }
      // Existing client with the same name (first + last) → attach to them by default.
      let found: ClientRow[] = [];
      if (r.owner) {
        const rows = await api.clients.listAll({ q: r.owner.lastName });
        found = rows.filter((c) => norm(c.fullName).includes(norm(r.owner!.lastName)));
      }
      const exact = r.owner ? found.find((c) => norm(c.fullName) === norm(`${r.owner!.firstName}${r.owner!.lastName}`) || norm(c.fullName) === norm(r.owner!.fullName)) : undefined;
      // Existing policy with the same number → it will be updated.
      let existing: typeof existingPolicy = null;
      if (r.policyNumber) {
        const p = (await api.policies.listAll({ q: r.policyNumber })).find((x) => x.policyNumber.toUpperCase() === r.policyNumber);
        if (p) existing = { id: p.id, ownerId: p.ownerId, ownerName: p.ownerName };
      }
      const initial = initialEdits(r, existing?.ownerId ?? exact?.id ?? '');
      setMatches(existing && !found.some((c) => c.id === existing.ownerId) ? [{ id: existing.ownerId, fullName: existing.ownerName } as ClientRow, ...found] : found);
      setExistingPolicy(existing);
      setReport(r);
      setEdits(initial);
      setStep('review');
    } catch (e) {
      setError(e instanceof PdfReadError ? e.message : 'The PDF could not be read. Try again, or register the policy by hand.');
      setStep('pick');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const issues = edits && report ? blockingIssues(edits, report) : [];
  const setBeneficiary = (i: number, v: { designation?: BeneficiaryDesignation; irrevocable?: boolean }) =>
    setEdits((e) =>
      e
        ? {
            ...e,
            beneficiaryDesignations: v.designation ? e.beneficiaryDesignations.map((d, j) => (j === i ? v.designation! : d)) : e.beneficiaryDesignations,
            beneficiaryIrrevocable: v.irrevocable !== undefined ? e.beneficiaryIrrevocable.map((x, j) => (j === i ? v.irrevocable! : x)) : e.beneficiaryIrrevocable,
          }
        : e,
    );
  const setPercent = (i: number, v: string) => setEdits((e) => (e ? { ...e, beneficiaryPercents: e.beneficiaryPercents.map((p, j) => (j === i ? v.replace(/[^0-9]/g, '').slice(0, 3) : p)) } : e));

  const submit = async () => {
    if (!report || !edits || issues.length) return;
    setError(null);
    try {
      const res = await save.mutateAsync(toImportInput(report, edits));
      toast({
        kind: 'success',
        title: res.policyCreated ? 'Policy imported' : 'Policy updated from the report',
        description: `${edits.policyNumber}${res.clientCreated ? ' · new client added' : ''}`,
      });
      onClose();
      navigate(goTo === 'client' ? `/clients/${res.clientId}` : `/policies/${res.policyId}`);
    } catch (e) {
      if (isApiError(e) && e.isValidation) setError(Object.values(e.errors).flat().join(' '));
      else setError(userMessage(e));
    }
  };

  const pct = progress && progress.pages ? Math.round(((progress.page - 1 + progress.ratio) / progress.pages) * 100) : 0;
  const today = todayManila();
  const overdueFromPaidTo = report?.paidToDate && report.paidToDate < today && (edits?.status === 'in_force' || edits?.status === 'reinstated');

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title="Import client from PDF"
      description="Read a Policy Information Report. The client, policy, premium schedule and policy delivery (After Sales) are filled in for you to check."
      footer={
        step === 'review' ? (
          <>
            <Button variant="secondary" onClick={() => setStep('pick')}>Choose another PDF</Button>
            <Button onClick={() => void submit()} loading={save.isPending} disabled={issues.length > 0}>
              {existingPolicy ? 'Update policy' : 'Save client & policy'}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        )
      }
    >
      <div className="space-y-6">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {step === 'pick' && (
          <>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files[0];
                if (f) void read(f);
              }}
              className="flex w-full flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-line px-6 py-12 text-center hover:border-gold-400 hover:bg-gold-50/40 cursor-pointer"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gold-50 text-gold-600"><Upload className="h-6 w-6" /></span>
              <span className="text-sm font-semibold text-slate-800">Choose the Policy Information Report (PDF)</span>
              <span className="text-xs text-slate-500">or drop it here · one policy per PDF</span>
            </button>
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Policy Information Report PDF" onChange={(e) => e.target.files?.[0] && void read(e.target.files[0])} />
            <Notice>The PDF is read on this computer and is not uploaded or stored. You will see everything that was read before anything is saved.</Notice>
          </>
        )}

        {step === 'reading' && (
          <div className="flex flex-col items-center gap-4 py-14 text-center" aria-live="polite">
            <FileText className="h-10 w-10 text-gold-500" />
            <div>
              <p className="text-sm font-semibold text-slate-800">Reading {fileName}…</p>
              <p className="mt-1 text-xs text-slate-500">
                {progress?.stage === 'reading' ? `Page ${progress.page} of ${progress.pages}` : 'Opening the PDF'} · this takes a few seconds per page
              </p>
            </div>
            <div className="h-2 w-64 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-gold-500 transition-all" style={{ width: `${Math.max(5, pct)}%` }} />
            </div>
          </div>
        )}

        {step === 'review' && report && edits && (
          <>
            {(report.warnings.length > 0 || overdueFromPaidTo || existingPolicy || (edits.status && edits.status !== 'in_force')) && (
              <div className="space-y-2">
                {existingPolicy && <Notice>Policy {edits.policyNumber} is already in your records ({existingPolicy.ownerName}). Saving updates it with this report: values, riders, funds, beneficiaries and status.</Notice>}
                {overdueFromPaidTo && (
                  <Notice tone="warning">
                    The report says premiums are paid to <strong>{formatDate(report.paidToDate!)}</strong>. Premiums from that date on will show as unpaid (overdue) until you record their payments.
                  </Notice>
                )}
                {edits.status && edits.status !== 'in_force' && <Notice tone="warning">The contract status on the report is <strong>{POLICY_STATUS_LABEL[edits.status]}</strong>. The policy will be saved with that status.</Notice>}
                {report.warnings.map((w) => (
                  <p key={w} className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{w}</p>
                ))}
              </div>
            )}

            <Section title="Client" hint="The report has no birth date, mobile number or email. Add them now or later; the client is tagged so it is easy to find.">
              {matches.length > 0 && (
                <Field label="Save to" htmlFor="imp-client">
                  <Select id="imp-client" value={edits.clientId} onChange={(e) => set('clientId', e.target.value)} disabled={!!existingPolicy}>
                    {matches.map((c) => <option key={c.id} value={c.id}>Existing client: {c.fullName}</option>)}
                    <option value="">New client: {[edits.client.firstName, edits.client.lastName].join(' ')}</option>
                  </Select>
                </Field>
              )}
              {!edits.clientId && (
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="First name" htmlFor="imp-first" required><Input id="imp-first" value={edits.client.firstName} onChange={(e) => setClient('firstName', e.target.value)} /></Field>
                  <Field label="Middle name" htmlFor="imp-middle"><Input id="imp-middle" value={edits.client.middleName} onChange={(e) => setClient('middleName', e.target.value)} /></Field>
                  <Field label="Last name" htmlFor="imp-last" required><Input id="imp-last" value={edits.client.lastName} onChange={(e) => setClient('lastName', e.target.value)} /></Field>
                  <Field label="Birth date" htmlFor="imp-bd" hint="Optional"><Input id="imp-bd" type="date" max={dayOffset(-1)} value={edits.client.birthDate} onChange={(e) => setClient('birthDate', e.target.value)} /></Field>
                  <Field label="Mobile number" htmlFor="imp-phone" hint="Optional"><Input id="imp-phone" inputMode="tel" placeholder="0917 123 4567" value={edits.client.phone} onChange={(e) => setClient('phone', e.target.value)} /></Field>
                  <Field label="Email" htmlFor="imp-email" hint="Optional"><Input id="imp-email" type="email" value={edits.client.email} onChange={(e) => setClient('email', e.target.value)} /></Field>
                  <div className="sm:col-span-3">
                    <Field label="Residence address" htmlFor="imp-addr"><Input id="imp-addr" value={edits.client.address} onChange={(e) => setClient('address', e.target.value)} /></Field>
                  </div>
                  {edits.client.mailingAddress && edits.client.mailingAddress !== edits.client.address && (
                    <div className="sm:col-span-3">
                      <Field label="Mailing address" htmlFor="imp-mail"><Input id="imp-mail" value={edits.client.mailingAddress} onChange={(e) => setClient('mailingAddress', e.target.value)} /></Field>
                    </div>
                  )}
                </div>
              )}
            </Section>

            <Section title="Policy" hint="Check these against the PDF. You can change any of them later from the policy page.">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Policy number" htmlFor="imp-num" required><Input id="imp-num" className="uppercase" value={edits.policyNumber} onChange={(e) => set('policyNumber', e.target.value)} /></Field>
                <Field label="Contract status" htmlFor="imp-status" required>
                  <Select id="imp-status" value={edits.status} onChange={(e) => set('status', e.target.value as ImportEdits['status'])}>
                    <option value="">Choose…</option>
                    {Object.entries(POLICY_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Plan description" htmlFor="imp-plan" required><Input id="imp-plan" value={edits.productName} onChange={(e) => set('productName', e.target.value)} /></Field>
                </div>
                <Field label="Product type" htmlFor="imp-type">
                  <Select id="imp-type" value={edits.productType} onChange={(e) => set('productType', e.target.value as ImportEdits['productType'])}>
                    {Object.entries(PRODUCT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <Field label="First issue date" htmlFor="imp-issue" required><Input id="imp-issue" type="date" value={edits.issueDate} onChange={(e) => set('issueDate', e.target.value)} /></Field>
                <Field label="Modal premium (₱)" htmlFor="imp-prem" required><Input id="imp-prem" inputMode="decimal" value={edits.modalPremium} onChange={(e) => set('modalPremium', e.target.value)} /></Field>
                <Field label="Billing frequency" htmlFor="imp-mode" required>
                  <Select id="imp-mode" value={edits.mode} onChange={(e) => set('mode', e.target.value as ImportEdits['mode'])}>
                    <option value="">Choose…</option>
                    {Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                <Field label="Payment method" htmlFor="imp-method">
                  <Select id="imp-method" value={edits.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value as ImportEdits['paymentMethod'])}>
                    {Object.entries(METHOD_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                </Field>
                {(edits.status === 'in_force' || edits.status === 'reinstated') && (
                  <Field label="Policy delivery" htmlFor="imp-delivery" hint={existingPolicy ? 'A delivery already in progress is kept as it is' : 'Added to After Sales as a Policy Delivery follow-up'}>
                    <Select id="imp-delivery" value={edits.delivery} onChange={(e) => set('delivery', e.target.value as ImportEdits['delivery'])}>
                      <option value="delivered">Already delivered to the client (Completed)</option>
                      <option value="for_delivery">For delivery (Initial Email)</option>
                    </Select>
                  </Field>
                )}
              </div>
              <Facts
                rows={[
                  ['Fund allocation schedule', (() => { const a = allocationPlan(edits.productName); return a.recognized ? `${a.plan} (fund value computed automatically)` : a.eliteWithoutTerm ? 'Elite plan without 5 / 7 / 10 / 15 in the name: add it to the plan description' : 'Not available for this plan'; })()],
                  ['Plan code', report.planCode],
                  ['Insured', report.insured?.fullName],
                  ['Policy effective date', date(report.effectiveDate)],
                  ['Branch', report.branchName],
                  ['Plan currency', report.currency],
                  ['Premium status', report.premiumStatus ? PREMIUM_PAYING_LABEL[report.premiumStatus] : undefined],
                  ['Sum assured', money(report.sumAssuredCents)],
                  ['Paid-to date', date(report.paidToDate)],
                  ['Single premium', money(report.singlePremiumCents)],
                  ['Net cash value', money(report.netCashValueCents)],
                  ['Accumulated dividend', money(report.accumulatedDividendCents)],
                  ['Dividend option', report.dividendOption],
                  ['Non-forfeiture status', report.nonForfeitureStatus],
                  ['Values as of', date(report.valuesAsOf)],
                ]}
              />
            </Section>

            <Section title={`Riders (${report.riders.length})`}>
              {report.riders.length === 0 ? <p className="text-sm text-slate-500">No riders on the report.</p> : (
                <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                  {report.riders.map((r) => (
                    <li key={`${r.code}-${r.description}`} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span><span className="text-xs font-medium text-slate-500">{r.code}</span> {r.description}</span>
                      <span className="tabular-nums text-slate-700">{money(r.sumAssuredCents) ?? '—'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title={`Funds (${report.funds.length})`}>
              {report.funds.length === 0 ? <p className="text-sm text-slate-500">No funds on the report.</p> : (
                <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                  {report.funds.map((f) => (
                    <li key={f.fundName} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span className="min-w-0"><span className="block text-slate-800">{f.fundName}</span><span className="text-xs text-slate-500">{f.unitBalance?.toLocaleString('en-PH')} units × {f.unitPrice?.toFixed(2)}{f.priceDate ? ` · ${formatDate(f.priceDate)}` : ''}</span></span>
                      <span className="font-medium tabular-nums text-slate-900">{money(f.fundValueCents) ?? '—'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title={`Beneficiaries (${report.beneficiaries.length})`} hint={report.beneficiaries.length ? 'Check each one against the PDF: Primary/Secondary, Revocable/Irrevocable (e.g. S-RE = Secondary · Revocable) and the share (%). Correct anything misread here.' : undefined}>
              {report.beneficiaries.length === 0 ? <p className="text-sm text-slate-500">No beneficiaries on the report.</p> : (
                <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                  {report.beneficiaries.map((b, i) => (
                    <li key={`${b.name.raw}-${i}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-2">
                      <span className="min-w-0 flex-1"><span className="block text-slate-800">{b.name.fullName}</span><span className="text-xs text-slate-500">{b.relationshipLabel}{b.birthDate ? ` · born ${formatDate(b.birthDate)}` : ''}</span>
                        {b.designationGuessed && <span className="mt-0.5 block text-xs text-amber-700">Designation not readable on the PDF: please check</span>}
                      </span>
                      {/* The code on the report, e.g. "S-RE" = Secondary · Revocable. */}
                      <Select
                        aria-label={`Designation of ${b.name.fullName}`}
                        className="h-8 w-auto py-0 text-xs"
                        value={edits.beneficiaryDesignations[i] ?? b.designation}
                        onChange={(e) => setBeneficiary(i, { designation: e.target.value as BeneficiaryDesignation })}
                      >
                        {(Object.keys(DESIGNATION_LABEL) as BeneficiaryDesignation[]).map((d) => <option key={d} value={d}>{DESIGNATION_LABEL[d]}</option>)}
                      </Select>
                      <Select
                        aria-label={`Revocable or irrevocable: ${b.name.fullName}`}
                        className="h-8 w-auto py-0 text-xs"
                        value={(edits.beneficiaryIrrevocable[i] ?? b.irrevocable) ? 'ir' : 're'}
                        onChange={(e) => setBeneficiary(i, { irrevocable: e.target.value === 'ir' })}
                      >
                        <option value="re">Revocable</option>
                        <option value="ir">Irrevocable</option>
                      </Select>
                      <label className="flex shrink-0 items-center gap-1.5 text-sm text-slate-600">
                        <Input
                          inputMode="numeric"
                          aria-label={`Share of ${b.name.fullName} (%)`}
                          className="h-8 w-16 text-right tabular-nums"
                          placeholder="—"
                          value={edits.beneficiaryPercents[i] ?? ''}
                          onChange={(e) => setPercent(i, e.target.value)}
                          error={!edits.beneficiaryPercents[i] ? 'required' : undefined}
                        />
                        %
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            {issues.length > 0 ? (
              <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                <p className="font-medium">Before saving:</p>
                <ul className="mt-1 list-disc pl-5">{issues.map((i) => <li key={i}>{i}</li>)}</ul>
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Ready to save.</p>
            )}
          </>
        )}
      </div>
    </Drawer>
  );
}
