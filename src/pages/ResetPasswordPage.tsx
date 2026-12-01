// Opened from the password-reset email: /reset-password?token=…&email=…  Sets a new password, then back to sign in.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/FormField';
import { AuthShell } from '@/layouts/AuthShell';
import { api, isApiError, userMessage } from '@/services';
import { resetPasswordSchema, type ResetPasswordValues } from '@/lib/validation';

export default function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const email = params.get('email') ?? '';
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({ resolver: zodResolver(resetPasswordSchema), defaultValues: { password: '', confirm: '' } });

  const onSubmit = async (v: ResetPasswordValues) => {
    setFormError(null);
    try {
      await api.auth.resetPassword({ token, email, password: v.password, passwordConfirmation: v.confirm });
      setDone(true);
    } catch (e) {
      if (isApiError(e) && e.isValidation) {
        if (e.errors.password) setError('password', { type: 'server', message: e.errors.password[0] });
        // An invalid or expired link comes back on `email` / `token`: not a field on this form.
        const linkProblem = e.errors.email?.[0] ?? e.errors.token?.[0];
        if (linkProblem) setFormError(linkProblem);
        return;
      }
      setFormError(userMessage(e));
    }
  };

  const linkIncomplete = !token || !email;

  return (
    <AuthShell>
      <div className="w-full space-y-5">
        {done ? (
          <>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-50 text-navy-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Password changed</h1>
              <p className="mt-2 text-sm text-slate-500">Your new password is set, and any other devices were signed out. Sign in with the new password.</p>
            </div>
            <Link to="/login" className="inline-flex">
              <Button variant="gold" size="lg">Go to sign in</Button>
            </Link>
          </>
        ) : linkIncomplete ? (
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">This link is incomplete</h1>
            <p className="mt-2 text-sm text-slate-500">
              Open the link from the reset email again, or{' '}
              <Link to="/forgot-password" className="font-medium text-navy-600 hover:underline">request a new one</Link>.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Choose a new password</h1>
              <p className="mt-1 text-sm text-slate-500">For <span className="font-medium text-slate-700">{email}</span>. Use at least 10 characters with letters and numbers.</p>
            </div>
            {formError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {formError}{' '}
                <Link to="/forgot-password" className="font-medium underline">Request a new link</Link>
              </p>
            )}
            <Field label="New password" htmlFor="password" error={errors.password?.message} required>
              <Input id="password" type="password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
            </Field>
            <Field label="Confirm new password" htmlFor="confirm" error={errors.confirm?.message} required>
              <Input id="confirm" type="password" autoComplete="new-password" error={errors.confirm?.message} {...register('confirm')} />
            </Field>
            <Button type="submit" variant="gold" size="lg" className="w-full" loading={isSubmitting}>
              Set new password
            </Button>
          </form>
        )}
        {!done && (
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-800">
            <ArrowLeft className="h-4 w-4" /> Back to sign in
          </Link>
        )}
      </div>
    </AuthShell>
  );
}
