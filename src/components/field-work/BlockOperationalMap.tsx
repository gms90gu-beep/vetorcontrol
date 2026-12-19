// Fase 2.A — Mapa operacional do quarteirão atualmente aberto.
// Usa a biblioteca oficial de mapas (@/components/map/shared) — nada de Leaflet direto.
import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { SharedMap, SharedMarkerLayer, MARKER_COLORS, escapeHtml, type MarkerStatus } from "@/components/map/shared";
import { classifyFocusVisit } from "@/lib/confirmed-focus";

type Property = {
  id: string;
  number?: string | null;
  complement?: string | null;
  street_name?: string | null;
  type?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

type Visit = {
  property_id: string;
  status?: string | null;
  has_focus?: boolean | null;
  sample_collected?: boolean | null;
  visit_date?: string | null;
  focus_analysis_status?: string | null;
  visit_deposits?: Array<{ is_positive?: boolean | null }> | null;
};

type FilterKey =
  | "all" | "visited" | "pending" | "focus"
  | "strategic" | "vacant" | "nogeo" | "refused" | "closed";

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "focus", label: "Focos" },
  { key: "refused", label: "Recusadas" },
  { key: "closed", label: "Fechadas" },
  { key: "visited", label: "Visitados" },
  { key: "pending", label: "Pendentes" },
  { key: "strategic", label: "Pontos Estratégicos" },
  { key: "vacant", label: "Terrenos Baldios" },
  { key: "nogeo", label: "Sem GPS" },
];

const LEGEND = [
  { color: MARKER_COLORS.focus, label: "Foco positivo" },
  { color: MARKER_COLORS.focus_found, label: "Foco em análise" },
  { color: MARKER_COLORS.focus_negative, label: "Analisado — negativo" },
  { color: MARKER_COLORS.focus_inconclusive, label: "Analisado — inconclusivo" },
  { color: MARKER_COLORS.refused, label: "Fechada/Recusada" },
  { color: MARKER_COLORS.clean, label: "Visitado" },
  { color: MARKER_COLORS.pendency, label: "Pendente" },
  { color: MARKER_COLORS.strategic, label: "Ponto Estratégico" },
  { color: MARKER_COLORS.unknown, label: "Não iniciado" },
];

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  sessionId: string;
  blockNumber?: string | null;
  properties: Property[];
  visits: Visit[];
  loading?: boolean;
}

/**
 * Regra de domínio (Gustavo, 08/12/2026): um foco só é "positivo" depois que o
 * supervisor lança o resultado do laboratório (`focus_analysis_status = 'positive')
 * ou há um depósito vinculado com `is_positive = true`. Enquanto está "em análise"
 * o foco não é positivo nem negativo — aparece com rótulo e cor próprios
 * (`focus_found`, "Foco em análise"). Sem status lançado (dados legados), um foco
 * encontrado também é tratado como "em análise", nunca como positivo.
 * O mesmo critério vive em `src/lib/confirmed-focus.ts` e em `shift-validation.ts`
 * (PR #56); a regra do servidor está na migration 0012.
 */
function classify(p: Property, v?: Visit): { status: MarkerStatus; label: string } {
  // Classificação canônica: negativo/inconclusivo já analisado NÃO fica
  // "em análise" para sempre; coleta sem has_focus também aparece.
  const focusState = classifyFocusVisit(v);
  if (focusState === "positive") return { status: "focus", label: "Foco positivo" };
  if (focusState === "negative") return { status: "focus_negative", label: "Analisado — negativo" };
  if (focusState === "inconclusive") return { status: "focus_inconclusive", label: "Analisado — inconclusivo" };
  if (focusState === "pending") return { status: "focus_found", label: "Foco em análise" };
  if ((p.type || "").toUpperCase() === "PE" || (p.type || "").toLowerCase() === "strategic_point")
    return { status: "strategic", label: "Ponto Estratégico" };
  if (v?.status === "refused") return { status: "refused", label: "Recusada" };
  if (v?.status === "closed") return { status: "closed", label: "Fechada" };
  if (["visited", "treated", "partial", "partially_visited"].includes(String(v?.status)))
    return { status: "clean", label: "Visitado" };
  if (v) return { status: "clean", label: "Visitado" };
  return { status: "unknown", label: "Não iniciado" };
}

