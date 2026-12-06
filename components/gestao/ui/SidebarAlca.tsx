"use client";

import { useEffect, useRef } from "react";

/** Mesma chave e limites do menu principal (components/layout/Sidebar.tsx): a largura vale nas duas telas. */
const CHAVE = "jsp-sidebar-largura";
const PADRAO = 240;
const MIN = 200;
const MAX = 420;
const limitar = (px: number) => Math.min(MAX, Math.max(MIN, Math.round(px)));

function aplicar(px: number) {
  document.documentElement.style.setProperty("--sidebar-w", `${px}px`);
}

/**
 * Alça na borda direita do menu da Gestão: arrastar muda a largura, dois cliques voltam ao padrão.
 * A largura fica em `--sidebar-w` no <html> (o layout da Gestão lê essa variável).
 */
export default function SidebarAlca() {
  const atual = useRef(PADRAO);
  const arraste = useRef<{ x: number; w: number } | null>(null);

  useEffect(() => {
    const salvo = Number(localStorage.getItem(CHAVE));
    atual.current = salvo ? limitar(salvo) : PADRAO;
    aplicar(atual.current);
  }, []);

  function guardar(px: number) {
    atual.current = limitar(px);
    aplicar(atual.current);
    localStorage.setItem(CHAVE, String(atual.current));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Arraste para mudar a largura do menu"
      title="Arraste para mudar a largura (dois cliques: tamanho padrão)"
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        arraste.current = { x: e.clientX, w: atual.current };
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
      }}
      onPointerMove={(e) => {
        const a = arraste.current;
        if (!a) return;
        atual.current = limitar(a.w + e.clientX - a.x);
        aplicar(atual.current);
      }}
      onPointerUp={() => {
        if (!arraste.current) return;
        arraste.current = null;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        guardar(atual.current);
      }}
      onDoubleClick={() => guardar(PADRAO)}
      onKeyDown={(e) => {
        const passo = e.shiftKey ? 40 : 10;
        if (e.key === "ArrowLeft") guardar(atual.current - passo);
        else if (e.key === "ArrowRight") guardar(atual.current + passo);
        else if (e.key === "Home" || e.key === "Enter") guardar(PADRAO);
        else return;
        e.preventDefault();
      }}
      className="absolute inset-y-0 -right-1 z-10 w-2 cursor-col-resize transition-colors hover:bg-gold/40 focus-visible:bg-gold/40 focus-visible:outline-none"
    />
  );
}
