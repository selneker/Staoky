import Link from 'next/link';
import { OrderDemo, type DemoGame } from './OrderDemo';
import { PaymentLogo, type PaymentMethod } from './PaymentLogos';

/** The payment methods shown on the home. */
const METHODS: { method: PaymentMethod; label: string }[] = [
  { method: 'orange', label: 'Orange Money' },
  { method: 'mvola', label: 'MVola' },
  { method: 'binance', label: 'Binance' },
];

/**
 * Mobbin's "Give your AI agents access to Mobbin" split: the copy and its
 * action on the left, the demo on the 6 % wash card on the right. Staoky's
 * version follows one order from the question to the receipt.
 */
export function OrderSection({ game }: { game: DemoGame }) {
  return (
    <section className="mb-agent" aria-labelledby="mb-agent-title">
      <div className="mb-agent-grid">
        <div className="mb-agent-copy">
          <h2 className="mb-agent-title" id="mb-agent-title">
            Une commande.
            <br />
            Suivie en direct.
          </h2>

          <div className="mb-agent-actions">
            <Link className="ghost-pill" href="/orders/ST-4821">
              Voir une commande
            </Link>
            <p>Reçu et suivi dans le compte.</p>
          </div>

          <ul className="mb-agent-methods" aria-label="Moyens de paiement acceptés">
            {METHODS.map(({ method, label }) => (
              <li key={method}>
                <PaymentLogo method={method} label={label} />
              </li>
            ))}
          </ul>
        </div>

        <OrderDemo game={game} />
      </div>
    </section>
  );
}