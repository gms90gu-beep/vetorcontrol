import { validateReportRange, dailyDepositTotal } from "@/lib/management-metrics";
import { countConfirmedFoci, countFoundFoci } from "@/lib/confirmed-focus";
import { readManagementProfiles } from "@/lib/management-profiles";
import { scopeMapPendencies, type MapPendencyScope } from "@/lib/map-pendency-scope";
import { summarizePendencyCycles } from "@/lib/pendency-summary";
import { mapVisitInPeriod } from "@/lib/map-visit-period";
import { readAllQueryPages } from "@/lib/query-pages";
import { sessionsMissingDailyRecord } from "@/lib/production-summary";
/**
 * Wave C — Admin Master executive dashboard, pendency report,
 * heatmap aggregations. Reads exclusively from daily_work_records,
 * RG (boletins_rg/properties/blocks), and property_pendencies.
 */
import { createServerFn } from "@tanstack/react-start";
import { resolvePermittedAgentIds } from "@/lib/team-scope";
import { operationalDateBoundsUtcIso } from "@/lib/operational-date";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildPropertyCycleHistory, type PropertyCycleHistory, type PropertyCycleVisit } from "@/lib/map-cycle-history";

function sumDepJson(j: any): number {
  if (!j || typeof j !== "object") return 0;
  return ["a1", "a2", "b", "c", "d1", "d2", "e"].reduce(
    (acc, k) => acc + (Number((j as any)[k]) || 0),
    0,
  );
}

async function fetchAllPages<T>(query: any, pageSize = 1000, maxRows = 50000): Promise<{ rows: T[]; truncated: boolean }> {
  const rows: T[] = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < pageSize) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

async function requireAdminOrSupervisor(supabase: any, userId: string) {
  const { data: role } = await supabase.rpc("get_user_role", { u_id: userId });
  const r = (role as string) || "";
  if (!["admin_master", "coordenador", "supervisor"].includes(r)) {
    throw new Error("Forbidden: requer supervisor ou admin_master");
  }
  return r as "admin_master" | "coordenador" | "supervisor";
}

// ─────────────────────────────────────────────────────────────
// EXECUTIVE DASHBOARD
// ─────────────────────────────────────────────────────────────
export interface ExecutiveDashboardResult {
  warnings: string[];
  scope: string;
  filters: {
    from: string;
    to: string;
    cycleId: string | null;
    supervisorId: string | null;
    agentId: string | null;
    municipality: string | null;
  };
  kpis: {
    daily_records: number;
    agents_active: number;
    properties_worked: number;
    properties_closed: number;
    blocks_worked: number;
    strategic_points: number;
    deposits_total: number;
    deposits_treated: number;
    deposits_eliminated: number;
    positive_foci: number;
    tubitos_used: number;
    larvae_collected: number;
    cargas_collected: number;
    pendencies_open: number;
  };
  by_supervisor: Array<{
    supervisor_id: string | null;
    supervisor_name: string;
    agents: number;
    properties_worked: number;
    positive_foci: number;
    deposits_total: number;
  }>;
  by_municipality: Array<{
    city: string;
    records: number;
    properties_worked: number;
    positive_foci: number;
  }>;
  top_agents: Array<{
    agent_id: string;
    full_name: string;
    properties_worked: number;
    positive_foci: number;
  }>;
}

