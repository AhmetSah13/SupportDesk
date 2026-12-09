import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Providers } from '@/components/providers';
import { getServerUser } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import './globals.css';

const geist = Geist({ subsets: ['latin'], variable: '--font-sans' });
const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: { default: 'SupportDesk', template: '%s · SupportDesk' },
  description: 'Multi-tenant customer support platform',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Resolved on the server from the httpOnly access cookie (null when absent or expired).
  const initialUser = await getServerUser();
  return (
    // next-themes sets the theme class before hydration.
    <html lang="en" suppressHydrationWarning className={cn('font-sans antialiased', geist.variable, geistMono.variable)}>
      <body>
        <Providers initialUser={initialUser}>{children}</Providers>
      </body>
    </html>
  );
}
