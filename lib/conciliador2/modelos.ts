// Estruturas do extrato e utilitários de números/datas no padrão brasileiro.
// Valores sempre em CENTAVOS (inteiros), para não haver erro de arredondamento; datas em "AAAA-MM-DD".

export type Origem = "" | "regra" | "manual";

export type Lancamento = {
  id: string;
  data: string; // AAAA-MM-DD
  historico: string;
  valor: number; // centavos; negativo = saída, positivo = entrada
  saldo: number | null; // saldo informado pelo banco na linha (se houver)
  contrapartida: string; // código (reduzido) da conta do plano
  descricao: string; // usada em "Vr. ref. [descricao] conf. extrato"
  origem: Origem;
  fitid?: string;
  regraId?: string; // a regra que classificou (origem "regra")
  // linha que não é lançamento contábil (ex.: "Total", "SALDO INVEST FÁCIL" lidos do PDF): não vai para o Alterdata,
  // não é pendente e fica fora da conferência do saldo; pode ser trazida de volta
  desprezado?: boolean;
  // documento lido e ligado a este lançamento (nota, boleto, ART, comprovante…); o arquivo não é guardado
  documento?: { arquivo: string; tipo: string; numero: string; fornecedor: string; cnpj: string };
};

export type Extrato = {
  lancamentos: Lancamento[];
  empresa: string;
  cnpj: string;
  banco: string; // código de compensação (0341, 237...) ou nome
  conta: string; // "agência/conta" ou só a conta
  saldoInicial: number | null;
  saldoFinal: number | null;
  avisos: string[];
  periodoInicio?: string; // o que o arquivo diz cobrir (pode estar errado: ver periodoSugerido)
  periodoFim?: string;
};

export function novoExtrato(parcial: Partial<Extrato> = {}): Extrato {
  return {
    lancamentos: [], empresa: "", cnpj: "", banco: "", conta: "", saldoInicial: null, saldoFinal: null,
    avisos: [], ...parcial,
  };
}

let contador = 0;
export function novoLancamento(data: string, historico: string, valor: number, saldo: number | null = null): Lancamento {
  contador += 1;
  return { id: `l${contador}`, data, historico, valor, saldo, contrapartida: "", descricao: "", origem: "" };
}

// ---------------------------------------------------------------- números

/** "1.234,56", "-150,00", "150,00-", "150,00 D", "(150,00)", "-2.500.00" (OFX da Caixa), 1234.5 -> centavos. */
export function parseValor(entrada: unknown): number | null {
  if (entrada === null || entrada === undefined) return null;
  if (typeof entrada === "number") return Number.isFinite(entrada) ? Math.round(entrada * 100) : null;
  let s = String(entrada).trim().toUpperCase().replace(/R\$/g, "").replace(/ /g, " ").trim();
  if (!s) return null;
  let negativo = false;
  if (s.startsWith("(") && s.endsWith(")")) { negativo = true; s = s.slice(1, -1).trim(); }
  if (s.endsWith("D") || s.endsWith("-")) { negativo = true; s = s.slice(0, -1).trim(); }
  else if (s.endsWith("C") || s.endsWith("+")) { s = s.slice(0, -1).trim(); }
  if (s.startsWith("-")) { negativo = true; s = s.slice(1).trim(); }
  else if (s.startsWith("+")) { s = s.slice(1).trim(); }
  s = s.replace(/\s/g, "");
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  if (s.includes(",") && s.includes(".")) {
    // o separador que aparece por último é o decimal
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if ((s.match(/\./g) ?? []).length > 1) {
    // '1.234.567' é milhar; '-2.500.00' (OFX da Caixa) usa ponto no milhar e no decimal
    const i = s.lastIndexOf(".");
    const final = s.slice(i + 1);
    s = s.slice(0, i).replace(/\./g, "") + (final.length <= 2 ? "." + final : final);
  }
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  const centavos = Math.round(n * 100);
  return negativo ? -centavos : centavos;
}

export function formatarValor(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) return "";
  const abs = Math.abs(centavos);
  const inteiro = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const s = `${inteiro},${String(abs % 100).padStart(2, "0")}`;
  return centavos < 0 ? `-${s}` : s;
}

// ---------------------------------------------------------------- datas

