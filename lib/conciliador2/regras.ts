// Regras de classificação: histórico do banco -> conta de contrapartida. Cada regra vale para todas as empresas
// (empresaId vazio) ou só para uma; a da empresa vence a geral.
// 'igual' é aprendida ao classificar (compara as palavras sem depender da ordem: no PDF, quando duas
// colunas quebram linha, o mesmo lançamento sai com as palavras em outra ordem que no OFX);
// as outras são criadas à mão: 'contem' (o texto em qualquer parte), 'comeca', 'termina', 'todas' (todas as
// palavras, em qualquer ordem) e 'alguma' (qualquer um dos termos, separados por ";").
// Condições opcionais (014_regras_condicoes.sql): exceção (termos que, se aparecerem, a regra não vale), faixa de
// valor (em centavos, sem sinal), conta bancária (chave), prioridade, ativa e observação. Regra antiga = sem condição.
import { formatarData, formatarValor, normalizarHistorico, type Lancamento } from "./modelos";

export type Sentido = "entrada" | "saida" | "ambos";
export type TipoRegra = "igual" | "contem" | "comeca" | "termina" | "todas" | "alguma";
export type Regra = {
  id?: string;
  padrao: string;
  tipo: TipoRegra;
  sentido: Sentido;
  conta: string;
  descricao: string;
  usos: number;
  empresaId?: string | null; // vazio = todas as empresas
  excecao?: string; // termos separados por ";": se o histórico tiver algum, a regra não vale
  valorMin?: number | null; // centavos, sem sinal
  valorMax?: number | null;
  contaBancaria?: string; // chave da conta bancária ("" = todas)
  prioridade?: number; // 1 alta, 0 normal, -1 baixa
  ativa?: boolean; // false = pausada
  observacao?: string;
};

export const TIPOS: TipoRegra[] = ["contem", "comeca", "termina", "todas", "alguma", "igual"];

/** Termos de uma lista "A; B C; D" já normalizados (sem acento, maiúsculas, só letras). */
export function termos(lista: string | undefined): string[] {
  return (lista ?? "").split(";").map(normalizarHistorico).filter(Boolean);
}
/** Grava a lista de termos sempre do mesmo jeito: "A;B C;D". */
export const juntarTermos = (lista: string) => termos(lista).join(";");

/** O padrão como fica gravado: na 'alguma' é a lista de termos; nas outras, o texto normalizado. */
export const padraoGravado = (tipo: TipoRegra, texto: string) =>
  tipo === "alguma" ? juntarTermos(texto) : normalizarHistorico(texto);

export function mesmasPalavras(a: string, b: string): boolean {
  const pa = a.split(" ").filter(Boolean).sort();
  const pb = b.split(" ").filter(Boolean).sort();
  return pa.length === pb.length && pa.every((p, i) => p === pb[i]);
}

/** Só o texto do histórico (tipo e exceção). */
export function casaTexto(r: Pick<Regra, "tipo" | "padrao" | "excecao">, chave: string): boolean {
  const p = r.tipo === "alguma" ? "" : normalizarHistorico(r.padrao);
  let ok: boolean;
  switch (r.tipo) {
    case "igual": ok = mesmasPalavras(chave, r.padrao); break;
    case "contem": ok = !!p && chave.includes(p); break;
    case "comeca": ok = !!p && (chave === p || chave.startsWith(p + " ")); break;
    case "termina": ok = !!p && (chave === p || chave.endsWith(" " + p)); break;
    case "todas": {
      const palavras = new Set(chave.split(" "));
      const exigidas = p.split(" ").filter(Boolean);
      ok = exigidas.length > 0 && exigidas.every((w) => palavras.has(w));
      break;
    }
    case "alguma": ok = termos(r.padrao).some((t) => chave.includes(t)); break;
    default: ok = false;
  }
  return ok && !termos(r.excecao).some((t) => chave.includes(t));
}

/** A regra vale para este lançamento? `contaBancaria` = chave da conta do extrato ("" se não se sabe). */
export function casa(r: Regra, chave: string, valor: number, contaBancaria = ""): boolean {
  if (r.ativa === false) return false;
  if ((r.sentido === "entrada" && valor < 0) || (r.sentido === "saida" && valor > 0)) return false;
  const abs = Math.abs(valor);
  if (r.valorMin != null && abs < r.valorMin) return false;
  if (r.valorMax != null && abs > r.valorMax) return false;
  if (r.contaBancaria && r.contaBancaria !== contaBancaria) return false;
  return casaTexto(r, chave);
}

/** Quanto mais específica, antes: igual, depois com conta bancária, com faixa de valor, com exceção e texto mais longo. */
function especificidade(r: Regra): number[] {
  return [r.tipo === "igual" ? 1 : 0, r.contaBancaria ? 1 : 0, r.valorMin != null || r.valorMax != null ? 1 : 0,
    r.padrao.length];
}

/** Ordem: regras da empresa e só então as gerais; dentro de cada grupo, a prioridade (alta, normal, baixa) e depois a
 *  mais específica. Sem empresa, só as gerais valem. */
