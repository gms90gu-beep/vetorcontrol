import type { Mutation } from "./offline/db";

export const conflictMessage = "Já existe outra jornada neste quarteirão e data. Volte ao Trabalho de Campo e retome a jornada original. As pendências foram preservadas.";

function rejected(m: Mutation) {
  return m.status === "error" && !/failed to fetch|networkerror|network request failed|fetch failed|tempo limite|timeout/i.test(m.lastError ?? "");
}

// Uma leitura online pode terminar antes da sincronização da jornada.
// Só uma inserção ainda em trânsito pode acrescentar uma linha ausente.
export function mergeVisitSessions(rows: any[], queue: Mutation[], userId: string) {
  const sessions = new Map(rows.filter(r => r.user_id === userId).map(r => [r.id, r]));
  for (const m of queue) {
    if (m.table !== "field_work_sessions") continue;
    const id = m.pk ?? m.payload.id;
    if (!id) continue;
    if (m.op === "insert" && rejected(m)) sessions.delete(id);
    if (m.op === "insert" && !rejected(m) && m.payload.user_id === userId && !sessions.has(id)) {
      sessions.set(id, m.payload);
    }
    if (m.op === "delete") sessions.delete(id);
    if (m.op === "update" && sessions.has(id)) {
      const row = sessions.get(id);
      if (rejected(m) && m.payload.status !== undefined) {
        sessions.delete(id);
      } else if (row.status === "in_progress" || row.status === "paused") {
        sessions.set(id, { ...row, ...m.payload, id });
      }
    }
  }
  return [...sessions.values()].filter(r => r.user_id === userId &&
    (r.status === "in_progress" || r.status === "paused"));
}
