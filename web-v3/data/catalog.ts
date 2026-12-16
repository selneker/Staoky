/**
 * The demo catalogue is gone: games, packs and prices come from the API
 * (`lib/catalogue.ts`). What stays here is what no endpoint serves yet — the
 * membership plans, the FAQ and the order steps of the sample order page.
 */

export type Plan = {
  code: string;
  name: string;
  price: number;
  cadence: string;
  summary: string;
  perks: string[];
  featured?: boolean;
};

export const plans: Plan[] = [
  {
    code: 'decouverte',
    name: 'Découverte',
    price: 0,
    cadence: 'sans abonnement',
    summary: 'Pour un premier top-up, sans engagement.',
    perks: ['Prix catalogue', 'Livraison 1 à 5 min', 'Support 7j/7'],
  },
  {
    code: 'regulier',
    name: 'Régulier',
    price: 9000,
    cadence: 'par mois',
    summary: 'Pour les joueurs qui rechargent chaque semaine.',
    perks: ['−5 % sur chaque pack', 'File de livraison prioritaire', 'Historique et reçus'],
    featured: true,
  },
  {
    code: 'famille',
    name: 'Famille',
    price: 19000,
    cadence: 'par mois',
    summary: 'Jusqu’à quatre comptes de jeu sur un même paiement.',
    perks: ['−8 % sur chaque pack', '4 profils joueurs', 'Support prioritaire'],
  },
];

export const faqs = [
  {
    q: 'Combien de temps prend une recharge ?',
    a: 'La plupart des commandes arrivent en 30 secondes. En cas de forte affluence, la livraison prend jusqu’à 5 minutes ; un numéro de commande vous permet de suivre chaque étape depuis le site.',
  },
  {
    q: 'Quels moyens de paiement acceptez-vous ?',
    a: 'Orange Money, MVola et Airtel Money. Le paiement est validé par l’opérateur : Staoky ne stocke ni votre code secret ni vos identifiants de jeu.',
  },
  {
    q: 'Le pack est-il livré sur mon compte ou par code ?',
    a: 'Les diamants, UC, CP et gemmes sont crédités directement sur l’identifiant de jeu que vous indiquez. Les cartes cadeaux et certains abonnements arrivent sous forme de code à usage unique.',
  },
  {
    q: 'Que se passe-t-il si je me trompe d’identifiant ?',
    a: 'Écrivez-nous dans les 30 minutes depuis la page de commande : rien n’est encore crédité, nous corrigeons l’identifiant et relançons la livraison sans frais.',
  },
  {
    q: 'Pourquoi les prix changent-ils selon le pack ?',
    a: 'Chaque pack a son propre tarif en ariary, calculé à partir du prix officiel et des frais de l’opérateur. Le montant affiché ici est exactement celui qui sera débité.',
  },
  {
    q: 'La recharge fonctionne-t-elle sur tous les serveurs ?',
    a: 'Oui, pour les serveurs listés sur la fiche du jeu. Si votre serveur n’y figure pas encore, dites-le-nous : les serveurs sont ajoutés chaque semaine.',
  },
  {
    q: 'Puis-je annuler une commande ?',
    a: 'Tant que la commande est « En attente de paiement », vous pouvez l’annuler depuis votre compte. Une fois le pack envoyé, la vente est définitive.',
  },
  {
    q: 'Staoky est-il officiellement lié aux éditeurs ?',
    a: 'Non. Staoky est un revendeur indépendant. Les marques et les œuvres appartiennent à leurs éditeurs respectifs ; notre catalogue les documente sans les représenter.',
  },
];

export const orderSteps = [
  { label: 'Commande reçue', detail: 'Référence ST-4821 créée', state: 'done' },
  { label: 'Paiement confirmé', detail: 'Orange Money · 24 000 Ar', state: 'done' },
  { label: 'Envoi du pack', detail: '520 diamants Free Fire', state: 'active' },
  { label: 'Livré sur le compte', detail: 'ID 884 221 007', state: 'next' },
] as const;
