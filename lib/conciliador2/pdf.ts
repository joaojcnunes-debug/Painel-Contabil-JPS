// Leitura do TEXTO de extratos em PDF (o texto já extraído, em linhas). Mesmas regras do programa do Windows
// (conciliador/leitores.py): Itaú (nome quebrado acima/abaixo, saldo do dia), Caixa (do mais novo para o mais
// antigo, SALDO DIA, saldo anterior sem data), Bradesco (comprovante de resgate, CNPJ com zero na frente).
import {
  formatarValor, limparHistorico, novoExtrato, novoLancamento, parseData, parseValor, semAcentos,
  type Extrato, type Lancamento,
} from "./modelos";

const VALOR = String.raw`[-+]?\s?(?:R\$\s?)?\d{1,3}(?:\.\d{3})*,\d{2}\s?[-+DC]?`;
const RE_LINHA = new RegExp(String.raw`^(\d{2}/\d{2}(?:/\d{2,4})?)\s+(?:(.*?)\s+)?(${VALOR})(?:\s+(${VALOR}))?\s*$`, "i");
const RE_SALDO = /SALDO\s*(ANTERIOR|INICIAL|DO DIA|DIA\b|FINAL|ATUAL|EM|TOTAL DISPON)/i;
const RE_SALDO_ABERTURA = /SALDO\s*(ANTERIOR|INICIAL)/i;
// Caixa: "SALDO ANTERIOR R$ 1.000,00 C" no cabeçalho, sem data
const RE_SALDO_ANTERIOR_SEM_DATA = new RegExp(String.raw`^\s*SALDO\s+ANTERIOR\D*?(${VALOR})\s*$`, "im");
// Caixa: o histórico começa com "- 15:07:49" (hora) depois da data
const RE_HORA_INICIAL = /^[-–¯]\s*(?:\d{1,2}\s?:\s?\d{2}(?:\s?:\s?\d{2})?\s*)?/;
const RE_DATA_INICIAL = /^(\d{2})\/(\d{2})\/(\d{4})/;
// CPF/CNPJ no fim do histórico: o nome quebrado em outras linhas entra antes dele
const RE_DOC_FINAL = /\s(\d{3}\.\d{3}\.\d{3}-\d{2}|\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})$/;
const MAX_FRAGMENTO = 60; // linhas soltas maiores que isso são rodapé/aviso, não pedaço de histórico

/** PDF escaneado não tem texto (ou só restos); um extrato com texto tem vários valores. */
export function temTexto(texto: string): boolean {
  return (texto.match(/\d,\d{2}/g) ?? []).length >= 3;
}

// código de compensação pelo nome do banco no texto (o OFX traz o código em BANKID)
const BANCOS: [string, RegExp][] = [
  ["341", /\bita[uú]\b|itau\.com/], ["237", /bradesco/], ["104", /\bcaixa\b|caixa econ/],
  ["001", /banco do brasil|\bbb\.com/], ["033", /santander/], ["756", /sicoob|bancoob/], ["748", /sicredi/],
  ["077", /banco inter\b|\binter\.co/], ["260", /nubank|nu pagamentos/], ["208", /\bbtg\b/], ["336", /\bc6\b|banco c6/],
  ["422", /\bsafra\b/], ["041", /banrisul/], ["070", /\bbrb\b/], ["004", /banco do nordeste/], ["212", /banco original/],
  ["323", /mercado pago/], ["290", /pagseguro|pagbank/], ["380", /picpay/], ["403", /\bcora\b/], ["197", /stone pagamentos/],
];

