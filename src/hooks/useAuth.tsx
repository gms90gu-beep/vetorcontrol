import { bindOfflineAccount, db as offlineStore } from "@/lib/offline/db";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { clearLocalSession, getLocalSession, getPersistedSupabaseSession } from "@/lib/auth";
import { getCachedUserRole } from "@/lib/offline/role-cache";
import { safeFetch } from "@/lib/offline/safe-fetch";

type AppRole = "admin_master" | "coordenador" | "supervisor" | "agente" | string;

type AuthContextValue = {
  session: Session | null;
  user: User | null;
  role: AppRole | null;
  isReady: boolean;
  isLoading: boolean;
  isRoleLoading: boolean;
  refreshSession: () => Promise<Session | null>;
  refreshRole: () => Promise<AppRole | null>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function isNetErr(e: any) {
  const msg = String(e?.message || e || "");
  return /Failed to fetch|NetworkError|fetch failed|AuthRetryableFetchError/i.test(msg) || e?.name === "AuthRetryableFetchError";
}

async function getLocalAuthState() {
  const persisted = getPersistedSupabaseSession();
  if (persisted?.user) {
    return { session: persisted, user: persisted.user };
  }

  const local = await getLocalSession();
  if (!local || local.expiresAt <= Date.now() - 60_000) {
    return { session: null, user: null };
  }

  // Mantém o boot offline mesmo quando o ambiente ainda não tem Supabase
  // configurado. O token local só será usado para sincronizar quando a rede
  // e as variáveis de ambiente estiverem disponíveis.
  const user = {
    id: local.userId,
    email: local.email,
    aud: "authenticated",
    role: "authenticated",
    app_metadata: {},
    user_metadata: {},
    created_at: new Date(local.createdAt).toISOString(),
  } as User;
  const session = {
    access_token: local.accessToken,
    refresh_token: local.refreshToken,
    expires_at: Math.floor(local.expiresAt / 1000),
    expires_in: Math.max(0, Math.floor((local.expiresAt - Date.now()) / 1000)),
    token_type: "bearer",
    user,
  } as Session;

  return { session, user };
}

async function getVerifiedAuthState() {
  console.debug("[Auth] Restaurando sessão persistida...");
  let sessionData: any = null;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) console.error("[Auth] Erro ao restaurar sessão:", error);
    sessionData = data;
  } catch (e) {
    console.warn("[Auth] getSession falhou:", e);
    const fallback = await getLocalAuthState();
    if (fallback.user) {
      console.log("[OFFLINE] useAuth — sessão local mantida após falha do Supabase");
      return fallback;
    }
  }

  if (!sessionData?.session) {
    const fallback = await getLocalAuthState();
    if (fallback.user) {
      console.log("[OFFLINE] useAuth — sessão local restaurada");
      return fallback;
    }
    console.debug("[Auth] Nenhuma sessão persistida encontrada.");
    return { session: null, user: null };
  }

  // CRÍTICO offline: se já temos sessão local, usar o user dela.
  // getUser() faz rede e quebra offline → derruba sessão e expulsa para /login.
  const sessionUser = sessionData.session.user ?? null;
  const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
  if (!online) {
    console.log("[OFFLINE] useAuth — usando user da sessão local (sem rede)");
    return { session: sessionData.session, user: sessionUser };
  }

  try {
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData?.user) {
      if (isNetErr(userError)) {
        console.log("[OFFLINE] useAuth — getUser falhou por rede, mantendo sessão local");
        return { session: sessionData.session, user: sessionUser };
      }
      console.warn("[Auth] Sessão encontrada, mas o usuário não foi validado:", userError);
      return { session: null, user: null };
    }
    console.debug("[Auth] Sessão validada para:", userData.user.email ?? userData.user.id);
    return { session: sessionData.session, user: userData.user };
  } catch (e) {
    if (isNetErr(e)) {
      console.log("[OFFLINE] useAuth — getUser exception por rede, mantendo sessão local");
      return { session: sessionData.session, user: sessionUser };
    }
    console.warn("[Auth] getUser falhou:", e);
    return { session: null, user: null };
  }
}

