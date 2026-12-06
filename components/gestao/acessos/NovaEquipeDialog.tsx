"use client";

import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { ArrowLeft, ArrowRight, Check, Users } from "lucide-react";
import Modal from "@/components/gestao/ui/Modal";
import SeletorNivel, { TabelaPermissoes } from "@/components/gestao/SeletorNivel";
import PessoasPicker from "./PessoasPicker";
import RecursoPicker from "./RecursoPicker";
import { useDefinirPadraoEquipe, useSalvarEquipe } from "@/lib/hooks/useGestaoAcesso";
import { lerChave } from "@/lib/gestao/acessos";
import { rotuloNivel, type GestaoNivel } from "@/lib/gestao/niveis";
import { cn } from "@/lib/utils";
import type { DadosAcessos } from "./useDadosAcessos";
import type { Passo } from "./useGravarAcessos";
import { passosTirarDiretos } from "@/components/gestao/acessos/diretosQueLimitam";

const PASSOS = ["Nome", "Onde entra", "Quem entra", "Papel padrão"] as const;

/**
 * Equipe nova em 4 passos (0.3.356, reorganização da aba Equipes; pedido do usuário em 03/12/2026): nome → onde entra
 * (espaços, pastas, listas) → quem entra → papel padrão, com o resumo antes de criar. Grava pelas RPCs de sempre:
 * gestao_equipe_salvar, gestao_equipe_definir_padrao (v385), gestao_equipe_alterar_acesso e gestao_equipe_definir_membro.
 */
