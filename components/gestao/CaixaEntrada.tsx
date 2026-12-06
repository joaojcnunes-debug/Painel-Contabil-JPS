"use client";

import { useMemo, useState } from "react";
import { Bell, UserPlus, ArrowRightLeft, MessageSquare, AtSign, Check, CheckCheck, CalendarClock, AlertTriangle, ShieldQuestion, X, ChevronDown, ChevronRight, KeyRound } from "lucide-react";
import { PRIORIDADES, useAprovacoesPendentes, useDecidirAprovacao, type GestaoAprovacao, type GestaoNotificacao, type GestaoTarefa, type GestaoStatus, type GestaoQuadro } from "@/lib/hooks/useGestao";
import { useUserStore } from "@/lib/store";
import { useMeusNiveisQuadros, nivelPodeEditar } from "@/lib/hooks/useGestaoAcesso";
import { useComentariosParaMim, type ComentarioParaMim } from "@/lib/hooks/useGestao";

function quando(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}
function diasAte(iso: string): number {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return Math.round((new Date(iso + "T00:00:00").getTime() - hoje.getTime()) / 86_400_000);
}
const fmtPrazo = (iso: string) => { const [, m, d] = iso.split("-"); return `${d}/${m}`; };
const corPrioridade = (p: string) => PRIORIDADES.find((x) => x.value === p)?.cor ?? "#94a3b8";

function IconeNotif({ tipo }: { tipo: string }) {
  if (tipo === "atribuicao") return <UserPlus className="size-4 text-marca-primary" />;
  if (tipo === "status") return <ArrowRightLeft className="size-4 text-indigo-500" />;
  if (tipo === "comentario") return <MessageSquare className="size-4 text-amber-500" />;
  if (tipo === "mencao") return <AtSign className="size-4 text-pink-500" />;
  if (tipo === "comentario_atribuido") return <MessageSquare className="size-4 text-marca-primary" />;
  if (tipo === "prazo_atendimento") return <AlertTriangle className="size-4 text-red-500" />;
  // 0.3.355 (Etapa 4b): pedido de acesso (para o gestor) e a resposta (para quem pediu).
  if (tipo === "pedido_acesso" || tipo === "acesso_decidido") return <KeyRound className="size-4 text-amber-600" />;
  return <Bell className="size-4 text-gray-400" />;
}

