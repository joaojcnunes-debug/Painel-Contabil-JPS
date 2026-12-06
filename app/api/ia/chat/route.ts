// API Route: chat do assistente Claude dentro do Painel.
//
// POST { mensagens: [{ role: "user" | "assistant", content: string }], pagina?: string }
// → { ok, texto, ferramentas, alterou }
//
// Só equipe. As ferramentas rodam com o JWT de quem está logado (RLS normal).

import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { AcessoNegado, contextoDaSessao } from "@/lib/ia/contexto";
import { conversar, type MensagemChat } from "@/lib/ia/claude";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_MENSAGENS = 40;

export async function POST(req: NextRequest) {
  try {
    const ctx = await contextoDaSessao();
    const body = (await req.json().catch(() => null)) as {
      mensagens?: MensagemChat[];
      pagina?: string;
    } | null;
    const mensagens = (body?.mensagens ?? [])
      .filter(
        (m) =>
          (m?.role === "user" || m?.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.trim()
      )
      .slice(-MAX_MENSAGENS);
    // A conversa precisa começar pela pessoa e terminar com a pergunta dela.
    while (mensagens.length && mensagens[0].role !== "user") mensagens.shift();
    if (!mensagens.length || mensagens[mensagens.length - 1].role !== "user") {
      return NextResponse.json({ ok: false, erro: "Envie uma pergunta." }, { status: 400 });
    }
    const r = await conversar(ctx, mensagens, body?.pagina?.slice(0, 200));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof AcessoNegado) {
      return NextResponse.json({ ok: false, erro: e.message }, { status: e.status });
    }
    if (e instanceof Anthropic.RateLimitError) {
      return NextResponse.json(
        { ok: false, erro: "Muitas perguntas seguidas. Espere um minuto e tente de novo." },
        { status: 429 }
      );
    }
    if (e instanceof Anthropic.APIError) {
      return NextResponse.json(
        { ok: false, erro: `Erro na API do Claude (${e.status ?? "rede"}).` },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: false, erro: (e as Error).message }, { status: 500 });
  }
}
