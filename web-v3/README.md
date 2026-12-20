# Staoky — web v3

Third attempt at the Staoky storefront. The layout, component grammar and visual
system are copied from **stylemoth.com** (scraped, measured, not guessed); the
content is Staoky's.

## What is in here

- **Structure, per page**: header (sticky, 80 px, no background — only a
  backdrop blur: brand on the left, BottomBar in the centre, theme toggle and
  account pill on the right) → hero
  (title with turning game marks, subtitle, CTA, catalogue sheet) → section
  heading (tag pill + 36 px title + description) → tray/grid sections → FAQ → footer
  card.
- **Tokens**: every colour, size, radius and spacing value in `app/globals.css` was
  measured on stylemoth.com at 1440 px and 390 px (computed styles + its real CSS),
  then transcribed. No generic scale was invented.
- **Font**: the official Geist family through the `geist` package and
  `next/font/local` (self-hosted): Geist Sans for the UI, Geist Mono for
  identifiers and references, Geist Serif for the page titles (`h1`). The home
  hero title is the exception: it is set in Geist Sans, as measured on Mobbin.
  Geist Pixel is decorative only and is not loaded.

## Routes

| Route | Content |
| --- | --- |
| `/` | hero, game rail, six details, price estimator, game families, order demo, reviews, final CTA, FAQ |
| `/games` | catalogue with family filter |
| `/games/[code]` | one game, its packs, three-step explainer, other games, FAQ |
| `/plans` | pricing: three plans, plan comparison table, break-even example, FAQ |
| `/sign-in` | phone → code simulation (no SMS, nothing stored) |
| `/account` | subscription, receipts, support, order history |
| `/orders/[id]` | timeline, receipt, support block |
| `/legal` | terms, payment, data, trademarks, contact |

All data is local (`data/catalog.ts`); there is no API call and no payment
integration.

## The CTA

Every button-shaped call to action (`.primary-pill`, plus the secondary
`collection-mcp-guide` variant and the destructive `primary-pill--danger`
variant) uses the shadcnspace hero-01 button: a compact 40 px pill
(38 px for the small contexts) with a circular badge holding an arrow. On hover the
badge slides to the other end and turns 45°, the label slides the opposite way.
The badge is drawn in CSS (`::after`) so the markup only carries the label; the
arrow file swaps with the theme because the badge is canvas-coloured. Geometry
comes from the `--pill-*` tokens, so the header CTA, the filters, the segmented
controls, the auth form and the account links share one language.

## Comparison table

The plan comparison on `/plans` follows the uiarc `comparison-table` block: ARIA table roles
over a CSS grid, a frosted header pinned at 80 px under the site header, a
tinted band behind the Staoky column, four grouped sections, check / partial /
dash marks with hidden text equivalents and a legend, a "Seulement les
différences" switch that filters with a polite live region, and a CTA in the
column's foot. Below 640 px of block width it stacks to Staoky plus one
competitor, chosen from a picker, and moves the CTA below the table. Competitor
columns are generic categories; the values are illustrative copy to be checked
before publishing.

## Hero

Measured on **mobbin.com** (2026-12-19, at 390 / 768 / 1024 / 1440 / 1920 px)
and rebuilt with Staoky's tokens: `components/Hero.tsx` (a server component),
`components/HeroGlyph.tsx` (its one client island) and the hero block of
`app/globals.css`.

- **Title**: three explicit lines in Geist Sans, line-height 1, 80 px from
  1200 px and 60 px from 768 px. Below 768 px the size follows the column
  (`100cqi / 9.5`, 36.8 px at 390 px) and the hero keeps Mobbin's 20 px gutter,
  so a line never wraps. Weight 625 (Mobbin sets 652 in Saans; both draw a
  10 px stem at 80 px), tracking −0.6 px at 80 px and −0.4 px at 60 px. The
  copy runs "Vos jeux [mark] ici / rechargés [mark] vite / en toute [mark]
  sécurité.", three lines centred in Mobbin's 240 px block at 1440 px.
- **Marks**: one mark per line (68 px at 80 px, 0.85em, radius 30 %, hairline
  inset), its games' icons stacked in the square. The three marks take turns
  so one changes every 2.1 s, cross-faded with a blur and a 0.78 scale; a click
  turns to the next one. They are `aria-hidden`: the heading still reads "Vos
  jeux ici rechargés vite en toute sécurité." and carries no link.
- **Subtitle**: 20/26 px, weight 440, `--secondary`, two sentences over two
  lines from 768 px: "Diamants, UC, CP et gemmes sur votre compte." / "Orange
  Money ou MVola, sans carte bancaire."
- **Actions**: Mobbin's pair of 44 px pills, 16/600 with 0.2 px tracking, 16 px
  side padding and an 8 px gap: a filled black **Commencer** pill (`/sign-in`)
  and a translucent grey **Nos offres** pill with a 20 px arrow (`/plans`).
