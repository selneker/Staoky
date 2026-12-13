import type { AppConfig } from '../../env';
import { Shop2TopupClient } from './client';
import { FakeSupplierClient } from './fake';
import type { SupplierClient } from './types';

export function createSupplierClient(config: AppConfig): SupplierClient {
  if (config.integrationsMode === 'fake') return new FakeSupplierClient();
  if (!config.s2u.apiKey) {
    throw new Error('S2U_API_KEY is required when INTEGRATIONS_MODE=live');
  }
  return new Shop2TopupClient(config.s2u.baseUrl, config.s2u.apiKey, config.s2u.timeoutMs);
}

export { Shop2TopupClient } from './client';
export { FakeSupplierClient } from './fake';
export { SupplierError, isSupplierError } from './errors';
export type * from './types';
