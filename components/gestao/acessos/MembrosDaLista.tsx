"use client";

import { useQuery } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import AvatarPessoa from "@/components/gestao/AvatarPessoa";
import { useEquipeDaLista } from "@/lib/hooks/useGestao";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { rotuloNivel, type GestaoNivel } from "@/lib/gestao/niveis";

/** v383 (0.3.354): a lista (ou o espaço dela) está aberta para toda a Gestão? Erro = trata como privada. */
function useAbertaDaLista(idQuadro: string) {
  return useQuery({
    queryKey: ["gestao-acessos", "aberta-da-lista", idQuadro],
    staleTime: 60_000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const q = await sb.from("gestao_quadros").select("aberta_nivel, id_espaco" as "*").eq("id_quadro", idQuadro).maybeSingle();
      if (q.error || !q.data) return null;
      const linha = q.data as { aberta_nivel?: GestaoNivel | null; id_espaco?: string | null };
      if (linha.aberta_nivel) return linha.aberta_nivel;
      if (!linha.id_espaco) return null;
      const e = await sb.from("gestao_espacos").select("aberta_nivel" as "*").eq("id", linha.id_espaco).maybeSingle();
      return e.error ? null : ((e.data as { aberta_nivel?: GestaoNivel | null } | null)?.aberta_nivel ?? null);
    },
  });
}

function SeloAberta({ nivel }: { nivel: GestaoNivel }) {
  return (
    <span title={`Todo membro da Gestão vê esta lista como ${rotuloNivel(nivel)}`} className="mr-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200">
      <Globe className="size-3" /> Aberta para toda a Gestão
    </span>
  );
}

const MAX = 5;

/**
 * Os membros da lista no cabeçalho (Etapa 1 de Membros e acessos, 0.3.351; como os avatares no topo do quadro do
 * Trello e do Espaço do ClickUp): quem foi colocado na lista em Membros e acessos — por equipe ou direto, na lista, na
 * pasta ou no espaço (gestao_equipe_da_lista, v357). Administradores que veem tudo sem terem sido colocados não
 * aparecem. Para o gestor, o clique abre o Compartilhar.
 */
export default function MembrosDaLista({ idQuadro, onClick }: { idQuadro: string; onClick?: () => void }) {
  const { data: pessoas = [] } = useEquipeDaLista(idQuadro);
  const { data: aberta } = useAbertaDaLista(idQuadro);
  if (!pessoas.length) {
    if (aberta) return <SeloAberta nivel={aberta} />;
    return onClick ? (
      <button type="button" onClick={onClick} className="rounded-full border border-dashed border-gray-300 px-2.5 py-1 text-xs text-gray-500 hover:border-marca-primary hover:text-marca-primary">
        Ninguém foi colocado nesta lista
      </button>
    ) : null;
  }
  const nomes = pessoas.map((p) => p.nome || p.email);
  const titulo = `Membros da lista (${pessoas.length}): ${nomes.join(", ")}`;
  const conteudo = (
    <>
      <span className="flex -space-x-1.5">
        {pessoas.slice(0, MAX).map((p) => (
          <AvatarPessoa key={p.email} nome={p.nome || p.email} className="size-7 text-[10px] ring-2 ring-white" />
        ))}
      </span>
      {pessoas.length > MAX && <span className="ml-1 text-xs font-medium text-gray-500">+{pessoas.length - MAX}</span>}
    </>
  );
  return (
    <span className="flex items-center">
      {aberta && <SeloAberta nivel={aberta} />}
      {onClick ? (
    <button type="button" onClick={onClick} title={`${titulo}. Clique para compartilhar.`} aria-label={titulo} className="flex items-center rounded-full p-0.5 hover:bg-gray-100">
      {conteudo}
    </button>
  ) : (
    <span title={titulo} aria-label={titulo} className="flex items-center">{conteudo}</span>
      )}
    </span>
  );
}
