import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Download, Eye, FileText, Pencil, Plus } from 'lucide-react';
import { DataTable, type Column, type SortState } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { Pagination } from '@/components/data/Pagination';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Menu } from '@/components/ui/Menu';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { useToast } from '@/context/ToastContext';
import { PolicyFormDrawer } from '@/features/policies/components/PolicyFormDrawer';
import { usePolicies } from '@/features/policies/hooks';
import { METHOD_LABEL, POLICY_TONE, PRODUCT_LABEL } from '@/features/policies/constants';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { api, userMessage } from '@/services';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatPeso } from '@/lib/money';
import { MODE_LABEL } from '@/lib/premiums';
import { todayManila } from '@/lib/manila';
import { formatDate } from '@/lib/utils';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import type { PaymentMode, PolicyStatus, ProductType } from '@/types/domain';
import type { PolicyListParams, PolicyRow, PolicySortKey } from '@/types/policies';

const DEFAULTS = { q: '', status: 'all', product: 'all', mode: 'all', overdue: '', sort: 'issueDate', dir: 'desc', page: '1', perPage: '25' };
const SORT_KEYS: Record<string, PolicySortKey> = { policyNumber: 'policyNumber', owner: 'owner', product: 'product', status: 'status', premium: 'premium', issueDate: 'issueDate', nextDue: 'nextDue' };

function toCsvRows(rows: PolicyRow[]) {
  return toCsv(
    ['Policy number', 'Owner', 'Product', 'Type', 'Status', 'Premium (PHP)', 'Frequency', 'Annual premium (PHP)', 'Payment method', 'Issue date', 'Next due', 'Overdue installments'],
    rows.map((r) => [r.policyNumber, r.ownerName, r.productName, PRODUCT_LABEL[r.productType], POLICY_STATUS_LABEL[r.status], (r.premiumCents / 100).toFixed(2), MODE_LABEL[r.mode], (r.annualPremiumCents / 100).toFixed(2), METHOD_LABEL[r.paymentMethod], r.issueDate, r.nextDueDate ?? '', r.overdueCount]),
  );
}

