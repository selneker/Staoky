/**
 * Live smoke test for the Shop2Topup credentials. Read-only: never creates an
 * order. Run it once the real API key is in `.dev.vars`:
 *
 *   npx tsx scripts/smoke-s2u.ts
 */
import { loadDevVars } from './env';
import { loadConfig, type Env } from '../src/env';
import { Shop2TopupClient } from '../src/integrations/s2u/client';
import { isSupplierError } from '../src/integrations/s2u/errors';

loadDevVars();
const config = loadConfig(process.env as unknown as Env);
if (!config.s2u.apiKey) {
  console.error('S2U_API_KEY is missing: add it to .dev.vars first.');
  process.exit(1);
}

const client = new Shop2TopupClient(config.s2u.baseUrl, config.s2u.apiKey, config.s2u.timeoutMs);
const checks: Array<[string, () => Promise<unknown>]> = [
  ['account', () => client.getAccount()],
  ['catalog.games', () => client.listCatalog().then((catalog) => ({ games: catalog.games.length, products: catalog.products.length }))],
];

let failed = 0;
for (const [name, run] of checks) {
  try {
    const result = await run();
    console.log(`ok   ${name}`, JSON.stringify(result).slice(0, 160));
  } catch (error) {
    failed += 1;
    const detail = isSupplierError(error)
      ? { code: error.code, httpStatus: error.httpStatus, retryable: error.retryable, message: error.message }
      : { message: error instanceof Error ? error.message : String(error) };
    console.error(`fail ${name}`, JSON.stringify(detail));
  }
}
process.exit(failed === 0 ? 0 : 1);
