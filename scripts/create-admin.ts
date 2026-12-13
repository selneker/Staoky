import { createInterface } from 'node:readline/promises';
import { loadDevVars } from './env';
import { createDb } from '../src/db/client';
import { adminUsers } from '../src/db/schema';
import { hashPassword, randomToken } from '../src/lib/crypto';
import { loadConfig, type Env } from '../src/env';

loadDevVars();
const config = loadConfig(process.env as unknown as Env);
const db = createDb(config.databaseUrl);

const rl = createInterface({ input: process.stdin, output: process.stdout });
const email = (await rl.question('Admin email: ')).trim().toLowerCase();
rl.close();

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error('Invalid email address.');
  process.exit(1);
}

const provided = process.env.ADMIN_PASSWORD;
const password = provided ?? `Gt-${randomToken(12)}`;
if (!provided) {
  console.log('No ADMIN_PASSWORD provided: generated one, store it now, it will not be shown again.');
  console.log(password);
}

const [admin] = await db
  .insert(adminUsers)
  .values({ email, passwordHash: await hashPassword(password) })
  .onConflictDoNothing({ target: adminUsers.email })
  .returning({ id: adminUsers.id, email: adminUsers.email });

if (!admin) {
  console.error('An administrator with this email already exists.');
  process.exit(1);
}

console.log(`Administrator created: ${admin.email} (${admin.id}). Enable TOTP from the admin API next.`);
process.exit(0);
