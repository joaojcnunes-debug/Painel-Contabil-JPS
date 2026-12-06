// Aviso quando o NOME do arquivo diz um mês e os lançamentos dentro dele são de outro (ex.: "Extrato 01-2026.ofx" com
// os lançamentos de dezembro/2025 — o banco exportou o mês errado ou o arquivo foi salvo com o nome trocado). Conciliar
// esse arquivo como se fosse o mês do nome leva lançamentos de outro mês para o Alterdata.

const MESES = ["janeiro", "fevereiro", "marco", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

type MesAno = { mes: number; ano: number }; // mes 1-12

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Mês e ano que o nome do arquivo indica: "01-2026", "01.2026", "01_2026", "2026-01", "012026", "jan 2026",
 *  "janeiro de 2026". Sem ano junto, ou mais de um mês diferente no nome, não arrisca: null. */
export function mesDoNome(nomeArquivo: string): MesAno | null {
  // data completa no nome ("Extrato_..._09-03-2026", "2026-03-09") é o dia em que o arquivo foi baixado, não o mês
  // do extrato: sai antes de procurar o mês
  const nome = semAcento(nomeArquivo.replace(/\.[a-z0-9]{2,4}$/i, ""))
    .replace(/(?<!\d)\d{1,2}[-._/]\d{1,2}[-._/]\d{4}(?!\d)/g, " ")
    .replace(/(?<!\d)\d{4}[-._/]\d{1,2}[-._/]\d{1,2}(?!\d)/g, " ");
  const achados: MesAno[] = [];
  const ok = (mes: number, ano: number) => mes >= 1 && mes <= 12 && ano >= 2000 && ano <= 2099;
  for (const m of nome.matchAll(/(?<!\d)(\d{1,2})[-._/ ](\d{4})(?!\d)/g)) if (ok(+m[1], +m[2])) achados.push({ mes: +m[1], ano: +m[2] });
  for (const m of nome.matchAll(/(?<!\d)(\d{4})[-._/ ](\d{1,2})(?![\d])/g)) if (ok(+m[2], +m[1])) achados.push({ mes: +m[2], ano: +m[1] });
  for (const m of nome.matchAll(/(?<!\d)(\d{2})(\d{4})(?!\d)/g)) if (ok(+m[1], +m[2])) achados.push({ mes: +m[1], ano: +m[2] });
  for (const m of nome.matchAll(/(?<!\d)(\d{4})(\d{2})(?!\d)/g)) if (ok(+m[2], +m[1])) achados.push({ mes: +m[2], ano: +m[1] });
  for (const m of nome.matchAll(/\b([a-z]{3,9})\.?\s*(?:de\s*)?[-._/ ]?\s*(\d{4})(?!\d)/g)) {
    const i = MESES.findIndex((n) => n === m[1] || (m[1].length === 3 && n.startsWith(m[1])));
    if (i >= 0 && ok(i + 1, +m[2])) achados.push({ mes: i + 1, ano: +m[2] });
  }
  const unicos = [...new Map(achados.map((a) => [`${a.ano}-${a.mes}`, a])).values()];
  return unicos.length === 1 ? unicos[0] : null;
}

const rotulo = (m: MesAno) => `${NOMES_MES[m.mes - 1]}/${m.ano}`;
const br = (iso: string) => iso.split("-").reverse().join("/");

/** Aviso (ou null): o nome indica um mês, mas nenhum lançamento é desse mês. Datas em "AAAA-MM-DD". */
export function avisoMesDoNome(nomeArquivo: string, datas: string[]): string | null {
  const doNome = mesDoNome(nomeArquivo);
  const validas = datas.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (!doNome || !validas.length) return null;
  const chave = `${doNome.ano}-${String(doNome.mes).padStart(2, "0")}`;
  if (validas.some((d) => d.startsWith(chave))) return null;
  // o mês que mais aparece nos lançamentos
  const conta = new Map<string, number>();
  for (const d of validas) conta.set(d.slice(0, 7), (conta.get(d.slice(0, 7)) ?? 0) + 1);
  const [mais] = [...conta.entries()].sort((a, b) => b[1] - a[1])[0];
  const real = { ano: +mais.slice(0, 4), mes: +mais.slice(5, 7) };
  return `ATENÇÃO, arquivo de outro mês: o nome diz ${rotulo(doNome)}, mas os lançamentos dele são de ${rotulo(real)} ` +
    `(de ${br(validas[0])} a ${br(validas.at(-1)!)}). Provavelmente o banco exportou o período errado ou o arquivo foi ` +
    `salvo com o nome trocado. Confira antes de gerar o Alterdata: importar este arquivo como ${rotulo(doNome)} leva ` +
    `lançamentos de outro mês (e pode duplicar os que já foram importados).`;
}
