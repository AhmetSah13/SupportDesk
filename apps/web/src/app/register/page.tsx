import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AuthForm } from '@/components/auth-form';
import { getServerUser } from '@/lib/server-api';

export const metadata: Metadata = { title: 'Create account' };

export default async function RegisterPage() {
  if (await getServerUser()) redirect('/orgs');
  return <AuthForm mode="register" />;
}
