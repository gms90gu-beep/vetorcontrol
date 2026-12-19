import { confirmJourney, journeyFailure } from "@/lib/offline/journey-start";
import { readVisitSessions } from "@/lib/offline/visit-sessions";
import { propertyLabel } from "@/lib/property-label";
import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router";
import { useState, useEffect } from "react";
import { 
  ChevronLeft, 
  CheckCircle2, 
  XCircle, 
  AlertCircle,
  Clock,
  Plus,
  Trash2,
  Save,
  Activity,
  Droplets,
  Bug,
  ShieldCheck,
  FileText,
  ArrowRight,
  ArrowLeft
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { safeGetUser } from "@/lib/offline/safe-auth";
import { sortPropertiesOperational } from "@/lib/property-order";
import { listRemoteOrCache, safeSupabaseRead, updateOffline } from "@/lib/offline/repos";
import { saveVisitOffline } from "@/lib/offline/repos/visits";
import { isOnline, safeFetch } from "@/lib/offline/safe-fetch";
import { db } from "@/lib/offline/db";
import { StatusButton, ToggleButton } from "@/components/PropertyVisitButtons";
import { cn } from "@/lib/utils";
import { useOrientation } from "@/hooks/useOrientation";
import { LandscapeBulletinLayout } from "@/components/LandscapeBulletinLayout";
import { DigitalBulletinTable } from "@/components/DigitalBulletinTable";
import { DailyWorkCloser } from "@/components/DailyWorkCloser";
import { translate } from "@/lib/translations";
import { getOperationalVisitDate, assertProductionDate, getOperationalDate, operationalDateBoundsUtcIso, isOperationalDateInWindow, MAX_FUTURE_PRODUCTION_DAYS } from "@/lib/operational-date";
import { GeolocationCaptureDialog } from "@/components/property/GeolocationCaptureDialog";
import { FirstVisitStreetPrompt } from "@/components/property/FirstVisitStreetPrompt";
import { getBlockCurrentStreet, detectFromGPS, isSameStreet } from "@/lib/current-street";
import { PropertyLocationSection } from "@/components/property/PropertyLocationSection";

const DEPOSIT_TYPES = [
  { code: "A1", name: "Caixa d'água" },
  { code: "A2", name: "Tambor/Barril" },
  { code: "B", name: "Vasos/Pratos" },
  { code: "C", name: "Tanque" },
  { code: "D1", name: "Pneu" },
  { code: "D2", name: "Lixos" },
  { code: "E", name: "Depósitos naturais" }
];

const PROPERTY_TYPE_MAP: Record<string, string> = {
  "residence": "Residencial",
  "commerce": "Comercial",
  "vacant_lot": "Terreno Baldio",
  "strategic_point": "Ponto Estratégico",
  "others": "Outros",
  "RESIDENTIAL": "Residencial",
  "COMMERCIAL": "Comercial",
  "VACANT_LOT": "Terreno Baldio"
};

const PROPERTY_STATUS_MAP: Record<string, string> = {
  "active": "Aberto",
  "pending": "Pendente",
  "deactivated": "Fechado",
  "OPEN": "Aberto",
  "CLOSED": "Fechado"
};

export const Route = createFileRoute("/_authenticated/property/$propertyId")({
  validateSearch: (s: Record<string, unknown>): { sessionId?: string } =>
    typeof s.sessionId === "string" ? { sessionId: s.sessionId } : {},
  component: PropertyVisitPage,
});

function BooleanButton({ value, onChange, label, disabled }: { value: boolean, onChange: (v: boolean) => void, label: string, disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">{label}</span>
      <div className="grid grid-cols-2 gap-2">
        <Button 
          type="button"
          variant={value === true ? "default" : "outline"}
          disabled={disabled}
          onClick={() => onChange(true)}
          className={`h-12 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all ${value === true ? 'bg-emerald-600 hover:bg-emerald-700 shadow-lg shadow-emerald-200' : 'border-slate-200'}`}
        >
          SIM
        </Button>
        <Button 
          type="button"
          variant={value === false ? "default" : "outline"}
          disabled={disabled}
          onClick={() => onChange(false)}
          className={`h-12 rounded-xl font-black text-[10px] uppercase tracking-widest transition-all ${value === false ? 'bg-red-500 hover:bg-red-600 shadow-lg shadow-red-200' : 'border-slate-200'}`}
        >
          NÃO
        </Button>
      </div>
    </div>
  );
}

const DEFAULT_ROUTINE = {
  treatment: false,
  treatmentAmount: 0,
  larvicideUnit: "gramas",
  treatedDeposits: 0,
  elimination: false,
  eliminationAmount: 0,
  guidance: false,
  notes: ""
};
const DEFAULT_SURVEY = { hasFocus: false, sampleCollected: false, focusAnalysisStatus: null as string | null, tubitosColetados: 0, treatment: false, treatmentAmount: 0, larvicideUnit: "gramas", treatedDeposits: 0 };
const DEFAULT_PENDING = { isRecovered: false, notes: "" };

const operationalDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
function operationalDateBR(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : operationalDateFormatter.format(d);
}

function PropertyVisitPage() {
  const { sessionId } = Route.useSearch();
  const { propertyId } = useParams({ from: "/_authenticated/property/$propertyId" });
  const navigate = useNavigate();
  const [status, setStatus] = useState<string>("visited");
  const [activity, setActivity] = useState<string>("routine");
  const [property, setProperty] = useState<any>(null);
  const [activeSession, setActiveSession] = useState<any>(null);
  const [currentVisitId, setCurrentVisitId] = useState<string | null>(null);
  const [deposits, setDeposits] = useState<any[]>([]);
  const [routineData, setRoutineData] = useState({ ...DEFAULT_ROUTINE });
  const [surveyData, setSurveyData] = useState({ ...DEFAULT_SURVEY });
  const [pendingData, setPendingData] = useState({ ...DEFAULT_PENDING });
  const [wasRecovered, setWasRecovered] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dailyStats, setDailyStats] = useState({ worked: 0, treated: 0, larvicide: 0, tubitos: 0 });
  const [blockProperties, setBlockProperties] = useState<any[]>([]);
  const [nextProperty, setNextProperty] = useState<any>(null);
  const [prevProperty, setPrevProperty] = useState<any>(null);
  const [propertyIndex, setPropertyIndex] = useState<{current: number, total: number} | null>(null);
  const [navigationReady, setNavigationReady] = useState(false);
  // Último imóvel do quarteirão: em vez de sair direto (o que abria o
  // fechamento/boletim), perguntar se o agente deseja encerrar o quarteirão.
  const [askEndBlock, setAskEndBlock] = useState(false);
  const [endingBlock, setEndingBlock] = useState(false);
  const isLandscape = useOrientation();
  const [agent, setAgent] = useState<any>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [userId, setUserId] = useState<string | undefined>(undefined);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [geoDialogOpen, setGeoDialogOpen] = useState(false);
  const [streetPrompt, setStreetPrompt] = useState<{
    open: boolean;
    mode: "first-visit" | "change-detected";
    info: import("@/lib/current-street").BlockStreetInfo | null;
    coords: { latitude: number; longitude: number } | null;
    detected: string | null;
  }>({ open: false, mode: "first-visit", info: null, coords: null, detected: null });
  const [geoPromptedFor, setGeoPromptedFor] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const { data: { user } } = await safeGetUser();
      if (user) {
        setUserId(user.id);
        try {
          const r = await safeFetch(
            async () => {
              const { data, error } = await supabase.rpc("get_user_role", { u_id: user.id });
              if (error) throw error;
              return data as string | null;
            },
            async () => null,
            { label: "user_role" },
          );
          setUserRole(r ?? null);
        } catch {}
      }
    })();
  }, []);

  // Primeira visita: se o imóvel não tem coordenadas, oferece capturar.
  useEffect(() => {
    if (!property?.id) return;
    if (geoPromptedFor === property.id) return;
    const noCoords = property.latitude == null || property.longitude == null;
    if (noCoords) {
      setGeoDialogOpen(true);
      setGeoPromptedFor(property.id);
    }
  }, [property?.id, property?.latitude, property?.longitude, geoPromptedFor]);

  const resetForm = () => {
    setStatus("visited");
    setActivity("routine");
    setCurrentVisitId(null);
    setRoutineData({ ...DEFAULT_ROUTINE });
    setSurveyData({ ...DEFAULT_SURVEY });
    setPendingData({ ...DEFAULT_PENDING });
    setDeposits([]);
    setIsDirty(false);
    setJustSaved(false);
  };

  // Reset form imediatamente quando o imóvel muda (evita reaproveitar dados)
  useEffect(() => {
    resetForm();
    fetchData();
    fetchDailyStats();
    fetchAgentData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyId, sessionId]);

  // Marca formulário como sujo quando o usuário edita campos
  useEffect(() => {
    if (isLoading) return;
    // Editar depois de salvar volta a ser "não salvo": sem resetar o
    // justSaved, a correção seguinte saía sem aviso ao navegar (análise 18/12).
    if (justSaved) setJustSaved(false);
    setIsDirty(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, activity, routineData, surveyData, pendingData, deposits]);

  // Ao terminar o carregamento, o estado inicial é considerado limpo
  useEffect(() => {
    if (!isLoading) setIsDirty(false);
  }, [isLoading, propertyId]);

  // Aviso ao fechar/recarregar a aba com dados não salvos
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const confirmLeaveIfDirty = (): boolean => {
    if (!isDirty) return true;
    return window.confirm("⚠️ Existem dados não salvos nesta visita.\n\nDeseja realmente sair?");
  };

  const fetchAdjacentProperties = async () => {
    if (!property) return;

    setNavigationReady(false);
    setPrevProperty(null);
    setNextProperty(null);
    setPropertyIndex(null);

    try {
      // Offline-first: a navegação do quarteirão nunca depende apenas do Supabase.
      // O primeiro carregamento online hidrata o cache; depois, a mesma lista
      // é usada mesmo sem sinal para calcular anterior/próximo.
      const blockId = property.block_id ?? null;
      const blockNumber = property.block_number ?? null;
      if (!blockId && blockNumber == null) {
        console.warn("[NAVEGACAO_OFFLINE_SEM_ESCOP0]", { property_id: property.id });
        return;
      }

      const cachedOrRemote = await listRemoteOrCache<any>({
        name: "properties",
        remote: () => {
          let query = supabase
            .from("properties")
            .select("id, number, complement, sequence, status, street_name, block_id, block_number");
          query = blockId
            ? query.eq("block_id", blockId)
            : query.eq("block_number", blockNumber);
          return query as any;
        },
        filter: (p) =>
          blockId
            ? p.block_id === blockId
            : String(p.block_number) === String(blockNumber),
      });

      // fetchData já pode ter carregado a lista completa do quarteirão.
      // Usa-a como segunda camada caso uma leitura concorrente ainda não tenha
      // terminado de hidratar a tabela properties.
      const fallbackRows = (blockProperties || []).filter((p: any) =>
        blockId ? p.block_id === blockId : String(p.block_number) === String(blockNumber),
      );
      const rows = cachedOrRemote.length ? cachedOrRemote : fallbackRows;
      const all = [...rows];
      if (!all.some((p: any) => p.id === property.id)) all.push(property);

      const sorted = sortPropertiesOperational(all);
      const currentIndex = sorted.findIndex((p) => p.id === propertyId);
      if (currentIndex < 0) {
        console.warn("[NAVEGACAO_OFFLINE_IMOVEL_FORA_DO_CACHE]", {
          property_id: propertyId,
          block_id: blockId,
          block_number: blockNumber,
          source: (cachedOrRemote as any).source,
          count: sorted.length,
        });
        return;
      }

      const prev = currentIndex > 0 ? sorted[currentIndex - 1] : null;
      const next = currentIndex < sorted.length - 1 ? sorted[currentIndex + 1] : null;

      console.log("[PROPERTY_NAVIGATION]", {
        source: (cachedOrRemote as any).source || (fallbackRows.length ? "state" : "empty"),
        block_number: property.block_number,
        total: sorted.length,
        current: {
          id: property.id,
          number: property.number,
          sequence: property.sequence,
          complement: property.complement,
          index: currentIndex + 1,
        },
        prev: prev && { id: prev.id, number: prev.number, sequence: prev.sequence, complement: prev.complement },
        next: next && { id: next.id, number: next.number, sequence: next.sequence, complement: next.complement },
      });

      setPropertyIndex({ current: currentIndex + 1, total: sorted.length });
      setPrevProperty(prev);
      setNextProperty(next);
      setNavigationReady(true);
    } catch (e) {
      console.error("[Navegação] Erro inesperado:", e);
    }
  };


  useEffect(() => {
    if (property) {
      fetchAdjacentProperties();
    }
  }, [property, propertyId]);

  async function fetchAgentData() {
    try {
      const { data: { user } } = await safeGetUser();
      if (!user) return;
      const rows = await listRemoteOrCache<any>({
        name: "agents",
        remote: async () => await supabase.from("agents").select("*").eq("profile_id", user.id),
        filter: (r) => r.profile_id === user.id,
      });
      if (rows.length) setAgent(rows[0]);
    } catch (e) { console.error(e); }
  }

  async function fetchDailyStats() {
    try {
      const { data: { user } } = await safeGetUser();
      if (!user) return;

      // Estatística offline-first: o mesmo conjunto de visitas vem do cache
      // quando a rede não está disponível, mas a consulta online continua
      // limitada ao dia para não carregar todo o histórico do agente.
      const today = getOperationalDate();
      const { startIso, endIso } = operationalDateBoundsUtcIso(today);
      const rows = await listRemoteOrCache<any>({
        name: "visits",
        remote: () =>
          supabase
            .from("visits")
            .select("agent_id, status, treatment_amount, treated_deposits, tubitos_coletados, visit_date")
            .eq("agent_id", user.id)
            .in("status", ["visited", "closed", "refused", "abandoned"])
            .gte("visit_date", startIso)
            .lt("visit_date", endIso) as any,
        filter: (v) =>
          v.agent_id === user.id &&
          ["visited", "closed", "refused", "abandoned"].includes(v.status) &&
          operationalDateBR(v.visit_date) === today,
      });

      const stats = rows.reduce((acc, v) => ({
        worked: acc.worked + 1,
        treated: acc.treated + (v.treated_deposits || 0),
        larvicide: acc.larvicide + (Number(v.treatment_amount) || 0),
        tubitos: acc.tubitos + (Number(v.tubitos_coletados) || 0),
      }), { worked: 0, treated: 0, larvicide: 0, tubitos: 0 });
      setDailyStats(stats);
    } catch (e) {
      console.error(e);
    }
  }

  async function fetchData() {
    if (!propertyId) return;
    
    setActiveSession(null);
    setIsLoading(true);
    setError(null);
    try {
      // Get property details (offline-first)
      const propData = await safeSupabaseRead<any>(
        () =>
          supabase
            .from("properties")
            .select("*")
            .eq("id", propertyId as string)
            .maybeSingle() as any,
        null,
        "property",
      ).catch(async () => {
        const cached = await db.properties.get(propertyId as string);
        return cached?.data ?? null;
      });

      if (!propData) {
        // try Dexie even if no error
        const cached = await db.properties.get(propertyId as string);
        if (!cached?.data) {
          setError("Imóvel não encontrado.");
          return;
        }
        setProperty(cached.data);
      } else {
        setProperty(propData);
        try { await db.properties.put({ id: propData.id, data: propData, updatedAt: propData.updated_at }); } catch {}
      }
      const prop = propData || (await db.properties.get(propertyId as string))?.data;

      // Fetch all properties in the block for landscape table
      if (prop?.block_id) {
        const allProps = await listRemoteOrCache<any>({
          name: "properties",
          remote: () =>
            supabase
              .from("properties")
              .select("*")
              .eq("block_id", prop.block_id)
              .order("number", { ascending: true }) as any,
          filter: (p) => p.block_id === prop.block_id,
        });
        if (allProps) {
          const ordered = sortPropertiesOperational(allProps as any);
          console.log("[PROPERTY_ORDER_SOURCE]", { screen: "property.detail", file: "src/routes/_authenticated.property.$propertyId.tsx", fn: "sortPropertiesOperational" });
          setBlockProperties(ordered);
        }
      }


      // Get current active session
      const { data: { user } } = await safeGetUser();
      if (user) {
      // Resolve a jornada pelo quarteirão do imóvel e pela janela operacional.
      // Antes, esta consulta pegava apenas a jornada in_progress mais recente de
      // qualquer quarteirão. Em lançamentos retroativos, a jornada podia estar
      // pausada ou pertencer a outro quarteirão/data; ao salvar, activeSession
      // ficava nula e o app exibia "Inicie uma jornada de trabalho primeiro".
      const targetBlockId = prop?.block_id ? String(prop.block_id) : null;
      if (!targetBlockId) {
        setError("Imóvel sem quarteirão vinculado. Confira o boletim RG.");
        return;
      }
      const isWithinSessionWindow = (sessionDate: unknown) => {
        const value = String(sessionDate ?? "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
        return isOperationalDateInWindow(value, getOperationalDate(), 5, MAX_FUTURE_PRODUCTION_DAYS);
      };

      const sessionRows = await readVisitSessions(user.id, {
        name: "field_work_sessions",
        remote: () => {
          const query = supabase.from("field_work_sessions").select("*").eq("user_id", user.id);
          return (sessionId
            ? query.eq("id", sessionId)
            : query.in("status", ["in_progress", "paused"]).order("updated_at", { ascending: false })) as any;
        },
        filter: (r) => {
          const blockMatches = String(r.block_id ?? "") === targetBlockId;
          return (
            (!sessionId || r.id === sessionId) &&
            r.user_id === user.id &&
            ["in_progress", "paused"].includes(String(r.status)) &&
            blockMatches &&
            isWithinSessionWindow(r.session_date)
          );
        },
      });

      const statusRank = (s: any) => String(s?.status) === "in_progress" ? 0 : 1;
      let session = (sessionRows ?? [])
        .slice()
        .sort((a: any, b: any) => {
          const rankDiff = statusRank(a) - statusRank(b);
          if (rankDiff !== 0) return rankDiff;
          return String(b.updated_at || b.created_at || "").localeCompare(
            String(a.updated_at || a.created_at || ""),
          );
        })[0] ?? null;

      // Se o agente abriu diretamente um imóvel de uma jornada pausada
      // retroativa, retoma a mesma jornada preservando session_date, ciclo,
      // semana e quarteirão. O fluxo normal do botão "Continuar Jornada"
      // continua funcionando sem alteração.
      if (session?.status === "paused") {
        try {
          const resumed = await updateOffline("field_work_sessions", session.id, {
            status: "in_progress",
            updated_at: new Date().toISOString(),
          });
          session = { ...session, ...(resumed ?? {}), status: "in_progress" };
          await confirmJourney(session);
          console.log("[JOURNEY_AUTO_RESUMED_PROPERTY]", {
            session_id: session.id,
            session_date: session.session_date,
            block_id: session.block_id ?? null,
            block_number: session.block_number ?? null,
          });
        } catch (e: any) {
          setError(e?.message || "Não foi possível retomar a jornada.");
          return;
        }
      }
      if (!session && sessionId) {
        const failed = await db.mutations.where("table").equals("field_work_sessions")
          .filter(m => m.status === "error" && m.payload.user_id === user.id && m.payload.id === sessionId).first();
        setError(failed ? journeyFailure(failed) : "Jornada indisponível. Confira a data, o quarteirão e a sincronização.");
        return;
      }

        if (session) {
          setActiveSession(session);
          
          // Check for existing visit for this property in the current cycle
          const visitRows = await listRemoteOrCache<any>({
            name: "visits",
            remote: () =>
              supabase
                .from("visits")
                .select("id, property_id, agent_id, cycle_id, field_work_session_id, status, activity_type, has_focus, sample_collected, focus_analysis_status, tubitos_coletados, treatment_applied, treatment_amount, larvicide_unit, treated_deposits, elimination_done, elimination_amount, notes, guidance_given, is_recovered, visit_date")
                .eq("property_id", propertyId as string)
                .eq("agent_id", user.id)
                .eq("cycle_id", session.cycle_id as string)
                .order("visit_date", { ascending: false }) as any,
            filter: (v) =>
              v.property_id === propertyId &&
              v.agent_id === user.id &&
              v.cycle_id === session.cycle_id,
          });
          // Para uma jornada retroativa, a visita correta é a vinculada à
          // sessão selecionada ou à mesma Data da Produção. Não reutilizar
          // automaticamente a visita mais recente de outro dia do ciclo.
          const sessionVisits = (visitRows ?? []).filter(
            (v: any) => String(v.field_work_session_id ?? "") === String(session.id),
          );
          const dateVisits = (visitRows ?? []).filter(
            (v: any) => operationalDateBR(v.visit_date) === String(session.session_date ?? ""),
          );
          const visitCandidates = sessionVisits.length > 0 ? sessionVisits : dateVisits;
          const existingVisit = visitCandidates
            .slice()
            .sort((a: any, b: any) => String(b.visit_date || "").localeCompare(String(a.visit_date || "")))[0] ?? null;
          
          if (existingVisit) {
            setCurrentVisitId(existingVisit.id);
            setStatus(existingVisit.status);
            
            const activityMap: Record<string, string> = {
              "routine": "routine",
              "infestation_survey": "survey",
              "pending": "pending"
            };
            setActivity(activityMap[existingVisit.activity_type] || "routine");
            
            setRoutineData({
              treatment: existingVisit.treatment_applied || false,
              treatmentAmount: Number(existingVisit.treatment_amount) || 0,
              larvicideUnit: existingVisit.larvicide_unit || "gramas",
              treatedDeposits: existingVisit.treated_deposits || 0,
              elimination: existingVisit.elimination_done || false,
              eliminationAmount: existingVisit.elimination_amount || 0,
              guidance: existingVisit.guidance_given || false,
              notes: existingVisit.notes || ""
            });
            
            setSurveyData({
              hasFocus: existingVisit.has_focus || existingVisit.sample_collected || false,
              sampleCollected: existingVisit.sample_collected || existingVisit.has_focus || false,
              focusAnalysisStatus: existingVisit.focus_analysis_status ?? (existingVisit.sample_collected ? "pending" : null),
              tubitosColetados: existingVisit.tubitos_coletados || 0,
              treatment: existingVisit.activity_type === 'infestation_survey' ? (existingVisit.treatment_applied || false) : false,
              treatmentAmount: existingVisit.activity_type === 'infestation_survey' ? (Number(existingVisit.treatment_amount) || 0) : 0,
              larvicideUnit: existingVisit.activity_type === 'infestation_survey' ? (existingVisit.larvicide_unit || "gramas") : "gramas",
              treatedDeposits: existingVisit.activity_type === 'infestation_survey' ? (existingVisit.treated_deposits || 0) : 0
            });
            
            setPendingData({
              isRecovered: existingVisit.is_recovered || false,
              notes: existingVisit.notes || ""
            });
            setWasRecovered(!!existingVisit.is_recovered);

            // Load deposits (offline-first)
            const existingDeposits = await listRemoteOrCache<any>({
              name: "visit_deposits",
              remote: () =>
                supabase
                  .from("visit_deposits")
                  .select("*")
                  .eq("visit_id", existingVisit.id) as any,
              filter: (d) => d.visit_id === existingVisit.id,
            });

            
            if (existingDeposits) {
              if (!existingVisit.focus_analysis_status && existingDeposits.some(d => d.is_positive)) {
                setSurveyData(prev => ({ ...prev, focusAnalysisStatus: "positive" }));
              }
              const dbDeposits = existingDeposits.map(d => ({
                id: d.id,
                type: d.type_code,
                description: d.description,
                quantity: d.quantity,
                positive: d.is_positive,
                focusFound: d.focus_found === true || (d.focus_found == null && d.is_positive),
                treated: d.is_treated,
                eliminated: d.is_eliminated,
                selected: true
              }));
              
              // Merge with DEPOSIT_TYPES to ensure all are shown
              const merged = DEPOSIT_TYPES.map((type, index) => {
                const existing = dbDeposits.find(d => d.type === type.code);
                if (existing) return existing;
                return {
                  id: `new-${index}`,
                  type: type.code,
                  description: type.name,
                  quantity: 0,
                  positive: false,
                  focusFound: false,
                  treated: false,
                  eliminated: false,
                  selected: false
                };
              });
              
              setDeposits(merged);
            }
          }
        }
      }
    } catch (error: any) {
      console.error("Error fetching data:", error);
      setError("Falha ao carregar dados do imóvel.");
    } finally {
      setIsLoading(false);
    }
  }

  const handleEndBlock = async () => {
    if (!property?.block_id) {
      toast.error("Quarteirão não definido.");
      return;
    }
    
    try {
      // Mark current property as end
      await supabase
        .from("properties")
        .update({ is_block_end: true })
        .eq("id", propertyId);
      
      // Update block status
      // blocks só é alterável por gestores; encerramento do agente vai pela RPC segura.
      const { error: blockStatusError } = await (supabase as any).rpc("set_block_status", {
        _block_id: property.block_id,
        _status: "completed",
      });
      if (blockStatusError) throw blockStatusError;

      toast.success("Quarteirão encerrado com sucesso!");
      navigate({ to: "/rg" });
    } catch (e) {
      console.error(e);
      toast.error("Erro ao encerrar quarteirão.");
    }
  };

  // Confirmação no último imóvel: encerra o quarteirão e volta para a lista.
  const handleConfirmEndBlock = async () => {
    setEndingBlock(true);
    try {
      console.log("[BLOCK_END_CONFIRMED]", {
        property_id: propertyId,
        block_id: property?.block_id ?? null,
        block_number: property?.block_number ?? null,
      });
      await handleEndBlock();
    } finally {
      setEndingBlock(false);
      setAskEndBlock(false);
    }
  };

  const handleKeepBlockOpen = () => {
    console.log("[BLOCK_END_DECLINED]", { property_id: propertyId });
    setAskEndBlock(false);
    navigate({ to: "/field-work-list", search: { restore: undefined, ts: undefined } });
  };


  const hasCollection = () =>
    surveyData.hasFocus || surveyData.sampleCollected ||
    deposits.some((d) => d.selected && (d.focusFound || d.positive));
  const selectedDepositPayloads = () =>
    deposits.filter((d) => d.selected).map((d) => ({
      visit_id: "",
      type_code: d.type,
      description: d.description,
      quantity: d.quantity,
      is_positive: d.positive,
      focus_found: !!d.focusFound,
      is_treated: d.treated,
      is_eliminated: d.eliminated,
    }));
  // Confirmar antes de apagar a coleta: salvar fora de
  // "visitado + L. Índice" com foco/depósitos marcados destruía a
  // coleta em silêncio. Retorna true se pode prosseguir (sem coleta,
  // ou agente confirmou apagar).
  const confirmEraseCollectionIfNeeded = (nextStatus: string, nextActivity: string): boolean => {
    if (!hasCollection()) return true;
    if (nextStatus === "visited" && nextActivity === "survey") return true;
    return window.confirm(
      "⚠️ Este imóvel tem foco/depósitos coletados no L. Índice.\n\nSalvar fora de \"visitado + L. Índice\" apaga a coleta (foco e depósitos).\n\nDeseja apagar a coleta e salvar assim mesmo?",
    );
  };

  const handleStatusChange = async (newStatus: string) => {

    if (!activeSession || isUpdatingStatus || !propertyId) {
      if (!activeSession) toast.error("Jornada não encontrada para este imóvel. Volte ao Trabalho de Campo e confira o quarteirão e a data.", { action: { label: "Ver jornada", onClick: () => navigate({ to: "/field-work" }) } });
      return;
    }


    // Mesmo caminho do salvamento principal: confirmar antes de apagar
    // a coleta (antes o toque no status preservava e o Salvar apagava).
    const eraseConfirmed = hasCollection() && newStatus !== "visited"
      ? confirmEraseCollectionIfNeeded(newStatus, activity)
      : false;
    if (hasCollection() && newStatus !== "visited" && !eraseConfirmed) return;

    const previousStatus = status;
    setStatus(newStatus);
    setIsUpdatingStatus(true);

    try {
      const { data: { user } } = await safeGetUser();
      if (!user) throw new Error("Usuário não autenticado");

      const activityMap: Record<string, string> = {
        "routine": "routine",
        "survey": "infestation_survey",
        "pending": "pending"
      };

      const operationalVisitDate = getOperationalVisitDate(activeSession.session_date, "visits.insert");

      const preserveCollection = hasCollection() && !eraseConfirmed;
      const visitPayload = {
        property_id: propertyId as string,
        agent_id: user.id,
        cycle_id: activeSession.cycle_id as string,
        week_id: activeSession.week_id as string,
        field_work_session_id: activeSession.id as string,
        block_id: (property?.block_id ?? null) as string | null,
        status: newStatus as any,
        activity_type: (activityMap[activity] || "routine") as any,
        visit_date: operationalVisitDate,
        ...(preserveCollection
          ? {
              has_focus: surveyData.hasFocus || deposits.some((d) => d.selected && (d.focusFound || d.positive)),
              sample_collected: surveyData.hasFocus || surveyData.sampleCollected,
              tubitos_coletados: surveyData.tubitosColetados,
            }
          : eraseConfirmed
            ? { has_focus: false, sample_collected: false, tubitos_coletados: 0 }
            : {}),
      };

      assertProductionDate(activeSession.session_date, operationalVisitDate, "visits.insert");


      console.log("[VISIT_SAVE_START]", {
        property_id: visitPayload.property_id,
        block_number: (property as any)?.block_number,
        block_id: visitPayload.block_id,
        cycle_id: visitPayload.cycle_id,
        field_work_session_id: visitPayload.field_work_session_id,
        visit_type: visitPayload.activity_type,
        agent_id: visitPayload.agent_id,
      });
      // Caminho único de salvamento (o mesmo do botão Salvar).
      const depositsToSave = preserveCollection ? selectedDepositPayloads() : [];
      console.log("[VISIT_SAVE_CALL]", { existingId: currentVisitId, visitPayload, deposits: depositsToSave });
      const id = await saveVisitOffline(currentVisitId, visitPayload as any, depositsToSave as any, {
        allowClearDeposits: eraseConfirmed,
      });
      setCurrentVisitId(id);
      if (eraseConfirmed) {
        setSurveyData({ ...DEFAULT_SURVEY });
        setDeposits((prev) => prev.map((d) => ({ ...d, selected: false, focusFound: false, positive: false })));
      }

      toast.success("Status atualizado", {
        description: `Imóvel marcado como ${translate(newStatus)}`,
      });
    } catch (error: any) {
      console.error("Error updating status:", error);
      setStatus(previousStatus);
      toast.error("Não foi possível atualizar o status do imóvel.");
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleSave = async () => {
    if (!activeSession || !propertyId) {
      toast.error("Jornada não encontrada para este imóvel. Volte ao Trabalho de Campo e confira o quarteirão e a data.", { action: { label: "Ver jornada", onClick: () => navigate({ to: "/field-work" }) } });
      return;
    }

    if (status === 'visited' && activity === 'survey' && (surveyData.hasFocus || surveyData.sampleCollected)) {
      const collected = deposits.filter(d => d.selected && d.focusFound);
      if (!collected.length || collected.some(d => Number(d.quantity) <= 0)) { toast.error("Marque na coluna Foco os depósitos onde houve coleta e informe sua quantidade."); return; }
    }
    if (status === 'visited' && activity === 'routine' && routineData.treatment) {
      if (routineData.treatmentAmount <= 0) {
        toast.error("Informe a quantidade de larvicida utilizada.");
        return;
      }
      if (routineData.treatedDeposits <= 0) {
        toast.error("Informe a quantidade de depósitos tratados.");
        return;
      }
    }

    if (status === 'visited' && activity === 'survey' && surveyData.treatment) {
      if (surveyData.treatmentAmount <= 0) {
        toast.error("Informe a quantidade de larvicida utilizada.");
        return;
      }
      if (surveyData.treatedDeposits <= 0) {
        toast.error("Informe a quantidade de depósitos tratados.");
        return;
      }
    }

    const eraseConfirmed = hasCollection() && !(status === "visited" && activity === "survey")
      ? confirmEraseCollectionIfNeeded(status, activity)
      : false;
    if (hasCollection() && !(status === "visited" && activity === "survey") && !eraseConfirmed) return;

    setIsSaving(true);
    try {
      const { data: { user } } = await safeGetUser();
      if (!user) return;

      const activityMap: Record<string, string> = {
        "routine": "routine",
        "survey": "infestation_survey",
        "pending": "pending"
      };

      const operationalVisitDate = getOperationalVisitDate(activeSession.session_date, "visits.insert.survey");
      assertProductionDate(activeSession.session_date, operationalVisitDate, "visits.insert.survey");

      const visitPayload = {
        property_id: propertyId as string,
        agent_id: user.id,
        cycle_id: activeSession.cycle_id as string,
        week_id: activeSession.week_id as string,
        field_work_session_id: activeSession.id as string,
        block_id: (property?.block_id ?? null) as string | null,
        status: status as any,
        activity_type: (activityMap[activity] || "routine") as any,
        visit_date: operationalVisitDate,

        has_focus: (status === 'visited' && activity === 'survey')
          ? surveyData.hasFocus || deposits.some((deposit) => deposit.selected && (deposit.focusFound || deposit.positive))
          : false,
        sample_collected: (status === 'visited' && activity === 'survey') ? (surveyData.hasFocus || surveyData.sampleCollected || deposits.some((deposit) => deposit.selected && (deposit.focusFound || deposit.positive))) : false,
        tubitos_coletados: (status === 'visited' && activity === 'survey') ? surveyData.tubitosColetados : 0,
        treatment_applied: (status === 'visited' && activity === 'routine') ? routineData.treatment : (status === 'visited' && activity === 'survey') ? surveyData.treatment : false,
        treatment_amount: (status === 'visited' && activity === 'routine') ? routineData.treatmentAmount : (status === 'visited' && activity === 'survey') ? surveyData.treatmentAmount : 0,
        larvicide_unit: (status === 'visited' && activity === 'routine') ? routineData.larvicideUnit : (status === 'visited' && activity === 'survey' && surveyData.treatment) ? surveyData.larvicideUnit : null,
        treated_deposits: (status === 'visited' && activity === 'routine') ? routineData.treatedDeposits : (status === 'visited' && activity === 'survey') ? surveyData.treatedDeposits : 0,
        elimination_done: (status === 'visited' && activity === 'routine') ? routineData.elimination : false,
        elimination_amount: (status === 'visited' && activity === 'routine') ? routineData.eliminationAmount : 0,
        guidance_given: (status === 'visited' && activity === 'routine'),
        is_recovered: status === 'visited' && (activity === 'pending' ? pendingData.isRecovered : wasRecovered),
        notes: activity === 'routine' ? routineData.notes : activity === 'pending' ? pendingData.notes : ""
      };

      const selectedDeposits = (status === 'visited' && activity === 'survey')
        ? selectedDepositPayloads()
        : [];

      console.log("[VISIT_SAVE_START]", {
        property_id: visitPayload.property_id,
        block_number: (property as any)?.block_number,
        block_id: visitPayload.block_id,
        cycle_id: visitPayload.cycle_id,
        field_work_session_id: visitPayload.field_work_session_id,
        visit_type: visitPayload.activity_type,
        agent_id: visitPayload.agent_id,
      });
      console.log("[VISIT_SAVE_CALL]", { existingId: currentVisitId, visitPayload, deposits: selectedDeposits });
      const visitId = await saveVisitOffline(currentVisitId, visitPayload as any, selectedDeposits as any, {
        allowClearDeposits: eraseConfirmed,
      });
      if (eraseConfirmed) {
        setSurveyData({ ...DEFAULT_SURVEY });
        setDeposits((prev) => prev.map((d) => ({ ...d, selected: false, focusFound: false, positive: false })));
      }
      setCurrentVisitId(visitId);

      setJustSaved(true);
      setIsDirty(false);

      const offlineHint = !isOnline()
        ? "Visita salva localmente. Aguardando sincronização."
        : "Visita salva com sucesso";

      if (nextProperty) {
        toast.success(`✅ ${offlineHint}`, { description: "Carregando próximo imóvel..." });
        navigate({ to: "/property/$propertyId", params: { propertyId: nextProperty.id }, search: { sessionId: activeSession?.id ?? sessionId } });
      } else if (!navigationReady) {
        // Sem a lista do quarteirão, não é seguro declarar que este é o último
        // imóvel. A visita fica salva localmente, mas o fechamento não é aberto
        // por engano.
        toast.success(`✅ ${offlineHint}`, {
          description: "Visita salva. A lista do quarteirão ainda não está disponível offline.",
        });
      } else {
        toast.success(`✅ ${offlineHint}`, { description: "Último imóvel do quarteirão." });
        setAskEndBlock(true);
      }
    } catch (error: any) {
      toast.error("Erro ao salvar visita: " + error.message);
    } finally {
      setIsSaving(false);
    }
  };


  useEffect(() => {
    if (activity === "survey" && deposits.length === 0) {
      const initialDeposits = DEPOSIT_TYPES.map((type, index) => ({
        id: `init-${index}`,
        type: type.code,
        description: type.name,
        quantity: 0,
        positive: false,
                  focusFound: false,
        treated: false,
        eliminated: false,
        selected: false
      }));
      setDeposits(initialDeposits);
    }
  }, [activity, deposits.length]);

  const updateDeposit = (id: string | number, field: string, value: any) => {
    if (field === 'focusFound' && value) setSurveyData(prev => ({...prev, hasFocus: true, sampleCollected: true, focusAnalysisStatus: prev.focusAnalysisStatus || 'pending'}));
    setDeposits(deposits.map(d => {
      if (d.id === id) {
        const updated = { ...d, [field]: value };
        if (field === 'selected' && !value) updated.focusFound = false;
        // Auto-select if quantity > 0 or any action is checked
        if (field === 'quantity' && Number(value) > 0) updated.selected = true;
        if (['focusFound', 'positive', 'treated', 'eliminated'].includes(field) && value === true) updated.selected = true;
        return updated;
      }
      return d;
    }));
  };

  const surveySummary = deposits.reduce((acc, d) => {
    if (!d.selected) return acc;
    return {
      found: acc.found + (Number(d.quantity) || 0),
      // 1 foco = 1 unidade de depósito com foco (Σ quantity dos depósitos
      // positivos) — mesma unidade de `foci_by_type` (ver confirmed-focus.ts).
      positive: acc.positive + (d.positive ? (Number(d.quantity) || 0) : 0),
      treated: acc.treated + (d.treated ? 1 : 0),
      eliminated: acc.eliminated + (d.eliminated ? 1 : 0)
    };
  }, { found: 0, positive: 0, treated: 0, eliminated: 0 });

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-4 animate-in fade-in duration-500">
        <div className="h-12 w-12 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Sincronizando imóvel...</p>
      </div>
    );
  }

  if (error) {
  if (isLandscape) {
    return (
      <LandscapeBulletinLayout
        isLandscape={true}
        productionDate={activeSession?.session_date || getOperationalDate()}
        title={`Quarteirão ${activeSession?.block_number || "--"}`}
        subtitle={activeSession?.street_name || "--"}
        agentInfo={{
          name: agent?.name || "Agente",
          municipality: agent?.municipality || "Município",
          registrationId: agent?.registration_id || "0000",
          cycle: activeSession?.cycle_id?.substring(0, 4) || "--",
          week: activeSession?.week_id?.substring(0, 2) || "--",
          block: activeSession?.block_number || "--",
          street: activeSession?.street_name || "--"
        }}
        stats={{
          worked: dailyStats.worked,
          total: activeSession?.property_count || 45,
          closed: 0,
          refused: 0,
          focus: 0,
          treated: 0,
          treatedDeposits: routineData.treatedDeposits,
          larvicideUsed: routineData.treatmentAmount,
          eliminated: routineData.eliminationAmount,
          progress: Math.round((dailyStats.worked / (activeSession?.property_count || 45)) * 100)
        }}
      >
        <DigitalBulletinTable 
          properties={blockProperties} 
          onPropertyClick={(p) => navigate({ to: "/property/$propertyId", params: { propertyId: p.id }, search: { sessionId: activeSession?.id ?? sessionId } })}
          onStatusUpdate={() => {}}
        />
      </LandscapeBulletinLayout>
    );
  }

  return (
      <div className="flex flex-col items-center justify-center py-20 px-6 text-center gap-6">
        <div className="h-20 w-20 bg-red-50 rounded-[2rem] flex items-center justify-center">
          <AlertCircle className="h-10 w-10 text-red-500" />
        </div>
        <div className="space-y-2">
          <h3 className="text-xl font-black tracking-tighter text-slate-800">{error}</h3>
          <p className="text-sm text-slate-500 font-medium">Não foi possível carregar as informações.</p>
        </div>
        <div className="flex gap-3 w-full max-w-xs">
          <Button variant="outline" onClick={() => navigate({ to: "/field-work-list", search: { restore: undefined, ts: undefined } })} className="flex-1 h-12 rounded-2xl font-bold uppercase tracking-widest text-[10px]">
            Voltar
          </Button>
          <Button onClick={fetchData} className="flex-1 h-12 rounded-2xl font-bold uppercase tracking-widest text-[10px]">
            Tentar Novamente
          </Button>
        </div>
      </div>
    );
  }



  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700 pb-32 max-w-lg mx-auto relative">
      <GeolocationCaptureDialog
        open={geoDialogOpen}
        propertyId={(property?.id as string) || (propertyId as string)}
        actorId={userId ?? null}
        propertyLabel={property ? propertyLabel(property) : undefined}
        onClose={async (saved, coords) => {
          setGeoDialogOpen(false);
          if (!saved) return;
          fetchData();
          const blockId = (property as any)?.block_id as string | undefined;
          if (!coords) return;

          // Detecta logradouro uma única vez para reuso em property + block
          const det = await detectFromGPS(coords);
          const detectedStreet = det.street || null;

          // ─── Atualização automática do logradouro do IMÓVEL ───
          if (detectedStreet && property?.id) {
            const current = (property as any)?.street_name?.trim() || "";
            if (!current) {
              try {
                await supabase
                  .from("properties")
                  .update({ street_name: detectedStreet })
                  .eq("id", property.id);
                console.log("[ADDRESS_AUTO_UPDATE]", { propertyId: property.id, street: detectedStreet });
                toast.success(`Logradouro cadastrado: ${detectedStreet}`);
                fetchData();
              } catch (e) {
                console.warn("[ADDRESS_AUTO_UPDATE_ERROR]", e);
              }
            } else if (!isSameStreet(current, detectedStreet)) {
              const ok = window.confirm(
                `Novo logradouro encontrado.\n\nAtual: ${current}\nNovo: ${detectedStreet}\n\nDeseja atualizar?`,
              );
              if (ok) {
                try {
                  await supabase
                    .from("properties")
                    .update({ street_name: detectedStreet })
                    .eq("id", property.id);
                  console.log("[ADDRESS_UPDATE_CONFIRM]", { propertyId: property.id, from: current, to: detectedStreet });
                  toast.success(`Logradouro atualizado: ${detectedStreet}`);
                  fetchData();
                } catch (e) {
                  console.warn("[ADDRESS_UPDATE_ERROR]", e);
                }
              } else {
                console.log("[ADDRESS_UPDATE_CANCELLED]", { propertyId: property.id, kept: current, suggested: detectedStreet });
              }
            }
          }

          // ─── Fluxo CURRENT_STREET do quarteirão ───
          if (!blockId) return;
          const info = await getBlockCurrentStreet(blockId);
          if (!info) return;
          if (!info.currentStreet) {
            console.log("[CURRENT_STREET_WAITING_FIRST_VISIT]");
            setStreetPrompt({
              open: true,
              mode: "first-visit",
              info,
              coords,
              detected: detectedStreet,
            });
          } else if (detectedStreet && !isSameStreet(detectedStreet, info.currentStreet)) {
            setStreetPrompt({
              open: true,
              mode: "change-detected",
              info,
              coords,
              detected: detectedStreet,
            });
          }
        }}

      />
      <FirstVisitStreetPrompt
        open={streetPrompt.open}
        blockId={(property as any)?.block_id || ""}
        actorId={userId ?? null}
        info={streetPrompt.info}
        coords={streetPrompt.coords}
        mode={streetPrompt.mode}
        detectedStreet={streetPrompt.detected}
        onClose={(confirmed) => {
          setStreetPrompt((s) => ({ ...s, open: false }));
          if (confirmed) fetchData();
        }}
      />
      {/* Header Operational */}
      <div className="flex flex-col gap-4 bg-white p-6 rounded-[2.5rem] shadow-xl shadow-slate-200/50 border border-slate-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => { if (confirmLeaveIfDirty()) navigate({ to: "/field-work-list", search: { restore: undefined, ts: undefined } }); }} className="rounded-2xl bg-slate-50 active:scale-95 transition-all">
              <ChevronLeft className="h-6 w-6 text-slate-600" />
            </Button>
            {prevProperty && (
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => { if (confirmLeaveIfDirty()) navigate({ to: "/property/$propertyId", params: { propertyId: prevProperty.id }, search: { sessionId: activeSession?.id ?? sessionId } }); }}
                className="rounded-2xl bg-slate-50 active:scale-95 transition-all"
                title={prevProperty ? `Anterior: ${propertyLabel(prevProperty)}` : "Imóvel anterior"}
              >
                <ArrowLeft className="h-5 w-5 text-blue-500" />
              </Button>
            )}
          </div>
          <div className="flex flex-col items-center">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Identificação do Imóvel</span>
            <h2 className="text-xl sm:text-3xl font-black tracking-tight text-slate-900 text-center break-words">
              {propertyLabel(property)}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            {nextProperty && (
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => { if (confirmLeaveIfDirty()) navigate({ to: "/property/$propertyId", params: { propertyId: nextProperty.id }, search: { sessionId: activeSession?.id ?? sessionId } }); }}
                className="rounded-2xl bg-slate-50 active:scale-95 transition-all"
                title={nextProperty ? `Próximo: ${propertyLabel(nextProperty)}` : "Próximo imóvel"}
              >
                <ArrowRight className="h-5 w-5 text-blue-500" />
              </Button>
            )}
            <Badge variant="outline" className="border-emerald-500/20 text-emerald-600 bg-emerald-50 font-bold uppercase tracking-tight py-1">
              {propertyIndex ? `${propertyIndex.current}/${propertyIndex.total}` : "ATIVO"}
            </Badge>
          </div>
        </div>

        <div className="flex flex-col items-center gap-1 text-center py-2 border-y border-slate-50">
          <p className="text-lg font-black text-slate-800 tracking-tight">
            {property?.street_name || "..."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Badge variant="secondary" className="bg-slate-100 text-slate-600 rounded-lg font-bold">Quarteirão {activeSession?.block_number || property?.block_number || "--"}</Badge>

            <Badge variant="outline" className="border-slate-200 text-slate-500 rounded-lg font-bold uppercase text-[9px]">
              {translate(property?.type)}
            </Badge>
            <Badge variant="outline" className={cn(
              "rounded-lg font-bold uppercase text-[9px]",
              (property?.status === "active" || property?.status === "OPEN") ? "border-emerald-200 text-emerald-600 bg-emerald-50" : "border-slate-200 text-slate-500"
            )}>
              {translate(property?.status)}
            </Badge>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block w-full">Última visita: {property?.last_visit ? new Date(property.last_visit).toLocaleDateString() : 'Nunca'}</span>
          </div>
        </div>
      </div>

      {property && (
        <PropertyLocationSection
          property={property}
          role={userRole}
          actorId={userId ?? null}
          onUpdated={() => fetchData()}
        />
      )}

      {/* Cards Operacionais */}
      <div className="grid grid-cols-3 gap-3 px-1">
        <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm flex flex-col items-center gap-1 group active:scale-95 transition-all">
          <div className="h-10 w-10 rounded-2xl bg-emerald-50 flex items-center justify-center text-emerald-600 group-hover:bg-emerald-500 group-hover:text-white transition-colors">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <p className="text-[8px] font-black uppercase tracking-widest text-slate-400">Trabalhados</p>
          <p className="text-xl font-black text-slate-900">{dailyStats.worked}</p>
        </div>
        <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm flex flex-col items-center gap-1 group active:scale-95 transition-all">
          <div className="h-10 w-10 rounded-2xl bg-blue-50 flex items-center justify-center text-blue-600 group-hover:bg-blue-500 group-hover:text-white transition-colors">
            <Droplets className="h-5 w-5" />
          </div>
          <p className="text-[8px] font-black uppercase tracking-widest text-slate-400">Tratados</p>
          <p className="text-xl font-black text-slate-900">{dailyStats.treated}</p>
        </div>
        <div className="bg-white p-4 rounded-3xl border border-slate-100 shadow-sm flex flex-col items-center gap-1 group active:scale-95 transition-all">
          <div className="h-10 w-10 rounded-2xl bg-amber-50 flex items-center justify-center text-amber-600 group-hover:bg-amber-500 group-hover:text-white transition-colors">
            <Activity className="h-5 w-5" />
          </div>
          <p className="text-[8px] font-black uppercase tracking-widest text-slate-400">Tubitos</p>
          <p className="text-xl font-black text-slate-900">{dailyStats.tubitos}</p>
        </div>
      </div>

      <div className="space-y-6">
        <section className="bg-white p-6 rounded-[2.5rem] shadow-lg shadow-slate-200/40 border border-slate-100">
          <Label className="text-[10px] font-black uppercase tracking-widest text-slate-400 ml-1 mb-4 block text-center">Situação do Imóvel</Label>
          <div className="flex flex-wrap gap-2 justify-center">
            <button
              onClick={() => handleStatusChange("visited")}
              disabled={isUpdatingStatus}
              className={cn(
                "flex-1 min-w-[100px] h-12 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 border-2",
                status === "visited" ? "bg-emerald-500 text-white border-emerald-500 shadow-lg shadow-emerald-200" : "bg-white text-emerald-600 border-emerald-50 shadow-sm"
              )}
            >
              <CheckCircle2 className="h-4 w-4" /> Visitado
            </button>
            <button
              onClick={() => handleStatusChange("closed")}
              disabled={isUpdatingStatus}
              className={cn(
                "flex-1 min-w-[100px] h-12 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 border-2",
                status === "closed" ? "bg-yellow-500 text-white border-yellow-500 shadow-lg shadow-yellow-100" : "bg-white text-yellow-600 border-yellow-50 shadow-sm"
              )}
            >
              <Clock className="h-4 w-4" /> Fechado
            </button>
            <button
              onClick={() => handleStatusChange("refused")}
              disabled={isUpdatingStatus}
              className={cn(
                "flex-1 min-w-[100px] h-12 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 border-2",
                status === "refused" ? "bg-red-500 text-white border-red-500 shadow-lg shadow-red-100" : "bg-white text-red-600 border-red-50 shadow-sm"
              )}
            >
              <XCircle className="h-4 w-4" /> Recusado
            </button>
            <button
              onClick={() => handleStatusChange("abandoned")}
              disabled={isUpdatingStatus}
              className={cn(
                "flex-1 min-w-[100px] h-12 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all flex items-center justify-center gap-2 border-2",
                status === "abandoned" ? "bg-slate-500 text-white border-slate-500 shadow-lg shadow-slate-100" : "bg-white text-slate-600 border-slate-50 shadow-sm"
              )}
            >
              <AlertCircle className="h-4 w-4" /> Abandonado
            </button>
          </div>
        </section>

        <section className="bg-slate-900 p-6 rounded-[2.5rem] shadow-2xl">
          <Label className="text-[10px] font-black uppercase tracking-widest text-slate-500 ml-1 mb-4 block text-center">Ações Operacionais</Label>
          <Tabs value={activity} onValueChange={setActivity} className="w-full">
            <TabsList className="w-full h-14 bg-white/5 rounded-2xl p-1 gap-1 border border-white/5">
              <TabsTrigger value="routine" className="flex-1 rounded-xl font-black text-[10px] uppercase tracking-widest data-[state=active]:bg-white data-[state=active]:text-slate-900 transition-all h-full text-white/60">Rotina</TabsTrigger>
              <TabsTrigger value="survey" className="flex-1 rounded-xl font-black text-[10px] uppercase tracking-widest data-[state=active]:bg-white data-[state=active]:text-slate-900 transition-all h-full text-white/60">L. Índice</TabsTrigger>
              <TabsTrigger value="pending" className="flex-1 rounded-xl font-black text-[10px] uppercase tracking-widest data-[state=active]:bg-white data-[state=active]:text-slate-900 transition-all h-full text-white/60">Pendência</TabsTrigger>
            </TabsList>
          </Tabs>
        </section>

        {status === "visited" && (
          <div className="space-y-6 animate-in slide-in-from-top-4 duration-500">
            {activity === "routine" && (
              <section className="space-y-6">
                <Card className="border-none shadow-xl shadow-slate-200/50 rounded-[2.5rem] overflow-hidden bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-black flex items-center gap-2 text-primary uppercase tracking-wider">
                      <Activity className="h-4 w-4" /> Ações Realizadas
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <BooleanButton 
                      label="Tratamento realizado?" 
                      value={routineData.treatment} 
                      onChange={(v) => setRoutineData({...routineData, treatment: v})} 
                    />
                    {routineData.treatment && (
                      <div className="space-y-6 animate-in fade-in zoom-in-95 duration-300">
                        <div className="space-y-2">
                          <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Quantidade de larvicida utilizado</Label>
                          <Input 
                            type="number" 
                            min="0"
                            inputMode="decimal"
                            placeholder="0"
                            value={routineData.treatmentAmount === 0 ? "" : routineData.treatmentAmount} 
                            onChange={(e) => setRoutineData({...routineData, treatmentAmount: e.target.value === "" ? 0 : Math.max(0, Number(e.target.value))})}
                            className="h-14 rounded-2xl border-slate-200 font-bold text-lg focus:ring-primary bg-slate-50/50"
                          />
                        </div>

                        <div className="space-y-2">
                          <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Unidade</Label>
                          <div className="grid grid-cols-2 gap-2">
                            {["gramas", "ml", "tabletes", "sachês"].map((unit) => (
                              <Button
                                key={unit}
                                type="button"
                                variant={routineData.larvicideUnit === unit ? "default" : "outline"}
                                onClick={() => setRoutineData({...routineData, larvicideUnit: unit})}
                                className={`h-10 rounded-xl font-black text-[9px] uppercase tracking-widest transition-all ${
                                  routineData.larvicideUnit === unit 
                                    ? 'bg-primary shadow-md shadow-primary/20' 
                                    : 'border-slate-200 text-slate-500'
                                }`}
                              >
                                {unit}
                              </Button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Quantidade de depósitos tratados</Label>
                          <Input 
                            type="number" 
                            min="0"
                            inputMode="numeric"
                            placeholder="0"
                            value={routineData.treatedDeposits === 0 ? "" : routineData.treatedDeposits} 
                            onChange={(e) => setRoutineData({...routineData, treatedDeposits: e.target.value === "" ? 0 : Math.max(0, Math.floor(Number(e.target.value)))})}
                            className="h-14 rounded-2xl border-slate-200 font-bold text-lg focus:ring-primary bg-slate-50/50"
                          />
                        </div>
                      </div>
                    )}
                    
                    <BooleanButton 
                      label="Eliminação realizada?" 
                      value={routineData.elimination} 
                      onChange={(v) => setRoutineData({...routineData, elimination: v})} 
                    />
                    {routineData.elimination && (
                      <div className="space-y-2 animate-in fade-in zoom-in-95 duration-300">
                        <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Quantidade eliminada</Label>
                        <Input 
                          type="number" 
                          min="0"
                          inputMode="numeric"
                          placeholder="0"
                          value={routineData.eliminationAmount === 0 ? "" : routineData.eliminationAmount} 
                          onChange={(e) => setRoutineData({...routineData, eliminationAmount: e.target.value === "" ? 0 : Math.max(0, Number(e.target.value))})}
                          className="h-14 rounded-2xl border-slate-200 font-bold text-lg focus:ring-primary bg-slate-50/50"
                        />
                      </div>
                    )}

                    {/* Orientação removida: toda visita trabalhada já pressupõe orientação ao morador */}


                    <div className="space-y-2">
                      <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Observação</Label>
                      <Textarea 
                        placeholder="Descreva observações importantes..."
                        value={routineData.notes}
                        onChange={(e) => setRoutineData({...routineData, notes: e.target.value})}
                        className="min-h-[100px] rounded-2xl border-slate-200 focus:ring-primary p-4 resize-none bg-slate-50/50"
                      />
                    </div>
                  </CardContent>
                </Card>
              </section>
            )}

            {activity === "survey" && (
              <section className="space-y-6">
                <div className="grid grid-cols-2 gap-3">
                  <Card className="border-none shadow-xl shadow-slate-200/50 rounded-[2.5rem] bg-white overflow-hidden">
                    <CardContent className="p-6">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Encontrados</p>
                      <p className="text-3xl font-black text-primary">{surveySummary.found}</p>
                    </CardContent>
                  </Card>
                  <Card className="border-none shadow-xl shadow-slate-200/50 rounded-[2.5rem] bg-white overflow-hidden">
                    <CardContent className="p-6">
                      <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Positivos</p>
                      <p className="text-3xl font-black text-red-500">{surveySummary.positive}</p>
                    </CardContent>
                  </Card>
                </div>

                <Card className="border-none shadow-xl shadow-slate-200/50 rounded-[2.5rem] overflow-hidden bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-black flex items-center gap-2 text-primary uppercase tracking-wider">
                      <Bug className="h-4 w-4" /> Checklist de Depósitos
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-slate-50/50 border-y border-slate-100">
                            <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Tipo</th>
                            <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Qtd</th>
                            <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Foco (coleta)</th>
                            <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Trat</th>
                            <th className="p-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Elim</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {deposits.map((deposit) => (
                            <tr key={deposit.id} className={`transition-colors ${deposit.selected ? 'bg-primary/5' : ''}`}>
                              <td className="p-4">
                                <div className="flex items-center gap-3">
                                  <input 
                                    type="checkbox" 
                                    checked={deposit.selected}
                                    onChange={(e) => updateDeposit(deposit.id, 'selected', e.target.checked)}
                                    className="h-5 w-5 rounded-lg border-2 border-slate-200 text-primary focus:ring-primary transition-all cursor-pointer"
                                  />
                                  <div className="flex flex-col">
                                    <span className="text-xs font-black text-primary">{deposit.type}</span>
                                    <span className="text-[10px] font-medium text-slate-500 truncate max-w-[80px]">{deposit.description}</span>
                                  </div>
                                </div>
                              </td>
                              <td className="p-4">
                                <Input 
                                  type="number" 
                                  min="0"
                                  inputMode="numeric"
                                  placeholder="0"
                                  value={deposit.quantity === 0 ? "" : deposit.quantity}
                                  disabled={!deposit.selected}
                                  onChange={(e) => updateDeposit(deposit.id, 'quantity', e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)))}
                                  className="h-10 w-16 rounded-xl border-slate-200 font-bold text-center bg-white"
                                />
                              </td>
                              <td className="p-4 text-center">
                                <button
                                  type="button" disabled={!!surveyData.focusAnalysisStatus && surveyData.focusAnalysisStatus !== "pending"}
                                  title="Marcar depósito onde o agente encontrou foco e coletou material"
                                  onClick={() => updateDeposit(deposit.id, 'focusFound', !deposit.focusFound)}
                                  className={`h-8 w-8 rounded-lg flex items-center justify-center mx-auto transition-all ${
                                    deposit.focusFound ? 'bg-orange-600 text-white shadow-lg shadow-orange-100' : 'bg-slate-100 text-slate-400'
                                  }`}
                                >
                                  {deposit.focusFound && <CheckCircle2 className="h-4 w-4" />}
                                </button>
                                {deposit.positive && (
                                  <span className="mt-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-black uppercase tracking-wide text-emerald-700">
                                    Positivo (lab.)
                                  </span>
                                )}
                              </td>
                              <td className="p-4 text-center">
                                <button
                                  onClick={() => updateDeposit(deposit.id, 'treated', !deposit.treated)}
                                  disabled={!deposit.selected}
                                  className={`h-8 w-8 rounded-lg flex items-center justify-center mx-auto transition-all ${
                                    deposit.treated ? 'bg-blue-500 text-white shadow-lg shadow-blue-100' : 'bg-slate-100 text-slate-400'
                                  }`}
                                >
                                  {deposit.treated && <Droplets className="h-4 w-4" />}
                                </button>
                              </td>
                              <td className="p-4 text-center">
                                <button
                                  onClick={() => updateDeposit(deposit.id, 'eliminated', !deposit.eliminated)}
                                  disabled={!deposit.selected}
                                  className={`h-8 w-8 rounded-lg flex items-center justify-center mx-auto transition-all ${
                                    deposit.eliminated ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-100' : 'bg-slate-100 text-slate-400'
                                  }`}
                                >
                                  {deposit.eliminated && <Trash2 className="h-4 w-4" />}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-none shadow-xl shadow-slate-200/50 rounded-[2.5rem] overflow-hidden bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-black flex items-center gap-2 text-primary uppercase tracking-wider">
                      <FileText className="h-4 w-4" /> Informações Adicionais
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <BooleanButton
                      label="Foco identificado na visita?"
                      value={surveyData.hasFocus}
                      disabled={["positive", "negative", "inconclusive"].includes(surveyData.focusAnalysisStatus ?? "")}
                      onChange={(v) => { setSurveyData(prev => ({...prev, hasFocus: v, sampleCollected: v, focusAnalysisStatus: v ? (prev.focusAnalysisStatus || "pending") : null})); if (!v) setDeposits(prev => prev.map(d => ({...d, focusFound: false, positive: false}))); }}
                    />
                    {["positive", "negative", "inconclusive"].includes(surveyData.focusAnalysisStatus ?? "") && (
                      <p className="text-xs text-amber-800">Resultado do laboratório já lançado para esta coleta — o foco não pode ser desmarcado aqui. Correção é pelo supervisor/coordenador em Amostras e resultados.</p>
                    )}
                    <p className="text-xs text-blue-800">Foco encontrado significa coleta realizada. Marque também a coluna Foco nos depósitos coletados. Ao salvar, ficará aguardando resultado em Minhas amostras e, após sincronizar, para o supervisor.</p>
                    {(surveyData.hasFocus || deposits.some((deposit) => deposit.selected && (deposit.focusFound || deposit.positive))) && surveyData.sampleCollected && (
                      <div className="space-y-2 rounded-2xl border border-blue-100 bg-blue-50 p-4">
                        <Label className="text-[10px] font-black uppercase tracking-widest text-blue-700">Resultado da análise</Label>
                        <select disabled aria-label="Resultado da análise do foco"
                          value={surveyData.focusAnalysisStatus || "pending"}
                          onChange={(e) => setSurveyData(prev => ({ ...prev, focusAnalysisStatus: e.target.value }))}
                          className="h-11 w-full rounded-xl border border-blue-200 bg-white px-3 text-sm font-semibold text-slate-800">
                          <option value="pending">Aguardando análise</option>
                          <option value="positive">Positivo</option>
                          <option value="negative">Negativo</option>
                          <option value="inconclusive">Inconclusivo</option>
                        </select>
                        <p className="text-xs text-blue-800">O supervisor confirma o resultado em Amostras e resultados após receber a análise do laboratório.</p>
                      </div>
                    )}

                    {surveyData.sampleCollected && (
                      <div className="space-y-3 p-4 bg-amber-50 rounded-2xl border border-amber-100 animate-in fade-in zoom-in duration-300">
                        <Label className="text-[10px] font-black uppercase tracking-widest text-amber-600 ml-1">
                          Quantidade de tubitos coletados
                        </Label>
                        <Input 
                          type="number"
                          inputMode="numeric"
                          min="1"
                          placeholder="0"
                          autoFocus
                          value={surveyData.tubitosColetados === 0 ? "" : surveyData.tubitosColetados}
                          onChange={(e) => setSurveyData({...surveyData, tubitosColetados: e.target.value === "" ? 0 : Math.max(0, Number(e.target.value))})}
                          className="h-14 rounded-xl border-amber-200 bg-white text-xl font-black text-center focus:ring-amber-500"
                        />
                        <p className="text-[9px] font-bold text-amber-500 text-center uppercase tracking-tighter">
                          Total acumulado hoje: {dailyStats.tubitos + (surveyData.tubitosColetados || 0)} tubitos
                        </p>
                      </div>
                    )}

                    <BooleanButton 
                      label="Tratamento realizado?" 
                      value={surveyData.treatment} 
                      onChange={(v) => setSurveyData({...surveyData, treatment: v})} 
                    />
                    {surveyData.treatment && (
                      <div className="space-y-6 animate-in fade-in zoom-in-95 duration-300">
                        <div className="space-y-2">
                          <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Quantidade de larvicida utilizado</Label>
                          <Input 
                            type="number" 
                            min="0"
                            inputMode="decimal"
                            placeholder="0"
                            value={surveyData.treatmentAmount === 0 ? "" : surveyData.treatmentAmount} 
                            onChange={(e) => setSurveyData({...surveyData, treatmentAmount: e.target.value === "" ? 0 : Math.max(0, Number(e.target.value))})}
                            className="h-14 rounded-2xl border-slate-200 font-bold text-lg focus:ring-primary bg-slate-50/50"
                          />
                        </div>

                        <div className="space-y-2">
                          <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Unidade</Label>
                          <div className="grid grid-cols-2 gap-2">
                            {["gramas", "ml", "tabletes", "sachês"].map((unit) => (
                              <Button
                                key={unit}
                                type="button"
                                variant={surveyData.larvicideUnit === unit ? "default" : "outline"}
                                onClick={() => setSurveyData({...surveyData, larvicideUnit: unit})}
                                className={`h-10 rounded-xl font-black text-[9px] uppercase tracking-widest transition-all ${
                                  surveyData.larvicideUnit === unit 
                                    ? 'bg-primary shadow-md shadow-primary/20' 
                                    : 'border-slate-200 text-slate-500'
                                }`}
                              >
                                {unit}
                              </Button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Quantidade de depósitos tratados</Label>
                          <Input 
                            type="number" 
                            min="0"
                            inputMode="numeric"
                            placeholder="0"
                            value={surveyData.treatedDeposits === 0 ? "" : surveyData.treatedDeposits} 
                            onChange={(e) => setSurveyData({...surveyData, treatedDeposits: e.target.value === "" ? 0 : Math.max(0, Math.floor(Number(e.target.value)))})}
                            className="h-14 rounded-2xl border-slate-200 font-bold text-lg focus:ring-primary bg-slate-50/50"
                          />
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </section>
            )}

            {activity === "pending" && (
              <section className="space-y-6">
                <Card className="border-none shadow-xl shadow-slate-200/50 rounded-[2.5rem] overflow-hidden bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm font-black flex items-center gap-2 text-primary uppercase tracking-wider">
                      <ShieldCheck className="h-4 w-4" /> Pendência
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-6">
                    <BooleanButton 
                      label="Imóvel recuperado?" 
                      value={pendingData.isRecovered} 
                      onChange={(v) => setPendingData({...pendingData, isRecovered: v})} 
                    />
                    <div className="space-y-2">
                      <Label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">Observação</Label>
                      <Textarea 
                        placeholder="Detalhes sobre a pendência..."
                        value={pendingData.notes}
                        onChange={(e) => setPendingData({...pendingData, notes: e.target.value})}
                        className="min-h-[100px] rounded-2xl border-slate-200 focus:ring-primary p-4 resize-none bg-slate-50/50"
                      />
                    </div>
                  </CardContent>
                </Card>
              </section>
            )}
          </div>
        )}

      </div>

      {/* Fixed Footer: Next Property */}
      <div className="fixed bottom-0 left-0 right-0 z-50 bg-white border-t border-slate-100 px-3 sm:px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)] shadow-[0_-8px_30px_rgba(0,0,0,0.04)]">
        <div className="mx-auto w-full max-w-3xl flex flex-col gap-2">
          {/* Linha 1: Navegação + Concluir */}
          <div className="flex items-center gap-2 w-full min-w-0">
            {prevProperty && (
              <Button
                variant="outline"
                size="icon"
                onClick={() => { if (confirmLeaveIfDirty()) navigate({ to: "/property/$propertyId", params: { propertyId: prevProperty.id }, search: { sessionId: activeSession?.id ?? sessionId } }); }}
                className="h-12 w-12 shrink-0 rounded-xl border-slate-200 bg-slate-50 text-slate-500"
                title={prevProperty ? `Anterior: ${propertyLabel(prevProperty)}` : "Imóvel anterior"}
              >
                <ArrowLeft className="h-4 w-4" />
              </Button>
            )}

            <div className="flex flex-col items-center justify-center shrink-0 px-1 leading-none">
              <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">
                {nextProperty ? `Próximo: ${propertyLabel(nextProperty)}` : "Fim"}
              </span>
              <span className="text-lg font-black text-slate-900">{nextProperty?.number || "--"}</span>
            </div>

            {nextProperty && (
              <Button
                variant="outline"
                size="icon"
                onClick={() => { if (confirmLeaveIfDirty()) navigate({ to: "/property/$propertyId", params: { propertyId: nextProperty.id }, search: { sessionId: activeSession?.id ?? sessionId } }); }}
                className="h-12 w-12 shrink-0 rounded-xl border-slate-200 bg-slate-50 text-slate-600"
                title={nextProperty ? `Próximo: ${propertyLabel(nextProperty)}` : "Próximo imóvel"}
              >
                <ArrowRight className="h-4 w-4" />
              </Button>
            )}

            <Button
              onClick={handleSave}
              disabled={isSaving}
              className="flex-1 min-w-0 h-12 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-black px-3 sm:px-6 shadow-lg shadow-emerald-200 active:scale-95 transition-all gap-2 text-xs sm:text-sm truncate"
            >
              <span className="truncate">{isSaving ? "SALVANDO..." : "CONCLUIR VISITA"}</span>
              {!isSaving && <CheckCircle2 className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />}
            </Button>
          </div>

          {/* Linha 2: Ações secundárias */}
          <div className="flex items-center justify-between gap-2 w-full">
            <button
              onClick={() => {
                if (!confirmLeaveIfDirty()) return;
                const ok = window.confirm(
                  "Encerrar este quarteirão? Todos os imóveis serão marcados como concluídos. Essa ação não pode ser desfeita por aqui.",
                );
                if (ok) handleEndBlock();
              }}
              className="flex-1 min-w-0 text-[10px] font-black text-red-500 hover:text-red-600 transition-colors uppercase tracking-widest py-1 flex items-center justify-center gap-1 truncate"
            >
              <AlertCircle className="h-3 w-3 shrink-0" />
              <span className="truncate">Encerrar Quarteirão</span>
            </button>
            <span className="h-4 w-px bg-slate-200 shrink-0" />
            <div className="flex-1 min-w-0 flex items-center justify-center">
              <DailyWorkCloser />
            </div>
            <span className="h-4 w-px bg-slate-200 shrink-0" />
            <button
              onClick={() => { if (confirmLeaveIfDirty()) navigate({ to: "/dashboard" }); }}
              className="flex-1 min-w-0 text-[10px] font-black text-slate-400 hover:text-primary transition-colors uppercase tracking-widest py-1 truncate"
            >
              Tela Inicial
            </button>
          </div>
        </div>
      </div>

      <EndBlockDialog
        open={askEndBlock}
        working={endingBlock}
        blockNumber={property?.block_number ?? null}
        total={propertyIndex?.total ?? null}
        onConfirm={handleConfirmEndBlock}
        onDecline={handleKeepBlockOpen}
      />
    </div>
  );
}

function EndBlockDialog({
  open, working, blockNumber, total, onConfirm, onDecline,
}: {
  open: boolean;
  working: boolean;
  blockNumber: string | null;
  total: number | null;
  onConfirm: () => void;
  onDecline: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !working) onDecline(); }}>
      <DialogContent className="sm:max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            Encerrar o quarteirão?
          </DialogTitle>
          <DialogDescription>
            Você concluiu a visita do último imóvel
            {blockNumber ? ` do quarteirão ${blockNumber}` : ""}
            {total ? ` (${total} imóveis)` : ""}. Deseja encerrar o quarteirão agora?
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
          <Button
            onClick={onConfirm}
            disabled={working}
            className="w-full h-12 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black"
          >
            {working ? "ENCERRANDO..." : "SIM, ENCERRAR QUARTEIRÃO"}
          </Button>
          <Button
            variant="outline"
            onClick={onDecline}
            disabled={working}
            className="w-full h-11 rounded-2xl font-black text-[11px] uppercase tracking-widest"
          >
            Não, continuar depois
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
