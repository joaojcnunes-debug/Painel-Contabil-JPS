// Leitura de documentos de pagamento/recebimento (nota fiscal, boleto, guia, ART, recibo, comprovante PIX…) a partir
// do texto (PDF com texto ou OCR do escaneado): tipo, número, fornecedor, CNPJ, valores e datas, para escrever o
// histórico contábil do lançamento e achar o lançamento do extrato pelo valor e pela data.
// Tudo no navegador, por regras fixas, tolerantes aos erros típicos do OCR (vírgula no lugar de ponto no CNPJ,
// rótulos com letras trocadas). Nada sai do computador.
import { cnpjValido, formatarCnpj } from "./cnpj";
import { formatarData, semAcentos, type Lancamento } from "./modelos";

export type TipoDocumento = "ART" | "NF-e" | "NFS-e" | "DARF" | "DAS" | "GPS" | "FGTS" | "Guia" | "Boleto" | "Fatura" |
  "Recibo" | "Comprovante PIX" | "Comprovante" | "Documento";

export type DocumentoLido = {
  tipo: TipoDocumento;
  numero: string; // número da nota / ART / documento ("" = não achou)
  fornecedor: string; // quem recebe (ou quem paga, num recebimento)
  cnpj: string; // do fornecedor, formatado
  valores: number[]; // centavos, do mais provável ao menos
  datas: string[]; // AAAA-MM-DD, da mais provável à menos
  complemento: string; // ex.: "obra BACOS CONSTRUTORA LTDA", "comp. 01/2026", "cód. 0561"
  pagoPor: string; // meio de pagamento visto no documento (ex.: "PIX")
};

const N = (s: string) => semAcentos(s).toUpperCase();
const RE_DINHEIRO = /(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+,\d{2}|\d{1,6},\d{2})(?!\d)/g;
const RE_DATA = /\b(\d{2})\s*\/\s*(\d{2})\s*\/\s*(\d{4})\b/g;
// CNPJ com os erros do OCR: vírgula no lugar de ponto, espaços
const RE_CNPJ = /(\d{2})\s?[.,]?\s?(\d{3})\s?[.,]?\s?(\d{3})\s?\/\s?(\d{4})\s?-?\s?(\d{2})/g;

/** Quem recebe ou emite, conforme o tipo de documento (partes do rótulo, para aguentar o OCR). */
const ROTULOS_FORNECEDOR = ["RECEB", "BENEFICIARI", "FAVORECID", "EMITENTE", "PRESTADOR", "CEDENTE", "RAZAO SOCIAL", "PAGO A"];

/** Órgãos e conselhos comuns: o nome curto que o contador usa. */
const CONHECIDOS: [RegExp, string][] = [
  [/CONSELHO REGIONAL DE ENGENHAR|\bCREA\b/, "CREA"],
  [/CONSELHO REGIONAL DE CONTABILIDADE|\bCRC\b/, "CRC"],
  [/CONSELHO DE ARQUITETURA|\bCAU\b/, "CAU"],
  [/ORDEM DOS ADVOGADOS|\bOAB\b/, "OAB"],
  [/RECEITA FEDERAL/, "Receita Federal"],
];

function tipoDo(t: string): TipoDocumento {
  if (/ANOTACAO DE RESPONSABILIDADE TECNICA|\bART DE (OBRA|SERVICO|CARGO)/.test(t)) return "ART";
  if (/\bDANFE\b|DOCUMENTO AUXILIAR DA NOTA FISCAL ELETRONICA/.test(t) || /\b\d{44}\b/.test(t.replace(/\s/g, ""))
    && /NOTA FISCAL/.test(t) && !/SERVICO/.test(t)) return "NF-e";
  if (/NFS-?E\b|NOTA FISCAL (ELETRONICA )?DE SERVICOS?|NOTA CARIOCA|NOTA FISCAL DE SERVICO/.test(t)) return "NFS-e";
  if (/DOCUMENTO DE ARRECADACAO DO SIMPLES|\bPGDAS/.test(t)) return "DAS";
  if (/\bDARF\b|DOCUMENTO DE ARRECADACAO DE RECEITAS FEDERAIS/.test(t)) return "DARF";
  if (/GUIA DA PREVIDENCIA SOCIAL|\bGPS\b/.test(t)) return "GPS";
  if (/\bFGTS\b|\bGRF\b|\bGFD\b/.test(t)) return "FGTS";
  if (/\bDARJ\b|\bDAM\b|GUIA DE RECOLHIMENTO|\bGARE\b|\bIPTU\b|\bISS\b.*GUIA/.test(t)) return "Guia";
  if (/FICHA DE COMPENSACAO|LINHA DIGITAVEL|\bBOLETO\b|NOSSO NUMERO/.test(t)) return "Boleto";
  if (/\bFATURA\b|CONTA DE (ENERGIA|LUZ|AGUA|GAS|TELEFONE)/.test(t)) return "Fatura";
  if (/\bRECIBO\b/.test(t)) return "Recibo";
  if (/\bPIX\b/.test(t)) return "Comprovante PIX";
  if (/COMPROVANTE|TRANSFERENCIA|\bTED\b|\bDOC\b/.test(t)) return "Comprovante";
  return "Documento";
}

