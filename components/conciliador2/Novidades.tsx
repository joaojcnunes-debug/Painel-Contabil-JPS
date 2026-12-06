"use client";

// Conciliador 2.0 — aviso de atualizações: aparece ao entrar no Conciliador 2.0 quando há novidade que a pessoa ainda
// não viu; "Entendi" marca tudo como visto. O que cada pessoa já viu fica no cadastro de login dela no Painel
// (user_metadata.conc2_novidades_vistas), sem tabela nova.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { CATALOGO, COR_TIPO, dataBr, LIMITE_AVISO, naoVistas, ROTULO_TIPO, type Novidade } from "@/lib/conciliador2/novidades";
import { useSessao } from "./Acesso";

const CAMPO = "conc2_novidades_vistas";
export const ROTA_ATUALIZACOES = "/conciliador-2/atualizacoes";

type Contexto = { pendentes: Novidade[]; marcarTodas: () => void };
const ContextoNovidades = createContext<Contexto>({ pendentes: [], marcarTodas: () => {} });
export const useNovidades = () => useContext(ContextoNovidades);

async function lerVistas(): Promise<string[] | null> {
  const { data } = await createSupabaseBrowserClient().auth.getUser();
  if (!data.user) return null; // sem login: não mostra nada
  const v = data.user.user_metadata?.[CAMPO];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

async function gravarVistas(ids: string[]) {
  // o Supabase junta com o que já existe no cadastro (nome e o resto continuam lá)
  const { error } = await createSupabaseBrowserClient().auth.updateUser({ data: { [CAMPO]: ids } });
  if (error) console.warn("[conciliador 2.0 · atualizações] não consegui marcar como visto:", error.message);
}

export function ProvedorNovidades({ children }: { children: React.ReactNode }) {
  const caminho = usePathname();
  const sessao = useSessao();
  const [vistos, setVistos] = useState<string[] | null>(null); // null = ainda não sabe (não mostra nada)
  const [fechado, setFechado] = useState(false);

  useEffect(() => {
    let vivo = true;
    lerVistas().then((v) => { if (vivo) setVistos(v); }).catch(() => {});
    return () => { vivo = false; };
  }, [sessao?.email]);

  const pendentes = vistos === null ? [] : naoVistas(vistos);
  const marcarTodas = useCallback(() => {
    const ids = CATALOGO.map((n) => n.id);
    setVistos(ids);
    setFechado(true);
    void gravarVistas(ids);
  }, []);

  const mostrar = !fechado && pendentes.length > 0 && caminho !== ROTA_ATUALIZACOES;
  return (
    <ContextoNovidades.Provider value={{ pendentes, marcarTodas }}>
      {children}
      {mostrar && <AvisoNovidades pendentes={pendentes} fechar={marcarTodas} />}
    </ContextoNovidades.Provider>
  );
}

function AvisoNovidades({ pendentes, fechar }: { pendentes: Novidade[]; fechar: () => void }) {
  const mostradas = pendentes.slice(0, LIMITE_AVISO);
  const sobraram = pendentes.length - mostradas.length;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) fechar(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="titulo-novidades" data-testid="aviso-novidades"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-xl bg-white shadow-2xl">
        <div className="space-y-1 border-b border-[var(--borda)] px-6 py-4">
          <h2 id="titulo-novidades" className="text-lg font-semibold text-[var(--marca)]">
            {pendentes.length === 1 ? "Uma atualização no Conciliador 2.0" : `${pendentes.length} atualizações no Conciliador 2.0`}
          </h2>
          <p className="text-sm text-slate-600">
            O que mudou desde a última vez que você entrou. A lista completa fica na aba <b>Atualizações</b>.
          </p>
        </div>
        <div className="space-y-3 overflow-y-auto px-6 py-4">
          {mostradas.map((n) => <ItemNovidade key={n.id} n={n} />)}
          {sobraram > 0 && (
            <p className="text-center text-sm text-slate-500">
              e mais {sobraram} {sobraram === 1 ? "atualização" : "atualizações"} na aba Atualizações
            </p>
          )}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-[var(--borda)] px-6 py-3">
          <Link href={ROTA_ATUALIZACOES} onClick={fechar} className="text-sm font-semibold text-[var(--azul)] hover:underline">
            Ver todas as atualizações →
          </Link>
          <button className="botao-principal" autoFocus onClick={fechar} data-testid="novidades-entendi">Entendi</button>
        </div>
      </div>
    </div>
  );
}

export function ItemNovidade({ n }: { n: Novidade }) {
  return (
    <div className="rounded-lg border border-[var(--borda)] bg-white px-4 py-3" data-testid={`novidade-${n.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${COR_TIPO[n.tipo]}`}>
          {ROTULO_TIPO[n.tipo]}
        </span>
        <span className="font-semibold">{n.titulo}</span>
        <span className="ml-auto text-xs text-slate-500">{dataBr(n.data)}</span>
      </div>
      <p className="mt-1 text-sm text-slate-700">{n.texto}</p>
      {n.onde && <p className="mt-1 text-xs text-slate-500">Onde: {n.onde}</p>}
    </div>
  );
}
