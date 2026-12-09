import type { Metadata } from 'next';
import { KbView } from '@/components/kb-view';

export const metadata: Metadata = { title: 'Knowledge base' };

export default function KbPage() {
  return <KbView />;
}
