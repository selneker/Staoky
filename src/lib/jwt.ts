import { AppError } from './errors';
import { base64UrlDecode, base64UrlEncode, hmacSha256Hex, timingSafeEqual, utf8 } from './crypto';

export interface JwtClaims {
  sub: string;
  typ: 'access';
  aud: 'customer' | 'admin';
  iat: number;
  exp: number;
  jti: string;
}

const HEADER = base64UrlEncode(utf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
const ISSUER = 'gasy-topup';

export async function signAccessToken(input: {
  subject: string;
  audience: 'customer' | 'admin';
  secret: string;
  ttlSeconds: number;
  now?: number;
}): Promise<{ token: string; expiresAt: Date }> {
  const issuedAt = Math.floor((input.now ?? Date.now()) / 1000);
  const claims = {
    sub: input.subject,
    typ: 'access',
    aud: input.audience,
    iss: ISSUER,
    iat: issuedAt,
    exp: issuedAt + input.ttlSeconds,
    jti: base64UrlEncode(crypto.getRandomValues(new Uint8Array(9))),
  };
  const payload = base64UrlEncode(utf8(JSON.stringify(claims)));
  const signature = base64UrlEncode(hexToBytes(await hmacSha256Hex(input.secret, `${HEADER}.${payload}`)));
  return {
    token: `${HEADER}.${payload}.${signature}`,
    expiresAt: new Date(claims.exp * 1000),
  };
}

export async function verifyAccessToken(
  token: string,
  secret: string,
  expectedAudience: 'customer' | 'admin',
): Promise<JwtClaims> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new AppError('UNAUTHENTICATED', 'Malformed token');
  const [header, payload, signature] = parts as [string, string, string];

  const expected = base64UrlEncode(hexToBytes(await hmacSha256Hex(secret, `${header}.${payload}`)));
  if (!(await timingSafeEqual(signature, expected))) throw new AppError('UNAUTHENTICATED', 'Invalid token signature');

  let claims: JwtClaims;
  try {
    claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload))) as JwtClaims;
  } catch {
    throw new AppError('UNAUTHENTICATED', 'Malformed token payload');
  }

  const now = Math.floor(Date.now() / 1000);
  if (claims.typ !== 'access' || claims.aud !== expectedAudience) {
    throw new AppError('UNAUTHENTICATED', 'Invalid token');
  }
  if (typeof claims.exp !== 'number' || claims.exp <= now) throw new AppError('UNAUTHENTICATED', 'Token expired');
  if (typeof claims.sub !== 'string' || claims.sub.length === 0) throw new AppError('UNAUTHENTICATED', 'Invalid token');
  return claims;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
