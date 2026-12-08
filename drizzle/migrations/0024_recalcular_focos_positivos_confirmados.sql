-- 0024_recalcular_focos_positivos_confirmados.sql
-- Backfill dos indicadores de foco positivo em daily_work_records (regra de
-- domínio, Gustavo 08/12/2026): um foco só conta como positivo depois que o
-- supervisor lança o resultado do laboratório.
--
-- Problema: até o fechamento ser corrigido no app, `positive_foci`,
-- `properties_positive` e `foci_by_type` eram gravados a partir de `has_focus`
-- (foco apenas ENCONTRADO). Dias sem nenhum resultado lançado ficaram com
-- focos "em análise" contados como positivos.
--
-- Por que o backfill alcança só parte do histórico:
-- - Dias em que algum resultado foi lançado já foram corrigidos na hora pelo
--   RPC `record_focus_result` (migration 0012), que recalcula esses 3 campos
--   nas DWRs existentes; e o trigger `keep_confirmed_daily_focus` (0012)
--   impede que um resumo enfileirado sobrescreva os indicadores confirmados.
-- - Dias sem resultado lançado nunca passaram por essa correção — são o alvo
--   deste backfill.
--
-- Regra aplicada (idêntica à do RPC/trigger, migration 0012):
-- positivo = visita com depósito `is_positive = true`, agrupada por
-- (agent_id, cycle_id, data operacional America/Sao_Paulo). Visita com
-- `focus_analysis_status = 'positive'` sempre tem depósito positivo vinculado
-- (o RPC exige `p_positive` não vazio), então o critério é equivalente ao
-- critério canônico do app (`src/lib/confirmed-focus.ts`).
--
-- Comportamento:
-- - Atualiza SOMENTE linhas existentes (nunca cria diária) e SOMENTE quando o
--   valor recalculado difere do gravado (reexecutar é no-op).
-- - Parte 1: dias com pelo menos um foco confirmado → recalcula os 3 campos.
-- - Parte 2: dias com visitas mas nenhum foco confirmado → zera os 3 campos.
-- - Diárias sem nenhuma visita no dia NÃO são tocadas (órfãs — fora do escopo;
--   revisar separadamente se existirem).

-- Parte 1: dias com foco confirmado.
WITH focus_days AS (
  SELECT
    v.agent_id,
    v.cycle_id,
    (v.visit_date AT TIME ZONE 'America/Sao_Paulo')::date AS work_date,
    count(*) AS positive_foci,
    count(DISTINCT v.property_id) AS properties_positive
  FROM public.visits v
  WHERE EXISTS (SELECT 1 FROM public.visit_deposits d WHERE d.visit_id = v.id AND d.is_positive)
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

-- Parte 2: dias com visitas mas nenhum foco confirmado → zera os indicadores.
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
