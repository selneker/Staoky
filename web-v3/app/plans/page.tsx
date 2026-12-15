import type { Metadata } from 'next';
import Link from 'next/link';
import { Check } from '@/components/icons';
import { Faq } from '@/components/Faq';
import { SectionHeading } from '@/components/SectionHeading';
import { plans } from '@/data/catalog';
import { ariary } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Abonnements',
  description: 'Trois formules, remise sur chaque pack, file de livraison prioritaire.',
};

const faq = [
  {
    q: 'L’abonnement est-il obligatoire ?',
    a: 'Non. La formule Découverte suffit pour commander au prix catalogue. L’abonnement sert seulement à payer moins cher quand vous rechargez souvent.',
  },
  {
    q: 'Comment la remise est-elle appliquée ?',
    a: 'La remise est retirée du total avant le paiement. Le montant affiché sur la page de commande est celui débité par l’opérateur.',
  },
  {
    q: 'Puis-je arrêter quand je veux ?',
    a: 'Oui, l’abonnement se termine à la fin du mois en cours, sans frais. Les commandes déjà payées restent livrées normalement.',
  },
];

export default function PlansPage() {
  return (
    <>
      <section className="page-head">
        <h1>Payez moins quand vous rechargez souvent.</h1>
        <p>
          Une remise sur chaque pack, une file de livraison prioritaire, et un historique complet des
          commandes.
        </p>
      </section>

      <section className="mcp-section" id="tarifs">
        <div className="plan-grid">
          {plans.map((plan) => (
            <article className="plan-card" key={plan.code} data-featured={plan.featured ? 'true' : undefined}>
              <div className="plan-card-head">
                <h2>{plan.name}</h2>
                <span>{plan.cadence}</span>
              </div>
              <div className="plan-card-price">
                <strong>{plan.price === 0 ? 'Gratuit' : ariary(plan.price)}</strong>
                {plan.price === 0 ? null : <span>/ mois</span>}
              </div>
              <p className="plan-card-summary">{plan.summary}</p>
              <ul className="plan-card-perks">
                {plan.perks.map((perk) => (
                  <li key={perk}>
                    <Check size={14} />
                    {perk}
                  </li>
                ))}
              </ul>
              <Link className="primary-pill" href={plan.price === 0 ? '/games' : '/sign-in'}>
                <span>{plan.price === 0 ? 'Commander sans abonnement' : 'Choisir cette formule'}</span>
              </Link>
            </article>
          ))}
        </div>
      </section>

      <section className="mcp-section">
        <SectionHeading
          tag="Exemple"
          title="Ce que change la remise."
          description="Un pack Free Fire 520 diamants à 24 000 Ar, commandé chaque semaine."
        />
        <div className="plan-math">
          <div>
            <span>Sans abonnement · 4 packs</span>
            <strong>96 000 Ar</strong>
          </div>
          <div>
            <span>Régulier · 5 % de remise</span>
            <strong>91 200 Ar + 9 000 Ar = 100 200 Ar</strong>
          </div>
          <div>
            <span>Régulier · 8 packs</span>
            <strong>182 400 Ar + 9 000 Ar = 191 400 Ar</strong>
          </div>
        </div>
        <p className="plan-math-note">
          Chaque pack remisé économise 1 200 Ar : l’abonnement Régulier devient rentable à partir du
          huitième pack dans le mois. En dessous, restez en Découverte.
        </p>
      </section>

      <Faq items={faq} contact={false} />
    </>
  );
}
