-- 38 · Conciliador 2.0 — tabelas do Conciliador Web (conciliador-web-alpha) trazidas para o Painel.
-- Cria as tabelas conc_* do Conciliador 2.0. As conc_* antigas que já existiam aqui são GUARDADAS (passo 0), não apagadas.
-- Estrutura copiada da produção do Conciliador (05/12/2026). escritorio_id fica, com o escritório "JSP Contábil"
-- como padrão, para os dados entrarem com os mesmos ids e a conferência (contagens/md5) bater 1:1.
-- Acesso: toda a equipe do Painel (fn_is_equipe = Admin/Contador/Assistente); cliente do portal não vê.
-- Desfazer: 38_conciliador_2_rollback.sql (guarda as novas num schema de arquivo e devolve as antigas).

BEGIN;

-- 0) O banco do Painel JÁ tinha tabelas conc_* de uma versão antiga do Conciliador (cópia parada em 15/10/2026,
--    de quando o Conciliador usava este banco; nenhum código do Painel as usa). Nada se apaga: elas vão inteiras
--    (dados, índices, sequência) para o schema "arquivo_conciliador_v1", sem acesso pelo app.
CREATE SCHEMA IF NOT EXISTS arquivo_conciliador_v1;
REVOKE ALL ON SCHEMA arquivo_conciliador_v1 FROM PUBLIC, anon, authenticated;
ALTER TABLE IF EXISTS public.conc_conciliacoes SET SCHEMA arquivo_conciliador_v1;
ALTER TABLE IF EXISTS public.conc_movimentos SET SCHEMA arquivo_conciliador_v1;
ALTER TABLE IF EXISTS public.conc_importacoes SET SCHEMA arquivo_conciliador_v1;
ALTER TABLE IF EXISTS public.conc_regras SET SCHEMA arquivo_conciliador_v1;
ALTER TABLE IF EXISTS public.conc_contas_bancarias SET SCHEMA arquivo_conciliador_v1;
ALTER TABLE IF EXISTS public.conc_empresas SET SCHEMA arquivo_conciliador_v1;
ALTER TABLE IF EXISTS public.conc_plano_contas SET SCHEMA arquivo_conciliador_v1;

-- conc_conciliacoes; Type: TABLE; Schema: public; Owner: -
CREATE TABLE IF NOT EXISTS "public"."conc_conciliacoes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "escritorio_id" "uuid" DEFAULT '25b3cf35-9639-4283-9b6f-5439b5900df9'::uuid NOT NULL,
    "empresa_id" "uuid",
    "conta_bancaria_id" "uuid",
    "importacao_id" "uuid",
    "empresa_nome" "text",
    "conta_rotulo" "text",
    "arquivo_origem" "text",
    "periodo_inicio" "date",
    "periodo_fim" "date",
    "quantidade" integer DEFAULT 0 NOT NULL,
    "pendentes" integer DEFAULT 0 NOT NULL,
    "dados" "jsonb" NOT NULL,
    "salvo_por" "text",
    "salvo_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

-- conc_contas_bancarias; Type: TABLE; Schema: public; Owner: -
CREATE TABLE IF NOT EXISTS "public"."conc_contas_bancarias" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "escritorio_id" "uuid" DEFAULT '25b3cf35-9639-4283-9b6f-5439b5900df9'::uuid NOT NULL,
    "chave" "text" NOT NULL,
    "rotulo" "text" NOT NULL,
    "empresa_id" "uuid",
    "conta_contabil" "text",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

-- conc_empresas; Type: TABLE; Schema: public; Owner: -
CREATE TABLE IF NOT EXISTS "public"."conc_empresas" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "escritorio_id" "uuid" DEFAULT '25b3cf35-9639-4283-9b6f-5439b5900df9'::uuid NOT NULL,
    "cnpj" "text",
    "nome" "text" NOT NULL,
    "codigo_alterdata" "text",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

