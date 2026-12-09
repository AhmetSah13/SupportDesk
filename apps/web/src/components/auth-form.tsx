'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Headset, Loader2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useForm, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth-context';
import { loginSchema, registerSchema, type LoginValues, type RegisterValues } from '@/lib/schemas';

function TextField<T extends FieldValues>({
  form,
  name,
  label,
  type = 'text',
  autoComplete,
}: {
  form: UseFormReturn<T>;
  name: Path<T>;
  label: string;
  type?: string;
  autoComplete?: string;
}) {
  const error = form.formState.errors[name];
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input id={name} type={type} autoComplete={autoComplete} aria-invalid={!!error} {...form.register(name)} />
      <FieldError errors={[error as { message?: string } | undefined]} />
    </Field>
  );
}

function LoginFields() {
  const { login } = useAuth();
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  return (
    <AuthFormBody form={form} submitLabel="Sign in" onSubmit={(v) => login(v.email, v.password)}>
      <TextField form={form} name="email" label="Email" type="email" autoComplete="email" />
      <TextField form={form} name="password" label="Password" type="password" autoComplete="current-password" />
    </AuthFormBody>
  );
}

function RegisterFields() {
  const { register } = useAuth();
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '' },
  });
  return (
    <AuthFormBody form={form} submitLabel="Create account" onSubmit={(v) => register(v.name, v.email, v.password)}>
      <TextField form={form} name="name" label="Full name" autoComplete="name" />
      <TextField form={form} name="email" label="Email" type="email" autoComplete="email" />
      <TextField form={form} name="password" label="Password" type="password" autoComplete="new-password" />
    </AuthFormBody>
  );
}

function AuthFormBody<T extends FieldValues>({
  form,
  submitLabel,
  onSubmit,
  children,
}: {
  form: UseFormReturn<T>;
  submitLabel: string;
  onSubmit: (values: T) => Promise<void>;
  children: React.ReactNode;
}) {
  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values);
    } catch (error) {
      form.setError('root', { message: error instanceof Error ? error.message : 'Something went wrong' });
    }
  });
  const rootError = form.formState.errors.root?.message;
  return (
    <form onSubmit={submit} noValidate>
      <FieldGroup>
        {children}
        {rootError && (
          <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {rootError}
          </p>
        )}
        <Button type="submit" size="lg" disabled={form.formState.isSubmitting} className="w-full">
          {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
          {submitLabel}
        </Button>
      </FieldGroup>
    </form>
  );
}

/** Sign-in and registration card; the page's Server Component handles already-signed-in users. */
export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'authenticated') router.replace('/orgs');
  }, [status, router]);

  const isLogin = mode === 'login';
  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 p-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex items-center justify-center gap-2 text-lg font-semibold tracking-tight">
          <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Headset className="size-4" />
          </span>
          SupportDesk
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">{isLogin ? 'Welcome back' : 'Create your account'}</CardTitle>
            <CardDescription>
              {isLogin ? 'Sign in to your support workspace.' : 'Start handling support requests in minutes.'}
            </CardDescription>
          </CardHeader>
          <CardContent>{isLogin ? <LoginFields /> : <RegisterFields />}</CardContent>
        </Card>
        <p className="text-center text-sm text-muted-foreground">
          {isLogin ? 'No account yet? ' : 'Already registered? '}
          <Link href={isLogin ? '/register' : '/login'} className="font-medium text-foreground underline-offset-4 hover:underline">
            {isLogin ? 'Create one' : 'Sign in'}
          </Link>
        </p>
        {isLogin && (
          <p className="text-center text-xs text-muted-foreground">
            Demo: owner@acme.test / Password123!
          </p>
        )}
      </div>
    </main>
  );
}
