import React, { useState, useEffect, useRef } from "react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { safeFetch } from "@/lib/offline/safe-fetch";
import { listRemoteOrCache } from "@/lib/offline/repos";
import { ReportsFilters } from "./ReportsFilters";
import { OperationalKPIs } from "./OperationalKPIs";
import { OperationalCharts } from "./OperationalCharts";
import { Button } from "@/components/ui/button";
import { Download, Share2, Printer, LayoutDashboard, FileText, ChevronRight, BarChart3, CheckCircle2, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { generateOperationalPDF } from "./PDFReportGenerator";
import { useOperationalDate } from "@/hooks/useOperationalDate";
import { Badge } from "@/components/ui/badge";
import { generateFilteredOfficialBulletin } from "./FilteredOfficialBulletin";
import { getActiveCycleForUser } from "@/lib/active-cycle";
import { getEpiWeek } from "@/lib/cycle-week";
import { rebuildDailyRecords } from "@/lib/reports-reconcile.functions";
import { getReportMetrics, logDirectSource } from "@/lib/operational-metrics";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FocusAreaDashboard } from "./FocusAreaDashboard";
import { useAuth } from "@/hooks/useAuth";
import { listPermittedAgentProfiles } from "@/lib/permitted-agents";
import { useSearch, useNavigate } from "@tanstack/react-router";
import { readAllQueryPages } from "@/lib/query-pages";
import { isClosedDaily } from "@/lib/management-metrics";


