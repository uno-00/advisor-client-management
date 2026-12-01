import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/FormField';
import { AuthShell } from '@/layouts/AuthShell';
import { useAuth } from '@/context/AuthContext';
import { applyServerErrors, isApiError, isLiveApi, userMessage } from '@/services';
import { toFieldErrors } from '@/lib/formErrors';
import { loginSchema, type LoginValues } from '@/lib/validation';

/** Only same-origin absolute paths are allowed as a post-login target (prevents open redirects). */
function safeNext(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard';
}

export default function LoginPage() {
  const { user, ready, login } = useAuth();
  const [step, setStep] = useState<'password' | 'code'>('password');
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    // The sample email and password hint are for the offline demo only; the live app starts empty.
    defaultValues: { email: isLiveApi ? '' : 'danina.matulac@advisor.ph', password: '', remember: true },
  });

  if (ready && user) return <Navigate to={safeNext(params.get('next'))} replace />;

  const onSubmit = async (v: LoginValues) => {
    setFormError(null);
    try {
      if ((await login({ email: v.email, password: v.password, remember: v.remember })) === 'two-factor') return setStep('code');
      navigate(safeNext(params.get('next')), { replace: true });
    } catch (e) {
      if (!applyServerErrors(e, setError)) setFormError(userMessage(e));
    }
  };

  if (step === 'code') {
    return (
      <AuthShell>
        <TwoFactorStep
          onDone={() => navigate(safeNext(params.get('next')), { replace: true })}
          onRestart={(message) => {
            setStep('password');
            setFormError(message ?? null);
          }}
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <form onSubmit={handleSubmit(onSubmit)} className="w-full space-y-5" noValidate>
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome back</h1>
          <p className="mt-1.5 text-sm text-slate-500">Sign in to your advisor workspace.</p>
        </div>
        {formError && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {formError}
          </p>
        )}
        <Field label="Email" htmlFor="email" error={errors.email?.message} required>
          <Input id="email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message} required hint={isLiveApi ? undefined : 'Demo: any password with 6+ characters'}>
          <Input id="password" type="password" autoComplete="current-password" error={errors.password?.message} {...register('password')} />
        </Field>
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-gold-500" {...register('remember')} /> Keep me signed in
          </label>
          <Link to="/forgot-password" className="text-sm font-medium text-navy-600 hover:text-navy-800">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" variant="gold" size="lg" className="w-full" loading={isSubmitting}>
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

/** Second step of signing in: the 6-digit code from the authenticator app, or a backup code. */
function TwoFactorStep({ onDone, onRestart }: { onDone: () => void; onRestart: (message?: string) => void }) {
  const { completeTwoFactor } = useAuth();
  const [useBackup, setUseBackup] = useState(false);
  const [value, setValue] = useState('');
  const [trust, setTrust] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const v = value.trim();
    if (!v) return setError(useBackup ? 'Type one of your backup codes.' : 'Type the 6-digit code from your authenticator app.');
    setBusy(true);
    try {
      await completeTwoFactor(useBackup ? { recoveryCode: v, trustDevice: trust } : { code: v.replace(/\s/g, ''), trustDevice: trust });
      onDone();
    } catch (err) {
      setBusy(false);
      if (isApiError(err) && err.code === 'two_factor_expired') return onRestart(err.message);
      const fe = toFieldErrors(err);
      setError(fe ? (fe.code ?? fe.recoveryCode ?? Object.values(fe)[0]) : userMessage(err));
    }
  };

  const switchMode = () => {
    setUseBackup((b) => !b);
    setValue('');
    setError(null);
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="w-full space-y-5" noValidate>
      <div className="text-center">
        <span className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-navy-500/15 text-navy-600">
          <ShieldCheck className="h-5 w-5" />
        </span>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Two-step sign-in</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          {useBackup ? 'Type one of the backup codes you saved. Each code works once.' : 'Open your authenticator app and type the 6-digit code for AdvisorDesk.'}
        </p>
      </div>
      <Field label={useBackup ? 'Backup code' : 'Code'} htmlFor="two-factor-code" error={error ?? undefined}>
        {useBackup ? (
          <Input id="two-factor-code" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder="xxxxx-xxxxx" autoFocus value={value} onChange={(e) => setValue(e.target.value)} error={error ?? undefined} />
        ) : (
          <Input
            id="two-factor-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            placeholder="123456"
            autoFocus
            className="text-center text-lg tracking-[0.35em]"
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/[^\d ]/g, ''))}
            error={error ?? undefined}
          />
        )}
      </Field>
      <label className="flex items-center gap-2 text-sm text-slate-600">
        <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-gold-500" checked={trust} onChange={(e) => setTrust(e.target.checked)} /> Trust this device for 30 days
      </label>
      <Button type="submit" variant="gold" size="lg" className="w-full" loading={busy}>
        Verify
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button type="button" className="font-medium text-navy-600 hover:text-navy-800 cursor-pointer" onClick={switchMode}>
          {useBackup ? 'Use the app code instead' : 'Use a backup code'}
        </button>
        <button type="button" className="text-slate-500 hover:text-slate-800 cursor-pointer" onClick={() => onRestart()}>
          Back to sign in
        </button>
      </div>
    </form>
  );
}
