"use client";

// Abas do Conciliador 2.0 (as mesmas telas do menu do Conciliador Web, sem as de login/escritório/equipe,
// que no Painel são as dele).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ROTA_ATUALIZACOES, useNovidades } from "./Novidades";

const ABAS: [string, string][] = [
  ["/conciliador-2/inicio", "Início"],
  ["/conciliador-2", "Conciliação"],
  ["/conciliador-2/regras", "Regras"],
  ["/conciliador-2/historico", "Histórico"],
  ["/conciliador-2/impostos", "Impostos"],
  ["/conciliador-2/empresas", "Empresas"],
  ["/conciliador-2/plano", "Plano de contas"],
];

export function MenuConciliador() {
  const caminho = usePathname();
  const { pendentes } = useNovidades();
  return (
    <nav className="no-print flex flex-wrap items-center gap-1 border-b border-card-border pb-2">
      <span className="mr-3 text-lg font-bold text-verde-dark">
        Conciliador <span className="text-gold">2.0</span>
      </span>
      {ABAS.map(([href, nome]) => {
        const ativa = caminho === href;
        return (
          <Link key={href} href={href}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition ${ativa
              ? "bg-verde-primary text-white" : "text-verde-dark hover:bg-verde-light"}`}>
            {nome}
          </Link>
        );
      })}
      <Link href={ROTA_ATUALIZACOES} title="O que mudou no Conciliador 2.0" data-testid="menu-atualizacoes"
        className={`relative ml-3 rounded-md border px-3 py-1.5 text-sm font-medium transition ${caminho === ROTA_ATUALIZACOES
          ? "border-verde-primary bg-verde-primary text-white" : "border-card-border text-verde-dark hover:bg-verde-light"}`}>
        Atualizações
        {pendentes.length > 0 && (
          <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--vermelho)] px-1 text-xs font-bold text-white"
            title={`${pendentes.length} atualização(ões) que você ainda não viu`}>
            {pendentes.length}
          </span>
        )}
      </Link>
    </nav>
  );
}
