import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/offline/safe-fetch", () => ({ isOnline: () => false }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { runProductionIntegrity } from "@/lib/production-integrity";
import { isBlockProgressCompleted } from "@/lib/pcfad-day";
import { escapeHtml, classifyProperty } from "@/components/map/shared/providers";

describe("pacote rápido — análise total 18/12", () => {
  it("integridade offline é 'não verificado', nunca 100% falso", async () => {
    const r = await runProductionIntegrity({
      agentId: "a1", workDate: "2026-12-18", cycleId: null,
      snapshot: { workedCount: 1, closedCount: 0, refusedCount: 0, visitedCount: 1, focusCount: 0, depInspected: 0, depByType: {}, fociByType: {}, strategicPointsWorked: 0 },
    });
    expect(r.verified).toBe(false);
    expect(r.unverifiedReason).toBe("offline");
    expect(r.ok).toBe(false);
    expect(r.score).not.toBe(100);
  });

  it("PCFAD reconhece quarteirão concluído em qualquer caixa", () => {
    expect(isBlockProgressCompleted("COMPLETED")).toBe(true);
    expect(isBlockProgressCompleted("completed")).toBe(true);
    expect(isBlockProgressCompleted("IN_PROGRESS")).toBe(false);
    expect(isBlockProgressCompleted(null)).toBe(false);
  });

  it("popup do mapa escapa HTML do dado operacional", () => {
    expect(escapeHtml('<img src=x onerror="1">')).toBe("&lt;img src=x onerror=&quot;1&quot;&gt;");
  });

  it("negativo/inconclusivo analisado não fica em análise no mapa", () => {
    expect(classifyProperty({ has_focus_found: true, focus_analysis_status: "negative" }).status).toBe("focus_negative");
    expect(classifyProperty({ has_focus_found: true, focus_analysis_status: "inconclusive" }).status).toBe("focus_inconclusive");
    expect(classifyProperty({ has_focus_found: true }).status).toBe("focus_found");
  });
});
