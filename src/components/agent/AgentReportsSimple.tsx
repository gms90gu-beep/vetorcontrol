import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { safeFetch, isOnline } from "@/lib/offline/safe-fetch";
import { listLocal, getLocal } from "@/lib/offline/repos";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  FileText,
  Download,
  FileSpreadsheet,
  Calendar,
  TrendingUp,
  Eye,
  RefreshCw,
  AlertTriangle,
  RotateCw,
} from "lucide-react";
import { logDirectSource } from "@/lib/operational-metrics";
logDirectSource({ module: "agent/AgentReportsSimple", file: "src/components/agent/AgentReportsSimple.tsx", source: "daily_work_records", note: "listagem simples do agente — usar getDateMetrics após refator" });
import { getEpiWeek, epiWeekToDateRange } from "@/lib/cycle-week";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getOperationalDate } from "@/lib/operational-date";
import { getAgentRebuildRange } from "@/lib/reports-reconcile-policy";
import { rebuildDailyRecords } from "@/lib/reports-reconcile.functions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { generatePcfadDailyPDF } from "@/components/reports/PcfadDailyPdfGenerator";

// Gerador retrato antigo (seções 1–8) permanece em WeeklyReportGenerator.tsx, sem uso aqui.
import { generatePcfadWeeklyPDF } from "@/components/reports/PcfadWeeklyPdfGenerator";
import { computePropertyTypeComposition } from "@/lib/property-composition";
import { PcfadWeeklyLandscape } from "@/components/agent/PcfadWeeklyLandscape";
import { PcfadDailyLandscape } from "@/components/agent/PcfadDailyLandscape";
import { BulletinSignatureDialog } from "@/components/reports/BulletinSignatureDialog";
import type { BulletinForSignature } from "@/lib/bulletin-archive";



type Daily = {
  id: string;
  work_date: string;
  epi_week: number | null;
  epi_year: number | null;
  cycle_id: string | null;
  status: string;
  properties_worked: number | null;
  properties_closed: number | null;
  deposits_inspected: number | null;
  deposits_treated: number | null;
  positive_foci: number | null;
  tubitos_collected: number | null;
  larvicide_amount: number | null;
  pending_visits: number | null;
  blocks_worked?: number | null;
};

