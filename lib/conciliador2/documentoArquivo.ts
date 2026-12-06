// Texto de um documento (PDF com texto, PDF escaneado ou foto), lido no próprio navegador: o arquivo não sai do
// computador. Só no navegador (pdf.js e Tesseract).
import { temTexto } from "./pdf";
import { textoDoPdf } from "./pdfTexto";
import { textoOcrDaImagem, textoOcrDoPdf } from "./ocrTexto";

export async function textoDoDocumento(f: File, progresso: (t: string) => void): Promise<string> {
  const bytes = await f.arrayBuffer();
  const ehPdf = new TextDecoder("latin1").decode(bytes.slice(0, 5)) === "%PDF-";
  if (ehPdf) {
    const texto = await textoDoPdf(bytes);
    if (temTexto(texto)) return texto;
    return textoOcrDoPdf(bytes, 3, progresso); // escaneado
  }
  if (/^image\//.test(f.type) || /\.(jpe?g|png|webp|bmp|tiff?)$/i.test(f.name)) return textoOcrDaImagem(f, progresso);
  throw new Error(`${f.name}: leio documentos em PDF ou imagem (JPG, PNG).`);
}
