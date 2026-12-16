import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.scss';
import '../styles/layers.scss';
import '../styles/dark-theme.scss';
import '../styles/light-theme.scss';
import '../styles/button-styles.scss';
import '../styles/input-styles.scss';
import '../styles/locale-switch.scss';
import '@xyflow/react/dist/style.css';

import { HeaderWrapper } from '@/components/layout';
import { AssistantDock } from '@/features/assistant';
import { SidebarStateScript } from '@/components/SidebarStateScript';
import { LocaleSwitchScript } from '@/components/LocaleSwitchScript';
import ThemeInitializer from '@/components/ThemeInitializer';
import { ThemeScript } from '@/components/ThemeScript';
import { ErrorBoundary, Toaster } from '@/components/ui';
import { RuntimeEnvScript } from '@/config/RuntimeEnvScript';
import { LocaleProvider } from '@/i18n';
import { getServerT, readRequestLocale } from '@/i18n/server/requestLocale';
import { Providers } from './providers';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

// window.__ENV__ is per-request config; nothing under this layout may be prerendered.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getServerT('common');
  return {
    title: { default: 'Genara', template: '%s · Genara' },
    description: t('meta.description'),
    openGraph: { type: 'website', siteName: 'Genara' },
    robots: { index: false, follow: false },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await readRequestLocale();
  return (
    // suppressHydrationWarning: SidebarStateScript and LocaleSwitchScript set attributes before React hydrates.
    <html lang={locale} suppressHydrationWarning>
      <head>
        <SidebarStateScript />
        <LocaleSwitchScript />
      </head>
      {/* data-theme is the SSR default; ThemeScript swaps it before paint, so React must not flag it */}
      <body
        data-theme="dark"
        className={`${geistSans.variable} ${geistMono.variable}`}
        suppressHydrationWarning
      >
        {/* Must stay first: sets window.__ENV__ before the app bundle */}
        <RuntimeEnvScript />
        <ThemeScript />
        <ThemeInitializer />
        <LocaleProvider locale={locale}>
          <Providers>
            {/* Above app/error.tsx: without a boundary a crash here escapes to global-error.tsx and loses the layout. */}
            <ErrorBoundary label="Header">
              <HeaderWrapper />
            </ErrorBoundary>
            <div className="layout-children">{children}</div>
            <Toaster />
            <ErrorBoundary label="Assistant" variant="toast">
              <AssistantDock />
            </ErrorBoundary>
          </Providers>
        </LocaleProvider>
      </body>
    </html>
  );
}
