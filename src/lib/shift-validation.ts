/**
 * shift-validation.ts
 * Fechamento inteligente: valida consistência antes de encerrar a jornada.
 *
 * Fonte primária: Dexie (offline-first). Nunca altera dados — só relata.
 */
import { db } from "@/lib/offline/db";
import { classifyFocusVisit, countPendingFoci } from "@/lib/confirmed-focus";
import { listLocal } from "@/lib/offline/repos";
import { toOperationalDate } from "@/lib/operational-date";

export type ShiftIssueSeverity = "error" | "warning";

export interface ShiftIssue {
  code: string;
  severity: ShiftIssueSeverity;
  message: string;
  count?: number;
  detail?: any;
  allowForceClose?: boolean; // Se true, agente pode ignorar este aviso e fechar mesmo assim
}

export interface ShiftValidationScope {
  userId: string;
  sessionId?: string | null;
  blockId?: string | null;
  blockNumber?: string | null;
  workDate: string; // YYYY-MM-DD
}

export interface ShiftValidationReport {
  ok: boolean;
  issues: ShiftIssue[];
  counters: {
    propertiesInScope: number;
    visitsInScope: number;
    depositsLinked: number;
    pendingMutations: number;
    failedMutations: number;
  };
}

/**
 * Contador de mutações escopado ao encerramento: só conta mutações do
 * agente/dia em validação (visitas da jornada, a própria sessão, DWR e
 * RPC de pendências do agente). Antes contava a fila inteira do
 * aparelho, incluindo mutações de outros dias/contextos.
 */
export function mutationBelongsToShiftScope(
  mutation: any,
  scope: { userId: string; sessionId?: string | null; visitIds: Set<string> },
): boolean {
  const payload = mutation?.payload ?? {};
  if (payload.agent_id === scope.userId || payload.user_id === scope.userId) return true;
  if (payload.p_agent_id === scope.userId) return true;
  if (scope.sessionId && (mutation?.pk === scope.sessionId || payload.id === scope.sessionId)) return true;
  if (payload.visit_id && scope.visitIds.has(payload.visit_id)) return true;
  if (payload.id && scope.visitIds.has(payload.id)) return true;
  if (mutation?.pk && scope.visitIds.has(mutation.pk)) return true;
  return false;
}