-- conc_importacoes; Type: TABLE; Schema: public; Owner: -
CREATE TABLE IF NOT EXISTS "public"."conc_importacoes" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "escritorio_id" "uuid" DEFAULT '25b3cf35-9639-4283-9b6f-5439b5900df9'::uuid NOT NULL,
    "empresa_id" "uuid",
    "conta_bancaria_id" "uuid",
    "arquivo_origem" "text",
    "periodo_inicio" "date",
    "periodo_fim" "date",
    "quantidade" integer NOT NULL,
    "total_creditos" numeric(14,2) NOT NULL,
    "total_debitos" numeric(14,2) NOT NULL,
    "gerado_por" "text",
    "criado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

-- conc_movimentos; Type: TABLE; Schema: public; Owner: -
CREATE TABLE IF NOT EXISTS "public"."conc_movimentos" (
    "id" bigint NOT NULL,
    "escritorio_id" "uuid" DEFAULT '25b3cf35-9639-4283-9b6f-5439b5900df9'::uuid NOT NULL,
    "importacao_id" "uuid" NOT NULL,
    "conta_bancaria_id" "uuid" NOT NULL,
    "impressao" "text" NOT NULL,
    "data" "date" NOT NULL,
    "valor" numeric(14,2) NOT NULL,
    "historico" "text" NOT NULL,
    "contrapartida" "text"
);

-- conc_movimentos_id_seq; Type: SEQUENCE; Schema: public; Owner: -
ALTER TABLE "public"."conc_movimentos" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."conc_movimentos_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- conc_plano_contas; Type: TABLE; Schema: public; Owner: -
CREATE TABLE IF NOT EXISTS "public"."conc_plano_contas" (
    "escritorio_id" "uuid" DEFAULT '25b3cf35-9639-4283-9b6f-5439b5900df9'::uuid NOT NULL,
    "codigo" "text" NOT NULL,
    "classificacao" "text",
    "nome" "text" NOT NULL,
    "analitica" boolean DEFAULT true NOT NULL,
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL
);

-- conc_regras; Type: TABLE; Schema: public; Owner: -
CREATE TABLE IF NOT EXISTS "public"."conc_regras" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "escritorio_id" "uuid" DEFAULT '25b3cf35-9639-4283-9b6f-5439b5900df9'::uuid NOT NULL,
    "padrao" "text" NOT NULL,
    "tipo" "text" NOT NULL,
    "sentido" "text" NOT NULL,
    "conta" "text" NOT NULL,
    "descricao" "text" DEFAULT ''::"text" NOT NULL,
    "usos" integer DEFAULT 0 NOT NULL,
    "atualizado_por" "text",
    "atualizado_em" timestamp with time zone DEFAULT "now"() NOT NULL,
    "empresa_id" "uuid",
    "excecao" "text" DEFAULT ''::"text" NOT NULL,
    "valor_min" bigint,
    "valor_max" bigint,
    "conta_bancaria" "text" DEFAULT ''::"text" NOT NULL,
    "prioridade" smallint DEFAULT 0 NOT NULL,
    "ativa" boolean DEFAULT true NOT NULL,
    "observacao" "text" DEFAULT ''::"text" NOT NULL,
    CONSTRAINT "conc_regras_faixa_ck" CHECK ((("valor_min" IS NULL) OR ("valor_max" IS NULL) OR ("valor_min" <= "valor_max"))),
    CONSTRAINT "conc_regras_prioridade_check" CHECK ((("prioridade" >= '-1'::integer) AND ("prioridade" <= 1))),
    CONSTRAINT "conc_regras_sentido_check" CHECK (("sentido" = ANY (ARRAY['entrada'::"text", 'saida'::"text", 'ambos'::"text"]))),
    CONSTRAINT "conc_regras_tipo_check" CHECK (("tipo" = ANY (ARRAY['igual'::"text", 'contem'::"text", 'comeca'::"text", 'termina'::"text", 'todas'::"text", 'alguma'::"text"]))),
    CONSTRAINT "conc_regras_valor_max_check" CHECK ((("valor_max" IS NULL) OR ("valor_max" >= 0))),
    CONSTRAINT "conc_regras_valor_min_check" CHECK ((("valor_min" IS NULL) OR ("valor_min" >= 0)))
);

