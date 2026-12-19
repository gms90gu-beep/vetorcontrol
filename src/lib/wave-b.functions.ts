import { validateReportRange, dailyDepositTotal } from "@/lib/management-metrics";
import { classifyFocusVisit, countConfirmedFoci } from "@/lib/confirmed-focus";
import { readManagementProfiles } from "@/lib/management-profiles";
import { readAllQueryPages } from "@/lib/query-pages";
import { WEEKLY_FIELDS } from "@/lib/weekly-bulletin";
/**
 * Wave B — Server functions for Supervisor production ranking and
 * Weekly comparison. Reads exclusively from daily_work_records.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { epiWeekToDateRange, getEpiWeek } from "@/lib/cycle-week";
import { operationalDateBoundsUtcIso } from "@/lib/operational-date";

export interface AgentProductionRow {
  agent_id: string;
  profile_id: string | null;
  full_name: string;
  registration: string | null;
  records: number;
  blocks_worked: number;
  properties_worked: number;
  properties_closed: number;
  strategic_points_worked: number;
  deposits_treated: number;
  deposits_eliminated: number;
  positive_foci: number;
  tubitos_used: number;
  tubitos_collected: number;
  larvae_collected: number;
  cargas_collected: number;
  deposits_total: number;
}

export interface AgentProductionResult {
  scope: "admin_master" | "supervisor" | "coordenador";
  from: string;
  to: string;
  rows: AgentProductionRow[];
  totals: Omit<AgentProductionRow, "agent_id" | "profile_id" | "full_name" | "registration">;
}

async function resolveScopedAgents(supabase: any, userId: string) {
  const { data: roleRow } = await supabase.rpc("get_user_role", { u_id: userId });
  const role = (roleRow as string) || "agente";
  if (role !== "admin_master" && role !== "supervisor" && role !== "coordenador") {
    throw new Error("Forbidden: requer supervisor ou admin_master");
  }

  const profiles = (await readManagementProfiles(supabase, userId, role)).filter((p) => ["agente", "agent"].includes(p.role));
  console.log("[RBAC_ROLE]", role, "[RBAC_PROFILE]", userId, "[RBAC_SCOPE]", (profiles ?? []).length);
  // profile_id é a identidade canônica; DWR.agent_id == profile_id
  return { role: role as "supervisor" | "admin_master" | "coordenador", profiles: profiles ?? [] };
}

function emptyTotals() {
  return {
    records: 0,
    blocks_worked: 0,
    properties_worked: 0,
    properties_closed: 0,
    strategic_points_worked: 0,
    deposits_treated: 0,
    deposits_eliminated: 0,
    positive_foci: 0,
    tubitos_used: 0,
    tubitos_collected: 0,
    larvae_collected: 0,
    cargas_collected: 0,
    deposits_total: 0,
  };
}

export const getAgentProduction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { from: string; to: string; agentId?: string }) => validateReportRange(input))
  .handler(async ({ data, context }): Promise<AgentProductionResult> => {
    const { supabase, userId } = context;
    const { role, profiles } = await resolveScopedAgents(supabase, userId);

    const profilesById = new Map<string, any>((profiles ?? []).map((p: any) => [p.id, p]));
    let profileIds = (profiles as any[]).map((p) => p.id);
    if (data.agentId) profileIds = profileIds.filter((id: string) => id === data.agentId);

    if (profileIds.length === 0) {
      return {
        scope: role,
        from: data.from,
        to: data.to,
        rows: [],
        totals: emptyTotals(),
      };
    }

    const dwr = await readAllQueryPages<any>(supabase
      .from("daily_work_records")
      .select("*")
      .in("agent_id", profileIds)
      .gte("work_date", data.from)
      .lte("work_date", data.to)
      .eq("status", "completed").not("end_time", "is", null).order("work_date").order("id"));
    console.log("[RBAC_RESULT]", "dwr", (dwr ?? []).length);

    const byAgent = new Map<string, AgentProductionRow>();
    for (const p of profiles as any[]) {
      byAgent.set(p.id, {
        agent_id: p.id,
        profile_id: p.id,
        full_name: p.full_name || "Sem nome",
        registration: p.registration_number ?? null,
        ...emptyTotals(),
      });
    }

    for (const r of (dwr ?? []) as any[]) {
      const row = byAgent.get(r.agent_id);
      if (!row) continue;
      row.records += 1;
      row.blocks_worked += Number(r.blocks_worked) || 0;
      row.properties_worked += Number(r.properties_worked) || 0;
      row.properties_closed += Number(r.properties_closed) || 0;
      row.strategic_points_worked += Number(r.strategic_points_worked) || 0;
      row.deposits_treated += Number(r.deposits_treated) || 0;
      row.deposits_eliminated += Number(r.deposits_eliminated) || 0;
      row.positive_foci += Number(r.positive_foci) || 0;
      row.tubitos_used += Number(r.tubitos_used) || 0;
      row.tubitos_collected += Number(r.tubitos_collected) || 0;
      row.larvae_collected += Number(r.larvae_collected) || 0;
      row.cargas_collected += Number(r.cargas_collected) || 0;
      row.deposits_total += dailyDepositTotal(r);
    }

    const rows = Array.from(byAgent.values())
      .filter((r) => r.records > 0)
      .sort((a, b) => b.properties_worked - a.properties_worked);

    const totals = emptyTotals();
    for (const r of rows) {
      for (const k of Object.keys(totals) as (keyof typeof totals)[]) {
        (totals as any)[k] += (r as any)[k];
      }
    }
    void profilesById;

    return {
      scope: role,
      from: data.from,
      to: data.to,
      rows,
      totals,
    };
  });

export interface WeeklyComparisonTotals {
  records: number;
  properties_worked: number;
  properties_closed: number;
  blocks_worked: number;
  strategic_points_worked: number;
  positive_foci: number;
  deposits_total: number;
  deposits_treated: number;
  deposits_eliminated: number;
  tubitos_used: number;
  tubitos_collected: number;
  larvae_collected: number;
  cargas_collected: number;
}

export interface WeeklyComparisonResult {
  current: { epi_week: number; epi_year: number; totals: WeeklyComparisonTotals };
  previous: { epi_week: number; epi_year: number; totals: WeeklyComparisonTotals };
  delta: Record<keyof WeeklyComparisonTotals, { abs: number; pct: number | null }>;
  agents_scope: number;
}

function emptyWeeklyTotals(): WeeklyComparisonTotals {
  return {
    records: 0,
    properties_worked: 0,
    properties_closed: 0,
    blocks_worked: 0,
    strategic_points_worked: 0,
    positive_foci: 0,
    deposits_total: 0,
    deposits_treated: 0,
    deposits_eliminated: 0,
    tubitos_used: 0,
    tubitos_collected: 0,
    larvae_collected: 0,
    cargas_collected: 0,
  };
}

function prevEpiWeek(week: number, year: number): { week: number; year: number } {
  // Calcula a SE anterior por aritmética de datas real (não assume 52 semanas —
  // alguns anos SINAN têm 53), voltando 7 dias a partir do início da SE atual.
  const { start } = epiWeekToDateRange(week, year);
  const [y, m, d] = start.split("-").map(Number);
  const prevStart = new Date(y, m - 1, d);
  prevStart.setDate(prevStart.getDate() - 7);
  return getEpiWeek(prevStart);
}

export const getWeeklyComparison = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (input: { epiWeek: number; epiYear: number; agentId?: string; scope?: "self" | "team" }) => input,
  )
  .handler(async ({ data, context }): Promise<WeeklyComparisonResult> => {
    const { supabase, userId } = context;
    const scope = data.scope ?? "team";

    let agentIds: string[] = [];
    if (scope === "self") {
      // próprio profile_id (DWR.agent_id == profile_id)
      agentIds = [userId];
    } else {
      const { profiles } = await resolveScopedAgents(supabase, userId);
      agentIds = (profiles as any[]).map((p) => p.id);
      if (data.agentId) agentIds = agentIds.filter((id) => id === data.agentId);
    }

    const cur = { week: data.epiWeek, year: data.epiYear };
    const prv = prevEpiWeek(cur.week, cur.year);

    const fetchWeek = async (week: number, year: number) => {
      const totals = emptyWeeklyTotals();
      if (agentIds.length === 0) return totals;
      // Filtra por work_date (intervalo domingo-sábado da SE), não por epi_week/epi_year:
      // essas colunas são recalculadas por trigger no banco usando semana ISO
      // (segunda-domingo), divergente do padrão SINAN usado aqui e no restante do app.
      const { start, end } = epiWeekToDateRange(week, year);
      // Só diária ENCERRADA (mesmo filtro do ranking): diária aberta da
      // semana atual inflava o comparativo. Paginação completa para não
      // truncar no limite de linhas da API.
      const rows = await readAllQueryPages<any>(supabase
        .from("daily_work_records")
        .select("*")
        .in("agent_id", agentIds)
        .gte("work_date", start)
        .lte("work_date", end)
        .eq("status", "completed")
        .not("end_time", "is", null)
        .order("work_date")
        .order("id"));
      for (const r of (rows ?? []) as any[]) {
        totals.records += 1;
        totals.properties_worked += Number(r.properties_worked) || 0;
        totals.properties_closed += Number(r.properties_closed) || 0;
        totals.blocks_worked += Number(r.blocks_worked) || 0;
        totals.strategic_points_worked += Number(r.strategic_points_worked) || 0;
        totals.positive_foci += Number(r.positive_foci) || 0;
        totals.deposits_treated += Number(r.deposits_treated) || 0;
        totals.deposits_eliminated += Number(r.deposits_eliminated) || 0;
        totals.tubitos_used += Number(r.tubitos_used) || 0;
        totals.tubitos_collected += Number(r.tubitos_collected) || 0;
        totals.larvae_collected += Number(r.larvae_collected) || 0;
        totals.cargas_collected += Number(r.cargas_collected) || 0;
        totals.deposits_total += dailyDepositTotal(r);
      }
      return totals;
    };

    const [curT, prvT] = await Promise.all([fetchWeek(cur.week, cur.year), fetchWeek(prv.week, prv.year)]);

    const delta = {} as WeeklyComparisonResult["delta"];
    for (const k of Object.keys(curT) as (keyof WeeklyComparisonTotals)[]) {
      const abs = (curT[k] as number) - (prvT[k] as number);
      const pct = (prvT[k] as number) > 0 ? Math.round((abs / (prvT[k] as number)) * 1000) / 10 : null;
      delta[k] = { abs, pct };
    }

    return {
      current: { epi_week: cur.week, epi_year: cur.year, totals: curT },
      previous: { epi_week: prv.week, epi_year: prv.year, totals: prvT },
      delta,
      agents_scope: agentIds.length,
    };
  });

/* ─────────── Relatório Semanal da Equipe (por agente e por bairro) ─────────── */

