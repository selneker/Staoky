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
| `/` | hero, comparison table, six features, price estimator, categories, order demo, final CTA, FAQ |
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
`collection-mcp-guide` variant, the destructive `primary-pill--danger` variant and
the order-scene CTA) uses the shadcnspace hero-01 button: a compact 40 px pill
(38 px for the small contexts) with a circular badge holding an arrow. On hover the
badge slides to the other end and turns 45°, the label slides the opposite way.
The badge is drawn in CSS (`::after`) so the markup only carries the label; the
arrow file swaps with the theme because the badge is canvas-coloured. Geometry
comes from the `--pill-*` tokens, so the header CTA, the filters, the segmented
controls, the auth form and the account links share one language.

## Comparison table

The home comparison follows the uiarc `comparison-table` block: ARIA table roles
over a CSS grid, a frosted header pinned at 80 px under the site header, a
tinted band behind the Staoky column, four grouped sections, check / partial /
dash marks with hidden text equivalents and a legend, a "Seulement les
différences" switch that filters with a polite live region, and a CTA in the
column's foot. Below 640 px of block width it stacks to Staoky plus one
competitor, chosen from a picker, and moves the CTA below the table. Competitor
columns are generic categories; the values are illustrative copy to be checked
before publishing.

## Hero

Measured on **mobbin.com** (2026-12-18, at 390 / 768 / 1024 / 1440 / 1920 px)
and rebuilt with Staoky's tokens: `components/Hero.tsx` (a server component),
`components/HeroGlyph.tsx` (its one client island) and the hero block of
`app/globals.css`.

- **Title**: two explicit lines in Geist Sans, line-height 1, 80 / 60 / 44 px
  (lg / md / sm). Below 768 px the size follows the column
  (`100cqi / --hero-title-fit`; 11.9 em is the longest line plus a 2 % margin),
  so a line never wraps. Weight 625: Mobbin sets 652 in Saans, and both draw a
  10 px stem at 80 px. Tracking −0.02em gives the 8 px letter gap measured on
  Mobbin.
- **Marks**: each line holds the games' icons stacked in one square (radius
  30 %, hairline inset). The two marks take turns, one change every 2.1 s,
  cross-faded with a blur and a 0.78 scale; a click turns to the next one.
  They are `aria-hidden`: the heading still reads "Rechargez vos jeux en
  quelques secondes" and carries no link.
- **Subtitle**: 20/26 px, weight 440, `--secondary`, two sentences with a
  `<br>` shown from 768 px.
- **Action**: one 44 px `.primary-pill` ("Voir les jeux"), the rating beside it
  only when the API returns reviews.
- **Showcase**: a tinted well (radius 32) and a sheet (radius 20, canvas
  colour) with the ten games the API lists first — cover, name, genre — under
  the real count line. Five columns from 1024 px, a snap rail below; under
  768 px the well runs edge to edge and the sheet leaves the page on the
  right. Its top sits where Mobbin's does at every breakpoint (776 px at
  1440 × 900, 720 px at 390 × 844).
- **Motion**: Mobbin's entrance (lines 500 ms at 0 and 60 ms, subtitle and
  action at 180 ms, sheet at 700 ms, well at 1350 ms, the marks opening at
  1400 ms), all off under `prefers-reduced-motion`, which also stops the
  marks from turning.
- **Images**: the hero asks IGDB for the rendition its slots need
  (`cardCover` and `markImage` in `lib/catalogue.ts`): a 180 px square for a
  mark, a 940 × 529 crop for a card. Measured on two covers, 411 KB → 133 KB
  and 153 KB → 78 KB. IGDB's `screenshot` renditions centre-crop to 16:9,
  where `t_1080p` keeps the whole artwork.

## Navigation

The header is three separate things, with no overlap between them: the brand on
the left, the **bottom bar** in the middle, the account action on the right.

- **Middle** — the designbookmark *bottom bar* (`components/BottomBar.tsx`),
  rebuilt in React with its springs: the label width opens and closes at
  300/26, the icon squashes to 0.72 and pops back at 520/14, and the highlight
  follows the selected tab's live box at 340/28. Tabs: Accueil, Jeux, Suivi,
  Tarifs (`/plans`). The FAQ leaves the bar but stays on the home page and is
  linked from the footer (`/#faq`).
  Arrow keys, Home/End and a roving tabindex are added on top of the demo.
- **Left** — the Staoky mark, linking home.
- **Right** — the theme toggle and the account action. No account yet, so it
  reads **Se connecter** and points at `/sign-in`; once a session exists it should
  switch to the account entry.
- **Pricing lives in the bar.** `Tarifs` points at `/plans`, which is also
  reached from the account (`Gérer la formule`); it is listed once in the bar
  and nowhere else.

Responsive: under 700 px the account action becomes an icon button, under 520 px
the brand goes, under 480 px the bar drops labels (icons only, 38 px slots) and
under 360 px the theme toggle goes. Measured at 320, 390, 480, 520, 700, 900 and
1024 with no overlap between the bar, the brand and the utilities.

## Commands

```bash
npm install
npm run dev        # http://localhost:3001
npm run typecheck  # tsc --noEmit
npm run build
npm run start      # http://localhost:3001
```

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
