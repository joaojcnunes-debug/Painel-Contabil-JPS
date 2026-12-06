-- Migration 40 (passo 0) — valores novos dos enums da Gestão.
-- Roda ANTES de 40_gestao_chabra_completa.sql e fora da transação dela:
-- o Postgres não deixa usar um valor de enum criado na mesma transação.
-- Só acrescenta valores; o código antigo os ignora.
alter type public.gestao_nivel add value if not exists 'view_all';
alter type public.gestao_nivel add value if not exists 'comment_all';
alter type public.gestao_nivel add value if not exists 'edit_all';
alter type public.gestao_acao add value if not exists 'alterou_unidades';
