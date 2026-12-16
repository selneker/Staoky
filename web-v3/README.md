# Staoky — web v3

Third attempt at the Staoky storefront. The layout, component grammar and visual
system are copied from **stylemoth.com** (scraped, measured, not guessed); the
content is Staoky's.

## What is in here

- **Structure, per page**: header (sticky, 80 px, no background — only a
  backdrop blur: brand on the left, BottomBar in the centre, theme toggle and
  account pill on the right) → hero
  (badge, H1, paragraph, two CTAs, count, marquee of cards, contact row) → section
  heading (tag pill + 36 px title + description) → tray/grid sections → FAQ → footer
  card.
- **Tokens**: every colour, size, radius and spacing value in `app/globals.css` was
  measured on stylemoth.com at 1440 px and 390 px (computed styles + its real CSS),
  then transcribed. No generic scale was invented.
- **Font**: the official Geist family through the `geist` package and
  `next/font/local` (self-hosted): Geist Sans for the UI, Geist Mono for
  identifiers and references, Geist Serif for the single editorial accent in the
  hero. Geist Pixel is decorative only and is not loaded.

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

## Hero strip

The eight games loop in a CSS-keyframe marquee (two copies of the list, one
`aria-hidden` with `tabIndex={-1}`, a mask fading both edges). The pause button
carries `aria-pressed` and a polite live region announces the state; the row also
holds still while something inside it has keyboard focus. Under
`prefers-reduced-motion` the loop stops, the duplicate is dropped and the marks
wrap as a static two-row list. The proof row uses four portrait photos in
`public/avatars/` and five orange stars, on the same figure basis as the rest of
the mock catalogue — **the 4,9/5 and 1 200 recharges are sample figures, not
measured ones**.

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