/** Empresa, CNPJ, agência/conta, período e banco a partir do texto do cabeçalho (também usado nas planilhas). */
export function lerCabecalho(txt: string, ext: Extrato) {
  // Bradesco escreve o CNPJ com um zero na frente: 012.345.678/0001-95
  let m = txt.match(/(?<![\d.])0?(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})\b/);
  if (m) ext.cnpj = m[1];
  // "NOME DA EMPRESA CNPJ 00.000.000/0000-00" (Itaú) e "Empresa: NOME | CNPJ: 0..." (Bradesco)
  m = txt.match(/^[ \t]*([^\n\d]{3,}?)[ \t]*[-–|:]?[ \t]*CNPJ[: \t]*0?(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/im);
  if (m && m[2] === ext.cnpj && /[A-Za-z]{3}/.test(m[1])) {
    ext.empresa = limparHistorico(m[1].trim().replace(/^(Empresa|Cliente|Raz[aã]o Social|Nome|Titular)\s*:\s*/i, ""));
  }
  m = txt.match(/Ag[eê]ncia[:\s]*(\d{3,5})(?:-\d)?\s+(?:Conta(?: Corrente)?|C\/C)[:\s]*(\d[\d.]*-?[\dXx]?)/i);
  if (m) ext.conta = `${m[1]}/${m[2]}`;
  // Caixa: "Cliente NOME" e "Conta 0999 / 1288.000123456789-0"; Bradesco: "Conta: 1234 | 567890 - 1"
  m = txt.match(/^\s*Cliente[:\s]+([^\d\n]{3,}?)\s*$/im);
  if (m && !ext.empresa) ext.empresa = limparHistorico(m[1]);
  m = txt.match(/^\s*Conta[:\s]+(\d{3,5})\s*[/|]\s*(\d[\d.]*(?:\s*-\s*[\dXx])?)\s*$/im);
  if (m && !ext.conta) ext.conta = `${m[1]}/${m[2].replace(/\s+/g, "")}`;
  // "Período de: 17/08/2026 até 25/08/2026", "Lançamentos do período: 01/07/2026 até 31/07/2026"
  m = txt.match(/Per[ií]odo[^\n\d]{0,40}?(\d{2}\/\d{2}\/\d{4})\s*(?:at[eé]|a|-)\s*(\d{2}\/\d{2}\/\d{4})/i);
  if (m) {
    ext.periodoInicio = parseData(m[1]) ?? undefined;
    ext.periodoFim = parseData(m[2]) ?? undefined;
  }
  if (!ext.banco) {
    const baixo = semAcentos(txt.slice(0, 3000).toLowerCase());
    ext.banco = BANCOS.find(([, re]) => re.test(baixo))?.[0] ?? "";
  }
}

/** Extratos do mais novo para o mais antigo (Caixa) são invertidos: assim o 'SALDO DIA', que vem antes dos
 *  lançamentos do dia, fica depois deles, como nos outros bancos. Cabeçalho e rodapé saem (cada lançamento
 *  ocupa uma linha só nesses extratos, e o saldo anterior sem data já foi lido antes). */
function emOrdemCronologica(txt: string): string {
  const linhas = txt.split(/\r?\n/);
  const datas = linhas.filter((l) => RE_DATA_INICIAL.test(l.trim())).map((l) => parseData(l.trim())).filter(Boolean) as string[];
  let descendo = 0, subindo = 0;
  for (let i = 1; i < datas.length; i++) {
    if (datas[i] < datas[i - 1]) descendo++;
    else if (datas[i] > datas[i - 1]) subindo++;
  }
  if (descendo <= subindo) return txt;
  return linhas.reverse().filter((l) => RE_DATA_INICIAL.test(l.trim())).join("\n");
}

// ---------------------------------------------------------------- Sicoob (Sisbr)
// O PDF do Sicoob quebra cada lançamento em várias linhas: o valor às vezes fica numa linha sozinha ACIMA da data, o
// D/C numa linha sozinha ABAIXO, e o favorecido/documento nas linhas seguintes. Depois dos lançamentos vem um
// RESUMO com "SALDO EM RDC AUTOMÁTICO: 13.799,00C" que não é saldo da conta. Aqui cada lançamento vira uma linha só
// ("DD/MM HISTÓRICO COMPLEMENTO VALORD"), o RESUMO sai, e o resto segue o leitor comum (do mais novo para o mais antigo).
const RE_SO_VALOR = /^(\d{1,3}(?:\.\d{3})*,\d{2})\s?([DC*])?$/;
const RE_DATA_CURTA = /^(\d{2}\/\d{2})\s+(.*)$/;

