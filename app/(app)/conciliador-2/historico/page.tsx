"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { dados, type ConciliacaoResumo, type ContaBancaria, type Empresa, type Importacao } from "@/lib/conciliador2/dados";
import { formatarData, formatarValor, impressoes, novoExtrato, novoLancamento } from "@/lib/conciliador2/modelos";
import { baixar, gerarAlterdata } from "@/lib/conciliador2/planilhas";
import { useSessao } from "@/components/conciliador2/Acesso";
import {
  conferirMover, conferirMoverArquivo, moverArquivo, moverConciliacao, type ConferenciaMover,
} from "@/lib/conciliador2/dados/escritorio";

const dataHora = (iso: string) => (iso ? new Date(iso).toLocaleString("pt-BR") : "");
const mesAno = (aaaaMm: string) => `${aaaaMm.slice(5, 7)}/${aaaaMm.slice(0, 4)}`;
const contem = (texto: string, busca: string) => !busca || texto.toLowerCase().includes(busca.toLowerCase());
type Filtro = { empresa: string; mes: string; situacao: string; busca: string };
const SEM_FILTRO: Filtro = { empresa: "", mes: "", situacao: "", busca: "" };
type Escritorio = { id: string; nome: string };
/** O que entra numa ação em massa: id, nome para mensagens e empresa (para o resumo) */
type Item = { id: string; nome: string; empresa: string };

// Seleção com caixas: marcar uma, um intervalo (Shift) ou todas as visíveis; some o que deixou de existir
function useSelecao(todos: string[], visiveis: string[]) {
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [ultima, setUltima] = useState<number | null>(null);
  const chave = todos.join(",");
  useEffect(() => { setMarcadas((m) => new Set([...m].filter((id) => todos.includes(id)))); }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  const marcadasVisiveis = visiveis.filter((id) => marcadas.has(id)).length;
  return {
    marcadas, setMarcadas, marcadasVisiveis,
    marcar(i: number, shift: boolean) {
      const ligar = !marcadas.has(visiveis[i]);
      const novo = new Set(marcadas);
      const [de, ate] = shift && ultima !== null ? [Math.min(ultima, i), Math.max(ultima, i)] : [i, i];
      for (let k = de; k <= ate && k < visiveis.length; k++) { if (ligar) novo.add(visiveis[k]); else novo.delete(visiveis[k]); }
      setMarcadas(novo);
      setUltima(i);
    },
    marcarTodas(ligar: boolean) {
      const novo = new Set(marcadas);
      visiveis.forEach((id) => (ligar ? novo.add(id) : novo.delete(id)));
      setMarcadas(novo);
    },
  };
}
type Selecao = ReturnType<typeof useSelecao>;

function CaixaTodas({ sel, total, desabilitada }: { sel: Selecao; total: number; desabilitada: boolean }) {
  return (
    <input type="checkbox" aria-label="Selecionar todas as da lista" disabled={!total || desabilitada}
      checked={total > 0 && sel.marcadasVisiveis === total}
      ref={(el) => { if (el) el.indeterminate = sel.marcadasVisiveis > 0 && sel.marcadasVisiveis < total; }}
      onChange={(e) => sel.marcarTodas(e.target.checked)} />
  );
}

function CaixaLinha({ sel, id, i, nome, desabilitada }: { sel: Selecao; id: string; i: number; nome: string; desabilitada: boolean }) {
  return (
    <td className="px-2 py-1" onClick={(e) => { e.stopPropagation(); if (!desabilitada) sel.marcar(i, e.shiftKey); }}>
      <input type="checkbox" aria-label={`Selecionar ${nome}`} checked={sel.marcadas.has(id)} disabled={desabilitada}
        readOnly className="pointer-events-none" />
    </td>
  );
}

function EscolherDestino({ outros, rotulo, aoEscolher, className = "" }: {
  outros: Escritorio[]; rotulo: string; aoEscolher: (id: string) => void; className?: string;
}) {
  if (!outros.length) return null;
  return (
    <select className={`campo py-1 ${className}`} value="" aria-label={rotulo} title="Salvou no escritório errado? Mova para o certo"
      onChange={(e) => { if (e.target.value) aoEscolher(e.target.value); }}>
      <option value="">{rotulo}</option>
      {outros.map((x) => <option key={x.id} value={x.id}>para {x.nome}</option>)}
    </select>
  );
}

function BarraAcoes({ sel, progresso, palavra, children }: {
  sel: Selecao; progresso: string; palavra: string; children: React.ReactNode;
}) {
  if (!sel.marcadas.size && !progresso) return null;
  const fora = sel.marcadas.size - sel.marcadasVisiveis;
  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded border border-[var(--azul)] bg-blue-50 px-3 py-2">
      {progresso ? <span className="font-semibold">{progresso}</span> : (
        <>
          <span className="font-semibold">
            {sel.marcadas.size} {palavra}
            {fora > 0 && <span className="font-normal text-slate-600"> ({fora} fora do filtro)</span>}
          </span>
          {children}
          <button className="botao ml-auto" onClick={() => sel.setMarcadas(new Set())}>Limpar seleção</button>
        </>
      )}
    </div>
  );
}

