import { describe, it, expect } from "vitest";
import { otherJourney, isOpenJourney } from "@/lib/field-checks";
import { summarizeFocusVisits } from "@/lib/confirmed-focus";
import { mutationBelongsToShiftScope } from "@/lib/shift-validation";

describe("trava de jornada única no cliente", () => {
  const base = { id: "s1", user_id: "a", session_date: "2026-12-18", block_id: "x", status: "paused" };
  it("pausada de outra data/quarteirão bloqueia abrir outra", () => {
    expect(otherJourney([base], "a", "2026-12-18", "y")).toEqual(base);
    expect(otherJourney([{ ...base, session_date: "2026-12-10" }], "a", "2026-12-18", "x")).toBeDefined();
    expect(otherJourney([{ ...base, status: "in_progress" }], "a", "2026-12-18", "y")).toBeDefined();
  });
  it("a própria sessão em retomada não bloqueia; encerrada não bloqueia", () => {
    expect(otherJourney([base], "a", "2026-12-18", "x", "s1")).toBeUndefined();
    expect(otherJourney([{ ...base, status: "closed" }], "a", "2026-12-18", "y")).toBeUndefined();
    expect(otherJourney([{ ...base, status: "completed" }], "a", "2026-12-18", "y")).toBeUndefined();
    expect(otherJourney([base], "b", "2026-12-18", "y")).toBeUndefined();
  });
  it("isOpenJourney só in_progress/paused", () => {
    expect(isOpenJourney({ status: "paused" })).toBe(true);
    expect(isOpenJourney({ status: "in_progress" })).toBe(true);
    expect(isOpenJourney({ status: "closed" })).toBe(false);
  });
});

describe("foco confirmado x em análise (regra canônica)", () => {
  it("conta unidades de depósito, não visitas", () => {
    const visits = [
      // confirmado: 2 B + 1 C positivos = 3 focos
      { has_focus: true, focus_analysis_status: "positive", visit_deposits: [
        { type_code: "B", quantity: 2, is_positive: true, focus_found: true },
        { type_code: "C", quantity: 1, is_positive: true, focus_found: true },
      ]},
      // em análise: 2 unidades encontradas aguardando laboratório
      { has_focus: true, sample_collected: true, focus_analysis_status: "pending", visit_deposits: [
        { type_code: "A1", quantity: 2, is_positive: false, focus_found: true },
      ]},
      // negativo não entra em nenhum
      { has_focus: true, focus_analysis_status: "negative", visit_deposits: [
        { type_code: "D1", quantity: 5, is_positive: false, focus_found: true },
      ]},
      // sem foco
      { has_focus: false, visit_deposits: [{ type_code: "B", quantity: 3, is_positive: false }] },
    ];
    expect(summarizeFocusVisits(visits)).toEqual({ confirmed: 3, pending: 2 });
  });
  it("coleta em análise sem depósito identificado conta 1 unidade", () => {
    expect(summarizeFocusVisits([{ has_focus: true, sample_collected: true, visit_deposits: [] }]))
      .toEqual({ confirmed: 0, pending: 1 });
  });
});

describe("contador de mutações escopado ao encerramento", () => {
  const scope = { userId: "a", sessionId: "s1", visitIds: new Set(["v1"]) };
  it("conta só mutações do agente/sessão/visitas do escopo", () => {
    expect(mutationBelongsToShiftScope({ payload: { agent_id: "a" } }, scope)).toBe(true);
    expect(mutationBelongsToShiftScope({ payload: { user_id: "a" } }, scope)).toBe(true);
    expect(mutationBelongsToShiftScope({ payload: { p_agent_id: "a" } }, scope)).toBe(true);
    expect(mutationBelongsToShiftScope({ pk: "s1", payload: { status: "paused" } }, scope)).toBe(true);
    expect(mutationBelongsToShiftScope({ payload: { visit_id: "v1" } }, scope)).toBe(true);
    expect(mutationBelongsToShiftScope({ payload: { agent_id: "outro" } }, scope)).toBe(false);
    expect(mutationBelongsToShiftScope({ payload: { visit_id: "v-outra" } }, scope)).toBe(false);
    expect(mutationBelongsToShiftScope({ payload: {} }, scope)).toBe(false);
  });
});
