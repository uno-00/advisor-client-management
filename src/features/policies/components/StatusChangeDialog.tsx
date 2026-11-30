import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/FormField';
import { useToast } from '@/context/ToastContext';
import { userMessage } from '@/services';
import { REASON_REQUIRED } from '@/lib/policyRules';
import { POLICY_STATUS_LABEL } from '@/types/dashboard';
import type { PolicyStatus } from '@/types/domain';
import type { PolicyDetail } from '@/types/policies';
import { useChangePolicyStatus } from '../hooks';
import { STATUS_EFFECT } from '../constants';

const LAPSE_PHRASE = 'LAPSED';

interface Props {
  policy: PolicyDetail;
  open: boolean;
  onClose: () => void;
  /** Pre-selected target status. */
  initial?: PolicyStatus;
}

/**
 * The only way a policy's status changes. The advisor picks the status, gives a reason where required (BR-POL-03),
 * and must type LAPSED to confirm a lapse — nothing is ever lapsed automatically (BR-SAFE-01).
 */
export function StatusChangeDialog({ policy, open, onClose, initial }: Props) {
  const toast = useToast();
  const change = useChangePolicyStatus();
  const [target, setTarget] = useState<PolicyStatus | ''>('');
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTarget(initial ?? policy.allowedStatuses[0] ?? '');
      setReason('');
      setTyped('');
      setError(null);
    }
  }, [open, initial, policy.allowedStatuses]);

  const needsReason = !!target && REASON_REQUIRED.includes(target);
  const isLapse = target === 'lapsed';
  const valid = !!target && (!needsReason || reason.trim().length >= 5) && (!isLapse || typed === LAPSE_PHRASE);

  const submit = () => {
    if (!target) return;
    setError(null);
    change.mutate(
      { id: policy.id, input: { status: target, reason: reason.trim() || undefined, confirmed: isLapse ? typed === LAPSE_PHRASE : undefined } },
      {
        onSuccess: () => {
          toast({ kind: 'success', title: `Marked ${POLICY_STATUS_LABEL[target].toLowerCase()}`, description: policy.policyNumber });
          onClose();
        },
        onError: (e) => setError(userMessage(e)),
      },
    );
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Change policy status"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={change.isPending}>Cancel</Button>
          <Button variant={isLapse ? 'danger' : 'primary'} disabled={!valid} loading={change.isPending} onClick={submit}>
            {target ? `Mark ${POLICY_STATUS_LABEL[target].toLowerCase()}` : 'Confirm'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <p className="text-sm text-slate-600">
          {policy.policyNumber} is currently <strong>{POLICY_STATUS_LABEL[policy.status]}</strong>.
        </p>
        <Field label="New status" htmlFor="status-target" required>
          <Select id="status-target" value={target} onChange={(e) => setTarget(e.target.value as PolicyStatus)}>
            {policy.allowedStatuses.map((s) => (
              <option key={s} value={s}>{POLICY_STATUS_LABEL[s]}</option>
            ))}
          </Select>
        </Field>
        {target && STATUS_EFFECT[target].length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
            {STATUS_EFFECT[target].map((c) => <li key={c}>{c}</li>)}
          </ul>
        )}
        {needsReason && (
          <Field label="Reason" htmlFor="status-reason" required hint="At least 5 characters. Kept in the policy history.">
            <Input id="status-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </Field>
        )}
        {isLapse && (
          <div className="space-y-2">
            <div className="flex gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>Only you decide when a policy lapses. Confirm that you have checked the premium status with the client.</p>
            </div>
            <Field label={`Type ${LAPSE_PHRASE} to confirm`} htmlFor="status-phrase">
              <Input id="status-phrase" autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
            </Field>
          </div>
        )}
      </div>
    </Modal>
  );
}
