import { loadDevVars } from '../scripts/env';

// Dedicated Neon branch: integration tests truncate tables, never the dev data.
loadDevVars('.env.test', true);
process.env.ENVIRONMENT = 'test';
