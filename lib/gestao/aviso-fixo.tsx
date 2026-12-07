"use client";

import toast from "react-hot-toast";

/**
 * Aviso de erro que fica na tela até a pessoa fechar (07/12/2026). Para quando a ação não aconteceu e a pessoa
 * precisa ler o motivo (ex.: "Só o gestor desta lista pode excluí-la") — o aviso comum some em 2 segundos.
 */
export function avisoErroFixo(mensagem: string) {
  toast.error(
    (t) => (
      <span className="flex items-start gap-3">
        <span className="text-sm">{mensagem}</span>
        <button type="button" onClick={() => toast.dismiss(t.id)} aria-label="Fechar aviso"
          className="-mr-1 shrink-0 rounded px-1.5 text-lg leading-none text-gray-400 hover:bg-gray-100 hover:text-gray-700">×</button>
      </span>
    ),
    { duration: Infinity },
  );
}