export async function runShiftValidation(
  scope: ShiftValidationScope,
): Promise<ShiftValidationReport> {
  const issues: ShiftIssue[] = [];

  // ── Imóveis do quarteirão ──────────────────────────────────────────────
  const allProps = await listLocal<any>("properties");
  const allPropIds = new Set(allProps.map((p) => p.id));
  // Candidatos por block_id (verdade) ou pelo número (legado/homônimos).
  // Imóvel com o mesmo número mas block_id de outra localidade é
  // divergente de verdade — antes o filtro por block_id o excluía antes
  // da checagem e PROPERTY_BLOCK_MISMATCH era inalcançável.
  const candidates = allProps.filter((p) => {
    if (scope.blockId && p.block_id && String(p.block_id) === String(scope.blockId)) return true;
    if (scope.blockNumber && p.block_number != null)
      return String(p.block_number) === String(scope.blockNumber);
    return false;
  });
  const mismatched = scope.blockId
    ? candidates.filter((p) => p.block_id && String(p.block_id) !== String(scope.blockId))
    : [];
  const mismatchedIds = new Set(mismatched.map((p) => p.id));
  const propsInScope = candidates.filter((p) => !mismatchedIds.has(p.id));
  const propIds = new Set(propsInScope.map((p) => p.id));

  if (propsInScope.length === 0) {
    issues.push({
      code: "NO_PROPERTIES_LOADED",
      severity: "error",
      message: "Nenhum imóvel carregado para o quarteirão da jornada.",
    });
  }

  if (mismatched.length > 0) {
    issues.push({
      code: "PROPERTY_BLOCK_MISMATCH",
      severity: "error",
      message: `${mismatched.length} imóvel(is) com o mesmo número de quarteirão, mas de outra localidade (block_id divergente).`,
      count: mismatched.length,
    });
  }

  // ── Visitas da jornada ─────────────────────────────────────────────────
  const dayVisits = await listLocal<any>("visits", (v) => {
    if (v.agent_id !== scope.userId) return false;
    // Comparação em America/Sao_Paulo (toOperationalDate), nunca slice(0,10) cru:
    // visit_date é timestamptz (UTC) — cortar a string sem fuso desloca visitas
    // feitas ~21h-24h (fim de expediente) para o dia seguinte, fazendo a validação
    // de encerramento ignorá-las (falso "jornada parcial", falso depósito/foco órfão).
    if (toOperationalDate(v.visit_date) !== scope.workDate) return false;
    if (scope.sessionId && v.field_work_session_id && v.field_work_session_id !== scope.sessionId)
      return false;
    return true;
  });
  // Visitas órfãs de verdade: property_id sem imóvel local. Antes o
  // filtro de escopo excluía essas visitas antes da checagem e
  // ORPHAN_VISITS era inalcançável. Visita de outro quarteirão do mesmo
  // dia (imóvel existe localmente) não é órfã — só fica fora do escopo.
  const orphans = dayVisits.filter((v) => v.property_id && !allPropIds.has(v.property_id));
  const visits = dayVisits.filter(
    (v) => !v.property_id || propIds.size === 0 || propIds.has(v.property_id),
  );
  if (orphans.length > 0) {
    issues.push({
      code: "ORPHAN_VISITS",
      severity: "error",
      message: `${orphans.length} visita(s) sem imóvel vinculado.`,
      count: orphans.length,
    });
  }

  // Imóveis pendentes (sem visita hoje) — NÃO é inconsistência.
  // Faz parte do fluxo normal: a jornada será pausada e retomada depois.
  const visitedProps = new Set(visits.map((v) => v.property_id));
  const pendingProps = propsInScope.filter((p) => !visitedProps.has(p.id));
  if (pendingProps.length > 0) {
    issues.push({
      code: "PARTIAL_JOURNEY",
      severity: "warning",
      message: `Jornada parcial: ${pendingProps.length} imóvel(is) restante(s). Será pausada automaticamente.`,
      count: pendingProps.length,
    });
  }

  // ── Depósitos / Focos ─────────────────────────────────────────────────
  const visitIds = new Set(visits.map((v) => v.id));
  const allDeposits = await listLocal<any>("visit_deposits");
  const linkedDeposits = allDeposits.filter((d) => visitIds.has(d.visit_id));
  const unlinkedDeposits = allDeposits.filter(
    (d) => d.visit_id && !visitIds.has(d.visit_id) && d._session_id === scope.sessionId,
  );
  if (unlinkedDeposits.length > 0) {
    issues.push({
      code: "UNLINKED_DEPOSITS",
      severity: "error",
      message: `${unlinkedDeposits.length} depósito(s) sem visita vinculada.`,
      count: unlinkedDeposits.length,
    });
  }

  // Focos: marcar foco na visita só afirma que um foco foi ENCONTRADO
  // naquele imóvel. O foco fica "em análise" até o resultado do laboratório
  // (outra equipe, pode levar dias) e só depois conta como positivo ou
  // negativo — regra confirmada pelo Gustavo em 08/12/2026. Por isso:
  //  - status "pending" (ou ausente, sem depósito positivo) → AVISO, não bloqueia;
  //  - "negative" / "inconclusive" → foco resolvido, sem issue;
  //  - "positive" sem depósito positivo vinculado → ERRO (inconsistência real).
  const propById = new Map(propsInScope.map((p: any) => [p.id, p]));
  // Classificação canônica compartilhada (confirmed-focus.ts). Só é chamada
  // para visitas com foco encontrado, então o retorno é sempre
  // pending/positive/negative/inconclusive — nunca "none" na prática.
  const focusStatusOf = (v: any): "pending" | "positive" | "negative" | "inconclusive" => {
    const c = classifyFocusVisit({
      ...v,
      visit_deposits: linkedDeposits.filter((d) => d.visit_id === v.id),
    });
    return c === "none" ? "pending" : c;
  };
  const focusDetailOf = (v: any) => {
    const p: any = propById.get(v.property_id);
    const visitDeposits = linkedDeposits.filter((d) => d.visit_id === v.id && d.type_code);
    const depositTypes = visitDeposits.map((d) => String(d.type_code));
    // Quantidade por tipo de depósito (1 foco = 1 unidade de depósito com
    // foco — ver confirmed-focus.ts).
    const depositQuantities: Record<string, number> = {};
    for (const d of visitDeposits) {
      const code = String(d.type_code);
      depositQuantities[code] = (depositQuantities[code] ?? 0) + (Number(d.quantity) || 0);
    }
    return {
      visit_id: v.id,
      property_id: v.property_id ?? null,
      property_number: p?.number ?? null,
      property_label: p ? `Imóvel ${p.number ?? ""}`.trim() : null,
      street: p?.street ?? p?.address ?? null,
      deposit_types: Array.from(new Set(depositTypes)),
      deposit_quantities: depositQuantities,
    };
  };
  const focusVisits = visits.filter((v) => v.has_focus);
  const confirmedPositiveWithoutDeposit = focusVisits.filter(
    (v) =>
      focusStatusOf(v) === "positive" &&
      !linkedDeposits.some((d) => d.visit_id === v.id && d.is_positive),
  );
  if (confirmedPositiveWithoutDeposit.length > 0) {
    issues.push({
      code: "FOCI_WITHOUT_DEPOSIT",
      severity: "error",
      message: `${confirmedPositiveWithoutDeposit.length} foco(s) positivo(s) sem depósito registrado.`,
      count: confirmedPositiveWithoutDeposit.length,
      detail: confirmedPositiveWithoutDeposit.map(focusDetailOf),
    });
  }
  const pendingFocusVisits = focusVisits.filter((v) => focusStatusOf(v) === "pending");
  // 1 foco = 1 unidade de depósito com foco (Σ quantity dos depósitos com
  // focus_found da visita). Visita pendente sem depósito identificado conta
  // como 1 unidade — o foco existe, só não foi identificado (ver
  // identify_focus_deposits, migration 0015). O erro FOCI_WITHOUT_DEPOSIT
  // acima continua POR VISITA (é checagem de inconsistência, não contagem
  // de focos) e não muda.
  const pendingFocusUnits = pendingFocusVisits.reduce((sum, v) => {
    const units = countPendingFoci(linkedDeposits.filter((d) => d.visit_id === v.id));
    return sum + (units > 0 ? units : 1);
  }, 0);
  if (pendingFocusVisits.length > 0) {
    issues.push({
      code: "FOCI_PENDING_LAB_RESULT",
      severity: "warning",
      message: `${pendingFocusUnits} foco(s) aguardando resultado do laboratório.`,
      count: pendingFocusUnits,
      detail: pendingFocusVisits.map(focusDetailOf),
    });
  }

  // ── Fila de sincronização (escopada a este encerramento) ─────────────
  const allMutations = await db.mutations.toArray();
  const scopedMutations = allMutations.filter((m) =>
    mutationBelongsToShiftScope(m, { userId: scope.userId, sessionId: scope.sessionId, visitIds }),
  );
  const pendingMutations = scopedMutations.filter((m) => m.status === "pending").length;
  const failedMutations = scopedMutations.filter((m) => m.status === "error").length;

  // Fila aguardando envio — apenas AVISO (pode estar offline).
  if (pendingMutations > 0) {
    issues.push({
      code: "PENDING_MUTATIONS",
      severity: "warning",
      message: `${pendingMutations} sincronização(ões) pendente(s). Serão enviadas quando houver internet.`,
      count: pendingMutations,
    });
  }
  // Fila com erro — AVISO + permitir force close
  // (em vez de bloqueante, tenta retry e deixa fechar mesmo assim se quiser)
  if (failedMutations > 0) {
    issues.push({
      code: "FAILED_MUTATIONS",
      severity: "warning", // Mudado de "error" para "warning"
      message: `${failedMutations} mutação(ões) com erro de sincronização. Pressione "Retry" para tentar novamente ou "Fechar Mesmo Assim" para prosseguir.`,
      count: failedMutations,
      allowForceClose: true, // Novo flag: permite fechar mesmo com aviso
    });
  }

  const report: ShiftValidationReport = {
    ok: issues.every((i) => i.severity !== "error"),
    issues,
    counters: {
      propertiesInScope: propsInScope.length,
      visitsInScope: visits.length,
      depositsLinked: linkedDeposits.length,
      pendingMutations,
      failedMutations,
    },
  };

  console.log("[SHIFT_VALIDATION]", {
    session_id: scope.sessionId,
    block: scope.blockNumber || scope.blockId,
    work_date: scope.workDate,
    ok: report.ok,
    issues: report.issues.map((i) => ({ code: i.code, sev: i.severity, count: i.count })),
    counters: report.counters,
  });

  return report;
}

export function canForceClose(role?: string | null): boolean {
  const r = (role || "").toLowerCase();
  return r === "admin_master" || r === "admin" || r === "supervisor" || r === "coordenador";
}
