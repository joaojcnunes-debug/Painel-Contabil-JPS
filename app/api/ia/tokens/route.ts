// API Route: tokens de acesso do Claude (servidor MCP).
//
// GET              → lista os tokens da pessoa logada (sem o valor)
// POST { nome }    → cria um token e devolve o valor uma única vez
// DELETE ?id=...   → revoga
//
// Usa o cliente com o JWT de quem está logado: o RLS da tabela ia_tokens
// garante que cada um só mexe nos próprios tokens.

import { NextRequest, NextResponse } from "next/server";
import { AcessoNegado, contextoDaSessao, novoTokenIA } from "@/lib/ia/contexto";

export const runtime = "nodejs";

function erro(e: unknown) {
  if (e instanceof AcessoNegado) {
    return NextResponse.json({ ok: false, erro: e.message }, { status: e.status });
  }
  return NextResponse.json({ ok: false, erro: (e as Error).message }, { status: 500 });
}

export async function GET() {
  try {
    const ctx = await contextoDaSessao();
    const { data, error } = await ctx.sb
      .from("ia_tokens")
      .select("id, nome, prefixo, criado_em, ultimo_uso, revogado_em")
      .order("criado_em", { ascending: false });
    if (error) throw error;
    return NextResponse.json({ ok: true, tokens: data });
  } catch (e) {
    return erro(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoDaSessao();
    const body = (await req.json().catch(() => null)) as { nome?: string } | null;
    const nome = (body?.nome ?? "").trim().slice(0, 80) || "Claude";
    const { token, prefixo, hash } = novoTokenIA();
    const { error } = await ctx.sb.from("ia_tokens").insert({
      usuario_email: ctx.email,
      nome,
      prefixo,
      token_hash: hash,
    });
    if (error) throw error;
    return NextResponse.json({ ok: true, token, prefixo, nome });
  } catch (e) {
    return erro(e);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const ctx = await contextoDaSessao();
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ ok: false, erro: "Informe o id." }, { status: 400 });
    const { error } = await ctx.sb
      .from("ia_tokens")
      .update({ revogado_em: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    return erro(e);
  }
}
