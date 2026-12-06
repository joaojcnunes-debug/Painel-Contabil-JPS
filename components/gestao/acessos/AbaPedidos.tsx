"use client";

import { useMemo, useState } from "react";
import { Check, KeyRound, X } from "lucide-react";
import AvatarPessoa from "@/components/gestao/AvatarPessoa";
import SeletorNivel from "@/components/gestao/SeletorNivel";
import { useDecidirPedido, usePedidosAcesso, type PedidoAcesso } from "@/lib/hooks/useGestaoAcesso";
import { cadeiaDoRecurso, equipesDoRecurso } from "@/lib/gestao/acessos";
import type { GestaoNivel } from "@/lib/gestao/niveis";
import { cn, fmtData } from "@/lib/utils";
import type { DadosAcessos } from "./useDadosAcessos";

const inputCls = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-marca-primary focus:outline-none";

/** Um pedido pendente: escolher a equipe (as que já alcançam a lista primeiro) e o papel, aprovar ou recusar. */
function LinhaPedido({ d, p }: { d: DadosAcessos; p: PedidoAcesso }) {
  const decidir = useDecidirPedido();
  const daLista = useMemo(() => equipesDoRecurso(d.arvore, "list", p.id_quadro, d.acessos).map((e) => e.id_equipe), [d.arvore, d.acessos, p.id_quadro]);
  const ativas = d.equipes.filter((e) => e.ativo);
  const comAcesso = ativas.filter((e) => daLista.includes(e.id));
  const semAcesso = ativas.filter((e) => !daLista.includes(e.id));
  const [equipe, setEquipe] = useState(comAcesso[0]?.id ?? "");
  const [nivel, setNivel] = useState<GestaoNivel>("edit_all");
  const [resposta, setResposta] = useState("");
  const caminho = [...cadeiaDoRecurso(d.arvore, "list", p.id_quadro)].reverse().map((r) => r.nome).join(" › ");
  const nome = d.nomePorEmail.get(p.solicitante) ?? p.solicitante;
  const equipeSemAcesso = !!equipe && !daLista.includes(equipe);

  return (
    <div className="space-y-2 rounded-lg border border-gray-200 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <AvatarPessoa nome={nome} className="size-7 text-[10px]" />
        <p className="min-w-0 flex-1 text-sm text-gray-800">
          <strong>{nome}</strong> pede acesso a <strong>{caminho}</strong>
        </p>
        <span className="text-[11px] text-gray-400">{fmtData(p.criado_em)}</span>
      </div>
      {p.mensagem && <p className="rounded-md bg-gray-50 px-2 py-1.5 text-xs italic text-gray-600">&ldquo;{p.mensagem}&rdquo;</p>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-gray-500">Entra na equipe</span>
        <select value={equipe} onChange={(e) => setEquipe(e.target.value)} className={inputCls} aria-label="Equipe">
          <option value="">Escolha…</option>
          {comAcesso.length > 0 && (
            <optgroup label="Já têm acesso a esta lista">
              {comAcesso.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
            </optgroup>
          )}
          {semAcesso.length > 0 && (
            <optgroup label="Outras (ganham acesso a esta lista)">
              {semAcesso.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
            </optgroup>
          )}
        </select>
        <span className="text-xs text-gray-500">como</span>
        <SeletorNivel value={nivel} onChange={setNivel} className={inputCls} />
      </div>
      {equipeSemAcesso && <p className="text-[11px] text-amber-700">Esta equipe ainda não acessa a lista: ao aprovar, a equipe inteira ganha acesso a ela.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input value={resposta} onChange={(e) => setResposta(e.target.value)} placeholder="Resposta para a pessoa (opcional)" className={`${inputCls} min-w-[12rem] flex-1`} />
        <button type="button" disabled={decidir.isPending} onClick={() => decidir.mutate({ id: p.id, aprovar: false, resposta })} className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          <X className="size-4" /> Recusar
        </button>
        <button type="button" disabled={decidir.isPending || !equipe} onClick={() => decidir.mutate({ id: p.id, aprovar: true, idEquipe: equipe, nivel, resposta })} className="inline-flex items-center gap-1 rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
          <Check className="size-4" /> Aprovar
        </button>
      </div>
    </div>
  );
}

/**
 * Pedidos de acesso (Etapa 4b de Membros e acessos, 0.3.355, banco v384): os pendentes para decidir e os últimos
 * decididos. Aprovar põe a pessoa na equipe escolhida com o papel; se a equipe ainda não alcança a lista, ela ganha
 * acesso à lista. Quem pediu é avisado nos dois casos.
 */
export default function AbaPedidos({ d }: { d: DadosAcessos }) {
  const { data: pedidos = [], isLoading } = usePedidosAcesso(true);
  const pendentes = pedidos.filter((p) => p.status === "pendente");
  const decididos = pedidos.filter((p) => p.status !== "pendente").slice(0, 15);
  return (
    <div className="space-y-3">
      {isLoading && <p className="text-sm text-gray-400">Carregando…</p>}
      {!isLoading && pendentes.length === 0 && (
        <p className="flex items-center gap-2 rounded-lg border border-dashed border-gray-200 p-4 text-sm text-gray-400">
          <KeyRound className="size-4" /> Nenhum pedido de acesso esperando resposta.
        </p>
      )}
      {pendentes.map((p) => <LinhaPedido key={p.id} d={d} p={p} />)}
      {decididos.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-gray-600">Decididos</p>
          <div className="space-y-1">
            {decididos.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                <span className={cn("rounded-full px-2 py-0.5 font-medium", p.status === "aprovado" ? "bg-emerald-50 text-emerald-800" : "bg-gray-100 text-gray-600")}>{p.status}</span>
                <span className="min-w-0 flex-1 truncate">
                  {d.nomePorEmail.get(p.solicitante) ?? p.solicitante} → {[...cadeiaDoRecurso(d.arvore, "list", p.id_quadro)].reverse().map((r) => r.nome).join(" › ")}
                  {p.id_equipe && ` (equipe ${d.nomeEquipe.get(p.id_equipe) ?? "?"})`}
                </span>
                <span className="text-gray-400">{p.decidido_em ? fmtData(p.decidido_em) : ""} {p.decidido_por ? `· ${d.nomePorEmail.get(p.decidido_por.toLowerCase()) ?? p.decidido_por}` : ""}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
