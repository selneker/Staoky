# Benchmark G2Bulk vs Shop2Topup (S2U) — Staoky

Date : 2026-12-17 (UTC, relevés entre ~04:56 et ~08:05)
Périmètre : top-ups de jeux mobiles, disponibilité catalogue/dénomination, API, exploitation, et comparaison commerciale.
Statut : **investigation read-only uniquement**. Aucun code de production, aucune base, aucun paiement, aucun webhook réel, aucun déploiement n'a été modifié. Aucun achat réel n'a été effectué. Aucun secret n'a été lu ni affiché.

---

## 1. Verdict et recommandation

### Recommandation : **B — garder S2U comme fournisseur principal, ne pas migrer vers G2Bulk ; n'ajouter G2Bulk qu'en secondaire/fallback ciblé après validation des clés et des coûts réels**

| Option | Définition | Verdict |
|---|---|---|
| **A** | Remplacer S2U par G2Bulk | **Rejeté** |
| **B** | Garder S2U primaire + G2Bulk secondaire/fallback ciblé, sous conditions | **Recommandé** |
| **C** | Conserver S2U seul, sans changement | Acceptable à court terme, mais laisse des trous de couverture et aucune stratégie de repli |
| **D** | Ne pas intégrer G2Bulk / différer | Non nécessaire : les données sont suffisantes pour encadrer une décision, même si les clés manquent pour le chiffrage final |

### Pourquoi pas A (migration complète)

1. **G2Bulk n'expose aucune disponibilité/stock pour les top-ups.** Le catalogue (`GET /v1/games/{code}/catalogue`) ne retourne que `id`, `name`, `amount` ; le jeu ne retourne que `code`, `id`, `name`, `image_url`. Contrairement aux gift cards G2Bulk (`stock`, `in_stock`), aucun équivalent n'existe côté top-up. Le seul signal « jeu présent mais vide » est `catalogues: null` avec `success: true` (4 jeux observés).
2. **Les erreurs de disponibilité n'arrivent qu'à la commande** (HTTP 400 générique, ex. solde insuffisant ou commande impossible), sans codes métier granulaires documentés pour `OUT_OF_STOCK`, `PRODUCT_UNAVAILABLE` ou `PRICING_UPDATING`. S2U publie au contraire 43 codes stables, dont `OUT_OF_STOCK`, `INSUFFICIENT_STOCK`, `PRODUCT_UNAVAILABLE`, `PRICING_UPDATING`, `OFFER_NOT_FOUND`, `PRICE_INCREASED`, `REGION_MISMATCH`.
3. **Incohérences de contrat API G2Bulk constatées en direct** : `fields` répond 404 pour `freefire_cis` et `wild_rift_my` alors que leur catalogue répond 200 avec des packs ; `servers` répond 403 `{"detail":...}` pour `mlbb` alors que `fields` exige `serverid` ; `eta` accepte une dénomination inexistante (`999999`) avec `success: true` ; `checkPlayerId` renvoie HTTP 400 avec un schéma `{name, valid}` non documenté dans les réponses 400.
4. **Couverture incomplète** : 5 jeux mobiles de la liste Staoky absents de G2Bulk (Asphalt 9, eFootball, Tiles Survive, Deadly Dudes, Roblox), dont Roblox avec 18 offres publiques S2U. G2Bulk a aussi moins de packs que S2U sur plusieurs éditions Free Fire (MENA : 5 contre 21 ; EU : pas les mêmes dénominations).
5. **Le gain de prix n'est pas démontré au niveau coût fournisseur.** La comparaison ci-dessous oppose le prix *gros public* G2Bulk au prix *boutique publique* S2U. Elle est favorable à G2Bulk (237/244 paires, 97,1 %, médiane −7,6 %), mais le **coût API revendeur S2U n'est pas observable sans `S2U_API_KEY`**. Un écart de 7,6 % sur le prix public S2U suffit à inverser la conclusion si le tarif revendeur S2U est inférieur au prix boutique. Il faut mesurer les deux coûts au même instant avant toute décision.

### Pourquoi B (et pas C)

- S2U reste le seul fournisseur qui donne un **contrat de disponibilité exploitable** pour construire un modèle fiable (`in_stock`, prix par item, erreurs stock/prix, validation joueur avec région, webhooks signés).
- G2Bulk couvre des jeux absents ou vides côté S2U (ex. Garena Undawn 22 packs, Oxide 60, Wild Rift 5 éditions, Rainbow Six 16, Sword of Justice 20, Age of Magic 25, Legend of the Phoenix 400 packs) et peut servir de **repli ciblé** ou de source de comparaison tarifaire.
- Conditionnel : obtenir `G2BULK_API_KEY` et `S2U_API_KEY`, comparer les coûts réels au même instant, vérifier la disponibilité réelle des dénominations G2Bulk (aucune garantie pré-commande), puis seulement éventuellement un pilote G2Bulk sur les jeux manquants S2U, avec plafond de dépense et kill-switch.

---

## 2. Méthode et limites

### Ce qui a été fait

- Inspection du dépôt Staoky : intégration S2U (`src/integrations/s2u/`), catalogue et marge (`src/services/catalog.service.ts`), livraison (`delivery.service.ts`), webhooks (`shop2topup-webhook.service.ts`), validation joueur (`player-verification.service.ts`), allowlist (`src/catalog/allowed.ts`), schéma DB, documentation d'exploitation.
- Téléchargement et lecture de la documentation publique G2Bulk : OpenAPI, pages docs, events webhook, `prices.json`, `llms-full.txt`.
- Lecture des docs publiques S2U : catalogue, validation joueur, commandes, compte/auth, erreurs, webhooks, page revendeur.
- Tests read-only en direct :
  - API publique G2Bulk (`https://api.g2bulk.com`) : jeux, catalogues, champs, serveurs, ETA, validation joueur avec IDs invalides, endpoints authentifiés sans clé.
  - API publique S2U en anomalie sans clé (`401 MISSING_API_KEY`), plus relevé du **storefront public** `shop2topup.com` (JSON-LD `Offer` avec `availability: InStock/OutOfStock`, prix publics).
- Récupération des 76 pages publiques S2U correspondant à la liste `MOBILE_GAMES` de Staoky et complément sur les variantes Free Fire / PUBG / MLBB / Wild Rift.

### Limites bloquantes

- **`S2U_API_KEY` absent** de l'environnement et de `.dev.vars` (vérification des noms de clés uniquement, aucune valeur lue). Impossible de tester en direct `GET /account`, `/catalog/*`, `/player/validate`, `/orders/*`, ni de connaître le coût revendeur S2U par produit.
- **`G2BULK_API_KEY` absent** de l'environnement et de `.dev.vars`. Impossible de tester `GET /v1/getMe`, `POST /v1/games/order/status`, création de commande, secret/webhooks, solde et limites par clé.
- **Aucun achat réel** n'a été tenté (interdit sans accord explicite).
- La base locale/de dev ne contient que le jeu de données de démo (2 jeux, 3 produits, dernier sync 2026-12-13) : elle ne représente pas le catalogue de production.
- Les relevés de prix S2U sont des **prix boutique publics** (avec remises affichées), pas des prix API revendeur.
- Les tests 429/5xx n'ont pas été forcés (pas de charge agressive inutile) ; seul le comportement documenté et les en-têtes observés sont rapportés.
- Les temps de réponse sont indicatifs (mesures client depuis la machine locale).

### Paramètres économiques actuels (source : `src/env.ts`, `src/services/catalog.service.ts`)

- `TOPUP_MARGIN_MGA=500`, `FX_USD_MGA=4500` par défaut ; `priceWithMargin(costUsd, fx, margin)` = `costUsd × 4500 + 500` Ar.
- La marge est **fixe en Ariary par top-up** (500 Ar), pas un pourcentage.
- Sync catalogue S2U complète par lots, curseur `app_settings.catalog_sync`, fraîcheur max `SYNC_MAX_AGE_MS = 12 h`.

---

## 3. Disponibilité : constats détaillés

### 3.1 G2Bulk

- **Top-ups : aucun champ de disponibilité.** Réponse catalogue live :
  - `{"catalogues":[{"id":3503,"name":"Weekly Elite Pack","amount":0.775}],"game":{"code":"mlbb","image_url":"...","name":"Mobile Legends"},"success":true}`
  - `GET /v1/games` : 237 jeux, champs `code`, `id`, `name`, `image_url` uniquement.
  - Aucun `available`, `availability`, `in_stock`, `stock`, `enabled`, `status`, `maintenance`, `temporarily_unavailable` dans le schéma des top-ups.
