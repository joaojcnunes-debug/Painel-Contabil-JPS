"use client";

// Tokens de acesso para usar o Painel dentro do Claude (servidor MCP /api/mcp).
// O token aparece uma única vez, logo depois de criado.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, KeyRound, Loader2, Sparkles } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Field";
import { formatDate } from "@/lib/utils";

type TokenIA = {
  id: string;
  nome: string;
  prefixo: string;
  criado_em: string;
  ultimo_uso: string | null;
  revogado_em: string | null;
};

function Copiavel({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="flex items-start gap-2">
      <pre className="flex-1 whitespace-pre-wrap break-all rounded-md bg-gray-900 px-3 py-2 text-[11px] text-gray-100">
        {texto}
      </pre>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard.writeText(texto).then(() => {
            setOk(true);
            setTimeout(() => setOk(false), 1500);
          });
        }}
        className="rounded border border-card-border p-1.5 text-gray-600 hover:text-verde-primary"
        title="Copiar"
      >
        {ok ? <Check size={13} /> : <Copy size={13} />}
      </button>
    </div>
  );
}

export function ConectarClaude() {
  const qc = useQueryClient();
  const [nome, setNome] = useState("");
  const [criando, setCriando] = useState(false);
  const [novo, setNovo] = useState<string | null>(null);

  const { data: tokens = [], isLoading } = useQuery({
    queryKey: ["ia-tokens"],
    queryFn: async (): Promise<TokenIA[]> => {
      const r = await fetch("/api/ia/tokens");
      const j = await r.json();
      if (!j.ok) throw new Error(j.erro);
      return j.tokens;
    },
  });

  const url =
    typeof window !== "undefined" ? `${window.location.origin}/api/mcp` : "/api/mcp";

  async function criar() {
    setCriando(true);
    try {
      const r = await fetch("/api/ia/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome: nome.trim() || "Claude" }),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.erro);
      setNovo(j.token);
      setNome("");
      qc.invalidateQueries({ queryKey: ["ia-tokens"] });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCriando(false);
    }
  }

  async function revogar(id: string) {
    if (!confirm("Revogar este token? O Claude que usa ele perde o acesso na hora.")) return;
    const r = await fetch(`/api/ia/tokens?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    const j = await r.json();
    if (!j.ok) toast.error(j.erro);
    qc.invalidateQueries({ queryKey: ["ia-tokens"] });
  }

  const ativos = tokens.filter((t) => !t.revogado_em);

  return (
    <div className="mt-4 bg-white border border-card-border rounded-xl p-6">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-lg bg-verde-light flex items-center justify-center text-verde-dark">
          <Sparkles size={20} />
        </div>
        <div>
          <h3 className="font-serif text-base font-semibold text-verde-dark">Conectar ao Claude</h3>
          <p className="text-xs text-gray-500">
            Use o Painel de dentro do Claude Code ou do app do Claude, com as suas permissões
          </p>
        </div>
      </div>

      {novo ? (
        <div className="space-y-3 text-sm">
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Copie agora: este token não aparece de novo. Quem tiver o token age no Painel em seu nome.
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-gray-700">Token</div>
            <Copiavel texto={novo} />
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-gray-700">Claude Code (terminal)</div>
            <Copiavel
              texto={`claude mcp add --transport http painel-contabil ${url} --header "Authorization: Bearer ${novo}"`}
            />
          </div>
          <div>
            <div className="mb-1 text-xs font-medium text-gray-700">
              App do Claude (claude_desktop_config.json)
            </div>
            <Copiavel
              texto={JSON.stringify(
                {
                  mcpServers: {
                    "painel-contabil": {
                      command: "npx",
                      args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${novo}`],
                    },
                  },
                },
                null,
                2
              )}
            />
          </div>
          <Button variant="secondary" onClick={() => setNovo(null)}>
            Já copiei
          </Button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            className={inputClass}
            placeholder="Nome do acesso (ex.: Notebook do escritório)"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            maxLength={80}
          />
          <Button onClick={criar} disabled={criando} className="flex items-center gap-1.5 whitespace-nowrap">
            {criando ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
            Gerar token
          </Button>
        </div>
      )}

      <div className="mt-5">
        <div className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
          Tokens ativos
        </div>
        {isLoading ? (
          <div className="text-sm text-gray-500">Carregando…</div>
        ) : ativos.length === 0 ? (
          <div className="text-sm text-gray-500">Nenhum token ativo.</div>
        ) : (
          <ul className="divide-y divide-card-border text-sm">
            {ativos.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <div className="truncate font-medium text-gray-800">{t.nome}</div>
                  <div className="text-[11px] text-gray-500">
                    {t.prefixo}… · criado em {formatDate(t.criado_em)} ·{" "}
                    {t.ultimo_uso ? `último uso ${formatDate(t.ultimo_uso)}` : "nunca usado"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => revogar(t.id)}
                  className="text-xs text-red-alert hover:underline whitespace-nowrap"
                >
                  Revogar
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