export const getExecutiveDashboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: {
      from: string;
      to: string;
      cycleId?: string | null;
      supervisorId?: string | null;
      agentId?: string | null;
      municipality?: string | null;
    }) => validateReportRange(input),
  )
  .handler(async ({ data, context }): Promise<ExecutiveDashboardResult> => {
    const { supabase, userId } = context;
    const role = await requireAdminOrSupervisor(supabase, userId);

    const profiles = (await readManagementProfiles(supabase, userId, role)).filter((p) =>
      ["agente", "agent"].includes(p.role) && (!data.supervisorId || p.supervisor_id === data.supervisorId)
      && (!data.municipality || p.city === data.municipality));

    const profileById = new Map<string, any>((profiles ?? []).map((p: any) => [p.id, p]));

    // Supervisor names lookup
    const supIds = Array.from(
      new Set((profiles ?? []).map((p: any) => p.supervisor_id).filter(Boolean)),
    );
    const supervisorNameById = new Map<string, string>();
    if (supIds.length > 0) {
      const { data: sups } = await supabase.from("profiles").select("id, full_name").in("id", supIds);
      for (const s of (sups ?? []) as any[]) supervisorNameById.set(s.id, s.full_name || "Sem nome");
    }

    const profileIds = (profiles ?? []).map((p: any) => p.id);
    console.log("[RBAC_ROLE]", role, "[RBAC_PROFILE]", userId, "[RBAC_SCOPE]", profileIds.length);
    if (profileIds.length === 0) {
      return emptyDashboard(role, data);
    }

    let scopedProfiles = profileIds;
    if (data.agentId) scopedProfiles = scopedProfiles.filter((id) => id === data.agentId);
    if (scopedProfiles.length === 0) return emptyDashboard(role, data);

    let dwrQ = supabase
      .from("daily_work_records")
      .select("*")
      .in("agent_id", scopedProfiles)
      .gte("work_date", data.from)
      .lte("work_date", data.to).eq("status", "completed").not("end_time", "is", null);
    if (data.cycleId) dwrQ = dwrQ.eq("cycle_id", data.cycleId);
    const dwrResult = await fetchAllPages<any>(dwrQ.order("id"));
    const dwr = dwrResult.rows;
    const warnings: string[] = [];
    if (dwrResult.truncated) warnings.push("O relatório atingiu o limite de segurança de 50.000 diárias; refine o período.");

    let sessionQ = supabase
      .from("field_work_sessions")
      .select("id, user_id, session_date, status")
      .in("user_id", scopedProfiles)
      .gte("session_date", data.from)
      .lte("session_date", data.to);
    if (data.cycleId) sessionQ = sessionQ.eq("cycle_id", data.cycleId);
    const sessionResult = await fetchAllPages<any>(sessionQ.order("id"));
    if (sessionResult.truncated) warnings.push("A consulta de jornadas atingiu 50.000 registros; refine o período.");
    const missingDaily = sessionsMissingDailyRecord(sessionResult.rows, dwr);
    if (missingDaily.length > 0) {
      warnings.push(`${missingDaily.length} jornada(s) encerrada(s) sem boletim diário encerrado; revise a reconciliação antes de concluir o período.`);
    }

    // Pendencies open (no resolved_at) — agent_id é profile_id
    let pendOpenQ = supabase
      .from("property_pendencies")
      .select("*", { count: "exact", head: true })
      .is("resolved_at", null)
      .in("agent_id", scopedProfiles);
    if (data.cycleId) pendOpenQ = pendOpenQ.eq("cycle_id", data.cycleId);
    const { count: pendOpen, error: pendError } = await pendOpenQ;
    if (pendError) throw pendError;
    console.log("[RBAC_RESULT]", "dwr", (dwr ?? []).length, "pend_open", pendOpen ?? 0);

    const kpis = {
      daily_records: 0,
      agents_active: 0,
      properties_worked: 0,
      properties_closed: 0,
      blocks_worked: 0,
      strategic_points: 0,
      deposits_total: 0,
      deposits_treated: 0,
      deposits_eliminated: 0,
      positive_foci: 0,
      tubitos_used: 0,
      larvae_collected: 0,
      cargas_collected: 0,
      pendencies_open: pendOpen ?? 0,
    };

    const activeAgents = new Set<string>();
    const bySup = new Map<string | null, ExecutiveDashboardResult["by_supervisor"][number]>();
    const byCity = new Map<string, ExecutiveDashboardResult["by_municipality"][number]>();
    const byAgent = new Map<string, ExecutiveDashboardResult["top_agents"][number]>();

    for (const r of (dwr ?? []) as any[]) {
      const depTotal = dailyDepositTotal(r);
      kpis.daily_records++;
      kpis.properties_worked += +r.properties_worked || 0;
      kpis.properties_closed += +r.properties_closed || 0;
      kpis.blocks_worked += +r.blocks_worked || 0;
      kpis.strategic_points += +r.strategic_points_worked || 0;
      kpis.deposits_total += depTotal;
      kpis.deposits_treated += +r.deposits_treated || 0;
      kpis.deposits_eliminated += +r.deposits_eliminated || 0;
      kpis.positive_foci += +r.positive_foci || 0;
      kpis.tubitos_used += +r.tubitos_used || 0;
      kpis.larvae_collected += +r.larvae_collected || 0;
      kpis.cargas_collected += +r.cargas_collected || 0;
      activeAgents.add(r.agent_id);

      const prof = profileById.get(r.agent_id);
      const supId = prof?.supervisor_id ?? null;
      const supKey = supId ?? "—";
      if (!bySup.has(supKey)) {
        bySup.set(supKey, {
          supervisor_id: supId,
          supervisor_name: supId ? supervisorNameById.get(supId) || "Supervisor" : "Sem supervisor",
          agents: 0,
          properties_worked: 0,
          positive_foci: 0,
          deposits_total: 0,
        });
      }
      const supRow = bySup.get(supKey)!;
      supRow.properties_worked += +r.properties_worked || 0;
      supRow.positive_foci += +r.positive_foci || 0;
      supRow.deposits_total += depTotal;

      const city = prof?.city || "—";
      if (!byCity.has(city)) byCity.set(city, { city, records: 0, properties_worked: 0, positive_foci: 0 });
      const cRow = byCity.get(city)!;
      cRow.records++;
      cRow.properties_worked += +r.properties_worked || 0;
      cRow.positive_foci += +r.positive_foci || 0;

      if (!byAgent.has(r.agent_id)) {
        byAgent.set(r.agent_id, {
          agent_id: r.agent_id,
          full_name: prof?.full_name || "Sem nome",
          properties_worked: 0,
          positive_foci: 0,
        });
      }
      const aRow = byAgent.get(r.agent_id)!;
      aRow.properties_worked += +r.properties_worked || 0;
      aRow.positive_foci += +r.positive_foci || 0;
    }

    // Count unique agents per supervisor (in scope, with records)
    const supAgentSet = new Map<string, Set<string>>();
    for (const r of (dwr ?? []) as any[]) {
      const prof = profileById.get(r.agent_id);
      const supKey = prof?.supervisor_id ?? "—";
      if (!supAgentSet.has(supKey)) supAgentSet.set(supKey, new Set());
      supAgentSet.get(supKey)!.add(r.agent_id);
    }
    for (const [k, row] of bySup) row.agents = supAgentSet.get(k as any)?.size ?? 0;

    kpis.agents_active = activeAgents.size;

    return {
      scope: role,
      warnings,
      filters: {
        from: data.from,
        to: data.to,
        cycleId: data.cycleId ?? null,
        supervisorId: data.supervisorId ?? null,
        agentId: data.agentId ?? null,
        municipality: data.municipality ?? null,
      },
      kpis,
      by_supervisor: Array.from(bySup.values()).sort((a, b) => b.properties_worked - a.properties_worked),
      by_municipality: Array.from(byCity.values()).sort((a, b) => b.properties_worked - a.properties_worked),
      top_agents: Array.from(byAgent.values())
        .sort((a, b) => b.properties_worked - a.properties_worked)
        .slice(0, 10),
    };
  });

