import { RgLocalityFilter, rgLocalityKey } from "@/components/rg/RgLocalityFilter";
import React, { useState, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Users,
  UserPlus,
  Search,
  UserX,
  Activity,
  Eye,
  MoreVertical,
  LogOut,
  MapPin,
  FileText,
  AlertTriangle,
  ClipboardList,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { getOperationalDate } from "@/lib/operational-date";
import { useNavigate } from "@tanstack/react-router";
import { readAllQueryPages } from "@/lib/query-pages";
import { readManagementProfiles } from "@/lib/management-profiles";
import { productionTotals, sessionActivity } from "@/lib/management-metrics";
import { getActiveCycleForUser } from "@/lib/active-cycle";
import {
  readSupervisionSnapshot,
  saveSupervisionSnapshot,
  snapshotTimeLabel,
} from "@/lib/offline/supervision-snapshot";

type FilterKey = "all" | "supervisors" | "agents" | "active" | "inactive" | "no_session";

function initials(name?: string | null) {
  if (!name) return "??";
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "??";
}

export function SupervisionDashboard({ readOnly = false }: { readOnly?: boolean }) {
  const { user, role, signOut } = useAuth();
  const navigate = useNavigate();
  const sequence = useRef(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [scopeLabel, setScopeLabel] = useState("Carregando escopo");
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [snapshotSavedAt, setSnapshotSavedAt] = useState<string | null>(null);
  const [profile, setProfile] = useState<any>(null);
  const [agents, setAgents] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [isAddingAgent, setIsAddingAgent] = useState(false);
  const [viewingAgent, setViewingAgent] = useState<any | null>(null);
  const [rgAgent, setRgAgent] = useState<any | null>(null);
  const [rgLoading, setRgLoading] = useState(false);
  const [rgBoletins, setRgBoletins] = useState<any[]>([]);
  const [rgLocality, setRgLocality] = useState("");
  const visibleRgBoletins = rgLocality
    ? rgBoletins.filter((boletim) => rgLocalityKey(boletim.locality) === rgLocality)
    : rgBoletins;
  const [newAgent, setNewAgent] = useState({
    full_name: "",
    email: "",
    password: "",
    registration_number: "",
    city: "",
  });

  useEffect(() => {
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { sequence.current += 1; };
  }, [user?.id, role, readOnly]);

  async function fetchAll() {
    const request = ++sequence.current;
    if (!user?.id || !role) return;
    setIsLoading(true); setLoadError(null);
    if (readOnly) {
      // Offline: somente leitura do snapshot gravado no último acesso online.
      const snapshot = await readSupervisionSnapshot(user.id, role);
      if (request !== sequence.current) return;
      if (snapshot) {
        setProfile(snapshot.profile);
        setScopeLabel(snapshot.scopeLabel);
        setAgents(snapshot.agents);
        setSnapshotSavedAt(snapshot.savedAt);
        setUpdatedAt(snapshotTimeLabel(snapshot.savedAt));
      } else {
        setAgents([]);
        setLoadError("Sem conexão e sem snapshot salvo neste aparelho. Conecte-se uma vez para carregar a equipe; depois a consulta offline fica disponível.");
      }
      setIsLoading(false);
      return;
    }
    try {
      const { data: prof, error: profileError } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
      if (profileError) throw profileError;
      const profiles = await readManagementProfiles(supabase, user.id, role);
      const team = profiles.filter((p) => ["agente", "agent"].includes(p.role) || (["coordenador", "admin_master"].includes(role) && p.role === "supervisor"));
      const ids = team.filter((p) => ["agente", "agent"].includes(p.role)).map((p) => p.id);
      const active = await getActiveCycleForUser(user.id);
      let dailyQuery = supabase.from("daily_work_records").select("*").in("agent_id", ids);
      if (active?.id) dailyQuery = dailyQuery.eq("cycle_id", active.id);
      const [records, sessions] = await Promise.all([
        ids.length ? readAllQueryPages<any>(dailyQuery.order("id")) : [],
        ids.length ? readAllQueryPages<any>(supabase.from("field_work_sessions").select("user_id,status,session_date").in("user_id", ids).order("id")) : [],
      ]);
      if (request !== sequence.current) return;
      const today = getOperationalDate();
      setProfile(prof);
      setScopeLabel(`${active?.name || (active?.id ? "Ciclo ativo" : "Todos os ciclos")} · produção de diárias encerradas`);
      setUpdatedAt(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
      const teamRows = team.map((agent) => {
        const totals = productionTotals(records.filter((r) => r.agent_id === agent.id));
        return { ...agent, stats: { worked: totals.worked, closed: totals.closed, focus: totals.positive },
          ...sessionActivity(sessions.filter((s) => s.user_id === agent.id), today) };
      });
      setAgents(teamRows);
      setSnapshotSavedAt(null);
      // Snapshot escopado por usuário+papel para consulta offline (somente leitura).
      void saveSupervisionSnapshot({
        userId: user.id,
        role,
        scopeLabel: `${active?.name || (active?.id ? "Ciclo ativo" : "Todos os ciclos")} · produção de diárias encerradas`,
        profile: prof,
        agents: teamRows,
      });
    } catch (e: any) {
      if (request === sequence.current) { setAgents([]); setLoadError(e.message || "Erro ao carregar equipe"); toast.error(e.message || "Erro ao carregar equipe"); }
    } finally { if (request === sequence.current) setIsLoading(false); }
  }

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validações
    const full_name = newAgent.full_name.trim();
    const email = newAgent.email.trim().toLowerCase();
    const password = newAgent.password;

    if (!full_name) return toast.error("Informe o nome completo.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast.error("E-mail inválido.");
    if (!password || password.length < 6) return toast.error("Senha temporária deve ter ao menos 6 caracteres.");
    if (!user?.id) return toast.error("Sessão expirada. Faça login novamente.");

    const payload = {
      full_name,
      email,
      password,
      registration_number: newAgent.registration_number.trim() || null,
      city: newAgent.city.trim() || null,
      role: "agente",
    };

    console.log("[CreateAgent] Supervisor:", user.id);
    console.log("[CreateAgent] Dados agente:", { ...payload, password: "***" });

    const toastId = toast.loading("Criando novo agente...");
    try {
      const { data, error } = await supabase.functions.invoke("manage-agents", {
        body: { action: "create", agentData: payload },
      });
      console.log("[CreateAgent] Resultado:", data);
      console.log("[CreateAgent] Erro:", error);

      // Edge function pode retornar 4xx com { error: "..." } no body
      const fnError = (data as any)?.error;
      if (error || fnError) {
        // Tenta extrair mensagem real do FunctionsHttpError
        let msg = fnError || error?.message || "Erro ao cadastrar agente";
        try {
          const ctx: any = (error as any)?.context;
          if (ctx?.json) {
            const body = await ctx.json();
            if (body?.error) msg = body.error;
          }
        } catch {}
        throw new Error(msg);
      }

      toast.success("Agente cadastrado!", { id: toastId });
      setIsAddingAgent(false);
      setNewAgent({
        full_name: "",
        email: "",
        password: "",
        registration_number: "",
        city: "",
      });
      await fetchAll();
    } catch (e: any) {
      console.error("[CreateAgent] Falha:", e);
      toast.error(e?.message || "Erro ao cadastrar agente", { id: toastId });
    }
  };

  async function openAgentRG(agent: any) {
    setRgAgent(agent);
    setRgLocality("");
    setRgLoading(true);
    setRgBoletins([]);
    try {
      const boletins = await readAllQueryPages<any>(supabase
        .from("boletins_rg")
        .select("id, block_number, locality, municipality, finalized_at, created_at")
        .eq("agent_id", agent.id)
        .order("created_at", { ascending: false }).order("id"));

      const list = boletins || [];
      const ids = list.map((b: any) => b.id);
      let props: any[] = [];
      if (ids.length) {
        const pdata = await readAllQueryPages<any>(supabase
          .from("properties")
          .select("id, boletim_id, block_number, latitude, longitude")
          .in("boletim_id", ids).order("id"));
        props = pdata;
      }

      const enriched = list.map((b: any) => {
        const mine = props.filter((p) => p.boletim_id === b.id);
        const geocoded = mine.filter(
          (p) => p.latitude != null && p.longitude != null,
        ).length;
        return { ...b, total_imoveis: mine.length, geocoded };
      });
      setRgBoletins(enriched);
    } catch (e: any) {
      console.error("[Supervision.openAgentRG]", e);
      toast.error(e?.message || "Erro ao carregar RG do agente");
    } finally {
      setRgLoading(false);
    }
  }

  const canSeeSupervisors = role === "coordenador" || role === "admin_master";

  const totals = useMemo(() => {
    const fieldAgents = agents.filter((a) => ["agente", "agent"].includes(a.role));
    const active = fieldAgents.filter((a) => a.is_active !== false).length;
    return { total: fieldAgents.length, active, inactive: fieldAgents.length - active };
  }, [agents]);

  const filteredAgents = useMemo(() => {
    return agents.filter((a) => {
      const m =
        a.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        a.registration_number?.toLowerCase().includes(searchTerm.toLowerCase());
      if (!m) return false;
      if (filter === "supervisors") return a.role === "supervisor";
      if (filter === "agents") return a.role === "agente" || a.role === "agent";
      if (filter === "active") return a.is_active !== false;
      if (filter === "inactive") return !a.is_active !== false;
      if (filter === "no_session") return ["agente", "agent"].includes(a.role) && a.is_active !== false && !a.hasAnyToday;
      return true;
    });
  }, [agents, searchTerm, filter]);

  const totalWorked = agents.reduce((s, a) => s + (a.stats?.worked || 0), 0);
  const totalClosed = agents.reduce((s, a) => s + (a.stats?.closed || 0), 0);
  const totalFocus = agents.reduce((s, a) => s + (a.stats?.focus || 0), 0);
  const alertsNoActivity = agents.filter((a) => ["agente", "agent"].includes(a.role) && a.is_active !== false && !a.hasAnyToday).length;
  const progressPct = totalWorked > 0 ? Math.round((totalClosed / totalWorked) * 100) : 0;
  const teamInField = agents.some((a) => a.hasAnyToday);
  const roleLabel =
    role === "admin_master"
      ? "ADMIN MASTER"
      : role === "coordenador"
        ? "COORDENADOR"
        : role === "supervisor"
          ? "SUPERVISOR"
          : "AGENTE";
  const panelTitle =
    role === "admin_master"
      ? "Painel Administrativo"
      : role === "coordenador"
        ? "Painel de Coordenação"
        : "Painel de Supervisão";
  const displayName =
    profile?.full_name || user?.email?.split("@")[0] || "Usuário";

  return (
    <div className="min-h-screen bg-background">
      {readOnly && (
        <p role="status" className="bg-amber-100 text-amber-900 text-xs font-bold px-4 py-2.5 text-center">
          Sem conexão — dados de {snapshotSavedAt ? snapshotTimeLabel(snapshotSavedAt) : "—"}, somente leitura. Ações de escrita ficam desabilitadas até reconectar.
        </p>
      )}
      {/* HEADER ESCURO ÚNICO */}
      <div className="bg-auth-background text-white px-[14px] pt-[14px] pb-[14px]">
        {/* Linha superior */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold", teamInField ? "bg-success/15 text-success" : "bg-white/10 text-white/60")}>
              <span className={cn("h-1.5 w-1.5 rounded-full", teamInField ? "bg-success" : "bg-white/40")} /> {teamInField ? "Em trabalho" : "Sem jornada ativa"}
            </span>
            <p className="mt-2 text-base font-bold text-white truncate leading-tight">
              {displayName}
            </p>
            <p className="text-[9px] font-bold uppercase tracking-widest text-info">
              {roleLabel}
            </p>
            <p className="text-[10px] font-semibold text-white/80 truncate">
              {panelTitle}
            </p>
            <p className="text-[9px] text-auth-muted truncate">
              {profile?.city || "—"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              onClick={() => signOut()}
              variant="ghost"
              size="sm"
              className="h-8 px-2.5 bg-auth-card border border-white/10 text-auth-muted hover:bg-auth-field hover:text-white text-xs font-bold rounded-lg"
            >
              <LogOut className="h-3.5 w-3.5 mr-1" /> Sair
            </Button>
            <div className="h-10 w-10 rounded-full bg-info/20 border border-info/30 flex items-center justify-center font-black text-info text-xs">
              {initials(profile?.full_name)}
            </div>
          </div>
        </div>

        {/* Divisor */}
        <div className="my-3 h-px bg-white/10" />

        {/* Bloco de território */}
        <div>
          <div className="flex items-center justify-between">
            <span className="text-[8px] font-bold uppercase tracking-widest text-auth-muted">
              Território atual
            </span>
            <span className="text-[9px] font-bold text-success">{progressPct}%</span>
          </div>
          <p className="mt-1 text-[13px] font-bold text-white">
            {totalWorked > 0 ? "Equipe em campo" : "Sem atividade hoje"}
          </p>
          <div className="mt-1.5 h-[3px] w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-success transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <p className="mt-1 text-[9px] text-auth-muted">
            {totalClosed} de {totalWorked} imóveis fechados
          </p>
        </div>

        {/* Cards de sessão */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <OpCard label="Trabalhados" value={totalWorked} color="text-white" />
          <OpCard label="Fechados" value={totalClosed} color="text-white" />
          <OpCard label="Focos+" value={totalFocus} color="text-danger" />
        </div>
      </div>

      {/* CORPO CLARO */}
      <div className="px-4 py-5 space-y-5 pb-24">
        {/* Cabeçalho */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-black tracking-widest text-slate-400 uppercase">
              Painel de Supervisão
            </p>
            <h1 className="text-xl font-black text-slate-900 leading-tight">
              Gestão de Equipe
            </h1>
          </div>
          <Dialog open={isAddingAgent} onOpenChange={setIsAddingAgent}>
            <DialogTrigger asChild>
              <Button disabled={readOnly} title={readOnly ? "Indisponível offline (somente leitura)" : undefined} className="h-11 rounded-2xl px-4 font-bold bg-slate-900 hover:bg-slate-800 text-white shadow-sm">
                <UserPlus className="mr-1.5 h-4 w-4" /> Novo Agente
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-[425px] rounded-3xl">
              <DialogHeader>
                <DialogTitle className="text-xl font-black uppercase">
                  Cadastrar Agente
                </DialogTitle>
              </DialogHeader>
              <form onSubmit={handleCreateAgent} className="space-y-3 mt-2">
                <FormField
                  label="Nome Completo"
                  value={newAgent.full_name}
                  onChange={(v) => setNewAgent({ ...newAgent, full_name: v })}
                  required
                />
                <FormField
                  label="E-mail"
                  type="email"
                  value={newAgent.email}
                  onChange={(v) => setNewAgent({ ...newAgent, email: v })}
                  required
                />
                <FormField
                  label="Senha Temporária"
                  type="password"
                  value={newAgent.password}
                  onChange={(v) => setNewAgent({ ...newAgent, password: v })}
                  required
                />
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    label="Matrícula"
                    value={newAgent.registration_number}
                    onChange={(v) =>
                      setNewAgent({ ...newAgent, registration_number: v })
                    }
                    required
                  />
                  <FormField
                    label="Município"
                    value={newAgent.city}
                    onChange={(v) => setNewAgent({ ...newAgent, city: v })}
                    required
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full h-11 rounded-xl bg-primary text-primary-foreground font-bold"
                >
                  Salvar
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>

      {/* Métricas */}
        <div className="grid grid-cols-3 gap-3">
          <MetricCard
            label="Agentes"
            value={totals.total}
            icon={Users}
            colorClass="text-info"
          />
          <MetricCard
            label="Ativos"
            value={totals.active}
            icon={Activity}
            colorClass="text-success"
          />
          <MetricCard
            label="Inativos"
            value={totals.inactive}
            icon={UserX}
            colorClass="text-danger"
          />
        </div>

        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[11px] text-muted-foreground">
              {scopeLabel} · {role === "admin_master" ? "Todos os agentes e supervisores cadastrados" : "Equipe vinculada"} · {agents.filter((a) => a.role === "supervisor").length} supervisor(es){updatedAt ? ` · atualizado às ${updatedAt}` : ""}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={fetchAll}
              disabled={isLoading || readOnly}
              aria-label="Atualizar equipe"
              title="Atualizar equipe"
              className="h-7 w-7 shrink-0 text-slate-500"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isLoading && "animate-spin")} />
            </Button>
          </div>
          {loadError && <p role="alert" className="text-xs text-red-700">{loadError}. Os indicadores estão indisponíveis.</p>}
        </div>
        {/* Alertas */}
        {alertsNoActivity > 0 && (
          <div className="rounded-2xl border-l-4 border-l-warning bg-white p-3 flex items-center gap-2 shadow-sm">
            <AlertTriangle className="h-4 w-4 text-warning" />
            <p className="text-xs font-bold text-slate-700">
              {alertsNoActivity} agente(s) sem registro hoje.
            </p>
          </div>
        )}

        {/* Busca + Filtros */}
        <div className="space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <Input
              placeholder="Buscar por nome ou matrícula..."
              className="pl-10 rounded-2xl bg-white border-slate-200 h-11"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
          <div className="flex gap-2 overflow-x-auto -mx-1 px-1 pb-1">
            {(
              [
                ["all", "Todos"],
                ...(canSeeSupervisors
                  ? ([["supervisors", "Supervisores"], ["agents", "Agentes"]] as [FilterKey, string][])
                  : []),
                ["active", "Ativos"],
                ["inactive", "Inativos"],
                ["no_session", "Sem sessão"],
              ] as [FilterKey, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                className={cn(
                  "shrink-0 px-3 h-8 rounded-full text-xs font-bold transition-all",
                  filter === k
                    ? "bg-slate-900 text-white"
                    : "bg-white text-slate-600 border border-slate-200",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Lista */}
        <div className="space-y-2.5">
          {isLoading ? (
            <div className="py-16 text-center text-slate-400 text-sm">Carregando equipe...</div>
          ) : filteredAgents.length === 0 ? (
            <div className="py-16 text-center text-slate-400 text-sm">
              Nenhum agente encontrado.
            </div>
          ) : (
            filteredAgents.map((agent) => (
              <div
                key={agent.id}
                className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm"
              >
                <div className="flex items-start gap-3">
                  <div className="h-11 w-11 shrink-0 rounded-xl bg-slate-100 flex items-center justify-center font-black text-slate-500 text-sm">
                    {initials(agent.full_name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-black text-slate-900 text-sm truncate">
                        {agent.full_name}
                      </h3>
                      <div className="flex items-center gap-1 shrink-0">
                      {agent.role === "supervisor" && (
                        <Badge className="rounded-md px-1.5 py-0 font-black text-[9px] uppercase tracking-wider border-none bg-sky-100 text-sky-700">
                          SUPERVISOR
                        </Badge>
                      )}
                      <Badge
                        className={cn(
                          "rounded-md px-1.5 py-0 font-black text-[9px] uppercase tracking-wider border-none",
                          agent.is_active
                            ? "bg-emerald-100 text-emerald-700"
                            : "bg-rose-100 text-rose-700",
                        )}
                      >
                        {agent.is_active ? "ATIVO" : "INATIVO"}
                      </Badge>
                      </div>
                    </div>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
                      {agent.registration_number || "—"} · {agent.city || "—"}
                    </p>

                    <div className="flex items-center gap-4 mt-2">
                      <MiniStat label="Trab" value={agent.stats?.worked || 0} />
                      <MiniStat label="Fech" value={agent.stats?.closed || 0} />
                      <MiniStat label="Focos+" value={agent.stats?.focus || 0} danger />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-1 mt-2 pt-2 border-t border-slate-50">
                  {agent.hasFuture && <span className="text-[10px] text-blue-700 mr-2">Jornada futura registrada</span>}
                  {!agent.hasAnyToday && agent.is_active !== false && ["agente", "agent"].includes(agent.role) && (
                    <span className="mr-auto inline-flex items-center gap-1 text-[10px] font-bold text-amber-600">
                      <AlertTriangle className="h-3 w-3" /> Sem sessão hoje
                    </span>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setViewingAgent(agent)}
                    className="h-8 px-2 text-xs"
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" /> Ver
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button disabled={readOnly} title={readOnly ? "Indisponível offline (somente leitura)" : undefined} variant="ghost" size="icon" className="h-8 w-8">
                        <MoreVertical className="h-4 w-4 text-slate-400" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="rounded-xl">
                      <DropdownMenuItem onClick={() => openAgentRG(agent)}>
                        <ClipboardList className="h-3.5 w-3.5 mr-2" /> Ver RG
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => navigate({ to: "/reports", search: { agentId: agent.id } })}>
                        <FileText className="h-3.5 w-3.5 mr-2" /> Ver Relatório
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => navigate({ to: "/calendario-producao", search: { agentId: agent.id } })}>
                        <Activity className="h-3.5 w-3.5 mr-2" /> Ver Jornada
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => navigate({ to: "/map", search: { agentId: agent.id } })}>
                        <MapPin className="h-3.5 w-3.5 mr-2" /> Ver Quarteirões
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Detalhe do agente */}
      <Dialog open={!!viewingAgent} onOpenChange={(o) => !o && setViewingAgent(null)}>
        <DialogContent className="sm:max-w-[420px] rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-black uppercase">
              {viewingAgent?.full_name}
            </DialogTitle>
          </DialogHeader>
          {viewingAgent && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <Field label="Matrícula" value={viewingAgent.registration_number || "—"} />
                <Field label="Município" value={viewingAgent.city || "—"} />
                <Field label="E-mail" value={viewingAgent.email || "—"} />
                <Field label="Status" value={viewingAgent.is_active ? "Ativo" : "Inativo"} />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <StatBox label="Trabalhados" value={viewingAgent.stats?.worked || 0} />
                <StatBox label="Fechados" value={viewingAgent.stats?.closed || 0} />
                <StatBox label="Focos+" value={viewingAgent.stats?.focus || 0} danger />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* RG do agente: quarteirões + imóveis georreferenciados */}
      <Dialog open={!!rgAgent} onOpenChange={(o) => { if (!o) { setRgAgent(null); setRgBoletins([]); } }}>
        <DialogContent className="sm:max-w-[560px] rounded-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-xl font-black uppercase">
              RG · {rgAgent?.full_name}
            </DialogTitle>
          </DialogHeader>
          {rgLoading ? (
            <div className="py-10 flex items-center justify-center text-slate-400 text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando boletins...
            </div>
          ) : rgBoletins.length === 0 ? (
            <div className="py-10 text-center text-slate-400 text-sm">
              Este agente ainda não possui boletins RG.
            </div>
          ) : (
            <div className="space-y-3">
              <RgLocalityFilter boletins={rgBoletins} value={rgLocality} onChange={setRgLocality} />
              <div className="grid grid-cols-3 gap-2">
                <StatBox label="Quarteirões" value={visibleRgBoletins.length} />
                <StatBox
                  label="Imóveis"
                  value={visibleRgBoletins.reduce((s, b) => s + (b.total_imoveis || 0), 0)}
                />
                <StatBox
                  label="Geo (GPS)"
                  value={visibleRgBoletins.reduce((s, b) => s + (b.geocoded || 0), 0)}
                />
              </div>
              <div className="space-y-2">
                {visibleRgBoletins.map((b) => {
                  const pct = b.total_imoveis > 0
                    ? Math.round(((b.geocoded || 0) / b.total_imoveis) * 100)
                    : 0;
                  return (
                    <button
                      key={b.id}
                      onClick={() => {
                        setRgAgent(null);
                        navigate({ to: "/rg/boletim/$id", params: { id: b.id } });
                      }}
                      className="w-full text-left bg-white rounded-2xl p-3 border border-slate-100 shadow-sm hover:border-slate-300 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-black text-slate-900">
                            Quarteirão {b.block_number || "—"}
                          </p>
                          <p className="text-[11px] font-bold text-slate-500 truncate">
                            {b.locality || "Sem localidade"}
                            {b.municipality ? ` · ${b.municipality}` : ""}
                          </p>
                        </div>
                        <Badge
                          className={cn(
                            "rounded-md px-1.5 py-0 font-black text-[9px] uppercase tracking-wider border-none",
                            b.finalized_at
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-amber-100 text-amber-700",
                          )}
                        >
                          {b.finalized_at ? "FINALIZADO" : "RASCUNHO"}
                        </Badge>
                      </div>
                      <div className="mt-2 flex items-center gap-4 text-[11px] font-bold text-slate-600">
                        <span>{b.total_imoveis} imóveis</span>
                        <span className="text-emerald-700">{b.geocoded} c/ GPS</span>
                        <span className="ml-auto text-slate-400">{pct}%</span>
                      </div>
                      <div className="mt-1 h-[3px] w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function OpCard({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="rounded-xl bg-auth-card border border-white/10 p-2.5 text-center">
      <p className={cn("text-xl font-black tracking-tight", color)}>{value}</p>
      <p className="text-[9px] font-black text-white/40 uppercase tracking-widest mt-0.5">
        {label}
      </p>
    </div>
  );
}

function MetricCard({
  label,
  value,
  icon: Icon,
  colorClass,
}: {
  label: string;
  value: number;
  icon: any;
  colorClass: string;
}) {
  return (
    <div className="bg-white rounded-2xl p-3 border border-slate-100 shadow-sm">
      <Icon className={cn("h-4 w-4", colorClass)} />
      <p className="text-2xl font-black text-slate-900 mt-1.5 leading-none">{value}</p>
      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
        {label}
      </p>
    </div>
  );
}

function MiniStat({
  label,
  value,
  danger,
}: {
  label: string;
  value: number;
  danger?: boolean;
}) {
  return (
    <div className="flex flex-col">
      <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
        {label}
      </span>
      <span
        className={cn(
          "text-xs font-black",
          danger ? "text-danger" : "text-slate-700",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
        {label}
      </p>
      <p className="text-sm font-bold text-slate-800 break-words">{value}</p>
    </div>
  );
}

function StatBox({
  label,
  value,
  danger,
}: {
  label: string;
  value: number;
  danger?: boolean;
}) {
  return (
    <div className="bg-slate-50 rounded-xl p-2.5 text-center">
      <p
        className={cn(
          "text-xl font-black",
          danger ? "text-danger" : "text-slate-800",
        )}
      >
        {value}
      </p>
      <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mt-0.5">
        {label}
      </p>
    </div>
  );
}

function FormField({
  label,
  value,
  onChange,
  type = "text",
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-black uppercase tracking-widest text-slate-400">
        {label}
      </label>
      <Input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-xl bg-slate-50 border-slate-100"
        required={required}
      />
    </div>
  );
}