- **Showcase**: a tinted well (radius 32) and a sheet (radius 20, canvas
  colour) with the ten games the API lists first — cover, name, genre — under
  the real count line. Five columns from 1024 px, a snap rail below. From
  1200 px the well spans 12 of Mobbin's 16 grid columns plus a 40 px pad each
  side (1125 px at 1440 px, capped at 1341 px from 1728 px); from 768 to
  1199 px it keeps a 20 px outer margin with the sheet 40 px in; under 768 px
  it runs edge to edge with the sheet starting 20 px in, 24 px down and
  150 % + 30 px wide. Its top sits where Mobbin's does at every breakpoint
  (776 px at 1440 × 900, 720 px at 390 × 844).
- **Motion**: Mobbin's entrance (lines 500 ms at 0 and 60 ms, subtitle and
  action at 180 ms, sheet at 700 ms, well at 1350 ms, the marks opening at
  1400 ms), all off under `prefers-reduced-motion`, which also stops the
  marks from turning.
- **Images**: the hero asks IGDB for the rendition its slots need
  (`cardCover` and `markImage` in `lib/catalogue.ts`): a 180 px square for a
  mark, a 940 × 529 crop for a card. Measured on two covers, 411 KB → 133 KB
  and 153 KB → 78 KB. IGDB's `screenshot` renditions centre-crop to 16:9,
  where `t_1080p` keeps the whole artwork.

## Home sections

Measured on **mobbin.com** (2026-12-19, with Firecrawl and Playwright at 390 and
1440 px) and rebuilt with Staoky's tokens in the `home` block of
`app/globals.css`. Each content section is a full-width band (`.mb-band`, 20 px
from the page edges, measured through `.homepage` as a query container) holding
a 1045 px column (`.mb-wrap`). Vertical rhythm 160 px, 80 px below 768 px.

- **Game logos** (`TrustedBrands.tsx`): the grey brand row directly under the
  hero, on Mobbin's 80 px padding and 40 px label gap. The label is 14/20 px at
  456 in `--secondary`; five 28 px marks sit on a 48 px gap from 1200 px, four
  or three stay on 24 px marks below 768 px. The set turns every three seconds
  (a 70 ms stagger, a 600 ms fade with a 20 px rise and a 4 px blur); it starts
  after 500 ms in view and stays still under `prefers-reduced-motion`. The
  marks are the games' real logos, served by `/api/brand-logo/[slug]`: the
  public `BRANDFETCH_CLIENT_ID` hotlinks Brandfetch's Logo API, while
  `BRANDFETCH_API_KEY` is the server fallback through the Brand API, cached per
  isolate. The strip greys both with a CSS filter. If neither credential is
  configured, or Brandfetch has no logo, the game name is shown instead.
- **Title**: 44/48 px, weight 625, −0.4 px (32/36 px, no tracking, below
  768 px); the closing call is 60/60 px. Centre or left as on Mobbin, with no
  tag or description under it.
- **Statement** (`mb-editorial`): the problem/solution block from Mobbin, on
  the full-width 16-column page grid. The copy sits in columns 3–12 at 1440 px
  (2–12 from 1200 px, 3–10 once the 1728 px frame caps), left-aligned, with a
  44 px gap between the ink heading and the grey paragraph. Both use 44/48 px
  at weight 625 and −0.4 px; below 768 px they drop to 32/36 px with no
  tracking, the explicit line breaks turn off, and the section padding goes
  from 160 px to 120/80 px.
- **Screenshot ticker** (`ProblemGallery.tsx`): directly under the statement,
  on Mobbin's "Clean dashboards" strip, with 80 px between the statement copy
  and the heading. The 44/48 px heading (32/36 px below 768 px) sits in
  columns 3–12 at 1440 px (2–12 from 1200 px) with a 40 px sparkle (32 px on
  a phone, 16/12 px before the text) and a blinking caret. Every three
  seconds it types the next game family and the eight cards swap to that
  family's games: the outgoing screen rises 16 px, blurs 4 px and fades over
  600 ms while the next one follows from below. The row drifts left at about
  40 px/s (91 s per copy, two copies for the loop) with 20 px between cards:
  four web cards 576 × 384 (464 × 308 on a phone) and four phone cards
  304 × 384 (208 × 308), radius 32, on the 6 % wash. Inside a card the web
  screen sits at 32/32 and 512 × 320 (24/24 and 416 × 260 on a phone, radius
  8), the phone screen at 32/32 and 240 × 520 (24/24 and 160 × 347) clipped
  by the card, and the 63 px game mark (56 px on a phone, radius 30 %) at
  20/20 (18/18). Cards link to the game, the row pauses on hover and focus,
  and it stays still out of view and under `prefers-reduced-motion`. It
  replaces the Estimator band ("Le total avant de payer."); `Estimator.tsx`
  stays in `components/` for a later placement.
- **Library grid** (`LibraryGrid.tsx`): Mobbin's "One library for all your
  needs", centred two lines at 44/48 px (32/36 px below 768 px), 80 px above
  a 3 × 2 grid of 335 × 330 cards (2 × 3 from 768 px, 1 × 6 below, 20 px
  gutter on a phone) on the 6 % wash, radius 24, a 20/26 px title 24 px from
  the top. Each card holds one scene built from the catalogue: three fanned
  game marks (80 px, −12°/0°/12°), a catalogue window with six key-art tiles
  and its sheet, a 160 × 347 game page clipped by the card, the plan stack
  (Régulier, 9 000 Ar, "Populaire"), the payment sheet (Orange Money,
  MVola, Binance monochrome logos) and the ST-4821 order steps. It replaces the
  "Parcourir par famille de jeu." band; `CategoryTiles` is gone.