-- conc_conciliacoes conc_conciliacoes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_conciliacoes"
    ADD CONSTRAINT "conc_conciliacoes_pkey" PRIMARY KEY ("id");

-- conc_contas_bancarias conc_contas_bancarias_escritorio_id_chave_key; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_contas_bancarias"
    ADD CONSTRAINT "conc_contas_bancarias_escritorio_id_chave_key" UNIQUE ("escritorio_id", "chave");

-- conc_contas_bancarias conc_contas_bancarias_escritorio_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_contas_bancarias"
    ADD CONSTRAINT "conc_contas_bancarias_escritorio_id_id_key" UNIQUE ("escritorio_id", "id");

-- conc_contas_bancarias conc_contas_bancarias_pkey; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_contas_bancarias"
    ADD CONSTRAINT "conc_contas_bancarias_pkey" PRIMARY KEY ("id");

-- conc_empresas conc_empresas_escritorio_id_cnpj_key; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_empresas"
    ADD CONSTRAINT "conc_empresas_escritorio_id_cnpj_key" UNIQUE ("escritorio_id", "cnpj");

-- conc_empresas conc_empresas_escritorio_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_empresas"
    ADD CONSTRAINT "conc_empresas_escritorio_id_id_key" UNIQUE ("escritorio_id", "id");

-- conc_empresas conc_empresas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_empresas"
    ADD CONSTRAINT "conc_empresas_pkey" PRIMARY KEY ("id");

-- conc_importacoes conc_importacoes_escritorio_id_id_key; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_importacoes"
    ADD CONSTRAINT "conc_importacoes_escritorio_id_id_key" UNIQUE ("escritorio_id", "id");

-- conc_importacoes conc_importacoes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_importacoes"
    ADD CONSTRAINT "conc_importacoes_pkey" PRIMARY KEY ("id");

-- conc_movimentos conc_movimentos_conta_bancaria_id_impressao_key; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_movimentos"
    ADD CONSTRAINT "conc_movimentos_conta_bancaria_id_impressao_key" UNIQUE ("conta_bancaria_id", "impressao");

-- conc_movimentos conc_movimentos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_movimentos"
    ADD CONSTRAINT "conc_movimentos_pkey" PRIMARY KEY ("id");

-- conc_plano_contas conc_plano_contas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_plano_contas"
    ADD CONSTRAINT "conc_plano_contas_pkey" PRIMARY KEY ("escritorio_id", "codigo");

-- conc_regras conc_regras_chave; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_regras"
    ADD CONSTRAINT "conc_regras_chave" UNIQUE NULLS NOT DISTINCT ("escritorio_id", "empresa_id", "padrao", "tipo", "sentido", "conta_bancaria", "valor_min", "valor_max");

-- conc_regras conc_regras_pkey; Type: CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_regras"
    ADD CONSTRAINT "conc_regras_pkey" PRIMARY KEY ("id");

-- conc_regras_empresa_idx; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "conc_regras_empresa_idx" ON "public"."conc_regras" USING "btree" ("empresa_id") WHERE ("empresa_id" IS NOT NULL);

-- idx_conc_cb_empresa; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_cb_empresa" ON "public"."conc_contas_bancarias" USING "btree" ("escritorio_id", "empresa_id");

-- idx_conc_concil_conta; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_concil_conta" ON "public"."conc_conciliacoes" USING "btree" ("escritorio_id", "conta_bancaria_id");

-- idx_conc_concil_empresa; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_concil_empresa" ON "public"."conc_conciliacoes" USING "btree" ("escritorio_id", "empresa_id");

-- idx_conc_concil_importacao; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_concil_importacao" ON "public"."conc_conciliacoes" USING "btree" ("escritorio_id", "importacao_id");

