import type { Metadata } from "next";
import { Inter, Geist_Mono } from "next/font/google";
import "./globals.css";
import { SessionProvider } from "@/components/session";
import { ToastHost } from "@/components/ui";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  title: {
    default: "Staoky — Recharges de jeux livrées en secondes",
    template: "%s — Staoky",
  },
  description:
    "Rechargez Mobile Legends, Free Fire, Genshin Impact et plus. Paiement Orange Money, prix en Ariary, livraison en quelques secondes.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" className={`${inter.variable} ${geistMono.variable}`}>
      <body style={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
        <SessionProvider>{children}</SessionProvider>
        <ToastHost />
      </body>
    </html>
  );
}
