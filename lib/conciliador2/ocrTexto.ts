// PDF escaneado: OCR no próprio navegador (Tesseract, em WebAssembly). A imagem do extrato não sai do
// computador; só o "dicionário" de português é baixado uma vez. As palavras reconhecidas são remontadas em
// linhas pela altura na página (como no OCR do Windows do programa desktop) para o leitor de extratos.

import { formatarData, formatarValor, type Extrato } from "./modelos";
import { lerTextoExtrato } from "./pdf";

export type Palavra ={ text: string; bbox: { x0: number; y0: number; x1: number; y1: number } };

/** Palavras com posição -> linhas, de cima para baixo e da esquerda para a direita. */
export function linhasDasPalavras(palavras: Palavra[]): string[] {
  const uteis = palavras.filter((p) => p.text.trim());
  if (!uteis.length) return [];
  const alturas = uteis.map((p) => p.bbox.y1 - p.bbox.y0).sort((a, b) => a - b);
  const tolerancia = alturas[Math.floor(alturas.length / 2)] * 0.6;
  const centro = (p: Palavra) => (p.bbox.y0 + p.bbox.y1) / 2;
  const linhas: Palavra[][] = [];
  for (const p of [...uteis].sort((a, b) => centro(a) - centro(b))) {
    const ultima = linhas.at(-1);
    const media = ultima ? ultima.reduce((s, x) => s + centro(x), 0) / ultima.length : 0;
    if (ultima && Math.abs(centro(p) - media) <= tolerancia) ultima.push(p);
    else linhas.push([p]);
  }
  return linhas.map((l) => corrigir(l.sort((a, b) => a.bbox.x0 - b.bbox.x0).map((p) => p.text).join(" ")));
}

/** Erros típicos do OCR nos valores (medidos no extrato escaneado da Caixa):
 *  - espaço depois da vírgula decimal: '566, 00';
 *  - travessão entre o valor e o saldo ('3.031,34 D — 55.634,94 C'): sem tirar, o saldo vira o valor;
 *  - a letra C (crédito) lida como '€', '(' ou 'E' depois do valor.
 *  (Ponto seguido de espaço não é juntado: na Caixa o CPF mascarado '.253.' fica logo antes do valor.) */
