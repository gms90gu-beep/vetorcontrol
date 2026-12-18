import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { listRemoteOrCache } from "@/lib/offline/repos";
import { readAllQueryPages } from "@/lib/query-pages";
import { selectManagementProfiles, selectOrphanAgentProfiles } from "@/lib/management-metrics";
import { classifyFocusVisit, countConfirmedFoci } from "@/lib/confirmed-focus";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { useAuth } from "@/hooks/useAuth";
import { useNavigate } from "@tanstack/react-router";
import {
  Building2,
  Users,
  Activity,
  AlertTriangle,
  TrendingUp,
  MapPin,
  FileDown,
  Layers,
  CalendarRange,
} from "lucide-react";
import { toast } from "sonner";

/** Focos confirmados por unidade de depósito (regra canônica); visita
 *  positiva legada sem depósito identificado conta 1 unidade. */
function confirmedFoci(visits: any[]): number {
  return visits.reduce((sum, v) => {
    if (classifyFocusVisit(v) !== "positive") return sum;
    const units = countConfirmedFoci(v.visit_deposits || []);
    return sum + (units > 0 ? units : 1);
  }, 0);
}

function distinctProperties(visits: any[], status: string): number {
  return new Set(visits.filter((v) => v.status === status && v.property_id).map((v) => v.property_id)).size;
}

