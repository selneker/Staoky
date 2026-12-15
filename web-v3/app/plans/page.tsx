import type { Metadata } from 'next';
import Link from 'next/link';
import { Check } from '@/components/icons';
import { ComparisonTable } from '@/components/ComparisonTable';
import { Faq } from '@/components/Faq';
import { SectionHeading } from '@/components/SectionHeading';
import { plans } from '@/data/catalog';
import { ariary } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Tarifs et abonnements',
  description: 'Trois formules, remise sur chaque pack, file de livraison prioritaire.',
};

const planColumns = [
  { id: 'decouverte', name: 'Découverte', caption: 'Sans abonnement' },
  { id: 'regulier', name: 'Régulier', caption: '9 000 Ar / mois', highlight: true },
  { id: 'famille', name: 'Famille', caption: '19 000 Ar / mois' },
];

const planSections = [
  {
    id: 'prix',
    title: 'Prix',
    rows: [
      { id: 'remise', feature: 'Remise sur chaque pack', values: { decouverte: '0 %', regulier: '5 %', famille: '8 %' } },
      { id: 'formule', feature: 'Formule mensuelle', values: { decouverte: 'Gratuit', regulier: '9 000 Ar', famille: '19 000 Ar' } },
      { id: 'resiliation', feature: 'Résiliable à la fin du mois', values: { decouverte: true, regulier: true, famille: true } },
    ],
  },
  {
    id: 'livraison',
    title: 'Livraison',
    rows: [
      { id: 'delai', feature: 'Livraison en 1 à 5 minutes', values: { decouverte: true, regulier: true, famille: true } },
      { id: 'file', feature: 'File de livraison prioritaire', values: { decouverte: false, regulier: true, famille: true } },
    ],
  },
  {
    id: 'compte',
    title: 'Compte',
    rows: [
      { id: 'profils', feature: 'Profils joueurs', hint: 'Un identifiant de jeu par profil', values: { decouverte: '1', regulier: '1', famille: '4' } },
      { id: 'historique', feature: 'Historique et reçus', values: { decouverte: true, regulier: true, famille: true } },
      { id: 'support', feature: 'Support 7 j/7', values: { decouverte: true, regulier: true, famille: true } },
      { id: 'prioritaire', feature: 'Support prioritaire', values: { decouverte: false, regulier: false, famille: true } },
    ],
  },
];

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
        <ComparisonTable
          tag="Formules"
          title="Le détail des trois formules."
          description="Ce que chaque formule change sur le prix, la livraison et le compte."
          columns={planColumns}
          sections={planSections}
          cta={{ label: 'Choisir la formule', href: '/sign-in' }}
        />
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
