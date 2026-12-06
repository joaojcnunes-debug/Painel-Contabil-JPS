"use client";

import { useMemo, useState } from "react";
import { Check, Eye, Folder, LayoutGrid, List, MapPin, Pencil, Plus, RotateCcw, Search, Trash2, UserPlus, Users, X } from "lucide-react";
import { confirmar } from "@/components/ui/confirm";
import { useDefinirMembroEquipe, useDefinirPadraoEquipe, useExcluirEquipe, useSalvarEquipe } from "@/lib/hooks/useGestaoAcesso";
import AvatarPessoa from "@/components/gestao/AvatarPessoa";
import SeletorNivel from "@/components/gestao/SeletorNivel";
import PessoasPicker from "@/components/gestao/acessos/PessoasPicker";
import RecursoPicker from "@/components/gestao/acessos/RecursoPicker";
import NovaEquipeDialog from "@/components/gestao/acessos/NovaEquipeDialog";
import TirarDaEquipeDialog, { type SaidaDaEquipe } from "@/components/gestao/acessos/TirarDaEquipeDialog";
import { passosTirarDiretos } from "@/components/gestao/acessos/diretosQueLimitam";
import type { DadosAcessos } from "@/components/gestao/acessos/useDadosAcessos";
import type { Passo } from "@/components/gestao/acessos/useGravarAcessos";
import { lerChave, listasCobertas, ROTULO_TIPO, type TipoRecurso } from "@/lib/gestao/acessos";
import { contagemPadrao, filtrarEquipes, listasQuePerde, nivelDoMembro } from "@/lib/gestao/equipes";
import { rotuloNivel, type GestaoNivel } from "@/lib/gestao/niveis";
import { cn } from "@/lib/utils";

const inputCls = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-marca-primary focus:outline-none";
const ICONE: Record<TipoRecurso, typeof List> = { space: LayoutGrid, folder: Folder, list: List };

/**
 * Aba "Equipes" do modal "Membros e acessos". Uma equipe diz ONDE (espaços, pastas, listas) e QUEM entra; cada pessoa
 * tem o seu papel nos acessos da equipe (v352/v366). É a única aba que dá acesso (v0.3.910).
 *
 * 0.3.356 (pedido do usuário em 03/12/2026: "nessa parte de equipe ainda está meio confuso"): reorganizada.
 *   - Cartão no topo: quantas pessoas, onde a equipe entra e o PAPEL PADRÃO (v385). Quem está no padrão aparece como
 *     "padrão da equipe"; a exceção se destaca e volta ao padrão em um clique.
 *   - Duas abas, "Pessoas" e "Onde entra"; os formulários (+ Pessoas, + Onde entra) só abrem no clique.
 *   - Supervisor virou um selo com explicação (vê o Meu Quadro das pessoas desta equipe), no lugar do menu Membro/Supervisor.
 *   - Equipe nova pelo caminho guiado (NovaEquipeDialog): nome → onde entra → quem entra → papel padrão.
 * 0.3.363 (pedido do usuário em 04/12/2026): busca na lista de equipes — pelo nome da equipe ou por quem está nela.
 */
