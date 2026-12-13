// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';

// `import.meta.env.PUBLIC_API_BASE_URL` is replaced by Vite at build time, so a
// missing variable would ship a bundle pointing at localhost and a CSP that blocks
// the API. Warn loudly on a build; dev keeps the default.
if (process.argv.includes('build') && !process.env.PUBLIC_API_BASE_URL) {
  console.warn(
    'PUBLIC_API_BASE_URL is not set: this build talks to http://localhost:8787 and cannot be deployed.',
  );
}

// The API's CORS_ORIGINS and APP_BASE_URL (wrangler.jsonc) name port 3000: the port is fixed.
export default defineConfig({
  site: process.env.PUBLIC_SITE_URL ?? 'https://staoky.fondeo.store',
  output: 'server',
  // The shop never uses Astro sessions (auth lives on the API): without this the
  // adapter provisions a KV namespace named SESSION on every deploy.
  session: false,
  adapter: cloudflare(),
  integrations: [react()],
  server: { port: 3000, host: 'localhost' },
  devToolbar: { enabled: false },
});
