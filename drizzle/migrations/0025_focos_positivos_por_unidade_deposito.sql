-- 0025_focos_positivos_por_unidade_deposito.sql
-- Contagem de focos por UNIDADE de depósito (regra de domínio, Gustavo
-- 08/12/2026, 17:30): 1 foco = 1 unidade de depósito com foco. Uma
-- residência/visita pode ter MAIS DE UM foco — um por depósito com foco
-- (ex.: foco no depósito C e no A1 = 2 focos na mesma visita; 2 depósitos
-- tipo B com foco = 2 focos).
--
-- Problema: `positive_foci` (daily_work_records) contava VISITAS com >= 1
-- depósito positivo (COUNT de visitas), enquanto `foci_by_type` já somava
-- QUANTIDADES de depósitos positivos — ou seja, `positive_foci` != soma de
-- `foci_by_type`. Uma casa com C + A1 positivos no mesmo dia valia "1 foco
-- positivo". O app já contava `focusCount` por visita no fechamento
-- (DailyWorkCloser) e em vários outros módulos; a correção do app usa os
-- helpers canônicos `countConfirmedFoci` / `countPendingFoci`
-- (`src/lib/confirmed-focus.ts`).
--
-- Mudança (só a definição de `positive_foci`; o resto é idêntico a 0012/0015):
-- - `record_focus_result` (redefinição da 0015): refresh passa a gravar
--   `positive_foci` = SUM(quantity) dos depósitos positivos do dia — igual
--   ao total de `foci_by_type`. `properties_positive` continua sendo imóveis
--   DISTINTOS com foco confirmado.
-- - `keep_confirmed_daily_focus` (redefinição da 0012): o trigger que impede
--   um resumo enfileirado de sobrescrever os indicadores confirmados passa a
--   recalcular `positive_foci` com a mesma soma por unidade.
-- - Backfill das DWRs existentes com a nova regra, no mesmo padrão da 0024
--   (só linhas existentes, só quando difere, nunca criar diária; dias sem
--   visita não tocados). Dias cujo valor antigo já era 1 visita = 1 foco
--   não mudam; dias com visita de 2+ depósitos positivos passam a somar as
--   unidades.
--
-- ATENÇÃO: o arquivo no repositório não aplica sozinho — esta migration
-- precisa ser aplicada no banco de produção (Lovable/Supabase) após o merge.

