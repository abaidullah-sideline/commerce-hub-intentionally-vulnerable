import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { SiteHeader } from '@/components/SiteHeader';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'CommerceHub', template: '%s · CommerceHub' },
  description: 'CommerceHub demo storefront with synthetic products and simulated payments.',
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SiteHeader />
        <main className="container">{children}</main>
        <footer className="site-footer">
          <div className="container">
            CommerceHub demo · all products, customers and payments are fabricated and simulated.
          </div>
        </footer>
      </body>
    </html>
  );
}