export default function NovaEquipeDialog({
  open,
  onClose,
  d,
  executar,
  onCriada,
}: {
  open: boolean;
  onClose: () => void;
  d: DadosAcessos;
  executar: (passos: Passo[], motivo: string, sucesso: string) => Promise<boolean>;
  onCriada: (id: string) => void;
}) {
  const salvar = useSalvarEquipe();
  const definirPadrao = useDefinirPadraoEquipe();
  const [passo, setPasso] = useState(0);
  const [nome, setNome] = useState("");
  const [recursos, setRecursos] = useState<Set<string>>(new Set());
  const [pessoas, setPessoas] = useState<string[]>([]);
  const [padrao, setPadrao] = useState<GestaoNivel>("edit_all");
  const [criando, setCriando] = useState(false);

  useEffect(() => {
    if (open) { setPasso(0); setNome(""); setRecursos(new Set()); setPessoas([]); setPadrao("edit_all"); }
  }, [open]);

  const opcoesPessoas = useMemo(() => d.usuarios.map((u) => ({ email: u.email, nome: u.nome, perfil: u.perfil })), [d.usuarios]);
  const nomeOk = nome.trim().length >= 2 && !d.equipes.some((e) => e.nome.trim().toLowerCase() === nome.trim().toLowerCase());
  const podeAvancar = passo === 0 ? nomeOk : true;
  // 0.3.365 (pedido do usuário em 04/12/2026: "quero criar equipe sem ser obrigado a colocar em alguma lista ou espaço"):
  // com nada marcado em Onde entra / Quem entra, o botão diz "Pular" — deixa claro que não é obrigatório.
  const pulando = (passo === 1 && recursos.size === 0) || (passo === 2 && pessoas.length === 0);

  async function criar() {
    if (!nomeOk) return;
    // 0.3.367: pergunta ANTES de criar se tira acesso direto que mandaria sobre o da equipe nova (equipe fictícia nos cálculos).
    const FICT = "__nova_equipe__";
    const tirarDiretos = pessoas.length && recursos.size
      ? await passosTirarDiretos({
          arvore: d.arvore, idEquipe: FICT, nomeEquipe: nome.trim(), emails: pessoas,
          grants: [...d.acessos, ...[...recursos].map((k) => ({ id: `${FICT}:${k}`, id_equipe: FICT, recurso_tipo: lerChave(k).tipo, recurso_id: lerChave(k).id }))],
          nomeDe: (e) => d.nomePorEmail.get(e.toLowerCase()) ?? e,
        })
      : [];
    setCriando(true);
    try {
      const id = await salvar.mutateAsync({ nome: nome.trim() });
      if (!id) return;
      await definirPadrao.mutateAsync({ idEquipe: id, nivel: padrao, aplicar: false, motivo: "equipe criada" });
      const passos: Passo[] = [
        ...tirarDiretos,
        ...[...recursos].map((k): Passo => ({ op: "equipe", id_equipe: id, ...lerChave(k), nivel: "full" })),
        ...pessoas.flatMap((email): Passo[] => [
          { op: "entrar_equipe", id_equipe: id, email, papel: "membro" },
          ...(padrao !== "full" ? [{ op: "nivel_membro" as const, id_equipe: id, email, nivel: padrao }] : []),
        ]),
      ];
      if (passos.length) await executar(passos, "equipe criada", `Equipe ${nome.trim()} criada`);
      else toast.success(`Equipe ${nome.trim()} criada`);
      onCriada(id);
    } finally {
      setCriando(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Nova equipe" size="lg">
      <div className="space-y-4">
        <ol className="flex flex-wrap items-center gap-1 text-xs">
          {PASSOS.map((p, i) => (
            <li key={p} className="flex items-center gap-1">
              <span className={cn("flex size-5 items-center justify-center rounded-full font-semibold", i < passo ? "bg-emerald-500 text-white" : i === passo ? "bg-marca-primary text-white" : "bg-gray-200 text-gray-500")}>
                {i < passo ? <Check className="size-3" /> : i + 1}
              </span>
              <span className={cn(i === passo ? "font-semibold text-gray-800" : "text-gray-500")}>{p}</span>
              {i < PASSOS.length - 1 && <span className="mx-1 text-gray-300">›</span>}
            </li>
          ))}
        </ol>

        {passo === 0 && (
          <div className="space-y-2">
            <label className="block text-sm text-gray-700">
              Nome da equipe
              <input autoFocus value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && nomeOk) setPasso(1); }} placeholder="Ex.: Técnicos Teresópolis" className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-marca-primary focus:outline-none" />
            </label>
            {nome.trim().length >= 2 && !nomeOk && <p className="text-xs text-amber-700">Já existe uma equipe com esse nome.</p>}
            <p className="text-xs text-gray-500">Uma equipe junta pessoas que trabalham nos mesmos lugares. Quem entra na equipe ganha o acesso dela.</p>
          </div>
        )}
        {passo === 1 && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700">Onde esta equipe entra? <span className="text-gray-400">(dá para fazer depois)</span></p>
            <RecursoPicker arvore={d.arvore} value={recursos} onChange={setRecursos} altura="max-h-64" />
            <p className="text-xs text-gray-500">Dar acesso a um espaço vale para todas as listas dele. Não é obrigatório: dá para criar a equipe sem lugar e dar o acesso depois, na aba <strong>Onde entra</strong> da equipe.</p>
          </div>
        )}
        {passo === 2 && (
          <div className="space-y-2">
            <p className="text-sm text-gray-700">Quem entra na equipe? <span className="text-gray-400">(dá para fazer depois)</span></p>
            <PessoasPicker pessoas={opcoesPessoas} value={pessoas} onChange={setPessoas} />
            <p className="text-xs text-gray-500">Também não é obrigatório: as pessoas podem entrar depois, em <strong>+ Pessoas</strong>.</p>
          </div>
        )}
        {passo === 3 && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
              Papel padrão de quem está na equipe:
              <SeletorNivel value={padrao} onChange={setPadrao} className="rounded-md border border-gray-300 px-2 py-1 text-sm" />
            </div>
            <TabelaPermissoes />
            <div className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700">
              <p className="mb-1 flex items-center gap-1.5 font-semibold"><Users className="size-4 text-marca-primary" /> {nome.trim()}</p>
              <p>Entra em: {recursos.size ? [...recursos].map((k) => d.recursoDe(lerChave(k).tipo, lerChave(k).id).caminho).join(", ") : <span className="text-gray-400">nenhum lugar ainda</span>}</p>
              <p>Pessoas: {pessoas.length ? pessoas.map((e) => d.nomePorEmail.get(e.toLowerCase()) ?? e).join(", ") : <span className="text-gray-400">ninguém ainda</span>}</p>
              <p>Papel: {rotuloNivel(padrao)}</p>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => (passo === 0 ? onClose() : setPasso(passo - 1))} className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">
            {passo === 0 ? "Cancelar" : <><ArrowLeft className="size-4" /> Voltar</>}
          </button>
          {passo < PASSOS.length - 1 ? (
            <button type="button" disabled={!podeAvancar} onClick={() => setPasso(passo + 1)} className="inline-flex items-center gap-1 rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
              {pulando ? "Pular" : "Avançar"} <ArrowRight className="size-4" />
            </button>
          ) : (
            <button type="button" disabled={criando || !nomeOk} onClick={criar} className="inline-flex items-center gap-1 rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
              <Check className="size-4" /> Criar equipe
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
