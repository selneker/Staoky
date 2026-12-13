import type { Db } from '../db/client';
import { auditLogs } from '../db/schema';

export interface AuditInput {
  actorType: 'ADMIN' | 'CUSTOMER' | 'SYSTEM' | 'WEBHOOK';
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  requestId?: string | null;
}

/** Append-only trail for every money or delivery decision. */
export async function audit(db: Db, input: AuditInput): Promise<void> {
  await db.insert(auditLogs).values({
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    metadata: input.metadata ?? null,
    ip: input.ip ?? null,
    requestId: input.requestId ?? null,
  });
}
