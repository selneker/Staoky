# Staoky — web v3

Third attempt at the Staoky storefront. The layout, component grammar and visual
system are copied from **stylemoth.com** (scraped, measured, not guessed); the
content is Staoky's.

## What is in here

- **Structure, per page**: header (sticky, 80 px: the GooeyMenu trigger on the
  left, theme toggle and account pill on the right) → hero
  (badge, H1, paragraph, two CTAs, count, marquee of cards, contact row) → section
  heading (tag pill + 36 px title + description) → tray/grid sections → FAQ → footer
  card.
- **Tokens**: every colour, size, radius and spacing value in `app/globals.css` was
  measured on stylemoth.com at 1440 px and 390 px (computed styles + its real CSS),
  then transcribed. No generic scale was invented.
- **Font**: Inter Variable, self-hosted (`public/fonts/inter-latin-wght.woff2`,
  weights 100–900), declared once in `app/layout.tsx` through `next/font/local`.

## Routes

| Route | Content |
| --- | --- |
| `/` | hero, comparison table, six features, price estimator, categories, order demo, final CTA, FAQ |
| `/games` | catalogue with family filter |
| `/games/[code]` | one game, its packs, three-step explainer, other games, FAQ |
| `/plans` | three subscriptions, a break-even example, FAQ |
| `/sign-in` | phone → code simulation (no SMS, nothing stored) |
| `/account` | subscription, receipts, support, order history |
| `/orders/[id]` | timeline, receipt, support block |
| `/legal` | terms, payment, data, trademarks, contact |

All data is local (`data/catalog.ts`); there is no API call and no payment
integration.

## The CTA

Every button-shaped call to action (`.primary-pill`, plus the secondary
`collection-mcp-guide` variant and the order-scene CTA) uses the shadcnspace
hero-01 button: a 44 px pill with a circular badge holding an arrow. On hover the
badge slides to the other end and turns 45°, the label slides the opposite way.
The badge is drawn in CSS (`::after`) so the markup only carries the label; the
arrow file swaps with the theme because the badge is canvas-coloured. Size comes
from `--cta-h`, so the header pill is 36 px and the hero CTA 48 px from the same
rules.

## Comparison table

The home comparison follows the uiarc `comparison-table` block: ARIA table roles
over a CSS grid, a frosted header pinned at 80 px (the site header height), a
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

The header nav is the EasyUI **GooeyMenu** (`components/GooeyMenu.tsx`), rebuilt
from the registry source in plain CSS instead of Tailwind: a trigger that opens a
spring-driven panel, options rising in a stagger, arrow-key navigation over a
`listbox`, outside click and Escape to close, `aria-expanded`, `aria-controls`,
`aria-activedescendant` and `aria-selected` wired up. `framer-motion` is the one
runtime dependency it needs (`useReducedMotion` skips the springs).

Two deliberate departures from the registry item:

- **No shadcn CLI.** This app has no `components.json` and no Tailwind; running
  `npx shadcn@latest add` would have scaffolded both and rewritten the config. The
  component was ported instead, keeping its API and behaviour.
- **No pill around the brand.** The trigger is transparent (no background, only a
  hover tint). The open panel keeps a light frosted sheet, because transparent
  rows over the page heading were unreadable; drop `.gooey-list`'s background and
  shadow to make it fully see-through. The metaball surface was left out: with no
  filled shapes there is nothing for the filter to fuse.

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
