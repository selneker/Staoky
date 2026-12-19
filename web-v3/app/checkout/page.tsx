import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CheckoutFlow } from '@/components/CheckoutFlow';

export const metadata: Metadata = {
  title: 'Commander',
  description: 'Vérifiez votre identifiant, payez par Orange Money et recevez votre pack automatiquement.',
  robots: { index: false, follow: false },
};

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <section className="mcp-section">
          <p className="game-card-meta" role="status" aria-live="polite">
            Chargement du paiement…
          </p>
        </section>
      }
    >
      <CheckoutFlow />
    </Suspense>
  );
}