function iso(ano: number, mes: number, dia: number): string | null {
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  if (d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** "31/07/2026", "31/07/26", "31/07" (com ano padrão), "2026-07-31", "20260731120000[-3:BRT]" -> "2026-07-31". */
export function parseData(entrada: unknown, anoPadrao?: number): string | null {
  if (entrada === null || entrada === undefined) return null;
  if (entrada instanceof Date) return iso(entrada.getFullYear(), entrada.getMonth() + 1, entrada.getDate());
  const s = String(entrada).trim();
  let m = s.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?/);
  if (m) {
    let ano = m[3] ? Number(m[3]) : anoPadrao ?? new Date().getFullYear();
    if (ano < 100) ano += 2000;
    return iso(ano, Number(m[2]), Number(m[1]));
  }
  m = s.match(/^(\d{4})-?(\d{2})-?(\d{2})/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  return null;
}

export function formatarData(d: string | null | undefined): string {
  if (!d) return "";
  const [a, m, dia] = d.split("-");
  return `${dia}/${m}/${a}`;
}

function ultimoDiaDoMes(ano: number, mes: number): string {
  const d = new Date(Date.UTC(ano, mes, 0));
  return iso(ano, mes, d.getUTCDate())!;
}

// ---------------------------------------------------------------- texto

export function semAcentos(s: string): string {
  return s.normalize("NFD").replace(/\p{Diacritic}/gu, "");
}

/** Chave das regras: maiúsculas, sem acento, sem números nem pontuação.
 *  'PIX ENVIADO 12/03 FULANO 123' e 'PIX ENVIADO 15/03 FULANO 456' viram 'PIX ENVIADO FULANO'. */
export function normalizarHistorico(s: string): string {
  return semAcentos(s.toUpperCase()).replace(/[^A-Z ]+/g, " ").replace(/\s+/g, " ").trim();
}

export function limparHistorico(s: unknown): string {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------- conta bancária

/** Identificação da conta bancária que bate entre OFX e PDF do mesmo banco:
 *  OFX 'ACCTID 4321123456' e PDF 'Agência 4321 Conta 0012345-6' (guardado '4321/0012345-6') -> '4321123456'. */
export function chaveConta(conta: string): string {
  const partes = String(conta ?? "").split("/").map((p) => p.replace(/\D/g, ""));
  if (partes.length === 2) return partes[0] + partes[1].replace(/^0+/, "");
  return partes.join("");
}

export function codigoBanco(banco: string): string {
  const d = (banco ?? "").replace(/\D/g, "").replace(/^0+/, "");
  return d ? d.padStart(3, "0") : "";
}

/** Chave única da conta bancária no cadastro: banco + agência/conta. */
export function chaveContaBancaria(ext: Pick<Extrato, "banco" | "conta">): string {
  const conta = chaveConta(ext.conta);
  return conta ? `${codigoBanco(ext.banco) || "?"}:${conta}` : "";
}

/** "237 / 1234 - 567890-1", como no importador do Alterdata (banco / agência - conta). */
export function rotuloConta(ext: Pick<Extrato, "banco" | "conta">): string {
  const partes = (ext.conta ?? "").split("/");
  const conta = partes.length === 2 ? `${partes[0]} - ${partes[1]}` : partes[0];
  return [codigoBanco(ext.banco), conta].filter(Boolean).join(" / ");
}

/** Chave a partir do rótulo digitado ("237 / 1234 - 567890-1"): a mesma que o extrato do banco gera. */
export function chaveDoRotulo(rotulo: string): string {
  const i = rotulo.indexOf("/");
  if (i < 0) return chaveContaBancaria({ banco: "", conta: rotulo });
  const banco = rotulo.slice(0, i);
  const conta = rotulo.slice(i + 1).replace(/\s+-\s+/, "/"); // "agência - conta" -> "agência/conta"
  return chaveContaBancaria({ banco, conta });
}

// ---------------------------------------------------------------- período

/** O período que o arquivo informa, se cobrir quase todos os lançamentos; senão o mês com mais
 *  lançamentos (o OFX do Bradesco diz 03/08 a 03/08 num extrato de julho com 2 lançamentos de agosto). */
export function periodoSugerido(ext: Extrato): [string | null, string | null] {
  const datas = ext.lancamentos.map((l) => l.data);
  const ini = ext.periodoInicio ?? null;
  const fim = ext.periodoFim ?? null;
  if (!datas.length) return [ini, fim];
  if (ini && fim && ini < fim && datas.filter((d) => d >= ini && d <= fim).length >= 0.8 * datas.length) {
    return [ini, fim];
  }
  const contagem = new Map<string, number>();
  for (const d of datas) contagem.set(d.slice(0, 7), (contagem.get(d.slice(0, 7)) ?? 0) + 1);
  const mes = [...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
  const [a, m] = mes.split("-").map(Number);
  return [`${mes}-01`, ultimoDiaDoMes(a, m)];
}

/** Só os lançamentos do período (os objetos são os mesmos: classificar no filtrado classifica no
 *  original). Os saldos são ajustados pelo que ficou de fora, para a conferência continuar valendo. */
export function filtrarPeriodo(ext: Extrato, ini: string | null, fim: string | null): Extrato {
  const antes = ext.lancamentos.filter((l) => ini && l.data < ini).reduce((s, l) => s + l.valor, 0);
  const depois = ext.lancamentos.filter((l) => fim && l.data > fim).reduce((s, l) => s + l.valor, 0);
  const dentro = ext.lancamentos.filter((l) => (!ini || l.data >= ini) && (!fim || l.data <= fim));
  return {
    ...ext,
    lancamentos: dentro,
    avisos: [...ext.avisos],
    saldoInicial: ext.saldoInicial === null ? null : ext.saldoInicial + antes,
    saldoFinal: ext.saldoFinal === null ? null : ext.saldoFinal - depois,
  };
}

/** Impressão de cada lançamento para o controle de duplicidade: data + valor + ordem entre os iguais.
 *  Não usa o histórico nem o FITID, para o mesmo lançamento bater no OFX e no PDF da mesma conta. */
export function impressoes(lancamentos: Lancamento[]): string[] {
  const vistos = new Map<string, number>();
  return lancamentos.map((l) => {
    const base = `${l.data}|${l.valor}`;
    const n = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, n);
    return `${base}|${n}`;
  });
}
