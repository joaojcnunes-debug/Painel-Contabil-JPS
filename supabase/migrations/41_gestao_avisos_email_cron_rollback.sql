-- Desfaz a 41 (avisos por e-mail da Gestão). Não apaga nada:
--   - tira os dois jobs (o e-mail para de sair; o sino continua);
--   - devolve à fila só os avisos que a 41 marcou como "já enviados" (pela marca em email_erro). Com o job fora,
--     eles não viram e-mail — só voltariam a sair se o job fosse reagendado.
--   - tira gestao_avisos_token_confere: a Edge Function passa a responder 401 a qualquer chamada.
-- O segredo "gestao_avisos_token" do Vault e a Edge Function ficam (inofensivos sem o job e sem a função); para
-- tirar o segredo também: delete from vault.secrets where name = 'gestao_avisos_token';

do $$
begin
  if exists (select 1 from cron.job where jobname = 'gestao-avisos-email') then
    perform cron.unschedule('gestao-avisos-email');
  end if;
  if exists (select 1 from cron.job where jobname = 'gestao-sla-avisar') then
    perform cron.unschedule('gestao-sla-avisar');
  end if;
end $$;

update public.gestao_notificacoes
   set email_enviado = false,
       email_erro = null
 where email_erro = 'antes de ligar o e-mail (migração 41)';

drop function if exists public.gestao_avisos_token_confere(text);
