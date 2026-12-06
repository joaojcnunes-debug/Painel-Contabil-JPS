// Níveis de acesso da Gestão (v304) — dois eixos que antes estavam misturados num rótulo só:
//   o que a pessoa VÊ   → só as tarefas em que está (vinculada/criou) ou todas do quadro
//   o que a pessoa FAZ  → ver, comentar, editar ou gerir a lista
// Espelho de gestao_nivel_ord / gestao_nivel_ve_todas no banco. Antes da v304, "Visualizador
// total" era o `full` — que EDITA tudo — e "Pode editar" via menos que ele.
//
// v381 (0.3.352, Etapa 2 de Membros e acessos; plano aprovado pelo usuário em 01/12/2026): os níveis viram PAPÉIS com
// nome — Leitor, Comentarista, Editor e Gestor da lista — mais a chave "vê só as tarefas em que está". Nível novo
// `edit_all` = Editor de todas as tarefas (edita, não configura a lista). O `full` passa a ser o Gestor da lista: edita
// todas e configura status, campos e automações (o banco exige isso desde a v381).

export type GestaoNivel = "view" | "comment" | "edit" | "full" | "view_all" | "comment_all" | "edit_all";
export type AlcanceNivel = "proprias" | "todas";
export type AcaoNivel = "ver" | "comentar" | "editar" | "gerir";
export type PapelAcesso = "leitor" | "comentarista" | "editor" | "gestor";

const TABELA: Record<GestaoNivel, { alcance: AlcanceNivel; acao: AcaoNivel }> = {
  view: { alcance: "proprias", acao: "ver" },
  comment: { alcance: "proprias", acao: "comentar" },
  edit: { alcance: "proprias", acao: "editar" },
  view_all: { alcance: "todas", acao: "ver" },
  comment_all: { alcance: "todas", acao: "comentar" },
  edit_all: { alcance: "todas", acao: "editar" },
  full: { alcance: "todas", acao: "gerir" },
};

export const ROTULO_ALCANCE: Record<AlcanceNivel, string> = {
  todas: "Vê todas as tarefas do quadro",
  proprias: "Vê só as tarefas em que está",
};

const PAPEL_DA_ACAO: Record<AcaoNivel, PapelAcesso> = { ver: "leitor", comentar: "comentarista", editar: "editor", gerir: "gestor" };

export const ROTULO_PAPEL: Record<PapelAcesso, string> = {
  leitor: "Leitor",
  comentarista: "Comentarista",
  editor: "Editor",
  gestor: "Gestor da lista",
};

/** O que cada papel faz, numa frase (dica do seletor e da tabela de permissões). */
export const DESCRICAO_PAPEL: Record<PapelAcesso, string> = {
  leitor: "Só vê as tarefas.",
  comentarista: "Vê e comenta.",
  editor: "Cria, edita, move e exclui tarefas.",
  gestor: "Tudo do Editor e configura a lista: status, campos personalizados e automações.",
};

export const PAPEIS: PapelAcesso[] = ["leitor", "comentarista", "editor", "gestor"];

/** Os níveis na ordem da tela: primeiro quem vê todas, do menor ao maior poder. */
export const NIVEIS_ORDENADOS: GestaoNivel[] = ["view_all", "comment_all", "edit_all", "full", "view", "comment", "edit"];

export function eixosDoNivel(n: GestaoNivel) {
  return TABELA[n];
}

/** O nível de um alcance + ação. Gerir a lista só existe vendo todas (é o `full`). */
export function nivelDosEixos(alcance: AlcanceNivel, acao: AcaoNivel): GestaoNivel {
  if (acao === "gerir") return "full";
  return (Object.keys(TABELA) as GestaoNivel[]).find((n) => TABELA[n].alcance === alcance && TABELA[n].acao === acao)!;
}

export function papelDoNivel(n: GestaoNivel): PapelAcesso {
  return PAPEL_DA_ACAO[TABELA[n]?.acao ?? "ver"];
}

/** O nível de um papel; `soProprias` = só as tarefas em que a pessoa está (o Gestor da lista sempre vê todas). */
export function nivelDoPapel(papel: PapelAcesso, soProprias: boolean): GestaoNivel {
  const acao = (Object.keys(PAPEL_DA_ACAO) as AcaoNivel[]).find((a) => PAPEL_DA_ACAO[a] === papel)!;
  return nivelDosEixos(soProprias ? "proprias" : "todas", acao);
}

/** "Editor · todas as tarefas", "Leitor · só as próprias", "Gestor da lista" — o texto curto das linhas de acesso. */
export function rotuloNivel(n: GestaoNivel): string {
  const e = TABELA[n];
  if (!e) return n;
  const papel = ROTULO_PAPEL[PAPEL_DA_ACAO[e.acao]];
  if (e.acao === "gerir") return papel;
  return `${papel} · ${e.alcance === "todas" ? "todas as tarefas" : "só as próprias"}`;
}

export function nivelVeTodas(n: GestaoNivel | null | undefined): boolean {
  return !!n && TABELA[n]?.alcance === "todas";
}
export function nivelPodeVer(n: GestaoNivel | null | undefined): boolean {
  return !!n && n in TABELA;
}
export function nivelPodeComentar(n: GestaoNivel | null | undefined): boolean {
  const a = n ? TABELA[n]?.acao : undefined;
  return a === "comentar" || a === "editar" || a === "gerir";
}
export function nivelPodeEditar(n: GestaoNivel | null | undefined): boolean {
  const a = n ? TABELA[n]?.acao : undefined;
  return a === "editar" || a === "gerir";
}
/** v381: configurar a lista (status, campos personalizados, automações) = Gestor da lista. */
export function nivelPodeConfigurar(n: GestaoNivel | null | undefined): boolean {
  return n === "full";
}

/** A tabela de permissões (Etapa 2): o que cada papel pode fazer. */
export const PERMISSOES: { acao: string; papeis: PapelAcesso[] }[] = [
  { acao: "Ver as tarefas", papeis: ["leitor", "comentarista", "editor", "gestor"] },
  { acao: "Comentar", papeis: ["comentarista", "editor", "gestor"] },
  { acao: "Criar, editar, mover e excluir tarefas", papeis: ["editor", "gestor"] },
  { acao: "Pôr outras pessoas como responsável ou seguidor", papeis: ["editor", "gestor"] },
  { acao: "Configurar a lista (status, campos personalizados, automações, modelos)", papeis: ["gestor"] },
];
