/**
 * Deletes sessions past their absolute expiry. Idle expiry is enforced by
 * the API on each request.
 *
 * @param {import('../worker.js').HandlerContext} ctx
 */
export function purgeSessions(ctx) {
  const removed = Number(ctx.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(ctx.now().toISOString()).changes);
  return { outcome: 'purged', removed };
}
