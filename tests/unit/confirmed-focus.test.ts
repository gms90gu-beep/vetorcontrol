import { describe, expect, it } from "vitest";
import { confirmedFocusVisitIds, classifyFocusVisit, isConfirmedPositiveVisit, countConfirmedFoci, countPendingFoci, countFoundFoci } from "@/lib/confirmed-focus";
import { classifyMapPoint } from "@/lib/map-point-status";

describe("confirmed focus", () => {
  it("does not promote an observed focus without positive deposits", () => {
    expect(confirmedFocusVisitIds([{ visit_id: "observed", is_positive: false }]).size).toBe(0);
    expect(classifyMapPoint({ has_observed_focus: true })).toBe("focus_found");
  });
  it("recognizes a positive deposit even without observed focus", () => {
    expect([...confirmedFocusVisitIds([{ visit_id: "positive", is_positive: true }])]).toEqual(["positive"]);
    expect(classifyMapPoint({ has_positive_focus: true })).toBe("focus");
  });
});

describe("classifyFocusVisit (regra canônica, Gustavo 08/12/2026)", () => {
  it("keeps a found focus pending until the lab result arrives", () => {
    expect(classifyFocusVisit({ has_focus: true })).toBe("pending");
    expect(classifyFocusVisit({ has_focus: true, focus_analysis_status: "pending" })).toBe("pending");
    expect(classifyFocusVisit({ has_focus: true, sample_collected: true })).toBe("pending");
    expect(isConfirmedPositiveVisit({ has_focus: true })).toBe(false);
  });
  it("counts a positive lab result as positive", () => {
    expect(classifyFocusVisit({ has_focus: true, focus_analysis_status: "positive" })).toBe("positive");
    expect(isConfirmedPositiveVisit({ has_focus: true, focus_analysis_status: "positive" })).toBe(true);
  });
  it("counts a positive deposit as positive even without a recorded status", () => {
    expect(
      classifyFocusVisit({ has_focus: true, visit_deposits: [{ is_positive: true }] }),
    ).toBe("positive");
    expect(
      classifyFocusVisit({ visit_deposits: [{ is_positive: true }] }),
    ).toBe("positive");
  });
  it("does not count negative or inconclusive results as positive", () => {
    expect(classifyFocusVisit({ has_focus: true, focus_analysis_status: "negative" })).toBe("negative");
    expect(classifyFocusVisit({ has_focus: true, focus_analysis_status: "inconclusive" })).toBe("inconclusive");
    expect(isConfirmedPositiveVisit({ has_focus: true, focus_analysis_status: "negative" })).toBe(false);
  });
  it("returns none when no focus was found", () => {
    expect(classifyFocusVisit({})).toBe("none");
    expect(classifyFocusVisit(null)).toBe("none");
    expect(classifyFocusVisit({ has_focus: false, visit_deposits: [{ is_positive: false }] })).toBe("none");
  });
});

describe("countConfirmedFoci / countPendingFoci / countFoundFoci (1 foco = 1 unidade de depósito, Gustavo 08/12/2026)", () => {
  it("sums quantities of positive deposits, not visits", () => {
    // Casa com foco no depósito C e no A1 = DOIS focos na mesma visita.
    expect(countConfirmedFoci([
      { type_code: "C", quantity: 1, is_positive: true },
      { type_code: "A1", quantity: 1, is_positive: true },
    ])).toBe(2);
    // 2 depósitos tipo B com foco = 2 focos.
    expect(countConfirmedFoci([{ type_code: "B", quantity: 2, is_positive: true }])).toBe(2);
    expect(countConfirmedFoci([{ quantity: 2, is_positive: false }])).toBe(0);
    expect(countConfirmedFoci([])).toBe(0);
    expect(countConfirmedFoci(null)).toBe(0);
    expect(countConfirmedFoci(undefined)).toBe(0);
  });
  it("counts a legacy positive deposit without focus_found as positive", () => {
    expect(countConfirmedFoci([{ quantity: 1, is_positive: true, focus_found: null }])).toBe(1);
  });
  it("sums quantities of found deposits for pending foci", () => {
    expect(countFoundFoci([
      { quantity: 2, focus_found: true },
      { quantity: 1, focus_found: true },
    ])).toBe(3);
    expect(countPendingFoci([
      { quantity: 2, focus_found: true },
      { quantity: 1, focus_found: true },
    ])).toBe(3);
    expect(countPendingFoci([{ quantity: 1, focus_found: false }])).toBe(0);
    // Legado: focus_found NULL + is_positive conta como foco encontrado.
    expect(countFoundFoci([{ quantity: 1, focus_found: null, is_positive: true }])).toBe(1);
    expect(countPendingFoci([{ quantity: 1, focus_found: null, is_positive: true }])).toBe(1);
  });
});