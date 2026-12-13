import { mkdirSync, writeFileSync } from 'node:fs';
import { buildOpenApiDocument } from '../src/openapi';

const baseUrl = process.env.PUBLIC_BASE_URL ?? 'https://api.staoky.fondeo.store';
const document = buildOpenApiDocument(baseUrl);
mkdirSync('docs', { recursive: true });
writeFileSync('docs/openapi.json', `${JSON.stringify(document, null, 2)}\n`);
console.log(`Wrote docs/openapi.json (${Object.keys(document.paths).length} paths).`);
