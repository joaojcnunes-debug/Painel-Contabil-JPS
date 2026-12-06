// Senha do gov.br — salvar (POST) e excluir (DELETE). Só Admin. A senha nunca volta na resposta.
// POST   { documento, titular_nome, login?, senha, observacao? }  (senha vazia = mantém a atual e muda só o resto)
// DELETE { documento }
import { NextRequest, NextResponse } from "next/server";
import { encriptarSenha } from "@/lib/crypto/cert-senha";
import { adminOuRecusa, paraBytea, registrar, soDigitos } from "@/lib/govbr-servidor";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const a = await adminOuRecusa();
  if ("recusa" in a) return a.recusa;
  const corpo = await req.json().catch(() => null) as
    { documento?: string; titular_nome?: string; login?: string; senha?: string; observacao?: string } | null;
  const documento = soDigitos(corpo?.documento);
  const nome = String(corpo?.titular_nome ?? "").trim();
  if (!/^(\d{11}|\d{14})$/.test(documento)) return NextResponse.json({ ok: false, erro: "Informe o CPF (11 dígitos) ou CNPJ (14)" }, { status: 400 });
  if (!nome) return NextResponse.json({ ok: false, erro: "Informe o nome do titular" }, { status: 400 });

  const linha: Record<string, unknown> = {
    documento, titular_nome: nome, login: soDigitos(corpo?.login) || null,
    observacao: String(corpo?.observacao ?? "").trim() || null,
    atualizado_por: a.email, atualizado_em: new Date().toISOString(),
  };
  const senha = String(corpo?.senha ?? "");
  if (senha) {
    try {
      const e = encriptarSenha(senha);
      linha.senha_encriptada = paraBytea(e.senha_encriptada);
      linha.senha_iv = paraBytea(e.senha_iv);
    } catch (e) {
      return NextResponse.json({ ok: false, erro: `Falha ao criptografar: ${(e as Error).message}` }, { status: 500 });
    }
  }
  const tabela = a.supabase.from("senhas_govbr" as never);
  const { error } = senha
    ? await tabela.upsert(linha as never, { onConflict: "documento" })
    : await tabela.update(linha as never).eq("documento", documento);
  if (error) return NextResponse.json({ ok: false, erro: `Falha ao salvar: ${error.message}` }, { status: 500 });
  await registrar(a.supabase, documento, "salvar", a.email);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const a = await adminOuRecusa();
  if ("recusa" in a) return a.recusa;
  const documento = soDigitos((await req.json().catch(() => null) as { documento?: string } | null)?.documento);
  if (!documento) return NextResponse.json({ ok: false, erro: "documento obrigatório" }, { status: 400 });
  const { error } = await a.supabase.from("senhas_govbr" as never).delete().eq("documento", documento);
  if (error) return NextResponse.json({ ok: false, erro: `Falha ao excluir: ${error.message}` }, { status: 500 });
  await registrar(a.supabase, documento, "excluir", a.email);
  return NextResponse.json({ ok: true });
}
