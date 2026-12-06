"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Info, LifeBuoy, Search, X } from "lucide-react";
import ImprimirTopicos from "@/components/ajuda/ImprimirTopicos";
import { AJUDA_GESTAO, PERGUNTAS_GESTAO, filtrarAjuda, type BlocoAjuda } from "@/lib/gestao/ajuda-conteudo";
import { cn } from "@/lib/utils";

/**
 * Ajuda da Gestão (0.3.357; pedido do usuário em 03/12/2026: "criar a página Ajuda com toda a explicação de como funciona
 * a Gestão"). O texto mora em lib/gestao/ajuda-conteudo.ts (dados puros, com teste), escrito a partir do comportamento
 * real do código e das dicas da Gestão (lib/dicas/gestao.ts). Esta página só desenha: busca, índice e tópicos.
 */

/** **negrito** no texto dos dados. */
function Texto({ t }: { t: string }) {
  const partes = t.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {partes.map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

function Bloco({ b }: { b: BlocoAjuda }) {
  if (b.tipo === "p") return <p className="text-sm leading-relaxed text-gray-700"><Texto t={b.texto} /></p>;
  if (b.tipo === "lista")
    return (
      <ul className="list-disc space-y-1 pl-5 text-sm text-gray-700">
        {b.itens.map((x, i) => <li key={i}><Texto t={x} /></li>)}
      </ul>
    );
  if (b.tipo === "passos")
    return (
      <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-700">
        {b.itens.map((x, i) => <li key={i}><Texto t={x} /></li>)}
      </ol>
    );
  if (b.tipo === "dica")
    return (
      <div className="flex gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
        <Info className="mt-0.5 size-4 shrink-0 text-blue-700" />
        <p><Texto t={b.texto} /></p>
      </div>
    );
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full min-w-[480px] text-sm">
        <thead>
          <tr className="bg-gray-50 text-left text-xs text-gray-600">
            {b.cabecalho.map((c) => <th key={c} className="px-3 py-2 font-medium">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {b.linhas.map((l, i) => (
            <tr key={i} className="border-t border-gray-100">
              {l.map((c, j) => <td key={j} className="px-3 py-2 align-top text-gray-700"><Texto t={c} /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ConteudoAjudaGestao() {
  const [busca, setBusca] = useState("");
  const topicos = useMemo(() => filtrarAjuda(AJUDA_GESTAO, busca), [busca]);
  const perguntas = useMemo(() => filtrarAjuda(PERGUNTAS_GESTAO, busca), [busca]);
  const grupos = useMemo(() => [...new Set(AJUDA_GESTAO.map((t) => t.grupo))], []);

  return (
    <div data-ajuda-topicos className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/gestao" className="mb-2 inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800 print:hidden">
            <ArrowLeft className="size-4" /> Voltar para a Gestão
          </Link>
          <h1 className="flex items-center gap-2 text-xl font-bold text-gray-900"><LifeBuoy className="size-5 text-marca-primary" /> Como funciona a Gestão</h1>
          <p className="mt-1 max-w-3xl text-sm text-gray-600">
            A Gestão organiza o trabalho em espaços, pastas, listas e tarefas, como num quadro de cartões. Aqui está tudo o que
            ela faz, em ordem de uso. Use a busca ou o índice.
          </p>
        </div>
        <ImprimirTopicos rotulo="Exportar PDF" className="print:hidden flex shrink-0 items-center gap-2 rounded-lg bg-marca-primary px-4 py-2 text-sm font-medium text-white hover:bg-marca-accent" />
      </div>

      <div className="relative max-w-xl print:hidden">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
        <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar na ajuda: tarefa, equipe, automação, prazo…" className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-9 text-sm focus:border-marca-primary focus:outline-none" />
        {busca && (
          <button type="button" onClick={() => setBusca("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100" aria-label="Limpar busca"><X className="size-4" /></button>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav className="hidden lg:block print:hidden">
          <div className="sticky top-4 space-y-3 text-sm">
            {grupos.map((g) => (
              <div key={g}>
                <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-gray-400">{g}</p>
                <ul className="space-y-0.5">
                  {AJUDA_GESTAO.filter((t) => t.grupo === g).map((t) => (
                    <li key={t.id}>
                      <a href={`#${t.id}`} className={cn("block rounded px-2 py-1 hover:bg-gray-100", topicos.some((x) => x.id === t.id) ? "text-gray-700" : "text-gray-300")}>{t.titulo}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <a href="#perguntas" className="block rounded px-2 py-1 font-medium text-gray-700 hover:bg-gray-100">Perguntas frequentes</a>
          </div>
        </nav>

        <div className="min-w-0 space-y-6">
          {topicos.length === 0 && perguntas.length === 0 && (
            <p className="rounded-lg border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">Nada encontrado para &quot;{busca}&quot;. Tente outra palavra.</p>
          )}
          {topicos.map((t) => (
            <section key={t.id} id={t.id} className="scroll-mt-4 space-y-3 rounded-xl border border-gray-200 bg-white p-5">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">{t.grupo}</p>
                <h2 className="text-lg font-semibold text-gray-900">{t.titulo}</h2>
                {t.resumo && <p className="mt-0.5 text-sm text-gray-500"><Texto t={t.resumo} /></p>}
              </div>
              {t.blocos.map((b, i) => <Bloco key={i} b={b} />)}
            </section>
          ))}
          {perguntas.length > 0 && (
            <section id="perguntas" className="scroll-mt-4 space-y-3 rounded-xl border border-gray-200 bg-white p-5">
              <h2 className="text-lg font-semibold text-gray-900">Perguntas frequentes</h2>
              <div className="divide-y divide-gray-100">
                {perguntas.map((q) => (
                  <details key={q.id} className="group py-2" open={!!busca}>
                    <summary className="cursor-pointer list-none text-sm font-medium text-gray-800 marker:hidden">
                      <span className="mr-1 inline-block text-gray-400 transition group-open:rotate-90">›</span> {q.titulo}
                    </summary>
                    <div className="mt-2 space-y-2 pl-4">{q.blocos.map((b, i) => <Bloco key={i} b={b} />)}</div>
                  </details>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AjudaGestaoPage() {
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-6">
      <ConteudoAjudaGestao />
    </div>
  );
}
