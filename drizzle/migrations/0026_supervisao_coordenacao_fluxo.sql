-- 0026 — Fluxo supervisão/coordenação (análise total 18/12/2026, PR 3).
-- Aplicar pelo chat do Lovable ANTES de publicar o app deste PR.
-- Conteúdo:
--   1) Agente órfão (sem supervisor válido): fila "sem supervisor" para
--      coordenador/admin, com ação de vincular (list/link abaixo) e
--      focus_access alinhado (coordenador enxerga e lança resultado do órfão).
--   2) get_coordinator_data: aceita role legado 'agent' e órfão por
--      supervisor desativado/inexistente (o cliente continua filtrando o
--      escopo de equipe só por vínculos explícitos).
--   3) Finalizar ciclo iniciando o próximo na mesma transação, bloqueando
--      com pendências listadas e impedindo vários ciclos 'in_progress'.
-- Sem backfill de produção; a única normalização é rebaixar ciclos
-- 'in_progress' excedentes para 'not_started' (mantém o de início mais
-- recente) para poder criar o índice único parcial.

-- ── 1) Agente órfão ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.is_orphan_agent(p_agent uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles a
    WHERE a.id = p_agent
      AND a.role::text IN ('agente', 'agent')
      AND (
        a.supervisor_id IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM public.profiles s
          WHERE s.id = a.supervisor_id
            AND s.role::text = 'supervisor'
            AND s.is_active IS NOT FALSE
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION private.is_orphan_agent(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_orphan_agent(uuid) TO authenticated;

-- focus_access: coordenador também acessa (leitura e escrita) amostras de
-- agente órfão, para a fila "sem supervisor" não ficar sem responsável.
-- Admin já tinha acesso total; supervisor continua só com a própria equipe.
CREATE OR REPLACE FUNCTION private.focus_access(p_agent uuid, p_write boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM public.profiles actor WHERE actor.id=auth.uid() AND actor.is_active IS TRUE) AND (
   (NOT p_write AND auth.uid() = p_agent)
   OR public.get_user_role(auth.uid()) = 'admin_master'
   OR (public.get_user_role(auth.uid()) = 'coordenador' AND private.is_orphan_agent(p_agent))
   OR EXISTS (
     SELECT 1 FROM public.profiles a LEFT JOIN public.profiles s ON s.id = a.supervisor_id
     WHERE a.id = p_agent AND (
       (public.get_user_role(auth.uid()) = 'supervisor' AND a.supervisor_id = auth.uid())
       OR (public.get_user_role(auth.uid()) = 'coordenador' AND
           (a.coordinator_id = auth.uid() OR s.coordinator_id = auth.uid()))
     )
   )
 );
$$;
REVOKE ALL ON FUNCTION private.focus_access(uuid,boolean) FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.focus_access(uuid,boolean) TO authenticated;

-- Fila "sem supervisor": amostras pendentes de agentes órfãos, mais antigas
-- primeiro, só para coordenador/admin. Mesmo formato de linha de
-- list_focus_samples_v2 para reaproveitar o formulário de resultado.
CREATE OR REPLACE FUNCTION private.list_orphan_focus_samples()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb; actor_role text;
BEGIN
  actor_role := public.get_user_role(auth.uid());
  IF auth.uid() IS NULL OR actor_role NOT IN ('coordenador', 'admin_master')
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active IS TRUE) THEN
    RAISE EXCEPTION 'Fila sem supervisor é restrita a coordenador e administrador';
  END IF;
  WITH base AS MATERIALIZED (
    SELECT v.id, v.visit_date, jsonb_build_object(
      'id',v.id,'visit_date',v.visit_date,'agent_id',v.agent_id,'agent_name',a.full_name,
      'cycle_id',v.cycle_id,'cycle_name',c.name,'property_number',p.number,
      'street',p.street_name,'block_number',p.block_number,'tubes',v.tubitos_coletados,
      'version',v.focus_result_version,'status','pending','orphan',true,
      'deposits',coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'type_code',d.type_code,'quantity',d.quantity,'positive',d.is_positive) ORDER BY d.type_code) FROM public.visit_deposits d WHERE d.visit_id=v.id AND (d.focus_found IS TRUE OR (d.focus_found IS NULL AND d.is_positive))),'[]'::jsonb),
      'needs_focus_identification',NOT EXISTS(SELECT 1 FROM public.visit_deposits d WHERE d.visit_id=v.id AND (d.focus_found IS TRUE OR (d.focus_found IS NULL AND d.is_positive))),
      'inspected_deposits',coalesce((SELECT jsonb_agg(jsonb_build_object('id',d.id,'type_code',d.type_code,'quantity',d.quantity) ORDER BY d.type_code) FROM public.visit_deposits d WHERE d.visit_id=v.id),'[]'::jsonb),
      'history',coalesce((SELECT jsonb_agg(jsonb_build_object('status',h.result_status,'analysis_date',h.analysis_date,'reference',h.laboratory_reference,'reason',h.reason,'actor',actor.full_name,'recorded_at',h.recorded_at,'positive_deposit_ids',h.positive_deposit_ids) ORDER BY h.version DESC) FROM public.focus_result_history h LEFT JOIN public.profiles actor ON actor.id=h.actor_id WHERE h.visit_id=v.id),'[]'::jsonb),
      'can_record',private.focus_access(v.agent_id,true),
      'can_correct',private.focus_access(v.agent_id,true)
    ) row_data
    FROM public.visits v
    JOIN public.profiles a ON a.id = v.agent_id
    LEFT JOIN public.properties p ON p.id = v.property_id
    LEFT JOIN public.cycles c ON c.id = v.cycle_id
    WHERE (v.sample_collected = true OR v.has_focus = true)
      AND private.is_orphan_agent(v.agent_id)
      AND coalesce(v.focus_analysis_status,
            CASE WHEN EXISTS (SELECT 1 FROM public.visit_deposits d WHERE d.visit_id = v.id AND d.is_positive)
                 THEN 'positive' ELSE 'pending' END) = 'pending'
  )
  SELECT jsonb_build_object(
    'samples', coalesce((SELECT jsonb_agg(row_data ORDER BY visit_date ASC, id)
                          FROM (SELECT * FROM base ORDER BY visit_date ASC, id LIMIT 100) page), '[]'::jsonb),
    'total', (SELECT count(*) FROM base),
    'supervisors', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) ORDER BY s.full_name, s.id)
      FROM public.profiles s
      WHERE s.role::text = 'supervisor' AND s.is_active IS NOT FALSE
        AND (actor_role = 'admin_master' OR s.coordinator_id = auth.uid() OR s.coordinator_id IS NULL)
    ), '[]'::jsonb)
  ) INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION private.list_orphan_focus_samples() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.list_orphan_focus_samples() TO authenticated;
