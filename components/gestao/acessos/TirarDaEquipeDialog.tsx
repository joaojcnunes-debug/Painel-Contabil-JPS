"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, List, Loader2 } from "lucide-react";
import Modal from "@/components/gestao/ui/Modal";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { rotuloNivel } from "@/lib/gestao/niveis";
import type { Passo } from "@/components/gestao/acessos/useGravarAcessos";

export interface SaidaDaEquipe {
  idEquipe: string;
  nomeEquipe: string;
  email: string;
  nome: string;
  /** Listas que a pessoa deixa de ver ao sair (lib/gestao/equipes.ts › listasQuePerde). */
  listas: { id: string; nome: string }[];
}

/**
 * 0.3.366 (pedido do usuário em 04/12/2026): tirar alguém da equipe não apaga os vínculos dela nas tarefas, mas ver a tarefa
 * exige acesso à lista. Se nas listas que ela deixa de ver houver tarefa ou subtarefa ABERTA em que ela está (responsável,
 * seguidora, alocada), avisa e oferece manter o acesso direto como Editor · só as próprias nessas listas — ela continua
 * vendo só o que é dela. Decisão do usuário: "avisar e oferecer acesso só às próprias".
 */
export default function TirarDaEquipeDialog({
  saida,
  onClose,
  executar,
  gravando,
}: {
  saida: SaidaDaEquipe | null;
  onClose: () => void;
  executar: (passos: Passo[], motivo: string, sucesso: string) => Promise<boolean>;
  gravando: boolean;
}) {
  const [contagem, setContagem] = useState<Map<string, number> | null>(null);

  useEffect(() => {
    setContagem(null);
    if (!saida) return;
    let vivo = true;
    (async () => {
      const sb = createSupabaseBrowserClient();
      const ids = saida.listas.map((l) => l.id);
      const eu = saida.email.toLowerCase();
      const [vinc, subs, status] = await Promise.all([
        sb.from("gestao_tarefas").select("id_tarefa,id_quadro,status,gestao_tarefa_vinculados!inner(usuario_email)").in("id_quadro", ids).ilike("gestao_tarefa_vinculados.usuario_email", eu),
        sb.from("gestao_subtarefas").select("id,feito,responsavel_email,alocados,mae:gestao_tarefas!gestao_subtarefas_id_tarefa_fkey!inner(id_quadro)").in("mae.id_quadro", ids).eq("feito", false),
        sb.from("gestao_status").select("id_quadro,slug,tipo").in("id_quadro", ids),
      ]);
      const concluido = new Set(((status.data ?? []) as { id_quadro: string; slug: string; tipo: string }[]).filter((s) => s.tipo === "concluido").map((s) => `${s.id_quadro}|${s.slug}`));
      const m = new Map<string, number>();
      for (const t of (vinc.data ?? []) as unknown as { id_tarefa: string; id_quadro: string; status: string }[]) {
        if (!concluido.has(`${t.id_quadro}|${t.status}`)) m.set(t.id_quadro, (m.get(t.id_quadro) ?? 0) + 1);
      }
      for (const s of (subs.data ?? []) as unknown as { responsavel_email: string | null; alocados: { email?: string }[] | null; mae: { id_quadro: string } }[]) {
        const minha = (s.responsavel_email ?? "").toLowerCase() === eu || (s.alocados ?? []).some((a) => (a?.email ?? "").toLowerCase() === eu);
        if (minha) m.set(s.mae.id_quadro, (m.get(s.mae.id_quadro) ?? 0) + 1);
      }
      if (vivo) setContagem(m);
    })().catch(() => { if (vivo) setContagem(new Map()); });
    return () => { vivo = false; };
  }, [saida]);

  if (!saida) return null;
  const comTarefas = saida.listas.filter((l) => (contagem?.get(l.id) ?? 0) > 0);
  const total = comTarefas.reduce((n, l) => n + (contagem?.get(l.id) ?? 0), 0);
  const sair: Passo = { op: "sair_equipe", id_equipe: saida.idEquipe, email: saida.email };

  async function tirar(manter: boolean) {
    if (!saida) return;
    const passos: Passo[] = [
      ...(manter ? comTarefas.map((l): Passo => ({ op: "pessoa", email: saida.email, tipo: "list", id: l.id, nivel: "edit" })) : []),
      sair,
    ];
    const motivo = manter ? `saiu da equipe "${saida.nomeEquipe}"; mantém só as próprias nas listas com tarefa aberta` : `saiu da equipe "${saida.nomeEquipe}"`;
    const ok = await executar(passos, motivo, manter ? `${saida.nome} saiu da equipe e continua vendo as tarefas dele(a) em ${comTarefas.length} lista(s)` : `${saida.nome} saiu da equipe ${saida.nomeEquipe}`);
    if (ok) onClose();
  }

  return (
    <Modal open onClose={onClose} title={`Tirar ${saida.nome} da equipe ${saida.nomeEquipe}`} size="md">
      {!contagem ? (
        <p className="flex items-center gap-2 py-6 text-sm text-gray-500"><Loader2 className="size-4 animate-spin" /> Conferindo as tarefas abertas…</p>
      ) : (
        <div className="space-y-3 text-sm text-gray-700">
          {comTarefas.length > 0 ? (
            <>
              <p className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  {saida.nome} continua nas tarefas (nada se perde), mas deixa de ver <strong>{total} tarefa(s) ou subtarefa(s) aberta(s)</strong> em{" "}
                  {comTarefas.length} lista(s), porque não terá mais acesso a elas:
                </span>
              </p>
              <ul className="space-y-1">
                {comTarefas.map((l) => (
                  <li key={l.id} className="flex items-center gap-2"><List className="size-3.5 text-gray-400" /> {l.nome} <span className="text-xs text-gray-400">— {contagem.get(l.id)} aberta(s)</span></li>
                ))}
              </ul>
              <p className="text-xs text-gray-500">
                &quot;Manter só as próprias&quot; dá acesso direto a essas listas como <strong>{rotuloNivel("edit")}</strong>: {saida.nome} vê só as tarefas
                em que está. Se depois ela voltar a essas listas por uma equipe, a Gestão pergunta se tira esse acesso direto.
              </p>
            </>
          ) : (
            <p>{saida.nome} perde o acesso que vinha desta equipe (continua na Gestão e nas outras equipes). Não há tarefa aberta dele(a) nas listas que deixa de ver.</p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="rounded-md px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">Cancelar</button>
            <button type="button" disabled={gravando} onClick={() => tirar(false)} className="rounded-md border border-red-200 px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
              {comTarefas.length > 0 ? "Tirar mesmo assim" : "Tirar da equipe"}
            </button>
            {comTarefas.length > 0 && (
              <button type="button" disabled={gravando} onClick={() => tirar(true)} className="rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
                Manter só as próprias e tirar
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
