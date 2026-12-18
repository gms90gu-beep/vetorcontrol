import { createFileRoute, redirect } from "@tanstack/react-router";
import { safeGetUser } from "@/lib/offline/safe-auth";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { SupervisionDashboard } from "@/components/supervision/SupervisionDashboard";
import { OperationalDashboard } from "@/components/supervision/OperationalDashboard";
import { AgentProductionRanking } from "@/components/supervision/AgentProductionRanking";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getCachedUserRole } from "@/lib/offline/role-cache";

type SupervisionTab = "equipe" | "operacional" | "producao";

export const Route = createFileRoute("/_authenticated/supervision")({
  validateSearch: (search: Record<string, unknown>): { tab?: SupervisionTab } => {
    const tab = String(search?.tab ?? "");
    return tab === "operacional" || tab === "producao" || tab === "equipe"
      ? { tab: tab as SupervisionTab }
      : {};
  },
  beforeLoad: async () => {
    if (typeof window === "undefined") return;
    const { data: userData } = await safeGetUser();
    if (!userData.user) throw redirect({ to: "/login" });
    const role = await getCachedUserRole(userData.user.id);
    if (!role || !["supervisor", "coordenador", "admin_master"].includes(role)) {
      throw redirect({ to: "/dashboard" });
    }
  },
  component: SupervisionPage,
});

function SupervisionPage() {
  const { online } = useSyncStatus();
  const { tab } = Route.useSearch();
  const navigate = Route.useNavigate();
  const activeTab: SupervisionTab = tab ?? "equipe";

  // Offline: supervisão SOMENTE LEITURA a partir do snapshot gravado no
  // último acesso online (aba Equipe). Operacional/Produção buscam no
  // servidor e ficam desabilitadas; nenhuma escrita é feita offline.
  const visibleTab: SupervisionTab = online ? activeTab : "equipe";
  return (
    <div className="w-full h-full pb-20">
      <Tabs
        value={visibleTab}
        onValueChange={(v) => navigate({ search: { tab: v as SupervisionTab }, replace: true })}
        className="w-full"
      >
        <div className="px-4 pt-4 bg-auth-background">
          <TabsList className="grid grid-cols-3 w-full bg-white/5 border border-white/10">
            <TabsTrigger value="equipe" className="text-xs data-[state=active]:bg-white data-[state=active]:text-slate-900 text-white/70">
              Equipe
            </TabsTrigger>
            <TabsTrigger disabled={!online} value="operacional" className="text-xs data-[state=active]:bg-white data-[state=active]:text-slate-900 text-white/70">
              Operacional
            </TabsTrigger>
            <TabsTrigger disabled={!online} value="producao" className="text-xs data-[state=active]:bg-white data-[state=active]:text-slate-900 text-white/70">
              Produção (DWR)
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="equipe" className="mt-0">
          <SupervisionDashboard readOnly={!online} />
        </TabsContent>
        <TabsContent value="operacional" className="mt-0 px-4 py-5 bg-background min-h-screen">
          <OperationalDashboard />
        </TabsContent>
        <TabsContent value="producao" className="mt-0 px-4 py-5 bg-background min-h-screen">
          <AgentProductionRanking />
        </TabsContent>
      </Tabs>
    </div>
  );
}
