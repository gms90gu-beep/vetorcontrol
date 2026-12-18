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
 * ou `isConfirmedPositiveVisit` — nunca `has_focus` sozinho. Para CONTAR
 * focos, a unidade é o depósito (1 foco = 1 unidade de depósito com foco):
 * usar `countConfirmedFoci` / `countPendingFoci` / `countFoundFoci` — nunca
 * +1 por visita. A regra do servidor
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
  visit_deposits?: FocusDepositLike[] | null;
};

/** Uma linha de `visit_deposits` no que interessa à contagem de focos. */
export type FocusDepositLike = {
  type_code?: string | null;
  is_positive?: boolean | null;
  quantity?: number | null;
  focus_found?: boolean | null;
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

/**
 * Contagem canônica de focos por UNIDADE de depósito (regra de domínio,
 * Gustavo 08/12/2026, 17:30): **1 foco = 1 unidade de depósito com foco**.
 * Uma residência/visita pode ter MAIS DE UM foco — um por depósito com foco
 * (ex.: foco no depósito C e no A1 = 2 focos na mesma visita; 2 depósitos
 * tipo B com foco = 2 focos). Todos os módulos de contagem devem usar estes
 * helpers — nunca `has_focus` sozinho e nunca +1 por visita. É a mesma unidade
 * do servidor: `positive_foci` do refresh de `record_focus_result` e do trigger
 * `keep_confirmed_daily_focus` é SUM(quantity) dos depósitos positivos, igual
 * ao total de `foci_by_type` (migrations 0012/0015, 0025).
 *
 * Legado: depósito com `focus_found` NULL e `is_positive = true` conta como
 * foco encontrado e positivo (mesmo fallback já usado na tela do imóvel).
 * Depósito positivo sem quantidade registrada soma 0 unidades — o servidor
 * soma `quantity` do mesmo jeito, então app e servidor concordam.
 */
export function countConfirmedFoci(deposits: FocusDepositLike[] | null | undefined): number {
  if (!Array.isArray(deposits)) return 0;
  return deposits.reduce(
    (sum, d) => sum + (d?.is_positive === true ? Math.max(0, Number(d.quantity) || 0) : 0),
    0,
  );
}

/** Unidades de depósito com foco ENCONTRADO (marcado pelo agente na visita). */
export function countFoundFoci(deposits: FocusDepositLike[] | null | undefined): number {
  if (!Array.isArray(deposits)) return 0;
  return deposits.reduce((sum, d) => {
    const found = d?.focus_found === true || (d?.focus_found == null && d?.is_positive === true);
    return sum + (found ? Math.max(0, Number(d.quantity) || 0) : 0);
  }, 0);
}

/**
 * Unidades de depósito com foco aguardando resultado do laboratório. No nível
 * do depósito a conta é a mesma de `countFoundFoci` — o "pendente" é um
 * atributo da VISITA (classificação `pending` de `classifyFocusVisit`); quem
 * chama filtra as visitas pendentes primeiro e soma os focos encontrados
 * de cada uma.
 */
export function countPendingFoci(deposits: FocusDepositLike[] | null | undefined): number {
  return countFoundFoci(deposits);
}

/**
 * Resumo de focos de um conjunto de visitas separando confirmados (só
 * positivo de laboratório, Σ quantity dos depósitos positivos) de
 * em análise (foco encontrado aguardando resultado, Σ quantity dos
 * depósitos com focus_found; coleta sem depósito identificado conta 1
 * unidade para não sumir da tela). Negativo/inconclusivo não entra em
 * nenhum dos dois. Usado pelo dashboard do agente para não contar
 * `has_focus` por visita.
 */
export function summarizeFocusVisits(
  visits: FocusClassifiableVisit[] | null | undefined,
): { confirmed: number; pending: number } {
  let confirmed = 0;
  let pending = 0;
  for (const visit of visits ?? []) {
    const deposits = Array.isArray(visit?.visit_deposits) ? visit.visit_deposits : [];
    const state = classifyFocusVisit(visit);
    if (state === "positive") confirmed += countConfirmedFoci(deposits);
    else if (state === "pending") {
      const units = countPendingFoci(deposits);
      pending += units > 0 ? units : 1;
    }
  }
  return { confirmed, pending };
}