/** CNPJs válidos do texto, na ordem em que aparecem, com a linha de cada um. */
function cnpjs(linhas: string[]): { cnpj: string; linha: number }[] {
  const achados: { cnpj: string; linha: number }[] = [];
  linhas.forEach((l, i) => {
    for (const m of l.matchAll(RE_CNPJ)) {
      const d = m.slice(1, 6).join("");
      if (cnpjValido(d) && !achados.some((a) => a.cnpj === d)) achados.push({ cnpj: d, linha: i });
    }
  });
  return achados;
}

/** Nome limpo do que o OCR leu (tira pontuação solta do fim e rótulos). */
const limparNome = (s: string) => s.replace(/^[^A-Za-zÀ-ú0-9]+/, "").replace(/[^A-Za-zÀ-ú0-9).]+$/, "")
  .replace(/^(NOME|RAZAO SOCIAL|BENEFICIARIO|FAVORECIDO)\s*:?\s*/i, "").replace(/\s+/g, " ").trim();

/** Valores em centavos com uma nota de confiança: rótulo de pagamento conta mais, depois a repetição. */
function valores(linhas: string[], ln: string[]): number[] {
  const nota = new Map<number, number>();
  const RE_ROTULO = /VALOR (PAGO|DO PAGAMENTO|PAGAMENTO|FINAL|TOTAL|COBRADO|LIQUIDO|DO DOCUMENTO|A PAGAR)|TOTAL A PAGAR|VALOR\s*\(R\$\)|\(=\)\s*VALOR/;
  const RE_IGNORA = /VALOR DO CONTRATO|VALOR APROXIMADO DOS TRIBUTOS|DESCONTO|BASE DE CALCULO|ALIQUOTA|LIMITE/;
  linhas.forEach((l, i) => {
    if (RE_IGNORA.test(ln[i])) return;
    const rotulo = RE_ROTULO.test(ln[i]) || (i > 0 && RE_ROTULO.test(ln[i - 1]) && !/\d,\d{2}/.test(linhas[i - 1]));
    for (const m of l.matchAll(RE_DINHEIRO)) {
      const c = Math.round(Number(m[1].replace(/\./g, "").replace(",", ".")) * 100);
      if (!c) continue;
      nota.set(c, (nota.get(c) ?? 0) + (rotulo ? 10 : 0) + (m[0].includes("$") ? 2 : 1));
    }
  });
  return [...nota].sort((a, b) => b[1] - a[1] || b[0] - a[0]).map(([c]) => c);
}

