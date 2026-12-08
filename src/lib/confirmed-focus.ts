/**
 * Classificação canônica do foco de uma visita (regra de domínio, Gustavo 08/12/2026):
 * um foco só conta como positivo depois que o supervisor lança o resultado do
 * laboratório (`focus_analysis_status = 'positive'`) ou quando há um depósito
 * vinculado com `is_positive = true`. Enquanto está "em análise" (pending, ou sem
 * resultado lançado) o foco NÃO é positivo nem negativo e não pode alimentar
 * estatísticas de positividade — ele vai para a categoria separada "em análise".
 *
 * ÚNICA fonte da regra no app: todos os módulos que precisam classificar um foco
 * (fechamento, validação de turno, estatísticas por área, mapas, rankings,
 * integridade da produção, observações de foco) devem usar `classifyFocusVisit`
 * ou `isConfirmedPositiveVisit` — nunca `has_focus` sozinho. A regra do servidor
 * vive na migration 0012 (`record_focus_result` + `keep_confirmed_daily_focus`):
 * lá, positivo = visita com depósito `is_positive`; visita com status 'positive'
 * sempre tem depósito positivo vinculado (o RPC exige `p_positive` não vazio),
 * então os dois critérios são equivalentes para todo dado alcançável.
 */
export type FocusAnalysisState = "positive" | "pending" | "negative" | "inconclusive" | "none";

export type FocusClassifiableVisit = {
  has_focus?: boolean | null;
  sample_collected?: boolean | null;
  focus_analysis_status?: string | null;
  visit_deposits?: { is_positive?: boolean | null }[] | null;
};

export function classifyFocusVisit(visit: FocusClassifiableVisit | null | undefined): FocusAnalysisState {
  const status = String(visit?.focus_analysis_status ?? "").toLowerCase();
  if (status === "positive") return "positive";
  if (status === "negative") return "negative";
  if (status === "inconclusive") return "inconclusive";
  const deposits = Array.isArray(visit?.visit_deposits) ? visit.visit_deposits : [];
  if (deposits.some((d) => d?.is_positive === true)) return "positive";
  if (visit?.has_focus === true || visit?.sample_collected === true) return "pending";
  return "none";
}

export function isConfirmedPositiveVisit(visit: FocusClassifiableVisit | null | undefined): boolean {
  return classifyFocusVisit(visit) === "positive";
}

export function confirmedFocusVisitIds(deposits: { visit_id: string; is_positive?: boolean | null }[]): Set<string> {
  return new Set(deposits.filter((deposit) => deposit.is_positive === true).map((deposit) => deposit.visit_id));
}
