import type { Metadata, Viewport } from 'next';
import { GeistMono } from 'geist/font/mono';
import { GeistSans } from 'geist/font/sans';
import { GeistSerif } from 'geist/font/serif/variable';
import './globals.css';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { ReviewPrompt } from '@/components/ReviewPrompt';

// Official Geist family, self-hosted by next/font. Sans is the UI face, Mono
// carries identifiers and references, Serif is the single editorial accent.
// Geist Pixel is decorative only and is deliberately not loaded.

export const metadata: Metadata = {
  title: {
    default: 'Staoky — Rechargez vos jeux en quelques secondes',
    template: '%s · Staoky',
  },
  description:
    'Diamants, UC, CP et gemmes livrés sur votre identifiant de jeu. Prix en ariary, paiement Orange Money, MVola et Airtel Money.',
  applicationName: 'Staoky',
  metadataBase: new URL('https://staoky.mg'),
  icons: {
    icon: { url: '/folder-plus-icon-dark-animated.gif', type: 'image/gif' },
  },
  openGraph: {
    title: 'Staoky — Rechargez vos jeux en quelques secondes',
    description:
      'Diamants, UC, CP et gemmes livrés sur votre identifiant de jeu. Paiement mobile money à Madagascar.',
    type: 'website',
    locale: 'fr_MG',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0a0a' },
  ],
};

const themeScript = `(function(){try{var t=localStorage.getItem('staoky-theme');if(t==='dark'||t==='light'){document.documentElement.dataset.theme=t;}}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="fr"
      className={`${GeistSans.variable} ${GeistMono.variable} ${GeistSerif.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body suppressHydrationWarning>
        <Header />
        <ReviewPrompt />
        <main className="homepage homepage--landing">
          <div className="mcp-page">{children}</div>
        </main>
        <Footer />
      </body>
    </html>
  );
}
