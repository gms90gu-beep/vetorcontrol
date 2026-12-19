// Shared map infrastructure (Leaflet/OSM) — single source of truth.
// Used by OperationalMapView, GeorefAuditMap.

export type TileProvider = {
  id: string;
  name: string;
  url: string;
  attribution: string;
  maxZoom: number;
  maxNativeZoom?: number;
  subdomains?: string;
};

// Order = fallback priority. OSM is the default because CARTO now requires an API key.
export const TILE_PROVIDERS: TileProvider[] = [
  {
    id: "osm",
    name: "OpenStreetMap",
    url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
    attribution: "© OpenStreetMap",
    maxZoom: 19,
    maxNativeZoom: 19,
  },
  {
    id: "esri-imagery",
    name: "Esri World Imagery",
    url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
    attribution: "© Esri, Maxar, Earthstar Geographics",
    maxZoom: 19,
    maxNativeZoom: 17,
  },
];

export function getProvider(id: string): TileProvider {
  return TILE_PROVIDERS.find((p) => p.id === id) ?? TILE_PROVIDERS[0];
}

// Shared semantic colors for property markers across the app.
export const MARKER_COLORS = {
  focus: "#dc2626",      // foco positivo (vermelho vibrante)
  focus_found: "#ea580c", // foco observado sem confirmação positiva (alerta)
  focus_negative: "#0e7490", // analisado pelo laboratório: negativo
  focus_inconclusive: "#a16207", // analisado pelo laboratório: inconclusivo
  unvisited: "#64748b",  // imóvel sem visita no período selecionado
  abandoned: "#f97316",  // visita abandonada no período selecionado
  pendency: "#f97316",   // pendência (laranja)
  closed: "#f97316",     // fechada/recusada (laranja - mesmo de pendência)
  refused: "#f97316",    // recusa de acesso (laranja - mesmo de pendência)
  strategic: "#3b82f6",  // ponto estratégico (azul)
  clean: "#10b981",      // sem foco / visitado (verde)
  case: "#a855f7",       // caso confirmado (roxo)
  // Auditoria de georreferenciamento
  valid: "#16a34a",
  missing: "#eab308",
  invalid: "#dc2626",
  duplicated: "#9333ea",
  unknown: "#94a3b8",
} as const;

export type MarkerStatus = keyof typeof MARKER_COLORS;

/** Escapa texto de dado operacional antes de interpolar em HTML de popup/tooltip do Leaflet. */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function classifyProperty(p: {
  /** Foco confirmado pelo laboratório — único caso que rende "Foco positivo". */
  has_confirmed_positive_focus?: boolean | null;
  /** Foco encontrado, ainda em análise (sem resultado do laboratório). */
  has_focus_found?: boolean | null;
  /** Resultado do laboratório já lançado: negativo/inconclusivo não é "em análise". */
  focus_analysis_status?: string | null;
  /**
   * @deprecated Coluna legada `properties.had_previous_focus`: sem nenhum
   * escritor no código e sem procedência conhecida — nunca significou
   * "positivo confirmado pelo laboratório". Tratada como foco encontrado
   * (em análise), para não apagar o histórico nem afirmar positividade.
   * Regra de domínio, Gustavo 08/12/2026.
   */
  had_previous_focus?: boolean | null;
  has_pendency?: boolean | null;
  type?: string | null;
}): { status: MarkerStatus; color: string; label: string } {
  if (p.has_confirmed_positive_focus || p.focus_analysis_status === "positive") return { status: "focus", color: MARKER_COLORS.focus, label: "Foco positivo" };
  if (p.focus_analysis_status === "negative") return { status: "focus_negative", color: MARKER_COLORS.focus_negative, label: "Analisado — negativo" };
  if (p.focus_analysis_status === "inconclusive") return { status: "focus_inconclusive", color: MARKER_COLORS.focus_inconclusive, label: "Analisado — inconclusivo" };
  if (p.has_focus_found || p.had_previous_focus) return { status: "focus_found", color: MARKER_COLORS.focus_found, label: "Foco em análise" };
  if (p.has_pendency) return { status: "pendency", color: MARKER_COLORS.pendency, label: "Pendência" };
  if ((p.type || "").toLowerCase() === "strategic_point")
    return { status: "strategic", color: MARKER_COLORS.strategic, label: "Ponto estratégico" };
  return { status: "clean", color: MARKER_COLORS.clean, label: "Sem foco" };
}
