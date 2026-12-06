// Análise das regras com os lançamentos já gerados para o Alterdata (conc_movimentos): quantos cada regra
// classificaria hoje, qual regra vence quando mais de uma serve, e o que mudaria com uma regra nova ou editada.
// Tudo calculado no navegador; nada é gravado.
import { novoLancamento, normalizarHistorico, type Lancamento } from "./modelos";
import { casa, encontrar, type Regra } from "./regras";

/** Lançamento importado com o que a regra precisa saber: empresa e conta bancária (chave). */
export type Amostra = { l: Lancamento; chave: string; contrapartida: string; empresaId: string | null; contaBancaria: string };

export function montarAmostras(
  movs: { data: string; valor: number; historico: string; contrapartida: string; contaBancariaId: string | null }[],
  contas: { id: string; chave: string; empresaId: string | null }[],
): Amostra[] {
  const porId = new Map(contas.map((c) => [c.id, c]));
  return movs.map((m) => {
    const cb = m.contaBancariaId ? porId.get(m.contaBancariaId) : undefined;
    return { l: novoLancamento(m.data, m.historico, m.valor), chave: normalizarHistorico(m.historico),
      contrapartida: m.contrapartida, empresaId: cb?.empresaId ?? null, contaBancaria: cb?.chave ?? "" };
  });
}

/** Quantos lançamentos importados cada regra venceria hoje (chave = id da regra). */
export function vitorias(regras: Regra[], amostras: Amostra[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const a of amostras) {
    const r = encontrar(regras, a.l, a.empresaId, a.contaBancaria);
    if (r?.id) n.set(r.id, (n.get(r.id) ?? 0) + 1);
  }
  return n;
}

export type ResultadoTeste = {
  analisados: number;
  pega: number; // a regra serve (texto, sentido, valor, conta, empresa)
  vence: number; // e é a escolhida (nenhuma outra vence)
  perdePara: { regra: Regra; n: number }[]; // quando serve mas outra vence
  tira: { regra: Regra; n: number }[]; // regras que deixariam de classificar lançamentos por causa desta
  mudaConta: number; // das que venceria, quantas iriam para outra conta que a usada na importação
  exemplos: { a: Amostra; antes: string; depois: string }[]; // até 8 em que a conta mudaria (ou que ela venceria)
};

/** O que acontece com a regra `teste` (nova ou editada; `id` = a que está sendo editada) entre as regras atuais. */
export function testarRegra(teste: Regra, regras: Regra[], amostras: Amostra[]): ResultadoTeste {
  const outras = regras.filter((r) => !teste.id || r.id !== teste.id);
  const comTeste = [...outras, teste];
  const perde = new Map<Regra, number>();
  const tira = new Map<Regra, number>();
  let pega = 0, vence = 0, mudaConta = 0;
  const exemplosMuda: ResultadoTeste["exemplos"] = [];
  const exemplosIguais: ResultadoTeste["exemplos"] = [];
  for (const a of amostras) {
    const serve = (!teste.empresaId || teste.empresaId === a.empresaId) && casa(teste, a.chave, a.l.valor, a.contaBancaria);
    if (!serve) continue;
    pega += 1;
    const venc = encontrar(comTeste, a.l, a.empresaId, a.contaBancaria);
    if (venc !== teste) { if (venc) perde.set(venc, (perde.get(venc) ?? 0) + 1); continue; }
    vence += 1;
    const antes = encontrar(outras, a.l, a.empresaId, a.contaBancaria);
    if (antes && antes !== teste) tira.set(antes, (tira.get(antes) ?? 0) + 1);
    const ex = { a, antes: a.contrapartida, depois: teste.conta };
    if (a.contrapartida && a.contrapartida !== teste.conta) {
      mudaConta += 1;
      if (exemplosMuda.length < 8) exemplosMuda.push(ex);
    } else if (exemplosIguais.length < 8) exemplosIguais.push(ex);
  }
  const lista = (m: Map<Regra, number>) => [...m].map(([regra, n]) => ({ regra, n })).sort((x, y) => y.n - x.n);
  return { analisados: amostras.length, pega, vence, perdePara: lista(perde), tira: lista(tira), mudaConta,
    exemplos: [...exemplosMuda, ...exemplosIguais].slice(0, 8) };
}
