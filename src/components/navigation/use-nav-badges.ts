import { useEffect, useState } from "react";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import type { BadgeKey } from "./navigation-config";
import { useServerFn } from "@tanstack/react-start";
import { getFocusSamples } from "@/lib/focus-results.functions";

import { logDirectSource } from "@/lib/operational-metrics";
logDirectSource({ module: "navigation/use-nav-badges", file: "src/components/navigation/use-nav-badges.ts", source: "daily_work_records", note: "badges de navegação — leitura leve" });

/**
 * Provides numeric badges for the navigation. Returns 0 for buckets
 * whose data source is unavailable; the UI only renders badges > 0.
 * Designed to be cheap: sync count is in-memory, pendencias is polled
 * at low frequency, weekly is currently a placeholder hook.
 */
export function useNavBadges(): Record<BadgeKey, number> {
  const { pending: syncPending } = useSyncStatus();
  const { user, role } = useAuth();
  const [pendencias, setPendencias] = useState(0);
  const [samples, setSamples] = useState(0);
  const fetchSamples = useServerFn(getFocusSamples);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const isManager = role === "supervisor" || role === "coordenador" || role === "admin_master";

    const fetchCount = async () => {
      try {
        if (isManager) {
          const { count } = await supabase
            .from("daily_work_records")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending");
          if (!cancelled) setPendencias(count ?? 0);
        } else {
          const { count } = await supabase
            .from("daily_work_records")
            .select("id", { count: "exact", head: true })
            .eq("agent_id", user.id)
            .eq("status", "pending");
          if (!cancelled) setPendencias(count ?? 0);
        }
      } catch {
        if (!cancelled) setPendencias(0);
      }
    };

    const fetchSampleCount = async () => {
      // Contagem escopada no servidor (equipe do supervisor / próprias do
      // agente); offline ou sem ativação da RPC, badge some em vez de mentir.
      try {
        if (!navigator.onLine) return;
        const result = await fetchSamples({ data: { status: "pending", page: 0 } });
        if (!cancelled) setSamples(Number(result?.counts?.pending ?? result?.total ?? 0));
      } catch { if (!cancelled) setSamples(0); }
    };
    fetchCount();
    void fetchSampleCount();
    const t = setInterval(() => { fetchCount(); void fetchSampleCount(); }, 60_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [user, role]);

  return {
    samples,
    pendencias,
    weekly: 0,
    sync: syncPending,
  };
}
