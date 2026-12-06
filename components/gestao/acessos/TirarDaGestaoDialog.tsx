"use client";

import { useMemo, useState } from "react";
import toast from "react-hot-toast";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, UserMinus } from "lucide-react";
import Modal from "@/components/gestao/ui/Modal";
import BuscaUnica, { type OpcaoBusca } from "./BuscaUnica";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { useTarefasAbertasDe } from "@/lib/hooks/useGestaoAcesso";
import type { TipoRecurso } from "@/lib/gestao/acessos";
import type { DadosAcessos } from "./useDadosAcessos";
import type { Passo } from "./useGravarAcessos";

/**
 * Tirar da Gestão (Etapa 3 de Membros e acessos, 0.3.353, banco v382; como o "desativar e transferir" do ClickUp/Jira):
 * mostra o que a pessoa perde (equipes e acessos diretos) e as tarefas ABERTAS em que ela está, e o gestor escolhe para
 * quem passar as tarefas em que ela é responsável (ou deixar sem responsável). Como seguidora, ela sai das abertas. As
 * concluídas ficam no nome dela. A conta do painel continua.
 */
export default function TirarDaGestaoDialog({
  d,
  email,
  onClose,
  onFeito,
  pedirMotivo,
  executar,
  gravando,
}: {
  d: DadosAcessos;
  email: string | null;
  onClose: () => void;
  onFeito: () => void;
  pedirMotivo: (titulo: string, resumo?: string) => Promise<string | null>;
  executar: (passos: Passo[], motivo: string, sucesso: string) => Promise<boolean>;
  gravando: boolean;
}) {
  const qc = useQueryClient();
  const k = (email ?? "").toLowerCase();
  const nome = d.nomePorEmail.get(k) ?? email ?? "";
  const papel = d.papelPorEmail.get(k);
  const abertas = useTarefasAbertasDe(email, !!email);
  const [destino, setDestino] = useState("");
  const [semResponsavel, setSemResponsavel] = useState(false);
  const [passando, setPassando] = useState(false);

  const equipes = d.equipeMembros.filter((m) => m.usuario_email.toLowerCase() === k).map((m) => m.id_equipe);
  const diretos = d.acessos.filter(
    (a) => !a.id_equipe && (a.usuario_email ?? "").toLowerCase() === k && a.recurso_tipo && a.recurso_tipo !== "task" && a.recurso_id,
  );
  const nResp = abertas.data?.responsavel ?? 0;
  const nSeg = abertas.data?.seguidor ?? 0;
  const opcoesDestino = useMemo<OpcaoBusca[]>(
    () =>
      d.usuarios
        .filter((u) => u.email.toLowerCase() !== k && (d.membrosAtivos.has(u.email.toLowerCase())))
        .map((u) => ({ id: u.email, titulo: u.nome, sub: u.email })),
    [d.usuarios, d.membrosAtivos, k],
  );
  const escolheuDestino = nResp === 0 || semResponsavel || !!destino;

  async function confirmar() {
    if (!email || !papel || !escolheuDestino) return;
    const paraNome = destino ? d.nomePorEmail.get(destino.toLowerCase()) ?? destino : null;
    const resumo =
      `${nome} deixa de ver a Gestão: sai de ${equipes.length} equipe(s) e perde ${diretos.length} acesso(s) direto(s).` +
      (nResp ? ` As ${nResp} tarefa(s) abertas em que é responsável ${paraNome ? `passam para ${paraNome}` : "ficam sem responsável"}.` : "") +
      (nSeg ? ` Sai de ${nSeg} tarefa(s) aberta(s) que seguia.` : "") +
      " A conta do painel continua.";
    const motivo = await pedirMotivo("Tirar da Gestão", resumo);
    if (!motivo) return;
    // 1) as tarefas abertas (antes de tirar o acesso, para o histórico do vínculo sair com o gestor como autor)
    if (nResp || nSeg) {
      setPassando(true);
      try {
        const sb = createSupabaseBrowserClient() as unknown as { rpc: (fn: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };
        const { error } = await sb.rpc("gestao_transferir_tarefas", { p_de: email, p_para: semResponsavel ? null : destino || null, p_motivo: motivo });
        if (error) {
          toast.error(`Não foi possível passar as tarefas: ${error.message}`);
          return;
        }
        for (const q of ["gestao-tarefas", "gestao-acessos", "gestao-vinculados"]) qc.invalidateQueries({ queryKey: [q] });
      } finally {
        setPassando(false);
      }
    }
    // 2) equipes, acessos diretos e o roster (como antes)
    const passos: Passo[] = [
      ...diretos.map((a) => ({ op: "pessoa" as const, email, tipo: a.recurso_tipo as TipoRecurso, id: a.recurso_id!, nivel: null })),
      ...equipes.map((id_equipe) => ({ op: "sair_equipe" as const, id_equipe, email })),
      { op: "membro", email, papel, ativo: false },
    ];
    if (await executar(passos, motivo, `${nome} saiu da Gestão${nResp && paraNome ? `; tarefas com ${paraNome}` : ""}`)) {
      onFeito();
      onClose();
    }
  }

  return (
    <Modal open={!!email} onClose={onClose} title={`Tirar da Gestão — ${nome}`} size="lg">
      <div className="space-y-3 text-sm">
        <ul className="list-disc space-y-0.5 pl-5 text-gray-700">
          <li>Sai de {equipes.length} equipe(s){equipes.length ? `: ${equipes.map((i) => d.nomeEquipe.get(i) ?? "?").join(", ")}` : ""}.</li>
          <li>Perde {diretos.length} acesso(s) direto(s).</li>
          <li>
            Tarefas abertas:{" "}
            {abertas.isLoading ? <Loader2 className="inline size-3.5 animate-spin" /> : <strong>{nResp} como responsável · {nSeg} como seguidora</strong>}
            . As concluídas ficam no nome dela.
          </li>
          <li>A conta do painel continua (só sai da Gestão; dá para pôr de volta depois).</li>
        </ul>

        {nResp > 0 && (
          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
            <p className="font-medium text-amber-900">Para quem passar as {nResp} tarefa(s) abertas em que é responsável?</p>
            {!semResponsavel && <BuscaUnica opcoes={opcoesDestino} value={destino} onChange={setDestino} placeholder="Buscar pessoa por nome ou e-mail…" />}
            <label className="inline-flex items-center gap-1.5 text-xs text-gray-700">
              <input type="checkbox" checked={semResponsavel} onChange={(e) => { setSemResponsavel(e.target.checked); if (e.target.checked) setDestino(""); }} />
              Deixar sem responsável
            </label>
          </div>
        )}
        {nSeg > 0 && <p className="text-xs text-gray-500">Nas {nSeg} tarefa(s) abertas que seguia, ela deixa de ser seguidora.</p>}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-gray-200 px-3 py-1.5 text-gray-600 hover:bg-gray-50">Cancelar</button>
          <button
            type="button"
            onClick={confirmar}
            disabled={gravando || passando || abertas.isLoading || !escolheuDestino || !papel}
            title={escolheuDestino ? "" : "Escolha para quem passar as tarefas, ou marque Deixar sem responsável"}
            className="inline-flex items-center gap-1 rounded-md bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            <UserMinus className="size-4" /> Tirar da Gestão
          </button>
        </div>
      </div>
    </Modal>
  );
}
