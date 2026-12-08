import { describe, expect, it } from "vitest";
import { confirmedFocusVisitIds, classifyFocusVisit, isConfirmedPositiveVisit } from "@/lib/confirmed-focus";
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