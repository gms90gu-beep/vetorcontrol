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
it("uma jornada aberta por vez: pausada ou em andamento, qualquer data", () => {
  const r = { id: "s1", user_id: "a", session_date: "2026-12-05", block_id: "x", status: "in_progress" };
  const find = (row: any) => otherJourney([row], "a", r.session_date, "y");
  expect(find(r)).toEqual(r);
  // Pausada também bloqueia (antes só in_progress na mesma data).
  expect(find({ ...r, status: "paused" })).toBeDefined();
  expect(find({ ...r, session_date: "2026-12-04" })).toBeDefined();
  for (const patch of [{ status: "closed" }, { status: "completed" }, { user_id: "b" }])
    expect(find({ ...r, ...patch })).toBeUndefined();
  // Mesma sessão/quarteirão/data é retomada, não conflito.
  expect(otherJourney([r], "a", r.session_date, "x")).toBeUndefined();
  expect(otherJourney([r], "a", r.session_date, "y", "s1")).toBeUndefined();
});
it("distingue falhas sem recomendar descarte", () => {
  expect(syncAdvice("Jornada já ativa")).toMatch(/pause/);
  expect(syncAdvice("Failed to fetch")).toMatch(/conexão/);
  expect(syncAdvice("23505")).toMatch(/servidor/);
  expect(syncAdvice("42501")).toMatch(/equipe/);
});
