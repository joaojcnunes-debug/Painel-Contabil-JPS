"use client";

import Link from "next/link";
import { Bell, ChevronRight, Home } from "lucide-react";
import { useUserStore } from "@/lib/store";

/**
 * Barra do topo da Gestão no Painel Contábil (no JCN era a ModuleTopbar).
 * Trilha Início › Gestão, quem está logado e o sino com os avisos não lidos.
 */
export default function GestaoTopbar({ avisos = 0, onAvisos }: { avisos?: number; onAvisos?: () => void }) {
  const user = useUserStore((s) => s.user);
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
          <div className="hidden flex-col items-end sm:flex">
            <span className="text-[13px] font-semibold leading-tight text-white">{user.nome}</span>
            <span className="mt-0.5 inline-flex items-center rounded-full bg-white/10 px-1.5 py-px text-[10px] font-semibold text-gold-light ring-1 ring-white/20">
              {user.perfil}
            </span>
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