export function MunicipalIntelligence() {
  const { user, role } = useAuth();
  const navigate = useNavigate();
  const [supervisors, setSupervisors] = useState<any[]>([]);
  const [agents, setAgents] = useState<any[]>([]);
  const [orphanAgents, setOrphanAgents] = useState<any[]>([]);
  const [visits, setVisits] = useState<any[]>([]);
  const [properties, setProperties] = useState<any[]>([]);
  const [cycles, setCycles] = useState<any[]>([]);
  const [selectedCycleId, setSelectedCycleId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [visitsLoading, setVisitsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const selectedCycle = cycles.find((c) => c.id === selectedCycleId) ?? null;
  const agentIds = useMemo(() => agents.map((a) => a.id), [agents]);
  const agentIdKey = agentIds.join(",");

  // Escopo: equipe da coordenação (vínculos explícitos) + imóveis/ciclos.
  // Visitas são carregadas à parte, já filtradas por agentes + ciclo.
  useEffect(() => {
    if (!user?.id || !role) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        let profiles: any[] | null = null;
        if (role === "coordenador") {
          const { data, error } = await (supabase.rpc as any)("get_coordinator_data", { p_user_id: user.id });
          if (error) throw error;
          profiles = (data || []) as any[];
        }
        const [profs, props, cs] = await Promise.all([
          profiles
            ? Promise.resolve(profiles)
            : listRemoteOrCache<any>({
                name: "profiles",
                remote: async () => ({
                  data: await readAllQueryPages(supabase.from("profiles")
                    .select("id, full_name, email, city, role, supervisor_id, coordinator_id, is_active")
                    .order("id")),
                  error: null,
                }),
              }),
          listRemoteOrCache<any>({
            name: "properties",
            remote: async () => ({
              data: await readAllQueryPages(supabase.from("properties").select("id, neighborhood, block_id").order("id")),
              error: null,
            }),
          }),
          listRemoteOrCache<any>({
            name: "cycles",
            remote: async () => ({
              data: await readAllQueryPages(supabase.from("cycles")
                .select("id, name, year, number, status, start_date, end_date")
                .order("year", { ascending: false }).order("number", { ascending: false }).order("id")),
              error: null,
            }),
          }),
        ]);
        if (cancelled) return;
        const scoped = selectManagementProfiles(profs || [], user.id, role);
        setSupervisors(scoped.filter((p: any) => p.role === "supervisor" && p.is_active !== false));
        setAgents(scoped.filter((p: any) => ["agente", "agent"].includes(p.role) && p.is_active !== false));
        setOrphanAgents(selectOrphanAgentProfiles(profs || []).filter((p: any) => p.is_active !== false));
        setProperties(props || []);
        const cycleRows = (cs || []) as any[];
        setCycles(cycleRows);
        setSelectedCycleId((prev) =>
          prev && cycleRows.some((c) => c.id === prev)
            ? prev
            : (cycleRows.find((c) => c.status === "in_progress") ?? cycleRows[0])?.id ?? "",
        );
      } catch (e: any) {
        console.error(e);
        if (!cancelled) setLoadError(e?.message || "Erro ao carregar dados municipais");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user?.id, role, reloadKey]);

  // Visitas SÓ dos agentes da coordenação e do ciclo selecionado, com
  // paginação completa (sem teto silencioso de 20 mil).
  useEffect(() => {
    if (loading || !selectedCycleId) return;
    let cancelled = false;
    (async () => {
      setVisitsLoading(true);
      try {
        const ids = agentIdKey ? agentIdKey.split(",") : [];
        if (!ids.length) { if (!cancelled) setVisits([]); return; }
        const rows = await listRemoteOrCache<any>({
          name: "visits",
          remote: async () => {
            const all: any[] = [];
            for (let i = 0; i < ids.length; i += 150) {
              const chunk = ids.slice(i, i + 150);
              all.push(...await readAllQueryPages(supabase.from("visits")
                .select("id, agent_id, status, has_focus, sample_collected, focus_analysis_status, visit_date, cycle_id, property_id, visit_deposits(is_positive, quantity, focus_found)")
                .in("agent_id", chunk)
                .eq("cycle_id", selectedCycleId)
                .order("id")));
            }
            return { data: all, error: null };
          },
          filter: (v) => ids.includes(v.agent_id) && v.cycle_id === selectedCycleId,
        });
        if (!cancelled) setVisits(rows || []);
      } catch (e: any) {
        console.error(e);
        if (!cancelled) { setVisits([]); setLoadError(e?.message || "Erro ao carregar visitas do ciclo"); }
      } finally {
        if (!cancelled) setVisitsLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [loading, selectedCycleId, agentIdKey, reloadKey]);

  // Indicadores do ciclo selecionado, no escopo da coordenação.
  const totals = useMemo(() => {
    const trabalhados = distinctProperties(visits, "visited");
    const totalProps = properties.length;
    return {
      trabalhados,
      focos: confirmedFoci(visits),
      fechados: distinctProperties(visits, "closed"),
      recusas: distinctProperties(visits, "refused"),
      totalProps,
      coverage: totalProps > 0 ? Math.min(100, Math.round((trabalhados / totalProps) * 100)) : 0,
    };
  }, [visits, properties]);

  // Cobertura por bairro: imóveis distintos visitados no ciclo / total do bairro.
  const neighborhoods = useMemo(() => {
    const propertyById = new Map(properties.map((p) => [p.id, p]));
    const map = new Map<string, { total: number; visited: Set<string> }>();
    for (const p of properties) {
      const key = p.neighborhood || "Não informado";
      if (!map.has(key)) map.set(key, { total: 0, visited: new Set() });
      map.get(key)!.total += 1;
    }
    for (const v of visits) {
      if (v.status !== "visited" || !v.property_id) continue;
      const prop = propertyById.get(v.property_id);
      if (!prop) continue;
      map.get(prop.neighborhood || "Não informado")?.visited.add(v.property_id);
    }
    return Array.from(map.entries())
      .map(([name, e]) => ({
        name,
        total: e.total,
        visited: e.visited.size,
        pct: e.total > 0 ? Math.round((e.visited.size / e.total) * 100) : 0,
      }))
      .sort((a, b) => a.pct - b.pct);
  }, [properties, visits]);

  // Indicadores por supervisor (mesmo ciclo/escopo dos KPIs).
  const supervisorRows = useMemo(() => {
    const visitsByAgent = new Map<string, any[]>();
    for (const v of visits) {
      const list = visitsByAgent.get(v.agent_id) ?? [];
      list.push(v);
      visitsByAgent.set(v.agent_id, list);
    }
    return supervisors.map((s) => {
      const team = agents.filter((a) => a.supervisor_id === s.id);
      const teamVisits = team.flatMap((a) => visitsByAgent.get(a.id) ?? []);
      return {
        ...s,
        team: team.length,
        trabalhados: distinctProperties(teamVisits, "visited"),
        focos: confirmedFoci(teamVisits),
        fechados: distinctProperties(teamVisits, "closed"),
      };
    }).sort((a, b) => b.trabalhados - a.trabalhados);
  }, [supervisors, agents, visits]);

  const handleExportCSV = () => {
    const escape = (value: unknown) => {
      const text = String(value ?? "");
      const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
      return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const cycleLabel = selectedCycle ? `${selectedCycle.name} (${selectedCycle.number}/${selectedCycle.year})` : "sem ciclo";
    const rows = [
      ["Inteligência municipal", `Ciclo: ${cycleLabel}`, `Escopo: ${role === "admin_master" ? "todos os agentes" : "equipe da coordenação"}`, `Gerado em: ${new Date().toLocaleString("pt-BR")}`],
      ["Tipo", "Nome", "Equipe/Total imóveis", "Imóveis trabalhados (distintos)", "Focos confirmados (unidades)", "Cobertura %"],
      ...supervisorRows.map((s) => ["Supervisor", s.full_name, s.team, s.trabalhados, s.focos, "—"]),
      ...neighborhoods.map((n) => ["Bairro", n.name, n.total, n.visited, "—", `${n.pct}%`]),
      ["Ciclo selecionado", cycleLabel, totals.totalProps, totals.trabalhados, totals.focos, `${totals.coverage}%`],
    ];
    const csv = "\uFEFF" + rows.map((r) => r.map(escape).join(";")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `inteligencia-municipal-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Exportação concluída");
  };

  return (
    <div className="min-h-screen bg-[#f4f5f7] -mx-4 md:-mx-0">
      <div className="bg-[#0b1520] text-white px-4 py-5">
        <Badge className="bg-amber-500/15 text-amber-400 border-none mb-2 text-[10px] font-black tracking-widest">
          CENTRAL DE INTELIGÊNCIA MUNICIPAL
        </Badge>
        <h1 className="text-2xl font-black">Painel do Coordenador</h1>
        <p className="text-xs text-white/60 mt-1">
          Visão estratégica da sua coordenação
        </p>
        <p className="text-[10px] text-white/40 mt-2 uppercase tracking-widest">
          {role} · {user?.email}
        </p>
      </div>

      <div className="px-4 py-5 space-y-5 pb-24">
        {/* KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KPI label="Cobertura" value={`${totals.coverage}%`} icon={Activity} color="#0d7a5f" />
          <KPI label="Imóveis trab." value={totals.trabalhados} icon={Building2} color="#185fa5" />
          <KPI label="Focos confirmados" value={totals.focos} icon={AlertTriangle} color="#dc2626" />
          <KPI label="Recusas" value={totals.recusas} icon={Users} color="#a32d2d" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-bold text-slate-600">
            Ciclo
            <select
              className="ml-2 border rounded-lg bg-white px-2 py-1.5 text-xs font-bold"
              value={selectedCycleId}
              disabled={loading || !cycles.length}
              onChange={(e) => setSelectedCycleId(e.target.value)}
            >
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.number}/{c.year}{c.status === "in_progress" ? " (atual)" : c.status === "finished" ? " (concluído)" : ""}
                </option>
              ))}
            </select>
          </label>
          <span className="text-[11px] text-slate-500">
            {role === "admin_master" ? "Todos os agentes" : "Equipe da sua coordenação"} · imóveis distintos visitados no ciclo
            {visitsLoading ? " · carregando visitas…" : ""}
          </span>
        </div>

        {loadError && (
          <div role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2">
            <span>{loadError}. Os indicadores podem estar incompletos.</span>
            <Button size="sm" variant="outline" onClick={() => setReloadKey((k) => k + 1)}>Tentar novamente</Button>
          </div>
        )}

        {orphanAgents.length > 0 && (
          <button
            onClick={() => navigate({ to: "/amostras" })}
            className="w-full text-left text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2"
          >
            ⚠ {orphanAgents.length} agente(s) sem supervisor — amostras pendentes deles ficam na fila "sem supervisor" em Amostras. Toque para vincular.
          </button>
        )}

        <Tabs defaultValue="bairros" className="w-full">
          <TabsList className="grid grid-cols-4 w-full bg-slate-100">
            <TabsTrigger value="bairros" className="text-xs">Bairros</TabsTrigger>
            <TabsTrigger value="supervisores" className="text-xs">Supervisores</TabsTrigger>
            <TabsTrigger value="ciclos" className="text-xs">Ciclos</TabsTrigger>
            <TabsTrigger value="acoes" className="text-xs">Ações</TabsTrigger>
          </TabsList>

          {/* Bairros */}
          <TabsContent value="bairros" className="mt-3 space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5" /> Cobertura por bairro
            </h3>
            {loading ? (
              <div className="py-12 text-center text-slate-400 text-sm">Carregando...</div>
            ) : neighborhoods.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-sm bg-white rounded-2xl border border-slate-100">
                Sem dados de bairros.
              </div>
            ) : (
              <div className="space-y-2">
                {neighborhoods.map((n) => (
                  <div key={n.name} className="bg-white rounded-xl p-3 border border-slate-100">
                    <div className="flex items-center justify-between mb-1.5">
                      <p className="text-sm font-bold text-slate-900 truncate">{n.name}</p>
                      <div className="flex items-center gap-2">
                        {n.pct < 50 && (
                          <Badge className="bg-rose-100 text-rose-700 border-none text-[9px] font-black">
                            CRÍTICO
                          </Badge>
                        )}
                        <span className={`text-sm font-black ${n.pct < 50 ? "text-rose-700" : n.pct < 80 ? "text-amber-700" : "text-emerald-700"}`}>
                          {n.pct}%
                        </span>
                      </div>
                    </div>
                    <Progress
                      value={n.pct}
                      className="h-1.5"
                      indicatorClassName={n.pct < 50 ? "bg-rose-500" : n.pct < 80 ? "bg-amber-500" : "bg-emerald-500"}
                    />
                    <p className="text-[10px] text-slate-400 mt-1">
                      {n.visited} / {n.total} imóveis
                    </p>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>

          {/* Supervisores */}
          <TabsContent value="supervisores" className="mt-3 space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <Layers className="h-3.5 w-3.5" /> Indicadores por supervisor
            </h3>
            {loading ? (
              <div className="py-12 text-center text-slate-400 text-sm">Carregando...</div>
            ) : supervisorRows.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-sm bg-white rounded-2xl border border-slate-100">
                Nenhum supervisor vinculado à sua coordenação.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-100 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50">
                    <tr className="text-left text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="p-2">Supervisor</th>
                      <th className="p-2 text-center">Equipe</th>
                      <th className="p-2 text-center">Trab.</th>
                      <th className="p-2 text-center">Focos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {supervisorRows.map((s) => (
                      <tr key={s.id} className="border-t border-slate-100">
                        <td className="p-2 font-bold text-slate-800 truncate max-w-[140px]">{s.full_name}</td>
                        <td className="p-2 text-center">{s.team}</td>
                        <td className="p-2 text-center font-bold">{s.trabalhados}</td>
                        <td className="p-2 text-center text-red-600 font-bold">{s.focos}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TabsContent>

          {/* Ciclos */}
          <TabsContent value="ciclos" className="mt-3 space-y-2">
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
              <CalendarRange className="h-3.5 w-3.5" /> Ciclos — toque para selecionar
            </h3>
            <div className="space-y-2">
              {cycles.map((c) => {
                const isSelected = c.id === selectedCycleId;
                return (
                  <button
                    key={c.id}
                    onClick={() => setSelectedCycleId(c.id)}
                    className={`w-full text-left bg-white rounded-xl p-3 border ${isSelected ? "border-blue-400 ring-2 ring-blue-100" : "border-slate-100"}`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{c.name} · {c.number}/{c.year}</p>
                        <p className="text-[10px] text-slate-400">
                          {isSelected
                            ? `${totals.trabalhados} imóveis distintos visitados · ${totals.focos} focos confirmados · ${totals.coverage}% de cobertura`
                            : "Selecione para ver os indicadores deste ciclo"}
                        </p>
                      </div>
                      <Badge
                        className={`border-none text-[9px] font-black ${
                          c.status === "in_progress"
                            ? "bg-emerald-100 text-emerald-700"
                            : c.status === "finished"
                              ? "bg-slate-200 text-slate-700"
                              : "bg-amber-100 text-amber-700"
                        }`}
                      >
                        {c.status === "in_progress" ? "EM ANDAMENTO" : c.status === "finished" ? "CONCLUÍDO" : "AGUARDANDO"}
                      </Badge>
                    </div>
                    {isSelected && (
                      <>
                        <Progress value={totals.coverage} className="h-1.5" indicatorClassName="bg-blue-500" />
                        <p className="text-[10px] text-right text-slate-500 font-bold mt-1">{totals.coverage}% de cobertura</p>
                      </>
                    )}
                  </button>
                );
              })}
              {!loading && cycles.length === 0 && (
                <div className="py-12 text-center text-slate-400 text-sm bg-white rounded-2xl border border-slate-100">
                  Nenhum ciclo cadastrado.
                </div>
              )}
            </div>
          </TabsContent>

          {/* Ações */}
          <TabsContent value="acoes" className="mt-3 space-y-3">
            <div className="bg-white rounded-2xl p-4 border border-slate-100">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-700 mb-3">
                Exportações & Relatórios
              </h3>
              <div className="grid grid-cols-1 gap-2">
                <Button onClick={handleExportCSV} variant="outline" className="justify-start">
                  <FileDown className="h-4 w-4 mr-2" /> Exportar consolidado (CSV)
                </Button>
                <Button onClick={() => navigate({ to: "/reports" })} variant="outline" className="justify-start">
                  <TrendingUp className="h-4 w-4 mr-2" /> Relatórios gerenciais
                </Button>
                <Button onClick={() => navigate({ to: "/map" })} variant="outline" className="justify-start">
                  <MapPin className="h-4 w-4 mr-2" /> Mapa estratégico
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function KPI({ label, value, icon: Icon, color }: { label: string; value: any; icon: any; color: string }) {
  return (
    <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm">
      <Icon className="h-4 w-4" style={{ color }} />
      <p className="text-2xl font-black text-slate-900 mt-1.5 leading-none">{value}</p>
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">{label}</p>
    </div>
  );
}
