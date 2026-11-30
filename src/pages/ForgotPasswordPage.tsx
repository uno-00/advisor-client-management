import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/FormField';
import { AuthShell } from '@/layouts/AuthShell';
import { api, applyServerErrors, userMessage } from '@/services';
import { forgotPasswordSchema, type ForgotPasswordValues } from '@/lib/validation';

export default function ForgotPasswordPage() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });

  const onSubmit = async (v: ForgotPasswordValues) => {
    setFormError(null);
    try {
      await api.auth.requestPasswordReset(v.email);
      setSentTo(v.email);
    } catch (e) {
      if (!applyServerErrors(e, setError)) setFormError(userMessage(e));
    }
  };

  return (
    <AuthShell>
      <div className="w-full space-y-5">
        {sentTo ? (
          <>
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-50 text-navy-600">
              <MailCheck className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Check your email</h1>
              {/* Same message whether or not the account exists: no account enumeration. */}
              <p className="mt-2 text-sm text-slate-500">
                If an account exists for <span className="font-medium text-slate-700">{sentTo}</span>, a reset link has been sent. The link expires in 60 minutes.
              </p>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5" noValidate>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Reset your password</h1>
              <p className="mt-1 text-sm text-slate-500">Enter your email and we'll send you a reset link.</p>
            </div>
            {formError && (
              <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
                {formError}
              </p>
            )}
            <Field label="Email" htmlFor="email" error={errors.email?.message} required>
              <Input id="email" type="email" autoComplete="email" error={errors.email?.message} {...register('email')} />
            </Field>
            <Button type="submit" variant="gold" size="lg" className="w-full" loading={isSubmitting}>
              Send reset link
            </Button>
          </form>
        )}
        <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-navy-600 hover:text-navy-800">
          <ArrowLeft className="h-4 w-4" /> Back to sign in
        </Link>
      </div>
    </AuthShell>
  );
}
