import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { ReviewPrompt } from '@/components/ReviewPrompt';

const inter = localFont({
  src: '../public/fonts/inter-latin-wght.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-inter',
});

// header only: the site body keeps Inter, the nav follows the reference's Geist
const geist = localFont({
  src: '../public/fonts/geist-sans-latin-wght.woff2',
  weight: '100 900',
  display: 'swap',
  variable: '--font-geist-sans',
});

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
    <html lang="fr" className={`${inter.variable} ${geist.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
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