function emptyDashboard(role: string, data: any): ExecutiveDashboardResult {
  return {
    scope: role,
    warnings: [],
    filters: {
      from: data.from,
      to: data.to,
      cycleId: data.cycleId ?? null,
      supervisorId: data.supervisorId ?? null,
      agentId: data.agentId ?? null,
      municipality: data.municipality ?? null,
    },
    kpis: {
      daily_records: 0, agents_active: 0, properties_worked: 0, properties_closed: 0,
      blocks_worked: 0, strategic_points: 0, deposits_total: 0, deposits_treated: 0,
      deposits_eliminated: 0, positive_foci: 0, tubitos_used: 0, larvae_collected: 0,
      cargas_collected: 0, pendencies_open: 0,
    },
    by_supervisor: [], by_municipality: [], top_agents: [],
  };
}

// ─────────────────────────────────────────────────────────────
// PENDENCY REPORT
// ─────────────────────────────────────────────────────────────
export interface PendencyRow {
  pendency_id: string;
  property_id: string;
  property_number: string | null;
  property_type: string | null;
  street: string | null;
  block_number: string | null;
  agent_id: string | null;
  cycle_id: string | null;
  week_id: string | null;
  agent_name: string;
  current_status: string;
  reason: string | null;
  attempt_count: number;
  last_attempt_at: string | null;
  resolved_at: string | null;
}

export interface PendencyReportResult {
  total_open: number;
  total_resolved: number;
  rows: PendencyRow[];
  by_status: Record<string, number>;
}

export const getPendencyReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: {
    supervisorId?: string | null;
    cycleId?: string | null;
    weekId?: string | null;
    onlyOpen?: boolean;
    excludeCycleId?: string | null;
    limit?: number;
  }) => input)
  .handler(async ({ data, context }): Promise<PendencyReportResult> => {
    const { supabase, userId } = context;
    const role = await requireAdminOrSupervisor(supabase, userId);

    const profiles = (await readManagementProfiles(supabase, userId, role)).filter((p) =>
      ["agente", "agent"].includes(p.role) && (!data.supervisorId || p.supervisor_id === data.supervisorId));
    const profileIds = (profiles ?? []).map((p: any) => p.id);
    const nameByProfile = new Map((profiles ?? []).map((p: any) => [p.id, p.full_name || "Sem nome"]));

    console.log("[RBAC_ROLE]", role, "[RBAC_PROFILE]", userId, "[RBAC_SCOPE]", profileIds.length);
    if (profileIds.length === 0) {
      return { total_open: 0, total_resolved: 0, rows: [], by_status: {} };
    }

    // property_pendencies.agent_id armazena profile_id
    let q = supabase
      .from("property_pendencies")
      .select("*")
      .in("agent_id", profileIds)
      .order("last_attempt_at", { ascending: false }).order("id");
    if (data.onlyOpen) q = q.is("resolved_at", null);
    if (data.cycleId) q = q.eq("cycle_id", data.cycleId);
    if (data.excludeCycleId) q = q.or(`cycle_id.is.null,cycle_id.neq.${data.excludeCycleId}`);
    if (data.weekId) q = q.eq("week_id", data.weekId);
    const pends = await readAllQueryPages<any>(q);
    console.log("[RBAC_RESULT]", "pendencies", (pends ?? []).length);

    const propIds = Array.from(new Set((pends ?? []).map((p: any) => p.property_id).filter(Boolean)));
    const propsById = new Map<string, any>();
    if (propIds.length > 0) {
      const props = await readAllQueryPages<any>(supabase
        .from("properties")
        .select("id, number, street_name, block_number, type")
        .in("id", propIds).order("id"));
      for (const p of (props ?? []) as any[]) propsById.set(p.id, p);
    }

    let totalOpen = 0;
    let totalResolved = 0;
    const byStatus: Record<string, number> = {};
    const rows: PendencyRow[] = [];
    for (const p of (pends ?? []) as any[]) {
      const prop = propsById.get(p.property_id) || {};
      const status = String(p.current_status || "—");
      byStatus[status] = (byStatus[status] || 0) + 1;
      if (p.resolved_at) totalResolved++;
      else totalOpen++;
      rows.push({
        pendency_id: p.id,
        property_id: p.property_id,
        property_number: prop.number ?? null,
        property_type: prop.type ?? null,
        street: prop.street_name ?? null,
        block_number: prop.block_number ?? null,
        agent_id: p.agent_id,
        cycle_id: p.cycle_id ?? null,
        week_id: p.week_id ?? null,
        agent_name: p.agent_id ? nameByProfile.get(p.agent_id) || "Sem nome" : "Sem agente",
        current_status: status,
        reason: p.reason ?? null,
        attempt_count: p.attempt_count ?? 0,
        last_attempt_at: p.last_attempt_at,
        resolved_at: p.resolved_at,
      });
    }

    return { total_open: totalOpen, total_resolved: totalResolved, rows, by_status: byStatus };
  });

export const getPendencyHistoricalSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { currentCycleId: string | null }) => input)
  .handler(async ({ data, context }) => {
    const role = await requireAdminOrSupervisor(context.supabase, context.userId);
    const ids = await resolvePermittedAgentIds(context.supabase, context.userId, role);
    if (ids?.length === 0) return [];
    let query = context.supabase.from("property_pendencies").select("id, cycle_id, resolved_at").order("id");
    if (ids) query = query.in("agent_id", ids);
    return summarizePendencyCycles(await readAllQueryPages(query), data.currentCycleId);
  });

// ─────────────────────────────────────────────────────────────
// HEATMAP (block-level aggregation)
// ─────────────────────────────────────────────────────────────
export interface HeatmapPoint {
  block_number: string;
  latitude: number | null;
  longitude: number | null;
  properties_worked: number;
  positive_foci: number;
  deposits_total: number;
}

