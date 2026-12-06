// Equipes da Gestão (0.3.356, reorganização da aba Equipes; pedido do usuário em 03/12/2026): o papel padrão da equipe
// e quem está nele. Regras puras, sem banco.

import type { GestaoNivel } from "./niveis";
import { equipesDoRecurso, listasCobertas, pessoasDoRecurso, type GrantDireto, type GrantEquipe, type NoEspaco, type TipoRecurso } from "./acessos";

export interface MembroComNivel {
  id_equipe: string;
  usuario_email: string;
  nivel?: GestaoNivel | null;
}

/** O nível de um membro (vazio = "full", o padrão da coluna desde a v352). */
export const nivelDoMembro = (m: Pick<MembroComNivel, "nivel">): GestaoNivel => m.nivel ?? "full";

/** O papel mais comum na equipe (empate: o primeiro na ordem dos níveis); sem membros, Editor de todas. */
export function nivelMaisComum(idEquipe: string, membros: MembroComNivel[]): GestaoNivel {
  const conta = new Map<GestaoNivel, number>();
  for (const m of membros) if (m.id_equipe === idEquipe) conta.set(nivelDoMembro(m), (conta.get(nivelDoMembro(m)) ?? 0) + 1);
  let melhor: GestaoNivel = "edit_all";
  let n = 0;
  for (const [nivel, c] of conta) if (c > n) { melhor = nivel; n = c; }
  return melhor;
}

/** O padrão da equipe: o gravado (v385) ou, antes da v385 no banco, o mais comum entre os membros. */
export function padraoDaEquipe(equipe: { id: string; nivel_padrao?: GestaoNivel | null }, membros: MembroComNivel[]): GestaoNivel {
  return equipe.nivel_padrao ?? nivelMaisComum(equipe.id, membros);
}

/** Quantos membros estão no padrão e quantos são exceção. */
export function contagemPadrao(equipe: { id: string; nivel_padrao?: GestaoNivel | null }, membros: MembroComNivel[]) {
  const padrao = padraoDaEquipe(equipe, membros);
  const da = membros.filter((m) => m.id_equipe === equipe.id);
  const noPadrao = da.filter((m) => nivelDoMembro(m) === padrao).length;
  return { padrao, noPadrao, excecoes: da.length - noPadrao };
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * 0.3.363 (pedido do usuário em 04/12/2026: "ter um campo de busca da equipe"): as equipes cujo NOME tem o texto, ou
 * que têm uma PESSOA cujo nome ou e-mail tem o texto — buscar alguém mostra as equipes dela. Sem acento e sem caixa;
 * busca vazia devolve todas, na mesma ordem.
 */
export function filtrarEquipes<E extends { id: string; nome: string }>(
  equipes: E[],
  busca: string,
  membros: { id_equipe: string; usuario_email: string }[],
  nomePorEmail: Map<string, string>,
): E[] {
  const q = semAcento(busca);
  if (!q) return equipes;
  const comPessoa = new Set(
    membros
      .filter((m) => semAcento(m.usuario_email).includes(q) || semAcento(nomePorEmail.get(m.usuario_email.toLowerCase()) ?? "").includes(q))
      .map((m) => m.id_equipe),
  );
  return equipes.filter((e) => semAcento(e.nome).includes(q) || comPessoa.has(e.id));
}

/**
 * 0.3.366 (pedido do usuário em 04/12/2026: "estou retirando algumas pessoas de uma equipe… elas já estão alocadas em
 * tarefas e subtarefas; perdem essa associação?"): os vínculos NÃO se perdem, mas ver a tarefa exige acesso à lista. Estas
 * são as listas que a pessoa DEIXA DE VER ao sair da equipe: as que a equipe alcança (dadas nela ou herdadas do espaço ou
 * da pasta) e que nenhuma OUTRA equipe ativa dela nem acesso direto dela alcança. (Lista aberta para toda a Gestão não
 * entra na conta: aí ela continua vendo no piso do aberto.)
 */
export function listasQuePerde(
  arv: NoEspaco[],
  idEquipe: string,
  email: string,
  grants: (GrantEquipe & GrantDireto)[],
  outrasEquipesAtivas: Set<string>,
): { id: string; nome: string }[] {
  const e = email.toLowerCase();
  const daEquipe = grants.filter((g) => g.id_equipe === idEquipe && !g.restritivo && (g.recurso_tipo === "space" || g.recurso_tipo === "folder" || g.recurso_tipo === "list"));
  const vistas = new Map<string, string>();
  for (const g of daEquipe) for (const l of listasCobertas(arv, g.recurso_tipo as TipoRecurso, g.recurso_id!)) vistas.set(l.id, l.nome);
  return [...vistas]
    .filter(([id]) => {
      const porOutraEquipe = equipesDoRecurso(arv, "list", id, grants).some((x) => x.id_equipe !== idEquipe && outrasEquipesAtivas.has(x.id_equipe));
      const direto = pessoasDoRecurso(arv, "list", id, grants).some((p) => p.email === e);
      return !porOutraEquipe && !direto;
    })
    .map(([id, nome]) => ({ id, nome }));
}

/**
 * 0.3.367 (pedido do usuário em 04/12/2026: "a pessoa volta para o espaço e lista em outra equipe, como ficam as condições
 * já associadas?"): os vínculos voltam a valer sozinhos, mas um ACESSO DIRETO da pessoa num lugar mais específico do que o
 * acesso da equipe (ex.: o "Manter só as próprias" na lista, com a equipe entrando pela pasta ou pelo espaço) MANDA — a regra
 * da lista vale mais que a da pasta — e a prende no papel do acesso direto. Estes são esses acessos diretos. Equipe dada no
 * mesmo lugar não entra: aí os dois somam e fica o maior.
 */
export function diretosQueLimitam(
  arv: NoEspaco[],
  idEquipe: string,
  email: string,
  grants: (GrantEquipe & GrantDireto)[],
): { tipo: TipoRecurso; id: string; nome: string; nivel: GestaoNivel | null }[] {
  const e = email.toLowerCase();
  const out: { tipo: TipoRecurso; id: string; nome: string; nivel: GestaoNivel | null }[] = [];
  for (const g of grants) {
    if (g.id_equipe || g.restritivo || (g.usuario_email ?? "").toLowerCase() !== e) continue;
    if (g.recurso_tipo !== "space" && g.recurso_tipo !== "folder" && g.recurso_tipo !== "list") continue;
    const tipo = g.recurso_tipo as TipoRecurso;
    const daEquipe = equipesDoRecurso(arv, tipo, g.recurso_id!, grants).find((x) => x.id_equipe === idEquipe);
    if (daEquipe && !daEquipe.aqui) out.push({ tipo, id: g.recurso_id!, nome: cadeiaNome(arv, tipo, g.recurso_id!) ?? g.recurso_id!, nivel: g.nivel ?? null });
  }
  return out;
}

const cadeiaNome = (arv: NoEspaco[], tipo: TipoRecurso, id: string) => {
  for (const es of arv) {
    if (tipo === "space" && es.id === id) return es.nome;
    for (const p of es.pastas) {
      if (tipo === "folder" && p.id === id) return p.nome;
      const l = p.listas.find((x) => x.id === id);
      if (tipo === "list" && l) return l.nome;
    }
    const l = es.listas.find((x) => x.id === id);
    if (tipo === "list" && l) return l.nome;
  }
  return null;
};
