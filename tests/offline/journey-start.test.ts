import { beforeEach, expect, it, vi } from "vitest";
import { db } from "@/lib/offline/db";
import { reserveJourney, confirmJourney } from "@/lib/offline/journey-start";
import { readVisitSessions } from "@/lib/offline/visit-sessions";
import { flushMutations } from "@/lib/offline/sync";

const api = vi.hoisted(() => ({ insert: vi.fn(), lookup: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => {
    const q = { insert: api.insert, select: () => q, eq: () => q, maybeSingle: api.lookup };
    return q;
  } },
}));
const input = { user_id: "a", block_id: "b", session_date: "2026-12-04", status: "in_progress" };
const opts = { name: "field_work_sessions" as const,
  remote: async () => ({ data: [], error: null }), filter: (r: any) => r.block_id === "b" };
function online(value: boolean) {
  Object.defineProperty(navigator, "onLine", { configurable: true, value });
}
beforeEach(async () => {
  online(true);
  vi.resetAllMocks();
  await db.mutations.clear();
  await db.field_work_sessions.clear();
});

it("reserva uma só jornada por agente, data e quarteirão em duas abas", async () => {
  const [a,b] = await Promise.all([reserveJourney({...input}),reserveJourney({...input})]);
  expect(a.id).toBe(b.id);
  expect(await db.mutations.count()).toBe(1);
  expect(await readVisitSessions("a", opts)).toHaveLength(1);
  expect(await readVisitSessions("outro", opts)).toHaveLength(0);
  expect((await reserveJourney({...input, user_id: "outro"})).id).not.toBe(a.id);
});

it("permite uso local sem confirmar o envio offline", async () => {
  online(false);
  const row = await reserveJourney({...input});
  expect(await confirmJourney(row)).toBe(false);
  expect(api.insert).not.toHaveBeenCalled();
  expect(await readVisitSessions("a", opts)).toHaveLength(1);
});

it("recupera o mesmo ID após rejeição do vínculo, sem nova jornada", async () => {
  const row = await reserveJourney({...input});
  api.insert.mockResolvedValueOnce({error:{code:"23514",message:"Quarteirão 01 pertence a outro agente"}});
  await expect(confirmJourney(row)).rejects.toThrow(/boletim RG/);
  expect(await readVisitSessions("a",opts)).toHaveLength(0);
  await db.mutations.toCollection().modify({tries:5});
  const retry = await reserveJourney({...input});
  expect(retry.id).toBe(row.id);
  api.insert.mockResolvedValue({error:null});
  api.lookup.mockResolvedValue({data:row,error:null});
  expect(await confirmJourney(retry)).toBe(true);
  expect(await db.mutations.count()).toBe(0);
});

it("preserva um conflito de chave com ID diferente", async () => {
  const row = await reserveJourney({...input});
  api.insert.mockResolvedValue({error:{code:"23505"}});
  api.lookup.mockResolvedValue({data:null,error:null});
  await expect(confirmJourney(row)).rejects.toThrow(/outra jornada/);
  expect(await db.mutations.count()).toBe(1);
  expect(await db.field_work_sessions.get(row.id)).toBeDefined();
});

it("aceita reenvio da mesma jornada quando todos os campos conferem", async () => {
  const row = await reserveJourney({...input});
  api.insert.mockResolvedValue({error:{code:"23505"}});
  api.lookup.mockResolvedValue({data:row,error:null});
  expect(await confirmJourney(row)).toBe(true);
  expect(await db.mutations.count()).toBe(0);
});

it("mantém a jornada disponível em queda de rede durante o envio", async () => {
  await reserveJourney({...input});
  api.insert.mockResolvedValue({error:{message:"Failed to fetch"}});
  expect((await flushMutations()).failed).toBe(1);
  expect(await readVisitSessions("a",opts)).toHaveLength(1);
});

it("não oferece uma jornada encerrada como ativa", async () => {
  const closed = {...input,id:"fim",status:"closed"};
  const read = {...opts,remote:async()=>({data:[closed],error:null})};
  expect(await readVisitSessions("a",read)).toHaveLength(0);
  expect(await readVisitSessions("a",{...read,includeClosed:true})).toEqual([closed]);
});

it("impede duas aberturas offline em blocos diferentes sem descartar a primeira", async()=>{
 online(false);
 const a=await reserveJourney({...input});
 await expect(reserveJourney({...input,block_id:"outro"})).rejects.toThrow(/já ativa/);
 expect(await db.mutations.count()).toBe(1);
 expect(await db.field_work_sessions.get(a.id)).toBeDefined();
});
