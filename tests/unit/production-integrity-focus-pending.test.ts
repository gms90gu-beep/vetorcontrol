import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/offline/safe-fetch", () => ({ isOnline: () => true }));

vi.mock("@/integrations/supabase/client", async () => {
  const { createSupabaseMock } = await import("../mocks/supabase");
  const mocked = createSupabaseMock({
    tables: {
      visits: {
        rows: [
          // Foco encontrado, ainda em análise — NÃO é positivo.
          { id: "v1", status: "visited", has_focus: true, focus_analysis_status: "pending", property_id: "p1" },
          // Foco confirmado pelo laboratório, com depósito positivo.
          { id: "v2", status: "closed", has_focus: true, focus_analysis_status: "positive", property_id: "p2" },
          // Sem foco.
          { id: "v3", status: "visited", has_focus: false, focus_analysis_status: null, property_id: "p3" },
        ],
      },
      visit_deposits: { rows: [{ visit_id: "v2", type_code: "A1", quantity: 1, is_positive: true }] },
      daily_work_records: {
        rows: [{
          properties_worked: 3, properties_closed: 1, properties_refused: 0,
          positive_foci: 1, deposits_inspected: 1,
        }],
      },
    },
  });
  return { supabase: mocked.client };
});

import { runProductionIntegrity } from "@/lib/production-integrity";

describe("production-integrity (foco em análise)", () => {
  it("does not count a pending focus as positive", async () => {
    const r = await runProductionIntegrity({
      agentId: "a1",
      workDate: "2025-07-10",
      cycleId: "c1",
      snapshot: {
        workedCount: 3, closedCount: 1, refusedCount: 0, visitedCount: 2,
        focusCount: 1, depInspected: 1, depByType: {}, fociByType: {}, strategicPointsWorked: 0,
      },
    });
    expect(r.score).toBe(100);
    expect(r.divergences).toHaveLength(0);
    expect(r.ok).toBe(true);
  });

  it("flags divergence when the snapshot counts the pending focus as positive", async () => {
    const r = await runProductionIntegrity({
      agentId: "a1",
      workDate: "2025-07-10",
      cycleId: "c1",
      snapshot: {
        workedCount: 3, closedCount: 1, refusedCount: 0, visitedCount: 2,
        focusCount: 2, depInspected: 1, depByType: {}, fociByType: {}, strategicPointsWorked: 0,
      },
    });
    expect(r.ok).toBe(false);
    expect(r.score).toBeLessThan(100);
    expect(r.divergences.some((d) => d.field === "positive_foci")).toBe(true);
  });
});