export interface HeatmapResult {
  from: string;
  to: string;
  points: HeatmapPoint[];
  totals: { properties_worked: number; positive_foci: number; deposits_total: number };
}

export const getHeatmapData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { from: string; to: string; cycleIds?: string[] | null; agentId?: string | null }) => input)
  .handler(async ({ data, context }): Promise<HeatmapResult> => {
    const { supabase, userId } = context;
    const role = await requireAdminOrSupervisor(supabase, userId);

    // Escopo único por profile_id (DWR.agent_id e boletins_rg.agent_id são profile_id)
    const profileIdsScope = await resolvePermittedAgentIds(supabase, userId, role, data.agentId);
    console.log("[RBAC_ROLE]", role, "[RBAC_PROFILE]", userId, "[RBAC_SCOPE]", profileIdsScope?.length ?? "all");

    let dwrQ = supabase
      .from("daily_work_records")
      .select("agent_id, properties_worked, positive_foci, deposits_by_type")
      .gte("work_date", data.from)
      .lte("work_date", data.to);
    if (profileIdsScope !== null) {
      if (profileIdsScope.length === 0) return { from: data.from, to: data.to, points: [], totals: zeroHeat() };
      dwrQ = dwrQ.in("agent_id", profileIdsScope);
    }
    if (data.cycleIds) {
      if (!data.cycleIds.length) return { from: data.from, to: data.to, points: [], totals: zeroHeat() };
      dwrQ = dwrQ.in("cycle_id", data.cycleIds);
    }
    const dwr = await readAllQueryPages(dwrQ.order("id"));
    console.log("[RBAC_RESULT]", "dwr", (dwr ?? []).length);

    const { data: blocks } = await supabase
      .from("blocks")
      .select("number, latitude, longitude");
    const blockMap = new Map<string, any>();
    for (const b of (blocks ?? []) as any[]) blockMap.set(String(b.number), b);

    // Boletins do escopo → quarteirões por profile_id
    let bolQ = supabase.from("boletins_rg").select("agent_id, block_number");
    if (profileIdsScope) bolQ = bolQ.in("agent_id", profileIdsScope);
    const { data: boletins } = await bolQ;
    const agentBlocks = new Map<string, Set<string>>();
    for (const b of (boletins ?? []) as any[]) {
      if (!b.agent_id || !b.block_number) continue;
      if (!agentBlocks.has(b.agent_id)) agentBlocks.set(b.agent_id, new Set());
      agentBlocks.get(b.agent_id)?.add(String(b.block_number));
    }

    const byBlock = new Map<string, HeatmapPoint>();
    const totals = zeroHeat();
    for (const r of (dwr ?? []) as any[]) {
      const blocks = agentBlocks.get(r.agent_id) ?? null;
      const pw = +r.properties_worked || 0;
      const pf = +r.positive_foci || 0;
      const dt = sumDepJson(r.deposits_by_type);
      totals.properties_worked += pw;
      totals.positive_foci += pf;
      totals.deposits_total += dt;
      if (!blocks || blocks.size === 0) continue;
      const share = 1 / blocks.size;
      for (const bn of blocks) {
        if (!byBlock.has(bn)) {
          const meta = blockMap.get(bn) || {};
          byBlock.set(bn, {
            block_number: bn,
            latitude: meta.latitude ?? null,
            longitude: meta.longitude ?? null,
            properties_worked: 0,
            positive_foci: 0,
            deposits_total: 0,
          });
        }
        const point = byBlock.get(bn)!;
        point.properties_worked += Math.round(pw * share);
        point.positive_foci += Math.round(pf * share);
        point.deposits_total += Math.round(dt * share);
      }
    }

    return { from: data.from, to: data.to, points: Array.from(byBlock.values()), totals };
  });

function zeroHeat() {
  return { properties_worked: 0, positive_foci: 0, deposits_total: 0 };
}

// ─────────────────────────────────────────────────────────────
// PROPERTY-LEVEL POINTS — usa coordenadas oficiais de properties
// ─────────────────────────────────────────────────────────────
export interface PropertyMapPoint {
  id: string;
  number: string | null;
  street: string | null;
  block_number: string | null;
  locality: string | null;
  latitude: number;
  longitude: number;
  status: string | null;
  last_visit_status: string | null;
  has_pendency: boolean;
  has_observed_focus: boolean;
  has_positive_focus: boolean;
  sample_pending_count?: number;
  sample_negative_count?: number;
  sample_inconclusive_count?: number;
  is_strategic: boolean;

  boletim_id: string | null;
  agent_name: string | null;
  last_visit_at: string | null;
  deposits_found: number;
  focus_found_count: number;
  positive_foci_count: number;
  pendency_count: number;
  is_recurrent: boolean;
  risk_score: number;
  risk_level: "low" | "med" | "high";
}

export interface BlockRiskScore {
  block_number: string;
  locality: string | null;
  score: number;
  level: "low" | "med" | "high";
  props_count: number;
  focus_count: number;
  focus_found_count: number;
  pending_count: number;
  centroid: { lat: number; lng: number };
}

export interface GpsCoverage {
  properties_total: number;
  properties_geo: number;
  coverage_pct: number;
  blocks_total: number;
  blocks_geo: number;
}

function riskLevel(score: number): "low" | "med" | "high" {
  if (score >= 6) return "high";
  if (score >= 3) return "med";
  return "low";
}

async function scopedProfileIds(
  supabase: any,
  userId: string,
  role: "admin_master" | "coordenador" | "supervisor",
): Promise<string[] | null> {
  return resolvePermittedAgentIds(supabase, userId, role);
}

