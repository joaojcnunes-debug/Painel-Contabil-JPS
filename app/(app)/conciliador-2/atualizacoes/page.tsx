"use client";

// Conciliador 2.0 › Atualizações: tudo o que mudou, do mais novo para o mais antigo, agrupado por mês.
import { useEffect } from "react";
import { ItemNovidade, useNovidades } from "@/components/conciliador2/Novidades";
import { CATALOGO } from "@/lib/conciliador2/novidades";

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro",
  "novembro", "dezembro"];

export default function Atualizacoes() {
  const { pendentes, marcarTodas } = useNovidades();
  // abrir a página conta como "vi": o aviso não aparece de novo
  useEffect(() => { if (pendentes.length) marcarTodas(); }, [pendentes.length, marcarTodas]);

  const meses = new Map<string, typeof CATALOGO>();
  for (const n of CATALOGO) meses.set(n.data.slice(0, 7), [...(meses.get(n.data.slice(0, 7)) ?? []), n]);

  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="pagina-atualizacoes">
      <div>
        <h1 className="text-xl font-semibold text-[var(--marca)]">Atualizações</h1>
        <p className="text-slate-600">O que mudou no Conciliador 2.0, do mais novo para o mais antigo.</p>
      </div>
      {[...meses].map(([mes, itens]) => (
        <section key={mes} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">
            {MESES[Number(mes.slice(5, 7)) - 1]} de {mes.slice(0, 4)}
          </h2>
          {itens.map((n) => <ItemNovidade key={n.id} n={n} />)}
        </section>
      ))}
    </div>
  );
}
