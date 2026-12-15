export type Pack = {
  id: string;
  label: string;
  amount: number;
  bonus?: string;
};

export type Game = {
  code: string;
  name: string;
  publisher: string;
  category: string;
  icon: string;
  art: string;
  tint: string;
  players: string;
  packs: Pack[];
};

export const games: Game[] = [
  {
    code: 'free-fire',
    name: 'Free Fire',
    publisher: 'Garena',
    category: 'Battle royale',
    icon: '/games/free-fire.webp',
    art: '/games/art/free-fire.webp',
    tint: '#f1e5cf',
    players: '48 packs',
    packs: [
      { id: 'ff-100', label: '100 diamants', amount: 100 },
      { id: 'ff-310', label: '310 diamants', amount: 310, bonus: '+10 offerts' },
      { id: 'ff-520', label: '520 diamants', amount: 520, bonus: '+20 offerts' },
      { id: 'ff-1080', label: '1 080 diamants', amount: 1080, bonus: '+60 offerts' },
    ],
  },
  {
    code: 'pubg-mobile',
    name: 'PUBG Mobile',
    publisher: 'Level Infinite',
    category: 'Battle royale',
    icon: '/games/pubg-mobile.webp',
    art: '/games/art/pubg-mobile.webp',
    tint: '#e7e9ee',
    players: '36 packs',
    packs: [
      { id: 'pm-60', label: '60 UC', amount: 60 },
      { id: 'pm-325', label: '325 UC', amount: 325, bonus: '+25 offerts' },
      { id: 'pm-660', label: '660 UC', amount: 660 },
      { id: 'pm-1800', label: '1 800 UC', amount: 1800, bonus: '+100 offerts' },
    ],
  },
  {
    code: 'call-of-duty',
    name: 'Call of Duty: Mobile',
    publisher: 'Activision',
    category: 'Tir tactique',
    icon: '/games/call-of-duty.webp',
    art: '/games/art/call-of-duty.webp',
    tint: '#e4e7e4',
    players: '28 packs',
    packs: [
      { id: 'cd-80', label: '80 CP', amount: 80 },
      { id: 'cd-420', label: '420 CP', amount: 420, bonus: '+20 offerts' },
      { id: 'cd-880', label: '880 CP', amount: 880, bonus: '+80 offerts' },
    ],
  },
  {
    code: 'mobile-legends',
    name: 'Mobile Legends',
    publisher: 'Moonton',
    category: 'MOBA',
    icon: '/games/mobile-legends.webp',
    art: '/games/art/mobile-legends.webp',
    tint: '#e3e8f3',
    players: '32 packs',
    packs: [
      { id: 'ml-86', label: '86 diamants', amount: 86 },
      { id: 'ml-172', label: '172 diamants', amount: 172, bonus: '+8 offerts' },
      { id: 'ml-429', label: '429 diamants', amount: 429, bonus: '+29 offerts' },
    ],
  },
  {
    code: 'efootball',
    name: 'eFootball',
    publisher: 'Konami',
    category: 'Sport',
    icon: '/games/efootball.webp',
    art: '/games/art/efootball.webp',
    tint: '#e6efe6',
    players: '18 packs',
    packs: [
      { id: 'ef-100', label: '100 pièces', amount: 100 },
      { id: 'ef-300', label: '300 pièces', amount: 300 },
      { id: 'ef-700', label: '700 pièces', amount: 700, bonus: '+70 offerts' },
    ],
  },
  {
    code: 'clash-of-clans',
    name: 'Clash of Clans',
    publisher: 'Supercell',
    category: 'Stratégie',
    icon: '/games/clash-of-clans.webp',
    art: '/games/art/clash-of-clans.webp',
    tint: '#f2e7dc',
    players: '22 packs',
    packs: [
      { id: 'cc-500', label: '500 gemmes', amount: 500 },
      { id: 'cc-1200', label: '1 200 gemmes', amount: 1200, bonus: '+50 offertes' },
    ],
  },
  {
    code: 'genshin-impact',
    name: 'Genshin Impact',
    publisher: 'HoYoverse',
    category: 'Aventure',
    icon: '/games/genshin-impact.webp',
    art: '/games/art/genshin-impact.webp',
    tint: '#ece6f4',
    players: '26 packs',
    packs: [
      { id: 'gi-300', label: '300 cristaux', amount: 300 },
      { id: 'gi-980', label: '980 cristaux', amount: 980, bonus: '+110 offerts' },
      { id: 'gi-1980', label: '1 980 cristaux', amount: 1980, bonus: '+260 offerts' },
    ],
  },
  {
    code: 'roblox',
    name: 'Roblox',
    publisher: 'Roblox',
    category: 'Bac à sable',
    icon: '/games/roblox.webp',
    art: '/games/art/roblox.webp',
    tint: '#e5eaea',
    players: '20 packs',
    packs: [
      { id: 'rb-400', label: '400 Robux', amount: 400 },
      { id: 'rb-800', label: '800 Robux', amount: 800, bonus: '+80 offerts' },
      { id: 'rb-1700', label: '1 700 Robux', amount: 1700, bonus: '+200 offerts' },
    ],
  },
];

export function getGame(code: string): Game | undefined {
  return games.find((game) => game.code === code);
}

export const categories = [
  'Battle royale',
  'Tir tactique',
  'MOBA',
  'Sport',
  'Stratégie',
  'Aventure',
  'Bac à sable',
];

const priceFor: Record<string, { price: number; oldPrice?: number }> = {
  'ff-100': { price: 5500 },
  'ff-310': { price: 15000, oldPrice: 17000 },
  'ff-520': { price: 24000 },
  'ff-1080': { price: 46000, oldPrice: 50000 },
  'pm-60': { price: 6000 },
  'pm-325': { price: 28000 },
  'pm-660': { price: 55000, oldPrice: 60000 },
  'pm-1800': { price: 145000 },
  'cd-80': { price: 6500 },
  'cd-420': { price: 30000 },
  'cd-880': { price: 60000, oldPrice: 65000 },
  'ml-86': { price: 6500 },
  'ml-172': { price: 12500 },
  'ml-429': { price: 30000, oldPrice: 33000 },
  'ef-100': { price: 6000 },
  'ef-300': { price: 17000 },
  'ef-700': { price: 38000, oldPrice: 41000 },
  'cc-500': { price: 12000 },
  'cc-1200': { price: 26000 },
  'gi-300': { price: 12000 },
  'gi-980': { price: 35000, oldPrice: 38000 },
  'gi-1980': { price: 68000 },
  'rb-400': { price: 14000 },
  'rb-800': { price: 27000 },
  'rb-1700': { price: 55000, oldPrice: 59000 },
};

export function priceOf(packId: string): { price: number; oldPrice?: number } {
  return priceFor[packId] ?? { price: 0 };
}

export const fromPrice = 5500;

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