export function BlockOperationalMap({
  open, onOpenChange, sessionId, blockNumber, properties, visits, loading,
}: Props) {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<FilterKey>("all");

  const lastVisitByProp = useMemo(() => {
    const m = new Map<string, Visit>();
    for (const v of [...visits].sort((a, b) => String(a.visit_date ?? "").localeCompare(String(b.visit_date ?? "")))) {
      if (v.property_id) m.set(v.property_id, v);
    }
    return m;
  }, [visits]);

  const filteredProps = useMemo(() => {
    return properties.filter((p) => {
      const v = lastVisitByProp.get(p.id);
      const hasGeo = p.latitude != null && p.longitude != null;
      const t = (p.type || "").toUpperCase();
      switch (filter) {
        case "focus": return classifyFocusVisit(v) !== "none";
        case "refused": return !!v && v.status === "refused";
        case "closed": return !!v && v.status === "closed";
        case "visited": return !!v && v.status === "visited";
        case "pending": return !v;
        case "strategic": return t === "PE" || (p.type || "").toLowerCase() === "strategic_point";
        case "vacant": return t === "TB";
        case "nogeo": return !hasGeo;
        default: return true;
      }
    });
  }, [properties, lastVisitByProp, filter]);

  const points = useMemo(() => {
    return filteredProps
      .filter((p) => p.latitude != null && p.longitude != null)
      .map((p) => {
        const v = lastVisitByProp.get(p.id);
        const cls = classify(p, v);
        const workedDate = v?.visit_date
          ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(v.visit_date))
          : null;
        const nav = `https://www.google.com/maps/dir/?api=1&destination=${p.latitude},${p.longitude}`;
        const popupHtml = `
          <div style="font-family:system-ui;font-size:12px;min-width:180px">
            <div style="font-weight:800;margin-bottom:2px">Nº ${escapeHtml(p.number ?? "—")}${p.complement ? " · " + escapeHtml(p.complement) : ""}</div>
            <div style="color:#64748b;margin-bottom:4px">${escapeHtml(p.street_name ?? "")}</div>
            <div style="margin-bottom:6px"><span style="color:${MARKER_COLORS[cls.status]}">●</span> ${cls.label}</div>
            ${workedDate ? `<div style="color:#059669;margin-bottom:6px;font-weight:700">Trabalhado em ${workedDate}</div>` : ""}
            <div style="display:flex;gap:6px;margin-top:6px">
              <a href="/property/${encodeURIComponent(p.id)}?sessionId=${encodeURIComponent(sessionId)}" style="flex:1;text-align:center;background:#0f172a;color:#fff;padding:6px 8px;border-radius:6px;text-decoration:none;font-weight:700">Abrir Visita</a>
              <a href="${nav}" target="_blank" rel="noopener" style="flex:1;text-align:center;background:#3b82f6;color:#fff;padding:6px 8px;border-radius:6px;text-decoration:none;font-weight:700">🧭 Navegar</a>
            </div>
          </div>
        `;
        return {
          id: p.id,
          lat: p.latitude as number,
          lng: p.longitude as number,
          status: cls.status,
          popupHtml,
          tooltip: `Nº ${p.number ?? "—"}`,
        };
      });
  }, [filteredProps, lastVisitByProp, sessionId]);

  const geoCount = properties.filter((p) => p.latitude != null && p.longitude != null).length;

  const handleClick = (pt: { id: string }) => {
    onOpenChange(false);
    navigate({ to: "/property/$propertyId", params: { propertyId: pt.id }, search: { sessionId } });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl p-0 gap-0 overflow-hidden">
        <DialogHeader className="px-4 pt-4 pb-2">
          <DialogTitle className="text-base">
            Mapa do quarteirão {blockNumber ?? "—"}
          </DialogTitle>
        </DialogHeader>

        <div className="px-4 pb-2">
          <ScrollArea className="w-full">
            <div className="flex gap-2 pb-2">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    "px-3 h-7 rounded-full text-[10px] font-black uppercase tracking-widest whitespace-nowrap transition border",
                    filter === f.key
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-slate-600 border-slate-200",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </ScrollArea>
        </div>

        <div className="px-4 pb-4">
          <SharedMap
            height="65vh"
            loading={loading}
            isEmpty={properties.length === 0 || points.length === 0}
            emptyVariant={properties.length === 0 ? "no-data" : "no-geo"}
            legendEntries={LEGEND}
            legendTrailing={`${geoCount} de ${properties.length} georreferenciados · ${points.length} exibidos`}
          >
            <SharedMarkerLayer points={points} onClick={handleClick} />
          </SharedMap>
        </div>
      </DialogContent>
    </Dialog>
  );
}