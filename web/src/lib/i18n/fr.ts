/** Every string a person can read. French, addressed as "tu". */

/** Replaces `{key}` placeholders: the API supplies names, counts and prices, never the copy. */
export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}

export const fr = {
  brand: 'Staoky',
  skip: 'Aller au contenu',
  nav: {
    home: 'Accueil',
    games: 'Jeux',
    plans: 'Abonnements',
    how: 'Comment ça marche',
    search: 'Rechercher un jeu',
    openMenu: 'Ouvrir le menu',
    closeMenu: 'Fermer le menu',
    signIn: 'Se connecter',
    account: 'Mon compte',
    orders: 'Mes commandes',
    membership: 'Mon abonnement',
    legal: 'Informations légales',
    faq: 'Questions fréquentes',
  },
  footer: {
    games: 'Jeux',
    allGames: 'Tout le catalogue',
    staoky: 'Staoky',
    help: 'Aide',
    account: 'Mon compte',
    payment: 'Payer par Orange Money',
    refunds: 'Remboursements',
    privacy: 'Confidentialité',
    terms: 'Conditions d’utilisation',
    rights: '© 2026 Staoky',
    tagline: 'Recharges de jeux, livrées à Madagascar',
  },
  home: {
    title: 'Staoky — Recharge ton jeu en quelques secondes',
    description:
      'Achète tes crédits de jeu avec Orange Money et reçois-les automatiquement. Abonnement Classic ou Premium, livraison en quelques secondes.',
    heroLead: 'Recharge ton jeu,',
    heroRest: ' reçois tes crédits en quelques secondes.',
    heroSub: 'Paye avec Orange Money. La recharge arrive toute seule.',
    google: 'Continuer avec Google',
    googlePending: 'La connexion Google arrive bientôt. En attendant, continue avec ton e-mail.',
    or: 'ou',
    email: 'Continuer avec l’e-mail',
    legal: 'En continuant, tu acceptes nos',
    legalLink: 'conditions d’utilisation',
    legalAnd: 'et notre',
    privacyLink: 'politique de confidentialité',
    browse: 'Découvrir les jeux',
    howTitle: 'Comment ça marche',
    steps: [
      ['Choisis ton jeu et ton pack', 'Parcours le catalogue et sélectionne la recharge qui te convient.'],
      ['Entre ton identifiant de joueur', 'On vérifie ton compte auprès du jeu avant que tu paies.'],
      ['Paie avec Orange Money', 'Envoie le montant exact avec la référence. La recharge arrive automatiquement.'],
    ],
    plansTitle: 'Choisis ton abonnement',
    plansLead: 'Un abonnement,',
    plansRest: ' puis tes recharges au prix affiché.',
    classic: '{limit} jeux de ton choix',
    allGames: 'Tous les jeux',
    trial: 'Essai gratuit de {days} jours',
    choose: 'Choisir {name}',
    gamesTitle: 'Nos jeux',
    gamesLead: 'Des recharges',
    gamesRest: ' pour tes jeux préférés.',
    allGamesLink: 'Tout le catalogue →',
    faqTitle: 'Questions fréquentes',
    faq: [
      [
        'Comment ça marche ?',
        'Tu choisis un jeu et un pack, tu entres ton identifiant de joueur, puis tu paies avec Orange Money en recopiant la référence donnée. Dès que ton paiement est reçu, la recharge est envoyée à ton compte.',
      ],
      [
        'Ai-je besoin d’un compte ?',
        'Non pour parcourir le catalogue. Un compte est créé tout seul la première fois que tu confirmes une commande avec ton e-mail : aucun mot de passe.',
      ],
      [
        'Que se passe-t-il si mon paiement n’arrive pas ?',
        'Ta commande reste en attente jusqu’à son expiration. Si l’argent arrive après, un opérateur décide de la livrer ou de te rembourser, et tu peux suivre l’état depuis ta commande.',
      ],
    ],
    unavailable: 'Le catalogue est indisponible pour le moment. Réessaie dans un instant.',
  },
  games: {
    title: 'Jeux — Staoky',
    description: 'Tous les jeux disponibles sur Staoky : recharges de crédits livrées automatiquement après paiement par Orange Money.',
    lead: 'Tous tes jeux,',
    rest: ' rechargés en quelques secondes.',
    search: 'Rechercher un jeu',
    searchPlaceholder: 'Nom du jeu',
    count: '{count} jeux',
    from: 'à partir de',
    packs: '{count} packs',
    pack: '1 pack',
    region: 'Région',
    empty: 'Aucun jeu ne correspond à « {query} ».',
    emptyAction: 'Effacer la recherche',
    none: 'Le catalogue est vide pour le moment.',
  },
  game: {
    title: '{name} — Staoky',
    packs: 'Packs disponibles',
    price: 'Prix',
    stock: 'Disponible',
    outOfStock: 'Épuisé',
    requirements: 'Informations demandées',
    playerField: 'Identifiant de joueur',
    notFound: 'Ce jeu n’est pas disponible.',
    back: 'Tous les jeux',
  },
  common: {
    loading: 'Chargement…',
    retry: 'Réessayer',
    errorTitle: 'Quelque chose n’a pas fonctionné',
    errorCode: 'Code',
    requestId: 'Référence à citer au support',
    empty: 'Rien à afficher pour le moment.',
  },
  legal: {
    title: 'Informations légales — Staoky',
    lead: 'Les textes légaux',
    rest: ' sont publiés ici avant l’ouverture du site.',
    intro: 'Les textes ci-dessous sont en cours de rédaction par l’exploitant du site.',
  },
  menu: {
    title: 'Recharge ton jeu,',
    rest: ' reçois tes crédits en quelques secondes.',
    featured: 'Payer par Orange Money, livré automatiquement à Madagascar.',
  },
  signIn: {
    title: 'Connexion — Staoky',
    lead: 'La connexion',
    rest: ' ouvre à la prochaine étape du chantier.',
    body: 'Cette page n’est pas encore disponible.',
  },
  notFound: {
    lead: 'Cette page',
    rest: ' n’existe pas ou a été déplacée.',
    action: 'Voir les jeux',
  },
} as const;

/** French keeps 1 singular: the count picks the template, and `fill` writes it in. */
export function packLabel(count: number): string {
  return count === 1 ? fr.games.pack : fill(fr.games.packs, { count });
}
