// Conferência: saldo inicial + lançamentos = saldo final, e saldo linha a linha.
import { formatarValor, type Extrato } from "./modelos";

export type Resultado = { ok: boolean; mensagem: string; divergentes: Set<number> };

export function saldosAcumulados(ext: Extrato): (number | null)[] {
  if (ext.saldoInicial === null) return ext.lancamentos.map(() => null);
  let saldo = ext.saldoInicial;
  return ext.lancamentos.map((l) => (saldo += l.valor));
}

export function conferir(ext: Extrato): Resultado {
  const f = formatarValor;
  if (!ext.lancamentos.length) return { ok: false, mensagem: "Nenhum lançamento.", divergentes: new Set() };
  const soma = ext.lancamentos.reduce((s, l) => s + l.valor, 0);
  const { saldoInicial: ini, saldoFinal: fim } = ext;
  if (ini === null && fim !== null) {
    return { ok: false, divergentes: new Set(), mensagem:
      `Saldo NÃO conferido: informe o saldo inicial do extrato (pelos lançamentos, deveria ser ${f(fim - soma)}).` };
  }
  if (ini !== null && fim === null) {
    return { ok: false, divergentes: new Set(), mensagem:
      `Saldo NÃO conferido: informe o saldo final do extrato (pelos lançamentos, deveria ser ${f(ini + soma)}).` };
  }
  if (ini === null || fim === null) {
    return { ok: false, divergentes: new Set(), mensagem:
      `Saldo NÃO conferido: informe o saldo inicial e o final do extrato (soma do período: ${f(soma)}).` };
  }
  const acumulados = saldosAcumulados(ext);
  const divergentes = new Set(
    ext.lancamentos.flatMap((l, i) => (l.saldo !== null && acumulados[i] !== l.saldo ? [i] : [])),
  );
  const diferenca = ini + soma - fim;
  if (diferenca !== 0) {
    return { ok: false, divergentes, mensagem:
      `Saldo NÃO confere: inicial ${f(ini)} + lançamentos ${f(soma)} = ${f(ini + soma)}, mas o extrato diz ` +
      `${f(fim)} (diferença ${f(diferenca)}).` };
  }
  if (divergentes.size) {
    return { ok: false, divergentes, mensagem:
      `Saldo final confere, mas ${divergentes.size} linha(s) com saldo diário divergente.` };
  }
  return { ok: true, divergentes, mensagem: `Saldo confere: ${f(ini)} + ${f(soma)} = ${f(fim)}.` };
}
