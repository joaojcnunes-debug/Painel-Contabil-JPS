-- ############################################################################
-- VOLTA da migration 40 (Gestão Chabra completa) → Gestão antiga (migrations 26-31)
-- Usa o backup bkp_gestao_20261206 feito antes da 40. Nada é apagado:
--   * as tabelas NOVAS da 40 vão para o schema bkp_gestao_rollback (com os dados);
--   * as colunas novas das 21 tabelas antigas ficam (o código antigo as ignora).
-- Rodar inteiro no SQL Editor (é uma transação só).
-- ############################################################################
begin;

-- 1. relógios novos
do $$ declare j text; begin
  foreach j in array array['gestao-automacao-relogio','gestao-automacoes-pausadas','gestao-diario','gestao-lixeira-limpar'] loop
    if exists (select 1 from cron.job where jobname = j) then perform cron.unschedule(j); end if;
  end loop;
end $$;

-- 2. políticas, gatilhos e funções da versão nova
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
            where (schemaname = 'public' and tablename like 'gestao%')
               or (schemaname = 'storage' and tablename = 'objects' and policyname like 'gestao_anexos_storage_%') loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
  for r in select tgname, tgrelid::regclass::text rel from pg_trigger
            where not tgisinternal and tgrelid::regclass::text like 'gestao%' loop
    execute format('drop trigger if exists %I on %s', r.tgname, r.rel);
  end loop;
  -- gatilho da 40 em clientes/usuarios não existe; só tabelas gestao_*
end $$;

drop materialized view if exists public.gestao_empresa_nomes;
drop view if exists public.gestao_empresas_v;

do $$ declare r record; begin
  for r in select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'gestao%' loop
    execute 'drop function if exists ' || r.sig || ' cascade';
  end loop;
end $$;
drop function if exists public.caller_pode_ver_empresa(text);
drop function if exists public.caller_pode_editar();
drop function if exists public.is_admin_caller();

-- 3. tabelas novas: guardadas (não apagadas)
create schema if not exists bkp_gestao_rollback;
revoke all on schema bkp_gestao_rollback from public, anon, authenticated;
do $$ declare t text; begin
  for t in select table_name from information_schema.tables
            where table_schema = 'public' and table_name like 'gestao%' and table_type = 'BASE TABLE'
              and table_name not in (select table_name from information_schema.tables where table_schema = 'bkp_gestao_20261206') loop
    execute format('alter table public.%I set schema bkp_gestao_rollback', t);
  end loop;
end $$;

-- 4. funções, gatilhos, políticas e relógio antigos, do backup
do $$ declare r record; begin
  for r in select def from bkp_gestao_20261206._funcs loop execute r.def; end loop;
  for r in select def from bkp_gestao_20261206._trigger_funcs loop execute r.def; end loop;
  for r in select def from bkp_gestao_20261206._triggers loop execute r.def; end loop;
  for r in select * from bkp_gestao_20261206._policies loop
    execute format('create policy %I on %I.%I as %s for %s to %s %s %s',
      r.policyname, r.schemaname, r.tablename, r.permissive, r.cmd, array_to_string(r.roles, ','),
      case when r.qual is not null then 'using (' || r.qual || ')' else '' end,
      case when r.with_check is not null then 'with check (' || r.with_check || ')' else '' end);
  end loop;
  for r in select * from bkp_gestao_20261206._cron loop
    perform cron.schedule(r.jobname, r.schedule, r.command);
  end loop;
end $$;

-- 5. conferência
do $$ begin
  if (select count(*) from pg_policies where schemaname = 'public' and tablename like 'gestao%')
     + (select count(*) from pg_policies where schemaname = 'storage' and policyname like 'gestao_anexos_%')
     <> (select count(*) from bkp_gestao_20261206._policies) then
    raise exception 'volta: número de políticas não bate com o backup';
  end if;
end $$;

commit;
