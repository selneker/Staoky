import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from './schema';

/**
 * Neon over HTTP: no sockets, no pool to warm, works identically in Workers,
 * Node tests and the migration scripts.
 */
export function createDb(databaseUrl: string) {
  const client = neon(databaseUrl);
  return drizzle({ client, schema });
}

export type Db = ReturnType<typeof createDb>;
export { schema };
