import Dexie from "dexie";
import { db, type Mutation } from "./db";

const ownerKeys: Record<string,string> = {
  boletins_rg: "agent_id", visits: "agent_id", properties: "user_id", field_work_sessions: "user_id",
};

// Nunca importar o espelho compartilhado. Copiar apenas inserções identificadas
// e preservar originais, inclusive operações sem autoria verificável.
export async function recoverOwnQueue(store: typeof db) {
  const owner = store.owner;
  const key = "shared-queue-v1";
  if (!owner || await store.meta.get(key) || !await Dexie.exists("vetorcontrol-offline")) return;
  const old = new Dexie("vetorcontrol-offline");
  try {
    await old.open();
    const jobs: Mutation[] = await old.table("mutations").toArray();
    const own = jobs.filter(m => m.op === "insert" && m.payload?.id && ownerKeys[m.table] &&
      m.payload[ownerKeys[m.table]] === owner && m.status !== "syncing");
    if (db !== store) return;
    await store.transaction("rw", store.tables, async () => {
      if (await store.meta.get(key)) return;
      for (const job of own) {
        const row = job.payload;
        const target = store.table(job.table);
        if (await target.get(row.id)) continue;
        const { id: _oldId, ...copy } = job;
        await target.put({id:row.id,data:row,updatedAt:row.updated_at});
        await store.mutations.add(copy);
      }
      await store.meta.put({key,value:true});
    });
  } finally { old.close(); }
}
