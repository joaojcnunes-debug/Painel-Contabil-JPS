// Entrada de pessoas na Gestão (Etapa 3 de Membros e acessos, 0.3.353, banco v382; plano aprovado pelo usuário em
// 01/12/2026): o acesso de quem chega sai de um PERFIL DE ACESSO (modelo com nome: equipes com papel e nível, e
// unidades) ou é COPIADO de outra pessoa. Regras puras: o que gravar e o resumo para a prévia. Sem banco.

import type { GestaoNivel } from "./niveis";

export type PapelEquipe = "membro" | "supervisor";

export interface EquipeDoPerfil {
  id_equipe: string;
  papel: PapelEquipe;
  nivel: GestaoNivel;
}

export interface PerfilAcesso {
  id: string;
  nome: string;
  descricao: string | null;
  equipes: EquipeDoPerfil[];
  /** null = não mexe nas unidades da pessoa; [] = todas. */
  unidades: string[] | null;
  cargos: string[];
}

export interface MembroDeEquipe {
  id_equipe: string;
  usuario_email: string;
  papel: PapelEquipe;
  nivel?: GestaoNivel | null;
}

export type PassoEntrada =
  | { op: "entrar_equipe"; id_equipe: string; email: string; papel: PapelEquipe }
  | { op: "nivel_membro"; id_equipe: string; email: string; nivel: GestaoNivel };

export interface ItemPrevia {
  id_equipe: string;
  situacao: "entra" | "muda" | "igual";
  papel: PapelEquipe;
  nivel: GestaoNivel;
  /** O que a pessoa tinha nessa equipe (quando muda). */
  antes?: { papel: PapelEquipe; nivel: GestaoNivel };
}

/** As equipes de uma pessoa, com papel e nível — o que se copia dela. */
export function equipesDaPessoa(email: string, membros: MembroDeEquipe[]): EquipeDoPerfil[] {
  const e = email.toLowerCase();
  return membros
    .filter((m) => m.usuario_email.toLowerCase() === e)
    .map((m) => ({ id_equipe: m.id_equipe, papel: m.papel, nivel: m.nivel ?? "full" }));
}

/**
 * O que gravar para a pessoa `alvo` ficar nas `equipes` com o papel e o nível de cada uma. Equipe em que ela não está:
 * entra (e, se o nível não for o padrão da coluna, "full", ganha o passo do nível). Equipe em que já está: muda só o
 * que for diferente. Não tira a pessoa de nenhuma equipe (aplicar perfil ou copiar só acrescenta).
 */
export function planoEntrada(
  alvo: string,
  equipes: EquipeDoPerfil[],
  membros: MembroDeEquipe[],
): { passos: PassoEntrada[]; previa: ItemPrevia[] } {
  const a = alvo.toLowerCase();
  const atual = new Map(membros.filter((m) => m.usuario_email.toLowerCase() === a).map((m) => [m.id_equipe, m]));
  const passos: PassoEntrada[] = [];
  const previa: ItemPrevia[] = [];
  const vistas = new Set<string>();
  for (const q of equipes) {
    if (vistas.has(q.id_equipe)) continue;
    vistas.add(q.id_equipe);
    const m = atual.get(q.id_equipe);
    if (!m) {
      passos.push({ op: "entrar_equipe", id_equipe: q.id_equipe, email: alvo, papel: q.papel });
      if (q.nivel !== "full") passos.push({ op: "nivel_membro", id_equipe: q.id_equipe, email: alvo, nivel: q.nivel });
      previa.push({ id_equipe: q.id_equipe, situacao: "entra", papel: q.papel, nivel: q.nivel });
      continue;
    }
    const nivelAntes = m.nivel ?? "full";
    const mudaPapel = m.papel !== q.papel;
    const mudaNivel = nivelAntes !== q.nivel;
    if (mudaPapel) passos.push({ op: "entrar_equipe", id_equipe: q.id_equipe, email: alvo, papel: q.papel });
    if (mudaNivel) passos.push({ op: "nivel_membro", id_equipe: q.id_equipe, email: alvo, nivel: q.nivel });
    previa.push({
      id_equipe: q.id_equipe,
      situacao: mudaPapel || mudaNivel ? "muda" : "igual",
      papel: q.papel,
      nivel: q.nivel,
      ...(mudaPapel || mudaNivel ? { antes: { papel: m.papel, nivel: nivelAntes } } : {}),
    });
  }
  return { passos, previa };
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Perfis sugeridos pelo cargo ou pela função da pessoa (o cargo do perfil casa sem acento e sem caixa). */
export function sugerirPerfis(perfis: PerfilAcesso[], cargo: string | null | undefined, funcao: string | null | undefined): PerfilAcesso[] {
  const daPessoa = [cargo, funcao].map((x) => norm(x ?? "")).filter(Boolean);
  if (!daPessoa.length) return [];
  return perfis.filter((p) => p.cargos.some((c) => daPessoa.includes(norm(c))));
}

/** O perfil gravado no banco (jsonb) vira o tipo da tela; equipe sem id ou nível inválido fica de fora. */
export function normalizarPerfil(raw: Record<string, unknown>): PerfilAcesso {
  const equipes = Array.isArray(raw.equipes) ? raw.equipes : [];
  return {
    id: String(raw.id ?? ""),
    nome: String(raw.nome ?? ""),
    descricao: typeof raw.descricao === "string" ? raw.descricao : null,
    equipes: equipes
      .filter((e): e is Record<string, unknown> => !!e && typeof e === "object" && typeof (e as Record<string, unknown>).id_equipe === "string")
      .map((e) => ({
        id_equipe: e.id_equipe as string,
        papel: e.papel === "supervisor" ? "supervisor" : "membro",
        nivel: (typeof e.nivel === "string" ? e.nivel : "edit_all") as GestaoNivel,
      })),
    unidades: Array.isArray(raw.unidades) ? (raw.unidades as string[]) : null,
    cargos: Array.isArray(raw.cargos) ? (raw.cargos as string[]) : [],
  };
}
