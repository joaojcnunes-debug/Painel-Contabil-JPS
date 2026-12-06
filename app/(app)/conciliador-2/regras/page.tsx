"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ehAdmin, useSessao } from "@/components/conciliador2/Acesso";
import { montarAmostras, testarRegra, vitorias, type Amostra, type ResultadoTeste } from "@/lib/conciliador2/analiseRegras";
import { CampoConta, ListaPlano } from "@/components/conciliador2/CampoConta";
import { dados, type ContaBancaria, type Empresa } from "@/lib/conciliador2/dados";
import { copiarRegras } from "@/lib/conciliador2/dados/escritorio";
import { formatarData, formatarValor, normalizarHistorico, novoLancamento, parseValor } from "@/lib/conciliador2/modelos";
import type { Conta } from "@/lib/conciliador2/plano";
import { excelRegras, nomeArquivo } from "@/lib/conciliador2/exportar";
import { baixar, descricaoPadrao } from "@/lib/conciliador2/planilhas";
import {
  casaTexto, chaveRegra, juntarTermos, montarDescricao, padraoGravado, termos, TIPOS, type Regra, type Sentido, type TipoRegra,
} from "@/lib/conciliador2/regras";

const TODAS = ""; // valor do select para "todas as empresas"
const LIMITE_AMOSTRA = 5000; // lançamentos importados mais recentes usados para contar e testar as regras
const nomeEmpresa = (e: Empresa) => [e.codigoAlterdata, e.nome].filter(Boolean).join(" - ");
const NOME_TIPO: Record<TipoRegra, string> = {
  contem: "Contém", comeca: "Começa com", termina: "Termina com", todas: "Todas as palavras", alguma: "Qualquer um", igual: "Igual",
};
const EXPLICA_TIPO: Record<TipoRegra, string> = {
  contem: "O texto aparece em qualquer parte. Ex.: TARIFA pega \"TAR TARIFA PACOTE\".",
  comeca: "O histórico começa com o texto. Ex.: PIX RECEBIDO pega \"PIX RECEBIDO JOAO SILVA\".",
  termina: "O histórico termina com o texto. Ex.: FOLHA pega \"PAGTO SALARIO FOLHA\".",
  todas: "Todas as palavras aparecem, em qualquer ordem. Ex.: PIX ENVIADO ALUGUEL.",
  alguma: "Qualquer um dos termos, separados por ;. Ex.: TARIFA; TAR; CESTA pega as três.",
  igual: "Exatamente estas palavras, em qualquer ordem (a que a conciliação cria).",
};
const ROTULO_TEXTO: Record<TipoRegra, string> = {
  contem: "Texto que o histórico contém", comeca: "Texto do começo do histórico", termina: "Texto do fim do histórico",
  todas: "Palavras que o histórico precisa ter", alguma: "Termos (separe com ;)", igual: "Histórico do banco",
};
const NOME_SENTIDO: Record<Sentido, string> = { saida: "Saída", entrada: "Entrada", ambos: "Ambos" };
const NOME_PRIORIDADE: Record<number, string> = { 1: "Alta", 0: "Normal", [-1]: "Baixa" };

/** Regra aberta no formulário: nova, editando uma existente ou duplicando (cria outra a partir dela). */
type Formulario = {
  modo: "nova" | "editar" | "duplicar"; id?: string; tipo: TipoRegra; texto: string; sentido: Sentido;
  conta: string; descricao: string; empresaId: string; excecao: string; valorMin: string; valorMax: string;
  contaBancaria: string; prioridade: number; ativa: boolean; observacao: string;
};
const FORM_VAZIO: Formulario = {
  modo: "nova", tipo: "contem", texto: "", sentido: "saida", conta: "", descricao: "", empresaId: TODAS, excecao: "",
  valorMin: "", valorMax: "", contaBancaria: "", prioridade: 0, ativa: true, observacao: "",
};
const CAMPOS_AUTOMATICOS = [
  ["{complemento}", "O que vem depois do texto da regra no histórico (ex.: o nome de quem mandou o PIX). Funciona em Contém e Começa com."],
  ["{historico}", "O histórico do banco inteiro"], ["{data}", "A data do lançamento"], ["{valor}", "O valor do lançamento"],
];
const valorTexto = (c: number | null | undefined) => (c == null ? "" : formatarValor(c));
const valorDoTexto = (t: string) => { const v = t.trim() ? parseValor(t) : null; return v == null ? null : Math.abs(v); };

/** Resumo das condições extras da regra (exceção, faixa de valor, conta bancária) para a tabela. */
function condicoes(r: Regra, rotuloCb: (chave: string) => string): string[] {
  const c: string[] = [];
  if (r.excecao) c.push(`exceto ${termos(r.excecao).join(", ")}`);
  if (r.valorMin != null && r.valorMax != null) {
    c.push(r.valorMin === r.valorMax ? `valor ${formatarValor(r.valorMin)}` : `de ${formatarValor(r.valorMin)} a ${formatarValor(r.valorMax)}`);
  } else if (r.valorMin != null) c.push(`a partir de ${formatarValor(r.valorMin)}`);
  else if (r.valorMax != null) c.push(`até ${formatarValor(r.valorMax)}`);
  if (r.contaBancaria) c.push(`só na conta ${rotuloCb(r.contaBancaria)}`);
  return c;
}

