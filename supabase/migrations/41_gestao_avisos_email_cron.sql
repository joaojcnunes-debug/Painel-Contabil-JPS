-- 41 — Gestão (Etapa 4): avisos por e-mail e prazo de atendimento no relógio do banco.
--
-- Não cria nem altera tabela. Duas partes:
--
-- PARTE A (inofensiva sozinha; pode ir antes, para o teste do e-mail):
--   - segredo "gestao_avisos_token" no Vault, GERADO AO ACASO AQUI (o valor não aparece em arquivo nenhum);
--   - gestao_avisos_token_confere(p_token): a Edge Function gestao-avisos-email pergunta ao banco se o cabeçalho
--     x-gestao-token confere. Só service_role executa.
--
-- PARTE B (liga o e-mail — só depois do "aprovado"):
--   1) Marca como "já enviados" os avisos que estavam na fila ANTES de ligar o e-mail (eram só do sino): sem isso a
--      primeira rodada mandaria e-mails antigos (ex.: julho/2026). Ficam com a marca abaixo em email_erro, para o
--      rollback saber exatamente quais devolver à fila.
--   2) Job "gestao-avisos-email" (a cada 2 min): chama a Edge Function, que reserva até 20 avisos
--      (gestao_aviso_email_reservar), manda pelo Gmail e marca (gestao_aviso_email_concluir).
--   3) Job "gestao-sla-avisar" (a cada 5 min): gestao_sla_avisar() avisa quem tem prazo de atendimento estourando
--      (no JCN rodava no /api/gestao/google/sync; aqui vai direto no banco).
--
-- Desfazer: 41_gestao_avisos_email_cron_rollback.sql

-- ======================= PARTE A =======================
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'gestao_avisos_token') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'gestao_avisos_token',
      'Token da Edge Function gestao-avisos-email (lido pelo cron; conferido por gestao_avisos_token_confere)'
    );
  end if;
end $$;

create or replace function public.gestao_avisos_token_confere(p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select decrypted_secret = p_token from vault.decrypted_secrets where name = 'gestao_avisos_token' limit 1),
    false
  );
$$;

revoke all on function public.gestao_avisos_token_confere(text) from public, anon, authenticated;
grant execute on function public.gestao_avisos_token_confere(text) to service_role;

-- ======================= PARTE B =======================
-- 1) Fila antiga não vira e-mail
update public.gestao_notificacoes
   set email_enviado = true,
       email_erro = 'antes de ligar o e-mail (migração 41)'
 where not email_enviado;

-- 2) e 3) Jobs (idempotente: tira o anterior com o mesmo nome antes de agendar)
do $$
begin
  if exists (select 1 from cron.job where jobname = 'gestao-avisos-email') then
    perform cron.unschedule('gestao-avisos-email');
  end if;
  if exists (select 1 from cron.job where jobname = 'gestao-sla-avisar') then
    perform cron.unschedule('gestao-sla-avisar');
  end if;
end $$;

select cron.schedule(
  'gestao-avisos-email',
  '*/2 * * * *',
  $job$
  select net.http_post(
    url := 'https://mwmltqaanfxjkoztgcby.supabase.co/functions/v1/gestao-avisos-email',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'supabase_anon_key' limit 1),
      'x-gestao-token', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'gestao_avisos_token' limit 1), ''),
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);

select cron.schedule('gestao-sla-avisar', '*/5 * * * *', 'select public.gestao_sla_avisar()');
