// Settings → Security → Two-step sign-in (authenticator app). Turning it on: password → scan the QR code → type the
// first code → save the 10 backup codes (shown once). When on: new backup codes, or turn it off (password).
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { Copy, Download, KeyRound, ShieldCheck, ShieldOff } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardBody, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Feedback';
import { Field, Input } from '@/components/ui/FormField';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/context/ToastContext';
import { toFieldErrors } from '@/lib/formErrors';
import { api, isLiveApi, userMessage } from '@/services';
import type { TwoFactorSetup } from '@/types';

const KEY = ['auth', 'two-factor'];
const when = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' });

export function TwoFactorCard() {
  const { data, isPending } = useQuery({ queryKey: KEY, queryFn: () => api.auth.twoFactorStatus() });
  const [dialog, setDialog] = useState<'on' | 'codes' | 'off' | null>(null);

  return (
    <Card>
      <CardHeader title="Two-step sign-in" subtitle="After your password, also ask for a code from the authenticator app on your phone." />
      <CardBody className="space-y-4">
        {isPending || !data ? (
          <Skeleton className="h-10 w-full" />
        ) : data.enabled ? (
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="success">On</Badge>
            <p className="flex-1 text-sm text-slate-600">
              {data.confirmedAt ? `Since ${when(data.confirmedAt)} · ` : ''}
              <span className={data.recoveryCodesLeft <= 3 ? 'font-medium text-amber-700' : undefined}>
                {data.recoveryCodesLeft} backup {data.recoveryCodesLeft === 1 ? 'code' : 'codes'} left
              </span>
            </p>
            <Button variant="secondary" leftIcon={<KeyRound className="h-4 w-4" />} onClick={() => setDialog('codes')}>New backup codes</Button>
            <Button variant="secondary" leftIcon={<ShieldOff className="h-4 w-4" />} onClick={() => setDialog('off')}>Turn off</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone="neutral">Off</Badge>
            <p className="flex-1 text-sm text-slate-600">Anyone who knows your password can sign in. Turn this on to protect your clients’ data.</p>
            <Button variant="gold" leftIcon={<ShieldCheck className="h-4 w-4" />} onClick={() => setDialog('on')}>Turn on</Button>
          </div>
        )}
        {!isLiveApi && <p className="text-xs text-slate-500">Demo mode: any 6-digit code is accepted here, and the demo sign-in does not ask for a code.</p>}
      </CardBody>
      {dialog === 'on' && <TurnOnDialog onClose={() => setDialog(null)} />}
      {dialog === 'codes' && <NewCodesDialog onClose={() => setDialog(null)} />}
      {dialog === 'off' && <TurnOffDialog onClose={() => setDialog(null)} />}
    </Card>
  );
}

/** Password step shared by the dialogs. */
function PasswordField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <Field label="Your password" htmlFor="two-factor-password" error={error}>
      <Input id="two-factor-password" type="password" autoComplete="current-password" autoFocus value={value} onChange={(e) => onChange(e.target.value)} error={error} />
    </Field>
  );
}

function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: KEY });
}

function TurnOnDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefresh();
  const [step, setStep] = useState<'password' | 'scan' | 'codes'>('password');
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const start = useMutation({ mutationFn: () => api.auth.twoFactorSetup(password) });
  const confirm = useMutation({ mutationFn: () => api.auth.twoFactorConfirm(code.replace(/\s/g, '')) });

  useEffect(() => {
    if (!setup) return;
    void QRCode.toString(setup.otpauthUrl, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }).then((svg) => setQr(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`));
  }, [setup]);

  const fail = (e: unknown, title: string) => {
    const fe = toFieldErrors(e);
    if (fe) setErrors(fe);
    else toast({ kind: 'error', title, description: userMessage(e) });
  };

  const next = () => {
    setErrors({});
    if (step === 'password') {
      start.mutate(undefined, { onSuccess: (s) => (setSetup(s), setStep('scan')), onError: (e) => fail(e, 'Could not start the setup') });
    } else if (step === 'scan') {
      if (!/^\d{6}$/.test(code.replace(/\s/g, ''))) return setErrors({ code: 'Type the 6-digit code shown in the app.' });
      confirm.mutate(undefined, {
        onSuccess: (r) => {
          setCodes(r.recoveryCodes);
          setStep('codes');
          void refresh();
        },
        onError: (e) => fail(e, 'Could not turn on two-step sign-in'),
      });
    }
  };

  // While the backup codes are shown, closing needs the "I saved them" tick (they are not shown again).
  const [saved, setSaved] = useState(false);
  const close = () => {
    if (step === 'codes') toast({ kind: 'success', title: 'Two-step sign-in is on', description: 'Signing in now asks for a code from your phone (this device is trusted for 30 days).' });
    onClose();
  };

  return (
    <Modal
      open
      onClose={step === 'codes' && !saved ? () => undefined : close}
      title={step === 'codes' ? 'Save your backup codes' : 'Turn on two-step sign-in'}
      description={step === 'password' ? 'Step 1 of 3 — confirm it is you.' : step === 'scan' ? 'Step 2 of 3 — connect your authenticator app.' : 'Step 3 of 3 — keep these somewhere safe.'}
      footer={
        step === 'codes' ? (
          <Button variant="gold" disabled={!saved} onClick={close}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="gold" loading={start.isPending || confirm.isPending} disabled={step === 'password' ? !password : !code} onClick={next}>
              {step === 'password' ? 'Continue' : 'Turn on'}
            </Button>
          </>
        )
      }
    >
      {step === 'password' && <PasswordField value={password} onChange={setPassword} error={errors.password} />}
      {step === 'scan' && setup && (
        <div className="space-y-4">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
            <li>Install <span className="font-medium text-slate-800">Google Authenticator</span> or <span className="font-medium text-slate-800">Microsoft Authenticator</span> on your phone.</li>
            <li>In the app, tap <span className="font-medium text-slate-800">+</span> and scan this QR code.</li>
            <li>Type the 6-digit code the app shows for AdvisorDesk.</li>
          </ol>
          <div className="flex flex-col items-center gap-2">
            {/* Always dark-on-white, so phone cameras can read it in dark mode too. */}
            <div className="rounded-xl bg-white p-2 ring-1 ring-line">
              {qr ? <img src={qr} alt="QR code for your authenticator app" className="h-48 w-48" /> : <Skeleton className="h-48 w-48" />}
            </div>
            <p className="text-center text-xs text-slate-500">
              Can’t scan it? Enter this key in the app instead:
              <span className="mt-1 block select-all font-mono text-sm tracking-wider text-slate-800">{setup.secret.match(/.{1,4}/g)?.join(' ')}</span>
            </p>
          </div>
          <Field label="Code from the app" htmlFor="two-factor-setup-code" error={errors.code}>
            <Input id="two-factor-setup-code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" className="text-center text-lg tracking-[0.35em]" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} error={errors.code} />
          </Field>
        </div>
      )}
      {step === 'codes' && <BackupCodes codes={codes} saved={saved} onSaved={setSaved} />}
    </Modal>
  );
}

function BackupCodes({ codes, saved, onSaved }: { codes: string[]; saved: boolean; onSaved: (v: boolean) => void }) {
  const toast = useToast();
  const text = `AdvisorDesk backup codes (each works once)\n\n${codes.join('\n')}\n`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ kind: 'success', title: 'Backup codes copied' });
    } catch {
      toast({ kind: 'error', title: 'Could not copy', description: 'Select the codes and copy them, or download them.' });
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'advisordesk-backup-codes.txt' });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">If you lose your phone, sign in with one of these codes. Each works once. They are shown only now.</p>
      <ul className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 font-mono text-sm text-slate-800 ring-1 ring-line" aria-label="Backup codes">
        {codes.map((c) => <li key={c} className="select-all text-center">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" leftIcon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>Copy</Button>
        <Button variant="secondary" size="sm" leftIcon={<Download className="h-4 w-4" />} onClick={download}>Download (.txt)</Button>
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-gold-500" checked={saved} onChange={(e) => onSaved(e.target.checked)} /> I saved my backup codes somewhere safe
      </label>
    </div>
  );
}

function NewCodesDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefresh();
  const [password, setPassword] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string>();
  const make = useMutation({ mutationFn: () => api.auth.twoFactorRecoveryCodes(password) });
  const submit = () =>
    make.mutate(undefined, {
      onSuccess: (r) => {
        setCodes(r.recoveryCodes);
        void refresh();
      },
      onError: (e) => {
        const fe = toFieldErrors(e);
        if (fe) setError(fe.password ?? Object.values(fe)[0]);
        else toast({ kind: 'error', title: 'Could not make new codes', description: userMessage(e) });
      },
    });
  return (
    <Modal
      open
      onClose={codes && !saved ? () => undefined : onClose}
      title="New backup codes"
      description={codes ? 'Your old backup codes no longer work.' : 'The old codes stop working when you make new ones.'}
      footer={
        codes ? (
          <Button variant="gold" disabled={!saved} onClick={onClose}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
            <Button variant="gold" loading={make.isPending} disabled={!password} onClick={submit}>Make new codes</Button>
          </>
        )
      }
    >
      {codes ? <BackupCodes codes={codes} saved={saved} onSaved={setSaved} /> : <PasswordField value={password} onChange={setPassword} error={error} />}
    </Modal>
  );
}

function TurnOffDialog({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefresh();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const off = useMutation({ mutationFn: () => api.auth.twoFactorDisable(password) });
  const submit = () =>
    off.mutate(undefined, {
      onSuccess: () => {
        void refresh();
        toast({ kind: 'success', title: 'Two-step sign-in is off', description: 'Signing in now needs only your password.' });
        onClose();
      },
      onError: (e) => {
        const fe = toFieldErrors(e);
        if (fe) setError(fe.password ?? Object.values(fe)[0]);
        else toast({ kind: 'error', title: 'Could not turn it off', description: userMessage(e) });
      },
    });
  return (
    <Modal
      open
      onClose={onClose}
      title="Turn off two-step sign-in?"
      description="Signing in will need only your password. Your backup codes stop working."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="danger" loading={off.isPending} disabled={!password} onClick={submit}>Turn off</Button>
        </>
      }
    >
      <PasswordField value={password} onChange={setPassword} error={error} />
    </Modal>
  );
}