export interface MapCycleOption {
  id: string;
  name: string;
  number: number | null;
  year: number | null;
  start_date: string;
  end_date: string;
  status: string;
}

export const getMapCycleOptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<MapCycleOption[]> => {
    const { supabase, userId } = context;
    await requireAdminOrSupervisor(supabase, userId);
    const { data, error } = await supabase
      .from("cycles")
      .select("id, name, number, year, start_date, end_date, status")
      .order("year", { ascending: false })
      .order("number", { ascending: true });
    if (error) throw new Error(`Falha ao carregar ciclos do mapa: ${error.message}`);
    return (data ?? []) as MapCycleOption[];
  });

export const getPropertyCycleHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { propertyId: string; year: number }) => input)
  .handler(async ({ data, context }): Promise<PropertyCycleHistory[]> => {
    const { supabase, userId } = context;
    const role = await requireAdminOrSupervisor(supabase, userId);
    const year = Number(data.year);
    if (!data.propertyId || !Number.isInteger(year) || year < 2000 || year > 2200) {
      throw new Error("Imóvel ou ano inválido.");
    }

    const profileIds = await scopedProfileIds(supabase, userId, role);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: property, error: propertyError } = await supabaseAdmin
      .from("properties")
      .select("id, boletim_id")
      .eq("id", data.propertyId)
      .maybeSingle();
    if (propertyError) throw new Error(`Falha ao carregar imóvel: ${propertyError.message}`);
    if (!property?.boletim_id) throw new Error("Imóvel sem vínculo com o RG.");

    const { data: boletim, error: boletimError } = await supabaseAdmin
      .from("boletins_rg")
      .select("id, agent_id")
      .eq("id", property.boletim_id)
      .maybeSingle();
    if (boletimError) throw new Error(`Falha ao validar o escopo do imóvel: ${boletimError.message}`);
    if (!boletim || (profileIds !== null && !profileIds.includes(boletim.agent_id))) {
      throw new Error("Forbidden");
    }

    const { data: cycles, error: cycleError } = await supabase
      .from("cycles")
      .select("id, name, number, year, status, start_date, end_date")
      .eq("year", year)
      .order("number", { ascending: true });
    if (cycleError) throw new Error(`Falha ao carregar ciclos do ano: ${cycleError.message}`);
    const yearCycles = cycles ?? [];
    if (yearCycles.length === 0) return [];

    const cycleIds = yearCycles.map((cycle: any) => cycle.id);
    const { data: visits, error: visitError } = await supabase
      .from("visits")
      .select("*")
      .eq("property_id", data.propertyId)
      .gte("visit_date", operationalDateBoundsUtcIso(`${year}-01-01`).startIso)
      .lte("visit_date", operationalDateBoundsUtcIso(`${year}-12-31`).endIso)
      .order("visit_date", { ascending: false });
    if (visitError) throw new Error(`Falha ao carregar histórico de visitas: ${visitError.message}`);

    const historyVisitIds = ((visits ?? []) as any[]).map((visit) => visit.id);
    const { data: historyDeposits, error: historyDepositError } = historyVisitIds.length
      ? await supabase.from("visit_deposits").select("visit_id, is_positive").in("visit_id", historyVisitIds)
      : { data: [], error: null };
    if (historyDepositError) throw historyDepositError;
    const historyPositiveIds = new Set((historyDeposits ?? []).filter((d) => d.is_positive).map((d) => d.visit_id));
    const normalizedVisits: PropertyCycleVisit[] = ((visits ?? []) as any[]).map((visit) => ({
        id: visit.id,
        cycle_id: visit.cycle_id,
        visit_date: visit.visit_date,
        status: String(visit.status ?? ""),
        has_focus: Boolean(visit.has_focus),
        focus_analysis_status: visit.focus_analysis_status ?? (historyPositiveIds.has(visit.id) ? "positive" : visit.sample_collected ? "pending" : null),
        activity_type: String(visit.activity_type ?? ""),
        notes: visit.notes ?? null,
        treatment_amount: visit.treatment_amount ?? null,
        elimination_amount: visit.elimination_amount ?? null,
        treated_deposits: visit.treated_deposits ?? null,
        sample_collected: visit.sample_collected ?? null,
        is_recovered: visit.is_recovered ?? null,
      }));

    return buildPropertyCycleHistory(yearCycles as any[], normalizedVisits, year);
  });

/** @deprecated kept for compat — use scopedProfileIds */
async function scopedAgentIds(
  supabase: any,
  userId: string,
  role: "admin_master" | "coordenador" | "supervisor",
): Promise<string[] | null> {
  const profileIds = await scopedProfileIds(supabase, userId, role);
  if (profileIds === null) return null;
  if (profileIds.length === 0) return [];
  const { data: agents } = await supabase
    .from("agents").select("id").in("profile_id", profileIds);
  return (agents ?? []).map((a: any) => a.id);
}