export default function PoliciesPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { filters, setFilters, reset, activeCount } = useUrlFilters(DEFAULTS);
  const [adding, setAdding] = useState(false);

  const params: PolicyListParams = useMemo(
    () => ({
      q: filters.q,
      status: filters.status as PolicyStatus | 'all',
      productType: filters.product as ProductType | 'all',
      mode: filters.mode as PaymentMode | 'all',
      overdueOnly: filters.overdue === '1',
      sort: SORT_KEYS[filters.sort] ?? 'issueDate',
      dir: filters.dir as 'asc' | 'desc',
      page: Number(filters.page) || 1,
      perPage: Number(filters.perPage) || 25,
    }),
    [filters],
  );

  const { data, isPending, isError, isFetching, refetch } = usePolicies(params);
  const rows = data?.data ?? [];
  const sort: SortState = { key: filters.sort, dir: filters.dir as 'asc' | 'desc' };
  const filtered = activeCount > 0 || !!filters.q;

  const exportCsv = async () => {
    try {
      const { page: _page, perPage: _perPage, ...rest } = params;
      const all = await api.policies.listAll(rest);
      downloadCsv(`policies-${todayManila()}.csv`, toCsvRows(all));
      toast({ kind: 'success', title: 'Export ready', description: `${all.length} ${all.length === 1 ? 'policy' : 'policies'} exported.` });
    } catch (e) {
      toast({ kind: 'error', title: 'Export failed', description: userMessage(e) });
    }
  };

  const columns: Column<PolicyRow>[] = [
    {
      key: 'policyNumber',
      header: 'Policy',
      sortable: true,
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/policies/${r.id}`} className="font-medium text-navy-700 hover:underline" onClick={(e) => e.stopPropagation()}>{r.policyNumber}</Link>
          <p className="truncate text-xs text-slate-500">{r.productName}</p>
        </div>
      ),
    },
    { key: 'owner', header: 'Owner', sortable: true, cell: (r) => <span className="text-slate-800">{r.ownerName}</span> },
    {
      key: 'status',
      header: 'Status',
      sortable: true,
      cell: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone={POLICY_TONE[r.status]} label={POLICY_STATUS_LABEL[r.status]} />
          {r.overdueCount > 0 && <StatusBadge tone="danger" label={`${r.overdueCount} overdue`} />}
        </div>
      ),
    },
    { key: 'premium', header: 'Premium', sortable: true, className: 'text-right', cell: (r) => <div className="tabular-nums"><p>{formatPeso(r.premiumCents)}</p><p className="text-xs text-slate-500">{MODE_LABEL[r.mode]}</p></div> },
    { key: 'nextDue', header: 'Next due', sortable: true, hideBelowMd: true, cell: (r) => (r.nextDueDate ? <span className="text-xs text-slate-700">{formatDate(r.nextDueDate)}</span> : <span className="text-slate-400">—</span>) },
    { key: 'issueDate', header: 'Issued', sortable: true, hideBelowMd: true, cell: (r) => <span className="text-xs text-slate-600">{formatDate(r.issueDate)}</span> },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Policies</h1>
          <p className="mt-1 text-sm text-slate-500">{data ? `${data.meta.total} ${data.meta.total === 1 ? 'policy' : 'policies'}${filtered ? ' match your filters' : ''}` : 'Register and manage client policies.'}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={() => void exportCsv()}>Export</Button>
          <Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>Register policy</Button>
        </div>
      </div>

      <FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search policy number, product or owner" activeCount={activeCount} onClear={reset}>
        <Select aria-label="Status" className="w-auto min-w-36" value={filters.status} onChange={(e) => setFilters({ status: e.target.value })}>
          <option value="all">All statuses</option>
          {Object.entries(POLICY_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label="Product type" className="w-auto min-w-44" value={filters.product} onChange={(e) => setFilters({ product: e.target.value })}>
          <option value="all">All products</option>
          {Object.entries(PRODUCT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label="Frequency" className="w-auto min-w-36" value={filters.mode} onChange={(e) => setFilters({ mode: e.target.value })}>
          <option value="all">Any frequency</option>
          {Object.entries(MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select aria-label="Premium status" className="w-auto min-w-40" value={filters.overdue} onChange={(e) => setFilters({ overdue: e.target.value })}>
          <option value="">Any premium status</option>
          <option value="1">Has overdue premium</option>
        </Select>
      </FilterBar>

      {isError ? (
        <ErrorState title="Couldn't load policies" description="Your data is safe. Check your connection and try again." onRetry={() => void refetch()} inline />
      ) : (
        <div className={isFetching && !isPending ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          <DataTable
            caption="Policies"
            columns={columns}
            data={rows}
            rowKey={(r) => r.id}
            loading={isPending}
            sort={sort}
            onSortChange={(s) => setFilters({ sort: s.key, dir: s.dir })}
            onRowClick={(r) => navigate(`/policies/${r.id}`)}
            empty={
              filtered ? (
                <EmptyState icon={<FileText className="h-5 w-5" />} title="No policies match your filters" description="Try a different search or clear the filters." action={<Button variant="secondary" size="sm" onClick={reset}>Clear filters</Button>} />
              ) : (
                <EmptyState icon={<FileText className="h-5 w-5" />} title="No policies yet" description="Register the first policy you have sold." action={<Button size="sm" onClick={() => setAdding(true)}>Register policy</Button>} />
              )
            }
            mobileCard={(r) => (
              <button className="block w-full text-left" onClick={() => navigate(`/policies/${r.id}`)}>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-medium text-navy-700">{r.policyNumber}</p>
                    <p className="truncate text-xs text-slate-500">{r.ownerName} · {r.productName}</p>
                  </div>
                  <StatusBadge tone={POLICY_TONE[r.status]} label={POLICY_STATUS_LABEL[r.status]} />
                </div>
                <p className="mt-2 text-xs text-slate-500">{formatPeso(r.premiumCents)} {MODE_LABEL[r.mode].toLowerCase()}{r.overdueCount ? ` · ${r.overdueCount} overdue` : ''}</p>
              </button>
            )}
            rowActions={(r) => (
              <Menu
                label={`Actions for ${r.policyNumber}`}
                items={[
                  { label: 'View policy', icon: <Eye className="h-4 w-4" />, onSelect: () => navigate(`/policies/${r.id}`) },
                  { label: 'Edit', icon: <Pencil className="h-4 w-4" />, onSelect: () => navigate(`/policies/${r.id}?edit=1`) },
                ]}
              />
            )}
          />
          {data && data.meta.total > 0 && (
            <Pagination page={data.meta.page} perPage={data.meta.perPage} total={data.meta.total} onPageChange={(p) => setFilters({ page: String(p) })} onPerPageChange={(n) => setFilters({ perPage: String(n), page: '1' })} />
          )}
        </div>
      )}

      <PolicyFormDrawer open={adding} onClose={() => setAdding(false)} onSaved={(id) => navigate(`/policies/${id}`)} />
    </div>
  );
}
