// Leitura de OFX 1.x (SGML, tags sem fechamento) e 2.x (XML). Mesmas regras do programa do Windows.
import { formatarValor, limparHistorico, novoExtrato, novoLancamento, parseData, parseValor, type Extrato } from "./modelos";

/** Começo do aviso "saldo do OFX é de depois do período": a tela o esconde quando os dois saldos já foram informados. */
export const AVISO_SALDO_OFX_FORA = "O saldo que veio no arquivo OFX";

function tag(bloco: string, nome: string): string | null {
  // OFX 1.x não fecha as tags: o valor vai até o próximo '<' ou fim de linha
  const m = bloco.match(new RegExp(`<${nome}>\\s*([^<\\r\\n]*)`, "i"));
  return m ? m[1].trim() : null;
}

export function ehOfx(texto: string): boolean {
  const t = texto.trimStart().slice(0, 300).toUpperCase();
  return t.startsWith("OFXHEADER") || t.includes("<OFX>");
}

export function lerOfx(texto: string): Extrato {
  const ext = novoExtrato();
  ext.banco = tag(texto, "BANKID") ?? tag(texto, "ORG") ?? "";
  const agencia = tag(texto, "BRANCHID") ?? "";
  const conta = tag(texto, "ACCTID") ?? "";
  ext.conta = [agencia, conta].filter(Boolean).join("/");
  ext.periodoInicio = parseData(tag(texto, "DTSTART")) ?? undefined;
  ext.periodoFim = parseData(tag(texto, "DTEND")) ?? undefined;

  const blocos = texto.match(/<STMTTRN>[\s\S]*?(?=<\/STMTTRN>|<STMTTRN>|<\/BANKTRANLIST>)/gi) ?? [];
  for (const bloco of blocos) {
    const valor = parseValor(tag(bloco, "TRNAMT"));
    const data = parseData(tag(bloco, "DTPOSTED"));
    if (valor === null || data === null) continue;
    const memo = tag(bloco, "MEMO") ?? "";
    const nome = tag(bloco, "NAME") ?? "";
    const hist = !nome || memo.toUpperCase().includes(nome.toUpperCase()) ? memo : `${memo} ${nome}`.trim();
    const l = novoLancamento(data, limparHistorico(hist || nome), valor);
    l.fitid = tag(bloco, "FITID") ?? undefined;
    ext.lancamentos.push(l);
  }
  ext.lancamentos.sort((a, b) => a.data.localeCompare(b.data));

  const ledger = texto.match(/<LEDGERBAL>([\s\S]*?)(?:<\/LEDGERBAL>|<AVAILBAL>|$)/i);
  const saldo = ledger ? parseValor(tag(ledger[1], "BALAMT")) : null;
  const dataSaldo = ledger ? parseData(tag(ledger[1], "DTASOF")) : null;
  const fim = ext.periodoFim ?? ext.lancamentos.at(-1)?.data ?? null;
  if (saldo === null) {
    ext.avisos.push("O OFX não traz o saldo; informe o saldo inicial e o final para conferir.");
  } else if (dataSaldo && fim && dataSaldo > fim) {
    // o banco manda o saldo do dia em que o arquivo foi baixado, não o do fim do período (Itaú)
    ext.avisos.push(
      `${AVISO_SALDO_OFX_FORA} (${formatarValor(saldo)}) é do dia ${dataSaldo.split("-").reverse().join("/")}, ` +
        "depois do fim do extrato, e por isso não serve para conferir. " +
        "Informe o saldo inicial e o final do período (estão no PDF do extrato).",
    );
  } else {
    // o saldo inicial não é deduzido do final: assim a conferência sempre fecharia
    ext.saldoFinal = saldo;
  }
  return ext;
}
