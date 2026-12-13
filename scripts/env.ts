import { existsSync, readFileSync } from 'node:fs';

/**
 * Loads `.dev.vars` for the scripts that run outside Wrangler (seed, admin
 * bootstrap, OpenAPI export). Never prints values; never overwrites real env.
 */
export function loadDevVars(path = '.dev.vars', override = false): void {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const match = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!match) continue;
    const key = match[1]!;
    if (!override && process.env[key] !== undefined) continue;
    let value = match[2]!.trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}
