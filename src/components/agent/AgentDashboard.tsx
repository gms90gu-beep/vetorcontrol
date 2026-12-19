import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCycleForUser } from "@/lib/active-cycle";
import { useAuth } from "@/hooks/useAuth";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  LogOut,
  PlayCircle,
  Target,
  TrendingUp,
  History,
  MapPin,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Bug,
  Droplets,
  Home,
} from "lucide-react";
import { InstallPromoCard } from "@/components/InstallPromoCard";
import { RunningAsAppBadge } from "@/components/InstallAppButton";
import { MyWeeklyConsolidation } from "@/components/agent/MyWeeklyConsolidation";
import { BulletinPreview } from "@/components/agent/BulletinPreview";
import { getOperationalDate, operationalDateBoundsUtcIso, toOperationalDate } from "@/lib/operational-date";
import { summarizeFocusVisits } from "@/lib/confirmed-focus";
import { listLocal } from "@/lib/offline/repos";
import { listBlockProgress } from "@/lib/offline/repos/blockProgress";

const DAILY_GOAL = 30;

type Period = "today" | "week" | "month";

type Visit = {
  id: string;
  status: string | null;
  has_focus: boolean | null;
  sample_collected?: boolean | null;
  focus_analysis_status?: string | null;
  cycle_id?: string | null;
  visit_date: string;
  treated_deposits: number | null;
  treatment_amount: number | null;
  visit_deposits?: any[];
};

type FocusStats = { todayConfirmed: number; todayPending: number; weekConfirmed: number; weekPending: number; cycleConfirmed: number; cyclePending: number };
const EMPTY_FOCUS: FocusStats = { todayConfirmed: 0, todayPending: 0, weekConfirmed: 0, weekPending: 0, cycleConfirmed: 0, cyclePending: 0 };

function focusStatsOf(today: Visit[], week: Visit[], cycle: Visit[]): FocusStats {
  const t = summarizeFocusVisits(today);
  const w = summarizeFocusVisits(week);
  const c = summarizeFocusVisits(cycle);
  return {
    todayConfirmed: t.confirmed, todayPending: t.pending,
    weekConfirmed: w.confirmed, weekPending: w.pending,
    cycleConfirmed: c.confirmed, cyclePending: c.pending,
  };
}

function treatedUnits(visits: Visit[]): number {
  return visits.reduce(
    (sum, v) => sum + (v.visit_deposits ?? []).reduce(
      (s: number, d: any) => s + (d?.is_treated ? Math.max(0, Number(d.quantity) || 0) : 0), 0),
    0,
  );
}

function initialsFrom(name?: string | null, email?: string | null) {
  const base = (name && name.trim()) || (email ? email.split("@")[0] : "") || "";
  const parts = base.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "AG";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}