export function ehSicoob(txt: string): boolean {
  return /SICOOB|SISBR/i.test(txt.slice(0, 600));
}

export function normalizarSicoob(txt: string): string {
  const corpo = txt.split(/^\s*RESUMO\s*$/m)[0];
  type Reg = { cab: string; valor: string; letra: string; extra: string[] };
  const regs: (Reg | string)[] = [];
  let pendente: { valor: string; letra: string } | null = null;
  let ultimo: Reg | null = null;
  for (const bruta of corpo.split(/\r?\n/)) {
    const linha = bruta.trim();
    if (!linha) continue;
    const sv = linha.match(RE_SO_VALOR);
    if (sv) { pendente = { valor: sv[1], letra: sv[2] ?? "" }; continue; }
    if (/^[DC]$/.test(linha)) { if (ultimo && !ultimo.letra) ultimo.letra = linha; continue; }
    const d = linha.match(RE_DATA_CURTA);
    if (d) {
      const fim = d[2].match(/^(.*?)\s+(\d{1,3}(?:\.\d{3})*,\d{2})\s?([DC*])?$/);
      ultimo = fim
        ? { cab: `${d[1]} ${fim[1]}`, valor: fim[2], letra: fim[3] ?? "", extra: [] }
        : { cab: linha, valor: pendente?.valor ?? "", letra: pendente?.letra ?? "", extra: [] };
      if (!fim) pendente = null;
      regs.push(ultimo);
      continue;
    }
    if (ultimo && regs.length && !RE_SALDO.test(ultimo.cab)) ultimo.extra.push(linha.replace(/^DOC\.:\s*/i, "DOC "));
    else if (!ultimo) regs.push(linha); // cabeçalho (cooperativa, conta, período)
  }
  const cabecalho = regs.filter((r): r is string => typeof r === "string");
  // o Sicoob lista do mais novo para o mais antigo, com data sem ano (o leitor comum só percebe a ordem com ano):
  // inverte aqui, e o "SALDO DO DIA" (que vem antes dos lançamentos do dia) passa a vir depois deles
  const lancs = regs.filter((r): r is Reg => typeof r !== "string").reverse()
    .filter((r) => !/SALDO\s+BLOQ/i.test(r.cab) && r.letra !== "*") // saldo bloqueado: não é saldo da conta
    .map((r) => [r.cab, ...r.extra, r.valor && `${r.valor}${r.letra}`].filter(Boolean).join(" "));
  return [...cabecalho, ...lancs].join("\n");
}

/** Põe as linhas quebradas do histórico antes do CPF/CNPJ final, como no OFX. */
function juntarHistorico(acima: string[], hist: string, abaixo: string[]): string {
  const extra = [...acima, ...abaixo].join(" ");
  if (!extra) return hist;
  const m = (" " + hist).match(RE_DOC_FINAL);
  if (m && m.index !== undefined) {
    const inicio = (" " + hist).slice(0, m.index).trim();
    return limparHistorico(`${inicio} ${extra} ${m[1]}`);
  }
  return limparHistorico(`${hist} ${extra}`);
}

/** Muitos PDFs não marcam débito com sinal; se a coluna de saldo existe, ela revela o sinal. */
function corrigirSinaisPeloSaldo(ext: Extrato) {
  let anterior = ext.saldoInicial;
  for (const l of ext.lancamentos) {
    if (anterior !== null && l.saldo !== null) {
      if (anterior - Math.abs(l.valor) === l.saldo) l.valor = -Math.abs(l.valor);
      else if (anterior + Math.abs(l.valor) === l.saldo) l.valor = Math.abs(l.valor);
    }
    if (l.saldo !== null) anterior = l.saldo;
    else if (anterior !== null) anterior += l.valor;
  }
}

