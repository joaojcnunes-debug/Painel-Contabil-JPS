"use client";

// Assistente Claude: botão flutuante em todas as telas da área interna.
// Conversa com /api/ia/chat, que consulta e altera dados pelas ferramentas
// de lib/ia/ferramentas.ts. A conversa fica só nesta aba (sessionStorage).

import { useEffect, useRef, useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, Send, Sparkles, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";

type Msg = { role: "user" | "assistant"; content: string; erro?: boolean };

const CHAVE = "painel-assistente-ia";

const SUGESTOES = [
  "Resumo do escritório hoje",
  "Quais obrigações vencem esta semana?",
  "Minhas tarefas atrasadas",
  "Faturas em atraso",
];

export function AssistenteIA() {
  const pathname = usePathname();
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [texto, setTexto] = useState("");
  const [carregando, setCarregando] = useState(false);
  const fimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const salvo = sessionStorage.getItem(CHAVE);
      if (salvo) setMsgs(JSON.parse(salvo));
    } catch {
      // sem storage: conversa só em memória
    }
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAVE, JSON.stringify(msgs.slice(-40)));
    } catch {
      // idem
    }
    fimRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, aberto]);

  async function enviar(pergunta: string) {
    const p = pergunta.trim();
    if (!p || carregando) return;
    const historico: Msg[] = [...msgs, { role: "user", content: p }];
    setMsgs(historico);
    setTexto("");
    setCarregando(true);
    // Nunca fica girando para sempre: depois de 3 min desiste com mensagem clara.
    const ctrl = new AbortController();
    const limite = setTimeout(() => ctrl.abort(), 180_000);
    try {
      const r = await fetch("/api/ia/chat", {
        method: "POST",
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pagina: pathname,
          mensagens: historico.filter((m) => !m.erro).map(({ role, content }) => ({ role, content })),
        }),
      });
      const j = await r.json().catch(() => ({
        ok: false,
        erro: r.status === 504 ? "O Claude demorou demais para responder. Tente de novo." : `Erro ${r.status}`,
      }));
      if (!j.ok) throw new Error(j.erro ?? "Falha ao falar com o Claude");
      setMsgs((m) => [...m, { role: "assistant", content: j.texto }]);
      // O Claude mexeu em dados: recarrega o que estiver na tela.
      if (j.alterou) qc.invalidateQueries();
    } catch (e) {
      const msg =
        (e as Error).name === "AbortError"
          ? "O Claude demorou demais para responder. Tente de novo."
          : (e as Error).message;
      setMsgs((m) => [...m, { role: "assistant", content: msg, erro: true }]);
    } finally {
      clearTimeout(limite);
      setCarregando(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    enviar(texto);
  }

  if (!aberto) {
    return (
      <button
        onClick={() => setAberto(true)}
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-verde-primary px-4 py-3 text-sm font-medium text-white shadow-lg hover:bg-verde-accent print:hidden"
        title="Perguntar ao Claude"
      >
        <Sparkles size={16} /> Claude
      </button>
    );
  }

  return (
    <div className="fixed inset-x-3 bottom-3 z-40 flex h-[min(640px,calc(100vh-24px))] flex-col overflow-hidden rounded-xl border border-card-border bg-white shadow-2xl sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[420px] print:hidden">
      <div className="flex items-center justify-between border-b border-card-border bg-verde-dark px-4 py-2.5 text-white">
        <div className="flex items-center gap-2 text-sm font-medium">
          <Sparkles size={15} /> Assistente Claude
        </div>
        <div className="flex items-center gap-1">
          {msgs.length > 0 && (
            <button
              onClick={() => setMsgs([])}
              className="rounded p-1.5 hover:bg-white/10"
              title="Limpar conversa"
            >
              <Trash2 size={14} />
            </button>
          )}
          <button onClick={() => setAberto(false)} className="rounded p-1.5 hover:bg-white/10" title="Fechar">
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm">
        {msgs.length === 0 && (
          <div className="space-y-3 text-gray-600">
            <p>
              Pergunte sobre clientes, obrigações, faturas, NFS-e ou tarefas da Gestão. Também posso
              criar e mover tarefas, comentar e marcar obrigações como entregues.
            </p>
            <div className="flex flex-wrap gap-2">
              {SUGESTOES.map((s) => (
                <button
                  key={s}
                  onClick={() => enviar(s)}
                  className="rounded-full border border-card-border px-3 py-1 text-xs text-gray-700 hover:border-verde-primary hover:text-verde-primary"
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
            <div
              className={cn(
                "max-w-[88%] whitespace-pre-wrap break-words rounded-lg px-3 py-2",
                m.role === "user"
                  ? "bg-verde-primary text-white"
                  : m.erro
                    ? "bg-red-50 text-red-alert"
                    : "bg-gray-100 text-gray-800"
              )}
            >
              {m.content}
            </div>
          </div>
        ))}
        {carregando && (
          <div className="flex items-center gap-2 text-xs text-gray-500">
            <Loader2 size={13} className="animate-spin" /> Consultando o Painel…
          </div>
        )}
        <div ref={fimRef} />
      </div>

      <form onSubmit={onSubmit} className="flex items-end gap-2 border-t border-card-border p-3">
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              enviar(texto);
            }
          }}
          rows={2}
          placeholder="Escreva sua pergunta…"
          className="flex-1 resize-none rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-verde-primary focus:outline-none"
        />
        <button
          type="submit"
          disabled={carregando || !texto.trim()}
          className="rounded-lg bg-verde-primary p-2.5 text-white hover:bg-verde-accent disabled:opacity-50"
          title="Enviar"
        >
          <Send size={15} />
        </button>
      </form>
    </div>
  );
}
