import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CalendarClock, FileText, FileUp, Info, Trash2, UsersRound } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { FileLink } from '@/components/ui/FileLink';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { StatusBadge } from '@/components/data/StatusBadge';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { useToast } from '@/context/ToastContext';
import { userMessage, isLiveApi } from '@/services';
import { ACCEPT_ATTR, formatBytes, validateUpload, toUpload } from '@/lib/files';
import { formatPeso } from '@/lib/money';
import { formatPhone } from '@/lib/phone';
import { MODE_LABEL } from '@/lib/premiums';
import { formatDate, timeAgo } from '@/lib/utils';
import { RELATIONSHIP_LABEL } from '@/features/clients/constants';
import type { PolicyDetail } from '@/types/policies';
import type { PolicyDocumentCategory, PremiumStatus } from '@/types/domain';
import { useAddPolicyDocument, useRemovePolicyDocument } from '../hooks';
import { FundDetailsCard } from './FundDetailsCard';
import { FundProjectionCard } from './FundProjectionCard';
import { DESIGNATION_LABEL, INSURED_LABEL, METHOD_LABEL, POLICY_DOC_LABEL, POLICY_TONE, PREMIUM_PAYING_LABEL, PRODUCT_LABEL } from '../constants';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';

function DL({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs font-medium text-slate-500">{k}</dt>
          <dd className="mt-0.5 text-sm text-slate-800">{v || <span className="text-slate-400">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ------------------------------ Overview ------------------------------ */
const money = (cents?: number) => (cents === undefined || cents === null ? '' : formatPeso(cents));

export function PolicyOverviewPanel({ policy }: { policy: PolicyDetail }) {
  const primary = policy.beneficiaries.filter((b) => (b.designation ?? 'primary') === 'primary');
  const secondary = policy.beneficiaries.filter((b) => b.designation === 'secondary');
  const benTotal = primary.reduce((s, b) => s + b.percent, 0);
  const riders = policy.riders ?? [];
  const funds = policy.funds ?? [];
  const asOf = policy.valuesAsOf ? `As of ${formatDate(policy.valuesAsOf)}` : undefined;
  const hasValues = [policy.netCashValueCents, policy.accumulatedDividendCents].some((v) => v !== undefined && v !== null) || !!policy.dividendOption || !!policy.nonForfeitureStatus;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <Card>
          <CardHeader title="Policy details" />
          <CardBody>
            <DL
              rows={[
                ['Policy number', policy.policyNumber],
                ['Plan description', `${policy.productName} (${PRODUCT_LABEL[policy.productType]})`],
                ['First issue date', formatDate(policy.issueDate)],
                ['Policy effective date', policy.effectiveDate ? formatDate(policy.effectiveDate) : ''],
                ['Next anniversary', policy.nextAnniversary ? formatDate(policy.nextAnniversary, { month: 'long', day: 'numeric', year: 'numeric' }) : ''],
                ['Branch', policy.branchName ?? ''],
                ['Plan currency', policy.currency ?? 'PHP'],
                ['Sum assured', policy.sumAssuredCents ? formatPeso(policy.sumAssuredCents) : ''],
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Payment information" />
          <CardBody>
            <DL
              rows={[
                ['Modal premium', `${formatPeso(policy.premiumCents)} · ${MODE_LABEL[policy.mode]}`],
                ['Annual premium', formatPeso(policy.annualPremiumCents)],
                ['Payment method', METHOD_LABEL[policy.paymentMethod]],
                ['Premium status', PREMIUM_PAYING_LABEL[policy.premiumStatus ?? 'premium_paying']],
                ['Paid-to date', policy.paidToDate ? formatDate(policy.paidToDate) : ''],
                ['Single premium', money(policy.singlePremiumCents)],
              ]}
            />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Plan details" subtitle={riders.length ? `Base plan and ${riders.length} ${riders.length === 1 ? 'rider' : 'riders'}` : 'Base plan'} />
          <CardBody>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Plan and riders of {policy.policyNumber}</caption>
                <thead>
                  <tr className="text-left text-xs text-slate-500">
                    <th scope="col" className="py-2 pr-3 font-medium">Plan / rider</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Sum assured</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Contract status</th>
                    <th scope="col" className="py-2 font-medium">Premium status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  <tr>
                    <td className="py-2.5 pr-3"><span className="font-medium text-slate-800">{policy.productName}</span>{policy.planCode && <span className="ml-1.5 text-xs text-slate-500">{policy.planCode}</span>}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">{money(policy.sumAssuredCents) || '—'}</td>
                    <td className="py-2.5 pr-3"><StatusBadge tone={POLICY_TONE[policy.status]} label={POLICY_STATUS_LABEL[policy.status]} /></td>
                    <td className="py-2.5 text-slate-700">{PREMIUM_PAYING_LABEL[policy.premiumStatus ?? 'premium_paying']}</td>
                  </tr>
                  {riders.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2.5 pr-3"><span className="text-slate-800">{r.description}</span>{r.code && <span className="ml-1.5 text-xs text-slate-500">{r.code}</span>}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">{money(r.sumAssuredCents) || '—'}</td>
                      <td className="py-2.5 pr-3"><StatusBadge tone={POLICY_TONE[r.contractStatus]} label={POLICY_STATUS_LABEL[r.contractStatus]} /></td>
                      <td className="py-2.5 text-slate-700">{PREMIUM_PAYING_LABEL[r.premiumStatus]}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {riders.length === 0 && <p className="mt-2 text-xs text-slate-500">No riders recorded. Edit the policy to add them.</p>}
          </CardBody>
        </Card>
        {funds.length > 0 && <FundDetailsCard policy={policy} />}
        {policy.fundProjection && <FundProjectionCard projection={policy.fundProjection} />}
        {hasValues && (
          <Card>
            <CardHeader title="Values" subtitle={asOf} />
            <CardBody>
              <DL
                rows={[
                  ['Net cash value', money(policy.netCashValueCents)],
                  ['Accumulated dividend', money(policy.accumulatedDividendCents)],
                  ['Dividend option', policy.dividendOption ?? ''],
                  ['Non-forfeiture status', policy.nonForfeitureStatus ?? ''],
                ]}
              />
            </CardBody>
          </Card>
        )}
        <Card>
          <CardHeader title="Beneficiaries" subtitle={policy.beneficiaries.length ? (secondary.length ? `Primary ${benTotal}% · Secondary ${secondary.reduce((s, b) => s + b.percent, 0)}%` : `Shares total ${benTotal}%`) : undefined} />
          <CardBody>
            {policy.beneficiaries.length === 0 ? (
              <EmptyState icon={<UsersRound className="h-5 w-5" />} title="No beneficiaries recorded" description="Edit the policy to add them." />
            ) : (
              <ul className="divide-y divide-line">
                {policy.beneficiaries.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="min-w-0">
                      <span className="font-medium text-slate-800">{b.name}</span> <span className="text-slate-500">· {RELATIONSHIP_LABEL[b.relationship]}</span>
                      <span className="block text-xs text-slate-500">
                        {DESIGNATION_LABEL[b.designation ?? 'primary']} · {b.irrevocable ? 'Irrevocable' : 'Revocable'}
                        {b.birthDate && <> · Born {formatDate(b.birthDate)}</>}
                      </span>
                    </span>
                    <Badge tone="navy">{b.percent}%</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
      <div className="space-y-4">
        <Card>
          <CardHeader title="Owner" />
          <CardBody className="space-y-1 text-sm">
            <Link to={`/clients/${policy.ownerId}`} className="font-medium text-navy-700 hover:underline">{policy.ownerName}</Link>
            <p className="text-slate-600">{policy.ownerPhone ? formatPhone(policy.ownerPhone) : 'No mobile number'}</p>
            <p className="break-all text-slate-600">{policy.ownerEmail || 'No email'}</p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Insured" />
          <CardBody className="space-y-1 text-sm">
            <p className="font-medium text-slate-800">{policy.insured.name}</p>
            <p className="text-slate-600">{INSURED_LABEL[policy.insured.relationship]}</p>
            {policy.insured.birthDate && <p className="text-slate-600">Born {formatDate(policy.insured.birthDate)}</p>}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------ Premium schedule ------------------------------ */
const PREMIUM_LABEL: Record<PremiumStatus, string> = { paid: 'Paid', pending_verification: 'Pending verification', partial: 'Partial', overdue: 'Overdue', not_yet_due: 'Not yet due' };
const PREMIUM_TONE: Record<PremiumStatus, 'success' | 'warning' | 'danger' | 'neutral'> = { paid: 'success', pending_verification: 'warning', partial: 'warning', overdue: 'danger', not_yet_due: 'neutral' };

export function PolicyPremiumsPanel({ policy }: { policy: PolicyDetail }) {
  return (
    <Card>
      <CardHeader
        title="Premium schedule"
        subtitle={policy.overdueCents ? `${formatPeso(policy.overdueCents)} overdue` : 'Most recent installments'}
        action={<Link to="/payments" className="text-sm font-medium text-navy-700 hover:underline">Premium payments</Link>}
      />
      <CardBody>
        {policy.installments.length === 0 ? (
          <EmptyState icon={<CalendarClock className="h-5 w-5" />} title="No installments yet" description={policy.status === 'pending' ? 'The schedule starts once the policy is In force.' : 'No premium schedule for this policy.'} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Premium installments for {policy.policyNumber}</caption>
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th scope="col" className="py-2 pr-3 font-medium">#</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Due date</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Amount</th>
                  <th scope="col" className="py-2 pr-3 text-right font-medium">Received</th>
                  <th scope="col" className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {policy.installments.map((i) => (
                  <tr key={i.id}>
                    <td className="py-2.5 pr-3 tabular-nums text-slate-500">{i.installmentNo}</td>
                    <td className="py-2.5 pr-3">{formatDate(i.dueDate)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{formatPeso(i.amountCents)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{i.paidCents ? formatPeso(i.paidCents) : '—'}</td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge tone={PREMIUM_TONE[i.status]} label={PREMIUM_LABEL[i.status]} />
                        {i.overdue && i.status === 'partial' && <StatusBadge tone="danger" label={`${i.daysOverdue}d late`} />}
                        {i.status === 'overdue' && <span className="text-xs text-red-600">{i.daysOverdue} days</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

/* ------------------------------ Documents ------------------------------ */
export function PolicyDocumentsPanel({ policy }: { policy: PolicyDetail }) {
  const add = useAddPolicyDocument();
  const remove = useRemovePolicyDocument();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<PolicyDocumentCategory>('contract');
  const [error, setError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<string | null>(null);

  const onPick = async (file?: File) => {
    if (!file) return;
    setError(null);
    const check = validateUpload(file);
    if (!check.ok) {
      setError(check.error!);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    try {
      await add.mutateAsync({ id: policy.id, input: { ...(await toUpload(file, isLiveApi)), category } });
      toast({ kind: 'success', title: 'Document added', description: file.name });
    } catch (e) {
      setError(userMessage(e));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Card>
      <CardHeader title="Documents" subtitle="PDF, JPG, PNG or DOCX · up to 5 MB each" />
      <CardBody className="space-y-4">
        <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {isLiveApi ? 'Files are saved privately on this computer. Click a file name to open it.' : "Demo mode: the file's details are recorded, but the file itself is not stored or uploaded anywhere."}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Category" htmlFor="pdoc-category">
            <Select id="pdoc-category" value={category} onChange={(e) => setCategory(e.target.value as PolicyDocumentCategory)} className="w-48">
              {Object.entries(POLICY_DOC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <input ref={fileRef} id="pdoc-file" type="file" accept={ACCEPT_ATTR} className="sr-only" aria-label="Choose a policy document" onChange={(e) => void onPick(e.target.files?.[0])} />
          <Button variant="secondary" loading={add.isPending} leftIcon={<FileUp className="h-4 w-4" />} onClick={() => fileRef.current?.click()}>
            Choose file
          </Button>
        </div>
        {error && (
          <p role="alert" className="flex items-center gap-1.5 text-sm text-red-600"><AlertCircle className="h-4 w-4" /> {error}</p>
        )}
        {policy.documents.length === 0 ? (
          <EmptyState icon={<FileText className="h-5 w-5" />} title="No documents" description="Add the policy contract, application or illustration." />
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {policy.documents.map((d) => (
              <li key={d.id} className="flex items-center gap-3 px-4 py-3">
                <FileText className="h-5 w-5 shrink-0 text-slate-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800"><FileLink name={d.name} url={d.fileUrl} /></p>
                  <p className="text-xs text-slate-500">{POLICY_DOC_LABEL[d.category]} · {formatBytes(d.sizeBytes)} · added {timeAgo(d.uploadedAt)}</p>
                </div>
                <button onClick={() => setToDelete(d.id)} className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 cursor-pointer" aria-label={`Remove ${d.name}`}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title="Remove this document?"
        tone="danger"
        confirmLabel="Remove"
        loading={remove.isPending}
        consequences={['The document record is removed from this policy.']}
        onConfirm={() => remove.mutate({ id: policy.id, documentId: toDelete! }, { onSuccess: () => { setToDelete(null); toast({ kind: 'info', title: 'Document removed' }); } })}
      />
    </Card>
  );
}

/* ------------------------------ History ------------------------------ */
export function PolicyHistoryPanel({ policy }: { policy: PolicyDetail }) {
  return (
    <Card>
      <CardHeader title="Policy history" subtitle="Registration, edits, status changes and documents" />
      <CardBody>
        <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-line">
          {policy.history.map((h) => (
            <li key={h.id} className="relative pl-6">
              <span className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-surface bg-navy-400 ring-1 ring-line" />
              <p className="text-sm text-slate-800">{h.message}</p>
              {h.reason && <p className="text-sm text-slate-600">Reason: {h.reason}</p>}
              <p className="text-xs text-slate-400">{timeAgo(h.at)}</p>
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}
