# Staoky — project rules

These rules add to the global rules (Selneker). On conflict, the stricter rule wins.

## Front end: the design system is `DESIGN.md`

`DESIGN.md` at the repo root **is the Staoky design system** (adopted by Selneker on
2026-12-13; a getdesign.md "DESIGN.md Pro" analysis, so keep its header when copying
it). It binds everything a person sees: the customer storefront, the admin
back-office, any page or HTML email this Worker serves. The repo holds no UI yet
and the mails are plain text, so the rules apply from the first screen on.

- **Only source of tokens.** Colours, type, radius and spacing come from its
  frontmatter and nothing else. A value it lacks (focus ring, success and error
  colours, motion) is defined once, added to `DESIGN.md`, then used.
- **Read it as Staoky's.** The file analyses another site. Keep its tokens,
  components and Do's and Don'ts; its page names and content (model pages,
  Institute, Claude) are patterns to map onto Staoky's surfaces, never copy.
- **Fonts.** Anthropic Sans, Serif and Mono are proprietary: never load or embed
  them, never use the ANTHROP\C wordmark. Substitutes, at the file's sizes, weights
  and line heights: Inter (sans), Source Serif 4 (serif), JetBrains Mono (mono and
  code).
- **Colour lives in the artwork.** Game art carries the saturated colour; the
  chrome stays ivory, oat and ink.
- **Own repository.** When the front end moves to its own repository, copy
  `DESIGN.md` and this section into it.

### Order of authority

1. Accessibility floors from the global rules (contrast, hit area, visible focus,
   reduced motion, component states) win over everything.
2. `DESIGN.md` wins over any skill's taste.
3. The skills decide whatever `DESIGN.md` leaves open.

Pinned by `DESIGN.md`, so never "fixed" as a generic tell: headings at 600 to 700;
a bold sans phrase running into a serif sentence; uppercase tracked mono labels;
pill navigation; the `···` dots row before category and date; `→` and `↓` in button
labels; the single filled `badge-new`; hairlines instead of shadows or boxed list
rows; 28 px pills and tabs and 36 px buttons as visual sizes.

Measured on 2026-12-13 (WCAG contrast):

- Every text-on-background pair its components put together passes 4.5:1; the
  lowest measured is `ink-subtle` on `surface-dark` at 5.04:1.
- `ink-subtle` and `ink-faint` belong to dark bands only (3.47:1 and 2.11:1 on
  `canvas`); `ink-muted` belongs to light surfaces only (2.80:1 on `surface-dark`).
- Hairlines and fill steps sit under 3:1 (`hairline` on `canvas` 1.31:1,
  `surface-strong` on `canvas` 1.19:1). The file defines rest states only, so focus,
  hover, active, error and input boundaries need their own indicator in `ink` or
  `charcoal` at 3:1 or more.
- Controls keep their visual size; on touch the hit area is at least 44×44 px and
  neighbours sit 8 px apart.

### Running a UI task

- **Skills**, read from their `SKILL.md` every time, in this order: `web-design`,
  `ui-ux-pro-max`, `unslop`, `impeccable`, `frontend-design`, then `ponytail`.
- **impeccable.** Run `~/.agents/skills/impeccable/scripts/impeccable context` once
  per session (it loads `DESIGN.md`); read `reference/craft-floor.md` right before
  the first UI edit; run `impeccable detect --json --changed` once when the UI is
  finished. `PRODUCT.md` does not exist yet: the first new screen goes through
  `impeccable init` first. Never regenerate or overwrite `DESIGN.md` without
  Selneker's explicit OK.
- **ui-ux-pro-max.** Query `--domain ux|icons|product|landing` and
  `--stack <stack detected from package.json>`. Never apply or persist its
  `--design-system` output here: on 2026-12-13 it answered "editorial minimal warm
  ivory" with a red and blue palette and "gaming top-up" with violet on near-black,
  both against `DESIGN.md`. Leave "gaming" out of style queries.
- **unslop.** The direction is set: do not re-derive it per screen, and do not stop
  to have it approved (global rule: no waiting). Audit with its nine passes and stop
  at the pinned list above.
- **Questions.** One focused question at most per task (global rule). The visual
  world is chosen: never re-ask it.
- **Mode.** Pick it per surface, as impeccable defines it. Checkout, the sign-in
  code and order status are Operate: precision and restraint.
- **Done means verified.** `playwright-cli` screenshots at 390 px and 1440 px,
  keyboard focus seen, contrast measured by script, detector run. No screenshot, no
  "done".

### Direction for unslop

Derived from the README and `DESIGN.md`; Selneker has not reviewed it, so confirm
it at the first screen.

- **Product.** Gaming top-ups and subscriptions for players in Madagascar, paid by
  Orange Money or MVola and delivered automatically.
- **Character.** Quiet, exact, warm as paper.
- **World.** A printed journal on ivory paper: ink text, oat surfaces, hairline
  rules, near-black bands.
- **Moments.** The artwork slot on cards and in the hero, filled with game art; the
  near-black band that opens or closes a page.
- **Signature.** A short bold sans phrase that runs straight into a serif sentence
  at the same size.

## Web

The front end lives in `web/` (Astro 7 + React islands, CSS Modules, no other
runtime dependency than `motion` for the Snapicon icons). It is part of this
repository until it moves to its own.

- **Commands** (run in `web/`): `npm run dev` (port 3000, fixed: the API's
  `CORS_ORIGINS` names it), `npm run check` (tokens up to date + `tsc`),
  `npm test` (Vitest, one worker), `npm run build`, `npm run preview`.
- **Layout**: `src/styles/` (`tokens.css` is generated from `DESIGN.md` by
  `npm run tokens`, never edited; `base.css` holds the reset), `src/lib/`
  (`api/` the typed client and catalogue reads, `i18n/fr.ts` every string,
  `format.ts`), `src/components/` (presentational React components and the
  vendored Snapicon icons in `icons/`), `src/layouts/`, `src/pages/`,
  `src/middleware.ts` (security headers and CSP), `tests/`.
- **From an `.astro` page**: a React component takes `className=`, not `class=`;
  give it simple props only (strings, numbers, booleans): an element passed as a
  prop is not rendered. A page reads the API on the server and shows
  `InlineError` with `code` and `requestId` when it fails.
- **`/dev/gallery`** shows every component and the image treatment; it answers
  404 in a production build.
- **This machine**: the CPU has no AVX, so `@astrojs/compiler-rs` is pinned to
  0.5.2 in `web/package.json` (`overrides`); 0.5.3 and later crash the build.
- **Screenshots**: `playwright-cli open --config=<cfg>` with
  `{"browser":{"browserName":"chromium"}}`, 390 px and 1440 px, full page.
