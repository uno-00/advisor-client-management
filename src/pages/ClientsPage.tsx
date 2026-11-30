import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Archive, ArchiveRestore, Download, Eye, FileUp, Pencil, Plus, Tag, UserRound, Users, X } from 'lucide-react';
import { DataTable, type Column, type SortState } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { Pagination } from '@/components/data/Pagination';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Select, Input, Field } from '@/components/ui/FormField';
import { EmptyState } from '@/components/ui/Feedback';
import { Menu } from '@/components/ui/Menu';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { useToast } from '@/context/ToastContext';
import { useUi } from '@/context/UiContext';
import { ClientFormDrawer } from '@/features/clients/components/ClientFormDrawer';
import { ImportPolicyDrawer } from '@/features/policies/components/ImportPolicyDrawer';
import { useArchiveClient, useBulkAddTag, useClients, useClientTags, useRestoreClient } from '@/features/clients/hooks';
import { MONTHS, STATUS_LABEL, STATUS_TONE } from '@/features/clients/constants';
import { useBulkSelection } from '@/hooks/useBulkSelection';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { api, isApiError, userMessage } from '@/services';
import { downloadCsv, toCsv } from '@/lib/csv';
import { formatPeso } from '@/lib/money';
import { formatPhone } from '@/lib/phone';
import { formatDate, timeAgo } from '@/lib/utils';
import { todayManila } from '@/lib/manila';
import { clientSinceYears } from '@/lib/clientSince';
import type { ClientListParams, ClientRow, ClientSortKey, HasPolicyFilter } from '@/types/clients';
import type { ClientStatus } from '@/types/domain';

const DEFAULTS = { q: '', status: 'all', tag: '', hasPolicy: 'all', birthMonth: '', issued: '', archived: '', sort: 'name', dir: 'asc', page: '1', perPage: '25' };

const SORT_KEYS: Record<string, ClientSortKey> = { name: 'name', status: 'status', policies: 'policies', premium: 'premium', birthday: 'birthday', contacted: 'contacted' };

function toCsvRows(rows: ClientRow[]) {
  return toCsv(
    ['Name', 'Status', 'Mobile', 'Email', 'Occupation', 'Tags', 'Active policies', 'Annual premium (PHP)', 'Next birthday', 'Issue date'],
    rows.map((r) => [r.fullName, STATUS_LABEL[r.status], formatPhone(r.phone), r.email, r.occupation ?? '', r.tags.join('; '), r.activePolicyCount, (r.annualPremiumCents / 100).toFixed(2), r.nextBirthday, r.clientSince]),
  );
}

