import type { NextConfig } from 'next';
import path from 'node:path';
import { securityHeaders } from './lib/security-headers';

const securityHeaderValues = securityHeaders({
  isDevelopment: process.env.NODE_ENV === 'development',
  apiUrl:
    process.env.NEXT_PUBLIC_API_URL ??
    (process.env.NODE_ENV === 'development' ? 'https://api.staoky.fondeo.store' : 'http://localhost:8787'),
});

const nextConfig: NextConfig = {
  reactStrictMode: true,
  outputFileTracingRoot: path.join(__dirname),
  async headers() {
    return [{ source: '/(.*)', headers: securityHeaderValues }];
  },
};

export default nextConfig;