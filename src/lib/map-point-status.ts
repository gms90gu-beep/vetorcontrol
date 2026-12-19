export type MapPointCategory =
  | "focus"
  | "focus_found"
  | "focus_negative"
  | "focus_inconclusive"
  | "pendency"
  | "closed"
  | "refused"
  | "abandoned"
  | "strategic"
  | "clean"
  | "unvisited";

export const MAP_POINT_CATEGORY_META: Record<MapPointCategory, { color: string; label: string }> = {
  focus: { color: "#dc2626", label: "Foco positivo" },
  focus_found: { color: "#ea580c", label: "Foco coletado · não confirmado positivo" },
  focus_negative: { color: "#0e7490", label: "Analisado — negativo" },
  focus_inconclusive: { color: "#a16207", label: "Analisado — inconclusivo" },
  pendency: { color: "#f97316", label: "Pendência aberta" },
  closed: { color: "#f97316", label: "Fechada" },
  refused: { color: "#f97316", label: "Recusa" },
  abandoned: { color: "#f97316", label: "Abandonada" },
  strategic: { color: "#2563eb", label: "Ponto estratégico" },
  clean: { color: "#16a34a", label: "Visitado sem foco" },
  unvisited: { color: "#64748b", label: "Sem visita no período" },
};

export interface MapPointClassificationInput {
  has_positive_focus?: boolean | null;
  has_observed_focus?: boolean | null;
  sample_pending_count?: number | null;
  sample_negative_count?: number | null;
  sample_inconclusive_count?: number | null;
  has_pendency?: boolean | null;
  is_strategic?: boolean | null;
  last_visit_status?: string | null;
}

/** Applies the same precedence and period semantics in both supervisor maps. */
export function classifyMapPoint(point: MapPointClassificationInput): MapPointCategory {
  if (point.has_positive_focus) return "focus";
  // Em análise só quando ainda há coleta pendente; negativo/inconclusivo
  // já analisado ganha estado próprio em vez de laranja para sempre.
  if ((point.sample_pending_count ?? 0) > 0) return "focus_found";
  if (point.has_observed_focus && point.sample_pending_count == null
      && !(point.sample_negative_count || point.sample_inconclusive_count)) return "focus_found";
  if ((point.sample_negative_count ?? 0) > 0 && !(point.sample_inconclusive_count ?? 0)) return "focus_negative";
  if ((point.sample_inconclusive_count ?? 0) > 0) return "focus_inconclusive";
  if (point.has_pendency) return "pendency";

  const visitStatus = String(point.last_visit_status ?? "").toLowerCase();
  if (visitStatus === "closed" || visitStatus === "refused" || visitStatus === "abandoned") {
    return visitStatus;
  }
  if (point.is_strategic) return "strategic";
  if (visitStatus === "visited") return "clean";
  return "unvisited";
}

/** Independent property counts: a closed property with a pending return belongs to both. */
export function countMapIndicators(points: MapPointClassificationInput[]) {
  return points.reduce((totals, point) => ({
    pending: totals.pending + Number(Boolean(point.has_pendency)),
    closed: totals.closed + Number(point.last_visit_status === "closed"),
    observed: totals.observed + Number(Boolean(point.has_observed_focus)),
    positive: totals.positive + Number(Boolean(point.has_positive_focus)),
  }), { pending: 0, closed: 0, observed: 0, positive: 0 });
}
