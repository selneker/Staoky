import type { AppConfig } from './env';
import type { Db } from './db/client';

export type SessionScope = 'CUSTOMER' | 'ADMIN';

export interface CustomerIdentity {
  id: string;
  email: string;
  /** Null until the customer fills in the profile: signup is email-only. */
  phone: string | null;
  fullName: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'DELETED';
}

export interface AdminIdentity {
  id: string;
  email: string;
}

export type AppBindings = {
  Bindings: import('./env').Env;
  Variables: {
    requestId: string;
    db: Db;
    config: AppConfig;
    customer?: CustomerIdentity;
    admin?: AdminIdentity;
    customerSessionToken?: string;
    adminSessionToken?: string;
  };
};

export interface ExecutionCtx {
  waitUntil(promise: Promise<unknown>): void;
}
