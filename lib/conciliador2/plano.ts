// Plano de contas único do escritório: importação de planilha (.xls/.xlsx/.csv) e busca.
import { semAcentos } from "./modelos";

export type Conta = { codigo: string; classificacao: string; nome: string; analitica: boolean };

const norm = (s: unknown) => semAcentos(String(s ?? "")).toLowerCase().replace(/\s+/g, " ").trim();

/** Linhas da planilha -> contas. Colunas reconhecidas (com ou sem cabeçalho):
 *  reduzido/cdchamada (vira o código: é o que o Alterdata importa), classificação/cdclassinterna/código,
 *  nome/nmconta/descrição e tipo/tpconta (S ou Sintética = não aparece na escolha). */
export function importarPlano(linhas: unknown[][]): Conta[] {
  const cheias = linhas.filter((l) => l.some((c) => String(c ?? "").trim()));
  if (!cheias.length) throw new Error("Arquivo vazio.");
  const cab = cheias[0].map(norm);
  const achar = (...nomes: string[]) => {
    // nome exato primeiro (na ordem de preferência), depois "começa com"
    for (const teste of [(c: string, n: string) => c === n, (c: string, n: string) => c.startsWith(n)]) {
      for (const n of nomes) {
        const i = cab.findIndex((c) => teste(c, n));
        if (i >= 0) return i;
      }
    }
    return -1;
  };
  let iRed = achar("reduzido", "cdchamada", "cod reduzido", "codigo reduzido");
  let iCod = achar("cdclassinterna", "classificacao", "codigo", "cod", "conta");
  let iNome = achar("nmconta", "nome", "descricao", "titulo", "denominacao");
  let iTipo = achar("tpconta", "tipo", "natureza da conta", "sintetica");
  const temCab = iNome >= 0 && (iCod >= 0 || iRed >= 0);
  if (!temCab) [iCod, iNome, iRed, iTipo] = [0, 1, -1, -1];
  const corpo = temCab ? cheias.slice(1) : cheias;

  const v = (l: unknown[], i: number) => (i >= 0 && i < l.length && l[i] !== null ? String(l[i]).trim() : "");
  const contas: Conta[] = [];
  const vistos = new Set<string>();
  for (const l of corpo) {
    let codigo = v(l, iRed) || v(l, iCod);
    if (/^\d+\.0$/.test(codigo)) codigo = codigo.slice(0, -2); // número lido do Excel
    const nome = v(l, iNome).replace(/\s+/g, " ");
    if (!codigo || !nome || vistos.has(codigo)) continue;
    const tipo = norm(v(l, iTipo));
    vistos.add(codigo);
    contas.push({
      codigo,
      classificacao: iRed >= 0 && iCod >= 0 ? v(l, iCod) : "",
      nome,
      analitica: !(tipo.startsWith("s") || tipo === "t"),
    });
  }
  if (!contas.length) throw new Error("Não encontrei contas (código e nome) no arquivo.");
  return contas;
}

/** Diferença entre o plano atual e uma planilha nova (comparação pelo código, que é o que as regras usam). */
export type ComparacaoPlano = {
  novas: Conta[];
  alteradas: { antes: Conta; depois: Conta }[];
  iguais: number;
  foraDaPlanilha: Conta[]; // estão no plano atual e não vieram na planilha
};
export function compararPlano(atual: Conta[], nova: Conta[]): ComparacaoPlano {
  const porCodigo = new Map(atual.map((c) => [c.codigo, c]));
  const naNova = new Set(nova.map((c) => c.codigo));
  const r: ComparacaoPlano = { novas: [], alteradas: [], iguais: 0, foraDaPlanilha: atual.filter((c) => !naNova.has(c.codigo)) };
  for (const c of nova) {
    const a = porCodigo.get(c.codigo);
    if (!a) r.novas.push(c);
    else if (a.nome !== c.nome || a.classificacao !== c.classificacao || a.analitica !== c.analitica) r.alteradas.push({ antes: a, depois: c });
    else r.iguais++;
  }
  return r;
}

/** Contas de banco do plano: as analíticas dentro dos grupos (sintéticas) do Ativo Circulante cujo nome começa com
 *  "Banco" (ex.: 1-1-02-02 BANCOS C/ MOVIMENTO). Sem classificação no plano ou sem esse grupo, devolve todas. */
export function contasDeBanco(contas: Conta[]): Conta[] {
  const classe = (c: Conta) => c.classificacao.trim().replace(/[.\-\s]+/g, ".");
  const grupos = contas
    .filter((c) => !c.analitica && classe(c).startsWith("1.1.") && norm(c.nome).startsWith("banco"))
    .map((c) => `${classe(c)}.`);
  const analiticas = contas.filter((c) => c.analitica);
  if (!grupos.length) return analiticas;
  const doBanco = analiticas.filter((c) => grupos.some((g) => classe(c).startsWith(g)));
  return doBanco.length ? doBanco : analiticas;
}

export function rotulo(c: Conta): string {
  return `${c.codigo} - ${c.nome}${c.classificacao ? ` (${c.classificacao})` : ""}`;
}

export function buscar(contas: Conta[], termo: string, limite = 50): Conta[] {
  const partes = norm(termo).split(" ").filter(Boolean);
  const analiticas = contas.filter((c) => c.analitica);
  if (!partes.length) return analiticas.slice(0, limite);
  return analiticas.filter((c) => partes.every((p) => norm(rotulo(c)).includes(p))).slice(0, limite);
}
