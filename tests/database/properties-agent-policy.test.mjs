import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

// Like focus-results.mjs, run PostgreSQL/RLS in a disposable PGlite database.
// PGLITE_MODULE_PATH may point to a temporary install; no production connection.
const { PGlite } = await import(process.env.PGLITE_MODULE_PATH || '@electric-sql/pglite');
const sql = readFileSync(new URL('../../drizzle/migrations/0022_isolate_properties_by_agent.sql', import.meta.url), 'utf8');
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('properties policies enforce agent isolation with real PostgreSQL RLS', async t => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE ROLE authenticated; CREATE ROLE anon;
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$
        SELECT nullif(current_setting('app.user', true), '')::uuid
      $$;
      GRANT USAGE ON SCHEMA auth TO authenticated, anon;
      CREATE TYPE public.app_role AS ENUM ('agente', 'supervisor', 'coordenador', 'admin_master');
      CREATE TABLE public.user_roles(user_id uuid, role public.app_role);
      CREATE TABLE public.profiles(id uuid PRIMARY KEY, supervisor_id uuid, coordinator_id uuid);
      CREATE FUNCTION public.get_user_role(u_id uuid) RETURNS text
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT role::text FROM public.user_roles WHERE user_id = u_id
      $$;
      CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role) RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
      $$;
      CREATE FUNCTION public.can_supervise_user(target_user_id uuid) RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT auth.uid() = target_user_id
          OR public.get_user_role(auth.uid()) = 'admin_master'
          OR (public.get_user_role(auth.uid()) = 'coordenador' AND EXISTS (
            SELECT 1 FROM public.profiles p WHERE p.id = target_user_id
            AND (p.coordinator_id = auth.uid() OR p.supervisor_id IN (
              SELECT s.id FROM public.profiles s WHERE s.coordinator_id = auth.uid()
            ))
          ))
          OR (public.get_user_role(auth.uid()) = 'supervisor' AND EXISTS (
            SELECT 1 FROM public.profiles p WHERE p.id = target_user_id AND p.supervisor_id = auth.uid()
          ))
      $$;
      CREATE TABLE public.boletins_rg(id uuid PRIMARY KEY, agent_id uuid NOT NULL, block_id uuid NOT NULL);
      CREATE TABLE public.properties(id uuid PRIMARY KEY, user_id uuid, block_id uuid, boletim_id uuid, number text);
      GRANT SELECT ON public.boletins_rg TO authenticated;
      ALTER TABLE public.boletins_rg ENABLE ROW LEVEL SECURITY;
      CREATE POLICY bulletin_scope ON public.boletins_rg FOR SELECT TO authenticated
        USING(public.can_supervise_user(agent_id));
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.properties TO authenticated, anon;
      ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
      CREATE POLICY old_open_select ON public.properties FOR SELECT TO authenticated USING(true);
      CREATE POLICY old_open_write ON public.properties FOR ALL TO authenticated USING(true) WITH CHECK(true);
      INSERT INTO public.user_roles VALUES
        ('${id(1)}','agente'), ('${id(2)}','agente'), ('${id(3)}','supervisor'),
        ('${id(4)}','supervisor'), ('${id(5)}','coordenador'), ('${id(6)}','admin_master');
      INSERT INTO public.profiles VALUES
        ('${id(1)}','${id(3)}',NULL), ('${id(2)}','${id(4)}',NULL),
        ('${id(3)}',NULL,'${id(5)}'), ('${id(4)}',NULL,NULL);
      INSERT INTO public.boletins_rg VALUES
        ('${id(11)}','${id(1)}','${id(21)}'), ('${id(12)}','${id(2)}','${id(22)}');
      INSERT INTO public.properties VALUES
        ('${id(101)}','${id(1)}','${id(21)}','${id(11)}','original'),
        ('${id(102)}','${id(2)}','${id(22)}','${id(12)}','original'),
        ('${id(103)}','${id(1)}',NULL,NULL,'original'),
        ('${id(104)}','${id(2)}',NULL,NULL,'original'),
        ('${id(105)}','${id(1)}','${id(22)}','${id(12)}','legacy mismatch'),
        ('${id(106)}',NULL,NULL,NULL,'unowned');
    `);
    const before = (await db.query('SELECT * FROM properties ORDER BY id')).rows;
    await db.exec(sql);
    await t.test('migration preserves every existing row and leaves exactly four authenticated policies', async () => {
      assert.deepEqual((await db.query('SELECT * FROM properties ORDER BY id')).rows, before);
      const policies = (await db.query("SELECT cmd, roles FROM pg_policies WHERE tablename = 'properties' ORDER BY cmd")).rows;
      assert.deepEqual(policies.map(p => p.cmd), ['DELETE', 'INSERT', 'SELECT', 'UPDATE']);
      for (const p of policies) assert.deepEqual(p.roles, ['authenticated']);
      assert.equal((await db.query("SELECT relrowsecurity FROM pg_class WHERE oid = 'properties'::regclass")).rows[0].relrowsecurity, true);
    });
    async function scenario(name, actor, run, role = 'authenticated') {
      await t.test(name, async () => {
        await db.exec(`BEGIN; SELECT set_config('app.user','${actor ? id(actor) : ''}',true); SET LOCAL ROLE ${role};`);
        try { await run(); } finally { await db.exec('ROLLBACK'); }
      });
    }
    const visible = async () => (await db.query('SELECT id FROM properties ORDER BY id')).rows.map(r => r.id);
    const insert = (owner, bulletin = null, block = null) => `INSERT INTO properties(id,user_id,boletim_id,block_id) VALUES (
      '${id(200)}',${owner ? `'${id(owner)}'` : 'NULL'},${bulletin ? `'${id(bulletin)}'` : 'NULL'},${block ? `'${id(block)}'` : 'NULL'})`;
    const denied = query => assert.rejects(db.exec(query), e => e.code === '42501');
    const updated = async (property, set = "number = 'changed'") =>
      (await db.query(`UPDATE properties SET ${set} WHERE id = '${id(property)}' RETURNING id`)).rows.length;
    const deleted = async property =>
      (await db.query(`DELETE FROM properties WHERE id = '${id(property)}' RETURNING id`)).rows.length;

    await scenario('agent reads own linked and unlinked properties, not an own user_id linked to a foreign bulletin', 1,
      async () => assert.deepEqual(await visible(), [id(101), id(103)]));
    await scenario('supervisor reads only linked agents', 3,
      async () => assert.deepEqual(await visible(), [id(101), id(103)]));
    await scenario('coordinator reads only can_supervise_user scope', 5,
      async () => assert.deepEqual(await visible(), [id(101), id(103)]));
    await scenario('master reads all including unowned and legacy inconsistent rows', 6,
      async () => assert.equal((await visible()).length, 6));
    await scenario('anonymous caller cannot read even with table grants', null,
      async () => assert.deepEqual(await visible(), []), 'anon');
    await scenario('authenticated role without a user cannot read', null,
      async () => assert.deepEqual(await visible(), []));
    await scenario('agent inserts own property without bulletin', 1, () => db.exec(insert(1)));
    await scenario('agent cannot insert foreign property without bulletin', 1, () => denied(insert(2)));
    await scenario('supervisor inserts own team property', 3, () => db.exec(insert(1, 11, 21)));
    await scenario('supervisor cannot insert outside team', 3, () => denied(insert(2, 12, 22)));
    await scenario('linked INSERT requires bulletin owner coherence', 3, () => denied(insert(3, 11, 21)));
    await scenario('linked INSERT requires bulletin block coherence', 1, () => denied(insert(1, 11, 22)));
    await scenario('linked INSERT requires an existing accessible bulletin', 1, () => denied(insert(1, 99, 21)));
    await scenario('master inserts foreign coherent property', 6, () => db.exec(insert(2, 12, 22)));
    await scenario('master cannot bypass linked write coherence', 6, () => denied(insert(1, 12, 22)));
    await scenario('agent updates own property', 1, async () => assert.equal(await updated(101), 1));
    await scenario('agent cannot update foreign property', 1, async () => assert.equal(await updated(102), 0));
    await scenario('linked UPDATE requires owner coherence', 3, () => denied(
      `UPDATE properties SET user_id = '${id(3)}' WHERE id = '${id(101)}'`));
    await scenario('linked UPDATE requires block coherence', 1, () => denied(
      `UPDATE properties SET block_id = '${id(22)}' WHERE id = '${id(101)}'`));
    await scenario('unlinked UPDATE cannot transfer to an unauthorized owner', 1, () => denied(
      `UPDATE properties SET user_id = '${id(2)}' WHERE id = '${id(103)}'`));
    await scenario('agent deletes own property', 1, async () => assert.equal(await deleted(101), 1));
    await scenario('supervisor cannot delete a foreign bulletin through forged user_id', 3,
      async () => assert.equal(await deleted(105), 0));
    await scenario('supervisor deletes own team property', 3, async () => assert.equal(await deleted(103), 1));
    await scenario('master deletes foreign property', 6, async () => assert.equal(await deleted(102), 1));
    assert.deepEqual((await db.query('SELECT * FROM properties ORDER BY id')).rows, before);
  } finally {
    await db.close();
  }
});