- **Order demo** (`OrderSection.tsx`, `OrderDemo.tsx`): Mobbin's "Give your AI
  agents access" split, 424 + 108 + 513 px at 1440 px (stacked and centred
  below 1200 px). Left: the 44/48 title, the 44 px pill with its 14 px note
  and the three monochrome payment logos in a 40 px row under the title (80 px
  to the marks): Orange Money and MVola masked from `public/payments/`, Binance
  as a `currentColor` glyph, all in `--ink`. Right: a 513 × 513 card on the 6 % wash (radius 24, 40/64
  padding) running a 15 s loop in code — the ST-4821 question slides in, two
  statuses scan, then five 210 × 455 order screens (pack, paiement, envoi,
  livré, reçu) rise with a 70 ms stagger and hold until the reset. It starts
  in view and stays on the finished order under `prefers-reduced-motion`; the
  old `OrderScene` is no longer on the home page.
- **Reviews** (`Reviews.tsx`): one quoted review at 44/48 with its author at the
  right, the others as white cards. With no stored review the band says so.
- **Surfaces**: `--surface-secondary` (6 %), `--surface-tertiary` (8 %, the
  `.ghost-pill` secondary action: 44 px, 16/600, no badge) and
  `--surface-quaternary` (14 %, hover and an empty star), as measured on
  Mobbin in light mode. The dark values (8 %, 12 %, 20 % white) are Staoky's,
  not measured.
- **Contrast**: every text pair measured by script at 1440 and 390 px passes
  4.5:1 in both themes. The grey marks are one flat ink silhouette at 55 % on
  white and 65 % white in the dark theme, so they keep the same weight as
  Mobbin's #707070 logos.

## Navigation

The header is the bar measured on **mobbin.com** (2026-12-19) and rebuilt with
Staoky's tokens (`components/Header.tsx`):

- **Bar** — sticky, 92 px tall on white at 90 % with a 24 px backdrop blur,
  shrinking to 68 px with a hairline once the page scrolls more than 8 px.
  A 16-column grid (20 px gutter, 1728 px max): the Staoky mark and three
  links (Jeux, Tarifs, Suivi) start at column 3; the theme toggle and
  **Se connecter** end at column 14. Links are 16 px semibold in 44 px hit
  boxes; the theme icon and sign-in share the right edge.
- **Mobile** (below 768 px) — the mark on the left and a 20 px two-line burger
  on the right. Opening it turns the burger into an X, slides in a black
  **Commencer** pill next to it and covers the page below the bar with a
  full-screen sheet: grouped links (Boutique, Compte, Aide) at 20 px semibold,
  a theme toggle and a full-width **Se connecter** pill at the bottom. Escape
  closes it, scroll locks while open, and the desktop breakpoint closes it.
- **Routes** — `Jeux` → `/games`, `Tarifs` → `/plans`, `Suivi` →
  `/orders/ST-4821`, `Se connecter` → `/sign-in`. Auth screens hide the header
  with `body:has(.auth-split) .mob-header`.

## Commands

```bash
npm install
npm run dev        # http://localhost:3001, on the deployed API
npm run typecheck  # tsc --noEmit
npm run build
npm run start      # http://localhost:3001
```

`NEXT_PUBLIC_API_URL` overrides the API the storefront talks to: in
development it defaults to `https://api.staoky.fondeo.store` (there is no local
Worker), and a production build must set it. Public reads are cached in the
prerender only; `next dev` fetches them fresh on every request.

Port 3001: port 3000 belongs to the v1 Astro app, never run both.

## Images

- `public/games/<code>.webp` — the real app icon of each game (384 × 384), taken
  from its Google Play listing and re-encoded to WebP.
- `public/games/art/<code>.webp` — the wide key art used in the hero cards, the
  catalogue and the game banner (1600 × 1000). Scraped from the publisher's own
  page (`og:image`) or the store listing: Garena for Free Fire, Steam's library
  hero for PUBG Mobile, Activision for Call of Duty, the MLBB store listing,
  Konami for eFootball, Supercell for Clash of Clans, HoYoverse for Genshin and
  Roblox for Roblox.
- Both are publisher assets used here as prototyping material. They must be
  replaced by files Staoky has the right to distribute before production.

## Notes

- Light and dark themes: `data-theme="dark"` on `<html>`, set before first paint by a
  small inline script and toggled from the header.
- The quick win rounding: `--secondary` (measured `#73726d`) sits at 4.38:1 on the
  grey surface, so body text on grey uses `--secondary-strong` (`#6b6a65`, 4.93:1).
- Motion is disabled under `prefers-reduced-motion`; the marquees stop.
- This folder intentionally follows the stylemoth copy the task asked for, not the
  repository `DESIGN.md` system used by the v1/v2 apps.
