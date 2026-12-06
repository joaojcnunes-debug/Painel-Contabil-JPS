// Módulo "Pagamentos de Impostos → Alterdata": regras de leitura, cruzamento e lançamentos.
// Porte fiel do docs/referencia/Conversor_Alterdata.html (implementação de referência): mesmas regex,
// mesmas regras contábeis e mesmos textos. Sem tela e sem navegador aqui, para dar para testar.
// Valores em reais com 2 casas (como na referência), não em centavos como o resto do Conciliador.

/* ================= TIPOS ================= */
export type ChaveConta = "credito" | "darf" | "das" | "fgts" | "parc" | "mj";
export type Config = Record<ChaveConta, string>;
export type Aba = "DARF" | "DAS" | "FGTS" | "PARCELAMENTO";
export type TipoUpload = "RELACAO" | "COMPROVANTE" | "FGTS";
export type Conferencia = "" | "OK" | "DIVERGENTE" | "SO_RELACAO" | "SO_COMPROVANTE";
export type Origem = "MANUAL" | "AUTO_DARF" | "FGTS" | "DUVIDA";

export type ItemPosicao = { str: string; x: number; y: number };
/** Uma página lida do PDF: texto na ordem do arquivo, texto na ordem visual e os pedaços com posição. */
export type Pagina = { bruto: string; visual: string; itens: ItemPosicao[] };

export type Lancamento = {
  id: string;
  aba: Aba;
  data: string;
  contaDebito: string;
  contaCredito: string;
  valor: number;
  totalGuia: number;
  valorPrincipal: number;
  valorMJ: number;
  desmembrada: boolean;
  historico: string;
  numDoc: string;
  nomeArquivo: string;
  origem: Origem;
  docOrigem: string;
  isMultaJurosLinha: boolean;
  editado: boolean;
  conferencia: Conferencia;
  conferenciaMsg: string;
  cnpjOk?: boolean | null;
  cnpjDarf?: string;
  cnpjRelacao?: string;
  formaPagamento?: string;
};

export type Pagamento = {
  dataArrecadacao: string; receita: string; numDoc: string; pa: string;
  principal: number; multa: number; juros: number; total: number; nomeArquivo: string; cnpj?: string;
};

export type Comprovante = {
  numDoc: string; tipoDoc: "DAS" | "DARF" | "GUIA"; pa: string; dataArrecadacao: string;
  principal: number; multa: number; juros: number; total: number; lidoTotais: boolean;
  banco: string; codigos: string[]; nomeArquivo: string; cnpj?: string;
};

export type Empresa = { cnpj: string; raiz: string; arquivo: string };

/** Tudo o que a tela guarda enquanto o usuário trabalha (vive só na memória da aba). */
export type Sessao = {
  lancamentos: Lancamento[];
  pagamentosPorDoc: Record<string, Pagamento>;
  comprovantesPorDoc: Record<string, Comprovante>;
  removidosDarf: Set<string>; // linhas automáticas que o usuário excluiu (não recriar)
  empresa: Empresa | null;
  arquivos: string[]; // nomes dos PDFs aceitos, na ordem em que entraram
};

/** Arquivo já lido: as páginas, ou null se o PDF não pôde ser aberto. */
export type ArquivoLido = { nome: string; paginas: Pagina[] | null };

export type ResultadoImportacao = {
  rejeitados: string[];
  avisos: string[];
  ignorados: string[];
  erros: string[];
  docsNaoLidos: string[];
  /** arquivos que entraram (a tela guarda o PDF deles para o botão Ver) */
  registrados: string[];
};

/* ================= CONSTANTES ================= */
export const CODIGOS_RECEITA_CONHECIDOS = ["1082", "1099", "0561", "1001", "1002", "1004", "1005", "1006", "1007"];
export const PADROES: Config = { credito: "28", darf: "80218", das: "3357", fgts: "1547", parc: "3358", mj: "3192" };
export const CONTAS_INICIAIS = ["1547", "80218", "3357", "3358", "3192", "33"];
export const CATEGORIA_POR_ABA: Record<Aba, ChaveConta> = { DARF: "darf", DAS: "das", FGTS: "fgts", PARCELAMENTO: "parc" };
export const ABAS: Aba[] = ["DARF", "DAS", "FGTS", "PARCELAMENTO"];
export const REGEX_HIST_FGTS_PLACEHOLDER = /^pagamento guia de FGTS período de apuração __\/\d{4}$/;
export const HIST_MANUAL_PADRAO = "Valor ref. ao pagamento de imposto / taxa";
export const COLUNAS_EXPORT = [
  "CodLancAutom", "Conta Débito", "Conta Crédito", "Data", "Valor",
  "CodHistórico", "CompHistórico", "Centro de custo Débito",
  "Centro de custo Crédito", "Número de Documento",
] as const;
export const LARGURAS_EXPORT = [14, 13, 13, 12, 12, 13, 60, 22, 22, 26];

/* ================= UTILITÁRIOS ================= */
let contadorId = 0;
const novoId = () => `imp-${Date.now().toString(36)}-${(contadorId++).toString(36)}`;

export function arred2(n: unknown): number {
  return Math.round(((parseFloat(String(n)) || 0) + Number.EPSILON) * 100) / 100;
}

export function limparNumeroDocumento(val: unknown): string {
  if (!val) return "";
  return String(val).replace(/\D/g, "");
}

export function formatarValorAlterdata(val: unknown): string {
  return arred2(val).toFixed(2).replace(".", ",");
}