/** Datas (AAAA-MM-DD) com nota: rótulo de pagamento > vencimento > emissão; a do id do PIX (E2E) também conta. */
function datas(texto: string, linhas: string[], ln: string[]): string[] {
  const nota = new Map<string, number>();
  const valida = (a: number, m: number, d: number) => a >= 2000 && a <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
  const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  linhas.forEach((l, i) => {
    const peso = /PAGAMENTO EFETUADO|DATA D[OE] PAGAMENTO|PAGO EM|EFETUAD|DEBITAD|TRANSACAO/.test(ln[i]) ? 8
      : /VENCIMENTO/.test(ln[i]) ? 5 : /EMISSAO|EMITID/.test(ln[i]) ? 3 : 1;
    for (const m of l.matchAll(RE_DATA)) {
      const [d, me, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
      if (valida(a, me, d)) nota.set(iso(a, me, d), (nota.get(iso(a, me, d)) ?? 0) + peso);
    }
  });
  // id de ponta a ponta do PIX: E + 8 (ISPB) + AAAAMMDDhhmm + … (o OCR às vezes parte o id com espaços)
  for (const m of texto.replace(/[ \t]+/g, "").matchAll(/E[0-9A-Z]{8}(20\d{2})(\d{2})(\d{2})\d{4}/g)) {
    const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (valida(a, me, d)) nota.set(iso(a, me, d), (nota.get(iso(a, me, d)) ?? 0) + 6);
  }
  return [...nota].sort((a, b) => b[1] - a[1]).map(([d]) => d);
}

function numeroDo(tipo: TipoDocumento, texto: string, linhas: string[], ln: string[]): string {
  const so = texto.replace(/\s/g, "");
  if (tipo === "NF-e") {
    const chave = so.match(/\d{44}/)?.[0];
    if (chave) return String(Number(chave.slice(25, 34))); // nNF dentro da chave de acesso
  }
  if (tipo === "ART") {
    // número da ART: 10 a 14 dígitos no começo, sem rótulo de outro registro (RNP, registro, CEP…)
    for (let i = 0; i < Math.min(linhas.length, 25); i++) {
      if (/RNP|REGISTRO|CEP|CPF|CNPJ|TELEFONE|FONE/.test(ln[i])) continue;
      const m = linhas[i].match(/(?<![\d./-])(\d{10,14})(?![\d./-])/);
      if (m) return m[1];
    }
  }
  const rotulos = tipo === "NFS-e" || tipo === "NF-e"
    ? /(NUMERO DA (NOTA|NFS-?E)|NOTA FISCAL N|NFS-?E N|N[O°º.]\s*DA NOTA)\D{0,12}(\d{1,12})/
    : tipo === "Boleto" ? /(NUMERO DO DOCUMENTO|N[O°º.]\s*DO DOCUMENTO|NOSSO NUMERO)\D{0,12}([\d.\-/]{3,25})/
      : /(NUMERO|N[O°º])\s*(DO DOCUMENTO|DA GUIA|DO RECIBO)?\s*:?\s*(\d{3,15})/;
  for (const l of ln) {
    const m = l.match(rotulos);
    if (m) return m[m.length - 1].replace(/[.\-/]+$/, "");
  }
  return "";
}

/** Lê o documento pelo texto. `cnpjEmpresa`: o CNPJ de quem paga (a empresa da conciliação), que não é o fornecedor. */
export function lerDocumento(texto: string, cnpjEmpresa = ""): DocumentoLido {
  const linhas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const ln = linhas.map(N);
  const t = ln.join("\n");
  const tipo = tipoDo(t);
  const minha = cnpjEmpresa.replace(/\D/g, "");
  const todos = cnpjs(linhas).filter((c) => c.cnpj !== minha);

  // fornecedor: a linha depois do rótulo (recebedor, beneficiário, emitente…) e o CNPJ que vem logo depois dele
  let fornecedor = "", cnpj = "";
  const iRotulo = ln.findIndex((l) => ROTULOS_FORNECEDOR.some((r) => l.includes(r)) && !/CONTA DEBITADA|PAGADOR/.test(l));
  if (iRotulo >= 0) {
    const resto = linhas[iRotulo].replace(/^.*?(recebedor|beneficiári[oa]|favorecid[oa]|emitente|prestador[^:]*|cedente|raz[aã]o social|pago a)\s*:?/i, "");
    fornecedor = limparNome(resto.length > 3 ? resto : linhas[iRotulo + 1] ?? "");
    cnpj = todos.find((c) => c.linha >= iRotulo && c.linha <= iRotulo + 6)?.cnpj ?? "";
  }
  // sem rótulo: só quando há um CNPJ só (além do da empresa); com vários, não dá para saber qual é o fornecedor
  if (!cnpj && todos.length === 1) cnpj = todos[0].cnpj;
  if (!fornecedor && cnpj) {
    const c = todos.find((x) => x.cnpj === cnpj)!;
    const antes = linhas[c.linha].split(/CNPJ|CPF/i)[0];
    fornecedor = limparNome(antes.length > 3 ? antes : linhas[c.linha - 1] ?? "");
  }
  const conhecido = CONHECIDOS.find(([re]) => re.test(N(fornecedor)) || (tipo === "ART" && re.source.includes("CREA") && re.test(t)));
  if (conhecido) {
    const uf = conhecido[1].startsWith("CR") || conhecido[1] === "CAU" || conhecido[1] === "OAB"
      ? t.match(new RegExp(`\\b${conhecido[1]}\\s*-\\s*([A-Z]{2})\\b`))?.[1] : undefined;
    fornecedor = uf ? `${conhecido[1]}-${uf}` : conhecido[1];
  }

  // complemento útil para o histórico
  let complemento = "";
  if (tipo === "ART") {
    const c = linhas.find((l) => /^contratante\s*:/i.test(l));
    if (c) complemento = `obra ${limparNome(c.replace(/^contratante\s*:/i, ""))}`;
  } else if (tipo === "DARF") {
    const cod = t.match(/CODIGO DA RECEITA\D{0,10}(\d{4})/)?.[1];
    const per = t.match(/PERIODO DE APURACAO\D{0,10}(\d{2}\/\d{2}\/\d{4})/)?.[1];
    complemento = [cod && `cód. ${cod}`, per && `PA ${per.slice(3)}`].filter(Boolean).join(" ");
  } else if (tipo === "DAS" || tipo === "GPS" || tipo === "FGTS") {
    const comp = t.match(/(COMPETENCIA|PERIODO DE APURACAO)\D{0,10}(\d{2}\/\d{4})/)?.[2];
    if (comp) complemento = `comp. ${comp}`;
  }

  return {
    tipo,
    numero: numeroDo(tipo, texto, linhas, ln),
    fornecedor,
    cnpj: cnpj ? formatarCnpj(cnpj) : "",
    valores: valores(linhas, ln),
    datas: datas(texto, linhas, ln),
    complemento,
    pagoPor: tipo !== "Comprovante PIX" && /\bPIX\b/.test(t) ? "PIX" : "",
  };
}

const NOME_TIPO: Record<TipoDocumento, string> = {
  ART: "taxa ART", "NF-e": "NF", "NFS-e": "NFS-e", DARF: "DARF", DAS: "DAS Simples Nacional", GPS: "GPS", FGTS: "FGTS",
  Guia: "guia", Boleto: "boleto", Fatura: "fatura", Recibo: "recibo", "Comprovante PIX": "", Comprovante: "", Documento: "",
};

/** O que vai no histórico contábil (fica em "Vr. ref. … conf. extrato"). `entrada` = recebimento. */
export function descricaoDoDocumento(d: DocumentoLido, entrada = false): string {
  const verbo = entrada ? "receb." : "pgto";
  const oque = NOME_TIPO[d.tipo];
  const partes = [
    [verbo, oque, d.numero && `nº ${d.numero}`].filter(Boolean).join(" "),
    d.fornecedor && `${entrada ? "de" : "-"} ${d.fornecedor}`,
    d.complemento && `- ${d.complemento}`,
  ].filter(Boolean);
  return partes.join(" ").replace(/\s+/g, " ").trim();
}

/** Dois valores (centavos) que o OCR pode ter confundido: mesma quantidade de dígitos e só 1 dígito diferente. */
export function quaseIgual(a: number, b: number): boolean {
  const x = String(Math.abs(a)), y = String(Math.abs(b));
  if (x.length !== y.length || x === y) return false;
  let dif = 0;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) dif += 1;
  return dif === 1;
}

