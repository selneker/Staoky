# Staoky — web v3

Third attempt at the Staoky storefront. The layout, component grammar and visual
system are copied from **stylemoth.com** (scraped, measured, not guessed); the
content is Staoky's.

## What is in here

- **Structure, per page**: header (sticky, 40 px bar inside an 80 px block) → hero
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