export function formatarMoedaBr(val: unknown): string {
  return arred2(val).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function parseValorBr(str: unknown): number {
  if (!str) return 0;
  const limpo = String(str).replace(/R\$/gi, "").replace(/\s+/g, "").trim();
  if (!limpo) return 0;
  if (limpo.includes(",")) return arred2(parseFloat(limpo.replace(/\./g, "").replace(",", ".")));
  return arred2(parseFloat(limpo));
}

export function hojeBr(): string {
  return new Date().toLocaleDateString("pt-BR");
}

export function dataValida(str: string): boolean {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(str || "");
  if (!m) return false;
  const d = +m[1], mes = +m[2], a = +m[3];
  const dt = new Date(a, mes - 1, d);
  return dt.getFullYear() === a && dt.getMonth() === mes - 1 && dt.getDate() === d;
}

export function extrairAno(dataStr: string): string {
  const partes = (dataStr || "").split("/");
  if (partes.length === 3 && partes[2].length === 4) return partes[2];
  return new Date().getFullYear().toString();
}

export function sanitizarNomeArquivo(nome: string): string {
  return String(nome || "")
    .replace(/\.(pdf|xlsx)$/i, "")
    .replace(/[\\/:*?"<>|]+/g, "_")
    .replace(/\s+/g, " ")
    .trim();
}

/** Prioriza a Relação de Pagamentos; senão, o primeiro PDF enviado. */
export function sugerirNomeExport(s: Sessao): string {
  const pag = Object.values(s.pagamentosPorDoc)[0];
  const base = (pag && pag.nomeArquivo) || s.arquivos[0] || "";
  return sanitizarNomeArquivo(base) || "IMPORTACAO_ALTERDATA";
}

export function novaSessao(): Sessao {
  return { lancamentos: [], pagamentosPorDoc: {}, comprovantesPorDoc: {}, removidosDarf: new Set(), empresa: null, arquivos: [] };
}

export function novoLancamento(cfg: Config, dados: Partial<Lancamento>): Lancamento {
  return Object.assign({
    id: novoId(),
    aba: "DARF" as Aba, data: hojeBr(), contaDebito: "", contaCredito: cfg.credito,
    valor: 0, totalGuia: 0, valorPrincipal: 0, valorMJ: 0, desmembrada: false, historico: "", numDoc: "",
    nomeArquivo: "", origem: "MANUAL" as Origem, docOrigem: "", isMultaJurosLinha: false,
    editado: false, conferencia: "" as Conferencia, conferenciaMsg: "",
  }, dados);
}

export function categoriaDoItem(item: Lancamento): ChaveConta {
  return item.isMultaJurosLinha ? "mj" : (CATEGORIA_POR_ABA[item.aba] || "darf");
}

export function temComprovantes(s: Sessao): boolean {
  return Object.keys(s.comprovantesPorDoc).length > 0;
}

/** Lista em português o que falta resolver na linha antes de exportar. */
export function motivosPendencia(item: Lancamento, comComprovantes: boolean): string[] {
  const m: string[] = [];
  if (!item.contaDebito) m.push("sem conta débito");
  if (!dataValida(item.data)) m.push("data vazia ou inválida");
  if (!(item.valor > 0)) m.push("valor zerado");
  if (item.conferencia === "DIVERGENTE") m.push("valor da relação diferente do comprovante");
  if (item.conferencia === "SO_COMPROVANTE") m.push("comprovante não consta na relação");
  if (item.conferencia === "OK" && item.cnpjOk == null) m.push("CNPJ não lido no DARF — confira se é da empresa certa");
  // "Sem comprovante" só é pendência se você importou comprovantes e faltou o desta guia
  if (item.conferencia === "SO_RELACAO" && comComprovantes) m.push("falta o comprovante desta guia");
  return m;
}

export function linhaManualEmBranco(item: Lancamento): boolean {
  return item.origem === "MANUAL" && !(item.valor > 0) && !item.numDoc && item.historico === HIST_MANUAL_PADRAO;
}

/* ================= LEITURA DO TEXTO ================= */
/** Reconstrói o texto na ordem em que aparece na página: de cima para baixo, da esquerda para a direita. */
export function montarTextoPorLinhas(itens: ItemPosicao[]): string {
  const linhas: { y: number; itens: { x: number; str: string }[] }[] = [];
  const TOLERANCIA_Y = 3;
  itens.forEach((it) => {
    if (!it.str || !it.str.trim()) return;
    let linha = linhas.find((l) => Math.abs(l.y - it.y) <= TOLERANCIA_Y);
    if (!linha) { linha = { y: it.y, itens: [] }; linhas.push(linha); }
    linha.itens.push({ x: it.x, str: it.str });
  });
  linhas.sort((a, b) => b.y - a.y);
  return linhas.map((l) => l.itens.sort((a, b) => a.x - b.x).map((i) => i.str).join(" ")).join(" ");
}

const limparEspacos = (s: string) => s.replace(/\s+/g, " ").trim();

/** Monta a página a partir dos pedaços de texto do pdf.js (na ordem do arquivo). */
export function paginaDosItens(strs: string[], itens: ItemPosicao[]): Pagina {
  return { bruto: limparEspacos(strs.join(" ")), visual: limparEspacos(montarTextoPorLinhas(itens)), itens };
}

export function extrairComprovanteDePagina(text: string, nomeArquivo: string): Comprovante | null {
  if (!/Comprovante de Arrecada[çc][aã]o/i.test(text)) return null;

  const isDAS = /registro de arrecada[çc][aã]o de DAS/i.test(text) || /SIMPLES NACIONAL/i.test(text);
  const isDARF = /registro de arrecada[çc][aã]o de DARF/i.test(text);

  const matchDoc = text.match(/N[úu]mero do Documento[^\d]*(\d{10,25})/i) || text.match(/\b(07\d{15,20})\b/);
  const matchPA = text.match(/(?:Per[íi]odo Apura[çc][aã]o|Compet[êe]ncia)[^\d\/]*(\d{2}\/\d{2}\/\d{4}|\d{2}\/\d{4})/i);
  const matchDataArr = text.match(/Data de Arrecada[çc][aã]o[^\d\/]*(\d{2}\/\d{2}\/\d{4})/i);
  const matchTotais = text.match(/Totais\s+([\d\.,]+)\s+([\d\.,]+)\s+([\d\.,]+)\s+([\d\.,]+)/i);

  const codigos: string[] = [];
  const regexCod = /\b(\d{4})\b/g;
  let m: RegExpExecArray | null;
  while ((m = regexCod.exec(text)) !== null) {
    if (CODIGOS_RECEITA_CONHECIDOS.includes(m[1]) && !codigos.includes(m[1])) codigos.push(m[1]);
  }

  return {
    numDoc: limparNumeroDocumento(matchDoc ? matchDoc[1] : ""),
    tipoDoc: isDAS ? "DAS" : (isDARF ? "DARF" : "GUIA"),
    pa: matchPA ? matchPA[1].trim() : "",
    dataArrecadacao: matchDataArr ? matchDataArr[1].trim() : "",
    principal: matchTotais ? parseValorBr(matchTotais[1]) : 0,
    multa: matchTotais ? parseValorBr(matchTotais[2]) : 0,
    juros: matchTotais ? parseValorBr(matchTotais[3]) : 0,
    total: matchTotais ? parseValorBr(matchTotais[4]) : 0,
    lidoTotais: !!matchTotais,
    banco: extrairBancoComprovante(text),
    codigos,
    nomeArquivo,
  };
}

const RE_ROTULOS_COMPROVANTE = /^(?:Data de Arrecada[çc][aã]o|Ag[êe]ncia|Estabelecimento|Valor Reservado\/Restitu[íi]do|Refer[êe]ncia)\s*:?\s*/i;

/** MÉTODO PRINCIPAL: lê o campo "Banco" pela POSIÇÃO na página (o que está dentro do quadro "Banco"). */
export function extrairBancoPorPosicao(itens: ItemPosicao[]): string {
  if (!itens || !itens.length) return "";
  const rotulos = itens.filter((it) => /^\s*Banco\s*:?\s*$/i.test(it.str));
  for (const rot of rotulos) {
    // Limite à direita: próximo rótulo na mesma altura (ex.: "Data de Arrecadação")
    const vizinhos = itens.filter((it) => it !== rot && Math.abs(it.y - rot.y) <= 3 && it.x > rot.x + 5);
    const limiteX = vizinhos.length ? Math.min(...vizinhos.map((v) => v.x)) - 2 : Infinity;

    // Conteúdo: textos logo abaixo do rótulo, dentro do mesmo quadro
    const abaixo = itens.filter((it) => it !== rot && it.str.trim()
      && it.y < rot.y - 1 && rot.y - it.y <= 40
      && it.x >= rot.x - 6 && it.x < limiteX);
    if (!abaixo.length) continue;

    const yLinha = Math.max(...abaixo.map((it) => it.y));
    const valor = abaixo
      .filter((it) => Math.abs(it.y - yLinha) <= 3)
      .sort((a, b) => a.x - b.x)
      .map((it) => it.str)
      .join(" ").replace(/\s+/g, " ").trim();
    if (valor && !RE_ROTULOS_COMPROVANTE.test(valor)) return valor.substring(0, 80);
  }
  return "";
}

/** MÉTODO RESERVA: pelo texto na ordem visual ("Banco  Data de Arrecadação  <conteúdo>  20/10/2026"). */
export function extrairBancoComprovante(text: string): string {
  const reRotulo = /\bBanco\b\s*:?/gi;
  const fimDoCampo = /\s+(?=\d{2}\/\d{2}\/\d{4}|Ag[êe]ncia\b|Data de Arrecada|Estabelecimento\b|Valor Reservado|Refer[êe]ncia\b|Comprovante emitido)/i;
  let r: RegExpExecArray | null;
  while ((r = reRotulo.exec(text)) !== null) {
    let resto = text.substring(r.index + r[0].length, r.index + r[0].length + 250).trim();
    // Pula rótulos que vierem colados depois de "Banco"
    let antes: string;
    do { antes = resto; resto = resto.replace(RE_ROTULOS_COMPROVANTE, ""); } while (resto !== antes);
    const valor = (" " + resto).split(fimDoCampo)[0].replace(/\s+/g, " ").trim();
    if (valor.length >= 2 && !/^\d{2}\/\d{2}\/\d{4}/.test(valor)) return valor.substring(0, 80);
  }
  return "";
}

/** Conteúdo do campo Banco, exatamente como está no DARF. */
export function descreverFormaPagamento(comp?: Comprovante | null): string {
  return comp && comp.banco ? comp.banco.trim() : "";
}

/** Complemento do histórico: o campo Banco do DARF, sem alterar o texto. */
export function complementoFormaPagamento(campo: string): string {
  if (!campo) return "";
  return /pago\s+via/i.test(campo) ? ` - ${campo}` : ` - pago via ${campo}`;
}

/** "01/09/2026" → "09/2026"; "09/2026" continua igual. */
export function formatarCompetencia(pa: string): string {
  const m = /^\d{2}\/(\d{2})\/(\d{4})$/.exec(pa || "");
  return m ? `${m[1]}/${m[2]}` : (pa || "");
}

/** Nºs de documento que aparecem na relação (data + receita + nº doc), mesmo se a linha não foi lida inteira. */
export function listarDocsCandidatosRelacao(text: string): Set<string> {
  const docs = new Set<string>();
  const re = /\d{2}\/\d{2}\/\d{4}\s*\d{4}\s*(\d{15,25})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) docs.add(m[1]);
  return docs;
}

export function extrairPagamentosDaPagina(text: string, nomeArquivo: string, destino: Record<string, Pagamento>): number {
  // \s* (e não \s+) tolera colunas "grudadas" na extração do texto do PDF
  const regexPagLinha = /(\d{2}\/\d{2}\/\d{4})\s*(\d{4})\s*(\d{10,25})\s*(\d{2}\/\d{2}\/\d{4}|\d{2}\/\d{4})\s*([\d\.]+,\d{2})\s*([\d\.]+,\d{2})\s*([\d\.]+,\d{2})\s*([\d\.]+,\d{2})/g;
  let qtd = 0;
  let m: RegExpExecArray | null;
  while ((m = regexPagLinha.exec(text)) !== null) {
    const docNum = limparNumeroDocumento(m[3]);
    if (!docNum) continue;
    destino[docNum] = {
      dataArrecadacao: m[1].trim(),
      receita: m[2].trim(),
      numDoc: docNum,
      pa: m[4].trim(),
      principal: parseValorBr(m[5]),
      multa: parseValorBr(m[6]),
      juros: parseValorBr(m[7]),
      total: parseValorBr(m[8]),
      nomeArquivo,
    };
    qtd++;
  }
  return qtd;
}

export function extrairFgtsDaPagina(text: string, nomeArquivo: string, cfg: Config): Lancamento | null {
  const matchData = text.match(/(?:Data do Pagamento|Data de Pagamento|Data PGTO|Data Arrecada[çc][aã]o)[:\s]*(\d{2}\/\d{2}\/\d{4})/i) || text.match(/\b(\d{2}\/\d{2}\/\d{4})\b/);
  const matchValor = text.match(/(?:Valor Total|Valor Pago|Valor recolhido)[:\s]*R?\$?\s*([\d\.]+,\d{2})/i) || text.match(/R\$\s*([\d\.]+,\d{2})/i);
  if (!matchData || !matchValor) return null;

  const matchPA = text.match(/(?:Compet[êe]ncia|\bPA\b|Per[íi]odo)[:\s]*(\d{2}\/\d{4})/i);
  const matchDoc = text.match(/(?:Autentica[çc][aã]o|Documento|N[úu]mero|C[óo]digo de Barras)[:\s]*([\d][\d.\-]*(?:\s[\d.\-]+){0,8})/i);

  const data = matchData[1];
  const valor = parseValorBr(matchValor[1]);
  const pa = matchPA ? matchPA[1] : `__/${extrairAno(data)}`;

  return novoLancamento(cfg, {
    aba: "FGTS", data, contaDebito: cfg.fgts, valor, totalGuia: valor,
    historico: `pagamento guia de FGTS período de apuração ${pa}`,
    numDoc: limparNumeroDocumento(matchDoc ? matchDoc[1] : ""),
    nomeArquivo, origem: "FGTS",
  });
}

export function criarLinhaDuvida(cfg: Config, tipoOrigem: string, nomeArquivo: string, motivo: "SEM_TEXTO" | "ERRO" | "NADA"): Lancamento {
  if (tipoOrigem === "FGTS") {
    return novoLancamento(cfg, {
      aba: "FGTS", contaDebito: cfg.fgts,
      historico: `pagamento guia de FGTS período de apuração __/${extrairAno(hojeBr())}`,
      nomeArquivo, origem: "DUVIDA",
    });
  }
  const textos = {
    SEM_TEXTO: `PDF escaneado/imagem sem texto selecionável - Conferir (${nomeArquivo})`,
    ERRO: `Erro ao ler o PDF - Conferir manualmente (${nomeArquivo})`,
    NADA: `Conferir dados da guia / comprovante (${nomeArquivo})`,
  };
  return novoLancamento(cfg, { aba: "DARF", contaDebito: "", historico: textos[motivo] || textos.NADA, nomeArquivo, origem: "DUVIDA" });
}

/* ================= TRAVAS DE SEGURANÇA ================= */
const RE_CNPJ_CPF = /(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2})/;

/** Identifica o PDF: Relação de Pagamentos do e-CAC ou Comprovante de Arrecadação (DARF/DAS pago). */
export function detectarTipoDocumento(texto: string): "RELACAO" | "COMPROVANTE" | "DESCONHECIDO" {
  // A relação traz o aviso "a relação abaixo não serve como comprovante de arrecadação": testada primeiro
  if (/Pagamentos Selecionados|n[ãa]o serve como comprovante de arrecada/i.test(texto)) return "RELACAO";
  if (/Comprovante de Arrecada[çc][aã]o/i.test(texto)) return "COMPROVANTE";
  return "DESCONHECIDO";
}

export function mensagemTipoErrado(esperado: string, detectado: string): string {
  if (esperado === "RELACAO" && detectado === "COMPROVANTE") return "este arquivo é um DARF/comprovante — envie no quadro 2️⃣ (DARFs / DAS pagos).";
  if (esperado === "COMPROVANTE" && detectado === "RELACAO") return "este arquivo é a Relação de Pagamentos — envie no quadro 1️⃣ (Relação de Pagamentos).";
  if (esperado === "RELACAO") return 'não foi reconhecido como Relação de Pagamentos do e-CAC ("Pagamentos Selecionados").';
  return "não foi reconhecido como Comprovante de Arrecadação (DARF/DAS pago) do e-CAC.";
}

export function extrairCnpjRelacao(texto: string): string {
  const m = texto.match(new RegExp("Contribuinte\\s*:?\\s*" + RE_CNPJ_CPF.source, "i")) || texto.match(RE_CNPJ_CPF);
  return m ? m[1] : "";
}

export function extrairCnpjComprovante(texto: string): string {
  const m = texto.match(new RegExp("(?:CNPJ|CPF)[^\\d]{0,60}" + RE_CNPJ_CPF.source, "i")) || texto.match(RE_CNPJ_CPF);
  return m ? m[1] : "";
}

/** Raiz do CNPJ (8 primeiros dígitos), para aceitar matriz e filiais; CPF inteiro. */
export function raizDocumento(doc: string): string {
  const d = String(doc || "").replace(/\D/g, "");
  return d.length === 14 ? d.substring(0, 8) : d;
}

export function validarEmpresa(ids: string[], empresa: Empresa | null): { erro?: string; cnpj?: string } {
  const validos = [...new Set(ids.filter(Boolean))];
  const raizes = [...new Set(validos.map(raizDocumento))];
  if (raizes.length > 1) {
    return { erro: `o arquivo tem documentos de mais de uma empresa (${validos.join(", ")}). Separe os PDFs por empresa.` };
  }
  if (!validos.length) return { cnpj: "" };
  if (empresa && raizes[0] !== empresa.raiz) {
    return { erro: `é de OUTRA empresa (CNPJ ${validos[0]}). Esta sessão é da empresa CNPJ ${empresa.cnpj}. Para trocar de empresa, clique em "Limpar Tudo".` };
  }
  return { cnpj: validos[0] };
}

/* ================= IMPORTAÇÃO ================= */
function registrarArquivo(s: Sessao, nome: string) {
  if (s.arquivos.includes(nome)) {
    // Reimportação: remove as linhas "em dúvida" anteriores desse arquivo
    s.lancamentos = s.lancamentos.filter((i) => !(i.origem === "DUVIDA" && i.nomeArquivo === nome));
  } else {
    s.arquivos.push(nome);
  }
}

/**
 * Importa arquivos já lidos para a sessão (altera a sessão). Mesmo fluxo de extrairArquivos da referência:
 * trava 1 (tipo do documento), trava 2 (mesma empresa) e só grava depois de tudo validado.
 */
export function importarArquivos(s: Sessao, arquivos: ArquivoLido[], tipoOrigem: TipoUpload, cfg: Config): ResultadoImportacao {
  const r: ResultadoImportacao = { rejeitados: [], avisos: [], ignorados: [], erros: [], docsNaoLidos: [], registrados: [] };
  let lidosDarf = false;
  const registrar = (nome: string) => { registrarArquivo(s, nome); r.registrados.push(nome); };

  // Linhas manuais deixadas em branco (ex.: botão clicado sem querer) são descartadas na importação
  s.lancamentos = s.lancamentos.filter((i) => !linhaManualEmBranco(i));

  for (const file of arquivos) {
    const jaImportado = s.arquivos.includes(file.nome);

    // FGTS: reimportar o mesmo arquivo duplicaria lançamentos
    if (jaImportado && tipoOrigem === "FGTS" && s.lancamentos.some((i) => i.nomeArquivo === file.nome)) {
      r.ignorados.push(file.nome);
      continue;
    }

    const leitura = file.paginas;
    if (!leitura) {
      r.erros.push(file.nome);
      if (tipoOrigem !== "RELACAO") {
        registrar(file.nome);
        s.lancamentos.push(criarLinhaDuvida(cfg, tipoOrigem, file.nome, "ERRO"));
      }
      continue;
    }

    const paginas = leitura.map((p) => p.bruto);
    const textoVisualTodo = leitura.map((p) => p.visual).join(" ");
    const semTexto = paginas.join("").trim().length === 0;

    /* ---------- FGTS (sem travas) ---------- */
    if (tipoOrigem === "FGTS") {
      registrar(file.nome);
      let encontrou = false;
      paginas.forEach((text) => {
        const lanc = extrairFgtsDaPagina(text, file.nome, cfg);
        if (lanc) { s.lancamentos.push(lanc); encontrou = true; }
      });
      if (!encontrou) s.lancamentos.push(criarLinhaDuvida(cfg, "FGTS", file.nome, semTexto ? "SEM_TEXTO" : "NADA"));
      continue;
    }

    /* ---------- TRAVA 1: tipo do documento ---------- */
    if (semTexto) {
      if (tipoOrigem === "RELACAO") {
        r.rejeitados.push(`${file.nome}: PDF escaneado (imagem), sem texto — não dá para ler a relação.`);
      } else {
        // DARF escaneado: não dá para ler nem conferir a empresa → linha zerada para lançar à mão
        registrar(file.nome);
        s.lancamentos.push(criarLinhaDuvida(cfg, "DARF", file.nome, "SEM_TEXTO"));
      }
      continue;
    }

    const tipoDetectado = detectarTipoDocumento(`${textoVisualTodo} ${paginas.join(" ")}`);
    if (tipoDetectado !== tipoOrigem) {
      r.rejeitados.push(`${file.nome}: ${mensagemTipoErrado(tipoOrigem, tipoDetectado)}`);
      continue;
    }

    /* ---------- TRAVA 2: mesma empresa ---------- */
    const paginasComprov = leitura.filter((p) => /Comprovante de Arrecada[çc][aã]o/i.test(`${p.visual} ${p.bruto}`));
    const idsEncontrados = tipoOrigem === "RELACAO"
      ? [extrairCnpjRelacao(textoVisualTodo) || extrairCnpjRelacao(paginas.join(" "))]
      : paginasComprov.map((p) => extrairCnpjComprovante(p.visual) || extrairCnpjComprovante(p.bruto));
    const empresa = validarEmpresa(idsEncontrados, s.empresa);
    if (empresa.erro) {
      r.rejeitados.push(`${file.nome}: ${empresa.erro}`);
      continue;
    }
    if (!empresa.cnpj) r.avisos.push(`${file.nome}: CNPJ não encontrado no documento — confira se é da empresa certa.`);

    /* ---------- Leitura (só grava depois de tudo validado) ---------- */
    if (tipoOrigem === "RELACAO") {
      const temp: Record<string, Pagamento> = {};
      const fontes = [...leitura.map((p) => p.visual), ...paginas, textoVisualTodo];
      fontes.forEach((t) => extrairPagamentosDaPagina(t, file.nome, temp));
      if (!Object.keys(temp).length) {
        r.rejeitados.push(`${file.nome}: é uma relação do e-CAC, mas nenhuma linha de pagamento foi encontrada.`);
        continue;
      }
      Object.values(temp).forEach((p) => { p.cnpj = empresa.cnpj; });
      Object.assign(s.pagamentosPorDoc, temp);
      listarDocsCandidatosRelacao(textoVisualTodo).forEach((d) => { if (!s.pagamentosPorDoc[d]) r.docsNaoLidos.push(d); });
    } else {
      const temp: Comprovante[] = [];
      paginasComprov.forEach(({ bruto, visual, itens }) => {
        const comp = extrairComprovanteDePagina(bruto, file.nome) || extrairComprovanteDePagina(visual, file.nome);
        // Campo Banco: pela posição na página; se não achar, pelo texto em ordem visual.
        if (comp) comp.banco = extrairBancoPorPosicao(itens) || extrairBancoComprovante(visual);
        // CNPJ lido em CADA DARF, para a conferência guia a guia
        if (comp) comp.cnpj = extrairCnpjComprovante(visual) || extrairCnpjComprovante(bruto);
        if (comp && comp.numDoc) temp.push(comp);
      });
      if (!temp.length) {
        r.rejeitados.push(`${file.nome}: é um comprovante, mas o nº do documento não foi encontrado.`);
        continue;
      }
      temp.forEach((c) => { s.comprovantesPorDoc[c.numDoc] = c; });
    }

    if (empresa.cnpj && !s.empresa) {
      s.empresa = { cnpj: empresa.cnpj, raiz: raizDocumento(empresa.cnpj), arquivo: file.nome };
    }
    registrar(file.nome);
    lidosDarf = true;
  }

  if (lidosDarf) reconstruirLancamentosDarfDas(s, cfg);
  return r;
}

/* ================= CRUZAMENTO RELAÇÃO × COMPROVANTE ================= */
export function conferirDoc(pag?: Pagamento, comp?: Comprovante): { status: Conferencia; msg: string; cnpjOk?: boolean | null } {
  if (pag && comp) {
    const forma = descreverFormaPagamento(comp);
    const sufixo = forma ? ` Pago via ${forma}.` : " (banco não identificado no DARF).";

    // 1) CNPJ do DARF × CNPJ da relação
    let cnpjOk: boolean | null = null; // null = não deu para comparar
    if (comp.cnpj && pag.cnpj) cnpjOk = raizDocumento(comp.cnpj) === raizDocumento(pag.cnpj);
    if (cnpjOk === false) {
      return { status: "DIVERGENTE", cnpjOk, msg: `CNPJ diferente: DARF ${comp.cnpj} × relação ${pag.cnpj}.` };
    }
    const txtCnpj = cnpjOk ? ` CNPJ ${comp.cnpj} igual ao da relação.` : " CNPJ não lido no DARF ou na relação — conferir.";

    // 2) Valor total
    if (!comp.lidoTotais) return { status: "OK", cnpjOk, msg: `DARF encontrado (valores do DARF não lidos — conferir).${txtCnpj}${sufixo}` };
    const dif = arred2(Math.abs(pag.total - comp.total));
    if (dif > 0.009) {
      return { status: "DIVERGENTE", cnpjOk, msg: `Total na relação ${formatarMoedaBr(pag.total)} × DARF ${formatarMoedaBr(comp.total)} (dif. ${formatarMoedaBr(dif)}).${txtCnpj}${sufixo}` };
    }
    return { status: "OK", cnpjOk, msg: `Relação e DARF batem: mesmo nº de documento, mesmo valor (${formatarMoedaBr(pag.total)}).${txtCnpj}${sufixo}` };
  }
  if (pag) return { status: "SO_RELACAO", msg: "Consta na relação de pagamentos, mas o DARF/comprovante desta guia não foi enviado." };
  return { status: "SO_COMPROVANTE", msg: "DARF enviado, mas este nº de documento não consta na relação de pagamentos." };
}

export function reconstruirLancamentosDarfDas(s: Sessao, cfg: Config) {
  // Preserva guias que o usuário já editou; recria apenas as que não foram tocadas
  const docsEditados = new Set(s.lancamentos.filter((i) => i.origem === "AUTO_DARF" && i.editado).map((i) => i.docOrigem));
  s.lancamentos = s.lancamentos.filter((i) => i.origem !== "AUTO_DARF" || docsEditados.has(i.docOrigem));

  const todosDocs = new Set([...Object.keys(s.pagamentosPorDoc), ...Object.keys(s.comprovantesPorDoc)]);
  const conferencia: Record<string, ReturnType<typeof conferirDoc>> = {};

  todosDocs.forEach((doc) => {
    if (!doc) return;
    const pag = s.pagamentosPorDoc[doc];
    const comp = s.comprovantesPorDoc[doc];
    conferencia[doc] = conferirDoc(pag, comp);
    if (docsEditados.has(doc)) return;

    const tipoDoc = comp ? comp.tipoDoc : (pag && pag.receita === "3333" ? "DAS" : "DARF");
    const abaDest: Aba = tipoDoc === "DAS" ? "DAS" : "DARF";
    const dataPgto = (pag && pag.dataArrecadacao) || (comp && comp.dataArrecadacao) || hojeBr();
    const pa = formatarCompetencia((comp && comp.pa) || (pag && pag.pa) || "");

    const fonte = (pag || comp)!;
    const vPrincipal = arred2(fonte.principal);
    const totalMJ = arred2(fonte.multa + fonte.juros);
    const totalGuia = arred2(vPrincipal + totalMJ);
    const desmembrada = totalMJ > 0;

    // DARF: só o código da receita da relação (ex.: 1410). DAS: sem a lista de códigos internos.
    const codResumo = abaDest === "DARF" && pag && pag.receita ? ` cód. ${pag.receita}` : "";
    const formaPgto = descreverFormaPagamento(comp);
    const arqOrigem = comp ? comp.nomeArquivo : pag.nomeArquivo;

    const contaImposto = abaDest === "DAS" ? cfg.das : cfg.darf;
    const base: Partial<Lancamento> = {
      aba: abaDest, data: dataPgto, totalGuia, desmembrada,
      valorPrincipal: vPrincipal, valorMJ: totalMJ,
      numDoc: doc, docOrigem: doc, nomeArquivo: arqOrigem, origem: "AUTO_DARF",
    };

    // 1) Pagamento: D Imposto / C Caixa — pelo VALOR TOTAL pago (principal + multa/juros)
    if (!s.removidosDarf.has(`${doc}|P`)) {
      const histBase = abaDest === "DAS"
        ? `Valor ref. ao pagamento do DAS${pa ? ` - Comp. ${pa}` : ""}`
        : `Valor ref. ao pagamento do DARF${codResumo}${pa ? ` - PA ${pa}` : ""}`;
      s.lancamentos.push(novoLancamento(cfg, Object.assign({}, base, {
        contaDebito: contaImposto,
        contaCredito: cfg.credito,
        valor: totalGuia,
        historico: (desmembrada ? `${histBase} c/ multa e juros` : histBase) + complementoFormaPagamento(formaPgto),
        formaPagamento: formaPgto,
        isMultaJurosLinha: false,
      })));
    }

    // 2) Reclassificação: D Multa/Juros / C Imposto — pela diferença entre o pago e o principal
    if (desmembrada && !s.removidosDarf.has(`${doc}|MJ`)) {
      s.lancamentos.push(novoLancamento(cfg, Object.assign({}, base, {
        contaDebito: cfg.mj,
        contaCredito: contaImposto,
        valor: totalMJ,
        historico: `Vlr ref. multa e juros s/ pagamento de ${abaDest}${pa ? ` - ${abaDest === "DAS" ? "Comp." : "PA"} ${pa}` : ""} (reclassificação)`,
        isMultaJurosLinha: true,
      })));
    }
  });

  s.lancamentos.forEach((i) => {
    if (i.origem === "AUTO_DARF" && conferencia[i.docOrigem]) {
      i.conferencia = conferencia[i.docOrigem].status;
      i.conferenciaMsg = conferencia[i.docOrigem].msg;
      i.cnpjOk = conferencia[i.docOrigem].cnpjOk;
      const comp = s.comprovantesPorDoc[i.docOrigem];
      i.cnpjDarf = comp ? comp.cnpj : "";
      const pagRel = s.pagamentosPorDoc[i.docOrigem];
      i.cnpjRelacao = pagRel ? pagRel.cnpj : "";
    }
  });
}

/* ================= CONTAS ================= */
/** "Salvar e Aplicar": troca só as linhas que ainda usam a conta padrão anterior (ou vazias). */
export function aplicarContas(s: Sessao, antiga: Config, nova: Config): { alteradas: number; mantidas: number } {
  let alteradas = 0, mantidas = 0;
  s.lancamentos.forEach((item) => {
    if (item.isMultaJurosLinha) {
      // Reclassificação de multa/juros credita a conta do imposto, não o caixa
      const catImp = CATEGORIA_POR_ABA[item.aba] || "darf";
      if (!item.contaCredito || item.contaCredito === antiga[catImp] || item.contaCredito === antiga.credito) {
        item.contaCredito = nova[catImp];
      }
    } else if (!item.contaCredito || item.contaCredito === antiga.credito) {
      item.contaCredito = nova.credito;
    }

    // Linhas "em dúvida" sem conta continuam pendentes para forçar a conferência
    if (item.origem === "DUVIDA" && !item.contaDebito) return;

    const cat = categoriaDoItem(item);
    if (!item.contaDebito || item.contaDebito === antiga[cat]) {
      if (item.contaDebito !== nova[cat]) alteradas++;
      item.contaDebito = nova[cat];
    } else {
      mantidas++;
    }
  });
  return { alteradas, mantidas };
}

/** Quando a conta do imposto muda, a linha de multa/juros da mesma guia passa a creditar a nova conta. */
export function sincronizarParMultaJuros(s: Sessao, itemPrincipal: Lancamento, contaAnterior: string): Lancamento[] {
  const alterados: Lancamento[] = [];
  if (!itemPrincipal.docOrigem || itemPrincipal.isMultaJurosLinha) return alterados;
  s.lancamentos.forEach((outro) => {
    if (outro.isMultaJurosLinha && outro.docOrigem === itemPrincipal.docOrigem
      && (!outro.contaCredito || outro.contaCredito === contaAnterior)) {
      outro.contaCredito = itemPrincipal.contaDebito;
      alterados.push(outro);
    }
  });
  return alterados;
}

export function atualizarAbaDestino(s: Sessao, item: Lancamento, novaAba: Aba, cfg: Config) {
  const abaAnterior = item.aba;
  item.aba = novaAba;
  item.editado = true;
  if (item.isMultaJurosLinha) {
    item.contaCredito = cfg[CATEGORIA_POR_ABA[novaAba]];
  } else {
    const contaAnterior = item.contaDebito;
    item.contaDebito = cfg[CATEGORIA_POR_ABA[novaAba]];
    sincronizarParMultaJuros(s, item, contaAnterior);
  }
  if (novaAba === "FGTS" && abaAnterior !== "FGTS") {
    item.historico = `pagamento guia de FGTS período de apuração __/${extrairAno(item.data)}`;
  }
}

/** Data do FGTS mudou: acerta o ano do histórico ainda não editado ("__/AAAA"). */
export function atualizarHistoricoFgtsPelaData(item: Lancamento) {
  if (item.aba !== "FGTS" || !dataValida(item.data)) return;
  if (!REGEX_HIST_FGTS_PLACEHOLDER.test(item.historico)) return; // não sobrescreve texto editado
  item.historico = `pagamento guia de FGTS período de apuração __/${extrairAno(item.data)}`;
}

export function removerLinha(s: Sessao, item: Lancamento) {
  if (item.origem === "AUTO_DARF") s.removidosDarf.add(`${item.docOrigem}|${item.isMultaJurosLinha ? "MJ" : "P"}`);
  s.lancamentos = s.lancamentos.filter((i) => i !== item);
}

/** Máscara dd/mm/aaaa enquanto digita. */
export function mascaraData(valor: string): string {
  let v = valor.replace(/\D/g, "").substring(0, 8);
  if (v.length >= 5) v = `${v.substring(0, 2)}/${v.substring(2, 4)}/${v.substring(4)}`;
  else if (v.length >= 3) v = `${v.substring(0, 2)}/${v.substring(2)}`;
  return v;
}

/* ================= RESUMO ================= */
export function resumo(s: Sessao) {
  const comComp = temComprovantes(s);
  let qtdPrincipal = 0, qtdMJ = 0, qtdDarfDas = 0, qtdFgtsParc = 0, qtdPend = 0, totalValor = 0, totalMJValor = 0;
  const docsUnicos = new Set<string>();
  s.lancamentos.forEach((item) => {
    if (item.numDoc) docsUnicos.add(item.numDoc);
    if (item.isMultaJurosLinha) qtdMJ++; else qtdPrincipal++;
    if (item.aba === "DARF" || item.aba === "DAS") qtdDarfDas++; else qtdFgtsParc++;
    if (motivosPendencia(item, comComp).length) qtdPend++;
    // Multa/juros é reclassificação (não sai do caixa): não soma no total pago
    if (item.isMultaJurosLinha) totalMJValor += item.valor || 0;
    else totalValor += item.valor || 0;
  });
  return {
    docs: docsUnicos.size, total: s.lancamentos.length, qtdPrincipal, qtdMJ, qtdDarfDas, qtdFgtsParc,
    qtdPend, totalValor, totalMJValor,
  };
}

/* ================= EXPORTAÇÃO ================= */
/** Avisos mostrados antes de exportar (lista vazia = nada a avisar). */
export function avisosExportacao(s: Sessao, cfg: Config): string[] {
  const l = s.lancamentos;
  const semConta = l.filter((i) => !i.contaDebito).length;
  const dataRuim = l.filter((i) => !dataValida(i.data)).length;
  const valorZero = l.filter((i) => !(i.valor > 0)).length;
  const divergentes = new Set(l.filter((i) => i.conferencia === "DIVERGENTE").map((i) => i.docOrigem)).size;
  const semComprov = temComprovantes(s) ? new Set(l.filter((i) => i.conferencia === "SO_RELACAO").map((i) => i.docOrigem)).size : 0;
  const mjNoCaixa = l.filter((i) => i.isMultaJurosLinha && i.contaCredito === cfg.credito).length;

  const avisos: string[] = [];
  if (mjNoCaixa) avisos.push(`• ${mjNoCaixa} linha(s) de multa/juros creditando o CAIXA (${cfg.credito}) — o valor sairia duas vezes do caixa; o crédito deve ser na conta do imposto`);
  if (semConta) avisos.push(`• ${semConta} lançamento(s) sem Conta Débito`);
  if (dataRuim) avisos.push(`• ${dataRuim} lançamento(s) com data inválida`);
  if (valorZero) avisos.push(`• ${valorZero} lançamento(s) com valor zerado`);
  if (divergentes) avisos.push(`• ${divergentes} guia(s) com divergência entre relação e comprovante`);
  if (semComprov) avisos.push(`• ${semComprov} guia(s) da relação sem comprovante importado`);
  return avisos;
}

export type LinhaExport = Record<(typeof COLUNAS_EXPORT)[number], string>;

/** Linhas das abas DARF_DAS (DARF, DAS e PARCELAMENTO) e FGTS, no formato do Alterdata. */
export function linhasExportacao(lancamentos: Lancamento[]): { darf: LinhaExport[]; fgts: LinhaExport[] } {
  const darf: LinhaExport[] = [], fgts: LinhaExport[] = [];
  lancamentos.forEach((item) => {
    const linha: LinhaExport = {
      "CodLancAutom": "",
      "Conta Débito": item.contaDebito,
      "Conta Crédito": item.contaCredito,
      "Data": item.data,
      "Valor": formatarValorAlterdata(item.valor),
      "CodHistórico": "",
      "CompHistórico": item.historico,
      "Centro de custo Débito": "",
      "Centro de custo Crédito": "",
      "Número de Documento": limparNumeroDocumento(item.numDoc),
    };
    (item.aba === "FGTS" ? fgts : darf).push(linha);
  });
  return { darf, fgts };
}
