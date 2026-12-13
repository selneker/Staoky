import type { AppConfig } from '../env';
import type { Db } from '../db/client';

export interface ServiceContext {
  db: Db;
  config: AppConfig;
}
