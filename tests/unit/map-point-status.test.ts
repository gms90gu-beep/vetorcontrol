import { describe, expect, it } from "vitest";
import { countMapIndicators, classifyMapPoint } from "@/lib/map-point-status";

describe("map point status", () => {
  it("separates observed focus alerts from confirmed positive focus", () => {
    expect(classifyMapPoint({ has_observed_focus: true, last_visit_status: "visited" })).toBe(
      "focus_found",
    );
    expect(classifyMapPoint({ has_positive_focus: true, has_observed_focus: true })).toBe("focus");
  });

  it("prioritizes positive focus and an open pendency", () => {
    expect(
      classifyMapPoint({
        has_positive_focus: true,
        has_pendency: true,
        last_visit_status: "closed",
      }),
    ).toBe("focus");
    expect(
      classifyMapPoint({
        has_pendency: true,
        last_visit_status: "closed",
      }),
    ).toBe("pendency");
  });

  it("uses visit status from the selected period before the permanent property type", () => {
    expect(classifyMapPoint({ last_visit_status: "closed", is_strategic: true })).toBe("closed");
    expect(classifyMapPoint({ last_visit_status: "refused" })).toBe("refused");
    expect(classifyMapPoint({ last_visit_status: "abandoned" })).toBe("abandoned");
    expect(classifyMapPoint({ last_visit_status: "visited", is_strategic: true })).toBe(
      "strategic",
    );
  });

  it("marks green only after a visit without focus in the selected period", () => {
    expect(classifyMapPoint({ last_visit_status: "visited" })).toBe("clean");
    expect(classifyMapPoint({})).toBe("unvisited");
  });
});

 describe("independent map indicators", () => {
  it("retains closure and pending return while the map uses one color", () => {
    const points = [{ has_pendency: true, last_visit_status: "closed" }, { has_observed_focus: true, has_positive_focus: true }];
    expect(countMapIndicators(points)).toEqual({ pending: 1, closed: 1, observed: 1, positive: 1 });
    expect(points.map(classifyMapPoint)).toEqual(["pendency", "focus"]);
  });
 });

describe("analyzed focus states", () => {
  it("negative/inconclusive do not stay in analysis", () => {
    expect(classifyMapPoint({ has_observed_focus: true, sample_pending_count: 0, sample_negative_count: 1, last_visit_status: "visited" })).toBe("focus_negative");
    expect(classifyMapPoint({ has_observed_focus: true, sample_pending_count: 0, sample_inconclusive_count: 1, last_visit_status: "visited" })).toBe("focus_inconclusive");
    expect(classifyMapPoint({ has_observed_focus: true, sample_pending_count: 1, sample_negative_count: 1 })).toBe("focus_found");
  });
});
