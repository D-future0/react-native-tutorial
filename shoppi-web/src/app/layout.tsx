import type { Metadata } from 'next';
import Link from 'next/link';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL;

export const metadata: Metadata = {
  title: 'Shoppi',
  description: 'Discover products and manage your Shoppi orders.',
  ...(siteUrl ? { metadataBase: new URL(siteUrl) } : {}),
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <Link className="brand" href="/" aria-label="Shoppi home">
            <span className="brand-mark">S</span>
            <span>Shoppi</span>
          </Link>
          <a className="header-link" href="#get-the-app">
            Get the app
          </a>
        </header>
        <main>{children}</main>
        <footer className="site-footer">
          <Link href="/">Shoppi</Link>
          <span>Thoughtful shopping, made simple.</span>
        </footer>
      </body>
    </html>
  );
}