async function readPropertyMapPoints(data: { from: string; to: string; cycleIds?: string[] | null; agentId?: string | null; pendencyScope?: MapPendencyScope }, context: { supabase: any; userId: string }): Promise<{ points: PropertyMapPoint[]; truncated: boolean; focus_without_gps: number }> {
    const { supabase, userId } = context;
    const role = await requireAdminOrSupervisor(supabase, userId);
    // boletins_rg.agent_id armazena profile_id → escopo por profile_ids
    let profileIds = await scopedProfileIds(supabase, userId, role);
    if (data.agentId) {
      if (profileIds !== null && !profileIds.includes(data.agentId)) throw new Error("Agente fora do seu acesso.");
      profileIds = [data.agentId];
    }
    console.log("[MAP_ROLE]", role);
    console.log("[MAP_USER]", userId);
    console.log("[MAP_SCOPE_PROFILES]", profileIds?.length ?? "all");
    if (profileIds && profileIds.length === 0) {
      console.log("[MAP_EMPTY] no profiles in scope");
      return { points: [], truncated: false, focus_without_gps: 0 };
    }

    let boletimIds: string[] | null = null;
    const boletimAgentMap = new Map<string, { agent_id: string | null; locality: string | null }>();
    if (profileIds) {
      const { data: boletins } = await supabase
        .from("boletins_rg")
        .select("id, agent_id, locality")
        .in("agent_id", profileIds);
      boletimIds = (boletins ?? []).map((b: any) => b.id);
      console.log("[MAP_SCOPE_BOLETINS]", boletimIds?.length ?? 0);
      if (!boletimIds?.length) return { points: [], truncated: false, focus_without_gps: 0 };
      for (const b of boletins ?? []) boletimAgentMap.set(b.id, { agent_id: b.agent_id, locality: b.locality });
    }

    let propQ = supabase
      .from("properties")
      .select("id, number, street_name, block_number, type, status, latitude, longitude, boletim_id")
      .order("id");
    if (boletimIds) propQ = propQ.in("boletim_id", boletimIds);

    const propList = await readAllQueryPages(propQ, 5001);
    const truncated = propList.length > 5000;
    if (truncated) propList.length = 5000;
    console.log("[MAP_TOTAL_GEOREF]", propList.length);

    if (propList.length === 0) return { points: [], truncated: false, focus_without_gps: 0 };

    if (!profileIds) {
      const ids = Array.from(new Set(propList.map((p) => p.boletim_id).filter(Boolean)));
      if (ids.length > 0) {
        const { data: bs } = await supabase
          .from("boletins_rg")
          .select("id, agent_id, locality")
          .in("id", ids);
        for (const b of bs ?? []) boletimAgentMap.set(b.id, { agent_id: b.agent_id, locality: b.locality });
      }
    }

    const propIds = propList.map((p) => p.id);
    // Uma única cláusula `in` com centenas/milhares de UUIDs pode ultrapassar
    // o limite de tamanho da URL do gateway. O erro era ignorado e o mapa
    // classificava silenciosamente todos os imóveis como "Sem foco".
    const idChunks: string[][] = [];
    for (let index = 0; index < propIds.length; index += 150) {
      idChunks.push(propIds.slice(index, index + 150));
    }

    // Consulta consolidada de gestão: o papel foi validado e `propIds` já
    // contém somente os imóveis do escopo permitido ao usuário. Usar o cliente
    // administrativo aqui evita que políticas de linha das tabelas operacionais
    // ocultem visitas e pendências de agentes subordinados.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const pendResults = [];
    for (const ids of idChunks) {
      let query = scopeMapPendencies(
        supabaseAdmin.from("property_pendencies").select("property_id, resolved_at").in("property_id", ids).is("resolved_at", null),
        data.cycleIds, data.pendencyScope,
      );
      if (!query) continue;
      if (profileIds) query = query.in("agent_id", profileIds);
      pendResults.push({ data: await readAllQueryPages(query.order("id")), error: null });
    }

    const pends = pendResults.flatMap((result) => result.data ?? []);
    const pendingByProp = new Map<string, number>();
    for (const p of pends) {
      if (!p.resolved_at) pendingByProp.set(p.property_id, (pendingByProp.get(p.property_id) ?? 0) + 1);
    }

    const periodStart = operationalDateBoundsUtcIso(data.from).startIso;
    const periodEnd = operationalDateBoundsUtcIso(data.to).endIso;
    let visits: any[] = [];
    {
      const visitResults = [];
      for (const ids of idChunks) {
          let query = supabaseAdmin
            .from("visits")
            .select("*")
            .in("property_id", ids)
            .gte("visit_date", periodStart)
            .lte("visit_date", periodEnd);
          if (profileIds) query = query.in("agent_id", profileIds);
          visitResults.push({ data: await readAllQueryPages(query.order("visit_date", { ascending: false }).order("id")), error: null });
      }

      visits = visitResults
        .flatMap((result) => result.data ?? [])
        .filter((visit) => mapVisitInPeriod(visit, periodStart, periodEnd, data.cycleIds))
        .sort((a, b) => String(b.visit_date).localeCompare(String(a.visit_date)));
    }

    const sampleStatesByProp = new Map<string, { pending: number; negative: number; inconclusive: number }>();
    const focusFoundByProp = new Map<string, number>();
    // Unidades ainda EM ANÁLISE por imóvel — negativo/inconclusivo já
    // analisado não entra em has_observed_focus nem no risk_score.
    const pendingFocusByProp = new Map<string, number>();
    // Visitas com foco encontrado, por imóvel — SÓ para a recorrência
    // (foco em 2+ visitas), que continua por visita, não por unidade.
    const focusFoundVisitsByProp = new Map<string, number>();
    const focusByProp = new Map<string, number>();
    const lastVisitByProp = new Map<string, string>();
    const lastAgentByProp = new Map<string, string>();
    const lastStatusByProp = new Map<string, string>();
    const visitToProp = new Map<string, string>();
    const positiveVisitIds = new Set<string>();
    const visitIds: string[] = [];
    for (const v of visits) {
      visitIds.push(v.id);
      visitToProp.set(v.id, v.property_id);
      // Collection/focus occurrence remains historical even when the laboratory result is negative.
      if (v.has_focus || v.sample_collected) {
        // Recorrência é por VISITA (foco em 2+ visitas no imóvel), não por
        // unidade de depósito — contador separado (ver `recurrent` abaixo).
        // Visita já analisada negativa/inconclusiva não alimenta risco.
        if (v.focus_analysis_status !== "negative" && v.focus_analysis_status !== "inconclusive") {
          focusFoundVisitsByProp.set(v.property_id, (focusFoundVisitsByProp.get(v.property_id) ?? 0) + 1);
        }
        const states = sampleStatesByProp.get(v.property_id) ?? { pending: 0, negative: 0, inconclusive: 0 };
        if (v.focus_analysis_status === "negative") states.negative++;
        else if (v.focus_analysis_status === "inconclusive") states.inconclusive++;
        else if (v.focus_analysis_status !== "positive") states.pending++;
        sampleStatesByProp.set(v.property_id, states);
      }

      if (!lastVisitByProp.has(v.property_id)) {
        lastVisitByProp.set(v.property_id, v.visit_date);
        if (v.agent_id) lastAgentByProp.set(v.property_id, v.agent_id);
        if (v.status) lastStatusByProp.set(v.property_id, String(v.status));
      }
    }

    const depByProp = new Map<string, number>();
    const depByVisit = new Map<string, any[]>();
    if (visitIds.length > 0) {
      const visitIdChunks: string[][] = [];
      for (let index = 0; index < visitIds.length; index += 150) {
        visitIdChunks.push(visitIds.slice(index, index + 150));
      }
      const depResults = [];
      for (const ids of visitIdChunks) depResults.push({ data: await readAllQueryPages(supabaseAdmin.from("visit_deposits").select("visit_id, is_positive, quantity, focus_found").in("visit_id", ids).order("id")), error: null });

      const deps = depResults.flatMap((result) => result.data ?? []);
      for (const d of deps) {
        const arr = depByVisit.get(d.visit_id) || [];
        arr.push(d);
        depByVisit.set(d.visit_id, arr);
        if (d.is_positive) positiveVisitIds.add(d.visit_id);
        const pid = visitToProp.get(d.visit_id);
        if (pid) depByProp.set(pid, (depByProp.get(pid) ?? 0) + 1);
      }
      // Unidades de depósito com foco encontrado, por imóvel (1 foco = 1
      // unidade). Visita com foco encontrado mas sem depósito identificado
      // conta como 1 unidade — o foco existe, só não foi identificado.
      for (const v of visits) {
        if (v.has_focus || v.sample_collected) {
          const units = countFoundFoci(depByVisit.get(v.id) || []);
          focusFoundByProp.set(v.property_id, (focusFoundByProp.get(v.property_id) ?? 0) + (units > 0 ? units : 1));
          if (v.focus_analysis_status !== "negative" && v.focus_analysis_status !== "inconclusive" && v.focus_analysis_status !== "positive") {
            pendingFocusByProp.set(v.property_id, (pendingFocusByProp.get(v.property_id) ?? 0) + (units > 0 ? units : 1));
          }
        }
      }
    }

    // Status 'positive' sem depósito is_positive (legado) também é positivo
    // confirmado — o critério canônico é status OU depósito (confirmed-focus.ts).
    for (const v of visits) {
      if (v.focus_analysis_status === "positive") positiveVisitIds.add(v.id);
    }
    for (const v of visits) {
      if (positiveVisitIds.has(v.id) && !v.focus_analysis_status && (v.has_focus || v.sample_collected)) {
        const states = sampleStatesByProp.get(v.property_id); if (states) states.pending = Math.max(0, states.pending - 1);
        const units = countFoundFoci(depByVisit.get(v.id) || []);
        pendingFocusByProp.set(v.property_id, Math.max(0, (pendingFocusByProp.get(v.property_id) ?? 0) - (units > 0 ? units : 1)));
      }
    }
    for (const visitId of positiveVisitIds) {
      const propertyId = visitToProp.get(visitId);
      if (!propertyId) continue;
      // 1 foco = 1 unidade de depósito positivo. Visita positiva sem depósito
      // positivo identificado (legado) conta como 1 unidade.
      const units = countConfirmedFoci(depByVisit.get(visitId) || []);
      focusByProp.set(propertyId, (focusByProp.get(propertyId) ?? 0) + (units > 0 ? units : 1));
    }

    // agent_id (em visits e boletins_rg) referencia profiles.id
    const profileIdsForName = Array.from(
      new Set(
        [
          ...lastAgentByProp.values(),
          ...Array.from(boletimAgentMap.values()).map((b) => b.agent_id),
        ].filter(Boolean) as string[],
      ),
    );
    const agentNameById = new Map<string, string>();
    if (profileIdsForName.length > 0) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", profileIdsForName);
      for (const p of profs ?? []) agentNameById.set(p.id, p.full_name ?? "Agente");
    }

    const focusWithoutGps = propList.filter((p) =>
      (p.latitude == null || p.longitude == null) &&
      ((focusFoundByProp.get(p.id) ?? 0) > 0 || (focusByProp.get(p.id) ?? 0) > 0)
    ).length;
    const points: PropertyMapPoint[] = propList.filter((p) => p.latitude != null && p.longitude != null).map((p) => {
      const boletim = p.boletim_id ? boletimAgentMap.get(p.boletim_id) : null;
      const agentId = lastAgentByProp.get(p.id) || boletim?.agent_id || null;
      const focusFound = focusFoundByProp.get(p.id) ?? 0;
      const foci = focusByProp.get(p.id) ?? 0;
      const pend = pendingByProp.get(p.id) ?? 0;
      // Recorrência = foco em 2+ VISITAS no imóvel (não unidades de depósito).
      const recurrent = (focusFoundVisitsByProp.get(p.id) ?? 0) >= 2;
      const isPe = p.type === "strategic_point";
      const pendingFocus = pendingFocusByProp.get(p.id) ?? 0;
      const score = foci * 3 + pendingFocus * 2 + pend * 2 + (recurrent ? 2 : 0) + (isPe ? 1 : 0);
      return {
        id: p.id,
        number: p.number ?? null,
        street: p.street_name ?? null,
        block_number: p.block_number != null ? String(p.block_number) : null,
        locality: boletim?.locality ?? null,
        latitude: Number(p.latitude),
        longitude: Number(p.longitude),
        status: p.status ?? null,
        last_visit_status: lastStatusByProp.get(p.id) ?? null,
        has_pendency: pend > 0,
        has_observed_focus: (pendingFocusByProp.get(p.id) ?? 0) > 0,
        has_positive_focus: foci > 0,
        sample_pending_count: sampleStatesByProp.get(p.id)?.pending ?? 0,
        sample_negative_count: sampleStatesByProp.get(p.id)?.negative ?? 0,
        sample_inconclusive_count: sampleStatesByProp.get(p.id)?.inconclusive ?? 0,
        is_strategic: isPe,
        boletim_id: p.boletim_id ?? null,
        agent_name: agentId ? agentNameById.get(agentId) ?? null : null,
        last_visit_at: lastVisitByProp.get(p.id) ?? null,
        deposits_found: depByProp.get(p.id) ?? 0,
        focus_found_count: focusFound,
        positive_foci_count: foci,
        pendency_count: pend,
        is_recurrent: recurrent,
        risk_score: score,
        risk_level: riskLevel(score),
      };
    });

    return { points, truncated, focus_without_gps: focusWithoutGps };
}

