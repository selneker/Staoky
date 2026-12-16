import type { Metadata } from 'next';
import Link from 'next/link';
import { Check, Clock, Doc } from '@/components/icons';
import { orderSteps } from '@/data/catalog';
import { ariary } from '@/lib/format';

type Params = { id: string };

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Commande ${id}`,
    description: `Suivi de la commande ${id} : paiement, envoi du pack et reçu.`,
  };
}

export default async function OrderPage({ params }: { params: Promise<Params> }) {
  const { id } = await params;

  return (
    <>
      <section className="page-head">
        <Link className="game-breadcrumb" href="/account">
          ← Mon compte
        </Link>
        <h1>Commande {id}</h1>
        <p>520 diamants Free Fire · identifiant 884 221 007 · serveur Europe.</p>
      </section>

      <section className="mcp-section">
        <div className="order-detail">
          <div className="order-timeline">
            <h2>Où en est la commande ?</h2>
            <ol>
              {orderSteps.map((step, index) => (
                <li key={step.label} data-state={step.state}>
                  <span className="order-step-mark">
                    {step.state === 'done' ? <Check size={12} /> : `0${index + 1}`}
                  </span>
                  <span className="order-step-copy">
                    <strong>{step.label}</strong>
                    <small>{step.detail}</small>
                  </span>
                  <span className="order-step-state">
                    {step.state === 'done' ? 'terminé' : step.state === 'active' ? 'en cours' : 'à venir'}
                  </span>
                </li>
              ))}
            </ol>
            <p className="order-timeline-note">
              <Clock size={14} /> Livraison estimée : moins de deux minutes.
            </p>
          </div>

          <aside className="order-receipt">
            <h2>Reçu</h2>
            <dl>
              <div>
                <dt>Pack</dt>
                <dd>520 diamants</dd>
              </div>
              <div>
                <dt>Identifiant</dt>
                <dd className="mono">884 221 007</dd>
              </div>
              <div>
                <dt>Paiement</dt>
                <dd>Orange Money</dd>
              </div>
              <div>
                <dt>Total payé</dt>
                <dd>{ariary(24000)}</dd>
              </div>
              <div>
                <dt>Référence</dt>
                <dd className="mono">{id}</dd>
              </div>
            </dl>
            <button className="order-receipt-download" type="button">
              <Doc size={16} /> Télécharger le PDF
            </button>
            <p className="order-receipt-note">
              Démonstration : aucun fichier n’est généré, la commande est une donnée locale.
            </p>
          </aside>
        </div>
      </section>

      <section className="mcp-section">
        <div className="order-help">
          <div>
            <h2>Un problème sur cette commande ?</h2>
            <p>
              Tant que le pack n’est pas crédité, un identifiant mal saisi peut être corrigé sans
              frais. Écrivez-nous avec la référence {id}.
            </p>
          </div>
          <div className="order-help-actions">
            <Link className="primary-pill" href="/legal#contact">
              <span>Nous écrire</span>
            </Link>
            <Link className="primary-pill collection-mcp-guide" href="/games">
              Recharger un autre jeu
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
