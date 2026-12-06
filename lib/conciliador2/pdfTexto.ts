// Texto de um PDF em linhas, no navegador (pdf.js). O pdf.js devolve pedaços de texto com a posição na
// página; as linhas são montadas pela altura (como o pdfplumber do programa do Windows), da esquerda para
// a direita, para o leitor de extratos (lib/pdf.ts) entender.

export type ItemTexto = { str: string; transform: number[]; width: number; height: number };

const TOLERANCIA_Y = 3; // pontos: pedaços nessa faixa de altura são a mesma linha (igual ao pdfplumber)
const ESPACO_X = 2; // pontos: distância a partir da qual dois pedaços da mesma linha ganham um espaço

/** Itens de texto de uma página -> linhas, de cima para baixo. */
export function linhasDaPagina(itens: ItemTexto[]): string[] {
  const uteis = itens.filter((i) => i.str.trim());
  const ordenados = [...uteis].sort((a, b) => b.transform[5] - a.transform[5] || a.transform[4] - b.transform[4]);
  const linhas: { y: number; itens: ItemTexto[] }[] = [];
  for (const it of ordenados) {
    const y = it.transform[5];
    const linha = linhas.find((l) => Math.abs(l.y - y) <= TOLERANCIA_Y);
    if (linha) linha.itens.push(it);
    else linhas.push({ y, itens: [it] });
  }
  return linhas
    .sort((a, b) => b.y - a.y)
    .map(({ itens: lin }) => {
      lin.sort((a, b) => a.transform[4] - b.transform[4]);
      let texto = "";
      let fim = -Infinity;
      for (const it of lin) {
        const x = it.transform[4];
        if (texto && x - fim > ESPACO_X) texto += " ";
        texto += it.str;
        fim = x + it.width;
      }
      return texto.replace(/\s+/g, " ").trim();
    })
    .filter(Boolean);
}

/** Texto do PDF inteiro (uma linha do extrato por linha de texto). Só no navegador. */
export async function textoDoPdf(dados: ArrayBuffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  // cópia: o pdf.js transfere o buffer para o worker, e o original ainda é usado pelo OCR se o PDF for escaneado
  const doc = await pdfjs.getDocument({ data: new Uint8Array(dados.slice(0)) }).promise;
  const paginas: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const conteudo = await (await doc.getPage(n)).getTextContent();
    const itens = conteudo.items.filter((i) => "str" in i) as ItemTexto[];
    paginas.push(linhasDaPagina(itens).join("\n"));
  }
  await doc.destroy();
  return paginas.join("\n");
}