export function ReportsDashboard() {
  const { user, role } = useAuth();
  const search = useSearch({ from: "/_authenticated/reports" });
  const navigate = useNavigate();
  const [showAllRanking, setShowAllRanking] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [focusDashboardOpen, setFocusDashboardOpen] = useState(false);
  const { userRole } = useOperationalDate();
  const [filters, setFilters] = useState({
    agent: search.agentId || "all",
    cycle: "all",
    week: "all" // week_id (weeks.id), não epi_week
  });
  const [activeCycleId, setActiveCycleId] = useState<string | null>(null);
  const [dailies, setDailies] = useState<any[]>([]);
  const requestSequence = useRef(0);
  const [loadedFilters, setLoadedFilters] = useState<string | null>(null);
  const filterKey = JSON.stringify([user?.id, role, filters]);

  const [kpiData, setKpiData] = useState({
    worked: 0,
    coverage: 0,
    focus: 0,
    treated: 0,
    productivity: 0
  });

  const [chartData, setChartData] = useState<{
    production: any[];
    deposits: any[];
    coverage: any[];
    evolution: any[];
    pendencies: any[];
  }>({
    production: [],
    deposits: [],
    coverage: [],
    evolution: [],
    pendencies: []
  });

  // Carrega o ciclo ativo e força como filtro padrão (evita misturar ciclos)
  useEffect(() => {
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const cycle = await getActiveCycleForUser(session?.user?.id);
        if (cycle?.id) {
          setActiveCycleId(cycle.id);
          setFilters(prev => prev.cycle === "all" ? { ...prev, cycle: cycle.id } : prev);
          console.log(`[CICLO] ReportsDashboard usando ciclo ${cycle.name || cycle.id}`);
        }
      } catch (e) {
        console.warn("[CICLO] falha ao resolver ciclo ativo (seguindo sem filtro)", e);
      }
    })();
  }, []);

  useEffect(() => {
    fetchDashboardData();
  }, [filters, user?.id, role]);

  const rebuildFn = useServerFn(rebuildDailyRecords);
  const [rebuilding, setRebuilding] = useState(false);

  async function fetchDashboardData() {
    const requestId = ++requestSequence.current;
    if (!user?.id || !role) return;
    setIsLoading(true);
    try {
      const permittedProfiles = await listPermittedAgentProfiles(user.id, role);
      const permittedIds = permittedProfiles.map((p) => p.id);
      if (filters.agent !== "all" && !permittedIds.includes(filters.agent)) throw new Error("Agente fora da sua equipe.");
      // "Todos os Ciclos" deve significar TODOS: não reaplicar o ciclo ativo aqui,
      // senão o ciclo recém-iniciado (sem produção) zera todos os indicadores.
      const cycleFilter = filters.cycle !== "all" ? filters.cycle : null;
      logDirectSource({
        module: "ReportsDashboard",
        file: "src/components/reports/ReportsDashboard.tsx",
        source: "daily_work_records",
        note: "cycle-scoped read still bypasses operational-metrics (needs cycle-aware API)",
      });
      console.log("[REPORT_LOAD]", { filters, cycleFilter });
      console.log("[REPORT_FILTER]", {
        agent_id: filters.agent,
        cycle_id: cycleFilter,
        week_id: filters.week,
      });
      const records = await listRemoteOrCache<any>({
        name: "daily_work_records",
        remote: async () => {
          let query = supabase.from("daily_work_records").select("*");
          query = query.in("agent_id", permittedIds);
          if (cycleFilter) query = query.eq("cycle_id", cycleFilter);
          if (filters.agent !== "all") query = query.eq("agent_id", filters.agent);
          if (filters.week !== "all") query = query.eq("week_id", filters.week);
          return { data: await readAllQueryPages(query.order("work_date", { ascending: false }).order("id")), error: null };
        },
        filter: (r) =>
          permittedIds.includes(r.agent_id) &&
          (!cycleFilter || r.cycle_id === cycleFilter) &&
          (filters.agent === "all" || r.agent_id === filters.agent) &&
          (filters.week === "all" || r.week_id === filters.week),
      });
      if (requestId !== requestSequence.current) return;
      const rows = records || [];
      setLoadedFilters(filterKey);
      console.log("[REPORT_SOURCE]", {
        table: "daily_work_records",
        fn: "listRemoteOrCache",
        count: rows.length,
      });


      setDailies(rows);

      // KPIs/gráficos SÓ com diária encerrada: diária "Em aberto" não entra
      // (antes somava produção parcial e pendência repetida dia após dia).
      const closedRows = rows.filter(isClosedDaily);
      const sum = (k: string) => closedRows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
      const worked = sum("properties_worked");
      const treated = sum("deposits_treated");
      const focus = sum("positive_foci");

      // Cobertura sobre imóveis DISTINTOS visitados no ciclo/escopo
      // selecionado, sobre o total de imóveis cadastrados — não mais
      // worked/(worked+pending) somando pendências repetidas.
      let coverage = 0;
      try {
        const scopedAgentIds = filters.agent !== "all" ? [filters.agent] : permittedIds;
        const [cycleVisits, allProperties] = await Promise.all([
          scopedAgentIds.length
            ? listRemoteOrCache<any>({
                name: "visits",
                remote: async () => {
                  let q = supabase.from("visits").select("id, property_id, status, agent_id, cycle_id, week_id")
                    .in("agent_id", scopedAgentIds).eq("status", "visited");
                  if (cycleFilter) q = q.eq("cycle_id", cycleFilter);
                  if (filters.week !== "all") q = q.eq("week_id", filters.week);
                  return { data: await readAllQueryPages(q.order("id")), error: null };
                },
                filter: (v) => scopedAgentIds.includes(v.agent_id) && v.status === "visited"
                  && (!cycleFilter || v.cycle_id === cycleFilter)
                  && (filters.week === "all" || v.week_id === filters.week),
              })
            : Promise.resolve([] as any[]),
          listRemoteOrCache<any>({
            name: "properties",
            remote: async () => ({ data: await readAllQueryPages(supabase.from("properties").select("id").order("id")), error: null }),
          }),
        ]);
        if (requestId !== requestSequence.current) return;
        const distinctVisited = new Set((cycleVisits || []).map((v: any) => v.property_id).filter(Boolean));
        coverage = allProperties.length > 0
          ? Math.min(100, Math.round((distinctVisited.size / allProperties.length) * 100))
          : 0;
      } catch (coverageError) {
        console.warn("[REPORT_COVERAGE] falha ao calcular cobertura distinta", coverageError);
      }
      const productivity = closedRows.length > 0 ? Math.round(worked / closedRows.length) : 0;

      setKpiData({ worked, coverage, focus, treated, productivity });

      console.log("[REPORT_COMPARE]", {
        dashboard_expected: { worked, treated, focus },
        dwr_rows: rows.length,
        dwr_closed_rows: closedRows.length,
        source: "daily_work_records",
      });

      if (closedRows.length > 0 && worked === 0 && treated === 0 && focus === 0) {
        console.warn("[REPORT_INCONSISTENCY]", {
          indicator: "kpis",
          expected: "> 0 (existe produção registrada)",
          found: "todos zerados",
          origin_correct: "daily_work_records reconstruído",
          origin_incorrect: "daily_work_records atual (snapshot vazio)",
          hint: "Executar 'Reconstruir Relatórios' para reconciliar totais a partir de visits/visit_deposits.",
        });
        console.error("[REPORT_ERROR]", {
          query: "daily_work_records WHERE cycle_id/agent_id",
          returned: rows.length,
          reason: "todos os DWRs no intervalo têm properties_worked=0",
        });
      }


      // Depósitos por tipo (soma de todas as diárias)
      const deposits = [
        { name: "A1", value: sum("deposits_a1") },
        { name: "A2", value: sum("deposits_a2") },
        { name: "B",  value: sum("deposits_b")  },
        { name: "C",  value: sum("deposits_c")  },
        { name: "D1", value: sum("deposits_d1") },
        { name: "D2", value: sum("deposits_d2") },
        { name: "E",  value: sum("deposits_e")  },
      ].filter(d => d.value > 0);

      const coverageMock = [
        { name: "Visitados", value: coverage },
        { name: "Pendente", value: Math.max(0, 100 - coverage) },
      ];

      // Evolução POR DIA (soma das diárias encerradas de todos os agentes
      // naquele dia; antes era um ponto por diária).
      const byDay = new Map<string, number>();
      for (const r of closedRows as any[]) {
        if (!r.work_date) continue;
        byDay.set(r.work_date, (byDay.get(r.work_date) || 0) + (Number(r.properties_worked) || 0));
      }
      const evolution = Array.from(byDay.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([workDate, visitas]) => ({
          date: format(new Date(`${workDate}T12:00:00`), "dd/MM"),
          visitas,
        }));

      // Ranking de produtividade por agente (top performers do período filtrado)
      const byAgent = new Map<string, { worked: number; closed: number; refused: number }>();
      for (const r of closedRows as any[]) {
        if (!r.agent_id) continue;
        const cur = byAgent.get(r.agent_id) || { worked: 0, closed: 0, refused: 0 };
        cur.worked += Number(r.properties_worked) || 0;
        cur.closed += Number(r.properties_closed) || 0;
        cur.refused += Number(r.properties_refused) || 0;
        byAgent.set(r.agent_id, cur);
      }
      let production: any[] = [];
      if (byAgent.size > 0) {
        const agentIds = Array.from(byAgent.keys());
        // agent_id nos DWRs é o profiles.id — o nome vem de agents.profile_id
        const agentRows = await listRemoteOrCache<any>({
          name: "agents",
          remote: () => supabase.from("agents").select("id, name, profile_id") as any,
        });
        // Indexa por profile_id e por id: o filtro pode enviar qualquer um dos dois.
        const nameMap = new Map<string, string>();
        for (const a of (agentRows || []) as any[]) {
          if (a?.profile_id) nameMap.set(a.profile_id, a.name);
          if (a?.id) nameMap.set(a.id, a.name);
        }
        production = agentIds
          .map((aid) => {
            const agentTotals = byAgent.get(aid)!;
            const attempted = agentTotals.worked + agentTotals.closed + agentTotals.refused;
            const agentCoverage = attempted > 0 ? Math.round((agentTotals.worked / attempted) * 100) : 0;
            const { worked } = agentTotals;
            return { name: nameMap.get(aid) || "Agente", visits: worked, coverage: agentCoverage };
          })
          .sort((a, b) => b.visits - a.visits);
      }

      setChartData({
        production,
        deposits,
        coverage: coverageMock,
        evolution,
        pendencies: [],
      });
    } catch (error) {
      if (requestId !== requestSequence.current) return;
      setLoadedFilters(null);
      setDailies([]);
      console.error("Error fetching dashboard data:", error);
      toast.error("Erro ao carregar dados do dashboard");
    } finally {
      if (requestId === requestSequence.current) setIsLoading(false);
    }
  }

  const handleExportPDF = async () => {
    console.log("[REPORT_PDF]", { source: "on-screen dataset", kpi: kpiData, dailies: dailies.length });
    toast.info("Preparando PDF para exportação...");
    const success = await generateOperationalPDF("reports-content", kpiData);
    if (success) {
      toast.success("Relatório PDF exportado com sucesso!");
    } else {
      toast.error("Erro ao gerar PDF");
    }
  };


  const [generatingBulletin, setGeneratingBulletin] = useState(false);
  const handleOfficialBulletin = async (share = false) => {
    if (isLoading || generatingBulletin || loadedFilters !== filterKey) return;
    setGeneratingBulletin(true);
    try {
      const permitted = await listPermittedAgentProfiles(user?.id ?? "", role ?? "");
      const allowed = new Set(permitted.map((p) => p.id));
      if (filters.agent !== "all" && !allowed.has(filters.agent)) throw new Error("Agente fora do seu acesso.");
      if (!allowed.size) throw new Error("Nenhum agente disponível neste escopo.");
      // Official files use a fresh server read, never an offline cache snapshot.
      let query = supabase.from("daily_work_records").select("*").in("agent_id", [...allowed]);
      if (filters.agent !== "all") query = query.eq("agent_id", filters.agent);
      if (filters.cycle !== "all") query = query.eq("cycle_id", filters.cycle);
      if (filters.week !== "all") query = query.eq("week_id", filters.week);
      const exportRecords = await readAllQueryPages<any>(query.order("work_date").order("id"));
      const title = filters.agent === "all" ? "Agentes autorizados — consolidado" : permitted.find((p) => p.id === filters.agent)?.full_name || "Agente selecionado";
      let cycleLabel = "Todos os ciclos selecionados";
      if (filters.cycle !== "all") {
        const { data, error } = await supabase.from("cycles").select("name,number,year").eq("id", filters.cycle).single();
        if (error) throw error;
        cycleLabel = data.name || `Ciclo ${data.number}/${data.year}`;
      }
      const result = await generateFilteredOfficialBulletin(exportRecords, title, cycleLabel, new Map(permitted.map((p) => [p.id, p.full_name || "Agente"])));
      if (!result) return;
      result.pdf.save(result.fileName);
      toast.success(`Boletim gerado com ${exportRecords.length} diária(s), conforme os filtros aplicados.`);
      if (share) {
        if (navigator.share && navigator.canShare?.({ files: [new File([result.blob], result.fileName, { type: "application/pdf" })] })) {
          await navigator.share({ title: "Boletim Oficial — VetorControl", files: [new File([result.blob], result.fileName, { type: "application/pdf" })] });
        } else {
          toast.info("PDF baixado. Anexe o arquivo à conversa no WhatsApp.");
          window.open(`https://wa.me/?text=${encodeURIComponent(`Boletim oficial: ${title}. Arquivo para anexar: ${result.fileName}`)}`, "_blank", "noopener,noreferrer");
        }
      }
    } catch (error: any) {
      if (error?.name !== "AbortError") toast.error(error?.message || "Erro ao gerar boletim oficial.");
    } finally {
      setGeneratingBulletin(false);
    }
  };

  const handleRebuild = async () => {
    if (rebuilding) return;
    if (dailies.length === 0) {
      toast.info("Nenhuma diária no intervalo para reconstruir.");
      return;
    }
    const dates = dailies.map((d: any) => d.work_date).sort();
    const from = dates[0];
    const to = dates[dates.length - 1];
    setRebuilding(true);
    toast.info(`Reconstruindo relatórios (${from} → ${to})…`);
    try {
      const res = await rebuildFn({
        data: {
          from,
          to,
          agentId: filters.agent !== "all" ? filters.agent : undefined,
          cycleId: filters.cycle !== "all" ? filters.cycle : null,
        },
      });
      console.log("[REPORT_REBUILD_RESULT]", res);
      toast.success(`Reconstrução concluída — ${res.updated}/${res.scanned} diária(s) atualizada(s).`);
      await fetchDashboardData();
    } catch (e: any) {
      console.error("[REPORT_REBUILD_ERROR]", e);
      toast.error(`Falha na reconstrução: ${e?.message || "erro desconhecido"}`);
    } finally {
      setRebuilding(false);
    }
  };

  const isSupervisor = userRole === "supervisor" || userRole === "coordenador" || userRole === "admin_master";
  const isAdminMaster = userRole === "admin_master";


  if (focusDashboardOpen) {
    return <FocusAreaDashboard onBack={() => setFocusDashboardOpen(false)} />;
  }

  return (
    <div id="reports-content" className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700 pb-20">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 px-1">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Badge className="bg-blue-600 text-white font-black text-[9px] uppercase tracking-widest px-2 py-0.5 rounded-md">VetorControl Intelligence</Badge>
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">• Diárias encerradas</span>
          </div>
          <h2 className="text-4xl font-black tracking-tighter text-slate-900 uppercase">Inteligência Operacional</h2>
          <p className="text-sm font-bold text-slate-500 mt-1">Dashboards analíticos e cobertura territorial</p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            onClick={() => setFocusDashboardOpen(true)}
            variant="outline"
            className="h-14 rounded-2xl border-rose-200 bg-rose-50 px-5 text-xs font-black uppercase tracking-wider text-rose-800 shadow-sm hover:bg-rose-100"
          >
            <BarChart3 className="mr-2 h-4 w-4" /> Focos por área
          </Button>
          {(isSupervisor || isAdminMaster) && (
            <Button
              onClick={handleRebuild}
              disabled={rebuilding}
              variant="outline"
              className="border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-2xl h-14 px-6 font-black text-xs uppercase tracking-widest shadow-sm transition-all active:scale-95"
              title="Recalcula totais do DWR a partir de visits/visit_deposits"
            >
              <RotateCw className={`mr-2 h-4 w-4 ${rebuilding ? "animate-spin" : ""}`} />
              {rebuilding ? "Reconstruindo…" : "Reconstruir Relatórios"}
            </Button>
          )}
          <Button
            onClick={handleExportPDF}
            className="bg-slate-900 hover:bg-slate-800 text-white rounded-2xl h-14 px-8 font-black shadow-xl shadow-slate-200 transition-all active:scale-95 text-xs uppercase tracking-widest"
          >
            <Printer className="mr-2 h-4 w-4" /> Exportar Relatório
          </Button>
          <Button
            variant="outline"
            className="border-slate-200 bg-white hover:bg-slate-50 text-slate-600 rounded-2xl h-14 w-14 p-0 flex items-center justify-center shadow-md transition-all active:scale-95"
          >
            <Share2 className="h-5 w-5" />
          </Button>
        </div>

      </div>

      <ReportsFilters initialAgent={search.agentId} appliedFilters={filters} onFilterChange={setFilters} className="reports-filters" />

      <OperationalKPIs data={kpiData} isLoading={isLoading} />

      <OperationalCharts 
        productionData={chartData.production}
        depositData={chartData.deposits}
        coverageData={chartData.coverage}
        evolutionData={chartData.evolution}
        pendencyData={chartData.pendencies}
      />

      {/* Relatórios Diários do Ciclo — fonte única do Boletim Semanal */}
      <div className="bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tighter text-slate-800">
              Relatórios Diários do Ciclo
            </h3>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
              Fonte oficial · usada no Boletim Semanal · KPIs só com diárias encerradas{dailies.some((d: any) => !(d.status === "completed" && d.end_time)) ? ` (${dailies.filter((d: any) => !(d.status === "completed" && d.end_time)).length} em aberto fora dos indicadores)` : ""}
            </p>
          </div>
          <Badge className="bg-emerald-600 text-white font-black text-xs px-3 py-1.5 rounded-lg">
            {dailies.length}
          </Badge>
        </div>

        {dailies.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-slate-400">
            <FileText className="h-10 w-10 mb-2 opacity-30" />
            <p className="text-xs font-black uppercase tracking-widest">Nenhuma diária consolidada neste ciclo</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>SE</TableHead>
                  <TableHead className="text-right">Imóveis</TableHead>
                  <TableHead className="text-right">Fechados</TableHead>
                  <TableHead className="text-right">Recusas</TableHead>
                  <TableHead className="text-right">Focos</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dailies.map((d: any) => {
                  const epiFromDate = getEpiWeek(new Date(`${d.work_date}T12:00:00`));
                  const epi = d.epi_week ?? epiFromDate.week;
                  const epiYear = d.epi_year ?? epiFromDate.year;
                  console.log("[SE]", { work_date: d.work_date, epi_week: epi, epi_year: epiYear });
                  const isCompleted = d.status === "completed";
                  return (
                    <TableRow key={d.id}>
                      <TableCell className="font-bold text-slate-800">
                        <div className="flex items-center gap-2">
                          {format(new Date(`${d.work_date}T12:00:00`), "dd/MM/yyyy")}
                          {d.is_retroactive && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-amber-800"
                              title={d.retroactive_reason ? `Retroativa — ${d.retroactive_reason}` : "Produção retroativa"}
                            >
                              ⚠ Retroativa
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-slate-600">{String(epi).padStart(2, "0")}/{epiYear}</TableCell>
                      <TableCell className="text-right font-bold">{d.properties_worked ?? 0}</TableCell>
                      <TableCell className="text-right">{d.properties_closed ?? 0}</TableCell>
                      <TableCell className="text-right">{d.properties_refused ?? 0}</TableCell>
                      <TableCell className="text-right">{d.positive_foci ?? 0}</TableCell>
                      <TableCell className="text-center">
                        {isCompleted ? (
                          <Badge className="bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                            <CheckCircle2 className="h-3 w-3 mr-1" /> Consolidada
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px]">Em aberto</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      <div className="bg-white rounded-[2.5rem] p-8 border border-slate-100 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tighter text-slate-800">Ranking de Produtividade</h3>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Imóveis trabalhados no período filtrado · diárias encerradas</p>
          </div>
          {chartData.production.length > 3 && <Button variant="ghost" className="text-blue-600 font-bold text-xs" onClick={() => setShowAllRanking((v) => !v)}>{showAllRanking ? "Ver menos" : "Ver todos"}</Button>}
        </div>
        <div className="space-y-4">
          {chartData.production.length > 0 ? chartData.production.slice(0, showAllRanking ? undefined : 3).map((agent: any, i) => (
            <div key={i} className="flex items-center justify-between p-4 rounded-2xl bg-slate-50 border border-slate-100/50">
              <div className="flex items-center gap-4">
                <div className="h-10 w-10 rounded-xl bg-white border border-slate-100 flex items-center justify-center font-black text-slate-400 text-xs">#{i+1}</div>
                <div>
                  <h4 className="font-bold text-slate-800 text-sm">{agent.name || "Agente"}</h4>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{agent.visits || 0} visitas</p>
                </div>
              </div>
              <div className="text-right">
                <p className="text-sm font-black text-emerald-600">{agent.coverage || 0}%</p>
                <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">Cobertura</p>
              </div>
            </div>
          )) : (
            <div className="flex flex-col items-center justify-center py-12 text-slate-400">
              <BarChart3 className="h-10 w-10 mb-3 opacity-20" />
              <p className="text-xs font-black uppercase tracking-widest">Nenhum dado de produtividade disponível</p>
              <p className="text-[10px] font-bold opacity-60 mt-1 uppercase">Os dados aparecerão assim que as visitas forem registradas</p>
            </div>
          )}
        </div>
      </div>

      {isSupervisor && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 rounded-[3rem] p-10 text-white relative overflow-hidden group shadow-2xl shadow-slate-200">
            <div className="absolute top-0 right-0 p-12 opacity-10 group-hover:scale-110 transition-transform duration-700">
              <LayoutDashboard className="h-48 w-48" />
            </div>
            <div className="relative z-10">
              <Badge className="bg-emerald-500 mb-6 font-black uppercase tracking-widest text-[9px]">Acesso Supervisor</Badge>
              <h3 className="text-3xl font-black uppercase tracking-tighter mb-4 leading-none">Painel de<br/>Alta Performance</h3>
              <p className="text-slate-400 text-sm mb-8 max-w-xs font-medium leading-relaxed">Monitore o ranking da equipe, identifique gargalos operacionais e acompanhe o progresso de cada área.</p>
              <Button onClick={() => navigate({ to: "/supervision" })} className="bg-white text-slate-900 hover:bg-slate-100 rounded-[1.25rem] h-14 px-10 font-black uppercase tracking-widest text-xs shadow-lg shadow-white/10 group-hover:translate-x-2 transition-transform">
                Entrar no Modo Supervisão <ChevronRight className="ml-2 h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="bg-gradient-to-br from-blue-700 via-blue-600 to-blue-800 rounded-[3rem] p-10 text-white relative overflow-hidden group shadow-2xl shadow-blue-200">
            <div className="absolute top-0 right-0 p-12 opacity-10 group-hover:scale-110 transition-transform duration-700">
              <FileText className="h-48 w-48" />
            </div>
            <div className="relative z-10">
              <Badge className="bg-white/20 backdrop-blur-md mb-6 font-black uppercase tracking-widest text-[9px]">Geração de Documentos</Badge>
              <h3 className="text-3xl font-black uppercase tracking-tighter mb-4 leading-none">Boletins Oficiais<br/>Automáticos</h3>
              <p className="text-blue-100 text-sm mb-8 max-w-xs font-medium leading-relaxed">Gere o resumo P.C.F.A.D. das diárias encerradas dos agentes, conforme os filtros aplicados de agente, ciclo e semana.</p>
              <div className="flex flex-col sm:flex-row gap-3">
                <Button 
                  disabled={isLoading || generatingBulletin || loadedFilters !== filterKey} onClick={() => handleOfficialBulletin()}
                  className="bg-white/20 hover:bg-white/30 text-white backdrop-blur-sm border border-white/20 rounded-[1.25rem] h-14 px-8 font-black uppercase tracking-widest text-xs transition-all active:scale-95"
                >
                  <Download className="mr-2 h-4 w-4" /> Baixar PDF
                </Button>
                <Button 
                  disabled={isLoading || generatingBulletin || loadedFilters !== filterKey} onClick={() => handleOfficialBulletin(true)}
                  className="bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-100 backdrop-blur-sm border border-emerald-500/20 rounded-[1.25rem] h-14 px-8 font-black uppercase tracking-widest text-xs transition-all active:scale-95"
                >
                  <Share2 className="mr-2 h-4 w-4" /> WhatsApp
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
