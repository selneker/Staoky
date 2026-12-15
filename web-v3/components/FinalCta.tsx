import Link from 'next/link';
import { Mark } from './Mark';
import { ArrowRight, Phone, Wallet } from './icons';

const clients = [
  { label: 'Orange Money', mark: 'OM', tone: 'om' },
  { label: 'MVola', mark: 'MV', tone: 'mv' },
  { label: 'Airtel Money', mark: 'AM', tone: 'am' },
  { label: 'Visa', mark: 'VS', tone: 'vs' },
  { label: 'Autre', mark: '+', tone: 'other' },
];

export function FinalCta() {
  return (
    <section className="mcp-final-cta">
      <div className="mcp-centered-heading">
        <span className="mcp-section-tag">Prêt à recharger</span>
        <h2>Choisissez un jeu, payez, jouez.</h2>
      </div>

      <Link className="primary-pill" href="/games">
        <ArrowRight size={16} />
        Parcourir les jeux
      </Link>

      <figure className="agent-orbit">
        <div className="agent-orbit-diagram">
          <svg className="agent-orbit-lines" viewBox="0 0 560 233" aria-hidden="true" preserveAspectRatio="none">
            <path
              d="M40 62 C 150 8, 410 8, 520 62"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.18"
              strokeDasharray="4 6"
              strokeWidth="1.4"
            />
            <path
              d="M40 62 C 150 132, 410 132, 520 62"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.12"
              strokeDasharray="4 6"
              strokeWidth="1.4"
            />
          </svg>

          <div className="agent-orbit-hub">
            <Mark size={44} />
            <span className="sr-only">Staoky</span>
          </div>

          <div className="agent-orbit-clients">
            {clients.map((client) => (
              <div className="agent-orbit-client" key={client.label}>
                <span className={`agent-orbit-badge agent-orbit-badge--${client.tone}`}>
                  {client.tone === 'other' ? <Phone size={26} /> : client.mark}
                </span>
                <span>{client.label}</span>
              </div>
            ))}
          </div>
        </div>
        <figcaption className="agent-orbit-caption">
          <Wallet size={14} /> Un paiement mobile, une commande, un reçu.
        </figcaption>
      </figure>
    </section>
  );
}
