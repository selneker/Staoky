# Staoky — Front end v2 « StyleMoth »

Deuxième front end **indépendant** du premier (`web/`, Astro, resté inchangé).
Celui-ci est une application **Next.js 15 / React 19** qui suit strictement la
design system **StyleMoth** (`DESIGN (2).md` + `design-system-stylemoth.com.{css,js,json}`)
et la cartographie d'écrans de `SDUI.md`. Aucun élément du style v1 n'est repris.

## Démarrage

```bash
npm install
npm run setup:icons   # télécharge les icônes animées Snapicon dans components/icons/
npm run dev           # http://localhost:3000
```

Brancher l'API réelle :

```bash
NEXT_PUBLIC_STAOKY_API_BASE=https://api.staoky.fondeo.store npm run dev
```

Sans cette variable, l'application tourne en **mode démo** : le contrat API est
joué en mémoire (persisté en `sessionStorage`), avec les règles SDUI appliquées
(polling 5 s, statuts terminaux, garde abonnement, références `ST-XXXXXX`).

Adresses de démo :

- Client : n'importe quel email — le code à 6 chiffres s'affiche à l'écran ;
- Admin : `owner@staoky.mg` (code affiché à l'écran).

## Design system suivi — point par point

| Élément de `DESIGN (2).md` | Implémentation |
| --- | --- |
| 11 rôles de couleur (`background` → `on-primary`) | `app/globals.css`, variables `--background`, `--on-surface*`, `--overlay*`, `--outline*`, `--primary`, `--on-primary` |
| 4 niveaux de texte (charcoal / graphite / warm slate ×2) | classes `.body-*`, `.caption`, `.muted`, `.subtle` |
| Inter Variable seule famille (+ Geist Mono pour le code) | `next/font` — aucune autre famille |
| Échelle typo : 54/36/17/16/14/13 px, poids 400–550, tracking −0.025em | `.h-display`, `.h-lg`, `.body-lg` … `.label-md` |
| Rayons : 12 px dominant, 6/14/20/22/9999 | `--radius-xs/sm/md/lg/xl/full` |
| Espacements mesurés (5/16/18 px, gouttière 10, section 64, marge 40) | `--sp-*`, `--gutter`, `--section`, `--margin` |
| **Zéro ombre portée** — profondeur par anneaux hairline | bordures `--outline-variant` ; le seul « shadow » est l'anneau de focus `rgb(0,122,255) 0 0 0 2px` |
| Motion : 0.14/0.16 s (UI), 0.45/0.58 s (ambient), `cubic-bezier(.2,.7,.2,1)` / `(.22,1,.36,1)`, `prefers-reduced-motion` | `--dur-*`, `--ease-*`, bloc `@media (prefers-reduced-motion)` |
| Focus bleu `#007AFF` visible sur tout élément interactif | `:focus-visible` global + `box-shadow: var(--ring)` |
| `#007AFF` jamais en grand fond ni texte courant | réservé accent/logo/alertes/statuts accent |
| Transitions ≤ 0.58 s | toutes les durées CSS respectent la borne |
| Contraste ≥ 4.5:1 | tokens mesurés : texte `#17181A` 15.5:1, `#242424` 15.5:1, `#6F6E68` 5.11:1, `#73726D` 4.82:1 |

Ajout prévu par `SDUI.md` §8.1 (tokens de statut mesurés, jamais choisis dans un composant) :

- `--success-text: #367a61` — 5.11:1 sur blanc (dérivé de la famille accent `#39846a`, trop claire à 4.48:1) ;
- `--danger-text: #452324` — 13.83:1 sur blanc (accent 3 de la palette extraite).

Les deux proviennent de la palette StyleMoth (`design-system-stylemoth.com.css`),
mesurés avec l'algorithme WCAG — voir `scripts` du projet d'origine.

## Icônes animées — Snapicon

Les icônes micro-animées proviennent de https://snapicon.dev/icons (composants
React animés avec `motion/react`, installables via shadcn CLI). Le script
`npm run setup:icons` (`scripts/fetch-snapicons.mjs`) télécharge les icônes
depuis `https://snapicon.dev/r/<nom>-icon.json` et génère `components/icons/`
(composants + `types.ts` + barrel `<AIcon name="copy" size={18} />`). Trigger
`hover` partout, `loop` pour les états d'attente (livraison en cours, skeletons).

## Cartographie livrée (SDUI.md)

**Boutique** : `/` (home, 3 pas du métier, cartes abonnement) · `/plans`
(comparaison Classic/Premium + essai) · `/games` (catalogue 4/2/1 colonnes,
filtre client, ruptures visibles) · `/games/[code]` (panneau d'achat 3 étapes en
feuille latérale — pack → joueur → email+code, garde `MEMBERSHIP_REQUIRED` /
`GAME_NOT_ALLOWED`, `idempotencyKey`) · `/orders/[id]` (instructions Orange
Money, référence copiable, compte à rebours, annulation avec confirmation,
timeline hairline, polling 5 s, tous les états terminaux) · `/sign-in` (code ou
lien magique, copy neutre 202) · `/auth/magic` (jeton retiré de l'URL,
`history.replaceState`) · `/account` (profil, résumé abonnement, player-checks
par ids) · `/account/membership` (NONE / PENDING_PAYMENT / TRIALING / ACTIVE /
PAST_DUE, éditeur de sélection 1–5 jeux, verrouillage une fois par période, 409
affichés en phrase) · `/account/orders` (pagination `meta.totalPages`) ·
`/legal` (CGV, vie privée, remboursements) · 404.

**Back-office** : `/admin/sign-in` (une seule adresse) · `/admin` (KPIs 1:1 avec
`overview`, 4 alertes liées aux listes pré-filtrées, bascule 7/30/90 j) ·
`/admin/orders` + détail (snapshot de prix, transaction fournisseur, actions
conditionnées au statut, confirmations avec motif obligatoire) ·
`/admin/payments` (confirm/reject avec montant + payeur répétés) ·
`/admin/payment-events` (rapprochement SMS irréversible, filtre proéminent,
limite 200) · `/admin/customers` + détail (suspendre/réactiver) ·
`/admin/subscriptions` (lecture seule) · `/admin/catalog` (sync fournisseur
désactivant le bouton) · `/admin/supplier` (portefeuille + transactions) ·
`/admin/settings` (FX, marge, numéro Orange Money, env lecture seule) ·
`/admin/audit` (filtre par action uniquement).

Règles transverses héritées de SDUI §1 : `credentials: "include"` partout,
écritures même origine (CSRF), lecture d'`error.code` (jamais du statut HTTP),
`requestId` en mono sur les erreurs (« référence à citer au support »),
`Retry-After` honoré sur `RATE_LIMITED`, monnaie Ariary entière jamais
recalculée, zone tactile ≥ 44 px.