export function AgentDashboard() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<{ full_name: string | null; registration_number: string | null; city: string | null } | null>(null);
  const [todayVisits, setTodayVisits] = useState<Visit[]>([]);
  const [weekVisits, setWeekVisits] = useState<Visit[]>([]);
  const [monthVisits, setMonthVisits] = useState<Visit[]>([]);
  const [cycleVisits, setCycleVisits] = useState<Visit[]>([]);
  const [historyStats, setHistoryStats] = useState<{ total: number; lastDate: string | null }>({ total: 0, lastDate: null });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cycleInfo, setCycleInfo] = useState<{ number: number; year: number } | null>(null);
  const [todayDeposits, setTodayDeposits] = useState({ tratados: 0, focos: 0 });
  const [focusStats, setFocusStats] = useState<FocusStats>(EMPTY_FOCUS);
  const [blockStats, setBlockStats] = useState({ atual: "—", concluidos: 0, concluidosSemana: 0, pendentes: 0 });
  const [hasActiveSession, setHasActiveSession] = useState(false);
  const [openSession, setOpenSession] = useState<{ status: string; block_number?: string | number | null } | null>(null);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    document.title = "Meu Desempenho — VetorControl";
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const t0 = (window as any).__BOOT_T0 ?? performance.now();
    console.log("[DASHBOARD_RENDER]", { sinceBoot: Math.round(performance.now() - t0) });
    (async () => {
      try {
      setLoadError(null);
      // FONTE PRIMÁRIA: Dexie. O dashboard mostra primeiro o que está
      // salvo no aparelho (offline-first) e depois reconcilia com o
      // Supabase abaixo; se a rede falhar, os números locais permanecem
      // na tela junto do aviso de erro — nunca zeros silenciosos.
      try {
        const todayLocal = getOperationalDate();
        const [localVisits, localDeposits, localPendencies, localSessions] = await Promise.all([
          listLocal<any>("visits", (v) => v.agent_id === user.id),
          listLocal<any>("visit_deposits"),
          listLocal<any>("property_pendencies", (p) => p.agent_id === user.id && !p.resolved_at),
          listLocal<any>("field_work_sessions", (s) => s.user_id === user.id && ["in_progress", "paused"].includes(s.status)),
        ]);
        if (!cancelled && localSessions.length > 0) {
          // Jornada aberta (inclusive pausada) visível mesmo sem visita local.
          setHasActiveSession(true);
          setOpenSession(localSessions[0]);
        }
        if (!cancelled && localVisits.length > 0) {
          const depsByVisit = new Map<string, any[]>();
          for (const d of localDeposits) {
            const arr = depsByVisit.get(d.visit_id) ?? [];
            arr.push(d);
            depsByVisit.set(d.visit_id, arr);
          }
          const withDeps: Visit[] = localVisits.map((v: any) => ({ ...v, visit_deposits: depsByVisit.get(v.id) ?? [] }));
          const noon = new Date(`${todayLocal}T12:00:00-03:00`);
          const weekStartLocal = new Date(noon);
          weekStartLocal.setDate(weekStartLocal.getDate() - noon.getDay());
          const weekStartStr = weekStartLocal.toISOString().slice(0, 10);
          const weekEndDate = new Date(weekStartLocal);
          weekEndDate.setDate(weekEndDate.getDate() + 6);
          const weekEndStr = weekEndDate.toISOString().slice(0, 10);
          const monthPrefix = todayLocal.slice(0, 7);
          const dayOf = (v: Visit) => toOperationalDate(v.visit_date) ?? "";
          const localToday = withDeps.filter((v) => dayOf(v) === todayLocal);
          const localWeek = withDeps.filter((v) => dayOf(v) >= weekStartStr && dayOf(v) <= weekEndStr);
          const localMonth = withDeps.filter((v) => dayOf(v).startsWith(monthPrefix));
          // Ciclo local: o da sessão aberta, senão o ciclo mais recente das visitas.
          const localCycleId = localSessions[0]?.cycle_id
            ?? [...withDeps].sort((a, b) => String(b.visit_date).localeCompare(String(a.visit_date))).find((v) => v.cycle_id)?.cycle_id
            ?? null;
          const localCycle = localCycleId ? withDeps.filter((v) => v.cycle_id === localCycleId) : [];
          setTodayVisits(localToday);
          setWeekVisits(localWeek);
          setMonthVisits(localMonth);
          setCycleVisits(localCycle);
          setFocusStats(focusStatsOf(localToday, localWeek, localCycle));
          setTodayDeposits({ tratados: treatedUnits(localToday), focos: summarizeFocusVisits(localToday).confirmed });
          setPendingCount(localPendencies.length);
          setHasActiveSession(localSessions.length > 0);
          if (localSessions[0]?.block_number) {
            setBlockStats((prev) => ({ ...prev, atual: String(localSessions[0].block_number) }));
          }
        }
      } catch (localErr) {
        console.warn("[Dashboard] leitura do Dexie falhou; seguindo para o servidor", localErr);
      }
      const { data: p, error: pErr } = await supabase
        .from("profiles")
        .select("full_name, registration_number, city")
        .eq("id", user.id)
        .maybeSingle();
      if (pErr) throw new Error(`perfil: ${pErr.message}`);
      if (cancelled) return;

      // FONTE PRINCIPAL: profiles.registration_number / profiles.city.
      // O cadastro de agentes (agents) é apenas reserva quando o perfil
      // ainda não tem matrícula/município preenchidos.
      let registration = p?.registration_number ?? null;
      let city = p?.city ?? null;
      if (!registration || !city) {
        const { data: ag } = await supabase
          .from("agents")
          .select("registration_id, municipality")
          .eq("profile_id", user.id)
          .maybeSingle();
        registration = registration || ag?.registration_id || null;
        city = city || ag?.municipality || null;
      }
      if (cancelled) return;
      setProfile({ full_name: p?.full_name ?? null, registration_number: registration, city });

      const todayIso = getOperationalDate();
      // Início do dia operacional em UTC com offset explícito (-03:00),
      // não a string naive "YYYY-MM-DDT00:00:00" — essa era interpretada
      // pelo Postgres no fuso da sessão do banco (não o de São Paulo),
      // deslocando o corte de "hoje" em ~3 horas e contando visitas da
      // noite anterior como se fossem de hoje (ou o contrário).
      const { startIso: todayStartUtcIso, endIso: todayEndUtcIso } = operationalDateBoundsUtcIso(todayIso);
      // Bounds início+FIM de cada período (fuso operacional): sem o fim,
      // visita de amanhã (lançamento +1) entrava em "hoje"/semana/mês.
      const monthStartIso = `${todayIso.slice(0, 7)}-01`;
      const monthEndDate = new Date(Date.UTC(Number(todayIso.slice(0, 4)), Number(todayIso.slice(5, 7)), 0));
      const monthEndIso = monthEndDate.toISOString().slice(0, 10);
      const monthStart = operationalDateBoundsUtcIso(monthStartIso).startIso;
      const monthEnd = operationalDateBoundsUtcIso(monthEndIso).endIso;

      // Ciclo ativo: prioriza a sessão do agente, senão usa cycles.in_progress.
      const activeCycle = await getActiveCycleForUser(user.id);
      const activeCycleId = activeCycle?.id ?? null;
      console.log(`[CICLO] Dashboard usando ciclo ${activeCycle?.name || activeCycleId || "—"}`);
      if (!cancelled && activeCycle && activeCycle.number != null && activeCycle.year != null) {
        setCycleInfo({ number: activeCycle.number as number, year: activeCycle.year as number });
      }

      // Semana operacional (domingo→sábado) calculada a partir da data
      // operacional em São Paulo, não do relógio local do dispositivo.
      const todayNoon = new Date(`${todayIso}T12:00:00-03:00`);
      const weekStartDate = new Date(todayNoon);
      weekStartDate.setDate(weekStartDate.getDate() - todayNoon.getDay());
      const weekStartIso = weekStartDate.toISOString().slice(0, 10);
      const weekEndDate = new Date(weekStartDate);
      weekEndDate.setDate(weekEndDate.getDate() + 6);
      const weekStart = operationalDateBoundsUtcIso(weekStartIso).startIso;
      const weekEnd = operationalDateBoundsUtcIso(weekEndDate.toISOString().slice(0, 10)).endIso;

      const visitColumns = "id, status, has_focus, sample_collected, focus_analysis_status, cycle_id, visit_date, treated_deposits, treatment_amount";
      // Contador exact: se o teto da API truncar a lista, o erro aparece
      // na tela em vez de o agente ver um número menor como se fosse real.
      const assertNotTruncated = (label: string, rows: any[] | null, count: number | null) => {
        if (count != null && rows && count > rows.length) {
          throw new Error(`${label}: ${count} registros, mas só ${rows.length} carregados (limite da consulta)`);
        }
      };

      let qToday = supabase
        .from("visits")
        .select(`${visitColumns}, property_id`, { count: "exact" })
        .eq("agent_id", user.id)
        .gte("visit_date", todayStartUtcIso)
        .lte("visit_date", todayEndUtcIso)
        .order("visit_date", { ascending: false });
      if (activeCycleId) qToday = qToday.eq("cycle_id", activeCycleId);
      const { data: vToday, error: eToday, count: cToday } = await qToday;
      if (eToday) throw new Error(`produção de hoje: ${eToday.message}`);
      assertNotTruncated("produção de hoje", vToday, cToday);

      let qWeek = supabase
        .from("visits")
        .select(visitColumns, { count: "exact" })
        .eq("agent_id", user.id)
        .gte("visit_date", weekStart)
        .lte("visit_date", weekEnd)
        .order("visit_date", { ascending: false });
      if (activeCycleId) qWeek = qWeek.eq("cycle_id", activeCycleId);
      const { data: vWeek, error: eWeek, count: cWeek } = await qWeek;
      if (eWeek) throw new Error(`produção da semana: ${eWeek.message}`);
      assertNotTruncated("produção da semana", vWeek, cWeek);

      let qMonth = supabase
        .from("visits")
        .select(visitColumns, { count: "exact" })
        .eq("agent_id", user.id)
        .gte("visit_date", monthStart)
        .lte("visit_date", monthEnd)
        .order("visit_date", { ascending: false });
      if (activeCycleId) qMonth = qMonth.eq("cycle_id", activeCycleId);
      const { data: vMonth, error: eMonth, count: cMonth } = await qMonth;
      if (eMonth) throw new Error(`produção do mês: ${eMonth.message}`);
      assertNotTruncated("produção do mês", vMonth, cMonth);

      // Produção acumulada do CICLO inteiro (todas as jornadas do agente neste ciclo)
      let vCycle: any[] | null = null;
      if (activeCycleId) {
        const { data, error: eCycle, count: cCycle } = await supabase
          .from("visits")
          .select(visitColumns, { count: "exact" })
          .eq("agent_id", user.id)
          .eq("cycle_id", activeCycleId)
          .order("visit_date", { ascending: false });
        if (eCycle) throw new Error(`produção do ciclo: ${eCycle.message}`);
        assertNotTruncated("produção do ciclo", data, cCycle);
        vCycle = data ?? [];
        console.log(`[CICLO] Consulta visits (ciclo) retornou ${vCycle.length} registros`);
      }

      // Histórico total do agente (todos os ciclos) — evita a leitura de
      // "zero" quando a produção existe, mas está fora do ciclo/semana atual.
      const { count: histCount, error: eHist } = await supabase
        .from("visits")
        .select("id", { count: "exact", head: true })
        .eq("agent_id", user.id);
      if (eHist) throw new Error(`histórico total: ${eHist.message}`);
      const { data: lastVisit } = await supabase
        .from("visits")
        .select("visit_date")
        .eq("agent_id", user.id)
        .order("visit_date", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (cancelled) return;
      setTodayVisits((vToday as any) || []);
      setWeekVisits((vWeek as any) || []);
      setMonthVisits((vMonth as any) || []);
      setCycleVisits((vCycle as any) || []);
      setHistoryStats({ total: histCount || 0, lastDate: lastVisit?.visit_date ?? null });
      console.log("[AGENT_DASHBOARD_AUDIT]", {
        agent_id: user.id,
        cycle_id: activeCycleId,
        hoje: (vToday || []).length,
        semana: (vWeek || []).length,
        ciclo: (vCycle || []).length,
        historico: histCount || 0,
        weekStart,
        todayStartUtcIso,
      });

      // Depósitos dos períodos — foco pela regra canônica
      // (confirmed-focus.ts): confirmado só com positivo de laboratório,
      // 1 foco = 1 unidade de depósito (Σ quantity); em análise separado.
      // Antes contava visita com has_focus e linhas is_positive.
      const periodVisits: Record<string, any[]> = {
        today: (vToday as any[]) || [],
        week: (vWeek as any[]) || [],
        cycle: vCycle || [],
      };
      const allVisitIds = Array.from(new Set(Object.values(periodVisits).flat().map((v) => v.id)));
      const depsByVisit = new Map<string, any[]>();
      for (let i = 0; i < allVisitIds.length; i += 200) {
        const chunk = allVisitIds.slice(i, i + 200);
        const { data: deps, error: eDeps } = await supabase
          .from("visit_deposits")
          .select("visit_id, quantity, is_treated, is_positive, focus_found")
          .in("visit_id", chunk);
        if (eDeps) throw new Error(`depósitos: ${eDeps.message}`);
        for (const d of deps ?? []) {
          const arr = depsByVisit.get((d as any).visit_id) ?? [];
          arr.push(d);
          depsByVisit.set((d as any).visit_id, arr);
        }
      }
      const attach = (rows: any[]): Visit[] => rows.map((v) => ({ ...v, visit_deposits: depsByVisit.get(v.id) ?? [] }));
      if (!cancelled) {
        const todayWithDeps = attach(periodVisits.today);
        setTodayVisits(todayWithDeps);
        setWeekVisits(attach(periodVisits.week));
        setCycleVisits(attach(periodVisits.cycle));
        setFocusStats(focusStatsOf(todayWithDeps, attach(periodVisits.week), attach(periodVisits.cycle)));
        setTodayDeposits({
          tratados: treatedUnits(todayWithDeps),
          focos: summarizeFocusVisits(todayWithDeps).confirmed,
        });
      }

      // Pendências ativas do agente
      try {
        // O contador do painel precisa usar a mesma fonte/escopo da tela
        // /pending. Antes ele ignorava cycle_id e somava pendências abertas
        // de todos os ciclos, fazendo o agente ver, por exemplo, 93 no
        // painel enquanto a lista mostrava apenas o ciclo atual.
        let pendingQuery = (supabase as any)
          .from("property_pendencies")
          .select("id", { count: "exact", head: true })
          .eq("agent_id", user.id)
          .is("resolved_at", null);
        if (activeCycleId) pendingQuery = pendingQuery.eq("cycle_id", activeCycleId);
        const { count, error: pendingError } = await pendingQuery;
        if (pendingError) throw pendingError;
        console.log("[PENDENCY_COUNT_SCOPE]", {
          agent_id: user.id,
          cycle_id: activeCycleId,
          count: count ?? 0,
        });
        if (!cancelled) setPendingCount(count || 0);
      } catch (e: any) {
        // Erro visível: antes virava zero silencioso e o botão vermelho
        // de pendências sumia. Mantém o contador do Dexie e avisa.
        console.warn("[Dashboard] pendências:", e);
        if (!cancelled) setLoadError(`pendências: ${e?.message || e}`);
      }


      // Sessão ativa (apenas para saber se há jornada em curso — timeline).
      // O status real gravado ao iniciar uma jornada é "in_progress" (ver
      // field-work.tsx), não "active" — esse valor nunca é escrito por
      // nenhum fluxo atual do app, então esta checagem nunca encontrava
      // nada e "Quart. atual"/hasActiveSession ficavam sempre vazios.
      // Também restrita ao ciclo ativo, para não exibir uma sessão de um
      // ciclo antigo/encerrado ao lado dos contadores do ciclo atual.
      let qActive = supabase
        .from("field_work_sessions")
        .select("id, block_number, status, cycle_id")
        .eq("user_id", user.id)
        .in("status", ["in_progress", "paused"])
        .order("created_at", { ascending: false })
        .limit(1);
      if (activeCycleId) qActive = qActive.eq("cycle_id", activeCycleId);
      const { data: active, error: eActive } = await qActive.maybeSingle();
      if (eActive) throw new Error(`jornada aberta: ${eActive.message}`);

      // BLOCK_PROGRESS_SOURCE_OF_TRUTH — nunca contar blocos via field_work_sessions.
      const allProgress = await listBlockProgress(user.id);
      const cycleProgress = activeCycleId
        ? allProgress.filter((p) => p.cycle_id === activeCycleId)
        : allProgress;

      if (!cancelled) {
        setHasActiveSession(!!active);
        if (active) setOpenSession(active as any);
        const concluidos = cycleProgress.filter((p) => p.status === "COMPLETED").length;
        const pendentes = cycleProgress.filter(
          (p) => p.status === "IN_PROGRESS" || p.status === "PAUSED",
        ).length;
        // Quarteirões concluídos DENTRO da semana atual (Sunday-Saturday,
        // igual à Semana Epidemiológica), usando completed_at do
        // block_progress. Antes este card reaproveitava `concluidos`
        // (total do ciclo inteiro) sob o rótulo "(semana)" — mostrava o
        // mesmo número que o card do ciclo, mas com um rótulo que não
        // correspondia ao que estava sendo exibido.
        const weekStartMs = new Date(weekStart).getTime();
        const weekEndMs = weekStartMs + 7 * 86400000;
        const concluidosSemana = cycleProgress.filter((p) => {
          if (p.status !== "COMPLETED" || !p.completed_at) return false;
          const t = new Date(p.completed_at).getTime();
          return t >= weekStartMs && t < weekEndMs;
        }).length;
        setBlockStats({
          atual: active?.block_number || "—",
          concluidos,
          concluidosSemana,
          pendentes,
        });
        console.info("[BLOCK_PROGRESS_MIGRATION]", {
          module: "AgentDashboard",
          hook: "listBlockProgress",
          version: 1,
          concluidos,
          concluidosSemana,
          pendentes,
        });
      }
      } catch (e: any) {
        const message = String(e?.message || e);
        console.log("[POST_BOOT_SUPABASE]", {
          where: "AgentDashboard",
          name: e?.name,
          message,
          online: navigator.onLine,
          sinceBoot: Math.round(performance.now() - t0),
        });
        // Nunca mostrar zero silenciosamente: sinaliza a falha na tela.
        if (!cancelled) {
          setLoadError(
            navigator.onLine
              ? `Falha ao carregar ${message}`
              : "Sem conexão — números apenas do aparelho, sem reconciliar com o servidor (podem estar incompletos até sincronizar).",
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const fullName = profile?.full_name || user?.email?.split("@")[0] || "Agente";
  const initials = initialsFrom(profile?.full_name, user?.email);

  // Métricas
  const trabalhados = todayVisits.length;
  const fechados = todayVisits.filter((v) => v.status === "closed").length;
  const recusas = todayVisits.filter((v) => v.status === "refused").length;
  const focos = focusStats.todayConfirmed;
  const larvicidasMl = Math.round(todayVisits.reduce((s, v) => s + Number(v.treatment_amount || 0), 0));

  const semVisitados = weekVisits.length;
  const semRecusas = weekVisits.filter((v) => v.status === "refused").length;

  const goalPct = Math.min(100, Math.round((trabalhados / DAILY_GOAL) * 100));

  const handleLogout = async () => {
    await signOut();
    window.location.href = "/login";
  };

  const periodData: Record<Period, Visit[]> = {
    today: todayVisits,
    week: weekVisits,
    month: monthVisits,
  };

  return (
    <div className="min-h-full bg-[#f4f5f7]">
      {/* Header */}
      <header className="bg-[#0b1520] px-4 py-4">
        <div className="flex items-start justify-between">
          <div className="flex-1 min-w-0">
            <Badge className="bg-emerald-500/15 text-emerald-400 border-none text-[10px] font-black tracking-widest mb-2">
              AGENTE DE CAMPO
            </Badge>
            <div className="text-white font-bold text-base leading-tight truncate">{fullName}</div>
            <div className="text-[10px] text-white/40 mt-0.5">
              {profile?.registration_number || "—"} · {profile?.city || "—"}
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button onClick={handleLogout} aria-label="Sair" className="text-white/40 hover:text-white/80 transition-colors">
              <LogOut className="h-5 w-5" />
            </button>
            <div className="h-10 w-10 rounded-full flex items-center justify-center text-sm font-bold bg-emerald-900/40 text-emerald-400 border border-emerald-700/40">
              {initials}
            </div>
          </div>
        </div>
      </header>

      <div className="px-4 py-5 space-y-5 pb-24">
        {loadError && (
          <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
            <div className="text-[11px] leading-snug text-amber-900">
              <span className="font-bold">Não foi possível carregar todos os números.</span>{" "}
              {loadError} Os valores abaixo podem estar incompletos.
            </div>
          </div>
        )}
        <div className="flex justify-end"><RunningAsAppBadge /></div>
        <InstallPromoCard />

        {/* CTA iniciar jornada */}
        {pendingCount > 0 && (
          <button
            onClick={() => navigate({ to: "/pending" })}
            className="w-full flex items-center justify-between gap-3 bg-red-600 text-white rounded-xl py-3 px-4 active:scale-[0.98] transition-transform shadow-lg shadow-red-600/30"
          >
            <span className="flex items-center gap-2 font-bold text-[13px]">
              <AlertTriangle className="h-5 w-5" />
              Pendências para Recuperar
            </span>
            <span className="bg-white text-red-700 font-black text-sm px-2.5 py-0.5 rounded-full">
              {pendingCount}
            </span>
          </button>
        )}

        {hasActiveSession ? (
          <button
            onClick={() => navigate({ to: "/field-work" })}
            className={`w-full flex items-center justify-center gap-2 font-bold text-[13px] text-white rounded-xl py-3 active:scale-[0.98] transition-transform ${openSession?.status === "paused" ? "bg-amber-600" : "bg-emerald-600"}`}
          >
            <PlayCircle className="h-5 w-5" />
            {openSession?.status === "paused"
              ? `Continuar jornada${openSession?.block_number ? ` — Q. ${openSession.block_number}` : ""} (pausada)`
              : `Continuar jornada${openSession?.block_number ? ` — Q. ${openSession.block_number}` : ""} (em andamento)`}
          </button>
        ) : (
          <button
            onClick={() => navigate({ to: "/field-work" })}
            className="w-full flex items-center justify-center gap-2 font-bold text-[13px] bg-emerald-600 text-white rounded-xl py-3 active:scale-[0.98] transition-transform"
          >
            <PlayCircle className="h-5 w-5" />
            Iniciar jornada diária
          </button>
        )}

        {/* Meta Operacional */}
        <section className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-emerald-600" />
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-900">
                Meta Operacional do Dia
              </h2>
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">
              📅 Hoje
            </span>
          </div>
          <div className="flex items-end justify-between mb-2">
            <div>
              <p className="text-3xl font-black text-slate-900 leading-none">{trabalhados}</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">
                de {DAILY_GOAL} imóveis · hoje
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-black text-emerald-600 leading-none">{goalPct}%</p>
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-1">
                concluído
              </p>
            </div>
          </div>
          <Progress value={goalPct} className="h-2" indicatorClassName="bg-emerald-500" />
        </section>

        {/* Produção de Hoje */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-slate-600" />
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
                📅 Produção Hoje
              </h2>
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
              Hoje
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <MetricBox icon={Home} label="Trabalhados (hoje)" value={trabalhados} color="#185fa5" />
            <MetricBox icon={CheckCircle2} label="Fechados (hoje)" value={fechados} color="#3b6d11" />
            <MetricBox icon={XCircle} label="Recusas (hoje)" value={recusas} color="#a32d2d" />
            <MetricBox icon={Bug} label="Focos confirmados (hoje)" value={focos} color="#dc2626" />
            <MetricBox icon={Bug} label="Focos em análise (hoje)" value={focusStats.todayPending} color="#d97706" />
            <MetricBox icon={CheckCircle2} label="Dep. Trat. (hoje)" value={todayDeposits.tratados} color="#0d7a5f" />
            <MetricBox icon={Droplets} label="Larvicida mL (hoje)" value={larvicidasMl} color="#854f0b" />
          </div>
        </section>

        {/* Produção do Ciclo (acumulado) */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-blue-600" />
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
                🏆 Produção do Ciclo{cycleInfo ? ` ${cycleInfo.number}/${cycleInfo.year}` : ""}
              </h2>
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
              No ciclo
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <MetricBox icon={Home} label="Trabalhados (ciclo)" value={cycleVisits.length} color="#185fa5" />
            <MetricBox icon={CheckCircle2} label="Fechados (ciclo)" value={cycleVisits.filter(v => v.status === "closed").length} color="#3b6d11" />
            <MetricBox icon={XCircle} label="Recusas (ciclo)" value={cycleVisits.filter(v => v.status === "refused").length} color="#a32d2d" />
            <MetricBox icon={Bug} label="Focos confirmados (ciclo)" value={focusStats.cycleConfirmed} color="#dc2626" />
            <MetricBox icon={Bug} label="Focos em análise (ciclo)" value={focusStats.cyclePending} color="#d97706" />
            <MetricBox icon={Droplets} label="Larvicida mL (ciclo)" value={Math.round(cycleVisits.reduce((s, v) => s + Number(v.treatment_amount || 0), 0))} color="#854f0b" />
            <MetricBox icon={MapPin} label="Quart. concl. (ciclo)" value={blockStats.concluidos} color="#0d7a5f" />
          </div>
          {historyStats.total > 0 && (
            <p className="mt-2 text-[10px] font-semibold text-slate-500">
              Histórico total (todos os ciclos): <span className="text-slate-800 font-black">{historyStats.total}</span> imóveis
              {historyStats.lastDate
                ? ` · última produção em ${new Date(historyStats.lastDate).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`
                : ""}
            </p>
          )}
        </section>

        {/* Produção da Semana */}
        <section>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-slate-600" />
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
                Produção da Semana
              </h2>
            </div>
            <span className="text-[9px] font-black uppercase tracking-widest text-slate-500 bg-white border border-slate-200 px-2 py-0.5 rounded-full">
              Semana atual
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <MetricBox icon={Home} label="Visitados (semana)" value={semVisitados} color="#185fa5" />
            <MetricBox icon={Bug} label="Focos confirmados (semana)" value={focusStats.weekConfirmed} color="#dc2626" />
            <MetricBox icon={Bug} label="Focos em análise (semana)" value={focusStats.weekPending} color="#d97706" />
            <MetricBox icon={XCircle} label="Recusas (semana)" value={semRecusas} color="#a32d2d" />
            <MetricBox icon={MapPin} label="Quart. concl. (semana)" value={blockStats.concluidosSemana} color="#3b6d11" />
          </div>
        </section>

        {/* Consolidado Semanal + Prévia do Boletim (fonte: daily_work_records) */}
        {user && (
          <>
            <MyWeeklyConsolidation userId={user.id} />
            <BulletinPreview userId={user.id} />
          </>
        )}

        {/* Minha Área */}
        <section className="bg-white rounded-2xl p-4 border border-slate-100 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <MapPin className="h-4 w-4 text-blue-600" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-900">
              Minha Área
            </h2>
          </div>
          <div className="grid grid-cols-3 gap-2 mb-3">
            <MiniStat label="Quart. atual" value={blockStats.atual} highlight />
            <MiniStat label="Concluídos" value={String(blockStats.concluidos)} />
            <MiniStat label="Pendentes" value={String(blockStats.pendentes)} />
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate({ to: "/map" })}
            className="w-full text-xs"
          >
            <MapPin className="h-3.5 w-3.5 mr-1" />
            Abrir mapa
          </Button>
        </section>

        {/* Meu Histórico */}
        <section>
          <div className="flex items-center gap-2 mb-2">
            <History className="h-4 w-4 text-slate-600" />
            <h2 className="text-xs font-black uppercase tracking-wider text-slate-700">
              Meu Histórico
            </h2>
          </div>
          <Tabs defaultValue="today" className="w-full">
            <TabsList className="grid grid-cols-3 w-full bg-slate-100">
              <TabsTrigger value="today" className="text-xs">Hoje</TabsTrigger>
              <TabsTrigger value="week" className="text-xs">Semana</TabsTrigger>
              <TabsTrigger value="month" className="text-xs">Mês</TabsTrigger>
            </TabsList>
            {(["today", "week", "month"] as Period[]).map((p) => (
              <TabsContent key={p} value={p} className="mt-3">
                <HistoryList visits={periodData[p]} />
              </TabsContent>
            ))}
          </Tabs>
        </section>
      </div>
    </div>
  );
}

function MetricBox({
  icon: Icon,
  label,
  value,
  color,
}: {
  icon: any;
  label: string;
  value: number | string;
  color: string;
}) {
  return (
    <div className="bg-white rounded-xl p-3 border border-slate-100 shadow-sm">
      <Icon className="h-4 w-4" style={{ color }} />
      <p className="text-xl font-black text-slate-900 mt-1.5 leading-none">{value}</p>
      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-1 leading-tight">
        {label}
      </p>
    </div>
  );
}

function MiniStat({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={`rounded-lg p-2 text-center ${highlight ? "bg-blue-50" : "bg-slate-50"}`}>
      <p className={`text-base font-black leading-none ${highlight ? "text-blue-700" : "text-slate-800"}`}>
        {value}
      </p>
      <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider mt-1 leading-tight">
        {label}
      </p>
    </div>
  );
}

function HistoryList({ visits }: { visits: Visit[] }) {
  if (visits.length === 0) {
    return (
      <div className="bg-white rounded-xl p-6 border border-slate-100 text-center">
        <History className="h-6 w-6 mx-auto mb-2 text-slate-300" />
        <p className="text-xs text-slate-400">Nenhuma visita registrada no período</p>
      </div>
    );
  }
  return (
    <div className="space-y-2 max-h-80 overflow-y-auto">
      {visits.slice(0, 30).map((v) => {
        const date = new Date(v.visit_date);
        const dateStr = date.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
        const timeStr = date.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
        return (
          <div key={v.id} className="bg-white rounded-lg p-3 border border-slate-100 flex items-center gap-3">
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ background: v.has_focus ? "#dc2626" : (v.status === "closed" || v.status === "refused") ? "#f97316" : "#10b981" }}
            />
            <div className="flex-1 min-w-0">
              <p className="text-[12px] font-bold text-slate-900 truncate">
                {v.has_focus ? "Foco encontrado" : v.status === "closed" ? "Imóvel fechado" : v.status === "refused" ? "Recusa" : "Visita realizada"}
              </p>
              <p className="text-[10px] text-slate-400">{dateStr} às {timeStr}</p>
            </div>
            {v.has_focus && <AlertTriangle className="h-3.5 w-3.5 text-red-500 shrink-0" />}
          </div>
        );
      })}
    </div>
  );
}
