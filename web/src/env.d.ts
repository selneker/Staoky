/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** API origin, without a trailing slash. A Worker variable in production, inlined at build for islands. */
  readonly PUBLIC_API_BASE_URL?: string;
}
