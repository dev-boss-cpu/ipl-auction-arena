import './globals.css';
import type { Metadata, Viewport } from 'next';
import { AppNav } from '@/components/ui';
import { SWRegister } from '@/components/SWRegister';

export const metadata: Metadata = {
  title: 'IPL Auction Arena 2026', description: 'Multiplayer IPL auction simulator with real data, intelligent AI franchises and a tournament simulator.',
  manifest: '/manifest.webmanifest', icons: { icon: '/icon.svg', apple: '/icon.svg' }, appleWebApp: { capable: true, title: 'Auction Arena', statusBarStyle: 'black-translucent' },
};
export const viewport: Viewport = { themeColor: '#1f0b5c', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en"><body className="font-sans antialiased"><AppNav /><main>{children}</main><SWRegister /></body></html>
  );
}