CREATE OR REPLACE FUNCTION public.list_orphan_focus_samples()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$ SELECT private.list_orphan_focus_samples(); $$;
REVOKE ALL ON FUNCTION public.list_orphan_focus_samples() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_orphan_focus_samples() TO authenticated;

-- Vincular agente órfão a um supervisor (coordenador: supervisor da sua área
-- ou ainda sem coordenador, que passa a ser vinculado a ele; admin: qualquer).
CREATE OR REPLACE FUNCTION private.link_orphan_agent(p_agent uuid, p_supervisor uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor_role text; agent_row public.profiles%ROWTYPE; supervisor_row public.profiles%ROWTYPE;
BEGIN
  actor_role := public.get_user_role(auth.uid());
  IF auth.uid() IS NULL OR actor_role NOT IN ('coordenador', 'admin_master')
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active IS TRUE) THEN
    RAISE EXCEPTION 'Vincular agente órfão é restrito a coordenador e administrador';
  END IF;
  SELECT * INTO agent_row FROM public.profiles WHERE id = p_agent FOR UPDATE;
  IF NOT FOUND OR NOT private.is_orphan_agent(p_agent) THEN
    RAISE EXCEPTION 'Agente não está sem supervisor (atualize a fila)';
  END IF;
  SELECT * INTO supervisor_row FROM public.profiles WHERE id = p_supervisor FOR UPDATE;
  IF NOT FOUND OR supervisor_row.role::text <> 'supervisor' OR supervisor_row.is_active IS FALSE THEN
    RAISE EXCEPTION 'Supervisor inválido ou desativado';
  END IF;
  IF actor_role = 'coordenador'
     AND supervisor_row.coordinator_id IS NOT NULL
     AND supervisor_row.coordinator_id <> auth.uid() THEN
    RAISE EXCEPTION 'Supervisor pertence a outra coordenação';
  END IF;
  IF actor_role = 'coordenador' AND supervisor_row.coordinator_id IS NULL THEN
    UPDATE public.profiles SET coordinator_id = auth.uid() WHERE id = p_supervisor;
    supervisor_row.coordinator_id := auth.uid();
  END IF;
  UPDATE public.profiles
     SET supervisor_id = p_supervisor,
         coordinator_id = coalesce(supervisor_row.coordinator_id, coordinator_id)
   WHERE id = p_agent;
  INSERT INTO public.audit_log (actor_id, actor_email, target_id, action, entity, metadata)
  SELECT auth.uid(), actor.email, p_agent, 'link_orphan_agent', 'profile',
         jsonb_build_object('previous_supervisor_id', agent_row.supervisor_id,
                            'supervisor_id', p_supervisor,
                            'supervisor_name', supervisor_row.full_name,
                            'agent_name', agent_row.full_name)
    FROM public.profiles actor WHERE actor.id = auth.uid();
  RETURN jsonb_build_object('agent_id', p_agent, 'supervisor_id', p_supervisor);
