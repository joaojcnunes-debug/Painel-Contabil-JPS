// Exportar o plano de contas e as regras para Excel (só o administrador vê os botões).
// A planilha do plano usa os mesmos nomes de coluna que o "Atualizar pela planilha" lê: dá para importar de volta.
import * as XLSX from "xlsx";
import type { Conta } from "./plano";
import type { Regra, Sentido, TipoRegra } from "./regras";

const NOME_TIPO: Record<TipoRegra, string> = {
  contem: "Contém", comeca: "Começa com", termina: "Termina com", todas: "Todas as palavras", alguma: "Qualquer um", igual: "Igual",
};
const NOME_SENTIDO: Record<Sentido, string> = { saida: "Saída", entrada: "Entrada", ambos: "Ambos" };
const NOME_PRIORIDADE: Record<number, string> = { 1: "Alta", 0: "Normal", [-1]: "Baixa" };

function planilha(nome: string, linhas: unknown[][], larguras: number[]): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(linhas);
  ws["!cols"] = larguras.map((wch) => ({ wch }));
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: 0, c: larguras.length - 1 } }) };
  XLSX.utils.book_append_sheet(wb, ws, nome);
  return XLSX.write(wb, { bookType: "xlsx", type: "array" }) as Uint8Array;
}

/** Plano de contas: Reduzido, Classificação, Nome, Tipo (Analítica/Sintética), em ordem de classificação. */
export function excelPlano(contas: Conta[]): Uint8Array {
  const ordem = [...contas].sort((a, b) =>
    (a.classificacao || "~").localeCompare(b.classificacao || "~", "pt-BR", { numeric: true })
    || a.codigo.localeCompare(b.codigo, "pt-BR", { numeric: true }));
  return planilha("Plano de contas", [
    ["Reduzido", "Classificação", "Nome", "Tipo"],
    ...ordem.map((c) => [c.codigo, c.classificacao, c.nome, c.analitica ? "Analítica" : "Sintética"]),
  ], [12, 20, 60, 12]);
}

/** Regras com todas as condições, o nome da conta e da empresa (para conferir ou guardar). */
export function excelRegras(
  regras: Regra[], nomeConta: (codigo: string) => string, nomeEmpresa: (id: string) => string, nomeContaBancaria: (chave: string) => string,
): Uint8Array {
  const reais = (c: number | null | undefined) => (c == null ? "" : c / 100);
  return planilha("Regras", [
    ["Histórico (padrão)", "Tipo", "Sentido", "Conta", "Nome da conta", "Descrição", "Empresa", "Exceto se tiver",
      "Valor mínimo", "Valor máximo", "Só na conta bancária", "Prioridade", "Situação", "Observação", "Usos"],
    ...regras.map((r) => [
      r.padrao, NOME_TIPO[r.tipo] ?? r.tipo, NOME_SENTIDO[r.sentido] ?? r.sentido, r.conta, nomeConta(r.conta), r.descricao,
      r.empresaId ? nomeEmpresa(r.empresaId) : "Todas as empresas", (r.excecao ?? "").split(";").join("; "),
      reais(r.valorMin), reais(r.valorMax), r.contaBancaria ? nomeContaBancaria(r.contaBancaria) : "",
      NOME_PRIORIDADE[r.prioridade ?? 0] ?? "Normal", r.ativa === false ? "Pausada" : "Ativa", r.observacao ?? "", r.usos,
    ]),
  ], [50, 16, 10, 10, 36, 40, 34, 24, 13, 13, 22, 11, 10, 30, 7]);
}

/** Nome de arquivo com a data de hoje: "Plano de contas - JSP Contábil - 2026-12-06.xlsx" */
export function nomeArquivo(oQue: string, escritorio?: string): string {
  const d = new Date();
  const hoje = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${[oQue, escritorio, hoje].filter(Boolean).join(" - ")}.xlsx`;
}
