CREATE INDEX IF NOT EXISTS idx_boletins_rg_agent_block_not_null
  ON public.boletins_rg (agent_id, block_id)
  WHERE block_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_field_work_sessions_active_user_date
  ON public.field_work_sessions (user_id, session_date)
  WHERE status = 'in_progress';

CREATE OR REPLACE FUNCTION public.prevent_duplicate_boletim_agent_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.agent_id IS NOT DISTINCT FROM NEW.agent_id
     AND OLD.block_id IS NOT DISTINCT FROM NEW.block_id THEN
    RETURN NEW;
  END IF;

  IF NEW.block_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- An identical retry must reach the primary key / ON CONFLICT handling.
  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1
    FROM public.boletins_rg AS existing
    WHERE existing.id = NEW.id
      AND existing.agent_id = NEW.agent_id
      AND existing.block_id = NEW.block_id
  ) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'boletins_rg:' || NEW.agent_id::pg_catalog.text || ':' || NEW.block_id::pg_catalog.text,
      0
    )
  );

  IF EXISTS (
    SELECT 1
    FROM public.boletins_rg AS existing
    WHERE existing.agent_id = NEW.agent_id
      AND existing.block_id = NEW.block_id
      AND existing.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'Boletim já existente para este agente e quarteirão.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_duplicate_active_field_work_session()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE'
     AND OLD.user_id IS NOT DISTINCT FROM NEW.user_id
     AND OLD.session_date IS NOT DISTINCT FROM NEW.session_date
     AND OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status <> 'in_progress' THEN
    RETURN NEW;
  END IF;

  -- An identical retry must reach the primary key / ON CONFLICT handling.
  IF TG_OP = 'INSERT' AND EXISTS (
    SELECT 1
    FROM public.field_work_sessions AS existing
    WHERE existing.id = NEW.id
      AND existing.user_id = NEW.user_id
      AND existing.session_date = NEW.session_date
      AND existing.status = 'in_progress'
  ) THEN
    RETURN NEW;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'field_work_sessions:' || NEW.user_id::pg_catalog.text || ':' || NEW.session_date::pg_catalog.text,
      0
    )
  );

  IF EXISTS (
    SELECT 1
    FROM public.field_work_sessions AS existing
    WHERE existing.user_id = NEW.user_id
      AND existing.session_date = NEW.session_date
      AND existing.status = 'in_progress'
      AND existing.id <> NEW.id
  ) THEN
    RAISE EXCEPTION 'Jornada já ativa para este usuário nesta data.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_duplicate_boletim_agent_block() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_duplicate_active_field_work_session() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_prevent_duplicate_boletim_agent_block ON public.boletins_rg;
CREATE TRIGGER trg_prevent_duplicate_boletim_agent_block
BEFORE INSERT OR UPDATE OF agent_id, block_id ON public.boletins_rg
FOR EACH ROW
EXECUTE FUNCTION public.prevent_duplicate_boletim_agent_block();

DROP TRIGGER IF EXISTS trg_prevent_duplicate_active_session ON public.field_work_sessions;
CREATE TRIGGER trg_prevent_duplicate_active_session
BEFORE INSERT OR UPDATE OF user_id, session_date, status ON public.field_work_sessions
FOR EACH ROW
EXECUTE FUNCTION public.prevent_duplicate_active_field_work_session();