export function encontrar(regras: Regra[], l: Lancamento, empresaId: string | null = null, contaBancaria = ""): Regra | undefined {
  const chave = normalizarHistorico(l.historico);
  const grupos = [empresaId ? regras.filter((r) => r.empresaId === empresaId) : [], regras.filter((r) => !r.empresaId)];
  for (const grupo of grupos) {
    const candidatas = grupo.filter((r) => casa(r, chave, l.valor, contaBancaria));
    if (!candidatas.length) continue;
    return candidatas.sort((a, b) => {
      const pa = a.prioridade ?? 0, pb = b.prioridade ?? 0;
      if (pa !== pb) return pb - pa;
      const ea = especificidade(a), eb = especificidade(b);
      for (let i = 0; i < ea.length; i++) if (ea[i] !== eb[i]) return eb[i] - ea[i];
      return 0;
    })[0];
  }
  return undefined;
}

/** Descrição com os campos automáticos: {historico}, {complemento} (o que vem depois do texto da regra no
 *  histórico), {data} e {valor}. */
export function montarDescricao(modelo: string, r: Pick<Regra, "tipo" | "padrao">, l: Lancamento): string {
  if (!modelo.includes("{")) return modelo;
  const hist = l.historico.replace(/\s+/g, " ").trim();
  let complemento = "";
  if (r.tipo === "comeca" || r.tipo === "contem") {
    const palavras = hist.split(" ");
    const n = normalizarHistorico(r.padrao).split(" ").filter(Boolean).length;
    // acha onde o texto da regra termina no histórico original (comparando palavra a palavra, já normalizado)
    for (let i = 0; i + n <= palavras.length; i++) {
      if (normalizarHistorico(palavras.slice(i, i + n).join(" ")) === normalizarHistorico(r.padrao)) {
        complemento = palavras.slice(i + n).join(" ");
        break;
      }
    }
  }
  return modelo
    .replace(/\{historico\}/gi, hist)
    .replace(/\{complemento\}/gi, complemento || hist)
    .replace(/\{data\}/gi, formatarData(l.data))
    .replace(/\{valor\}/gi, formatarValor(Math.abs(l.valor)))
    .replace(/\s+/g, " ").trim();
}

/** Classifica os lançamentos que não foram classificados à mão. Devolve quantos a regra pegou. */
export function aplicar(regras: Regra[], lancamentos: Lancamento[], empresaId: string | null = null, contaBancaria = ""): number {
  let n = 0;
  for (const l of lancamentos) {
    if (l.origem === "manual" || l.desprezado) continue;
    const r = encontrar(regras, l, empresaId, contaBancaria);
    if (r) {
      l.contrapartida = r.conta;
      l.origem = "regra";
      l.regraId = r.id;
      l.descricao = r.descricao ? montarDescricao(r.descricao, r, l) : l.descricao;
      n += 1;
    }
  }
  return n;
}

const semCondicao = (r: Regra) => !r.contaBancaria && r.valorMin == null && r.valorMax == null;

/** Regra 'igual' para o histórico e o sentido do lançamento (nova ou atualizada), só da empresa ou geral (null). */
export function regraAprendida(regras: Regra[], l: Lancamento, empresaId: string | null = null): Regra | null {
  const chave = normalizarHistorico(l.historico);
  if (!l.contrapartida || !chave) return null;
  const sentido: Sentido = l.valor > 0 ? "entrada" : "saida";
  const existente = regras.find((r) => r.tipo === "igual" && r.sentido === sentido && (r.empresaId ?? null) === empresaId
    && semCondicao(r) && mesmasPalavras(r.padrao, chave));
  if (existente) return { ...existente, conta: l.contrapartida, descricao: l.descricao, usos: existente.usos + 1 };
  return { padrao: chave, tipo: "igual", sentido, conta: l.contrapartida, descricao: l.descricao, usos: 1, empresaId };
}

/** As regras pedidas ("Criar regra") de várias linhas de uma vez (ao salvar, gerar, limpar ou excluir a conciliação):
 *  uma por chave (a última linha vence), e sem as que já estão gravadas iguais (mesma conta e descrição). */
export function regrasPedidas(regras: Regra[], itens: { l: Lancamento; empresaId: string | null }[]): Regra[] {
  const porChave = new Map<string, Regra>();
  for (const { l, empresaId } of itens) {
    const r = regraAprendida(regras, l, empresaId);
    if (!r) continue;
    const gravada = r.id ? regras.find((x) => x.id === r.id) : undefined;
    if (gravada && gravada.conta === r.conta && (gravada.descricao ?? "") === (r.descricao ?? "")) continue;
    porChave.set(chaveRegra(r), r);
  }
  return [...porChave.values()];
}

/** Chave de unicidade (igual à do banco): empresa + padrão + tipo + sentido + conta bancária + faixa de valor. */
export function chaveRegra(r: Regra): string {
  return [r.empresaId ?? "", r.padrao, r.tipo, r.sentido, r.contaBancaria ?? "", r.valorMin ?? "", r.valorMax ?? ""].join("|");
}
