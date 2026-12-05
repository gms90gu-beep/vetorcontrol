import type { Mutation } from "./offline/db";

// Uma leitura online pode terminar antes da sincronização da jornada.
// Só uma inserção ainda em trânsito pode acrescentar uma linha ausente.
export function mergeVisitSessions(rows: any[], queue: Mutation[], userId: string) {
  const sessions = new Map(rows.filter(r => r.user_id === userId).map(r => [r.id, r]));
  for (const m of queue) {
    if (m.table !== "field_work_sessions") continue;
    const id = m.pk ?? m.payload.id;
    if (!id) continue;
    if (m.op === "insert" && m.status === "error") sessions.delete(id);
    if (m.op === "insert" && m.status !== "error" && m.payload.user_id === userId && !sessions.has(id)) {
      sessions.set(id, m.payload);
    }
    if (m.op === "delete") sessions.delete(id);
    if (m.op === "update" && sessions.has(id)) {
      const row = sessions.get(id);
      if (m.status === "error" && m.payload.status !== undefined) {
        sessions.delete(id);
      } else if (row.status === "in_progress" || row.status === "paused") {
        sessions.set(id, { ...row, ...m.payload, id });
      }
    }
  }
  return [...sessions.values()].filter(r => r.user_id === userId &&
    (r.status === "in_progress" || r.status === "paused"));
}
