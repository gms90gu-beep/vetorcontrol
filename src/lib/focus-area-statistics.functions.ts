import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { classifyFocusVisit, countConfirmedFoci, countPendingFoci } from "@/lib/confirmed-focus";
import { mapVisitInPeriod } from "@/lib/map-visit-period";
import { operationalDateBoundsUtcIso } from "@/lib/operational-date";

type CycleOption = { id: string; name: string; number: number | null; year: number | null; start_date: string; end_date: string };
type FocusAreaRow = {
  areaId: string;
  area: string;
  focusEvents: number;
  focusProperties: number;
  pendingFocusEvents: number;
  pendingFocusProperties: number;
  visitedProperties: number;
  positivityRate: number;
};
type FocusNeighborhoodRow = FocusAreaRow & { neighborhood: string };

export interface FocusAreaStatistics {
  years: number[];
  cycles: CycleOption[];
  totals: {
    focusEvents: number;
    focusProperties: number;
    pendingFocusEvents: number;
    pendingFocusProperties: number;
    visitedProperties: number;
    positivityRate: number;
    areasWithFocus: number;
  };
  byArea: FocusAreaRow[];
  byNeighborhood: FocusNeighborhoodRow[];
  monthlyTrend: Array<{ period: string; focusEvents: number; focusProperties: number }>;
}

const EMPTY_TOTALS = {
  focusEvents: 0,
  focusProperties: 0,
  pendingFocusEvents: 0,
  pendingFocusProperties: 0,
  visitedProperties: 0,
  positivityRate: 0,
  areasWithFocus: 0,
};

function chunks<T>(items: T[], size = 500): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

async function fetchRowsByIds(
  db: any,
  table: string,
  select: string,
  column: string,
  ids: string[],
): Promise<any[]> {
  const rows: any[] = [];
  for (const batch of chunks(ids)) {
    const { data, error } = await db.from(table).select(select).in(column, batch);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
  }
  return rows;
}

/**
 * Classificação canônica do foco de uma visita — delega para o classificador
 * compartilhado `src/lib/confirmed-focus.ts` (regra de domínio, Gustavo
 * 08/12/2026). "negative"/"inconclusive" mapeiam para "none" aqui porque este
 * dashboard só separa positivos de em análise. Diferença intencional em
 * relação à versão anterior (PR #57): visita com depósito positivo vinculado
 * conta como positiva mesmo sem `has_focus` (mesma regra do servidor,
 * migration 0012), e coleta sem `has_focus` conta como em análise.
 */
type FocusClassification = "positive" | "pending" | "none";
function classifyFocus(visit: any): FocusClassification {
  const c = classifyFocusVisit(visit);
  return c === "positive" ? "positive" : c === "pending" ? "pending" : "none";
}

