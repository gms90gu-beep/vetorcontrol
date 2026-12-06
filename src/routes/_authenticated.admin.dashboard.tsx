import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { readAllQueryPages } from "@/lib/query-pages";
import { readManagementProfiles } from "@/lib/management-profiles";
import { useAuth } from "@/hooks/useAuth";
import { getExecutiveDashboard } from "@/lib/wave-c.functions";
import { getOperationalDate } from "@/lib/operational-date";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { OfflineNotAvailable } from "@/components/OfflineNotAvailable";
import {
  generateInstitutionalPDF,
  downloadCSV,
  downloadXLSX,
} from "@/lib/institutional-export";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Activity, AlertTriangle, Building2, Bug, ChevronDown, Download, FileSpreadsheet, FileText,
  Loader2, Map as MapIcon, SlidersHorizontal, Users,
} from "lucide-react";
import { requireManagerGuard } from "@/lib/role-guards";

export const Route = createFileRoute("/_authenticated/admin/dashboard")({
  head: () => ({ meta: [{"title": "Painel Executivo | VetorControl"}, {"name": "description", "content": "Indicadores oficiais de produção por período e equipe."}, {"property": "og:title", "content": "Painel Executivo | VetorControl"}, {"property": "og:description", "content": "Indicadores oficiais de produção por período e equipe."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  beforeLoad: requireManagerGuard,
  component: ExecutiveDashboardPage,
});

function isoOffset(days: number) {
  const today = getOperationalDate();
  const [y, m, d] = today.split("-").map(Number);
  const local = new Date(y, m - 1, d);
  local.setDate(local.getDate() + days);
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, "0")}-${String(local.getDate()).padStart(2, "0")}`;
}

function ExecutiveDashboardPage() {
  const { online } = useSyncStatus();

  const { user, role } = useAuth();
  const [filterError, setFilterError] = useState<string | null>(null);

  const [from, setFrom] = useState(isoOffset(-30));
  const [to, setTo] = useState(isoOffset(0));
  const [cycleId, setCycleId] = useState<string>("all");
  const [supervisorId, setSupervisorId] = useState<string>("all");
  const [municipality, setMunicipality] = useState<string>("all");

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [cycles, setCycles] = useState<any[]>([]);
  const [supervisors, setSupervisors] = useState<any[]>([]);
  const [cities, setCities] = useState<string[]>([]);

  useEffect(() => {
    if (!online || !user?.id || !role) return;
    let cancelled = false;
    (async () => {
      try {
        const [c, profiles] = await Promise.all([
          readAllQueryPages<any>(supabase.from("cycles").select("id,name,number,year").order("id")),
          readManagementProfiles(supabase, user.id, role),
        ]);
        const supIds = new Set(profiles.map((p) => p.supervisor_id).filter(Boolean));
        const s = supIds.size ? await readAllQueryPages<any>(supabase.from("profiles").select("id,full_name,role").in("id", [...supIds]).eq("role", "supervisor").order("id")) : [];
        if (cancelled) return;
        setCycles(c); setSupervisors(s);
        setCities([...new Set(profiles.filter((p) => ["agente", "agent"].includes(p.role)).map((p) => p.city).filter(Boolean))]);
        setFilterError(null);
      } catch (e: any) { if (!cancelled) setFilterError(e.message || "Erro ao carregar filtros"); }
    })();
    return () => { cancelled = true; };
  }, [online, user?.id, role]);

  const fetchDash = useServerFn(getExecutiveDashboard);
  const { data, isLoading, isFetching, refetch, error } = useQuery({
    enabled: online && !!user?.id && !!role && !!from && !!to && from <= to,
    queryKey: ["exec-dashboard", user?.id, role, from, to, cycleId, supervisorId, municipality],
    queryFn: () =>
      fetchDash({
        data: {
          from, to,
          cycleId: cycleId === "all" ? null : cycleId,
          supervisorId: supervisorId === "all" ? null : supervisorId,
          municipality: municipality === "all" ? null : municipality,
        },
      }),
  });

  if (!online) return <OfflineNotAvailable feature="Dashboard Administrativo" />;
  const k = data?.kpis;

  const fmtDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${y}`; };
  const filterSummary = [
    from === isoOffset(-30) && to === isoOffset(0) ? "Últimos 30 dias" : `${fmtDate(from)} a ${fmtDate(to)}`,
    cycleId === "all" ? "Todos os ciclos" : cycles.find((c) => c.id === cycleId)?.name || "Ciclo selecionado",
    supervisorId === "all" ? "Todos os supervisores" : supervisors.find((sv) => sv.id === supervisorId)?.full_name || "Supervisor selecionado",
    municipality === "all" ? "Todos os municípios" : municipality,
  ].join(" · ");

  const exportPDF = () => {
    if (!data) return;
    generateInstitutionalPDF(
      `painel_executivo_${from}_${to}.pdf`,
      {
        title: "Painel Executivo — Admin Master",
        subtitle: `Período ${from} a ${to} · Ciclo: ${cycleId === "all" ? "Todos" : cycles.find((c) => c.id === cycleId)?.name || cycleId} · Equipe: ${supervisorId === "all" ? "Todas autorizadas" : supervisors.find((s) => s.id === supervisorId)?.full_name || supervisorId}`,
        municipality: municipality === "all" ? "Todos os municípios" : municipality,
        issuedBy: "Admin Master",
        reference: `${data.scope.toUpperCase()} · DWR consolidado`,
      },
      [
        {
          title: "Indicadores Globais",
          head: ["Métrica", "Valor"],
          body: [
            ["Diárias encerradas", k!.daily_records],
            ["Agentes ativos", k!.agents_active],
            ["Imóveis trabalhados", k!.properties_worked],
            ["Imóveis fechados", k!.properties_closed],
            ["Quarteirões", k!.blocks_worked],
            ["Pontos estratégicos", k!.strategic_points],
            ["Depósitos (Σ tipos)", k!.deposits_total],
            ["Depósitos tratados", k!.deposits_treated],
            ["Depósitos eliminados", k!.deposits_eliminated],
            ["Focos positivos", k!.positive_foci],
            ["Tubitos utilizados", k!.tubitos_used],
            ["Larvas coletadas", k!.larvae_collected],
            ["Cargas coletadas", k!.cargas_collected],
            ["Pendências abertas atuais (agentes/ciclo selecionados)", k!.pendencies_open],
          ],
        },
        {
          title: "Produção por Supervisor",
          head: ["Supervisor", "Agentes", "Imóveis", "Focos+", "Depósitos"],
          body: data.by_supervisor.map((r) => [r.supervisor_name, r.agents, r.properties_worked, r.positive_foci, r.deposits_total]),
        },
        {
          title: "Produção por Município",
          head: ["Município", "Diárias", "Imóveis", "Focos+"],
          body: data.by_municipality.map((r) => [r.city, r.records, r.properties_worked, r.positive_foci]),
        },
        {
          title: "Top 10 Agentes",
          head: ["Agente", "Imóveis", "Focos+"],
          body: data.top_agents.map((r) => [r.full_name, r.properties_worked, r.positive_foci]),
        },
      ],
    );
  };

  const exportCSV = () => {
    if (!data) return;
    downloadCSV(
      `painel_executivo_${from}_${to}.csv`,
      ["Métrica", "Valor"],
      Object.entries(k!).map(([key, val]) => [key, val as number]),
    );
  };

  const exportXLSX = () => {
    if (!data) return;
    downloadXLSX(
      `produtividade_supervisores_${from}_${to}.xls`,
      "Supervisores",
      ["Supervisor", "Agentes", "Imóveis trab.", "Focos+", "Depósitos"],
      data.by_supervisor.map((r) => [r.supervisor_name, r.agents, r.properties_worked, r.positive_foci, r.deposits_total]),
    );
  };

  return (
    <div className="container mx-auto max-w-7xl p-3 sm:p-6 space-y-4">
      <div>
        <h1 className="text-xl font-black tracking-tight">Painel Executivo</h1>
        <p className="text-xs text-muted-foreground">Indicadores de produção por período e equipe</p>
      </div>

      <Collapsible open={filtersOpen} onOpenChange={setFiltersOpen}>
        <Card>
          <div className="flex items-center gap-2 p-3">
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-muted-foreground" />
            <p className="flex-1 truncate text-xs text-muted-foreground">{filterSummary}</p>
            <CollapsibleTrigger asChild>
              <Button size="sm" variant="outline">
                {filtersOpen ? "Fechar filtros" : "Editar filtros"}
                <ChevronDown className={cn("ml-1 h-4 w-4 transition-transform", filtersOpen && "rotate-180")} />
              </Button>
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent>
            <CardContent className="space-y-3 pt-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 items-end">
            <label className="text-xs">
              <div className="text-muted-foreground mb-1">De</div>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="text-xs">
              <div className="text-muted-foreground mb-1">Até</div>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <div className="text-xs">
              <div className="text-muted-foreground mb-1">Ciclo</div>
              <Select value={cycleId} onValueChange={setCycleId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  {cycles.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name || `Ciclo ${c.number}/${c.year}`}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="text-xs">
              <div className="text-muted-foreground mb-1">Supervisor</div>
              <Select value={supervisorId} onValueChange={setSupervisorId}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  {supervisors.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="text-xs">
              <div className="text-muted-foreground mb-1">Município</div>
              <Select value={municipality} onValueChange={setMunicipality}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  {cities.map((c) => (
                    <SelectItem key={c} value={c}>{c}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button size="sm" onClick={() => refetch()} disabled={isFetching}>
              {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Atualizar"}
            </Button>
          </div>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      {(error || filterError || from > to) && <p role="alert" className="text-sm text-red-700">{from > to ? "A data inicial deve ser anterior à final." : (error as Error)?.message || filterError} Use Atualizar para tentar novamente.</p>}
      {error || from > to ? null : isLoading || !k ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : (
        <>
          {data?.warnings.length ? (
            <Card className="border-amber-500/30 bg-amber-500/5">
              <CardContent className="pt-5 text-sm text-amber-800 flex gap-2">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
                <div>{data.warnings.join(" ")}</div>
              </CardContent>
            </Card>
          ) : null}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            <Kpi icon={<Activity className="h-4 w-4" />} label="Diárias" value={k.daily_records} />
            <Kpi icon={<Users className="h-4 w-4" />} label="Agentes" value={k.agents_active} />
            <Kpi icon={<Building2 className="h-4 w-4" />} label="Imóveis" value={k.properties_worked} />
            <Kpi icon={<Building2 className="h-4 w-4" />} label="Fechados" value={k.properties_closed} />
            <Kpi icon={<Bug className="h-4 w-4 text-rose-500" />} label="Focos+" value={k.positive_foci} />
            <Kpi icon={<MapIcon className="h-4 w-4" />} label="Quarteirões" value={k.blocks_worked} />
            <Kpi icon={<Activity className="h-4 w-4" />} label="Pend. atuais" value={k.pendencies_open} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SimpleTable
              title="Produção por Supervisor"
              head={["Supervisor", "Agentes", "Imóveis", "Focos+", "Depósitos"]}
              rows={data!.by_supervisor.map((r) => [r.supervisor_name, r.agents, r.properties_worked, r.positive_foci, r.deposits_total])}
            />
            <SimpleTable
              title="Produção por Município"
              head={["Município", "Diárias", "Imóveis", "Focos+"]}
              rows={data!.by_municipality.map((r) => [r.city, r.records, r.properties_worked, r.positive_foci])}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <p className="flex-1 text-sm font-bold">Relatórios do período</p>
            <Button size="sm" variant="outline" onClick={exportPDF} disabled={!data || !!error || isFetching || from > to}>
              <FileText className="h-4 w-4 mr-1" /> PDF institucional
            </Button>
            <Button size="sm" variant="outline" onClick={exportXLSX} disabled={!data || !!error || isFetching || from > to}>
              <FileSpreadsheet className="h-4 w-4 mr-1" /> XLSX
            </Button>
            <Button size="sm" variant="outline" onClick={exportCSV} disabled={!data || !!error || isFetching || from > to}>
              <Download className="h-4 w-4 mr-1" /> CSV
            </Button>
          </div>

          <SimpleTable
            title="Top 10 agentes (período)"
            head={["#", "Agente", "Imóveis", "Focos+"]}
            rows={data!.top_agents.map((r, i) => [i + 1, r.full_name, r.properties_worked, r.positive_foci])}
          />
        </>
      )}
      <p className="text-[11px] text-muted-foreground">Produção: somente diárias encerradas no período selecionado. Pendências: estoque aberto atual dos agentes/ciclo selecionados, independentemente das datas De/Até. Fonte: diárias encerradas (DWR) e RG.</p>
    </div>
  );
}

function Kpi({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return (
    <Card>
      <CardContent className="p-3">
        <div className="flex items-center gap-1 text-muted-foreground text-xs">{icon}<span>{label}</span></div>
        <div className="text-2xl font-bold tabular-nums mt-1">{value}</div>
      </CardContent>
    </Card>
  );
}

function SimpleTable({ title, head, rows }: { title: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-sm">{title}</CardTitle></CardHeader>
      <CardContent className="p-0 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-muted/60">
            <tr>{head.map((h) => <th key={h} className="p-2 text-left">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={head.length} className="p-6 text-center text-muted-foreground">Sem dados</td></tr>
            ) : rows.map((r, i) => (
              <tr key={i} className="border-t">
                {r.map((c, j) => <td key={j} className="p-2 tabular-nums">{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
