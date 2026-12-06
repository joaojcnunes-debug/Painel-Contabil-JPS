-- 37 — Tokens de acesso do Claude (servidor MCP em /api/mcp).
--
-- Cada pessoa da equipe gera o próprio token em Segurança › Conectar ao Claude.
-- O token em si é mostrado uma única vez; aqui fica só o hash SHA-256.
-- O servidor MCP procura o hash com a service role, confere se o token não foi
-- revogado e se o dono ainda é da equipe e está ativo, e age em nome dele.
--
-- Rollback: 37_ia_tokens_rollback.sql

CREATE TABLE IF NOT EXISTS public.ia_tokens (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_email TEXT NOT NULL,
  nome          TEXT NOT NULL,
  prefixo       TEXT NOT NULL,
  token_hash    TEXT NOT NULL UNIQUE,
  criado_em     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ultimo_uso    TIMESTAMPTZ,
  revogado_em   TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS ia_tokens_usuario_idx
  ON public.ia_tokens (lower(usuario_email));

ALTER TABLE public.ia_tokens ENABLE ROW LEVEL SECURITY;

-- Cada um vê, cria e revoga só os próprios tokens, e só se for da equipe.
DROP POLICY IF EXISTS ia_tokens_select ON public.ia_tokens;
CREATE POLICY ia_tokens_select ON public.ia_tokens
  FOR SELECT USING (
    fn_is_equipe() AND lower(usuario_email) = lower(auth.jwt() ->> 'email')
  );

DROP POLICY IF EXISTS ia_tokens_insert ON public.ia_tokens;
CREATE POLICY ia_tokens_insert ON public.ia_tokens
  FOR INSERT WITH CHECK (
    fn_is_equipe() AND lower(usuario_email) = lower(auth.jwt() ->> 'email')
  );

DROP POLICY IF EXISTS ia_tokens_update ON public.ia_tokens;
CREATE POLICY ia_tokens_update ON public.ia_tokens
  FOR UPDATE USING (
    fn_is_equipe() AND lower(usuario_email) = lower(auth.jwt() ->> 'email')
  ) WITH CHECK (
    fn_is_equipe() AND lower(usuario_email) = lower(auth.jwt() ->> 'email')
  );

REVOKE ALL ON public.ia_tokens FROM anon;