export default function PaginaRegras() {
  const [regras, setRegras] = useState<Regra[]>([]);
  const [plano, setPlano] = useState<Conta[]>([]);
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [contas, setContas] = useState<ContaBancaria[]>([]);
  const [exemplo, setExemplo] = useState({ historico: "", valor: "" }); // "Experimente" do formulário
  // lançamentos já gerados para o Alterdata: base para contar e testar as regras (null = carregando)
  const [amostras, setAmostras] = useState<Amostra[] | null>(null);
  const [teste, setTeste] = useState<ResultadoTeste | null>(null);
  const [filtroTipo, setFiltroTipo] = useState("");
  const [filtroSituacao, setFiltroSituacao] = useState("");
  const venceu = useMemo(() => (amostras ? vitorias(regras, amostras) : null), [regras, amostras]);
  const mapa = useMemo(() => new Map(plano.map((c) => [c.codigo, c])), [plano]);
  const rotuloCb = (chave: string) => contas.find((c) => c.chave === chave)?.rotulo ?? chave;
  const porId = useMemo(() => new Map(empresas.map((e) => [e.id, e])), [empresas]);
  const [form, setForm] = useState<Formulario | null>(null);
  const [erroForm, setErroForm] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [aExcluir, setAExcluir] = useState<Regra | null>(null);
  const [filtro, setFiltro] = useState("");
  const [filtroEmpresa, setFiltroEmpresa] = useState("*"); // * = todas as regras; "" = só as gerais; id = da empresa
  const [msg, setMsg] = useState("");
  const [aviso, setAviso] = useState("");
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [substituir, setSubstituir] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const sessao = useSessao();
  const admin = ehAdmin(sessao);
  const outros = (sessao?.acesso.escritorios ?? []).filter((x) => x.id !== sessao?.acesso.escritorio?.id);

  const recarregar = () => dados().regras().then((r) => setRegras(r.sort((a, b) => b.usos - a.usos)));
  useEffect(() => {
    recarregar();
    dados().plano().then(setPlano);
    dados().empresas().then((e) => setEmpresas(e.sort((a, b) => nomeEmpresa(a).localeCompare(nomeEmpresa(b)))));
    const cbs = dados().contasBancarias().then((c) => c.sort((a, b) => a.rotulo.localeCompare(b.rotulo)));
    cbs.then(setContas);
    Promise.all([dados().movimentosRecentes(LIMITE_AMOSTRA), cbs])
      .then(([movs, c]) => setAmostras(montarAmostras(movs, c)))
      .catch(() => setAmostras([]));
  }, []);

  // aberta pela Conciliação: /regras?editar=<id> abre a regra que classificou o lançamento
  const [editarPedido, setEditarPedido] = useState<string | null>(null);
  useEffect(() => setEditarPedido(new URLSearchParams(window.location.search).get("editar")), []);
  useEffect(() => {
    if (!editarPedido || !regras.length) return;
    const r = regras.find((x) => x.id === editarPedido);
    if (r) abrir("editar", r);
    else setMsg("A regra que classificou esse lançamento não existe mais (foi excluída ou alterada).");
    window.history.replaceState(null, "", "/conciliador-2/regras");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- uma vez, quando as regras chegam
  }, [editarPedido, regras.length > 0]);

  // Esc fecha o formulário e a confirmação de exclusão
  useEffect(() => {
    if (!form && !aExcluir) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") { setForm(null); setAExcluir(null); } };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [form, aExcluir]);

  // ---------------------------------------------------------------- formulário (nova, editar, duplicar)
  function abrir(modo: Formulario["modo"], r?: Regra) {
    setErroForm("");
    setExemplo({ historico: "", valor: "" });
    setTeste(null);
    setForm(r ? { modo, id: modo === "editar" ? r.id : undefined, tipo: r.tipo,
      texto: r.tipo === "alguma" ? termos(r.padrao).join("; ") : r.padrao, sentido: r.sentido,
      conta: r.conta, descricao: r.descricao, empresaId: r.empresaId ?? TODAS, excecao: termos(r.excecao).join("; "),
      valorMin: valorTexto(r.valorMin), valorMax: valorTexto(r.valorMax), contaBancaria: r.contaBancaria ?? "",
      prioridade: r.prioridade ?? 0, ativa: r.ativa ?? true, observacao: r.observacao ?? "" } : { ...FORM_VAZIO });
  }

  /** A regra como ficaria gravada, a partir do formulário (ou um texto explicando o que falta). */
  function regraDoForm(fm: Formulario): Regra | string {
    const padrao = padraoGravado(fm.tipo, fm.texto);
    if (!padrao) return "Informe o texto do histórico.";
    const valorMin = valorDoTexto(fm.valorMin), valorMax = valorDoTexto(fm.valorMax);
    if (fm.valorMin.trim() && valorMin == null) return "O valor mínimo não é um número (ex.: 50,00).";
    if (fm.valorMax.trim() && valorMax == null) return "O valor máximo não é um número (ex.: 1.500,00).";
    if (valorMin != null && valorMax != null && valorMin > valorMax) return "O valor mínimo é maior que o máximo.";
    return { id: fm.id, padrao, tipo: fm.tipo, sentido: fm.sentido, conta: fm.conta, descricao: fm.descricao.trim(), usos: 0,
      empresaId: fm.empresaId || null, excecao: juntarTermos(fm.excecao), valorMin, valorMax,
      contaBancaria: fm.contaBancaria, prioridade: fm.prioridade, ativa: fm.ativa, observacao: fm.observacao.trim() };
  }

  async function salvarForm() {
    if (!form) return;
    const regra = regraDoForm(form);
    if (typeof regra === "string") { setErroForm(regra); return; }
    if (!regra.conta) { setErroForm("Escolha a conta de contrapartida."); return; }
    const { padrao, empresaId } = regra;
    const repetida = regras.find((r) => r.id !== form.id && chaveRegra(r) === chaveRegra(regra));
    if (repetida) {
      setErroForm(`Já existe uma regra ${NOME_TIPO[form.tipo].toLowerCase()} "${padrao}" (${NOME_SENTIDO[form.sentido].toLowerCase()}) ` +
        `com as mesmas condições para ${empresaId ? nomeEmpresa(porId.get(empresaId)!) : "todas as empresas"}. ` +
        "Edite aquela ou mude algum campo.");
      return;
    }
    setSalvando(true);
    try {
      const { id: _id, usos: _usos, ...campos } = regra; // eslint-disable-line @typescript-eslint/no-unused-vars
      if (form.modo === "editar" && form.id) await dados().mudarRegra(form.id, campos);
      else await dados().salvarRegras([{ ...campos, usos: 0 }]);
      setAviso(form.modo === "editar" ? `Regra "${padrao}" atualizada.` : `Regra "${padrao}" criada.`);
      setMsg("");
      setForm(null);
      await recarregar();
    } catch (e) { setErroForm((e as Error).message); } finally { setSalvando(false); }
  }

  async function pausar(r: Regra) {
    if (!r.id) return;
    try {
      await dados().mudarRegra(r.id, { ativa: r.ativa === false });
      setAviso(r.ativa === false ? `Regra "${r.padrao}" reativada.` : `Regra "${r.padrao}" pausada: não classifica até ser reativada.`);
      await recarregar();
    } catch (e) { setMsg((e as Error).message); }
  }

  async function confirmarExclusao() {
    const r = aExcluir;
    setAExcluir(null);
    if (!r?.id) return;
    try {
      await dados().excluirRegra(r.id);
      setAviso(`Regra "${r.padrao}" excluída.`);
      await recarregar();
    } catch (e) { setMsg((e as Error).message); }
  }

  // ---------------------------------------------------------------- copiar selecionadas
  const selecionadas = () => regras.filter((r) => r.id && marcadas.has(r.id));
  const chave = (r: Regra, empresaId: string | null) => chaveRegra({ ...r, empresaId });

  // Copiar as selecionadas para uma empresa (ou para todas) deste escritório; as que já existem lá ficam como estão
  async function copiarParaEmpresa(destino: string) {
    const empresaId = destino || null;
    const existentes = new Set(regras.map((r) => chave(r, r.empresaId ?? null)));
    const lista = selecionadas().filter((r) => (r.empresaId ?? null) !== empresaId);
    const novas = lista.filter((r) => !existentes.has(chave(r, empresaId)));
    const nome = empresaId ? nomeEmpresa(porId.get(empresaId)!) : "todas as empresas";
    if (!novas.length) { setAviso(`Nada a copiar: as regras selecionadas já existem para ${nome}.`); return; }
    if (!confirm(`Copiar ${novas.length} regra(s) para ${nome}?` +
      (lista.length > novas.length ? `\n${lista.length - novas.length} já existem lá e ficam como estão.` : ""))) return;
    setOcupado(true); setMsg(""); setAviso("");
    try {
      await dados().salvarRegras(novas.map(({ id: _id, ...r }) => ({ ...r, usos: 0, empresaId }))); // eslint-disable-line @typescript-eslint/no-unused-vars
      setAviso(`${novas.length} regra(s) copiada(s) para ${nome}.`);
      setMarcadas(new Set());
      await recarregar();
    } catch (e) { setMsg((e as Error).message); } finally { setOcupado(false); }
  }

  // Copiar as selecionadas para outro escritório: confere, mostra o resumo e grava
  async function copiarParaEscritorio(destinoId: string, todas = false) {
    const ids = (todas ? regras.filter((r) => r.id) : selecionadas()).map((r) => r.id!);
    if (!ids.length) { setAviso("Nenhuma regra para copiar."); return; }
    setOcupado(true); setMsg(""); setAviso("");
    try {
      const k = await copiarRegras(ids, destinoId, substituir, false);
      const linhas = [`Copiar ${ids.length} regra(s) para ${k.destino}?`, "",
        `• ${k.novas} nova(s) serão criadas lá.`];
      if (k.iguais) linhas.push(`• ${k.iguais} já existem lá iguais (nada muda).`);
      if (k.substituidas) linhas.push(`• ${k.substituidas} existem lá com outra conta e serão SUBSTITUÍDAS pela daqui.`);
      if (k.diferentes) linhas.push(`• ${k.diferentes} existem lá com outra conta e ficam como estão (marque "substituir" para trocar).`);
      if (k.sem_empresa.length) linhas.push(`• ${k.sem_empresa.length} são só de uma empresa que não está cadastrada em ${k.destino} e serão puladas.`);
      if (k.contas_faltando.length) {
        linhas.push("", `ATENÇÃO: estas contas não existem no plano de contas de ${k.destino}: ` +
          k.contas_faltando.slice(0, 20).join(", ") + (k.contas_faltando.length > 20 ? "…" : ""));
      }
      if (!k.novas && !k.substituidas) { setAviso(`Nada a copiar para ${k.destino}: ${linhas.slice(3).join(" ")}`); return; }
      if (!confirm(linhas.join("\n"))) return;
      const g = await copiarRegras(ids, destinoId, substituir, true);
      setAviso(`${g.novas} regra(s) copiada(s) para ${g.destino}${g.substituidas ? ` e ${g.substituidas} substituída(s)` : ""}. ` +
        `Para vê-las, troque para ${g.destino} na caixa do menu.`);
      setMarcadas(new Set());
    } catch (e) { setMsg((e as Error).message); } finally { setOcupado(false); }
  }

  // o teste com os importados vale para os campos daquele momento: mudou o formulário, some
  useEffect(() => setTeste(null), [form]);
  function rodarTeste() {
    if (!form || !amostras) return;
    const regra = regraDoForm(form);
    if (typeof regra === "string") { setErroForm(regra); return; }
    if (!regra.conta) { setErroForm("Escolha a conta de contrapartida para testar."); return; }
    setErroForm("");
    setTeste(testarRegra({ ...regra, id: form.modo === "editar" ? form.id : undefined }, regras, amostras));
  }

  const f = normalizarHistorico(filtro);
  const temCondicao = (r: Regra) => !!(r.excecao || r.contaBancaria || r.valorMin != null || r.valorMax != null);
  const situacao: Record<string, (r: Regra) => boolean> = {
    ativas: (r) => r.ativa !== false,
    pausadas: (r) => r.ativa === false,
    condicoes: temCondicao,
    prioridade: (r) => (r.prioridade ?? 0) !== 0,
    sem: (r) => !!venceu && r.ativa !== false && !venceu.get(r.id ?? ""),
  };
  const visiveis = regras.filter((r) => (!f || r.padrao.includes(f) || r.conta.includes(filtro.trim())
    || normalizarHistorico(r.descricao).includes(f) || normalizarHistorico(r.observacao ?? "").includes(f))
    && (filtroEmpresa === "*" || (r.empresaId ?? "") === filtroEmpresa)
    && (!filtroTipo || r.tipo === filtroTipo)
    && (!filtroSituacao || situacao[filtroSituacao](r)));
  const usadas = new Set(regras.map((r) => r.empresaId).filter(Boolean));
  const rotuloConta = (c: string) => (mapa.get(c) ? `${c} - ${mapa.get(c)!.nome}` : c);

  return (
    <div className="space-y-4">
      <ListaPlano contas={plano} />
      <div className="cartao space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold">Regras de classificação</h1>
          {admin && regras.length > 0 && (
            <span className="ml-auto flex flex-wrap items-center gap-2">
              <button className="botao" title="Baixa todas as regras em Excel, com conta, empresa e condições"
                onClick={() => baixar(excelRegras(regras, (c) => mapa.get(c)?.nome ?? "",
                  (id) => (porId.get(id) ? nomeEmpresa(porId.get(id)!) : id), rotuloCb),
                nomeArquivo("Regras", sessao?.acesso.escritorio?.nome),
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}>
                Exportar Excel
              </button>
              {outros.length > 0 && (
                <select className="campo py-1" value="" disabled={ocupado} aria-label="Copiar todas as regras para outro escritório"
                  title={`Copia as ${regras.length} regras. Para copiar só algumas, marque-as na lista.`}
                  onChange={(e) => { if (e.target.value) copiarParaEscritorio(e.target.value, true); }}>
                  <option value="">Copiar todas para outro escritório…</option>
                  {outros.map((x) => <option key={x.id} value={x.id}>para {x.nome}</option>)}
                </select>
              )}
              {outros.length > 0 && marcadas.size === 0 && (
                <label className="flex items-center gap-1 text-sm" title="Se a mesma regra já existir lá com outra conta">
                  <input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} />
                  substituir as que já existem lá
                </label>
              )}
            </span>
          )}
          <button className={`botao-acao ${admin && regras.length > 0 ? "" : "ml-auto"} border-[var(--azul)] bg-[var(--azul)] text-white hover:brightness-110`}
            onClick={() => abrir("nova")} data-testid="nova-regra">
            <Icone d="M12 5v14M5 12h14" /> Nova regra
          </button>
        </div>
        <p className="text-slate-600">
          A regra diz para qual conta vai o lançamento do extrato, pelo texto do histórico do banco (contém, começa com,
          termina com, todas as palavras, qualquer um dos termos ou igual), com condições opcionais: exceção, faixa de valor
          e conta bancária. Ela vale para <b>todas as empresas</b> ou <b>só para uma</b>. Quando mais de uma serve, vence:
          a da empresa antes da geral; depois a de prioridade mais alta; depois a mais específica (igual, com conta
          bancária, com faixa de valor, texto mais longo).
        </p>
      </div>

      <div className="cartao space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <input className="campo w-80" placeholder="Filtrar por histórico, conta ou descrição" value={filtro}
            onChange={(e) => setFiltro(e.target.value)} />
          <select className="campo max-w-xs" value={filtroEmpresa} aria-label="Filtrar por empresa"
            onChange={(e) => setFiltroEmpresa(e.target.value)}>
            <option value="*">Todas as regras</option>
            <option value="">Só as que valem para todas as empresas</option>
            {empresas.filter((e) => usadas.has(e.id)).map((e) => <option key={e.id} value={e.id}>Só de {nomeEmpresa(e)}</option>)}
          </select>
          <select className="campo" value={filtroTipo} aria-label="Filtrar por tipo" data-testid="filtro-tipo"
            onChange={(e) => setFiltroTipo(e.target.value)}>
            <option value="">Todos os tipos</option>
            {TIPOS.map((t) => <option key={t} value={t}>{NOME_TIPO[t]}</option>)}
          </select>
          <select className="campo" value={filtroSituacao} aria-label="Filtrar por situação" data-testid="filtro-situacao"
            onChange={(e) => setFiltroSituacao(e.target.value)}>
            <option value="">Qualquer situação</option>
            <option value="ativas">Ativas</option>
            <option value="pausadas">Pausadas</option>
            <option value="condicoes">Com condições (exceção, valor, conta)</option>
            <option value="prioridade">Com prioridade alta ou baixa</option>
            <option value="sem" disabled={!venceu}>Sem lançamento nos importados</option>
          </select>
          {(filtro || filtroEmpresa !== "*" || filtroTipo || filtroSituacao) && (
            <button className="botao" onClick={() => { setFiltro(""); setFiltroEmpresa("*"); setFiltroTipo(""); setFiltroSituacao(""); }}>
              Limpar filtros
            </button>
          )}
          <span className="ml-auto text-sm text-slate-500">{visiveis.length} de {regras.length}</span>
        </div>
        {aviso && <p className="rounded bg-green-50 px-3 py-2 text-green-800">{aviso}</p>}
        {msg && <p className="rounded bg-red-50 px-3 py-2 text-[var(--vermelho)]">{msg}</p>}
        {marcadas.size > 0 && (
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded border border-[var(--azul)] bg-blue-50 px-3 py-2">
            <span className="font-semibold">{marcadas.size} selecionada(s)</span>
            <select className="campo max-w-xs py-1" value="" disabled={ocupado} aria-label="Copiar para empresa"
              onChange={(e) => { const v = e.target.value; if (v) copiarParaEmpresa(v === "*" ? "" : v); }}>
              <option value="">Copiar para empresa…</option>
              <option value="*">Todas as empresas (regra geral)</option>
              {empresas.map((e) => <option key={e.id} value={e.id}>{nomeEmpresa(e)}</option>)}
            </select>
            {outros.length > 0 && (
              <>
                <select className="campo py-1" value="" disabled={ocupado} aria-label="Copiar para outro escritório"
                  onChange={(e) => { if (e.target.value) copiarParaEscritorio(e.target.value); }}>
                  <option value="">Copiar para outro escritório…</option>
                  {outros.map((x) => <option key={x.id} value={x.id}>para {x.nome}</option>)}
                </select>
                <label className="flex items-center gap-1 text-sm" title="Se a mesma regra já existir lá com outra conta">
                  <input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} />
                  substituir as que já existem lá
                </label>
              </>
            )}
            {ocupado && <span className="text-sm">Copiando…</span>}
            <button className="botao ml-auto" onClick={() => setMarcadas(new Set())}>Limpar seleção</button>
          </div>
        )}
        <div className="overflow-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-left">
              <tr><th className="w-8 px-2 py-1">
                  <input type="checkbox" aria-label="Selecionar todas as da lista" disabled={!visiveis.length}
                    checked={visiveis.length > 0 && visiveis.every((r) => r.id && marcadas.has(r.id))}
                    onChange={(e) => {
                      const novo = new Set(marcadas);
                      visiveis.forEach((r) => r.id && (e.target.checked ? novo.add(r.id) : novo.delete(r.id)));
                      setMarcadas(novo);
                    }} />
                </th>
                <th className="px-2 py-1">Histórico (padrão)</th><th className="px-2 py-1">Tipo</th>
                <th className="px-2 py-1">Sentido</th><th className="px-2 py-1">Condições</th><th className="px-2 py-1">Conta</th>
                <th className="px-2 py-1">Descrição</th><th className="px-2 py-1">Empresa</th>
                <th className="px-2 py-1 text-right" title="Vezes em que a regra foi aprendida ou confirmada na conciliação">Usos</th>
                <th className="px-2 py-1 text-right"
                  title={`Dos ${amostras?.length ?? "…"} lançamentos mais recentes já gerados para o Alterdata, quantos esta regra classificaria hoje (é a que vence)`}>
                  Importados
                </th>
                <th className="px-2 py-1 text-right">Ações</th></tr>
            </thead>
            <tbody>
              {visiveis.map((r, i) => {
                const emp = r.empresaId ? porId.get(r.empresaId) : undefined;
                return (
                  <tr key={r.id ?? chaveRegra(r)} data-testid={`regra-${i}`}
                    className={`border-t ${r.id && marcadas.has(r.id) ? "bg-blue-50" : ""} ${r.ativa === false ? "text-slate-400" : ""}`}>
                    <td className="px-2 py-1">
                      <input type="checkbox" aria-label={`Selecionar ${r.padrao}`} checked={!!r.id && marcadas.has(r.id)} disabled={!r.id}
                        onChange={(e) => {
                          const novo = new Set(marcadas);
                          if (e.target.checked) novo.add(r.id!); else novo.delete(r.id!);
                          setMarcadas(novo);
                        }} />
                    </td>
                    <td className="px-2 py-1">
                      <span className="font-medium">{r.tipo === "alguma" ? termos(r.padrao).join(" · ") : r.padrao}</span>
                      {r.ativa === false && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-800">Pausada</span>}
                      {(r.prioridade ?? 0) !== 0 && (
                        <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${r.prioridade === 1 ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-600"}`}>
                          Prioridade {NOME_PRIORIDADE[r.prioridade!].toLowerCase()}
                        </span>
                      )}
                      {r.observacao && <span className="block text-xs text-slate-500" title="Observação">{r.observacao}</span>}
                    </td>
                    <td className="px-2 py-1 whitespace-nowrap">
                      <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${r.tipo === "igual" ? "bg-slate-100 text-slate-700" : "bg-violet-100 text-violet-800"}`}>
                        {NOME_TIPO[r.tipo]}
                      </span>
                    </td>
                    <td className={`px-2 py-1 ${r.ativa === false ? "" : r.sentido === "saida" ? "text-[var(--vermelho)]" : r.sentido === "entrada" ? "text-[var(--verde)]" : ""}`}>
                      {NOME_SENTIDO[r.sentido]}
                    </td>
                    <td className="px-2 py-1 text-xs text-slate-600" data-testid={`condicoes-${i}`}>
                      {condicoes(r, rotuloCb).join(" · ") || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-2 py-1">{rotuloConta(r.conta)}</td>
                    <td className="px-2 py-1 text-slate-600">{r.descricao}</td>
                    <td className="px-2 py-1" data-testid={`empresa-${i}`}>
                      {r.empresaId
                        ? <span className="font-semibold text-[var(--azul)]">{emp ? nomeEmpresa(emp) : "(empresa não encontrada)"}</span>
                        : <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">Todas as empresas</span>}
                    </td>
                    <td className="px-2 py-1 text-right">{r.usos}</td>
                    <td className="px-2 py-1 text-right" data-testid={`importados-${i}`}>
                      {!venceu ? "…" : venceu.get(r.id ?? "") ?? <span className="text-slate-400">0</span>}
                    </td>
                    <td className="px-2 py-1">
                      <div className="flex justify-end text-[var(--texto)]">
                        <MenuAcoes testId={`acoes-${i}`} itens={[
                          { rotulo: "Editar", explica: "Alterar esta regra", icone: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4", fazer: () => abrir("editar", r) },
                          r.ativa === false
                            ? { rotulo: "Reativar", explica: "Volta a classificar", icone: "M7 4v16l13-8z", fazer: () => pausar(r) }
                            : { rotulo: "Pausar", explica: "Para de classificar, sem excluir", icone: "M8 5v14M16 5v14", fazer: () => pausar(r) },
                          { rotulo: "Duplicar", explica: "Cria outra regra a partir desta", icone: "M8 8h12v12H8zM4 16V4h12", fazer: () => abrir("duplicar", r) },
                          { rotulo: "Excluir", explica: "Apaga a regra (pede confirmação)", icone: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14",
                            fazer: () => setAExcluir(r), perigo: true },
                        ]} />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {!visiveis.length && <tr><td colSpan={11} className="px-2 py-3 text-slate-500">Nenhuma regra.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <Janela titulo={form.modo === "editar" ? "Editar regra" : form.modo === "duplicar" ? "Duplicar regra" : "Nova regra"}
          onFechar={() => setForm(null)} testId="form-regra">
          {form.modo === "duplicar" && (
            <p className="rounded bg-blue-50 px-3 py-2 text-sm text-[var(--azul)]">
              Uma regra nova será criada a partir desta. Mude o que for diferente (a empresa, o sentido, a conta…).
            </p>
          )}
          <Secao titulo="1. Quando a regra vale">
            <Campo rotulo="Como comparar o histórico">
              <div className="grid grid-cols-3 gap-2" data-testid="form-tipos">
                {TIPOS.map((t) => (
                  <label key={t} title={EXPLICA_TIPO[t]}
                    className={`cursor-pointer rounded border p-2 ${form.tipo === t ? "border-[var(--azul)] bg-blue-50" : "border-[var(--borda)]"}`}>
                    <span className="flex items-center gap-2 font-medium">
                      <input type="radio" name="tipo" checked={form.tipo === t} onChange={() => setForm({ ...form, tipo: t })} />
                      {NOME_TIPO[t]}
                    </span>
                    <span className="block text-xs leading-snug text-slate-500">{EXPLICA_TIPO[t]}</span>
                  </label>
                ))}
              </div>
            </Campo>
            <Campo rotulo={ROTULO_TEXTO[form.tipo]}>
              <input className="campo w-full" autoFocus value={form.texto} data-testid="form-texto"
                placeholder={form.tipo === "alguma" ? "ex.: TARIFA; TAR; CESTA" : form.tipo === "igual" ? "ex.: SISPAG FORNECEDORES PIX QR CODE" : "ex.: PIX RECEBIDO"}
                onChange={(e) => setForm({ ...form, texto: e.target.value })} />
              {form.texto && padraoGravado(form.tipo, form.texto) !== form.texto.trim() && (
                <span className="text-xs text-slate-500">
                  Fica gravado como: {form.tipo === "alguma" ? termos(form.texto).join(" · ") : padraoGravado(form.tipo, form.texto)}
                </span>
              )}
            </Campo>
            <Campo rotulo="Exceto se o histórico tiver (opcional, separe com ;)">
              <input className="campo w-full" value={form.excecao} data-testid="form-excecao" placeholder="ex.: ESTORNO; DEVOL"
                onChange={(e) => setForm({ ...form, excecao: e.target.value })} />
            </Campo>
            <Campo rotulo="Sentido do lançamento">
              <div className="flex gap-2">
                {(["saida", "entrada", "ambos"] as const).map((s) => (
                  <label key={s} className={`flex flex-1 cursor-pointer items-center justify-center gap-1 rounded border px-2 py-1.5 ${form.sentido === s ? "border-[var(--azul)] bg-blue-50 font-medium" : "border-[var(--borda)]"}`}>
                    <input type="radio" name="sentido" className="sr-only" checked={form.sentido === s} onChange={() => setForm({ ...form, sentido: s })} />
                    {NOME_SENTIDO[s]}
                    <span className="text-xs text-slate-500">{s === "saida" ? "(débito)" : s === "entrada" ? "(crédito)" : "(os dois)"}</span>
                  </label>
                ))}
              </div>
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Valor de (opcional)">
                <input className="campo w-full" value={form.valorMin} placeholder="ex.: 0,01" data-testid="form-valor-min"
                  onChange={(e) => setForm({ ...form, valorMin: e.target.value })} />
              </Campo>
              <Campo rotulo="Valor até (opcional)">
                <input className="campo w-full" value={form.valorMax} placeholder="ex.: 50,00" data-testid="form-valor-max"
                  onChange={(e) => setForm({ ...form, valorMax: e.target.value })} />
              </Campo>
            </div>
            <span className="block text-xs text-slate-500">
              Sem sinal (vale para entrada e saída). Os dois iguais = valor exato (ex.: aluguel de 3.500,00).
            </span>
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Empresa">
                <select className="campo w-full" value={form.empresaId} onChange={(e) => setForm({ ...form, empresaId: e.target.value })}
                  data-testid="form-empresa">
                  <option value={TODAS}>Todas as empresas do escritório</option>
                  {empresas.map((e) => <option key={e.id} value={e.id}>Só {nomeEmpresa(e)}</option>)}
                </select>
              </Campo>
              <Campo rotulo="Conta bancária">
                <select className="campo w-full" value={form.contaBancaria} data-testid="form-conta-bancaria"
                  onChange={(e) => setForm({ ...form, contaBancaria: e.target.value })}>
                  <option value="">Todas as contas bancárias</option>
                  {contas.filter((c) => !form.empresaId || !c.empresaId || c.empresaId === form.empresaId || c.chave === form.contaBancaria)
                    .map((c) => <option key={c.id} value={c.chave}>Só {c.rotulo}</option>)}
                  {form.contaBancaria && !contas.some((c) => c.chave === form.contaBancaria) && (
                    <option value={form.contaBancaria}>Só {form.contaBancaria} (não cadastrada)</option>
                  )}
                </select>
              </Campo>
            </div>
          </Secao>

          <Secao titulo="2. O que ela faz">
            <Campo rotulo="Conta de contrapartida">
              <CampoConta codigo={form.conta} contas={mapa} onEscolher={(c) => setForm((x) => x && { ...x, conta: c })} testId="form-conta" />
            </Campo>
            <Campo rotulo="Descrição (histórico contábil)">
              <input className="campo w-full" value={form.descricao} placeholder="ex.: tarifa bancária   ou   recebimento de {complemento}"
                data-testid="form-descricao" onChange={(e) => setForm({ ...form, descricao: e.target.value })} />
              <span className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                Campos automáticos (clique para incluir):
                {CAMPOS_AUTOMATICOS.map(([campo, explica]) => (
                  <button key={campo} type="button" title={explica} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono hover:bg-slate-200"
                    onClick={() => setForm({ ...form, descricao: `${form.descricao.trimEnd()} ${campo}`.trim() })}>{campo}</button>
                ))}
              </span>
            </Campo>
          </Secao>

          <Secao titulo="3. Ajustes (opcional)">
            <div className="grid grid-cols-2 gap-3">
              <Campo rotulo="Prioridade">
                <select className="campo w-full" value={form.prioridade} data-testid="form-prioridade"
                  onChange={(e) => setForm({ ...form, prioridade: Number(e.target.value) })}>
                  <option value={1}>Alta: vence as outras do mesmo grupo</option>
                  <option value={0}>Normal</option>
                  <option value={-1}>Baixa: só se nenhuma outra servir</option>
                </select>
              </Campo>
              <Campo rotulo="Situação">
                <label className="flex h-[30px] items-center gap-2">
                  <input type="checkbox" checked={form.ativa} data-testid="form-ativa"
                    onChange={(e) => setForm({ ...form, ativa: e.target.checked })} />
                  {form.ativa ? "Ativa (classifica)" : "Pausada (não classifica)"}
                </label>
              </Campo>
            </div>
            <Campo rotulo="Observação interna">
              <input className="campo w-full" value={form.observacao} placeholder="ex.: combinado com o cliente em 11/2026"
                data-testid="form-observacao" onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
            </Campo>
          </Secao>

          <Experimente exemplo={exemplo} setExemplo={setExemplo} regra={regraDoForm(form)} />

          <div className="space-y-2 rounded-lg border border-[var(--borda)] p-3" data-testid="painel-teste">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rotulo">Testar com os lançamentos já importados</span>
              <span className="text-xs text-slate-500">
                {amostras === null ? "carregando…" : `${amostras.length} lançamentos mais recentes já gerados para o Alterdata`}
              </span>
              <button type="button" className="botao ml-auto" onClick={rodarTeste} disabled={!amostras?.length} data-testid="testar-regra">
                Testar
              </button>
            </div>
            {amostras?.length === 0 && <p className="text-xs text-slate-500">Ainda não há lançamentos gerados para o Alterdata para testar.</p>}
            {teste && <ResultadoDoTeste t={teste} rotuloConta={rotuloConta} />}
          </div>
          {erroForm && <p className="rounded bg-red-50 px-3 py-2 text-sm text-[var(--vermelho)]">{erroForm}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button className="botao" onClick={() => setForm(null)}>Cancelar</button>
            <button className="botao-principal" onClick={salvarForm} disabled={salvando} data-testid="form-salvar">
              {salvando ? "Salvando…" : form.modo === "editar" ? "Salvar alterações" : "Criar regra"}
            </button>
          </div>
        </Janela>
      )}

      {aExcluir && (
        <Janela titulo="Excluir regra?" onFechar={() => setAExcluir(null)} testId="popup-excluir-regra">
          <p className="text-slate-600">
            <b>{aExcluir.padrao}</b> → {rotuloConta(aExcluir.conta)}
            {" "}({!aExcluir.empresaId ? "todas as empresas"
              : porId.has(aExcluir.empresaId) ? `só ${nomeEmpresa(porId.get(aExcluir.empresaId)!)}` : "empresa não encontrada"}).
          </p>
          <p className="text-slate-600">Os lançamentos já classificados continuam como estão; os próximos extratos não usam mais esta regra.</p>
          <div className="flex justify-end gap-2">
            <button className="botao" autoFocus onClick={() => setAExcluir(null)}>Cancelar</button>
            <button className="rounded bg-[var(--vermelho)] px-3 py-1.5 text-sm font-medium text-white hover:brightness-110"
              onClick={confirmarExclusao}>Sim, excluir</button>
          </div>
        </Janela>
      )}
    </div>
  );
}

function Icone({ d }: { d: string }) {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
  );
}

type ItemAcao = { rotulo: string; explica: string; icone: string; fazer: () => void; perigo?: boolean };

/** Botão "Ações ▾" da linha: abre a lista de ações (por cima da tabela) e cada uma faz o que diz. */
function MenuAcoes({ itens, testId }: { itens: ItemAcao[]; testId: string }) {
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const fora = (e: MouseEvent) => {
      if (!lista.current?.contains(e.target as Node) && !botao.current?.contains(e.target as Node)) setPos(null);
    };
    const fechar = () => setPos(null);
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setPos(null); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", tecla);
    window.addEventListener("scroll", fechar, true);
    window.addEventListener("resize", fechar);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", tecla);
      window.removeEventListener("scroll", fechar, true);
      window.removeEventListener("resize", fechar);
    };
  }, [pos]);
  function alternar() {
    if (pos) { setPos(null); return; }
    const r = botao.current!.getBoundingClientRect();
    const right = window.innerWidth - r.right;
    setPos(window.innerHeight - r.bottom > 200 ? { top: r.bottom + 4, right } : { bottom: window.innerHeight - r.top + 4, right });
  }
  return (
    <>
      <button ref={botao} type="button" className="botao flex items-center gap-1 py-1" onClick={alternar}
        aria-haspopup="menu" aria-expanded={!!pos} data-testid={testId}>
        Ações <span aria-hidden className="text-slate-500">▾</span>
      </button>
      {pos && (
        <div ref={lista} role="menu" style={{ position: "fixed", ...pos }}
          className="z-50 w-64 overflow-hidden rounded-lg border border-[var(--borda)] bg-white py-1 text-sm shadow-xl">
          {itens.map((it) => (
            <button key={it.rotulo} type="button" role="menuitem"
              className={`flex w-full items-start gap-2 px-3 py-2 text-left hover:bg-slate-50 ${it.perigo ? "border-t border-[var(--borda)] text-[var(--vermelho)] hover:bg-red-50" : ""}`}
              onClick={() => { setPos(null); it.fazer(); }}>
              <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
                strokeLinecap="round" strokeLinejoin="round" aria-hidden className="mt-0.5 shrink-0"><path d={it.icone} /></svg>
              <span>
                <span className="block font-medium">{it.rotulo}</span>
                <span className={`block text-xs ${it.perigo ? "text-red-700/70" : "text-slate-500"}`}>{it.explica}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Janela sobre a página (fecha clicando fora; o Esc é tratado pela página). */
function Janela({ titulo, onFechar, testId, children }: {
  titulo: string; onFechar: () => void; testId: string; children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar(); }}>
      <div role="dialog" aria-modal="true" aria-label={titulo} data-testid={testId}
        className="max-h-[92vh] w-full max-w-3xl space-y-3 overflow-auto rounded-xl bg-white p-6 shadow-2xl">
        <h2 className="text-base font-semibold">{titulo}</h2>
        {children}
      </div>
    </div>
  );
}

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-lg border border-[var(--borda)] p-3">
      <legend className="px-1 text-sm font-semibold text-[var(--azul)]">{titulo}</legend>
      {children}
    </fieldset>
  );
}

/** Testa a regra do formulário com um histórico digitado, antes de salvar. */
function Experimente({ exemplo, setExemplo, regra }: {
  exemplo: { historico: string; valor: string }; setExemplo: (e: { historico: string; valor: string }) => void;
  regra: Regra | string;
}) {
  let resultado: { ok: boolean; texto: string } | null = null;
  if (exemplo.historico.trim() && typeof regra !== "string") {
    const valor = exemplo.valor.trim() ? parseValor(exemplo.valor) ?? 0 : (regra.sentido === "entrada" ? 1 : -1);
    const chave = normalizarHistorico(exemplo.historico);
    const abs = Math.abs(valor);
    const motivo = !casaTexto({ ...regra, excecao: "" }, chave) ? "o texto do histórico não bate com a regra"
      : !casaTexto(regra, chave) ? "o histórico tem um termo da exceção"
      : (regra.sentido === "entrada" && valor < 0) || (regra.sentido === "saida" && valor > 0)
        ? `o sentido não bate (a regra é de ${NOME_SENTIDO[regra.sentido].toLowerCase()}; use - para saída)`
      : exemplo.valor.trim() && regra.valorMin != null && abs < regra.valorMin ? `o valor é menor que ${formatarValor(regra.valorMin)}`
      : exemplo.valor.trim() && regra.valorMax != null && abs > regra.valorMax ? `o valor é maior que ${formatarValor(regra.valorMax)}`
      : regra.ativa === false ? "a regra está pausada" : "";
    if (motivo) resultado = { ok: false, texto: `Não vale: ${motivo}.` };
    else {
      const l = novoLancamento("2026-01-15", exemplo.historico, valor);
      const desc = regra.descricao ? montarDescricao(regra.descricao, regra, l) : descricaoPadrao(exemplo.historico);
      resultado = { ok: true, texto: `Vale${regra.contaBancaria ? " (na conta bancária escolhida)" : ""}: vai para a conta ` +
        `${regra.conta || "(escolha a conta)"}, histórico "Vr. ref. ${desc} conf. extrato".` };
    }
  }
  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3">
      <span className="rotulo block">Experimente: cole um histórico do extrato para ver se a regra pega</span>
      <div className="flex gap-2">
        <input className="campo flex-1" placeholder="ex.: PIX RECEBIDO JOAO DA SILVA 123.456.789-00" value={exemplo.historico}
          data-testid="exp-historico" onChange={(e) => setExemplo({ ...exemplo, historico: e.target.value })} />
        <input className="campo w-32" placeholder="valor (- saída)" value={exemplo.valor} data-testid="exp-valor"
          onChange={(e) => setExemplo({ ...exemplo, valor: e.target.value })} />
      </div>
      {typeof regra === "string" && exemplo.historico.trim() && <p className="text-sm text-amber-700">{regra}</p>}
      {resultado && (
        <p className={`text-sm font-medium ${resultado.ok ? "text-[var(--verde)]" : "text-[var(--vermelho)]"}`} data-testid="exp-resultado">
          {resultado.ok ? "✔" : "✖"} {resultado.texto}
        </p>
      )}
    </div>
  );
}

/** O que a regra faria com os lançamentos já importados: quantos pega, quantos vence, com quem disputa e o que muda. */
function ResultadoDoTeste({ t, rotuloConta }: { t: ResultadoTeste; rotuloConta: (c: string) => string }) {
  const nome = (r: Regra) => `"${r.tipo === "alguma" ? termos(r.padrao).join(" · ") : r.padrao}" (${NOME_TIPO[r.tipo].toLowerCase()}` +
    `${r.empresaId ? ", da empresa" : ""}) → ${r.conta}`;
  if (!t.pega) {
    return <p className="text-sm text-amber-700" data-testid="teste-resultado">
      Nenhum dos {t.analisados} lançamentos importados seria pego por esta regra. Confira o texto, o sentido e as condições.
    </p>;
  }
  return (
    <div className="space-y-2 text-sm" data-testid="teste-resultado">
      <p>
        <b>Pega {t.pega}</b> dos {t.analisados} lançamentos importados e <b>classificaria {t.vence}</b>
        {t.pega > t.vence && <> (nos outros {t.pega - t.vence}, outra regra vence)</>}.
        {t.vence > 0 && (t.mudaConta
          ? <span className="text-amber-700"> Em {t.mudaConta} deles a conta seria diferente da usada na importação.</span>
          : <span className="text-[var(--verde)]"> Em todos, a conta é a mesma usada na importação.</span>)}
      </p>
      {t.perdePara.length > 0 && (
        <p className="rounded bg-amber-50 px-2 py-1 text-amber-800" data-testid="teste-conflito">
          <b>Disputa com:</b> {t.perdePara.slice(0, 5).map(({ regra, n }) => `${nome(regra)} vence em ${n}`).join("; ")}.
          {" "}Para esta vencer, use prioridade alta ou deixe-a mais específica.
        </p>
      )}
      {t.tira.length > 0 && (
        <p className="rounded bg-blue-50 px-2 py-1 text-[var(--azul)]">
          <b>Passa na frente de:</b> {t.tira.slice(0, 5).map(({ regra, n }) => `${nome(regra)} em ${n}`).join("; ")}.
        </p>
      )}
      {t.exemplos.length > 0 && (
        <table className="w-full text-xs">
          <thead className="text-left text-slate-500">
            <tr><th className="py-0.5">Data</th><th>Histórico</th><th className="text-right">Valor</th><th className="pl-2">Conta usada</th><th>Com a regra</th></tr>
          </thead>
          <tbody>
            {t.exemplos.map(({ a, antes, depois }, i) => (
              <tr key={i} className={`border-t ${antes && antes !== depois ? "bg-amber-50" : ""}`}>
                <td className="py-0.5 whitespace-nowrap">{formatarData(a.l.data)}</td>
                <td>{a.l.historico}</td>
                <td className={`text-right whitespace-nowrap ${a.l.valor < 0 ? "text-[var(--vermelho)]" : ""}`}>{formatarValor(a.l.valor)}</td>
                <td className="pl-2">{antes ? rotuloConta(antes) : <span className="text-slate-400">(sem conta)</span>}</td>
                <td className={antes && antes !== depois ? "font-semibold text-amber-800" : ""}>{rotuloConta(depois)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Campo({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="rotulo block">{rotulo}</span>
      {children}
    </div>
  );
}