/** Os lançamentos do extrato que podem ser deste documento, do mais provável ao menos:
 *  1) valor igual a um dos valores lidos (o OCR às vezes lê o mesmo valor de jeitos diferentes: o extrato desempata),
 *     mais perto da data lida; 2) se nenhum tiver o valor exato, os de valor com 1 dígito diferente (erro de OCR).
 *  A data só ordena (o OCR também erra data), mas um lançamento a mais de `dias` da data lida fica depois. */
export function candidatos(d: DocumentoLido, lancamentos: Lancamento[], dias = 10): Lancamento[] {
  const data = d.datas[0];
  const distancia = (l: Lancamento) => (data ? Math.abs(Date.parse(l.data) - Date.parse(data)) / 86400000 : 0);
  const valores = d.valores.slice(0, 6);
  const livres = lancamentos.filter((l) => !l.desprezado);
  const ordenar = (ls: Lancamento[]) => ls
    .map((l) => ({ l, longe: distancia(l) > dias ? 1 : 0, dist: distancia(l), v: valores.findIndex((v) => v === Math.abs(l.valor)) }))
    .sort((a, b) => a.longe - b.longe || a.v - b.v || a.dist - b.dist || Number(!!a.l.documento) - Number(!!b.l.documento))
    .map((a) => a.l);
  const exatos = livres.filter((l) => valores.includes(Math.abs(l.valor)));
  if (exatos.length) return ordenar(exatos);
  return ordenar(livres.filter((l) => valores.some((v) => quaseIgual(v, l.valor))));
}

/** Resumo de uma linha para mostrar ao usuário. */
export function resumoDocumento(d: DocumentoLido): string {
  return [d.tipo, d.numero && `nº ${d.numero}`, d.fornecedor, d.valores[0] != null && `R$ ${(d.valores[0] / 100).toFixed(2).replace(".", ",")}`,
    d.datas[0] && formatarData(d.datas[0])].filter(Boolean).join(" · ");
}