- **Gift cards uniquement** : le schéma `Product` possède `stock` (unités ; `-1` = illimité) et `prices.json` expose `in_stock` dans `gift_cards[].products[]`. Ce n'est pas applicable aux top-ups de jeux, cœur de Staoky.
- **Jeu listé mais sans dénomination** : 4 jeux (`league_of_legends_instant`, `onepunchworld`, `rf_online`, `valorant`) répondent 200 avec `catalogues: null`, `success: true`. Un jeu inconnu répond 404 `{"message":"Game not found","success":false}`.
- **Champs manquants malgré catalogue** : `POST /v1/games/fields` renvoie 404 `{"message":"game fields not available","success":false}` pour `freefire_cis` (9 packs au catalogue) et `wild_rift_my` (8 packs). Un client ne peut pas savoir quels champs envoyer via l'API pour ces deux jeux.
- **`servers` contradictoire** : `POST /v1/games/servers` avec `mlbb`, `pubgm`, `mlbb_id` renvoie 403 `{"detail":{"code":"403","message":"Game does not requires any servers"}}` alors que `fields` pour `mlbb` exige `["userid","serverid"]`. La doc dit que 403 est normal et qu'il faut se fier à `fields`, mais la liste des serveurs n'est alors pas fournie.
- **`eta` peu fiable** : `{"game_code":"mlbb","denom_id":"86"}` → 200 `estimated_time: {display:"Instant", label:"instant", median_seconds:2}` ; `denom_id:"999999"` → 200 `Less than 2 minutes` (aucune validation de dénomination). L'exemple de doc avec `catalogue_name` renvoie 400 `game_code and denom_id are required`.
- **Validation joueur** : `POST /v1/games/checkPlayerId` avec ID invalide → HTTP 400 `{"name":"","valid":"invalid"}` (pas d'enveloppe `{success,message}`, pas de 400 documenté). Docs : 120 appels/min/IP, retour `name`, `openid` éventuel, `valid` (`valid`/`invalid`).
- **Maintenance / santé** : aucun endpoint dédié trouvé dans l'OpenAPI ou la doc (`/health`, `/status`, maintenance). `GET /v1/getMe` sans clé → 401 `{"message":"X-API-Key header is required","success":false}`. `POST /v1/games/order/status` sans clé → 401 identique.
- **Fraîcheur / changement** : pas de `cache-control`, `etag`, `last-modified`, ni timestamp par catalogue dans les réponses observées. `prices.json` a un `checked_at` global (`2026-12-17T04:56:09.218Z`) mais ce n'est pas une métadonnée par jeu. Aucun webhook de changement de catalogue trouvé (seulement `topup.completed`/`topup.failed` et `ping`). Docs : prix indexés sur taux de change, « lire le prix courant juste avant de facturer » ; **aucune fréquence de refresh documentée**.
- **Signaux d'indisponibilité** : à la commande seulement, HTTP 400 `{"message":"...","success":false}` générique ; statut `PENDING/PROCESSING/COMPLETED/FAILED`, `is_refunded`; HTTP 410 documenté comme terminal échec+remboursement. Remboursement automatique dans le **wallet G2Bulk**, pas sur le moyen de paiement initial.
- **En-têtes observés** : `x-ratelimit-limit: 1000`, `x-ratelimit-remaining`, `x-ratelimit-reset` (~3–5 s), `x-request-id`. Docs : 1000/10 s par IP et par clé API ; validation joueur 120/min/IP ; 429 avec `Retry-After`.

### 3.2 Shop2Topup (S2U)

- **Champ `in_stock` explicite** sur `/catalog/subcategories` (exemple doc : `in_stock: true`, `product_type: topup|voucher`, `price`) et sur `/catalog/subcategory/:itemId/price` (`in_stock`, `unit_price`, `original_price`, `discount_applied`, `currency`, `timestamp`). Note `prices_locked: true` si compte jamais rechargé (`RELOAD_REQUIRED` 403).
- **Définition d'un produit indisponible** : `OUT_OF_STOCK` (400 retryable), `INSUFFICIENT_STOCK` (400 avec `max_quantity`), `PRODUCT_UNAVAILABLE` (409 retryable), `PRICING_UPDATING` (409 retry 30 s), `OFFER_NOT_FOUND` (400), `PRICE_INCREASED` (400 avec `expected_unit_price`/`current_unit_price`), `REGION_MISMATCH` (400 avec `player_region`/`player_name`), `PLAYER_NOT_FOUND` vs `PLAYER_CHECK_UNAVAILABLE` (503, ne pas dire à tort que l'ID est invalide), `PLAYER_BUSY` (429), `INSUFFICIENT_BALANCE` (400).
- **Catalogue / régions** : arbre big-categories → categories → subcategories ; `region_note` par catégorie ; requirements structurés par catégorie (`GET /catalog/category/:categoryId/requirements`) avec types, longueur, options ; `/catalog/subcategory/:id/price` donne le prix unitaire courant à utiliser comme `expected_unit_price`.
- **Storefront public comme preuve de signal** : les pages `shop2topup.com/en/shop/<jeu>` exposent des données JSON-LD `Offer` avec `availability: https://schema.org/InStock` ou `OutOfStock` et un prix par offre. Sur les 76 jeux de `MOBILE_GAMES` :
  - 67 pages avec offres JSON-LD, total page par défaut : **991 InStock / 131 OutOfStock** (dont 4 entièrement en rupture : eFootball, Honkai Star Rail, Zenless Zone Zero, Solo Leveling ARISE) ;
  - 5 pages sans JSON-LD mais avec offres affichées `Out of stock` à `$0.00` : Oxide 9/9, Wild Rift racine 7/7 (mais 5 variantes régionales avec 29 offres InStock), Sword of Justice 11/11, Age of Magic 18/18, Legend of the Phoenix 92/92 ;
  - 4 pages sans aucune offre publique (Garena Undawn, Rainbow Six Mobile, Echocalypse, Deadly Dudes) ;
  - au total : 17 jeux avec au moins une rupture `OutOfStock` visible sur la page par défaut (dont 8 entièrement en rupture), 19 en incluant les variantes Free Fire/PUBG, et 21 pages si on ajoute les 4 jeux sans aucune offre.
  - Exemples de jeux partiellement/totalement en rupture au moment du relevé : eFootball 10/10 out, Honkai Star Rail 7/7, Zenless Zone Zero 7/7, Solo Leveling ARISE 72/72, Arknights Endfield 11 out/5 in, Age of Empires Mobile 7 out/5 in, Roblox 9 out/9 in, Blood Strike 1 out, Arena Breakout 2 out, Honor of Kings 2 out, Harry Potter 2 out, Devil May Cry 1 out. **Ce sont des relevés de boutique publique, pas des appels API authentifiés** ; ils confirment néanmoins que S2U modélise et expose l'indisponibilité au niveau produit.
