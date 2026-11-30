import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, FileCheck2, PackageCheck, Truck } from 'lucide-react';
import { DataTable, type Column } from '@/components/data/DataTable';
import { FilterBar } from '@/components/data/FilterBar';
import { StatusBadge } from '@/components/data/StatusBadge';
import { EmptyState } from '@/components/ui/Feedback';
import { FileLink } from '@/components/ui/FileLink';
import { Menu, type MenuItem } from '@/components/ui/Menu';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { QuickFormModal } from '@/components/feedback/QuickFormModal';
import { Notice, PageHeader, SegmentTabs, StatRow, StatTile } from '@/components/layout/PageParts';
import { useToast } from '@/context/ToastContext';
import { useAttachSigned, useDeliveries, useMarkDelivered, useScheduleDelivery } from '@/features/modules/hooks';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { userMessage, isLiveApi } from '@/services';
import { ACCEPT_ATTR, toUpload, validateUpload } from '@/lib/files';
import { dayOffset, todayManila } from '@/lib/manila';
import { formatDate } from '@/lib/utils';
import type { DeliveryMethod, DeliveryRow, DeliveryStatus } from '@/types/modules';

type Tab = DeliveryStatus | 'all';
const DEFAULTS = { tab: 'all', q: '' };
const STATUS_LABEL: Record<DeliveryStatus, string> = { for_delivery: 'For delivery', scheduled: 'Scheduled', delivered: 'Delivered', signed_returned: 'Signed & returned' };
const STATUS_TONE: Record<DeliveryStatus, 'warning' | 'navy' | 'info' | 'success'> = { for_delivery: 'warning', scheduled: 'navy', delivered: 'info', signed_returned: 'success' };
const METHOD_LABEL: Record<DeliveryMethod, string> = { in_person: 'In person', courier: 'Courier', email: 'Email (e-policy)' };

