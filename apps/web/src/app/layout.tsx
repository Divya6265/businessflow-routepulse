import type { ReactNode } from 'react';

export const metadata = {
  title: 'BusinessFlow + RoutePulse',
  description: 'Multi-tenant business management and delivery operations platform',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