export default function EquipesTab({
  d,
  recursosIniciais,
  pedirMotivo,
  executar,
  gravando,
}: {
  d: DadosAcessos;
  recursosIniciais?: string[];
  pedirMotivo: (titulo: string, resumo?: string) => Promise<string | null>;
  executar: (passos: Passo[], motivo: string, sucesso: string) => Promise<boolean>;
  gravando: boolean;
}) {
  const salvar = useSalvarEquipe();
  const excluir = useExcluirEquipe();
  const definirMembro = useDefinirMembroEquipe();
  const definirPadrao = useDefinirPadraoEquipe();

  const [sel, setSel] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  // 0.3.366: sair da equipe com tarefa aberta em lista que deixa de ver → aviso com "manter só as próprias".
  const [saida, setSaida] = useState<SaidaDaEquipe | null>(null);
  const [aba, setAba] = useState<"pessoas" | "onde">(recursosIniciais?.length ? "onde" : "pessoas");
  const [criando, setCriando] = useState(false);
  const [editNome, setEditNome] = useState<string | null>(null);
  const [addPessoas, setAddPessoas] = useState(false);
  const [addOnde, setAddOnde] = useState(!!recursosIniciais?.length);
  const [novas, setNovas] = useState<string[]>([]);
  const [novasSupervisor, setNovasSupervisor] = useState(false);
  const [recursos, setRecursos] = useState<Set<string>>(() => new Set(recursosIniciais ?? []));
  const listaDoCompartilhar = recursosIniciais?.length ? d.recursoDe("list", lerChave(recursosIniciais[0]).id).caminho : null;

  const equipe = d.equipes.find((e) => e.id === sel) ?? null;
  const membrosDa = useMemo(
    () => d.equipeMembros.filter((m) => m.id_equipe === sel).sort((a, b) => (a.papel === b.papel ? (d.nomePorEmail.get(a.usuario_email.toLowerCase()) ?? a.usuario_email).localeCompare(d.nomePorEmail.get(b.usuario_email.toLowerCase()) ?? b.usuario_email, "pt-BR") : a.papel === "supervisor" ? -1 : 1)),
    [d.equipeMembros, d.nomePorEmail, sel],
  );
  const jaNaEquipe = useMemo(() => new Set(membrosDa.map((m) => m.usuario_email.toLowerCase())), [membrosDa]);
  const acessosDa = useMemo(() => d.acessos.filter((a) => a.id_equipe === sel && a.recurso_tipo && a.recurso_tipo !== "task"), [d.acessos, sel]);
  const resumoEquipes = useMemo(() => {
    const m = new Map<string, { pessoas: number; acessos: number }>();
    for (const e of d.equipes) m.set(e.id, { pessoas: 0, acessos: 0 });
    for (const x of d.equipeMembros) { const r = m.get(x.id_equipe); if (r) r.pessoas++; }
    for (const a of d.acessos) { if (a.id_equipe && a.recurso_tipo && a.recurso_tipo !== "task") { const r = m.get(a.id_equipe); if (r) r.acessos++; } }
    return m;
  }, [d.equipes, d.equipeMembros, d.acessos]);
  const equipesVisiveis = useMemo(() => filtrarEquipes(d.equipes, busca, d.equipeMembros, d.nomePorEmail), [d.equipes, busca, d.equipeMembros, d.nomePorEmail]);
  const opcoesPessoas = useMemo(() => d.usuarios.map((u) => ({ email: u.email, nome: u.nome, perfil: u.perfil })), [d.usuarios]);
  const pendente = salvar.isPending || excluir.isPending || definirMembro.isPending || definirPadrao.isPending || gravando;
  const cp = equipe ? contagemPadrao(equipe, d.equipeMembros) : null;

  function escolher(id: string) {
    setSel(id);
    setEditNome(null);
    setAddPessoas(false);
    setNovas([]);
    if (!recursosIniciais?.length) { setAba("pessoas"); setAddOnde(false); }
  }

  async function adicionarPessoas() {
    if (!equipe || !cp || !novas.length) return;
    // entrar na equipe não tem motivo no banco e entra em "full" (padrão da coluna); o papel padrão da equipe é um passo a mais.
    // 0.3.367: acesso direto que ficaria mandando sobre o da equipe → pergunta se tira.
    const tirarDiretos = await passosTirarDiretos({ arvore: d.arvore, idEquipe: equipe.id, nomeEquipe: equipe.nome, emails: novas, grants: d.acessos, nomeDe: (e) => d.nomePorEmail.get(e.toLowerCase()) ?? e });
    const passos: Passo[] = [...tirarDiretos, ...novas.flatMap((email): Passo[] => [
      { op: "entrar_equipe", id_equipe: equipe.id, email, papel: novasSupervisor ? "supervisor" : "membro" },
      ...(cp.padrao !== "full" ? [{ op: "nivel_membro" as const, id_equipe: equipe.id, email, nivel: cp.padrao }] : []),
    ])];
    if (await executar(passos, "entrada na equipe", `${novas.length} pessoa(s) na equipe ${equipe.nome} — ${rotuloNivel(cp.padrao)}`)) {
      setNovas([]);
      setNovasSupervisor(false);
      setAddPessoas(false);
    }
  }

  async function mudarNivelMembro(email: string, nome: string, de: GestaoNivel, para: GestaoNivel) {
    if (!equipe || de === para) return;
    const motivo = await pedirMotivo("Mudar o papel na equipe", `${nome} em ${equipe.nome}: ${rotuloNivel(de)} → ${rotuloNivel(para)}`);
    if (!motivo) return;
    await executar([{ op: "nivel_membro", id_equipe: equipe.id, email, nivel: para }], motivo, `Papel de ${nome} alterado`);
  }

  async function mudarPadrao(para: GestaoNivel) {
    if (!equipe || !cp || para === cp.padrao) return;
    let aplicar = false;
    if (cp.noPadrao > 0) {
      aplicar = await confirmar({
        title: `Papel padrão: ${rotuloNivel(para)}`,
        description: `${cp.noPadrao} pessoa(s) estão no padrão atual (${rotuloNivel(cp.padrao)}). Passar essas pessoas para ${rotuloNivel(para)} também? As exceções ficam como estão. Em "Cancelar", o padrão muda só para quem entrar daqui para frente.`,
        confirmLabel: "Passar também",
        variant: "primary",
      });
    }
    const n = await definirPadrao.mutateAsync({ idEquipe: equipe.id, nivel: para, aplicar });
    const { default: toast } = await import("react-hot-toast");
    toast.success(n ? `Papel padrão alterado e aplicado a ${n} pessoa(s)` : "Papel padrão alterado");
  }

  async function alternarSupervisor(email: string, nome: string, papel: "membro" | "supervisor") {
    if (!equipe) return;
    const novo = papel === "supervisor" ? "membro" : "supervisor";
    if (novo === "supervisor") {
      const ok = await confirmar({
        title: `${nome} como supervisor(a) de ${equipe.nome}?`,
        description: "Supervisor vê e edita o Meu Quadro das pessoas desta equipe. O papel nas listas não muda.",
        confirmLabel: "Tornar supervisor(a)",
        variant: "primary",
      });
      if (!ok) return;
    }
    definirMembro.mutate({ id_equipe: equipe.id, email, papel: novo, ativo: true });
  }

  async function conceder() {
    if (!equipe || !recursos.size) return;
    const motivo = await pedirMotivo("Dar acesso à equipe", `${equipe.nome} passa a entrar em ${recursos.size} lugar(es); cada pessoa no papel dela.`);
    if (!motivo) return;
    // v366: a concessão da equipe vai sempre como "Completo"; quem limita é o papel de cada pessoa.
    const passos: Passo[] = [...recursos].map((k) => ({ op: "equipe", id_equipe: equipe.id, ...lerChave(k), nivel: "full" }));
    if (await executar(passos, motivo, `Equipe com acesso a ${recursos.size} lugar(es)`)) {
      setRecursos(new Set());
      setAddOnde(false);
    }
  }

  async function removerAcesso(a: (typeof d.acessos)[number], caminho: string) {
    if (!equipe) return;
    const motivo = await pedirMotivo("Tirar o acesso da equipe", `${equipe.nome} deixa de entrar em ${caminho}.`);
    if (!motivo) return;
    await executar([{ op: "equipe", id_equipe: equipe.id, tipo: a.recurso_tipo as TipoRecurso, id: a.recurso_id!, nivel: null }], motivo, "Acesso removido");
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[220px_1fr]">
      {/* Lista de equipes */}
      <div className="space-y-1">
        <button type="button" onClick={() => setCriando(true)} disabled={pendente} className="flex w-full items-center justify-center gap-1.5 rounded-md bg-marca-primary px-2 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
          <Plus className="size-4" /> Nova equipe
        </button>
        {d.equipes.length > 0 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-gray-400" />
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setBusca(""); }}
              placeholder="Buscar equipe ou pessoa…"
              aria-label="Buscar equipe ou pessoa"
              className="w-full rounded-md border border-gray-300 py-1.5 pl-7 pr-7 text-sm focus:border-marca-primary focus:outline-none"
            />
            {busca && (
              <button type="button" onClick={() => setBusca("")} aria-label="Limpar busca" className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100">
                <X className="size-3.5" />
              </button>
            )}
          </div>
        )}
        {busca.trim() && (
          <p className="px-1 text-[11px] text-gray-400">{equipesVisiveis.length} de {d.equipes.length} equipe(s) — pelo nome ou por quem está nela</p>
        )}
        <div className="max-h-[28rem] space-y-0.5 overflow-auto">
          {equipesVisiveis.map((e) => {
            const r = resumoEquipes.get(e.id);
            return (
              <button key={e.id} type="button" onClick={() => escolher(e.id)} className={cn("flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm", sel === e.id ? "bg-marca-light text-marca-primary" : "text-gray-700 hover:bg-gray-50", !e.ativo && "opacity-50")}>
                <Users className="mt-0.5 size-4 shrink-0" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{e.nome}</span>
                  <span className="block text-[11px] text-gray-400">
                    {r?.pessoas ?? 0} pessoa(s) · {r?.acessos ? `${r.acessos} lugar(es)` : "sem acesso"}
                  </span>
                </span>
              </button>
            );
          })}
          {d.equipes.length === 0 && <p className="px-2 py-3 text-xs text-gray-400">Nenhuma equipe ainda. Crie a primeira em &quot;Nova equipe&quot;.</p>}
          {d.equipes.length > 0 && equipesVisiveis.length === 0 && <p className="px-2 py-3 text-xs text-gray-400">Nenhuma equipe com &quot;{busca.trim()}&quot; no nome ou nas pessoas.</p>}
        </div>
      </div>

      {/* Detalhe da equipe */}
      {!equipe || !cp ? (
        <div className="rounded-lg border border-dashed border-gray-200 p-6 text-center text-sm text-gray-500">
          {listaDoCompartilhar && (
            <p className="mb-2 font-medium text-marca-primary">Para dar acesso à lista {listaDoCompartilhar}, escolha a equipe ao lado: a lista já vem marcada em &quot;Onde entra&quot;.</p>
          )}
          <p className="font-medium text-gray-700">Como funciona</p>
          <p className="mt-1">Uma equipe diz <strong>onde</strong> as pessoas entram (espaços, pastas, listas) e <strong>quem</strong> entra. Cada pessoa tem um papel (Leitor, Comentarista, Editor ou Gestor da lista), que começa no papel padrão da equipe.</p>
          <p className="mt-2">Escolha uma equipe ao lado ou crie uma nova.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Cartão da equipe */}
          <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50/60 p-3">
            <div className="flex items-center gap-2">
              {editNome !== null ? (
                <>
                  <input autoFocus value={editNome} onChange={(e) => setEditNome(e.target.value)} className={`${inputCls} flex-1`} />
                  <button type="button" disabled={editNome.trim().length < 2 || pendente} onClick={async () => { const nome = editNome.trim(); if (nome.length < 2) return; await salvar.mutateAsync({ id: equipe.id, nome, descricao: equipe.descricao, ativo: equipe.ativo }); setEditNome(null); }} title="Salvar nome" className="rounded-md p-1 text-marca-primary hover:bg-marca-light disabled:opacity-40"><Check className="size-4" /></button>
                  <button type="button" onClick={() => setEditNome(null)} className="rounded-md p-1 text-gray-400 hover:bg-gray-100"><X className="size-4" /></button>
                </>
              ) : (
                <>
                  <Users className="size-5 text-marca-primary" />
                  <p className="flex-1 text-base font-semibold text-gray-800">{equipe.nome} {!equipe.ativo && <span className="text-[11px] font-normal text-gray-400">(inativa: ninguém entra por ela)</span>}</p>
                  <button type="button" onClick={() => setEditNome(equipe.nome)} title="Renomear" className="rounded-md p-1 text-gray-400 hover:bg-gray-100"><Pencil className="size-4" /></button>
                  <button type="button" onClick={() => salvar.mutate({ id: equipe.id, nome: equipe.nome, descricao: equipe.descricao, ativo: !equipe.ativo })} className="rounded-md border border-gray-200 bg-white px-2 py-1 text-xs text-gray-600 hover:bg-gray-50">{equipe.ativo ? "Desativar" : "Ativar"}</button>
                  <button type="button" onClick={async () => { if (await confirmar({ title: `Excluir a equipe "${equipe.nome}"?`, description: "As pessoas perdem o acesso que vinha desta equipe (continuam na Gestão).", variant: "danger" })) { excluir.mutate(equipe.id); setSel(null); } }} title="Excluir" className="rounded-md p-1 text-gray-300 hover:bg-red-50 hover:text-red-600"><Trash2 className="size-4" /></button>
                </>
              )}
            </div>
            <p className="text-sm text-gray-600">
              <strong>{membrosDa.length}</strong> pessoa(s) · entra em{" "}
              {acessosDa.length ? acessosDa.map((a) => d.recursoDe(a.recurso_tipo, a.recurso_id).caminho).join(", ") : <span className="text-amber-700">nenhum lugar ainda (ninguém ganha acesso por esta equipe)</span>}
            </p>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-gray-600">Papel padrão:</span>
              <SeletorNivel value={cp.padrao} disabled={pendente} onChange={mudarPadrao} title="O papel de quem entra na equipe" className="rounded-md border border-gray-300 bg-white px-2 py-1 text-sm" />
              <span className="text-[11px] text-gray-500">
                {cp.excecoes ? `${cp.noPadrao} no padrão · ${cp.excecoes} com papel próprio` : "todos no padrão"}
              </span>
            </div>
          </div>

          {/* Abas */}
          <div className="flex gap-1 border-b border-gray-200">
            {([["pessoas", `Pessoas (${membrosDa.length})`, Users], ["onde", `Onde entra (${acessosDa.length})`, MapPin]] as const).map(([id, rotulo, Icone]) => (
              <button key={id} type="button" onClick={() => setAba(id)} className={cn("-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-sm font-medium", aba === id ? "border-marca-primary text-marca-primary" : "border-transparent text-gray-500 hover:text-gray-700")}>
                <Icone className="size-4" /> {rotulo}
              </button>
            ))}
          </div>

          {aba === "pessoas" ? (
            <div className="space-y-2">
              {!addPessoas ? (
                <button type="button" onClick={() => setAddPessoas(true)} className="inline-flex items-center gap-1 rounded-md border border-marca-primary px-2.5 py-1.5 text-sm font-medium text-marca-primary hover:bg-marca-light">
                  <UserPlus className="size-4" /> Pessoas
                </button>
              ) : (
                <div className="space-y-2 rounded-lg border border-dashed border-gray-300 p-2">
                  <p className="text-xs text-gray-600">Quem entrar fica com o papel padrão ({rotuloNivel(cp.padrao)}); dá para mudar depois, pessoa por pessoa.</p>
                  <PessoasPicker pessoas={opcoesPessoas} value={novas} onChange={setNovas} excluir={jaNaEquipe} />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <label className="mr-auto inline-flex items-center gap-1.5 text-xs text-gray-600" title="Supervisor vê e edita o Meu Quadro das pessoas desta equipe">
                      <input type="checkbox" checked={novasSupervisor} onChange={(e) => setNovasSupervisor(e.target.checked)} className="size-3.5 accent-marca-primary" />
                      como supervisor(a)
                    </label>
                    <button type="button" onClick={() => { setAddPessoas(false); setNovas([]); }} className="rounded-md px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">Cancelar</button>
                    <button type="button" onClick={adicionarPessoas} disabled={!novas.length || pendente} className="rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
                      Adicionar {novas.length ? `(${novas.length})` : ""}
                    </button>
                  </div>
                </div>
              )}
              <div className="space-y-1">
                {membrosDa.length === 0 && <p className="py-3 text-sm text-gray-400">Ninguém nesta equipe ainda.</p>}
                {membrosDa.map((m) => {
                  const nome = d.nomePorEmail.get(m.usuario_email.toLowerCase()) ?? m.usuario_email;
                  const nivel = nivelDoMembro(m);
                  const excecao = nivel !== cp.padrao;
                  return (
                    <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-md px-1 py-1.5 hover:bg-gray-50">
                      <AvatarPessoa nome={nome} className="size-7 text-[10px]" />
                      <div className="min-w-[160px] flex-1">
                        <p className="truncate text-sm font-medium text-gray-800">
                          {nome}
                          {m.papel === "supervisor" && (
                            <span title="Supervisor: vê e edita o Meu Quadro das pessoas desta equipe" className="ml-1.5 inline-flex items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-indigo-700">
                              <Eye className="size-3" /> supervisor(a)
                            </span>
                          )}
                        </p>
                        <p className="truncate text-[11px] text-gray-400">{m.usuario_email}</p>
                      </div>
                      {excecao ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1 ring-1 ring-amber-200" title="Papel próprio (diferente do padrão da equipe)">
                          <SeletorNivel value={nivel} disabled={pendente} onChange={(n) => mudarNivelMembro(m.usuario_email, nome, nivel, n)} className="rounded-md border border-amber-300 bg-white px-1.5 py-1 text-xs text-gray-800" />
                          <button type="button" disabled={pendente} onClick={() => mudarNivelMembro(m.usuario_email, nome, nivel, cp.padrao)} title={`Voltar ao padrão da equipe (${rotuloNivel(cp.padrao)})`} className="rounded p-1 text-amber-700 hover:bg-amber-100"><RotateCcw className="size-3.5" /></button>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs text-gray-500" title="Segue o papel padrão da equipe">
                          padrão da equipe
                          <SeletorNivel value={nivel} disabled={pendente} onChange={(n) => mudarNivelMembro(m.usuario_email, nome, nivel, n)} className="rounded-md border border-gray-200 bg-white px-1.5 py-1 text-xs text-gray-500" />
                        </span>
                      )}
                      <button type="button" disabled={pendente} onClick={() => alternarSupervisor(m.usuario_email, nome, m.papel)} title={m.papel === "supervisor" ? "Deixar de ser supervisor(a)" : "Tornar supervisor(a): vê o Meu Quadro das pessoas desta equipe"} className={cn("flex size-7 shrink-0 items-center justify-center rounded-md", m.papel === "supervisor" ? "text-indigo-600 hover:bg-indigo-50" : "text-gray-300 hover:bg-gray-100 hover:text-indigo-600")}>
                        <Eye className="size-4" />
                      </button>
                      <button type="button" disabled={pendente} title="Tirar da equipe" onClick={async () => {
                        const ativas = new Set(d.equipes.filter((x) => x.ativo).map((x) => x.id));
                        const outras = new Set(d.equipeMembros.filter((x) => x.usuario_email.toLowerCase() === m.usuario_email.toLowerCase() && x.id_equipe !== equipe.id && ativas.has(x.id_equipe)).map((x) => x.id_equipe));
                        const listas = listasQuePerde(d.arvore, equipe.id, m.usuario_email, d.acessos, outras);
                        if (listas.length) { setSaida({ idEquipe: equipe.id, nomeEquipe: equipe.nome, email: m.usuario_email, nome, listas }); return; }
                        if (await confirmar({ title: `Tirar ${nome} da equipe ${equipe.nome}?`, description: "Perde o acesso que vinha desta equipe (continua na Gestão, nas outras equipes e nas tarefas em que está).", variant: "danger" })) definirMembro.mutate({ id_equipe: equipe.id, email: m.usuario_email, papel: m.papel, ativo: false });
                      }} className="flex size-7 shrink-0 items-center justify-center rounded-md text-gray-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"><Trash2 className="size-4" /></button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {!addOnde ? (
                <button type="button" onClick={() => setAddOnde(true)} className="inline-flex items-center gap-1 rounded-md border border-marca-primary px-2.5 py-1.5 text-sm font-medium text-marca-primary hover:bg-marca-light">
                  <Plus className="size-4" /> Onde entra
                </button>
              ) : (
                <div className="space-y-2 rounded-lg border border-dashed border-gray-300 p-2">
                  <p className="text-xs text-gray-600">Marque espaços, pastas ou listas. Dar acesso a um espaço vale para todas as listas dele. Cada pessoa entra no papel dela.</p>
                  <RecursoPicker arvore={d.arvore} value={recursos} onChange={setRecursos} altura="max-h-56" />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => { setAddOnde(false); setRecursos(new Set()); }} className="rounded-md px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">Cancelar</button>
                    <button type="button" onClick={conceder} disabled={!recursos.size || pendente} className="rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
                      Dar acesso {recursos.size ? `(${recursos.size})` : ""}
                    </button>
                  </div>
                </div>
              )}
              <div className="space-y-1">
                {acessosDa.length === 0 && <p className="py-3 text-sm text-gray-400">Esta equipe ainda não entra em nenhum lugar.</p>}
                {acessosDa.map((a) => {
                  const r = d.recursoDe(a.recurso_tipo, a.recurso_id);
                  const Icone = ICONE[a.recurso_tipo as TipoRecurso] ?? List;
                  const ls = a.recurso_tipo !== "list" ? listasCobertas(d.arvore, a.recurso_tipo as TipoRecurso, a.recurso_id!) : [];
                  return (
                    <div key={a.id} className="flex items-center gap-2 rounded-md px-1 py-1.5 hover:bg-gray-50">
                      <Icone className="size-4 shrink-0 text-marca-primary" />
                      <span className="min-w-0 flex-1 text-sm text-gray-800" title={r.caminho}>
                        <span className="block truncate">{r.caminho} <span className="text-[10px] text-gray-400">{ROTULO_TIPO[a.recurso_tipo as TipoRecurso]}</span></span>
                        {a.recurso_tipo !== "list" && (
                          <span className="block truncate text-[11px] text-gray-400" title={ls.map((l) => l.nome).join(", ")}>
                            {ls.length ? `vale para ${ls.length} lista(s): ${ls.map((l) => l.nome).join(", ")}` : "sem listas ainda"}
                          </span>
                        )}
                      </span>
                      <button type="button" disabled={pendente} title="Tirar este acesso da equipe" onClick={() => removerAcesso(a, r.caminho)} className="flex size-7 shrink-0 items-center justify-center rounded-md text-gray-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"><Trash2 className="size-4" /></button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
      <TirarDaEquipeDialog saida={saida} onClose={() => setSaida(null)} executar={executar} gravando={gravando} />
      <NovaEquipeDialog open={criando} onClose={() => setCriando(false)} d={d} executar={executar} onCriada={(id) => { setCriando(false); escolher(id); }} />
    </div>
  );
}
