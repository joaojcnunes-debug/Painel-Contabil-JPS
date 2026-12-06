// Conciliador 2.0 (dentro do Painel Contábil): os dados ficam nas tabelas conc_* do banco do Painel
// (supabase/migrations/38_conciliador_2.sql), com o login do Painel.
import { dadosSupabase } from "./supabase";
import type { Dados } from "./tipos";

export const MODO_DADOS = "supabase" as const;

let instancia: Dados | null = null;
export function dados(): Dados {
  instancia ??= dadosSupabase();
  return instancia;
}

export type * from "./tipos";