/** Deduz saldo inicial/final dos saldos por linha. Nunca calcula o final pela soma (sempre fecharia). */
export function completarSaldos(ext: Extrato) {
  if (!ext.lancamentos.length) return;
  const primeiro = ext.lancamentos[0];
  if (ext.saldoInicial === null && primeiro.saldo !== null) ext.saldoInicial = primeiro.saldo - primeiro.valor;
  const ultimo = ext.lancamentos.at(-1)!;
  if (ext.saldoFinal === null && ultimo.saldo !== null) ext.saldoFinal = ultimo.saldo;
}

// ---------------------------------------------------------------- comprovante de aplicação/resgate (Bradesco)

const RE_COMPROVANTE = /A\s*-\s*Aplica[cç][aã]o\s+R\s*-\s*Resgate|Valor Resgate L[ií]quido/i;
const RE_OPERACAO = /^([AR])\s+(\d{2}\/\d{2}\/\d{4})\s+(\S+).*?(\d{1,3}(?:\.\d{3})*,\d{2})\s*$/gm;

function campo(bloco: string, rotulo: string): number {
  const m = bloco.match(new RegExp(rotulo + String.raw`[^:\n]*:\s*([\d.]+,\d{2})`, "i"));
  return m ? parseValor(m[1]) ?? 0 : 0;
}

/** Cada resgate vira os lançamentos que, somados, dão o líquido creditado na conta:
 *  principal (+), rendimento (+), IR (-) e IOF (-). Aplicação vira uma saída. */
function lerComprovanteAplicacao(txt: string, ext: Extrato): Extrato {
  const ops = [...txt.matchAll(RE_OPERACAO)];
  let liquidoDoc = 0;
  ops.forEach((m, i) => {
    const [, tipo, dataTxt, cert, principalTxt] = m;
    const data = parseData(dataTxt)!;
    const principal = parseValor(principalTxt) ?? 0;
    const fim = i + 1 < ops.length ? ops[i + 1].index! : txt.length;
    const bloco = txt.slice(m.index! + m[0].length, fim).split(/^Total de/m)[0]; // sem os totais do rodapé
    if (tipo === "A") {
      ext.lancamentos.push(novoLancamento(data, `APLICACAO CERT ${cert}`, -principal));
      liquidoDoc -= principal;
      return;
    }
    const renda = campo(bloco, String.raw`Valor Renda Bruta`);
    const ir = campo(bloco, String.raw`\bIR\b`);
    const iof = campo(bloco, String.raw`\bIOF`);
    const liquido = campo(bloco, String.raw`Valor Resgate L[ií]quido`) || principal + renda - ir - iof;
    liquidoDoc += liquido;
    for (const [hist, valor] of [[`RESGATE APLICACAO PRINCIPAL CERT ${cert}`, principal],
      [`RENDIMENTO APLICACAO CERT ${cert}`, renda], [`IRRF S/ RENDIMENTO APLICACAO CERT ${cert}`, -ir],
      [`IOF S/ RESGATE APLICACAO CERT ${cert}`, -iof]] as [string, number][]) {
      if (valor) ext.lancamentos.push(novoLancamento(data, hist, valor));
    }
  });
  // saldo 0 -> líquido do documento: a conferência confere a soma das partes com o líquido informado
  ext.saldoInicial = 0;
  ext.saldoFinal = liquidoDoc;
  ext.avisos.push("Este PDF é um comprovante de aplicação/resgate, não um extrato de conta corrente. O líquido " +
    `(${formatarValor(liquidoDoc)}) também aparece no extrato da conta corrente: classifique lá o crédito do ` +
    "resgate na conta da aplicação ou não o importe de novo, para não lançar duas vezes.");
  return ext;
}

