"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Folder, FolderTree, Globe, LayoutGrid, List, Lock, Search, X } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import PainelDoRecurso from "@/components/gestao/acessos/PainelDoRecurso";
import type { DadosAcessos } from "@/components/gestao/acessos/useDadosAcessos";
import type { Passo } from "@/components/gestao/acessos/useGravarAcessos";
import { chaveRecurso, ehGrupoSemEspaco, filtrarArvore, resumoDoRecurso, type TipoRecurso } from "@/lib/gestao/acessos";
import { rotuloNivel, type GestaoNivel } from "@/lib/gestao/niveis";
import { cn } from "@/lib/utils";

const ICONE: Record<TipoRecurso, typeof List> = { space: LayoutGrid, folder: Folder, list: List };

/**
 * Membros e acessos › "Por espaço e lista" (0.3.358; pedido do usuário em 03/12/2026: "o que eu senti falta foi ter a opção
 * por espaço e lista"). A visão a partir do LUGAR, como no Jira e no ClickUp: à esquerda a árvore Espaço › Pasta › Lista
 * com quantas equipes e pessoas entram em cada um e se está aberto para toda a Gestão; à direita, o mesmo painel do
 * Compartilhar (PainelDoRecurso). Desde a 0.3.359 o painel também dá acesso direto à pessoa (pedido do usuário), com as
 * pessoas diretas sempre à vista.
 */
