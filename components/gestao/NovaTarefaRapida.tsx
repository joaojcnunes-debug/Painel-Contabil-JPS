"use client";

import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { Plus, X, Loader2 } from "lucide-react";
import { useUserStore } from "@/lib/store";
import { useSalvarTarefa, useRegistrarAtividade, useCamposQuadro, type PrioridadeTarefa, type StatusTarefa } from "@/lib/hooks/useGestao";
import { CAMPO_PRODUTOS_ID, REGIAO_PRODUTOS_LIGADO, REGIOES, comRegiao } from "@/lib/gestao/regiao-produtos";
import ListaSuspensaMultipla from "@/components/gestao/ListaSuspensaMultipla";

// 17/11/2026 (pedido do usuário): Região obrigatória em toda tarefa. A última escolhida fica lembrada neste navegador,
// para criar várias da mesma unidade em sequência sem escolher de novo.
const CHAVE_REGIAO = "gestao:nova-rapida:regiao";
const lerRegiao = () => {
  try {
    const r = localStorage.getItem(CHAVE_REGIAO) ?? "";
    return REGIOES.some((x) => x.tag === r) ? r : "";
  } catch {
    return "";
  }
};
const guardarRegiao = (r: string) => {
  try {
    localStorage.setItem(CHAVE_REGIAO, r);
  } catch {
    /* sem armazenamento: vale só nesta visita */
  }
};

/**
 * "+ Adicionar tarefa" no pé da coluna do quadro (como no Trello): escreve o título, Enter cria a tarefa
 * ali mesmo, sem abrir a janela, e a caixa continua aberta para a próxima. Esc ou X fecha.
 * Grava do mesmo jeito que a janela "Nova tarefa" (useSalvarTarefa + "criada" no histórico), então as
 * automações de tarefa criada rodam no banco igual. Os outros campos ficam para quando abrir a tarefa.
 * 17/11/2026: a Região é obrigatória também aqui (seletor embaixo do título).
 * 0.3.318 (23/11/2026, pedido do João): no quadro que tem o campo Produtos (o Comercial), pede também os Produtos,
 * como o formulário — as automações de roteamento dependem deles. Ficam escolhidos para a próxima, como a Região.
 */