export interface TeamWeeklyAgentRow {
  agent_id: string;
  full_name: string;
  registration: string | null;
  records: number;
  properties_worked: number;
  properties_closed: number;
  blocks_worked: number;
  positive_foci: number;
  deposits_treated: number;
  deposits_eliminated: number;
}

export interface TeamWeeklyNeighborhoodRow {
  neighborhood: string;
  visits: number;
  properties: number;
  visited: number;
  closed: number;
  refused: number;
  foci: number;
  treated: number;
}

export interface TeamWeeklyResult {
  epi_week: number;
  epi_year: number;
  from: string;
  to: string;
  agents: TeamWeeklyAgentRow[];
  neighborhoods: TeamWeeklyNeighborhoodRow[];
  daily_records: Record<string, any>[];
  totals: {
    records: number;
    properties_worked: number;
    properties_closed: number;
    blocks_worked: number;
    positive_foci: number;
    deposits_treated: number;
    deposits_eliminated: number;
  };
}

export const getTeamWeeklyProduction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { epiWeek: number; epiYear: number }) => input)
  .handler(async ({ data, context }): Promise<TeamWeeklyResult> => {
    const { supabase, userId } = context;
    const { profiles } = await resolveScopedAgents(supabase, userId);
    const profileIds = (profiles as any[]).map((p) => p.id);
    const { start, end } = epiWeekToDateRange(data.epiWeek, data.epiYear);

    const empty: TeamWeeklyResult = {
      epi_week: data.epiWeek,
      epi_year: data.epiYear,
      from: start,
      to: end,
      agents: [],
      neighborhoods: [],
      daily_records: [],
      totals: {
        records: 0,
        properties_worked: 0,
        properties_closed: 0,
        blocks_worked: 0,
        positive_foci: 0,
        deposits_treated: 0,
        deposits_eliminated: 0,
      },
    };
    if (profileIds.length === 0) return empty;

    // ── Produção por agente (fonte: daily_work_records) ──
    const dwr = await readAllQueryPages<Record<string, any>>(supabase
      .from("daily_work_records")
      .select(["id", "agent_id", "work_date", "cycle_id", "status", "start_time", "end_time", "larvicide_unit", "larvicide_amount", "foci_by_type", "deposits_by_type", "retroactive_reason", ...WEEKLY_FIELDS.map(([key]) => key)].join(","))
      .in("agent_id", profileIds)
      .gte("work_date", start)
      .lte("work_date", end)
      .eq("status", "completed")
      .not("end_time", "is", null)
      .order("work_date", { ascending: true })
      .order("id", { ascending: true }));

    const byAgent = new Map<string, TeamWeeklyAgentRow>();
    const profileById = new Map<string, any>((profiles as any[]).map((p) => [p.id, p]));
    for (const r of (dwr ?? []) as any[]) {
      const id = r.agent_id as string;
      let row = byAgent.get(id);
      if (!row) {
        const p = profileById.get(id);
        row = {
          agent_id: id,
          full_name: p?.full_name || "Agente",
          registration: p?.registration_number ?? null,
          records: 0,
          properties_worked: 0,
          properties_closed: 0,
          blocks_worked: 0,
          positive_foci: 0,
          deposits_treated: 0,
          deposits_eliminated: 0,
        };
        byAgent.set(id, row);
      }
      row.records += 1;
      row.properties_worked += Number(r.properties_worked) || 0;
      row.properties_closed += Number(r.properties_closed) || 0;
      row.blocks_worked += Number(r.blocks_worked) || 0;
      row.positive_foci += Number(r.positive_foci) || 0;
      row.deposits_treated += Number(r.deposits_treated) || 0;
      row.deposits_eliminated += Number(r.deposits_eliminated) || 0;
    }
    const agents = [...byAgent.values()].sort((a, b) => b.properties_worked - a.properties_worked);
    const totals = { ...empty.totals };
    for (const a of agents) {
      totals.records += a.records;
      totals.properties_worked += a.properties_worked;
      totals.properties_closed += a.properties_closed;
      totals.blocks_worked += a.blocks_worked;
      totals.positive_foci += a.positive_foci;
      totals.deposits_treated += a.deposits_treated;
      totals.deposits_eliminated += a.deposits_eliminated;
    }

    // ── Produção por bairro (fonte: visits + properties.neighborhood) ──
    // visits.agent_id pode referenciar profiles.id ou agents.id (legado):
    // resolvemos os dois conjuntos de identificadores.
    const agentIds = new Set<string>(profileIds);
    const { data: agentRows } = await supabase
      .from("agents")
      .select("id, profile_id")
      .in("profile_id", profileIds);
    for (const a of (agentRows ?? []) as any[]) if (a?.id) agentIds.add(a.id as string);

    const ids = [...agentIds];
    const visitRows: any[] = [];
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      // Bounds com fuso operacional: data pura no lte cortava o sábado
      // inteiro (visit_date é timestamp; "2026-..-sábado" = meia-noite).
      const vs = await readAllQueryPages<any>(supabase
        .from("visits")
        .select("id, property_id, status, has_focus, sample_collected, focus_analysis_status, treatment_applied, visit_deposits(is_positive, quantity), properties!inner(neighborhood)")
        .in("agent_id", chunk)
        .gte("visit_date", operationalDateBoundsUtcIso(start).startIso)
        .lte("visit_date", operationalDateBoundsUtcIso(end).endIso)
        .order("visit_date", { ascending: true })
        .order("id", { ascending: true }));
      visitRows.push(...((vs ?? []) as any[]));
    }

    const byHood = new Map<string, TeamWeeklyNeighborhoodRow & { _props: Set<string> }>();
    for (const v of visitRows) {
      const hood = (v.properties?.neighborhood as string | null)?.trim() || "Sem bairro";
      let row = byHood.get(hood);
      if (!row) {
        row = {
          neighborhood: hood,
          visits: 0,
          properties: 0,
          visited: 0,
          closed: 0,
          refused: 0,
          foci: 0,
          treated: 0,
          _props: new Set<string>(),
        };
        byHood.set(hood, row);
      }
      row.visits += 1;
      if (v.property_id) row._props.add(v.property_id as string);
      if (v.status === "visited") row.visited += 1;
      else if (v.status === "closed") row.closed += 1;
      else if (v.status === "refused") row.refused += 1;
      // "Focos" por bairro = SÓ positivos confirmados pelo laboratório
      // (antes contava qualquer has_focus). 1 foco = 1 unidade de depósito
      // com foco (Σ quantity); visita positiva sem depósito identificado
      // (legado) conta como 1 unidade. Regra de domínio, 08/12/2026.
      if (classifyFocusVisit(v as any) === "positive") {
        const units = countConfirmedFoci((v as any).visit_deposits || []);
        row.foci += units > 0 ? units : 1;
      }
      if (v.treatment_applied) row.treated += 1;
    }
    const neighborhoods = [...byHood.values()]
      .map(({ _props, ...r }) => ({ ...r, properties: _props.size }))
      .sort((a, b) => b.properties - a.properties);

    return { ...empty, agents, neighborhoods, totals, daily_records: dwr };
  });

