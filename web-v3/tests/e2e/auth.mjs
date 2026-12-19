/**
 * Playwright E2E harness for the Staoky sign-in experience.
 *
 * Prerequisites (local, never production):
 *   1. `node web-v3/tests/e2e/google-mock.mjs`          (port 8790)
 *   2. `npx wrangler dev --port 8787 ... --var GOOGLE_* = http://localhost:8790/*`
 *      with APP_BASE_URL=http://localhost:3001, CORS_ORIGINS including :3001,
 *      MAIL_PROVIDER=console and MAIL_DEBUG_BODY=true (the harness reads the
 *      OTP from /tmp/opencode/wrangler.log; the API never returns it).
 *   3. `npm run dev` in web-v3 (port 3001).
 *
 * Run with:
 *   NODE_PATH=/home/selnker/.npm-global/lib/node_modules/@playwright/cli/node_modules \
 *     node web-v3/tests/e2e/auth.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PLAYWRIGHT_MODULE =
  process.env.PLAYWRIGHT_MODULE ?? '/home/selnker/.npm-global/lib/node_modules/@playwright/cli/node_modules/playwright';
const { chromium } = require(PLAYWRIGHT_MODULE);

const BASE_URL = (process.env.E2E_BASE_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const API_URL = (process.env.E2E_API_URL ?? 'http://localhost:8787').replace(/\/+$/, '');
const MOCK_URL = process.env.E2E_GOOGLE_MOCK_URL ?? 'http://localhost:8790';
const WRANGLER_LOG = process.env.E2E_WRANGLER_LOG ?? '/tmp/opencode/wrangler.log';
const SESSION_COOKIE = 'staoky_session';
const RUN = Date.now().toString(36);
const results = [];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function lastOtp() {
  const text = readFileSync(WRANGLER_LOG, 'utf8');
  const matches = [...text.matchAll(/Your Staoky sign-in code is (\d{6})/g)];
  return matches.at(-1)?.[1] ?? null;
}

async function waitForNewOtp(previous) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const code = lastOtp();
    if (code && code !== previous) return code;
    await sleep(250);
  }
  throw new Error('No new OTP in the wrangler log');
}

async function api(path, { method = 'GET', body, ip = '127.0.0.1' } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      'cf-connecting-ip': ip,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

async function createCustomerViaApi(email, ip) {
  const previous = lastOtp();
  const requested = await api('/v1/auth/request', { method: 'POST', body: { email, method: 'OTP' }, ip });
  assert.equal(requested.status, 202, `request ${requested.status}`);
  const code = await waitForNewOtp(previous);
  const verified = await api('/v1/auth/verify', { method: 'POST', body: { email, code }, ip });
  assert.equal(verified.status, 200, `verify ${verified.status}: ${JSON.stringify(verified.body)}`);
  const setCookie = verified.headers.getSetCookie().find((value) => value.startsWith(`${SESSION_COOKIE}=`));
  assert.ok(setCookie, 'no session cookie from the API');
  return setCookie.split(';')[0].slice(`${SESSION_COOKIE}=`.length);
}

async function setScenario(scenario) {
  const response = await fetch(`${MOCK_URL}/control`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(scenario),
  });
  assert.ok(response.ok, `mock control ${response.status}`);
}

async function openSignIn(context) {
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/sign-in`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('textbox', { name: 'Adresse e-mail' }).waitFor();
  return page;
}

async function submitEmail(page, email) {
  await page.getByLabel('Adresse e-mail').fill(email);
  await page.getByRole('button', { name: 'Continuer', exact: true }).click();
  const codeInput = page.getByLabel('Chiffre 1 sur 6');
  const alert = page.locator('.auth-alert');
  await Promise.race([
    codeInput.waitFor({ timeout: 15_000 }),
    alert.waitFor({ timeout: 15_000 }).then(async () => {
      throw new Error(`OTP request failed: ${await alert.innerText()}`);
    }),
  ]);
}

async function requestBrowserOtp(page, email) {
  let previous = lastOtp();
  let lastError;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await submitEmail(page, email);
      return await waitForNewOtp(previous);
    } catch (error) {
      lastError = error;
      if (attempt > 0) break;
      // A transient Worker/DB 5xx leaves the form on the email step; retry once.
      await sleep(750);
      previous = lastOtp();
    }
  }
  throw lastError;
}

async function enterCode(page, code, mode = 'boxes') {
  if (mode === 'paste') {
    await page.getByLabel('Chiffre 1 sur 6').focus();
    await page.evaluate((value) => {
      const input = document.activeElement;
      const data = new DataTransfer();
      data.setData('text/plain', value);
      input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, code);
    return;
  }
  for (let index = 0; index < code.length; index += 1) {
    await page.getByLabel(`Chiffre ${index + 1} sur 6`).fill(code[index]);
  }
}

async function expectSignedIn(page, email) {
  await page.waitForURL('**/account', { timeout: 15_000 });
  await page.getByText(email, { exact: false }).first().waitFor({ timeout: 15_000 });
}

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`✓ ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.error(`✗ ${name}\n  ${error?.stack ?? error}`);
  }
}

const browser = await chromium.launch({ headless: true });

await test('Nouveau client : OTP collé, focus progressif et connexion', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  const email = `e2e.new.${RUN}@example.test`;
  const code = await requestBrowserOtp(page, email);

  // Auto-focus progression: the first digit moves focus to the second box.
  await page.getByLabel('Chiffre 1 sur 6').focus();
  await page.keyboard.type(code[0]);
  const focusedLabel = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  assert.equal(focusedLabel, 'Chiffre 2 sur 6');

  // Paste support: a six-digit clipboard value fills every box and submits.
  await enterCode(page, code, 'paste');
  await expectSignedIn(page, email);
  await context.close();
});

await test('Client existant : un nouvel OTP ouvre la même session', async () => {
  const email = `e2e.existing.${RUN}@example.test`;
  await createCustomerViaApi(email, '10.10.0.4');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  const code = await requestBrowserOtp(page, email);
  await enterCode(page, code);
  await expectSignedIn(page, email);
  await context.close();
});

await test('Code invalide : message d’erreur puis récupération', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  const email = `e2e.invalid.${RUN}@example.test`;
  const code = await requestBrowserOtp(page, email);
  const wrong = code === '000000' ? '111111' : '000000';

  await enterCode(page, wrong);
  await page.locator('.auth-alert').waitFor({ timeout: 15_000 });
  assert.match(await page.locator('.auth-alert').innerText(), /invalide ou expiré/i);
  for (let index = 1; index <= 6; index += 1) {
    assert.equal(await page.getByLabel(`Chiffre ${index} sur 6`).inputValue(), '');
  }

  await enterCode(page, code);
  await expectSignedIn(page, email);
  await context.close();
});

await test('Code expiré : l’API 401 affiche le bon message', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  const email = `e2e.expired.${RUN}@example.test`;
  const code = await requestBrowserOtp(page, email);

  await page.route('**/v1/auth/verify', (route) =>
    route.fulfill({
      status: 401,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'UNAUTHENTICATED', message: 'expired', requestId: 'e2e' } }),
    }),
  );
  await enterCode(page, code);
  await page.locator('.auth-alert').waitFor({ timeout: 15_000 });
  assert.match(await page.locator('.auth-alert').innerText(), /invalide ou expiré/i);
  await page.unroute('**/v1/auth/verify');
  await context.close();
});

await test('Renvoyer le code : compte à rebours puis nouveau code', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  const email = `e2e.resend.${RUN}@example.test`;
  const firstCode = await requestBrowserOtp(page, email);

  await page.waitForFunction(
    () => [...document.querySelectorAll('button')].some((button) => button.textContent?.trim() === 'Renvoyer le code'),
    undefined,
    { timeout: 45_000 },
  );
  await page.getByRole('button', { name: 'Renvoyer le code', exact: true }).click();
  await page.getByText('Un nouveau code vient d’être envoyé.').waitFor({ timeout: 15_000 });
  const secondCode = await waitForNewOtp(firstCode);
  assert.notEqual(secondCode, firstCode);

  await enterCode(page, secondCode);
  await expectSignedIn(page, email);
  await context.close();
});

await test('Changer d’adresse e-mail avant de valider le code', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  const first = `e2e.change.a.${RUN}@example.test`;
  const second = `e2e.change.b.${RUN}@example.test`;

  await requestBrowserOtp(page, first);
  await page.getByRole('button', { name: 'Changer d’adresse e-mail' }).click();
  const field = page.getByLabel('Adresse e-mail');
  await field.waitFor();
  assert.equal(await field.inputValue(), first);

  const code = await requestBrowserOtp(page, second);
  await enterCode(page, code);
  await expectSignedIn(page, second);
  await context.close();
});

await test('Google : nouvelle inscription', async () => {
  const email = `e2e.google.new.${RUN}@example.test`;
  await setScenario({ mode: 'new', email, sub: `google-new-${RUN}`, name: 'Google Nouveau' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  await page.getByRole('button', { name: 'Continuer avec Google' }).click();
  await expectSignedIn(page, email);
  await context.close();
});

await test('Google : client existant', async () => {
  const email = `e2e.google.existing.${RUN}@example.test`;
  await createCustomerViaApi(email, '10.10.0.8');
  await setScenario({ mode: 'existing', email, sub: `google-existing-${RUN}`, name: 'Google Existant' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  await page.getByRole('button', { name: 'Continuer avec Google' }).click();
  await expectSignedIn(page, email);
  await context.close();
});

await test('Google : annulation', async () => {
  await setScenario({ mode: 'cancel', email: `e2e.cancel.${RUN}@example.test`, sub: `google-cancel-${RUN}` });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  await page.getByRole('button', { name: 'Continuer avec Google' }).click();
  await page.waitForURL((url) => url.pathname === '/sign-in' && url.searchParams.get('error') === 'google_cancelled');
  assert.match(await page.locator('.auth-alert').innerText(), /annulée/i);
  await context.close();
});

await test('Google : échec côté fournisseur', async () => {
  await setScenario({ mode: 'failure', email: `e2e.failure.${RUN}@example.test`, sub: `google-failure-${RUN}` });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await openSignIn(context);
  await page.getByRole('button', { name: 'Continuer avec Google' }).click();
  await page.waitForURL((url) => url.pathname === '/sign-in' && url.searchParams.get('error') === 'google_failed');
  assert.match(await page.locator('.auth-alert').innerText(), /échoué/i);
  await context.close();
});

await test('Session persistante après rechargement', async () => {
  const email = `e2e.session.${RUN}@example.test`;
  const token = await createCustomerViaApi(email, '10.10.0.11');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: token, domain: 'localhost', path: '/' }]);
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/account`);
  await page.getByText(email, { exact: false }).first().waitFor({ timeout: 15_000 });

  await page.reload();
  await page.getByText(email, { exact: false }).first().waitFor({ timeout: 15_000 });
  await page.goto(`${BASE_URL}/account`);
  await page.getByText(email, { exact: false }).first().waitFor({ timeout: 15_000 });
  await context.close();
});

await test('Déconnexion puis reconnexion par OTP', async () => {
  const email = `e2e.logout.${RUN}@example.test`;
  const token = await createCustomerViaApi(email, '10.10.0.13');
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: SESSION_COOKIE, value: token, domain: 'localhost', path: '/' }]);
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/account`);
  await page.getByText(email, { exact: false }).first().waitFor({ timeout: 15_000 });

  await page.getByRole('button', { name: 'Se déconnecter' }).click();
  await page.waitForURL(`${BASE_URL}/sign-in`, { timeout: 15_000 });

  const code = await requestBrowserOtp(page, email);
  await enterCode(page, code);
  await expectSignedIn(page, email);
  await context.close();
});

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} scenarios passed.`);
await browser.close();
if (failed.length > 0) {
  for (const result of failed) console.error(`FAILED: ${result.name}`);
  process.exit(1);
}
