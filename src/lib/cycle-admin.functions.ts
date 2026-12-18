import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { z } from "zod";
import { assertMasterRole } from "@/lib/admin-policy";

/**
 * Finaliza o ciclo e inicia o próximo na MESMA transação (RPC
 * finish_cycle_and_start_next, migration 0026): bloqueia com jornadas
 * abertas/análises pendentes listadas, reaproveita ou cria o próximo ciclo
 * (com semanas) e garante um único ciclo 'in_progress'.
 *
 * A RPC roda com o cliente do usuário (auth.uid() = admin) e valida papel e
 * conta ativa no banco. Sem a migration aplicada, nada é finalizado — a UI
 * não promete mais um próximo ciclo que não existe.
 */
export const finishCycle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { cycleId: string }) => z.object({ cycleId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: allowed, error: roleError } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin_master" });
    if (roleError) throw new Error(roleError.message);
    assertMasterRole(allowed ? "admin_master" : "");

    const { data: result, error } = await (supabase as any).rpc("finish_cycle_and_start_next", {
      p_cycle: data.cycleId,
    });
    if (error) {
      if (["PGRST202", "42883", "42P01"].includes(error.code)) {
        throw new Error("Finalizar iniciando o próximo ciclo ainda aguarda a migration 0026 no banco (aplicar pelo chat do Lovable). Nenhum ciclo foi alterado.");
      }
      throw new Error(error.message);
    }
    return {
      success: true,
      alreadyFinished: Boolean(result?.already_finished),
      nextCycleName: (result?.next_name as string | undefined) ?? null,
      nextCycleCreated: Boolean(result?.next_created),
    };
  });