- **Validation joueur** : `POST /player/validate` retourne `player_id`, `player_name`, `region`; quota journalier par compte, pas d'en-têtes X-RateLimit ; utilise les requirements dynamiques.
- **Webhooks** : `order.completed`, `order.refunded`, `webhook.test` ; signature `X-Shop2Topup-Signature: sha256=<hex>` HMAC-SHA256 du corps brut ; payload `{event, timestamp, data}` ; répondre 2xx sous 10 s ; `data` miroir de l'ordre ; `sub_transaction_summary` pour les commandes fractionnées (`partial`).
- **Idempotence** : UUID `order_id` généré client, obligatoire ; doublon → 409 `DUPLICATE_ORDER` (lire l'ordre existant) ; réessayer avec le même UUID ne crée jamais de seconde commande ; en cas de refus avant création, le même UUID peut être réutilisé.
- **Statuts** : `pending`, `completed`, `refunded`, `partial` ; `sub_transactions` unitaires ; polling `GET /orders/:id` limité à 3 req/60 s par compte+ordre, batch 50 max (2/60 s), liste 2/60 s ; création commandes 5000/60 s ; catalogue 5000/60 s ; compte 60/60 s. En-têtes X-RateLimit sur ces routes, 429 avec `retry_after`.
- **Wallet** : solde USD à 6 décimales, `GET /account` ; recharge USDT (BEP20, TRC20, Solana, ERC20, Aptos, TON) et autres méthodes dans le panneau ; pas de KYC/sandbox, clé API disponible après 2FA ; allowlist IP possible.

---

## 4. Matrice comparative

| Critère | G2Bulk | Shop2Topup (S2U) |
|---|---|---|
| Base API | `https://api.g2bulk.com` | `https://shop2topup.com/api/endpoints/v1` |
| Auth | `X-API-Key` | `Authorization: Bearer <keyId>.<secret>` |
| Jeux listés (global) | 237 (API) / 233 (prices.json) | 500+ jeux/brands, 11 500+ produits (page revendeur) |
| Couverture jeux mobiles Staoky (76) | 71/76 avec packs (5 absents) | 72/76 avec offres publiques (4 sans offres) ; 17 jeux avec au moins une rupture visible sur la page par défaut (19 avec les variantes Free Fire/PUBG) |
| Modèle catalogue | `GET /v1/games`, `GET /v1/games/{code}/catalogue` | arbre big-categories/categories/subcategories + requirements |
| Disponibilité explicite top-up | **Non** (seulement gift cards) | **Oui** (`in_stock`, prix, erreurs dédiées) |
| Détection jeu vide | `catalogues: null` + `success:true` | liste produits vide / produits `in_stock:false` / `PRODUCT_UNAVAILABLE` |
| Dénomination indisponible avant commande | Impossible à savoir via API | `in_stock:false`, `/price` `in_stock`, `PRICE_INCREASED` au plus tard à la commande |
| Mise à jour prix | `amount` live dans catalogue, `prices.json` global daté | `/catalog/subcategory/:id/price` avant commande, `expected_unit_price` protège la commande |
| Timestamp / changement catalogue | `prices.json.checked_at` global ; pas de webhook catalogue | pas de webhook catalogue ; `timestamp` dans réponse prix ; `PRICING_UPDATING` |
| Validation joueur | publique, 120/min/IP, retourne `name`/`valid` (+`openid`) | authentifiée, quota journalier, retourne `player_id`/`name`/`region` |
| Région | notes texte `fields` (non structurées) | `region_note` catégorie + requirements structurés + `REGION_MISMATCH` |
| Serveurs | `servers` (403 = pas de serveurs), `fields` liste `serverid` | requirements dynamiques par catégorie |
| ETA | `POST /v1/games/eta` (peu fiable sur dénomination inconnue) | Non documenté |
| Commande | `POST /v1/games/{code}/order` (`catalogue_name`, `player_id`, `server_id`, `charname`, `callback_url`, `remark`) | `POST /orders/create` (`order_id` UUID, `sub_category_id`, `quantity`, `requirements`, `expected_unit_price`) |
| Idempotence | `X-Idempotency-Key` UUID optionnel, 30 min, par compte | `order_id` UUID obligatoire, anti-doublon permanent (`DUPLICATE_ORDER`) |
| Suivi commande | `POST /v1/games/order/status`, `GET /v1/games/orders/{id}`, liste/export | `GET /orders/:id`, `POST /orders/batch`, `GET /orders` |
| Statuts | `PENDING/PROCESSING/COMPLETED/FAILED`; `is_refunded`; 410 terminal | `pending/completed/refunded/partial` + `sub_transactions` |
| Webhooks | `topup.completed`, `topup.failed`, `ping` ; Standard Webhooks HMAC base64 ; retries ~3 jours (1m, 5m, 30m, 2h, 6h, 12h, puis quotidien) ; deliveries/resend/test | `order.completed`, `order.refunded`, `webhook.test` ; HMAC-SHA256 hex ; retries (calendrier non détaillé) ; test depuis panneau |
| Erreurs | Peu de codes métier ; 400 générique ; enveloppes hétérogènes | 43 codes stables avec `action`, `retryable`, `retry_after`, `details` |
| Remboursement | Automatique dans wallet G2Bulk | Automatique dans wallet S2U (`refunded`/`partial`) |
| Wallet / funding | USDT uniquement (réseaux majeurs), wallet USD prépayé | USDT (6 réseaux listés) + autres méthodes panneau, wallet USD prépayé |
| Limites de débit | 1000/10 s IP + 1000/10 s clé ; player 120/min/IP ; en-têtes + 429 `Retry-After` | catalogue/commande 5000/60 s ; statut 3/60 s par ordre ; batch 2/60 s ; liste 2/60 s ; compte 60/60 s ; player quota journalier ; en-têtes + 429 `retry_after` |
| Santé / maintenance | Pas d'endpoint dédié ; `getMe` pour auth/solde | Pas d'endpoint dédié ; `account` pour auth/solde ; `ACCOUNT_FROZEN`/`RELOAD_REQUIRED` bloquent l'accès |
| Qualité docs | Bonne base OpenAPI + exemples + webhooks, mais incohérences de réponses et trous (400 checkPlayerId, fields 404, servers) | Très complète et contractuelle (erreurs, rate limits, webhooks, SDK, guide intégration) ; certaines erreurs anciennes marquées obsolètes |
| Remboursement/SAV | Automatique wallet ; support email/Telegram | Automatique wallet ; support humain 24/7 Telegram/email |
| Risque principal | Aucune visibilité stock avant achat, erreurs opaques, jeux manquants | Coût API réel non mesuré ici ; couverture absente sur certains jeux ; polling statut serré |

---

## 5. Comparatif catalogue et commercial

### 5.1 Jeux prioritaires : couverture et éditions

#### Free Fire

- **G2Bulk** : 12 codes régionaux, 5 à 22 packs chacun :
  `freefire_global` (16), `freefire_id` (22), `freefire_sgmy` (21), `freefire_sg` (21), `freefire_vn` (10), `freefire_tw` (17), `freefire_br` (21), `freefire_latam` (10), `freefire_me` (5), `freefire_cis` (9), `freefire_eu` (17), `freefire_bd` (9).
- **S2U public** : 11 variantes directes (Indonésie 22, MENA 21, CIS 19, SG 20, EU 14, LATAM 15, Vietnam 10, Taiwan 17, Brésil 20, Bangladesh 9, Pakistan 5) + cartes Garena. S2U a **Pakistan** que G2Bulk n'a pas ; G2Bulk a **Global** et une variante SG séparée. S2U MENA a beaucoup plus de packs (21 vs 5), S2U a des packs Evo Access/Level Up absents de G2Bulk sur certains codes. Inversement, certains packs G2Bulk (ex. 25 diamants EU, membres) diffèrent du catalogue S2U EU.
- **Champs/notes** : G2Bulk `fields` pour `freefire_global` : `userid` seul, notes « Not available for Vietnam, Thailand and Indonesia users, not available for Middle East Users » ; `freefire_cis` → 404 `game fields not available` (incohérence). S2U utilise `region_note` + requirements.

#### PUBG Mobile

- **G2Bulk** : `pubgm` 39 packs (0,337 $ à 370,586 $), plus `pubgm_instant` 10 packs (0,928 $ à 466,905 $) — canal alternatif non équivalent aux packs UC classiques. `fields` : `userid`, note régions exclues Chine/Japon/Corée/Taïwan/Vietnam.
- **S2U public** : 38 offres Direct Topup (0,19 $ à 485,10 $) + 11 offres UC Cards (voucher) dont 1 OutOfStock. 27 packs appariés exactement : G2Bulk moins cher sur 27/27, médiane ≈ −4,6 % (plage −7,6 % à −2,0 %). S2U a des packs absents de G2Bulk : 10 UC, Web UC (325/660/1800/3850/8100), 30 000+10 500 UC, Prime 3 mois.

#### Mobile Legends: Bang Bang

- **G2Bulk** : 10 codes (hors variantes spéciales) : `mlbb` 105 packs, `mlbb_global` 23, `mlbb_id` 20, `mlbb_ph` 19, `mlbb_sgmy` 32, `mlbb_vn` 2, `mlbb_ru` 11, `mlbb_tr` 12, `mlbb_us` 9, `mlbb_br` 19. Attention au nommage trompeur : `mlbb_global` est décrit « Only for Indonesian users » tandis que `mlbb` exclut Indonésie, SG/MY/PH/RU/VN ; `mlbb_tr` et `mlbb_us` n'ont pas d'équivalent S2U public.
- **S2U public** : 7 variantes (Philippines 19, Indonésie 19, SG/MY 13, Brésil 15, Russie 10, Vietnam 4, générique/global 14) + cartes cadeaux Global/MENA. Toutes les offres PH/ID/SG-MY/BR/RU/générique sont appariées ; Vietnam seulement 2/4 (S2U 252 et 516 diamants absents de `mlbb_vn`).
- **Prix appariés** : G2Bulk moins cher partout sauf 1 pack PH (5 diamants : S2U 0,08 $ vs G2Bulk 0,082 $, +2,5 %). Médianes par variante : PH −7,4 %, ID −7,7 %, SG/MY −7,8 %, BR −8,0 %, RU −7,5 %, VN −7,6 %, global −8,0 %.
- **Champs** : `mlbb` exige `userid` + `serverid`, note « Not available for Indonesia users... Not available for SG/MY/PH/RU/VN » ; S2U valide la région du joueur (`REGION_MISMATCH`).

### 5.2 Synthèse des prix appariés (prioritaires)

Méthode : appariement sur la quantité totale ou le nom normalisé (ex. `50 + 5 Diamonds` = 55 ; `300 + 25 UC` = 325), pas sur le nom commercial seul. Prix G2Bulk = prix API/prices.json au 2026-12-17 ; prix S2U = prix public boutique (schema.org), pas le coût API revendeur.

| Jeu / édition | Packs appariés | G2Bulk moins cher | Écart médian | Plage |
|---|---:|---:|---:|---:|
| Free Fire Indonésie | 22/22 | 22 | −7,7 % | −15,0 % à −4,7 % |
| Free Fire Vietnam | 10/10 | 10 | −8,8 % | −12,4 % à −7,6 % |
| Free Fire Taïwan | 17/17 | 17 | −7,7 % | −7,9 % à −7,4 % |
| Free Fire Brésil | 20/20 | 20 | −8,0 % | −10,4 % à −5,6 % |
| Free Fire Bangladesh | 9/9 | 9 | −11,6 % | −12,8 % à −10,0 % |
| Free Fire LATAM | 10/15 | 10 | −3,2 % | −3,4 % à −2,7 % |
| Free Fire CIS | 9/19 | 9 | −3,8 % | −5,0 % à −3,5 % |
| Free Fire SG | 17/20 | 17 | −5,7 % | −6,2 % à −4,4 % |
| Free Fire MENA | 5/21 | 5 | −2,6 % | −3,1 % à −1,9 % |
| Free Fire EU | 6/14 | **0** | **+1,0 %** | +0,2 % à +8,3 % |
| PUBG Mobile | 27/38 | 27 | −4,6 % | −7,6 % à −2,0 % |
| MLBB Philippines | 19/19 | 18 | −7,4 % | −9,4 % à +2,5 % |
| MLBB Indonésie | 19/19 | 19 | −7,7 % | −9,4 % à −6,9 % |
| MLBB SG/MY | 13/13 | 13 | −7,8 % | −10,4 % à −7,6 % |
| MLBB Brésil | 15/15 | 15 | −8,0 % | −8,7 % à −7,5 % |
| MLBB Russie | 10/10 | 10 | −7,5 % | −7,8 % à −7,3 % |
| MLBB Vietnam | 2/4 | 2 | −7,6 % | −7,8 % à −7,5 % |
| MLBB global/générique | 14/14 | 14 | −8,0 % | −8,1 % à −7,7 % |
| **Total prioritaire** | **244** | **237 (97,1 %)** | **−7,6 %** | **−15,0 % à +8,3 %** |

Exemples représentatifs :

| Produit | S2U public | G2Bulk API | Écart |
|---|---:|---:|---:|
| Free Fire Indonésie 50 diamants | 0,43 $ | 0,398 $ | −7,4 % |
| Free Fire Indonésie 355 diamants | 2,66 $ | 2,448 $ | −8,0 % |
| Free Fire Indonésie 73 100 diamants | 517,07 $ | 477,248 $ | −7,7 % |
| PUBG 60 UC | 0,97 $ | 0,910 $ | −6,2 % |
| PUBG 1 800 UC | 24,25 $ | 23,164 $ | −4,5 % |
| PUBG 32 400 UC | 388,08 $ | 370,586 $ | −4,5 % |
| MLBB PH 55 diamants | 0,89 $ | 0,826 $ | −7,2 % |
| MLBB PH 6 042 diamants | 88,78 $ | 82,222 $ | −7,4 % |
| MLBB SG/MY 7 502 diamants | 121,30 $ | 112,057 $ | −7,6 % |
| Free Fire EU 25 diamants | 0,25 $ | 0,255 $ | **+2,0 %** |

### 5.3 Marge effective et financement

- Formule Staoky actuelle : `prix MGA = costUsd × 4500 + 500`. La marge est donc **500 Ar fixes**, soit :
  - pack à 0,051 $ : prix 730 Ar, marge 500 Ar ≈ **68 %** du prix (mais 68 % d'un prix très bas) ;
  - pack à 0,91 $ : prix 4 595 Ar, marge 500 Ar ≈ **10,9 %** ;
  - pack à 477,248 $ : prix 2 148 116 Ar, marge 500 Ar ≈ **0,023 %**.
- Conséquence : sur les gros packs, tout écart de coût de 5 à 8 % représente des dizaines de milliers d'Ariary, très supérieur à la marge fixe. Une baisse de coût fournisseur de 7,6 % sur un pack à 10 $ réduit le prix client de ~342 Ar (3 420 Ar), ou constitue une marge additionnelle si le prix client n'est pas répercuté.
- **Financement** : les deux fournisseurs imposent un wallet prépayé en USD alimenté principalement par USDT (frais réseau à la charge de Staoky, risque de change USD/MGA, risque de solde bloqué si le fournisseur tombe). G2Bulk ne documente que l'USDT ; S2U liste 6 réseaux USDT + d'autres méthodes dans son panneau. Aucun frais de dépôt/commission n'est documenté publiquement chez l'un ou l'autre ; à confirmer auprès du support.
- **Coût réel S2U inconnu** : c'est la donnée manquante n° 1. Si le tarif revendeur S2U est inférieur d'au moins ~7,6 % au prix boutique public en moyenne, l'avantage prix G2Bulk disparaît. Il faut interroger `/catalog/subcategories` et `/catalog/subcategory/:id/price` avec `S2U_API_KEY`.

### 5.4 Tous les jeux mobiles Staoky (couverture et disponibilité)

Voir le tableau complet en annexe C. Synthèse :

- **G2Bulk** : 71/76 jeux avec au moins un pack ; 122 codes mappés, 3 510 packs. Absents : Asphalt 9, eFootball, Tiles Survive, Deadly Dudes, Roblox.
- **S2U** : 72/76 jeux avec des offres publiques (4 sans aucune offre publique : Garena Undawn, Rainbow Six, Echocalypse, Deadly Dudes) ; parmi les 72, 5 pages sans JSON-LD n'affichent que des offres `Out of stock` à `$0.00` (Oxide, Wild Rift racine, Sword of Justice, Age of Magic, Legend of the Phoenix). Inversement absent : les 4 jeux G2Bulk-only cités.
- **Ruptures visibles S2U** (page publique, non API) : 12 jeux avec au moins 1 OutOfStock dans le JSON-LD (dont eFootball, Honkai Star Rail, Zenless Zone Zero et Solo Leveling ARISE entièrement en rupture) + 4 jeux entièrement OutOfStock sans JSON-LD (Oxide, Sword of Justice, Age of Magic, Legend of the Phoenix) + Wild Rift page racine OutOfStock (variantes en stock par ailleurs), soit 17 jeux ; 19 en ajoutant Free Fire (variantes CIS/SG) et PUBG (UC Cards). G2Bulk n'offre aucun moyen de voir ces ruptures avant commande.

---

## 6. Modèle de disponibilité neutre fournisseur proposé (à implémenter plus tard, après accord)

### 6.1 États

| État | Signification | Sources / règles |
|---|---|---|
| `AVAILABLE` | Achetable maintenant selon le fournisseur, avec prix courant vérifié | S2U : `in_stock=true` + prix > 0 + requirements valides. G2Bulk : catalogue non vide **et** dernier contrôle de santé OK ; **confiance limitée** car pas de flag stock (à marquer `inferred` / `confidence=low` pour G2Bulk). |
| `UNAVAILABLE` | Le fournisseur dit explicitement non disponible, ou la dénomination/le jeu n'existe plus | S2U : `in_stock=false`, `OUT_OF_STOCK`, `INSUFFICIENT_STOCK`, `PRODUCT_UNAVAILABLE`, `OFFER_NOT_FOUND`. G2Bulk : `catalogues:null`/absent pour le jeu, absence de la dénomination après catalogue, 410/FAILED+refunded. |
| `UNKNOWN` | Catalogué mais disponibilité non garantie, ou pas de signal | G2Bulk top-up avec catalogue non vide (aucun flag stock) ; produit jamais vérifié ; donnée trop ancienne (> TTL) sans erreur ; redémarrage sans dernier succès. |
| `PROVIDER_ERROR` | Impossible de joindre/valider le fournisseur | 401/403, 5xx, timeout, 429 épuisé, enveloppe/schéma invalide, `ACCOUNT_FROZEN`/`RELOAD_REQUIRED`, circuit ouvert. Conserver `last_known_state` mais bloquer l'achat si stale. |
| `MAINTENANCE` | Arrêt planifié/opérateur ou maintenance fournisseur déclarée | Aucun endpoint fournisseur dédié : drapeau manuel ops/feature flag + planification de fenêtre ; pour S2U `PRICING_UPDATING` peut être traité comme `UNAVAILABLE` temporaire avec retry 30 s plutôt que maintenance globale. |

### 6.2 Granularité et champs à stocker

Granularité : `provider` → `game/édition normalisée` → `product/dénomination normalisée`.

Champs minimaux par produit :
`provider`, `game_code_normalise`, `product_code_normalise`, `state`, `source` (`api_flag`, `catalog_presence`, `order_failure`, `inferred`, `manual`), `confidence` (`high`, `medium`, `low`), `observed_at`, `valid_until`, `last_success_at`, `last_error_code`, `consecutive_failures`, `next_refresh_at`, `price_usd`, `currency`, `price_observed_at`, `requirements_hash`, `catalog_hash`.

### 6.3 Fréquences de rafraîchissement et cache

- **Santé compte/fournisseur** : `GET /account` (S2U) et `GET /v1/getMe` (G2Bulk) toutes les 5 min ; alerte si 401/403, solde sous seuil, ou 3 échecs consécutifs.
- **Catalogue complet** : garder le sweep S2U actuel (lots, curseur, fraîcheur max 12 h) ; pour G2Bulk, pull `/v1/games` + catalogues des codes mappés par lots raisonnables (ex. 20 jeux par run, espacés pour rester très en dessous de 1000/10 s), et recalculer un hash par jeu.
- **Priorité / checkout** :
  - prix et disponibilité affichés : TTL 60–120 s pour la dénomination au moment du paiement ;
  - **avant création de commande** : toujours relire le prix/stock courant (S2U `/catalog/subcategory/:id/price` ou catalogue ; G2Bulk `GET /v1/games/{code}/catalogue` car pas de garde `expected_unit_price`). Si le prix a changé au-delà du seuil configuré ou si l'état n'est plus `AVAILABLE`, bloquer et demander confirmation/mettre à jour le prix ;
  - S2U : utiliser `expected_unit_price` comme garde-fou transactionnel ; G2Bulk : comparer le prix live à `priceUsd` stocké avant l'appel de commande (risque de course résiduel, aucune protection côté fournisseur).
- **Surveillance des jeux sans stock** : sondage lecture seule des catalogues/prix toutes les 10–15 min pour les jeux en rupture ou `UNKNOWN` (backoff progressif 5, 15, 30, 60 min, max 6 h) ; pas de sondage agressif des endpoints de statut de commande (S2U 3/60 s par ordre → privilégier webhooks + réconciliation espacée).
- **Rate limiting** : respecter `Retry-After`/`retry_after` ; jitter ; budget par minute ; circuit breaker par fournisseur ; ne jamais paralléliser au-delà des limites ; S2U quota journalier de validation joueur à surveiller.

### 6.4 Retry, backoff, récupération et protection panne

- **Backoff** : 429/5xx/timeouts → retry exponentiel avec jitter (ex. 5 s, 15 s, 45 s, 2 min, 5 min), plafond 15 min, arrêt après N essais, alarme ops. S2U : respecter `retry_after` (ex. `PRICING_UPDATING` 30 s, `PLAYER_CHECK_UNAVAILABLE` 60 s) ; ne pas retenter une commande S2U créée sans son UUID.
- **Récupération d'un produit en rupture** : ne repasser à `AVAILABLE` que sur **preuve positive** :
  - S2U : `in_stock=true` + prix > 0 au prochain poll ;
  - G2Bulk : catalogue non vide + prix stable + (si possible) validation joueur ou succès de commande réel ; sinon rester `UNKNOWN` avec revue ops, car absence de flag stock.
- **Détection d'incident fournisseur** : hash catalogue identique/différent, taux d'erreur, latence, 401/403, 429 répétés ; si circuit ouvert, tous les produits du fournisseur passent `PROVIDER_ERROR` (avec `last_known_state`) et l'achat est masqué au-delà d'un stale máximo (ex. 15 min pour le prix, 60 min pour la dispo).
- **Protection panne / bascule** : ne jamais basculer automatiquement une commande en cours vers un autre fournisseur (risque de double livraison) ; la bascule ne concerne que les nouveaux achats, uniquement si le produit secondaire est `AVAILABLE` avec un mapping dénomination vérifié et un prix relu ; conserver l'idempotence et les références fournisseur ; journaliser l'événement et alerter.
- **Observabilité** : exposer par jeu/produit `state`, `last_success_at`, `observed_at`, `last_error_code`, `source`, `confidence`, `stale`; écran admin « dernier sync OK », alertes seuil de stock/solde, métriques par fournisseur (taux 429/5xx, latence, ruptures).

### 6.5 Mapping des réponses fournisseurs vers les états (proposition)

| Réponse / événement | État proposé |
|---|---|
| S2U `in_stock:true` + prix valide | `AVAILABLE` |
| S2U `in_stock:false`, `OUT_OF_STOCK`, `INSUFFICIENT_STOCK` | `UNAVAILABLE` |
| S2U `PRODUCT_UNAVAILABLE`, `PRICE_INCREASED`, `OFFER_NOT_FOUND`, `REGION_MISMATCH` | `UNAVAILABLE` (ou `PROVIDER_ERROR` pour `PRICE_INCREASED` selon stratégie ; généralement re-prix/choix produit) |
| S2U `PRICING_UPDATING` | `UNKNOWN` temporaire avec retry 30 s |
| S2U `PLAYER_CHECK_UNAVAILABLE`, `INTERNAL_ERROR`, 5xx, timeout | `PROVIDER_ERROR` (retryable) |
| S2U `ACCOUNT_FROZEN`, `RELOAD_REQUIRED`, 401/403 | `PROVIDER_ERROR` + alerte ops |
| G2Bulk catalogue 200 avec packs | `UNKNOWN` (achetable sous réserve de vérification au checkout) — jamais `AVAILABLE` avec une confiance élevée sans preuve complémentaire |
| G2Bulk `catalogues:null` ou pack adjacent absent | `UNAVAILABLE` |
| G2Bulk 401/403/5xx/timeout/429 épuisé, schéma inattendu | `PROVIDER_ERROR` |
| G2Bulk commande 410/FAILED+refunded | `UNAVAILABLE` pour ce produit (et alerte si récurrent) |
| G2Bulk HTTP 400 générique | Ne pas conclure au stock : `UNKNOWN`/`PROVIDER_ERROR` selon message, alerte/revue |

---

## 7. Plan de validation avant toute intégration (ou décision finale)

1. **Obtenir les clés sans les exposer** : `S2U_API_KEY`, `G2BULK_API_KEY` (variables d'environnement / gestionnaire de secrets). Ne jamais lire/imprimer `.env*`.
2. **Chiffrage réel à instant T** (lecture seule, script jetable non commité ou hors prod) :
   - S2U : `GET /account`, `GET /catalog/big-categories`, `GET /catalog/categories?bigCategoryId=1`, `GET /catalog/subcategories?categoryId=<id>` pour les catégories autorisées, puis `GET /catalog/subcategory/:itemId/price` sur un échantillon couvrant les 3 jeux prioritaires et les jeux à fort volume. Extraire `price/unit_price`, `in_stock`, `prices_locked`, `region_note`.
   - G2Bulk : `GET /v1/getMe`, `GET /v1/games`, `GET /v1/games/{code}/catalogue` sur les 122 codes mappés, `POST /v1/games/fields` et `servers` (en notant les 404/403), `POST /v1/games/eta` sur dénominations réelles ; comparer à `prices.json`.
   - Calculer pour chaque produit apparié : coût S2U réel vs coût G2Bulk, écart $ et %, prix MGA avec FX 4500 + marge 500, marge % effective, nombre de packs exclusifs de chaque côté.
3. **Vérifier la disponibilité réelle et les timings** : interroger à 3 moments espacés (ex. t0, t+30 min, t+2 h) les catalogues/prix pour détecter changements de prix et ruptures ; ne pas acheter.
4. **Tester les webhooks sans commande** : G2Bulk `POST /v1/webhooks/secret`, `POST /v1/webhooks/test`, lister les deliveries ; S2U test depuis le panneau (pas d'API publique de test ; vérifier `webhook.test` avec le handler actuel).
5. **Test d'erreurs sans achat** : validation joueur avec IDs invalides (S2U `PLAYER_NOT_FOUND` attendu ; G2Bulk 400), player ID valide de test si disponible ; commande refusée volontairement pour solde/prix (si des clés de test sont fournies et sans impact financier), vérifier les codes d'erreur et l'idempotence.
6. **Décision finale** : si S2U réel reste compétitif ou meilleur → option C (S2U seul) avec le modèle de disponibilité ; si G2Bulk apporte un avantage net confirmé et que les jeux manquants comptent → option B (S2U primaire + G2Bulk secondaire ciblé), avec plafond de dépense, mapping dénomination validé et kill-switch ; option A seulement si G2Bulk fournit un contrat de disponibilité exploitable et couvre les 5 jeux manquants — ce qui n'est pas le cas aujourd'hui.
7. **Questions à poser aux fournisseurs** :
   - S2U : le tarif API revendeur est-il distinct du prix boutique ? (le cas échéant, grille/remises) ; fréquence de update catalogue et de `in_stock` ; calendrier de retry des webhooks ; portée du quota journalier de validation joueur ; comportement du stock sur commandes multi-unités ; délai de remboursement wallet ; canal d'annonce maintenance.
   - G2Bulk : existe-t-il un moyen (API ou dashboard) de connaître la disponibilité/stock d'une dénomination de top-up avant commande ? ; fréquence de rafraîchissement catalogue/prix et `prices.json` ; canal de statut/maintenance ; codes d'erreur détaillés des 400 ; délai de remboursement wallet ; support IP allowlist et rotation de clé.

---

## Annexe A — Journal des tests read-only

Horodatage : 2026-12-17 UTC (~04:56–08:05). Aucun secret ni ID joueur réel utilisé.

| # | Requête | HTTP | Temps approx. | Réponse résumée (assainie) | Lecture disponibilité |
|---|---|---:|---:|---|---|
| 1 | `GET https://api.g2bulk.com/v1/games` | 200 | ~0,95 s | 237 jeux ; objets `{id, code, name, image_url}` ; `success:true` | Aucun flag dispo/stock |
| 2 | `GET /v1/games/freefire_global/catalogue` | 200 | ~0,80 s | 16 packs `{id, name, amount}` ; `game` ; `success:true` | Pas de flag stock |
| 3 | `GET /v1/games/pubgm/catalogue` | 200 | ~1,96 s | 39 packs | Pas de flag stock |
| 4 | `GET /v1/games/mlbb/catalogue` | 200 | ~0,71 s | 105 packs (ex. `{id:3503,name:"Weekly Elite Pack",amount:0.775}`) | Pas de flag stock |
| 5 | `GET /v1/games/unknown_code_xyz/catalogue` | 404 | ~0,71 s | `{"message":"Game not found","success":false}` | Jeu inconnu ≠ jeu vide |
| 6 | `GET /v1/games/{league_of_legends_instant,onepunchworld,rf_online,valorant}/catalogue` | 200 | ~0,68–0,73 s | `catalogues:null`, `game`, `success:true` | Jeu listé sans aucun pack |
| 7 | `POST /v1/games/fields {"game":"mlbb"}` | 200 | ~1,69 s | `{"code":"200","info":{"fields":["userid","serverid"],"notes":"Not available for Indonesia users... Not available for SG/MY/PH/RU/VN"}}` | Enveloppe hors schéma standard ; notes région texte |
| 8 | `POST /v1/games/fields {"game":"freefire_global"}` | 200 | n/d | `fields:["userid"]`, notes exclusions Vietnam/Thaïlande/Indonésie/Moyen-Orient | Idem |
| 9 | `POST /v1/games/fields` sur 122 codes mappés | 200 (120), 404 (2) | n/d | 73×`["userid"]`, 40×`["userid","serverid"]`, 7×`["userid","serverid","charname"]`, 2×404 `{"message":"game fields not available","success":false}` (`freefire_cis`, `wild_rift_my`) | Incohérence : catalogue existe mais champs indisponibles |
| 10 | `POST /v1/games/servers {"game":"mlbb"}`, `pubgm`, `mlbb_id` | 403 | n/d | `{"detail":{"code":"403","message":"Game does not requires any servers"}}` | Enveloppe différente ; contredit `mlbb` qui exige `serverid` |
| 11 | `POST /v1/games/eta {"game":"mlbb","catalogue_name":"86"}` | 400 | n/d | `{"message":"game_code and denom_id are required","success":false}` | Doc/exemple incohérent avec l'API |
| 12 | `POST /v1/games/eta {"game_code":"mlbb","denom_id":"86"}` | 200 | n/d | `estimated_time:{display:"Instant",label:"instant",median_seconds:2}`, `success:true` | ETA OK |
| 13 | `POST /v1/games/eta {"game_code":"mlbb","denom_id":"999999"}` | 200 | n/d | `estimated_time:{display:"Less than 2 minutes",label:"less_than_2_minutes",median_seconds:null}`, `success:true` | N'importe pas la dénomination ; signal peu fiable |
| 14 | `POST /v1/games/checkPlayerId` FF ID invalide | 400 | n/d | `{"name":"","valid":"invalid"}` | 400 non documenté, schéma non standard |
| 15 | `POST /v1/games/checkPlayerId` MLBB user 123456789 / server 9999 | 400 | n/d | `{"name":"","valid":"invalid"}` | Idem |
| 16 | `GET /v1/getMe` sans clé | 401 | n/d | `{"message":"X-API-Key header is required","success":false}` | Auth attendue |
| 17 | `POST /v1/games/order/status {"order_id":"000"}` sans clé | 401 | n/d | `{"message":"X-API-Key header is required","success":false}` | Auth attendue |
| 18 | Comparaison API vs `prices.json` (prioritaires) | — | — | 0 différence packs/id/noms/prix ; 237 jeux API vs 233 prices.json ; 4 jeux API-only tous `catalogues:null` ; 0 jeu prices.json-only ; 0 jeu à packs vides dans prices.json | `prices.json` daté `2026-12-17T04:56:09.218Z` ; pas de date par jeu |
| 19 | En-têtes catalogue G2Bulk | 200 | — | `x-ratelimit-limit:1000`, `x-ratelimit-remaining`, `x-ratelimit-reset` (~3–5 s), `x-request-id` ; pas de cache/etag/last-modified | Pas de métadonnée fraîcheur |
| 20 | `GET S2U /catalog/categories` (sans clé) | 401 | n/d | `{"success":false,"msg":"Missing Authorization header","code":"MISSING_API_KEY","action":"FIX_INPUT","retryable":false,"retry_after":null,"error":{...}}` | Enveloppe d'erreur stable et structurée |
| 21 | `GET S2U /account` (sans clé) | 401 | ~0,51 s | `MISSING_API_KEY` | Idem |
| 22 | Pages publiques S2U des 76 jeux | 200 | n/d | 67 pages avec JSON-LD `Offer` (991 InStock / 131 OutOfStock cumulés page par défaut) ; 5 pages OutOfStock sans JSON-LD (Oxide 9, Wild Rift racine 7, Sword of Justice 11, Age of Magic 18, Legend of Phoenix 92) ; 4 pages sans offre (Garena Undawn, Rainbow Six, Echocalypse, Deadly Dudes) | Preuve de signal stock côté S2U ; ce n'est pas l'API authentifiée |
| 23 | Pages variantes S2U Free Fire / MLBB / PUBG / Wild Rift | 200 | n/d | Offres avec `availability` détaillée ; 1 OutOfStock SG, 3 CIS, 1 UC Cards ; Wild Rift 5 variantes 29 offres InStock ; MLBB SG/MY 13 offres InStock | Confirme la granularité par variante/offre |
| 24 | `GET https://shop2topup.com/sitemap.xml` → `sitemap-shop.xml` | 200 | — | 18 977 URLs, 1 326 URLs `/en/shop/*`, 531 slugs uniques | Utilisé pour retrouver les pages |

Non testés : 429/5xx forcés, création de commande/webhooks réels, appels authentifiés S2U/G2Bulk (clés absentes), évolution de prix dans le temps (deux relevés rapprochés identiques sur les prioritaires).

---

## Annexe B — Preuves complémentaires

- **G2Bulk** : OpenAPI consulté (tous les paths), docs webhook Standard Webhooks (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64 HMAC-SHA256>` sur `id.timestamp.body`, retries ~3 jours), endpoints `webhooks/deliveries`, `webhooks/secret`, `webhooks/test`, `X-Idempotency-Key` UUID 36 caractères valable 30 min, `GET /v1/getMe` retourne un solde USD.
- **G2Bulk funding** : USDT sur réseaux majeurs, wallet USD prépayé, frais réseau à la charge de l'envoyeur, crédit après confirmation on-chain.
- **S2U** : documentation publique note 43 codes d'erreur, SDK officiels Node/Python/Go/PHP, rate limits détaillés, webhooks signés HMAC-SHA256 hex sur le corps brut, `order_id` UUID idempotent, `expected_unit_price`, `region_note`, `in_stock`, `sub_transactions`, remboursement `partial`/`refunded`.
- **S2U funding** : wallet USD 6 décimales, USDT (BEP20, TRC20, Solana, ERC20, Aptos, TON) + autres méthodes panneau, pas de KYC/sandbox, 2FA requise pour la clé API.

---

## Annexe C — Couverture des 76 jeux mobiles de Staoky

Colonnes : liste `MOBILE_GAMES` de `src/catalog/allowed.ts` (ordre du fichier). G2Bulk = codes et packs API/prices.json (prix USD min–max). S2U = offres publiques de la page boutique par défaut (InStock/OutOfStock et prix public min–max) ; les variantes régionales ne sont pas toutes agrégées ici. « InStock/OutOfStock » provient du JSON-LD public ; les pages entièrement en rupture sans JSON-LD sont annotées.

| Jeu (slug) | G2Bulk (code, packs, prix) | S2U public (page par défaut) |
|---|---|---|
| PUBG Mobile (`pubg-mobile`) | `pubgm` (39; $0.34–370.59); `pubgm_instant` (10; $0.93–466.90) | 38 offres; 38 InStock / 0 OutOfStock; $0.19–$485.10 |
| Free Fire (`free-fire`) | `freefire_global` (16; $0.20–40.47); `freefire_id` (22; $0.05–477.25); `freefire_sgmy` (21; $0.23–93.33); `freefire_sg` (21; $0.24–94.24); `freefire_vn` (10; $0.18–19.14); `freefire_tw` (17; $0.90–74.91); `freefire_br` (21; $0.22–127.81); `freefire_latam` (10; $0.43–34.97); `freefire_me` (5; $0.94–18.80); `freefire_cis` (9; $0.38–40.90); `freefire_eu` (17; $0.26–97.80); `freefire_bd` (9; $0.15–12.31) | 22 offres; 22 InStock / 0 OutOfStock; $0.06–$517.07 (Indonésie) |
| Blood Strike (`blood-strike`) | `bloodstrike` (29; $0.39–39.42); `bloodstrikeme` (29; $0.41–41.76) | 13 offres; 12 InStock / 1 OutOfStock; $0.42–$42.57 |
| Arena Breakout (`arena-breakout`) | `arena_breakout` (27; $0.72–238.08); `arena_breakout_infinite` (8; $1.03–97.09) | 9 offres; 7 InStock / 2 OutOfStock; $0.78–$85.99 |
| Delta Force Mobile (`delta-force-mobile`) | `deltaforce` (26; $0.22–235.28); `garena_deltaforce_sg` (16; $0.29–278.35); `garena_deltaforce_my` (16; $0.26–269.21); `garena_deltaforce_br` (22; $0.39–75.82); `garena_deltaforce_latam` (27; $0.28–246.60) | 25 offres; 25 InStock / 0 OutOfStock; $0.26–$253.93 |
| Garena Undawn (`garena-undawn`) | `garena_undawn` (22; $1.22–244.42) | 0 offre publique |
| Knives Out (`knives-out`) | `knivesout` (10; $0.94–284.12) | 1 offre; 1 InStock / 0 OutOfStock; $20.49 |
| Farlight 84 (`farlight-84`) | `farlight84` (15; $0.05–36.24) | 15 offres; 15 InStock / 0 OutOfStock; $0.05–$39.23 |
| Pixel Gun 3D (`pixel-gun-3d`) | `pixel_gun_3d` (30; $3.85–173.73) | 28 offres; 28 InStock / 0 OutOfStock; $4.16–$140.30 |
| Oxide: Survival Island (`oxide-survival-island`) | `oxide` (60; $0.07–294.88) | 9 offres, toutes OutOfStock ($0.00) |
| Onmyoji Arena (`onmyoji-arena`) | `onmyoji_arena` (6; $0.94–95.17) | 6 offres; 6 InStock / 0 OutOfStock; $1.02–$103.03 |
| Honor of Kings (`honor-of-kings`) | `hok` (16; $0.17–85.44) | 16 offres; 14 InStock / 2 OutOfStock; $0.19–$92.42 |
| Mobile Legends: Bang Bang (`mobile-legends-bang-bang`) | `mlbb` (105; $0.78–845.87); `mlbb_global` (23; $0.09–72.90); `mlbb_id` (20; $0.08–71.31); `mlbb_ph` (19; $0.08–82.22); `mlbb_sgmy` (32; $0.22–426.92); `mlbb_vn` (2; $0.77–1.90); `mlbb_ru` (11; $0.29–96.87); `mlbb_tr` (12; $0.21–77.14); `mlbb_us` (9; $0.89–88.10); `mlbb_br` (19; $0.69–96.22); `mlbb_special` (114; $0.22–923.86); `mlbb_exclusive` (127; $0.09–870.09) | 19 offres; 19 InStock / 0 OutOfStock; $0.08–$88.78 (Philippines) |
| Wild Rift (`wild-rift`) | `wild_rift_my` (8; $3.72–74.83); `wild_rift_sg` (6; $5.11–102.22); `wild_rift_vn` (5; $2.00–40.12); `wild_rift_kh` (6; $4.72–94.70); `wild_rift_ph` (6; $2.90–59.17) | 29 offres via 5 variantes (InStock) ; page racine 7 OutOfStock ($0.00) |
| Marvel Duel (`marvel-duel`) | `marvel_duel` (6; $0.94–94.70) | 6 offres; 6 InStock / 0 OutOfStock; $1.02–$102.44 |
| Magic Chess: Go Go (`magic-chess-go-go`) | `magic_chess_gogo` (20; $0.68–107.59); `magic_chest_gogo` (20; $0.68–107.59); `mcgg_ph` (19; $0.08–76.39); `mcgg_my` (19; $0.19–97.39); `mcgg_ru` (12; $0.96–96.87); `mcgg_tr` (12; $0.32–74.22) | 19 offres; 19 InStock / 0 OutOfStock; $0.74–$116.99 |
| Arena of Valor (`arena-of-valor`) | `rov` (8; $0.33–32.03); `aove` (5; $1.05–68.13) | 8 offres; 8 InStock / 0 OutOfStock; $0.36–$34.67 |
| Mobile Legends: Adventure (`mobile-legends-adventure`) | `mla` (8; $13.50–553.20) | 8 offres; 8 InStock / 0 OutOfStock; $14.60–$598.84 |
| Call of Duty Mobile (`call-of-duty-mobile`) | `codm_sgmy` (12; $1.13–136.42) | 10 offres; 10 InStock / 0 OutOfStock; $0.51–$51.07 |
| Rainbow Six Mobile (`rainbow-six-mobile`) | `rsm` (16; $0.62–252.05) | 0 offre publique |
| Modern Strike Online (`modern-strike-online`) | `mso` (13; $4.43–354.43) | 14 offres; 14 InStock / 0 OutOfStock; $2.71–$64.85 |
| FRAG Pro Shooter (`frag-pro-shooter`) | `frag` (47; $0.89–223.71) | 43 offres; 43 InStock / 0 OutOfStock; $1.73–$241.99 |
| CrossFire Mobile (`crossfire-mobile`) | `crossfire` (18; $0.12–86.28) | 14 offres; 14 InStock / 0 OutOfStock; $0.13–$93.18 |
| Crossout Mobile (`crossout-mobile`) | `crossout_mobile` (9; $1.06–113.23) | 9 offres; 9 InStock / 0 OutOfStock; $1.15–$122.33 |
| EA FC Mobile (`ea-fc-mobile`) | `eafcmobile_kh` (14; $0.39–96.76); `eafcmobile_my` (14; $0.46–111.07); `eafcmobile_sg` (14; $0.44–110.63) | 14 offres; 14 InStock / 0 OutOfStock; $0.47–$119.67 |
| 8 Ball Pool (`8-ball-pool`) | `8_ball_pool` (13; $0.72–14.55) | 13 offres; 13 InStock / 0 OutOfStock; $0.79–$15.75 |
| Asphalt 9: Legends (`asphalt-9-legends`) | — | 5 offres; 5 InStock / 0 OutOfStock; $0.96–$23.77 |
| eFootball (`efootball`) | — | 10 offres; 0 InStock / 10 OutOfStock; $6.94–$71.34 |
| Watcher of Realms (`watcher-of-realms`) | `wor` (8; $4.28–514.21) | 8 offres; 8 InStock / 0 OutOfStock; $4.64–$556.65 |
| Sword of Justice (`sword-of-justice`) | `swordofjustice` (20; $0.24–86.65); `swordofjustice_eu` (16; $0.28–94.70); `swordofjustice_us` (16; $0.28–94.70) | 11 offres, toutes OutOfStock ($0.00) |
| Whiteout Survival (`whiteout-survival`) | `whiteout_survival` (10; $1.05–309.56) | 10 offres; 10 InStock / 0 OutOfStock; $1.13–$334.87 |
| Age of Empires Mobile (`age-of-empires-mobile`) | `aoem` (39; $0.92–178.67); `aoem_promo` (20; $0.81–80.99) | 12 offres; 5 InStock / 7 OutOfStock; $1.00–$1,924.23 |
| Puzzles & Survival (`puzzles-survival`) | `puzzles_and_survival` (10; $0.79–79.29) | 10 offres; 10 InStock / 0 OutOfStock; $0.85–$85.77 |
| Age of Magic (`age-of-magic`) | `age_of_magic` (25; $1.79–447.43) | 18 offres, toutes OutOfStock ($0.00) |
| Tiles Survive! (`tiles-survive`) | — | 5 offres; 5 InStock / 0 OutOfStock; $1.10–$55.71 |
| Stormshot: Isle of Adventure (`stormshot-isle-of-adventure`) | `stormshot` (5; $5.02–95.35) | 4 offres; 4 InStock / 0 OutOfStock; $5.43–$49.04 |
| Genshin Impact (`genshin-impact`) | `genshin` (7; $1.00–107.00); `genshin_un` (13; $0.97–97.79); `genshin_login` (19; $0.79–78.68) | 13 offres; 13 InStock / 0 OutOfStock; $0.82–$81.25 |
| Wuthering Waves (`wuthering-waves`) | `wuwa` (7; $0.79–79.32) | 7 offres; 7 InStock / 0 OutOfStock; $0.85–$85.77 |
| Honkai: Star Rail (`honkai-star-rail`) | `honkai_star_rail` (7; $1.07–107.00); `hsr_login` (14; $0.79–78.53) | 7 offres; 0 InStock / 7 OutOfStock; $0.85–$85.73 |
| Zenless Zone Zero (`zenless-zone-zero`) | `zzz` (7; $1.07–107.00); `zzz_login` (17; $0.79–78.53) | 7 offres; 0 InStock / 7 OutOfStock; $0.85–$85.73 |
| Black Clover M (`black-clover-m`) | `black_clover_m_asia` (14; $0.85–84.40) | 14 offres; 14 InStock / 0 OutOfStock; $0.91–$91.37 |
| Ragnarok Origin (`ragnarok-origin`) | `ragnarok_origin` (20; $0.71–359.03) | 20 offres; 20 InStock / 0 OutOfStock; $0.77–$388.99 |
| MapleStory M (`maplestory-m`) | `maplestorym` (6; $2.57–262.63) | 6 offres; 6 InStock / 0 OutOfStock; $2.79–$284.55 |
| Harry Potter: Magic Awakened (`harry-potter-magic-awakened`) | `harry_potter_magic_awakened` (25; $0.77–782.21) | 16 offres; 14 InStock / 2 OutOfStock; $0.83–$169.10 |
| Devil May Cry: Peak of Combat (`devil-may-cry-peak-of-combat`) | `dmc` (52; $0.80–89.04) | 51 offres; 50 InStock / 1 OutOfStock; $0.87–$96.38 |
| EVE Echoes (`eve-echoes`) | `eve_echoes` (8; $0.92–185.43) | 8 offres; 8 InStock / 0 OutOfStock; $0.99–$200.46 |
| Ragnarok X: Next Generation (`ragnarok-x-next-generation`) | `ragnarok_x` (11; $4.38–291.75) | 4 offres; 4 InStock / 0 OutOfStock; $15.64–$240.69 |
| Solo Leveling: ARISE (`solo-leveling-arise`) | `solo_leveling` (146; $0.98–98.51) | 72 offres; 0 InStock / 72 OutOfStock; $1.04–$71.49 |
| Snowbreak: Containment Zone (`snowbreak-containment-zone`) | `scz` (6; $0.68–68.97) | 6 offres; 6 InStock / 0 OutOfStock; $0.74–$74.59 |
| Heaven Burns Red (`heaven-burns-red`) | `hbr` (7; $1.04–61.24) | 7 offres; 7 InStock / 0 OutOfStock; $1.13–$66.30 |
| Moonlight Blade M (`moonlight-blade-m`) | `moonlight_blade_m` (19; $0.69–339.36) | 19 offres; 19 InStock / 0 OutOfStock; $0.74–$366.45 |
| AFK Journey (`afk-journey`) | `afkjourney` (9; $0.84–83.59) | 9 offres; 9 InStock / 0 OutOfStock; $0.91–$90.56 |
| Overmortal Idle (`overmortal-idle`) | `overmortal_idle` (29; $0.86–173.10); `overmortal_idle_sea` (10; $0.68–73.42) | 13 offres; 13 InStock / 0 OutOfStock; $0.93–$187.40 |
| Silver and Blood (`silver-and-blood`) | `sab` (13; $1.01–79.85) | 13 offres; 13 InStock / 0 OutOfStock; $1.09–$86.32 |
| Honkai Impact 3rd (`honkai-impact-3rd`) | `honkai_impact` (15; $0.47–90.97) | 15 offres; 15 InStock / 0 OutOfStock; $0.51–$98.49 |
| Echocalypse: Scarlet Covenant (`echocalypse-scarlet-covenant`) | `esc` (7; $0.83–84.07) | 0 offre publique |
| Crystal of Atlan (`crystal-of-atlan`) | `coa` (25; $0.79–232.16) | 14 offres; 14 InStock / 0 OutOfStock; $0.85–$83.71 |
| Etheria: Restart (`etheria-restart`) | `etheria_restart` (71; $0.96–93.27) | 71 offres; 71 InStock / 0 OutOfStock; $1.04–$100.89 |
| Deadly Dudes (`deadly-dudes`) | — | 0 offre publique |
| Dragon Nest M Classic (`dragon-nest-m-classic`) | `dragon_nest_m_classic` (11; $0.68–352.12) | 11 offres; 11 InStock / 0 OutOfStock; $0.74–$380.91 |
| Destiny Rising (`destiny-rising`) | `destiny_rising` (6; $0.94–94.70) | 6 offres; 6 InStock / 0 OutOfStock; $1.02–$102.52 |
| AceCraft (`acecraft`) | `acecraft` (15; $0.97–194.43) | 14 offres; 14 InStock / 0 OutOfStock; $1.05–$210.33 |
| Star Resonance (`star-resonance`) | `star_resonance` (12; $0.59–76.62) | 9 offres; 9 InStock / 0 OutOfStock; $0.63–$82.82 |
| Duet Night Abyss (`duet-night-abyss`) | `dna` (6; $0.97–97.24) | 6 offres; 6 InStock / 0 OutOfStock; $1.05–$105.15 |
| Legend of the Phoenix (`legend-of-the-phoenix`) | `legend_of_phoenix` (400; $0.88–147.84) | 92 offres, toutes OutOfStock ($0.00) |
| Bleach: Soul Resonance (`bleach-soul-resonance`) | `bsr_eu` (37; $0.94–945.79); `bsr_sea` (66; $0.86–172.72); `bsr_us` (23; $0.60–397.18) | 23 offres; 23 InStock / 0 OutOfStock; $0.94–$93.57 |
| Legend of Neverland (`legend-of-neverland`) | `legend_of_neverland` (547; $0.90–90.58) | 61 offres; 61 InStock / 0 OutOfStock; $0.97–$98.06 |
| Arknights: Endfield (`arknights-endfield`) | `arknights_endfield` (21; $0.77–97.86) | 16 offres; 5 InStock / 11 OutOfStock; $0.83–$524.67 |
| Identity V (`identity-v`) | `identityv` (23; $0.94–94.70) | 16 offres; 16 InStock / 0 OutOfStock; $1.02–$102.43 |
| HAIKYU!! FLY HIGH (`haikyu-fly-high`) | `haikyu_flyhigh` (23; $0.99–102.85) | 37 offres; 37 InStock / 0 OutOfStock; $0.74–$83.94 |
| Eggy Party (`eggy-party`) | `eggy_party` (34; $0.12–66.28) | 26 offres; 26 InStock / 0 OutOfStock; $0.14–$71.79 |
| Blockman Go (`blockman-go`) | `blockman_go` (42; $0.96–95.68) | 10 offres; 10 InStock / 0 OutOfStock; $1.05–$103.63 |
| Cats: Crash Arena Turbo Stars (`cats-crash-arena-turbo-stars`) | `cats` (36; $1.79–89.47) | 36 offres; 36 InStock / 0 OutOfStock; $1.93–$96.87 |
| Yalla Ludo (`yalla-ludo`) | `yalla_ludo` (27; $1.87–1,137.04) | 14 offres; 14 InStock / 0 OutOfStock; $2.05–$512.49 |
| Heartopia (`heartopia`) | `heartopia` (19; $0.44–93.27) | 13 offres; 13 InStock / 0 OutOfStock; $0.47–$101.03 |
| Roblox (`roblox`) | — | 18 offres; 9 InStock / 9 OutOfStock; $5.73–$534.68 |

---

## Annexe D — Sources consultées

- G2Bulk : `https://g2bulk.com/docs`, `https://g2bulk.com/openapi.json` (spécification OpenAPI complète), `https://g2bulk.com/prices.json`, `https://g2bulk.com/llms-full.txt`, pages `webhook-events/top-up-order-finished`, `webhooks`, `game-top-up/place-game-order`, `game-top-up/get-game-order-status`, `payment-methods`, `delivery-and-refunds`, `how-it-works` ; API live `https://api.g2bulk.com/v1/...`.
- Shop2Topup : `https://shop2topup.com/en/reseller-api/docs` et sous-pages catalog, player validation, orders, account/auth, error codes ; `https://shop2topup.com/en/resellers` ; storefront `https://shop2topup.com/en/shop/<jeu>` ; tentative API non authentifiée `https://shop2topup.com/api/endpoints/v1/...`.
- Staoky : `src/integrations/s2u/{client,types,errors,index}.ts`, `src/services/{catalog,delivery,shop2topup-webhook,player-verification}.service.ts`, `src/catalog/allowed.ts`, `src/db/schema.ts`, `src/env.ts`, `docs/OPERATIONS.md`, `.env.example` (noms uniquement pour les clés).