export const getFocusAreaStatistics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { year?: number | null; cycleId?: string | null }) => input)
  .handler(async ({ data, context }): Promise<FocusAreaStatistics> => {
    const db = context.supabase as any;
    const userId = context.userId;
    const { data: roleData, error: roleError } = await db.rpc("get_user_role", { u_id: userId });
    if (roleError) throw new Error(roleError.message);
    const role = String(roleData || "");
    if (!["supervisor", "coordenador", "admin_master"].includes(role)) {
      throw new Error("Acesso restrito à supervisão, coordenação e administração master.");
    }

    // Define o escopo de agentes no servidor antes de consultar visitas.
    let agentIds: string[] = [];
    if (role === "supervisor") {
      const { data: agents, error } = await db
        .from("profiles")
        .select("id")
        .eq("role", "agente")
        .eq("supervisor_id", userId);
      if (error) throw new Error(error.message);
      agentIds = (agents || []).map((row: any) => row.id);
    } else if (role === "coordenador") {
      const { data: supervisors, error: supervisorError } = await db
        .from("profiles")
        .select("id")
        .eq("role", "supervisor")
        .eq("coordinator_id", userId);
      if (supervisorError) throw new Error(supervisorError.message);
      const supervisorIds = (supervisors || []).map((row: any) => row.id);
      if (supervisorIds.length) {
        const { data: agents, error } = await db
          .from("profiles")
          .select("id")
          .eq("role", "agente")
          .in("supervisor_id", supervisorIds);
        if (error) throw new Error(error.message);
        agentIds = (agents || []).map((row: any) => row.id);
      }
    } else {
      const { data: agents, error } = await db.from("profiles").select("id").eq("role", "agente");
      if (error) throw new Error(error.message);
      agentIds = (agents || []).map((row: any) => row.id);
    }

    const { data: cycleRows, error: cyclesError } = await db
      .from("cycles")
      .select("id, name, number, year, start_date, end_date")
      .order("year", { ascending: false })
      .order("number", { ascending: true });
    if (cyclesError) throw new Error(cyclesError.message);
    const cycles = (cycleRows || []) as CycleOption[];
    const years = Array.from(
      new Set(cycles.map((cycle) => Number(cycle.year)).filter((year) => Number.isInteger(year) && year > 0)),
    ).sort((a, b) => b - a);

    const requestedYear = Number.isInteger(data.year) && (data.year || 0) > 0 ? data.year ?? null : null;
    let selectedCycles = requestedYear
      ? cycles.filter((cycle) => Number(cycle.year) === requestedYear)
      : cycles;

    if (data.cycleId) {
      const selectedCycle = cycles.find((cycle) => cycle.id === data.cycleId);
      if (!selectedCycle || (requestedYear && Number(selectedCycle.year) !== requestedYear)) {
        throw new Error("O ciclo selecionado não pertence ao ano informado.");
      }
      selectedCycles = [selectedCycle];
    }

    if (!agentIds.length || !selectedCycles.length) {
      return { years, cycles, totals: { ...EMPTY_TOTALS }, byArea: [], byNeighborhood: [], monthlyTrend: [] };
    }

    const cycleIds = selectedCycles.map((cycle) => cycle.id);
    const periodStart = operationalDateBoundsUtcIso(selectedCycles.map((c) => c.start_date).sort()[0]).startIso;
    const periodEnd = operationalDateBoundsUtcIso(selectedCycles.map((c) => c.end_date).sort().at(-1) ?? selectedCycles[0].end_date).endIso;
    const visits: any[] = [];
    const PAGE_SIZE = 1000;
    for (let offset = 0; ; offset += PAGE_SIZE) {
      let query = db
        .from("visits")
        .select("id, agent_id, property_id, cycle_id, visit_date, status, has_focus, sample_collected, focus_analysis_status, visit_deposits(is_positive, quantity, focus_found)")
        .in("agent_id", agentIds)
        .gte("visit_date", periodStart)
        .lte("visit_date", periodEnd)
        .order("visit_date", { ascending: true })
        .order("id", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);
      const { data: page, error } = await query;
      if (error) throw new Error(error.message);
      visits.push(...(page || []).filter((visit: { cycle_id: string | null; visit_date: string }) => mapVisitInPeriod(visit, periodStart, periodEnd, cycleIds)));
      if (!page || page.length < PAGE_SIZE) break;
    }

    const propertyIds = Array.from(new Set(visits.map((visit) => visit.property_id).filter(Boolean)));
    const properties = propertyIds.length
      ? await fetchRowsByIds(db, "properties", "id, block_id, neighborhood", "id", propertyIds)
      : [];
    const propertyById = new Map(properties.map((property: any) => [property.id, property]));

    const blockIds = Array.from(new Set(properties.map((property: any) => property.block_id).filter(Boolean)));
    const blocks = blockIds.length
      ? await fetchRowsByIds(db, "blocks", "id, subarea_id, neighborhood", "id", blockIds)
      : [];
    const blockById = new Map(blocks.map((block: any) => [block.id, block]));

    const subareaIds = Array.from(new Set(blocks.map((block: any) => block.subarea_id).filter(Boolean)));
    const subareas = subareaIds.length
      ? await fetchRowsByIds(db, "subareas", "id, locality_id, name", "id", subareaIds)
      : [];
    const subareaById = new Map(subareas.map((subarea: any) => [subarea.id, subarea]));

    const localityIds = Array.from(new Set(subareas.map((subarea: any) => subarea.locality_id).filter(Boolean)));
    const localities = localityIds.length
      ? await fetchRowsByIds(db, "localities", "id, area_id, name", "id", localityIds)
      : [];
    const localityById = new Map(localities.map((locality: any) => [locality.id, locality]));

    const areaIds = Array.from(new Set(localities.map((locality: any) => locality.area_id).filter(Boolean)));
    const areas = areaIds.length
      ? await fetchRowsByIds(db, "areas", "id, name", "id", areaIds)
      : [];
    const areaById = new Map(areas.map((area: any) => [area.id, area]));

    type Bucket = { events: number; focusPropertyIds: Set<string>; visitedPropertyIds: Set<string>; pendingEvents: number; pendingFocusPropertyIds: Set<string> };
    const areaBuckets = new Map<string, Bucket & { name: string }>();
    const neighborhoodBuckets = new Map<string, Bucket & { areaId: string; area: string; neighborhood: string }>();
    const monthBuckets = new Map<string, { year: number; month: number; events: number; focusPropertyIds: Set<string> }>();

    const getBucket = (map: Map<string, any>, key: string, create: () => any) => {
      let bucket = map.get(key);
      if (!bucket) {
        bucket = create();
        map.set(key, bucket);
      }
      return bucket;
    };

    // Denominador do IIP/taxa de foco: só imóveis INSPECIONADOS (visitados).
    // Fechado/recusa/abandonado não foi inspecionado e não dilui a taxa.
    const INSPECTED_STATUSES = new Set(["visited", "treated", "partial", "partially_visited"]);
    for (const visit of visits) {
      if (!visit.property_id) continue;
      const property = propertyById.get(visit.property_id) as any;
      const block = property?.block_id ? blockById.get(property.block_id) as any : null;
      const subarea = block?.subarea_id ? subareaById.get(block.subarea_id) as any : null;
      const locality = subarea?.locality_id ? localityById.get(subarea.locality_id) as any : null;
      const areaId = locality?.area_id || "unassigned";
      const areaName = areaId === "unassigned"
        ? "Área não identificada"
        : ((areaById.get(areaId) as any)?.name || "Área não identificada");
      const neighborhood = String(property?.neighborhood || block?.neighborhood || locality?.name || "Bairro não informado");
      const propertyId = String(visit.property_id);
      const areaBucket = getBucket(areaBuckets, areaId, () => ({
        name: areaName,
        events: 0,
        focusPropertyIds: new Set<string>(),
        visitedPropertyIds: new Set<string>(),
        pendingEvents: 0,
        pendingFocusPropertyIds: new Set<string>(),
      }));
      const neighborhoodKey = areaId + "::" + neighborhood;
      const neighborhoodBucket = getBucket(neighborhoodBuckets, neighborhoodKey, () => ({
        areaId,
        area: areaName,
        neighborhood,
        events: 0,
        focusPropertyIds: new Set<string>(),
        visitedPropertyIds: new Set<string>(),
        pendingEvents: 0,
        pendingFocusPropertyIds: new Set<string>(),
      }));

      if (INSPECTED_STATUSES.has(String(visit.status ?? "").toLowerCase())) {
        areaBucket.visitedPropertyIds.add(propertyId);
        neighborhoodBucket.visitedPropertyIds.add(propertyId);
      }

      const focusClass = classifyFocus(visit);
      // 1 foco = 1 unidade de depósito com foco (Σ quantity dos depósitos).
      // focusEvents / pendingFocusEvents contam UNIDADES; focusProperties e
      // pendingFocusProperties continuam sendo IMÓVEIS distintos. Visita
      // classificada sem depósito identificado (legado) conta como 1 unidade.
      const confirmedUnits = countConfirmedFoci(visit.visit_deposits);
      const pendingUnits = countPendingFoci(visit.visit_deposits);
      if (focusClass === "positive") {
        const units = confirmedUnits > 0 ? confirmedUnits : 1;
        areaBucket.events += units;
        areaBucket.focusPropertyIds.add(propertyId);
        neighborhoodBucket.events += units;
        neighborhoodBucket.focusPropertyIds.add(propertyId);

        const visitYear = Number(String(visit.visit_date || "").slice(0, 4));
        const visitMonth = Number(String(visit.visit_date || "").slice(5, 7));
        if (visitYear > 0 && visitMonth > 0) {
          const period = visitYear + "-" + String(visitMonth).padStart(2, "0");
          const monthBucket = getBucket(monthBuckets, period, () => ({
            year: visitYear,
            month: visitMonth,
            events: 0,
            focusPropertyIds: new Set<string>(),
          }));
          monthBucket.events += units;
          monthBucket.focusPropertyIds.add(propertyId);
        }
      } else if (focusClass === "pending") {
        const units = pendingUnits > 0 ? pendingUnits : 1;
        areaBucket.pendingEvents += units;
        areaBucket.pendingFocusPropertyIds.add(propertyId);
        neighborhoodBucket.pendingEvents += units;
        neighborhoodBucket.pendingFocusPropertyIds.add(propertyId);
      }
    }

    const toRow = (bucket: Bucket) => {
      const visitedProperties = bucket.visitedPropertyIds.size;
      const focusProperties = bucket.focusPropertyIds.size;
      return {
        focusEvents: bucket.events,
        focusProperties,
        pendingFocusEvents: bucket.pendingEvents,
        pendingFocusProperties: bucket.pendingFocusPropertyIds.size,
        visitedProperties,
        positivityRate: visitedProperties ? Math.round((focusProperties / visitedProperties) * 1000) / 10 : 0,
      };
    };

    const byArea: FocusAreaRow[] = Array.from(areaBuckets.entries())
      .map(([areaId, bucket]) => ({ areaId, area: bucket.name, ...toRow(bucket) }))
      .sort((a, b) => b.focusProperties - a.focusProperties || b.focusEvents - a.focusEvents);

    const byNeighborhood: FocusNeighborhoodRow[] = Array.from(neighborhoodBuckets.entries())
      .map(([, bucket]) => ({ areaId: bucket.areaId, area: bucket.area, neighborhood: bucket.neighborhood, ...toRow(bucket) }))
      .filter((row) => row.focusEvents > 0 || row.pendingFocusEvents > 0)
      .sort((a, b) => b.focusProperties - a.focusProperties || b.focusEvents - a.focusEvents);

    const totalEvents = byArea.reduce((sum, row) => sum + row.focusEvents, 0);
    const totalFocusProperties = new Set(visits.filter((visit) => visit.property_id && classifyFocus(visit) === "positive").map((visit) => String(visit.property_id))).size;
    const totalPendingEvents = byArea.reduce((sum, row) => sum + row.pendingFocusEvents, 0);
    const totalPendingFocusProperties = new Set(visits.filter((visit) => visit.property_id && classifyFocus(visit) === "pending").map((visit) => String(visit.property_id))).size;
    const totalVisitedProperties = new Set(visits.filter((visit) => visit.property_id && INSPECTED_STATUSES.has(String(visit.status ?? "").toLowerCase())).map((visit) => String(visit.property_id))).size;
    const monthlyTrend = Array.from(monthBuckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([period, bucket]) => ({
        period: String(bucket.month).padStart(2, "0") + "/" + bucket.year,
        focusEvents: bucket.events,
        focusProperties: bucket.focusPropertyIds.size,
      }));

    return {
      years,
      cycles,
      totals: {
        focusEvents: totalEvents,
        focusProperties: totalFocusProperties,
        pendingFocusEvents: totalPendingEvents,
        pendingFocusProperties: totalPendingFocusProperties,
        visitedProperties: totalVisitedProperties,
        positivityRate: totalVisitedProperties ? Math.round((totalFocusProperties / totalVisitedProperties) * 1000) / 10 : 0,
        areasWithFocus: byArea.filter((row) => row.focusProperties > 0).length,
      },
      byArea,
      byNeighborhood,
      monthlyTrend,
    };
  });