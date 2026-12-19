import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountSession } from '@/components/AccountSession';
import { ArrowUpRight } from '@/components/icons';
import { SectionHeading } from '@/components/SectionHeading';
import { ariary } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Mon compte',
  description: 'Commandes, reçus et abonnement en cours.',
};

const orders = [
  { id: 'ST-4821', game: 'Free Fire', pack: '520 diamants', total: 24000, state: 'En cours' },
  { id: 'ST-4790', game: 'PUBG Mobile', pack: '660 UC', total: 55000, state: 'Livré' },
  { id: 'ST-4712', game: 'Mobile Legends', pack: '172 diamants', total: 12500, state: 'Livré' },
];

export default function AccountPage() {
  return (
    <>
      <section className="page-head">
        <h1>Votre compte.</h1>
        <p>Commandes, reçus et abonnement en cours.</p>
      </section>

      <section className="mcp-section">
        <AccountSession />
      </section>

      <section className="mcp-section">
        <div className="account-grid">
          <article className="account-tile">
            <h2>Abonnement</h2>
            <p>Régulier · 5 % de remise · renouvellement le 1er du mois.</p>
            <Link href="/plans">Gérer la formule</Link>
          </article>
          <article className="account-tile">
            <h2>Reçus</h2>
            <p>Un PDF par commande, horodaté, utilisable comme preuve.</p>
            <Link href="/orders/ST-4821">Voir le dernier reçu</Link>
          </article>
          <article className="account-tile">
            <h2>Support</h2>
            <p>Réponse en moins d’une heure, 7 jours sur 7, en français et en malgache.</p>
            <Link href="/legal#contact">Nous écrire</Link>
          </article>
        </div>
      </section>

      <section className="mcp-section">
        <SectionHeading tag="Historique" title="Vos dernières commandes." />
        <div className="order-list">
          {orders.map((order) => (
            <Link className="order-row" href={`/orders/${order.id}`} key={order.id}>
              <span className="order-row-id">{order.id}</span>
              <span className="order-row-game">
                <strong>{order.game}</strong>
                <small>{order.pack}</small>
              </span>
              <span className="order-row-total">{ariary(order.total)}</span>
              <span className="order-row-state" data-state={order.state === 'Livré' ? 'done' : 'active'}>
                {order.state}
              </span>
              <ArrowUpRight size={14} />
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