export default function CaixaEntrada({
  notificacoes,
  tarefas,
  quadros,
  statusMap,
  onAbrirNotif,
  onMarcarLida,
  onAbrirTarefa,
  souGestor,
  onAbrirComentario,
}: {
  /** Owner/admin da Gestão: decide qualquer aprovação (inclusive as sem aprovador). */
  souGestor: boolean;
  notificacoes: GestaoNotificacao[];
  tarefas: GestaoTarefa[];
  quadros: GestaoQuadro[];
  statusMap: Map<string, GestaoStatus>;
  onAbrirNotif: (n: GestaoNotificacao) => void;
  onMarcarLida: (id: string) => void;
  onAbrirTarefa: (t: GestaoTarefa) => void;
  /** v341 (Painel v353): abrir a tarefa de um comentário atribuído a mim. */
  onAbrirComentario?: (c: ComentarioParaMim) => void;
}) {
  const { data: paraMim = [] } = useComentariosParaMim();
  const naoLidas = useMemo(() => notificacoes.filter((n) => !n.lida), [notificacoes]);
  // Lidas ficam recolhidas: são o histórico que "Marcar todas como lidas" produz e que
  // "Limpar notificações" apaga — sem esta seção o Limpar não teria efeito visível.
  const lidas = useMemo(() => notificacoes.filter((n) => n.lida), [notificacoes]);
  const [mostrarLidas, setMostrarLidas] = useState(false);
  const nomeQuadro = useMemo(() => new Map(quadros.map((q) => [q.id_quadro, q.nome])), [quadros]);

  const meuEmail = useUserStore((s) => s.user?.email ?? null);
  const { data: aprovacoes = [] } = useAprovacoesPendentes();
  const tituloTarefa = useMemo(() => new Map(tarefas.map((t) => [t.id_tarefa, t.titulo])), [tarefas]);
  // Mostra as pendências que ESTE usuário decide: designadas a ele, ou sem aprovador fixo quando ele
  // PODE decidir — a mesma regra do gestao_decidir_aprovacao (v315): gestor (owner/admin) ou quem
  // edita a lista da tarefa. Antes as sem aprovador apareciam para todos e o banco recusava a decisão.
  const idsQuadrosSemAprovador = useMemo(
    () => [...new Set(aprovacoes.filter((a) => !a.aprovador_email && a.id_quadro).map((a) => a.id_quadro!))].sort(),
    [aprovacoes],
  );
  const niveis = useMeusNiveisQuadros(idsQuadrosSemAprovador, !souGestor);
  const pendencias = useMemo(() => {
    const e = (meuEmail ?? "").toLowerCase();
    // Painel 0.3.919: o gestor (owner/admin) vê todas — o banco já o deixa decidir (gestao_decidir_aprovacao).
    if (souGestor) return aprovacoes;
    return aprovacoes.filter((a) => {
      if (a.aprovador_email) return a.aprovador_email.toLowerCase() === e;
      return souGestor || (!!a.id_quadro && nivelPodeEditar(niveis.get(a.id_quadro)));
    });
  }, [aprovacoes, meuEmail, souGestor, niveis]);

  const atencao = useMemo(() => {
    return tarefas
      .filter((t) => {
        if (!t.prazo) return false;
        const st = statusMap.get(`${t.id_quadro}|${t.status}`);
        if (st?.tipo === "concluido") return false;
        return diasAte(t.prazo) <= 7;
      })
      .sort((a, b) => (a.prazo ?? "").localeCompare(b.prazo ?? ""));
  }, [tarefas, statusMap]);

  const vazio = naoLidas.length === 0 && atencao.length === 0 && pendencias.length === 0 && paraMim.length === 0;

  return (
    <div className="mt-5 space-y-6">
      {pendencias.length > 0 && (
        <section>
          <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-gray-700">
            <ShieldQuestion className="size-4 text-amber-600" />
            Aprovações pendentes <span className="text-gray-400">({pendencias.length})</span>
          </h2>
          <ul className="space-y-1.5">
            {pendencias.map((a) => (
              <AprovacaoLinha
                key={a.id}
                aprovacao={a}
                titulo={tituloTarefa.get(a.id_tarefa) ?? a.id_tarefa}
                onAbrir={() => {
                  const t = tarefas.find((x) => x.id_tarefa === a.id_tarefa);
                  if (t) onAbrirTarefa(t);
                }}
              />
            ))}
          </ul>
        </section>
      )}

      {vazio && (
        <div className="rounded-xl border border-gray-200 bg-white py-12 text-center">
          <CheckCheck className="mx-auto size-10 text-green-500" />
          <p className="mt-2 text-sm font-medium text-gray-700">Tudo em dia!</p>
          <p className="text-xs text-gray-400">Sem notificações novas nem prazos próximos.</p>
        </div>
      )}

        {paraMim.length > 0 && (
          <section>
            <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-gray-700">
              <MessageSquare className="size-4 text-marca-primary" />
              Comentários para você resolver <span className="text-gray-400">({paraMim.length})</span>
            </h2>
            <ul className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
              {paraMim.map((c) => (
                <li key={c.id_comentario}>
                  <button type="button" onClick={() => onAbrirComentario?.(c)} className="flex w-full items-start gap-3 px-3 py-2.5 text-left hover:bg-gray-50">
                    <MessageSquare className="mt-0.5 size-4 shrink-0 text-amber-500" />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 whitespace-pre-wrap break-words text-sm text-gray-800">{c.texto}</p>
                      <p className="mt-0.5 truncate text-[11px] text-gray-400">
                        {c.autor ?? "Alguém"} · {quando(c.created_at)} · em “{c.gestao_tarefas?.titulo ?? c.id_tarefa}”
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

      {naoLidas.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-gray-700">Não lidas <span className="text-gray-400">({naoLidas.length})</span></h2>
          <ul className="space-y-1.5">
            {naoLidas.map((n) => (
              <li key={n.id} className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2">
                <IconeNotif tipo={n.tipo} />
                <button type="button" onClick={() => onAbrirNotif(n)} className="flex-1 truncate text-left text-sm text-gray-700 hover:text-marca-primary" title={n.titulo}>
                  {n.titulo}
                </button>
                <span className="shrink-0 text-[11px] text-gray-400">{quando(n.created_at)}</span>
                <button type="button" onClick={() => onMarcarLida(n.id)} title="Marcar como lida" className="shrink-0 rounded p-1 text-gray-400 hover:bg-green-50 hover:text-green-600">
                  <Check className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {lidas.length > 0 && (
        <section>
          <button type="button" onClick={() => setMostrarLidas((v) => !v)} className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-gray-500 hover:text-gray-700">
            {mostrarLidas ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            Lidas <span className="font-normal text-gray-400">({lidas.length})</span>
          </button>
          {mostrarLidas && (
            <ul className="space-y-1.5">
              {lidas.map((n) => (
                <li key={n.id} className="flex items-center gap-2 rounded-lg border border-gray-100 bg-gray-50/60 px-3 py-2">
                  <IconeNotif tipo={n.tipo} />
                  <button type="button" onClick={() => onAbrirNotif(n)} className="flex-1 truncate text-left text-sm text-gray-500 hover:text-marca-primary" title={n.titulo}>
                    {n.titulo}
                  </button>
                  <span className="shrink-0 text-[11px] text-gray-400">{quando(n.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {atencao.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-gray-700">Precisam de atenção <span className="text-gray-400">({atencao.length})</span></h2>
          <ul className="space-y-1.5">
            {atencao.map((t) => {
              const d = diasAte(t.prazo!);
              const atrasada = d < 0;
              return (
                <li key={t.id_tarefa}>
                  <button type="button" onClick={() => onAbrirTarefa(t)} className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-left hover:border-gray-300 hover:shadow-sm">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: corPrioridade(t.prioridade) }} />
                    <span className="flex-1 truncate text-sm text-gray-700" title={t.titulo}>{t.titulo}</span>
                    <span className="shrink-0 text-[11px] text-gray-400">{nomeQuadro.get(t.id_quadro) ?? ""}</span>
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium ${atrasada ? "bg-red-50 text-red-600" : "bg-gray-100 text-gray-500"}`}>
                      {atrasada ? <AlertTriangle className="size-3" /> : <CalendarClock className="size-3" />}
                      {atrasada ? `${Math.abs(d)}d atrás` : d === 0 ? "hoje" : `${fmtPrazo(t.prazo!)}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function AprovacaoLinha({ aprovacao, titulo, onAbrir }: { aprovacao: GestaoAprovacao; titulo: string; onAbrir: () => void }) {
  const [motivo, setMotivo] = useState("");
  const decidir = useDecidirAprovacao();
  const ocupado = decidir.isPending;

  return (
    <li className="rounded-lg border border-amber-200 bg-amber-50/40 px-3 py-2">
      <div className="flex items-center gap-2">
        <ShieldQuestion className="size-4 shrink-0 text-amber-600" />
        <button type="button" onClick={onAbrir} className="flex-1 truncate text-left text-sm font-medium text-gray-700 hover:text-marca-primary" title={titulo}>
          {titulo}
        </button>
        <span className="shrink-0 text-[11px] text-gray-400">{quando(aprovacao.created_at)}</span>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="text"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          placeholder="Motivo (opcional)"
          disabled={ocupado}
          className="min-w-0 flex-1 rounded border border-gray-200 bg-white px-2 py-1 text-xs text-gray-700 placeholder:text-gray-400 focus:border-marca-primary focus:outline-none"
        />
        <button
          type="button"
          disabled={ocupado}
          onClick={() => decidir.mutate({ id: aprovacao.id, decisao: "aprovada", motivo: motivo || null })}
          className="inline-flex shrink-0 items-center gap-1 rounded bg-green-600 px-2 py-1 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
        >
          <Check className="size-3.5" /> Aprovar
        </button>
        <button
          type="button"
          disabled={ocupado}
          onClick={() => decidir.mutate({ id: aprovacao.id, decisao: "rejeitada", motivo: motivo || null })}
          className="inline-flex shrink-0 items-center gap-1 rounded bg-red-600 px-2 py-1 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
        >
          <X className="size-3.5" /> Rejeitar
        </button>
      </div>
    </li>
  );
}