export const getPropertyMapPoints = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { from: string; to: string; cycleIds?: string[] | null; agentId?: string | null; pendencyScope?: MapPendencyScope }) => input)
  .handler(({ data, context }) => readPropertyMapPoints(data, context));

export const getBlockRiskScores = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { from: string; to: string; cycleIds?: string[] | null; agentId?: string | null; pendencyScope?: MapPendencyScope }) => input)
  .handler(async ({ data, context }): Promise<{ blocks: BlockRiskScore[] }> => {
    const result = await readPropertyMapPoints(data, context);
    const points = (result.points ?? []) as PropertyMapPoint[];
    const byKey = new Map<
      string,
      BlockRiskScore & { latSum: number; lngSum: number }
    >();
    for (const p of points) {
      if (!p.block_number) continue;
      const key = `${p.block_number}::${p.locality ?? ""}`;
      const cur =
        byKey.get(key) ??
        ({
          block_number: p.block_number,
          locality: p.locality,
          score: 0,
          level: "low" as const,
          props_count: 0,
          focus_count: 0,
          focus_found_count: 0,
          pending_count: 0,
          centroid: { lat: 0, lng: 0 },
          latSum: 0,
          lngSum: 0,
        } as BlockRiskScore & { latSum: number; lngSum: number });
      cur.score += p.risk_score;
      cur.props_count += 1;
      cur.focus_count += p.positive_foci_count;
      cur.focus_found_count += p.focus_found_count;
      cur.pending_count += p.pendency_count;
      cur.latSum += p.latitude;
      cur.lngSum += p.longitude;
      byKey.set(key, cur);
    }
    const blocks: BlockRiskScore[] = Array.from(byKey.values()).map((b) => {
      const avgScore = b.score / Math.max(1, b.props_count);
      return {
        block_number: b.block_number,
        locality: b.locality,
        score: Math.round(b.score),
        level: riskLevel(avgScore),
        props_count: b.props_count,
        focus_count: b.focus_count,
        focus_found_count: b.focus_found_count,
        pending_count: b.pending_count,
        centroid: { lat: b.latSum / b.props_count, lng: b.lngSum / b.props_count },
      };
    });
    return { blocks };
  });

