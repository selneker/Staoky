import { NextResponse } from 'next/server';
import { BRAND_GAMES } from '@/lib/brand-logos';

/**
 * Brandfetch has two credentials. The public client ID is the one the Logo API
 * wants for an image in the browser; the API key is the server fallback for a
 * Brand API response with downloadable files. The client ID path is a redirect,
 * not a proxy: Brandfetch requires its images to be hotlinked.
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

async function file(domain: string, key: string): Promise<Asset | null> {
  const brand = await fetch(`https://api.brandfetch.io/v2/brands/domain/${encodeURIComponent(domain)}`, {
    headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
    cache: 'no-store',
  });
  if (!brand.ok) {
    console.warn('[brandfetch] brand', domain, brand.status, brand.headers.get('x-bf-error') ?? '');
    return null;
  }

  const data = (await brand.json()) as BrandResponse;
  const logos = data.logos ?? [];
  const logo = logos.find((entry) => entry.type === 'logo' && entry.theme === 'light') ?? logos.find((entry) => entry.type === 'logo');
  const format = logo?.formats?.find((entry) => entry.format === 'svg') ?? logo?.formats?.[0];
  const src = brandUrl(format?.src ?? data.logo ?? '');
  if (!src) {
    console.warn('[brandfetch] no logo file', domain);
    return null;
  }

  const image = await fetch(src, { cache: 'no-store' });
  const type = image.headers.get('content-type') ?? '';
  if (!image.ok || !type.startsWith('image/')) {
    console.warn('[brandfetch] file', domain, image.status, type);
    return null;
  }
  return { body: await image.arrayBuffer(), type };
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const domain = DOMAINS.get(slug);
  if (!domain) return new NextResponse(null, { status: 404 });

  const clientId = process.env.BRANDFETCH_CLIENT_ID?.trim();
  if (clientId) {
    // The Logo API refuses a request without its public client ID and asks to
    // be hotlinked; the browser is the one loading the image.
    return NextResponse.redirect(
      `https://cdn.brandfetch.io/domain/${encodeURIComponent(domain)}/h/56/theme/light/fallback/404/logo?c=${encodeURIComponent(clientId)}`,
      { headers: { 'cache-control': 'public, max-age=86400' } },
    );
  }

  const key = process.env.BRANDFETCH_API_KEY?.trim();
  if (!key) return new NextResponse(null, { status: 503, headers: { 'cache-control': 'no-store' } });

  let asset = ASSETS.get(slug);
  if (!asset) {
    asset = file(domain, key);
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