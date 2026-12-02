import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Archive, ArchiveRestore, ArrowLeft, ListPlus, Pencil, Trash2, UserCheck } from 'lucide-react';
import { StatusBadge } from '@/components/data/StatusBadge';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Feedback';
import { Menu } from '@/components/ui/Menu';
import { Tabs, type TabItem } from '@/components/ui/Tabs';
import { ConfirmDialog } from '@/components/feedback/ConfirmDialog';
import { ErrorState } from '@/components/feedback/ErrorBoundary';
import { useToast } from '@/context/ToastContext';
import { useUi } from '@/context/UiContext';
import { ClientFormDrawer } from '@/features/clients/components/ClientFormDrawer';
import { DependentsPanel, DocumentsPanel, NotesPanel, OverviewPanel, PoliciesPanel, TimelinePanel } from '@/features/clients/components/ProfilePanels';
import { EmailsPanel } from '@/features/clients/components/EmailsPanel';
import { useConversations } from '@/features/modules/hooks';
import { useArchiveClient, useClient, useConvertClient, useDeleteClient, useRestoreClient } from '@/features/clients/hooks';
import { STATUS_LABEL, STATUS_TONE } from '@/features/clients/constants';
import { isApiError, userMessage } from '@/services';
import { formatPeso } from '@/lib/money';
import { formatDate } from '@/lib/utils';

type TabKey = 'overview' | 'policies' | 'documents' | 'dependents' | 'notes' | 'emails' | 'activity';

