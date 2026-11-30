import { useState, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/FormField';

interface BaseProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  /** Plain-language consequences, shown as a list (what will and will not happen). */
  consequences?: string[];
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
}

export function ConfirmDialog({ open, onClose, onConfirm, title, consequences, children, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', loading }: BaseProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={() => void onConfirm()} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children && <div className="text-sm text-slate-600">{children}</div>}
      {consequences && consequences.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
          {consequences.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

interface TypedProps extends Omit<BaseProps, 'tone'> {
  /** Exact text the advisor must type to enable the button (e.g. `LAPSED`, or a client's full name). */
  phrase: string;
  /** Optional required reason (BR-POL-03 / BR-LAP-06). */
  reasonLabel?: string;
  onConfirmWithReason?: (reason: string) => void | Promise<void>;
  minReasonLength?: number;
}

/** Guard for irreversible or outward-facing actions: mark lapsed, permanent delete, enable auto-send. */
export function TypedConfirmDialog({ open, onClose, onConfirm, onConfirmWithReason, title, consequences, children, phrase, confirmLabel = 'Confirm', reasonLabel, minReasonLength = 5, loading }: TypedProps) {
  const [typed, setTyped] = useState('');
  const [reason, setReason] = useState('');
  const phraseOk = typed === phrase;
  const reasonOk = !reasonLabel || reason.trim().length >= minReasonLength;

  const close = () => {
    setTyped('');
    setReason('');
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={!phraseOk || !reasonOk}
            loading={loading}
            onClick={() => void (reasonLabel && onConfirmWithReason ? onConfirmWithReason(reason.trim()) : onConfirm())}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex gap-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>{children}</div>
      </div>
      {consequences && consequences.length > 0 && (
        <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-slate-600">
          {consequences.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      {reasonLabel && (
        <div className="mt-4 space-y-1.5">
          <label htmlFor="typed-reason" className="block text-[13px] font-medium text-slate-700">
            {reasonLabel} <span className="text-red-500">*</span>
          </label>
          <Input id="typed-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`At least ${minReasonLength} characters`} />
        </div>
      )}
      <div className="mt-4 space-y-1.5">
        <label htmlFor="typed-phrase" className="block text-[13px] font-medium text-slate-700">
          Type <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-900">{phrase}</span> to confirm
        </label>
        <Input id="typed-phrase" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </div>
    </Modal>
  );
}
