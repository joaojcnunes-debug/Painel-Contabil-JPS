"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

interface ClienteGestao {
  id_empresa: string;
  nome_empresa: string;
  cnpj: string | null;
  municipio: string | null;
}

/** Clientes do escritório como "empresas" da Gestão (view gestao_empresas_v). */
export function useClientesGestao() {
  return useQuery({
    queryKey: ["gestao-clientes"],
    staleTime: 10 * 60_000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_empresas_v").select("id_empresa, nome_empresa, cnpj, municipio").order("nome_empresa");
      if (error) throw error;
      return (data ?? []) as ClienteGestao[];
    },
  });
}

function sem(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Escolha do cliente ligado à tarefa (no JCN era o EmpresaSelect). Busca por nome, CNPJ/CPF ou cidade.
 * `allowAll` fica só por compatibilidade com o código vindo do JCN.
 */
export default function ClienteSelect({
  value,
  onChange,
  placeholder = "Buscar cliente…",
  className,
  disabled,
}: {
  value: string | null | undefined;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  allowAll?: boolean;
}) {
  const { data: clientes = [], isLoading } = useClientesGestao();
  const [busca, setBusca] = useState("");
  const [aberto, setAberto] = useState(false);
  const atual = clientes.find((c) => c.id_empresa === value);
  const lista = useMemo(() => {
    const q = sem(busca.trim());
    const digitos = busca.replace(/\D/g, "");
    const r = q
      ? clientes.filter((c) => sem(c.nome_empresa).includes(q) || sem(c.municipio ?? "").includes(q) || (digitos.length >= 3 && (c.cnpj ?? "").replace(/\D/g, "").includes(digitos)))
      : clientes;
    return r.slice(0, 50);
  }, [clientes, busca]);

  return (
    <div className={cn("relative", className)}>
      {atual && !aberto ? (
        <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
          <button type="button" disabled={disabled} onClick={() => setAberto(true)} className="min-w-0 flex-1 truncate text-left text-gray-800">
            {atual.nome_empresa}
          </button>
          {!disabled && (
            <button type="button" onClick={() => onChange("")} aria-label="Tirar cliente" className="text-gray-400 hover:text-gray-700">
              <X className="size-4" />
            </button>
          )}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm focus-within:border-marca-primary">
          <Search className="size-4 shrink-0 text-gray-400" />
          <input
            autoFocus={aberto}
            disabled={disabled}
            value={busca}
            onChange={(e) => { setBusca(e.target.value); setAberto(true); }}
            onFocus={() => setAberto(true)}
            onBlur={() => setTimeout(() => setAberto(false), 150)}
            placeholder={isLoading ? "Carregando clientes…" : placeholder}
            className="min-w-0 flex-1 bg-transparent outline-none"
          />
        </div>
      )}
      {aberto && !disabled && (
        <ul className="absolute z-50 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {lista.length === 0 && <li className="px-3 py-2 text-sm text-gray-400">Nenhum cliente encontrado</li>}
          {lista.map((c) => (
            <li key={c.id_empresa}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onChange(c.id_empresa); setBusca(""); setAberto(false); }}
                className={cn("block w-full px-3 py-1.5 text-left text-sm hover:bg-marca-light", c.id_empresa === value && "bg-marca-light")}
              >
                <span className="block truncate text-gray-800">{c.nome_empresa}</span>
                {(c.cnpj || c.municipio) && <span className="block truncate text-xs text-gray-400">{[c.cnpj, c.municipio].filter(Boolean).join(" · ")}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
