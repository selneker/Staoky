/**
 * Local Google OAuth 2.0 test double for the E2E harness only.
 *
 * It implements the three endpoints the Worker calls (authorize, token, JWKS)
 * and signs a real RS256 ID token with a throwaway key. The Worker still runs
 * the full authorization-code flow and validates the token itself; only
 * Google's servers are replaced, and only when GOOGLE_*_URL point here.
 */
import http from 'node:http';

const PORT = Number(process.env.GOOGLE_MOCK_PORT ?? 8790);
const CLIENT_ID = process.env.GOOGLE_MOCK_CLIENT_ID ?? 'staoky-e2e-client';
const KID = 'staoky-e2e-key';

const pair = await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  },
  true,
  ['sign', 'verify'],
);
const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);

let scenario = {
  mode: 'new',
  email: 'e2e.google.new@example.test',
  sub: 'google-e2e-new',
  name: 'Google E2E',
};

function base64Url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

function jsonPart(value) {
  return base64Url(new TextEncoder().encode(JSON.stringify(value)));
}

async function idToken(now) {
  const header = jsonPart({ alg: 'RS256', kid: KID, typ: 'JWT' });
  const payload = jsonPart({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: scenario.sub,
    email: scenario.email,
    email_verified: true,
    name: scenario.name,
    iat: now,
    exp: now + 3600,
  });
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    pair.privateKey,
    new TextEncoder().encode(`${header}.${payload}`),
  );
  return `${header}.${payload}.${base64Url(new Uint8Array(signature))}`;
}

function send(response, status, body, headers = {}) {
  response.writeHead(status, { 'content-type': 'application/json', ...headers });
  response.end(JSON.stringify(body));
}

function readBody(request) {
  return new Promise((resolve) => {
    let body = '';
    request.on('data', (chunk) => {
      body += chunk;
    });
    request.on('end', () => resolve(body));
  });
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', `http://localhost:${PORT}`);

  if (url.pathname === '/health') return send(response, 200, { status: 'ok' });

  if (url.pathname === '/control' && request.method === 'POST') {
    const body = JSON.parse((await readBody(request)) || '{}');
    scenario = { ...scenario, ...body };
    return send(response, 200, scenario);
  }

  if (url.pathname === '/authorize') {
    if (url.searchParams.get('client_id') !== CLIENT_ID) {
      return send(response, 400, { error: 'invalid_client' });
    }
    const redirectUri = url.searchParams.get('redirect_uri');
    const state = url.searchParams.get('state');
    if (!redirectUri || !state) return send(response, 400, { error: 'invalid_request' });

    const target = new URL(redirectUri);
    if (scenario.mode === 'cancel') target.searchParams.set('error', 'access_denied');
    else {
      target.searchParams.set('code', `e2e-${scenario.mode}-${Date.now()}`);
      target.searchParams.set('scope', 'openid email profile');
    }
    target.searchParams.set('state', state);
    response.writeHead(302, { location: target.toString() });
    return response.end();
  }

  if (url.pathname === '/token' && request.method === 'POST') {
    const body = new URLSearchParams(await readBody(request));
    if (
      body.get('client_id') !== CLIENT_ID ||
      body.get('client_secret') !== (process.env.GOOGLE_MOCK_CLIENT_SECRET ?? 'e2e-secret') ||
      body.get('grant_type') !== 'authorization_code'
    ) {
      return send(response, 400, { error: 'invalid_grant' });
    }
    if (scenario.mode === 'failure' || scenario.mode === 'cancel') {
      return send(response, 400, { error: 'invalid_grant' });
    }
    const now = Math.floor(Date.now() / 1000);
    return send(response, 200, { id_token: await idToken(now), expires_in: 3600, token_type: 'Bearer' });
  }

  if (url.pathname === '/jwks') {
    return send(response, 200, {
      keys: [{ ...publicJwk, kid: KID, alg: 'RS256', use: 'sig' }],
    });
  }

  return send(response, 404, { error: 'not_found' });
});

server.listen(PORT, () => {
  console.log(`Google mock listening on http://localhost:${PORT}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}