import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, securityHeaders } from '../lib/security-headers';

const production = { isDevelopment: false, apiUrl: 'https://api.staoky.fondeo.store' };

describe('storefront security headers', () => {
  it('sends the full header set in production', () => {
    const headers = Object.fromEntries(securityHeaders(production).map((header) => [header.key, header.value]));

    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['X-Frame-Options']).toBe('DENY');
    expect(headers['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(headers['Permissions-Policy']).toContain('geolocation=()');
    expect(headers['Strict-Transport-Security']).toBe('max-age=31536000; includeSubDomains');
  });

  it('locks the CSP down and allows only the API origin for fetches', () => {
    const csp = contentSecurityPolicy(production);

    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("connect-src 'self' https://api.staoky.fondeo.store");
    expect(csp).toContain("img-src 'self' data: blob: https://images.igdb.com https://cdn.brandfetch.io");
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).not.toContain('unsafe-eval');
  });

  it('relaxes only for the dev server and never sends HSTS there', () => {
    const options = { isDevelopment: true, apiUrl: 'http://localhost:8787' };
    const csp = contentSecurityPolicy(options);
    const headers = Object.fromEntries(securityHeaders(options).map((header) => [header.key, header.value]));

    expect(csp).toContain("'unsafe-eval'");
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(csp).toContain("connect-src 'self' http://localhost:8787");
    expect(headers['Strict-Transport-Security']).toBeUndefined();
  });
});