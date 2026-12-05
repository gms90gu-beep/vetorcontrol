import { conflictMessage } from "../visit-sessions";
import { db, type Mutation } from "./db";
import { createOffline } from "./repos";
import { flushMutations } from "./sync";
import { isNetworkError, isOnline } from "./safe-fetch";
import { supabase } from "@/integrations/supabase/client";

const table = "field_work_sessions";
type Journey = { user_id: string; block_id: string; session_date: string; status: string };

export function journeyFailure(m: Mutation) {
  const detail = m.lastError ?? "";
  if (/jornada já ativa/i.test(detail)) return "Jornada já ativa nesta data. Pause ou encerre a anterior antes de trocar de quarteirão.";
  if (/quarteirão.*(outro agente|vínculo)/i.test(detail))
    return "Quarteirão sem vínculo confirmado. Confira o boletim RG e reprocesse a fila em Sincronização.";
  if (detail === conflictMessage) return detail;
  return "O servidor não confirmou a jornada. Confira as pendências em Sincronização antes de continuar.";
}

// A transação impede que duas abas criem IDs diferentes enquanto o envio está pendente.
export async function reserveJourney(input: Journey) {
  return db.transaction("rw", db.mutations, db.field_work_sessions, async () => {
    const queue = await db.mutations.where("table").equals(table).toArray();
    if(queue.some(m=>m.op==="insert" && m.status!=="error" && m.payload.user_id===input.user_id &&
      m.payload.session_date===input.session_date && m.payload.block_id!==input.block_id &&
      m.payload.status==="in_progress" && !queue.some(u=>u.pk===m.payload.id && u.op==="update" && ["paused","closed","completed"].includes(u.payload.status))))
      throw new Error("Jornada já ativa nesta data. Pause ou encerre a jornada anterior.");
    const pending = queue.filter(m => m.op === "insert" && m.payload.user_id === input.user_id &&
      m.payload.block_id === input.block_id && m.payload.session_date === input.session_date);
    if (pending.length > 1) throw new Error(conflictMessage);
    const previous = pending[0];
    if (!previous) return createOffline(table, { ...input });
    const id = previous.payload.id;
    const cached = (await db.field_work_sessions.get(id))?.data ?? previous.payload;
    if (cached.status !== "in_progress" || queue.some(m => m.pk === id &&
      (m.op === "delete" || (m.op === "update" && m.payload.status && m.payload.status !== "in_progress"))))
      throw new Error("Esta jornada tem alterações pendentes. Confira a sincronização antes de continuar.");
    if (previous.status === "error") {
      if (!isOnline()) throw new Error(journeyFailure(previous));
      await db.mutations.update(previous.id!, { status: "pending", tries: 0, nextRetryAt: undefined, lastError: undefined });
    }
    return cached;
  });
}

export async function confirmJourney(row: { id: string; user_id: string; block_id: string; session_date: string }) {
  if (!isOnline()) return false;
  await flushMutations();
  const queue = await db.mutations.where("table").equals(table).toArray();
  const pending = queue.filter(m => (m.pk ?? m.payload.id) === row.id);
  const failure = pending.find(m => m.status === "error");
  if (failure && !isNetworkError({ message: failure.lastError })) throw new Error(journeyFailure(failure));
  if (pending.length) return false;
  const { data, error } = await supabase.from(table).select("id,status,block_id,session_date,user_id")
    .eq("id", row.id).eq("user_id", row.user_id).maybeSingle();
  if (error && isNetworkError(error)) return false;
  if (error || !data || data.status !== "in_progress" || data.block_id !== row.block_id ||
      data.session_date !== row.session_date || data.user_id !== row.user_id)
    throw new Error("Jornada não confirmada para este agente, quarteirão e data. Confira a sincronização.");
  return true;
}