export function AgentReportsSimple() {
  const rebuildFn = useServerFn(rebuildDailyRecords);
  const [loading, setLoading] = useState(true);
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildConfirmOpen, setRebuildConfirmOpen] = useState(false);
  const [authId, setAuthId] = useState<string | null>(null);
  const [bulletinToSign, setBulletinToSign] = useState<BulletinForSignature | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [agentMeta, setAgentMeta] = useState({
    name: "Agente",
    registration: "—",
    municipality: "—",
  });
  const [dailies, setDailies] = useState<Daily[]>([]);

  // "Hoje" e semana epidemiológica derivados da data operacional
  // (America/Sao_Paulo), não do relógio/fuso local do dispositivo.
  const today = getOperationalDate();
  const epi = useMemo(() => {
    const [y, m, d] = today.split("-").map(Number);
    return getEpiWeek(new Date(y, m - 1, d));
  }, [today]);

  const fetchDailies = useCallback(async (aId: string) => {
    const data = await safeFetch<any[]>(
      async () => {
        const { data: rows, error } = await supabase
          .from("daily_work_records")
          .select(
            "id, work_date, epi_week, epi_year, cycle_id, status, properties_worked, properties_closed, deposits_inspected, deposits_treated, positive_foci, tubitos_collected, larvicide_amount, pending_visits, blocks_worked, agent_id"
          )
          .eq("agent_id", aId)
          .order("work_date", { ascending: false })
          .limit(60);
        if (error) throw error;
        return (rows as any[]) || [];
      },
      async () =>
        ((await listLocal<any>("daily_work_records", (r: any) => r.agent_id === aId)) || [])
          .sort((a: any, b: any) => String(b.work_date).localeCompare(String(a.work_date)))
          .slice(0, 60),
      { label: "daily_work_records" },
    );
    setDailies((data || []) as Daily[]);
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.user) {
        return;
      }
      setAuthId(session.user.id);
      const profile = await safeFetch<any>(
        async () => {
          const { data, error } = await supabase
            .from("profiles")
            .select("full_name, registration_number, city")
            .eq("id", session.user.id)
            .maybeSingle();
          if (error) throw error;
          return data;
        },
        async () => await getLocal<any>("profiles", session.user.id),
        { label: "profiles" },
      );
      // DWR usa profile_id como agent_id; agents só fornece metadados de cadastro
      const agent = await safeFetch<any>(
        async () => {
          const { data, error } = await supabase
            .from("agents")
            .select("name, registration_id, municipality, profile_id")
            .eq("profile_id", session.user.id)
            .maybeSingle();
          if (error) throw error;
          return data;
        },
        async () => ((await listLocal<any>("agents", (a: any) => a.profile_id === session.user.id)) || [])[0] ?? null,
        { label: "agents" },
      );
      setAgentId(session.user.id);
      setAgentMeta({
        name: profile?.full_name || agent?.name || "Agente",
        registration:
          agent?.registration_id || profile?.registration_number || "—",
        municipality: agent?.municipality || profile?.city || "—",
      });
      await fetchDailies(session.user.id);
      } catch (e) {
        // Nunca deixar a tela presa em "Carregando…" por falha de rede.
        console.warn("[RELATÓRIOS AGENTE] falha ao carregar (offline?)", e);
      } finally {
        setLoading(false);
      }
    })();
  }, [fetchDailies]);

  // Usa a diária de hoje quando existir; caso contrário, a mais recente encerrada.
  // Evita "Sem boletim hoje" quando o agente encerrou jornadas em dias anteriores.
  const todayRecord = useMemo(
    () =>
      dailies.find((d) => d.work_date === today) ||
      dailies.find((d) => d.status === "completed") ||
      dailies[0] ||
      null,
    [dailies, today]
  );
  const isTodayRecord = todayRecord?.work_date === today;

  // Diária escolhida pelo agente (default: a diária de hoje / mais recente)
  const [selectedDailyId, setSelectedDailyId] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedDailyId && todayRecord) setSelectedDailyId(todayRecord.id);
  }, [todayRecord, selectedDailyId]);
  const selectedDaily = useMemo(
    () => dailies.find((d) => d.id === selectedDailyId) || todayRecord,
    [dailies, selectedDailyId, todayRecord]
  );

  // Semanas epidemiológicas (SINAN) derivadas de work_date — nunca das colunas
  // epi_week/epi_year (ISO no banco, divergentes do padrão SINAN).
  const weekOptions = useMemo(() => {
    const map = new Map<
      string,
      { key: string; week: number; year: number; count: number }
    >();
    for (const d of dailies) {
      const [y, m, dd] = d.work_date.split("-").map(Number);
      const w = getEpiWeek(new Date(y, m - 1, dd));
      const key = `${w.year}-${w.week}`;
      const prev = map.get(key);
      if (prev) prev.count += 1;
      else map.set(key, { key, week: w.week, year: w.year, count: 1 });
    }
    return Array.from(map.values()).sort(
      (a, b) => b.year - a.year || b.week - a.week
    );
  }, [dailies]);

  const [selectedWeekKey, setSelectedWeekKey] = useState<string | null>(null);
  useEffect(() => {
    if (selectedWeekKey) return;
    const current = `${epi.year}-${epi.week}`;
    if (weekOptions.some((w) => w.key === current)) setSelectedWeekKey(current);
    else if (weekOptions[0]) setSelectedWeekKey(weekOptions[0].key);
  }, [weekOptions, selectedWeekKey, epi]);

  const selectedWeek = useMemo(
    () =>
      weekOptions.find((w) => w.key === selectedWeekKey) || {
        key: `${epi.year}-${epi.week}`,
        week: epi.week,
        year: epi.year,
        count: 0,
      },
    [weekOptions, selectedWeekKey, epi]
  );

  const weekRecords = useMemo(
    () =>
      dailies.filter(
        (d) => d.epi_week === epi.week && d.epi_year === epi.year
      ),
    [dailies, epi]
  );

  // Diárias da semana SELECIONADA (usadas no CSV) — SINAN sobre work_date
  const selectedWeekRecords = useMemo(() => {
    const { start, end } = epiWeekToDateRange(selectedWeek.week, selectedWeek.year);
    return dailies.filter((d) => d.work_date >= start && d.work_date <= end);
  }, [dailies, selectedWeek]);


  const sum = (arr: Daily[], k: keyof Daily) =>
    arr.reduce((a, r) => a + (Number(r[k] as any) || 0), 0);

  const todayStats = {
    worked: Number(todayRecord?.properties_worked || 0),
    closed: Number(todayRecord?.properties_closed || 0),
    deposits: Number(todayRecord?.deposits_inspected || 0),
    foci: Number(todayRecord?.positive_foci || 0),
    pending: Number(todayRecord?.pending_visits || 0),
    tubitos: Number(todayRecord?.tubitos_collected || 0),
    larvicide: Number(todayRecord?.larvicide_amount || 0),
  };


  const weekStats = {
    worked: sum(weekRecords, "properties_worked"),
    blocks: sum(weekRecords, "blocks_worked"),
    deposits: sum(weekRecords, "deposits_inspected"),
    foci: sum(weekRecords, "positive_foci"),
    pending: sum(weekRecords, "pending_visits"),
  };

  // Alerta de composição: mesma checagem que o Boletim Semanal já faz ao gerar o
  // PDF (totalTypes vs. imóveis trabalhados), mas exibida ANTES de gerar/enviar o
  // boletim — hoje esse alerta só aparecia em console.warn e numa linha discreta
  // dentro do PDF já pronto, então divergências (ex.: imóvel sem tipo cadastrado)
  // só eram percebidas depois de já ter enviado o boletim oficial.
  const [compositionDiff, setCompositionDiff] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!authId || weekRecords.length === 0) {
      setCompositionDiff(null);
      return;
    }
    computePropertyTypeComposition({
      agentAuthId: authId,
      workDates: weekRecords.map((d) => d.work_date),
      cycleId: weekRecords[0]?.cycle_id ?? null,
    })
      .then((res) => {
        if (!cancelled) setCompositionDiff(res.totalTypes - weekStats.worked);
      })
      .catch((e) => console.warn("[AGENT_REPORTS_COMPOSITION_CHECK_ERROR]", e));
    return () => { cancelled = true; };
  }, [authId, weekRecords, weekStats.worked]);

  // Boletim Diário = PCFAD DIÁRIO em PAISAGEM (mesma fonte da visão em tela).
  const buildDailyPdf = async (id: string) =>
    generatePcfadDailyPDF(id, {
      agentName: agentMeta.name,
      registration: agentMeta.registration,
      municipality: agentMeta.municipality,
    });

  const handleDailyPdf = async (idOverride?: string) => {
    const targetId = idOverride ?? selectedDaily?.id;
    if (!targetId) {
      toast.info("Nenhum relatório diário encontrado.");
      return;
    }
    const target = dailies.find((daily) => daily.id === targetId);
    if (target?.status !== "completed") {
      toast.error("Encerre a jornada antes de assinar o boletim diário.");
      return;
    }
    toast.info("Gerando PDF diário (PCFAD)…");
    const res = await buildDailyPdf(targetId);
    if (res) {
      if (!res.cycleId) {
        toast.error("Esta diária não está vinculada a um ciclo. Corrija o ciclo antes de assinar.");
        return;
      }
      setBulletinToSign({
        pdf: res.pdf,
        fileName: res.fileName,
        reportType: "daily",
        periodStart: res.workDate,
        periodEnd: res.workDate,
        cycleId: res.cycleId,
        sourceDailyRecordId: targetId,
        agentName: agentMeta.name,
        registration: agentMeta.registration,
        municipality: agentMeta.municipality,
      });
    }
  };

  const handleRebuildMyReports = async () => {
    if (!authId || rebuilding || !isOnline()) return;
    setRebuildConfirmOpen(false);
    setRebuilding(true);
    const { from, to } = getAgentRebuildRange(getOperationalDate());
    try {
      const result = await rebuildFn({ data: { from, to, agentId: authId } });
      await fetchDailies(authId);
      setSelectedDailyId(null);
      if (result.scanned === 0) {
        toast.info("Não há visitas sincronizadas nos últimos 90 dias para reconstruir.");
      } else {
        toast.success(`Reconstrução concluída: ${result.updated} diária(s) criada(s) ou corrigida(s), de ${result.scanned} encontrada(s).`);
      }
    } catch (e: any) {
      console.error("[AGENT_REPORT_REBUILD_ERROR]", e);
      toast.error(`Não foi possível reconstruir seus boletins: ${e?.message || "erro desconhecido"}`);
    } finally {
      setRebuilding(false);
    }
  };



  // Boletim Semanal = PCFAD em PAISAGEM (mesmo formato da visão em tela).
  const handleWeeklyPdf = async () => {
    if (!authId) return;
    if (!selectedWeekRecords.some((record) => record.status === "completed")) {
      toast.info("Não há diária encerrada nesta semana para assinar.");
      return;
    }
    if (selectedWeekRecords.some((record) => record.status !== "completed")) {
      toast.warning("Encerre a jornada em andamento antes de assinar o boletim semanal.");
      return;
    }
    const cycleIds = new Set(selectedWeekRecords.map((record) => record.cycle_id).filter(Boolean));
    if (cycleIds.size !== 1 || selectedWeekRecords.some((record) => !record.cycle_id)) {
      toast.error("As diárias desta semana não pertencem a um único ciclo válido.");
      return;
    }
    toast.info("Gerando Boletim Semanal (PCFAD)…");
    const res = await generatePcfadWeeklyPDF({
      agentAuthId: authId,
      week: selectedWeek.week,
      year: selectedWeek.year,
    });
    if (res) {
      const range = epiWeekToDateRange(res.week, res.year);
      setBulletinToSign({
        pdf: res.pdf,
        fileName: res.fileName,
        reportType: "weekly",
        periodStart: range.start,
        periodEnd: range.end,
        epiWeek: res.week,
        epiYear: res.year,
        cycleId: [...cycleIds][0],
        agentName: agentMeta.name,
        registration: agentMeta.registration,
        municipality: agentMeta.municipality,
      });
    }
  };

  const handleCsv = () => {
    if (selectedWeekRecords.length === 0) {
      toast.info("Sem dados na semana selecionada.");
      return;
    }
    const headers = [
      "Data",
      "SE",
      "Imóveis Trabalhados",
      "Fechados",
      "Depósitos Inspecionados",
      "Focos positivos",
      "Pendências",
      "Tubitos",
      "Larvicida(g)",
    ];
    const lines = selectedWeekRecords.map((d) =>
      [
        d.work_date,
        `${selectedWeek.week}/${selectedWeek.year}`,
        d.properties_worked ?? 0,
        d.properties_closed ?? 0,
        d.deposits_inspected ?? 0,
        d.positive_foci ?? 0,
        d.pending_visits ?? 0,
        d.tubitos_collected ?? 0,
        d.larvicide_amount ?? 0,
      ].join(",")
    );
    const csv = [headers.join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `meus-relatorios-SE${selectedWeek.week}-${selectedWeek.year}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };


  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-400">
        Carregando seus relatórios…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Resumo do Dia */}
      <Card className="p-5 rounded-3xl border-slate-100 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="h-10 w-10 rounded-2xl bg-emerald-100 grid place-items-center">
              <Calendar className="h-5 w-5 text-emerald-700" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                {isTodayRecord ? "Resumo do Dia" : "Última Diária Encerrada"}
              </h3>
              <p className="text-[11px] font-bold text-slate-400 uppercase">
                {todayRecord
                  ? format(new Date(`${todayRecord.work_date}T12:00:00`), "EEEE, dd 'de' MMMM", { locale: ptBR })
                  : format(new Date(), "EEEE, dd 'de' MMMM", { locale: ptBR })}
              </p>
            </div>
          </div>
          <Badge className="bg-emerald-600 text-white text-[10px] font-black">
            {isTodayRecord ? "HOJE" : "MAIS RECENTE"}
          </Badge>

        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Imóveis Trabalhados" value={todayStats.worked} />
          <Stat label="Imóveis Fechados" value={todayStats.closed} />
          <Stat label="Depósitos Inspec." value={todayStats.deposits} />
          <Stat label="Focos positivos" value={todayStats.foci} accent="rose" />
          <Stat label="Pendências" value={todayStats.pending} accent="amber" />
          <Stat label="Tubitos Coletados" value={todayStats.tubitos} />
          <Stat
            label="Larvicida (g)"
            value={todayStats.larvicide}
          />
        </div>

        <div className="mt-4">
          <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">
            Escolher diária
          </p>
          <Select
            value={selectedDaily?.id ?? undefined}
            onValueChange={setSelectedDailyId}
            disabled={dailies.length === 0}
          >
            <SelectTrigger className="rounded-xl h-11 border-slate-200 text-xs font-bold">
              <SelectValue placeholder="Nenhuma diária disponível" />
            </SelectTrigger>
            <SelectContent>
              {dailies.map((d) => (
                <SelectItem key={d.id} value={d.id} className="text-xs font-bold">
                  {format(new Date(`${d.work_date}T12:00:00`), "dd/MM/yyyy")} —{" "}
                  {d.properties_worked ?? 0} imóveis
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            asChild
            disabled={!selectedDaily}
            className="bg-slate-900 hover:bg-slate-800 text-white rounded-xl h-11 px-5 font-bold text-xs uppercase tracking-wide"
          >
            {selectedDaily ? (
              <Link
                to="/daily-bulletin/$id"
                params={{ id: selectedDaily.id }}
              >
                <Eye className="h-4 w-4 mr-2" /> Ver Boletim Diário
              </Link>
            ) : (
              <span>
                <Eye className="h-4 w-4 mr-2" /> Sem boletim hoje
              </span>
            )}
          </Button>
        </div>

        {/* Visão PCFAD diária (formulário oficial em papel) — apenas em paisagem */}
        {selectedDaily && (
          <div className="mt-4">
            <PcfadDailyLandscape
              recordId={selectedDaily.id}
              agentName={agentMeta.name}
              registration={agentMeta.registration}
              municipality={agentMeta.municipality}
            />
          </div>
        )}



      </Card>

      {/* Resumo da Semana */}
      <Card className="p-5 rounded-3xl border-slate-100 shadow-sm">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="h-10 w-10 rounded-2xl bg-blue-100 grid place-items-center">
              <TrendingUp className="h-5 w-5 text-blue-700" />
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                Resumo da Semana
              </h3>
              <p className="text-[11px] font-bold text-slate-400 uppercase">
                SE {String(epi.week).padStart(2, "0")}/{epi.year} ·{" "}
                {weekRecords.length} diária(s)
              </p>
            </div>
          </div>
          <Badge className="bg-blue-600 text-white text-[10px] font-black">
            ESTA SEMANA
          </Badge>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <Stat label="Imóveis Trabalhados" value={weekStats.worked} />
          <Stat label="Quarteirões" value={weekStats.blocks} />
          <Stat label="Depósitos Inspec." value={weekStats.deposits} />
          <Stat label="Focos positivos" value={weekStats.foci} accent="rose" />
          <Stat label="Pendências" value={weekStats.pending} accent="amber" />
        </div>

        {!!compositionDiff && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-800">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <p className="text-xs font-semibold">
              Divergência de composição: {Math.abs(compositionDiff)} imóvel(is){" "}
              {compositionDiff > 0 ? "a mais" : "sem tipo cadastrado"} em relação aos
              imóveis trabalhados. Confira antes de enviar o boletim oficial.
            </p>
          </div>
        )}

        <div className="mt-4">
          <p className="text-[9px] font-black uppercase tracking-widest text-slate-400 mb-1">
            Escolher semana epidemiológica
          </p>
          <Select
            value={selectedWeekKey ?? undefined}
            onValueChange={setSelectedWeekKey}
            disabled={weekOptions.length === 0}
          >
            <SelectTrigger className="rounded-xl h-11 border-slate-200 text-xs font-bold">
              <SelectValue placeholder="Nenhuma semana disponível" />
            </SelectTrigger>
            <SelectContent>
              {weekOptions.map((w) => {
                const r = epiWeekToDateRange(w.week, w.year);
                const f = (iso: string) =>
                  format(new Date(`${iso}T12:00:00`), "dd/MM");
                return (
                  <SelectItem key={w.key} value={w.key} className="text-xs font-bold">
                    SE {String(w.week).padStart(2, "0")}/{w.year} ({f(r.start)}–
                    {f(r.end)}) — {w.count} diária(s)
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">

          <Button
            onClick={handleWeeklyPdf}
            className="bg-slate-900 hover:bg-slate-800 text-white rounded-xl h-11 px-5 font-bold text-xs uppercase tracking-wide"
          >
            <FileText className="h-4 w-4 mr-2" /> Assinar e arquivar semanal
          </Button>
        </div>

        {/* Visão PCFAD (formulário oficial em papel) — apenas em paisagem */}
        {authId && (
          <div className="mt-4">
            <PcfadWeeklyLandscape
              agentAuthId={authId}
              week={selectedWeek.week}
              year={selectedWeek.year}
              agentName={agentMeta.name}
              registration={agentMeta.registration}
              municipality={agentMeta.municipality}
            />
          </div>
        )}
      </Card>


      {/* Exportação */}
      <Card className="p-5 rounded-3xl border-slate-100 shadow-sm">
        <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight mb-3">
          Exportar
        </h3>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => handleDailyPdf()}
            variant="outline"
            className="rounded-xl h-11 px-4 font-bold text-xs uppercase tracking-wide border-slate-200"
          >
            <Download className="h-4 w-4 mr-2" /> Assinar PDF diário
          </Button>
          <Button
            onClick={handleWeeklyPdf}
            variant="outline"
            className="rounded-xl h-11 px-4 font-bold text-xs uppercase tracking-wide border-slate-200"
          >
            <Download className="h-4 w-4 mr-2" /> Assinar PDF semanal
          </Button>
          <Button
            onClick={handleCsv}
            variant="outline"
            className="rounded-xl h-11 px-4 font-bold text-xs uppercase tracking-wide border-slate-200"
          >
            <FileSpreadsheet className="h-4 w-4 mr-2" /> Exportar CSV
          </Button>
          <Button
            onClick={() => agentId && fetchDailies(agentId)}
            variant="ghost"
            className="rounded-xl h-11 px-4 font-bold text-xs uppercase tracking-wide text-slate-500 ml-auto"
          >
            <RefreshCw className="h-4 w-4 mr-2" /> Atualizar
          </Button>
        </div>
      </Card>

      <Card className="p-5 rounded-3xl border-amber-200 bg-amber-50/60 shadow-sm">
        <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight mb-2">
          Recuperar meus boletins
        </h3>
        <p className="text-xs text-slate-600 mb-4">
          Recalcula somente os seus boletins dos últimos 90 dias usando as visitas já sincronizadas. Cria diárias ausentes e corrige totais divergentes.
        </p>
        <Button
          onClick={() => setRebuildConfirmOpen(true)}
          disabled={!authId || rebuilding || !isOnline()}
          variant="outline"
          className="rounded-xl h-11 px-4 font-bold text-xs uppercase tracking-wide border-amber-300 text-amber-900 hover:bg-amber-100"
        >
          <RotateCw className={`h-4 w-4 mr-2 ${rebuilding ? "animate-spin" : ""}`} />
          {rebuilding ? "Reconstruindo…" : "Reconstruir meus boletins"}
        </Button>
      </Card>

      <BulletinSignatureDialog
        bulletin={bulletinToSign}
        onClose={() => setBulletinToSign(null)}
      />

      <AlertDialog open={rebuildConfirmOpen} onOpenChange={setRebuildConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reconstruir seus boletins?</AlertDialogTitle>
            <AlertDialogDescription>
              O sistema vai recalcular suas diárias dos últimos 90 dias a partir das visitas sincronizadas. A ação não altera visitas nem dados de outros agentes.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleRebuildMyReports}>
              Reconstruir meus boletins
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent?: "rose" | "amber";
}) {
  const color =
    accent === "rose"
      ? "text-rose-600"
      : accent === "amber"
        ? "text-amber-600"
        : "text-slate-900";
  return (
    <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3">
      <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">
        {label}
      </p>
      <p className={`text-2xl font-black tabular-nums mt-1 ${color}`}>
        {value}
      </p>
    </div>
  );
}
