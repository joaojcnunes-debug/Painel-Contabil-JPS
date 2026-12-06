-- ############################################################################
-- Migration 40 — Gestão Chabra (versão completa) no Painel Contábil
-- Atualiza a Gestão antiga (migrations 26-31) para o modelo completo da spec
-- "Gestão Chabra (/gestao): especificação completa" (JCN, 06/12/2026).
--
-- Backup feito ANTES, fora desta migration: schema bkp_gestao_20261206
-- (cópia das 21 tabelas gestao_*, das políticas, das 16 funções e do cron).
-- Volta: 40_gestao_chabra_completa_rollback.sql
--
-- Adaptações ao Painel (o resto é a spec sem mudança):
--   * usuarios.ativo (não ativo_sistema); perfis Admin/Contador/Assistente editam;
--   * "empresa" da tarefa = cliente (public.clientes) via view gestao_empresas_v;
--     a coluna continua id_empresa no banco;
--   * sem unidades/Região, sem SST (inspeções/extintores), sem auditoria geral
--     do JCN, sem Runrun (as tabelas/funções existem mas ficam paradas);
--   * bucket anexos continua PRIVADO; leitura de gestao/ só pela equipe.
-- ############################################################################

begin;

set check_function_bodies = off;

-- ----------------------------------------------------------------------------
-- 1. Remove o que era da Gestão antiga e conflita com a nova
-- ----------------------------------------------------------------------------
do $$ declare r record; begin
  -- políticas antigas (nomes diferentes dos novos: deixá-las abriria acesso)
  for r in select schemaname, tablename, policyname from pg_policies
            where (schemaname = 'public' and tablename like 'gestao%')
               or (schemaname = 'storage' and tablename = 'objects'
                   and policyname in ('gestao_anexos_delete','gestao_anexos_read','gestao_anexos_write')) loop
    execute format('drop policy if exists %I on %I.%I', r.policyname, r.schemaname, r.tablename);
  end loop;
  -- gatilhos antigos das tabelas gestao_*
  for r in select tgname, tgrelid::regclass::text rel from pg_trigger
            where not tgisinternal and tgrelid::regclass::text like 'gestao%' loop
    execute format('drop trigger if exists %I on %s', r.tgname, r.rel);
  end loop;
  -- as 16 funções antigas (todas são recriadas pela spec)
  for r in select p.oid::regprocedure::text sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname like 'gestao%' loop
    execute 'drop function if exists ' || r.sig;
  end loop;
  -- relógio antigo
  if exists (select 1 from cron.job where jobname = 'gestao-automacao-prazos') then
    perform cron.unschedule('gestao-automacao-prazos');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. Tabelas que já existem: colunas e regras novas (create table if not exists
--    da spec não mexe nelas)
-- ----------------------------------------------------------------------------
alter table public.gestao_acessos      add column if not exists id_equipe uuid;
alter table public.gestao_acessos      alter column usuario_email drop not null;
alter table public.gestao_membros      add column if not exists unidades text[];
alter table public.gestao_espacos      add column if not exists aberta_nivel gestao_nivel;
alter table public.gestao_quadros      add column if not exists dono_email text;
alter table public.gestao_quadros      add column if not exists id_unidade text;
alter table public.gestao_quadros      add column if not exists aberta_nivel gestao_nivel;
alter table public.gestao_status       add column if not exists requer_checklist boolean default false not null;
alter table public.gestao_status       add column if not exists requer_anexo boolean default false not null;
alter table public.gestao_status       add column if not exists limite_wip integer;
alter table public.gestao_status       add column if not exists limite_por_pessoa boolean default false not null;
alter table public.gestao_comentarios  add column if not exists atribuido_a text;
alter table public.gestao_comentarios  add column if not exists resolvido_em timestamp with time zone;
alter table public.gestao_comentarios  add column if not exists resolvido_por text;
alter table public.gestao_comentarios  alter column autor drop not null;
alter table public.gestao_tarefas      add column if not exists runrun_id bigint;
alter table public.gestao_tarefas      add column if not exists origem jsonb;
alter table public.gestao_tarefas      add column if not exists hora_inicio time without time zone;
alter table public.gestao_tarefas      add column if not exists hora_fim time without time zone;
alter table public.gestao_tarefas      add column if not exists id_unidade text;
alter table public.gestao_tarefas      add column if not exists id_tarefa_pai text;
alter table public.gestao_tarefas      add column if not exists id_empresa text;
alter table public.gestao_tarefas      add column if not exists tempo_estimado_min integer;
alter table public.gestao_formularios  add column if not exists responsavel_email text;
alter table public.gestao_formularios  add column if not exists titulo_composicao jsonb;
alter table public.gestao_formularios  add column if not exists runrun_form_id bigint;
alter table public.gestao_formularios  add column if not exists origem jsonb;
alter table public.gestao_automacao_log add column if not exists profundidade integer default 0 not null;
alter table public.gestao_automacao_log add column if not exists chave text;
alter table public.gestao_automacoes   add column if not exists acoes jsonb default '[]'::jsonb not null;
alter table public.gestao_automacoes   add column if not exists pausada_em timestamp with time zone;
alter table public.gestao_automacoes   add column if not exists pausada_por text;
alter table public.gestao_automacoes   add column if not exists pausada_avisada boolean default false not null;
alter table public.gestao_notificacoes add column if not exists email_tentativas integer default 0 not null;
alter table public.gestao_notificacoes add column if not exists email_reservado_em timestamp with time zone;
alter table public.gestao_notificacoes add column if not exists email_erro text;
alter table public.gestao_notificacoes add column if not exists mensagem text;

-- regras antigas que a versão nova não tem (limitavam gatilhos, tipos de aviso etc.)
alter table public.gestao_automacao_log      drop constraint if exists gestao_automacao_log_resultado_check;
alter table public.gestao_automacoes         drop constraint if exists gestao_automacoes_gatilho_check;
alter table public.gestao_campos             drop constraint if exists gestao_campos_id_quadro_nome_key;
alter table public.gestao_campos             drop constraint if exists gestao_campos_tipo_check;
alter table public.gestao_notificacoes       drop constraint if exists gestao_notificacoes_tipo_check;
alter table public.gestao_preferencias_visao drop constraint if exists gestao_preferencias_visao_agrupar_por_check;
alter table public.gestao_preferencias_visao drop constraint if exists gestao_preferencias_visao_vista_check;
alter table public.gestao_status             drop constraint if exists gestao_status_tipo_check;
alter table public.gestao_tarefas            drop constraint if exists gestao_tarefas_prioridade_check;

-- regras novas nas tabelas que já existem
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_acessos_id_quadro_usuario_email_key') then
    alter table public.gestao_acessos add constraint gestao_acessos_id_quadro_usuario_email_key UNIQUE (id_quadro, usuario_email);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gestao_acessos_principal_chk') then
    alter table public.gestao_acessos add constraint gestao_acessos_principal_chk CHECK (((usuario_email IS NOT NULL) <> (id_equipe IS NOT NULL)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gestao_espacos_aberta_nivel_chk') then
    alter table public.gestao_espacos add constraint gestao_espacos_aberta_nivel_chk CHECK (((aberta_nivel IS NULL) OR ((aberta_nivel)::text = ANY (ARRAY['view_all'::text, 'comment_all'::text, 'edit_all'::text]))));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gestao_quadros_aberta_nivel_chk') then
    alter table public.gestao_quadros add constraint gestao_quadros_aberta_nivel_chk CHECK (((aberta_nivel IS NULL) OR ((aberta_nivel)::text = ANY (ARRAY['view_all'::text, 'comment_all'::text, 'edit_all'::text]))));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gestao_status_limite_wip_pos') then
    alter table public.gestao_status add constraint gestao_status_limite_wip_pos CHECK (((limite_wip IS NULL) OR (limite_wip > 0)));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'gestao_tarefas_tempo_estimado_min_chk') then
    alter table public.gestao_tarefas add constraint gestao_tarefas_tempo_estimado_min_chk CHECK (((tempo_estimado_min IS NULL) OR (tempo_estimado_min >= 0)));
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. Dependências externas da spec, no modelo do Painel
-- ----------------------------------------------------------------------------
-- Pode editar = equipe ativa (Admin, Contador, Assistente). Cliente do portal não.
create or replace function public.caller_pode_editar() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios
                  where lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
                    and perfil in ('Admin','Contador','Assistente') and coalesce(ativo, true));
$$;

create or replace function public.is_admin_caller() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.usuarios
                  where lower(email) = lower(coalesce(auth.jwt()->>'email', ''))
                    and perfil = 'Admin' and coalesce(ativo, true));
$$;

-- A equipe vê todos os clientes (o Painel não separa clientes por unidade).
create or replace function public.caller_pode_ver_empresa(p_id_empresa text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_id_empresa is null or public.caller_pode_editar();
$$;

revoke all on function public.caller_pode_editar() from public, anon;
revoke all on function public.is_admin_caller() from public, anon;
revoke all on function public.caller_pode_ver_empresa(text) from public, anon;
grant execute on function public.caller_pode_editar() to authenticated, service_role;
grant execute on function public.is_admin_caller() to authenticated, service_role;
grant execute on function public.caller_pode_ver_empresa(text) to authenticated, service_role;

-- "Empresa" da Gestão = cliente do Painel (mesmas colunas que as funções da spec leem).
create or replace view public.gestao_empresas_v with (security_invoker = true) as
select c.id_cliente                                                        as id_empresa,
       coalesce(nullif(btrim(c.nome_fantasia), ''), c.razao_social)        as nome_empresa,
       c.razao_social,
       c.nome_fantasia,
       coalesce(nullif(c.cnpj, ''), c.cpf)                                 as cnpj,
       c.municipio,
       null::text                                                          as id_unidade
  from public.clientes c;
revoke all on public.gestao_empresas_v from public, anon;
grant select on public.gestao_empresas_v to authenticated, service_role;

-- ============================================================================
-- 4. Script da spec (adaptado — ver cabeçalho)
-- ============================================================================
-- ############################################################################
-- Gestão Chabra (/gestao) — script consolidado do banco
-- Reconstruído do catálogo do banco em produção (SST-JCN) em 06/12/2026.
-- Ordem: extensões → enums → sequences → tabelas → FKs → índices → comentários
--        → funções → materialized view → triggers → RLS/policies → grants
--        → storage → cron.
-- Pré-requisitos: as dependências externas da seção anterior (usuarios, empresas,
-- unidades, caller_pode_editar(), caller_pode_ver_empresa(), is_admin_caller()).
-- Rode como dono do schema (postgres) no SQL Editor do Supabase.
--
-- ATENÇÃO: 'eb5d9daf-9b81-4903-bfd5-4fea654225e7' aparece fixo em 10 pontos
-- (funções gestao_produto*/gestao_produtos*, gestao_automacao_acao e o trigger
-- gestao_produtos_formularios). É o id da linha de gestao_campos do campo
-- "Produtos" (lista do Comercial no JCN). No seu projeto, crie esse campo com o
-- MESMO id, ou troque o valor pelo id do seu campo (localizar/substituir).
-- ############################################################################

-- As funções se chamam entre si e usam tipos de linha das tabelas; desligar a
-- checagem do corpo deixa criar todas em qualquer ordem.
set check_function_bodies = off;

-- ============================================================================
-- EXTENSÕES
-- ============================================================================
create extension if not exists pgcrypto with schema extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm  with schema extensions;
create extension if not exists pg_cron;  -- no Supabase: Database → Extensions → pg_cron

-- ============================================================================
-- ENUMS
-- ============================================================================
do $$ begin
  if not exists (select 1 from pg_type where typname = 'gestao_acao' and typnamespace = 'public'::regnamespace) then
    create type public.gestao_acao as enum ('concedeu', 'revogou', 'alterou_nivel', 'convidou', 'removeu', 'alterou_papel', 'alterou_unidades');
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_type where typname = 'gestao_nivel' and typnamespace = 'public'::regnamespace) then
    create type public.gestao_nivel as enum ('view', 'comment', 'edit', 'full', 'view_all', 'comment_all', 'edit_all');
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_type where typname = 'gestao_papel' and typnamespace = 'public'::regnamespace) then
    create type public.gestao_papel as enum ('owner', 'admin', 'membro');
  end if;
end $$;

do $$ begin
  if not exists (select 1 from pg_type where typname = 'gestao_recurso' and typnamespace = 'public'::regnamespace) then
    create type public.gestao_recurso as enum ('space', 'folder', 'list', 'task');
  end if;
end $$;

-- ============================================================================
-- SEQUENCES (ids bigint de log/fila)
-- ============================================================================
create sequence if not exists public.gestao_google_fila_id_seq;
create sequence if not exists public.gestao_import_log_id_seq;
create sequence if not exists public.gestao_tarefa_historico_id_seq;

-- ============================================================================
-- TABELAS
-- ============================================================================
-- ----------------------------------------------------------------------------
-- ACESSO E PERMISSÕES (membros, equipes, níveis, pedidos, perfis, unidades)
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_acesso_log (
  id uuid default gen_random_uuid() not null,
  ator_email text not null,
  alvo_email text not null,
  acao gestao_acao not null,
  recurso_tipo gestao_recurso,
  recurso_id text,
  nivel_anterior gestao_nivel,
  nivel_novo gestao_nivel,
  motivo text not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_acesso_log_pkey PRIMARY KEY (id),
  constraint gestao_acesso_log_motivo_check CHECK ((length(TRIM(BOTH FROM motivo)) >= 5))
);

create table if not exists public.gestao_acessos (
  id uuid not null,
  id_quadro text,
  usuario_email text,
  papel text default 'viewer'::text not null,
  created_at timestamp with time zone default now() not null,
  recurso_tipo gestao_recurso,
  recurso_id text,
  nivel gestao_nivel,
  restritivo boolean default false not null,
  concedido_por text,
  id_equipe uuid,
  constraint gestao_acessos_pkey PRIMARY KEY (id),
  constraint gestao_acessos_id_quadro_usuario_email_key UNIQUE (id_quadro, usuario_email),
  constraint gestao_acessos_papel_check CHECK ((papel = ANY (ARRAY['viewer'::text, 'editor'::text]))),
  constraint gestao_acessos_principal_chk CHECK (((usuario_email IS NOT NULL) <> (id_equipe IS NOT NULL)))
);

create table if not exists public.gestao_equipe_membros (
  id uuid default gen_random_uuid() not null,
  id_equipe uuid not null,
  usuario_email text not null,
  papel text default 'membro'::text not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  nivel gestao_nivel default 'full'::gestao_nivel not null,
  constraint gestao_equipe_membros_pkey PRIMARY KEY (id),
  constraint gestao_equipe_membros_papel_check CHECK ((papel = ANY (ARRAY['membro'::text, 'supervisor'::text])))
);

create table if not exists public.gestao_equipes (
  id uuid default gen_random_uuid() not null,
  nome text not null,
  descricao text,
  ativo boolean default true not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  nivel_padrao gestao_nivel default 'edit_all'::gestao_nivel not null,
  constraint gestao_equipes_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_membros (
  id uuid default gen_random_uuid() not null,
  usuario_email text not null,
  papel gestao_papel default 'membro'::gestao_papel not null,
  ativo boolean default true not null,
  adicionado_por text,
  created_at timestamp with time zone default now() not null,
  unidades text[],
  constraint gestao_membros_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_pedidos_acesso (
  id uuid default gen_random_uuid() not null,
  solicitante text not null,
  id_quadro text not null,
  mensagem text,
  status text default 'pendente'::text not null,
  criado_em timestamp with time zone default now() not null,
  decidido_por text,
  decidido_em timestamp with time zone,
  resposta text,
  id_equipe uuid,
  constraint gestao_pedidos_acesso_pkey PRIMARY KEY (id),
  constraint gestao_pedidos_acesso_solicitante_check CHECK ((solicitante = lower(solicitante))),
  constraint gestao_pedidos_acesso_status_check CHECK ((status = ANY (ARRAY['pendente'::text, 'aprovado'::text, 'recusado'::text])))
);

create table if not exists public.gestao_perfis_acesso (
  id uuid default gen_random_uuid() not null,
  nome text not null,
  descricao text,
  equipes jsonb default '[]'::jsonb not null,
  unidades text[],
  cargos text[] default '{}'::text[] not null,
  criado_por text,
  criado_em timestamp with time zone default now() not null,
  atualizado_em timestamp with time zone default now() not null,
  constraint gestao_perfis_acesso_pkey PRIMARY KEY (id),
  constraint gestao_perfis_acesso_equipes_lista CHECK ((jsonb_typeof(equipes) = 'array'::text))
);

create table if not exists public.gestao_unidades (
  id_unidade text not null,
  nome text not null,
  apelidos text[] default '{}'::text[] not null,
  ordem integer default 0 not null,
  constraint gestao_unidades_pkey PRIMARY KEY (id_unidade)
);

-- ----------------------------------------------------------------------------
-- HIERARQUIA E CONFIGURAÇÃO DO QUADRO (espaços, pastas, quadros, status, campos, etiquetas, visões, filtros)
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_campos (
  id uuid not null,
  id_quadro text not null,
  nome text not null,
  tipo text not null,
  opcoes text[] default '{}'::text[] not null,
  ordem integer default 0 not null,
  visivel_cliente boolean default false not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_campos_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_espacos (
  id uuid not null,
  nome text not null,
  cor text default '#0ea5e9'::text not null,
  ordem integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  aberta_nivel gestao_nivel,
  constraint gestao_espacos_pkey PRIMARY KEY (id),
  constraint gestao_espacos_aberta_nivel_chk CHECK (((aberta_nivel IS NULL) OR ((aberta_nivel)::text = ANY (ARRAY['view_all'::text, 'comment_all'::text, 'edit_all'::text]))))
);

create table if not exists public.gestao_etiquetas (
  id uuid not null,
  id_quadro text not null,
  nome text not null,
  cor text default '#94a3b8'::text not null,
  ordem integer default 0 not null,
  constraint gestao_etiquetas_pkey PRIMARY KEY (id),
  constraint gestao_etiquetas_id_quadro_nome_key UNIQUE (id_quadro, nome)
);

create table if not exists public.gestao_filtros_salvos (
  id uuid not null,
  usuario_email text not null,
  id_quadro text not null,
  nome text not null,
  criterios jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_filtros_salvos_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_pastas (
  id uuid not null,
  id_espaco uuid not null,
  nome text not null,
  ordem integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_pastas_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_preferencias_visao (
  id uuid not null,
  usuario_email text not null,
  id_quadro text not null,
  vista text default 'quadro'::text not null,
  agrupar_por text,
  config jsonb default '{}'::jsonb not null,
  updated_at timestamp with time zone default now() not null,
  constraint gestao_preferencias_visao_pkey PRIMARY KEY (id),
  constraint gestao_preferencias_visao_usuario_email_id_quadro_key UNIQUE (usuario_email, id_quadro)
);

create table if not exists public.gestao_quadros (
  id_quadro text not null,
  nome text not null,
  descricao text,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone,
  id_espaco uuid,
  id_pasta uuid,
  ordem integer default 0 not null,
  ics_token text,
  restrito boolean default false not null,
  dono_email text,
  id_unidade text,
  aberta_nivel gestao_nivel,
  constraint gestao_quadros_pkey PRIMARY KEY (id_quadro),
  constraint gestao_quadros_ics_token_key UNIQUE (ics_token),
  constraint gestao_quadros_aberta_nivel_chk CHECK (((aberta_nivel IS NULL) OR ((aberta_nivel)::text = ANY (ARRAY['view_all'::text, 'comment_all'::text, 'edit_all'::text]))))
);

create table if not exists public.gestao_status (
  id uuid not null,
  id_quadro text not null,
  slug text not null,
  nome text not null,
  cor text default '#94a3b8'::text not null,
  ordem integer default 0 not null,
  tipo text default 'ativo'::text not null,
  requer_checklist boolean default false not null,
  requer_anexo boolean default false not null,
  limite_wip integer,
  limite_por_pessoa boolean default false not null,
  constraint gestao_status_pkey PRIMARY KEY (id),
  constraint gestao_status_id_quadro_slug_key UNIQUE (id_quadro, slug),
  constraint gestao_status_limite_wip_pos CHECK (((limite_wip IS NULL) OR (limite_wip > 0)))
);

-- ----------------------------------------------------------------------------
-- TAREFAS (tarefa, vínculos, histórico, dependências, comentários, anexos, tempo, aprovações, checklist, requisitos)
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_anexos (
  id uuid not null,
  id_tarefa text not null,
  nome text not null,
  storage_path text not null,
  mime text,
  tamanho_bytes integer,
  created_by text,
  created_at timestamp with time zone default now() not null,
  constraint gestao_anexos_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_aprovacoes (
  id uuid default gen_random_uuid() not null,
  id_tarefa text not null,
  solicitado_por text,
  aprovador_email text,
  status text default 'pendente'::text not null,
  motivo text,
  decidido_em timestamp with time zone,
  created_at timestamp with time zone default now(),
  constraint gestao_aprovacoes_pkey PRIMARY KEY (id),
  constraint gestao_aprovacoes_status_check CHECK ((status = ANY (ARRAY['pendente'::text, 'aprovada'::text, 'rejeitada'::text])))
);

create table if not exists public.gestao_atividades (
  id uuid not null,
  ator text,
  acao text not null,
  id_tarefa text,
  payload jsonb default '{}'::jsonb not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_atividades_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_checklist_itens (
  id text not null,
  id_tarefa text not null,
  texto text not null,
  feito boolean default false not null,
  ordem integer default 0 not null,
  feito_por text,
  feito_em timestamp with time zone,
  created_by text,
  created_at timestamp with time zone default now() not null,
  constraint gestao_checklist_itens_pkey PRIMARY KEY (id),
  constraint gestao_checklist_itens_texto_check CHECK ((length(btrim(texto)) > 0))
);

create table if not exists public.gestao_comentarios (
  id_comentario text not null,
  id_tarefa text not null,
  autor text,
  texto text not null,
  created_at timestamp with time zone default now() not null,
  atribuido_a text,
  resolvido_em timestamp with time zone,
  resolvido_por text,
  constraint gestao_comentarios_pkey PRIMARY KEY (id_comentario)
);

create table if not exists public.gestao_dependencias (
  id uuid not null,
  id_tarefa text not null,
  depende_de text not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_dependencias_pkey PRIMARY KEY (id),
  constraint gestao_dependencias_id_tarefa_depende_de_key UNIQUE (id_tarefa, depende_de),
  constraint gestao_dependencias_check CHECK ((id_tarefa <> depende_de))
);

create table if not exists public.gestao_tarefa_historico (
  id bigint default nextval('gestao_tarefa_historico_id_seq'::regclass) not null,
  id_tarefa text not null,
  ator text,
  tipo text not null,
  campo text,
  de text,
  para text,
  created_at timestamp with time zone default now() not null,
  constraint gestao_tarefa_historico_pkey PRIMARY KEY (id),
  constraint gestao_tarefa_historico_tipo_check CHECK ((tipo = ANY (ARRAY['status'::text, 'prioridade'::text, 'prazo'::text, 'data_inicio'::text, 'titulo'::text, 'criada'::text])))
);

create table if not exists public.gestao_tarefa_vinculados (
  id uuid default gen_random_uuid() not null,
  id_tarefa text not null,
  usuario_email text not null,
  tipo text not null,
  origem text default 'app'::text not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_tarefa_vinculados_pkey PRIMARY KEY (id),
  constraint gestao_tarefa_vinculados_uq UNIQUE (id_tarefa, usuario_email, tipo),
  constraint gestao_tarefa_vinculados_tipo_check CHECK ((tipo = ANY (ARRAY['responsavel'::text, 'seguidor'::text]))),
  constraint gestao_tarefa_vinculados_usuario_email_check CHECK ((usuario_email = lower(usuario_email)))
);

create table if not exists public.gestao_tarefas (
  id_tarefa text not null,
  id_quadro text not null,
  titulo text not null,
  descricao text,
  status text default 'A_FAZER'::text not null,
  prioridade text default 'Media'::text not null,
  responsavel text,
  prazo date,
  ordem integer default 0 not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone,
  etiquetas text[] default '{}'::text[] not null,
  subtarefas jsonb default '[]'::jsonb not null,
  data_inicio date,
  campos jsonb default '{}'::jsonb not null,
  recorrencia jsonb,
  pontos integer,
  runrun_id bigint,
  origem jsonb,
  hora_inicio time without time zone,
  hora_fim time without time zone,
  id_unidade text,
  id_tarefa_pai text,
  id_empresa text,
  tempo_estimado_min integer,
  constraint gestao_tarefas_pkey PRIMARY KEY (id_tarefa),
  constraint gestao_tarefas_tempo_estimado_min_chk CHECK (((tempo_estimado_min IS NULL) OR (tempo_estimado_min >= 0)))
);

create table if not exists public.gestao_tempo (
  id uuid not null,
  id_tarefa text not null,
  usuario_email text not null,
  inicio timestamp with time zone not null,
  fim timestamp with time zone,
  segundos integer,
  manual boolean default false not null,
  descricao text,
  created_at timestamp with time zone default now() not null,
  constraint gestao_tempo_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_vinculo_log (
  id uuid default gen_random_uuid() not null,
  ator_email text not null,
  alvo_email text not null,
  acao text not null,
  tipo text not null,
  id_tarefa text not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_vinculo_log_pkey PRIMARY KEY (id),
  constraint gestao_vinculo_log_acao_check CHECK ((acao = ANY (ARRAY['vinculou'::text, 'desvinculou'::text]))),
  constraint gestao_vinculo_log_tipo_check CHECK ((tipo = ANY (ARRAY['responsavel'::text, 'seguidor'::text])))
);

-- ----------------------------------------------------------------------------
-- SUBTAREFAS E MODELOS
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_subtarefa_modelos (
  id uuid default gen_random_uuid() not null,
  id_quadro text not null,
  slug text not null,
  titulo text not null,
  itens jsonb default '[]'::jsonb not null,
  created_at timestamp with time zone default now(),
  descricao text,
  checklist jsonb default '[]'::jsonb not null,
  prioridade text,
  etiquetas text[] default '{}'::text[] not null,
  prazo_dias integer,
  prazo_uteis boolean default false not null,
  na_criacao boolean default false not null,
  constraint gestao_subtarefa_modelos_pkey PRIMARY KEY (id),
  constraint gestao_subtarefa_modelos_id_quadro_slug_key UNIQUE (id_quadro, slug),
  constraint gestao_subtarefa_modelos_checklist_lista CHECK ((jsonb_typeof(checklist) = 'array'::text)),
  constraint gestao_subtarefa_modelos_prazo_dias CHECK (((prazo_dias IS NULL) OR ((prazo_dias >= 0) AND (prazo_dias <= 365)))),
  constraint gestao_subtarefa_modelos_prioridade CHECK (((prioridade IS NULL) OR (prioridade = ANY (ARRAY['Urgente'::text, 'Alta'::text, 'Media'::text, 'Baixa'::text]))))
);

create table if not exists public.gestao_subtarefas (
  id text not null,
  id_tarefa text not null,
  texto text not null,
  feito boolean default false not null,
  ordem integer default 0 not null,
  etapa text,
  tipo text,
  created_at timestamp with time zone default now() not null,
  responsavel_email text,
  id_tarefa_filha text,
  etapa_nome text,
  tipo_cor text,
  alocados jsonb default '[]'::jsonb not null,
  tempo_trabalhado_seg integer,
  progresso numeric(8,1),
  inicio_desejado timestamp with time zone,
  entrega_desejada timestamp with time zone,
  constraint gestao_subtarefas_pkey PRIMARY KEY (id),
  constraint gestao_subtarefas_alocados_lista CHECK ((jsonb_typeof(alocados) = 'array'::text)),
  constraint gestao_subtarefas_tempo_pos CHECK (((tempo_trabalhado_seg IS NULL) OR (tempo_trabalhado_seg >= 0))),
  constraint gestao_subtarefas_tipo_cor_hex CHECK (((tipo_cor IS NULL) OR (tipo_cor ~ '^#[0-9A-Fa-f]{6}$'::text)))
);

-- ----------------------------------------------------------------------------
-- PRODUTOS (catálogo, apelidos, responsáveis por produto)
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_produto_responsaveis (
  id uuid default gen_random_uuid() not null,
  id_quadro text not null,
  usuario_email text not null,
  produtos text[] default '{}'::text[] not null,
  ordem integer default 0 not null,
  created_by text default lower(COALESCE((auth.jwt() ->> 'email'::text), ''::text)),
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  constraint gestao_produto_responsaveis_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_produtos_apelidos (
  apelido text not null,
  nome text not null,
  criado_em timestamp with time zone default now() not null,
  criado_por text,
  constraint gestao_produtos_apelidos_pkey PRIMARY KEY (apelido)
);

-- ----------------------------------------------------------------------------
-- FORMULÁRIOS PÚBLICOS
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_formularios (
  id uuid not null,
  id_quadro text not null,
  titulo text not null,
  descricao text,
  token text not null,
  ativo boolean default true not null,
  mostra_descricao boolean default true not null,
  mostra_prazo boolean default false not null,
  mostra_prioridade boolean default false not null,
  prioridade_padrao text default 'Media'::text not null,
  status_inicial text,
  responsavel_padrao text,
  etiquetas_padrao text[] default '{}'::text[] not null,
  perguntas jsonb default '[]'::jsonb not null,
  created_by text,
  created_at timestamp with time zone default now() not null,
  responsavel_email text,
  titulo_composicao jsonb,
  runrun_form_id bigint,
  origem jsonb,
  constraint gestao_formularios_pkey PRIMARY KEY (id),
  constraint gestao_formularios_token_key UNIQUE (token)
);

-- ----------------------------------------------------------------------------
-- AUTOMAÇÕES (regras, execução, esperas, relógio, rotina diária, eventos SST)
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_automacao_esperas (
  id uuid default gen_random_uuid() not null,
  id_automacao uuid not null,
  id_tarefa text not null,
  gatilho text not null,
  acoes jsonb not null,
  ctx jsonb default '{}'::jsonb not null,
  executar_em timestamp with time zone not null,
  criado_em timestamp with time zone default now() not null,
  executado_em timestamp with time zone,
  constraint gestao_automacao_esperas_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_automacao_estado (
  id_automacao uuid not null,
  chave text not null,
  valor text,
  atualizado_em timestamp with time zone default now() not null,
  constraint gestao_automacao_estado_pkey PRIMARY KEY (id_automacao, chave)
);

create table if not exists public.gestao_automacao_log (
  id uuid default gen_random_uuid() not null,
  id_automacao uuid,
  id_tarefa text,
  gatilho text not null,
  resultado text default 'ok'::text not null,
  detalhe text,
  created_at timestamp with time zone default now() not null,
  profundidade integer default 0 not null,
  chave text,
  constraint gestao_automacao_log_pkey PRIMARY KEY (id)
);

create table if not exists public.gestao_automacoes (
  id uuid not null,
  id_quadro text not null,
  nome text not null,
  ativo boolean default true not null,
  gatilho text not null,
  condicao jsonb default '{}'::jsonb not null,
  acao jsonb default '{}'::jsonb not null,
  ordem integer default 0 not null,
  created_at timestamp with time zone default now() not null,
  acoes jsonb default '[]'::jsonb not null,
  pausada_em timestamp with time zone,
  pausada_por text,
  pausada_avisada boolean default false not null,
  constraint gestao_automacoes_pkey PRIMARY KEY (id)
);

-- ----------------------------------------------------------------------------
-- AVISOS E NOTIFICAÇÕES (sino, e-mail, seguidores de coluna, preferências)
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_aviso_preferencias (
  usuario_email text not null,
  painel boolean default true not null,
  email boolean default true not null,
  updated_at timestamp with time zone default now() not null,
  constraint gestao_aviso_preferencias_pkey PRIMARY KEY (usuario_email),
  constraint gestao_aviso_preferencias_usuario_email_check CHECK ((usuario_email = lower(usuario_email)))
);

create table if not exists public.gestao_etapa_avisos (
  id_quadro text not null,
  status_slug text not null,
  usuario_email text not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_etapa_avisos_pkey PRIMARY KEY (id_quadro, status_slug, usuario_email),
  constraint gestao_etapa_avisos_usuario_email_check CHECK ((usuario_email = lower(usuario_email)))
);

create table if not exists public.gestao_notificacoes (
  id uuid not null,
  destinatario text not null,
  tipo text not null,
  titulo text not null,
  id_tarefa text,
  id_quadro text,
  lida boolean default false not null,
  canal text default 'in_app'::text not null,
  email_enviado boolean default false not null,
  created_at timestamp with time zone default now() not null,
  email_tentativas integer default 0 not null,
  email_reservado_em timestamp with time zone,
  email_erro text,
  mensagem text,
  constraint gestao_notificacoes_pkey PRIMARY KEY (id)
);

-- ----------------------------------------------------------------------------
-- SLA (prazo de atendimento)
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_sla_avisos (
  id_tarefa text not null,
  tipo text not null,
  created_at timestamp with time zone default now() not null,
  constraint gestao_sla_avisos_pkey PRIMARY KEY (id_tarefa, tipo),
  constraint gestao_sla_avisos_tipo_check CHECK ((tipo = ANY (ARRAY['resposta_estourou'::text, 'resolucao_75'::text, 'resolucao_estourou'::text])))
);

create table if not exists public.gestao_sla_quadros (
  id_quadro text not null,
  ativo boolean default true not null,
  metas jsonb not null,
  hora_inicio time without time zone default '08:00:00'::time without time zone not null,
  hora_fim time without time zone default '18:00:00'::time without time zone not null,
  dias integer[] default '{1,2,3,4,5}'::integer[] not null,
  vigente_desde timestamp with time zone default now() not null,
  updated_by text,
  updated_at timestamp with time zone default now() not null,
  constraint gestao_sla_quadros_pkey PRIMARY KEY (id_quadro),
  constraint gestao_sla_quadros_check CHECK ((hora_fim > hora_inicio))
);

-- ----------------------------------------------------------------------------
-- GOOGLE AGENDA E FOTOS
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_google_contas (
  usuario_email text not null,
  refresh_token bytea not null,
  calendar_id text default 'primary'::text not null,
  sync_token text,
  channel_id text,
  channel_token text,
  channel_expira timestamp with time zone,
  ativo boolean default true not null,
  created_at timestamp with time zone default now() not null,
  importar_desde timestamp with time zone default now() not null,
  constraint gestao_google_contas_pkey PRIMARY KEY (usuario_email)
);

create table if not exists public.gestao_google_eventos (
  id_tarefa text not null,
  usuario_email text not null,
  event_id text not null,
  etag text,
  updated_at timestamp with time zone default now(),
  origem text default 'painel'::text not null,
  constraint gestao_google_eventos_pkey PRIMARY KEY (id_tarefa, usuario_email),
  constraint gestao_google_eventos_origem_chk CHECK ((origem = ANY (ARRAY['painel'::text, 'google'::text])))
);

create table if not exists public.gestao_google_fila (
  id bigint default nextval('gestao_google_fila_id_seq'::regclass) not null,
  id_tarefa text,
  operacao text not null,
  tentativas integer default 0 not null,
  processado_em timestamp with time zone,
  created_at timestamp with time zone default now() not null,
  constraint gestao_google_fila_pkey PRIMARY KEY (id),
  constraint gestao_google_fila_operacao_check CHECK ((operacao = ANY (ARRAY['upsert'::text, 'delete'::text])))
);

create table if not exists public.gestao_usuario_fotos (
  usuario_email text not null,
  foto_url text not null,
  origem text default 'google'::text not null,
  atualizado_em timestamp with time zone default now() not null,
  constraint gestao_usuario_fotos_pkey PRIMARY KEY (usuario_email),
  constraint gestao_usuario_fotos_foto_url_check CHECK ((foto_url ~ '^https://'::text)),
  constraint gestao_usuario_fotos_usuario_email_check CHECK ((usuario_email = lower(usuario_email)))
);

-- ----------------------------------------------------------------------------
-- LIXEIRA
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_lixeira (
  id uuid default gen_random_uuid() not null,
  tipo text not null,
  id_item text not null,
  id_quadro text not null,
  id_tarefa_pai text,
  titulo text not null,
  nome_quadro text,
  excluida_por text,
  excluida_em timestamp with time zone default now() not null,
  restrita boolean default false not null,
  pessoas text[] default '{}'::text[] not null,
  dados jsonb not null,
  constraint gestao_lixeira_pkey PRIMARY KEY (id),
  constraint gestao_lixeira_tipo_check CHECK ((tipo = ANY (ARRAY['tarefa'::text, 'quadro'::text])))
);

-- ----------------------------------------------------------------------------
-- IMPORTAÇÃO RUNRUN
-- ----------------------------------------------------------------------------
create table if not exists public.gestao_import_log (
  id bigint default nextval('gestao_import_log_id_seq'::regclass) not null,
  runrun_id bigint,
  id_tarefa text,
  board_runrun text,
  resultado text,
  detalhe text,
  created_at timestamp with time zone default now() not null,
  constraint gestao_import_log_pkey PRIMARY KEY (id)
);

alter sequence public.gestao_google_fila_id_seq owned by public.gestao_google_fila.id;
alter sequence public.gestao_import_log_id_seq owned by public.gestao_import_log.id;
alter sequence public.gestao_tarefa_historico_id_seq owned by public.gestao_tarefa_historico.id;

-- ============================================================================
-- CHAVES ESTRANGEIRAS (depois de todas as tabelas, para não depender da ordem)
-- ============================================================================
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_acessos_id_equipe_fkey' and conrelid = 'public.gestao_acessos'::regclass) then
    alter table public.gestao_acessos add constraint gestao_acessos_id_equipe_fkey FOREIGN KEY (id_equipe) REFERENCES gestao_equipes(id) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_acessos_id_quadro_fkey' and conrelid = 'public.gestao_acessos'::regclass) then
    alter table public.gestao_acessos add constraint gestao_acessos_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_anexos_id_tarefa_fkey' and conrelid = 'public.gestao_anexos'::regclass) then
    alter table public.gestao_anexos add constraint gestao_anexos_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_aprovacoes_id_tarefa_fkey' and conrelid = 'public.gestao_aprovacoes'::regclass) then
    alter table public.gestao_aprovacoes add constraint gestao_aprovacoes_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_automacao_esperas_id_automacao_fkey' and conrelid = 'public.gestao_automacao_esperas'::regclass) then
    alter table public.gestao_automacao_esperas add constraint gestao_automacao_esperas_id_automacao_fkey FOREIGN KEY (id_automacao) REFERENCES gestao_automacoes(id) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_automacao_esperas_id_tarefa_fkey' and conrelid = 'public.gestao_automacao_esperas'::regclass) then
    alter table public.gestao_automacao_esperas add constraint gestao_automacao_esperas_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_automacao_estado_id_automacao_fkey' and conrelid = 'public.gestao_automacao_estado'::regclass) then
    alter table public.gestao_automacao_estado add constraint gestao_automacao_estado_id_automacao_fkey FOREIGN KEY (id_automacao) REFERENCES gestao_automacoes(id) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_automacao_log_id_automacao_fkey' and conrelid = 'public.gestao_automacao_log'::regclass) then
    alter table public.gestao_automacao_log add constraint gestao_automacao_log_id_automacao_fkey FOREIGN KEY (id_automacao) REFERENCES gestao_automacoes(id) ON DELETE SET NULL;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_automacoes_id_quadro_fkey' and conrelid = 'public.gestao_automacoes'::regclass) then
    alter table public.gestao_automacoes add constraint gestao_automacoes_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_campos_id_quadro_fkey' and conrelid = 'public.gestao_campos'::regclass) then
    alter table public.gestao_campos add constraint gestao_campos_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_checklist_itens_id_tarefa_fkey' and conrelid = 'public.gestao_checklist_itens'::regclass) then
    alter table public.gestao_checklist_itens add constraint gestao_checklist_itens_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_comentarios_id_tarefa_fkey' and conrelid = 'public.gestao_comentarios'::regclass) then
    alter table public.gestao_comentarios add constraint gestao_comentarios_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_dependencias_depende_de_fkey' and conrelid = 'public.gestao_dependencias'::regclass) then
    alter table public.gestao_dependencias add constraint gestao_dependencias_depende_de_fkey FOREIGN KEY (depende_de) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_dependencias_id_tarefa_fkey' and conrelid = 'public.gestao_dependencias'::regclass) then
    alter table public.gestao_dependencias add constraint gestao_dependencias_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_equipe_membros_id_equipe_fkey' and conrelid = 'public.gestao_equipe_membros'::regclass) then
    alter table public.gestao_equipe_membros add constraint gestao_equipe_membros_id_equipe_fkey FOREIGN KEY (id_equipe) REFERENCES gestao_equipes(id) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_etapa_avisos_id_quadro_fkey' and conrelid = 'public.gestao_etapa_avisos'::regclass) then
    alter table public.gestao_etapa_avisos add constraint gestao_etapa_avisos_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_etiquetas_id_quadro_fkey' and conrelid = 'public.gestao_etiquetas'::regclass) then
    alter table public.gestao_etiquetas add constraint gestao_etiquetas_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_filtros_salvos_id_quadro_fkey' and conrelid = 'public.gestao_filtros_salvos'::regclass) then
    alter table public.gestao_filtros_salvos add constraint gestao_filtros_salvos_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_formularios_id_quadro_fkey' and conrelid = 'public.gestao_formularios'::regclass) then
    alter table public.gestao_formularios add constraint gestao_formularios_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_notificacoes_id_quadro_fkey' and conrelid = 'public.gestao_notificacoes'::regclass) then
    alter table public.gestao_notificacoes add constraint gestao_notificacoes_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_notificacoes_id_tarefa_fkey' and conrelid = 'public.gestao_notificacoes'::regclass) then
    alter table public.gestao_notificacoes add constraint gestao_notificacoes_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_pastas_id_espaco_fkey' and conrelid = 'public.gestao_pastas'::regclass) then
    alter table public.gestao_pastas add constraint gestao_pastas_id_espaco_fkey FOREIGN KEY (id_espaco) REFERENCES gestao_espacos(id) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_pedidos_acesso_id_equipe_fkey' and conrelid = 'public.gestao_pedidos_acesso'::regclass) then
    alter table public.gestao_pedidos_acesso add constraint gestao_pedidos_acesso_id_equipe_fkey FOREIGN KEY (id_equipe) REFERENCES gestao_equipes(id) ON DELETE SET NULL;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_pedidos_acesso_id_quadro_fkey' and conrelid = 'public.gestao_pedidos_acesso'::regclass) then
    alter table public.gestao_pedidos_acesso add constraint gestao_pedidos_acesso_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_preferencias_visao_id_quadro_fkey' and conrelid = 'public.gestao_preferencias_visao'::regclass) then
    alter table public.gestao_preferencias_visao add constraint gestao_preferencias_visao_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_produto_responsaveis_id_quadro_fkey' and conrelid = 'public.gestao_produto_responsaveis'::regclass) then
    alter table public.gestao_produto_responsaveis add constraint gestao_produto_responsaveis_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_quadros_id_espaco_fkey' and conrelid = 'public.gestao_quadros'::regclass) then
    alter table public.gestao_quadros add constraint gestao_quadros_id_espaco_fkey FOREIGN KEY (id_espaco) REFERENCES gestao_espacos(id) ON DELETE SET NULL;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_quadros_id_pasta_fkey' and conrelid = 'public.gestao_quadros'::regclass) then
    alter table public.gestao_quadros add constraint gestao_quadros_id_pasta_fkey FOREIGN KEY (id_pasta) REFERENCES gestao_pastas(id) ON DELETE SET NULL;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_quadros_id_unidade_fkey' and conrelid = 'public.gestao_quadros'::regclass) then
    alter table public.gestao_quadros add constraint gestao_quadros_id_unidade_fkey FOREIGN KEY (id_unidade) REFERENCES gestao_unidades(id_unidade);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_sla_avisos_id_tarefa_fkey' and conrelid = 'public.gestao_sla_avisos'::regclass) then
    alter table public.gestao_sla_avisos add constraint gestao_sla_avisos_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_sla_quadros_id_quadro_fkey' and conrelid = 'public.gestao_sla_quadros'::regclass) then
    alter table public.gestao_sla_quadros add constraint gestao_sla_quadros_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_status_id_quadro_fkey' and conrelid = 'public.gestao_status'::regclass) then
    alter table public.gestao_status add constraint gestao_status_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_subtarefa_modelos_id_quadro_fkey' and conrelid = 'public.gestao_subtarefa_modelos'::regclass) then
    alter table public.gestao_subtarefa_modelos add constraint gestao_subtarefa_modelos_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_subtarefas_id_tarefa_filha_fkey' and conrelid = 'public.gestao_subtarefas'::regclass) then
    alter table public.gestao_subtarefas add constraint gestao_subtarefas_id_tarefa_filha_fkey FOREIGN KEY (id_tarefa_filha) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_subtarefas_id_tarefa_fkey' and conrelid = 'public.gestao_subtarefas'::regclass) then
    alter table public.gestao_subtarefas add constraint gestao_subtarefas_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_tarefa_historico_id_tarefa_fkey' and conrelid = 'public.gestao_tarefa_historico'::regclass) then
    alter table public.gestao_tarefa_historico add constraint gestao_tarefa_historico_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_tarefa_vinculados_id_tarefa_fkey' and conrelid = 'public.gestao_tarefa_vinculados'::regclass) then
    alter table public.gestao_tarefa_vinculados add constraint gestao_tarefa_vinculados_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_tarefas_id_empresa_fkey' and conrelid = 'public.gestao_tarefas'::regclass) then
    alter table public.gestao_tarefas add constraint gestao_tarefas_id_empresa_fkey FOREIGN KEY (id_empresa) REFERENCES public.clientes(id_cliente) ON DELETE SET NULL;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_tarefas_id_quadro_fkey' and conrelid = 'public.gestao_tarefas'::regclass) then
    alter table public.gestao_tarefas add constraint gestao_tarefas_id_quadro_fkey FOREIGN KEY (id_quadro) REFERENCES gestao_quadros(id_quadro) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_tarefas_id_tarefa_pai_fkey' and conrelid = 'public.gestao_tarefas'::regclass) then
    alter table public.gestao_tarefas add constraint gestao_tarefas_id_tarefa_pai_fkey FOREIGN KEY (id_tarefa_pai) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_tarefas_id_unidade_fkey' and conrelid = 'public.gestao_tarefas'::regclass) then
    alter table public.gestao_tarefas add constraint gestao_tarefas_id_unidade_fkey FOREIGN KEY (id_unidade) REFERENCES gestao_unidades(id_unidade);
  end if;
end $$;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'gestao_tempo_id_tarefa_fkey' and conrelid = 'public.gestao_tempo'::regclass) then
    alter table public.gestao_tempo add constraint gestao_tempo_id_tarefa_fkey FOREIGN KEY (id_tarefa) REFERENCES gestao_tarefas(id_tarefa) ON DELETE CASCADE;
  end if;
end $$;
do $$ begin
end $$;

-- ============================================================================
-- ÍNDICES
-- ============================================================================
-- ACESSO E PERMISSÕES (membros, equipes, níveis, pedidos, perfis, unidades)
create index if not exists idx_gestao_acessos_email ON public.gestao_acessos USING btree (lower(usuario_email));
create index if not exists idx_gestao_acessos_recurso ON public.gestao_acessos USING btree (recurso_tipo, recurso_id);
create unique index if not exists uq_gestao_acessos_equipe ON public.gestao_acessos USING btree (id_equipe, recurso_tipo, recurso_id) WHERE (id_equipe IS NOT NULL);
create unique index if not exists uq_gestao_acessos_recurso ON public.gestao_acessos USING btree (lower(usuario_email), recurso_tipo, recurso_id);
create index if not exists idx_gestao_equipe_membros_email ON public.gestao_equipe_membros USING btree (lower(usuario_email));
create unique index if not exists uq_gestao_equipe_membros ON public.gestao_equipe_membros USING btree (id_equipe, lower(usuario_email));
create unique index if not exists uq_gestao_equipes_nome ON public.gestao_equipes USING btree (lower(nome));
create unique index if not exists uq_gestao_membros_email ON public.gestao_membros USING btree (lower(usuario_email));
create unique index if not exists gestao_pedidos_acesso_pendente_uk ON public.gestao_pedidos_acesso USING btree (solicitante, id_quadro) WHERE (status = 'pendente'::text);
create index if not exists gestao_pedidos_acesso_status_idx ON public.gestao_pedidos_acesso USING btree (status, criado_em DESC);
create unique index if not exists gestao_perfis_acesso_nome_uk ON public.gestao_perfis_acesso USING btree (lower(btrim(nome)));

-- HIERARQUIA E CONFIGURAÇÃO DO QUADRO (espaços, pastas, quadros, status, campos, etiquetas, visões, filtros)
create index if not exists idx_gestao_campos_quadro ON public.gestao_campos USING btree (id_quadro);
create index if not exists idx_gestao_etiquetas_quadro ON public.gestao_etiquetas USING btree (id_quadro);
create index if not exists idx_gestao_filtros_salvos_id_quadro ON public.gestao_filtros_salvos USING btree (id_quadro);
create index if not exists idx_gestao_filtros_user ON public.gestao_filtros_salvos USING btree (usuario_email, id_quadro);
create index if not exists idx_gestao_pastas_espaco ON public.gestao_pastas USING btree (id_espaco);
create index if not exists idx_gestao_preferencias_visao_id_quadro ON public.gestao_preferencias_visao USING btree (id_quadro);
create index if not exists idx_gestao_quadros_id_espaco ON public.gestao_quadros USING btree (id_espaco);
create index if not exists idx_gestao_quadros_id_pasta ON public.gestao_quadros USING btree (id_pasta);
create unique index if not exists uq_gestao_quadros_dono ON public.gestao_quadros USING btree (lower(dono_email)) WHERE (dono_email IS NOT NULL);
create index if not exists idx_gestao_status_quadro ON public.gestao_status USING btree (id_quadro);

-- TAREFAS (tarefa, vínculos, histórico, dependências, comentários, anexos, tempo, aprovações, checklist, requisitos)
create index if not exists idx_gestao_anexos_tarefa ON public.gestao_anexos USING btree (id_tarefa);
create index if not exists gestao_aprovacoes_aprovador_idx ON public.gestao_aprovacoes USING btree (aprovador_email) WHERE (status = 'pendente'::text);
create index if not exists gestao_aprovacoes_tarefa_idx ON public.gestao_aprovacoes USING btree (id_tarefa);
create index if not exists idx_gestao_atividades_tarefa ON public.gestao_atividades USING btree (id_tarefa);
create index if not exists idx_gestao_checklist_itens_tarefa ON public.gestao_checklist_itens USING btree (id_tarefa, ordem);
create index if not exists idx_gestao_coment_atribuido ON public.gestao_comentarios USING btree (lower(atribuido_a)) WHERE ((atribuido_a IS NOT NULL) AND (resolvido_em IS NULL));
create index if not exists idx_gestao_coment_tarefa ON public.gestao_comentarios USING btree (id_tarefa);
create index if not exists idx_gestao_dep_dependede ON public.gestao_dependencias USING btree (depende_de);
create index if not exists idx_gestao_dep_tarefa ON public.gestao_dependencias USING btree (id_tarefa);
create index if not exists idx_gestao_tarefa_historico_tarefa ON public.gestao_tarefa_historico USING btree (id_tarefa, created_at);
create index if not exists idx_gestao_tarefa_vinc_email ON public.gestao_tarefa_vinculados USING btree (lower(usuario_email));
create index if not exists idx_gestao_tarefa_vinc_tarefa ON public.gestao_tarefa_vinculados USING btree (id_tarefa);
create index if not exists gestao_tarefas_pai_idx ON public.gestao_tarefas USING btree (id_tarefa_pai) WHERE (id_tarefa_pai IS NOT NULL);
create unique index if not exists gestao_tarefas_runrun_id_uq ON public.gestao_tarefas USING btree (runrun_id);
create index if not exists idx_gestao_tarefas_empresa ON public.gestao_tarefas USING btree (id_empresa) WHERE (id_empresa IS NOT NULL);
create index if not exists idx_gestao_tarefas_quadro ON public.gestao_tarefas USING btree (id_quadro);
create index if not exists idx_gestao_tarefas_status ON public.gestao_tarefas USING btree (status);
create index if not exists idx_gestao_tarefas_unidade ON public.gestao_tarefas USING btree (id_unidade);
create index if not exists idx_gestao_tempo_tarefa ON public.gestao_tempo USING btree (id_tarefa);
create index if not exists idx_gestao_tempo_user ON public.gestao_tempo USING btree (usuario_email, fim);
create index if not exists idx_gestao_vinculo_log_tarefa ON public.gestao_vinculo_log USING btree (id_tarefa);

-- SUBTAREFAS E MODELOS
create index if not exists gestao_subtarefa_modelos_quadro_idx ON public.gestao_subtarefa_modelos USING btree (id_quadro);
create unique index if not exists gestao_subtarefas_filha_uq ON public.gestao_subtarefas USING btree (id_tarefa_filha) WHERE (id_tarefa_filha IS NOT NULL);
create index if not exists idx_gestao_subtarefas_ordem ON public.gestao_subtarefas USING btree (id_tarefa, ordem);
create index if not exists idx_gestao_subtarefas_resp ON public.gestao_subtarefas USING btree (lower(responsavel_email)) WHERE (responsavel_email IS NOT NULL);
create index if not exists idx_gestao_subtarefas_tarefa ON public.gestao_subtarefas USING btree (id_tarefa);

-- PRODUTOS (catálogo, apelidos, responsáveis por produto)
create index if not exists gestao_produto_responsaveis_quadro_idx ON public.gestao_produto_responsaveis USING btree (id_quadro);

-- FORMULÁRIOS PÚBLICOS
create index if not exists idx_gestao_formularios_quadro ON public.gestao_formularios USING btree (id_quadro);
create unique index if not exists uq_gestao_formularios_runrun_form_id ON public.gestao_formularios USING btree (runrun_form_id) WHERE (runrun_form_id IS NOT NULL);

-- AUTOMAÇÕES (regras, execução, esperas, relógio, rotina diária, eventos SST)
create index if not exists gestao_automacao_esperas_pend_idx ON public.gestao_automacao_esperas USING btree (executar_em) WHERE (executado_em IS NULL);
create index if not exists gestao_automacao_log_autom_idx ON public.gestao_automacao_log USING btree (id_automacao, created_at DESC);
create index if not exists gestao_automacao_log_chave_idx ON public.gestao_automacao_log USING btree (id_automacao, id_tarefa, chave) WHERE (chave IS NOT NULL);
create index if not exists gestao_automacao_log_tarefa_idx ON public.gestao_automacao_log USING btree (id_tarefa, created_at DESC);
create index if not exists idx_gestao_autom_log_autom ON public.gestao_automacao_log USING btree (id_automacao);
create index if not exists idx_gestao_autom_log_tarefa ON public.gestao_automacao_log USING btree (id_tarefa, gatilho);
create index if not exists idx_gestao_automacoes_quadro ON public.gestao_automacoes USING btree (id_quadro);

-- AVISOS E NOTIFICAÇÕES (sino, e-mail, seguidores de coluna, preferências)
create index if not exists idx_gestao_notif_dest ON public.gestao_notificacoes USING btree (destinatario, lida, created_at DESC);
create index if not exists idx_gestao_notif_email_pend ON public.gestao_notificacoes USING btree (created_at) WHERE (NOT email_enviado);
create index if not exists idx_gestao_notificacoes_id_quadro ON public.gestao_notificacoes USING btree (id_quadro);
create index if not exists idx_gestao_notificacoes_id_tarefa ON public.gestao_notificacoes USING btree (id_tarefa);

-- GOOGLE AGENDA E FOTOS
create index if not exists idx_gestao_google_eventos_evento ON public.gestao_google_eventos USING btree (usuario_email, event_id);
create index if not exists idx_gestao_google_fila_pendente ON public.gestao_google_fila USING btree (created_at) WHERE (processado_em IS NULL);

-- LIXEIRA
create index if not exists gestao_lixeira_excluida_em_idx ON public.gestao_lixeira USING btree (excluida_em);
create index if not exists gestao_lixeira_excluida_por_idx ON public.gestao_lixeira USING btree (excluida_por);

-- IMPORTAÇÃO RUNRUN
create index if not exists idx_gestao_import_log_resultado ON public.gestao_import_log USING btree (resultado);
create index if not exists idx_gestao_import_log_runrun ON public.gestao_import_log USING btree (runrun_id);

-- ============================================================================
-- COMENTÁRIOS DAS TABELAS/COLUNAS
-- ============================================================================
comment on table public.gestao_acessos is 'Grants de acesso da Gestao. ESCRITA SOMENTE por public.gestao_alterar_acesso (SECURITY DEFINER) — authenticated nao tem INSERT/UPDATE/DELETE desde a v186 (SEC-GESTAO-01).';
comment on column public.gestao_automacoes.pausada_em is 'v315 (Painel v323): quando a regra ATIVA foi pausada por ficar incompleta; volta sozinha ao ficar completa.';
comment on table public.gestao_aviso_preferencias is 'v336: avisos da Gestão no sino (painel) e por e-mail, por pessoa. Só pelas RPCs.';
comment on table public.gestao_checklist_itens is 'v339 (Painel v351): checklist da tarefa (itens simples de marcar, sem responsável). Mesmo acesso de gestao_subtarefas; feito_por/feito_em gravados pelo gatilho gestao_checklist_item_trg.';
comment on column public.gestao_equipe_membros.nivel is 'v352: o que o membro pode fazer nos acessos da equipe (o resolvedor usa o menor entre este e o da concessão da equipe).';
comment on column public.gestao_equipes.nivel_padrao is 'v385: papel padrão de quem entra na equipe (cada membro pode ter o seu, gestao_equipe_membros.nivel).';
comment on column public.gestao_espacos.aberta_nivel is 'v383: espaço aberto para toda a Gestão neste papel (null = privado). Só pela RPC gestao_definir_aberto.';
comment on table public.gestao_etapa_avisos is 'v335: quem segue cada coluna (aviso quando uma tarefa entra nela). Só pelas RPCs.';
comment on column public.gestao_formularios.responsavel_email is 'E-mail do responsavel padrao do formulario. O submit resolve em usuarios ativo e cria vinculo tipo=responsavel + created_by=<e-mail>; o trigger v187 espelha gestao_tarefas.responsavel=nome. responsavel_padrao (nome) permanece como legado.';
comment on table public.gestao_import_log is 'Log da ferramenta scripts/importar-runrun.ts (GESTAO-KANBAN-01-F4). 1 linha por cartao: resultado in (ok|erro|responsavel_nao_casado|seguidor_nao_casado|...), detalhe livre. Fechada a anon/authenticated; escrita/leitura so por service_role.';
comment on column public.gestao_membros.unidades is 'v294: unidades que o membro vê. null/vazio = sem restrição.';
comment on table public.gestao_pedidos_acesso is 'Pedidos de acesso a listas da Gestão (v384). Gravar só por gestao_pedir_acesso / gestao_decidir_pedido.';
comment on table public.gestao_perfis_acesso is 'Perfis de acesso da Gestão (v382): equipes + papel/nível + unidades, aplicados a uma pessoa e sugeridos pelo cargo.';
comment on table public.gestao_produto_responsaveis is 'v322: funcionário responsável pelas subtarefas de cada produto, por quadro (aba Funcionários por produto das Automações).';
comment on column public.gestao_quadros.id_unidade is 'v294: quadro de unidade (Teresópolis…). null = quadro de setor.';
comment on column public.gestao_quadros.aberta_nivel is 'v383: lista aberta para toda a Gestão neste papel (null = privada). Só pela RPC gestao_definir_aberto.';
comment on table public.gestao_sla_quadros is 'v341 (Painel v353): prazo de atendimento por quadro (1ª resposta e resolução por prioridade, em horário comercial).';
comment on column public.gestao_status.requer_checklist is 'v341 (Painel v353): para ENTRAR nesta coluna, todos os itens do checklist marcados (sem itens = cumprido).';
comment on column public.gestao_status.requer_anexo is 'v341 (Painel v353): para ENTRAR nesta coluna, pelo menos um anexo na tarefa.';
comment on column public.gestao_status.limite_wip is 'v348: limite de cartões abertos nesta coluna (WIP). Aviso na tela, não trava.';
comment on column public.gestao_status.limite_por_pessoa is 'v348: o limite vale por responsável (ex.: 10 em Elaboração por técnico).';
comment on column public.gestao_subtarefa_modelos.checklist is 'v343 (= v354 do Painel): itens do checklist (lista de textos) que o modelo põe na Nova tarefa.';
comment on column public.gestao_subtarefa_modelos.na_criacao is 'v343 (= v354 do Painel): aparece em "Usar modelo" na Nova tarefa.';
comment on table public.gestao_subtarefas is 'Subtarefas por tarefa (fonte de verdade da edicao). gestao_tarefas.subtarefas (jsonb) e ESPELHO reconstruido pelo trigger gestao_subtarefa_espelho_trg. Escrita so por authenticated com gestao_pode_editar_q(quadro-pai) AND gestao_ve_tarefa(id_tarefa) via RLS.';
comment on column public.gestao_subtarefas.tipo is 'v344: nome do tipo da subtarefa no Runrun (sincronização).';
comment on column public.gestao_subtarefas.etapa_nome is 'v344: nome da etapa da subtarefa no Runrun (sincronização).';
comment on column public.gestao_subtarefas.tipo_cor is 'v344: cor do tipo no Runrun, #RRGGBB (sincronização).';
comment on column public.gestao_subtarefas.alocados is 'v344: pessoas alocadas no Runrun: [{email, nome, feito}] (sincronização).';
comment on column public.gestao_subtarefas.tempo_trabalhado_seg is 'v344: horas trabalhadas no Runrun, em segundos (sincronização).';
comment on column public.gestao_subtarefas.progresso is 'v344: progresso do Runrun em % (tempo trabalhado / estimado; sincronização).';
comment on column public.gestao_subtarefas.inicio_desejado is 'v344: início desejado no Runrun (sincronização).';
comment on column public.gestao_subtarefas.entrega_desejada is 'v344 (= v358 do Painel): entrega desejada no Runrun, data e hora.';
comment on table public.gestao_tarefa_historico is 'Trilha de movimentacoes por tarefa (uma linha por campo alterado). Escrita EXCLUSIVA do trigger gestao_tarefa_historico_trg (AFTER, SECURITY DEFINER, zero HTTP). Leitura via PostgREST por authenticated, gated pela policy que reusa gestao_ve_tarefa(id_tarefa). O front (G1.2) mescla com gestao_comentarios por created_at na sidebar do TarefaModal.';
comment on table public.gestao_tarefa_vinculados is 'Vinculos multiplos por tarefa (responsavel|seguidor por e-mail). ESCRITA SOMENTE por public.gestao_vincular/gestao_desvincular (SECURITY DEFINER, v195) — authenticated nao tem INSERT/DELETE desde a v196. gestao_tarefas.responsavel e espelhado do vinculo tipo=responsavel pelo trigger v187.';
comment on column public.gestao_tarefas.runrun_id is 'Id do cartao no Runrun.it (chave de idempotencia do import F4). NULL nas tarefas nativas.';
comment on column public.gestao_tarefas.origem is 'Snapshot cru do cartao Runrun no momento do import (board/stage/type/tags/url). Auditoria.';
comment on column public.gestao_tarefas.id_unidade is 'v294: unidade da tarefa (trigger). null = empresa toda (visível a quem tem o setor).';
comment on column public.gestao_tarefas.id_empresa is 'v338: empresa do cadastro (empresas). Ligada à mão (só quem vê a empresa), pela sugestão confirmada ou, na criação, por origem.id_empresa (automação de SST).';
comment on column public.gestao_tarefas.tempo_estimado_min is 'v341 (Painel v353): tempo estimado da tarefa, em minutos (comparado com o gestao_tempo apontado).';
comment on table public.gestao_vinculo_log is 'Trilha de autoria dos vinculos por tarefa. Escrita SO dentro de gestao_vincular/gestao_desvincular (SECURITY DEFINER). authenticated nao tem DML direto; SELECT gated por gestor do quadro-pai OU admin.';

-- ============================================================================
-- FUNÇÕES (183) — corpos completos, como estão em produção
-- ============================================================================
-- ----------------------------------------------------------------------------
-- ACESSO E PERMISSÕES (membros, equipes, níveis, pedidos, perfis, unidades)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_aberto_guarda_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if new.aberta_nivel is distinct from old.aberta_nivel and coalesce(current_setting('gestao.definir_aberto', true), '') <> '1' then
    raise exception 'abrir ou fechar para toda a Gestão é pelo Compartilhar (gestores da Gestão)';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_acessos_efetivos(p_email text DEFAULT NULL::text, p_id_quadro text DEFAULT NULL::text)
 RETURNS TABLE(email text, nome text, id_quadro text, quadro text, nivel gestao_nivel, origens jsonb, unidades text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
begin
  if not coalesce(public.gestao_eh_gestor(public.gestao_email()), false) then
    raise exception 'apenas gestores da Gestão veem os acessos' using errcode = '42501';
  end if;

  return query
  with pessoas as (
    select lower(u.email)::text as email, u.nome::text as nome, public.gestao_papel_de(u.email) as papel
      from public.usuarios u
     where u.ativo = true
       and u.perfil is distinct from 'Cliente'
       and (p_email is null or lower(u.email) = lower(p_email))
  ), quadros as (
    select q.id_quadro, q.nome, q.id_pasta, q.id_espaco, q.aberta_nivel as aberta_lista, es0.aberta_nivel as aberto_espaco, es0.nome as nome_espaco
      from public.gestao_quadros q
      left join public.gestao_espacos es0 on es0.id = q.id_espaco
     where q.dono_email is null
       and (p_id_quadro is null or q.id_quadro = p_id_quadro)
  )
  select p.email, p.nome, q.id_quadro::text, q.nome::text, n.nivel,
         case when p.papel in ('owner', 'admin') then jsonb_build_array(jsonb_build_object('tipo', 'gestor'))
         else coalesce((
           select jsonb_agg(jsonb_build_object(
                    'tipo', case when a.id_equipe is null then 'direto' else 'equipe' end,
                    'equipe', e.nome,
                    'recurso', a.recurso_tipo,
                    'nome_recurso', case a.recurso_tipo when 'list' then q.nome when 'folder' then pa.nome else es.nome end,
                    'nivel', public.gestao_nivel_menor(a.nivel, (select mm.nivel from public.gestao_equipe_membros mm where a.id_equipe is not null and mm.id_equipe = a.id_equipe and lower(mm.usuario_email) = p.email)),
                    'restritivo', coalesce(a.restritivo, false))
                  order by case a.recurso_tipo when 'list' then 1 when 'folder' then 2 else 3 end, e.nome nulls first)
             from public.gestao_acessos a
             left join public.gestao_equipes e on e.id = a.id_equipe
             left join public.gestao_pastas pa on a.recurso_tipo = 'folder' and pa.id::text = a.recurso_id
             left join public.gestao_espacos es on a.recurso_tipo = 'space' and es.id::text = a.recurso_id
            where (lower(a.usuario_email) = p.email or a.id_equipe in (select public.gestao_equipes_de(p.email)))
              and ((a.recurso_tipo = 'list' and a.recurso_id = q.id_quadro)
                or (a.recurso_tipo = 'folder' and a.recurso_id = q.id_pasta::text)
                or (a.recurso_tipo = 'space' and a.recurso_id = q.id_espaco::text))
         ), '[]'::jsonb)
         -- v383: lista (ou, sem ela, espaço) aberta para toda a Gestão
         || case when coalesce(q.aberta_lista, q.aberto_espaco) is null then '[]'::jsonb
                 else jsonb_build_array(jsonb_build_object(
                        'tipo', 'aberta',
                        'recurso', case when q.aberta_lista is not null then 'list' else 'space' end,
                        'nome_recurso', case when q.aberta_lista is not null then q.nome else q.nome_espaco end,
                        'nivel', coalesce(q.aberta_lista, q.aberto_espaco))) end
         end,
         (select m.unidades from public.gestao_membros m where lower(m.usuario_email) = p.email and m.ativo limit 1)
    from pessoas p
    cross join quadros q
    cross join lateral (select public.gestao_resolver_nivel(p.email, 'list', q.id_quadro) as nivel) n
   where p.papel is not null
     and n.nivel is not null
   order by p.nome, q.nome;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_alterar_acesso(p_alvo text, p_acao gestao_acao, p_recurso_tipo gestao_recurso, p_recurso_id text, p_nivel_novo gestao_nivel, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text := public.gestao_email(); v_papel public.gestao_papel; v_ator_nivel public.gestao_nivel;
  v_ant public.gestao_nivel; v_log uuid; v_papel_legado text; v_id_quadro text;
begin
  -- v383: motivo opcional (decisão do usuário, 01/12/2026). O histórico continua exigindo 5+ letras (check da v115),
  -- então o vazio vira "sem motivo informado" e o curto ganha o complemento.
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    p_motivo := case when trim(coalesce(p_motivo, '')) = '' then 'sem motivo informado' else 'sem motivo informado: ' || trim(p_motivo) end;
  end if;
  v_papel := public.gestao_papel_de(v_ator);
  if v_papel is null then raise exception 'apenas membros da Gestão podem gerenciar acesso'; end if;
  if v_papel = 'membro' then
    v_ator_nivel := public.gestao_resolver_nivel(v_ator, p_recurso_tipo, p_recurso_id);
    if v_ator_nivel is null or public.gestao_nivel_ord(v_ator_nivel) < 3 then raise exception 'sem permissão para gerenciar acesso neste recurso'; end if;
    -- v304: nenhum nível "vê todas as tarefas" é delegável por membro (antes só o full)
    if public.gestao_nivel_ve_todas(p_nivel_novo) then raise exception 'só gestor concede acesso a todas as tarefas do quadro'; end if;
    if public.gestao_nivel_ord(p_nivel_novo) > public.gestao_nivel_ord(v_ator_nivel) then raise exception 'não é possível conceder nível acima do próprio'; end if;
  end if;
  v_ant := (select nivel from public.gestao_acessos where lower(usuario_email)=lower(p_alvo) and recurso_tipo=p_recurso_tipo and recurso_id=p_recurso_id);
  if p_acao in ('removeu','revogou') then
    delete from public.gestao_acessos where lower(usuario_email)=lower(p_alvo) and recurso_tipo=p_recurso_tipo and recurso_id=p_recurso_id;
  else
    v_papel_legado := case when public.gestao_nivel_ord(p_nivel_novo) >= 3 then 'editor' else 'viewer' end;
    v_id_quadro := case when p_recurso_tipo = 'list' then p_recurso_id else null end;
    insert into public.gestao_acessos (id, usuario_email, recurso_tipo, recurso_id, nivel, concedido_por, id_quadro, papel)
      values (gen_random_uuid(), p_alvo, p_recurso_tipo, p_recurso_id, p_nivel_novo, v_ator, v_id_quadro, v_papel_legado)
    on conflict (lower(usuario_email), recurso_tipo, recurso_id) do update
      set nivel = excluded.nivel, concedido_por = excluded.concedido_por,
          id_quadro = excluded.id_quadro, papel = excluded.papel;
  end if;
  insert into public.gestao_acesso_log (ator_email, alvo_email, acao, recurso_tipo, recurso_id, nivel_anterior, nivel_novo, motivo)
    values (v_ator, p_alvo, p_acao, p_recurso_tipo, p_recurso_id, v_ant,
            case when p_acao in ('removeu','revogou') then null else p_nivel_novo end, p_motivo)
    returning id into v_log;
  return v_log;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_colaboradores_visiveis()
 RETURNS TABLE(usuario_email text, nome text, id_quadro text, equipes text[], papel_gestao text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with eu as (select public.gestao_email() as email),
  base as (
    select lower(u.email) as email, u.nome
      from public.usuarios u, eu
     where coalesce(u.ativo,true) and u.perfil <> 'Cliente' and lower(u.email) <> lower(eu.email)
       and public.gestao_papel_de(u.email) is not null
       -- v358: todos só para o dono da Gestão e o Admin do sistema; o supervisor, só as equipes dele.
       and (public.gestao_ve_todos_colaboradores(eu.email) or public.gestao_supervisiona(eu.email, u.email))
  )
  select b.email, b.nome, q.id_quadro,
         coalesce((select array_agg(e.nome order by e.nome) from public.gestao_equipe_membros m join public.gestao_equipes e on e.id=m.id_equipe and e.ativo where lower(m.usuario_email)=b.email), '{}'::text[]),
         public.gestao_papel_de(b.email)::text
    from base b
    left join public.gestao_quadros q on lower(q.dono_email)=b.email
   order by b.nome;
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_decidir_pedido(p_id uuid, p_aprovar boolean, p_id_equipe uuid DEFAULT NULL::uuid, p_nivel gestao_nivel DEFAULT 'edit_all'::gestao_nivel, p_resposta text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text := public.gestao_email();
  p public.gestao_pedidos_acesso;
  v_lista text;
  v_pasta uuid;
  v_espaco uuid;
  v_equipe text;
  v_alcanca boolean;
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin decidem pedidos de acesso'; end if;
  select * into p from public.gestao_pedidos_acesso where id = p_id for update;
  if not found then raise exception 'pedido não encontrado'; end if;
  if p.status <> 'pendente' then raise exception 'este pedido já foi decidido'; end if;
  select nome, id_pasta, id_espaco into v_lista, v_pasta, v_espaco from public.gestao_quadros where id_quadro = p.id_quadro;

  if p_aprovar then
    if p_id_equipe is null then raise exception 'escolha a equipe em que a pessoa entra'; end if;
    select nome into v_equipe from public.gestao_equipes where id = p_id_equipe and ativo;
    if v_equipe is null then raise exception 'equipe não encontrada ou inativa'; end if;
    perform public.gestao_equipe_definir_membro(p_id_equipe, p.solicitante, 'membro', true);
    if p_nivel is not null and p_nivel::text <> 'full' then
      perform public.gestao_equipe_definir_nivel(p_id_equipe, p.solicitante, p_nivel, 'pedido de acesso aprovado');
    end if;
    v_alcanca := exists (select 1 from public.gestao_acessos a
                          where a.id_equipe = p_id_equipe and not coalesce(a.restritivo, false)
                            and ((a.recurso_tipo = 'list' and a.recurso_id = p.id_quadro)
                              or (a.recurso_tipo = 'folder' and a.recurso_id = v_pasta::text)
                              or (a.recurso_tipo = 'space' and a.recurso_id = v_espaco::text)));
    if not v_alcanca then
      perform public.gestao_equipe_alterar_acesso(p_id_equipe, 'list', p.id_quadro, 'full', 'pedido de acesso aprovado');
    end if;
    update public.gestao_pedidos_acesso
       set status = 'aprovado', decidido_por = v_ator, decidido_em = now(), resposta = nullif(btrim(coalesce(p_resposta, '')), ''), id_equipe = p_id_equipe
     where id = p_id;
    perform public.gestao_avisar(p.solicitante, 'acesso_decidido', format('Seu pedido de acesso à lista %s foi aprovado', v_lista), null, p.id_quadro, v_ator);
  else
    update public.gestao_pedidos_acesso
       set status = 'recusado', decidido_por = v_ator, decidido_em = now(), resposta = nullif(btrim(coalesce(p_resposta, '')), '')
     where id = p_id;
    -- recusado: sem id_quadro no aviso (a pessoa não abre a lista)
    perform public.gestao_avisar(p.solicitante, 'acesso_decidido',
      format('Seu pedido de acesso à lista %s foi recusado%s', v_lista, coalesce(': ' || nullif(btrim(coalesce(p_resposta, '')), ''), '')), null, null, v_ator);
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_definir_aberto(p_recurso_tipo text, p_recurso_id text, p_nivel gestao_nivel, p_motivo text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text := public.gestao_email();
  v_ant public.gestao_nivel;
  v_motivo text := trim(coalesce(p_motivo, ''));
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin abrem ou fecham para toda a Gestão'; end if;
  if p_nivel is not null and p_nivel::text not in ('view_all', 'comment_all', 'edit_all') then
    raise exception 'aberto só como Leitor, Comentarista ou Editor (vendo todas as tarefas)';
  end if;
  if length(v_motivo) < 5 then v_motivo := case when v_motivo = '' then 'sem motivo informado' else 'sem motivo informado: ' || v_motivo end; end if;
  perform set_config('gestao.definir_aberto', '1', true);
  if p_recurso_tipo = 'list' then
    select aberta_nivel into v_ant from public.gestao_quadros where id_quadro = p_recurso_id and dono_email is null;
    if not found then raise exception 'lista não encontrada (ou é um Meu Quadro)'; end if;
    update public.gestao_quadros set aberta_nivel = p_nivel where id_quadro = p_recurso_id;
  elsif p_recurso_tipo = 'space' then
    select aberta_nivel into v_ant from public.gestao_espacos where id::text = p_recurso_id;
    if not found then raise exception 'espaço não encontrado'; end if;
    update public.gestao_espacos set aberta_nivel = p_nivel where id::text = p_recurso_id;
  else
    raise exception 'só lista ou espaço';
  end if;
  perform set_config('gestao.definir_aberto', '', true);
  if v_ant is distinct from p_nivel then
    insert into public.gestao_acesso_log (ator_email, alvo_email, acao, recurso_tipo, recurso_id, nivel_anterior, nivel_novo, motivo)
    values (v_ator, '(toda a Gestão)', (case when p_nivel is null then 'revogou' else 'concedeu' end)::public.gestao_acao,
            p_recurso_tipo::public.gestao_recurso, p_recurso_id, v_ant, p_nivel, v_motivo);
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_definir_membro(p_alvo text, p_papel gestao_papel, p_ativo boolean, p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ator text := public.gestao_email(); v_ator_papel public.gestao_papel; v_ant public.gestao_papel; v_log uuid;
begin
  -- v383: motivo opcional (decisão do usuário, 01/12/2026). O histórico continua exigindo 5+ letras (check da v115),
  -- então o vazio vira "sem motivo informado" e o curto ganha o complemento.
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    p_motivo := case when trim(coalesce(p_motivo, '')) = '' then 'sem motivo informado' else 'sem motivo informado: ' || trim(p_motivo) end;
  end if;
  v_ator_papel := public.gestao_papel_de(v_ator);
  if v_ator_papel is null or v_ator_papel not in ('owner','admin') then raise exception 'apenas Owner/Admin gerenciam o roster'; end if;
  select papel into v_ant from public.gestao_membros where lower(usuario_email)=lower(p_alvo);
  if v_ator_papel = 'admin' and (p_papel = 'owner' or v_ant = 'owner') then
    raise exception 'admin não promove/altera owner';
  end if;
  insert into public.gestao_membros (usuario_email, papel, ativo, adicionado_por)
    values (p_alvo, p_papel, coalesce(p_ativo, true), v_ator)
  on conflict (lower(usuario_email)) do update set papel=excluded.papel, ativo=excluded.ativo;
  insert into public.gestao_acesso_log (ator_email, alvo_email, acao, motivo)
    values (v_ator, p_alvo,
            (case when v_ant is null then 'convidou' when coalesce(p_ativo,true)=false then 'removeu' else 'alterou_papel' end)::public.gestao_acao,
            p_motivo)
    returning id into v_log;
  return v_log;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_definir_unidades(p_alvo text, p_unidades text[], p_motivo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_ator text := public.gestao_email(); v_log uuid; v_novas text[]; v_ant text[];
BEGIN
  -- v383: motivo opcional (decisão do usuário, 01/12/2026). O histórico continua exigindo 5+ letras (check da v115),
  -- então o vazio vira "sem motivo informado" e o curto ganha o complemento.
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    p_motivo := case when trim(coalesce(p_motivo, '')) = '' then 'sem motivo informado' else 'sem motivo informado: ' || trim(p_motivo) end;
  end if;
  IF NOT coalesce(public.gestao_eh_gestor(v_ator), false) THEN RAISE EXCEPTION 'apenas Owner/Admin definem unidades'; END IF;
  SELECT array_agg(gu.id_unidade ORDER BY gu.ordem) INTO v_novas
    FROM public.gestao_unidades gu WHERE gu.id_unidade = ANY (coalesce(p_unidades, '{}'));
  SELECT unidades INTO v_ant FROM public.gestao_membros WHERE lower(usuario_email) = lower(p_alvo);
  IF NOT FOUND THEN RAISE EXCEPTION 'usuário não é membro da Gestão'; END IF;
  UPDATE public.gestao_membros SET unidades = v_novas WHERE lower(usuario_email) = lower(p_alvo);
  INSERT INTO public.gestao_acesso_log (ator_email, alvo_email, acao, motivo)
    VALUES (v_ator, p_alvo, 'alterou_unidades',
            p_motivo || ' [' || coalesce(array_to_string(v_ant, ','), 'todas') || ' → ' || coalesce(array_to_string(v_novas, ','), 'todas') || ']')
    RETURNING id INTO v_log;
  RETURN v_log;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_eh_gestor(p_email text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(public.gestao_papel_de(p_email) in ('owner','admin'), false);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_email()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$ select lower(auth.jwt()->>'email') $function$
;

CREATE OR REPLACE FUNCTION public.gestao_email_ou_nulo()
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  return public.gestao_email();
exception when others then
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipe_alterar_acesso(p_id_equipe uuid, p_recurso_tipo gestao_recurso, p_recurso_id text, p_nivel gestao_nivel, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ator text := public.gestao_email(); v_nome text; v_ant public.gestao_nivel;
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin gerenciam equipes'; end if;
  -- v383: motivo opcional (decisão do usuário, 01/12/2026). O histórico continua exigindo 5+ letras (check da v115),
  -- então o vazio vira "sem motivo informado" e o curto ganha o complemento.
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    p_motivo := case when trim(coalesce(p_motivo, '')) = '' then 'sem motivo informado' else 'sem motivo informado: ' || trim(p_motivo) end;
  end if;
  select nome into v_nome from public.gestao_equipes where id=p_id_equipe;
  if v_nome is null then raise exception 'equipe não encontrada'; end if;
  select nivel into v_ant from public.gestao_acessos where id_equipe=p_id_equipe and recurso_tipo=p_recurso_tipo and recurso_id=p_recurso_id;
  if p_nivel is null then
    delete from public.gestao_acessos where id_equipe=p_id_equipe and recurso_tipo=p_recurso_tipo and recurso_id=p_recurso_id;
  else
    insert into public.gestao_acessos (id, id_equipe, usuario_email, papel, id_quadro, recurso_tipo, recurso_id, nivel, concedido_por)
      values (gen_random_uuid(), p_id_equipe, null, case when p_nivel in ('edit','full') then 'editor' else 'viewer' end,
              case when p_recurso_tipo='list' then p_recurso_id else null end, p_recurso_tipo, p_recurso_id, p_nivel, v_ator)
    on conflict (id_equipe, recurso_tipo, recurso_id) where id_equipe is not null
      do update set nivel=excluded.nivel, papel=excluded.papel, concedido_por=excluded.concedido_por;
  end if;
  insert into public.gestao_acesso_log (ator_email, alvo_email, acao, recurso_tipo, recurso_id, nivel_anterior, nivel_novo, motivo)
    values (v_ator, 'equipe:'||v_nome, (case when p_nivel is null then 'revogou' else 'concedeu' end)::public.gestao_acao, p_recurso_tipo, p_recurso_id, v_ant, p_nivel, p_motivo);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipe_da_lista(p_id_quadro text)
 RETURNS TABLE(email text, nome text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pasta uuid; v_espaco uuid; v_dono text;
begin
  if not coalesce(public.gestao_pode_ver(p_id_quadro), false) then
    raise exception 'sem acesso a este quadro' using errcode = '42501';
  end if;
  select q.id_pasta, q.id_espaco, q.dono_email into v_pasta, v_espaco, v_dono from public.gestao_quadros q where q.id_quadro = p_id_quadro;

  return query
  with concessoes as (
    select a.usuario_email, a.id_equipe
      from public.gestao_acessos a
     where (a.recurso_tipo = 'list' and a.recurso_id = p_id_quadro)
        or (a.recurso_tipo = 'folder' and a.recurso_id = v_pasta::text)
        or (a.recurso_tipo = 'space' and a.recurso_id = v_espaco::text)
  ),
  emails as (
    select lower(c.usuario_email) as e from concessoes c where c.usuario_email is not null
    union
    select lower(m.usuario_email)
      from concessoes c
      join public.gestao_equipes eq on eq.id = c.id_equipe and eq.ativo
      join public.gestao_equipe_membros m on m.id_equipe = c.id_equipe
    union
    select lower(v_dono) where v_dono is not null
  )
  select lower(u.email)::text, u.nome::text
    from public.usuarios u
    join emails x on x.e = lower(u.email)
   where coalesce(u.ativo, true)
     and u.perfil is distinct from 'Cliente'
   order by u.nome;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipe_definir_membro(p_id_equipe uuid, p_email text, p_papel text, p_ativo boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ator text := public.gestao_email(); v_nome text; v_existia boolean; v_roster_inativo boolean;
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin gerenciam equipes'; end if;
  select nome into v_nome from public.gestao_equipes where id=p_id_equipe;
  if v_nome is null then raise exception 'equipe não encontrada'; end if;
  if coalesce(p_papel,'membro') not in ('membro','supervisor') then raise exception 'papel inválido'; end if;
  if not exists (select 1 from public.usuarios u where lower(u.email)=lower(p_email) and coalesce(u.ativo,true) and u.perfil <> 'Cliente') then
    raise exception 'usuário % não existe, está inativo ou é Cliente', p_email;
  end if;
  v_existia := exists (select 1 from public.gestao_equipe_membros where id_equipe=p_id_equipe and lower(usuario_email)=lower(p_email));
  if coalesce(p_ativo,true) then
    insert into public.gestao_equipe_membros (id_equipe, usuario_email, papel, created_by)
      values (p_id_equipe, lower(p_email), coalesce(p_papel,'membro'), v_ator)
    on conflict (id_equipe, lower(usuario_email)) do update set papel=excluded.papel;
    if exists (select 1 from public.gestao_membros where lower(usuario_email)=lower(p_email) and papel in ('owner','admin') and not ativo) then
      raise exception 'usuário % é owner/admin desativado no roster: reative-o em "Membros e acessos" antes', p_email;
    end if;
    v_roster_inativo := exists (select 1 from public.gestao_membros where lower(usuario_email)=lower(p_email) and papel='membro' and not ativo);
    insert into public.gestao_membros (usuario_email, papel, ativo, adicionado_por)
      values (lower(p_email), 'membro', true, v_ator)
    on conflict (lower(usuario_email)) do update set ativo = true
      where public.gestao_membros.papel = 'membro';
    insert into public.gestao_acesso_log (ator_email, alvo_email, acao, motivo)
      values (v_ator, lower(p_email), (case when v_existia then 'alterou_papel' else 'convidou' end)::public.gestao_acao,
              'equipe "'||v_nome||'" ('||coalesce(p_papel,'membro')||')'||case when v_roster_inativo then ' — reativou no roster' else '' end);
  else
    delete from public.gestao_equipe_membros where id_equipe=p_id_equipe and lower(usuario_email)=lower(p_email);
    insert into public.gestao_acesso_log (ator_email, alvo_email, acao, motivo)
      values (v_ator, lower(p_email), 'removeu', 'saiu da equipe "'||v_nome||'"');
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipe_definir_nivel(p_id_equipe uuid, p_email text, p_nivel gestao_nivel, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ator text := public.gestao_email(); v_nome text; v_ant public.gestao_nivel;
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin gerenciam equipes'; end if;
  if p_nivel is null then raise exception 'escolha o nível'; end if;
  -- v383: motivo opcional (decisão do usuário, 01/12/2026). O histórico continua exigindo 5+ letras (check da v115),
  -- então o vazio vira "sem motivo informado" e o curto ganha o complemento.
  if length(trim(coalesce(p_motivo, ''))) < 5 then
    p_motivo := case when trim(coalesce(p_motivo, '')) = '' then 'sem motivo informado' else 'sem motivo informado: ' || trim(p_motivo) end;
  end if;
  select nome into v_nome from public.gestao_equipes where id = p_id_equipe;
  if v_nome is null then raise exception 'equipe não encontrada'; end if;
  select nivel into v_ant from public.gestao_equipe_membros where id_equipe = p_id_equipe and lower(usuario_email) = lower(p_email) for update;
  if not found then raise exception 'a pessoa não está na equipe'; end if;
  if v_ant = p_nivel then return; end if;
  update public.gestao_equipe_membros set nivel = p_nivel where id_equipe = p_id_equipe and lower(usuario_email) = lower(p_email);
  insert into public.gestao_acesso_log (ator_email, alvo_email, acao, nivel_anterior, nivel_novo, motivo)
  values (v_ator, lower(p_email), 'alterou_nivel', v_ant, p_nivel, 'equipe "' || v_nome || '": ' || trim(p_motivo));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipe_definir_padrao(p_id_equipe uuid, p_nivel gestao_nivel, p_aplicar boolean DEFAULT false, p_motivo text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text := public.gestao_email();
  v_ant public.gestao_nivel;
  v_nome text;
  v_motivo text := trim(coalesce(p_motivo, ''));
  n int := 0;
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin gerenciam equipes'; end if;
  if p_nivel is null then raise exception 'escolha o papel padrão'; end if;
  select nivel_padrao, nome into v_ant, v_nome from public.gestao_equipes where id = p_id_equipe for update;
  if v_nome is null then raise exception 'equipe não encontrada'; end if;
  if length(v_motivo) < 5 then v_motivo := case when v_motivo = '' then 'sem motivo informado' else 'sem motivo informado: ' || v_motivo end; end if;
  update public.gestao_equipes set nivel_padrao = p_nivel where id = p_id_equipe;
  if coalesce(p_aplicar, false) and v_ant is distinct from p_nivel then
    update public.gestao_equipe_membros set nivel = p_nivel
     where id_equipe = p_id_equipe and coalesce(nivel, 'full') = v_ant;
    get diagnostics n = row_count;
  end if;
  if v_ant is distinct from p_nivel then
    insert into public.gestao_acesso_log (ator_email, alvo_email, acao, nivel_anterior, nivel_novo, motivo)
    values (v_ator, '(equipe) ' || p_id_equipe::text, 'alterou_nivel', v_ant, p_nivel,
            format('papel padrão da equipe "%s"%s: %s', v_nome, case when n > 0 then format(' (aplicado a %s pessoa(s))', n) else '' end, v_motivo));
  end if;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipe_excluir(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not coalesce(public.gestao_eh_gestor(public.gestao_email()), false) then raise exception 'apenas Owner/Admin gerenciam equipes'; end if;
  insert into public.gestao_acesso_log (ator_email, alvo_email, acao, recurso_tipo, recurso_id, nivel_anterior, nivel_novo, motivo)
    select public.gestao_email(), 'equipe:'||e.nome, 'revogou'::public.gestao_acao, a.recurso_tipo, a.recurso_id, a.nivel, null, 'equipe excluída'
      from public.gestao_acessos a join public.gestao_equipes e on e.id=a.id_equipe where a.id_equipe=p_id;
  delete from public.gestao_equipes where id=p_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipe_salvar(p_id uuid, p_nome text, p_descricao text, p_ativo boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ator text := public.gestao_email(); v_id uuid;
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin gerenciam equipes'; end if;
  if length(trim(coalesce(p_nome,''))) < 2 then raise exception 'nome da equipe obrigatório'; end if;
  if p_id is null then
    insert into public.gestao_equipes (nome, descricao, ativo, created_by) values (trim(p_nome), p_descricao, coalesce(p_ativo,true), v_ator) returning id into v_id;
  else
    if coalesce(p_ativo,true) = false and exists (select 1 from public.gestao_equipes where id=p_id and ativo) then
      insert into public.gestao_acesso_log (ator_email, alvo_email, acao, recurso_tipo, recurso_id, nivel_anterior, nivel_novo, motivo)
        select v_ator, 'equipe:'||e.nome, 'revogou'::public.gestao_acao, a.recurso_tipo, a.recurso_id, a.nivel, null, 'equipe desativada (grants suspensos)'
          from public.gestao_acessos a join public.gestao_equipes e on e.id=a.id_equipe where a.id_equipe=p_id;
    end if;
    update public.gestao_equipes set nome=trim(p_nome), descricao=p_descricao, ativo=coalesce(p_ativo,true) where id=p_id returning id into v_id;
    if v_id is null then raise exception 'equipe não encontrada'; end if;
  end if;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipes_de(p_email text)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.id_equipe from public.gestao_equipe_membros m
    join public.gestao_equipes e on e.id = m.id_equipe and e.ativo
   where lower(m.usuario_email) = lower(p_email);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_equipes_supervisionadas(p_email text)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select m.id_equipe from public.gestao_equipe_membros m
    join public.gestao_equipes e on e.id = m.id_equipe and e.ativo
   where lower(m.usuario_email) = lower(p_email) and m.papel = 'supervisor';
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_listas_sem_acesso()
 RETURNS TABLE(id_quadro text, nome text, caminho text, pedido_pendente boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare v_email text := public.gestao_email();
begin
  if v_email is null or public.gestao_papel_de(v_email) is null then return; end if;
  if coalesce(public.gestao_eh_gestor(v_email), false) then return; end if;
  return query
  select q.id_quadro::text, q.nome::text,
         concat_ws(' › ', e.nome, pa.nome, q.nome)::text,
         exists (select 1 from public.gestao_pedidos_acesso p where p.solicitante = v_email and p.id_quadro = q.id_quadro and p.status = 'pendente')
    from public.gestao_quadros q
    left join public.gestao_espacos e on e.id = q.id_espaco
    left join public.gestao_pastas pa on pa.id = q.id_pasta
   where q.dono_email is null
     and public.gestao_resolver_nivel(v_email, 'list', q.id_quadro) is null
   order by e.nome nulls last, pa.nome nulls first, q.nome;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_meu_nivel(p_recurso_tipo gestao_recurso, p_recurso_id text)
 RETURNS gestao_nivel
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.gestao_resolver_nivel(public.gestao_email(), p_recurso_tipo, p_recurso_id); $function$
;

CREATE OR REPLACE FUNCTION public.gestao_meu_papel()
 RETURNS gestao_papel
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.gestao_papel_de(public.gestao_email()); $function$
;

CREATE OR REPLACE FUNCTION public.gestao_meu_quadro()
 RETURNS text
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ select public.gestao_quadro_pessoal_de(public.gestao_email()); $function$
;

CREATE OR REPLACE FUNCTION public.gestao_meu_quadro_dono_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_dono text;
begin
  if new.id_tarefa_pai is not null then return null; end if;
  if coalesce(current_setting('gestao.in_google_sync', true), '') = 'on' then return null; end if;
  select lower(dono_email) into v_dono from public.gestao_quadros where id_quadro = new.id_quadro;
  if v_dono is null or v_dono = '' then return null; end if;
  if exists (select 1 from public.gestao_tarefa_vinculados
              where id_tarefa = new.id_tarefa and tipo = 'responsavel') then
    return null;
  end if;
  insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
  values (new.id_tarefa, v_dono, 'responsavel', 'meu-quadro')
  on conflict (id_tarefa, usuario_email, tipo) do nothing;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_nivel_menor(a gestao_nivel, b gestao_nivel)
 RETURNS gestao_nivel
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case
    when a is null then b
    when b is null then a
    when public.gestao_nivel_ve_todas(a) and public.gestao_nivel_ve_todas(b) then
      (case least(public.gestao_nivel_ord(a), public.gestao_nivel_ord(b)) when 4 then 'full' when 3 then 'edit_all' when 2 then 'comment_all' else 'view_all' end)::public.gestao_nivel
    else
      (case least(public.gestao_nivel_ord(a), public.gestao_nivel_ord(b)) when 4 then 'edit' when 3 then 'edit' when 2 then 'comment' else 'view' end)::public.gestao_nivel
  end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_nivel_ord(n gestao_nivel)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select case n::text
           when 'view' then 1 when 'view_all' then 1
           when 'comment' then 2 when 'comment_all' then 2
           when 'edit' then 3 when 'edit_all' then 3
           when 'full' then 4
         end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_nivel_ve_todas(n gestao_nivel)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(n::text in ('full', 'edit_all', 'view_all', 'comment_all'), false)
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_norm_unidade(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT nullif(trim(regexp_replace(translate(lower(coalesce(p,'')),
    'áàâãäéèêëíìîïóòôõöúùûüç-_', 'aaaaaeeeeiiiiooooouuuuc  '), '\s+', ' ', 'g')), '');
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_papel_de(p_email text)
 RETURNS gestao_papel
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_papel public.gestao_papel;
begin
  -- v388: o perfil Admin do painel não vira mais 'owner' aqui; o papel é o de gestao_membros, como para todos.
  select papel into v_papel from public.gestao_membros where lower(usuario_email)=lower(p_email) and ativo limit 1;
  return v_papel;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_pedir_acesso(p_id_quadro text, p_mensagem text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_email text := public.gestao_email();
  v_nome text;
  v_lista text;
  v_id uuid;
  g record;
begin
  if v_email is null or public.gestao_papel_de(v_email) is null then raise exception 'só quem está na Gestão pede acesso a uma lista'; end if;
  select nome into v_lista from public.gestao_quadros where id_quadro = p_id_quadro and dono_email is null;
  if v_lista is null then raise exception 'lista não encontrada'; end if;
  if public.gestao_resolver_nivel(v_email, 'list', p_id_quadro) is not null then raise exception 'você já tem acesso a esta lista'; end if;
  select id into v_id from public.gestao_pedidos_acesso where solicitante = v_email and id_quadro = p_id_quadro and status = 'pendente';
  if v_id is not null then return v_id; end if;
  insert into public.gestao_pedidos_acesso (solicitante, id_quadro, mensagem)
  values (v_email, p_id_quadro, nullif(left(btrim(coalesce(p_mensagem, '')), 500), ''))
  returning id into v_id;
  select coalesce(nullif(btrim(nome), ''), v_email) into v_nome from public.usuarios where lower(email) = v_email limit 1;
  for g in
    select lower(u.email) as email from public.usuarios u
     where coalesce(u.ativo, true) and u.perfil <> 'Cliente' and coalesce(public.gestao_eh_gestor(lower(u.email)), false)
  loop
    perform public.gestao_avisar(g.email, 'pedido_acesso', format('%s pediu acesso à lista %s', coalesce(v_nome, v_email), v_lista), null, p_id_quadro, v_email);
  end loop;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_pessoas_do_quadro(p_id_quadro text)
 RETURNS TABLE(email text, nome text, nivel gestao_nivel)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_nome text;
begin
  if not coalesce(public.gestao_pode_ver(p_id_quadro), false) then
    raise exception 'sem acesso a este quadro' using errcode = '42501';
  end if;
  select lower(q.nome) into v_nome from public.gestao_quadros q where q.id_quadro = p_id_quadro;
  return query
  with da_equipe as (
    -- equipe da base: o nome de um contém o do outro ("Campos" ↔ "Campos dos Goytacazes")
    select distinct lower(em.usuario_email) as email
      from public.gestao_equipes e
      join public.gestao_equipe_membros em on em.id_equipe = e.id
     where e.ativo and v_nome is not null
       and (position(v_nome in lower(e.nome)) > 0 or position(lower(e.nome) in v_nome) > 0)
  )
  select lower(u.email)::text, u.nome::text, n.nivel
    from public.usuarios u
    cross join lateral (select public.gestao_resolver_nivel(u.email, 'list', p_id_quadro) as nivel) n
   where coalesce(u.ativo, true)
     and u.perfil is distinct from 'Cliente'
     and (lower(u.email) in (select d.email from da_equipe d)
          or (n.nivel is not null
              and coalesce(public.gestao_papel_de(u.email)::text, '') not in ('owner', 'admin')))
   order by u.nome;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_pode_configurar_q(p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(public.gestao_resolver_nivel(public.gestao_email(), 'list', p)::text = 'full', false);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_pode_editar_q(p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(public.gestao_nivel_ord(public.gestao_resolver_nivel(public.gestao_email(), 'list', p)) >= 3, false);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_pode_ver(p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.gestao_resolver_nivel(public.gestao_email(), 'list', p) is not null;
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_quadro_pessoal_de(p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ator text := public.gestao_email(); v_id text; v_nome text;
begin
  if v_ator is null then raise exception 'sem sessão'; end if;
  if not coalesce((lower(v_ator)=lower(p_email) or coalesce(public.gestao_eh_gestor(v_ator), false) or coalesce(public.gestao_supervisiona(v_ator, p_email), false)), false) then
    raise exception 'sem permissão para abrir o Meu Quadro de %', p_email;
  end if;
  if public.gestao_papel_de(p_email) is null then raise exception 'usuário % não é membro da Gestão', p_email; end if;
  select id_quadro into v_id from public.gestao_quadros where lower(dono_email)=lower(p_email);
  if v_id is not null then return v_id; end if;
  select nome into v_nome from public.usuarios where lower(email)=lower(p_email);
  v_id := 'QDR-ME' || upper(substr(md5(lower(p_email)), 1, 6));
  insert into public.gestao_quadros (id_quadro, nome, descricao, created_by, dono_email, ordem, restrito)
    values (v_id, 'Meu Quadro — '||coalesce(v_nome, p_email), 'Quadro pessoal (criado automaticamente)', v_ator, lower(p_email), 999, false)
  on conflict (id_quadro) do nothing;
  select id_quadro into v_id from public.gestao_quadros where lower(dono_email)=lower(p_email);
  if v_id is null then raise exception 'id do Meu Quadro de % já está ocupado por outro quadro — avise a TI', p_email; end if;
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_quadros_protege_dono()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' and new.dono_email is not null then raise exception 'Meu Quadro só nasce pelo RPC gestao_quadro_pessoal_de'; end if;
    if tg_op = 'UPDATE' and new.dono_email is distinct from old.dono_email then raise exception 'dono_email não pode ser alterado por DML'; end if;
    if tg_op = 'UPDATE' and new.dono_email is not null and (new.id_espaco is distinct from old.id_espaco or new.id_pasta is distinct from old.id_pasta) then
      raise exception 'Meu Quadro não pertence a espaço/pasta'; end if;
    if tg_op = 'DELETE' and old.dono_email is not null then raise exception 'Meu Quadro não pode ser apagado por DML'; end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_resolver_nivel(p_email text, p_recurso_tipo gestao_recurso, p_recurso_id text)
 RETURNS gestao_nivel
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_papel public.gestao_papel; v_quadro text; v_pasta uuid; v_espaco uuid; v_dono text;
  v_esp int; v_cap int; v_todas boolean; v_teto int; v_teto_todas boolean; v_aberto public.gestao_nivel;
begin
  v_papel := public.gestao_papel_de(p_email);
  if v_papel is null then return null; end if;
  if v_papel in ('owner','admin') then return 'full'; end if;

  if    p_recurso_tipo='task' then select id_quadro into v_quadro from public.gestao_tarefas where id_tarefa=p_recurso_id;
  elsif p_recurso_tipo='list' then v_quadro := p_recurso_id; end if;
  if v_quadro is not null then select id_espaco, id_pasta, dono_email, aberta_nivel into v_espaco, v_pasta, v_dono, v_aberto from public.gestao_quadros where id_quadro=v_quadro;
  elsif p_recurso_tipo='folder' then v_pasta := p_recurso_id::uuid; select id_espaco into v_espaco from public.gestao_pastas where id=v_pasta;
  elsif p_recurso_tipo='space' then v_espaco := p_recurso_id::uuid; end if;

  -- Meu Quadro: dono = full; supervisor da equipe do dono = edit; ninguém mais (não herda grant).
  if v_dono is not null then
    if lower(v_dono) = lower(p_email) then return 'full'; end if;
    if public.gestao_supervisiona(p_email, v_dono) then return 'edit'; end if;
    return null;
  end if;

  -- Grant mais específico (task > list > folder > space). Principal = o próprio e-mail OU uma
  -- equipe ativa em que ele é membro. Na mesma especificidade os grants somam: a maior
  -- capacidade, e "vê todas" se algum deles vê.
  select max(case a.recurso_tipo when 'task' then 4 when 'list' then 3 when 'folder' then 2 else 1 end) into v_esp
    from public.gestao_acessos a
   where (lower(a.usuario_email)=lower(p_email) or a.id_equipe in (select public.gestao_equipes_de(p_email)))
     and ((a.recurso_tipo='task' and p_recurso_tipo='task' and a.recurso_id=p_recurso_id) or (a.recurso_tipo='list' and a.recurso_id=v_quadro)
       or (a.recurso_tipo='folder' and a.recurso_id=v_pasta::text) or (a.recurso_tipo='space' and a.recurso_id=v_espaco::text));
  -- v383: lista ou espaço ABERTO para toda a Gestão = piso para todo membro (o papel escolhido, vendo todas). A lista vale
  -- mais que o espaço; sem nenhum dos dois, fica como antes.
  if v_aberto is null and v_espaco is not null then select aberta_nivel into v_aberto from public.gestao_espacos where id = v_espaco; end if;
  if v_esp is null and v_aberto is null then return null; end if;

  -- v366: acesso que vem por EQUIPE vale no nível do MEMBRO (o menor entre o do acesso da equipe e o dele).
  select max(public.gestao_nivel_ord(public.gestao_nivel_menor(a.nivel, m.nivel))),
         bool_or(public.gestao_nivel_ve_todas(public.gestao_nivel_menor(a.nivel, m.nivel))) into v_cap, v_todas
    from public.gestao_acessos a
    left join public.gestao_equipe_membros m on a.id_equipe is not null and m.id_equipe = a.id_equipe and lower(m.usuario_email) = lower(p_email)
   where (lower(a.usuario_email)=lower(p_email) or a.id_equipe in (select public.gestao_equipes_de(p_email)))
     and ((a.recurso_tipo='task' and p_recurso_tipo='task' and a.recurso_id=p_recurso_id) or (a.recurso_tipo='list' and a.recurso_id=v_quadro)
       or (a.recurso_tipo='folder' and a.recurso_id=v_pasta::text) or (a.recurso_tipo='space' and a.recurso_id=v_espaco::text))
     and case a.recurso_tipo when 'task' then 4 when 'list' then 3 when 'folder' then 2 else 1 end = v_esp;

  -- v383: o aberto soma como mais um grant (a maior capacidade; e vê todas).
  if v_aberto is not null then
    v_cap := greatest(coalesce(v_cap, 0), public.gestao_nivel_ord(v_aberto));
    v_todas := true;
  end if;

  -- Restritivo: teto nos dois eixos (a menor capacidade; "vê todas" só se todos os tetos veem).
  select min(public.gestao_nivel_ord(public.gestao_nivel_menor(a.nivel, m.nivel))),
         bool_and(public.gestao_nivel_ve_todas(public.gestao_nivel_menor(a.nivel, m.nivel))) into v_teto, v_teto_todas
    from public.gestao_acessos a
    left join public.gestao_equipe_membros m on a.id_equipe is not null and m.id_equipe = a.id_equipe and lower(m.usuario_email) = lower(p_email)
   where (lower(a.usuario_email)=lower(p_email) or a.id_equipe in (select public.gestao_equipes_de(p_email))) and a.restritivo
     and ((a.recurso_tipo='task' and p_recurso_tipo='task' and a.recurso_id=p_recurso_id) or (a.recurso_tipo='list' and a.recurso_id=v_quadro)
       or (a.recurso_tipo='folder' and a.recurso_id=v_pasta::text) or (a.recurso_tipo='space' and a.recurso_id=v_espaco::text));
  if v_teto is not null then
    v_cap := least(v_cap, v_teto);
    v_todas := v_todas and v_teto_todas;
  end if;

  -- v381: capacidade 3 vendo todas = Editor de todas (edit_all); só a capacidade 4 (full) é Gestor da lista.
  if v_todas then
    return (case when v_cap >= 4 then 'full' when v_cap = 3 then 'edit_all' when v_cap = 2 then 'comment_all' else 'view_all' end)::public.gestao_nivel;
  end if;
  return (case when v_cap >= 3 then 'edit' when v_cap = 2 then 'comment' else 'view' end)::public.gestao_nivel;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_supervisiona(p_sup text, p_alvo text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.gestao_equipe_membros s
      join public.gestao_equipe_membros m on m.id_equipe = s.id_equipe
      join public.gestao_equipes e on e.id = s.id_equipe and e.ativo
     where lower(s.usuario_email) = lower(p_sup) and s.papel = 'supervisor'
       and lower(m.usuario_email) = lower(p_alvo));
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_transferir_tarefas(p_de text, p_para text, p_motivo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text := public.gestao_email();
  v_de text := lower(btrim(coalesce(p_de, '')));
  v_para text := nullif(lower(btrim(coalesce(p_para, ''))), '');
  v_nome_de text;
  v_nome_para text;
  n_resp int := 0;
  n_seg int := 0;
  r record;
begin
  if not coalesce(public.gestao_eh_gestor(v_ator), false) then raise exception 'apenas Owner/Admin passam tarefas de outra pessoa'; end if;
  if v_de = '' then raise exception 'escolha de quem são as tarefas'; end if;
  if v_para = v_de then raise exception 'escolha outra pessoa para receber as tarefas'; end if;
  if v_para is not null and public.gestao_papel_de(v_para) is null then
    raise exception 'quem recebe as tarefas precisa estar na Gestão';
  end if;
  select nome into v_nome_de from public.usuarios where lower(email) = v_de limit 1;
  if v_para is not null then select nome into v_nome_para from public.usuarios where lower(email) = v_para limit 1; end if;

  -- Responsável nas abertas
  for r in
    select t.id_tarefa, t.responsavel
      from public.gestao_tarefa_vinculados v
      join public.gestao_tarefas t on t.id_tarefa = v.id_tarefa
      left join public.gestao_status s on s.id_quadro = t.id_quadro and s.slug = t.status
     where lower(v.usuario_email) = v_de and v.tipo = 'responsavel' and coalesce(s.tipo, '') <> 'concluido'
  loop
    delete from public.gestao_tarefa_vinculados where id_tarefa = r.id_tarefa and lower(usuario_email) = v_de and tipo = 'responsavel';
    insert into public.gestao_vinculo_log (ator_email, alvo_email, acao, tipo, id_tarefa)
      values (v_ator, v_de, 'desvinculou', 'responsavel', r.id_tarefa);
    if v_para is not null then
      insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
        values (r.id_tarefa, v_para, 'responsavel', 'app') on conflict (id_tarefa, usuario_email, tipo) do nothing;
      insert into public.gestao_vinculo_log (ator_email, alvo_email, acao, tipo, id_tarefa)
        values (v_ator, v_para, 'vinculou', 'responsavel', r.id_tarefa);
    end if;
    -- o nome no texto de responsáveis ("Ana Souza, João Lima"): troca (ou tira) o de quem sai, sem repetir
    if v_nome_de is not null and r.responsavel is not null then
      update public.gestao_tarefas t
         set responsavel = nullif((
               select string_agg(x, ', ' order by o)
                 from (select x, min(o) as o
                         from (select case when btrim(y) = v_nome_de then v_nome_para else btrim(y) end as x, o
                                 from unnest(string_to_array(r.responsavel, ',')) with ordinality u(y, o)) a
                        where coalesce(x, '') <> ''
                        group by x) b), '')
       where t.id_tarefa = r.id_tarefa;
    end if;
    n_resp := n_resp + 1;
  end loop;

  -- Seguidor nas abertas: sai
  for r in
    select v.id_tarefa
      from public.gestao_tarefa_vinculados v
      join public.gestao_tarefas t on t.id_tarefa = v.id_tarefa
      left join public.gestao_status s on s.id_quadro = t.id_quadro and s.slug = t.status
     where lower(v.usuario_email) = v_de and v.tipo = 'seguidor' and coalesce(s.tipo, '') <> 'concluido'
  loop
    delete from public.gestao_tarefa_vinculados where id_tarefa = r.id_tarefa and lower(usuario_email) = v_de and tipo = 'seguidor';
    insert into public.gestao_vinculo_log (ator_email, alvo_email, acao, tipo, id_tarefa)
      values (v_ator, v_de, 'desvinculou', 'seguidor', r.id_tarefa);
    n_seg := n_seg + 1;
  end loop;

  return jsonb_build_object('responsavel', n_resp, 'seguidor', n_seg, 'para', v_para, 'motivo', nullif(btrim(coalesce(p_motivo, '')), ''));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_unidade_de_etiquetas(p_etiquetas text[])
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN count(DISTINCT gu.id_unidade) = 1 THEN min(gu.id_unidade) END
    FROM unnest(coalesce(p_etiquetas, '{}')) e
    JOIN public.gestao_unidades gu ON public.gestao_norm_unidade(e) = ANY (gu.apelidos);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_unidade_nova_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF public.gestao_norm_unidade(new.nome) IS NOT NULL THEN
    INSERT INTO public.gestao_unidades (id_unidade, nome, apelidos, ordem)
    VALUES (new.id_unidade, new.nome, ARRAY[public.gestao_norm_unidade(new.nome)],
            coalesce((SELECT max(ordem) FROM public.gestao_unidades), 0) + 1)
    ON CONFLICT (id_unidade) DO NOTHING;
  END IF;
  RETURN null;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_unidade_ok(p_email text, p_id_tarefa text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_u text[]; v_t text;
BEGIN
  SELECT m.unidades INTO v_u FROM public.gestao_membros m
   WHERE lower(m.usuario_email) = lower(p_email) AND m.ativo;
  IF coalesce(cardinality(v_u), 0) = 0 THEN RETURN true; END IF;
  SELECT t.id_unidade INTO v_t FROM public.gestao_tarefas t WHERE t.id_tarefa = p_id_tarefa;
  RETURN v_t IS NULL OR v_t = ANY (v_u);
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_ve_tarefa(p_id_tarefa text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_email text;
  v_papel public.gestao_papel;
begin
  v_email := public.gestao_email();
  if v_email is null then
    return false;
  end if;
  v_papel := public.gestao_papel_de(v_email);
  if v_papel in ('owner','admin') then
    return true;
  end if;
  if v_papel is null then
    return false;
  end if;
  -- 4) nível que vê TODAS as tarefas do quadro + unidade (v294; v304: full, view_all, comment_all)
  if public.gestao_nivel_ve_todas(
       public.gestao_resolver_nivel(v_email, 'task'::public.gestao_recurso, p_id_tarefa)
     )
     and public.gestao_unidade_ok(v_email, p_id_tarefa) then
    return true;
  end if;
  if exists (
       select 1 from public.gestao_tarefas t
       join public.gestao_quadros q on q.id_quadro = t.id_quadro
       where t.id_tarefa = p_id_tarefa
         and q.dono_email is not null
         and coalesce(public.gestao_supervisiona(v_email, q.dono_email), false)
     ) then
    return true;
  end if;
  if exists (
       select 1 from public.gestao_acessos a
       where a.recurso_tipo = 'task'::public.gestao_recurso
         and a.recurso_id = p_id_tarefa
         and coalesce(a.restritivo, false) = false
         and lower(a.usuario_email) = v_email
     ) then
    return true;
  end if;
  if exists (
       select 1 from public.gestao_tarefa_vinculados v
       where v.id_tarefa = p_id_tarefa
         and lower(v.usuario_email) = v_email
     ) then
    return true;
  end if;
  if exists (
       select 1 from public.gestao_tarefas t
       where t.id_tarefa = p_id_tarefa
         and lower(t.created_by) = v_email
     ) then
    return true;
  end if;
  if exists (
       select 1 from public.gestao_subtarefas s
       where s.id_tarefa = p_id_tarefa
         and lower(s.responsavel_email) = v_email
     ) then
    return true;
  end if;
  -- 7.6) v300: subtarefa aberta como tarefa (id_tarefa_pai) -> quem ve a tarefa-mae ve a filha
  if exists (
       select 1 from public.gestao_tarefas t
       where t.id_tarefa = p_id_tarefa
         and t.id_tarefa_pai is not null
         and public.gestao_ve_tarefa(t.id_tarefa_pai)
     ) then
    return true;
  end if;
  return false;
end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_ve_todos_colaboradores(p_email text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- v388: sem a exceção do perfil Admin.
  select coalesce(public.gestao_papel_de(p_email)::text = 'owner', false);
$function$
;

-- ----------------------------------------------------------------------------
-- HIERARQUIA E CONFIGURAÇÃO DO QUADRO (espaços, pastas, quadros, status, campos, etiquetas, visões, filtros)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_seed_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.gestao_status (id, id_quadro, slug, nome, cor, ordem, tipo) values
    (gen_random_uuid(), new.id_quadro, 'A_FAZER','A fazer','#94a3b8',0,'nao_iniciado'),
    (gen_random_uuid(), new.id_quadro, 'EM_ANDAMENTO','Em andamento','#f59e0b',1,'ativo'),
    (gen_random_uuid(), new.id_quadro, 'EM_REVISAO','Em revisão','#6366f1',2,'ativo'),
    (gen_random_uuid(), new.id_quadro, 'CONCLUIDO','Concluído','#16a34a',3,'concluido')
  on conflict (id_quadro, slug) do nothing;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_status_para_feito(p_id_quadro text, p_feito boolean, p_atual text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when p_feito then coalesce(
      (select slug from public.gestao_status where id_quadro = p_id_quadro and tipo = 'concluido' order by ordem limit 1),
      p_atual)
    when p_atual is not null and exists (
      select 1 from public.gestao_status where id_quadro = p_id_quadro and slug = p_atual and tipo <> 'concluido')
      then p_atual
    else coalesce(
      (select slug from public.gestao_status where id_quadro = p_id_quadro and tipo <> 'concluido'
        order by (tipo = 'nao_iniciado') desc, ordem limit 1),
      'A_FAZER')
  end
$function$
;

-- ----------------------------------------------------------------------------
-- TAREFAS (tarefa, vínculos, histórico, dependências, comentários, anexos, tempo, aprovações, checklist, requisitos)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_campos_de_origem(p_id_tarefa text)
 RETURNS TABLE(id text, nome text, tipo text, quadro text, valor jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select c.id::text, c.nome, c.tipo::text, q.nome, t.campos -> c.id::text
    from public.gestao_tarefas t
    join lateral jsonb_object_keys(coalesce(t.campos, '{}'::jsonb)) k on true
    join public.gestao_campos c on c.id::text = k
    join public.gestao_quadros q on q.id_quadro = c.id_quadro
   where t.id_tarefa = p_id_tarefa
     and c.id_quadro <> t.id_quadro
     and public.gestao_ve_tarefa(p_id_tarefa)
     and jsonb_typeof(t.campos -> c.id::text) <> 'null'
   order by q.nome, c.ordem, c.nome
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_checklist_item_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare v_email text := public.gestao_email_ou_nulo();
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(v_email, new.created_by);
    if new.feito then
      new.feito_por := coalesce(v_email, new.feito_por);
      new.feito_em := now();
    else
      new.feito_por := null;
      new.feito_em := null;
    end if;
  else
    new.created_by := old.created_by;
    if new.feito is distinct from old.feito then
      if new.feito then
        new.feito_por := v_email;
        new.feito_em := now();
      else
        new.feito_por := null;
        new.feito_em := null;
      end if;
    else
      new.feito_por := old.feito_por;
      new.feito_em := old.feito_em;
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_comentario_resolver(p_id text, p_resolvido boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v record;
begin
  select c.atribuido_a, t.id_quadro, c.id_tarefa into v
    from public.gestao_comentarios c join public.gestao_tarefas t on t.id_tarefa = c.id_tarefa
   where c.id_comentario = p_id;
  if not found then raise exception 'Comentário não encontrado.'; end if;
  if v.atribuido_a is null then raise exception 'Este comentário não está atribuído a ninguém.'; end if;
  if not (lower(v.atribuido_a) = public.gestao_email() or public.gestao_pode_editar_q(v.id_quadro)) then
    raise exception 'Só quem recebeu o comentário ou quem edita o quadro pode resolver.' using errcode = '42501';
  end if;
  update public.gestao_comentarios
     set resolvido_em = case when p_resolvido then now() end,
         resolvido_por = case when p_resolvido then public.gestao_email() end
   where id_comentario = p_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_data_br(p date)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$ select to_char(p, 'DD/MM/YYYY') $function$
;

CREATE OR REPLACE FUNCTION public.gestao_decidir_aprovacao(p_id uuid, p_decisao text, p_motivo text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator      text := public.gestao_email();
  v_row       public.gestao_aprovacoes;
  v_quadro    text;
  v_eh_gestor boolean;
  v_motivo    text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if v_ator is null then raise exception 'nao autenticado'; end if;
  if p_decisao not in ('aprovada','rejeitada') then raise exception 'decisao invalida: %', p_decisao; end if;

  select * into v_row from public.gestao_aprovacoes where id = p_id;
  if v_row.id is null then raise exception 'aprovacao inexistente: %', p_id; end if;
  if v_row.status <> 'pendente' then raise exception 'aprovacao ja decidida'; end if;

  v_quadro := (select id_quadro from public.gestao_tarefas where id_tarefa = v_row.id_tarefa);

  -- Autoriza: aprovador designado OU gestor (owner/admin OU edicao no quadro-pai).
  -- v287: coalesce -- nao-membro tem gestao_papel_de() NULL, o que deixava v_eh_gestor NULL e o IF inerte.
  v_eh_gestor := coalesce(public.gestao_papel_de(v_ator) in ('owner','admin'), false)
              or coalesce(v_quadro is not null and public.gestao_pode_editar_q(v_quadro), false);
  if not v_eh_gestor and lower(coalesce(v_row.aprovador_email, '')) <> lower(v_ator) then
    raise exception 'voce nao pode decidir esta aprovacao';
  end if;

  update public.gestao_aprovacoes
     set status      = p_decisao,
         motivo      = v_motivo,
         decidido_em = now()
   where id = p_id;

  if p_decisao = 'aprovada' then
    perform public.gestao_automacao_run(v_row.id_tarefa, 'tarefa_aprovada', null, null);
  elsif p_decisao = 'rejeitada' then
    -- v312: pendência de correção ANTES da esteira voltar a tarefa p/ Elaboração — senão a "9b"
    -- (Elaboração já completa) devolve na hora para Aguardando Aprovação. Fica com quem pediu a aprovação.
    insert into public.gestao_subtarefas (id, id_tarefa, texto, ordem, responsavel_email)
    values (
      'SUB-' || upper(substring(replace(gen_random_uuid()::text,'-','') from 1 for 8)),
      v_row.id_tarefa,
      left('Corrigir a recusa (' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM') || ')'
           || coalesce(': ' || v_motivo, ''), 500),
      (select coalesce(max(ordem), -1) + 1 from public.gestao_subtarefas where id_tarefa = v_row.id_tarefa),
      case when position('@' in coalesce(v_row.solicitado_por, '')) > 0 then lower(v_row.solicitado_por) end
    );
    -- GE3: recusa dispara tarefa_rejeitada (esteira volta a tarefa p/ Elaboracao/rework)
    perform public.gestao_automacao_run(v_row.id_tarefa, 'tarefa_rejeitada', null, null);
  end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_dep_no_cycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if exists (
    with recursive cadeia as (
      select new.depende_de as t
      union all
      select d.depende_de from public.gestao_dependencias d join cadeia c on d.id_tarefa = c.t
    ) select 1 from cadeia where t = new.id_tarefa
  ) then raise exception 'Dependencia circular nao permitida'; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_desvincular(p_id_tarefa text, p_email text, p_tipo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text := public.gestao_email();
  v_alvo text := lower(btrim(coalesce(p_email, '')));
  v_quadro text;
  v_log uuid;
begin
  if v_ator is null then raise exception 'nao autenticado'; end if;
  if v_alvo = '' then raise exception 'e-mail do vinculo obrigatorio'; end if;
  if p_tipo not in ('responsavel','seguidor') then raise exception 'tipo invalido: %', p_tipo; end if;

  v_quadro := (select id_quadro from public.gestao_tarefas where id_tarefa = p_id_tarefa);
  if v_quadro is null then raise exception 'tarefa inexistente: %', p_id_tarefa; end if;

  if not public.gestao_pode_editar_q(v_quadro) then
    raise exception 'sem edicao neste quadro';
  end if;

  delete from public.gestao_tarefa_vinculados
   where id_tarefa = p_id_tarefa and usuario_email = v_alvo and tipo = p_tipo;

  insert into public.gestao_vinculo_log (ator_email, alvo_email, acao, tipo, id_tarefa)
    values (v_ator, v_alvo, 'desvinculou', p_tipo, p_id_tarefa)
    returning id into v_log;

  return v_log;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_empresa_nomes_atualizar(p_forcar boolean DEFAULT false)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not p_forcar
     and coalesce((select max(g.atualizado_em) from public.gestao_empresa_nomes g), '-infinity'::timestamptz) > now() - interval '15 minutes' then
    return false;
  end if;
  if not pg_try_advisory_xact_lock(hashtext('gestao_empresa_nomes')) then return false; end if;
  -- Sem CONCURRENTLY: no ensaio o concorrente levou 3,3 s (todas as linhas mudam por causa de atualizado_em); o simples
  -- é bem mais leve e só segura uma sugestão por uma fração de segundo, a cada 15 min.
  refresh materialized view public.gestao_empresa_nomes;
  return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_empresa_sugerida(p_id_tarefa text)
 RETURNS TABLE(id_empresa text, nome text, municipio text, por text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_t record;
  v_tit text;
  v_cnpjs text[];
begin
  select t.id_tarefa, t.titulo, t.id_empresa, t.id_quadro into v_t from public.gestao_tarefas t where t.id_tarefa = p_id_tarefa;
  if v_t.id_tarefa is null or v_t.id_empresa is not null then return; end if;
  if not (coalesce(public.gestao_pode_ver(v_t.id_quadro), false) and coalesce(public.gestao_ve_tarefa(v_t.id_tarefa), false)) then return; end if;

  -- 1º CNPJ escrito no título (com ou sem pontuação): é exato.
  select array_agg(m[1] || m[2] || m[3] || m[4] || m[5]) into v_cnpjs
    from regexp_matches(coalesce(v_t.titulo, ''), '(\d{2})\.?(\d{3})\.?(\d{3})/?(\d{4})-?(\d{2})', 'g') m;
  if v_cnpjs is not null then
    return query
      select e.id_empresa, coalesce(nullif(btrim(e.nome_fantasia), ''), e.nome_empresa), e.municipio, 'cnpj'::text
        from public.gestao_empresas_v e
       where regexp_replace(coalesce(e.cnpj, ''), '\D', '', 'g') = any (v_cnpjs)
         and public.caller_pode_ver_empresa(e.id_empresa)
       limit 3;
    if found then return; end if;
  end if;

  -- 2º Nome no título (palavra inteira), pelos nomes já tratados.
  v_tit := public.gestao_norm_nome(v_t.titulo);
  return query
    with casou as (
      select g.id_empresa, max(length(g.n)) as tam
        from public.gestao_empresa_nomes g
       where not g.generico and position(g.n in v_tit) > 0
       group by 1
    )
    select e.id_empresa, coalesce(nullif(btrim(e.nome_fantasia), ''), e.nome_empresa), e.municipio, 'nome'::text
      from casou c join public.gestao_empresas_v e on e.id_empresa = c.id_empresa
     where (select count(*) from casou) <= 3
       and public.caller_pode_ver_empresa(e.id_empresa)
     order by c.tam desc;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_mencionados(p_texto text)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with t as (
    select lower(extensions.unaccent(coalesce(p_texto, ''))) as txt
  ), pessoas as (
    select lower(btrim(u.email)) as email,
           regexp_replace(lower(extensions.unaccent(btrim(u.nome))), '\s+', ' ', 'g') as nome
      from public.usuarios u
     where u.perfil <> 'Cliente' and coalesce(u.ativo, true)
       and btrim(coalesce(u.nome, '')) <> '' and btrim(coalesce(u.email, '')) <> ''
  ), p as (
    select email, nome, split_part(nome, ' ', 1) as primeiro,
           count(*) over (partition by split_part(nome, ' ', 1)) as com_esse_primeiro
      from pessoas
  )
  select coalesce(array_agg(distinct p.email order by p.email), '{}')
    from p, t
   where position('@' in t.txt) > 0
     -- o nome entra literal na expressão: tudo que não é letra, número ou espaço vai escapado ("t.i" → "t\.i")
     and (t.txt ~ ('(^|[^a-z0-9._%+-])@' || regexp_replace(p.nome, '([^a-z0-9 ])', '\\\1', 'g') || '($|[^a-z0-9])')
          or (p.com_esse_primeiro = 1
              and t.txt ~ ('(^|[^a-z0-9._%+-])@' || regexp_replace(p.primeiro, '([^a-z0-9 ])', '\\\1', 'g') || '($|[^a-z0-9])')));
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_minhas_tarefas()
 RETURNS SETOF gestao_tarefas
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with eu as (select public.gestao_email() as email),
  cand as (
    select v.id_tarefa from public.gestao_tarefa_vinculados v, eu where lower(v.usuario_email) = eu.email
    union
    select s.id_tarefa from public.gestao_subtarefas s, eu where lower(s.responsavel_email) = eu.email and not s.feito
  )
  select t.* from public.gestao_tarefas t join cand c on c.id_tarefa = t.id_tarefa
   where coalesce(public.gestao_pode_ver(t.id_quadro) and public.gestao_ve_tarefa(t.id_tarefa), false);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_mover_forcando_requisito(p_id_tarefa text, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_q text; v_de text; v_falta text[];
begin
  if not public.is_admin_caller() then
    raise exception 'Só Admin pode forçar o requisito da etapa.' using errcode = '42501';
  end if;
  select id_quadro, status into v_q, v_de from public.gestao_tarefas where id_tarefa = p_id_tarefa;
  if not found then raise exception 'Tarefa não encontrada.'; end if;
  if not exists (select 1 from public.gestao_status where id_quadro = v_q and slug = p_status) then
    raise exception 'Essa coluna não é deste quadro.';
  end if;
  v_falta := public.gestao_requisitos_faltando(p_id_tarefa, v_q, p_status);
  perform set_config('gestao.forcar_requisito', 'on', true);
  update public.gestao_tarefas set status = p_status, updated_at = now() where id_tarefa = p_id_tarefa;
  perform set_config('gestao.forcar_requisito', '', true);
  insert into public.gestao_atividades (id, ator, acao, id_tarefa, payload)
  values (gen_random_uuid(),
          coalesce((select u.nome from public.usuarios u where lower(u.email) = public.gestao_email()), public.gestao_email()),
          'requisito_forcado', p_id_tarefa,
          jsonb_build_object('de', v_de, 'para', p_status, 'faltava', to_jsonb(v_falta)));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_norm_nome(p text, p_sufixo boolean DEFAULT false)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select ' ' || btrim(case when p_sufixo
    then regexp_replace(btrim(regexp_replace(upper(translate(coalesce(p, ''),
           'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')),
           '[^A-Z0-9]+', ' ', 'g')), '( (LTDA|ME|EPP|EIRELI|S A|SA|MEI|SS))+$', '')
    else regexp_replace(upper(translate(coalesce(p, ''),
           'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ', 'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN')),
           '[^A-Z0-9]+', ' ', 'g')
  end) || ' '
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_requisitos_etapa_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_falta text[]; v_nome text;
begin
  if new.status is not distinct from old.status then return new; end if;
  -- Só barra a pessoa movendo à mão. Livres: gatilhos (profundidade > 1), sem login de usuário (agendador, Runrun,
  -- service_role), o "Forçar" do Admin e QUALQUER automação — inclusive as que rodam fora de gatilho com o login da
  -- pessoa (gestao_decidir_aprovacao → gestao_automacao_run; gestao_automacao_executar_manual), que ligam
  -- gestao.autom_depth enquanto executam as regras.
  if pg_trigger_depth() > 1
     or coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role' is distinct from 'authenticated'
     or coalesce(current_setting('gestao.forcar_requisito', true), '') = 'on'
     or coalesce(current_setting('gestao.autom_depth', true), '') ~ '^[1-9]' then
    return new;
  end if;
  v_falta := public.gestao_requisitos_faltando(new.id_tarefa, new.id_quadro, new.status);
  if cardinality(v_falta) > 0 then
    select nome into v_nome from public.gestao_status where id_quadro = new.id_quadro and slug = new.status;
    raise exception 'Requisito da etapa: para entrar em "%" falta %.', coalesce(v_nome, new.status), array_to_string(v_falta, ' e ')
      using errcode = 'P0001', hint = 'requisito_etapa';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_requisitos_faltando(p_id_tarefa text, p_quadro text, p_status text)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((
    select array_remove(array[
      case when s.requer_checklist and exists (select 1 from public.gestao_checklist_itens c where c.id_tarefa = p_id_tarefa and not c.feito)
           then 'marcar todo o checklist' end,
      case when s.requer_anexo and not exists (select 1 from public.gestao_anexos a where a.id_tarefa = p_id_tarefa)
           then 'anexar pelo menos um arquivo' end
    ], null)
      from public.gestao_status s
     where s.id_quadro = p_quadro and s.slug = p_status
  ), '{}'::text[]);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_somar_dias(p_base date, p_dias integer, p_uteis boolean)
 RETURNS date
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare d date := p_base; passo int := case when p_dias < 0 then -1 else 1 end; falta int := abs(p_dias);
begin
  if not p_uteis then return p_base + p_dias; end if;
  while falta > 0 loop
    d := d + passo;
    if extract(isodow from d) < 6 then falta := falta - 1; end if;
  end loop;
  return d;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_sugerir_responsaveis(p_id_quadro text, p_texto text)
 RETURNS TABLE(email text, nome text, tarefas integer)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select lower(v.usuario_email), min(u.nome), count(*)::int
    from public.gestao_tarefas_parecidas(p_id_quadro, p_texto) p
    join public.gestao_tarefa_vinculados v on v.id_tarefa = p.id_tarefa and v.tipo = 'responsavel'
    join public.usuarios u on lower(u.email) = lower(v.usuario_email) and u.ativo
   group by 1
   order by sum(p.s) desc, count(*) desc
   limit 3
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_tarefa_empresa_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- Nasceu de automação de SST: a origem já diz a empresa (só vale se ela existe).
  if tg_op = 'INSERT' and new.id_empresa is null and jsonb_typeof(new.origem) = 'object' and new.origem ? 'id_empresa' then
    select e.id_empresa into new.id_empresa from public.gestao_empresas_v e where e.id_empresa = new.origem ->> 'id_empresa';
  end if;
  -- Ligação feita pela pessoa (login de usuário, fora de gatilho e de automação): precisa enxergar a empresa.
  if new.id_empresa is not null
     and (tg_op = 'INSERT' or new.id_empresa is distinct from old.id_empresa)
     and pg_trigger_depth() = 1
     and coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'role' = 'authenticated'
     and coalesce(current_setting('gestao.autom_depth', true), '') !~ '^[1-9]'
     and not public.caller_pode_ver_empresa(new.id_empresa) then
    raise exception 'Você não tem acesso a esta empresa.' using errcode = 'P0001';
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_tarefa_historico_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text;
begin
  begin
    v_ator := public.gestao_email();
  exception when others then
    v_ator := null;
  end;
  if tg_op = 'INSERT' then
    insert into public.gestao_tarefa_historico (id_tarefa, ator, tipo, campo, de, para)
    values (new.id_tarefa, v_ator, 'criada', null, null, new.titulo);
    return null;
  end if;
  if new.status is distinct from old.status then
    insert into public.gestao_tarefa_historico (id_tarefa, ator, tipo, campo, de, para)
    values (new.id_tarefa, v_ator, 'status', 'status', old.status, new.status);
  end if;
  if new.prioridade is distinct from old.prioridade then
    insert into public.gestao_tarefa_historico (id_tarefa, ator, tipo, campo, de, para)
    values (new.id_tarefa, v_ator, 'prioridade', 'prioridade', old.prioridade, new.prioridade);
  end if;
  if new.prazo is distinct from old.prazo then
    insert into public.gestao_tarefa_historico (id_tarefa, ator, tipo, campo, de, para)
    values (new.id_tarefa, v_ator, 'prazo', 'prazo', old.prazo::text, new.prazo::text);
  end if;
  if new.data_inicio is distinct from old.data_inicio then
    insert into public.gestao_tarefa_historico (id_tarefa, ator, tipo, campo, de, para)
    values (new.id_tarefa, v_ator, 'data_inicio', 'data_inicio', old.data_inicio::text, new.data_inicio::text);
  end if;
  if new.titulo is distinct from old.titulo then
    insert into public.gestao_tarefa_historico (id_tarefa, ator, tipo, campo, de, para)
    values (new.id_tarefa, v_ator, 'titulo', 'titulo', old.titulo, new.titulo);
  end if;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_tarefa_sync_subtarefa_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_feito boolean;
begin
  if coalesce(current_setting('gestao.sync_sub', true), '') = 'on' then return null; end if;

  if new.id_tarefa_pai is null then
    if new.id_quadro is distinct from old.id_quadro then
      perform set_config('gestao.sync_sub', 'on', true);
      update public.gestao_tarefas f
         set id_quadro = new.id_quadro,
             id_unidade = new.id_unidade,
             status = public.gestao_status_para_feito(new.id_quadro, coalesce(s.feito, false)),
             updated_at = now()
        from public.gestao_subtarefas s
       where f.id_tarefa_pai = new.id_tarefa and s.id_tarefa_filha = f.id_tarefa;
      perform set_config('gestao.sync_sub', '', true);
    end if;
    return null;
  end if;

  if new.titulo is not distinct from old.titulo and new.status is not distinct from old.status then
    return null;
  end if;
  v_feito := exists (select 1 from public.gestao_status
                      where id_quadro = new.id_quadro and slug = new.status and tipo = 'concluido');
  perform set_config('gestao.sync_sub', 'on', true);
  update public.gestao_subtarefas
     set texto = new.titulo, feito = v_feito
   where id_tarefa_filha = new.id_tarefa
     and (texto is distinct from new.titulo or feito is distinct from v_feito);
  perform set_config('gestao.sync_sub', '', true);
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_tarefa_ultima_atividade(p_tarefa gestao_tarefas)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select greatest(
    coalesce(p_tarefa.updated_at, p_tarefa.created_at),
    p_tarefa.created_at,
    (select max(h.created_at) from public.gestao_tarefa_historico h where h.id_tarefa = p_tarefa.id_tarefa),
    (select max(c.created_at) from public.gestao_comentarios c where c.id_tarefa = p_tarefa.id_tarefa and c.autor <> 'automacao')
  );
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_tarefa_unidade_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_q text; v_u text[];
BEGIN
  SELECT id_unidade INTO v_q FROM public.gestao_quadros WHERE id_quadro = new.id_quadro;
  IF tg_op = 'UPDATE' AND new.id_quadro IS DISTINCT FROM old.id_quadro AND v_q IS NOT NULL THEN
    new.id_unidade := v_q;
  END IF;
  IF new.id_unidade IS NULL THEN
    new.id_unidade := coalesce(v_q, public.gestao_unidade_de_etiquetas(new.etiquetas));
  END IF;
  IF new.id_unidade IS NULL AND tg_op = 'INSERT' AND new.created_by IS NOT NULL THEN
    SELECT m.unidades INTO v_u FROM public.gestao_membros m
     WHERE lower(m.usuario_email) = lower(new.created_by) AND m.ativo;
    IF cardinality(v_u) = 1 THEN new.id_unidade := v_u[1]; END IF;
  END IF;
  RETURN new;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_tarefas_da_empresa(p_id_empresa text)
 RETURNS TABLE(id_tarefa text, titulo text, id_quadro text, quadro text, status text, status_nome text, status_cor text, concluida boolean, prazo date, prioridade text, responsavel text, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select t.id_tarefa, t.titulo, t.id_quadro, q.nome, t.status, s.nome, s.cor,
         coalesce(s.tipo = 'concluido', false), t.prazo, t.prioridade, t.responsavel, t.created_at
    from public.gestao_tarefas t
    left join public.gestao_quadros q on q.id_quadro = t.id_quadro
    left join public.gestao_status s on s.id_quadro = t.id_quadro and s.slug = t.status
   where t.id_empresa = p_id_empresa
     and t.id_tarefa_pai is null
   order by coalesce(s.tipo = 'concluido', false), t.prazo nulls last, t.created_at desc
   limit 300
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_tarefas_parecidas(p_id_quadro text, p_texto text)
 RETURNS TABLE(id_tarefa text, s real)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
#variable_conflict use_column
declare
  v_t text := lower(extensions.unaccent(btrim(coalesce(p_texto, ''))));
begin
  if length(v_t) < 4 or not coalesce(public.gestao_pode_ver(p_id_quadro), false) then return; end if;
  return query
    select c.id_tarefa, c.s
      from (
        select o.id_tarefa, extensions.similarity(lower(extensions.unaccent(o.titulo)), v_t) as s
          from public.gestao_tarefas o
         where o.id_quadro = p_id_quadro
           and o.id_tarefa_pai is null
           and o.created_at > now() - interval '18 months'
         order by 2 desc
         limit 80
      ) c
     where c.s >= 0.25
       and coalesce(public.gestao_ve_tarefa(c.id_tarefa), false)
     order by c.s desc
     limit 40;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_vincular(p_id_tarefa text, p_email text, p_tipo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ator text := public.gestao_email();
  v_alvo text := lower(btrim(coalesce(p_email, '')));
  v_quadro text;
  v_eh_gestor boolean;
  v_log uuid;
begin
  if v_ator is null then raise exception 'nao autenticado'; end if;
  if v_alvo = '' then raise exception 'e-mail do vinculo obrigatorio'; end if;
  if p_tipo not in ('responsavel','seguidor') then raise exception 'tipo invalido: %', p_tipo; end if;

  v_quadro := (select id_quadro from public.gestao_tarefas where id_tarefa = p_id_tarefa);
  if v_quadro is null then raise exception 'tarefa inexistente: %', p_id_tarefa; end if;

  if not public.gestao_pode_editar_q(v_quadro) then
    raise exception 'sem edicao neste quadro';
  end if;

  v_eh_gestor := public.gestao_papel_de(v_ator) in ('owner','admin')
              or public.gestao_resolver_nivel(v_ator, 'task', p_id_tarefa) = 'full';
  if not v_eh_gestor and v_alvo <> lower(v_ator) and public.gestao_papel_de(v_alvo) is null then
    raise exception 'so membros da Gestao podem ser vinculados';
  end if;

  insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
    values (p_id_tarefa, v_alvo, p_tipo, 'app')
  on conflict (id_tarefa, usuario_email, tipo) do nothing;

  insert into public.gestao_vinculo_log (ator_email, alvo_email, acao, tipo, id_tarefa)
    values (v_ator, v_alvo, 'vinculou', p_tipo, p_id_tarefa)
    returning id into v_log;

  return v_log;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_vinculo_espelho_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id text; v_nome text;
begin
  if coalesce(current_setting('gestao.in_vinculo_sync', true), '') = 'on' then
    return null;
  end if;
  if coalesce(new.tipo, old.tipo) is distinct from 'responsavel' then
    return null;
  end if;
  v_id := coalesce(new.id_tarefa, old.id_tarefa);

  -- v296: todos os responsaveis, na ordem em que entraram ("Ana, Joao"). Antes: so o ultimo.
  select string_agg(coalesce(u.nome, v.usuario_email), ', ' order by v.created_at, v.usuario_email) into v_nome
    from public.gestao_tarefa_vinculados v
    left join public.usuarios u on lower(u.email) = v.usuario_email
   where v.id_tarefa = v_id and v.tipo = 'responsavel';

  perform set_config('gestao.in_vinculo_sync', 'on', true);
  update public.gestao_tarefas
     set responsavel = v_nome, updated_at = now()
   where id_tarefa = v_id and responsavel is distinct from v_nome;
  perform set_config('gestao.in_vinculo_sync', 'off', true);

  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_vinculo_sync_subtarefa_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id text; v_resp text;
begin
  if coalesce(current_setting('gestao.sync_sub', true), '') = 'on' then return null; end if;
  if tg_op = 'DELETE' then v_id := old.id_tarefa; if old.tipo <> 'responsavel' then return null; end if;
  else v_id := new.id_tarefa; if new.tipo <> 'responsavel' then return null; end if;
  end if;
  if not exists (select 1 from public.gestao_subtarefas where id_tarefa_filha = v_id) then return null; end if;
  select usuario_email into v_resp from public.gestao_tarefa_vinculados
   where id_tarefa = v_id and tipo = 'responsavel' order by created_at, usuario_email limit 1;
  perform set_config('gestao.sync_sub', 'on', true);
  update public.gestao_subtarefas set responsavel_email = v_resp
   where id_tarefa_filha = v_id and responsavel_email is distinct from v_resp;
  perform set_config('gestao.sync_sub', '', true);
  return null;
end $function$
;

-- ----------------------------------------------------------------------------
-- SUBTAREFAS E MODELOS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_modelo_tarefa_valido(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select p is not null and coalesce(btrim(p->>'titulo'), '') <> ''
     and (coalesce(p->>'prazo_dias', '') = '' or (p->>'prazo_dias') ~ '^-?[0-9]+$');
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_abrir(p_id_subtarefa text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s record; v_pai record; v_id text;
begin
  select * into s from public.gestao_subtarefas where id = p_id_subtarefa for update;
  if not found then
    raise exception 'Subtarefa não encontrada.' using errcode = 'P0002';
  end if;
  select id_tarefa, id_quadro, id_unidade into v_pai from public.gestao_tarefas where id_tarefa = s.id_tarefa;
  if not (public.gestao_pode_ver(v_pai.id_quadro) and public.gestao_ve_tarefa(v_pai.id_tarefa)) then
    raise exception 'Sem acesso a esta tarefa.' using errcode = '42501';
  end if;
  if s.id_tarefa_filha is not null then
    return s.id_tarefa_filha;
  end if;

  v_id := 'TRF-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
  perform set_config('gestao.sync_sub', 'on', true);
  insert into public.gestao_tarefas (id_tarefa, id_quadro, titulo, status, id_tarefa_pai, id_unidade, created_by, created_at, updated_at)
  values (v_id, v_pai.id_quadro, s.texto, public.gestao_status_para_feito(v_pai.id_quadro, s.feito),
          v_pai.id_tarefa, v_pai.id_unidade, public.gestao_email(), now(), now());
  if s.responsavel_email is not null then
    insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
    values (v_id, lower(s.responsavel_email), 'responsavel', 'subtarefa')
    on conflict do nothing;
  end if;
  -- v359: na linha do Runrun, TODOS os alocados entram como responsáveis da janela (só quem tem usuário). Dali em
  -- diante a janela vale (0.3.296): tirar alguém nela tira da lista de Alocados.
  insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
  select distinct v_id, lower(a ->> 'email'), 'responsavel', 'subtarefa'
    from jsonb_array_elements(case when jsonb_typeof(s.alocados) = 'array' then s.alocados else '[]'::jsonb end) a
   where coalesce(a ->> 'email', '') <> ''
     and exists (select 1 from public.usuarios u where lower(u.email) = lower(a ->> 'email'))
  on conflict do nothing;
  update public.gestao_subtarefas set id_tarefa_filha = v_id where id = s.id;
  perform set_config('gestao.sync_sub', '', true);
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_abrir_automacao(p_id_subtarefa text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare s record; v_pai record; v_id text;
begin
  select * into s from public.gestao_subtarefas where id = p_id_subtarefa for update;
  if not found then return null; end if;
  if s.id_tarefa_filha is not null then return s.id_tarefa_filha; end if;
  select id_tarefa, id_quadro, id_unidade into v_pai from public.gestao_tarefas where id_tarefa = s.id_tarefa;
  if not found then return null; end if;

  v_id := 'TRF-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
  perform set_config('gestao.sync_sub', 'on', true);
  insert into public.gestao_tarefas (id_tarefa, id_quadro, titulo, status, id_tarefa_pai, id_unidade, created_by, created_at, updated_at)
  values (v_id, v_pai.id_quadro, s.texto, public.gestao_status_para_feito(v_pai.id_quadro, s.feito),
          v_pai.id_tarefa, v_pai.id_unidade, 'automacao', now(), now());
  if s.responsavel_email is not null then
    insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
    values (v_id, lower(s.responsavel_email), 'responsavel', 'subtarefa')
    on conflict do nothing;
  end if;
  insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
  select distinct v_id, lower(a ->> 'email'), 'responsavel', 'subtarefa'
    from jsonb_array_elements(case when jsonb_typeof(s.alocados) = 'array' then s.alocados else '[]'::jsonb end) a
   where coalesce(a ->> 'email', '') <> ''
     and exists (select 1 from public.usuarios u where lower(u.email) = lower(a ->> 'email'))
  on conflict do nothing;
  update public.gestao_subtarefas set id_tarefa_filha = v_id where id = s.id;
  perform set_config('gestao.sync_sub', '', true);
  return v_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_autom_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  begin
    -- v367: mesmo disparo de antes; o ctx ganha responsável/entrega e as variáveis {subtarefa} etc.
    perform public.gestao_automacao_run(new.id_tarefa, 'subtarefa_concluida', null, null, public.gestao_subtarefa_ctx(new, null));
  exception when others then
    perform set_config('gestao.autom_depth', '0', true);
    insert into public.gestao_automacao_log (id_tarefa, gatilho, resultado, detalhe)
      values (new.id_tarefa, 'subtarefa_concluida', 'erro', left(SQLERRM, 300));
  end;
  return null;
end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_ctx(p_sub gestao_subtarefas, p_resp text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'subtarefa_id',          p_sub.id,
    'subtarefa_texto',       p_sub.texto,
    'subtarefa_tipo',        p_sub.tipo,
    'subtarefa_etapa',       p_sub.etapa,
    'subtarefa_responsavel', lower(coalesce(p_resp, p_sub.responsavel_email, '')),
    'vars', jsonb_build_object(
      'subtarefa',             coalesce(p_sub.texto, ''),
      'subtarefa_antes',       coalesce(p_sub.texto, ''),
      'responsavel_subtarefa', coalesce((select u.nome from public.usuarios u
                                          where lower(u.email) = lower(coalesce(p_resp, p_sub.responsavel_email)) limit 1),
                                        coalesce(p_resp, p_sub.responsavel_email, '')),
      'entrega_subtarefa',     coalesce(to_char(p_sub.entrega_desejada at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), 'sem entrega'),
      'inicio_subtarefa',      coalesce(to_char(p_sub.inicio_desejado at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), 'sem início')));
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_espelho_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id text;
begin
  v_id := coalesce(new.id_tarefa, old.id_tarefa);
  update public.gestao_tarefas t
     set subtarefas = coalesce((
       select jsonb_agg(jsonb_build_object('texto', s.texto, 'feito', s.feito)
                        order by s.ordem, s.created_at)
         from public.gestao_subtarefas s
        where s.id_tarefa = v_id
     ), '[]'::jsonb)
   where t.id_tarefa = v_id;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_eventos_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_gat text[] := '{}'; v_old_resp text; v_new_resp text; g text; v_ctx jsonb;
begin
  if tg_op = 'INSERT' then
    v_gat := array['subtarefa_criada'];
    if coalesce(btrim(new.responsavel_email), '') <> '' then v_gat := v_gat || 'subtarefa_responsavel_adicionado'::text; end if;
  else
    v_old_resp := lower(coalesce(btrim(old.responsavel_email), ''));
    v_new_resp := lower(coalesce(btrim(new.responsavel_email), ''));
    if old.feito is true and new.feito is not true then v_gat := v_gat || 'subtarefa_reaberta'::text; end if;
    if new.etapa is distinct from old.etapa then v_gat := v_gat || 'subtarefa_etapa_muda'::text; end if;
    if new.texto is distinct from old.texto then v_gat := v_gat || 'subtarefa_renomeada'::text; end if;
    if v_old_resp is distinct from v_new_resp then
      if v_old_resp <> '' then v_gat := v_gat || 'subtarefa_responsavel_removido'::text; end if;
      if v_new_resp <> '' then v_gat := v_gat || 'subtarefa_responsavel_adicionado'::text; end if;
    end if;
  end if;
  if cardinality(v_gat) = 0 then return null; end if;
  -- sem regra ativa com esses gatilhos no quadro do cartão: nada a fazer (não toca no motor)
  if not exists (select 1 from public.gestao_automacoes a join public.gestao_tarefas t on t.id_quadro = a.id_quadro
                  where t.id_tarefa = new.id_tarefa and a.ativo and a.gatilho = any (v_gat)) then
    return null;
  end if;
  foreach g in array v_gat loop
    begin
      v_ctx := public.gestao_subtarefa_ctx(new, case when g = 'subtarefa_responsavel_removido' then old.responsavel_email end);
      if tg_op = 'UPDATE' then
        v_ctx := v_ctx || jsonb_build_object('subtarefa_etapa_de', old.etapa)
                       || jsonb_build_object('vars', (v_ctx->'vars') || jsonb_build_object('subtarefa_antes', coalesce(old.texto, '')));
      end if;
      perform public.gestao_automacao_run(new.id_tarefa, g, null, null, v_ctx);
    exception when others then
      perform set_config('gestao.autom_depth', '0', true);
      insert into public.gestao_automacao_log (id_tarefa, gatilho, resultado, detalhe)
        values (new.id_tarefa, g, 'erro', left(SQLERRM, 300));
    end;
  end loop;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_resp_janela_vale_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if old.id like 'SRR-%' and old.id_tarefa_filha is not null
     and new.responsavel_email is distinct from old.responsavel_email
     and coalesce(current_setting('gestao.sync_sub', true), '') <> 'on' then
    new.responsavel_email := old.responsavel_email;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_segue_mae_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_novo text := case when tg_op <> 'DELETE' then nullif(lower(trim(new.responsavel_email)), '') end;
  v_velho text := case when tg_op <> 'INSERT' then nullif(lower(trim(old.responsavel_email)), '') end;
  v_id text := coalesce(new.id_tarefa, old.id_tarefa);
  v_sync text := coalesce(current_setting('gestao.sync_sub', true), '');
begin
  if v_novo is not distinct from v_velho then return null; end if;
  begin
    -- sem o aviso "Você agora segue a tarefa": a própria subtarefa já avisa
    perform set_config('gestao.sync_sub', 'on', true);
    if v_novo is not null then
      insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
      select v_id, v_novo, 'seguidor', 'subtarefa-mae'
       where exists (select 1 from public.gestao_tarefas t where t.id_tarefa = v_id)
         and not exists (select 1 from public.gestao_tarefa_vinculados v
                          where v.id_tarefa = v_id and v.usuario_email = v_novo)
      on conflict do nothing;
    end if;
    if v_velho is not null then
      delete from public.gestao_tarefa_vinculados v
       where v.id_tarefa = v_id and v.usuario_email = v_velho
         and v.tipo = 'seguidor' and v.origem = 'subtarefa-mae'
         and not exists (select 1 from public.gestao_subtarefas s
                          where s.id_tarefa = v_id and lower(s.responsavel_email) = v_velho);
    end if;
    perform set_config('gestao.sync_sub', v_sync, true);
  exception when others then
    perform set_config('gestao.sync_sub', v_sync, true);
    raise warning 'v368 gestao_subtarefa_segue_mae_trg (%): %', v_id, sqlerrm;
  end;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_subtarefa_sync_filha_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_t record;
begin
  if coalesce(current_setting('gestao.sync_sub', true), '') = 'on' then return null; end if;
  if tg_op = 'DELETE' then
    perform set_config('gestao.sync_sub', 'on', true);
    delete from public.gestao_tarefas where id_tarefa = old.id_tarefa_filha;
    perform set_config('gestao.sync_sub', '', true);
    return null;
  end if;
  if new.texto is not distinct from old.texto
     and new.feito is not distinct from old.feito
     and new.responsavel_email is not distinct from old.responsavel_email then
    return null;
  end if;
  select id_quadro, status into v_t from public.gestao_tarefas where id_tarefa = new.id_tarefa_filha;
  if not found then return null; end if;

  perform set_config('gestao.sync_sub', 'on', true);
  update public.gestao_tarefas
     set titulo = case when new.texto is distinct from old.texto then new.texto else titulo end,
         status = case when new.feito is distinct from old.feito
                       then public.gestao_status_para_feito(v_t.id_quadro, new.feito, v_t.status) else status end,
         updated_at = now()
   where id_tarefa = new.id_tarefa_filha;
  if new.responsavel_email is distinct from old.responsavel_email then
    delete from public.gestao_tarefa_vinculados where id_tarefa = new.id_tarefa_filha and tipo = 'responsavel';
    if new.responsavel_email is not null then
      insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
      values (new.id_tarefa_filha, lower(new.responsavel_email), 'responsavel', 'subtarefa')
      on conflict do nothing;
    end if;
  end if;
  perform set_config('gestao.sync_sub', '', true);
  return null;
end $function$
;

-- ----------------------------------------------------------------------------
-- PRODUTOS (catálogo, apelidos, responsáveis por produto)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_produto_criar(p_nome text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k constant text := 'eb5d9daf-9b81-4903-bfd5-4fea654225e7';
  v text;
  v_cat text[];
  n_forms integer;
begin
  if not public.gestao_produtos_gestor() then raise exception 'Só gestores da Gestão mexem nos produtos.'; end if;
  v := public.gestao_produto_nome(p_nome);
  select opcoes into v_cat from public.gestao_campos where id = k::uuid for update;
  if exists (select 1 from unnest(v_cat) o where public.gestao_produtos_norm(o) = public.gestao_produtos_norm(v)) then
    raise exception 'Já existe o produto "%".', (select o from unnest(v_cat) o where public.gestao_produtos_norm(o) = public.gestao_produtos_norm(v) limit 1);
  end if;
  update public.gestao_campos set opcoes = array_append(coalesce(opcoes, '{}'::text[]), v) where id = k::uuid;
  n_forms := public.gestao_produtos_nos_formularios('por', null, v);
  -- o nome volta a ser produto de verdade: deixa de ser apelido de outro
  delete from public.gestao_produtos_apelidos where apelido = v;
  return jsonb_build_object('nome', v, 'formularios', n_forms);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produto_excluir(p_nome text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k constant text := 'eb5d9daf-9b81-4903-bfd5-4fea654225e7';
  v_cat text[];
  n_forms integer;
  n_cartoes integer;
begin
  if not public.gestao_produtos_gestor() then raise exception 'Só gestores da Gestão mexem nos produtos.'; end if;
  select opcoes into v_cat from public.gestao_campos where id = k::uuid for update;
  if not (p_nome = any(v_cat)) then raise exception 'O produto "%" não está mais na lista. Atualize a tela.', p_nome; end if;
  update public.gestao_campos set opcoes = array_remove(opcoes, p_nome) where id = k::uuid;
  n_forms := public.gestao_produtos_nos_formularios('tirar', p_nome, null);
  select count(*)::int into n_cartoes from public.gestao_tarefas t where jsonb_typeof(t.campos -> k) = 'array' and t.campos -> k ? p_nome;
  return jsonb_build_object('nome', p_nome, 'formularios', n_forms, 'cartoes_que_mantem', n_cartoes);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produto_nome(p text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
declare v text := regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g');
begin
  if v = '' then raise exception 'Digite o nome do produto.'; end if;
  if length(v) > 80 then raise exception 'Nome muito longo (até 80 letras).'; end if;
  if v ~ '[,;]' then raise exception 'O nome do produto não pode ter vírgula nem ponto e vírgula.'; end if;
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produto_renomear(p_de text, p_para text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k constant text := 'eb5d9daf-9b81-4903-bfd5-4fea654225e7';
  v text;
  v_cat text[];
  v_email text := public.gestao_email();
  n_cartoes integer; n_autom integer; n_forms integer; n_resp integer; n_filtros integer;
begin
  if not public.gestao_produtos_gestor() then raise exception 'Só gestores da Gestão mexem nos produtos.'; end if;
  v := public.gestao_produto_nome(p_para);
  select opcoes into v_cat from public.gestao_campos where id = k::uuid for update;
  if not (p_de = any(v_cat)) then raise exception 'O produto "%" não está mais na lista. Atualize a tela.', p_de; end if;
  if v = p_de then return jsonb_build_object('nome', v, 'sem_mudanca', true); end if;
  if exists (select 1 from unnest(v_cat) o where o <> p_de and public.gestao_produtos_norm(o) = public.gestao_produtos_norm(v)) then
    raise exception 'Já existe o produto "%". Para juntar dois produtos, exclua um deles.', v;
  end if;

  update public.gestao_campos set opcoes = array_replace(opcoes, p_de, v) where id = k::uuid;
  n_forms := public.gestao_produtos_nos_formularios('renomear', p_de, v);

  update public.gestao_automacoes a set condicao = public.gestao_produto_trocar_condicao(a.condicao, p_de, v)
   where a.condicao::text like '%campo:' || k || '%'
     and public.gestao_produto_trocar_condicao(a.condicao, p_de, v) is distinct from a.condicao;
  get diagnostics n_autom = row_count;

  update public.gestao_produto_responsaveis r
     set produtos = array(select x from (select case when y = p_de then v else y end as x, min(o) as o
                                           from unnest(r.produtos) with ordinality u(y, o) group by 1) s order by o),
         updated_at = now()
   where p_de = any(r.produtos);
  get diagnostics n_resp = row_count;

  update public.gestao_filtros_salvos s
     set criterios = jsonb_set(s.criterios, '{produtos}', public.gestao_produto_trocar_lista(s.criterios -> 'produtos', p_de, v))
   where jsonb_typeof(s.criterios -> 'produtos') = 'array' and s.criterios -> 'produtos' ? p_de;
  get diagnostics n_filtros = row_count;

  -- nome antigo vira apelido (e quem apontava para ele passa a apontar para o novo)
  delete from public.gestao_produtos_apelidos where apelido = v;
  update public.gestao_produtos_apelidos set nome = v where nome = p_de;
  insert into public.gestao_produtos_apelidos (apelido, nome, criado_por) values (p_de, v, v_email)
  on conflict (apelido) do update set nome = excluded.nome, criado_por = excluded.criado_por, criado_em = now();

  -- Cartões: sem gatilhos (não é edição de ninguém). JCN: desliga os gatilhos de usuário de gestao_tarefas só nesta
  -- transação (com erro, volta junto); quem estiver gravando cartões espera o fim (instantes).
  execute 'alter table public.gestao_tarefas disable trigger user';
  update public.gestao_tarefas t
     set campos = jsonb_set(t.campos, array[k], public.gestao_produto_trocar_lista(t.campos -> k, p_de, v))
   where jsonb_typeof(t.campos -> k) = 'array' and t.campos -> k ? p_de;
  get diagnostics n_cartoes = row_count;
  execute 'alter table public.gestao_tarefas enable trigger user';

  -- (Painel) sem auditoria_eventos do JCN

  return jsonb_build_object('nome', v, 'cartoes', n_cartoes, 'automacoes', n_autom, 'formularios', n_forms,
                            'responsaveis', n_resp, 'filtros', n_filtros);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produto_trocar_condicao(p jsonb, p_de text, p_para text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case when jsonb_typeof(p) <> 'object' then p else
    p || (select coalesce(jsonb_object_agg(k, (
             select coalesce(jsonb_agg(
                      case when c ->> 'campo' = 'campo:eb5d9daf-9b81-4903-bfd5-4fea654225e7' then
                             case jsonb_typeof(c -> 'valor')
                               -- JCN: "está em" grava a lista como texto separado por vírgula ("A, B, C"): troca o item.
                               when 'string' then case
                                 when c ->> 'valor' = p_de then jsonb_set(c, '{valor}', to_jsonb(p_para))
                                 when lower(coalesce(c ->> 'op', '')) = 'in' and position(',' in c ->> 'valor') > 0
                                      and p_de = any (select btrim(x) from unnest(string_to_array(c ->> 'valor', ',')) x) then
                                   jsonb_set(c, '{valor}', to_jsonb(array_to_string(array(
                                     select case when btrim(x) = p_de then p_para else btrim(x) end
                                       from unnest(string_to_array(c ->> 'valor', ',')) with ordinality u(x, o) order by o), ', ')))
                                 else c end
                               when 'array' then jsonb_set(c, '{valor}', public.gestao_produto_trocar_lista(c -> 'valor', p_de, p_para))
                               else c end
                           else c end order by n), '[]'::jsonb)
               from jsonb_array_elements(p -> k) with ordinality y(c, n))), '{}'::jsonb)
            from unnest(array['all', 'any']) k where jsonb_typeof(p -> k) = 'array') end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_produto_trocar_lista(p jsonb, p_de text, p_para text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case when jsonb_typeof(p) <> 'array' then p else
    coalesce((select jsonb_agg(v order by n) from (
                select case when x = p_de then p_para else x end as v, min(o) as n
                  from jsonb_array_elements_text(p) with ordinality z(x, o) group by 1) s), '[]'::jsonb) end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_apelido_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k constant text := 'eb5d9daf-9b81-4903-bfd5-4fea654225e7';
begin
  if jsonb_typeof(new.campos -> k) is distinct from 'array' then return new; end if;
  if tg_op = 'UPDATE' and new.campos -> k is not distinct from old.campos -> k then return new; end if;
  if not exists (select 1 from jsonb_array_elements_text(new.campos -> k) v join public.gestao_produtos_apelidos a on a.apelido = v) then
    return new;
  end if;
  new.campos := jsonb_set(new.campos, array[k],
    (select coalesce(jsonb_agg(v order by n), '[]'::jsonb) from (
       select coalesce(a.nome, x) as v, min(o) as n
         from jsonb_array_elements_text(new.campos -> k) with ordinality z(x, o)
         left join public.gestao_produtos_apelidos a on a.apelido = x
        group by 1) s));
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_arr(p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case when jsonb_typeof(p) = 'array' then p else '[]'::jsonb end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_catalogo()
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(c.opcoes, '{}'::text[])
    from public.gestao_campos c
   where c.id = 'eb5d9daf-9b81-4903-bfd5-4fea654225e7'
     and public.gestao_meu_papel() is not null
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_formularios_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_n integer;
  v_de text;
  v_para text;
begin
  if coalesce(cardinality(old.opcoes), 0) = coalesce(cardinality(new.opcoes), 0) then
    select count(*), max(o), max(nw) into v_n, v_de, v_para
      from unnest(old.opcoes, new.opcoes) u(o, nw)
     where o is distinct from nw;
    if v_n = 1 and v_de is not null and v_para is not null then
      perform public.gestao_produtos_nos_formularios('renomear', v_de, v_para);
      return null;
    end if;
  end if;
  perform public.gestao_produtos_nos_formularios('alinhar');
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_gestor()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_email text := public.gestao_email();
begin
  return v_email is not null and coalesce(public.gestao_papel_de(v_email)::text, '') in ('owner', 'admin');
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_listar()
 RETURNS TABLE(nome text, na_lista boolean, posicao integer, cartoes integer, automacoes integer, formularios integer, apelidos text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare k constant text := 'eb5d9daf-9b81-4903-bfd5-4fea654225e7';
begin
  if not public.gestao_produtos_gestor() then raise exception 'Só gestores da Gestão mexem nos produtos.'; end if;
  return query
  with cat as (
    select c as nome, i::int as posicao from public.gestao_campos g, unnest(g.opcoes) with ordinality u(c, i) where g.id = k::uuid
  ), uso as (
    select v as nome, count(*)::int as n
      from public.gestao_tarefas t, jsonb_array_elements_text(public.gestao_produtos_arr(t.campos -> k)) v
     group by v
  ), aut as (
    select v as nome, count(distinct a.id)::int as n
      from public.gestao_automacoes a,
           jsonb_array_elements(coalesce(case when jsonb_typeof(a.condicao -> 'all') = 'array' then a.condicao -> 'all' end, '[]'::jsonb)
                              || coalesce(case when jsonb_typeof(a.condicao -> 'any') = 'array' then a.condicao -> 'any' end, '[]'::jsonb)) c,
           lateral (select c ->> 'valor' as v where jsonb_typeof(c -> 'valor') = 'string'
                    union select x from jsonb_array_elements_text(case when jsonb_typeof(c -> 'valor') = 'array' then c -> 'valor' else '[]'::jsonb end) x) vs
     where c ->> 'campo' = 'campo:' || k
     group by v
  ), frm as (
    select x as nome, count(distinct f.id)::int as n
      from public.gestao_formularios f, jsonb_array_elements(case when jsonb_typeof(f.perguntas) = 'array' then f.perguntas else '[]'::jsonb end) q,
           jsonb_array_elements_text(public.gestao_produtos_arr(q -> 'opcoes')) x
     where q ->> 'destino' = 'campo:' || k
     group by x
  ), todos as (
    select nome, true as na_lista, posicao from cat
    union all
    select u.nome, false, null from uso u where not exists (select 1 from cat where cat.nome = u.nome)
  )
  select t.nome, t.na_lista, t.posicao, coalesce(u.n, 0), coalesce(a.n, 0), coalesce(f.n, 0),
         coalesce((select array_agg(ap.apelido order by ap.criado_em) from public.gestao_produtos_apelidos ap where ap.nome = t.nome), '{}'::text[])
    from todos t
    left join uso u on u.nome = t.nome
    left join aut a on a.nome = t.nome
    left join frm f on f.nome = t.nome
   order by t.na_lista desc, t.posicao nulls last, t.nome;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_norm(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
  select lower(extensions.unaccent(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')))
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_produtos_nos_formularios(p_modo text, p_de text DEFAULT NULL::text, p_para text DEFAULT NULL::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cat text[] := (select opcoes from public.gestao_campos where id = 'eb5d9daf-9b81-4903-bfd5-4fea654225e7');
  v_n integer;
begin
  update public.gestao_formularios f
     set perguntas = (
       select jsonb_agg(
                case when q ->> 'destino' = 'campo:eb5d9daf-9b81-4903-bfd5-4fea654225e7' then
                       jsonb_set(q, '{opcoes}',
                         case p_modo
                           when 'renomear' then public.gestao_produto_trocar_lista(public.gestao_produtos_arr(q -> 'opcoes'), p_de, p_para)
                           when 'tirar' then coalesce((select jsonb_agg(x order by o) from jsonb_array_elements_text(public.gestao_produtos_arr(q -> 'opcoes')) with ordinality z(x, o) where x <> p_de), '[]'::jsonb)
                           when 'por' then case when public.gestao_produtos_arr(q -> 'opcoes') ? p_para then q -> 'opcoes' else public.gestao_produtos_arr(q -> 'opcoes') || to_jsonb(p_para) end
                           else -- alinhar: o que está na lista, na ordem do formulário, e o que falta no fim
                             coalesce((select jsonb_agg(x order by o) from jsonb_array_elements_text(public.gestao_produtos_arr(q -> 'opcoes')) with ordinality z(x, o) where x = any(v_cat)), '[]'::jsonb)
                             || coalesce((select jsonb_agg(c order by i) from unnest(v_cat) with ordinality w(c, i)
                                           where not public.gestao_produtos_arr(q -> 'opcoes') ? c), '[]'::jsonb)
                         end)
                     else q end order by n)
         from jsonb_array_elements(f.perguntas) with ordinality y(q, n))
   where jsonb_typeof(f.perguntas) = 'array'
     and exists (select 1 from jsonb_array_elements(f.perguntas) q where q ->> 'destino' = 'campo:eb5d9daf-9b81-4903-bfd5-4fea654225e7');
  get diagnostics v_n = row_count;
  return v_n;
end $function$
;

-- ----------------------------------------------------------------------------
-- AUTOMAÇÕES (regras, execução, esperas, relógio, rotina diária, eventos SST)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_agenda_devida(p jsonb, p_agora timestamp without time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare v_dia date := p_agora::date; v_ult int := extract(day from (date_trunc('month', p_agora) + interval '1 month - 1 day'))::int;
begin
  if not public.gestao_agenda_valida(p) then return false; end if;
  if p_agora::time < (p->>'hora')::time then return false; end if;
  return case p->>'freq'
    when 'diaria' then true
    when 'dias_uteis' then extract(isodow from v_dia) < 6
    when 'semanal' then exists (select 1 from jsonb_array_elements_text(p->'dias_semana') d where d::int = extract(isodow from v_dia)::int)
    when 'mensal' then case when p->>'dia_mes' = 'ultimo' then extract(day from v_dia)::int = v_ult
                            else extract(day from v_dia)::int = least((p->>'dia_mes')::int, v_ult) end
    else false end;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_agenda_valida(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select coalesce(p is not null
     and coalesce(p->>'hora', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     and case coalesce(p->>'freq', '')
           when 'diaria' then true
           when 'dias_uteis' then true
           when 'semanal' then coalesce(jsonb_typeof(p->'dias_semana') = 'array' and jsonb_array_length(p->'dias_semana') > 0, false)
           when 'mensal' then coalesce(p->>'dia_mes', '') ~ '^([1-9]|[12][0-9]|3[01]|ultimo)$'
           else false end, false);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_acao(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_acao jsonb := coalesce(p_acao, '{}'::jsonb);
  v_tipo text := v_acao->>'tipo';
  v_email text; v_res text := 'ok'; v_det text := null;
  v_sent int := 0; v_cand int := 0; v_ins int := 0;
  v_e text; v_tipo_vinc text; v_new_id text; v_dest_status text; v_titulo text; v_copiar boolean;
  v_modelo public.gestao_subtarefa_modelos; v_item jsonb; v_ordem int; v_txt text;
  v_base date; v_prazo date; v_quadro text; v_assunto text;
begin
  begin
    if v_tipo = 'mover_status' and coalesce(v_acao->>'valor','') <> '' then
      update public.gestao_tarefas set status = v_acao->>'valor', updated_at = now() where id_tarefa = p_tarefa.id_tarefa;
    elsif v_tipo = 'definir_responsavel' and coalesce(v_acao->>'valor','') <> '' then
      update public.gestao_tarefas set responsavel = nullif(v_acao->>'valor',''), updated_at = now() where id_tarefa = p_tarefa.id_tarefa;
    elsif v_tipo = 'definir_prioridade' and coalesce(v_acao->>'valor','') <> '' then
      update public.gestao_tarefas set prioridade = v_acao->>'valor', updated_at = now() where id_tarefa = p_tarefa.id_tarefa;
    elsif v_tipo = 'definir_campo' and coalesce(v_acao->>'campo_id','') <> '' then
      update public.gestao_tarefas
         set campos = jsonb_set(coalesce(campos,'{}'::jsonb), array[v_acao->>'campo_id'],
                                coalesce(to_jsonb(public.gestao_automacao_texto(v_acao->>'valor', p_tarefa, p_ctx)), 'null'::jsonb)),
             updated_at = now()
       where id_tarefa = p_tarefa.id_tarefa;
    elsif v_tipo = 'adicionar_vinculados' then
      v_tipo_vinc := coalesce(nullif(v_acao->>'vinculo_tipo',''), 'seguidor');
      if v_tipo_vinc not in ('responsavel','seguidor') then
        v_res := 'erro'; v_det := 'tipo de vínculo inválido: ' || v_tipo_vinc;
      else
        for v_e in select lower(x) from jsonb_array_elements_text(coalesce(v_acao->'emails','[]'::jsonb)) x loop
          if v_e is null or v_e = '' or position('@' in v_e) = 0 then continue; end if;
          insert into public.gestao_tarefa_vinculados (id, id_tarefa, usuario_email, tipo, origem)
          values (gen_random_uuid(), p_tarefa.id_tarefa, v_e, v_tipo_vinc, 'automacao')
          on conflict (id_tarefa, usuario_email, tipo) do nothing;
          v_ins := v_ins + 1;
        end loop;
        v_det := 'vinculados: ' || v_ins;
      end if;
    elsif v_tipo = 'mover_tarefa_quadro' and coalesce(v_acao->>'id_quadro_destino','') <> '' then
      v_dest_status := coalesce(nullif(v_acao->>'status_destino',''),
        (select slug from public.gestao_status where id_quadro = v_acao->>'id_quadro_destino' order by ordem limit 1));
      update public.gestao_tarefas
         set id_quadro = v_acao->>'id_quadro_destino', status = coalesce(v_dest_status, status), updated_at = now()
       where id_tarefa = p_tarefa.id_tarefa;
      v_det := 'movida para ' || (v_acao->>'id_quadro_destino');
    -- v302 (= painel v313): etapa escolhida, responsáveis da nova, '@unidade' = quadro da unidade da
    -- tarefa; copiar_campos leva também a descrição.
    elsif v_tipo = 'criar_tarefa_quadro' and coalesce(v_acao->>'id_quadro_destino','') <> '' then
      v_copiar := coalesce(v_acao->>'copiar_campos','') in ('true','1');
      v_quadro := v_acao->>'id_quadro_destino';
      if v_quadro = '@unidade' then
        select q.id_quadro into v_quadro
          from public.gestao_quadros q
         where q.dono_email is null
           and q.id_unidade = coalesce(p_tarefa.id_unidade, public.gestao_unidade_de_etiquetas(p_tarefa.etiquetas))
         -- v366: lista da unidade primeiro (a que tem a coluna de destino; nunca a "Agenda · unidade").
         order by exists (select 1 from public.gestao_status s
                           where s.id_quadro = q.id_quadro and s.slug = nullif(v_acao->>'status_destino', '')) desc,
                  (lower(q.nome) like 'agenda%') asc, q.ordem, q.id_quadro
         limit 1;
      end if;
      if v_quadro is null then
        v_res := 'skip'; v_det := 'tarefa sem unidade (etiqueta da cidade) para achar o quadro';
      else
        select slug into v_dest_status from public.gestao_status
         where id_quadro = v_quadro and slug = nullif(v_acao->>'status_destino','');
        if v_dest_status is null then
          select slug into v_dest_status from public.gestao_status where id_quadro = v_quadro order by ordem limit 1;
        end if;
        v_new_id := 'TRF-' || upper(substring(replace(gen_random_uuid()::text,'-','') from 1 for 8));
        v_titulo := public.gestao_automacao_texto(coalesce(nullif(v_acao->>'titulo_template',''), p_tarefa.titulo), p_tarefa, p_ctx);
        insert into public.gestao_tarefas (id_tarefa, id_quadro, titulo, descricao, status, prioridade, etiquetas, campos, created_by)
        values (v_new_id, v_quadro, v_titulo,
                case when v_copiar then p_tarefa.descricao end,
                coalesce(v_dest_status, 'A_FAZER'),
                case when v_copiar then p_tarefa.prioridade else 'Media' end,
                -- v348: etiquetas extras da ação (ex.: o tipo do serviço) somadas às copiadas, sem repetir.
                array(select distinct e from unnest(
                  (case when v_copiar then coalesce(p_tarefa.etiquetas, '{}'::text[]) else '{}'::text[] end)
                  || array(select btrim(x) from jsonb_array_elements_text(
                       case when jsonb_typeof(v_acao->'etiquetas') = 'array' then v_acao->'etiquetas' else '[]'::jsonb end) x
                     where btrim(x) <> '')) e),
                case when v_copiar then p_tarefa.campos else '{}'::jsonb end,
                'automacao');
        for v_e in select lower(x) from jsonb_array_elements_text(coalesce(v_acao->'emails','[]'::jsonb)) x loop
          if v_e is null or v_e = '' or position('@' in v_e) = 0 then continue; end if;
          insert into public.gestao_tarefa_vinculados (id, id_tarefa, usuario_email, tipo, origem)
          values (gen_random_uuid(), v_new_id, v_e, 'responsavel', 'automacao')
          on conflict (id_tarefa, usuario_email, tipo) do nothing;
        end loop;
        v_det := 'tarefa criada: ' || v_new_id || ' em ' || v_quadro || '/' || coalesce(v_dest_status, 'A_FAZER');
      end if;
    elsif v_tipo = 'notificar' then
      v_titulo := coalesce(nullif(public.gestao_automacao_texto(v_acao->>'valor', p_tarefa, p_ctx), ''), 'Automação: ' || p_tarefa.titulo);
      for v_email in
        select distinct lower(usuario_email) from public.gestao_tarefa_vinculados where id_tarefa = p_tarefa.id_tarefa
      loop
        if v_email is null or v_email = '' then continue; end if;
        v_cand := v_cand + 1;
        if p_gatilho like 'prazo%' and exists (
          select 1 from public.gestao_notificacoes n
           where n.id_tarefa = p_tarefa.id_tarefa and n.tipo = 'prazo' and lower(n.destinatario) = v_email and n.created_at::date = current_date
        ) then continue; end if;
        insert into public.gestao_notificacoes (id, destinatario, tipo, titulo, id_tarefa, id_quadro)
        values (gen_random_uuid(), v_email, case when p_gatilho like 'prazo%' then 'prazo' else 'status' end,
                left(v_titulo, 300), p_tarefa.id_tarefa, p_tarefa.id_quadro);
        v_sent := v_sent + 1;
      end loop;
      if v_cand = 0 then
        select lower(email) into v_email from public.usuarios where nome = p_tarefa.responsavel limit 1;
        if v_email is null then
          v_res := 'skip'; v_det := 'sem responsável/e-mail';
        else
          insert into public.gestao_notificacoes (id, destinatario, tipo, titulo, id_tarefa, id_quadro)
          values (gen_random_uuid(), v_email, case when p_gatilho like 'prazo%' then 'prazo' else 'status' end,
                  left(v_titulo, 300), p_tarefa.id_tarefa, p_tarefa.id_quadro);
          v_det := 'notificado: responsável';
        end if;
      elsif v_sent = 0 then
        v_res := 'skip'; v_det := 'aviso de prazo já enviado hoje';
      else
        v_det := 'notificados: ' || v_sent || '/' || v_cand;
      end if;
    elsif v_tipo = 'solicitar_aprovacao' then
      if exists (select 1 from public.gestao_aprovacoes where id_tarefa = p_tarefa.id_tarefa and status = 'pendente') then
        v_res := 'skip'; v_det := 'aprovação pendente já existe';
      else
        insert into public.gestao_aprovacoes (id_tarefa, solicitado_por, aprovador_email, status)
        values (p_tarefa.id_tarefa, coalesce(public.gestao_email(), 'automacao'),
                lower(nullif(btrim(coalesce(v_acao->>'aprovador_email','')), '')), 'pendente');
        v_det := 'aprovação solicitada';
      end if;
    elsif v_tipo = 'criar_subtarefas_modelo' and coalesce(v_acao->>'modelo_slug','') <> '' then
      select * into v_modelo from public.gestao_subtarefa_modelos
       where id_quadro = p_tarefa.id_quadro and slug = v_acao->>'modelo_slug';
      if v_modelo.id is null then
        v_res := 'skip'; v_det := 'modelo inexistente: ' || (v_acao->>'modelo_slug');
      else
        -- v319: responsável escolhido na automação (por produto e unidade). Só vale usuário ativo da
        -- equipe; o aviso "você foi atribuído" sai pelo gatilho gestao_aviso_subtarefa (ou aqui, sem ator).
        select lower(u.email) into v_email from public.usuarios u
         where lower(u.email) = coalesce((public.gestao_automacao_resp_lista(v_acao))[1], '')
           and coalesce(u.ativo, true) and u.perfil <> 'Cliente';
        -- v322: sem responsável na própria ação, vale o "Funcionários por produto" do quadro — o produto
        -- é o valor que a condição da automação procura no campo (ex.: Produtos contém "PGR").
        if v_email is null then
          select lower(u.email) into v_email
            from public.gestao_produto_responsaveis r
            join public.usuarios u on lower(u.email) = lower(r.usuario_email)
           where r.id_quadro = p_tarefa.id_quadro
             and coalesce(u.ativo, true) and u.perfil <> 'Cliente'
             and exists (select 1
                           from jsonb_array_elements(coalesce(p_autom.condicao->'all', '[]'::jsonb) || coalesce(p_autom.condicao->'any', '[]'::jsonb)) c
                          where c->>'op' = 'contains' and c->>'campo' like 'campo:%' and c->>'valor' = any(r.produtos))
           order by r.ordem, r.created_at
           limit 1;
        end if;
        select coalesce(max(ordem), -1) + 1 into v_ordem from public.gestao_subtarefas where id_tarefa = p_tarefa.id_tarefa;
        for v_item in select value from jsonb_array_elements(coalesce(v_modelo.itens, '[]'::jsonb)) loop
          v_txt := btrim(coalesce(v_item->>'texto',''));
          if v_txt = '' then continue; end if;
          if exists (select 1 from public.gestao_subtarefas where id_tarefa = p_tarefa.id_tarefa and texto = v_txt) then continue; end if;
          insert into public.gestao_subtarefas (id, id_tarefa, texto, ordem, etapa, tipo, responsavel_email)
          values ('SUB-' || upper(substring(replace(gen_random_uuid()::text,'-','') from 1 for 8)), p_tarefa.id_tarefa, v_txt,
                  v_ordem, nullif(v_item->>'etapa',''), nullif(v_item->>'tipo',''), v_email) returning id into v_new_id;
          perform public.gestao_automacao_sub_varias(v_new_id, v_acao, p_tarefa, v_txt);
          v_ordem := v_ordem + 1; v_ins := v_ins + 1;
        end loop;
        v_det := 'subtarefas do modelo ' || v_modelo.slug || ': ' || v_ins
                 || case when v_email is not null and v_ins > 0 then ' (responsável ' || array_to_string(coalesce(nullif(public.gestao_automacao_resp_lista(v_acao), '{}'), array[v_email]), ', ') || ')' else '' end;
        if v_email is not null and v_ins > 0 then
          begin v_e := public.gestao_email(); exception when others then v_e := null; end;
          if v_e is null then
            perform public.gestao_avisar(v_email, 'atribuicao',
              'Você foi atribuído à subtarefa: ' || v_txt || ' (tarefa: ' || p_tarefa.titulo || ')',
              p_tarefa.id_tarefa, p_tarefa.id_quadro, 'automacao');
          end if;
        end if;
      end if;
    -- v367 início: criar_subtarefas_produtos — uma subtarefa por valor do campo (padrão: Produtos).
    elsif v_tipo = 'criar_subtarefas_produtos' then
      declare
        v_campo text := coalesce(nullif(v_acao->>'campo_id', ''), 'eb5d9daf-9b81-4903-bfd5-4fea654225e7');
        v_val jsonb := coalesce(p_tarefa.campos, '{}'::jsonb) -> coalesce(nullif(v_acao->>'campo_id', ''), 'eb5d9daf-9b81-4903-bfd5-4fea654225e7');
        v_prods text[]; v_so text[]; v_p text; v_resp text; v_t text; v_mod public.gestao_subtarefa_modelos;
      begin
        v_prods := case jsonb_typeof(v_val)
          when 'array' then array(select btrim(x) from jsonb_array_elements_text(v_val) x where btrim(x) <> '')
          when 'string' then array(select btrim(x) from unnest(string_to_array(v_val #>> '{}', ',')) x where btrim(x) <> '')
          else '{}'::text[] end;
        v_so := array(select btrim(x) from jsonb_array_elements_text(
                  case when jsonb_typeof(v_acao->'produtos') = 'array' then v_acao->'produtos' else '[]'::jsonb end) x where btrim(x) <> '');
        if cardinality(v_prods) = 0 then
          v_res := 'skip'; v_det := 'o campo está vazio';
        else
          select coalesce(max(ordem), -1) + 1 into v_ordem from public.gestao_subtarefas where id_tarefa = p_tarefa.id_tarefa;
          foreach v_p in array v_prods loop
            if cardinality(v_so) > 0 and not (v_p = any (v_so)) then continue; end if;
            v_resp := null;
            select lower(u.email) into v_resp from public.usuarios u
             where lower(u.email) = coalesce((public.gestao_automacao_resp_lista(v_acao))[1], '')
               and coalesce(u.ativo, true) and u.perfil <> 'Cliente';
            if v_resp is null then
              select lower(u.email) into v_resp
                from public.gestao_produto_responsaveis r
                join public.usuarios u on lower(u.email) = lower(r.usuario_email)
               where r.id_quadro = p_tarefa.id_quadro and v_p = any (r.produtos)
                 and coalesce(u.ativo, true) and u.perfil <> 'Cliente'
               order by r.ordem, r.created_at limit 1;
            end if;
            -- o quadro tem modelo de subtarefas com o nome do produto? usa os itens dele (etapa e tipo); senão, uma
            -- subtarefa com o título da ação ({produto}).
            v_mod := null;
            select * into v_mod from public.gestao_subtarefa_modelos m
             where m.id_quadro = p_tarefa.id_quadro and lower(btrim(m.titulo)) = lower(v_p)
               and jsonb_typeof(m.itens) = 'array' and jsonb_array_length(m.itens) > 0
             order by m.slug limit 1;
            for v_item in
              select value from jsonb_array_elements(coalesce(v_mod.itens, jsonb_build_array(jsonb_build_object('texto',
                public.gestao_automacao_texto(coalesce(nullif(v_acao->>'titulo_template', ''), '{produto}'), p_tarefa,
                  coalesce(p_ctx, '{}'::jsonb) || jsonb_build_object('vars', coalesce(p_ctx->'vars', '{}'::jsonb) || jsonb_build_object('produto', v_p)))))))
            loop
              v_t := left(btrim(coalesce(v_item->>'texto', '')), 500);
              if v_t = '' then continue; end if;
              if exists (select 1 from public.gestao_subtarefas where id_tarefa = p_tarefa.id_tarefa and lower(btrim(texto)) = lower(v_t)) then continue; end if;
              insert into public.gestao_subtarefas (id, id_tarefa, texto, ordem, etapa, tipo, responsavel_email)
              values ('SUB-' || upper(substring(replace(gen_random_uuid()::text, '-', '') from 1 for 8)), p_tarefa.id_tarefa, v_t, v_ordem,
                      nullif(v_item->>'etapa', ''), nullif(v_item->>'tipo', ''), v_resp) returning id into v_new_id;
              perform public.gestao_automacao_sub_varias(v_new_id, v_acao, p_tarefa, v_t);
              v_ordem := v_ordem + 1; v_ins := v_ins + 1;
            end loop;
          end loop;
          if v_ins = 0 then
            v_res := 'skip'; v_det := 'as subtarefas dos produtos já existiam';
          else
            v_det := 'subtarefas dos produtos: ' || v_ins;
          end if;
        end if;
      end;
    -- v367 fim
    elsif v_tipo = 'mover_status_se_completo' and coalesce(v_acao->>'valor','') <> '' then
      if exists (select 1 from public.gestao_subtarefas where id_tarefa = p_tarefa.id_tarefa and not feito) then
        v_res := 'skip'; v_det := 'ainda há subtarefas pendentes';
      elsif not exists (select 1 from public.gestao_subtarefas where id_tarefa = p_tarefa.id_tarefa) then
        v_res := 'skip'; v_det := 'sem subtarefas';
      else
        update public.gestao_tarefas set status = v_acao->>'valor', updated_at = now() where id_tarefa = p_tarefa.id_tarefa;
        v_det := 'subtarefas concluídas → ' || (v_acao->>'valor');
      end if;

    -- ── v298 ──
    elsif v_tipo = 'comentar' then
      v_txt := btrim(public.gestao_automacao_texto(v_acao->>'texto', p_tarefa, p_ctx));
      if v_txt = '' then
        v_res := 'skip'; v_det := 'comentário vazio';
      else
        insert into public.gestao_comentarios (id_comentario, id_tarefa, autor, texto)
        values ('CMT-' || upper(substring(replace(gen_random_uuid()::text,'-','') from 1 for 8)), p_tarefa.id_tarefa, 'automacao', v_txt);
        v_det := 'comentário publicado';
      end if;
    elsif v_tipo = 'enviar_email' then
      v_assunto := left(btrim(public.gestao_automacao_texto(v_acao->>'assunto', p_tarefa, p_ctx)), 300);
      v_txt := public.gestao_automacao_texto(v_acao->>'mensagem', p_tarefa, p_ctx);
      for v_email in
        select distinct d from (
          select lower(v.usuario_email) d from public.gestao_tarefa_vinculados v
           where v.id_tarefa = p_tarefa.id_tarefa
             and ((v_acao->>'para') = 'vinculados' or ((v_acao->>'para') = 'responsaveis' and v.tipo = 'responsavel'))
          union
          select lower(btrim(x)) from jsonb_array_elements_text(coalesce(v_acao->'emails', '[]'::jsonb)) x
        ) s where d like '%@%'
      loop
        insert into public.gestao_notificacoes (id, destinatario, tipo, titulo, mensagem, id_tarefa, id_quadro, canal)
        values (gen_random_uuid(), v_email, 'automacao', v_assunto, nullif(btrim(v_txt), ''), p_tarefa.id_tarefa, p_tarefa.id_quadro, 'in_app+email');
        v_sent := v_sent + 1;
      end loop;
      if v_sent = 0 then v_res := 'skip'; v_det := 'nenhum destinatário'; else v_det := 'e-mails na fila: ' || v_sent; end if;
    elsif v_tipo = 'definir_prazo' then
      v_base := case coalesce(v_acao->>'base', 'hoje')
                  when 'prazo'       then coalesce(p_tarefa.prazo, (now() at time zone 'America/Sao_Paulo')::date)
                  when 'data_inicio' then coalesce(p_tarefa.data_inicio, (now() at time zone 'America/Sao_Paulo')::date)
                  when 'criacao'     then (p_tarefa.created_at at time zone 'America/Sao_Paulo')::date
                  else (now() at time zone 'America/Sao_Paulo')::date end;
      v_prazo := public.gestao_somar_dias(v_base, (v_acao->>'dias')::int, coalesce(v_acao->>'uteis', '') in ('true', '1'));
      update public.gestao_tarefas set prazo = v_prazo, updated_at = now() where id_tarefa = p_tarefa.id_tarefa;
      v_det := 'prazo → ' || public.gestao_data_br(v_prazo);
    elsif v_tipo = 'adicionar_etiqueta' then
      v_txt := btrim(v_acao->>'valor');
      if v_txt = any (coalesce(p_tarefa.etiquetas, '{}'::text[])) then
        v_res := 'skip'; v_det := 'já tinha a etiqueta';
      else
        update public.gestao_tarefas set etiquetas = array_append(coalesce(etiquetas, '{}'::text[]), v_txt), updated_at = now()
         where id_tarefa = p_tarefa.id_tarefa;
        v_det := 'etiqueta + ' || v_txt;
      end if;
    elsif v_tipo = 'remover_etiqueta' then
      v_txt := btrim(v_acao->>'valor');
      if not (v_txt = any (coalesce(p_tarefa.etiquetas, '{}'::text[]))) then
        v_res := 'skip'; v_det := 'não tinha a etiqueta';
      else
        update public.gestao_tarefas set etiquetas = array_remove(etiquetas, v_txt), updated_at = now() where id_tarefa = p_tarefa.id_tarefa;
        v_det := 'etiqueta − ' || v_txt;
      end if;
    elsif v_tipo = 'concluir' then
      select slug into v_dest_status from public.gestao_status where id_quadro = p_tarefa.id_quadro and tipo = 'concluido' order by ordem limit 1;
      if v_dest_status is null then
        v_res := 'skip'; v_det := 'quadro sem status de concluído';
      elsif v_dest_status = p_tarefa.status then
        v_res := 'skip'; v_det := 'já concluída';
      else
        update public.gestao_tarefas set status = v_dest_status, updated_at = now() where id_tarefa = p_tarefa.id_tarefa;
        v_det := 'concluída';
      end if;
    elsif v_tipo = 'duplicar_tarefa' then
      v_quadro := coalesce(nullif(v_acao->>'id_quadro_destino', ''), p_tarefa.id_quadro);
      select slug into v_dest_status from public.gestao_status where id_quadro = v_quadro order by (tipo = 'nao_iniciado') desc, ordem limit 1;
      v_new_id := 'TRF-' || upper(substring(replace(gen_random_uuid()::text,'-','') from 1 for 8));
      v_titulo := public.gestao_automacao_texto(coalesce(nullif(v_acao->>'titulo_template', ''), '{titulo} (cópia)'), p_tarefa, p_ctx);
      insert into public.gestao_tarefas (id_tarefa, id_quadro, titulo, descricao, status, prioridade, responsavel, prazo, data_inicio,
                                         etiquetas, campos, created_by, origem)
      values (v_new_id, v_quadro, v_titulo, p_tarefa.descricao, coalesce(v_dest_status, 'A_FAZER'), p_tarefa.prioridade,
              p_tarefa.responsavel, p_tarefa.prazo, p_tarefa.data_inicio, p_tarefa.etiquetas, p_tarefa.campos, 'automacao',
              jsonb_build_object('tipo', 'automacao', 'copia_de', p_tarefa.id_tarefa));
      insert into public.gestao_tarefa_vinculados (id, id_tarefa, usuario_email, tipo, origem)
        select gen_random_uuid(), v_new_id, v.usuario_email, v.tipo, 'automacao'
          from public.gestao_tarefa_vinculados v where v.id_tarefa = p_tarefa.id_tarefa
        on conflict (id_tarefa, usuario_email, tipo) do nothing;
      v_det := 'cópia criada: ' || v_new_id;
    else
      v_res := 'skip'; v_det := 'ação não reconhecida: ' || coalesce(v_tipo, '(vazia)');
    end if;
  exception when others then
    v_res := 'erro'; v_det := left(SQLERRM, 300);
  end;
  return jsonb_build_object('res', v_res, 'det', v_det);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_acao_rodizio(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_email text; v_nome text; v_removidos int := 0;
begin
  v_email := public.gestao_automacao_escolher(p_autom.id, p_acao);
  if v_email is null then
    return jsonb_build_object('res', 'skip', 'det', 'lista de pessoas vazia');
  end if;
  if coalesce(p_acao->>'substituir', '') in ('true', '1') then
    delete from public.gestao_tarefa_vinculados
     where id_tarefa = p_tarefa.id_tarefa and tipo = 'responsavel' and lower(usuario_email) <> v_email;
    get diagnostics v_removidos = row_count;
  end if;
  insert into public.gestao_tarefa_vinculados (id, id_tarefa, usuario_email, tipo, origem)
  values (gen_random_uuid(), p_tarefa.id_tarefa, v_email, 'responsavel', 'automacao')
  on conflict (id_tarefa, usuario_email, tipo) do nothing;
  select nome into v_nome from public.usuarios where lower(email) = v_email limit 1;
  return jsonb_build_object('res', 'ok', 'det',
    (case when coalesce(p_acao->>'modo', 'rodizio') = 'menor_carga' then 'menor carga → ' else 'rodízio → ' end)
    || coalesce(v_nome, v_email) || case when v_removidos > 0 then ' (substituiu ' || v_removidos || ')' else '' end);
exception when others then
  return jsonb_build_object('res', 'erro', 'det', left(SQLERRM, 300));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_aplicar(p_autom gestao_automacoes, p_tarefa gestao_tarefas, p_gatilho text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.gestao_automacao_aplicar(p_autom, p_tarefa, p_gatilho, public.gestao_automacao_ctx(p_tarefa, '{}'::jsonb));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_aplicar(p_autom gestao_automacoes, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.gestao_automacao_executar(
    p_autom,
    case when jsonb_array_length(coalesce(p_autom.acoes, '[]'::jsonb)) > 0 then p_autom.acoes
         when coalesce(p_autom.acao->>'tipo', '') <> '' then jsonb_build_array(p_autom.acao)
         else '[]'::jsonb end,
    p_tarefa, p_gatilho, p_ctx);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_comentario_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if coalesce(new.autor, '') = 'automacao' then return null; end if;
  begin
    perform public.gestao_automacao_run(new.id_tarefa, 'comentario_adicionado', null, null,
      jsonb_build_object('comentario_texto', left(coalesce(new.texto, ''), 2000),
                         'vars', jsonb_build_object('comentario', left(coalesce(new.texto, ''), 500),
                                                    'autor_comentario', coalesce(new.autor, ''))));
  exception when others then
    perform set_config('gestao.autom_depth', '0', true);
    insert into public.gestao_automacao_log (id_tarefa, gatilho, resultado, detalhe)
    values (new.id_tarefa, 'comentario_adicionado', 'erro', left(SQLERRM, 300));
  end;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_completa(p_acao jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select case coalesce(p_acao->>'tipo', '')
    when 'mover_status'             then coalesce(p_acao->>'valor', '') <> ''
    when 'mover_status_se_completo' then coalesce(p_acao->>'valor', '') <> ''
    when 'definir_responsavel'      then coalesce(p_acao->>'valor', '') <> ''
    when 'definir_prioridade'       then coalesce(p_acao->>'valor', '') <> ''
    when 'definir_campo'            then coalesce(p_acao->>'campo_id', '') <> ''
    when 'adicionar_vinculados'     then jsonb_typeof(p_acao->'emails') = 'array' and jsonb_array_length(p_acao->'emails') > 0
    when 'mover_tarefa_quadro'      then coalesce(p_acao->>'id_quadro_destino', '') <> ''
    when 'criar_tarefa_quadro'      then coalesce(p_acao->>'id_quadro_destino', '') <> ''
    when 'criar_subtarefas_modelo'  then coalesce(p_acao->>'modelo_slug', '') <> ''
    when 'criar_subtarefas_produtos' then true  -- v367
    when 'notificar'                then true
    when 'solicitar_aprovacao'      then true
    when 'comentar'                 then coalesce(btrim(p_acao->>'texto'), '') <> ''
    when 'enviar_email'             then coalesce(btrim(p_acao->>'assunto'), '') <> ''
                                         and (coalesce(p_acao->>'para', '') in ('vinculados', 'responsaveis')
                                              or (jsonb_typeof(p_acao->'emails') = 'array' and jsonb_array_length(p_acao->'emails') > 0))
    when 'definir_prazo'            then coalesce(p_acao->>'dias', '') ~ '^-?[0-9]+$'
    when 'adicionar_etiqueta'       then coalesce(btrim(p_acao->>'valor'), '') <> ''
    when 'remover_etiqueta'         then coalesce(btrim(p_acao->>'valor'), '') <> ''
    when 'concluir'                 then true
    when 'duplicar_tarefa'          then true
    when 'aguardar'                 then coalesce(p_acao->>'quantidade', '') ~ '^[0-9]+$' and (p_acao->>'quantidade')::int > 0
                                         and coalesce(p_acao->>'unidade', 'dias') in ('horas', 'dias')
    when 'atribuir_rodizio'         then jsonb_typeof(p_acao->'emails') = 'array' and jsonb_array_length(p_acao->'emails') > 0
                                         and coalesce(p_acao->>'modo', 'rodizio') in ('rodizio', 'menor_carga')
    else false
  end;
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_completa_lista(p_acoes jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select jsonb_typeof(p_acoes) = 'array' and jsonb_array_length(p_acoes) > 0
     and not exists (select 1 from jsonb_array_elements(p_acoes) a where not public.gestao_automacao_completa(a));
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_completa_trg()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_completa boolean;
begin
  if (new.acoes is null or jsonb_array_length(new.acoes) = 0) and coalesce(new.acao->>'tipo', '') <> '' then
    new.acoes := jsonb_build_array(new.acao);
  end if;
  new.acoes := coalesce(new.acoes, '[]'::jsonb);
  new.acao := coalesce(new.acoes->0, '{}'::jsonb);
  v_completa := public.gestao_automacao_regra_completa(new.gatilho, coalesce(new.condicao, '{}'::jsonb), new.acoes);

  if new.ativo and not v_completa then
    new.ativo := false;
    -- v323: estava rodando e ficou incompleta → pausa com carimbo (volta sozinha ao completar)
    if tg_op = 'UPDATE' and old.ativo then
      new.pausada_em := now();
      begin new.pausada_por := public.gestao_email(); exception when others then new.pausada_por := null; end;
      new.pausada_avisada := false;
    end if;
  elsif tg_op = 'UPDATE' and new.pausada_em is not null then
    if new.ativo is distinct from old.ativo then
      -- ligou/desligou na mão: a decisão é da pessoa
      new.pausada_em := null; new.pausada_por := null; new.pausada_avisada := false;
    elsif v_completa then
      -- v323: completou de novo → religa sozinha
      new.ativo := true;
      new.pausada_em := null; new.pausada_por := null; new.pausada_avisada := false;
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_cond_bate(p_cond jsonb, p_ctx jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  c        jsonb;
  v_all    boolean := true;
  v_any    boolean := false;
  has_any  boolean := false;
begin
  if p_cond is null then
    return true;
  end if;
  if p_cond ? 'all' then
    for c in select * from jsonb_array_elements(coalesce(p_cond->'all', '[]'::jsonb)) loop
      if not public.gestao_automacao_cond_teste(c, p_ctx) then
        v_all := false;
      end if;
    end loop;
  end if;
  if p_cond ? 'any' then
    has_any := true;
    for c in select * from jsonb_array_elements(coalesce(p_cond->'any', '[]'::jsonb)) loop
      if public.gestao_automacao_cond_teste(c, p_ctx) then
        v_any := true;
      end if;
    end loop;
  end if;
  if has_any then
    return v_all and v_any;
  end if;
  return v_all;
end
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_cond_teste(p_clause jsonb, p_ctx jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  f    text  := p_clause->>'campo';
  op   text  := lower(coalesce(p_clause->>'op', '='));
  val  jsonb := p_clause->'valor';
  val_txt text := case when val is null then null when jsonb_typeof(val) = 'string' then val #>> '{}' else val::text end;
  fval text;
  farr jsonb := null;
begin
  if f is null then
    return false;
  elsif f = 'etiqueta' then
    farr := coalesce(p_ctx->'etiquetas', '[]'::jsonb);
  elsif f like 'campo:%' then
    if jsonb_typeof(p_ctx->'campos'->substring(f from 7)) = 'array' then
      farr := p_ctx->'campos'->substring(f from 7);
    else
      fval := p_ctx->'campos'->>substring(f from 7);
    end if;
  elsif f in ('subtarefa', 'subtarefa_texto') then
    fval := p_ctx->>'subtarefa_texto';
  elsif f in ('subtarefa_etapa', 'subtarefa_tipo', 'status', 'status_de', 'status_para', 'prioridade', 'quadro',
              'responsavel', 'responsavel_email', 'titulo', 'origem', 'dia_semana', 'prazo_estado',
              'campo_alterado', 'etiqueta_nova', 'prioridade_de',
              'empresa', 'unidade', 'tecnico', 'fonte') then
    fval := p_ctx->>f;
  elsif f in ('comentario', 'comentario_texto') then
    fval := p_ctx->>'comentario_texto';
  else
    return false;
  end if;

  if op = 'vazio' then
    return case when farr is not null then jsonb_array_length(farr) = 0 else coalesce(fval, '') = '' end;
  elsif op = 'nao_vazio' then
    return case when farr is not null then jsonb_array_length(farr) > 0 else coalesce(fval, '') <> '' end;
  end if;

  if farr is not null then
    if op in ('=', 'contains') then
      if jsonb_typeof(val) = 'array' then return farr @> val; end if;
      return farr ? coalesce(val_txt, '');
    elsif op = 'in' then
      if jsonb_typeof(val) = 'array' then
        return exists (select 1 from jsonb_array_elements_text(val) e where farr ? e);
      end if;
      return exists (select 1 from unnest(string_to_array(coalesce(val_txt, ''), ',')) e where farr ? btrim(e));
    elsif op in ('!=', 'nao_contem') then
      return not (farr ? coalesce(val_txt, ''));
    end if;
    return false;
  end if;

  if op = '=' then
    return fval is not distinct from val_txt;
  elsif op = '!=' then
    return fval is distinct from val_txt;
  elsif op = 'in' then
    if jsonb_typeof(val) = 'array' then
      return exists (select 1 from jsonb_array_elements_text(val) e where e = fval);
    end if;
    return exists (select 1 from unnest(string_to_array(coalesce(val_txt, ''), ',')) e where btrim(e) = fval);
  elsif op = 'contains' then
    return fval is not null and val_txt is not null and position(lower(val_txt) in lower(fval)) > 0;
  elsif op = 'nao_contem' then
    return val_txt is not null and position(lower(val_txt) in lower(coalesce(fval, ''))) = 0;
  end if;
  return false;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_criar_tarefa(p_autom gestao_automacoes, p_modelo jsonb, p_ctx jsonb)
 RETURNS gestao_tarefas
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_vazia public.gestao_tarefas; v_t public.gestao_tarefas; v_id text; v_status text; v_prazo date; v_e text;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  select slug into v_status from public.gestao_status where id_quadro = p_autom.id_quadro
   order by (tipo = 'nao_iniciado') desc, ordem limit 1;
  if coalesce(p_modelo->>'prazo_dias', '') ~ '^-?[0-9]+$' then
    v_prazo := public.gestao_somar_dias(v_hoje, (p_modelo->>'prazo_dias')::int, coalesce(p_modelo->>'prazo_uteis', '') in ('true', '1'));
  end if;
  v_id := 'TRF-' || upper(substring(replace(gen_random_uuid()::text,'-','') from 1 for 8));
  insert into public.gestao_tarefas (id_tarefa, id_quadro, titulo, descricao, status, prioridade, prazo, etiquetas, campos,
                                     created_by, origem, ordem)
  values (v_id, p_autom.id_quadro,
          left(coalesce(nullif(btrim(public.gestao_automacao_texto(p_modelo->>'titulo', v_vazia, p_ctx)), ''), p_autom.nome), 300),
          nullif(btrim(public.gestao_automacao_texto(p_modelo->>'descricao', v_vazia, p_ctx)), ''),
          coalesce(v_status, 'A_FAZER'),
          coalesce(nullif(p_modelo->>'prioridade', ''), 'Media'),
          v_prazo,
          coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(p_modelo->'etiquetas', '[]'::jsonb)) x), '{}'::text[]),
          '{}'::jsonb, 'automacao',
          jsonb_build_object('tipo', 'automacao', 'id_automacao', p_autom.id) || coalesce(p_ctx->'origem_extra', '{}'::jsonb),
          0);
  for v_e in select lower(btrim(x)) from jsonb_array_elements_text(coalesce(p_modelo->'responsaveis', '[]'::jsonb)) x loop
    if v_e like '%@%' then
      insert into public.gestao_tarefa_vinculados (id, id_tarefa, usuario_email, tipo, origem)
      values (gen_random_uuid(), v_id, v_e, 'responsavel', 'automacao')
      on conflict (id_tarefa, usuario_email, tipo) do nothing;
    end if;
  end loop;
  select * into v_t from public.gestao_tarefas where id_tarefa = v_id;
  return v_t;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_ctx(p_tarefa gestao_tarefas, p_extra jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(p_extra, '{}'::jsonb) || jsonb_build_object(
    'status',      p_tarefa.status,
    'prioridade',  p_tarefa.prioridade,
    'quadro',      p_tarefa.id_quadro,
    'etiquetas',   to_jsonb(coalesce(p_tarefa.etiquetas, '{}'::text[])),
    'campos',      coalesce(p_tarefa.campos, '{}'::jsonb),
    'responsavel', coalesce(p_tarefa.responsavel, ''),
    'titulo',      coalesce(p_tarefa.titulo, ''),
    'origem',      coalesce(p_tarefa.origem->>'tipo',
                     case p_tarefa.created_by when 'recorrencia' then 'recorrencia' when 'automacao' then 'automacao'
                                              when 'Formulário' then 'formulario' else 'manual' end),
    'dia_semana',  extract(isodow from (now() at time zone 'America/Sao_Paulo'))::int::text,
    'prazo_estado', case when p_tarefa.prazo is null then 'vazio'
                         when p_tarefa.prazo < (now() at time zone 'America/Sao_Paulo')::date then 'vencido'
                         when p_tarefa.prazo = (now() at time zone 'America/Sao_Paulo')::date then 'hoje'
                         else 'futuro' end
  );
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_escolher(p_autom_id uuid, p_acao jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_lista text[]; v_chave text := 'rodizio:' || coalesce(nullif(p_acao->>'id', ''), 'padrao'); v_ultimo text; v_pos int; v_escolhido text;
begin
  select array_agg(lower(btrim(x)) order by ord) into v_lista
    from jsonb_array_elements_text(coalesce(p_acao->'emails', '[]'::jsonb)) with ordinality as e(x, ord)
   where btrim(x) like '%@%';
  if v_lista is null or array_length(v_lista, 1) is null then return null; end if;

  if coalesce(p_acao->>'modo', 'rodizio') = 'menor_carga' then
    select l.email into v_escolhido
      from unnest(v_lista) with ordinality as l(email, ord)
      left join lateral (
        select count(*) as abertas
          from public.gestao_tarefa_vinculados v
          join public.gestao_tarefas t on t.id_tarefa = v.id_tarefa
          left join public.gestao_status s on s.id_quadro = t.id_quadro and s.slug = t.status
         where lower(v.usuario_email) = l.email and v.tipo = 'responsavel'
           and t.id_tarefa_pai is null and coalesce(s.tipo, 'ativo') <> 'concluido'
      ) c on true
     order by c.abertas, l.ord limit 1;
  else
    select valor into v_ultimo from public.gestao_automacao_estado where id_automacao = p_autom_id and chave = v_chave;
    v_pos := array_position(v_lista, v_ultimo);
    v_escolhido := v_lista[case when v_pos is null or v_pos >= array_length(v_lista, 1) then 1 else v_pos + 1 end];
    insert into public.gestao_automacao_estado (id_automacao, chave, valor, atualizado_em)
    values (p_autom_id, v_chave, v_escolhido, now())
    on conflict (id_automacao, chave) do update set valor = excluded.valor, atualizado_em = now();
  end if;
  return v_escolhido;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_evento_sst(p_evento text, p_ctx jsonb, p_chave text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.gestao_automacoes; t public.gestao_tarefas; v_n int := 0; v_depth int;
begin
  v_depth := coalesce(nullif(current_setting('gestao.autom_depth', true), ''), '0')::int;
  if v_depth >= 3 then return 0; end if;
  perform set_config('gestao.autom_depth', (v_depth + 1)::text, true);
  for a in select * from public.gestao_automacoes where ativo and gatilho = p_evento order by ordem loop
    begin
      if exists (select 1 from public.gestao_automacao_log l
                  where l.id_automacao = a.id and l.chave = p_chave and l.resultado <> 'erro') then continue; end if;
      if ((a.condicao ? 'all') or (a.condicao ? 'any')) and not public.gestao_automacao_cond_bate(a.condicao, p_ctx) then continue; end if;
      t := public.gestao_automacao_criar_tarefa(a, a.condicao->'modelo_tarefa', p_ctx);
      perform public.gestao_automacao_executar(a, a.acoes, t, p_evento, public.gestao_automacao_ctx(t, p_ctx - 'origem_extra'),
                                               p_chave, 'tarefa criada: ' || t.titulo);
      v_n := v_n + 1;
    exception when others then
      insert into public.gestao_automacao_log (id_automacao, gatilho, resultado, detalhe, chave)
      values (a.id, p_evento, 'erro', left(SQLERRM, 300), p_chave);
    end;
  end loop;
  perform set_config('gestao.autom_depth', v_depth::text, true);
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_executar(p_autom gestao_automacoes, p_acoes jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb, p_chave text DEFAULT NULL::text, p_nota text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_acao jsonb; v_r jsonb; v_i int := 0; v_n int := jsonb_array_length(coalesce(p_acoes, '[]'::jsonb));
  v_tarefa public.gestao_tarefas := p_tarefa;
  v_ctx jsonb := coalesce(p_ctx, '{}'::jsonb);
  v_partes text[] := case when p_nota is null then '{}'::text[] else array[p_nota] end;
  v_ok boolean := false; v_erro boolean := false; v_quando timestamptz; v_resto jsonb;
begin
  for v_acao in select value from jsonb_array_elements(coalesce(p_acoes, '[]'::jsonb)) loop
    v_i := v_i + 1;
    if v_acao->>'tipo' = 'aguardar' then
      v_quando := now() + case when v_acao->>'unidade' = 'horas'
                               then make_interval(hours => coalesce(nullif(v_acao->>'quantidade', '')::int, 1))
                               else make_interval(days => coalesce(nullif(v_acao->>'quantidade', '')::int, 1)) end;
      select coalesce(jsonb_agg(value order by ord), '[]'::jsonb) into v_resto
        from jsonb_array_elements(p_acoes) with ordinality as e(value, ord) where ord > v_i;
      if jsonb_array_length(v_resto) = 0 then
        v_partes := v_partes || (v_i || '. aguardar: nada depois');
      else
        insert into public.gestao_automacao_esperas (id_automacao, id_tarefa, gatilho, acoes, ctx, executar_em)
        values (p_autom.id, v_tarefa.id_tarefa, p_gatilho, v_resto, v_ctx - 'campos' - 'etiquetas', v_quando);
        v_partes := v_partes || (v_i || '. aguardar: o resto roda em '
                                 || to_char(v_quando at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'));
        v_ok := true;
      end if;
      exit;
    end if;
    -- v367: alvo subtarefas — o "só se…" é testado em cada subtarefa (gestao_automacao_nas_subtarefas).
    if coalesce(v_acao->>'alvo', '') <> 'subtarefas' and (v_acao->'condicao') is not null and ((v_acao->'condicao') ? 'all' or (v_acao->'condicao') ? 'any')
       and not public.gestao_automacao_cond_bate(v_acao->'condicao', v_ctx) then
      v_partes := v_partes || (v_i || '. ' || coalesce(v_acao->>'tipo', '?') || ': condição da ação não casou');
      continue;
    end if;
    v_r := case when v_acao->>'alvo' = 'subtarefas'
                then public.gestao_automacao_nas_subtarefas(p_autom, v_acao, v_tarefa, p_gatilho, v_ctx)
                when v_acao->>'tipo' = 'atribuir_rodizio'
                then public.gestao_automacao_acao_rodizio(p_autom, v_acao, v_tarefa)
                else public.gestao_automacao_acao(p_autom, v_acao, v_tarefa, p_gatilho, v_ctx) end;
    v_partes := v_partes || (v_i || '. ' || coalesce(v_acao->>'tipo', '?') || ': ' || (v_r->>'res')
                              || coalesce(' — ' || (v_r->>'det'), ''));
    if v_r->>'res' = 'ok' then v_ok := true; elsif v_r->>'res' = 'erro' then v_erro := true; end if;
    select * into v_tarefa from public.gestao_tarefas where id_tarefa = p_tarefa.id_tarefa;
    if not found then exit; end if;
    v_ctx := public.gestao_automacao_ctx(v_tarefa, v_ctx);
  end loop;

  insert into public.gestao_automacao_log (id_automacao, id_tarefa, gatilho, resultado, detalhe, profundidade, chave)
  values (p_autom.id, p_tarefa.id_tarefa, p_gatilho,
          case when v_erro then 'erro' when v_ok then 'ok' when v_n = 0 then 'ok' else 'skip' end,
          left(coalesce(nullif(array_to_string(v_partes, ' · '), ''), 'sem ações'), 1000),
          coalesce(nullif(current_setting('gestao.autom_depth', true), ''), '0')::int, p_chave);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_executar_manual(p_id_automacao uuid, p_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.gestao_automacoes; t public.gestao_tarefas; v_id text; v_ok int := 0; v_ign int := 0; v_depth int;
  v_email text := public.gestao_email(); v_nome text;
begin
  select * into a from public.gestao_automacoes where id = p_id_automacao;
  if not found or a.gatilho <> 'manual' then
    raise exception 'Automação não encontrada.' using errcode = 'P0001';
  end if;
  if not a.ativo then
    raise exception 'Automação desligada ou incompleta.' using errcode = 'P0001';
  end if;
  if coalesce(array_length(p_ids, 1), 0) > 200 then
    raise exception 'No máximo 200 tarefas por vez.' using errcode = 'P0001';
  end if;
  select nome into v_nome from public.usuarios where lower(email) = lower(coalesce(v_email, '')) limit 1;
  v_depth := coalesce(nullif(current_setting('gestao.autom_depth', true), ''), '0')::int;
  perform set_config('gestao.autom_depth', (v_depth + 1)::text, true);
  foreach v_id in array coalesce(p_ids, '{}'::text[]) loop
    select * into t from public.gestao_tarefas where id_tarefa = v_id;
    if not found or t.id_quadro <> a.id_quadro or not public.gestao_ve_tarefa(v_id)
       or public.gestao_nivel_ord(public.gestao_resolver_nivel(v_email, 'task', v_id)) < 2 then
      v_ign := v_ign + 1;
      continue;
    end if;
    perform public.gestao_automacao_aplicar(a, t, 'manual',
      public.gestao_automacao_ctx(t, jsonb_build_object('vars', jsonb_build_object('executado_por', coalesce(v_nome, v_email, '')))));
    v_ok := v_ok + 1;
  end loop;
  perform set_config('gestao.autom_depth', v_depth::text, true);
  return jsonb_build_object('executadas', v_ok, 'ignoradas', v_ign);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_historico(p_id_quadro text, p_limite integer DEFAULT 200)
 RETURNS TABLE(created_at timestamp with time zone, id_automacao uuid, automacao text, id_tarefa text, tarefa text, gatilho text, resultado text, detalhe text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.gestao_pode_ver(p_id_quadro) then
    raise exception 'Sem acesso ao quadro.' using errcode = '42501';
  end if;
  return query
  select l.created_at, l.id_automacao, a.nome, l.id_tarefa, t.titulo, l.gatilho, l.resultado, l.detalhe
    from public.gestao_automacao_log l
    join public.gestao_automacoes a on a.id = l.id_automacao
    left join public.gestao_tarefas t on t.id_tarefa = l.id_tarefa
   where a.id_quadro = p_id_quadro
   order by l.created_at desc
   limit greatest(1, least(coalesce(p_limite, 200), 1000));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_inspecao_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ctx jsonb;
begin
  begin
    if new.primeira_conclusao_em is not null and (tg_op = 'INSERT' or old.primeira_conclusao_em is null) then
      v_ctx := public.gestao_sst_ctx_inspecao(new.id_inspecao);
      perform public.gestao_automacao_evento_sst('sst_inspecao_concluida', v_ctx, 'insp:' || new.id_inspecao);
    end if;
    if new.primeira_elaboracao_em is not null and (tg_op = 'INSERT' or old.primeira_elaboracao_em is null) then
      v_ctx := public.gestao_sst_ctx_inspecao(new.id_inspecao);
      perform public.gestao_automacao_evento_sst('sst_documento_concluido', v_ctx, 'doc:' || new.id_inspecao);
    end if;
  exception when others then
    insert into public.gestao_automacao_log (gatilho, resultado, detalhe) values ('sst_inspecao', 'erro', left(SQLERRM, 300));
  end;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_nas_subtarefas(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_acao jsonb := coalesce(p_acao, '{}'::jsonb) - 'alvo' - 'condicao';
  v_cond jsonb := p_acao->'condicao';
  s public.gestao_subtarefas;
  v_filha public.gestao_tarefas;
  v_id text; v_ctx jsonb; v_r jsonb; v_erro text;
  n_ok int := 0; n_skip int := 0; n_erro int := 0; n_fora int := 0;
begin
  if coalesce(v_acao->>'tipo', '') in ('aguardar', 'criar_subtarefas_modelo', 'criar_subtarefas_produtos', 'mover_tarefa_quadro') then
    return jsonb_build_object('res', 'skip', 'det', 'ação não vale para subtarefas: ' || coalesce(v_acao->>'tipo', '?'));
  end if;
  for s in select * from public.gestao_subtarefas where id_tarefa = p_tarefa.id_tarefa order by ordem, created_at loop
    -- o cartão + a subtarefa (nome, tipo, etapa, responsável e as variáveis {subtarefa}…)
    v_ctx := (coalesce(p_ctx, '{}'::jsonb)
              || jsonb_build_object('subtarefa_id', s.id, 'subtarefa_texto', s.texto, 'subtarefa_tipo', s.tipo,
                                    'subtarefa_etapa', s.etapa, 'subtarefa_responsavel', lower(coalesce(s.responsavel_email, ''))))
             || jsonb_build_object('vars', coalesce(p_ctx->'vars', '{}'::jsonb) || jsonb_build_object('subtarefa', coalesce(s.texto, '')));
    if v_cond is not null and (v_cond ? 'all' or v_cond ? 'any') and not public.gestao_automacao_cond_bate(v_cond, v_ctx) then
      n_fora := n_fora + 1;
      continue;
    end if;
    v_id := coalesce(s.id_tarefa_filha, public.gestao_subtarefa_abrir_automacao(s.id));
    select * into v_filha from public.gestao_tarefas where id_tarefa = v_id;
    if not found then
      n_erro := n_erro + 1; v_erro := coalesce(v_erro, 'subtarefa sem janela: ' || s.texto);
      continue;
    end if;
    v_r := case when v_acao->>'tipo' = 'atribuir_rodizio'
                then public.gestao_automacao_acao_rodizio(p_autom, v_acao, v_filha)
                else public.gestao_automacao_acao(p_autom, v_acao, v_filha, p_gatilho, public.gestao_automacao_ctx(v_filha, v_ctx)) end;
    if v_r->>'res' = 'ok' then n_ok := n_ok + 1;
    elsif v_r->>'res' = 'erro' then n_erro := n_erro + 1; v_erro := coalesce(v_erro, v_r->>'det');
    else n_skip := n_skip + 1;
    end if;
  end loop;
  if n_ok + n_skip + n_erro + n_fora = 0 then
    return jsonb_build_object('res', 'skip', 'det', 'o cartão não tem subtarefas');
  end if;
  return jsonb_build_object(
    'res', case when n_ok > 0 then 'ok' when n_erro > 0 then 'erro' else 'skip' end,
    'det', 'nas subtarefas: ' || n_ok || ' feita(s)'
           || case when n_skip > 0 then ', ' || n_skip || ' sem mudança' else '' end
           || case when n_fora > 0 then ', ' || n_fora || ' fora do "só se"' else '' end
           || case when n_erro > 0 then ', ' || n_erro || ' com erro (' || left(coalesce(v_erro, ''), 200) || ')' else '' end);
exception when others then
  return jsonb_build_object('res', 'erro', 'det', left(SQLERRM, 300));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_prazos()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare a public.gestao_automacoes; t public.gestao_tarefas; v_dias int; v_depth int; v_ctx jsonb;
  s public.gestao_subtarefas; v_hoje date := (now() at time zone 'America/Sao_Paulo')::date; v_ent date; v_chave text;
begin
  v_depth := coalesce(nullif(current_setting('gestao.autom_depth', true), ''), '0')::int;
  perform set_config('gestao.autom_depth', (v_depth + 1)::text, true);
  for a in select * from public.gestao_automacoes where ativo and gatilho in ('prazo_proximo','prazo_vencido') order by ordem loop
    v_dias := coalesce(nullif(a.condicao->>'dias_antes', '')::int, 3);
    for t in
      select tk.* from public.gestao_tarefas tk
        left join public.gestao_status s on s.id_quadro = tk.id_quadro and s.slug = tk.status
       where tk.id_quadro = a.id_quadro and tk.prazo is not null and tk.id_tarefa_pai is null
         and coalesce(s.tipo, 'ativo') <> 'concluido'
         and ((a.gatilho = 'prazo_proximo' and current_date >= (tk.prazo - v_dias) and current_date <= tk.prazo)
              or (a.gatilho = 'prazo_vencido' and tk.prazo < current_date))
         and not exists (select 1 from public.gestao_automacao_log l
                          where l.id_automacao = a.id and l.id_tarefa = tk.id_tarefa and l.gatilho = a.gatilho and l.resultado <> 'erro')
    loop
      v_ctx := public.gestao_automacao_ctx(t, '{}'::jsonb);
      if ((a.condicao ? 'all') or (a.condicao ? 'any')) and not public.gestao_automacao_cond_bate(a.condicao, v_ctx) then
        continue;
      end if;
      perform public.gestao_automacao_aplicar(a, t, a.gatilho, v_ctx);
    end loop;
  end loop;
  -- v367: entrega desejada da SUBTAREFA. Próxima: no máximo 1x por subtarefa por dia, enquanto estiver na janela.
  -- Vencida: 1x por subtarefa para cada data de entrega (se a entrega mudar e vencer de novo, roda de novo).
  for a in select * from public.gestao_automacoes where ativo and gatilho in ('subtarefa_entrega_proxima','subtarefa_entrega_vencida') order by ordem loop
    v_dias := coalesce(nullif(a.condicao->>'dias_antes', '')::int, 3);
    for s in
      select sb.* from public.gestao_subtarefas sb
        join public.gestao_tarefas tk on tk.id_tarefa = sb.id_tarefa
        left join public.gestao_status st on st.id_quadro = tk.id_quadro and st.slug = tk.status
       where tk.id_quadro = a.id_quadro and tk.id_tarefa_pai is null and coalesce(st.tipo, 'ativo') <> 'concluido'
         and not sb.feito and sb.entrega_desejada is not null
         and ((a.gatilho = 'subtarefa_entrega_proxima'
               and v_hoje >= ((sb.entrega_desejada at time zone 'America/Sao_Paulo')::date - v_dias)
               and v_hoje <= (sb.entrega_desejada at time zone 'America/Sao_Paulo')::date)
              or (a.gatilho = 'subtarefa_entrega_vencida' and sb.entrega_desejada < now()))
    loop
      v_ent := (s.entrega_desejada at time zone 'America/Sao_Paulo')::date;
      v_chave := case when a.gatilho = 'subtarefa_entrega_proxima' then 'sub-prox:' || s.id || ':' || v_hoje
                      else 'sub-venc:' || s.id || ':' || v_ent end;
      if exists (select 1 from public.gestao_automacao_log l
                  where l.id_automacao = a.id and l.id_tarefa = s.id_tarefa and l.chave = v_chave) then
        continue;
      end if;
      select * into t from public.gestao_tarefas where id_tarefa = s.id_tarefa;
      v_ctx := public.gestao_automacao_ctx(t, public.gestao_subtarefa_ctx(s, null));
      if ((a.condicao ? 'all') or (a.condicao ? 'any')) and not public.gestao_automacao_cond_bate(a.condicao, v_ctx) then
        continue;
      end if;
      perform public.gestao_automacao_executar(a,
        case when jsonb_array_length(coalesce(a.acoes, '[]'::jsonb)) > 0 then a.acoes
             when coalesce(a.acao->>'tipo', '') <> '' then jsonb_build_array(a.acao) else '[]'::jsonb end,
        t, a.gatilho, v_ctx, v_chave);
    end loop;
  end loop;

  perform set_config('gestao.autom_depth', v_depth::text, true);
exception when others then
  perform set_config('gestao.autom_depth', coalesce(v_depth, 0)::text, true);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_regra_completa(p_gatilho text, p_condicao jsonb, p_acoes jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
AS $function$
  select coalesce(case
    when p_gatilho = 'agendado' then
      public.gestao_agenda_valida(p_condicao->'agenda')
      and case when coalesce(p_condicao->>'modo', 'cada_tarefa') = 'criar_tarefa'
               then public.gestao_modelo_tarefa_valido(p_condicao->'modelo_tarefa')
                    and (jsonb_array_length(coalesce(p_acoes, '[]'::jsonb)) = 0 or public.gestao_automacao_completa_lista(p_acoes))
               else public.gestao_automacao_completa_lista(p_acoes) end
    when p_gatilho = 'tarefa_parada' then
      coalesce(p_condicao->'parada'->>'quantidade', '') ~ '^[0-9]+$' and (p_condicao->'parada'->>'quantidade')::int > 0
      and public.gestao_automacao_completa_lista(p_acoes)
    when p_gatilho in ('sst_inspecao_concluida', 'sst_documento_concluido', 'sst_vencimento') then
      public.gestao_modelo_tarefa_valido(p_condicao->'modelo_tarefa')
      and (jsonb_array_length(coalesce(p_acoes, '[]'::jsonb)) = 0 or public.gestao_automacao_completa_lista(p_acoes))
      and (p_gatilho <> 'sst_vencimento'
           or (coalesce(p_condicao->>'fonte', '') in ('documento', 'extintor')
               and coalesce(p_condicao->>'dias_antes', '') ~ '^[0-9]+$'))
    else public.gestao_automacao_completa_lista(p_acoes)
  end, false);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_relogio()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_agora timestamp := now() at time zone 'America/Sao_Paulo';
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  a public.gestao_automacoes; t public.gestao_tarefas; e record; v_ctx jsonb; v_n int;
  v_esperas int := 0; v_agenda int := 0; v_paradas int := 0; v_inicios int := 0;
  v_ref timestamptz; v_lim interval; v_chave text; v_depth int;
  s public.gestao_subtarefas; v_ini date; v_inicios_sub int := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('gestao_automacao_relogio')) then
    return jsonb_build_object('rodou', false, 'motivo', 'em execução');
  end if;
  -- no máximo a cada 5 minutos (o worker chama a cada minuto)
  if exists (select 1 from public.gestao_automacao_log where gatilho = 'relogio' and created_at > now() - interval '5 minutes') then
    return jsonb_build_object('rodou', false, 'motivo', 'rodou há menos de 5 min');
  end if;
  delete from public.gestao_automacao_log where gatilho = 'relogio' and created_at < now() - interval '1 day';
  insert into public.gestao_automacao_log (gatilho, resultado, detalhe) values ('relogio', 'ok', 'tick');
  v_depth := coalesce(nullif(current_setting('gestao.autom_depth', true), ''), '0')::int;
  perform set_config('gestao.autom_depth', (v_depth + 1)::text, true);

  -- 1) esperas vencidas
  for e in
    select w.* from public.gestao_automacao_esperas w
     where w.executado_em is null and w.executar_em <= now()
     order by w.executar_em limit 200 for update skip locked
  loop
    update public.gestao_automacao_esperas set executado_em = now() where id = e.id;
    select * into a from public.gestao_automacoes where id = e.id_automacao and ativo;
    if not found then continue; end if;
    select * into t from public.gestao_tarefas where id_tarefa = e.id_tarefa;
    if not found then continue; end if;
    perform public.gestao_automacao_executar(a, e.acoes, t, e.gatilho, public.gestao_automacao_ctx(t, e.ctx), null, 'após a espera');
    v_esperas := v_esperas + 1;
  end loop;

  -- 2) agenda
  for a in select * from public.gestao_automacoes where ativo and gatilho = 'agendado' order by ordem loop
    if not public.gestao_agenda_devida(a.condicao->'agenda', v_agora) then continue; end if;
    v_chave := 'agenda:' || v_hoje;
    if exists (select 1 from public.gestao_automacao_log l where l.id_automacao = a.id and l.id_tarefa is null and l.chave = v_chave) then
      continue;
    end if;
    v_n := 0;
    if coalesce(a.condicao->>'modo', 'cada_tarefa') = 'criar_tarefa' then
      v_ctx := jsonb_build_object('vars', jsonb_build_object('data', public.gestao_data_br(v_hoje)));
      t := public.gestao_automacao_criar_tarefa(a, a.condicao->'modelo_tarefa', v_ctx);
      perform public.gestao_automacao_executar(a, a.acoes, t, 'agendado', public.gestao_automacao_ctx(t, v_ctx), v_chave, 'tarefa criada pela agenda');
      v_n := 1;
    else
      for t in
        select tk.* from public.gestao_tarefas tk
          left join public.gestao_status s on s.id_quadro = tk.id_quadro and s.slug = tk.status
         where tk.id_quadro = a.id_quadro and tk.id_tarefa_pai is null and coalesce(s.tipo, 'ativo') <> 'concluido'
         order by tk.created_at limit 500
      loop
        v_ctx := public.gestao_automacao_ctx(t, '{}'::jsonb);
        if ((a.condicao ? 'all') or (a.condicao ? 'any')) and not public.gestao_automacao_cond_bate(a.condicao, v_ctx) then continue; end if;
        perform public.gestao_automacao_executar(a, a.acoes, t, 'agendado', v_ctx, v_chave);
        v_n := v_n + 1;
      end loop;
    end if;
    insert into public.gestao_automacao_log (id_automacao, gatilho, resultado, detalhe, chave)
    values (a.id, 'agendado', 'ok', 'agenda de ' || public.gestao_data_br(v_hoje) || ': ' || v_n || ' tarefa(s)', v_chave);
    v_agenda := v_agenda + 1;
  end loop;

  -- 3) tarefa parada / tempo no status (SLA)
  for a in select * from public.gestao_automacoes where ativo and gatilho = 'tarefa_parada' order by ordem loop
    v_lim := case when a.condicao->'parada'->>'unidade' = 'horas'
                  then make_interval(hours => coalesce(nullif(a.condicao->'parada'->>'quantidade', '')::int, 1))
                  else make_interval(days => coalesce(nullif(a.condicao->'parada'->>'quantidade', '')::int, 1)) end;
    for t in
      select tk.* from public.gestao_tarefas tk
        left join public.gestao_status s on s.id_quadro = tk.id_quadro and s.slug = tk.status
       where tk.id_quadro = a.id_quadro and tk.id_tarefa_pai is null and coalesce(s.tipo, 'ativo') <> 'concluido'
       order by tk.created_at limit 2000
    loop
      v_ref := case when coalesce(a.condicao->'parada'->>'base', 'atualizacao') = 'status'
                    then coalesce((select max(h.created_at) from public.gestao_tarefa_historico h
                                    where h.id_tarefa = t.id_tarefa and h.tipo = 'status'), t.created_at)
                    else public.gestao_tarefa_ultima_atividade(t) end;
      if v_ref > now() - v_lim then continue; end if;
      v_chave := 'parada:' || to_char(v_ref, 'YYYY-MM-DD"T"HH24:MI:SS');
      if exists (select 1 from public.gestao_automacao_log l where l.id_automacao = a.id and l.id_tarefa = t.id_tarefa and l.chave = v_chave) then
        continue;
      end if;
      v_ctx := public.gestao_automacao_ctx(t, jsonb_build_object('vars', jsonb_build_object(
                 'dias_parada', floor(extract(epoch from (now() - v_ref)) / 86400)::int::text)));
      if ((a.condicao ? 'all') or (a.condicao ? 'any')) and not public.gestao_automacao_cond_bate(a.condicao, v_ctx) then continue; end if;
      perform public.gestao_automacao_executar(a, a.acoes, t, 'tarefa_parada', v_ctx, v_chave);
      v_paradas := v_paradas + 1;
    end loop;
  end loop;

  -- 4) data de início chegou (ou chega em N dias) — a partir das 7h
  if v_agora::time >= time '07:00' then
    for a in select * from public.gestao_automacoes where ativo and gatilho = 'data_inicio_chega' order by ordem loop
      for t in
        select tk.* from public.gestao_tarefas tk
          left join public.gestao_status s on s.id_quadro = tk.id_quadro and s.slug = tk.status
         where tk.id_quadro = a.id_quadro and tk.id_tarefa_pai is null and coalesce(s.tipo, 'ativo') <> 'concluido'
           and tk.data_inicio is not null
           and tk.data_inicio - coalesce(nullif(a.condicao->>'dias_antes', '')::int, 0) <= v_hoje
           and tk.data_inicio >= v_hoje - 1
      loop
        v_chave := 'inicio:' || t.data_inicio;
        if exists (select 1 from public.gestao_automacao_log l where l.id_automacao = a.id and l.id_tarefa = t.id_tarefa and l.chave = v_chave) then
          continue;
        end if;
        v_ctx := public.gestao_automacao_ctx(t, '{}'::jsonb);
        if ((a.condicao ? 'all') or (a.condicao ? 'any')) and not public.gestao_automacao_cond_bate(a.condicao, v_ctx) then continue; end if;
        perform public.gestao_automacao_executar(a, a.acoes, t, 'data_inicio_chega', v_ctx, v_chave);
        v_inicios := v_inicios + 1;
      end loop;
    end loop;
  end if;

  -- 4b) v367: início desejado da SUBTAREFA chegou (ou chega em N dias) — a partir das 7h, 1x por subtarefa e data
  if v_agora::time >= time '07:00' then
    for a in select * from public.gestao_automacoes where ativo and gatilho = 'subtarefa_inicio_chega' order by ordem loop
      for s in
        select sb.* from public.gestao_subtarefas sb
          join public.gestao_tarefas tk on tk.id_tarefa = sb.id_tarefa
          left join public.gestao_status st on st.id_quadro = tk.id_quadro and st.slug = tk.status
         where tk.id_quadro = a.id_quadro and tk.id_tarefa_pai is null and coalesce(st.tipo, 'ativo') <> 'concluido'
           and not sb.feito and sb.inicio_desejado is not null
           and (sb.inicio_desejado at time zone 'America/Sao_Paulo')::date - coalesce(nullif(a.condicao->>'dias_antes', '')::int, 0) <= v_hoje
           and (sb.inicio_desejado at time zone 'America/Sao_Paulo')::date >= v_hoje - 1
      loop
        v_ini := (s.inicio_desejado at time zone 'America/Sao_Paulo')::date;
        v_chave := 'sub-inicio:' || s.id || ':' || v_ini;
        if exists (select 1 from public.gestao_automacao_log l where l.id_automacao = a.id and l.id_tarefa = s.id_tarefa and l.chave = v_chave) then
          continue;
        end if;
        select * into t from public.gestao_tarefas where id_tarefa = s.id_tarefa;
        v_ctx := public.gestao_automacao_ctx(t, public.gestao_subtarefa_ctx(s, null));
        if ((a.condicao ? 'all') or (a.condicao ? 'any')) and not public.gestao_automacao_cond_bate(a.condicao, v_ctx) then continue; end if;
        perform public.gestao_automacao_executar(a, a.acoes, t, 'subtarefa_inicio_chega', v_ctx, v_chave);
        v_inicios_sub := v_inicios_sub + 1;
      end loop;
    end loop;
  end if;

  if v_agora::time >= time '07:00' then
    perform public.gestao_automacao_vencimentos();
  end if;

  perform set_config('gestao.autom_depth', v_depth::text, true);
  return jsonb_build_object('rodou', true, 'esperas', v_esperas, 'agendas', v_agenda, 'paradas', v_paradas, 'inicios', v_inicios, 'inicios_subtarefa', v_inicios_sub);
exception when others then
  perform set_config('gestao.autom_depth', coalesce(v_depth, 0)::text, true);
  insert into public.gestao_automacao_log (gatilho, resultado, detalhe) values ('relogio', 'erro', left(SQLERRM, 300));
  return jsonb_build_object('rodou', false, 'erro', left(SQLERRM, 300));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_resp_lista(p_acao jsonb)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(array_agg(e order by ord), '{}')
    from (
      select distinct on (lower(btrim(x.e))) lower(btrim(x.e)) as e, x.ord
        from (
          select v.e, v.ord from jsonb_array_elements_text(
                   case when jsonb_typeof(p_acao->'responsaveis_emails') = 'array' then p_acao->'responsaveis_emails' else '[]'::jsonb end
                 ) with ordinality as v(e, ord)
          union all
          select p_acao->>'responsavel_email', 100000
           where coalesce(jsonb_array_length(case when jsonb_typeof(p_acao->'responsaveis_emails') = 'array'
                                                  then p_acao->'responsaveis_emails' end), 0) = 0
        ) x
       where coalesce(btrim(x.e), '') <> ''
         and exists (select 1 from public.usuarios u
                      where lower(u.email) = lower(btrim(x.e)) and coalesce(u.ativo, true) and u.perfil <> 'Cliente')
       order by lower(btrim(x.e)), x.ord
    ) d
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_run(p_id_tarefa text, p_gatilho text, p_de text, p_para text, p_ctx jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_tarefa public.gestao_tarefas; a public.gestao_automacoes; v_depth int; v_ctx jsonb; v_match boolean;
begin
  select * into v_tarefa from public.gestao_tarefas where id_tarefa = p_id_tarefa;
  if not found then return; end if;
  v_depth := coalesce(nullif(current_setting('gestao.autom_depth', true), ''), '0')::int;
  if v_depth >= 3 then
    insert into public.gestao_automacao_log (id_tarefa, gatilho, resultado, detalhe, profundidade)
    values (p_id_tarefa, p_gatilho, 'skip', 'profundidade', v_depth);
    return;
  end if;
  perform set_config('gestao.autom_depth', (v_depth + 1)::text, true);
  v_ctx := public.gestao_automacao_ctx(v_tarefa, coalesce(p_ctx, '{}'::jsonb) || jsonb_build_object('status_de', p_de, 'status_para', p_para));
  for a in
    select * from public.gestao_automacoes
     where id_quadro = v_tarefa.id_quadro and ativo and gatilho = p_gatilho
     order by ordem
  loop
    if (a.condicao ? 'all') or (a.condicao ? 'any') then
      v_match := public.gestao_automacao_cond_bate(a.condicao, v_ctx);
    else
      v_match := true;
      if p_gatilho = 'status_muda' then
        if (a.condicao->>'de')   is not null and a.condicao->>'de'   <> coalesce(p_de,'')   then v_match := false; end if;
        if (a.condicao->>'para') is not null and a.condicao->>'para' <> coalesce(p_para,'') then v_match := false; end if;
      end if;
    end if;
    if not v_match then continue; end if;
    perform public.gestao_automacao_aplicar(a, v_tarefa, p_gatilho, v_ctx);
    select * into v_tarefa from public.gestao_tarefas where id_tarefa = p_id_tarefa;
    if not found then exit; end if;
    v_ctx := public.gestao_automacao_ctx(v_tarefa, v_ctx);
  end loop;
  perform set_config('gestao.autom_depth', v_depth::text, true);
exception when others then
  perform set_config('gestao.autom_depth', coalesce(v_depth, 0)::text, true);
  insert into public.gestao_automacao_log (id_tarefa, gatilho, resultado, detalhe, profundidade)
  values (p_id_tarefa, p_gatilho, 'erro', left(SQLERRM, 300), coalesce(v_depth, 0));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_sub_varias(p_sub text, p_acao jsonb, p_tarefa gestao_tarefas, p_txt text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_lista text[] := public.gestao_automacao_resp_lista(p_acao); s record; v_filha text; i int;
begin
  if coalesce(array_length(v_lista, 1), 0) < 2 then return 0; end if;
  select * into s from public.gestao_subtarefas where id = p_sub;
  if not found then return 0; end if;
  perform set_config('gestao.sync_sub', 'on', true);
  v_filha := s.id_tarefa_filha;
  if v_filha is null then
    v_filha := 'TRF-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
    insert into public.gestao_tarefas (id_tarefa, id_quadro, titulo, status, prazo, data_inicio, id_tarefa_pai, id_unidade,
                                       created_by, created_at, updated_at)
    values (v_filha, p_tarefa.id_quadro, s.texto, public.gestao_status_para_feito(p_tarefa.id_quadro, s.feito),
            (s.entrega_desejada at time zone 'America/Sao_Paulo')::date, (s.inicio_desejado at time zone 'America/Sao_Paulo')::date,
            p_tarefa.id_tarefa, p_tarefa.id_unidade, 'automacao', now(), now());
    update public.gestao_subtarefas set id_tarefa_filha = v_filha where id = s.id;
  end if;
  -- na ordem: a 1ª primeiro (o espelho janela → linha usa a 1ª responsável)
  for i in 1 .. array_length(v_lista, 1) loop
    insert into public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
    values (v_filha, v_lista[i], 'responsavel', 'subtarefa') on conflict do nothing;
  end loop;
  perform set_config('gestao.sync_sub', '', true);
  for i in 2 .. array_length(v_lista, 1) loop
    perform public.gestao_avisar(v_lista[i], 'atribuicao',
      'Você foi atribuído à subtarefa: ' || coalesce(p_txt, s.texto) || ' (tarefa: ' || p_tarefa.titulo || ')',
      p_tarefa.id_tarefa, p_tarefa.id_quadro, 'automacao');
  end loop;
  return array_length(v_lista, 1);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_texto(p_tpl text, p_tarefa gestao_tarefas, p_ctx jsonb DEFAULT '{}'::jsonb)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r text := coalesce(p_tpl, ''); k text; v text;
begin
  r := replace(r, '{{titulo}}', coalesce(p_tarefa.titulo, ''));
  r := replace(r, '{titulo}', coalesce(p_tarefa.titulo, ''));
  r := replace(r, '{responsavel}', coalesce(p_tarefa.responsavel, ''));
  r := replace(r, '{prazo}', coalesce(public.gestao_data_br(p_tarefa.prazo), 'sem prazo'));
  r := replace(r, '{prioridade}', coalesce(p_tarefa.prioridade, ''));
  r := replace(r, '{data}', public.gestao_data_br((now() at time zone 'America/Sao_Paulo')::date));
  if position('{quadro}' in r) > 0 then
    r := replace(r, '{quadro}', coalesce((select nome from public.gestao_quadros where id_quadro = p_tarefa.id_quadro), ''));
  end if;
  if position('{status}' in r) > 0 then
    r := replace(r, '{status}', coalesce((select nome from public.gestao_status where id_quadro = p_tarefa.id_quadro and slug = p_tarefa.status), p_tarefa.status, ''));
  end if;
  for k, v in select key, value from jsonb_each_text(coalesce(p_ctx->'vars', '{}'::jsonb)) loop
    r := replace(r, '{' || k || '}', coalesce(v, ''));
  end loop;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_tick()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if exists (select 1 from public.gestao_automacao_log where gatilho = 'tick' and created_at::date = current_date) then
    return;
  end if;
  insert into public.gestao_automacao_log (gatilho, resultado, detalhe) values ('tick', 'ok', 'scan diário de prazos');
  perform public.gestao_automacao_prazos();
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k text; e text; d text; v_tipo_novo text; v_tipo_velho text;
begin
  if new.id_tarefa_pai is not null then return null; end if;
  begin
    if tg_op = 'INSERT' then
      perform public.gestao_automacao_run(new.id_tarefa, 'tarefa_criada', null, null);
    elsif tg_op = 'UPDATE' then
      if old.id_quadro is distinct from new.id_quadro then
        perform public.gestao_automacao_run(new.id_tarefa, 'tarefa_movida_quadro', old.id_quadro, new.id_quadro);
      end if;
      if old.status is distinct from new.status then
        perform public.gestao_automacao_run(new.id_tarefa, 'status_muda', old.status, new.status);
        select tipo into v_tipo_novo from public.gestao_status where id_quadro = new.id_quadro and slug = new.status;
        select tipo into v_tipo_velho from public.gestao_status where id_quadro = old.id_quadro and slug = old.status;
        if coalesce(v_tipo_novo, '') = 'concluido' and coalesce(v_tipo_velho, '') <> 'concluido' then
          for d in
            select distinct dp.id_tarefa from public.gestao_dependencias dp where dp.depende_de = new.id_tarefa
          loop
            if not exists (
              select 1 from public.gestao_dependencias x
                join public.gestao_tarefas b on b.id_tarefa = x.depende_de
                left join public.gestao_status s on s.id_quadro = b.id_quadro and s.slug = b.status
               where x.id_tarefa = d and coalesce(s.tipo, 'ativo') <> 'concluido'
            ) then
              perform public.gestao_automacao_run(d, 'dependencia_liberada', null, null,
                jsonb_build_object('vars', jsonb_build_object('bloqueadora', new.titulo)));
            end if;
          end loop;
        end if;
      end if;
      if old.prioridade is distinct from new.prioridade then
        perform public.gestao_automacao_run(new.id_tarefa, 'prioridade_muda', null, null,
          jsonb_build_object('prioridade_de', old.prioridade));
      end if;
      if old.campos is distinct from new.campos then
        for k in
          select key from jsonb_each(coalesce(new.campos, '{}'::jsonb))
           where (coalesce(old.campos, '{}'::jsonb) -> key) is distinct from value
          union
          select key from jsonb_each(coalesce(old.campos, '{}'::jsonb)) where not (coalesce(new.campos, '{}'::jsonb) ? key)
        loop
          perform public.gestao_automacao_run(new.id_tarefa, 'campo_muda', null, null, jsonb_build_object('campo_alterado', k));
        end loop;
      end if;
      if old.etiquetas is distinct from new.etiquetas then
        for e in select x from unnest(coalesce(new.etiquetas, '{}'::text[])) x where not (x = any (coalesce(old.etiquetas, '{}'::text[]))) loop
          perform public.gestao_automacao_run(new.id_tarefa, 'etiqueta_adicionada', null, null,
            jsonb_build_object('etiqueta_nova', e, 'vars', jsonb_build_object('etiqueta', e)));
        end loop;
      end if;
    end if;
  exception when others then
    perform set_config('gestao.autom_depth', '0', true);
    insert into public.gestao_automacao_log (id_tarefa, gatilho, resultado, detalhe)
    values (new.id_tarefa, tg_op, 'erro', left(SQLERRM, 300));
  end;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_vencimentos()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.gestao_automacoes; r record; v_ctx jsonb; v_n int := 0; v_dias int;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  for a in select * from public.gestao_automacoes where ativo and gatilho = 'sst_vencimento' order by ordem loop
    v_dias := coalesce(nullif(a.condicao->>'dias_antes', '')::int, 30);
    for r in
      select 'documento'::text as fonte, i.id_inspecao as id_item, i.id_inspecao, i.data_validade as validade,
             'Documento da inspeção ' || i.id_inspecao as item
        from public.inspecoes i
       where a.condicao->>'fonte' = 'documento' and i.status <> 'DELETADA' and i.data_validade is not null
         and i.data_validade between v_hoje and v_hoje + v_dias
         -- só o documento mais recente da empresa (o renovado substitui o antigo). v324: empate de
         -- validade → vale a maior revisão e, depois, a criada por último (senão saíam duas tarefas)
         and not exists (select 1 from public.inspecoes n where n.id_empresa = i.id_empresa and n.status <> 'DELETADA'
                           and n.data_validade is not null
                           and (n.data_validade > i.data_validade
                                or (n.data_validade = i.data_validade
                                    and (coalesce(n.revisao, 0), n.created_at, n.id_inspecao)
                                        > (coalesce(i.revisao, 0), i.created_at, i.id_inspecao))))
      union all
      select 'extintor', x.id_extintor, x.id_inspecao, x.data_validade,
             concat_ws(' ', 'Extintor', nullif(x.tipo_agente, ''), nullif(x.capacidade, ''),
                       case when coalesce(x.numero_identificacao, '') <> '' then 'nº ' || x.numero_identificacao end,
                       case when coalesce(x.localizacao, '') <> '' then '(' || x.localizacao || ')' end)
        from public.extintores x
       where a.condicao->>'fonte' = 'extintor' and coalesce(x.ativo, true) and x.data_validade is not null
         and x.data_validade between v_hoje and v_hoje + v_dias
      limit 500
    loop
      v_ctx := coalesce(public.gestao_sst_ctx_inspecao(r.id_inspecao), '{}'::jsonb);
      v_ctx := v_ctx || jsonb_build_object('fonte', r.fonte,
        'vars', coalesce(v_ctx->'vars', '{}'::jsonb) || jsonb_build_object(
                  'validade', public.gestao_data_br(r.validade),
                  'dias_para_vencer', (r.validade - v_hoje)::text,
                  'item', r.item),
        'origem_extra', coalesce(v_ctx->'origem_extra', '{}'::jsonb) || jsonb_build_object('fonte', r.fonte, 'id_item', r.id_item));
      v_n := v_n + public.gestao_automacao_evento_sst('sst_vencimento', v_ctx, 'venc:' || r.fonte || ':' || r.id_item || ':' || r.validade);
    end loop;
  end loop;
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacao_vinculo_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_nome text;
begin
  if new.tipo <> 'responsavel' then return null; end if;
  begin
    select nome into v_nome from public.usuarios where lower(email) = lower(new.usuario_email) limit 1;
    perform public.gestao_automacao_run(new.id_tarefa, 'responsavel_adicionado', null, null,
      jsonb_build_object('responsavel_email', lower(new.usuario_email),
                         'vars', jsonb_build_object('novo_responsavel', coalesce(v_nome, new.usuario_email))));
  exception when others then
    perform set_config('gestao.autom_depth', '0', true);
    insert into public.gestao_automacao_log (id_tarefa, gatilho, resultado, detalhe)
    values (new.id_tarefa, 'responsavel_adicionado', 'erro', left(SQLERRM, 300));
  end;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_automacoes_pausadas_avisar()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record;
  v_n int := 0;
begin
  for r in
    select a.id, a.nome, a.id_quadro, a.pausada_por, a.pausada_em, q.nome as quadro
      from public.gestao_automacoes a
      join public.gestao_quadros q on q.id_quadro = a.id_quadro
     where a.pausada_em is not null and not a.pausada_avisada and not a.ativo
       and a.pausada_em < now() - interval '15 minutes'
     order by a.pausada_em
     limit 50
     for update of a skip locked
  loop
    update public.gestao_automacoes set pausada_avisada = true where id = r.id;
    if r.pausada_por is not null then
      perform public.gestao_avisar(
        r.pausada_por, 'automacao_pausada',
        'Automação pausada em ' || r.quadro || ': "' || r.nome || '" ficou incompleta às '
          || to_char(r.pausada_em at time zone 'America/Sao_Paulo', 'HH24:MI')
          || ' e não está rodando. Complete as ações em Configurar › Automações — ela volta sozinha.',
        null, r.id_quadro, null);
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_cron_diario()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record; v_novo text; v_status text; v_base date; v_int int; v_prox date; v_guarda int; v_ultimo text;
begin
  for r in
    select * from public.gestao_tarefas
    where recorrencia is not null
      and (recorrencia->>'proxima_geracao') is not null
      and (recorrencia->>'proxima_geracao')::date <= current_date
  loop
    select slug into v_status from public.gestao_status
      where id_quadro = r.id_quadro and tipo = 'nao_iniciado' order by ordem asc limit 1;
    if v_status is null then v_status := 'A_FAZER'; end if;
    v_base := (r.recorrencia->>'proxima_geracao')::date;
    v_int  := greatest(coalesce((r.recorrencia->>'intervalo')::int, 1), 1);
    v_guarda := 0;
    v_ultimo := null;

    while v_base <= current_date and v_guarda < 400 loop
      v_guarda := v_guarda + 1;
      v_novo := 'TRF-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
      insert into public.gestao_tarefas (id_tarefa, id_quadro, titulo, descricao, status, prioridade, responsavel, prazo, ordem, etiquetas, subtarefas, campos, created_by, created_at)
      values (v_novo, r.id_quadro, r.titulo, r.descricao, v_status, r.prioridade, r.responsavel,
              v_base, 0, r.etiquetas, '[]'::jsonb, coalesce(r.campos,'{}'::jsonb), 'recorrencia', now());

      insert into public.gestao_tarefa_vinculados (id, id_tarefa, usuario_email, tipo, origem)
        select gen_random_uuid(), v_novo, v.usuario_email, v.tipo, 'recorrencia'
          from public.gestao_tarefa_vinculados v where v.id_tarefa = r.id_tarefa
        on conflict (id_tarefa, usuario_email, tipo) do nothing;

      insert into public.gestao_atividades (id, ator, acao, id_tarefa, payload)
        values (gen_random_uuid(), 'cron', 'recorrencia_gerada', v_novo, jsonb_build_object('origem', r.id_tarefa, 'data', v_base));
      v_ultimo := v_novo;

      if r.recorrencia->>'tipo' = 'semanal' then v_base := v_base + (v_int * 7);
      elsif r.recorrencia->>'tipo' = 'mensal' then v_base := (v_base + (v_int * interval '1 month'))::date;
      else v_base := v_base + v_int;
      end if;
    end loop;

    -- v362: a regra PASSA para a tarefa mais nova da série (a anterior fica sem recorrência). Assim a recorrência está
    -- sempre na última tarefa criada, e tirar a recorrência dela para a série. Antes a regra ficava na original e as
    -- cópias nasciam sem ela: desmarcar numa cópia não parava nada.
    if v_ultimo is not null then
      update public.gestao_tarefas
        set recorrencia = jsonb_set(r.recorrencia, '{proxima_geracao}', to_jsonb(v_base::text))
        where id_tarefa = v_ultimo;
      update public.gestao_tarefas set recorrencia = null where id_tarefa = r.id_tarefa;
    else
      update public.gestao_tarefas
        set recorrencia = jsonb_set(recorrencia, '{proxima_geracao}', to_jsonb(v_base::text))
        where id_tarefa = r.id_tarefa;
    end if;
  end loop;

  insert into public.gestao_notificacoes (id, destinatario, tipo, titulo, id_tarefa, id_quadro, canal, email_enviado)
  select gen_random_uuid(), lower(v.usuario_email), 'prazo',
         case when t.prazo < current_date then 'Tarefa atrasada: ' else 'Vence hoje: ' end || t.titulo,
         t.id_tarefa, t.id_quadro,
         case when t.prazo < current_date then 'in_app' else 'in_app+email' end,
         (t.prazo < current_date)
  from public.gestao_tarefas t
  join public.gestao_tarefa_vinculados v on v.id_tarefa = t.id_tarefa and v.tipo = 'responsavel'
  join public.usuarios u on lower(u.email) = lower(v.usuario_email) and coalesce(u.ativo, true)
  left join public.gestao_status s on s.id_quadro = t.id_quadro and s.slug = t.status
  where t.prazo is not null
    and t.prazo <= current_date
    and coalesce(s.tipo, 'ativo') <> 'concluido'
    and not exists (
      select 1 from public.gestao_notificacoes n
      where n.id_tarefa = t.id_tarefa and n.tipo = 'prazo' and lower(n.destinatario) = lower(v.usuario_email)
        and (n.created_at at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date
    );
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_rotina_diaria()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_agora timestamp := now() AT TIME ZONE 'America/Sao_Paulo'; v_rec int; v_av int;
BEGIN
  IF v_agora::time < time '07:00' THEN RETURN jsonb_build_object('rodou', false, 'motivo', 'antes das 7h'); END IF;
  IF NOT pg_try_advisory_xact_lock(hashtext('gestao_rotina_diaria')) THEN
    RETURN jsonb_build_object('rodou', false, 'motivo', 'em execução');
  END IF;
  IF EXISTS (SELECT 1 FROM public.gestao_automacao_log WHERE gatilho = 'rotina_diaria'
              AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date = v_agora::date) THEN
    RETURN jsonb_build_object('rodou', false, 'motivo', 'já rodou hoje');
  END IF;
  INSERT INTO public.gestao_automacao_log (gatilho, resultado, detalhe) VALUES ('rotina_diaria', 'ok', 'recorrência + avisos de prazo + prazos das automações');
  SELECT count(*) INTO v_rec FROM public.gestao_atividades WHERE acao = 'recorrencia_gerada';
  SELECT count(*) INTO v_av FROM public.gestao_notificacoes WHERE tipo = 'prazo';
  PERFORM public.gestao_cron_diario();
  PERFORM public.gestao_automacao_tick();
  RETURN jsonb_build_object('rodou', true,
    'recorrencias', (SELECT count(*) FROM public.gestao_atividades WHERE acao = 'recorrencia_gerada') - v_rec,
    'avisos_prazo', (SELECT count(*) FROM public.gestao_notificacoes WHERE tipo = 'prazo') - v_av);
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_sst_ctx_inspecao(p_id_inspecao text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'empresa', coalesce(e.nome_empresa, ''),
    'unidade', coalesce(e.id_unidade, ''),
    'tecnico', coalesce((
      select string_agg(distinct coalesce(u.nome, nullif(btrim(t->>'digitado'), '')), ', ')
        from jsonb_array_elements(coalesce(i.primeira_conclusao_tecnicos, '[]'::jsonb)) t
        left join public.usuarios u on u.id_usuario = t->>'idUsuario'),
      (select string_agg(distinct coalesce(u.nome, nullif(btrim(r.tecnico_responsavel), '')), ', ')
         from public.responsaveis r left join public.usuarios u on u.id_usuario = r.id_usuario
        where r.id_inspecao = i.id_inspecao),
      i.responsavel, ''),
    'vars', jsonb_build_object(
      'empresa', coalesce(e.nome_empresa, ''),
      'unidade', coalesce(un.nome, ''),
      'id_inspecao', i.id_inspecao,
      'data_inspecao', coalesce(public.gestao_data_br(i.data_inspecao), ''),
      'responsavel_elaboracao', coalesce(i.elaboracao_responsavel, ''),
      'tecnico', coalesce((
        select string_agg(distinct coalesce(u.nome, nullif(btrim(t->>'digitado'), '')), ', ')
          from jsonb_array_elements(coalesce(i.primeira_conclusao_tecnicos, '[]'::jsonb)) t
          left join public.usuarios u on u.id_usuario = t->>'idUsuario'),
        (select string_agg(distinct coalesce(u.nome, nullif(btrim(r.tecnico_responsavel), '')), ', ')
           from public.responsaveis r left join public.usuarios u on u.id_usuario = r.id_usuario
          where r.id_inspecao = i.id_inspecao),
        i.responsavel, '')),
    'origem_extra', jsonb_build_object('tipo', 'sst', 'id_inspecao', i.id_inspecao, 'id_empresa', i.id_empresa))
  from public.inspecoes i
  left join public.gestao_empresas_v e on e.id_empresa = i.id_empresa
  left join public.unidades un on un.id_unidade = e.id_unidade
  where i.id_inspecao = p_id_inspecao;
$function$
;

-- ----------------------------------------------------------------------------
-- AVISOS E NOTIFICAÇÕES (sino, e-mail, seguidores de coluna, preferências)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_avisar(p_dest text, p_tipo text, p_titulo text, p_id_tarefa text, p_id_quadro text, p_ator text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_dest text := lower(btrim(coalesce(p_dest, '')));
BEGIN
  IF v_dest = '' OR v_dest = lower(coalesce(p_ator, '')) THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.usuarios u WHERE lower(u.email) = v_dest AND coalesce(u.ativo, true) AND u.perfil <> 'Cliente') THEN
    RETURN;
  END IF;
  -- v340 (Painel v352): na atribuição, só junta aviso de texto IGUAL — cada subtarefa tem o seu.
  IF EXISTS (SELECT 1 FROM public.gestao_notificacoes n
              WHERE lower(n.destinatario) = v_dest AND n.tipo = p_tipo AND n.id_tarefa IS NOT DISTINCT FROM p_id_tarefa
                AND n.created_at > now() - interval '1 minute'
                AND (p_tipo <> 'atribuicao' OR n.titulo = left(p_titulo, 300))) THEN
    RETURN;
  END IF;
  INSERT INTO public.gestao_notificacoes (id, destinatario, tipo, titulo, id_tarefa, id_quadro, canal)
  VALUES (gen_random_uuid(), v_dest, p_tipo, left(p_titulo, 300), p_id_tarefa, p_id_quadro, 'in_app+email');
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_comentario_atribuido_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_t record;
begin
  if new.atribuido_a is null or (tg_op = 'UPDATE' and new.atribuido_a is not distinct from old.atribuido_a) then return null; end if;
  select titulo, id_quadro into v_t from public.gestao_tarefas where id_tarefa = new.id_tarefa;
  if not found then return null; end if;
  perform public.gestao_avisar(new.atribuido_a, 'comentario_atribuido', 'Comentário para você em "' || v_t.titulo || '"',
                               new.id_tarefa, v_t.id_quadro, public.gestao_email_ou_nulo());
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_comentario_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_t record; v_ator text := public.gestao_email(); r record;
  v_mencionados text[] := public.gestao_mencionados(new.texto);
  v_quem text;
BEGIN
  SELECT titulo, id_quadro INTO v_t FROM public.gestao_tarefas WHERE id_tarefa = new.id_tarefa;
  IF NOT FOUND THEN RETURN null; END IF;
  IF cardinality(v_mencionados) > 0 THEN
    SELECT nullif(btrim(u.nome), '') INTO v_quem FROM public.usuarios u WHERE lower(u.email) = v_ator LIMIT 1;
  END IF;
  FOR r IN SELECT unnest(v_mencionados) AS email LOOP
    PERFORM public.gestao_avisar(r.email, 'mencao',
      coalesce(v_quem, 'Alguém') || ' mencionou você em "' || v_t.titulo || '"', new.id_tarefa, v_t.id_quadro, v_ator);
  END LOOP;
  FOR r IN SELECT DISTINCT lower(usuario_email) AS email FROM public.gestao_tarefa_vinculados WHERE id_tarefa = new.id_tarefa LOOP
    IF NOT (r.email = ANY (v_mencionados)) THEN
      PERFORM public.gestao_avisar(r.email, 'comentario', 'Novo comentário em "' || v_t.titulo || '"', new.id_tarefa, v_t.id_quadro, v_ator);
    END IF;
  END LOOP;
  RETURN null;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_email_concluir(p_id uuid, p_ok boolean, p_erro text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  UPDATE public.gestao_notificacoes
     SET email_enviado = p_ok, email_reservado_em = NULL, email_erro = CASE WHEN p_ok THEN NULL ELSE left(p_erro, 300) END
   WHERE id = p_id;
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_email_reservar(p_limite integer)
 RETURNS TABLE(id uuid, destinatario text, nome text, tipo text, titulo text, id_tarefa text, id_quadro text, tarefa_titulo text, quadro_nome text, prazo date, mensagem text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  return query
  with alvo as (
    select n.id from public.gestao_notificacoes n
     where not n.email_enviado and n.email_tentativas < 5
       and (n.email_reservado_em is null or n.email_reservado_em < now() - interval '10 minutes')
     order by n.created_at
     limit greatest(1, least(coalesce(p_limite, 20), 100))
     for update skip locked
  ), res as (
    update public.gestao_notificacoes n
       set email_reservado_em = now(), email_tentativas = n.email_tentativas + 1
      from alvo where n.id = alvo.id
    returning n.id, n.destinatario, n.tipo, n.titulo, n.id_tarefa, n.id_quadro, n.mensagem
  )
  select res.id, res.destinatario, u.nome, res.tipo, res.titulo, res.id_tarefa, res.id_quadro,
         t.titulo, q.nome, t.prazo, res.mensagem
    from res
    left join public.usuarios u on lower(u.email) = lower(res.destinatario)
    left join public.gestao_tarefas t on t.id_tarefa = res.id_tarefa
    left join public.gestao_quadros q on q.id_quadro = coalesce(res.id_quadro, t.id_quadro);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_quadro_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_t record; v_q record; v_ator text := public.gestao_email(); r record; v_avisados text[] := '{}'; v_col text;
BEGIN
  SELECT id_tarefa, id_quadro, titulo, id_tarefa_pai, status INTO v_t FROM public.gestao_tarefas WHERE id_tarefa = new.id_tarefa;
  IF NOT FOUND THEN RETURN null; END IF;
  IF v_t.id_tarefa_pai IS NOT NULL THEN RETURN null; END IF;   -- v292
  SELECT id_quadro, nome, id_pasta, id_espaco, dono_email INTO v_q FROM public.gestao_quadros WHERE id_quadro = v_t.id_quadro;
  IF NOT FOUND OR v_q.dono_email IS NOT NULL THEN RETURN null; END IF;

  FOR r IN
    WITH g AS (
      SELECT a.usuario_email, a.id_equipe FROM public.gestao_acessos a
       WHERE (a.recurso_tipo = 'list'   AND a.recurso_id = v_q.id_quadro)
          OR (a.recurso_tipo = 'folder' AND a.recurso_id = v_q.id_pasta::text)
          OR (a.recurso_tipo = 'space'  AND a.recurso_id = v_q.id_espaco::text)
    )
    SELECT DISTINCT lower(e) AS email FROM (
      SELECT g.usuario_email AS e FROM g WHERE g.usuario_email IS NOT NULL
      UNION ALL
      SELECT m.usuario_email FROM g JOIN public.gestao_equipe_membros m ON m.id_equipe = g.id_equipe
        JOIN public.gestao_equipes eq ON eq.id = m.id_equipe AND eq.ativo
    ) x
  LOOP
    -- Só quem vê TODAS as tarefas do quadro (v304: full, view_all, comment_all); vinculado já é avisado.
    IF public.gestao_nivel_ve_todas(public.gestao_resolver_nivel(r.email, 'task', v_t.id_tarefa))
       AND public.gestao_unidade_ok(r.email, v_t.id_tarefa)
       AND NOT EXISTS (SELECT 1 FROM public.gestao_tarefa_vinculados v WHERE v.id_tarefa = v_t.id_tarefa AND lower(v.usuario_email) = r.email) THEN
      PERFORM public.gestao_avisar(r.email, 'quadro', 'Nova tarefa em ' || v_q.nome || ': ' || v_t.titulo, v_t.id_tarefa, v_q.id_quadro, v_ator);
      v_avisados := v_avisados || r.email;
    END IF;
  END LOOP;

  -- v335: quem segue a coluna em que a tarefa nasceu (e não foi avisado acima nem é vinculado).
  SELECT s.nome INTO v_col FROM public.gestao_status s WHERE s.id_quadro = v_t.id_quadro AND s.slug = v_t.status;
  FOR r IN SELECT a.usuario_email AS email FROM public.gestao_etapa_avisos a
            WHERE a.id_quadro = v_t.id_quadro AND a.status_slug = v_t.status
              AND NOT (a.usuario_email = ANY (v_avisados))
              AND NOT EXISTS (SELECT 1 FROM public.gestao_tarefa_vinculados v
                               WHERE v.id_tarefa = v_t.id_tarefa AND lower(v.usuario_email) = a.usuario_email) LOOP
    IF public.gestao_nivel_ve_todas(public.gestao_resolver_nivel(r.email, 'task', v_t.id_tarefa))
       AND public.gestao_unidade_ok(r.email, v_t.id_tarefa) THEN
      PERFORM public.gestao_avisar(r.email, 'etapa',
        'Nova tarefa em ' || coalesce(v_col, v_t.status) || ' (' || v_q.nome || '): ' || v_t.titulo, v_t.id_tarefa, v_q.id_quadro, v_ator);
    END IF;
  END LOOP;
  RETURN null;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_status_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_nome text; v_ator text := public.gestao_email(); r record;
BEGIN
  SELECT s.nome INTO v_nome FROM public.gestao_status s WHERE s.id_quadro = new.id_quadro AND s.slug = new.status;
  FOR r IN SELECT DISTINCT usuario_email FROM public.gestao_tarefa_vinculados WHERE id_tarefa = new.id_tarefa LOOP
    PERFORM public.gestao_avisar(r.usuario_email, 'status',
      '"' || new.titulo || '" mudou para ' || coalesce(v_nome, new.status), new.id_tarefa, new.id_quadro, v_ator);
  END LOOP;
  -- v335: quem segue a coluna (menu "…" › Habilitar notificações); vinculado já foi avisado acima.
  IF new.id_tarefa_pai IS NULL THEN
    FOR r IN SELECT a.usuario_email AS email FROM public.gestao_etapa_avisos a
              WHERE a.id_quadro = new.id_quadro AND a.status_slug = new.status
                AND NOT EXISTS (SELECT 1 FROM public.gestao_tarefa_vinculados v
                                 WHERE v.id_tarefa = new.id_tarefa AND lower(v.usuario_email) = a.usuario_email) LOOP
      IF public.gestao_nivel_ve_todas(public.gestao_resolver_nivel(r.email, 'task', new.id_tarefa))
         AND public.gestao_unidade_ok(r.email, new.id_tarefa) THEN
        PERFORM public.gestao_avisar(r.email, 'etapa',
          '"' || new.titulo || '" entrou em ' || coalesce(v_nome, new.status), new.id_tarefa, new.id_quadro, v_ator);
      END IF;
    END LOOP;
  END IF;
  RETURN null;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_subtarefa_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_t record; v_ator text;
BEGIN
  IF coalesce(current_setting('gestao.sync_sub', true), '') = 'on' THEN RETURN null; END IF;
  -- auth.jwt() quebra com request.jwt.claims vazio (conexão que já teve claims locais): sem ator, sem aviso,
  -- e nunca impede gravar a subtarefa.
  BEGIN v_ator := public.gestao_email(); EXCEPTION WHEN others THEN v_ator := null; END;
  IF v_ator IS NULL THEN RETURN null; END IF;
  IF new.responsavel_email IS NULL OR new.feito THEN RETURN null; END IF;
  IF tg_op = 'UPDATE' AND lower(old.responsavel_email) IS NOT DISTINCT FROM lower(new.responsavel_email) THEN RETURN null; END IF;
  SELECT titulo, id_quadro INTO v_t FROM public.gestao_tarefas WHERE id_tarefa = new.id_tarefa;
  IF NOT FOUND THEN RETURN null; END IF;
  PERFORM public.gestao_avisar(
    new.responsavel_email, 'atribuicao',
    'Você foi atribuído à subtarefa: ' || new.texto || ' (tarefa: ' || v_t.titulo || ')',
    new.id_tarefa, v_t.id_quadro, v_ator);
  RETURN null;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_aviso_vinculo_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_t record;
BEGIN
  -- v300: vínculo espelhado da subtarefa (abrir / trocar responsável na lista) não gera aviso.
  IF coalesce(current_setting('gestao.sync_sub', true), '') = 'on' THEN RETURN null; END IF;
  SELECT titulo, id_quadro INTO v_t FROM public.gestao_tarefas WHERE id_tarefa = new.id_tarefa;
  IF NOT FOUND THEN RETURN null; END IF;
  PERFORM public.gestao_avisar(
    new.usuario_email,
    CASE WHEN new.tipo = 'responsavel' THEN 'atribuicao' ELSE 'seguidor' END,
    CASE WHEN new.tipo = 'responsavel' THEN 'Você foi atribuído à tarefa: ' ELSE 'Você agora segue a tarefa: ' END || v_t.titulo,
    new.id_tarefa, v_t.id_quadro, public.gestao_email());
  RETURN null;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_etapa_aviso_alternar(p_id_quadro text, p_slug text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_email text := lower(coalesce(public.gestao_email(), ''));
begin
  if v_email = '' then raise exception 'Entre no painel.' using errcode = '42501'; end if;
  if not public.gestao_pode_ver(p_id_quadro) then raise exception 'Sem acesso a este quadro.' using errcode = '42501'; end if;
  if not exists (select 1 from public.gestao_status where id_quadro = p_id_quadro and slug = p_slug) then
    raise exception 'Coluna não encontrada.' using errcode = 'P0002';
  end if;
  delete from public.gestao_etapa_avisos where id_quadro = p_id_quadro and status_slug = p_slug and usuario_email = v_email;
  if found then return false; end if;
  insert into public.gestao_etapa_avisos (id_quadro, status_slug, usuario_email) values (p_id_quadro, p_slug, v_email);
  return true;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_etapas_avisadas(p_id_quadro text)
 RETURNS SETOF text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select status_slug from public.gestao_etapa_avisos
   where id_quadro = p_id_quadro and usuario_email = lower(coalesce(public.gestao_email(), ''))
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_minhas_preferencias_aviso()
 RETURNS TABLE(painel boolean, email boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(p.painel, true), coalesce(p.email, true)
    from (select lower(coalesce(public.gestao_email(), '')) e) eu
    left join public.gestao_aviso_preferencias p on p.usuario_email = eu.e
   where eu.e <> ''
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_notificacao_preferencia_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v record;
begin
  select painel, email into v from public.gestao_aviso_preferencias where usuario_email = lower(coalesce(new.destinatario, ''));
  if not found then return new; end if;                -- sem escolha: como sempre foi
  if not v.painel and not v.email then return null; end if;
  if not v.email then
    new.canal := 'in_app';
    new.email_enviado := true;                         -- a rotina de e-mail só pega email_enviado = false
  elsif not v.painel then
    new.canal := 'email';                              -- o sino não mostra canal 'email'
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_salvar_preferencias_aviso(p_painel boolean, p_email boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_email text := lower(coalesce(public.gestao_email(), ''));
begin
  if v_email = '' then raise exception 'Entre no painel.' using errcode = '42501'; end if;
  insert into public.gestao_aviso_preferencias (usuario_email, painel, email, updated_at)
  values (v_email, coalesce(p_painel, true), coalesce(p_email, true), now())
  on conflict (usuario_email) do update set painel = excluded.painel, email = excluded.email, updated_at = now();
end $function$
;

-- ----------------------------------------------------------------------------
-- SLA (prazo de atendimento)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_sla_avisar()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; v_dest text[]; v_tipo text; v_titulo text; n int := 0; e text;
begin
  if not pg_try_advisory_xact_lock(hashtext('gestao_sla_avisar')) then return 0; end if;
  for r in
    select t.id_tarefa, t.id_quadro, t.titulo, s.*
      from public.gestao_tarefas t
      join public.gestao_sla_quadros c on c.id_quadro = t.id_quadro and c.ativo and t.created_at >= c.vigente_desde
      join public.gestao_status st on st.id_quadro = t.id_quadro and st.slug = t.status and st.tipo <> 'concluido'
      cross join lateral public.gestao_sla_calcular(t.id_tarefa) s
     where t.id_tarefa_pai is null
  loop
    v_tipo := null;
    if r.respondido_em is null and r.prazo_resposta is not null and now() >= r.prazo_resposta
       and not exists (select 1 from public.gestao_sla_avisos a where a.id_tarefa = r.id_tarefa and a.tipo = 'resposta_estourou') then
      v_tipo := 'resposta_estourou'; v_titulo := 'Passou do prazo da 1ª resposta: "' || r.titulo || '"';
    elsif r.prazo_resolucao is not null and now() >= r.prazo_resolucao
       and not exists (select 1 from public.gestao_sla_avisos a where a.id_tarefa = r.id_tarefa and a.tipo = 'resolucao_estourou') then
      v_tipo := 'resolucao_estourou'; v_titulo := 'Passou do prazo de resolução: "' || r.titulo || '"';
    elsif r.alerta_resolucao is not null and now() >= r.alerta_resolucao and now() < r.prazo_resolucao
       and not exists (select 1 from public.gestao_sla_avisos a where a.id_tarefa = r.id_tarefa and a.tipo = 'resolucao_75') then
      v_tipo := 'resolucao_75'; v_titulo := 'Prazo de resolução perto de vencer: "' || r.titulo || '"';
    end if;
    continue when v_tipo is null;
    insert into public.gestao_sla_avisos (id_tarefa, tipo) values (r.id_tarefa, v_tipo) on conflict do nothing;
    select coalesce(array_agg(distinct lower(v.usuario_email)), '{}') into v_dest
      from public.gestao_tarefa_vinculados v where v.id_tarefa = r.id_tarefa and v.tipo = 'responsavel';
    -- JCN: sem responsável, não avisa ninguém (no Painel ia à equipe T.I da Chabra).
    foreach e in array v_dest loop
      perform public.gestao_avisar(e, 'prazo_atendimento', v_titulo, r.id_tarefa, r.id_quadro, null);
    end loop;
    n := n + 1;
  end loop;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_sla_calcular(p_id_tarefa text)
 RETURNS TABLE(id_tarefa text, meta_resposta integer, meta_resolucao integer, prazo_resposta timestamp with time zone, respondido_em timestamp with time zone, prazo_resolucao timestamp with time zone, resolvido_em timestamp with time zone, alerta_resolucao timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with t as (
    select t.id_tarefa, t.id_quadro, t.created_at, t.created_by, t.status, t.prioridade,
           c.metas, c.hora_inicio, c.hora_fim, c.dias
      from public.gestao_tarefas t
      join public.gestao_sla_quadros c on c.id_quadro = t.id_quadro and c.ativo and t.created_at >= c.vigente_desde
     where t.id_tarefa = p_id_tarefa and t.id_tarefa_pai is null
  ), m as (
    select t.*, (t.metas -> t.prioridade ->> 'resposta')::int as mr, (t.metas -> t.prioridade ->> 'resolucao')::int as ms,
           (select u.nome from public.usuarios u where lower(u.email) = lower(t.created_by)) as nome_criador
      from t
  )
  select m.id_tarefa, m.mr, m.ms,
         public.gestao_sla_somar(m.created_at, m.mr, m.hora_inicio, m.hora_fim, m.dias),
         least(
           (select min(h.created_at) from public.gestao_tarefa_historico h
             where h.id_tarefa = m.id_tarefa and h.tipo = 'status' and h.ator is not null
               and lower(h.ator) is distinct from lower(m.created_by)),
           (select min(cm.created_at) from public.gestao_comentarios cm
             where cm.id_tarefa = m.id_tarefa and cm.autor is not null
               and lower(cm.autor) is distinct from lower(coalesce(m.nome_criador, m.created_by)))
         ),
         public.gestao_sla_somar(m.created_at, m.ms, m.hora_inicio, m.hora_fim, m.dias),
         case when exists (select 1 from public.gestao_status s where s.id_quadro = m.id_quadro and s.slug = m.status and s.tipo = 'concluido')
              then (select max(h.created_at) from public.gestao_tarefa_historico h where h.id_tarefa = m.id_tarefa and h.tipo = 'status')
         end,
         public.gestao_sla_somar(m.created_at, (m.ms * 3) / 4, m.hora_inicio, m.hora_fim, m.dias)
    from m;
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_sla_quadro_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  new.updated_by := coalesce(public.gestao_email_ou_nulo(), new.updated_by);
  new.updated_at := now();
  if tg_op = 'UPDATE' then new.vigente_desde := old.vigente_desde; end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_sla_somar(p_inicio timestamp with time zone, p_minutos integer, p_hi time without time zone, p_hf time without time zone, p_dias integer[])
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  t timestamp := p_inicio at time zone 'America/Sao_Paulo';
  resto int := p_minutos;
  disp int;
  voltas int := 0;
begin
  if p_inicio is null or p_minutos is null then return null; end if;
  if p_minutos <= 0 then return p_inicio; end if;
  loop
    voltas := voltas + 1;
    exit when voltas > 800;
    if not (extract(isodow from t)::int = any(p_dias)) or t::time >= p_hf then
      t := (t::date + 1) + p_hi;
      continue;
    end if;
    if t::time < p_hi then t := t::date + p_hi; end if;
    disp := floor(extract(epoch from ((t::date + p_hf) - t)) / 60)::int;
    if resto <= disp then
      return (t + make_interval(mins => resto)) at time zone 'America/Sao_Paulo';
    end if;
    resto := resto - disp;
    t := (t::date + 1) + p_hi;
  end loop;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_sla_tarefas(p_id_quadro text, p_ids text[] DEFAULT NULL::text[])
 RETURNS TABLE(id_tarefa text, meta_resposta integer, meta_resolucao integer, prazo_resposta timestamp with time zone, respondido_em timestamp with time zone, prazo_resolucao timestamp with time zone, resolvido_em timestamp with time zone, alerta_resolucao timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ve boolean := public.gestao_pode_ver(p_id_quadro);
begin
  if not exists (select 1 from public.gestao_sla_quadros c where c.id_quadro = p_id_quadro and c.ativo) then return; end if;
  return query
    select s.*
      from public.gestao_tarefas t
      cross join lateral public.gestao_sla_calcular(t.id_tarefa) s
     where t.id_quadro = p_id_quadro
       and (p_ids is null or t.id_tarefa = any(p_ids))
       and v_ve
       and public.gestao_ve_tarefa(t.id_tarefa)
       and t.created_at >= (select c.vigente_desde from public.gestao_sla_quadros c where c.id_quadro = p_id_quadro);
end $function$
;

-- ----------------------------------------------------------------------------
-- GOOGLE AGENDA E FOTOS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_google_aplicar_inbound(p_id_tarefa text, p_prazo date, p_data_inicio date, p_etag text, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not exists (select 1 from public.gestao_google_eventos
                  where id_tarefa = p_id_tarefa and usuario_email = p_email) then
    return;
  end if;
  set local gestao.in_google_sync = 'on';
  update public.gestao_tarefas
     set prazo = p_prazo, data_inicio = p_data_inicio
   where id_tarefa = p_id_tarefa;
  update public.gestao_google_eventos
     set etag = p_etag, updated_at = now()
   where id_tarefa = p_id_tarefa and usuario_email = p_email;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_aplicar_inbound(p_id_tarefa text, p_prazo date, p_data_inicio date, p_hora_inicio time without time zone, p_hora_fim time without time zone, p_etag text, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- Authz de negocio (SEC-F3B-01): so reflete se EXISTE o nosso mapa (id_tarefa, email).
  if not exists (select 1 from public.gestao_google_eventos
                  where id_tarefa = p_id_tarefa and usuario_email = p_email) then
    return;
  end if;

  set local gestao.in_google_sync = 'on';

  update public.gestao_tarefas
     set prazo = p_prazo, data_inicio = p_data_inicio,
         hora_inicio = p_hora_inicio, hora_fim = p_hora_fim
   where id_tarefa = p_id_tarefa;

  update public.gestao_google_eventos
     set etag = p_etag, updated_at = now()
   where id_tarefa = p_id_tarefa and usuario_email = p_email;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_enfileirar_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_id text; v_op text;
begin
  -- Guarda anti-loop (forward-compat F3.B): escrita de reflexo do próprio sync não re-enfileira.
  if coalesce(current_setting('gestao.in_google_sync', true), '') = 'on' then
    return null;
  end if;

  if tg_table_name = 'gestao_tarefas' then
    if tg_op = 'DELETE' then
      v_id := old.id_tarefa; v_op := 'delete';
    elsif tg_op = 'INSERT' then
      if new.prazo is null then return null; end if;      -- sem prazo → nada a agendar
      v_id := new.id_tarefa; v_op := 'upsert';
    else -- UPDATE
      if new.prazo is not distinct from old.prazo
         and new.data_inicio is not distinct from old.data_inicio
         and new.hora_inicio is not distinct from old.hora_inicio
         and new.hora_fim is not distinct from old.hora_fim
         and new.titulo is not distinct from old.titulo
         and new.status is not distinct from old.status
         and new.descricao is not distinct from old.descricao then
        return null;                                       -- nada relevante mudou
      end if;
      v_id := new.id_tarefa; v_op := 'upsert';
      -- v365: a descrição desta tarefa aparece no evento das subtarefas dela que têm data.
      if new.descricao is distinct from old.descricao then
        insert into public.gestao_google_fila (id_tarefa, operacao)
        select f.id_tarefa, 'upsert' from public.gestao_tarefas f
         where f.id_tarefa_pai = new.id_tarefa and f.prazo is not null;
      end if;
    end if;
  else -- gestao_tarefa_vinculados: enfileira a tarefa-mãe (reconcilia a lista de convidados)
    v_id := coalesce(new.id_tarefa, old.id_tarefa); v_op := 'upsert';
  end if;

  insert into public.gestao_google_fila (id_tarefa, operacao) values (v_id, v_op);
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_enfileirar_usuario(p_email text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_qtd integer;
begin
  insert into public.gestao_google_fila (id_tarefa, operacao)
  select t.id_tarefa, 'upsert'
    from public.gestao_tarefas t
   where t.prazo is not null
     and exists (select 1 from public.gestao_tarefa_vinculados v
                  where v.id_tarefa = t.id_tarefa and lower(v.usuario_email) = lower(p_email))
     and not exists (select 1 from public.gestao_status s
                      where s.id_quadro = t.id_quadro and s.slug = t.status and s.tipo = 'concluido')
     and not exists (select 1 from public.gestao_google_fila f
                      where f.id_tarefa = t.id_tarefa and f.processado_em is null and f.tentativas < 5)
   order by t.prazo;
  get diagnostics v_qtd = row_count;
  return v_qtd;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_excluir_inbound(p_id_tarefa text, p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_origem text;
BEGIN
  -- Authz de negocio (SEC-F3B-01): so desagenda se EXISTE o nosso mapa (id_tarefa, email).
  SELECT origem INTO v_origem FROM public.gestao_google_eventos
   WHERE id_tarefa = p_id_tarefa AND usuario_email = p_email;
  IF NOT FOUND THEN RETURN; END IF;

  SET LOCAL gestao.in_google_sync = 'on';

  UPDATE public.gestao_tarefas
     SET prazo = null, data_inicio = null, hora_inicio = null, hora_fim = null
   WHERE id_tarefa = p_id_tarefa;

  DELETE FROM public.gestao_google_eventos
   WHERE id_tarefa = p_id_tarefa AND usuario_email = p_email;

  IF v_origem = 'google' THEN
    UPDATE public.gestao_tarefa_vinculados SET origem = 'app'
     WHERE id_tarefa = p_id_tarefa AND origem = 'google-convidado';
  END IF;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_ler_token(p_email text, p_enc_key text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_tok text;
begin
  select extensions.pgp_sym_decrypt(refresh_token, p_enc_key) into v_tok
    from public.gestao_google_contas
   where usuario_email = p_email and ativo;
  return v_tok;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_registrar_watch(p_email text, p_channel_id text, p_channel_token text, p_expira timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.gestao_google_contas
     set channel_id = p_channel_id,
         channel_token = p_channel_token,
         channel_expira = p_expira
   where usuario_email = p_email;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_remover_conta(p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  delete from public.gestao_google_contas where lower(usuario_email) = lower(p_email);
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_salvar_conta(p_email text, p_refresh_token text, p_enc_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  insert into public.gestao_google_contas (usuario_email, refresh_token, ativo)
  values (p_email, extensions.pgp_sym_encrypt(p_refresh_token, p_enc_key), true)
  on conflict (usuario_email) do update
    set refresh_token = extensions.pgp_sym_encrypt(p_refresh_token, p_enc_key),
        ativo = true;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_salvar_sync_token(p_email text, p_token text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  update public.gestao_google_contas
     set sync_token = p_token
   where usuario_email = p_email;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_sincronizar_convidados(p_id_tarefa text, p_email text, p_convidados text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_dono text := lower(btrim(coalesce(p_email, ''))); v_lista text[];
BEGIN
  -- Mesma prova de vínculo da v214: só mexe se o evento desta pessoa É a origem da tarefa.
  IF NOT EXISTS (SELECT 1 FROM public.gestao_google_eventos
                  WHERE id_tarefa = p_id_tarefa AND usuario_email = v_dono AND origem = 'google') THEN
    RETURN;
  END IF;

  SELECT coalesce(array_agg(DISTINCT lower(u.email)), '{}') INTO v_lista
    FROM unnest(coalesce(p_convidados, '{}')) AS c(email)
    JOIN public.usuarios u ON lower(u.email) = lower(btrim(c.email))
   WHERE lower(u.email) <> v_dono
     AND coalesce(u.ativo, true) AND u.perfil <> 'Cliente'
     AND public.gestao_papel_de(lower(u.email)) IS NOT NULL;

  SET LOCAL gestao.in_google_sync = 'on';

  -- Já vinculado (responsável incluído no painel) fica como está.
  INSERT INTO public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
  SELECT p_id_tarefa, e, 'responsavel', 'google-convidado' FROM unnest(v_lista) AS e
  ON CONFLICT (id_tarefa, usuario_email, tipo) DO NOTHING;

  -- Saiu da lista de convidados → sai da tarefa (só quem entrou pelo convite).
  DELETE FROM public.gestao_tarefa_vinculados
   WHERE id_tarefa = p_id_tarefa AND tipo = 'responsavel' AND origem = 'google-convidado'
     AND NOT (usuario_email = ANY (v_lista));
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_soltar_eventos(p_email text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  SET LOCAL gestao.in_google_sync = 'on';
  UPDATE public.gestao_tarefa_vinculados v SET origem = 'app'
   WHERE v.origem = 'google-convidado'
     AND v.id_tarefa IN (SELECT e.id_tarefa FROM public.gestao_google_eventos e
                          WHERE e.usuario_email = p_email AND e.origem = 'google');
  DELETE FROM public.gestao_google_eventos WHERE usuario_email = p_email;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_status(p_email text)
 RETURNS boolean
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select ativo from public.gestao_google_contas where usuario_email = p_email), false);
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_tarefa_do_evento(p_email text, p_event_id text, p_etag text, p_titulo text, p_descricao text, p_prazo date, p_data_inicio date, p_hora_inicio time without time zone, p_hora_fim time without time zone)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_email text := lower(btrim(coalesce(p_email, ''))); v_id text; v_quadro text; v_nome text; v_status text;
BEGIN
  IF v_email = '' OR coalesce(p_event_id, '') = '' THEN RETURN null; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.gestao_google_contas WHERE usuario_email = v_email AND ativo) THEN RETURN null; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('gestao_google_evento:' || v_email || ':' || p_event_id));
  SELECT id_tarefa INTO v_id FROM public.gestao_google_eventos
   WHERE usuario_email = v_email AND event_id = p_event_id LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  IF public.gestao_papel_de(v_email) IS NULL THEN RETURN null; END IF;

  -- Meu Quadro (mesma regra da gestao_quadro_pessoal_de da v235, que exige sessão — aqui não há).
  SELECT id_quadro INTO v_quadro FROM public.gestao_quadros WHERE lower(dono_email) = v_email;
  IF v_quadro IS NULL THEN
    SELECT nome INTO v_nome FROM public.usuarios WHERE lower(email) = v_email;
    INSERT INTO public.gestao_quadros (id_quadro, nome, descricao, created_by, dono_email, ordem, restrito)
    VALUES ('QDR-ME' || upper(substr(md5(v_email), 1, 6)), 'Meu Quadro — ' || coalesce(v_nome, v_email),
            'Quadro pessoal (criado automaticamente)', v_email, v_email, 999, false)
    ON CONFLICT (id_quadro) DO NOTHING;
    SELECT id_quadro INTO v_quadro FROM public.gestao_quadros WHERE lower(dono_email) = v_email;
    IF v_quadro IS NULL THEN RETURN null; END IF;  -- id ocupado por outro quadro (ver N1 da v235)
  END IF;

  SELECT slug INTO v_status FROM public.gestao_status
   WHERE id_quadro = v_quadro ORDER BY (tipo = 'nao_iniciado') DESC, ordem LIMIT 1;

  SET LOCAL gestao.in_google_sync = 'on';

  v_id := 'TRF-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 8));
  INSERT INTO public.gestao_tarefas (id_tarefa, id_quadro, titulo, descricao, status, prazo, data_inicio,
                                     hora_inicio, hora_fim, created_by, created_at, updated_at)
  VALUES (v_id, v_quadro, left(coalesce(nullif(btrim(p_titulo), ''), '(Sem título)'), 300), nullif(btrim(p_descricao), ''),
          coalesce(v_status, 'A_FAZER'), p_prazo, p_data_inicio, p_hora_inicio, p_hora_fim, v_email, now(), now());

  INSERT INTO public.gestao_tarefa_vinculados (id_tarefa, usuario_email, tipo, origem)
  VALUES (v_id, v_email, 'responsavel', 'google-agenda');

  INSERT INTO public.gestao_google_eventos (id_tarefa, usuario_email, event_id, etag, origem, updated_at)
  VALUES (v_id, v_email, p_event_id, p_etag, 'google', now());

  -- Sem sessão não há "ator": o gatilho da v296 avisaria a própria pessoa de que ela foi atribuída à
  -- tarefa que ela mesma criou. Tira só esse aviso (os convidados entram depois e são avisados).
  DELETE FROM public.gestao_notificacoes WHERE id_tarefa = v_id AND lower(destinatario) = v_email;

  RETURN v_id;
END $function$
;

CREATE OR REPLACE FUNCTION public.gestao_google_ve_tarefa(p_email text, p_id_tarefa text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_antes text; v_ok boolean;
begin
  if p_email is null or p_id_tarefa is null then return false; end if;
  v_antes := current_setting('request.jwt.claims', true);
  perform set_config('request.jwt.claims', json_build_object('email', lower(p_email), 'role', 'authenticated')::text, true);
  v_ok := coalesce(public.gestao_ve_tarefa(p_id_tarefa), false);
  -- auth.jwt() faz ::jsonb do valor: vazio quebraria a consulta seguinte, então volta '{}' se não havia nada.
  perform set_config('request.jwt.claims', coalesce(nullif(v_antes, ''), '{}'), true);
  return v_ok;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_salvar_foto(p_email text, p_foto_url text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_email is null or p_foto_url is null or p_foto_url !~ '^https://' then
    return;
  end if;
  insert into public.gestao_usuario_fotos (usuario_email, foto_url, origem, atualizado_em)
  values (lower(p_email), p_foto_url, 'google', now())
  on conflict (usuario_email) do update
    set foto_url = excluded.foto_url, origem = excluded.origem, atualizado_em = now();
end $function$
;

-- ----------------------------------------------------------------------------
-- LIXEIRA
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gestao_lixeira_com_ref(p_linhas jsonb, p_col text, p_tabela text, p_pk text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; v jsonb := '[]'::jsonb; ok boolean;
begin
  for r in select x from jsonb_array_elements(coalesce(p_linhas, '[]'::jsonb)) x loop
    ok := true;
    if r ->> p_col is not null then
      execute format('select exists (select 1 from public.%I where %I::text = $1)', p_tabela, p_pk) into ok using r ->> p_col;
    end if;
    if ok then v := v || jsonb_build_array(r); end if;
  end loop;
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_devolver_tarefas(p jsonb)
 RETURNS text[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_ids text[];
  v_tab text;
begin
  if p is null or not (p ? 'gestao_tarefas') or jsonb_array_length(p -> 'gestao_tarefas') = 0 then return '{}'::text[]; end if;
  select array_agg(r ->> 'id_tarefa') into v_ids from jsonb_array_elements(p -> 'gestao_tarefas') r;
  if exists (select 1 from public.gestao_tarefas t where t.id_tarefa = any(v_ids)) then
    raise exception 'Uma tarefa com o mesmo código já existe de novo; nada foi restaurado.';
  end if;
  perform public.gestao_lixeira_inserir('gestao_tarefas',
    public.gestao_lixeira_sem_ref(public.gestao_lixeira_sem_ref(p -> 'gestao_tarefas', 'id_empresa', 'clientes', 'id_cliente'),
                                  'id_unidade', 'gestao_unidades', 'id_unidade'));
  update public.gestao_tarefas t set id_empresa = null
   where t.id_tarefa = any(v_ids) and t.id_empresa is not null and not exists (select 1 from public.gestao_empresas_v e where e.id_empresa = t.id_empresa);
  update public.gestao_tarefas t set id_unidade = null
   where t.id_tarefa = any(v_ids) and t.id_unidade is not null and not exists (select 1 from public.gestao_unidades u where u.id_unidade = t.id_unidade);
  foreach v_tab in array array['gestao_tarefa_vinculados', 'gestao_checklist_itens',
                               'gestao_comentarios', 'gestao_anexos', 'gestao_aprovacoes', 'gestao_tempo', 'gestao_tarefa_historico',
                               'gestao_sla_avisos'] loop
    perform public.gestao_lixeira_inserir(v_tab, p -> v_tab);
  end loop;
  -- JCN: subtarefa e dependência só se as tarefas das duas pontas existem (as chaves estrangeiras valem aqui).
  perform public.gestao_lixeira_inserir('gestao_subtarefas',
    public.gestao_lixeira_com_ref(public.gestao_lixeira_com_ref(p -> 'gestao_subtarefas', 'id_tarefa', 'gestao_tarefas', 'id_tarefa'),
                                  'id_tarefa_filha', 'gestao_tarefas', 'id_tarefa'));
  perform public.gestao_lixeira_inserir('gestao_dependencias',
    public.gestao_lixeira_com_ref(public.gestao_lixeira_com_ref(p -> 'gestao_dependencias', 'id_tarefa', 'gestao_tarefas', 'id_tarefa'),
                                  'depende_de', 'gestao_tarefas', 'id_tarefa'));
  -- linha de subtarefa (na mãe) ou dependência que aponta para tarefa que não existe mais
  delete from public.gestao_subtarefas s
   where (s.id_tarefa = any(v_ids) or s.id_tarefa_filha = any(v_ids))
     and (not exists (select 1 from public.gestao_tarefas t where t.id_tarefa = s.id_tarefa)
          or (s.id_tarefa_filha is not null and not exists (select 1 from public.gestao_tarefas t where t.id_tarefa = s.id_tarefa_filha)));
  delete from public.gestao_dependencias d
   where (d.id_tarefa = any(v_ids) or d.depende_de = any(v_ids))
     and (not exists (select 1 from public.gestao_tarefas t where t.id_tarefa = d.id_tarefa)
          or not exists (select 1 from public.gestao_tarefas t where t.id_tarefa = d.depende_de));
  -- Espelho gestao_tarefas.subtarefas (o mesmo cálculo do gatilho gestao_subtarefa_espelho_trg, que está desligado
  -- aqui): a mãe de uma subtarefa restaurada sozinha ganha a linha de volta na barrinha do cartão.
  update public.gestao_tarefas t
     set subtarefas = coalesce((select jsonb_agg(jsonb_build_object('texto', s.texto, 'feito', s.feito) order by s.ordem, s.created_at)
                                  from public.gestao_subtarefas s where s.id_tarefa = t.id_tarefa), '[]'::jsonb)
   where t.id_tarefa = any(v_ids)
      or t.id_tarefa in (select r ->> 'id_tarefa' from jsonb_array_elements(coalesce(p -> 'gestao_subtarefas', '[]'::jsonb)) r);
  return v_ids;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_email()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select nullif(lower(coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'email'), '')
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_gatilhos(p_ligar boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t text;
begin
  foreach t in array array['gestao_tarefas', 'gestao_tarefa_vinculados', 'gestao_subtarefas', 'gestao_checklist_itens',
                           'gestao_comentarios', 'gestao_anexos', 'gestao_aprovacoes', 'gestao_tempo', 'gestao_tarefa_historico',
                           'gestao_sla_avisos', 'gestao_dependencias', 'gestao_quadros', 'gestao_status', 'gestao_campos',
                           'gestao_etiquetas', 'gestao_automacoes', 'gestao_formularios', 'gestao_acessos', 'gestao_sla_quadros',
                           'gestao_subtarefa_modelos', 'gestao_produto_responsaveis', 'gestao_etapa_avisos',
                           'gestao_filtros_salvos', 'gestao_preferencias_visao'] loop
    execute format('alter table public.%I %s trigger user', t, case when p_ligar then 'enable' else 'disable' end);
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_inserir(p_tabela text, p_linhas jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_cols text;
  n integer;
begin
  if p_linhas is null or jsonb_typeof(p_linhas) <> 'array' or jsonb_array_length(p_linhas) = 0 then return 0; end if;
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_attribute a
   where a.attrelid = ('public.' || quote_ident(p_tabela))::regclass and a.attnum > 0 and not a.attisdropped
     and a.attgenerated = '' and p_linhas -> 0 ? a.attname;
  if v_cols is null then return 0; end if;
  execute format('insert into public.%I (%s) overriding system value select %s from jsonb_populate_recordset(null::public.%I, $1)',
                 p_tabela, v_cols, v_cols, p_tabela) using p_linhas;
  get diagnostics n = row_count;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_limpar()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (delete from public.gestao_lixeira where excluida_em < now() - interval '180 days' returning 1)
  select count(*)::int from d
$function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_linhas(p_tabela text, p_coluna text, p_ids text[], p_coluna2 text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb;
begin
  if p_ids is null or cardinality(p_ids) = 0 then return '[]'::jsonb; end if;
  if p_coluna2 is null then
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.%I = any($1)', p_tabela, p_coluna)
      into r using p_ids;
  else
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where x.%I = any($1) or x.%I = any($1)',
                   p_tabela, p_coluna, p_coluna2)
      into r using p_ids;
  end if;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_listar()
 RETURNS TABLE(id uuid, tipo text, id_item text, id_quadro text, titulo text, nome_quadro text, quadro_existe boolean, mae_existe boolean, excluida_por_nome text, minha boolean, excluida_em timestamp with time zone, expira_em timestamp with time zone, n_subtarefas integer, n_comentarios integer, n_anexos integer, n_tarefas integer, pode_restaurar boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_email text := public.gestao_email();
  v_gestor boolean;
begin
  if v_email is null then return; end if;
  v_gestor := coalesce(public.gestao_papel_de(v_email)::text, '') in ('owner', 'admin');
  return query
  select l.id, l.tipo, l.id_item, l.id_quadro, l.titulo, coalesce(qq.nome, l.nome_quadro),
         qq.id_quadro is not null,
         l.id_tarefa_pai is null or exists (select 1 from public.gestao_tarefas t where t.id_tarefa = l.id_tarefa_pai),
         case when l.excluida_por = v_email then 'você'
              when l.excluida_por is null then 'Sistema'
              when u.email is not null then coalesce(nullif(u.nome, ''), u.email)
              else 'Outra pessoa' end,
         l.excluida_por = v_email,
         l.excluida_em, l.excluida_em + interval '180 days',
         greatest(coalesce(jsonb_array_length(t_dados -> 'gestao_tarefas'), 0) - 1, 0)
           + coalesce((select count(*)::int from jsonb_array_elements(coalesce(t_dados -> 'gestao_subtarefas', '[]')) s
                        where s ->> 'id_tarefa_filha' is null), 0),
         coalesce(jsonb_array_length(t_dados -> 'gestao_comentarios'), 0),
         coalesce(jsonb_array_length(t_dados -> 'gestao_anexos'), 0),
         case when l.tipo = 'quadro' then coalesce(jsonb_array_length(l.dados -> 'tarefas' -> 'gestao_tarefas'), 0) else 0 end,
         case when l.tipo = 'quadro' then qq.id_quadro is null
              else qq.id_quadro is not null
                   and (l.id_tarefa_pai is null or exists (select 1 from public.gestao_tarefas t where t.id_tarefa = l.id_tarefa_pai))
                   and (v_gestor or public.gestao_pode_editar_q(l.id_quadro)) end
    from public.gestao_lixeira l
    cross join lateral (select case when l.tipo = 'tarefa' then l.dados else '{}'::jsonb end as t_dados) td
    left join public.gestao_quadros qq on qq.id_quadro = l.id_quadro
    left join public.usuarios u on lower(u.email) = l.excluida_por
   where public.gestao_lixeira_ve(l.excluida_por, l.restrita, l.pessoas)
   order by l.excluida_em desc
   limit 500;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_quadro_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  q text[] := array[old.id_quadro];
  v_tarefas text[];
begin
  if pg_trigger_depth() > 1 or public.gestao_lixeira_email() is null then return old; end if;
  -- A tela só exclui lista vazia; se vier com tarefas (por outro caminho), elas vão junto no retrato.
  select array_agg(t.id_tarefa) into v_tarefas from public.gestao_tarefas t where t.id_quadro = old.id_quadro and t.id_tarefa_pai is null;
  insert into public.gestao_lixeira (tipo, id_item, id_quadro, titulo, nome_quadro, excluida_por, restrita, pessoas, dados)
  values (
    'quadro', old.id_quadro, old.id_quadro,
    coalesce(nullif(btrim(old.nome), ''), '(lista sem nome)'), old.nome,
    public.gestao_lixeira_email(),
    coalesce(old.restrito, false),
    case when old.dono_email like '%@%' then array[lower(old.dono_email)] else '{}'::text[] end,
    jsonb_build_object(
      'gestao_quadros',              jsonb_build_array(to_jsonb(old)),
      'gestao_status',               public.gestao_lixeira_linhas('gestao_status', 'id_quadro', q),
      'gestao_campos',               public.gestao_lixeira_linhas('gestao_campos', 'id_quadro', q),
      'gestao_etiquetas',            public.gestao_lixeira_linhas('gestao_etiquetas', 'id_quadro', q),
      'gestao_automacoes',           public.gestao_lixeira_linhas('gestao_automacoes', 'id_quadro', q),
      'gestao_formularios',          public.gestao_lixeira_linhas('gestao_formularios', 'id_quadro', q),
      'gestao_acessos',              public.gestao_lixeira_linhas('gestao_acessos', 'id_quadro', q),
      'gestao_sla_quadros',          public.gestao_lixeira_linhas('gestao_sla_quadros', 'id_quadro', q),
      'gestao_subtarefa_modelos',    public.gestao_lixeira_linhas('gestao_subtarefa_modelos', 'id_quadro', q),
      'gestao_produto_responsaveis', public.gestao_lixeira_linhas('gestao_produto_responsaveis', 'id_quadro', q),
      'gestao_etapa_avisos',         public.gestao_lixeira_linhas('gestao_etapa_avisos', 'id_quadro', q),
      'gestao_filtros_salvos',       public.gestao_lixeira_linhas('gestao_filtros_salvos', 'id_quadro', q),
      'gestao_preferencias_visao',   public.gestao_lixeira_linhas('gestao_preferencias_visao', 'id_quadro', q))
    || jsonb_build_object('tarefas', public.gestao_lixeira_retrato_tarefas(v_tarefas)));
  return old;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_restaurar(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  e public.gestao_lixeira%rowtype;
  v_email text := public.gestao_email();
  v_gestor boolean;
  v_ids text[] := '{}';
  v_tab text;
begin
  if v_email is null then raise exception 'Faça login de novo para restaurar.'; end if;
  select * into e from public.gestao_lixeira where id = p_id for update;
  if not found then raise exception 'Este item não está mais na Lixeira (já foi restaurado?).'; end if;
  if not public.gestao_lixeira_ve(e.excluida_por, e.restrita, e.pessoas) then
    raise exception 'Você não pode restaurar este item.';
  end if;
  v_gestor := coalesce(public.gestao_papel_de(v_email)::text, '') in ('owner', 'admin');

  if e.tipo = 'tarefa' then
    if not exists (select 1 from public.gestao_quadros q where q.id_quadro = e.id_quadro) then
      raise exception 'A lista "%" não existe mais. Restaure a lista primeiro (veja se ela está na Lixeira).', coalesce(e.nome_quadro, e.id_quadro);
    end if;
    if e.id_tarefa_pai is not null and not exists (select 1 from public.gestao_tarefas t where t.id_tarefa = e.id_tarefa_pai) then
      raise exception 'A tarefa-mãe desta subtarefa não existe mais. Restaure a tarefa-mãe primeiro.';
    end if;
    if not v_gestor and not public.gestao_pode_editar_q(e.id_quadro) then
      raise exception 'Você não pode mais editar a lista "%". Peça a um gestor para restaurar.', coalesce(e.nome_quadro, e.id_quadro);
    end if;
  else
    if exists (select 1 from public.gestao_quadros q where q.id_quadro = e.id_quadro) then
      raise exception 'Já existe uma lista com o mesmo código; nada foi restaurado.';
    end if;
  end if;

  -- Gatilhos desligados só durante a devolução (na mesma transação: com erro, voltam junto).
  perform public.gestao_lixeira_gatilhos(false);
  if e.tipo = 'tarefa' then
    v_ids := public.gestao_lixeira_devolver_tarefas(e.dados);
  else
    perform public.gestao_lixeira_inserir('gestao_quadros',
      public.gestao_lixeira_sem_ref(public.gestao_lixeira_sem_ref(public.gestao_lixeira_sem_ref(e.dados -> 'gestao_quadros',
        'id_espaco', 'gestao_espacos', 'id'), 'id_pasta', 'gestao_pastas', 'id'), 'id_unidade', 'gestao_unidades', 'id_unidade'));
    update public.gestao_quadros q set id_espaco = null
     where q.id_quadro = e.id_quadro and q.id_espaco is not null and not exists (select 1 from public.gestao_espacos s where s.id = q.id_espaco);
    update public.gestao_quadros q set id_pasta = null
     where q.id_quadro = e.id_quadro and q.id_pasta is not null and not exists (select 1 from public.gestao_pastas s where s.id = q.id_pasta);
    update public.gestao_quadros q set id_unidade = null
     where q.id_quadro = e.id_quadro and q.id_unidade is not null and not exists (select 1 from public.gestao_unidades u where u.id_unidade = q.id_unidade);
    perform public.gestao_lixeira_inserir('gestao_acessos',
      public.gestao_lixeira_com_ref(e.dados -> 'gestao_acessos', 'id_equipe', 'gestao_equipes', 'id'));
    foreach v_tab in array array['gestao_status', 'gestao_campos', 'gestao_etiquetas', 'gestao_automacoes', 'gestao_formularios',
                                 'gestao_sla_quadros', 'gestao_subtarefa_modelos', 'gestao_produto_responsaveis',
                                 'gestao_etapa_avisos', 'gestao_filtros_salvos', 'gestao_preferencias_visao'] loop
      perform public.gestao_lixeira_inserir(v_tab, e.dados -> v_tab);
    end loop;
    delete from public.gestao_acessos a
     where a.id_quadro = e.id_quadro and a.id_equipe is not null and not exists (select 1 from public.gestao_equipes g where g.id = a.id_equipe);
    v_ids := public.gestao_lixeira_devolver_tarefas(e.dados -> 'tarefas');
  end if;
  perform public.gestao_lixeira_gatilhos(true);

  -- O que deve acontecer de novo: Google Agenda, histórico e auditoria.
  insert into public.gestao_google_fila (id_tarefa, operacao)
  select t.id_tarefa, 'upsert' from public.gestao_tarefas t where t.id_tarefa = any(v_ids) and t.prazo is not null;
  -- Histórico do cartão (gestao_atividades — não sai na exclusão, então o que havia continua lá): "excluiu" na hora em
  -- que foi para a Lixeira e "restaurou da Lixeira" agora. Na lista: em cada tarefa que voltou com ela; filhas não.
  insert into public.gestao_atividades (id, ator, acao, id_tarefa, payload, created_at)
  select gen_random_uuid(), x.ator, x.acao, t.id_tarefa, x.payload, x.quando
    from public.gestao_tarefas t
   cross join (values (e.excluida_por, 'excluida', jsonb_build_object('lixeira', true), e.excluida_em),
                      (v_email, 'restaurada', jsonb_build_object('excluida_em', e.excluida_em), now())) x(ator, acao, payload, quando)
   where t.id_tarefa = any(v_ids) and (case when e.tipo = 'tarefa' then t.id_tarefa = e.id_item else t.id_tarefa_pai is null end);
  -- (Painel) sem auditoria_eventos do JCN

  delete from public.gestao_lixeira where id = p_id;
  return jsonb_build_object('tipo', e.tipo, 'id_item', e.id_item, 'id_quadro', e.id_quadro, 'titulo', e.titulo, 'tarefas', cardinality(v_ids));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_retrato_tarefas(p_ids text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ids text[];
begin
  if p_ids is null or cardinality(p_ids) = 0 then return '{}'::jsonb; end if;
  with recursive d(id) as (
    select unnest(p_ids)
    union
    select t.id_tarefa from public.gestao_tarefas t join d on t.id_tarefa_pai = d.id
  )
  select array_agg(id) into v_ids from d;
  return jsonb_build_object(
    'gestao_tarefas',           public.gestao_lixeira_linhas('gestao_tarefas', 'id_tarefa', v_ids),
    'gestao_tarefa_vinculados', public.gestao_lixeira_linhas('gestao_tarefa_vinculados', 'id_tarefa', v_ids),
    'gestao_subtarefas',        public.gestao_lixeira_linhas('gestao_subtarefas', 'id_tarefa', v_ids, 'id_tarefa_filha'),
    'gestao_checklist_itens',   public.gestao_lixeira_linhas('gestao_checklist_itens', 'id_tarefa', v_ids),
    'gestao_comentarios',       public.gestao_lixeira_linhas('gestao_comentarios', 'id_tarefa', v_ids),
    'gestao_anexos',            public.gestao_lixeira_linhas('gestao_anexos', 'id_tarefa', v_ids),
    'gestao_aprovacoes',        public.gestao_lixeira_linhas('gestao_aprovacoes', 'id_tarefa', v_ids),
    'gestao_tempo',             public.gestao_lixeira_linhas('gestao_tempo', 'id_tarefa', v_ids),
    'gestao_tarefa_historico',  public.gestao_lixeira_linhas('gestao_tarefa_historico', 'id_tarefa', v_ids),
    'gestao_sla_avisos',        public.gestao_lixeira_linhas('gestao_sla_avisos', 'id_tarefa', v_ids),
    'gestao_dependencias',      public.gestao_lixeira_linhas('gestao_dependencias', 'id_tarefa', v_ids, 'depende_de'));
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_sem_ref(p_linhas jsonb, p_col text, p_tabela text, p_pk text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r jsonb; v jsonb := '[]'::jsonb; ok boolean;
begin
  for r in select x from jsonb_array_elements(coalesce(p_linhas, '[]'::jsonb)) x loop
    if r ->> p_col is not null then
      execute format('select exists (select 1 from public.%I where %I::text = $1)', p_tabela, p_pk) into ok using r ->> p_col;
      if not ok then r := jsonb_set(r, array[p_col], 'null'::jsonb); end if;
    end if;
    v := v || jsonb_build_array(r);
  end loop;
  return v;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_tarefa_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- Só a exclusão feita direto por uma PESSOA logada (tela). Cascata e automação dentro de gatilho não viram item
  -- próprio; exclusão sem login (sincronização noturna do Runrun, scripts) também não — ela tem o registro dela.
  if pg_trigger_depth() > 1 or public.gestao_lixeira_email() is null then return old; end if;
  insert into public.gestao_lixeira (tipo, id_item, id_quadro, id_tarefa_pai, titulo, nome_quadro, excluida_por, restrita, pessoas, dados)
  values (
    'tarefa', old.id_tarefa, old.id_quadro, old.id_tarefa_pai,
    coalesce(nullif(btrim(old.titulo), ''), '(sem título)'),
    (select q.nome from public.gestao_quadros q where q.id_quadro = old.id_quadro),
    public.gestao_lixeira_email(),
    coalesce((select q.restrito from public.gestao_quadros q where q.id_quadro = old.id_quadro), false),
    array(select distinct lower(e) from (
            select v.usuario_email as e from public.gestao_tarefa_vinculados v where v.id_tarefa = old.id_tarefa
            union all select old.created_by) z
          where e like '%@%'),
    public.gestao_lixeira_retrato_tarefas(array[old.id_tarefa]));
  return old;
end $function$
;

CREATE OR REPLACE FUNCTION public.gestao_lixeira_ve(p_excluida_por text, p_restrita boolean, p_pessoas text[])
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_email text := public.gestao_email();
begin
  if v_email is null then return false; end if;
  if p_excluida_por = v_email then return true; end if;
  if coalesce(public.gestao_papel_de(v_email)::text, '') not in ('owner', 'admin') then return false; end if;
  return not p_restrita or v_email = any(p_pessoas);
end $function$
;

comment on function public.gestao_mencionados(p_texto text) is 'v355: e-mails de quem foi marcado com @ no texto: @Nome Completo ou @Primeiro (só se único), sem acento/maiúscula.';
comment on function public.gestao_produtos_catalogo() is 'v342 (Painel v348): opções do campo Produtos do Comercial para a tarefa de qualquer lista. Só membro da Gestão.';

-- ============================================================================
-- MATERIALIZED VIEW (nomes de empresa normalizados) — precisa de public.empresas
-- ============================================================================
create materialized view if not exists public.gestao_empresa_nomes as
 WITH n AS (
         SELECT e.id_empresa,
            x.n
           FROM public.gestao_empresas_v e
             CROSS JOIN LATERAL ( SELECT DISTINCT gestao_norm_nome(v.v, true) AS n
                   FROM unnest(ARRAY[e.nome_empresa, e.razao_social, e.nome_fantasia]) v(v)) x
          WHERE length(btrim(x.n)) >= 6
        ), tokens AS (
         SELECT t.tok,
            count(DISTINCT n_1.id_empresa) AS qtd
           FROM n n_1
             CROSS JOIN LATERAL unnest(string_to_array(btrim(n_1.n), ' '::text)) t(tok)
          GROUP BY t.tok
        )
 SELECT n.id_empresa,
    n.n,
    btrim(n.n) !~ ' '::text AND COALESCE(k.qtd, 0::bigint) >= 3 AS generico,
    now() AS atualizado_em
   FROM n
     LEFT JOIN tokens k ON k.tok = btrim(n.n);
create unique index if not exists gestao_empresa_nomes_uk ON public.gestao_empresa_nomes USING btree (id_empresa, n);

-- ============================================================================
-- TRIGGERS DO MÓDULO
-- ============================================================================
-- HIERARQUIA E CONFIGURAÇÃO DO QUADRO (espaços, pastas, quadros, status, campos, etiquetas, visões, filtros)
drop trigger if exists gestao_produtos_formularios on gestao_campos;
CREATE TRIGGER gestao_produtos_formularios AFTER UPDATE OF opcoes ON public.gestao_campos FOR EACH ROW WHEN (((new.id = 'eb5d9daf-9b81-4903-bfd5-4fea654225e7'::uuid) AND (new.opcoes IS DISTINCT FROM old.opcoes))) EXECUTE FUNCTION gestao_produtos_formularios_trg();
drop trigger if exists gestao_espacos_aberto_guarda on gestao_espacos;
CREATE TRIGGER gestao_espacos_aberto_guarda BEFORE UPDATE OF aberta_nivel ON public.gestao_espacos FOR EACH ROW EXECUTE FUNCTION gestao_aberto_guarda_trg();
drop trigger if exists gestao_quadros_aberto_guarda on gestao_quadros;
CREATE TRIGGER gestao_quadros_aberto_guarda BEFORE UPDATE OF aberta_nivel ON public.gestao_quadros FOR EACH ROW EXECUTE FUNCTION gestao_aberto_guarda_trg();
drop trigger if exists trg_gestao_quadros_protege_dono on gestao_quadros;
CREATE TRIGGER trg_gestao_quadros_protege_dono BEFORE INSERT OR DELETE OR UPDATE ON public.gestao_quadros FOR EACH ROW EXECUTE FUNCTION gestao_quadros_protege_dono();
drop trigger if exists trg_gestao_seed_status on gestao_quadros;
CREATE TRIGGER trg_gestao_seed_status AFTER INSERT ON public.gestao_quadros FOR EACH ROW EXECUTE FUNCTION gestao_seed_status();
drop trigger if exists zz_gestao_lixeira on gestao_quadros;
CREATE TRIGGER zz_gestao_lixeira BEFORE DELETE ON public.gestao_quadros FOR EACH ROW EXECUTE FUNCTION gestao_lixeira_quadro_trg();

-- TAREFAS (tarefa, vínculos, histórico, dependências, comentários, anexos, tempo, aprovações, checklist, requisitos)
drop trigger if exists gestao_checklist_item_trg on gestao_checklist_itens;
CREATE TRIGGER gestao_checklist_item_trg BEFORE INSERT OR UPDATE ON public.gestao_checklist_itens FOR EACH ROW EXECUTE FUNCTION gestao_checklist_item_trg();
drop trigger if exists gestao_aviso_comentario_atribuido on gestao_comentarios;
CREATE TRIGGER gestao_aviso_comentario_atribuido AFTER INSERT OR UPDATE OF atribuido_a ON public.gestao_comentarios FOR EACH ROW EXECUTE FUNCTION gestao_aviso_comentario_atribuido_trg();
drop trigger if exists trg_gestao_automacao_comentario on gestao_comentarios;
CREATE TRIGGER trg_gestao_automacao_comentario AFTER INSERT ON public.gestao_comentarios FOR EACH ROW EXECUTE FUNCTION gestao_automacao_comentario_trg();
drop trigger if exists trg_gestao_aviso_comentario on gestao_comentarios;
CREATE TRIGGER trg_gestao_aviso_comentario AFTER INSERT ON public.gestao_comentarios FOR EACH ROW EXECUTE FUNCTION gestao_aviso_comentario_trg();
drop trigger if exists trg_gestao_dep_no_cycle on gestao_dependencias;
CREATE TRIGGER trg_gestao_dep_no_cycle BEFORE INSERT ON public.gestao_dependencias FOR EACH ROW EXECUTE FUNCTION gestao_dep_no_cycle();
drop trigger if exists gestao_google_vinculados_trg on gestao_tarefa_vinculados;
CREATE TRIGGER gestao_google_vinculados_trg AFTER INSERT OR DELETE ON public.gestao_tarefa_vinculados FOR EACH ROW EXECUTE FUNCTION gestao_google_enfileirar_trg();
drop trigger if exists gestao_vinculo_sync_subtarefa_trg on gestao_tarefa_vinculados;
CREATE TRIGGER gestao_vinculo_sync_subtarefa_trg AFTER INSERT OR DELETE ON public.gestao_tarefa_vinculados FOR EACH ROW EXECUTE FUNCTION gestao_vinculo_sync_subtarefa_trg();
drop trigger if exists trg_gestao_automacao_vinculo on gestao_tarefa_vinculados;
CREATE TRIGGER trg_gestao_automacao_vinculo AFTER INSERT ON public.gestao_tarefa_vinculados FOR EACH ROW EXECUTE FUNCTION gestao_automacao_vinculo_trg();
drop trigger if exists trg_gestao_aviso_vinculo on gestao_tarefa_vinculados;
CREATE TRIGGER trg_gestao_aviso_vinculo AFTER INSERT ON public.gestao_tarefa_vinculados FOR EACH ROW EXECUTE FUNCTION gestao_aviso_vinculo_trg();
drop trigger if exists trg_gestao_vinculo_espelho on gestao_tarefa_vinculados;
CREATE TRIGGER trg_gestao_vinculo_espelho AFTER INSERT OR DELETE OR UPDATE ON public.gestao_tarefa_vinculados FOR EACH ROW EXECUTE FUNCTION gestao_vinculo_espelho_trg();
drop trigger if exists gestao_google_tarefas_trg on gestao_tarefas;
CREATE TRIGGER gestao_google_tarefas_trg AFTER INSERT OR DELETE OR UPDATE ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_google_enfileirar_trg();
drop trigger if exists gestao_produtos_apelido on gestao_tarefas;
CREATE TRIGGER gestao_produtos_apelido BEFORE INSERT OR UPDATE OF campos ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_produtos_apelido_trg();
drop trigger if exists gestao_requisitos_etapa on gestao_tarefas;
CREATE TRIGGER gestao_requisitos_etapa BEFORE UPDATE OF status ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_requisitos_etapa_trg();
drop trigger if exists gestao_tarefa_empresa on gestao_tarefas;
CREATE TRIGGER gestao_tarefa_empresa BEFORE INSERT OR UPDATE OF id_empresa ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_tarefa_empresa_trg();
drop trigger if exists gestao_tarefa_historico_trg on gestao_tarefas;
CREATE TRIGGER gestao_tarefa_historico_trg AFTER INSERT OR UPDATE ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_tarefa_historico_trg();
drop trigger if exists gestao_tarefa_sync_subtarefa_trg on gestao_tarefas;
CREATE TRIGGER gestao_tarefa_sync_subtarefa_trg AFTER UPDATE ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_tarefa_sync_subtarefa_trg();
drop trigger if exists trg_gestao_automacao_ins on gestao_tarefas;
CREATE TRIGGER trg_gestao_automacao_ins AFTER INSERT ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_automacao_trg();
drop trigger if exists trg_gestao_automacao_upd on gestao_tarefas;
CREATE TRIGGER trg_gestao_automacao_upd AFTER UPDATE ON public.gestao_tarefas FOR EACH ROW WHEN (((old.status IS DISTINCT FROM new.status) OR (old.id_quadro IS DISTINCT FROM new.id_quadro) OR (old.prioridade IS DISTINCT FROM new.prioridade) OR (old.campos IS DISTINCT FROM new.campos) OR (old.etiquetas IS DISTINCT FROM new.etiquetas))) EXECUTE FUNCTION gestao_automacao_trg();
drop trigger if exists trg_gestao_aviso_quadro_ins on gestao_tarefas;
CREATE CONSTRAINT TRIGGER trg_gestao_aviso_quadro_ins AFTER INSERT ON public.gestao_tarefas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gestao_aviso_quadro_trg();
drop trigger if exists trg_gestao_aviso_quadro_upd on gestao_tarefas;
CREATE CONSTRAINT TRIGGER trg_gestao_aviso_quadro_upd AFTER UPDATE OF id_quadro ON public.gestao_tarefas DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((old.id_quadro IS DISTINCT FROM new.id_quadro)) EXECUTE FUNCTION gestao_aviso_quadro_trg();
drop trigger if exists trg_gestao_aviso_status on gestao_tarefas;
CREATE TRIGGER trg_gestao_aviso_status AFTER UPDATE OF status ON public.gestao_tarefas FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION gestao_aviso_status_trg();
drop trigger if exists trg_gestao_meu_quadro_dono on gestao_tarefas;
CREATE TRIGGER trg_gestao_meu_quadro_dono AFTER INSERT ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_meu_quadro_dono_trg();
drop trigger if exists trg_gestao_tarefa_unidade on gestao_tarefas;
CREATE TRIGGER trg_gestao_tarefa_unidade BEFORE INSERT OR UPDATE ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_tarefa_unidade_trg();
drop trigger if exists zz_gestao_lixeira on gestao_tarefas;
CREATE TRIGGER zz_gestao_lixeira BEFORE DELETE ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION gestao_lixeira_tarefa_trg();

-- SUBTAREFAS E MODELOS
drop trigger if exists gestao_aviso_subtarefa on gestao_subtarefas;
CREATE TRIGGER gestao_aviso_subtarefa AFTER INSERT OR UPDATE OF responsavel_email ON public.gestao_subtarefas FOR EACH ROW EXECUTE FUNCTION gestao_aviso_subtarefa_trg();
drop trigger if exists gestao_subtarefa_autom_trg on gestao_subtarefas;
CREATE TRIGGER gestao_subtarefa_autom_trg AFTER UPDATE ON public.gestao_subtarefas FOR EACH ROW WHEN (((new.feito IS TRUE) AND (old.feito IS DISTINCT FROM new.feito))) EXECUTE FUNCTION gestao_subtarefa_autom_trg();
drop trigger if exists gestao_subtarefa_espelho_trg on gestao_subtarefas;
CREATE TRIGGER gestao_subtarefa_espelho_trg AFTER INSERT OR DELETE OR UPDATE ON public.gestao_subtarefas FOR EACH ROW EXECUTE FUNCTION gestao_subtarefa_espelho_trg();
drop trigger if exists gestao_subtarefa_eventos_trg on gestao_subtarefas;
CREATE TRIGGER gestao_subtarefa_eventos_trg AFTER INSERT OR UPDATE OF feito, etapa, texto, responsavel_email ON public.gestao_subtarefas FOR EACH ROW EXECUTE FUNCTION gestao_subtarefa_eventos_trg();
drop trigger if exists gestao_subtarefa_resp_janela_vale on gestao_subtarefas;
CREATE TRIGGER gestao_subtarefa_resp_janela_vale BEFORE UPDATE OF responsavel_email ON public.gestao_subtarefas FOR EACH ROW EXECUTE FUNCTION gestao_subtarefa_resp_janela_vale_trg();
drop trigger if exists gestao_subtarefa_segue_mae on gestao_subtarefas;
CREATE TRIGGER gestao_subtarefa_segue_mae AFTER INSERT OR DELETE OR UPDATE OF responsavel_email ON public.gestao_subtarefas FOR EACH ROW EXECUTE FUNCTION gestao_subtarefa_segue_mae_trg();
drop trigger if exists gestao_subtarefa_sync_filha_del on gestao_subtarefas;
CREATE TRIGGER gestao_subtarefa_sync_filha_del AFTER DELETE ON public.gestao_subtarefas FOR EACH ROW WHEN ((old.id_tarefa_filha IS NOT NULL)) EXECUTE FUNCTION gestao_subtarefa_sync_filha_trg();
drop trigger if exists gestao_subtarefa_sync_filha_upd on gestao_subtarefas;
CREATE TRIGGER gestao_subtarefa_sync_filha_upd AFTER UPDATE ON public.gestao_subtarefas FOR EACH ROW WHEN ((new.id_tarefa_filha IS NOT NULL)) EXECUTE FUNCTION gestao_subtarefa_sync_filha_trg();

-- AUTOMAÇÕES (regras, execução, esperas, relógio, rotina diária, eventos SST)
drop trigger if exists trg_gestao_automacao_completa on gestao_automacoes;
CREATE TRIGGER trg_gestao_automacao_completa BEFORE INSERT OR UPDATE ON public.gestao_automacoes FOR EACH ROW EXECUTE FUNCTION gestao_automacao_completa_trg();

-- AVISOS E NOTIFICAÇÕES (sino, e-mail, seguidores de coluna, preferências)
drop trigger if exists gestao_notificacao_preferencia_trg on gestao_notificacoes;
CREATE TRIGGER gestao_notificacao_preferencia_trg BEFORE INSERT ON public.gestao_notificacoes FOR EACH ROW EXECUTE FUNCTION gestao_notificacao_preferencia_trg();

-- SLA (prazo de atendimento)
drop trigger if exists gestao_sla_quadro_trg on gestao_sla_quadros;
CREATE TRIGGER gestao_sla_quadro_trg BEFORE INSERT OR UPDATE ON public.gestao_sla_quadros FOR EACH ROW EXECUTE FUNCTION gestao_sla_quadro_trg();

-- ----------------------------------------------------------------------------
-- TRIGGERS EM TABELAS EXTERNAS: não se aplicam ao Painel (sem inspecoes/unidades)

-- TRIGGERS DE AUDITORIA GERAL (opcional — só se o projeto tiver public.auditoria_registrar())
-- ----------------------------------------------------------------------------
-- drop trigger if exists trg_auditoria on gestao_acessos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_acessos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_anexos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_anexos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_aprovacoes;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_aprovacoes FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_atividades;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_atividades FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_automacao_esperas;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_automacao_esperas FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_automacao_estado;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_automacao_estado FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_automacoes;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_automacoes FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_aviso_preferencias;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_aviso_preferencias FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_campos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_campos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_checklist_itens;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_checklist_itens FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_comentarios;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_comentarios FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_dependencias;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_dependencias FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_equipe_membros;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_equipe_membros FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_equipes;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_equipes FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_espacos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_espacos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_etapa_avisos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_etapa_avisos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_etiquetas;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_etiquetas FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_formularios;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_formularios FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_membros;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_membros FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_pastas;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_pastas FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_pedidos_acesso;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_pedidos_acesso FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_perfis_acesso;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_perfis_acesso FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_produto_responsaveis;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_produto_responsaveis FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_produtos_apelidos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_produtos_apelidos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_quadros;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_quadros FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_sla_avisos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_sla_avisos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_sla_quadros;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_sla_quadros FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_status;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_status FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_subtarefa_modelos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_subtarefa_modelos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_subtarefas;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_subtarefas FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_tarefa_vinculados;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_tarefa_vinculados FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_tarefas;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_tarefas FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_tempo;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_tempo FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_unidades;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_unidades FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();
-- drop trigger if exists trg_auditoria on gestao_usuario_fotos;
-- CREATE TRIGGER trg_auditoria AFTER INSERT OR DELETE OR UPDATE ON public.gestao_usuario_fotos FOR EACH ROW EXECUTE FUNCTION auditoria_registrar();

-- ============================================================================
-- RLS E POLICIES
-- ============================================================================
alter table public.gestao_acesso_log enable row level security;
alter table public.gestao_acessos enable row level security;
alter table public.gestao_anexos enable row level security;
alter table public.gestao_aprovacoes enable row level security;
alter table public.gestao_atividades enable row level security;
alter table public.gestao_automacao_esperas enable row level security;
alter table public.gestao_automacao_estado enable row level security;
alter table public.gestao_automacao_log enable row level security;
alter table public.gestao_automacoes enable row level security;
alter table public.gestao_aviso_preferencias enable row level security;
alter table public.gestao_campos enable row level security;
alter table public.gestao_checklist_itens enable row level security;
alter table public.gestao_comentarios enable row level security;
alter table public.gestao_dependencias enable row level security;
alter table public.gestao_equipe_membros enable row level security;
alter table public.gestao_equipes enable row level security;
alter table public.gestao_espacos enable row level security;
alter table public.gestao_etapa_avisos enable row level security;
alter table public.gestao_etiquetas enable row level security;
alter table public.gestao_filtros_salvos enable row level security;
alter table public.gestao_formularios enable row level security;
alter table public.gestao_google_contas enable row level security;
alter table public.gestao_google_eventos enable row level security;
alter table public.gestao_google_fila enable row level security;
alter table public.gestao_import_log enable row level security;
alter table public.gestao_lixeira enable row level security;
alter table public.gestao_membros enable row level security;
alter table public.gestao_notificacoes enable row level security;
alter table public.gestao_pastas enable row level security;
alter table public.gestao_pedidos_acesso enable row level security;
alter table public.gestao_perfis_acesso enable row level security;
alter table public.gestao_preferencias_visao enable row level security;
alter table public.gestao_produto_responsaveis enable row level security;
alter table public.gestao_produtos_apelidos enable row level security;
alter table public.gestao_quadros enable row level security;
alter table public.gestao_sla_avisos enable row level security;
alter table public.gestao_sla_quadros enable row level security;
alter table public.gestao_status enable row level security;
alter table public.gestao_subtarefa_modelos enable row level security;
alter table public.gestao_subtarefas enable row level security;
alter table public.gestao_tarefa_historico enable row level security;
alter table public.gestao_tarefa_vinculados enable row level security;
alter table public.gestao_tarefas enable row level security;
alter table public.gestao_tempo enable row level security;
alter table public.gestao_unidades enable row level security;
alter table public.gestao_usuario_fotos enable row level security;
alter table public.gestao_vinculo_log enable row level security;
-- gestao_empresa_nomes é materialized view: não tem RLS; acesso só por service_role/funções security definer.

-- ----------------------------------------------------------------------------
-- ACESSO E PERMISSÕES (membros, equipes, níveis, pedidos, perfis, unidades)
-- ----------------------------------------------------------------------------
drop policy if exists gestao_acesso_log_sel on public.gestao_acesso_log;
create policy gestao_acesso_log_sel on public.gestao_acesso_log
  as permissive for select to authenticated
  using (gestao_eh_gestor(gestao_email()));

drop policy if exists gestao_acessos_sel on public.gestao_acessos;
create policy gestao_acessos_sel on public.gestao_acessos
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_equipe_membros_sel on public.gestao_equipe_membros;
create policy gestao_equipe_membros_sel on public.gestao_equipe_membros
  as permissive for select to authenticated
  using ((gestao_eh_gestor(gestao_email()) OR (lower(usuario_email) = gestao_email()) OR (id_equipe IN ( SELECT gestao_equipes_supervisionadas(gestao_email()) AS gestao_equipes_supervisionadas))));

drop policy if exists gestao_equipes_sel on public.gestao_equipes;
create policy gestao_equipes_sel on public.gestao_equipes
  as permissive for select to authenticated
  using ((gestao_papel_de(gestao_email()) IS NOT NULL));

drop policy if exists gestao_membros_sel on public.gestao_membros;
create policy gestao_membros_sel on public.gestao_membros
  as permissive for select to authenticated
  using (gestao_eh_gestor(gestao_email()));

drop policy if exists gestao_pedidos_acesso_sel on public.gestao_pedidos_acesso;
create policy gestao_pedidos_acesso_sel on public.gestao_pedidos_acesso
  as permissive for select to authenticated
  using (((solicitante = gestao_email()) OR COALESCE(gestao_eh_gestor(gestao_email()), false)));

drop policy if exists gestao_perfis_acesso_gestor on public.gestao_perfis_acesso;
create policy gestao_perfis_acesso_gestor on public.gestao_perfis_acesso
  as permissive for all to authenticated
  using (COALESCE(gestao_eh_gestor(gestao_email()), false))
  with check (COALESCE(gestao_eh_gestor(gestao_email()), false));

drop policy if exists gestao_unidades_sel on public.gestao_unidades;
create policy gestao_unidades_sel on public.gestao_unidades
  as permissive for select to authenticated
  using ((gestao_papel_de(gestao_email()) IS NOT NULL));

-- ----------------------------------------------------------------------------
-- HIERARQUIA E CONFIGURAÇÃO DO QUADRO (espaços, pastas, quadros, status, campos, etiquetas, visões, filtros)
-- ----------------------------------------------------------------------------
drop policy if exists gestao_campos_sel on public.gestao_campos;
create policy gestao_campos_sel on public.gestao_campos
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_campos_wr on public.gestao_campos;
create policy gestao_campos_wr on public.gestao_campos
  as permissive for all to authenticated
  using (gestao_pode_configurar_q(id_quadro))
  with check (gestao_pode_configurar_q(id_quadro));

drop policy if exists gestao_espacos_sel on public.gestao_espacos;
create policy gestao_espacos_sel on public.gestao_espacos
  as permissive for select to authenticated
  using ((gestao_eh_gestor(gestao_email()) OR ((aberta_nivel IS NOT NULL) AND (gestao_papel_de(gestao_email()) IS NOT NULL)) OR (EXISTS ( SELECT 1
   FROM gestao_acessos a
  WHERE ((a.recurso_tipo = 'space'::gestao_recurso) AND (a.recurso_id = (gestao_espacos.id)::text) AND ((lower(a.usuario_email) = gestao_email()) OR (a.id_equipe IN ( SELECT gestao_equipes_de(gestao_email()) AS gestao_equipes_de)))))) OR (EXISTS ( SELECT 1
   FROM gestao_quadros q
  WHERE ((q.id_espaco = gestao_espacos.id) AND gestao_pode_ver(q.id_quadro))))));

drop policy if exists gestao_espacos_wr on public.gestao_espacos;
create policy gestao_espacos_wr on public.gestao_espacos
  as permissive for all to authenticated
  using (caller_pode_editar())
  with check (caller_pode_editar());

drop policy if exists gestao_etiq_sel on public.gestao_etiquetas;
create policy gestao_etiq_sel on public.gestao_etiquetas
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_etiq_wr on public.gestao_etiquetas;
create policy gestao_etiq_wr on public.gestao_etiquetas
  as permissive for all to authenticated
  using (gestao_pode_editar_q(id_quadro))
  with check (gestao_pode_editar_q(id_quadro));

drop policy if exists gestao_filtros_sel on public.gestao_filtros_salvos;
create policy gestao_filtros_sel on public.gestao_filtros_salvos
  as permissive for select to authenticated
  using ((lower(usuario_email) = lower((auth.jwt() ->> 'email'::text))));

drop policy if exists gestao_filtros_wr on public.gestao_filtros_salvos;
create policy gestao_filtros_wr on public.gestao_filtros_salvos
  as permissive for all to authenticated
  using ((lower(usuario_email) = lower((auth.jwt() ->> 'email'::text))))
  with check ((lower(usuario_email) = lower((auth.jwt() ->> 'email'::text))));

drop policy if exists gestao_pastas_sel on public.gestao_pastas;
create policy gestao_pastas_sel on public.gestao_pastas
  as permissive for select to authenticated
  using ((gestao_eh_gestor(gestao_email()) OR (EXISTS ( SELECT 1
   FROM gestao_acessos a
  WHERE ((a.recurso_tipo = 'folder'::gestao_recurso) AND (a.recurso_id = (gestao_pastas.id)::text) AND ((lower(a.usuario_email) = gestao_email()) OR (a.id_equipe IN ( SELECT gestao_equipes_de(gestao_email()) AS gestao_equipes_de)))))) OR (EXISTS ( SELECT 1
   FROM gestao_acessos a
  WHERE ((a.recurso_tipo = 'space'::gestao_recurso) AND (a.recurso_id = (gestao_pastas.id_espaco)::text) AND ((lower(a.usuario_email) = gestao_email()) OR (a.id_equipe IN ( SELECT gestao_equipes_de(gestao_email()) AS gestao_equipes_de)))))) OR (EXISTS ( SELECT 1
   FROM gestao_quadros q
  WHERE ((q.id_pasta = gestao_pastas.id) AND gestao_pode_ver(q.id_quadro))))));

drop policy if exists gestao_pastas_wr on public.gestao_pastas;
create policy gestao_pastas_wr on public.gestao_pastas
  as permissive for all to authenticated
  using (caller_pode_editar())
  with check (caller_pode_editar());

drop policy if exists gestao_pref_sel on public.gestao_preferencias_visao;
create policy gestao_pref_sel on public.gestao_preferencias_visao
  as permissive for select to authenticated
  using ((lower(usuario_email) = lower((auth.jwt() ->> 'email'::text))));

drop policy if exists gestao_pref_wr on public.gestao_preferencias_visao;
create policy gestao_pref_wr on public.gestao_preferencias_visao
  as permissive for all to authenticated
  using ((lower(usuario_email) = lower((auth.jwt() ->> 'email'::text))))
  with check ((lower(usuario_email) = lower((auth.jwt() ->> 'email'::text))));

drop policy if exists gestao_quadros_del on public.gestao_quadros;
create policy gestao_quadros_del on public.gestao_quadros
  as permissive for delete to authenticated
  using (gestao_pode_editar_q(id_quadro));

drop policy if exists gestao_quadros_ins on public.gestao_quadros;
create policy gestao_quadros_ins on public.gestao_quadros
  as permissive for insert to authenticated
  with check (caller_pode_editar());

drop policy if exists gestao_quadros_sel on public.gestao_quadros;
create policy gestao_quadros_sel on public.gestao_quadros
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_quadros_upd on public.gestao_quadros;
create policy gestao_quadros_upd on public.gestao_quadros
  as permissive for update to authenticated
  using (gestao_pode_editar_q(id_quadro))
  with check (gestao_pode_editar_q(id_quadro));

drop policy if exists gestao_status_sel on public.gestao_status;
create policy gestao_status_sel on public.gestao_status
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_status_wr on public.gestao_status;
create policy gestao_status_wr on public.gestao_status
  as permissive for all to authenticated
  using (gestao_pode_configurar_q(id_quadro))
  with check (gestao_pode_configurar_q(id_quadro));

-- ----------------------------------------------------------------------------
-- TAREFAS (tarefa, vínculos, histórico, dependências, comentários, anexos, tempo, aprovações, checklist, requisitos)
-- ----------------------------------------------------------------------------
drop policy if exists gestao_anexos_sel on public.gestao_anexos;
create policy gestao_anexos_sel on public.gestao_anexos
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_anexos.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_anexos_wr on public.gestao_anexos;
create policy gestao_anexos_wr on public.gestao_anexos
  as permissive for all to authenticated
  using ((gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_anexos.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)))
  with check (gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_anexos.id_tarefa))));

drop policy if exists gestao_aprovacoes_sel on public.gestao_aprovacoes;
create policy gestao_aprovacoes_sel on public.gestao_aprovacoes
  as permissive for select to authenticated
  using ((gestao_ve_tarefa(id_tarefa) OR (lower(aprovador_email) = gestao_email())));

drop policy if exists gestao_ativ_ins on public.gestao_atividades;
create policy gestao_ativ_ins on public.gestao_atividades
  as permissive for insert to authenticated
  with check (gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_atividades.id_tarefa))));

drop policy if exists gestao_ativ_sel on public.gestao_atividades;
create policy gestao_ativ_sel on public.gestao_atividades
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_atividades.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_checklist_itens_sel on public.gestao_checklist_itens;
create policy gestao_checklist_itens_sel on public.gestao_checklist_itens
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_checklist_itens.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_checklist_itens_wr on public.gestao_checklist_itens;
create policy gestao_checklist_itens_wr on public.gestao_checklist_itens
  as permissive for all to authenticated
  using ((gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_checklist_itens.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)))
  with check (gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_checklist_itens.id_tarefa))));

drop policy if exists gestao_coment_ins_comment on public.gestao_comentarios;
create policy gestao_coment_ins_comment on public.gestao_comentarios
  as permissive for insert to authenticated
  with check (((gestao_nivel_ord(gestao_resolver_nivel(gestao_email(), 'task'::gestao_recurso, id_tarefa)) >= 2) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_coment_sel on public.gestao_comentarios;
create policy gestao_coment_sel on public.gestao_comentarios
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_comentarios.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_coment_wr on public.gestao_comentarios;
create policy gestao_coment_wr on public.gestao_comentarios
  as permissive for all to authenticated
  using ((gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_comentarios.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)))
  with check (gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_comentarios.id_tarefa))));

drop policy if exists gestao_dep_sel on public.gestao_dependencias;
create policy gestao_dep_sel on public.gestao_dependencias
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_dependencias.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_dep_wr on public.gestao_dependencias;
create policy gestao_dep_wr on public.gestao_dependencias
  as permissive for all to authenticated
  using ((gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_dependencias.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)))
  with check (gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_dependencias.id_tarefa))));

drop policy if exists gestao_tarefa_historico_sel on public.gestao_tarefa_historico;
create policy gestao_tarefa_historico_sel on public.gestao_tarefa_historico
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_tarefa_historico.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_tarefa_vinc_sel on public.gestao_tarefa_vinculados;
create policy gestao_tarefa_vinc_sel on public.gestao_tarefa_vinculados
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_tarefa_vinculados.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_tarefas_sel on public.gestao_tarefas;
create policy gestao_tarefas_sel on public.gestao_tarefas
  as permissive for select to authenticated
  using ((gestao_pode_ver(id_quadro) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_tarefas_wr on public.gestao_tarefas;
create policy gestao_tarefas_wr on public.gestao_tarefas
  as permissive for all to authenticated
  using ((gestao_pode_editar_q(id_quadro) AND gestao_ve_tarefa(id_tarefa)))
  with check (gestao_pode_editar_q(id_quadro));

drop policy if exists gestao_tempo_sel on public.gestao_tempo;
create policy gestao_tempo_sel on public.gestao_tempo
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_tempo.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_tempo_wr on public.gestao_tempo;
create policy gestao_tempo_wr on public.gestao_tempo
  as permissive for all to authenticated
  using ((gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_tempo.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)))
  with check (gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_tempo.id_tarefa))));

drop policy if exists gestao_vinculo_log_sel on public.gestao_vinculo_log;
create policy gestao_vinculo_log_sel on public.gestao_vinculo_log
  as permissive for select to authenticated
  using ((gestao_eh_gestor(gestao_email()) OR gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_vinculo_log.id_tarefa)))));

-- ----------------------------------------------------------------------------
-- SUBTAREFAS E MODELOS
-- ----------------------------------------------------------------------------
drop policy if exists gestao_subtarefa_modelos_sel on public.gestao_subtarefa_modelos;
create policy gestao_subtarefa_modelos_sel on public.gestao_subtarefa_modelos
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_subtarefa_modelos_wr on public.gestao_subtarefa_modelos;
create policy gestao_subtarefa_modelos_wr on public.gestao_subtarefa_modelos
  as permissive for all to authenticated
  using (gestao_pode_editar_q(id_quadro))
  with check (gestao_pode_editar_q(id_quadro));

drop policy if exists gestao_subtarefas_sel on public.gestao_subtarefas;
create policy gestao_subtarefas_sel on public.gestao_subtarefas
  as permissive for select to authenticated
  using ((gestao_pode_ver(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_subtarefas.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)));

drop policy if exists gestao_subtarefas_wr on public.gestao_subtarefas;
create policy gestao_subtarefas_wr on public.gestao_subtarefas
  as permissive for all to authenticated
  using ((gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_subtarefas.id_tarefa))) AND gestao_ve_tarefa(id_tarefa)))
  with check (gestao_pode_editar_q(( SELECT t.id_quadro
   FROM gestao_tarefas t
  WHERE (t.id_tarefa = gestao_subtarefas.id_tarefa))));

-- ----------------------------------------------------------------------------
-- PRODUTOS (catálogo, apelidos, responsáveis por produto)
-- ----------------------------------------------------------------------------
drop policy if exists gestao_produto_responsaveis_sel on public.gestao_produto_responsaveis;
create policy gestao_produto_responsaveis_sel on public.gestao_produto_responsaveis
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_produto_responsaveis_wr on public.gestao_produto_responsaveis;
create policy gestao_produto_responsaveis_wr on public.gestao_produto_responsaveis
  as permissive for all to authenticated
  using (gestao_pode_editar_q(id_quadro))
  with check (gestao_pode_editar_q(id_quadro));

-- ----------------------------------------------------------------------------
-- FORMULÁRIOS PÚBLICOS
-- ----------------------------------------------------------------------------
drop policy if exists gestao_formularios_sel on public.gestao_formularios;
create policy gestao_formularios_sel on public.gestao_formularios
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_formularios_wr on public.gestao_formularios;
create policy gestao_formularios_wr on public.gestao_formularios
  as permissive for all to authenticated
  using (gestao_pode_editar_q(id_quadro))
  with check (gestao_pode_editar_q(id_quadro));

-- ----------------------------------------------------------------------------
-- AUTOMAÇÕES (regras, execução, esperas, relógio, rotina diária, eventos SST)
-- ----------------------------------------------------------------------------
drop policy if exists gestao_autom_esperas_sel on public.gestao_automacao_esperas;
create policy gestao_autom_esperas_sel on public.gestao_automacao_esperas
  as permissive for select to authenticated
  using ((EXISTS ( SELECT 1
   FROM gestao_automacoes a
  WHERE ((a.id = gestao_automacao_esperas.id_automacao) AND gestao_pode_ver(a.id_quadro)))));

drop policy if exists gestao_autom_log_sel on public.gestao_automacao_log;
create policy gestao_autom_log_sel on public.gestao_automacao_log
  as permissive for select to authenticated
  using (((EXISTS ( SELECT 1
   FROM gestao_automacoes a
  WHERE ((a.id = gestao_automacao_log.id_automacao) AND gestao_pode_ver(a.id_quadro)))) OR (EXISTS ( SELECT 1
   FROM gestao_tarefas t
  WHERE ((t.id_tarefa = gestao_automacao_log.id_tarefa) AND gestao_pode_ver(t.id_quadro))))));

drop policy if exists gestao_autom_sel on public.gestao_automacoes;
create policy gestao_autom_sel on public.gestao_automacoes
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_autom_wr on public.gestao_automacoes;
create policy gestao_autom_wr on public.gestao_automacoes
  as permissive for all to authenticated
  using (gestao_pode_configurar_q(id_quadro))
  with check (gestao_pode_configurar_q(id_quadro));

-- ----------------------------------------------------------------------------
-- AVISOS E NOTIFICAÇÕES (sino, e-mail, seguidores de coluna, preferências)
-- ----------------------------------------------------------------------------
drop policy if exists notif_del on public.gestao_notificacoes;
create policy notif_del on public.gestao_notificacoes
  as permissive for delete to authenticated
  using ((lower(destinatario) = lower((auth.jwt() ->> 'email'::text))));

drop policy if exists notif_ins on public.gestao_notificacoes;
create policy notif_ins on public.gestao_notificacoes
  as permissive for insert to authenticated
  with check (caller_pode_editar());

drop policy if exists notif_sel on public.gestao_notificacoes;
create policy notif_sel on public.gestao_notificacoes
  as permissive for select to authenticated
  using ((lower(destinatario) = lower((auth.jwt() ->> 'email'::text))));

drop policy if exists notif_upd on public.gestao_notificacoes;
create policy notif_upd on public.gestao_notificacoes
  as permissive for update to authenticated
  using ((lower(destinatario) = lower((auth.jwt() ->> 'email'::text))))
  with check ((lower(destinatario) = lower((auth.jwt() ->> 'email'::text))));

-- ----------------------------------------------------------------------------
-- SLA (prazo de atendimento)
-- ----------------------------------------------------------------------------
drop policy if exists gestao_sla_quadros_sel on public.gestao_sla_quadros;
create policy gestao_sla_quadros_sel on public.gestao_sla_quadros
  as permissive for select to authenticated
  using (gestao_pode_ver(id_quadro));

drop policy if exists gestao_sla_quadros_wr on public.gestao_sla_quadros;
create policy gestao_sla_quadros_wr on public.gestao_sla_quadros
  as permissive for all to authenticated
  using (gestao_pode_editar_q(id_quadro))
  with check (gestao_pode_editar_q(id_quadro));

-- ----------------------------------------------------------------------------
-- GOOGLE AGENDA E FOTOS
-- ----------------------------------------------------------------------------
drop policy if exists gestao_usuario_fotos_sel on public.gestao_usuario_fotos;
create policy gestao_usuario_fotos_sel on public.gestao_usuario_fotos
  as permissive for select to authenticated
  using ((gestao_papel_de(gestao_email()) IS NOT NULL));

-- ============================================================================
-- GRANTS DAS TABELAS (estado de produção; MAINTAIN do PG17 omitido)
-- ============================================================================
revoke all on table public.gestao_acesso_log from anon, authenticated, service_role;
grant all on table public.gestao_acesso_log to anon;
grant all on table public.gestao_acesso_log to authenticated;
grant all on table public.gestao_acesso_log to service_role;
revoke all on table public.gestao_acessos from anon, authenticated, service_role;
grant references, select, trigger on table public.gestao_acessos to anon;
grant references, select, trigger on table public.gestao_acessos to authenticated;
grant all on table public.gestao_acessos to service_role;
revoke all on table public.gestao_anexos from anon, authenticated, service_role;
grant all on table public.gestao_anexos to anon;
grant all on table public.gestao_anexos to authenticated;
grant all on table public.gestao_anexos to service_role;
revoke all on table public.gestao_aprovacoes from anon, authenticated, service_role;
grant select on table public.gestao_aprovacoes to authenticated;
grant all on table public.gestao_aprovacoes to service_role;
revoke all on table public.gestao_atividades from anon, authenticated, service_role;
grant all on table public.gestao_atividades to anon;
grant all on table public.gestao_atividades to authenticated;
grant all on table public.gestao_atividades to service_role;
revoke all on table public.gestao_automacao_esperas from anon, authenticated, service_role;
grant references, select, trigger, truncate on table public.gestao_automacao_esperas to anon;
grant references, select, trigger, truncate on table public.gestao_automacao_esperas to authenticated;
grant all on table public.gestao_automacao_esperas to service_role;
revoke all on table public.gestao_automacao_estado from anon, authenticated, service_role;
grant all on table public.gestao_automacao_estado to service_role;
revoke all on table public.gestao_automacao_log from anon, authenticated, service_role;
grant all on table public.gestao_automacao_log to anon;
grant all on table public.gestao_automacao_log to authenticated;
grant all on table public.gestao_automacao_log to service_role;
revoke all on table public.gestao_automacoes from anon, authenticated, service_role;
grant all on table public.gestao_automacoes to anon;
grant all on table public.gestao_automacoes to authenticated;
grant all on table public.gestao_automacoes to service_role;
revoke all on table public.gestao_aviso_preferencias from anon, authenticated, service_role;
grant all on table public.gestao_aviso_preferencias to service_role;
revoke all on table public.gestao_campos from anon, authenticated, service_role;
grant all on table public.gestao_campos to anon;
grant all on table public.gestao_campos to authenticated;
grant all on table public.gestao_campos to service_role;
revoke all on table public.gestao_checklist_itens from anon, authenticated, service_role;
grant delete, insert, select, update on table public.gestao_checklist_itens to authenticated;
grant all on table public.gestao_checklist_itens to service_role;
revoke all on table public.gestao_comentarios from anon, authenticated, service_role;
grant all on table public.gestao_comentarios to anon;
grant all on table public.gestao_comentarios to authenticated;
grant all on table public.gestao_comentarios to service_role;
revoke all on table public.gestao_dependencias from anon, authenticated, service_role;
grant all on table public.gestao_dependencias to anon;
grant all on table public.gestao_dependencias to authenticated;
grant all on table public.gestao_dependencias to service_role;
revoke all on table public.gestao_empresa_nomes from anon, authenticated, service_role;
grant all on table public.gestao_empresa_nomes to service_role;
revoke all on table public.gestao_equipe_membros from anon, authenticated, service_role;
grant select on table public.gestao_equipe_membros to authenticated;
grant all on table public.gestao_equipe_membros to service_role;
revoke all on table public.gestao_equipes from anon, authenticated, service_role;
grant select on table public.gestao_equipes to authenticated;
grant all on table public.gestao_equipes to service_role;
revoke all on table public.gestao_espacos from anon, authenticated, service_role;
grant all on table public.gestao_espacos to anon;
grant all on table public.gestao_espacos to authenticated;
grant all on table public.gestao_espacos to service_role;
revoke all on table public.gestao_etapa_avisos from anon, authenticated, service_role;
grant all on table public.gestao_etapa_avisos to service_role;
revoke all on table public.gestao_etiquetas from anon, authenticated, service_role;
grant all on table public.gestao_etiquetas to anon;
grant all on table public.gestao_etiquetas to authenticated;
grant all on table public.gestao_etiquetas to service_role;
revoke all on table public.gestao_filtros_salvos from anon, authenticated, service_role;
grant all on table public.gestao_filtros_salvos to anon;
grant all on table public.gestao_filtros_salvos to authenticated;
grant all on table public.gestao_filtros_salvos to service_role;
revoke all on table public.gestao_formularios from anon, authenticated, service_role;
grant all on table public.gestao_formularios to anon;
grant all on table public.gestao_formularios to authenticated;
grant all on table public.gestao_formularios to service_role;
revoke all on table public.gestao_google_contas from anon, authenticated, service_role;
grant all on table public.gestao_google_contas to service_role;
revoke all on table public.gestao_google_eventos from anon, authenticated, service_role;
grant all on table public.gestao_google_eventos to service_role;
revoke all on table public.gestao_google_fila from anon, authenticated, service_role;
grant all on table public.gestao_google_fila to service_role;
revoke all on table public.gestao_import_log from anon, authenticated, service_role;
grant all on table public.gestao_import_log to service_role;
revoke all on table public.gestao_lixeira from anon, authenticated, service_role;
grant all on table public.gestao_lixeira to service_role;
revoke all on table public.gestao_membros from anon, authenticated, service_role;
grant all on table public.gestao_membros to anon;
grant all on table public.gestao_membros to authenticated;
grant all on table public.gestao_membros to service_role;
revoke all on table public.gestao_notificacoes from anon, authenticated, service_role;
grant all on table public.gestao_notificacoes to anon;
grant all on table public.gestao_notificacoes to authenticated;
grant all on table public.gestao_notificacoes to service_role;
revoke all on table public.gestao_pastas from anon, authenticated, service_role;
grant all on table public.gestao_pastas to anon;
grant all on table public.gestao_pastas to authenticated;
grant all on table public.gestao_pastas to service_role;
revoke all on table public.gestao_pedidos_acesso from anon, authenticated, service_role;
grant select on table public.gestao_pedidos_acesso to authenticated;
grant all on table public.gestao_pedidos_acesso to service_role;
revoke all on table public.gestao_perfis_acesso from anon, authenticated, service_role;
grant all on table public.gestao_perfis_acesso to authenticated;
grant all on table public.gestao_perfis_acesso to service_role;
revoke all on table public.gestao_preferencias_visao from anon, authenticated, service_role;
grant all on table public.gestao_preferencias_visao to anon;
grant all on table public.gestao_preferencias_visao to authenticated;
grant all on table public.gestao_preferencias_visao to service_role;
revoke all on table public.gestao_produto_responsaveis from anon, authenticated, service_role;
grant all on table public.gestao_produto_responsaveis to authenticated;
grant all on table public.gestao_produto_responsaveis to service_role;
revoke all on table public.gestao_produtos_apelidos from anon, authenticated, service_role;
grant all on table public.gestao_produtos_apelidos to service_role;
revoke all on table public.gestao_quadros from anon, authenticated, service_role;
grant all on table public.gestao_quadros to anon;
grant all on table public.gestao_quadros to authenticated;
grant all on table public.gestao_quadros to service_role;
revoke all on table public.gestao_sla_avisos from anon, authenticated, service_role;
grant all on table public.gestao_sla_avisos to service_role;
revoke all on table public.gestao_sla_quadros from anon, authenticated, service_role;
grant delete, insert, select, update on table public.gestao_sla_quadros to authenticated;
grant all on table public.gestao_sla_quadros to service_role;
revoke all on table public.gestao_status from anon, authenticated, service_role;
grant all on table public.gestao_status to anon;
grant all on table public.gestao_status to authenticated;
grant all on table public.gestao_status to service_role;
revoke all on table public.gestao_subtarefa_modelos from anon, authenticated, service_role;
grant delete, insert, select, update on table public.gestao_subtarefa_modelos to authenticated;
grant all on table public.gestao_subtarefa_modelos to service_role;
revoke all on table public.gestao_subtarefas from anon, authenticated, service_role;
grant delete, insert, select, update on table public.gestao_subtarefas to authenticated;
grant all on table public.gestao_subtarefas to service_role;
revoke all on table public.gestao_tarefa_historico from anon, authenticated, service_role;
grant select on table public.gestao_tarefa_historico to authenticated;
grant all on table public.gestao_tarefa_historico to service_role;
revoke all on table public.gestao_tarefa_vinculados from anon, authenticated, service_role;
grant select on table public.gestao_tarefa_vinculados to authenticated;
grant all on table public.gestao_tarefa_vinculados to service_role;
revoke all on table public.gestao_tarefas from anon, authenticated, service_role;
grant all on table public.gestao_tarefas to anon;
grant all on table public.gestao_tarefas to authenticated;
grant all on table public.gestao_tarefas to service_role;
revoke all on table public.gestao_tempo from anon, authenticated, service_role;
grant all on table public.gestao_tempo to anon;
grant all on table public.gestao_tempo to authenticated;
grant all on table public.gestao_tempo to service_role;
revoke all on table public.gestao_unidades from anon, authenticated, service_role;
grant select on table public.gestao_unidades to authenticated;
grant all on table public.gestao_unidades to service_role;
revoke all on table public.gestao_usuario_fotos from anon, authenticated, service_role;
grant select on table public.gestao_usuario_fotos to authenticated;
grant all on table public.gestao_usuario_fotos to service_role;
revoke all on table public.gestao_vinculo_log from anon, authenticated, service_role;
grant select on table public.gestao_vinculo_log to authenticated;
grant all on table public.gestao_vinculo_log to service_role;

-- ============================================================================
-- GRANTS DAS FUNÇÕES (estado de produção)
-- ============================================================================
revoke all on function public.gestao_aberto_guarda_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_aberto_guarda_trg() to public;
grant execute on function public.gestao_aberto_guarda_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_acessos_efetivos(p_email text, p_id_quadro text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_acessos_efetivos(p_email text, p_id_quadro text) to authenticated, service_role;
revoke all on function public.gestao_agenda_devida(p jsonb, p_agora timestamp without time zone) from public, anon, authenticated, service_role;
grant execute on function public.gestao_agenda_devida(p jsonb, p_agora timestamp without time zone) to public;
grant execute on function public.gestao_agenda_devida(p jsonb, p_agora timestamp without time zone) to authenticated, anon, service_role;
revoke all on function public.gestao_agenda_valida(p jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_agenda_valida(p jsonb) to public;
grant execute on function public.gestao_agenda_valida(p jsonb) to authenticated, anon, service_role;
revoke all on function public.gestao_alterar_acesso(p_alvo text, p_acao gestao_acao, p_recurso_tipo gestao_recurso, p_recurso_id text, p_nivel_novo gestao_nivel, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_alterar_acesso(p_alvo text, p_acao gestao_acao, p_recurso_tipo gestao_recurso, p_recurso_id text, p_nivel_novo gestao_nivel, p_motivo text) to public;
grant execute on function public.gestao_alterar_acesso(p_alvo text, p_acao gestao_acao, p_recurso_tipo gestao_recurso, p_recurso_id text, p_nivel_novo gestao_nivel, p_motivo text) to authenticated, anon, service_role;
revoke all on function public.gestao_automacao_acao(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_acao(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb) to service_role;
revoke all on function public.gestao_automacao_acao_rodizio(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_acao_rodizio(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas) to service_role;
revoke all on function public.gestao_automacao_aplicar(p_autom gestao_automacoes, p_tarefa gestao_tarefas, p_gatilho text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_aplicar(p_autom gestao_automacoes, p_tarefa gestao_tarefas, p_gatilho text) to service_role;
revoke all on function public.gestao_automacao_aplicar(p_autom gestao_automacoes, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_aplicar(p_autom gestao_automacoes, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb) to service_role;
revoke all on function public.gestao_automacao_comentario_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_comentario_trg() to service_role;
revoke all on function public.gestao_automacao_completa(p_acao jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_completa(p_acao jsonb) to authenticated, service_role;
revoke all on function public.gestao_automacao_completa_lista(p_acoes jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_completa_lista(p_acoes jsonb) to public;
grant execute on function public.gestao_automacao_completa_lista(p_acoes jsonb) to authenticated, anon, service_role;
revoke all on function public.gestao_automacao_completa_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_completa_trg() to service_role;
revoke all on function public.gestao_automacao_cond_bate(p_cond jsonb, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_cond_bate(p_cond jsonb, p_ctx jsonb) to public;
grant execute on function public.gestao_automacao_cond_bate(p_cond jsonb, p_ctx jsonb) to authenticated, anon, service_role;
revoke all on function public.gestao_automacao_cond_teste(p_clause jsonb, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_cond_teste(p_clause jsonb, p_ctx jsonb) to public;
grant execute on function public.gestao_automacao_cond_teste(p_clause jsonb, p_ctx jsonb) to authenticated, anon, service_role;
revoke all on function public.gestao_automacao_criar_tarefa(p_autom gestao_automacoes, p_modelo jsonb, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_criar_tarefa(p_autom gestao_automacoes, p_modelo jsonb, p_ctx jsonb) to service_role;
revoke all on function public.gestao_automacao_ctx(p_tarefa gestao_tarefas, p_extra jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_ctx(p_tarefa gestao_tarefas, p_extra jsonb) to service_role;
revoke all on function public.gestao_automacao_escolher(p_autom_id uuid, p_acao jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_escolher(p_autom_id uuid, p_acao jsonb) to service_role;
revoke all on function public.gestao_automacao_evento_sst(p_evento text, p_ctx jsonb, p_chave text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_evento_sst(p_evento text, p_ctx jsonb, p_chave text) to service_role;
revoke all on function public.gestao_automacao_executar(p_autom gestao_automacoes, p_acoes jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb, p_chave text, p_nota text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_executar(p_autom gestao_automacoes, p_acoes jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb, p_chave text, p_nota text) to service_role;
revoke all on function public.gestao_automacao_executar_manual(p_id_automacao uuid, p_ids text[]) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_executar_manual(p_id_automacao uuid, p_ids text[]) to authenticated, service_role;
revoke all on function public.gestao_automacao_historico(p_id_quadro text, p_limite integer) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_historico(p_id_quadro text, p_limite integer) to authenticated, service_role;
revoke all on function public.gestao_automacao_inspecao_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_inspecao_trg() to service_role;
revoke all on function public.gestao_automacao_nas_subtarefas(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_nas_subtarefas(p_autom gestao_automacoes, p_acao jsonb, p_tarefa gestao_tarefas, p_gatilho text, p_ctx jsonb) to service_role;
revoke all on function public.gestao_automacao_prazos() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_prazos() to service_role;
revoke all on function public.gestao_automacao_regra_completa(p_gatilho text, p_condicao jsonb, p_acoes jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_regra_completa(p_gatilho text, p_condicao jsonb, p_acoes jsonb) to public;
grant execute on function public.gestao_automacao_regra_completa(p_gatilho text, p_condicao jsonb, p_acoes jsonb) to authenticated, anon, service_role;
revoke all on function public.gestao_automacao_relogio() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_relogio() to service_role;
revoke all on function public.gestao_automacao_resp_lista(p_acao jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_resp_lista(p_acao jsonb) to authenticated, service_role;
revoke all on function public.gestao_automacao_run(p_id_tarefa text, p_gatilho text, p_de text, p_para text, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_run(p_id_tarefa text, p_gatilho text, p_de text, p_para text, p_ctx jsonb) to service_role;
revoke all on function public.gestao_automacao_sub_varias(p_sub text, p_acao jsonb, p_tarefa gestao_tarefas, p_txt text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_sub_varias(p_sub text, p_acao jsonb, p_tarefa gestao_tarefas, p_txt text) to authenticated, service_role;
revoke all on function public.gestao_automacao_texto(p_tpl text, p_tarefa gestao_tarefas, p_ctx jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_texto(p_tpl text, p_tarefa gestao_tarefas, p_ctx jsonb) to service_role;
revoke all on function public.gestao_automacao_tick() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_tick() to public;
grant execute on function public.gestao_automacao_tick() to authenticated, anon, service_role;
revoke all on function public.gestao_automacao_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_trg() to service_role;
revoke all on function public.gestao_automacao_vencimentos() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_vencimentos() to service_role;
revoke all on function public.gestao_automacao_vinculo_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacao_vinculo_trg() to service_role;
revoke all on function public.gestao_automacoes_pausadas_avisar() from public, anon, authenticated, service_role;
grant execute on function public.gestao_automacoes_pausadas_avisar() to service_role;
revoke all on function public.gestao_avisar(p_dest text, p_tipo text, p_titulo text, p_id_tarefa text, p_id_quadro text, p_ator text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_avisar(p_dest text, p_tipo text, p_titulo text, p_id_tarefa text, p_id_quadro text, p_ator text) to service_role;
revoke all on function public.gestao_aviso_comentario_atribuido_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_comentario_atribuido_trg() to service_role;
revoke all on function public.gestao_aviso_comentario_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_comentario_trg() to service_role;
revoke all on function public.gestao_aviso_email_concluir(p_id uuid, p_ok boolean, p_erro text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_email_concluir(p_id uuid, p_ok boolean, p_erro text) to service_role;
revoke all on function public.gestao_aviso_email_reservar(p_limite integer) from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_email_reservar(p_limite integer) to service_role;
revoke all on function public.gestao_aviso_quadro_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_quadro_trg() to service_role;
revoke all on function public.gestao_aviso_status_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_status_trg() to service_role;
revoke all on function public.gestao_aviso_subtarefa_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_subtarefa_trg() to service_role;
revoke all on function public.gestao_aviso_vinculo_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_aviso_vinculo_trg() to service_role;
revoke all on function public.gestao_campos_de_origem(p_id_tarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_campos_de_origem(p_id_tarefa text) to authenticated, service_role;
revoke all on function public.gestao_checklist_item_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_checklist_item_trg() to public;
grant execute on function public.gestao_checklist_item_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_colaboradores_visiveis() from public, anon, authenticated, service_role;
grant execute on function public.gestao_colaboradores_visiveis() to authenticated, service_role;
revoke all on function public.gestao_comentario_resolver(p_id text, p_resolvido boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_comentario_resolver(p_id text, p_resolvido boolean) to authenticated, service_role;
revoke all on function public.gestao_cron_diario() from public, anon, authenticated, service_role;
grant execute on function public.gestao_cron_diario() to service_role;
revoke all on function public.gestao_data_br(p date) from public, anon, authenticated, service_role;
grant execute on function public.gestao_data_br(p date) to public;
grant execute on function public.gestao_data_br(p date) to authenticated, anon, service_role;
revoke all on function public.gestao_decidir_aprovacao(p_id uuid, p_decisao text, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_decidir_aprovacao(p_id uuid, p_decisao text, p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_decidir_pedido(p_id uuid, p_aprovar boolean, p_id_equipe uuid, p_nivel gestao_nivel, p_resposta text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_decidir_pedido(p_id uuid, p_aprovar boolean, p_id_equipe uuid, p_nivel gestao_nivel, p_resposta text) to authenticated, service_role;
revoke all on function public.gestao_definir_aberto(p_recurso_tipo text, p_recurso_id text, p_nivel gestao_nivel, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_definir_aberto(p_recurso_tipo text, p_recurso_id text, p_nivel gestao_nivel, p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_definir_membro(p_alvo text, p_papel gestao_papel, p_ativo boolean, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_definir_membro(p_alvo text, p_papel gestao_papel, p_ativo boolean, p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_definir_unidades(p_alvo text, p_unidades text[], p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_definir_unidades(p_alvo text, p_unidades text[], p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_dep_no_cycle() from public, anon, authenticated, service_role;
grant execute on function public.gestao_dep_no_cycle() to public;
grant execute on function public.gestao_dep_no_cycle() to authenticated, anon, service_role;
revoke all on function public.gestao_desvincular(p_id_tarefa text, p_email text, p_tipo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_desvincular(p_id_tarefa text, p_email text, p_tipo text) to authenticated, service_role;
revoke all on function public.gestao_eh_gestor(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_eh_gestor(p_email text) to public;
grant execute on function public.gestao_eh_gestor(p_email text) to authenticated, anon, service_role;
revoke all on function public.gestao_email() from public, anon, authenticated, service_role;
grant execute on function public.gestao_email() to public;
grant execute on function public.gestao_email() to authenticated, anon, service_role;
revoke all on function public.gestao_email_ou_nulo() from public, anon, authenticated, service_role;
grant execute on function public.gestao_email_ou_nulo() to public;
grant execute on function public.gestao_email_ou_nulo() to authenticated, anon, service_role;
revoke all on function public.gestao_empresa_nomes_atualizar(p_forcar boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_empresa_nomes_atualizar(p_forcar boolean) to service_role;
revoke all on function public.gestao_empresa_sugerida(p_id_tarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_empresa_sugerida(p_id_tarefa text) to authenticated, service_role;
revoke all on function public.gestao_equipe_alterar_acesso(p_id_equipe uuid, p_recurso_tipo gestao_recurso, p_recurso_id text, p_nivel gestao_nivel, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipe_alterar_acesso(p_id_equipe uuid, p_recurso_tipo gestao_recurso, p_recurso_id text, p_nivel gestao_nivel, p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_equipe_da_lista(p_id_quadro text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipe_da_lista(p_id_quadro text) to authenticated, service_role;
revoke all on function public.gestao_equipe_definir_membro(p_id_equipe uuid, p_email text, p_papel text, p_ativo boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipe_definir_membro(p_id_equipe uuid, p_email text, p_papel text, p_ativo boolean) to authenticated, service_role;
revoke all on function public.gestao_equipe_definir_nivel(p_id_equipe uuid, p_email text, p_nivel gestao_nivel, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipe_definir_nivel(p_id_equipe uuid, p_email text, p_nivel gestao_nivel, p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_equipe_definir_padrao(p_id_equipe uuid, p_nivel gestao_nivel, p_aplicar boolean, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipe_definir_padrao(p_id_equipe uuid, p_nivel gestao_nivel, p_aplicar boolean, p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_equipe_excluir(p_id uuid) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipe_excluir(p_id uuid) to authenticated, service_role;
revoke all on function public.gestao_equipe_salvar(p_id uuid, p_nome text, p_descricao text, p_ativo boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipe_salvar(p_id uuid, p_nome text, p_descricao text, p_ativo boolean) to authenticated, service_role;
revoke all on function public.gestao_equipes_de(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipes_de(p_email text) to authenticated, service_role;
revoke all on function public.gestao_equipes_supervisionadas(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_equipes_supervisionadas(p_email text) to authenticated, service_role;
revoke all on function public.gestao_etapa_aviso_alternar(p_id_quadro text, p_slug text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_etapa_aviso_alternar(p_id_quadro text, p_slug text) to authenticated, service_role;
revoke all on function public.gestao_etapas_avisadas(p_id_quadro text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_etapas_avisadas(p_id_quadro text) to authenticated, service_role;
revoke all on function public.gestao_google_aplicar_inbound(p_id_tarefa text, p_prazo date, p_data_inicio date, p_etag text, p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_aplicar_inbound(p_id_tarefa text, p_prazo date, p_data_inicio date, p_etag text, p_email text) to service_role;
revoke all on function public.gestao_google_aplicar_inbound(p_id_tarefa text, p_prazo date, p_data_inicio date, p_hora_inicio time without time zone, p_hora_fim time without time zone, p_etag text, p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_aplicar_inbound(p_id_tarefa text, p_prazo date, p_data_inicio date, p_hora_inicio time without time zone, p_hora_fim time without time zone, p_etag text, p_email text) to service_role;
revoke all on function public.gestao_google_enfileirar_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_enfileirar_trg() to service_role;
revoke all on function public.gestao_google_enfileirar_usuario(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_enfileirar_usuario(p_email text) to service_role;
revoke all on function public.gestao_google_excluir_inbound(p_id_tarefa text, p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_excluir_inbound(p_id_tarefa text, p_email text) to service_role;
revoke all on function public.gestao_google_ler_token(p_email text, p_enc_key text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_ler_token(p_email text, p_enc_key text) to service_role;
revoke all on function public.gestao_google_registrar_watch(p_email text, p_channel_id text, p_channel_token text, p_expira timestamp with time zone) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_registrar_watch(p_email text, p_channel_id text, p_channel_token text, p_expira timestamp with time zone) to service_role;
revoke all on function public.gestao_google_remover_conta(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_remover_conta(p_email text) to service_role;
revoke all on function public.gestao_google_salvar_conta(p_email text, p_refresh_token text, p_enc_key text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_salvar_conta(p_email text, p_refresh_token text, p_enc_key text) to service_role;
revoke all on function public.gestao_google_salvar_sync_token(p_email text, p_token text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_salvar_sync_token(p_email text, p_token text) to service_role;
revoke all on function public.gestao_google_sincronizar_convidados(p_id_tarefa text, p_email text, p_convidados text[]) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_sincronizar_convidados(p_id_tarefa text, p_email text, p_convidados text[]) to service_role;
revoke all on function public.gestao_google_soltar_eventos(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_soltar_eventos(p_email text) to service_role;
revoke all on function public.gestao_google_status(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_status(p_email text) to service_role;
revoke all on function public.gestao_google_tarefa_do_evento(p_email text, p_event_id text, p_etag text, p_titulo text, p_descricao text, p_prazo date, p_data_inicio date, p_hora_inicio time without time zone, p_hora_fim time without time zone) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_tarefa_do_evento(p_email text, p_event_id text, p_etag text, p_titulo text, p_descricao text, p_prazo date, p_data_inicio date, p_hora_inicio time without time zone, p_hora_fim time without time zone) to service_role;
revoke all on function public.gestao_google_ve_tarefa(p_email text, p_id_tarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_google_ve_tarefa(p_email text, p_id_tarefa text) to service_role;
revoke all on function public.gestao_listas_sem_acesso() from public, anon, authenticated, service_role;
grant execute on function public.gestao_listas_sem_acesso() to authenticated, service_role;
revoke all on function public.gestao_lixeira_com_ref(p_linhas jsonb, p_col text, p_tabela text, p_pk text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_com_ref(p_linhas jsonb, p_col text, p_tabela text, p_pk text) to service_role;
revoke all on function public.gestao_lixeira_devolver_tarefas(p jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_devolver_tarefas(p jsonb) to service_role;
revoke all on function public.gestao_lixeira_email() from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_email() to service_role;
revoke all on function public.gestao_lixeira_gatilhos(p_ligar boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_gatilhos(p_ligar boolean) to service_role;
revoke all on function public.gestao_lixeira_inserir(p_tabela text, p_linhas jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_inserir(p_tabela text, p_linhas jsonb) to service_role;
revoke all on function public.gestao_lixeira_limpar() from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_limpar() to service_role;
revoke all on function public.gestao_lixeira_linhas(p_tabela text, p_coluna text, p_ids text[], p_coluna2 text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_linhas(p_tabela text, p_coluna text, p_ids text[], p_coluna2 text) to service_role;
revoke all on function public.gestao_lixeira_listar() from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_listar() to authenticated, service_role;
revoke all on function public.gestao_lixeira_quadro_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_quadro_trg() to service_role;
revoke all on function public.gestao_lixeira_restaurar(p_id uuid) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_restaurar(p_id uuid) to authenticated, service_role;
revoke all on function public.gestao_lixeira_retrato_tarefas(p_ids text[]) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_retrato_tarefas(p_ids text[]) to service_role;
revoke all on function public.gestao_lixeira_sem_ref(p_linhas jsonb, p_col text, p_tabela text, p_pk text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_sem_ref(p_linhas jsonb, p_col text, p_tabela text, p_pk text) to service_role;
revoke all on function public.gestao_lixeira_tarefa_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_tarefa_trg() to service_role;
revoke all on function public.gestao_lixeira_ve(p_excluida_por text, p_restrita boolean, p_pessoas text[]) from public, anon, authenticated, service_role;
grant execute on function public.gestao_lixeira_ve(p_excluida_por text, p_restrita boolean, p_pessoas text[]) to service_role;
revoke all on function public.gestao_mencionados(p_texto text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_mencionados(p_texto text) to authenticated, anon, service_role;
revoke all on function public.gestao_meu_nivel(p_recurso_tipo gestao_recurso, p_recurso_id text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_meu_nivel(p_recurso_tipo gestao_recurso, p_recurso_id text) to public;
grant execute on function public.gestao_meu_nivel(p_recurso_tipo gestao_recurso, p_recurso_id text) to authenticated, anon, service_role;
revoke all on function public.gestao_meu_papel() from public, anon, authenticated, service_role;
grant execute on function public.gestao_meu_papel() to public;
grant execute on function public.gestao_meu_papel() to authenticated, anon, service_role;
revoke all on function public.gestao_meu_quadro() from public, anon, authenticated, service_role;
grant execute on function public.gestao_meu_quadro() to authenticated, service_role;
revoke all on function public.gestao_meu_quadro_dono_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_meu_quadro_dono_trg() to service_role;
revoke all on function public.gestao_minhas_preferencias_aviso() from public, anon, authenticated, service_role;
grant execute on function public.gestao_minhas_preferencias_aviso() to authenticated, service_role;
revoke all on function public.gestao_minhas_tarefas() from public, anon, authenticated, service_role;
grant execute on function public.gestao_minhas_tarefas() to authenticated, service_role;
revoke all on function public.gestao_modelo_tarefa_valido(p jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_modelo_tarefa_valido(p jsonb) to public;
grant execute on function public.gestao_modelo_tarefa_valido(p jsonb) to authenticated, anon, service_role;
revoke all on function public.gestao_mover_forcando_requisito(p_id_tarefa text, p_status text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_mover_forcando_requisito(p_id_tarefa text, p_status text) to authenticated, service_role;
revoke all on function public.gestao_nivel_menor(a gestao_nivel, b gestao_nivel) from public, anon, authenticated, service_role;
grant execute on function public.gestao_nivel_menor(a gestao_nivel, b gestao_nivel) to authenticated, service_role;
revoke all on function public.gestao_nivel_ord(n gestao_nivel) from public, anon, authenticated, service_role;
grant execute on function public.gestao_nivel_ord(n gestao_nivel) to public;
grant execute on function public.gestao_nivel_ord(n gestao_nivel) to authenticated, anon, service_role;
revoke all on function public.gestao_nivel_ve_todas(n gestao_nivel) from public, anon, authenticated, service_role;
grant execute on function public.gestao_nivel_ve_todas(n gestao_nivel) to authenticated, service_role;
revoke all on function public.gestao_norm_nome(p text, p_sufixo boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_norm_nome(p text, p_sufixo boolean) to public;
grant execute on function public.gestao_norm_nome(p text, p_sufixo boolean) to authenticated, anon, service_role;
revoke all on function public.gestao_norm_unidade(p text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_norm_unidade(p text) to public;
grant execute on function public.gestao_norm_unidade(p text) to authenticated, anon, service_role;
revoke all on function public.gestao_notificacao_preferencia_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_notificacao_preferencia_trg() to public;
grant execute on function public.gestao_notificacao_preferencia_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_papel_de(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_papel_de(p_email text) to public;
grant execute on function public.gestao_papel_de(p_email text) to authenticated, anon, service_role;
revoke all on function public.gestao_pedir_acesso(p_id_quadro text, p_mensagem text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_pedir_acesso(p_id_quadro text, p_mensagem text) to authenticated, service_role;
revoke all on function public.gestao_pessoas_do_quadro(p_id_quadro text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_pessoas_do_quadro(p_id_quadro text) to authenticated, service_role;
revoke all on function public.gestao_pode_configurar_q(p text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_pode_configurar_q(p text) to authenticated, service_role;
revoke all on function public.gestao_pode_editar_q(p text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_pode_editar_q(p text) to public;
grant execute on function public.gestao_pode_editar_q(p text) to authenticated, anon, service_role;
revoke all on function public.gestao_pode_ver(p text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_pode_ver(p text) to public;
grant execute on function public.gestao_pode_ver(p text) to authenticated, anon, service_role;
revoke all on function public.gestao_produto_criar(p_nome text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produto_criar(p_nome text) to authenticated, service_role;
revoke all on function public.gestao_produto_excluir(p_nome text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produto_excluir(p_nome text) to authenticated, service_role;
revoke all on function public.gestao_produto_nome(p text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produto_nome(p text) to authenticated, service_role;
revoke all on function public.gestao_produto_renomear(p_de text, p_para text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produto_renomear(p_de text, p_para text) to authenticated, service_role;
revoke all on function public.gestao_produto_trocar_condicao(p jsonb, p_de text, p_para text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produto_trocar_condicao(p jsonb, p_de text, p_para text) to authenticated, service_role;
revoke all on function public.gestao_produto_trocar_lista(p jsonb, p_de text, p_para text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produto_trocar_lista(p jsonb, p_de text, p_para text) to authenticated, service_role;
revoke all on function public.gestao_produtos_apelido_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_apelido_trg() to service_role;
revoke all on function public.gestao_produtos_arr(p jsonb) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_arr(p jsonb) to authenticated, service_role;
revoke all on function public.gestao_produtos_catalogo() from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_catalogo() to authenticated, service_role;
revoke all on function public.gestao_produtos_formularios_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_formularios_trg() to service_role;
revoke all on function public.gestao_produtos_gestor() from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_gestor() to service_role;
revoke all on function public.gestao_produtos_listar() from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_listar() to authenticated, service_role;
revoke all on function public.gestao_produtos_norm(p text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_norm(p text) to authenticated, service_role;
revoke all on function public.gestao_produtos_nos_formularios(p_modo text, p_de text, p_para text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_produtos_nos_formularios(p_modo text, p_de text, p_para text) to service_role;
revoke all on function public.gestao_quadro_pessoal_de(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_quadro_pessoal_de(p_email text) to authenticated, service_role;
revoke all on function public.gestao_quadros_protege_dono() from public, anon, authenticated, service_role;
grant execute on function public.gestao_quadros_protege_dono() to public;
grant execute on function public.gestao_quadros_protege_dono() to authenticated, anon, service_role;
revoke all on function public.gestao_requisitos_etapa_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_requisitos_etapa_trg() to service_role;
revoke all on function public.gestao_requisitos_faltando(p_id_tarefa text, p_quadro text, p_status text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_requisitos_faltando(p_id_tarefa text, p_quadro text, p_status text) to authenticated, service_role;
revoke all on function public.gestao_resolver_nivel(p_email text, p_recurso_tipo gestao_recurso, p_recurso_id text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_resolver_nivel(p_email text, p_recurso_tipo gestao_recurso, p_recurso_id text) to public;
grant execute on function public.gestao_resolver_nivel(p_email text, p_recurso_tipo gestao_recurso, p_recurso_id text) to authenticated, anon, service_role;
revoke all on function public.gestao_rotina_diaria() from public, anon, authenticated, service_role;
grant execute on function public.gestao_rotina_diaria() to service_role;
revoke all on function public.gestao_salvar_foto(p_email text, p_foto_url text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_salvar_foto(p_email text, p_foto_url text) to service_role;
revoke all on function public.gestao_salvar_preferencias_aviso(p_painel boolean, p_email boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_salvar_preferencias_aviso(p_painel boolean, p_email boolean) to authenticated, service_role;
revoke all on function public.gestao_seed_status() from public, anon, authenticated, service_role;
grant execute on function public.gestao_seed_status() to public;
grant execute on function public.gestao_seed_status() to authenticated, anon, service_role;
revoke all on function public.gestao_sla_avisar() from public, anon, authenticated, service_role;
grant execute on function public.gestao_sla_avisar() to service_role;
revoke all on function public.gestao_sla_calcular(p_id_tarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_sla_calcular(p_id_tarefa text) to service_role;
revoke all on function public.gestao_sla_quadro_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_sla_quadro_trg() to public;
grant execute on function public.gestao_sla_quadro_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_sla_somar(p_inicio timestamp with time zone, p_minutos integer, p_hi time without time zone, p_hf time without time zone, p_dias integer[]) from public, anon, authenticated, service_role;
grant execute on function public.gestao_sla_somar(p_inicio timestamp with time zone, p_minutos integer, p_hi time without time zone, p_hf time without time zone, p_dias integer[]) to authenticated, service_role;
revoke all on function public.gestao_sla_tarefas(p_id_quadro text, p_ids text[]) from public, anon, authenticated, service_role;
grant execute on function public.gestao_sla_tarefas(p_id_quadro text, p_ids text[]) to authenticated, service_role;
revoke all on function public.gestao_somar_dias(p_base date, p_dias integer, p_uteis boolean) from public, anon, authenticated, service_role;
grant execute on function public.gestao_somar_dias(p_base date, p_dias integer, p_uteis boolean) to public;
grant execute on function public.gestao_somar_dias(p_base date, p_dias integer, p_uteis boolean) to authenticated, anon, service_role;
revoke all on function public.gestao_sst_ctx_inspecao(p_id_inspecao text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_sst_ctx_inspecao(p_id_inspecao text) to service_role;
revoke all on function public.gestao_status_para_feito(p_id_quadro text, p_feito boolean, p_atual text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_status_para_feito(p_id_quadro text, p_feito boolean, p_atual text) to service_role;
revoke all on function public.gestao_subtarefa_abrir(p_id_subtarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_abrir(p_id_subtarefa text) to authenticated, service_role;
revoke all on function public.gestao_subtarefa_abrir_automacao(p_id_subtarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_abrir_automacao(p_id_subtarefa text) to service_role;
revoke all on function public.gestao_subtarefa_autom_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_autom_trg() to public;
grant execute on function public.gestao_subtarefa_autom_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_subtarefa_ctx(p_sub gestao_subtarefas, p_resp text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_ctx(p_sub gestao_subtarefas, p_resp text) to public;
grant execute on function public.gestao_subtarefa_ctx(p_sub gestao_subtarefas, p_resp text) to authenticated, anon, service_role;
revoke all on function public.gestao_subtarefa_espelho_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_espelho_trg() to public;
grant execute on function public.gestao_subtarefa_espelho_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_subtarefa_eventos_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_eventos_trg() to public;
grant execute on function public.gestao_subtarefa_eventos_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_subtarefa_resp_janela_vale_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_resp_janela_vale_trg() to service_role;
revoke all on function public.gestao_subtarefa_segue_mae_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_segue_mae_trg() to service_role;
revoke all on function public.gestao_subtarefa_sync_filha_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_subtarefa_sync_filha_trg() to service_role;
revoke all on function public.gestao_sugerir_responsaveis(p_id_quadro text, p_texto text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_sugerir_responsaveis(p_id_quadro text, p_texto text) to authenticated, service_role;
revoke all on function public.gestao_supervisiona(p_sup text, p_alvo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_supervisiona(p_sup text, p_alvo text) to service_role;
revoke all on function public.gestao_tarefa_empresa_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_tarefa_empresa_trg() to service_role;
revoke all on function public.gestao_tarefa_historico_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_tarefa_historico_trg() to public;
grant execute on function public.gestao_tarefa_historico_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_tarefa_sync_subtarefa_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_tarefa_sync_subtarefa_trg() to service_role;
revoke all on function public.gestao_tarefa_ultima_atividade(p_tarefa gestao_tarefas) from public, anon, authenticated, service_role;
grant execute on function public.gestao_tarefa_ultima_atividade(p_tarefa gestao_tarefas) to service_role;
revoke all on function public.gestao_tarefa_unidade_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_tarefa_unidade_trg() to public;
grant execute on function public.gestao_tarefa_unidade_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_tarefas_da_empresa(p_id_empresa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_tarefas_da_empresa(p_id_empresa text) to authenticated, service_role;
revoke all on function public.gestao_tarefas_parecidas(p_id_quadro text, p_texto text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_tarefas_parecidas(p_id_quadro text, p_texto text) to authenticated, service_role;
revoke all on function public.gestao_transferir_tarefas(p_de text, p_para text, p_motivo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_transferir_tarefas(p_de text, p_para text, p_motivo text) to authenticated, service_role;
revoke all on function public.gestao_unidade_de_etiquetas(p_etiquetas text[]) from public, anon, authenticated, service_role;
grant execute on function public.gestao_unidade_de_etiquetas(p_etiquetas text[]) to public;
grant execute on function public.gestao_unidade_de_etiquetas(p_etiquetas text[]) to authenticated, anon, service_role;
revoke all on function public.gestao_unidade_nova_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_unidade_nova_trg() to service_role;
revoke all on function public.gestao_unidade_ok(p_email text, p_id_tarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_unidade_ok(p_email text, p_id_tarefa text) to authenticated, service_role;
revoke all on function public.gestao_ve_tarefa(p_id_tarefa text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_ve_tarefa(p_id_tarefa text) to public;
grant execute on function public.gestao_ve_tarefa(p_id_tarefa text) to authenticated, anon, service_role;
revoke all on function public.gestao_ve_todos_colaboradores(p_email text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_ve_todos_colaboradores(p_email text) to authenticated, service_role;
revoke all on function public.gestao_vincular(p_id_tarefa text, p_email text, p_tipo text) from public, anon, authenticated, service_role;
grant execute on function public.gestao_vincular(p_id_tarefa text, p_email text, p_tipo text) to authenticated, service_role;
revoke all on function public.gestao_vinculo_espelho_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_vinculo_espelho_trg() to public;
grant execute on function public.gestao_vinculo_espelho_trg() to authenticated, anon, service_role;
revoke all on function public.gestao_vinculo_sync_subtarefa_trg() from public, anon, authenticated, service_role;
grant execute on function public.gestao_vinculo_sync_subtarefa_trg() to service_role;

-- ============================================================================
-- STORAGE (bucket anexos, pasta gestao/)
-- ============================================================================
insert into storage.buckets (id, name, public) values ('anexos', 'anexos', true) on conflict (id) do nothing;

drop policy if exists gestao_anexos_storage_del on storage.objects;
create policy gestao_anexos_storage_del on storage.objects
  as permissive for delete to authenticated
  using (((bucket_id = 'anexos'::text) AND (name ~~ 'gestao/%'::text) AND caller_pode_editar()));

drop policy if exists gestao_anexos_storage_ins on storage.objects;
create policy gestao_anexos_storage_ins on storage.objects
  as permissive for insert to authenticated
  with check (((bucket_id = 'anexos'::text) AND (name ~~ 'gestao/%'::text) AND caller_pode_editar()));

drop policy if exists gestao_anexos_storage_sel on storage.objects;
create policy gestao_anexos_storage_sel on storage.objects
  as permissive for select to authenticated
  using (((bucket_id = 'anexos'::text) AND (name ~~ 'gestao/%'::text)));

drop policy if exists gestao_anexos_storage_upd on storage.objects;
create policy gestao_anexos_storage_upd on storage.objects
  as permissive for update to authenticated
  using (((bucket_id = 'anexos'::text) AND (name ~~ 'gestao/%'::text) AND caller_pode_editar()));

-- ============================================================================
-- PG_CRON (horários em UTC: 10:05 UTC = 07:05 em Brasília)
-- ============================================================================
select cron.schedule('gestao-automacao-relogio', '*/10 * * * *', $cron$select public.gestao_automacao_relogio()$cron$);
select cron.schedule('gestao-automacoes-pausadas', '*/5 * * * *', $cron$select public.gestao_automacoes_pausadas_avisar()$cron$);
select cron.schedule('gestao-diario', '5 10 * * *', $cron$select public.gestao_rotina_diaria()$cron$);
select cron.schedule('gestao-lixeira-limpar', '17 3 * * *', $cron$select public.gestao_lixeira_limpar()$cron$);

-- fim do script

-- ============================================================================
-- 5. Ajustes do Painel depois do script
-- ============================================================================
set check_function_bodies = off;

-- SST do JCN não existe aqui: as duas funções ficam inertes (nunca leem inspeções/extintores).
create or replace function public.gestao_automacao_vencimentos() returns integer
language sql security definer set search_path = public as $$ select 0 $$;
create or replace function public.gestao_sst_ctx_inspecao(p_id_inspecao text) returns jsonb
language sql stable security definer set search_path = public as $$ select '{}'::jsonb $$;

-- Ids uuid sem valor padrão (a spec veio sem alguns): todos ganham gen_random_uuid().
do $$ declare r record; begin
  for r in select c.table_name from information_schema.columns c
             join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name and t.table_type = 'BASE TABLE'
            where c.table_schema = 'public' and c.table_name like 'gestao%' and c.column_name = 'id'
              and c.data_type = 'uuid' and c.column_default is null loop
    execute format('alter table public.%I alter column id set default gen_random_uuid()', r.table_name);
  end loop;
end $$;

-- Leitura dos anexos da Gestão no Storage: só a equipe (no Painel, "authenticated" inclui o portal do cliente).
drop policy if exists gestao_anexos_storage_sel on storage.objects;
create policy gestao_anexos_storage_sel on storage.objects
  as permissive for select to authenticated
  using (((bucket_id = 'anexos'::text) AND (name ~~ 'gestao/%'::text) AND public.caller_pode_editar()));

-- A automação que já existia passa para a lista de ações.
update public.gestao_automacoes
   set acoes = jsonb_build_array(acao)
 where jsonb_array_length(coalesce(acoes, '[]'::jsonb)) = 0 and coalesce(acao->>'tipo', '') <> '';

-- Dono da Gestão: cadastrado à parte, direto no banco (e-mail não vai para o repositório):
--   insert into public.gestao_membros (usuario_email, papel) values ('<email-em-minusculas>', 'owner');

-- ============================================================================
-- 6. Conferência automática: se algo não bater, NADA desta migration fica gravado
-- ============================================================================
do $$
declare v_tab int; v_fun int; v_pol int; v_velhas int; v_trg int; v_tar int; v_aut int; v_log int;
begin
  select count(*) into v_tab from information_schema.tables where table_schema = 'public' and table_name like 'gestao%' and table_type = 'BASE TABLE';
  select count(*) into v_fun from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'gestao%';
  select count(*) into v_pol from pg_policies where schemaname = 'public' and tablename like 'gestao%';
  select count(*) into v_velhas from pg_policies where (schemaname = 'public' and tablename like 'gestao%' and policyname ~ '_(select|write|insert|delete|own|update_own)$')
                                                  or (schemaname = 'storage' and policyname in ('gestao_anexos_delete','gestao_anexos_read','gestao_anexos_write'));
  select count(*) into v_trg from pg_trigger where not tgisinternal and tgrelid::regclass::text like 'gestao%';
  select count(*) into v_tar from public.gestao_tarefas;
  select count(*) into v_aut from public.gestao_automacoes;
  select count(*) into v_log from public.gestao_automacao_log;
  raise notice 'Gestao: % tabelas, % funcoes, % politicas, % gatilhos, % tarefas', v_tab, v_fun, v_pol, v_trg, v_tar;
  if v_tab <> 47 then raise exception 'conferencia: esperava 47 tabelas gestao_*, achei %', v_tab; end if;
  if v_fun < 183 then raise exception 'conferencia: esperava 183+ funcoes gestao_*, achei %', v_fun; end if;
  if v_pol <> 64 then raise exception 'conferencia: esperava 64 politicas, achei %', v_pol; end if;
  if v_velhas > 0 then raise exception 'conferencia: sobraram % politicas antigas', v_velhas; end if;
  if v_trg < 30 then raise exception 'conferencia: poucos gatilhos (%)', v_trg; end if;
  if v_tar <> (select count(*) from bkp_gestao_20261206.gestao_tarefas) then raise exception 'conferencia: tarefas % <> backup', v_tar; end if;
  if v_aut <> (select count(*) from bkp_gestao_20261206.gestao_automacoes) then raise exception 'conferencia: automacoes <> backup'; end if;
  if v_log < (select count(*) from bkp_gestao_20261206.gestao_automacao_log) then raise exception 'conferencia: log de automacoes perdeu linhas'; end if;
end $$;

commit;
