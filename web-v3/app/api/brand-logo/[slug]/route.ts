import { NextResponse } from 'next/server';
import { BRAND_GAMES } from '@/lib/brand-logos';

/**
 * Brandfetch's Brand API is called from the Worker at runtime: the key is a
 * Cloudflare environment variable. The logo bytes are proxied (the CDN refuses
 * bare hotlinks) and kept in the isolate's memory so a strip costs one Brand
 * API request per brand, not one per visitor.
 */
export const dynamic = 'force-dynamic';

interface LogoFormat {
  format: string;
  src: string;
}

interface BrandLogo {
  type: string;
  theme: string;
  formats?: LogoFormat[];
}

interface BrandResponse {
  logo?: string;
  logos?: BrandLogo[];
}

interface Asset {
  body: ArrayBuffer;
  type: string;
}

const DOMAINS = new Map(BRAND_GAMES.map((game) => [game.slug, game.domain]));
const ASSETS = new Map<string, Promise<Asset | null>>();

function brandUrl(src: string): string | null {
  try {
    const url = new URL(src);
    return url.protocol === 'https:' && (url.hostname === 'brandfetch.io' || url.hostname.endsWith('.brandfetch.io'))
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

async function download(domain: string, key: string): Promise<Asset | null> {
  const brand = await fetch(`https://api.brandfetch.io/v2/brands/domain/${encodeURIComponent(domain)}`, {
    headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
    cache: 'no-store',
  });
  if (!brand.ok) {
    console.warn('[brandfetch] brand', domain, brand.status, brand.headers.get('x-bf-error') ?? '');
  } else {
    const data = (await brand.json()) as BrandResponse;
    const logos = data.logos ?? [];
    const logo = logos.find((entry) => entry.type === 'logo' && entry.theme === 'light') ?? logos.find((entry) => entry.type === 'logo');
    const format = logo?.formats?.find((entry) => entry.format === 'svg') ?? logo?.formats?.[0];
    const src = brandUrl(format?.src ?? data.logo ?? '');
    if (src) {
      const image = await fetch(src, { cache: 'no-store' });
      const type = image.headers.get('content-type') ?? '';
      if (image.ok && type.startsWith('image/')) return { body: await image.arrayBuffer(), type };
      console.warn('[brandfetch] file', domain, image.status, type);
    } else {
      console.warn('[brandfetch] no logo file', domain);
    }
  }

  // The Logo API is the public client-ID path; if the configured value is a
  // client ID rather than an API key, this is the one that works.
  const clientId = process.env.BRANDFETCH_CLIENT_ID?.trim() || key;
  const logoApi = await fetch(
    `https://cdn.brandfetch.io/domain/${encodeURIComponent(domain)}?c=${encodeURIComponent(clientId)}`,
    { cache: 'no-store' },
  );
  const type = logoApi.headers.get('content-type') ?? '';
  if (!logoApi.ok || !type.startsWith('image/')) {
    console.warn('[brandfetch] logo api', domain, logoApi.status, type);
    return null;
  }
  return { body: await logoApi.arrayBuffer(), type };
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const domain = DOMAINS.get(slug);
  if (!domain) return new NextResponse(null, { status: 404 });

  const key = process.env.BRANDFETCH_API_KEY?.trim();
  if (!key) return new NextResponse(null, { status: 503, headers: { 'cache-control': 'no-store' } });

  let asset = ASSETS.get(slug);
  if (!asset) {
    asset = download(domain, key);
    ASSETS.set(slug, asset);
  }

  const logo = await asset;
  if (!logo) return new NextResponse(null, { status: 502, headers: { 'cache-control': 'no-store' } });
  return new NextResponse(logo.body, {
    headers: {
      'content-type': logo.type,
      'cache-control': 'public, max-age=31536000, immutable',
    },
  });
}