export function corrigir(linha: string): string {
  return linha
    .replace(/[—–]/g, " ")
    .replace(/(\d),\s+(\d{2})\b/g, "$1,$2")
    .replace(/(\d,\d{2})\s*(?:[€(]|E(?=\s|$))/g, "$1 C")
    .replace(/\s+/g, " ")
    .trim();
}

/** OCR em extrato com saldo em cada linha (Caixa): o valor de uma linha tem de ser a diferença entre o saldo
 *  dela e o da anterior. Quando o saldo da linha é confirmado pela linha seguinte, o valor lido errado
 *  ('556,00' em vez de '566,00') é trocado pela diferença; quando o valor ficou ilegível ('8DO,00') e o
 *  número lido como valor é o saldo, ele vira o saldo. Devolve as correções, para avisar quem confere. */
export function corrigirValoresPeloSaldo(ext: Extrato): string[] {
  const lancs = ext.lancamentos;
  // só em extrato que traz o saldo na maioria das linhas (na Caixa, todas menos as ilegíveis)
  if (!lancs.length || lancs.filter((l) => l.saldo !== null).length < 0.7 * lancs.length) return [];
  // sem saldo na linha: o número lido como valor era o saldo (o valor ficou ilegível)
  const saldos = lancs.map((l) => l.saldo ?? Math.abs(l.valor));
  const antes = (i: number) => (i === 0 ? ext.saldoInicial : saldos[i - 1]);
  // saldo confiável: bate com o próprio valor ou com a linha seguinte (sempre com o que foi LIDO, para um
  // saldo errado não "confirmar" outro em cadeia)
  const confiavel = saldos.map((s, i) => {
    const anterior = antes(i);
    const proprio = anterior !== null && s - anterior === lancs[i].valor;
    const seguinte = i + 1 < lancs.length ? saldos[i + 1] - s === lancs[i + 1].valor : ext.saldoFinal === s;
    return proprio || seguinte;
  });
  const correcoes: string[] = [];
  lancs.forEach((l, i) => {
    const anterior = antes(i);
    const anteriorOk = i === 0 ? ext.saldoInicial !== null : confiavel[i - 1];
    if (anterior === null || !anteriorOk || !confiavel[i]) return;
    const esperado = saldos[i] - anterior;
    if (esperado === 0 || (esperado === l.valor && l.saldo !== null)) return;
    correcoes.push(`${formatarData(l.data)} ${l.historico.slice(0, 40)}: lido ${formatarValor(l.valor)}, ` +
      `corrigido para ${formatarValor(esperado)}`);
    l.valor = esperado;
    l.saldo = saldos[i];
  });
  return correcoes;
}

/** Texto do OCR -> extrato, com os valores conferidos pelo saldo de cada linha (ver acima). */
export function lerExtratoEscaneado(texto: string): Extrato {
  const ext = lerTextoExtrato(texto);
  const correcoes = corrigirValoresPeloSaldo(ext);
  if (correcoes.length) {
    ext.avisos.push(`PDF escaneado: ${correcoes.length} valor(es) lido(s) errado(s) pelo OCR foram corrigidos pelo ` +
      `saldo da linha (confira no PDF): ${correcoes.join("; ")}.`);
  }
  return ext;
}

// Escalas de renderização das páginas (1 = 72 dpi). Se o saldo não fechar, tenta a próxima: o OCR erra
// dígitos diferentes em cada resolução.
export const ESCALAS = [3, 2.5, 3.5];

type Progresso = (texto: string) => void;

/** Texto do PDF escaneado por OCR, numa escala. Só no navegador. */
export async function textoOcrDoPdf(dados: ArrayBuffer, escala: number, progresso?: Progresso): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const { createWorker } = await import("tesseract.js");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(dados.slice(0)) }).promise;
  progresso?.("Preparando o reconhecimento de texto (na primeira vez baixa o português, ~15 MB)…");
  const worker = await createWorker("por");
  try {
    const paginas: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      progresso?.(`Lendo a página ${n} de ${doc.numPages} (PDF escaneado)…`);
      const pagina = await doc.getPage(n);
      const vista = pagina.getViewport({ scale: escala });
      const tela = document.createElement("canvas");
      tela.width = Math.ceil(vista.width);
      tela.height = Math.ceil(vista.height);
      await pagina.render({ canvasContext: tela.getContext("2d")!, viewport: vista }).promise;
      const { data } = await worker.recognize(tela, {}, { blocks: true });
      paginas.push(linhasDasPalavras(palavrasDoResultado(data)).join("\n"));
    }
    return paginas.join("\n");
  } finally {
    await worker.terminate();
    await doc.destroy();
  }
}

/** Texto de uma imagem (foto ou digitalização de documento) por OCR. Só no navegador. */
export async function textoOcrDaImagem(imagem: Blob, progresso?: Progresso): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  progresso?.("Preparando o reconhecimento de texto (na primeira vez baixa o português, ~15 MB)…");
  const worker = await createWorker("por");
  try {
    progresso?.("Lendo a imagem…");
    const { data } = await worker.recognize(imagem, {}, { blocks: true });
    return linhasDasPalavras(palavrasDoResultado(data)).join("\n");
  } finally {
    await worker.terminate();
  }
}

/** As palavras com posição que o Tesseract devolve dentro de blocos > parágrafos > linhas. */
export function palavrasDoResultado(data: { blocks?: unknown }): Palavra[] {
  type Bloco = { paragraphs: { lines: { words: Palavra[] }[] }[] };
  return ((data.blocks ?? []) as Bloco[]).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)));
}
