// Leitura e escrita de planilhas no navegador (SheetJS): plano de contas, arquivo do Alterdata e a
// planilha de conferência.
import * as XLSX from "xlsx";
import { conferir, saldosAcumulados } from "./conferencia";
import { formatarData, type Extrato, type Lancamento } from "./modelos";

/** Linhas da primeira aba (.xls inclusive o Excel 4.0 do Alterdata, .xlsx, .csv). */
export function lerPlanilha(dados: ArrayBuffer): unknown[][] {
  const wb = XLSX.read(dados, { cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", raw: true });
}

export function descricaoPadrao(historico: string): string {
  const s = historico.replace(/\b\d[\d./-]*\b/g, " ").replace(/\s+/g, " ").replace(/^[\s\-*]+|[\s\-*]+$/g, "");
  return (s || historico).toLowerCase();
}

export function historicoContabil(l: Lancamento): string {
  return `Vr. ref. ${l.descricao.trim() || descricaoPadrao(l.historico)} conf. extrato`;
}

/** [débito, crédito]. Saída: D contrapartida / C banco. Entrada: D banco / C contrapartida. */
export function contasDoLancamento(l: Lancamento, contaBanco: string): [string, string] {
  return l.valor < 0 ? [l.contrapartida, contaBanco] : [contaBanco, l.contrapartida];
}

const numeroOuTexto = (codigo: string) => (/^\d+$/.test(codigo) ? Number(codigo) : codigo);
const comoData = (d: string) => {
  const [a, m, dia] = d.split("-").map(Number);
  return new Date(a, m - 1, dia);
};

// Layout do "MODELO DE IMPORTAÇÃO ALTERDATA.xls": aba _BE00001, um lançamento por linha,
// contas pelo código reduzido (número), valor sempre positivo.
export const ALTERDATA_CABECALHO = ["CodLancAutom", "Conta Débito", "Conta Crédito", "Data", "Valor", "CodHistórico",
  "CompHistórico", "Centro de custo Débito", "Centro de custo Crédito", "Número de Documento"];

export function gerarAlterdata(ext: Extrato, contaBanco: string): Uint8Array {
  const linhas: unknown[][] = [ALTERDATA_CABECALHO];
  for (const l of ext.lancamentos) {
    const [deb, cred] = contasDoLancamento(l, contaBanco);
    linhas.push(["", deb ? numeroOuTexto(deb) : "", cred ? numeroOuTexto(cred) : "", comoData(l.data),
      Math.abs(l.valor) / 100, "", historicoContabil(l), "", "", ""]);
  }
  const ws = XLSX.utils.aoa_to_sheet(linhas, { cellDates: true, dateNF: "dd/mm/yyyy" });
  for (let r = 1; r < linhas.length; r++) {
    const valor = ws[XLSX.utils.encode_cell({ r, c: 4 })];
    if (valor) valor.z = "0.00";
  }
  ws["!cols"] = [14, 13, 13, 12, 12, 13, 70, 12, 12, 14].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "_BE00001");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), "Plan1"); // o modelo tem essa aba vazia
  return XLSX.write(wb, { bookType: "biff8", type: "array" }) as Uint8Array;
}

/** Planilha de conferência: Resumo + Lançamentos (com débito/crédito e histórico padronizado). */
export function gerarExcelConferencia(
  ext: Extrato, contaBanco: string, extras: { codigoEmpresa?: string; contaBancaria?: string; periodo?: string },
): Uint8Array {
  const res = conferir(ext);
  const reais = (c: number | null) => (c === null ? "" : c / 100);
  const resumo = [
    ["Informação", "Detalhe"],
    ["Empresa", [extras.codigoEmpresa, ext.empresa].filter(Boolean).join(" - ") || "Não informado"],
    ["CNPJ", ext.cnpj || "Não informado"],
    ["Banco / Agência - Conta", extras.contaBancaria || "Não informado"],
    ["Conta contábil do banco", contaBanco || "Não informada"],
    ["Período", extras.periodo || ""],
    ["Saldo inicial", reais(ext.saldoInicial)],
    ["Saldo final", reais(ext.saldoFinal)],
    ["Conferência", res.mensagem],
  ];
  const acumulados = saldosAcumulados(ext);
  const lancs: unknown[][] = [["Data", "Valor", "Saldo acumulado", "Histórico banco", "Conta débito", "Conta crédito",
    "Histórico contábil padronizado"]];
  ext.lancamentos.forEach((l, i) => {
    const [deb, cred] = contasDoLancamento(l, contaBanco);
    lancs.push([formatarData(l.data), l.valor / 100, reais(acumulados[i]), l.historico, deb, cred, historicoContabil(l)]);
  });
  const wb = XLSX.utils.book_new();
  const w1 = XLSX.utils.aoa_to_sheet(resumo);
  w1["!cols"] = [{ wch: 26 }, { wch: 80 }];
  const w2 = XLSX.utils.aoa_to_sheet(lancs);
  w2["!cols"] = [12, 14, 16, 50, 14, 14, 60].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, w1, "Resumo");
  XLSX.utils.book_append_sheet(wb, w2, "Lançamentos");
  return XLSX.write(wb, { bookType: "xlsx", type: "array" }) as Uint8Array;
}

export function baixar(dados: Uint8Array, nome: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([dados as BlobPart], { type: tipo }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nome.replace(/[\\/:*?"<>|]/g, "");
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
