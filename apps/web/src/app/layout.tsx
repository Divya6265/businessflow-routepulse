import './globals.css';
import type { ReactNode } from 'react';
import { Inter } from 'next/font/google';
import { AppProviders } from '../providers/auth-provider';

const inter = Inter({ subsets: ['latin'] });

export const metadata = {
  title: 'BusinessFlow + RoutePulse',
  description: 'Multi-tenant business management and delivery operations platform',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.className} suppressHydrationWarning>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
