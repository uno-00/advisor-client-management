import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Repeat } from 'lucide-react';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Feedback';
import { Tabs, type TabItem } from '@/components/ui/Tabs';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { PolicyFormDrawer } from '@/features/policies/components/PolicyFormDrawer';
import { PolicyDocumentsPanel, PolicyHistoryPanel, PolicyOverviewPanel, PolicyPremiumsPanel } from '@/features/policies/components/PolicyPanels';
import { StatusChangeDialog } from '@/features/policies/components/StatusChangeDialog';
import { usePolicy } from '@/features/policies/hooks';
import { POLICY_TONE, PRODUCT_LABEL } from '@/features/policies/constants';
import { isApiError, userMessage } from '@/services';
import { formatPeso } from '@/lib/money';
import { MODE_LABEL } from '@/lib/premiums';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';

type TabKey = 'overview' | 'premiums' | 'documents' | 'history';

export default function PolicyDetailPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: policy, isPending, isError, error, refetch } = usePolicy(id);
  const [changing, setChanging] = useState(false);

  const tab = (params.get('tab') as TabKey) || 'overview';
  const editing = params.get('edit') === '1';
  const setTab = (t: TabKey) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n; }, { replace: true });
  const setEditing = (on: boolean) => setParams((p) => { const n = new URLSearchParams(p); if (on) n.set('edit', '1'); else n.delete('edit'); return n; }, { replace: true });

  if (isError) {
    const notFound = isApiError(error) && error.status === 404;
    return (
      <div className="mx-auto max-w-xl py-16">
        <ErrorState title={notFound ? 'Policy not found' : "Couldn't load this policy"} description={notFound ? 'It may have been removed, or the link is wrong.' : userMessage(error)} onRetry={notFound ? undefined : () => void refetch()} />
        <p className="text-center"><Link to="/policies" className="text-sm font-medium text-navy-600 hover:underline">← Back to policies</Link></p>
      </div>
    );
  }

  if (isPending || !policy) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-4" aria-busy="true">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const tabs: TabItem<TabKey>[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'premiums', label: 'Premiums', count: policy.installments.length },
    { key: 'documents', label: 'Documents', count: policy.documents.length },
    { key: 'history', label: 'History', count: policy.history.length },
  ];

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <Link to="/policies" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Policies
      </Link>

      <Card className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">{policy.policyNumber}</h1>
              <StatusBadge tone={POLICY_TONE[policy.status]} label={POLICY_STATUS_LABEL[policy.status]} />
              <Badge>{PRODUCT_LABEL[policy.productType]}</Badge>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {policy.productName} · owned by <Link to={`/clients/${policy.ownerId}`} className="font-medium text-navy-700 hover:underline">{policy.ownerName}</Link>
            </p>
            <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div><dt className="text-xs text-slate-500">Premium</dt><dd className="font-semibold tabular-nums text-slate-900">{formatPeso(policy.premiumCents)} <span className="font-normal text-slate-500">{MODE_LABEL[policy.mode].toLowerCase()}</span></dd></div>
              <div><dt className="text-xs text-slate-500">Annual premium</dt><dd className="font-semibold tabular-nums text-slate-900">{formatPeso(policy.annualPremiumCents)}</dd></div>
              <div><dt className="text-xs text-slate-500">Overdue</dt><dd className={`font-semibold tabular-nums ${policy.overdueCents ? 'text-red-600' : 'text-slate-900'}`}>{policy.overdueCents ? formatPeso(policy.overdueCents) : 'None'}</dd></div>
            </dl>
          </div>
          <div className="flex items-center gap-2">
            {policy.allowedStatuses.length > 0 && (
              <Button variant="secondary" leftIcon={<Repeat className="h-4 w-4" />} onClick={() => setChanging(true)}>
                Change status
              </Button>
            )}
            {policy.editable && (
              <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>
                Edit
              </Button>
            )}
          </div>
        </div>
      </Card>

      {!policy.editable && (
        <p role="status" className="rounded-xl bg-slate-100 px-4 py-3 text-sm text-slate-600">
          This policy is {POLICY_STATUS_LABEL[policy.status].toLowerCase()} and closed, so it can no longer be edited.
        </p>
      )}

      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Policy sections" />
      <div role="tabpanel">
        {tab === 'overview' && <PolicyOverviewPanel policy={policy} />}
        {tab === 'premiums' && <PolicyPremiumsPanel policy={policy} />}
        {tab === 'documents' && <PolicyDocumentsPanel policy={policy} />}
        {tab === 'history' && <PolicyHistoryPanel policy={policy} />}
      </div>

      <PolicyFormDrawer open={editing} onClose={() => setEditing(false)} policy={policy} />
      <StatusChangeDialog policy={policy} open={changing} onClose={() => setChanging(false)} />
    </div>
  );
}
