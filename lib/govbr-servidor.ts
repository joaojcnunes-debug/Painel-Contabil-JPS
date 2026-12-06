// Senha do gov.br: só no servidor. Confere que quem pede é Admin do Painel e registra cada ação.
import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/client";

export const soDigitos = (s: unknown) => String(s ?? "").replace(/\D/g, "");

/** Cliente do Supabase com a sessão de quem pediu + e-mail, ou a resposta de recusa (401/403). */
export async function adminOuRecusa() {
  const cookieStore = await cookies();
  const supabase = createSupabaseServerClient({
    getAll: () => cookieStore.getAll(),
    set: (name, value, options) => cookieStore.set(name, value, options),
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) return { recusa: NextResponse.json({ ok: false, erro: "Não autenticado" }, { status: 401 }) };
  const { data } = await supabase.from("usuarios").select("perfil").eq("email", user.email).single();
  if ((data as { perfil?: string } | null)?.perfil !== "Admin") {
    return { recusa: NextResponse.json({ ok: false, erro: "Só o perfil Admin pode ver ou mudar a senha do gov.br" }, { status: 403 }) };
  }
  return { supabase, email: user.email.toLowerCase() };
}

/** Registra quem viu/salvou/excluiu (tabela senhas_govbr_acessos, só acrescenta). */
export async function registrar(
  supabase: ReturnType<typeof createSupabaseServerClient>, documento: string, acao: "ver" | "salvar" | "excluir", email: string,
) {
  const { error } = await supabase.from("senhas_govbr_acessos" as never)
    .insert({ documento, acao, usuario_email: email } as never);
  if (error) throw new Error(`Não consegui registrar o acesso: ${error.message}`);
}

/** bytea vindo do PostgREST ("\\x..." em hex) -> Buffer */
export const deBytea = (v: unknown) => Buffer.from(String(v ?? "").replace(/^\\x/, ""), "hex");
export const paraBytea = (b: Buffer) => `\\x${b.toString("hex")}`;
