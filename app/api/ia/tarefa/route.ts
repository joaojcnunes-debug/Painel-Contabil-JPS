// API Route: sugestões do Claude no modal da tarefa (Gestão).
// Substitui a antiga Edge Function gestao-ia (OpenAI).
//
// POST { acao: "subtarefas" | "descricao", titulo, descricao? }
// → { ok, subtarefas: string[] } ou { ok, texto }

import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AcessoNegado, contextoDaSessao } from "@/lib/ia/contexto";
import { claude, FALLBACK, MODELO_CLAUDE } from "@/lib/ia/claude";

export const runtime = "nodejs";
export const maxDuration = 120;

const Entrada = z.object({
  acao: z.enum(["subtarefas", "descricao"]),
  titulo: z.string().trim().min(1).max(300),
  descricao: z.string().max(5000).optional(),
});

const SISTEMA =
  "Você ajuda a equipe de um escritório de contabilidade brasileiro (JSP Contabilidade Personalizada) a organizar tarefas. Escreva em português do Brasil, sem markdown.";

export async function POST(req: NextRequest) {
  try {
    await contextoDaSessao();
    const parsed = Entrada.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, erro: "Informe a ação e o título da tarefa." }, { status: 400 });
    }
    const { acao, titulo, descricao } = parsed.data;
    const contexto = descricao?.trim() ? `\nDescrição atual: ${descricao.trim()}` : "";

    if (acao === "subtarefas") {
      const r = await claude().beta.messages.parse({
        model: MODELO_CLAUDE,
        max_tokens: 4000,
        output_config: {
          effort: "low",
          format: betaZodOutputFormat(z.object({ subtarefas: z.array(z.string()) })),
        },
        system: SISTEMA,
        messages: [
          {
            role: "user",
            content: `Tarefa: "${titulo}"${contexto}\n\nQuebre em 3 a 8 subtarefas curtas e práticas, cada uma começando com verbo no infinitivo (Coletar, Enviar, Conferir...).`,
          },
        ],
        ...FALLBACK,
      });
      const lista = (r.parsed_output?.subtarefas ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 12);
      return NextResponse.json({ ok: true, subtarefas: lista });
    }

    const r = await claude().beta.messages.create({
      model: MODELO_CLAUDE,
      max_tokens: 4000,
      output_config: { effort: "low" },
      system: SISTEMA,
      messages: [
        {
          role: "user",
          content: `Tarefa: "${titulo}"${contexto}\n\nEscreva uma descrição em 2 a 4 parágrafos curtos: contexto, resultado esperado e cuidados relevantes. Responda só com a descrição.`,
        },
      ],
      ...FALLBACK,
    });
    const texto = r.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n")
      .trim();
    return NextResponse.json({ ok: true, texto });
  } catch (e) {
    if (e instanceof AcessoNegado) {
      return NextResponse.json({ ok: false, erro: e.message }, { status: e.status });
    }
    if (e instanceof Anthropic.APIError) {
      return NextResponse.json({ ok: false, erro: `Erro na API do Claude (${e.status ?? "rede"}).` }, { status: 502 });
    }
    return NextResponse.json({ ok: false, erro: (e as Error).message }, { status: 500 });
  }
}
