-- Desfaz a 38 (Conciliador 2.0) SEM apagar dados:
--  - as tabelas novas vão inteiras para o schema "arquivo_conciliador_2" (fora do app);
--  - as antigas (cópia de 15/10/2026) voltam do "arquivo_conciliador_v1" para o public.
BEGIN;
CREATE SCHEMA IF NOT EXISTS arquivo_conciliador_2;
REVOKE ALL ON SCHEMA arquivo_conciliador_2 FROM PUBLIC, anon, authenticated;
ALTER TABLE IF EXISTS public.conc_conciliacoes SET SCHEMA arquivo_conciliador_2;
ALTER TABLE IF EXISTS public.conc_movimentos SET SCHEMA arquivo_conciliador_2;
ALTER TABLE IF EXISTS public.conc_importacoes SET SCHEMA arquivo_conciliador_2;
ALTER TABLE IF EXISTS public.conc_regras SET SCHEMA arquivo_conciliador_2;
ALTER TABLE IF EXISTS public.conc_contas_bancarias SET SCHEMA arquivo_conciliador_2;
ALTER TABLE IF EXISTS public.conc_empresas SET SCHEMA arquivo_conciliador_2;
ALTER TABLE IF EXISTS public.conc_plano_contas SET SCHEMA arquivo_conciliador_2;
ALTER TABLE IF EXISTS arquivo_conciliador_v1.conc_conciliacoes SET SCHEMA public;
ALTER TABLE IF EXISTS arquivo_conciliador_v1.conc_movimentos SET SCHEMA public;
ALTER TABLE IF EXISTS arquivo_conciliador_v1.conc_importacoes SET SCHEMA public;
ALTER TABLE IF EXISTS arquivo_conciliador_v1.conc_regras SET SCHEMA public;
ALTER TABLE IF EXISTS arquivo_conciliador_v1.conc_contas_bancarias SET SCHEMA public;
ALTER TABLE IF EXISTS arquivo_conciliador_v1.conc_empresas SET SCHEMA public;
ALTER TABLE IF EXISTS arquivo_conciliador_v1.conc_plano_contas SET SCHEMA public;
COMMIT;
