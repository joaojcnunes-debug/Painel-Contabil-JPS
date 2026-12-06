-- 39 · Senha do gov.br (Meu gov.br) na tela Certificado Digital — SÓ o perfil Admin vê e mexe.
-- A senha é guardada criptografada (AES-256-GCM, mesma chave CERT_SENHA_MASTER_KEY da senha do certificado A1),
-- só o servidor (rotas /api/govbr/*) criptografa e abre; o banco nunca vê a senha em texto.
-- Cada vez que alguém VÊ, salva ou exclui uma senha, fica registrado em senhas_govbr_acessos (quem e quando).
-- Só acrescenta tabelas novas. Desfazer: 39_senhas_govbr_rollback.sql (guarda em vez de apagar).
BEGIN;

CREATE TABLE IF NOT EXISTS public.senhas_govbr (
  documento        TEXT PRIMARY KEY CHECK (documento ~ '^([0-9]{11}|[0-9]{14})$'), -- CPF ou CNPJ do titular, só dígitos
  titular_nome     TEXT NOT NULL,
  login            TEXT,                 -- CPF usado para entrar no gov.br (quando diferente do documento)
  senha_encriptada BYTEA NOT NULL,       -- ciphertext || authTag (16 bytes)
  senha_iv         BYTEA NOT NULL,       -- 12 bytes, único por gravação
  observacao       TEXT,
  atualizado_por   TEXT,
  atualizado_em    TIMESTAMPTZ NOT NULL DEFAULT now(),
  criado_em        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.senhas_govbr_acessos (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  documento     TEXT NOT NULL,
  acao          TEXT NOT NULL CHECK (acao IN ('ver', 'salvar', 'excluir')),
  usuario_email TEXT NOT NULL,
  em            TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_senhas_govbr_acessos_doc ON public.senhas_govbr_acessos (documento, em DESC);

ALTER TABLE public.senhas_govbr ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.senhas_govbr_acessos ENABLE ROW LEVEL SECURITY;

CREATE POLICY senhas_govbr_admin ON public.senhas_govbr TO authenticated
  USING ((SELECT public.fn_perfil_atual()) = 'Admin') WITH CHECK ((SELECT public.fn_perfil_atual()) = 'Admin');
-- registro: Admin lê e acrescenta; ninguém altera nem apaga
CREATE POLICY senhas_govbr_acessos_ler ON public.senhas_govbr_acessos FOR SELECT TO authenticated
  USING ((SELECT public.fn_perfil_atual()) = 'Admin');
CREATE POLICY senhas_govbr_acessos_incluir ON public.senhas_govbr_acessos FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.fn_perfil_atual()) = 'Admin' AND usuario_email = lower(auth.jwt() ->> 'email'));

REVOKE ALL ON public.senhas_govbr, public.senhas_govbr_acessos FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.senhas_govbr TO authenticated;
GRANT SELECT, INSERT ON public.senhas_govbr_acessos TO authenticated;

COMMIT;