async function getRoleForUser(userId: string) {
  console.debug("[Auth Role] Buscando role (offline-first) para:", userId);
  try {
    const role = await getCachedUserRole(userId);
    console.debug("[Auth Role] Role encontrado:", role);
    return role;
  } catch (error) {
    console.error("[Auth Role] Erro ao buscar role:", error);
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const lastAuthUserIdRef = useRef<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [role, setRole] = useState<AppRole | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isRoleLoading, setIsRoleLoading] = useState(false);

  const selectAccount = useCallback((id: string | null) => {
    if (offlineStore.owner === id) return;
    const previous = offlineStore.owner;
    bindOfflineAccount(id);
    queryClient.clear();
    if (previous && id && typeof window !== "undefined") window.location.reload();
    const store = offlineStore;
    if (id) void import("@/lib/offline/legacy-account")
      .then(m => m.recoverOwnQueue(store))
      .catch(() => console.warn("Fila anterior preservada para recuperação."))
      .then(async () => {
        const sync = await import("@/lib/offline/sync");
        if (store === offlineStore) sync.bootSyncEngine();
      });
  }, [queryClient]);

  const refreshSession = useCallback(async () => {
    setIsReady(false);
    const nextAuthState = await getVerifiedAuthState();
    setSession(nextAuthState.session);
    selectAccount(nextAuthState.user?.id ?? null);
    setUser(nextAuthState.user);
    setIsReady(true);
    return nextAuthState.session;
  }, []);

  const refreshRole = useCallback(async () => {
    if (!user?.id) {
      setRole(null);
      return null;
    }

    setIsRoleLoading(true);
    const nextRole = await getRoleForUser(user.id);
    setRole(nextRole);
    setIsRoleLoading(false);
    return nextRole;
  }, [user?.id]);

  const signOut = useCallback(async () => {
    console.debug("[Auth] Encerrando sessão...");
    try {
      await supabase.auth.signOut();
    } catch (e) {
      console.warn("[Auth] logout remoto indisponível:", (e as any)?.message || e);
    }
    try {
      await fetch("/api/public/auth-login", { method: "DELETE", credentials: "same-origin" });
    } catch {}
    await clearLocalSession().catch(() => {});
    setSession(null);
    selectAccount(null);
    setUser(null);
    setRole(null);
    setIsReady(true);
  }, []);

  useEffect(() => {
    let isMounted = true;
    // Versionamento de eventos: cada SIGNED_IN/SIGNED_OUT/USER_UPDATED incrementa.
    // A restauração inicial (getSession) só aplica seu resultado se nenhum evento
    // de identidade ocorreu depois dela — evita que o boot sobrescreva um login
    // recém-realizado (causa do "entra e volta para o login").
    let authEventVersion = 0;

    // 1) Listener instalado ANTES da restauração inicial.
    let subscription: { unsubscribe: () => void } | null = null;
    try {
      const {
        data: { subscription: nextSubscription },
      } = supabase.auth.onAuthStateChange((event, nextSession) => {
      console.debug("[Auth] Evento de autenticação:", event, nextSession?.user?.email ?? "sem usuário");
      if (!isMounted) return;

      const nextUser = nextSession?.user ?? null;
      const previousUserId = lastAuthUserIdRef.current;
      const nextUserId = nextUser?.id ?? null;

      // INITIAL_SESSION não deve liberar os guards antes da restauração local
      // terminar (offline pode ter sessão no Dexie sem sessão no Supabase).
      if (event === "INITIAL_SESSION") {
        if (nextSession) {
          setSession(nextSession);
          selectAccount(nextUser?.id ?? null);
          setUser(nextUser);
          lastAuthUserIdRef.current = nextUserId;
          import("@/lib/auth").then((m) => m.saveSessionLocally(nextSession as any)).catch(() => {});
        }
        return;
      }

      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        authEventVersion += 1;
      }

      setSession(nextSession);
      selectAccount(nextUser?.id ?? null);
      setUser(nextUser);
      lastAuthUserIdRef.current = nextUserId;
      setIsReady(true);
      if (nextSession) {
        import("@/lib/auth").then((m) => m.saveSessionLocally(nextSession as any)).catch(() => {});
      }


      if (!nextUser) {
        setRole(null);
        setIsRoleLoading(false);
      }

      if (previousUserId !== nextUserId) {
        router.invalidate();
        queryClient.invalidateQueries();
      }

      // [AUTOHEAL_AGENT] garante que todo usuário logado tem agent (no-op offline)
      if (nextUser && event === "SIGNED_IN") {
        safeFetch(
          async () => {
            const { data, error } = await supabase.rpc("autoheal_agent", { _user_id: nextUser.id });
            if (error) throw error;
            if (data) console.debug("[AUTOHEAL_AGENT] agent_id=", data, "profile_id=", nextUser.id);
            return data;
          },
          async () => {
            console.log("[AUTOHEAL_AGENT] adiado (offline)");
            return null;
          },
          { label: "autoheal_agent" },
        ).catch((e) => console.warn("[AUTOHEAL_AGENT] falhou:", (e as any)?.message));
      }

      });
      subscription = nextSubscription;
    } catch (e) {
      // Sem configuração, o app continua em modo offline com a sessão local.
      console.warn("[Auth] Listener Supabase indisponível:", (e as any)?.message || e);
    }

    // 2) Restauração inicial (rede + Dexie). Só aplica se nenhum evento de
    //    identidade (SIGNED_IN/SIGNED_OUT) ocorreu enquanto ela estava em voo.
    const versionAtStart = authEventVersion;
    getVerifiedAuthState()
      .then((nextAuthState) => {
        if (!isMounted) return;
        if (authEventVersion !== versionAtStart) {
          console.debug("[Auth] Restauração inicial ignorada — evento de auth mais recente");
          setIsReady(true);
          return;
        }
        setSession(nextAuthState.session);
        selectAccount(nextAuthState.user?.id ?? null);
        setUser(nextAuthState.user);
        lastAuthUserIdRef.current = nextAuthState.user?.id ?? null;
        setIsReady(true);
        console.log("[BOOT_SESSION]", { hasUser: !!nextAuthState.user });
        // Espelha sessão Supabase → Dexie para boot offline futuro
        if (nextAuthState.session) {
          import("@/lib/auth").then((m) => m.saveSessionLocally(nextAuthState.session as any)).catch(() => {});
        }
      })
      .catch(() => {
        if (isMounted) setIsReady(true);
      });

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, [queryClient, router]);

  useEffect(() => {
    if (!isReady) return;

    if (!user?.id) {
      setRole(null);
      setIsRoleLoading(false);
      return;
    }

    let isActive = true;
    setIsRoleLoading(true);

    getRoleForUser(user.id)
      .then((nextRole) => {
        if (isActive) setRole(nextRole);
      })
      .finally(() => {
        if (isActive) setIsRoleLoading(false);
      });

    return () => {
      isActive = false;
    };
  }, [isReady, user?.id]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      user,
      role,
      isReady,
      isLoading: !isReady || isRoleLoading,
      isRoleLoading,
      refreshSession,
      refreshRole,
      signOut,
    }),
    [session, user, role, isReady, isRoleLoading, refreshSession, refreshRole, signOut],
  );

  return <AuthContext.Provider key={user?.id ?? "guest"} value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth deve ser usado dentro de AuthProvider");
  }

  return context;
}