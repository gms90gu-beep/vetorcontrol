import { it, expect } from "vitest";
import { linkedOptions, otherJourney, syncAdvice } from "@/lib/field-checks";
it("não sugere RG de outro titular nem outro bloco", () => {
  const a = { agent_id: "A", block_id: "X" };
  expect(linkedOptions([a, { ...a, agent_id: "B" }, { ...a, block_id: "Y" }], "A", "X")).toEqual([
    a,
  ]);
  expect(linkedOptions([a], "A", null)).toEqual([]);
});
it("não escolhe automaticamente entre boletins antigos", () => {
  const a = { agent_id: "A", block_id: "X" };
  expect(linkedOptions([a, a], "A", "X")).toHaveLength(2);
});
it("só conflita com outra jornada ativa do mesmo agente e data", () => {
  const r = { user_id: "a", session_date: "2026-12-05", block_id: "x", status: "in_progress" };
  const find = (row: any) => otherJourney([row], "a", r.session_date, "y");
  expect(find(r)).toEqual(r);
  for (const patch of [
    { status: "paused" },
    { status: "closed" },
    { user_id: "b" },
    { session_date: "2026-12-04" },
    { block_id: "y" },
  ])
    expect(find({ ...r, ...patch })).toBeUndefined();
});
it("distingue falhas sem recomendar descarte", () => {
  expect(syncAdvice("Jornada já ativa")).toMatch(/pause/);
  expect(syncAdvice("Failed to fetch")).toMatch(/conexão/);
  expect(syncAdvice("23505")).toMatch(/servidor/);
  expect(syncAdvice("42501")).toMatch(/equipe/);
});
