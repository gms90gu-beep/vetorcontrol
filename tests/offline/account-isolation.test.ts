import { it, expect, vi, afterEach } from "vitest";
import { bindOfflineAccount, db, enqueueMutation } from "@/lib/offline/db";
import { listRemoteOrCache } from "@/lib/offline/repos";
import { flushMutations } from "@/lib/offline/sync";
const insert = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: {getSession: async () => ({data:{session:{user:{id:"B"}}}})},
  from: () => ({insert}),
} }));
afterEach(() => bindOfflineAccount(null));
it("isola imóveis, boletins e fila em A → logout → B → A", async () => {
  bindOfflineAccount("A");
  await db.properties.put({id:"p",data:{block_number:"2"}});
  await db.boletins_rg.put({id:"rg",data:{agent_id:"A"}});
  await enqueueMutation({op:"insert",table:"properties",payload:{id:"p",user_id:"A"}});
  await flushMutations();
  expect(insert).not.toHaveBeenCalled();
  for (const user of [null,"B"]) {
    bindOfflineAccount(user);
    expect(await db.properties.count()).toBe(0);
    expect(await db.boletins_rg.count()).toBe(0);
    expect(await db.mutations.count()).toBe(0);
  }
  bindOfflineAccount("A");
  expect(await db.properties.count()).toBe(1);
  expect(await db.mutations.count()).toBe(1);
});
it("descarta a resposta de A recebida após entrar em B", async () => {
  bindOfflineAccount("A");
  Object.defineProperty(navigator,"onLine",{configurable:true,value:true});
  const rows = await listRemoteOrCache({name:"properties",remote:async()=>{
    bindOfflineAccount("B");
    return {data:[{id:"privado",user_id:"A"}],error:null};
  }});
  expect(rows).toHaveLength(0);
  expect(await db.properties.get("privado")).toBeUndefined();
});

it("importa uma vez apenas inserções antigas da conta autenticada",async()=>{
  const { default:Dexie } = await import("dexie");
  const { recoverOwnQueue } = await import("@/lib/offline/legacy-account");
  const old = new Dexie("vetorcontrol-offline");
  old.version(1).stores({mutations:"++id"});
  for(const owner of ["C","D",null]) await old.table("mutations").add({
    table:"properties",op:"insert",status:"pending",payload:{id:"p-"+owner,user_id:owner},
  });
  bindOfflineAccount("C");
  await recoverOwnQueue(db);
  await recoverOwnQueue(db);
  expect(await db.properties.toCollection().primaryKeys()).toEqual(["p-C"]);
  expect(await db.mutations.count()).toBe(1);
  expect(await old.table("mutations").count()).toBe(3);
  old.close();
});
