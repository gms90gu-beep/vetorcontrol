-- Replace all existing properties policies so no permissive legacy policy bypasses isolation.
DO $$
DECLARE policy_row record;
BEGIN
  FOR policy_row IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'properties'
  LOOP
    EXECUTE format('DROP POLICY %I ON public.properties', policy_row.policyname);
  END LOOP;
END $$;

ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
CREATE INDEX IF NOT EXISTS idx_properties_user_id ON public.properties (user_id);

CREATE POLICY properties_select_agent_scope ON public.properties
FOR SELECT TO authenticated
USING (
  (select auth.uid()) IS NOT NULL
  AND (
    (select public.has_role((select auth.uid()), 'admin_master'::public.app_role))
    OR (
      boletim_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.boletins_rg b
        WHERE b.id = properties.boletim_id
          AND public.can_supervise_user(b.agent_id)
      )
    )
    OR (boletim_id IS NULL AND public.can_supervise_user(user_id))
  )
);

CREATE POLICY properties_insert_agent_scope ON public.properties
FOR INSERT TO authenticated
WITH CHECK (
  (select auth.uid()) IS NOT NULL
  AND (
    (
      boletim_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.boletins_rg b
        WHERE b.id = properties.boletim_id
          AND properties.user_id = b.agent_id
          AND properties.block_id = b.block_id
          AND (
            (select public.has_role((select auth.uid()), 'admin_master'::public.app_role))
            OR public.can_supervise_user(b.agent_id)
          )
      )
    )
    OR (
      boletim_id IS NULL
      AND (
        (select public.has_role((select auth.uid()), 'admin_master'::public.app_role))
        OR public.can_supervise_user(user_id)
      )
    )
  )
);

CREATE POLICY properties_update_agent_scope ON public.properties
FOR UPDATE TO authenticated
USING (
  (select auth.uid()) IS NOT NULL
  AND (
    (select public.has_role((select auth.uid()), 'admin_master'::public.app_role))
    OR (
      boletim_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.boletins_rg b
        WHERE b.id = properties.boletim_id
          AND public.can_supervise_user(b.agent_id)
      )
    )
    OR (boletim_id IS NULL AND public.can_supervise_user(user_id))
  )
)
WITH CHECK (
  (select auth.uid()) IS NOT NULL
  AND (
    (
      boletim_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.boletins_rg b
        WHERE b.id = properties.boletim_id
          AND properties.user_id = b.agent_id
          AND properties.block_id = b.block_id
          AND (
            (select public.has_role((select auth.uid()), 'admin_master'::public.app_role))
            OR public.can_supervise_user(b.agent_id)
          )
      )
    )
    OR (
      boletim_id IS NULL
      AND (
        (select public.has_role((select auth.uid()), 'admin_master'::public.app_role))
        OR public.can_supervise_user(user_id)
      )
    )
  )
);

CREATE POLICY properties_delete_agent_scope ON public.properties
FOR DELETE TO authenticated
USING (
  (select auth.uid()) IS NOT NULL
  AND (
    (select public.has_role((select auth.uid()), 'admin_master'::public.app_role))
    OR (
      boletim_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.boletins_rg b
        WHERE b.id = properties.boletim_id
          AND public.can_supervise_user(b.agent_id)
      )
    )
    OR (boletim_id IS NULL AND public.can_supervise_user(user_id))
  )
);