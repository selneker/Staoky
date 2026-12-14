/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** API origin, without a trailing slash. Inlined at build time (server and islands): set it before `npm run build`. */
  readonly PUBLIC_API_BASE_URL?: string;
  /** Optional USSD transfer template, see src/lib/order.ts. Unset: the pay button dials the shop number. */
  readonly PUBLIC_ORANGE_MONEY_USSD?: string;
}
