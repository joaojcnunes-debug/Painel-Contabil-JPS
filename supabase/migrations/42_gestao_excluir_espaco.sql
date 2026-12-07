-- 42 — Gestão: excluir espaço de uma vez e restaurar lista de espaço já excluído (07/12/2026).
--
-- Não cria nem altera tabela.
-- 1) gestao_excluir_espaco(p_id): exclui o espaço COM as listas dentro, numa transação só:
--    - quem chama precisa poder editar a Gestão (caller_pode_editar) e ser gestor de CADA lista do espaço
--      (gestao_pode_editar_q) — inclusive as restritas que não aparecem para ela. Se faltar uma, nada é excluído;
--    - cada lista vai para a Lixeira pelo gatilho de sempre (zz_gestao_lixeira), com tarefas, status, campos etc.;
--    - as pastas do espaço saem junto (FK em cascata; pasta não tem Lixeira, a lista restaurada volta sem pasta).
--    Antes, apagar o espaço direto deixaria listas escondidas sem espaço (FK "set null") — sumiam da barra.
-- 2) gestao_lixeira_restaurar: lista cujo espaço não existe mais volta no espaço "Restaurados" (criado na hora se
--    preciso). Antes voltava sem espaço e não aparecia em lugar nenhum. Quadro pessoal ("Meu Quadro", dono_email
--    preenchido) continua sem espaço, como é dele.
-- Desfazer: 42_gestao_excluir_espaco_rollback.sql

create or replace function public.gestao_excluir_espaco(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
  v_bloq int;
  v_n int;
begin
  if not public.caller_pode_editar() then
    raise exception 'Você não tem permissão para excluir espaços.' using errcode = '42501';
  end if;
  select nome into v_nome from public.gestao_espacos where id = p_id for update;
  if not found then raise exception 'Este espaço não existe mais.'; end if;

  select count(*) into v_bloq from public.gestao_quadros q
   where q.id_espaco = p_id and not public.gestao_pode_editar_q(q.id_quadro);
  if v_bloq > 0 then
    raise exception 'Não dá para excluir o espaço "%": % lista(s) dele só podem ser excluídas pelo gestor delas. Peça ao gestor, ou mova essas listas para outro espaço.', v_nome, v_bloq
      using errcode = '42501';
  end if;

  select count(*) into v_n from public.gestao_quadros where id_espaco = p_id;
  delete from public.gestao_quadros where id_espaco = p_id;   -- cada uma vai para a Lixeira (gatilho)
  delete from public.gestao_espacos where id = p_id;          -- pastas em cascata
  return jsonb_build_object('espaco', v_nome, 'listas', v_n);
end $$;

revoke all on function public.gestao_excluir_espaco(uuid) from public, anon;
grant execute on function public.gestao_excluir_espaco(uuid) to authenticated, service_role;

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
  v_esp uuid;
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
    -- 42: o espaço da lista foi excluído — ela volta no espaço "Restaurados" (sem espaço não aparece na barra).
    -- Quadro pessoal (dono_email) fica sem espaço, como sempre foi.
    if exists (select 1 from public.gestao_quadros q where q.id_quadro = e.id_quadro and q.id_espaco is null and q.dono_email is null) then
      select s.id into v_esp from public.gestao_espacos s where s.nome = 'Restaurados' order by s.created_at limit 1;
      if v_esp is null then
        insert into public.gestao_espacos (nome, cor) values ('Restaurados', '#A88440') returning id into v_esp;
      end if;
      update public.gestao_quadros q set id_espaco = v_esp where q.id_quadro = e.id_quadro;
    end if;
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
  return jsonb_build_object('tipo', e.tipo, 'id_item', e.id_item, 'id_quadro', e.id_quadro, 'titulo', e.titulo, 'tarefas', cardinality(v_ids),
                            'em_restaurados', v_esp is not null);
end $function$;