export default function ClientProfilePage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: client, isPending, isError, error, refetch } = useClient(id);
  const { data: conversations } = useConversations(id);
  const unreadEmails = (conversations ?? []).reduce((n, t) => n + t.unread, 0);
  const { openQuickAdd } = useUi();
  const toast = useToast();
  const archive = useArchiveClient();
  const restore = useRestoreClient();
  const convert = useConvertClient();
  const remove = useDeleteClient();
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [forceMessage, setForceMessage] = useState<string | null>(null);

  const tab = (params.get('tab') as TabKey) || 'overview';
  const editing = params.get('edit') === '1';
  const setTab = (t: TabKey) => setParams((p) => { const n = new URLSearchParams(p); n.set('tab', t); return n; }, { replace: true });
  const setEditing = (on: boolean) => setParams((p) => { const n = new URLSearchParams(p); if (on) n.set('edit', '1'); else n.delete('edit'); return n; }, { replace: true });

  if (isError) {
    const notFound = isApiError(error) && error.status === 404;
    return (
      <div className="mx-auto max-w-xl py-16">
        <ErrorState title={notFound ? 'Client not found' : "Couldn't load this client"} description={notFound ? 'They may have been removed, or the link is wrong.' : userMessage(error)} onRetry={notFound ? undefined : () => void refetch()} />
        <p className="text-center"><Link to="/clients" className="text-sm font-medium text-navy-600 hover:underline">← Back to clients</Link></p>
      </div>
    );
  }

  if (isPending || !client) {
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
    { key: 'policies', label: 'Policies', count: client.policies.length },
    { key: 'documents', label: 'Documents', count: client.documents.length },
    { key: 'dependents', label: 'Dependents', count: client.dependents.length },
    { key: 'notes', label: 'Notes', count: client.notes.length },
    { key: 'emails', label: 'Emails', count: unreadEmails || undefined },
    { key: 'activity', label: 'Activity' },
  ];

  const doArchive = (force: boolean) =>
    archive.mutate(
      { id: client.id, force },
      {
        onSuccess: () => {
          toast({ kind: 'info', title: 'Client archived', description: 'You can restore them from the archived view.' });
          setConfirmArchive(false);
          setForceMessage(null);
        },
        onError: (e) => {
          if (isApiError(e) && e.code === 'rule_violation') setForceMessage(e.message);
          else toast({ kind: 'error', title: 'Could not archive', description: userMessage(e) });
        },
      },
    );

  const doDelete = () =>
    remove.mutate(client.id, {
      onSuccess: () => {
        toast({ kind: 'success', title: 'Client deleted', description: client.fullName });
        navigate('/clients', { replace: true });
      },
      onError: (e) => {
        setConfirmDelete(false);
        toast({ kind: 'error', title: 'Could not delete', description: userMessage(e) });
      },
    });

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <Link to="/clients" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Clients
      </Link>

      {client.archived && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <Archive className="h-4 w-4" /> This client is archived and hidden from lists and reminders.
          <Button size="sm" variant="secondary" className="ml-auto" loading={restore.isPending} onClick={() => restore.mutate(client.id, { onSuccess: () => toast({ kind: 'success', title: 'Client restored' }) })}>
            Restore
          </Button>
        </div>
      )}

      <Card className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <Avatar name={client.fullName} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-900">{client.fullName}</h1>
              <StatusBadge tone={STATUS_TONE[client.status]} label={STATUS_LABEL[client.status]} />
              {client.tags.map((t) => (
                <Badge key={t} tone="navy">{t}</Badge>
              ))}
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {client.age ? `${client.age} years old · ` : ''}
              {client.status === 'prospect' ? 'Prospect' : `Client since ${formatDate(client.clientSince, { month: 'long', year: 'numeric' })}`}
              {client.occupation ? ` · ${client.occupation}` : ''}
            </p>
            <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
              <div><dt className="text-xs text-slate-500">Active policies</dt><dd className="font-semibold tabular-nums text-slate-900">{client.policies.filter((p) => p.status === 'in_force' || p.status === 'reinstated').length}</dd></div>
              <div><dt className="text-xs text-slate-500">Annual premium</dt><dd className="font-semibold tabular-nums text-slate-900">{client.annualPremiumCents ? formatPeso(client.annualPremiumCents) : '—'}</dd></div>
              <div><dt className="text-xs text-slate-500">Overdue</dt><dd className={`font-semibold tabular-nums ${client.overdueCents ? 'text-red-600' : 'text-slate-900'}`}>{client.overdueCents ? formatPeso(client.overdueCents) : 'None'}</dd></div>
            </dl>
          </div>
          <div className="flex items-center gap-2">
            {client.status === 'prospect' && !client.archived && (
              <Button
                variant="secondary"
                leftIcon={<UserCheck className="h-4 w-4" />}
                loading={convert.isPending}
                onClick={() =>
                  convert.mutate(client.id, {
                    onSuccess: () => toast({ kind: 'success', title: 'Converted to client', description: client.fullName }),
                    onError: (e) => {
                      toast({ kind: 'error', title: 'Could not convert', description: userMessage(e) });
                      if (isApiError(e) && e.isValidation) setEditing(true);
                    },
                  })
                }
              >
                Convert to client
              </Button>
            )}
            <Button variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Menu
              label={`More actions for ${client.fullName}`}
              items={[
                { label: 'Add task', icon: <ListPlus className="h-4 w-4" />, onSelect: () => openQuickAdd('task') },
                ...(client.archived
                  ? [
                      { label: 'Restore', icon: <ArchiveRestore className="h-4 w-4" />, onSelect: () => restore.mutate(client.id) },
                      { label: 'Delete permanently', icon: <Trash2 className="h-4 w-4" />, danger: true, onSelect: () => setConfirmDelete(true) },
                    ]
                  : [{ label: 'Archive client', icon: <Archive className="h-4 w-4" />, danger: true, onSelect: () => setConfirmArchive(true) }]),
              ]}
            />
          </div>
        </div>
      </Card>

      <Tabs tabs={tabs} value={tab} onChange={setTab} label="Client sections" />
      <div role="tabpanel">
        {tab === 'overview' && <OverviewPanel client={client} onEdit={() => setEditing(true)} />}
        {tab === 'policies' && <PoliciesPanel client={client} />}
        {tab === 'documents' && <DocumentsPanel client={client} />}
        {tab === 'dependents' && <DependentsPanel client={client} />}
        {tab === 'notes' && <NotesPanel client={client} />}
        {tab === 'emails' && <EmailsPanel client={client} />}
        {tab === 'activity' && <TimelinePanel client={client} />}
      </div>

      <ClientFormDrawer open={editing} onClose={() => setEditing(false)} client={client} />

      <ConfirmDialog
        open={confirmArchive && !forceMessage}
        onClose={() => setConfirmArchive(false)}
        title={`Archive ${client.fullName}?`}
        tone="danger"
        confirmLabel="Archive"
        loading={archive.isPending}
        consequences={['The client disappears from lists and reminders.', 'Nothing is deleted — you can restore them within 30 days.']}
        onConfirm={() => doArchive(false)}
      />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={`Delete ${client.fullName} permanently?`}
        tone="danger"
        confirmLabel="Delete permanently"
        loading={remove.isPending}
        consequences={['Their profile, notes, dependents, tags, document records and pipeline opportunities are removed for good.', 'This can’t be undone. Clients with policies or New Business cases can’t be deleted — keep them archived.']}
        onConfirm={doDelete}
      />
      <ConfirmDialog
        open={confirmArchive && !!forceMessage}
        onClose={() => {
          setConfirmArchive(false);
          setForceMessage(null);
        }}
        title="This client has active policies"
        tone="danger"
        confirmLabel="Archive anyway"
        loading={archive.isPending}
        consequences={[forceMessage ?? '', 'Premium due dates and reviews for those policies will no longer show under this client.']}
        onConfirm={() => doArchive(true)}
      />
    </div>
  );
}
