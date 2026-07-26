import { db } from '../db/client';

export class AuditService {
  /**
   * Logs an administrative or security action to the database.
   */
  static async log(
    orgId: string,
    actorId: string,
    action: string,
    targetType: string,
    targetId: string | null = null,
    metadata: any = {}
  ): Promise<void> {
    try {
      await db.query(
        `INSERT INTO audit_logs (org_id, actor_id, action, target_type, target_id, metadata)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orgId, actorId, action, targetType, targetId, JSON.stringify(metadata)]
      );
    } catch (err) {
      console.error('[AuditService] Failed to insert audit log:', err);
    }
  }
}