-- idx_conc_concil_salvo_em; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_concil_salvo_em" ON "public"."conc_conciliacoes" USING "btree" ("escritorio_id", "salvo_em" DESC);

-- idx_conc_imp_conta; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_imp_conta" ON "public"."conc_importacoes" USING "btree" ("escritorio_id", "conta_bancaria_id");

-- idx_conc_imp_criado; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_imp_criado" ON "public"."conc_importacoes" USING "btree" ("escritorio_id", "criado_em" DESC);

-- idx_conc_imp_empresa; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_imp_empresa" ON "public"."conc_importacoes" USING "btree" ("escritorio_id", "empresa_id");

-- idx_conc_mov_conta; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_mov_conta" ON "public"."conc_movimentos" USING "btree" ("escritorio_id", "conta_bancaria_id");

-- idx_conc_mov_importacao; Type: INDEX; Schema: public; Owner: -
CREATE INDEX IF NOT EXISTS "idx_conc_mov_importacao" ON "public"."conc_movimentos" USING "btree" ("escritorio_id", "importacao_id");

-- conc_conciliacoes conc_conciliacoes_escritorio_id_conta_bancaria_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_conciliacoes"
    ADD CONSTRAINT "conc_conciliacoes_escritorio_id_conta_bancaria_id_fkey" FOREIGN KEY ("escritorio_id", "conta_bancaria_id") REFERENCES "public"."conc_contas_bancarias"("escritorio_id", "id") ON DELETE SET NULL ("conta_bancaria_id");

-- conc_conciliacoes conc_conciliacoes_escritorio_id_empresa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_conciliacoes"
    ADD CONSTRAINT "conc_conciliacoes_escritorio_id_empresa_id_fkey" FOREIGN KEY ("escritorio_id", "empresa_id") REFERENCES "public"."conc_empresas"("escritorio_id", "id") ON DELETE SET NULL ("empresa_id");

-- conc_conciliacoes conc_conciliacoes_escritorio_id_importacao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_conciliacoes"
    ADD CONSTRAINT "conc_conciliacoes_escritorio_id_importacao_id_fkey" FOREIGN KEY ("escritorio_id", "importacao_id") REFERENCES "public"."conc_importacoes"("escritorio_id", "id") ON DELETE SET NULL ("importacao_id");

-- conc_contas_bancarias conc_contas_bancarias_escritorio_id_empresa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_contas_bancarias"
    ADD CONSTRAINT "conc_contas_bancarias_escritorio_id_empresa_id_fkey" FOREIGN KEY ("escritorio_id", "empresa_id") REFERENCES "public"."conc_empresas"("escritorio_id", "id") ON DELETE SET NULL ("empresa_id");

-- conc_importacoes conc_importacoes_escritorio_id_conta_bancaria_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_importacoes"
    ADD CONSTRAINT "conc_importacoes_escritorio_id_conta_bancaria_id_fkey" FOREIGN KEY ("escritorio_id", "conta_bancaria_id") REFERENCES "public"."conc_contas_bancarias"("escritorio_id", "id") ON DELETE SET NULL ("conta_bancaria_id");

-- conc_importacoes conc_importacoes_escritorio_id_empresa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_importacoes"
    ADD CONSTRAINT "conc_importacoes_escritorio_id_empresa_id_fkey" FOREIGN KEY ("escritorio_id", "empresa_id") REFERENCES "public"."conc_empresas"("escritorio_id", "id") ON DELETE SET NULL ("empresa_id");

-- conc_movimentos conc_movimentos_escritorio_id_conta_bancaria_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_movimentos"
    ADD CONSTRAINT "conc_movimentos_escritorio_id_conta_bancaria_id_fkey" FOREIGN KEY ("escritorio_id", "conta_bancaria_id") REFERENCES "public"."conc_contas_bancarias"("escritorio_id", "id") ON DELETE CASCADE;

-- conc_movimentos conc_movimentos_escritorio_id_importacao_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_movimentos"
    ADD CONSTRAINT "conc_movimentos_escritorio_id_importacao_id_fkey" FOREIGN KEY ("escritorio_id", "importacao_id") REFERENCES "public"."conc_importacoes"("escritorio_id", "id") ON DELETE CASCADE;