-- Parte 1: redefinir o refresh de `record_focus_result` (cópia integral da
-- 0015, com apenas a linha de `positive_foci` alterada).
CREATE OR REPLACE FUNCTION private.record_focus_result(p_visit uuid,p_status text,p_positive uuid[],p_reference text,p_analysis_date date,p_reason text,p_version integer,p_request uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE old_context text; v public.visits%ROWTYPE; old_status text; role_name text; next_version integer; old_request public.focus_result_history%ROWTYPE;
BEGIN
 SELECT * INTO v FROM public.visits WHERE id=p_visit FOR UPDATE;
 IF NOT FOUND OR NOT private.focus_access(v.agent_id,true) THEN RAISE EXCEPTION 'Coleta fora da sua equipe ou acesso somente para consulta'; END IF;
 SELECT * INTO old_request FROM public.focus_result_history WHERE request_id=p_request;
 IF FOUND THEN
   IF old_request.visit_id <> p_visit OR old_request.actor_id <> auth.uid() THEN RAISE EXCEPTION 'Solicitação inválida'; END IF;
   RETURN old_request.version;
 END IF;
 IF NOT (coalesce(v.sample_collected,false) OR coalesce(v.has_focus,false)) THEN RAISE EXCEPTION 'Visita sem coleta registrada'; END IF;
 IF p_status IS NULL OR p_status NOT IN ('positive','negative','inconclusive') THEN RAISE EXCEPTION 'Resultado inválido'; END IF;
 IF p_version IS DISTINCT FROM v.focus_result_version THEN RAISE EXCEPTION 'Resultado atualizado por outra pessoa. Atualize a lista'; END IF;
 IF p_analysis_date IS NULL OR p_analysis_date < (v.visit_date AT TIME ZONE 'America/Sao_Paulo')::date OR p_analysis_date > (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN RAISE EXCEPTION 'Data da análise inválida'; END IF;
 IF length(trim(coalesce(p_reference,''))) < 2 OR length(p_reference)>200 OR length(coalesce(p_reason,''))>2000 THEN RAISE EXCEPTION 'Informe a referência do laboratório'; END IF;
 old_status := coalesce(v.focus_analysis_status, CASE WHEN EXISTS(SELECT 1 FROM public.visit_deposits d WHERE d.visit_id=p_visit AND d.is_positive) THEN 'positive' ELSE 'pending' END);
 role_name := public.get_user_role(auth.uid());
 IF old_status <> 'pending' THEN
   IF role_name NOT IN ('coordenador','admin_master') THEN RAISE EXCEPTION 'Correção de resultado requer coordenador ou administrador'; END IF;
   IF length(trim(coalesce(p_reason,''))) < 5 THEN RAISE EXCEPTION 'Informe a justificativa da correção'; END IF;
 END IF;
 -- A previously confirmed legacy positive is evidence of collection; preserve it during correction.
 UPDATE public.visit_deposits SET focus_found=true WHERE visit_id=p_visit AND focus_found IS NULL AND is_positive;
 p_positive := coalesce(p_positive,'{}'::uuid[]);
 IF p_status='positive' AND cardinality(p_positive)=0 THEN RAISE EXCEPTION 'Selecione os depósitos positivos'; END IF;
 IF p_status <> 'positive' AND cardinality(p_positive)>0 THEN RAISE EXCEPTION 'Resultado não positivo não admite depósitos positivos'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_positive) x WHERE NOT EXISTS(SELECT 1 FROM public.visit_deposits d WHERE d.id=x AND d.visit_id=p_visit AND (d.focus_found IS TRUE OR (d.focus_found IS NULL AND d.is_positive)))) THEN RAISE EXCEPTION 'Depósito não pertence à coleta marcada com foco'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.visit_deposits d WHERE d.visit_id=p_visit AND (d.focus_found IS TRUE OR (d.focus_found IS NULL AND d.is_positive))) THEN RAISE EXCEPTION 'Identifique os depósitos coletados antes de lançar resultado'; END IF;
 old_context := current_setting('vetor.focus_result_visit',true);
 PERFORM set_config('vetor.focus_result_visit',p_visit::text,true);
 next_version := v.focus_result_version+1;
 UPDATE public.visit_deposits SET is_positive=(id=ANY(p_positive)) WHERE visit_id=p_visit;
 UPDATE public.visits SET sample_collected=true,has_focus=CASE WHEN p_status='positive' THEN true ELSE has_focus END,focus_analysis_status=p_status,focus_result_version=next_version WHERE id=p_visit;
 PERFORM set_config('vetor.focus_result_visit',coalesce(old_context,''),true);
 INSERT INTO public.focus_result_history(request_id,visit_id,actor_id,previous_status,result_status,positive_deposit_ids,laboratory_reference,analysis_date,reason,version)
 VALUES(p_request,p_visit,auth.uid(),old_status,p_status,p_positive,trim(p_reference),p_analysis_date,trim(coalesce(p_reason,'')),next_version);
 -- Refresh only confirmed-focus indicators of existing daily records; never create a new work day.
 -- positive_foci = SUM(quantity) dos depósitos positivos do dia (1 foco = 1
 -- unidade de depósito com foco), igual ao total de foci_by_type.
 UPDATE public.daily_work_records r SET
   samples_collected=(SELECT count(*) FROM public.visits x WHERE x.agent_id=v.agent_id AND x.cycle_id IS NOT DISTINCT FROM v.cycle_id AND (x.visit_date AT TIME ZONE 'America/Sao_Paulo')::date=r.work_date AND (x.sample_collected OR x.has_focus)),
   properties_positive=(SELECT count(DISTINCT x.property_id) FROM public.visits x WHERE x.agent_id=v.agent_id AND x.cycle_id IS NOT DISTINCT FROM v.cycle_id AND (x.visit_date AT TIME ZONE 'America/Sao_Paulo')::date=r.work_date AND EXISTS(SELECT 1 FROM public.visit_deposits d WHERE d.visit_id=x.id AND d.is_positive)),
   positive_foci=(SELECT coalesce(sum(d.quantity),0) FROM public.visits x JOIN public.visit_deposits d ON d.visit_id=x.id WHERE x.agent_id=v.agent_id AND x.cycle_id IS NOT DISTINCT FROM v.cycle_id AND (x.visit_date AT TIME ZONE 'America/Sao_Paulo')::date=r.work_date AND d.is_positive),
   foci_by_type=coalesce((SELECT jsonb_object_agg(code,qty) FROM (SELECT lower(d.type_code) code,sum(d.quantity) qty FROM public.visits x JOIN public.visit_deposits d ON d.visit_id=x.id WHERE x.agent_id=v.agent_id AND x.cycle_id IS NOT DISTINCT FROM v.cycle_id AND (x.visit_date AT TIME ZONE 'America/Sao_Paulo')::date=r.work_date AND d.is_positive GROUP BY lower(d.type_code)) totals),'{}'::jsonb)
 WHERE r.agent_id=v.agent_id AND r.cycle_id IS NOT DISTINCT FROM v.cycle_id AND r.work_date=(v.visit_date AT TIME ZONE 'America/Sao_Paulo')::date;
 RETURN next_version;
