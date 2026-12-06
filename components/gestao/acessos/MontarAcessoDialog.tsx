"use client";

import { useMemo, useState } from "react";
import { BadgeCheck, Copy } from "lucide-react";
import Modal from "@/components/gestao/ui/Modal";
import BuscaUnica, { type OpcaoBusca } from "./BuscaUnica";
import { useGestaoUnidades, usePerfisAcesso } from "@/lib/hooks/useGestaoAcesso";
import { rotuloNivel } from "@/lib/gestao/niveis";
import { equipesDaPessoa, planoEntrada, sugerirPerfis, type EquipeDoPerfil } from "@/lib/gestao/perfis";
import { cn } from "@/lib/utils";
import type { DadosAcessos } from "./useDadosAcessos";
import type { Passo } from "./useGravarAcessos";

const COR = { entra: "bg-emerald-50 text-emerald-800", muda: "bg-amber-50 text-amber-800", igual: "bg-gray-50 text-gray-500" } as const;
const TXT = { entra: "entra", muda: "muda", igual: "já está assim" } as const;

/**
 * Montar o acesso de uma pessoa (Etapa 3 de Membros e acessos, 0.3.353): aplicar um PERFIL de acesso ou COPIAR o de
 * outra pessoa (equipes com papel e nível, e unidades). Mostra a prévia — o que entra, o que muda e o que já está igual —
 * antes de gravar. Só acrescenta: não tira a pessoa de nenhuma equipe.
 */