-- conc_regras conc_regras_empresa_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
ALTER TABLE ONLY "public"."conc_regras"
    ADD CONSTRAINT "conc_regras_empresa_id_fkey" FOREIGN KEY ("empresa_id") REFERENCES "public"."conc_empresas"("id") ON DELETE CASCADE;

-- conc_conciliacoes; Type: ROW SECURITY; Schema: public; Owner: -
ALTER TABLE "public"."conc_conciliacoes" ENABLE ROW LEVEL SECURITY;

-- conc_contas_bancarias; Type: ROW SECURITY; Schema: public; Owner: -
ALTER TABLE "public"."conc_contas_bancarias" ENABLE ROW LEVEL SECURITY;

-- conc_empresas; Type: ROW SECURITY; Schema: public; Owner: -
ALTER TABLE "public"."conc_empresas" ENABLE ROW LEVEL SECURITY;

-- conc_importacoes; Type: ROW SECURITY; Schema: public; Owner: -
ALTER TABLE "public"."conc_importacoes" ENABLE ROW LEVEL SECURITY;

-- conc_movimentos; Type: ROW SECURITY; Schema: public; Owner: -
ALTER TABLE "public"."conc_movimentos" ENABLE ROW LEVEL SECURITY;

-- conc_plano_contas; Type: ROW SECURITY; Schema: public; Owner: -
ALTER TABLE "public"."conc_plano_contas" ENABLE ROW LEVEL SECURITY;

-- conc_regras; Type: ROW SECURITY; Schema: public; Owner: -
ALTER TABLE "public"."conc_regras" ENABLE ROW LEVEL SECURITY;

-- Acesso (RLS)
CREATE POLICY "conc_plano_contas_equipe" ON public.conc_plano_contas TO authenticated USING ((SELECT public.fn_is_equipe())) WITH CHECK ((SELECT public.fn_is_equipe()));
REVOKE ALL ON public.conc_plano_contas FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conc_plano_contas TO authenticated;
CREATE POLICY "conc_empresas_equipe" ON public.conc_empresas TO authenticated USING ((SELECT public.fn_is_equipe())) WITH CHECK ((SELECT public.fn_is_equipe()));
REVOKE ALL ON public.conc_empresas FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conc_empresas TO authenticated;
CREATE POLICY "conc_contas_bancarias_equipe" ON public.conc_contas_bancarias TO authenticated USING ((SELECT public.fn_is_equipe())) WITH CHECK ((SELECT public.fn_is_equipe()));
REVOKE ALL ON public.conc_contas_bancarias FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conc_contas_bancarias TO authenticated;
CREATE POLICY "conc_regras_equipe" ON public.conc_regras TO authenticated USING ((SELECT public.fn_is_equipe())) WITH CHECK ((SELECT public.fn_is_equipe()));
REVOKE ALL ON public.conc_regras FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conc_regras TO authenticated;
CREATE POLICY "conc_importacoes_equipe" ON public.conc_importacoes TO authenticated USING ((SELECT public.fn_is_equipe())) WITH CHECK ((SELECT public.fn_is_equipe()));
REVOKE ALL ON public.conc_importacoes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conc_importacoes TO authenticated;
CREATE POLICY "conc_movimentos_equipe" ON public.conc_movimentos TO authenticated USING ((SELECT public.fn_is_equipe())) WITH CHECK ((SELECT public.fn_is_equipe()));
REVOKE ALL ON public.conc_movimentos FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conc_movimentos TO authenticated;
CREATE POLICY "conc_conciliacoes_equipe" ON public.conc_conciliacoes TO authenticated USING ((SELECT public.fn_is_equipe())) WITH CHECK ((SELECT public.fn_is_equipe()));
REVOKE ALL ON public.conc_conciliacoes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conc_conciliacoes TO authenticated;

COMMIT;
