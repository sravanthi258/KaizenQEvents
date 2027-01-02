// Append-only server audit logging helper (writes to `audit_logs/{id}`).
// `firestore.rules` enforces `allow update, delete: if false;` on `audit_logs`.

import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import type { AuthUser } from './authMiddleware.js';

export interface AuditLogInput {
  action: string;
  actor: AuthUser;
  targetType:
    | 'event'
    | 'coupon'
    | 'registration'
    | 'team'
    | 'submission'
    | 'announcement'
    | 'resource'
    | 'mentor'
    | 'mentor_request'
    | 'judge'
    | 'score'
    | 'result'
    | 'certificate';
  targetId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * Queues an immutable audit log entry inside an existing Firestore transaction.
 * Always invoke during the write phase (after all `tx.get()` calls).
 */
export function writeAuditLogInTx(
  db: Firestore,
  tx: Transaction,
  input: AuditLogInput
): void {
  const ref = db.collection('audit_logs').doc();
  tx.set(ref, {
    action: input.action,
    actorUid: input.actor.uid,
    actorEmail: input.actor.email || '',
    actorRole: input.actor.role,
    targetType: input.targetType,
    targetId: input.targetId,
    summary: input.summary.slice(0, 300),
    metadata: input.metadata || {},
    createdAtIso: new Date().toISOString(),
    createdAt: FieldValue.serverTimestamp(),
  });
}
