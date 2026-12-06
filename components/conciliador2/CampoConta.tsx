"use client";

import { useEffect, useState } from "react";
import type { Conta } from "@/lib/conciliador2/plano";

export const ID_LISTA_PLANO = "lista-plano-contas";
/** Lista só com as contas do grupo de bancos (campo "Conta contábil do banco") */
export const ID_LISTA_BANCOS = "lista-plano-bancos";

/** Lista única (datalist) com as contas analíticas do plano: os campos de conta da página usam essa. */
export function ListaPlano({ contas, id = ID_LISTA_PLANO }: { contas: Conta[]; id?: string }) {
  return (
    <datalist id={id}>
      {contas.filter((c) => c.analitica).map((c) => (
        <option key={c.codigo} value={`${c.codigo} - ${c.nome}`} />
      ))}
    </datalist>
  );
}

/** Campo de conta: busca pelo código ou nome na lista do plano; sem plano, vale o código digitado.
 *  Só confirma (onEscolher) ao sair do campo ou com Enter, para não classificar a cada letra. */
export function CampoConta({ codigo, contas, onEscolher, placeholder, largura = "w-full", testId, lista = ID_LISTA_PLANO }: {
  codigo: string; contas: Map<string, Conta>; onEscolher: (codigo: string) => void; placeholder?: string;
  largura?: string; testId?: string;
  /** datalist das sugestões (padrão: plano inteiro); a conta digitada continua valendo se estiver no plano */
  lista?: string;
}) {
  const rotulo = (c: string) => (c ? (contas.get(c) ? `${c} - ${contas.get(c)!.nome}` : c) : "");
  const [texto, setTexto] = useState(rotulo(codigo));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setTexto(rotulo(codigo)), [codigo, contas]);

  function confirmar() {
    const t = texto.trim();
    if (!t) { if (codigo) onEscolher(""); return; }
    const cod = t.split(" - ")[0].trim();
    if (contas.size && !contas.has(cod)) { setTexto(rotulo(codigo)); return; } // não está no plano: desfaz
    if (cod !== codigo) onEscolher(cod);
    else setTexto(rotulo(codigo));
  }

  return (
    <input className={`campo ${largura} ${codigo ? "" : "bg-amber-50"}`} list={lista} value={texto}
      placeholder={placeholder ?? (contas.size ? "Buscar conta…" : "Código da conta")} data-testid={testId}
      onChange={(e) => setTexto(e.target.value)} onBlur={confirmar}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
  );
}