// ---------------------------------------------------------------- extrato

/** Leitura por padrão de linha (data … valor [saldo]). Quando o layout não bate, a conferência acusa. */
export function lerTextoExtrato(texto: string): Extrato {
  if (ehSicoob(texto)) texto = normalizarSicoob(texto);
  const ext = novoExtrato();
  const anos = [...texto.matchAll(/\d{2}\/\d{2}\/(\d{4})/g)].map((m) => m[1]);
  const anoPadrao = anos.length
    ? Number([...new Set(anos)].sort((a, b) => anos.filter((x) => x === b).length - anos.filter((x) => x === a).length)[0])
    : undefined;
  lerCabecalho(texto, ext);
  if (RE_COMPROVANTE.test(texto)) return lerComprovanteAplicacao(texto, ext);
  const sa = texto.match(RE_SALDO_ANTERIOR_SEM_DATA);
  if (sa) ext.saldoInicial = parseValor(sa[1]);
  const txt = emOrdemCronologica(texto);

  // Em vários bancos (Itaú, por exemplo) a célula do histórico quebra em mais linhas e o PDF a centraliza:
  // parte fica acima da linha com data e valor, parte abaixo. O lançamento que recebeu n linhas de cima recebe
  // as n linhas soltas seguintes; as demais ficam para o próximo.
  let ultimaData: string | null = null;
  let soltas: string[] = [];
  let atual: Lancamento | null = null;
  let faltamAbaixo = 0;
  let abaixo: string[] = [];
  const fechar = () => { if (atual && abaixo.length) atual.historico = juntarHistorico([], atual.historico, abaixo); };

  for (let linha of txt.split(/\r?\n/)) {
    linha = linha.trim();
    if (!linha) continue;
    if (!/^\d{2}\/\d{2}/.test(linha) && ultimaData && /\d,\d{2}\s?[-DC]?$/i.test(linha)) {
      const [a, mes, d] = ultimaData.split("-");
      linha = `${d}/${mes}/${a} ${linha}`; // linha sem data herda a anterior
    }
    const m = linha.match(RE_LINHA);
    const data = m ? parseData(m[1], anoPadrao) : null;
    if (!m || data === null) {
      if (faltamAbaixo) { abaixo.push(linha); faltamAbaixo -= 1; }
      else if (linha.length <= MAX_FRAGMENTO) soltas.push(linha);
      else soltas = [];
      continue;
    }
    fechar();
    atual = null; abaixo = []; faltamAbaixo = 0;
    ultimaData = data;
    const hist = limparHistorico(limparHistorico(m[2]).replace(RE_HORA_INICIAL, ""));
    const valor = parseValor(m[3]);
    const saldo = m[4] ? parseValor(m[4]) : null;
    if (RE_SALDO.test(hist)) {
      soltas = [];
      const v = saldo ?? valor;
      if (!ext.lancamentos.length && ext.saldoInicial === null) ext.saldoInicial = v;
      else if (ext.lancamentos.length && !RE_SALDO_ABERTURA.test(hist)) {
        // saldo do dia: confere o dia e, o último, fecha o período
        const ultimo = ext.lancamentos.at(-1)!;
        if (ultimo.saldo === null) ultimo.saldo = v;
        ext.saldoFinal = v;
      }
      continue;
    }
    if (valor === null || valor === 0) { soltas = []; continue; }
    const acima = soltas.slice(-2);
    soltas = [];
    atual = novoLancamento(data, juntarHistorico(acima, hist, []), valor, saldo);
    faltamAbaixo = acima.length;
    ext.lancamentos.push(atual);
  }
  fechar();

  corrigirSinaisPeloSaldo(ext);
  completarSaldos(ext);
  if (!ext.lancamentos.length) ext.avisos.push("Não reconheci lançamentos no texto do PDF.");
  return ext;
}
