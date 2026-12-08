import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/offline/safe-fetch", () => ({ isOnline: () => true }));

vi.mock("@/integrations/supabase/client", async () => {
  const { createSupabaseMock } = await import("../mocks/supabase");
  const mocked = createSupabaseMock({
    tables: {
      visits: {
        rows: [
          // Uma visita com DOIS depósitos positivos: C (qty 1) + A1 (qty 2)
          // = 3 focos (unidades de depósito), não 1 visita.
          { id: "v1", status: "visited", has_focus: true, focus_analysis_status: "positive", property_id: "p1" },
          // Sem foco.
          { id: "v2", status: "visited", has_focus: false, property_id: "p2" },
        ],
      },
      visit_deposits: {
        rows: [
          { visit_id: "v1", type_code: "C", quantity: 1, is_positive: true },
          { visit_id: "v1", type_code: "A1", quantity: 2, is_positive: true },
        ],
      },
      daily_work_records: {
        rows: [{
          properties_worked: 2, properties_closed: 0, properties_refused: 0,
          positive_foci: 3, deposits_inspected: 3,
        }],
      },
    },
  });
  return { supabase: mocked.client };
});

import { runProductionIntegrity } from "@/lib/production-integrity";

describe("production-integrity (foco múltiplo por visita)", () => {
  it("counts one focus per positive deposit unit, not one per visit", async () => {
    const r = await runProductionIntegrity({
      agentId: "a1",
      workDate: "2025-07-10",
      cycleId: "c1",
      snapshot: {
        workedCount: 2, closedCount: 0, refusedCount: 0, visitedCount: 2,
        focusCount: 3, depInspected: 3, depByType: {}, fociByType: {}, strategicPointsWorked: 0,
      },
    });
    expect(r.score).toBe(100);
    expect(r.divergences).toHaveLength(0);
    expect(r.ok).toBe(true);
  });

  it("flags divergence when the snapshot counts the visit instead of the units", async () => {
    const r = await runProductionIntegrity({
      agentId: "a1",
      workDate: "2025-07-10",
      cycleId: "c1",
      snapshot: {
        workedCount: 2, closedCount: 0, refusedCount: 0, visitedCount: 2,
        // Semântica antiga: 1 visita com foco = 1 foco (deveria ser 3).
        focusCount: 1, depInspected: 3, depByType: {}, fociByType: {}, strategicPointsWorked: 0,
      },
    });
    expect(r.ok).toBe(false);
    expect(r.score).toBeLessThan(100);
    expect(r.divergences.some((d) => d.field === "positive_foci")).toBe(true);
  });
});
