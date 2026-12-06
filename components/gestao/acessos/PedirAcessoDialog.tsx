"use client";

import { useEffect, useMemo, useState } from "react";
import { Clock, KeyRound, List, Search } from "lucide-react";
import Modal from "@/components/gestao/ui/Modal";
import { useListasSemAcesso, usePedidosAcesso, usePedirAcesso } from "@/lib/hooks/useGestaoAcesso";
import { cn, fmtData } from "@/lib/utils";

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Pedir acesso a uma lista (Etapa 4b de Membros e acessos, 0.3.355, banco v384; como o "Request access" do ClickUp):
 * mostra só o NOME e o caminho das listas que a pessoa não vê (nada das tarefas). O pedido avisa os gestores da Gestão,
 * que aprovam pondo a pessoa numa equipe. Abaixo, os meus pedidos e a situação de cada um.
 */
export default function PedirAcessoDialog({ open, onClose, idQuadroInicial }: { open: boolean; onClose: () => void; idQuadroInicial?: string | null }) {
  const listas = useListasSemAcesso(open);
  const pedidos = usePedidosAcesso(open);
  const pedir = usePedirAcesso();
  const [busca, setBusca] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [mensagem, setMensagem] = useState("");

  useEffect(() => {
    if (open) { setSel(idQuadroInicial ?? null); setMensagem(""); setBusca(""); }
  }, [open, idQuadroInicial]);

  const visiveis = useMemo(() => {
    const q = norm(busca.trim());
    return (listas.data ?? []).filter((l) => !q || norm(l.caminho).includes(q));
  }, [listas.data, busca]);
  const escolhida = (listas.data ?? []).find((l) => l.id_quadro === sel) ?? null;
  const nomeDaLista = useMemo(() => new Map((listas.data ?? []).map((l) => [l.id_quadro, l.caminho])), [listas.data]);
  const meus = pedidos.data ?? [];

  async function enviar() {
    if (!escolhida || escolhida.pedido_pendente) return;
    await pedir.mutateAsync({ idQuadro: escolhida.id_quadro, mensagem: mensagem.trim() });
    setMensagem("");
  }

  return (
    <Modal open={open} onClose={onClose} title="Pedir acesso a uma lista" size="lg">
      <div className="space-y-3">
        <p className="text-sm text-gray-600">Escolha a lista. Os gestores da Gestão recebem o pedido e, se aprovarem, você entra numa equipe com acesso a ela.</p>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar lista pelo nome, pasta ou espaço…" className="w-full rounded-md border border-gray-300 py-1.5 pl-8 pr-2 text-sm focus:border-marca-primary focus:outline-none" />
        </div>
        <div className="max-h-56 space-y-0.5 overflow-auto rounded-md border border-gray-100 p-1">
          {listas.isLoading && <p className="px-2 py-3 text-xs text-gray-400">Carregando…</p>}
          {!listas.isLoading && visiveis.length === 0 && (
            <p className="px-2 py-3 text-xs text-gray-400">{(listas.data ?? []).length ? "Nenhuma lista com esse nome." : "Você já vê todas as listas."}</p>
          )}
          {visiveis.map((l) => (
            <button
              key={l.id_quadro}
              type="button"
              onClick={() => setSel(l.id_quadro)}
              className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm", sel === l.id_quadro ? "bg-marca-light text-marca-primary" : "text-gray-700 hover:bg-gray-50")}
            >
              <List className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{l.caminho}</span>
              {l.pedido_pendente && <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-medium text-amber-800">pedido enviado</span>}
            </button>
          ))}
        </div>
        {escolhida && (
          <div className="space-y-2 rounded-lg border border-gray-200 p-3">
            <p className="text-sm font-medium text-gray-800">{escolhida.caminho}</p>
            {escolhida.pedido_pendente ? (
              <p className="flex items-center gap-1 text-xs text-amber-700"><Clock className="size-3.5" /> Você já pediu acesso a esta lista. Aguarde a resposta dos gestores.</p>
            ) : (
              <>
                <textarea value={mensagem} onChange={(e) => setMensagem(e.target.value)} rows={2} maxLength={500} placeholder="Por que você precisa do acesso? (opcional)" className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-marca-primary focus:outline-none" />
                <div className="flex justify-end">
                  <button type="button" onClick={enviar} disabled={pedir.isPending} className="inline-flex items-center gap-1 rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
                    <KeyRound className="size-4" /> Pedir acesso
                  </button>
                </div>
              </>
            )}
          </div>
        )}
        {meus.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-semibold text-gray-600">Meus pedidos</p>
            <div className="space-y-1">
              {meus.slice(0, 10).map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                  <span className={cn("rounded-full px-2 py-0.5 font-medium", p.status === "pendente" ? "bg-amber-50 text-amber-800" : p.status === "aprovado" ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-600")}>
                    {p.status === "pendente" ? "aguardando" : p.status}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{nomeDaLista.get(p.id_quadro) ?? "lista que você já acessa"}</span>
                  <span className="text-gray-400">{fmtData(p.criado_em)}</span>
                  {p.resposta && <span className="w-full pl-1 text-gray-500">Resposta: {p.resposta}</span>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
