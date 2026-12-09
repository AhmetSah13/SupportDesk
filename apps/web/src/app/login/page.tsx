import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/auth-form';
import { getServerUser } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (await getServerUser()) redirect('/orgs');
  return <AuthForm mode="login" />;
}