END;
$$;
REVOKE ALL ON FUNCTION private.record_focus_result(uuid,text,uuid[],text,date,text,integer,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION private.record_focus_result(uuid,text,uuid[],text,date,text,integer,uuid) TO authenticated;

-- Parte 2: redefinir o trigger `keep_confirmed_daily_focus` (cópia integral
-- da 0012, com apenas o SELECT de `positive_foci` alterado para a soma por
-- unidade). O trigger em si já existe e continua apontando para a função.
CREATE OR REPLACE FUNCTION private.keep_confirmed_daily_focus() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.visits x WHERE x.agent_id=NEW.agent_id AND x.cycle_id IS NOT DISTINCT FROM NEW.cycle_id AND (x.visit_date AT TIME ZONE 'America/Sao_Paulo')::date=NEW.work_date AND x.focus_result_version>0) THEN
   SELECT count(DISTINCT x.property_id), coalesce(sum(d.quantity),0) INTO NEW.properties_positive,NEW.positive_foci
   FROM public.visits x JOIN public.visit_deposits d ON d.visit_id=x.id
   WHERE x.agent_id=NEW.agent_id AND x.cycle_id IS NOT DISTINCT FROM NEW.cycle_id AND (x.visit_date AT TIME ZONE 'America/Sao_Paulo')::date=NEW.work_date AND d.is_positive;
   SELECT coalesce(jsonb_object_agg(code,qty),'{}'::jsonb) INTO NEW.foci_by_type FROM (
     SELECT lower(d.type_code) code,sum(d.quantity) qty FROM public.visits x JOIN public.visit_deposits d ON d.visit_id=x.id
     WHERE x.agent_id=NEW.agent_id AND x.cycle_id IS NOT DISTINCT FROM NEW.cycle_id AND (x.visit_date AT TIME ZONE 'America/Sao_Paulo')::date=NEW.work_date AND d.is_positive GROUP BY lower(d.type_code)
   ) totals;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION private.keep_confirmed_daily_focus() FROM PUBLIC,anon,authenticated;

-- Parte 3: backfill das DWRs existentes com a nova regra (mesmo padrão da
-- 0024: só linhas existentes, só quando difere, nunca criar diária).
-- Parte 3a: dias com pelo menos um foco confirmado → recalcula os 3 campos.
WITH focus_days AS (
  SELECT
    v.agent_id,
    v.cycle_id,
    (v.visit_date AT TIME ZONE 'America/Sao_Paulo')::date AS work_date,
    coalesce(sum(d.quantity), 0) AS positive_foci,
    count(DISTINCT v.property_id) AS properties_positive
  FROM public.visits v
  JOIN public.visit_deposits d ON d.visit_id = v.id AND d.is_positive
  GROUP BY v.agent_id, v.cycle_id, (v.visit_date AT TIME ZONE 'America/Sao_Paulo')::date
),
focus_types AS (
  SELECT agent_id, cycle_id, work_date, jsonb_object_agg(code, qty) AS foci_by_type
  FROM (
    SELECT
      y.agent_id,
      y.cycle_id,
      (y.visit_date AT TIME ZONE 'America/Sao_Paulo')::date AS work_date,
      lower(d.type_code) AS code,
      sum(d.quantity) AS qty
    FROM public.visits y
    JOIN public.visit_deposits d ON d.visit_id = y.id
    WHERE d.is_positive
    GROUP BY y.agent_id, y.cycle_id, (y.visit_date AT TIME ZONE 'America/Sao_Paulo')::date, lower(d.type_code)
  ) totals
  GROUP BY agent_id, cycle_id, work_date
)
UPDATE public.daily_work_records r
SET positive_foci = fd.positive_foci,
    properties_positive = fd.properties_positive,
    foci_by_type = coalesce(ft.foci_by_type, '{}'::jsonb),
    updated_at = now()
FROM focus_days fd
LEFT JOIN focus_types ft
  ON ft.agent_id = fd.agent_id
  AND ft.cycle_id IS NOT DISTINCT FROM fd.cycle_id
  AND ft.work_date = fd.work_date
WHERE r.agent_id = fd.agent_id
  AND r.cycle_id IS NOT DISTINCT FROM fd.cycle_id
  AND r.work_date = fd.work_date
  AND (r.positive_foci IS DISTINCT FROM fd.positive_foci
    OR r.properties_positive IS DISTINCT FROM fd.properties_positive
    OR r.foci_by_type IS DISTINCT FROM coalesce(ft.foci_by_type, '{}'::jsonb));

-- Parte 3b: dias com visitas mas nenhum foco confirmado → zera os indicadores.
UPDATE public.daily_work_records r
SET positive_foci = 0,
    properties_positive = 0,
    foci_by_type = '{}'::jsonb,
    updated_at = now()
WHERE EXISTS (
  SELECT 1 FROM public.visits v
  WHERE v.agent_id = r.agent_id
    AND v.cycle_id IS NOT DISTINCT FROM r.cycle_id
    AND (v.visit_date AT TIME ZONE 'America/Sao_Paulo')::date = r.work_date
)
AND NOT EXISTS (
  SELECT 1 FROM public.visits v
  WHERE v.agent_id = r.agent_id
    AND v.cycle_id IS NOT DISTINCT FROM r.cycle_id
    AND (v.visit_date AT TIME ZONE 'America/Sao_Paulo')::date = r.work_date
    AND EXISTS (SELECT 1 FROM public.visit_deposits d WHERE d.visit_id = v.id AND d.is_positive)
)
AND (r.positive_foci IS DISTINCT FROM 0
  OR r.properties_positive IS DISTINCT FROM 0
  OR r.foci_by_type IS DISTINCT FROM '{}'::jsonb);

NOTIFY pgrst, 'reload schema';