export default function NovaTarefaRapida({ idQuadro, status, prioridade, ordem }: {
  idQuadro: string;
  status: StatusTarefa;
  /** Quadro agrupado por prioridade: a tarefa nasce com a prioridade da coluna. */
  prioridade?: PrioridadeTarefa;
  /** Posição no fim da coluna (perto da caixa), para a pessoa ver a tarefa que acabou de criar. */
  ordem?: number;
}) {
  const [aberto, setAberto] = useState(false);
  const [titulo, setTitulo] = useState("");
  const [regiao, setRegiao] = useState(lerRegiao);
  const regiaoRef = useRef<HTMLSelectElement>(null);
  const salvar = useSalvarTarefa();
  const registrarAtiv = useRegistrarAtividade();
  const userNome = useUserStore((s) => s.user?.nome ?? null);
  const caixaRef = useRef<HTMLTextAreaElement>(null);
  const { data: campos = [] } = useCamposQuadro(REGIAO_PRODUTOS_LIGADO && aberto ? idQuadro : null);
  const campoProdutos = campos.find((c) => c.id === CAMPO_PRODUTOS_ID) ?? null;
  const [produtos, setProdutos] = useState<string[]>([]);

  function fechar() {
    setTitulo("");
    setAberto(false);
  }

  async function criar() {
    const t = titulo.trim();
    if (!t || salvar.isPending) return;
    if (REGIAO_PRODUTOS_LIGADO && !regiao) {
      toast.error("Escolha a Região da tarefa.");
      regiaoRef.current?.focus();
      return;
    }
    try {
      const id = await salvar.mutateAsync({
        id_quadro: idQuadro, titulo: t, status, prioridade: prioridade ?? "Media", ordem, etiquetas: REGIAO_PRODUTOS_LIGADO ? comRegiao([], regiao) : [],
        ...(REGIAO_PRODUTOS_LIGADO && campoProdutos && produtos.length ? { campos: { [CAMPO_PRODUTOS_ID]: produtos } } : {}),
      });
      registrarAtiv.mutate({ id_tarefa: id, ator: userNome, eventos: [{ acao: "criada" }] });
      setTitulo("");
      toast.success("Tarefa criada");
    } catch {
      // useSalvarTarefa já avisou o erro; o título continua na caixa para tentar de novo.
    } finally {
      requestAnimationFrame(() => caixaRef.current?.focus());
    }
  }

  if (!aberto) {
    return (
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="mt-2 flex w-full items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-sm font-medium text-gray-500 transition hover:bg-gray-100 hover:text-gray-700"
      >
        <Plus className="size-4" /> Adicionar tarefa
      </button>
    );
  }

  return (
    <div className="mt-2 space-y-1.5">
      <textarea
        ref={caixaRef}
        autoFocus
        rows={2}
        value={titulo}
        disabled={salvar.isPending}
        onChange={(e) => setTitulo(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); criar(); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); }
        }}
        // Clicou fora sem escrever nada: fecha, como no Trello. Com texto, a caixa fica (nada se perde). Ir para a Região
        // (o seletor logo abaixo) não conta como sair.
        onBlur={(e) => { if (e.relatedTarget !== regiaoRef.current && !titulo.trim() && !salvar.isPending) setAberto(false); }}
        placeholder="Título da tarefa…"
        aria-label="Título da nova tarefa"
        className="w-full resize-none rounded-lg border border-gray-300 bg-white px-2.5 py-2 text-sm shadow-sm focus:border-marca-primary focus:outline-none focus:ring-1 focus:ring-marca-primary/30 disabled:opacity-60"
      />
      {REGIAO_PRODUTOS_LIGADO && (
      <select
        ref={regiaoRef}
        value={regiao}
        disabled={salvar.isPending}
        required
        aria-required
        aria-invalid={!regiao}
        aria-label="Região da nova tarefa (obrigatória)"
        onChange={(e) => {
          setRegiao(e.target.value);
          guardarRegiao(e.target.value);
          requestAnimationFrame(() => caixaRef.current?.focus());
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); }
        }}
        className={`w-full rounded-lg border bg-white px-2 py-1.5 text-xs shadow-sm focus:border-marca-primary focus:outline-none focus:ring-1 focus:ring-marca-primary/30 disabled:opacity-60 ${regiao ? "border-gray-300 text-gray-700" : "border-red-300 text-red-700"}`}
      >
        <option value="">Região (obrigatória)…</option>
        {REGIOES.map((r) => <option key={r.tag} value={r.tag}>{r.label}</option>)}
      </select>
      )}
      {REGIAO_PRODUTOS_LIGADO && campoProdutos && (
        <div title="Produtos (as automações de roteamento usam este campo)">
          <ListaSuspensaMultipla opcoes={campoProdutos.opcoes ?? []} valor={produtos} onChange={setProdutos} disabled={salvar.isPending} />
          {!produtos.length && <p className="mt-0.5 text-[11px] text-amber-700">Sem Produtos, o roteamento para a unidade não roda ao concluir.</p>}
        </div>
      )}
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={criar}
          disabled={!titulo.trim() || (REGIAO_PRODUTOS_LIGADO && !regiao) || salvar.isPending}
          className="inline-flex items-center gap-1.5 rounded-md bg-marca-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-marca-accent disabled:opacity-50"
        >
          {salvar.isPending && <Loader2 className="size-3.5 animate-spin" />} Adicionar
        </button>
        <button type="button" onClick={fechar} aria-label="Cancelar" title="Cancelar (Esc)" className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
          <X className="size-4" />
        </button>
        <span className="ml-auto text-[11px] text-gray-400">Enter cria</span>
      </div>
    </div>
  );
}
