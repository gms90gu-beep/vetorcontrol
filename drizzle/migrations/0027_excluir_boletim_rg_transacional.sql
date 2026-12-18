-- 0027_excluir_boletim_rg_transacional.sql
-- Exclusão de boletim do RG de forma transacional (análise total
-- 18/12/2026, seção do agente).
--
-- Problema: a tela /rg desvinculava os imóveis (properties.boletim_id =
-- null) e só depois excluía o boletim, em duas chamadas separadas. Se a
-- segunda falhasse, os imóveis ficavam órfãos e sumiam do /field-work;
-- delete com 0 linhas ainda mostrava "Boletim excluído".
--
-- Mudança: RPC única delete_boletim_rg que, numa transação só:
--   1. trava e confere o boletim (dono ou coordenador/admin_master);
--   2. conta a produção vinculada (visitas dos imóveis do boletim) e,
--      sem confirmação explícita, devolve needs_confirmation SEM alterar
--      nada — a tela avisa e só então chama de novo confirmando;
--   3. desvincula os imóveis e exclui o boletim conferindo as linhas
--      afetadas (delete precisa atingir exatamente 1 linha, senão a
--      transação inteira volta atrás — nenhum imóvel fica órfão).
--
-- ATENÇÃO: o arquivo no repositório não aplica sozinho — esta migration
-- precisa ser aplicada no banco de produção pelo chat do Lovable após o
-- merge (depois das 0024/0025). Sem ela, a tela mostra erro pedindo a
-- aplicação, sem voltar ao caminho antigo não-transacional.

CREATE OR REPLACE FUNCTION public.delete_boletim_rg(
  p_boletim_id uuid,
  p_confirm_production boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_boletim public.boletins_rg%ROWTYPE;
  v_role text;
  v_production_visits integer;
  v_unlinked integer;
  v_deleted integer;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Usuário não autenticado';
  END IF;

  SELECT * INTO v_boletim
  FROM public.boletins_rg
  WHERE id = p_boletim_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Boletim não encontrado';
  END IF;

  v_role := public.get_user_role(auth.uid());
  IF v_boletim.agent_id <> auth.uid()
     AND coalesce(v_role, '') NOT IN ('coordenador', 'admin_master') THEN
    RAISE EXCEPTION 'Sem permissão para excluir este boletim';
  END IF;

  SELECT count(*) INTO v_production_visits
  FROM public.visits v
  JOIN public.properties p ON p.id = v.property_id
  WHERE p.boletim_id = p_boletim_id;

  IF v_production_visits > 0 AND NOT coalesce(p_confirm_production, false) THEN
    RETURN jsonb_build_object(
      'deleted', false,
      'needs_confirmation', true,
      'production_visits', v_production_visits
    );
  END IF;

  UPDATE public.properties
  SET boletim_id = NULL
  WHERE boletim_id = p_boletim_id;
  GET DIAGNOSTICS v_unlinked = ROW_COUNT;

  DELETE FROM public.boletins_rg
  WHERE id = p_boletim_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;

  IF v_deleted <> 1 THEN
    RAISE EXCEPTION 'Exclusão do boletim não atingiu exatamente 1 linha (atingiu %)', v_deleted;
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'needs_confirmation', false,
    'production_visits', v_production_visits,
    'properties_unlinked', v_unlinked
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_boletim_rg(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_boletim_rg(uuid, boolean) TO authenticated;
