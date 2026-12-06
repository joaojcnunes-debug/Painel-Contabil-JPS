// Planilha de importação do Alterdata (.xlsx): mesmas colunas, ordem, abas e formatos da referência.
import * as XLSX from "xlsx";
import { COLUNAS_EXPORT, LARGURAS_EXPORT, linhasExportacao, parseValorBr, type Lancamento } from "./motor";

const FORMATO_REAIS = "0.00"; // número simples, sem separador de milhar (o Alterdata importa assim)

/** Monta a planilha (abas DARF_DAS e FGTS; aba sem linhas não é criada). */
export function montarPlanilha(lancamentos: Lancamento[]) {
  const { darf, fgts } = linhasExportacao(lancamentos);
  const wb = XLSX.utils.book_new();
  const adicionarAba = (rows: typeof darf, nome: string) => {
    if (!rows.length) return;
    const ws = XLSX.utils.json_to_sheet(rows, { header: [...COLUNAS_EXPORT] });
    // Coluna Valor como número (0.00, sem separador de milhar), não como texto
    const col = XLSX.utils.encode_col(COLUNAS_EXPORT.indexOf("Valor"));
    rows.forEach((_, i) => {
      const cel = ws[`${col}${i + 2}`];
      if (!cel || cel.v === "" || cel.v == null) return;
      ws[`${col}${i + 2}`] = { t: "n", v: parseValorBr(cel.v), z: FORMATO_REAIS };
    });
    ws["!cols"] = LARGURAS_EXPORT.map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, ws, nome);
  };
  adicionarAba(darf, "DARF_DAS");
  adicionarAba(fgts, "FGTS");
  return { wb, qtdDarf: darf.length, qtdFgts: fgts.length };
}

/** Gera e baixa o arquivo no navegador. */
export function baixarPlanilha(lancamentos: Lancamento[], nomeFinal: string) {
  const { wb, qtdDarf, qtdFgts } = montarPlanilha(lancamentos);
  XLSX.writeFile(wb, nomeFinal);
  return { qtdDarf, qtdFgts };
}