export const getGpsCoverage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { agentId?: string }) => input)
  .handler(async ({ data, context }): Promise<GpsCoverage> => {
    const { supabase, userId } = context;
    const role = await requireAdminOrSupervisor(supabase, userId);
    let profileIds = await scopedProfileIds(supabase, userId, role);
    if (data.agentId) {
      if (profileIds !== null && !profileIds.includes(data.agentId)) throw new Error("Agente fora do seu acesso.");
      profileIds = [data.agentId];
    }
    console.log("[RBAC_ROLE]", role, "[RBAC_PROFILE]", userId, "[RBAC_SCOPE]", profileIds?.length ?? "all");

    let boletimIds: string[] | null = null;
    if (profileIds) {
      if (profileIds.length === 0)
        return { properties_total: 0, properties_geo: 0, coverage_pct: 0, blocks_total: 0, blocks_geo: 0 };
      const { data: boletins } = await supabase
        .from("boletins_rg")
        .select("id")
        .in("agent_id", profileIds);
      boletimIds = (boletins ?? []).map((b: any) => b.id);
      if (boletimIds.length === 0)
        return { properties_total: 0, properties_geo: 0, coverage_pct: 0, blocks_total: 0, blocks_geo: 0 };
    }

    let q = supabase.from("properties").select("id, latitude, longitude, block_number");
    if (boletimIds) q = q.in("boletim_id", boletimIds);
    const list = await readAllQueryPages<any>(q.order("id"));

    const blocksTotal = new Set<string>();
    const blocksGeo = new Set<string>();
    let geo = 0;
    for (const p of list) {
      if (p.block_number != null) blocksTotal.add(String(p.block_number));
      if (p.latitude != null && p.longitude != null) {
        geo += 1;
        if (p.block_number != null) blocksGeo.add(String(p.block_number));
      }
    }
    return {
      properties_total: list.length,
      properties_geo: geo,
      coverage_pct: list.length === 0 ? 0 : Math.round((geo / list.length) * 1000) / 10,
      blocks_total: blocksTotal.size,
      blocks_geo: blocksGeo.size,
    };
  });