export default function PolicyDeliveryPage() {
  const toast = useToast();
  const { filters, setFilters, reset } = useUrlFilters(DEFAULTS);
  const tab = filters.tab as Tab;
  const { data = [], isPending, isError, refetch } = useDeliveries({ status: tab, q: filters.q });
  const { data: all = [] } = useDeliveries({ status: 'all' });
  const schedule = useScheduleDelivery();
  const deliver = useMarkDelivered();
  const attach = useAttachSigned();
  const fileRef = useRef<HTMLInputElement>(null);
  const [action, setAction] = useState<{ kind: 'schedule' | 'deliver'; row: DeliveryRow } | null>(null);
  const [attachFor, setAttachFor] = useState<DeliveryRow | null>(null);

  const count = useMemo(() => (s: DeliveryStatus) => all.filter((d) => d.status === s).length, [all]);

  const onFile = async (file?: File) => {
    const row = attachFor;
    if (fileRef.current) fileRef.current.value = '';
    if (!file || !row) return;
    const check = validateUpload(file);
    if (!check.ok) return toast({ kind: 'error', title: 'File not accepted', description: check.error });
    try {
      await attach.mutateAsync({ id: row.id, file: await toUpload(file, isLiveApi) });
      toast({ kind: 'success', title: 'Signed acknowledgement attached', description: `${row.policyNumber} is complete.` });
    } catch (e) {
      toast({ kind: 'error', title: 'Could not attach', description: userMessage(e) });
    } finally {
      setAttachFor(null);
    }
  };

  const menuFor = (r: DeliveryRow): MenuItem[] => {
    if (r.status === 'for_delivery' || r.status === 'scheduled')
      return [
        { label: r.status === 'scheduled' ? 'Reschedule' : 'Schedule delivery', icon: <CalendarPlus className="h-4 w-4" />, onSelect: () => setAction({ kind: 'schedule', row: r }) },
        { label: 'Mark delivered', icon: <PackageCheck className="h-4 w-4" />, onSelect: () => setAction({ kind: 'deliver', row: r }) },
      ];
    return [{ label: r.status === 'signed_returned' ? 'Replace signed document' : 'Attach signed acknowledgement', icon: <FileCheck2 className="h-4 w-4" />, onSelect: () => { setAttachFor(r); fileRef.current?.click(); } }];
  };

  const columns: Column<DeliveryRow>[] = [
    {
      key: 'client',
      header: 'Client & policy',
      cell: (r) => (
        <div className="min-w-0">
          <Link to={`/clients/${r.clientId}`} className="font-medium text-slate-900 hover:underline">{r.clientName}</Link>
          <p className="truncate text-xs text-slate-500"><Link to={`/policies/${r.policyId}`} className="hover:underline">{r.policyNumber}</Link> · {r.productName}</p>
        </div>
      ),
    },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge tone={STATUS_TONE[r.status]} label={STATUS_LABEL[r.status]} /> },
    { key: 'method', header: 'Method', hideBelowMd: true, cell: (r) => <span className="text-sm text-slate-700">{METHOD_LABEL[r.method]}</span> },
    { key: 'date', header: 'Date', cell: (r) => <span className="text-sm">{r.deliveredDate ? `Delivered ${formatDate(r.deliveredDate)}` : r.status === 'delivered' || r.status === 'signed_returned' ? 'Delivered' : r.scheduledDate ? formatDate(r.scheduledDate, { weekday: 'short', month: 'short', day: 'numeric' }) : <span className="text-slate-400">Not scheduled</span>}</span> },
    { key: 'doc', header: 'Signed document', hideBelowMd: true, cell: (r) => (r.signedDocumentName ? <FileLink name={r.signedDocumentName} url={r.signedDocumentUrl} className="truncate text-xs text-slate-600" /> : <span className="text-xs text-slate-400">—</span>) },
  ];

  return (
    <div className="mx-auto max-w-[1300px] space-y-5">
      <PageHeader title="Policy Delivery" subtitle="Deliver policy contracts and keep the signed acknowledgement." />
      <StatRow>
        <StatTile label="For delivery" value={count('for_delivery')} tone={count('for_delivery') ? 'warning' : 'neutral'} />
        <StatTile label="Scheduled" value={count('scheduled')} />
        <StatTile label="Delivered, awaiting signature" value={count('delivered')} />
        <StatTile label="Complete" value={count('signed_returned')} tone="success" />
      </StatRow>
      <Notice>{isLiveApi ? 'Signed acknowledgements are saved privately on this computer. Click the file name to open it.' : "Demo mode: for signed documents only the file name and size are recorded. The file itself is not stored."}</Notice>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <SegmentTabs<Tab> label="Delivery status" value={tab} onChange={(t) => setFilters({ tab: t })} items={[{ key: 'all', label: 'All' }, ...(Object.keys(STATUS_LABEL) as DeliveryStatus[]).map((k) => ({ key: k, label: STATUS_LABEL[k] }))]} />
        <div className="flex-1"><FilterBar search={filters.q} onSearchChange={(q) => setFilters({ q })} searchPlaceholder="Search client or policy" onClear={reset} /></div>
      </div>

      <input ref={fileRef} type="file" accept={ACCEPT_ATTR} className="sr-only" aria-label="Choose signed acknowledgement" onChange={(e) => void onFile(e.target.files?.[0])} />

      {isError ? (
        <ErrorState inline title="Couldn't load deliveries" onRetry={() => void refetch()} />
      ) : (
        <DataTable
          caption="Policy deliveries"
          columns={columns}
          data={data}
          rowKey={(r) => r.id}
          loading={isPending}
          empty={<EmptyState icon={<Truck className="h-5 w-5" />} title="No deliveries here" />}
          rowActions={(r) => <Menu label={`Actions for ${r.clientName} delivery`} items={menuFor(r)} />}
        />
      )}

      {action?.kind === 'schedule' && (
        <QuickFormModal
          open
          onClose={() => setAction(null)}
          title="Schedule delivery"
          description={`${action.row.clientName} · ${action.row.policyNumber}`}
          submitLabel="Schedule"
          fields={[
            { name: 'date', label: 'Delivery date', type: 'date', required: true, min: dayOffset(0), initial: action.row.scheduledDate ?? dayOffset(2) },
            { name: 'method', label: 'Method', type: 'select', initial: action.row.method, options: Object.entries(METHOD_LABEL).map(([value, label]) => ({ value, label })) },
          ]}
          onSubmit={(v) => schedule.mutateAsync({ id: action.row.id, date: v.date, method: v.method as DeliveryMethod }).then(() => toast({ kind: 'success', title: 'Delivery scheduled' }))}
        />
      )}
      {action?.kind === 'deliver' && (
        <QuickFormModal
          open
          onClose={() => setAction(null)}
          title="Mark as delivered"
          description={`${action.row.clientName} · ${action.row.policyNumber}`}
          submitLabel="Mark delivered"
          fields={[{ name: 'date', label: 'Delivered on', type: 'date', required: true, max: todayManila(), initial: todayManila() }]}
          onSubmit={(v) => deliver.mutateAsync({ id: action.row.id, date: v.date }).then(() => toast({ kind: 'success', title: 'Marked delivered', description: 'Attach the signed acknowledgement when you have it.' }))}
        />
      )}
    </div>
  );
}