export default function ClientsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { openQuickAdd } = useUi();
  const { filters, setFilters, reset, activeCount } = useUrlFilters(DEFAULTS);
  const selection = useBulkSelection();
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [tagModal, setTagModal] = useState(false);
  const [tagValue, setTagValue] = useState('');
  const [toArchive, setToArchive] = useState<ClientRow | null>(null);
  const [forceInfo, setForceInfo] = useState<string | null>(null);

  const params: ClientListParams = useMemo(
    () => ({
      q: filters.q,
      status: filters.status as ClientStatus | 'all',
      tag: filters.tag || undefined,
      hasPolicy: filters.hasPolicy as HasPolicyFilter,
      birthMonth: filters.birthMonth ? Number(filters.birthMonth) : undefined,
      sinceYear: filters.issued ? Number(filters.issued) : undefined,
      showArchived: filters.archived === '1',
      sort: (SORT_KEYS[filters.sort] ?? 'name') as ClientSortKey,
      dir: filters.dir as 'asc' | 'desc',
      page: Number(filters.page) || 1,
      perPage: Number(filters.perPage) || 25,
    }),
    [filters],
  );

  const { data, isPending, isError, isFetching, refetch } = useClients(params);
  const { data: tags = [] } = useClientTags();
  const archive = useArchiveClient();
  const restore = useRestoreClient();
  const bulkTag = useBulkAddTag();

  const rows = data?.data ?? [];
  const sort: SortState = { key: filters.sort, dir: filters.dir as 'asc' | 'desc' };
  const filtered = activeCount > 0 || !!filters.q;

  const exportCsv = async (onlySelected: boolean) => {
    try {
      const { page: _page, perPage: _perPage, ...rest } = params;
      const all = await api.clients.listAll(rest);
      const list = onlySelected ? all.filter((r) => selection.has(r.id)) : all;
      downloadCsv(`clients-${todayManila()}.csv`, toCsvRows(list));
      toast({ kind: 'success', title: 'Export ready', description: `${list.length} ${list.length === 1 ? 'client' : 'clients'} exported.` });
    } catch (e) {
      toast({ kind: 'error', title: 'Export failed', description: userMessage(e) });
    }
  };

  const confirmArchive = (force = false) => {
    if (!toArchive) return;
    archive.mutate(
      { id: toArchive.id, force },
      {
        onSuccess: () => {
          toast({ kind: 'info', title: 'Client archived', description: `${toArchive.fullName} can be restored from the archived view.` });
          setToArchive(null);
          setForceInfo(null);
        },
        onError: (e) => {
          if (isApiError(e) && e.code === 'rule_violation') setForceInfo(e.message);
          else toast({ kind: 'error', title: 'Could not archive', description: userMessage(e) });
        },
      },
    );
  };

  const columns: Column<ClientRow>[] = [
    {
      key: 'name',
      header: 'Client',
      sortable: true,
      cell: (r) => (
        <div className="flex items-center gap-3">
          <Avatar name={r.fullName} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{r.fullName}</p>
            <p className="truncate text-xs text-slate-500">{[r.occupation, r.status !== 'prospect' ? `issued ${r.clientSince.slice(0, 4)}` : null].filter(Boolean).join(' · ') || '—'}</p>
          </div>
        </div>
      ),
    },
    { key: 'status', header: 'Status', sortable: true, cell: (r) => (r.archived ? <StatusBadge tone="neutral" label="Archived" /> : <StatusBadge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status]} />) },
    {
      key: 'contact',
      header: 'Contact',
      hideBelowMd: true,
      cell: (r) => (
        <div className="min-w-0 text-xs">
          <p className="text-slate-700">{r.phone ? formatPhone(r.phone) : '—'}</p>
          <p className="truncate text-slate-500">{r.email || '—'}</p>
        </div>
      ),
    },
    { key: 'policies', header: 'Policies', sortable: true, className: 'text-right', cell: (r) => <span className="tabular-nums">{r.activePolicyCount}</span> },
    { key: 'premium', header: 'Annual premium', sortable: true, className: 'text-right', hideBelowMd: true, cell: (r) => <span className="tabular-nums">{r.annualPremiumCents ? formatPeso(r.annualPremiumCents) : '—'}</span> },
    {
      key: 'birthday',
      header: 'Next birthday',
      sortable: true,
      hideBelowMd: true,
      cell: (r) => (r.nextBirthday ? <span className="text-xs text-slate-700">{formatDate(r.nextBirthday, { month: 'short', day: 'numeric' })}<span className="text-slate-400"> · turns {r.turningAge}</span></span> : <span className="text-slate-400">—</span>),
    },
    { key: 'contacted', header: 'Last contact', sortable: true, hideBelow2xl: true, cell: (r) => <span className="text-xs text-slate-500">{r.lastContactedAt ? timeAgo(`${r.lastContactedAt}T00:00:00+08:00`) : '—'}</span> },
    {
      key: 'tags',
      header: 'Tags',
      hideBelowMd: true,
      cell: (r) => (
        <div className="flex flex-wrap gap-1">
          {r.tags.slice(0, 2).map((t) => (
            <Badge key={t} tone="navy">{t}</Badge>
          ))}
          {r.tags.length > 2 && <Badge>+{r.tags.length - 2}</Badge>}
        </div>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Clients</h1>
          <p className="mt-1 text-sm text-slate-500">{data ? `${data.meta.total} ${filters.archived === '1' ? 'archived ' : ''}${data.meta.total === 1 ? 'person' : 'people'}${filtered ? ' match your filters' : ''}` : 'Manage client and prospect profiles.'}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={() => void exportCsv(false)}>
            Export
          </Button>
          <Button variant="secondary" leftIcon={<FileUp className="h-4 w-4" />} onClick={() => setImporting(true)}>
            Import PDF
          </Button>
          <Button variant="gold" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setAdding(true)}>
            Add client
          </Button>
        </div>
      </div>

      <FilterBar
        search={filters.q}
        onSearchChange={(q) => setFilters({ q })}
        searchPlaceholder="Search clients…"
        searchLabel="Search name, mobile, email or policy number"
        activeCount={activeCount}
        onClear={reset}
      >
        <Select
          aria-label="Status"
          className="w-auto"
          value={filters.archived === '1' ? 'archived' : filters.status}
          onChange={(e) => (e.target.value === 'archived' ? setFilters({ status: 'all', archived: '1' }) : setFilters({ status: e.target.value, archived: '' }))}
        >
          <option value="all">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
          <option value="archived">Archived</option>
        </Select>
        <Select aria-label="Policies" className="w-auto" value={filters.hasPolicy} onChange={(e) => setFilters({ hasPolicy: e.target.value })}>
          <option value="all">Any policies</option>
          <option value="yes">Has active policy</option>
          <option value="no">No active policy</option>
        </Select>
        <Select aria-label="Birth month" className="w-auto" value={filters.birthMonth} onChange={(e) => setFilters({ birthMonth: e.target.value })}>
          <option value="">Any birth month</option>
          {MONTHS.map((m, i) => (
            <option key={m} value={i + 1}>{m}</option>
          ))}
        </Select>
        <Select aria-label="Issue year" className="w-auto" value={filters.issued} onChange={(e) => setFilters({ issued: e.target.value })}>
          <option value="">Any issue year</option>
          {clientSinceYears().map((y) => (
            <option key={y} value={y}>{y}</option>
          ))}
        </Select>
        <Select aria-label="Tag" className="w-auto" value={filters.tag} onChange={(e) => setFilters({ tag: e.target.value })}>
          <option value="">Any tag</option>
          {tags.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </Select>
      </FilterBar>

      {selection.count > 0 && (
        <div role="region" aria-label="Bulk actions" className="flex flex-wrap items-center gap-2 rounded-xl bg-navy-900 px-4 py-2.5 text-sm text-white ring-1 ring-line animate-pop-in">
          <span className="font-medium">{selection.count} selected</span>
          <span className="mx-1 h-4 w-px bg-white/20" />
          <Button size="sm" variant="ghost" className="text-white hover:bg-white/10 hover:text-white" leftIcon={<Tag className="h-4 w-4" />} onClick={() => setTagModal(true)}>Add tag</Button>
          <Button size="sm" variant="ghost" className="text-white hover:bg-white/10 hover:text-white" leftIcon={<Download className="h-4 w-4" />} onClick={() => void exportCsv(true)}>Export selected</Button>
          <Button size="sm" variant="ghost" className="ml-auto text-white hover:bg-white/10 hover:text-white" leftIcon={<X className="h-4 w-4" />} onClick={selection.clear}>Clear</Button>
        </div>
      )}

      {isError ? (
        <ErrorState title="Couldn't load clients" description="Your data is safe. Check your connection and try again." onRetry={() => void refetch()} inline />
      ) : (
        <div className={isFetching && !isPending ? 'opacity-70 transition-opacity' : 'transition-opacity'}>
          <DataTable
            caption="Clients"
            columns={columns}
            data={rows}
            rowKey={(r) => r.id}
            loading={isPending}
            sort={sort}
            onSortChange={(s) => setFilters({ sort: s.key, dir: s.dir })}
            selectedIds={selection.selected}
            onToggleRow={selection.toggle}
            onToggleAll={selection.setMany}
            onRowClick={(r) => navigate(`/clients/${r.id}`)}
            empty={
              filtered ? (
                <EmptyState icon={<Users className="h-5 w-5" />} title="No clients match your filters" description="Try a different search or clear the filters." action={<Button variant="secondary" size="sm" onClick={reset}>Clear filters</Button>} />
              ) : (
                <EmptyState icon={<UserRound className="h-5 w-5" />} title="No clients yet" description="Add your first client or prospect to get started." action={<Button size="sm" onClick={() => setAdding(true)}>Add client</Button>} />
              )
            }
            mobileCard={(r) => (
              <button className="block w-full text-left" onClick={() => navigate(`/clients/${r.id}`)}>
                <div className="flex items-center gap-3">
                  <Avatar name={r.fullName} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{r.fullName}</p>
                    <p className="truncate text-xs text-slate-500">{formatPhone(r.phone) || r.email}</p>
                  </div>
                  <StatusBadge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status]} />
                </div>
                <p className="mt-2 text-xs text-slate-500">{r.activePolicyCount} active {r.activePolicyCount === 1 ? 'policy' : 'policies'}{r.annualPremiumCents ? ` · ${formatPeso(r.annualPremiumCents)}/yr` : ''}</p>
              </button>
            )}
            rowActions={(r) => (
              <Menu
                label={`Actions for ${r.fullName}`}
                items={[
                  { label: 'View profile', icon: <Eye className="h-4 w-4" />, onSelect: () => navigate(`/clients/${r.id}`) },
                  { label: 'Edit', icon: <Pencil className="h-4 w-4" />, onSelect: () => navigate(`/clients/${r.id}?edit=1`) },
                  { label: 'Add task', icon: <Plus className="h-4 w-4" />, onSelect: () => openQuickAdd('task') },
                  r.archived
                    ? { label: 'Restore', icon: <ArchiveRestore className="h-4 w-4" />, onSelect: () => restore.mutate(r.id, { onSuccess: () => toast({ kind: 'success', title: 'Client restored', description: r.fullName }) }) }
                    : { label: 'Archive', icon: <Archive className="h-4 w-4" />, danger: true, onSelect: () => setToArchive(r) },
                ]}
              />
            )}
          />
          {data && data.meta.total > 0 && (
            <Pagination page={data.meta.page} perPage={data.meta.perPage} total={data.meta.total} onPageChange={(p) => setFilters({ page: String(p) })} onPerPageChange={(n) => setFilters({ perPage: String(n), page: '1' })} />
          )}
        </div>
      )}

      <ClientFormDrawer open={adding} onClose={() => setAdding(false)} onSaved={(id) => navigate(`/clients/${id}`)} />
      <ImportPolicyDrawer open={importing} onClose={() => setImporting(false)} goTo="client" />

      <ConfirmDialog
        open={!!toArchive && !forceInfo}
        onClose={() => setToArchive(null)}
        title={`Archive ${toArchive?.fullName}?`}
        tone="danger"
        confirmLabel="Archive"
        loading={archive.isPending}
        consequences={['The client disappears from lists and reminders.', 'Nothing is deleted — you can restore them within 30 days.']}
        onConfirm={() => confirmArchive(false)}
      />
      <ConfirmDialog
        open={!!toArchive && !!forceInfo}
        onClose={() => {
          setToArchive(null);
          setForceInfo(null);
        }}
        title="This client has active policies"
        tone="danger"
        confirmLabel="Archive anyway"
        loading={archive.isPending}
        consequences={[forceInfo ?? '', 'Premium due dates and reviews for those policies will no longer show under this client.']}
        onConfirm={() => confirmArchive(true)}
      />

      <Modal
        open={tagModal}
        onClose={() => setTagModal(false)}
        size="sm"
        title={`Add a tag to ${selection.count} ${selection.count === 1 ? 'client' : 'clients'}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setTagModal(false)}>Cancel</Button>
            <Button
              loading={bulkTag.isPending}
              disabled={!tagValue.trim()}
              onClick={() =>
                bulkTag.mutate(
                  { ids: selection.ids, tag: tagValue },
                  {
                    onSuccess: (r) => {
                      toast({ kind: 'success', title: 'Tag added', description: `${r.updated} ${r.updated === 1 ? 'client' : 'clients'} updated.` });
                      setTagModal(false);
                      setTagValue('');
                      selection.clear();
                    },
                    onError: (e) => toast({ kind: 'error', title: 'Could not add the tag', description: userMessage(e) }),
                  },
                )
              }
            >
              Add tag
            </Button>
          </>
        }
      >
        <Field label="Tag" htmlFor="bulk-tag" hint="Up to 30 characters, e.g. VIP">
          <Input id="bulk-tag" value={tagValue} maxLength={30} onChange={(e) => setTagValue(e.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}
