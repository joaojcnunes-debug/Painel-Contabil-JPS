// Leitura das páginas do PDF no navegador (pdf.js, a mesma biblioteca que o Conciliador já usa).
// Para cada página: texto na ordem do arquivo, texto na ordem visual e os pedaços com posição.
import { paginaDosItens, type ItemPosicao, type Pagina } from "./motor";

type ItemPdf = { str: string; transform?: number[] };

export async function lerPaginasPdf(arquivo: File, aoLerPagina?: (pagina: number, total: number) => void): Promise<Pagina[]> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()) }).promise;
  const paginas: Pagina[] = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      aoLerPagina?.(i, doc.numPages);
      const tc = await (await doc.getPage(i)).getTextContent();
      const itensPdf = tc.items.filter((it) => "str" in it) as ItemPdf[];
      const itens: ItemPosicao[] = itensPdf
        .filter((it) => it.str && it.transform)
        .map((it) => ({ str: it.str, x: it.transform![4], y: it.transform![5] }));
      paginas.push(paginaDosItens(itensPdf.map((it) => it.str), itens));
    }
  } finally {
    await doc.destroy();
  }
  return paginas;
}
