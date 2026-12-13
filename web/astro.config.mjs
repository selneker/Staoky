// @ts-check
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import react from '@astrojs/react';

// The API's CORS_ORIGINS and APP_BASE_URL (wrangler.jsonc) name port 3000: the port is fixed.
export default defineConfig({
  site: process.env.PUBLIC_SITE_URL ?? 'https://staoky.fondeo.store',
  output: 'server',
  adapter: cloudflare(),
  integrations: [react()],
  server: { port: 3000, host: 'localhost' },
  devToolbar: { enabled: false },
});
