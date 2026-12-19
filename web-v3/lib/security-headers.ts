/**
 * Security headers for the storefront, applied by `next.config.ts`.
 *
 * The CSP has to live with Next's inline bootstrap: the App Router injects
 * `<script>self.__next_f.push(...)</script>` into every page it renders, so a
 * policy without `'unsafe-inline'` (or a per-request nonce) would block the app.
 * A nonce CSP is only possible with dynamic rendering, which would drop the
 * prerendered catalogue this site depends on (see lib/api.ts). The trade-off and
 * its upgrade path are recorded in docs/security/STAOKY_SECURITY_REMEDIATION.md.
 */
export interface SecurityHeaderOptions {
  isDevelopment: boolean;
  /** Public API origin the browser calls (NEXT_PUBLIC_API_URL). */
  apiUrl: string;
}

function originOf(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return value.replace(/\/+$/, '');
  }
}

export function contentSecurityPolicy({ isDevelopment, apiUrl }: SecurityHeaderOptions): string {
  const apiOrigin = originOf(apiUrl);
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    // React attaches handlers with addEventListener; no inline handler attributes.
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    // Resolved game artwork lives on IGDB's image CDN; the brand strip hotlinks
    // Brandfetch's Logo API; the rest is local.
    "img-src 'self' data: blob: https://images.igdb.com https://cdn.brandfetch.io",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin}`,
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDevelopment ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function securityHeaders(options: SecurityHeaderOptions): { key: string; value: string }[] {
  return [
    { key: 'Content-Security-Policy', value: contentSecurityPolicy(options) },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'geolocation=(), microphone=(), camera=(), payment=()' },
    ...(options.isDevelopment
      ? []
      : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]),
  ];
}