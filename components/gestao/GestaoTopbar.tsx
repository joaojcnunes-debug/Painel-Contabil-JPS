"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell, ChevronDown, ChevronRight, Home } from "lucide-react";
import { useUserStore } from "@/lib/store";
import { PreferenciasAvisoMenu } from "@/components/gestao/PreferenciasAvisoMenu";

/**
 * Barra do topo da Gestão no Painel Contábil (no JCN era a ModuleTopbar).
 * Trilha Início › Gestão, quem está logado e o sino com os avisos não lidos.
 * Etapa 4: clicar no nome abre o menu "Receber avisos da Gestão" (No sistema / Por e-mail) — no JCN essas chaves
 * ficam no menu da foto (MenuDaFoto), que o Painel não tem.
 */
export default function GestaoTopbar({ avisos = 0, onAvisos }: { avisos?: number; onAvisos?: () => void }) {
  const user = useUserStore((s) => s.user);
  const [aberto, setAberto] = useState(false);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);

  return (
    <header className="sticky top-0 z-20 flex h-[54px] items-center justify-between border-b border-black/[0.12] bg-verde-dark px-4 text-white shadow-md md:px-6 print:hidden">
      <nav className="ml-12 flex min-w-0 items-center gap-1 md:ml-0" aria-label="trilha">
        <Link href="/inicio" className="flex items-center text-white/50 transition hover:text-white/90" title="Início">
          <Home className="size-3.5" />
        </Link>
        <ChevronRight className="size-3 text-white/30" />
        <span className="text-sm font-semibold text-white">Gestão</span>
      </nav>
      <div className="flex items-center gap-3">
        {user && (
          <div ref={caixa} className="relative">
            <button
              type="button"
              onClick={() => setAberto((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={aberto}
              title="Receber avisos da Gestão"
              className="flex items-center gap-1.5 rounded-lg px-2 py-1 transition hover:bg-white/10"
            >
              <span className="hidden flex-col items-end sm:flex">
                <span className="text-[13px] font-semibold leading-tight text-white">{user.nome}</span>
                <span className="mt-0.5 inline-flex items-center rounded-full bg-white/10 px-1.5 py-px text-[10px] font-semibold text-gold-light ring-1 ring-white/20">
                  {user.perfil}
                </span>
              </span>
              <ChevronDown className={`size-3.5 text-white/60 transition ${aberto ? "rotate-180" : ""}`} />
            </button>
            {aberto && (
              <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-72 rounded-xl border border-gray-200 bg-white py-2 text-gray-800 shadow-xl">
                <div className="px-4 pb-2">
                  <p className="truncate text-sm font-semibold">{user.nome}</p>
                  {user.email && <p className="truncate text-xs text-gray-500">{user.email}</p>}
                </div>
                <div className="border-t border-gray-100 pt-2">
                  <p className="px-4 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">Receber avisos da Gestão</p>
                  <div className="[&_button]:pl-4 [&_p]:ml-4 [&>div>div]:ml-4">
                    <PreferenciasAvisoMenu />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={onAvisos}
          title="Avisos da Gestão"
          aria-label={avisos ? `${avisos} avisos não lidos` : "Avisos da Gestão"}
          className="relative flex size-9 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 hover:text-white"
        >
          <Bell className="size-4" />
          {avisos > 0 && (
            <span className="absolute -right-1 -top-1 flex min-w-[18px] items-center justify-center rounded-full bg-red-alert px-1 text-[10px] font-bold leading-[18px] text-white">
              {avisos > 99 ? "99+" : avisos}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