export default function MontarAcessoDialog({
  d,
  alvo,
  modo,
  onClose,
  pedirMotivo,
  executar,
  gravando,
}: {
  d: DadosAcessos;
  alvo: string | null;
  modo: "perfil" | "copiar";
  onClose: () => void;
  pedirMotivo: (titulo: string, resumo?: string) => Promise<string | null>;
  executar: (passos: Passo[], motivo: string, sucesso: string) => Promise<boolean>;
  gravando: boolean;
}) {
  const { data: perfis = [] } = usePerfisAcesso(!!alvo);
  const { data: unidades = [] } = useGestaoUnidades(!!alvo);
  const [origem, setOrigem] = useState("");
  const [idPerfil, setIdPerfil] = useState("");
  const k = (alvo ?? "").toLowerCase();
  const nomeAlvo = d.nomePorEmail.get(k) ?? alvo ?? "";
  const usuario = d.usuarios.find((u) => u.email.toLowerCase() === k);
  const sugeridos = useMemo(() => sugerirPerfis(perfis, usuario?.cargo, usuario?.funcao), [perfis, usuario]);
  const nomeUnidade = (id: string) => unidades.find((u) => u.id_unidade === id)?.nome ?? id;

  const perfil = perfis.find((p) => p.id === idPerfil) ?? null;
  const fonte = useMemo<{ equipes: EquipeDoPerfil[]; unidades: string[] | null } | null>(
    () =>
      modo === "perfil"
        ? perfil && { equipes: perfil.equipes, unidades: perfil.unidades }
        : origem
          ? { equipes: equipesDaPessoa(origem, d.equipeMembros), unidades: d.unidadesPorEmail.get(origem.toLowerCase()) ?? [] }
          : null,
    [modo, perfil, origem, d.equipeMembros, d.unidadesPorEmail],
  );
  const plano = useMemo(() => (alvo && fonte ? planoEntrada(alvo, fonte.equipes, d.equipeMembros) : null), [alvo, fonte, d.equipeMembros]);
  const unidadesAtuais = d.unidadesPorEmail.get(k) ?? [];
  const mudaUnidades =
    !!fonte && fonte.unidades !== null && [...fonte.unidades].sort().join(",") !== [...unidadesAtuais].sort().join(",");

  const opcoesPessoa = useMemo<OpcaoBusca[]>(
    () =>
      d.usuarios
        .filter((u) => u.email.toLowerCase() !== k && d.equipeMembros.some((m) => m.usuario_email.toLowerCase() === u.email.toLowerCase()))
        .map((u) => ({ id: u.email, titulo: u.nome, sub: u.email })),
    [d.usuarios, d.equipeMembros, k],
  );

  async function confirmar() {
    if (!alvo || !plano || !fonte) return;
    const passos: Passo[] = [...plano.passos];
    if (mudaUnidades) passos.push({ op: "unidades", email: alvo, unidades: fonte.unidades });
    if (!passos.length) return;
    const desc = modo === "perfil" ? `perfil "${perfil?.nome}"` : `acesso de ${d.nomePorEmail.get(origem.toLowerCase()) ?? origem}`;
    // Entrar na equipe não pede motivo no banco; nível e unidades pedem (até a Etapa 4).
    const precisaMotivo = passos.some((p) => p.op === "nivel_membro" || p.op === "unidades");
    const motivo = precisaMotivo ? await pedirMotivo(modo === "perfil" ? "Aplicar perfil de acesso" : "Copiar acesso", `${nomeAlvo} recebe o ${desc}.`) : `recebeu o ${desc}`;
    if (!motivo) return;
    if (await executar(passos, motivo, `${nomeAlvo} recebeu o ${desc}`)) onClose();
  }

  const titulo = modo === "perfil" ? `Aplicar perfil de acesso — ${nomeAlvo}` : `Copiar acesso de outra pessoa — ${nomeAlvo}`;
  return (
    <Modal open={!!alvo} onClose={onClose} title={titulo} size="lg">
      <div className="space-y-3">
        {modo === "perfil" ? (
          <>
            {sugeridos.length > 0 && (
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-gray-600">
                Sugestão pelo cargo{usuario?.cargo ? ` (${usuario.cargo})` : ""}:
                {sugeridos.map((p) => (
                  <button key={p.id} type="button" onClick={() => setIdPerfil(p.id)} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 ring-1", idPerfil === p.id ? "bg-marca-primary text-white ring-marca-primary" : "bg-marca-light text-marca-primary ring-marca-primary/30")}>
                    <BadgeCheck className="size-3" /> {p.nome}
                  </button>
                ))}
              </p>
            )}
            <select value={idPerfil} onChange={(e) => setIdPerfil(e.target.value)} className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm" aria-label="Perfil">
              <option value="">{perfis.length ? "Escolha o perfil…" : "Nenhum perfil cadastrado (crie na aba Perfis)"}</option>
              {perfis.map((p) => (
                <option key={p.id} value={p.id}>{p.nome}</option>
              ))}
            </select>
          </>
        ) : (
          <BuscaUnica opcoes={opcoesPessoa} value={origem} onChange={setOrigem} placeholder="De quem copiar? Buscar pessoa por nome ou e-mail…" />
        )}

        {plano && (
          <div className="rounded-lg border border-gray-200">
            <div className="border-b border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs font-semibold text-gray-700">Prévia</div>
            <div className="space-y-1 p-2">
              {plano.previa.length === 0 && <p className="text-xs text-gray-400">Sem equipes para copiar.</p>}
              {plano.previa.map((p) => (
                <div key={p.id_equipe} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-medium", COR[p.situacao])}>{TXT[p.situacao]}</span>
                  <span className="font-medium text-gray-800">{d.nomeEquipe.get(p.id_equipe) ?? "?"}</span>
                  <span className="text-xs text-gray-500">
                    {p.papel === "supervisor" ? "Supervisor · " : ""}{rotuloNivel(p.nivel)}
                    {p.antes && ` (antes: ${p.antes.papel === "supervisor" ? "Supervisor · " : ""}${rotuloNivel(p.antes.nivel)})`}
                  </span>
                </div>
              ))}
              {fonte && fonte.unidades !== null && (
                <p className="pt-1 text-xs text-gray-600">
                  Unidades: {mudaUnidades ? "passam a ser " : "continuam "}
                  <strong>{fonte.unidades.length ? fonte.unidades.map(nomeUnidade).join(", ") : "todas"}</strong>
                  {mudaUnidades && ` (antes: ${unidadesAtuais.length ? unidadesAtuais.map(nomeUnidade).join(", ") : "todas"})`}
                </p>
              )}
              <p className="pt-1 text-[11px] text-gray-400">Só acrescenta: a pessoa não sai de nenhuma equipe em que já está.</p>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-50">Cancelar</button>
          <button
            type="button"
            onClick={confirmar}
            disabled={gravando || !plano || (plano.passos.length === 0 && !mudaUnidades)}
            className="inline-flex items-center gap-1 rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50"
          >
            {modo === "perfil" ? <BadgeCheck className="size-4" /> : <Copy className="size-4" />}
            {plano && plano.passos.length === 0 && !mudaUnidades ? "Nada a mudar" : modo === "perfil" ? "Aplicar perfil" : "Copiar acesso"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