export default function AbaPorLugar({
  d,
  pedirMotivo,
  executar,
  gravando,
}: {
  d: DadosAcessos;
  pedirMotivo: (titulo: string, resumo?: string) => Promise<string | null>;
  executar: (passos: Passo[], motivo: string, sucesso: string) => Promise<boolean>;
  gravando: boolean;
}) {
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<{ tipo: TipoRecurso; id: string } | null>(null);
  const [fechados, setFechados] = useState<Set<string>>(new Set());

  // Quem está aberto para toda a Gestão (v383). A chave começa com "gestao-acessos": o Compartilhar já invalida.
  const { data: abertos = new Map<string, GestaoNivel>() } = useQuery({
    queryKey: ["gestao-acessos", "abertos-todos"],
    staleTime: 30 * 1000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const [q, e] = await Promise.all([
        sb.from("gestao_quadros").select("id_quadro, aberta_nivel" as "*").not("aberta_nivel" as "id_quadro", "is", null),
        sb.from("gestao_espacos").select("id, aberta_nivel" as "*").not("aberta_nivel" as "id", "is", null),
      ]);
      const m = new Map<string, GestaoNivel>();
      for (const r of (q.data ?? []) as unknown as { id_quadro: string; aberta_nivel: GestaoNivel }[]) m.set(chaveRecurso("list", r.id_quadro), r.aberta_nivel);
      for (const r of (e.data ?? []) as unknown as { id: string; aberta_nivel: GestaoNivel }[]) m.set(chaveRecurso("space", r.id), r.aberta_nivel);
      return m;
    },
  });

  const ativas = useMemo(() => new Set(d.equipes.filter((e) => e.ativo).map((e) => e.id)), [d.equipes]);
  const arvore = useMemo(() => filtrarArvore(d.arvore, busca), [d.arvore, busca]);
  const resumo = (tipo: TipoRecurso, id: string) => resumoDoRecurso(d.arvore, tipo, id, d.acessos, ativas, d.equipeMembros, abertos);

  function linha(tipo: TipoRecurso, id: string, nome: string, nivel: number, temFilhos = false) {
    const r = resumo(tipo, id);
    const chave = chaveRecurso(tipo, id);
    const fechado = fechados.has(chave) && !busca;
    const ativo = sel?.tipo === tipo && sel.id === id;
    const Icone = ICONE[tipo];
    return (
      <div key={chave} className={cn("flex items-center gap-1 rounded-md pr-1.5 text-sm", ativo ? "bg-marca-light text-marca-primary" : "text-gray-700 hover:bg-gray-50")} style={{ paddingLeft: `${nivel * 14 + 2}px` }}>
        {temFilhos ? (
          <button type="button" aria-label={fechado ? "Abrir" : "Fechar"} onClick={() => setFechados((s) => { const n = new Set(s); if (n.has(chave)) n.delete(chave); else n.add(chave); return n; })} className="flex size-5 shrink-0 items-center justify-center rounded text-gray-400 hover:bg-gray-100">
            {fechado ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
        ) : (
          <span className="size-5 shrink-0" />
        )}
        <button type="button" onClick={() => setSel({ tipo, id })} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left">
          <Icone className={cn("size-4 shrink-0", ativo ? "text-marca-primary" : "text-gray-400")} />
          <span className={cn("truncate", tipo === "space" && "font-semibold")}>{nome}</span>
        </button>
        {r.aberta && (
          <span title={`Aberta para toda a Gestão como ${rotuloNivel(r.aberta)}${r.abertaHerdada ? " (pelo espaço)" : ""}`} className={cn("shrink-0", r.abertaHerdada ? "text-emerald-400" : "text-emerald-600")}>
            <Globe className="size-3.5" />
          </span>
        )}
        {r.equipes === 0 && r.diretas === 0 && !r.aberta ? (
          <span title="Nenhuma equipe nem pessoa tem acesso: só os gestores da Gestão veem" className="flex shrink-0 items-center gap-0.5 text-[10px] text-amber-600"><Lock className="size-3" /> sem acesso</span>
        ) : (
          <span className="shrink-0 text-[10px] text-gray-400" title={`Equipes com acesso (dadas aqui ou herdadas) e as pessoas nelas${r.diretas ? `, mais ${r.diretas} com acesso direto` : ""}`}>{r.equipes} {r.equipes === 1 ? "equipe" : "equipes"} · {r.pessoas} {r.pessoas === 1 ? "pessoa" : "pessoas"}</span>
        )}
      </div>
    );
  }

  const nadaAchado = arvore.length === 0;

  return (
    <div className="grid gap-3 md:grid-cols-[minmax(280px,360px)_1fr]">
      <div className="space-y-2 self-start md:sticky md:top-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar espaço, pasta ou lista…" className="w-full rounded-md border border-gray-300 py-1.5 pl-8 pr-8 text-sm focus:border-marca-primary focus:outline-none" />
          {busca && (
            <button type="button" aria-label="Limpar busca" onClick={() => setBusca("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100"><X className="size-3.5" /></button>
          )}
        </div>
        <div className="max-h-[55vh] space-y-0.5 overflow-y-auto pr-1">
          {nadaAchado && <p className="px-2 py-3 text-xs text-gray-400">Nada encontrado.</p>}
          {arvore.map((e) => {
            const semEsp = ehGrupoSemEspaco(e);
            const fechado = fechados.has(chaveRecurso("space", e.id)) && !busca;
            return (
              <div key={e.id}>
                {semEsp ? (
                  <p className="px-2 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Sem espaço</p>
                ) : (
                  linha("space", e.id, e.nome, 0, e.pastas.length + e.listas.length > 0)
                )}
                {!fechado && (
                  <>
                    {e.pastas.map((p) => {
                      const pf = fechados.has(chaveRecurso("folder", p.id)) && !busca;
                      return (
                        <div key={p.id}>
                          {linha("folder", p.id, p.nome, 1, p.listas.length > 0)}
                          {!pf && p.listas.map((l) => linha("list", l.id, l.nome, 2))}
                        </div>
                      );
                    })}
                    {e.listas.map((l) => linha("list", l.id, l.nome, semEsp ? 0 : 1))}
                  </>
                )}
              </div>
            );
          })}
        </div>
        <p className="px-1 text-[10px] text-gray-400">Equipes contam as dadas ali e as herdadas de cima. <Globe className="inline size-3 text-emerald-600" /> = aberta para toda a Gestão.</p>
      </div>

      <div className="min-w-0">
        {sel ? (
          <PainelDoRecurso key={`${sel.tipo}:${sel.id}`} d={d} recurso={sel} pedirMotivo={pedirMotivo} executar={executar} gravando={gravando} />
        ) : (
          <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-gray-200 p-6 text-center">
            <FolderTree className="size-6 text-gray-300" />
            <p className="text-sm font-medium text-gray-700">Escolha um espaço, pasta ou lista</p>
            <p className="max-w-md text-sm text-gray-500">
              Você vê quem pode ver, as equipes que entram ali e de onde vem cada uma, e dá ou tira o acesso de uma equipe sem sair
              daqui. Na lista, aparecem também as pessoas, uma a uma.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
