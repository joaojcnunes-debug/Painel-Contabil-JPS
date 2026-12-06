// Quem está falando com o Claude, e com qual cliente do Supabase.
//
// Dois caminhos chegam às mesmas ferramentas (lib/ia/ferramentas.ts):
// - Chat do Painel (/api/ia/*): sessão do navegador → cliente com o JWT do
//   usuário, então o RLS do banco vale normalmente.
// - Servidor MCP (/api/mcp): token "pc_..." gerado em Segurança → cliente com a
//   service role. Aqui o RLS não roda, então as ferramentas conferem o acesso
//   em código (equipe ativa + gestao_resolver_nivel por quadro).
//
// Nos dois casos só a equipe (Admin, Contador, Assistente) passa.

import "server-only";
import { createHash, randomBytes } from "crypto";
import { cookies } from "next/headers";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/client";

export type ContextoIA = {
  sb: SupabaseClient;
  email: string;
  nome: string;
  perfil: string;
  origem: "painel" | "mcp";
};

const PERFIS_EQUIPE = ["Admin", "Contador", "Assistente"];

export class AcessoNegado extends Error {
  constructor(
    msg: string,
    public status = 403
  ) {
    super(msg);
  }
}

async function carregarUsuario(sb: SupabaseClient, email: string) {
  const { data } = await sb
    .from("usuarios")
    .select("nome, perfil, ativo")
    .ilike("email", email)
    .maybeSingle();
  const u = data as { nome: string; perfil: string; ativo: boolean | null } | null;
  if (!u || u.ativo === false || !PERFIS_EQUIPE.includes(u.perfil)) {
    throw new AcessoNegado("O assistente é só para a equipe do escritório.");
  }
  return u;
}

export async function contextoDaSessao(): Promise<ContextoIA> {
  const cookieStore = await cookies();
  const sb = createSupabaseServerClient({
    getAll: () => cookieStore.getAll(),
    set: (name, value, options) => cookieStore.set(name, value, options),
  }) as unknown as SupabaseClient;
  const {
    data: { user },
  } = await sb.auth.getUser();
  if (!user?.email) throw new AcessoNegado("Não autenticado", 401);
  const u = await carregarUsuario(sb, user.email);
  return { sb, email: user.email.toLowerCase(), nome: u.nome, perfil: u.perfil, origem: "painel" };
}

export function supabaseServico(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY não configurada no servidor.");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

// ─── Tokens do MCP ────────────────────────────────────────────

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function novoTokenIA(): { token: string; prefixo: string; hash: string } {
  const token = `pc_${randomBytes(24).toString("base64url")}`;
  return { token, prefixo: token.slice(0, 10), hash: hashToken(token) };
}

// Valida o token do cabeçalho Authorization. Devolve null se for inválido,
// revogado, ou se o dono saiu da equipe.
export async function contextoDoToken(token: string | undefined): Promise<ContextoIA | null> {
  if (!token || !token.startsWith("pc_")) return null;
  const sb = supabaseServico();
  const { data } = await sb
    .from("ia_tokens")
    .select("id, usuario_email, revogado_em")
    .eq("token_hash", hashToken(token))
    .maybeSingle();
  const t = data as { id: string; usuario_email: string; revogado_em: string | null } | null;
  if (!t || t.revogado_em) return null;
  try {
    const u = await carregarUsuario(sb, t.usuario_email);
    await sb.from("ia_tokens").update({ ultimo_uso: new Date().toISOString() }).eq("id", t.id);
    return {
      sb,
      email: t.usuario_email.toLowerCase(),
      nome: u.nome,
      perfil: u.perfil,
      origem: "mcp",
    };
  } catch {
    return null;
  }
}
