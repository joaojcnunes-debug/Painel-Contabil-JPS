// Senha do gov.br — mostrar (POST { documento }). Só Admin; cada vez que alguém vê fica registrado.
import { NextRequest, NextResponse } from "next/server";
import { decriptarSenha } from "@/lib/crypto/cert-senha";
import { adminOuRecusa, deBytea, registrar, soDigitos } from "@/lib/govbr-servidor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const a = await adminOuRecusa();
  if ("recusa" in a) return a.recusa;
  const documento = soDigitos((await req.json().catch(() => null) as { documento?: string } | null)?.documento);
  const { data, error } = await a.supabase.from("senhas_govbr" as never)
    .select("senha_encriptada, senha_iv").eq("documento", documento).maybeSingle();
  if (error) return NextResponse.json({ ok: false, erro: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ ok: false, erro: "Senha não cadastrada" }, { status: 404 });
  const d = data as { senha_encriptada: string; senha_iv: string };
  let senha: string;
  try {
    senha = decriptarSenha(deBytea(d.senha_encriptada), deBytea(d.senha_iv));
  } catch (e) {
    return NextResponse.json({ ok: false, erro: `Não consegui abrir a senha: ${(e as Error).message}` }, { status: 500 });
  }
  try {
    await registrar(a.supabase, documento, "ver", a.email);
  } catch (e) {
    return NextResponse.json({ ok: false, erro: (e as Error).message }, { status: 500 }); // sem registro, não mostra
  }
  return NextResponse.json({ ok: true, senha }, { headers: { "Cache-Control": "no-store" } });
}
