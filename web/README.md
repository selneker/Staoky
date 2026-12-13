# Staoky web

The customer shop and the private back-office: Astro 7 with React islands,
styled from the `DESIGN.md` tokens (generated into `src/styles/tokens.css`).

```sh
npm install
npm run dev        # http://localhost:3000, API expected at http://localhost:8787
npm run check      # tokens up to date + TypeScript
npm test
npm run build
```

`PUBLIC_API_BASE_URL` sets the API origin and is **baked in at build time**
(default `http://localhost:8787`), in the CSP and in every fetch:

```sh
PUBLIC_API_BASE_URL=https://api.staoky.fondeo.store npm run build
```

A variable set on the Worker at run time is **not** read: `npm run build` warns when
the variable is missing, and the resulting bundle would point at localhost.

Pages: `/` (sign-in hero, plans, how it works, games, FAQ), `/games`,
`/games/[code]` (read-only for now), `/sign-in` and `/legal` (placeholders),
`/dev/gallery` (components and image treatment, development only).
