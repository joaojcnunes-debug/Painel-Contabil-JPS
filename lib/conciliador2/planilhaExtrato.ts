// Extrato em planilha (.xls, .xlsx, .csv): acha o cabeçalho nas primeiras linhas e lê data, histórico, valor
// (ou débito/crédito, ou valor + D/C) e saldo. Mesma regra do programa do Windows (leitores.ler_planilha),
// com mais nomes de coluna dos bancos e datas gravadas como número do Excel.
import {
  limparHistorico, novoExtrato, novoLancamento, parseData, parseValor, semAcentos, type Extrato,
} from "./modelos";
import { completarSaldos, lerCabecalho } from "./pdf";

const COLUNAS: Record<string, string[]> = {
  data: ["data", "dt", "data lancamento", "data do lancamento", "data mov", "data movimento", "data operacao",
    "data da operacao", "data contabil", "dt lancamento", "data lanc"],
  historico: ["historico", "descricao", "lancamento", "lancamentos", "detalhe", "detalhamento", "historico banco",
    "descricao do lancamento", "memo", "complemento", "transacao"],
  valor: ["valor", "valor r$", "valor (r$)", "montante", "quantia", "valor lancamento", "valor do lancamento"],
  debito: ["debito", "debitos", "saida", "saidas", "valor debito", "debito (r$)", "debito r$"],
  credito: ["credito", "creditos", "entrada", "entradas", "valor credito", "credito (r$)", "credito r$"],
  saldo: ["saldo", "saldo r$", "saldo (r$)", "saldo acumulado", "saldo do dia"],
  dc: ["d/c", "dc", "c/d", "tipo", "natureza", "sinal"],
};

const norm = (s: unknown) =>
  semAcentos(String(s ?? "")).toLowerCase().replace(/[.:]/g, " ").replace(/\s+/g, " ").trim();

/** Índice de cada coluna conhecida, se a linha for o cabeçalho (precisa de data, histórico e algum valor). */
function mapearCabecalho(linha: unknown[]): Record<string, number> | null {
  const nomes = linha.map(norm);
  const mapa: Record<string, number> = {};
  const usados = new Set<number>();
  for (const teste of [(n: string, o: string) => n === o, (n: string, o: string) => n.startsWith(o + " ")]) {
    for (const [chave, opcoes] of Object.entries(COLUNAS)) {
      if (chave in mapa) continue;
      const i = nomes.findIndex((n, idx) => !usados.has(idx) && opcoes.some((o) => teste(n, o)));
      if (i >= 0) { mapa[chave] = i; usados.add(i); }
    }
  }
  return "data" in mapa && "historico" in mapa && ("valor" in mapa || "debito" in mapa || "credito" in mapa) ? mapa : null;
}

/** Data em célula: texto, Date (célula de data do Excel) ou número de série do Excel (45474 = 01/07/2024). */
function dataDaCelula(v: unknown): string | null {
  if (typeof v === "number" && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }
  return parseData(v);
}

export function lerExtratoDePlanilha(linhas: unknown[][]): Extrato {
  let mapa: Record<string, number> | null = null;
  let inicio = 0;
  for (let i = 0; i < Math.min(linhas.length, 40); i++) {
    mapa = mapearCabecalho(linhas[i]);
    if (mapa) { inicio = i + 1; break; }
  }
  if (!mapa) {
    throw new Error("Não encontrei o cabeçalho do extrato na planilha (colunas Data, Histórico/Descrição e Valor ou " +
      "Débito/Crédito).");
  }
  const m = mapa;
  const cel = (linha: unknown[], chave: string) => (chave in m && m[chave] < linha.length ? linha[m[chave]] : null);

  const ext = novoExtrato();
  // o que vem antes do cabeçalho costuma ter empresa, CNPJ, agência/conta e período
  lerCabecalho(linhas.slice(0, inicio - 1).map((l) => l.map((c) => String(c ?? "")).join(" ")).join("\n"), ext);

  type Item = { tipo: "saldo"; valor: number } | { tipo: "lancamento"; data: string; hist: string; valor: number; saldo: number | null };
  const itens: Item[] = [];
  for (const linha of linhas.slice(inicio)) {
    const data = dataDaCelula(cel(linha, "data"));
    if (data === null) continue;
    const hist = limparHistorico(cel(linha, "historico"));
    let valor: number | null;
    if ("valor" in m) {
      valor = parseValor(cel(linha, "valor"));
      // só D/C de verdade (uma coluna "Tipo" com "DOC" ou "PIX" não é sinal)
      const dc = norm(cel(linha, "dc"));
      if (valor !== null && valor > 0 && /^(d|deb|debito|-)$/.test(dc)) valor = -valor;
    } else {
      const deb = parseValor(cel(linha, "debito")) ?? 0;
      const cre = parseValor(cel(linha, "credito")) ?? 0;
      valor = deb || cre ? Math.abs(cre) - Math.abs(deb) : null;
    }
    const saldo = parseValor(cel(linha, "saldo"));
    const histMaiusc = hist.toUpperCase();
    if (histMaiusc.includes("SALDO") && (valor === null || valor === 0 || histMaiusc.includes("ANTERIOR"))) {
      const v = saldo ?? valor; // linha de saldo, não é lançamento
      if (v !== null) itens.push({ tipo: "saldo", valor: v });
      continue;
    }
    if (valor === null || valor === 0) continue;
    itens.push({ tipo: "lancamento", data, hist, valor, saldo });
  }

  // planilha do mais novo para o mais antigo: inverte (o saldo anterior fica no fim dela)
  const datas = itens.flatMap((it) => (it.tipo === "lancamento" ? [it.data] : []));
  let descendo = 0, subindo = 0;
  for (let i = 1; i < datas.length; i++) {
    if (datas[i] < datas[i - 1]) descendo++;
    else if (datas[i] > datas[i - 1]) subindo++;
  }
  if (descendo > subindo) itens.reverse();

  for (const it of itens) {
    if (it.tipo === "saldo") {
      if (ext.saldoInicial === null && !ext.lancamentos.length) ext.saldoInicial = it.valor;
      else ext.saldoFinal = it.valor;
    } else {
      ext.lancamentos.push(novoLancamento(it.data, it.hist, it.valor, it.saldo));
    }
  }
  completarSaldos(ext);
  if (!ext.lancamentos.length) ext.avisos.push("A planilha não tem lançamentos com data e valor.");
  return ext;
}

/** CSV/TXT -> linhas. Separador: o mais frequente entre ; , tab e |. Aceita campos entre aspas. */
export function linhasDoCsv(texto: string): string[][] {
  const amostra = texto.slice(0, 5000);
  const sep = [";", ",", "\t", "|"].sort((a, b) => amostra.split(b).length - amostra.split(a).length)[0];
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = "";
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === sep) { linha.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo); linhas.push(linha); linha = []; campo = "";
    } else campo += c;
  }
  if (campo || linha.length) { linha.push(campo); linhas.push(linha); }
  return linhas;
}