/** Uses the authenticated client's RLS and the same PCFAD calculations as the agent. */
export const getTeamPcfadWeekly = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { week: number; year: number; agentId?: string; supervisorId?: string; areaId?: string }) => {
    if (!Number.isInteger(input.week) || input.week < 1 || input.week > 53 || !Number.isInteger(input.year)) throw new Error("Período inválido.");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { buildPcfadWeekData, groupPcfadDays, sumPcfadRows } = await import("@/lib/pcfad-week");
    const { fetchFocusObservations } = await import("@/lib/focus-observations");
    const { profiles, role } = await resolveScopedAgents(context.supabase, context.userId);
    const client = context.supabase;
    let permitted = (profiles as any[]).filter((p) => ["agente", "agent"].includes(p.role));
    if (data.agentId && !permitted.some((p) => p.id === data.agentId)) throw new Error("Agente fora do seu acesso.");
    const members = permitted.filter((p) => (!data.agentId || p.id === data.agentId) && (!data.supervisorId || p.supervisor_id === data.supervisorId));
    const range = epiWeekToDateRange(data.week, data.year);
    const areaRows = await readAllQueryPages<any>(client.from("areas").select("id,name").order("name"));
    if (data.areaId && !areaRows.some((a) => a.id === data.areaId)) throw new Error("Área fora do seu acesso.");
    const rows: import("@/lib/pcfad-week").PcfadRow[] = [];
    const observations: import("@/lib/focus-observations").FocusObservation[] = [];
    for (const member of members) {
      let records = await readAllQueryPages<any>(client.from("daily_work_records").select("*").eq("agent_id", member.id).gte("work_date", range.start).lte("work_date", range.end).eq("status", "completed").not("end_time", "is", null).order("work_date").order("id"));
      if (data.areaId) {
        const selected = [];
        for (const record of records) {
          const visits = await readAllQueryPages<any>(client.from("visits").select("id,properties(blocks(subareas(localities(area_id))))").eq("agent_id", member.id).eq("cycle_id", record.cycle_id).gte("visit_date", `${record.work_date}T00:00:00-03:00`).lte("visit_date", `${record.work_date}T23:59:59.999-03:00`).order("id"));
          const areas = new Set(visits.map((v) => v.properties?.blocks?.subareas?.localities?.area_id ?? null));
          if (!visits.length && Number(record.properties_worked)) throw new Error(`Não foi possível identificar a área da diária de ${member.full_name} em ${record.work_date}.`);
          if (areas.has(null)) throw new Error(`Há imóveis sem vínculo territorial na diária de ${member.full_name} em ${record.work_date}. Corrija o cadastro para consultar por área.`);
          if (areas.has(data.areaId) && areas.size > 1) throw new Error(`A diária de ${member.full_name} em ${record.work_date} abrange mais de uma área. Seus indicadores não podem ser atribuídos integralmente a uma única área.`);
          if (areas.has(data.areaId)) selected.push(record);
        }
        records = selected;
      }
      const bulletin = await buildPcfadWeekData({ agentAuthId: member.id, week: data.week, year: data.year, client, records });
      rows.push(...bulletin.rows);
      for (const date of [...new Set(records.map((r) => String(r.work_date)))]) {
        const focos = await fetchFocusObservations(member.id, date, date, client);
        observations.push(...focos.map((f) => ({ ...f, agente: member.full_name })));
      }
    }
    const supervisorIds = [...new Set(permitted.map((p) => p.supervisor_id).filter(Boolean))];
    const supervisorProfiles = supervisorIds.length ? await readAllQueryPages<any>(client.from("profiles").select("id,full_name").in("id", supervisorIds).order("id")) : [];
    const supervisors = supervisorIds.map((id) => ({ id, name: supervisorProfiles.find((p) => p.id === id)?.full_name || `Equipe ${String(id).slice(0, 8)}` }));
    const grouped = groupPcfadDays(rows);
    return { rows: grouped, total: sumPcfadRows(grouped), observations, range, week: data.week, year: data.year, agents: permitted.map((p) => ({ id: p.id, name: p.full_name, registration: p.registration_number, municipality: p.city })), teams: supervisors, areas: areaRows, dailyCount: rows.length };
  });