function Filtros({ filtro, setFiltro, empresas, meses, situacoes, placeholder, visiveis, total }: {
  filtro: Filtro; setFiltro: (f: Filtro) => void; empresas: string[]; meses: string[];
  situacoes: [string, string][]; placeholder: string; visiveis: number; total: number;
}) {
  if (!total) return null;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label><span className="rotulo">Empresa</span>
        <select className="campo max-w-xs" value={filtro.empresa} onChange={(e) => setFiltro({ ...filtro, empresa: e.target.value })}>
          <option value="">Todas ({empresas.length})</option>
          {empresas.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <label><span className="rotulo">Mês do extrato</span>
        <select className="campo" value={filtro.mes} onChange={(e) => setFiltro({ ...filtro, mes: e.target.value })}>
          <option value="">Todos</option>
          {meses.map((m) => <option key={m} value={m}>{mesAno(m)}</option>)}
        </select>
      </label>
      <label><span className="rotulo">Situação</span>
        <select className="campo" value={filtro.situacao} onChange={(e) => setFiltro({ ...filtro, situacao: e.target.value })}>
          <option value="">Todas</option>
          {situacoes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </label>
      <label><span className="rotulo">Buscar</span>
        <input className="campo" placeholder={placeholder} value={filtro.busca} onChange={(e) => setFiltro({ ...filtro, busca: e.target.value })} />
      </label>
      {(filtro.empresa || filtro.mes || filtro.situacao || filtro.busca) && (
        <button className="botao" onClick={() => setFiltro(SEM_FILTRO)}>Limpar filtros</button>
      )}
      <span className="ml-auto text-sm text-slate-500">{visiveis} de {total}</span>
    </div>
  );
}

// ---- formatação compacta das tabelas
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Mês inteiro vira "abr/2026"; senão "01/04/26 a 15/04/26" */
function periodoCurto(ini: string | null, fim: string | null) {
  if (!ini || !fim) return [formatarData(ini), formatarData(fim)].filter(Boolean).join(" a ") || "—";
  const [a, m] = ini.split("-").map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  if (ini.endsWith("-01") && fim === `${ini.slice(0, 8)}${String(ultimo).padStart(2, "0")}`) return `${MESES[m - 1]}/${a}`;
  const curta = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
  return `${curta(ini)} a ${curta(fim)}`;
}
function DataHora({ iso }: { iso: string }) {
  if (!iso) return <>—</>;
  const d = new Date(iso);
  return (
    <span className="whitespace-nowrap" title={d.toLocaleString("pt-BR")}>
      {d.toLocaleDateString("pt-BR")}<br />
      <span className="text-xs text-slate-500">{d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
    </span>
  );
}
function EmpresaConta({ empresa, conta }: { empresa: string; conta: string }) {
  return (
    <div className="min-w-40 max-w-64">
      <div className="leading-tight">{empresa || "—"}</div>
      {conta && <div className="break-all text-xs text-slate-500">{conta}</div>}
    </div>
  );
}
const Quem = ({ email }: { email: string }) =>
  email ? <span title={email} className="whitespace-nowrap">{email.split("@")[0]}</span> : <>—</>;
/** Menu "Mais…" de uma linha: ações e "mover para" cada outro escritório */
function MenuMais({ acoes, outros, aoMover, desabilitado }: {
  acoes: [string, () => void][]; outros: Escritorio[]; aoMover: (id: string) => void; desabilitado: boolean;
}) {
  return (
    <select className="campo w-24 py-1" value="" disabled={desabilitado} aria-label="Mais ações"
      onChange={(e) => {
        const v = e.target.value;
        if (v.startsWith("mover:")) aoMover(v.slice(6));
        else acoes.find(([rotulo]) => rotulo === v)?.[1]();
      }}>
      <option value="">Mais…</option>
      {acoes.map(([rotulo]) => <option key={rotulo} value={rotulo}>{rotulo}</option>)}
      {outros.length > 0 && (
        <optgroup label="Mover para">
          {outros.map((x) => <option key={x.id} value={`mover:${x.id}`}>{x.nome}</option>)}
        </optgroup>
      )}
    </select>
  );
}

const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();

export default function PaginaHistorico() {
  const router = useRouter();
  const [conciliacoes, setConciliacoes] = useState<ConciliacaoResumo[]>([]);
  const [imps, setImps] = useState<Importacao[]>([]);
  const [empresas, setEmpresas] = useState<Map<string, Empresa>>(new Map());
  const [contas, setContas] = useState<Map<string, ContaBancaria>>(new Map());
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [progresso, setProgresso] = useState("");
  const [filtroC, setFiltroC] = useState<Filtro>(SEM_FILTRO);
  const [filtroA, setFiltroA] = useState<Filtro>(SEM_FILTRO);
  const sessao = useSessao();
  // Outros escritórios da pessoa (para "Mover…"); no modo local não há escritórios
  const outros: Escritorio[] = (sessao?.acesso.escritorios ?? []).filter((x) => x.id !== sessao?.acesso.escritorio?.id);

  const recarregar = async () => {
    try {
      setConciliacoes(await dados().conciliacoes());
    } catch (e) {
      setErro(`Não consegui ler as conciliações salvas: ${(e as Error).message}`);
    }
    setImps(await dados().importacoes());
    setEmpresas(new Map((await dados().empresas()).map((e) => [e.id, e])));
    setContas(new Map((await dados().contasBancarias()).map((c) => [c.id, c])));
  };
  useEffect(() => { recarregar(); }, []);

  // ---- Conciliações: filtros e seleção (a caixa "todas" vale só para o que está na tela)
  const visC = conciliacoes.filter((c) =>
    (!filtroC.empresa || c.empresaNome === filtroC.empresa)
    && (!filtroC.mes || c.periodoInicio?.startsWith(filtroC.mes))
    && (!filtroC.situacao || (filtroC.situacao === "exportada" ? !!c.importacaoId
      : filtroC.situacao === "salva" ? !c.importacaoId : c.pendentes > 0))
    && contem(`${c.empresaNome} ${c.arquivoOrigem} ${c.contaRotulo}`, filtroC.busca));
  const selC = useSelecao(conciliacoes.map((c) => c.id), visC.map((c) => c.id));
  const itemC = (c: ConciliacaoResumo): Item => ({ id: c.id, nome: c.empresaNome || c.arquivoOrigem, empresa: c.empresaNome || "—" });

  // ---- Arquivos gerados: filtros e seleção
  const nomeEmpresa = (i: Importacao) => {
    const e = i.empresaId ? empresas.get(i.empresaId) : undefined;
    return e ? [e.codigoAlterdata, e.nome].filter(Boolean).join(" - ") : "";
  };
  const comConciliacao = useMemo(() => new Set(conciliacoes.map((c) => c.importacaoId).filter(Boolean)), [conciliacoes]);
  const visA = imps.filter((i) =>
    (!filtroA.empresa || nomeEmpresa(i) === filtroA.empresa)
    && (!filtroA.mes || i.periodoInicio?.startsWith(filtroA.mes))
    && (!filtroA.situacao || (filtroA.situacao === "com" ? comConciliacao.has(i.id) : !comConciliacao.has(i.id)))
    && contem(`${nomeEmpresa(i)} ${i.arquivoOrigem} ${(i.contaBancariaId && contas.get(i.contaBancariaId)?.rotulo) || ""}`, filtroA.busca));
  const selA = useSelecao(imps.map((i) => i.id), visA.map((i) => i.id));
  const itemA = (i: Importacao): Item => ({ id: i.id, nome: i.arquivoOrigem, empresa: nomeEmpresa(i) || "—" });

  // Mover (uma ou várias): confere todas, mostra um resumo único, move uma a uma e relata as que falharem.
  async function mover(itens: Item[], destinoId: string, tipo: "conciliacao" | "arquivo", sel?: Selecao) {
    setErro(""); setAviso("");
    const [conferir, moverUm] = tipo === "conciliacao" ? [conferirMover, moverConciliacao] : [conferirMoverArquivo, moverArquivo];
    const palavra = tipo === "conciliacao" ? "conciliação(ões)" : "arquivo(s)";
    const destino = outros.find((x) => x.id === destinoId)?.nome ?? "o destino";
    const conferidos: { it: Item; k: ConferenciaMover }[] = [];
    const recusados: string[] = [];
    try {
      for (const [n, it] of itens.entries()) {
        if (itens.length > 1) setProgresso(`Conferindo ${n + 1} de ${itens.length}…`);
        try { conferidos.push({ it, k: await conferir(it.id, destinoId) }); }
        catch (e) { recusados.push(`${it.nome}: ${(e as Error).message}`); }
      }
    } finally { setProgresso(""); }
    if (!conferidos.length) { setErro(`Não dá para mover:\n${recusados.join("\n")}`); return; }

    const ks = conferidos.map(({ k }) => k);
    const empresasNovas = unicos(ks.filter((k) => k.empresa && !k.empresa.existe_no_destino).map((k) => k.empresa!.nome));
    const contasNovas = unicos(ks.filter((k) => k.conta_bancaria && !k.conta_bancaria.existe_no_destino).map((k) => k.conta_bancaria!.rotulo));
    const comArquivo = ks.filter((k) => k.arquivo_gerado).length;
    const comConc = ks.filter((k) => k.conciliacao_junto).length;
    const comFalta = ks.filter((k) => k.contas_faltando.length).length;
    const faltando = unicos(ks.flatMap((k) => k.contas_faltando));
    const nomesEmpresas = unicos(conferidos.map(({ it }) => it.empresa));

    const linhas = [conferidos.length === 1 ? `Mover ${tipo === "conciliacao" ? "a conciliação" : "o arquivo"} ${conferidos[0].it.nome} para ${destino}?`
      : `Mover ${conferidos.length} ${palavra} para ${destino}?`, "",
      `Empresa(s): ${nomesEmpresas.slice(0, 8).join("; ")}${nomesEmpresas.length > 8 ? ` e mais ${nomesEmpresas.length - 8}` : ""}`];
    if (empresasNovas.length) linhas.push(`• Serão cadastradas em ${destino} (contam no limite da faixa de lá): ${empresasNovas.join("; ")}.`);
    if (contasNovas.length) linhas.push(`• Conta(s) bancária(s) criadas lá: ${contasNovas.join("; ")}.`);
    if (tipo === "conciliacao" && comArquivo) linhas.push(`• ${comArquivo} já tem arquivo do Alterdata gerado, que vai junto.`);
    if (comConc) linhas.push(`• ${comConc} arquivo(s) têm conciliação salva, que vai junto.`);
    if (tipo === "arquivo" || comArquivo) linhas.push(`• Os lançamentos dos arquivos passam a contar como já importados em ${destino}.`);
    if (comFalta) {
      linhas.push("", `ATENÇÃO: ${comFalta} usam contas que NÃO existem no plano de contas de ${destino}:`,
        faltando.slice(0, 30).join(", ") + (faltando.length > 30 ? ` e mais ${faltando.length - 30}` : ""),
        "Depois de mover, confira o plano de contas de lá (e reclassifique antes de gerar arquivo).");
    }
    if (recusados.length) linhas.push("", `${recusados.length} não podem ser movidos e ficam aqui:`, ...recusados.slice(0, 5));
    linhas.push("", "A empresa e a conta bancária saem deste escritório quando não sobrar nenhuma conciliação nem arquivo " +
      "delas aqui (as regras só da empresa vão junto). Se ainda houver algo delas aqui, ficam até o último ser movido.");
    if (!confirm(linhas.join("\n"))) return;

    const falhas: { id: string; texto: string }[] = [];
    const sairam: string[] = [];
    try {
      for (const [n, { it }] of conferidos.entries()) {
        if (conferidos.length > 1) setProgresso(`Movendo ${n + 1} de ${conferidos.length}…`);
        try {
          const r = await moverUm(it.id, destinoId);
          if (r?.empresa_saiu) sairam.push(r.empresa_saiu);
        } catch (e) { falhas.push({ id: it.id, texto: `${it.nome}: ${(e as Error).message}` }); }
      }
    } finally { setProgresso(""); }
    await recarregar();
    sel?.setMarcadas(new Set(falhas.map((f) => f.id))); // os que falharam continuam marcados para tentar de novo
    const movidos = conferidos.length - falhas.length;
    if (movidos) {
      setAviso(`${movidos} ${palavra} movido(s) para ${destino}. Para ver, troque para ${destino} na caixa do menu.` +
        (sairam.length ? ` Saíram deste escritório: ${unicos(sairam).join("; ")}.` : ""));
    }
    if (falhas.length || recusados.length) {
      setErro([`Não foram movidos (continuam aqui${falhas.length && sel ? " e marcados" : ""}):`,
        ...falhas.map((f) => f.texto), ...recusados].join("\n"));
    }
  }

  // Excluir conciliações / desfazer arquivos (uma ou várias)
  async function emLote(itens: Item[], pergunta: string, verbo: string, fazer: (id: string) => Promise<unknown>) {
    if (!confirm(pergunta)) return;
    setErro(""); setAviso("");
    const falhas: string[] = [];
    try {
      for (const [n, it] of itens.entries()) {
        if (itens.length > 1) setProgresso(`${verbo} ${n + 1} de ${itens.length}…`);
        try { await fazer(it.id); } catch (e) { falhas.push(`${it.nome}: ${(e as Error).message}`); }
      }
    } finally { setProgresso(""); }
    await recarregar();
    if (itens.length > 1 && itens.length > falhas.length) setAviso(`${verbo}: ${itens.length - falhas.length} concluído(s).`);
    if (falhas.length) setErro(["Não deu certo:", ...falhas].join("\n"));
  }
  const excluirConciliacoes = (itens: Item[]) => emLote(itens,
    `Excluir ${itens.length === 1 ? `a conciliação salva de ${itens[0].nome}` : `${itens.length} conciliações salvas`}? ` +
    "Os arquivos já gerados para o Alterdata continuam no histórico abaixo.", "Excluindo", (id) => dados().excluirConciliacao(id));
  const desfazerArquivos = (itens: Item[]) => emLote(itens,
    `Desfazer ${itens.length === 1 ? "esta importação" : `${itens.length} importações`}? Os lançamentos deixam de contar como ` +
    "já importados e poderão ser gerados de novo. (Não apaga nada no Alterdata: se o arquivo já foi importado lá, desfaça lá também.)",
    "Desfazendo", (id) => dados().excluirImportacao(id));

  // Baixar de novo o arquivo do Alterdata: os lançamentos que foram no arquivo (data, valor, conta) e, se houver
  // conciliação salva, as descrições e a conta do banco dela; senão, a conta contábil cadastrada na conta bancária.
  const impPorId = useMemo(() => new Map(imps.map((i) => [i.id, i])), [imps]);
  async function baixarArquivo(i: Importacao) {
    setErro("");
    try {
      const movs = await dados().movimentosDaImportacao(i.id);
      if (!movs.length) { setErro(`O arquivo ${i.arquivoOrigem} não tem lançamentos guardados para gerar de novo.`); return; }
      const conc = conciliacoes.find((c) => c.importacaoId === i.id);
      const tela = conc ? (await dados().conciliacao(conc.id))?.tela : undefined;
      const descricoes = new Map<string, string>(); // impressão -> descrição da conciliação salva
      if (tela) {
        const ls = tela.extrato.lancamentos;
        impressoes(ls).forEach((imp, k) => descricoes.set(imp, ls[k].descricao));
      }
      const lancamentos = movs.slice().sort((a, b) => a.data.localeCompare(b.data)).map((m) => {
        const l = novoLancamento(m.data, m.historico, m.valor);
        l.contrapartida = m.contrapartida;
        l.descricao = descricoes.get(m.impressao) ?? "";
        return l;
      });
      const contaBanco = tela?.contaBanco || (i.contaBancariaId && contas.get(i.contaBancariaId)?.contaContabil) || "";
      if (!contaBanco && !confirm("A conta contábil do banco não está cadastrada: ela sairá em branco. Baixar mesmo assim?")) return;
      if (movs.length < i.quantidade && !confirm(`O arquivo original tinha ${i.quantidade} lançamentos, mas só ${movs.length} ` +
        "estão guardados (os outros já constavam como importados em outro arquivo). Baixar com esses?")) return;
      const nome = ["Alterdata", nomeEmpresa(i), (i.periodoInicio ?? "").slice(0, 7)].filter(Boolean).join(" ") + ".xls";
      baixar(gerarAlterdata(novoExtrato({ lancamentos }), contaBanco), nome, "application/vnd.ms-excel");
    } catch (e) {
      setErro(`Não consegui gerar o arquivo de novo: ${(e as Error).message}`);
    }
  }

  const ocupado = !!progresso;
  const mesesDe = (xs: (string | null)[]) => unicos(xs.map((x) => x?.slice(0, 7))).reverse();

  return (
    <div className="space-y-4">
      {(erro || aviso) && (
        <div className="cartao space-y-2">
          {erro && (
            <p className="whitespace-pre-line text-[var(--vermelho)]">
              {erro.includes("conc_conciliacoes")
                ? "A tabela das conciliações salvas ainda não foi criada no banco (migração 002). Enquanto isso, os " +
                  "arquivos gerados abaixo podem ser abertos pelo botão Abrir."
                : erro}
            </p>
          )}
          {aviso && <p className="rounded bg-green-50 px-3 py-2 text-green-800">{aviso}</p>}
        </div>
      )}

      <div className="cartao space-y-3">
        <h1 className="text-lg font-semibold">Conciliações salvas</h1>
        <p className="text-slate-600">
          Cada conciliação salva (botão <b>Salvar conciliação</b>, ou ao gerar o arquivo do Alterdata) fica aqui como
          estava naquele momento: empresa, conta, período, saldos e as contas de cada lançamento. Clique em{" "}
          <b>Abrir</b> para continuar de onde parou; salvar de novo atualiza a mesma conciliação. Marque as caixas (Shift
          marca um intervalo) para mover ou excluir várias de uma vez.
        </p>
        <Filtros filtro={filtroC} setFiltro={setFiltroC} empresas={unicos(conciliacoes.map((c) => c.empresaNome))}
          meses={mesesDe(conciliacoes.map((c) => c.periodoInicio))} placeholder="empresa, arquivo ou conta"
          situacoes={[["salva", "Arquivo não gerado"], ["exportada", "Arquivo gerado"], ["pendentes", "Com pendentes"]]}
          visiveis={visC.length} total={conciliacoes.length} />
        <BarraAcoes sel={selC} progresso={progresso} palavra="selecionada(s)">
          <EscolherDestino outros={outros} rotulo="Mover selecionadas…"
            aoEscolher={(d) => mover(conciliacoes.filter((c) => selC.marcadas.has(c.id)).map(itemC), d, "conciliacao", selC)} />
          <button className="botao" onClick={() => excluirConciliacoes(conciliacoes.filter((c) => selC.marcadas.has(c.id)).map(itemC))}>
            Excluir selecionadas
          </button>
        </BarraAcoes>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left">
            <tr><th className="w-8 px-2 py-1"><CaixaTodas sel={selC} total={visC.length} desabilitada={ocupado} /></th>
              <th className="px-2 py-1">Salva em</th><th className="px-2 py-1">Empresa / conta bancária</th>
              <th className="px-2 py-1">Período</th><th className="px-2 py-1">Arquivo do extrato</th>
              <th className="px-2 py-1 text-right">Lanç.</th><th className="px-2 py-1">Arquivo do Alterdata</th>
              <th className="px-2 py-1">Por</th><th /></tr>
          </thead>
          <tbody>
            {visC.map((c, n) => {
              const imp = c.importacaoId ? impPorId.get(c.importacaoId) : undefined;
              return (
              <tr key={c.id} className={`cursor-pointer border-t align-middle ${selC.marcadas.has(c.id) ? "bg-blue-50" : "hover:bg-slate-50"}`}
                data-testid="conciliacao-salva" onClick={() => router.push(`/conciliador-2?conciliacao=${c.id}`)}>
                <CaixaLinha sel={selC} id={c.id} i={n} nome={itemC(c).nome} desabilitada={ocupado} />
                <td className="px-2 py-1"><DataHora iso={c.salvoEm} /></td>
                <td className="px-2 py-1"><EmpresaConta empresa={c.empresaNome} conta={c.contaRotulo} /></td>
                <td className="px-2 py-1 whitespace-nowrap">{periodoCurto(c.periodoInicio, c.periodoFim)}</td>
                <td className="px-2 py-1"><div className="max-w-56 break-words text-xs">{c.arquivoOrigem}</div></td>
                <td className="px-2 py-1 text-right whitespace-nowrap">
                  {c.quantidade}
                  {c.pendentes > 0 && <div className="text-xs text-amber-700">{c.pendentes} pend.</div>}
                </td>
                <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
                  {!c.importacaoId ? <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">não gerado</span> : (
                    <div className="flex items-center gap-1 whitespace-nowrap">
                      <span className="rounded bg-green-100 px-1.5 py-0.5 text-xs text-green-800"
                        title={imp ? `Gerado em ${dataHora(imp.criadoEm)} com ${imp.quantidade} lançamentos` : undefined}>
                        gerado{imp ? ` ${new Date(imp.criadoEm).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}` : ""}
                      </span>
                      {imp && (
                        <button className="botao px-2 py-0.5 text-xs" title="Baixa de novo o arquivo para importar no Alterdata"
                          onClick={() => baixarArquivo(imp)}>Baixar</button>
                      )}
                    </div>
                  )}
                </td>
                <td className="px-2 py-1"><Quem email={c.salvoPor} /></td>
                <td className="px-2 py-1 text-right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex justify-end gap-1">
                    <button className="botao-principal" onClick={() => router.push(`/conciliador-2?conciliacao=${c.id}`)}>Abrir</button>
                    <MenuMais desabilitado={ocupado} outros={outros} aoMover={(d) => mover([itemC(c)], d, "conciliacao")}
                      acoes={[["Excluir conciliação", () => excluirConciliacoes([itemC(c)])],
                        ...(imp ? [["Desfazer arquivo do Alterdata", () => desfazerArquivos([itemA(imp)])] as [string, () => void]] : [])]} />
                  </div>
                </td>
              </tr>
              );
            })}
            {!conciliacoes.length && !erro && (
              <tr><td colSpan={9} className="px-2 py-3 text-slate-500">Nenhuma conciliação salva ainda.</td></tr>
            )}
            {conciliacoes.length > 0 && !visC.length && (
              <tr><td colSpan={9} className="px-2 py-3 text-slate-500">Nenhuma conciliação com esses filtros.</td></tr>
            )}
          </tbody>
        </table>
        </div>
      </div>

      <div className="cartao space-y-3">
        <h2 className="text-lg font-semibold">Arquivos gerados para o Alterdata</h2>
        <p className="text-slate-600">
          Cada arquivo gerado fica registrado aqui. Os lançamentos dele passam a aparecer como “já importados” se o mesmo
          extrato (OFX ou PDF da mesma conta) for aberto de novo. Ao mover um arquivo, a conciliação salva dele vai junto.
        </p>
        <Filtros filtro={filtroA} setFiltro={setFiltroA} empresas={unicos(imps.map(nomeEmpresa))}
          meses={mesesDe(imps.map((i) => i.periodoInicio))} placeholder="empresa, arquivo ou conta"
          situacoes={[["com", "Com conciliação salva"], ["sem", "Sem conciliação salva"]]}
          visiveis={visA.length} total={imps.length} />
        <BarraAcoes sel={selA} progresso={progresso} palavra="selecionado(s)">
          <EscolherDestino outros={outros} rotulo="Mover selecionados…"
            aoEscolher={(d) => mover(imps.filter((i) => selA.marcadas.has(i.id)).map(itemA), d, "arquivo", selA)} />
          <button className="botao" onClick={() => desfazerArquivos(imps.filter((i) => selA.marcadas.has(i.id)).map(itemA))}>
            Desfazer selecionados
          </button>
        </BarraAcoes>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-100 text-left">
            <tr><th className="w-8 px-2 py-1"><CaixaTodas sel={selA} total={visA.length} desabilitada={ocupado} /></th>
              <th className="px-2 py-1">Gerado em</th><th className="px-2 py-1">Empresa / conta bancária</th>
              <th className="px-2 py-1">Período</th><th className="px-2 py-1">Arquivo do extrato</th><th className="px-2 py-1 text-right">Lanç.</th>
              <th className="px-2 py-1 text-right">Créditos / débitos</th><th className="px-2 py-1">Por</th><th /></tr>
          </thead>
          <tbody>
            {visA.map((i, n) => (
              <tr key={i.id} className={`border-t align-middle ${selA.marcadas.has(i.id) ? "bg-blue-50" : ""}`}>
                <CaixaLinha sel={selA} id={i.id} i={n} nome={i.arquivoOrigem} desabilitada={ocupado} />
                <td className="px-2 py-1"><DataHora iso={i.criadoEm} /></td>
                <td className="px-2 py-1">
                  <EmpresaConta empresa={nomeEmpresa(i)} conta={(i.contaBancariaId && contas.get(i.contaBancariaId)?.rotulo) || ""} />
                </td>
                <td className="px-2 py-1 whitespace-nowrap">{periodoCurto(i.periodoInicio, i.periodoFim)}</td>
                <td className="px-2 py-1"><div className="max-w-56 break-words text-xs">{i.arquivoOrigem}</div></td>
                <td className="px-2 py-1 text-right">{i.quantidade}</td>
                <td className="px-2 py-1 text-right whitespace-nowrap">
                  {formatarValor(i.totalCreditos)}<br /><span className="text-[var(--vermelho)]">{formatarValor(i.totalDebitos)}</span>
                </td>
                <td className="px-2 py-1"><Quem email={i.geradoPor} /></td>
                <td className="px-2 py-1 text-right">
                  <div className="flex justify-end gap-1">
                    <button className="botao-principal" onClick={() => router.push(`/conciliador-2?importacao=${i.id}`)}
                      title="Abre a conciliação salva deste arquivo ou, se não houver, os lançamentos que foram nele">
                      Abrir
                    </button>
                    <button className="botao" onClick={() => baixarArquivo(i)} title="Baixa de novo o arquivo para importar no Alterdata">
                      Baixar
                    </button>
                    <MenuMais desabilitado={ocupado} outros={outros} aoMover={(d) => mover([itemA(i)], d, "arquivo")}
                      acoes={[["Desfazer importação", () => desfazerArquivos([itemA(i)])]]} />
                  </div>
                </td>
              </tr>
            ))}
            {!imps.length && <tr><td colSpan={9} className="px-2 py-3 text-slate-500">Nenhum arquivo gerado ainda.</td></tr>}
            {imps.length > 0 && !visA.length && (
              <tr><td colSpan={9} className="px-2 py-3 text-slate-500">Nenhum arquivo com esses filtros.</td></tr>
            )}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );
}
