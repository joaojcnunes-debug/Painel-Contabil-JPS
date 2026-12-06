-- Desfaz a 39 SEM apagar: as tabelas vão inteiras para o schema "arquivo_senhas_govbr" (sem acesso pelo app).
BEGIN;
CREATE SCHEMA IF NOT EXISTS arquivo_senhas_govbr;
REVOKE ALL ON SCHEMA arquivo_senhas_govbr FROM PUBLIC, anon, authenticated;
ALTER TABLE IF EXISTS public.senhas_govbr SET SCHEMA arquivo_senhas_govbr;
ALTER TABLE IF EXISTS public.senhas_govbr_acessos SET SCHEMA arquivo_senhas_govbr;
COMMIT;