END;
$$;
REVOKE ALL ON FUNCTION private.link_orphan_agent(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.link_orphan_agent(uuid,uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.link_orphan_agent(p_agent uuid, p_supervisor uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.link_orphan_agent(p_agent, p_supervisor); $$;
REVOKE ALL ON FUNCTION public.link_orphan_agent(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.link_orphan_agent(uuid,uuid) TO authenticated;

-- ── 2) get_coordinator_data alinhado ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.get_coordinator_data(p_user_id uuid)
RETURNS TABLE (
  id uuid,
  full_name text,
  email text,
  role text,
  supervisor_id uuid,
  coordinator_id uuid,
  is_active boolean,
  city text,
  registration_number text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> p_user_id THEN
    RETURN;
  END IF;

  IF public.get_user_role(p_user_id) = 'admin_master' THEN
    RETURN QUERY
    SELECT p.id, p.full_name, p.email, p.role::text, p.supervisor_id, p.coordinator_id, p.is_active, p.city, p.registration_number
    FROM public.profiles p;
    RETURN;
  END IF;

  IF public.get_user_role(p_user_id) = 'coordenador' THEN
    RETURN QUERY
    SELECT p.id, p.full_name, p.email, p.role::text, p.supervisor_id, p.coordinator_id, p.is_active, p.city, p.registration_number
    FROM public.profiles p
    WHERE p.id = p_user_id
       OR (p.role::text = 'supervisor' AND (p.coordinator_id = p_user_id OR p.coordinator_id IS NULL))
       OR (
         p.role::text IN ('agente', 'agent')
         AND (
           p.coordinator_id = p_user_id
           OR p.supervisor_id IN (
             SELECT s.id FROM public.profiles s
             WHERE s.role::text = 'supervisor' AND (s.coordinator_id = p_user_id OR s.coordinator_id IS NULL)
           )
           OR private.is_orphan_agent(p.id)
         )
       );
    RETURN;
  END IF;

  RETURN;
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_coordinator_data(uuid) TO authenticated;

-- ── 3) Finalizar ciclo iniciando o próximo ──────────────────────────────────
-- Um único ciclo 'in_progress': rebaixa excedentes (mantém início mais
-- recente) e trava com índice único parcial.
UPDATE public.cycles c
   SET status = 'not_started'
 WHERE c.status = 'in_progress'
   AND c.id <> (
     SELECT id FROM public.cycles
      WHERE status = 'in_progress'
      ORDER BY start_date DESC, created_at DESC, id
      LIMIT 1
   );
CREATE UNIQUE INDEX IF NOT EXISTS cycles_single_in_progress
  ON public.cycles (status) WHERE status = 'in_progress';

CREATE OR REPLACE FUNCTION private.finish_cycle_and_start_next(p_cycle uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  current_row public.cycles%ROWTYPE;
  next_row public.cycles%ROWTYPE;
  open_sessions integer;
  pending_analyses integer;
  next_number integer;
  next_year integer;
  next_start date;
  next_end date;
  created boolean := false;
  demoted jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.get_user_role(auth.uid()) <> 'admin_master'
     OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active IS TRUE) THEN
    RAISE EXCEPTION 'Finalizar ciclo é restrito ao administrador master';
  END IF;

  SELECT * INTO current_row FROM public.cycles WHERE id = p_cycle FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Ciclo não encontrado'; END IF;
  IF current_row.status = 'finished' THEN
    RETURN jsonb_build_object('already_finished', true, 'finished_id', current_row.id);
  END IF;

  SELECT count(*) INTO open_sessions
    FROM public.field_work_sessions
   WHERE cycle_id = p_cycle AND status IN ('active', 'in_progress', 'paused');
  SELECT count(*) INTO pending_analyses
    FROM public.visits v
   WHERE v.cycle_id = p_cycle
     AND (v.sample_collected = true OR v.has_focus = true)
     AND coalesce(v.focus_analysis_status,
           CASE WHEN EXISTS (SELECT 1 FROM public.visit_deposits d WHERE d.visit_id = v.id AND d.is_positive)
                THEN 'positive' ELSE 'pending' END) = 'pending';
  IF open_sessions > 0 OR pending_analyses > 0 THEN
    RAISE EXCEPTION 'Ciclo não finalizado: % jornada(s) aberta(s) e % análise(s) pendente(s) neste ciclo. Encerre as jornadas e lance os resultados antes de finalizar.',
      open_sessions, pending_analyses;
  END IF;

  -- Próximo ciclo: 6 por ano (seed de 60 dias); duração derivada do atual.
  IF coalesce(current_row."number", 0) >= 6 THEN
    next_number := 1;
    next_year := coalesce(current_row."year", extract(year FROM current_row.end_date)::integer) + 1;
  ELSE
    next_number := coalesce(current_row."number", 0) + 1;
    next_year := coalesce(current_row."year", extract(year FROM current_row.end_date)::integer);
  END IF;
  next_start := current_row.end_date + 1;
  next_end := next_start + (current_row.end_date - current_row.start_date);

  UPDATE public.cycles SET status = 'finished' WHERE id = p_cycle;

  -- Reaproveita o próximo já cadastrado (não concluído); senão cria.
  SELECT * INTO next_row FROM public.cycles
   WHERE "number" = next_number AND "year" = next_year AND status <> 'finished' AND id <> p_cycle
   ORDER BY start_date, id LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.cycles (name, "number", "year", start_date, end_date, status)
    VALUES ('Ciclo ' || next_number, next_number, next_year, next_start, next_end, 'not_started')
    RETURNING * INTO next_row;
    created := true;
    -- Semanas: copia a estrutura do ciclo atual deslocada; sem semanas
    -- cadastradas, gera 4 blocos iguais (padrão do seed).
    IF EXISTS (SELECT 1 FROM public.weeks WHERE cycle_id = p_cycle) THEN
      INSERT INTO public.weeks (cycle_id, "number", start_date, end_date)
      SELECT next_row.id, w."number",
             w.start_date + (next_start - current_row.start_date),
             w.end_date + (next_start - current_row.start_date)
        FROM public.weeks w WHERE w.cycle_id = p_cycle;
    ELSE
      INSERT INTO public.weeks (cycle_id, "number", start_date, end_date)
      SELECT next_row.id, j,
             next_start + ((next_end - next_start + 1) * (j - 1) / 4),
             next_start + ((next_end - next_start + 1) * j / 4) - 1
        FROM generate_series(1, 4) AS j;
    END IF;
  END IF;

  -- Nenhum outro ciclo pode continuar 'atual'.
  WITH demoted_rows AS (
    UPDATE public.cycles SET status = 'not_started'
     WHERE status = 'in_progress' AND id <> next_row.id
    RETURNING id
  )
  SELECT coalesce(jsonb_agg(id), '[]'::jsonb) INTO demoted FROM demoted_rows;

  UPDATE public.cycles SET status = 'in_progress' WHERE id = next_row.id;
  SELECT * INTO next_row FROM public.cycles WHERE id = next_row.id;

  INSERT INTO public.audit_log (actor_id, actor_email, target_id, action, entity, metadata)
  SELECT auth.uid(), actor.email, p_cycle, 'finish_cycle', 'cycle',
         jsonb_build_object('previous_status', current_row.status,
                            'name', current_row.name,
                            'next_cycle_id', next_row.id,
                            'next_cycle_name', next_row.name,
                            'next_cycle_created', created,
                            'demoted_in_progress', demoted)
    FROM public.profiles actor WHERE actor.id = auth.uid();

  RETURN jsonb_build_object(
    'already_finished', false,
    'finished_id', current_row.id,
    'finished_name', current_row.name,
    'next_id', next_row.id,
    'next_name', next_row.name,
    'next_number', next_row."number",
    'next_year', next_row."year",
    'next_start_date', next_row.start_date,
    'next_end_date', next_row.end_date,
    'next_created', created,
    'demoted_in_progress', demoted
  );
END;
$$;
REVOKE ALL ON FUNCTION private.finish_cycle_and_start_next(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.finish_cycle_and_start_next(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.finish_cycle_and_start_next(p_cycle uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$ SELECT private.finish_cycle_and_start_next(p_cycle); $$;
REVOKE ALL ON FUNCTION public.finish_cycle_and_start_next(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finish_cycle_and_start_next(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
