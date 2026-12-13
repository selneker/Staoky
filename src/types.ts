import type { AppConfig } from './env';
import type { Db } from './db/client';

export interface CustomerIdentity {
  id: string;
  email: string;
  phone: string;
  fullName: string;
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
  };
};

export interface ExecutionCtx {
  waitUntil(promise: Promise<unknown>): void;
}
