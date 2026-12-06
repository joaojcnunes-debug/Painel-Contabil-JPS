"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { CampoConta, ID_LISTA_BANCOS, ListaPlano } from "@/components/conciliador2/CampoConta";
import { cnpjValido, consultarRazaoSocial, formatarCnpj, soDigitos } from "@/lib/conciliador2/cnpj";
import { conferir, saldosAcumulados } from "@/lib/conciliador2/conferencia";
import { dados, type ContaBancaria, type Empresa, type JaImportado, type TelaConciliacao } from "@/lib/conciliador2/dados";
import {
  chaveContaBancaria, chaveDoRotulo, filtrarPeriodo, formatarData, formatarValor, impressoes, normalizarHistorico, novoExtrato,
  novoLancamento, parseData,
  parseValor, periodoSugerido, rotuloConta, type Extrato, type Lancamento,
} from "@/lib/conciliador2/modelos";
import { AVISO_SALDO_OFX_FORA, ehOfx, lerOfx } from "@/lib/conciliador2/ofx";
import { lerTextoExtrato, temTexto } from "@/lib/conciliador2/pdf";
import { lerExtratoDePlanilha, linhasDoCsv } from "@/lib/conciliador2/planilhaExtrato";
import { ESCALAS, lerExtratoEscaneado, textoOcrDoPdf } from "@/lib/conciliador2/ocrTexto";
import { textoDoPdf } from "@/lib/conciliador2/pdfTexto";
import { contasDeBanco, type Conta } from "@/lib/conciliador2/plano";
import {
  baixar, contasDoLancamento, gerarAlterdata, historicoContabil, lerPlanilha,
} from "@/lib/conciliador2/planilhas";
import { aplicar, regraAprendida, regrasPedidas, type Regra } from "@/lib/conciliador2/regras";
import { memoria, type OpcoesLinha, type Rascunho } from "@/lib/conciliador2/rascunho";
import { candidatos, descricaoDoDocumento, lerDocumento, type DocumentoLido } from "@/lib/conciliador2/documento";
import { textoDoDocumento } from "@/lib/conciliador2/documentoArquivo";
import { avisoMesDoNome } from "@/lib/conciliador2/periodoArquivo";

const ORIGEM: Record<string, string> = { regra: "regra", manual: "manual", "": "PENDENTE" };

const NOME_TIPO_REGRA: Record<Regra["tipo"], string> = {
  contem: "contém", comeca: "começa com", termina: "termina com", todas: "todas as palavras", alguma: "qualquer um", igual: "igual",
};

/** Um documento lido na janela "Documentos": o que foi identificado, o lançamento escolhido e o histórico. */
type ItemDocumento = {
  arquivo: string; doc: DocumentoLido | null; erro: string; lancId: string; descricao: string; aplicar: boolean; texto?: string;
};

// a linha começa sem nenhuma opção: o usuário escolhe o que quer em cada lançamento
const OPCOES_PADRAO: OpcoesLinha = { iguais: false, lembrar: false, soEmpresa: false };

/** OFX costuma vir em Windows-1252 (CHARSET:1252); tenta UTF-8 primeiro. */
async function lerTexto(arquivo: File): Promise<string> {
  const bytes = await arquivo.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

const EXPLICACAO: Record<keyof OpcoesLinha, string> = {
  iguais: "Ao escolher a conta desta linha, os outros lançamentos deste extrato com o mesmo histórico (e o mesmo " +
    "sentido, entrada ou saída) recebem a mesma conta. Desmarcado: só esta linha.",
  lembrar: "O sistema guarda esta classificação e, nos próximos extratos, classifica sozinho os lançamentos com este " +
    "histórico. Desmarcado: vale só para esta conciliação.",
  soEmpresa: "A regra criada vale apenas para a empresa desta conciliação. Desmarcado: vale para todas as empresas " +
    "do escritório. Só conta quando \"Criar regra\" está marcado.",
};
const ROTULO: Record<keyof OpcoesLinha, string> = {
  iguais: "Aplicar aos iguais", lembrar: "Criar regra", soEmpresa: "Regra só desta empresa",
};

/** Ícone de traço (24×24) para os botões. */
function Icone({ d, tamanho = 16 }: { d: string; tamanho?: number }) {
  return (
    <svg width={tamanho} height={tamanho} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
  );
}

/** Texto de botão em duas linhas (uma palavra em cima da outra). */
function DuasLinhas({ a, b }: { a: string; b: string }) {
  return <span className="flex flex-col items-center text-center leading-tight"><span>{a}{" "}</span><span>{b}</span></span>;
}

/** Resumo das opções da linha num botão; ao clicar abre a lista com as três opções. */
function MenuOpcoes({ op, onChange, testId }: {
  op: OpcoesLinha; onChange: (qual: keyof OpcoesLinha, v: boolean) => void; testId: string;
}) {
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
    // abre para baixo; perto do fim da tela, para cima
    setPos(window.innerHeight - r.bottom > 260 ? { top: r.bottom + 4, right } : { bottom: window.innerHeight - r.top + 4, right });
  }
  const partes = [op.iguais && "Iguais", op.lembrar && (op.soEmpresa ? "Regra da empresa" : "Regra geral")].filter(Boolean);
  return (
    <>
      <button ref={botao} type="button" data-testid={testId} onClick={alternar} aria-expanded={!!pos} aria-haspopup="menu"
        aria-label={`Opções da linha: ${partes.length ? partes.join(", ") : "nenhuma"}`}
        title={`Opções da linha${partes.length ? `: ${partes.join(" · ")}` : " (nenhuma marcada)"}. Clique para escolher.`}
        className={`relative rounded border px-1.5 py-1 ${partes.length
          ? "border-[var(--azul)] bg-blue-50 text-[var(--azul)]"
          : "border-[var(--borda)] bg-white text-slate-500 hover:border-[var(--azul)] hover:text-[var(--azul)]"}`}>
        <Icone d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4" />
        {partes.length > 0 && (
          <span className="absolute -right-1 -top-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-[var(--azul)] px-0.5 text-[9px] font-bold text-white">
            {partes.length}
          </span>
        )}
      </button>
      {pos && (
        <div ref={lista} role="menu" style={{ position: "fixed", ...pos }}
          className="z-50 w-80 space-y-2 whitespace-normal rounded-lg border border-[var(--borda)] bg-white p-3 text-sm shadow-xl">
          {(["iguais", "lembrar", "soEmpresa"] as const).map((k) => {
            const desabilitada = k === "soEmpresa" && !op.lembrar;
            return (
              <label key={k} className={`flex cursor-pointer items-start gap-2 ${desabilitada ? "opacity-40" : ""}`}>
                <input type="checkbox" className="mt-1" checked={op[k]} disabled={desabilitada}
                  onChange={(e) => onChange(k, e.target.checked)} />
                <span>
                  <span className="font-medium">{ROTULO[k]}</span>
                  <span className="block text-xs leading-snug text-slate-500">{EXPLICACAO[k]}</span>
                </span>
              </label>
            );
          })}
        </div>
      )}
    </>
  );
}

const dataBr = (iso: string | null) => (iso ? formatarData(iso) : "");

/** PDF escaneado: OCR no navegador. Se o saldo não fechar, tenta outra resolução (o OCR erra dígitos
 *  diferentes em cada uma); se nenhuma fechar, fica a leitura com mais lançamentos e um aviso. */
async function lerEscaneado(f: File, bytes: ArrayBuffer, progresso: (t: string) => void): Promise<Extrato> {
  let melhor: Extrato | null = null;
  for (const [n, escala] of ESCALAS.entries()) {
    if (n) progresso(`O saldo não fechou; lendo ${f.name} de novo com outra nitidez (${n + 1}ª tentativa)…`);
    const ext = lerExtratoEscaneado(await textoOcrDoPdf(bytes, escala, progresso));
    if (ext.lancamentos.length && conferir(ext).ok) return ext;
    if (!melhor || ext.lancamentos.length > melhor.lancamentos.length) melhor = ext;
  }
  if (!melhor?.lancamentos.length) {
    throw new Error(`${f.name} é um PDF escaneado e o reconhecimento de texto não achou lançamentos nele.`);
  }
  melhor.avisos.push("PDF escaneado lido por reconhecimento de texto, mas o saldo não fechou: algum número pode ter " +
    "sido lido errado. Confira as linhas em vermelho com o PDF.");
  return melhor;
}

/** OFX ou PDF -> extrato. O arquivo é lido aqui no navegador: não vai para o servidor. */
async function lerArquivo(f: File, progresso: (t: string) => void): Promise<Extrato> {
  const bytes = await f.arrayBuffer();
  const inicio = new TextDecoder("latin1").decode(bytes.slice(0, 5));
  if (inicio === "%PDF-") {
    const texto = await textoDoPdf(bytes);
    if (!temTexto(texto)) return lerEscaneado(f, bytes, progresso);
    const ext = lerTextoExtrato(texto);
    if (!ext.lancamentos.length) {
      throw new Error(`${f.name}: não reconheci lançamentos neste PDF. O formato deste banco ainda não é conhecido ` +
        "(ou o PDF não é um extrato). Se for um extrato que você usa sempre, mande um exemplo para incluir o formato.");
    }
    return ext;
  }
  const nome = f.name.toLowerCase();
  if (/\.(xls|xlsx|xlsm)$/.test(nome)) return lerExtratoDePlanilha(lerPlanilha(bytes));
  const texto = await lerTexto(f);
  if (ehOfx(texto)) return lerOfx(texto);
  if (/\.(csv|txt)$/.test(nome)) return lerExtratoDePlanilha(linhasDoCsv(texto));
  throw new Error(`${f.name}: o site lê extratos em OFX, PDF, Excel (.xls/.xlsx) e CSV. Este arquivo não é nenhum deles.`);
}

export default function PaginaConciliacao() {
  // cadastros
  const [plano, setPlano] = useState<Conta[]>([]);
  const [regras, setRegras] = useState<Regra[]>([]);
  const mapaPlano = useMemo(() => new Map(plano.map((c) => [c.codigo, c])), [plano]);
  const contasBanco = useMemo(() => contasDeBanco(plano), [plano]); // sugestões da "Conta contábil do banco"
  const regraPorId = useMemo(() => new Map(regras.filter((r) => r.id).map((r) => [r.id!, r])), [regras]);

  // conciliação aberta
  const [arquivo, setArquivo] = useState("");
  const [ext, setExt] = useState<Extrato | null>(null); // o arquivo inteiro; a tela mostra o período
  const [, setVersao] = useState(0); // os lançamentos são alterados no lugar: força redesenhar
  const redesenhar = () => setVersao((v) => v + 1);
  const [empresa, setEmpresa] = useState<{ id: string | null; codigo: string; nome: string; cnpj: string }>(
    { id: null, codigo: "", nome: "", cnpj: "" });
  const [contaBancaria, setContaBancaria] = useState<{ id: string | null; chave: string; rotulo: string }>(
    { id: null, chave: "", rotulo: "" });
  const [contaBanco, setContaBanco] = useState("");
  const [periodo, setPeriodo] = useState({ ini: "", fim: "", so: true });
  const [ja, setJa] = useState<Map<string, JaImportado>>(new Map());
  const [incluirJa, setIncluirJa] = useState(false);
  // opções de cada lançamento (aplicar aos iguais, lembrar, só para esta empresa); linha não mexida = tudo marcado
  const [opcoes, setOpcoes] = useState<Map<string, OpcoesLinha>>(new Map());
  const opcoesDe = (l: Lancamento): OpcoesLinha => opcoes.get(l.id) ?? OPCOES_PADRAO;
  const mudarOpcao = (l: Lancamento, qual: keyof OpcoesLinha, valor: boolean) =>
    setOpcoes((m) => new Map(m).set(l.id, { ...(m.get(l.id) ?? OPCOES_PADRAO), [qual]: valor }));
  const empresaGravada = useRef<Promise<string | null> | null>(null); // cadastro da empresa feito ao aprender
  // conciliação salva (Histórico): salvar de novo atualiza a mesma; "salvo" = nada a perder
  const [conciliacaoId, setConciliacaoId] = useState<string | null>(null);
  const [importacaoId, setImportacaoId] = useState<string | null>(null);
  const [salvoEm, setSalvoEm] = useState("");
  const [salvo, setSalvo] = useState(true);
  const mudou = () => setSalvo(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [confirmarExclusao, setConfirmarExclusao] = useState(false); // janela "Excluir conciliação?"
  // documentos lidos (nota, boleto, ART, comprovante…): janela para conferir e aplicar no histórico dos lançamentos
  const entradaDocs = useRef<HTMLInputElement>(null);
  const alvoDoc = useRef<string | null>(null); // lançamento da linha em que clicou no clipe (null = achar pelo valor)
  const [leitura, setLeitura] = useState<{ itens: ItemDocumento[]; progresso: string } | null>(null);
  // depois de desprezar (ou trazer de volta) uma linha: oferta de fazer o mesmo com as outras de mesmo histórico
  const [oferta, setOferta] = useState<{ ids: string[]; historico: string; valor: boolean } | null>(null);
  const entrada = useRef<HTMLInputElement>(null);

  // a tela como está, para guardar ao ir para outra aba (ver `rascunho`)
  const atual = useRef<Rascunho | null>(null);
  atual.current = ext ? { arquivo, ext, empresa, contaBancaria, contaBanco, periodo, ja, incluirJa, opcoes,
    conciliacaoId, importacaoId, salvoEm, salvo, msg, avisos } : null;
  useEffect(() => () => { if (atual.current) memoria.rascunho = atual.current; }, []);

  function restaurar(r: Rascunho) {
    setArquivo(r.arquivo); setExt(r.ext); setEmpresa(r.empresa); setContaBancaria(r.contaBancaria);
    setContaBanco(r.contaBanco); setPeriodo(r.periodo); setJa(r.ja); setIncluirJa(r.incluirJa); setOpcoes(r.opcoes);
    setConciliacaoId(r.conciliacaoId); setImportacaoId(r.importacaoId); setSalvoEm(r.salvoEm); setSalvo(r.salvo);
    setMsg(r.msg); setAvisos(r.avisos);
    window.history.replaceState(null, "", r.conciliacaoId ? `/conciliador-2?conciliacao=${r.conciliacaoId}` : "/conciliador-2");
  }

  useEffect(() => {
    dados().plano().then(setPlano);
    dados().regras().then(setRegras);
    // aberta pelo Histórico: /?conciliacao=<id> (conciliação salva) ou /?importacao=<id> (arquivo gerado)
    const busca = new URLSearchParams(window.location.search);
    const id = busca.get("conciliacao");
    const imp = busca.get("importacao");
    // voltando de outra aba: a conciliação que estava aberta volta como estava
    const r = memoria.rascunho;
    const outra = (id && id !== r?.conciliacaoId) || !!imp;
    if (r && (!outra || (!r.salvo && !confirm(`A conciliação de ${r.arquivo} tem alterações que não foram salvas. ` +
      "Abrir a outra mesmo assim? (Cancelar volta para ela.)")))) {
      restaurar(r);
      return;
    }
    memoria.rascunho = null;
    if (id) reabrir(id);
    else if (imp) reabrirImportacao(imp);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só ao abrir a página
  }, []);

  // Esc fecha a janela de confirmação da exclusão
  useEffect(() => {
    if (!confirmarExclusao) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setConfirmarExclusao(false); };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [confirmarExclusao]);

  // aviso do navegador ao fechar/recarregar com alterações não salvas
  useEffect(() => {
    if (salvo || !ext) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [salvo, ext]);

  const podeDescartar = (acao: string) =>
    !ext || salvo || confirm(`A conciliação de ${arquivo} tem alterações que não foram salvas. ${acao}`);

  // ---------------------------------------------------------------- visão do período
  const ini = parseData(periodo.ini);
  const fim = parseData(periodo.fim);
  const visao = ext ? filtrarPeriodo(ext, periodo.so ? ini : null, periodo.so ? fim : null) : null;
  const impressaoDe = useMemo(() => {
    const m = new Map<string, string>();
    if (ext) impressoes(ext.lancamentos).forEach((imp, i) => m.set(ext.lancamentos[i].id, imp));
    return m;
  }, [ext]);
  const jaDe = (l: Lancamento) => ja.get(impressaoDe.get(l.id) ?? "");
  // desprezados: fora da conferência do saldo, do arquivo do Alterdata, do Excel e das pendências
  const desprezados = visao ? visao.lancamentos.filter((l) => l.desprezado) : [];
  const contaveis = visao ? { ...visao, lancamentos: visao.lancamentos.filter((l) => !l.desprezado) } : null;
  const res = contaveis ? conferir(contaveis) : null;
  // saldo acumulado e linhas divergentes, pelo id (as desprezadas não têm saldo)
  const acumuladoDe = new Map<string, number | null>();
  const divergenteDe = new Set<string>();
  if (contaveis) {
    const s = saldosAcumulados(contaveis);
    contaveis.lancamentos.forEach((l, i) => { acumuladoDe.set(l.id, s[i]); if (res?.divergentes.has(i)) divergenteDe.add(l.id); });
  }
  const exportaveis = contaveis ? contaveis.lancamentos.filter((l) => incluirJa || !jaDe(l)) : [];
  const pendentes = exportaveis.filter((l) => !l.contrapartida).length;
  const fora = ext && visao ? ext.lancamentos.length - visao.lancamentos.length : 0;
  const foraImportados = ext && !periodo.so && (ini || fim)
    ? ext.lancamentos.filter((l) => (ini && l.data < ini) || (fim && l.data > fim)).length : 0;
  const qtdJa = visao ? visao.lancamentos.filter((l) => jaDe(l)).length : 0;

  // ---------------------------------------------------------------- abrir
  async function abrir(f: File) {
    if (!podeDescartar("Abrir outro extrato mesmo assim?")) return;
    setMsg({ ok: true, texto: `Lendo ${f.name}…` });
    let novo: Extrato;
    try {
      novo = await lerArquivo(f, (texto) => setMsg({ ok: true, texto }));
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
      return;
    }
    // nome diz um mês, lançamentos de outro (ex.: "Extrato 01-2026.ofx" com dezembro dentro): aviso no topo
    const outroMes = avisoMesDoNome(f.name, novo.lancamentos.map((l) => l.data));
    if (outroMes) novo.avisos.unshift(outroMes);
    const [pIni, pFim] = periodoSugerido(novo);

    // conta bancária e empresa já conhecidas (o OFX não traz o CNPJ; o PDF costuma trazer)
    const chave = chaveContaBancaria(novo);
    const [contas, empresas, regrasAtuais] = await Promise.all([dados().contasBancarias(), dados().empresas(), dados().regras()]);
    const cb: ContaBancaria | undefined = contas.find((c) => c.chave === chave);
    const emp: Empresa | undefined = (cb?.empresaId ? empresas.find((e) => e.id === cb.empresaId) : undefined)
      ?? (novo.cnpj ? empresas.find((e) => e.cnpj === soDigitos(novo.cnpj)) : undefined);
    // regras: as da empresa (se já conhecida) e as gerais
    setRegras(regrasAtuais);
    const n = aplicar(regrasAtuais, novo.lancamentos, emp?.id ?? null, chave);
    empresaGravada.current = null;
    setEmpresa({ id: emp?.id ?? null, codigo: emp?.codigoAlterdata ?? "", nome: emp?.nome ?? novo.empresa,
      cnpj: emp?.cnpj ? formatarCnpj(emp.cnpj) : novo.cnpj });
    // PDF com CNPJ: a empresa cadastrada ou a razão social oficial (o nome do PDF costuma vir cortado)
    if (!emp && novo.cnpj) cnpjDigitado(novo.cnpj, novo.empresa);
    setContaBancaria({ id: cb?.id ?? null, chave, rotulo: cb?.rotulo || rotuloConta(novo) });
    setContaBanco(cb?.contaContabil ?? "");
    setPeriodo((p) => ({ ...p, ini: dataBr(pIni), fim: dataBr(pFim) }));

    // controle de duplicidade
    const mapa = new Map<string, JaImportado>();
    if (cb) for (const j of await dados().jaImportados(cb.id, impressoes(novo.lancamentos))) mapa.set(j.impressao, j);
    setJa(mapa);
    setIncluirJa(false);

    setArquivo(f.name);
    setOpcoes(new Map());
    setExt(novo);
    setAvisos(novo.avisos);
    setConciliacaoId(null); // extrato novo: salvar cria outra conciliação no Histórico
    setImportacaoId(null);
    setSalvoEm("");
    setSalvo(mapa.size >= novo.lancamentos.length); // tudo já importado: não há o que perder
    window.history.replaceState(null, "", "/conciliador-2");
    setMsg({ ok: true, texto: `${f.name}: ${novo.lancamentos.length} lançamentos, ${n} classificados pelas regras.` +
      (mapa.size ? ` ${mapa.size} já tinham sido importados.` : "") });
  }

  function novaConciliacao() {
    if (!podeDescartar("Descartar as alterações?")) return;
    limparTela();
    entrada.current?.click();
  }

  /** Limpar ou excluir a conciliação aberta. Antes, grava as regras pedidas nas linhas ("Criar regra"): elas valem
   *  para os próximos extratos mesmo que esta conciliação saia. `excluir`: a salva sai também do Histórico. */
  async function limparOuExcluir(excluir: boolean) {
    setConfirmarExclusao(false);
    if (!ext) return;
    let n = 0;
    try {
      n = await gravarRegrasMarcadas();
    } catch (e) {
      setMsg({ ok: false, texto: `Não limpei a tela: as regras pedidas não foram gravadas (${(e as Error).message}). Tente de novo.` });
      return;
    }
    try {
      if (excluir && conciliacaoId) await dados().excluirConciliacao(conciliacaoId);
    } catch (e) {
      setMsg({ ok: false, texto: `Não excluí a conciliação: ${(e as Error).message}` });
      return;
    }
    const nome = arquivo;
    const manteve = !excluir && conciliacaoId;
    limparTela();
    setMsg({ ok: true, texto: (excluir ? `Conciliação de ${nome} excluída.`
      : manteve ? `Tela limpa. A conciliação de ${nome} continua no Histórico.` : `Tela limpa (${nome}).`) + textoRegras(n) });
  }

  const textoRegras = (n: number) => (n ? ` ${n === 1 ? "1 regra pedida foi gravada" : `${n} regras pedidas foram gravadas`}.` : "");

  /** Grava de uma vez as regras pedidas ("Criar regra") em todas as linhas com conta. Só o que é novo ou mudou.
   *  Devolve quantas gravou; erro sobe (quem chama decide). */
  async function gravarRegrasMarcadas(): Promise<number> {
    if (!ext) return 0;
    const marcadas = ext.lancamentos.filter((l) => !l.desprezado && l.contrapartida && opcoesDe(l).lembrar);
    if (!marcadas.length) return 0;
    const itens = [];
    for (const l of marcadas) itens.push({ l, empresaId: opcoesDe(l).soEmpresa ? await empresaDaRegra() : null });
    const novas = regrasPedidas(regras, itens);
    if (!novas.length) return 0;
    await dados().salvarRegras(novas);
    setRegras(await dados().regras());
    return novas.length;
  }

  function limparTela() {
    memoria.rascunho = null;
    setExt(null); setArquivo(""); setAvisos([]); setMsg(null); setJa(new Map()); setSalvo(true); setOpcoes(new Map()); setOferta(null);
    setConciliacaoId(null); setImportacaoId(null); setSalvoEm("");
    window.history.replaceState(null, "", "/conciliador-2");
    empresaGravada.current = null;
    setEmpresa({ id: null, codigo: "", nome: "", cnpj: "" });
    setContaBancaria({ id: null, chave: "", rotulo: "" });
    setContaBanco("");
    setPeriodo((p) => ({ ...p, ini: "", fim: "" }));
  }

  // ---------------------------------------------------------------- saldos (os da tela são os do período)
  function editarSaldo(qual: "ini" | "fim", texto: string) {
    if (!ext) return;
    const v = texto.trim() ? parseValor(texto) : null;
    const pIni = periodo.so ? ini : null;
    const pFim = periodo.so ? fim : null;
    const antes = ext.lancamentos.filter((l) => !l.desprezado && pIni && l.data < pIni).reduce((s, l) => s + l.valor, 0);
    const depois = ext.lancamentos.filter((l) => !l.desprezado && pFim && l.data > pFim).reduce((s, l) => s + l.valor, 0);
    const novo = v === null ? null : qual === "ini" ? v - antes : v + depois;
    if ((qual === "ini" ? ext.saldoInicial : ext.saldoFinal) === novo) return;
    if (qual === "ini") ext.saldoInicial = novo;
    else ext.saldoFinal = novo;
    mudou();
    redesenhar();
  }

  // ---------------------------------------------------------------- classificar
  async function classificar(l: Lancamento, codigo: string) {
    if (!ext) return;
    const op = opcoesDe(l);
    l.contrapartida = codigo;
    l.origem = codigo ? "manual" : "";
    l.regraId = undefined;
    const n = op.iguais ? copiarParaIguais(l) : 0;
    mudou();
    redesenhar();
    if (n) setMsg({ ok: true, texto: `Conta aplicada também em ${n} lançamento(s) com o mesmo histórico.` });
    if (op.lembrar && codigo) await aprender(l, op.soEmpresa);
  }

  /** Copia a conta e a descrição da linha para as outras do extrato com o mesmo histórico e o mesmo sentido
   *  (menos as já classificadas à mão). Devolve quantas mudaram. */
  function copiarParaIguais(l: Lancamento): number {
    if (!ext) return 0;
    const chave = normalizarHistorico(l.historico);
    const alvos = ext.lancamentos.filter((x) => x !== l && normalizarHistorico(x.historico) === chave
      && (x.valor > 0) === (l.valor > 0) && x.origem !== "manual");
    for (const x of alvos) {
      x.contrapartida = l.contrapartida;
      x.origem = l.contrapartida ? "manual" : "";
      x.regraId = undefined;
      x.descricao = l.descricao;
    }
    return alvos.length;
  }

  /** Marcar uma opção numa linha que JÁ tem conta faz a ação na hora (antes só valia ao escolher a conta depois). */
  async function trocarOpcao(l: Lancamento, qual: keyof OpcoesLinha, valor: boolean) {
    const op = { ...opcoesDe(l), [qual]: valor };
    mudarOpcao(l, qual, valor);
    if (!valor || !l.contrapartida) return;
    if (qual === "iguais") {
      const n = copiarParaIguais(l);
      if (n) { mudou(); redesenhar(); }
      setMsg({ ok: true, texto: n ? `Conta aplicada em ${n} lançamento(s) com o mesmo histórico.`
        : "Não há outros lançamentos sem conta com o mesmo histórico neste extrato." });
    } else if (qual === "lembrar" && await aprender(l, op.soEmpresa)) {
      setMsg({ ok: true, texto: `Regra criada: "${l.historico}" vai para a conta ${l.contrapartida}` +
        `${op.soEmpresa ? " (só nesta empresa)" : ""}. Ela vale nos próximos extratos.` });
    }
  }

  /** Lê os documentos (um por vez, no navegador), acha o lançamento de cada um pelo valor e pela data e abre a janela
   *  para conferir. `alvoId`: o lançamento da linha em que clicou no clipe (o primeiro documento vai para ele). */
  async function lerDocumentos(arquivos: File[], alvoId: string | null) {
    if (!visao) return;
    const itens: ItemDocumento[] = arquivos.map((f) => ({ arquivo: f.name, doc: null, erro: "", lancId: "", descricao: "", aplicar: false }));
    setLeitura({ itens: [...itens], progresso: "" });
    const usados = new Set<string>();
    for (const [n, f] of arquivos.entries()) {
      const prefixo = arquivos.length > 1 ? `Documento ${n + 1} de ${arquivos.length} (${f.name}): ` : `${f.name}: `;
      setLeitura({ itens: [...itens], progresso: `${prefixo}lendo…` });
      try {
        const texto = await textoDoDocumento(f, (t) => setLeitura({ itens: [...itens], progresso: prefixo + t }));
        const doc = lerDocumento(texto, soDigitos(empresa.cnpj));
        const cands = candidatos(doc, visao.lancamentos);
        const lanc = (n === 0 && alvoId ? visao.lancamentos.find((l) => l.id === alvoId) : undefined)
          ?? cands.find((c) => !usados.has(c.id));
        if (lanc) {
          usados.add(lanc.id);
          // o valor do lançamento escolhido passa a ser o "lido" (o OCR pode ter lido o mesmo valor de jeitos diferentes)
          if (doc.valores.includes(Math.abs(lanc.valor))) {
            doc.valores = [Math.abs(lanc.valor), ...doc.valores.filter((v) => v !== Math.abs(lanc.valor))];
          }
        }
        itens[n] = { arquivo: f.name, doc, erro: "", lancId: lanc?.id ?? "", aplicar: !!lanc, texto,
          descricao: descricaoDoDocumento(doc, (lanc?.valor ?? -1) > 0) };
      } catch (e) {
        itens[n] = { ...itens[n], erro: (e as Error).message };
      }
    }
    setLeitura({ itens: [...itens], progresso: "" });
  }

  function mudarItem(i: number, campos: Partial<ItemDocumento>) {
    setLeitura((x) => {
      if (!x) return x;
      const itens = [...x.itens];
      const novo = { ...itens[i], ...campos };
      // trocou o lançamento: o verbo segue o sentido (pgto / receb.), se a descrição ainda é a sugerida
      if (campos.lancId !== undefined && novo.doc) {
        const antes = visao?.lancamentos.find((l) => l.id === itens[i].lancId);
        const depois = visao?.lancamentos.find((l) => l.id === campos.lancId);
        if (novo.descricao === descricaoDoDocumento(novo.doc, (antes?.valor ?? -1) > 0)) {
          novo.descricao = descricaoDoDocumento(novo.doc, (depois?.valor ?? -1) > 0);
        }
        novo.aplicar = !!campos.lancId;
      }
      itens[i] = novo;
      return { ...x, itens };
    });
  }

  function aplicarDocumentos() {
    if (!leitura || !visao) return;
    let n = 0;
    for (const it of leitura.itens) {
      const l = visao.lancamentos.find((x) => x.id === it.lancId);
      if (!it.aplicar || !it.doc || !l) continue;
      l.descricao = it.descricao.trim();
      l.documento = { arquivo: it.arquivo, tipo: it.doc.tipo, numero: it.doc.numero, fornecedor: it.doc.fornecedor, cnpj: it.doc.cnpj };
      n += 1;
    }
    setLeitura(null);
    if (n) {
      mudou();
      redesenhar();
      setMsg({ ok: true, texto: `${n} documento(s) aplicado(s): o histórico dos lançamentos foi preenchido. Confira e salve a conciliação.` });
    }
  }

  /** Despreza (ou traz de volta) a linha; se houver outras com o mesmo histórico, oferece fazer o mesmo com elas. */
  function desprezar(l: Lancamento, valor: boolean) {
    if (!visao) return;
    l.desprezado = valor || undefined;
    const chave = normalizarHistorico(l.historico);
    const iguais = visao.lancamentos.filter((x) => x !== l && !!x.desprezado !== valor && normalizarHistorico(x.historico) === chave);
    setOferta(iguais.length ? { ids: iguais.map((x) => x.id), historico: l.historico, valor } : null);
    mudou();
    redesenhar();
  }
  function aceitarOferta() {
    if (!oferta || !ext) return;
    const ids = new Set(oferta.ids);
    ext.lancamentos.forEach((x) => { if (ids.has(x.id)) x.desprezado = oferta.valor || undefined; });
    setOferta(null);
    mudou();
    redesenhar();
  }

  async function mudarDescricao(l: Lancamento, descricao: string) {
    if (!ext || descricao === l.descricao) return;
    const op = opcoesDe(l);
    const chave = normalizarHistorico(l.historico);
    const alvos = op.iguais
      ? ext.lancamentos.filter((x) => normalizarHistorico(x.historico) === chave && (x.valor > 0) === (l.valor > 0))
      : [l];
    for (const x of alvos) x.descricao = descricao;
    mudou();
    redesenhar();
    if (op.lembrar && l.contrapartida && l.origem === "manual") await aprender(l, op.soEmpresa);
  }

  /** Id da empresa da conciliação para a regra; se ainda não está cadastrada (só nome/CNPJ na tela), cadastra uma vez. */
  async function empresaDaRegra(): Promise<string | null> {
    if (empresa.id) return empresa.id;
    if (!empresa.nome.trim() && !soDigitos(empresa.cnpj)) return null;
    empresaGravada.current ??= dados().salvarEmpresa({ cnpj: soDigitos(empresa.cnpj),
      nome: empresa.nome.trim() || formatarCnpj(empresa.cnpj), codigoAlterdata: empresa.codigo.trim() })
      .then((e) => { setEmpresa((x) => ({ ...x, id: e.id })); return e.id; })
      .catch((e) => { empresaGravada.current = null; throw e; });
    return empresaGravada.current;
  }

  /** Cria (ou atualiza) a regra a partir da linha. Devolve true se gravou. */
  async function aprender(l: Lancamento, soEmpresa: boolean): Promise<boolean> {
    try {
      const r = regraAprendida(regras, l, soEmpresa ? await empresaDaRegra() : null);
      if (!r) return false;
      await dados().salvarRegras([r]);
      setRegras(await dados().regras());
      return true;
    } catch (e) {
      setMsg({ ok: false, texto: `Classificado, mas a regra não foi salva: ${(e as Error).message}` });
      return false;
    }
  }

  // ---------------------------------------------------------------- empresa pelo CNPJ
  /** Empresa já cadastrada com esse CNPJ; senão a razão social oficial (BrasilAPI). `nomeDoArquivo` é o
   *  nome que veio no extrato: fica se a consulta não responder, e é trocado pela razão social se responder. */
  async function cnpjDigitado(valor: string, nomeDoArquivo = "") {
    const d = soDigitos(valor);
    setEmpresa((e) => ({ ...e, cnpj: valor }));
    if (!cnpjValido(d)) return;
    const conhecida = (await dados().empresas()).find((e) => e.cnpj === d);
    if (conhecida) {
      setEmpresa({ id: conhecida.id, codigo: conhecida.codigoAlterdata, nome: conhecida.nome, cnpj: formatarCnpj(d) });
      // empresa identificada agora: as regras só dela passam a valer nos lançamentos ainda não classificados à mão
      if (ext && empresa.id !== conhecida.id && aplicar(regras.filter((r) => r.empresaId === conhecida.id), ext.lancamentos, conhecida.id,
        contaBancaria.chave || chaveDoRotulo(contaBancaria.rotulo))) {
        mudou();
        redesenhar();
      }
      return;
    }
    setEmpresa((e) => ({ ...e, cnpj: formatarCnpj(d) }));
    const nome = await consultarRazaoSocial(d);
    if (nome) {
      setEmpresa((e) => (soDigitos(e.cnpj) === d && (!e.nome || e.nome === nomeDoArquivo) ? { ...e, nome } : e));
    }
  }

  /** Extrato sem banco/conta: a conta digitada que já está cadastrada traz a conta contábil, a empresa e os já importados. */
  async function contaDigitada(rotulo: string) {
    if (!ext || contaBancaria.id) return; // já ligada a uma conta cadastrada
    const chave = chaveDoRotulo(rotulo);
    if (!chave) return;
    const [contas, empresas] = await Promise.all([dados().contasBancarias(), dados().empresas()]);
    const cb = contas.find((c) => c.chave === chave);
    if (!cb) return;
    setContaBancaria({ id: cb.id, chave, rotulo: cb.rotulo });
    if (!contaBanco) setContaBanco(cb.contaContabil);
    const emp = cb.empresaId ? empresas.find((x) => x.id === cb.empresaId) : undefined;
    if (emp && !empresa.id && !empresa.nome.trim() && !soDigitos(empresa.cnpj)) {
      setEmpresa({ id: emp.id, codigo: emp.codigoAlterdata, nome: emp.nome, cnpj: emp.cnpj ? formatarCnpj(emp.cnpj) : "" });
    }
    const mapa = new Map<string, JaImportado>();
    for (const j of await dados().jaImportados(cb.id, impressoes(ext.lancamentos))) mapa.set(j.impressao, j);
    setJa(mapa);
    setMsg({ ok: true, texto: `Conta bancária ${cb.rotulo} já cadastrada: conta contábil preenchida` +
      (mapa.size ? ` e ${mapa.size} lançamento(s) marcados como já importados.` : ".") });
  }

  // ---------------------------------------------------------------- gerar
  /** Grava empresa e conta bancária; devolve os ids já gravados (o estado da tela só atualiza depois). */
  async function salvarCadastros(): Promise<{ empresaId: string | null; contaBancariaId: string | null }> {
    let empresaId = empresa.id ?? (empresaGravada.current ? await empresaGravada.current : null);
    if (empresa.nome.trim() || soDigitos(empresa.cnpj)) {
      const e = await dados().salvarEmpresa({ id: empresaId ?? undefined, cnpj: soDigitos(empresa.cnpj),
        nome: empresa.nome.trim() || formatarCnpj(empresa.cnpj), codigoAlterdata: empresa.codigo.trim() });
      empresaId = e.id;
      setEmpresa((x) => ({ ...x, id: e.id }));
    }
    // extrato sem banco/conta (PDF, planilha): a chave sai do que foi digitado em "Banco / Agência - Conta"
    const chave = contaBancaria.chave || chaveDoRotulo(contaBancaria.rotulo);
    if (!chave) return { empresaId, contaBancariaId: null };
    if (!contaBancaria.chave) setContaBancaria((x) => ({ ...x, chave }));
    const cb = await dados().salvarContaBancaria({ id: contaBancaria.id ?? undefined, chave,
      rotulo: contaBancaria.rotulo.trim() || contaBancaria.chave, empresaId, contaContabil: contaBanco });
    setContaBancaria((x) => ({ ...x, id: cb.id }));
    return { empresaId, contaBancariaId: cb.id };
  }

  // ---------------------------------------------------------------- salvar e reabrir (Histórico)
  /** Grava a tela inteira. Com conciliacaoId, atualiza a mesma conciliação. */
  async function guardarConciliacao(ids: { empresaId: string | null; contaBancariaId: string | null },
    impId: string | null) {
    if (!ext || !visao) return;
    const tela: TelaConciliacao = { versao: 1, arquivo, extrato: ext, empresa: { ...empresa, id: ids.empresaId },
      contaBancaria: { ...contaBancaria, id: ids.contaBancariaId }, contaBanco, periodo, incluirJa, opcoes: [...opcoes] };
    const r = await dados().salvarConciliacao({
      id: conciliacaoId ?? undefined, empresaId: ids.empresaId, contaBancariaId: ids.contaBancariaId, importacaoId: impId,
      empresaNome: [empresa.codigo.trim(), empresa.nome.trim()].filter(Boolean).join(" - "),
      contaRotulo: contaBancaria.rotulo, arquivoOrigem: arquivo, periodoInicio: ini, periodoFim: fim,
      quantidade: visao.lancamentos.length, pendentes, tela,
    });
    setConciliacaoId(r.id);
    setImportacaoId(r.importacaoId);
    setSalvoEm(r.salvoEm);
    setSalvo(true);
    window.history.replaceState(null, "", `/conciliador-2?conciliacao=${r.id}`);
  }

  async function salvarConciliacao() {
    if (!ext) return;
    try {
      await guardarConciliacao(await salvarCadastros(), importacaoId);
      const n = await gravarRegrasMarcadas().catch((e) => { throw new Error(`a conciliação foi salva, mas as regras pedidas não: ${(e as Error).message}`); });
      setMsg({ ok: true, texto: `Conciliação salva às ${new Date().toLocaleTimeString("pt-BR")}. Ela fica no Histórico, ` +
        "de onde pode ser reaberta." + textoRegras(n) });
    } catch (e) {
      setMsg({ ok: false, texto: `Não salvei a conciliação: ${(e as Error).message}` });
    }
  }

  async function reabrir(id: string) {
    setMsg({ ok: true, texto: "Abrindo a conciliação salva…" });
    try {
      const c = await dados().conciliacao(id);
      if (!c) { setMsg({ ok: false, texto: "Essa conciliação não existe mais (pode ter sido excluída)." }); return; }
      const t = c.tela;
      setArquivo(t.arquivo);
      setExt(t.extrato);
      setAvisos(t.extrato.avisos ?? []);
      empresaGravada.current = null;
      setEmpresa(t.empresa);
      setContaBancaria(t.contaBancaria);
      setContaBanco(t.contaBanco);
      setPeriodo(t.periodo);
      setIncluirJa(t.incluirJa);
      setOpcoes(new Map(t.opcoes ?? []));
      setConciliacaoId(c.id);
      setImportacaoId(c.importacaoId);
      setSalvoEm(c.salvoEm);
      setSalvo(true);
      const mapa = new Map<string, JaImportado>();
      if (t.contaBancaria.id) {
        for (const j of await dados().jaImportados(t.contaBancaria.id, impressoes(t.extrato.lancamentos))) mapa.set(j.impressao, j);
      }
      setJa(mapa);
      setMsg({ ok: true, texto: `Conciliação salva em ${new Date(c.salvoEm).toLocaleString("pt-BR")}` +
        `${c.salvoPor ? ` por ${c.salvoPor}` : ""} reaberta (${t.arquivo}).` });
    } catch (e) {
      setMsg({ ok: false, texto: `Não consegui abrir a conciliação: ${(e as Error).message}` });
    }
  }

  /** Arquivo gerado para o Alterdata: abre a conciliação salva ligada a ele; se não houver (gerado antes de existir
   *  o Salvar), remonta a tela com os lançamentos que foram no arquivo (sem saldos nem descrições). */
  async function reabrirImportacao(id: string) {
    setMsg({ ok: true, texto: "Abrindo o arquivo gerado…" });
    try {
      const salva = await dados().conciliacoes().then((l) => l.find((c) => c.importacaoId === id), () => undefined);
      if (salva) { await reabrir(salva.id); window.history.replaceState(null, "", `/conciliador-2?conciliacao=${salva.id}`); return; }
      const [imps, movs, empresas, contas] = await Promise.all([dados().importacoes(), dados().movimentosDaImportacao(id),
        dados().empresas(), dados().contasBancarias()]);
      const imp = imps.find((i) => i.id === id);
      if (!imp || !movs.length) { setMsg({ ok: false, texto: "Esse arquivo gerado não existe mais (pode ter sido desfeito)." }); return; }
      const lancamentos = movs.map((m) => {
        const l = novoLancamento(m.data, m.historico, m.valor);
        l.contrapartida = m.contrapartida;
        l.origem = m.contrapartida ? "manual" : "";
        return l;
      }).sort((a, b) => a.data.localeCompare(b.data));
      const quando = new Date(imp.criadoEm).toLocaleString("pt-BR");
      const novo = novoExtrato({ lancamentos, avisos: [`Remontada a partir do arquivo gerado em ${quando}: o arquivo ` +
        "guarda data, valor, histórico e conta de cada lançamento, mas não os saldos nem as descrições. Os lançamentos " +
        "aparecem como já importados; para gerar o arquivo de novo, marque \"incluir de novo\" ou desfaça a importação " +
        "no Histórico. Clique em Salvar conciliação para guardar esta tela."] });
      const emp = empresas.find((e) => e.id === imp.empresaId);
      const cb = contas.find((c) => c.id === imp.contaBancariaId);
      setArquivo(imp.arquivoOrigem);
      setExt(novo);
      setAvisos(novo.avisos);
      empresaGravada.current = null;
      setEmpresa({ id: emp?.id ?? null, codigo: emp?.codigoAlterdata ?? "", nome: emp?.nome ?? "",
        cnpj: emp?.cnpj ? formatarCnpj(emp.cnpj) : "" });
      setContaBancaria({ id: cb?.id ?? null, chave: cb?.chave ?? "", rotulo: cb?.rotulo ?? "" });
      setContaBanco(cb?.contaContabil ?? "");
      setPeriodo((p) => ({ ...p, ini: dataBr(imp.periodoInicio), fim: dataBr(imp.periodoFim) }));
      setIncluirJa(false);
      setConciliacaoId(null);
      setImportacaoId(id); // ao salvar, a conciliação fica ligada a este arquivo ("exportada")
      setSalvoEm("");
      setSalvo(true);
      const mapa = new Map<string, JaImportado>();
      if (cb) for (const j of await dados().jaImportados(cb.id, impressoes(lancamentos))) mapa.set(j.impressao, j);
      setJa(mapa);
      setMsg({ ok: true, texto: `Arquivo gerado em ${quando} aberto (${imp.arquivoOrigem}, ${movs.length} lançamentos).` });
    } catch (e) {
      setMsg({ ok: false, texto: `Não consegui abrir o arquivo gerado: ${(e as Error).message}` });
    }
  }

  function nomeArquivo(prefixo: string, ext_: string) {
    const mes = (ini ?? visao?.lancamentos[0]?.data ?? "").slice(0, 7);
    return [prefixo, empresa.codigo.trim(), empresa.nome.trim() || "extrato", mes].filter(Boolean).join(" ") + ext_;
  }

  async function gerarAlterdataArquivo() {
    if (!ext || !visao) return;
    const problemas: string[] = [];
    if (!res?.ok) problemas.push(res!.mensagem);
    if (!contaBanco) problemas.push("A conta contábil do banco não foi informada: ela sairá em branco.");
    if (pendentes) problemas.push(`${pendentes} lançamento(s) sem conta: sairão em branco.`);
    if (pendentes || !contaBanco) problemas.push("O Alterdata só importa depois que todas as contas estiverem preenchidas.");
    if (problemas.length && !confirm(problemas.join("\n\n") + "\n\nGerar mesmo assim?")) return;
    if (!exportaveis.length) { setMsg({ ok: false, texto: "Nenhum lançamento para gerar." }); return; }
    try {
      const { empresaId, contaBancariaId: cbId } = await salvarCadastros();
      const exportar = { ...visao, lancamentos: exportaveis, empresa: empresa.nome, cnpj: empresa.cnpj };
      let impId: string | null = null;
      if (cbId) {
        impId = (await dados().registrarImportacao({
          empresaId, contaBancariaId: cbId, arquivoOrigem: arquivo, periodoInicio: ini, periodoFim: fim,
          quantidade: exportaveis.length,
          totalCreditos: exportaveis.filter((l) => l.valor > 0).reduce((s, l) => s + l.valor, 0),
          totalDebitos: exportaveis.filter((l) => l.valor < 0).reduce((s, l) => s + l.valor, 0), geradoPor: "",
        }, exportaveis.map((l) => ({ impressao: impressaoDe.get(l.id)!, data: l.data, valor: l.valor,
          historico: l.historico, contrapartida: l.contrapartida })))).id;
        const mapa = new Map<string, JaImportado>();
        for (const j of await dados().jaImportados(cbId, impressoes(ext.lancamentos))) mapa.set(j.impressao, j);
        setJa(mapa);
      }
      baixar(gerarAlterdata(exportar, contaBanco), nomeArquivo("Alterdata", ".xls"), "application/vnd.ms-excel");
      // a conciliação fica no Histórico como exportada, ligada a este arquivo
      const guardada = await guardarConciliacao({ empresaId, contaBancariaId: cbId }, impId ?? importacaoId)
        .then(() => true, () => false);
      const n = await gravarRegrasMarcadas().catch(() => -1);
      setMsg({ ok: true, texto: `Arquivo do Alterdata gerado com ${exportaveis.length} lançamentos.` +
        (cbId ? " Eles ficam marcados como importados nesta conta." : "") +
        (guardada ? " A conciliação foi salva no Histórico." : " Atenção: a conciliação não foi salva no Histórico.") +
        (n < 0 ? " Atenção: as regras pedidas não foram gravadas; clique em Salvar conciliação para tentar de novo." : textoRegras(n)) });
    } catch (e) {
      setMsg({ ok: false, texto: `Não gerei o arquivo: ${(e as Error).message}` });
    }
  }

  // ---------------------------------------------------------------- tela
  return (
    <div className="space-y-3"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files?.[0]; if (f) abrir(f); }}>
      <ListaPlano contas={plano} />
      <ListaPlano contas={contasBanco} id={ID_LISTA_BANCOS} />

      <div className="cartao space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* "Abrir extrato" é a ação principal; "Nova conciliação" só aparece com um extrato aberto (limpa a tela) */}
          <label className="botao-principal cursor-pointer">
            Abrir extrato…
            <input ref={entrada} type="file" accept=".ofx,.qfx,.OFX,.pdf,.PDF,.xls,.XLS,.xlsx,.xlsm,.csv,.CSV,.txt"
              className="hidden" data-testid="arquivo-extrato"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) abrir(f); e.target.value = ""; }} />
          </label>
          {ext && <button className="botao" onClick={novaConciliacao} data-testid="nova-conciliacao">Nova conciliação</button>}
          {ext && (
            <label className="botao inline-flex cursor-pointer items-center gap-1.5"
              title="Notas, boletos, guias, ART, recibos, comprovantes (PDF ou foto): o sistema lê, acha o lançamento pelo valor e pela data e escreve o histórico">
              <Icone d="M21 12l-8.5 8.5a5 5 0 0 1-7-7L14 5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.5 8" />
              Ler documentos…
              <input ref={entradaDocs} type="file" multiple accept=".pdf,.PDF,image/*" className="hidden" data-testid="arquivo-documentos"
                onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ""; if (fs.length) lerDocumentos(fs, alvoDoc.current); alvoDoc.current = null; }} />
            </label>
          )}
          <span className="text-slate-600">
            {arquivo || "Arraste o extrato (OFX, PDF, Excel ou CSV) para esta página ou clique em Abrir extrato."}
          </span>
          {!plano.length && (
            <span className="text-amber-800">Sem plano de contas: as contas são digitadas pelo código.</span>
          )}
        </div>

        {/* campos no estilo do importador de extratos do Alterdata */}
        <div className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-x-3 gap-y-2">
          <span className="rotulo">Empresa</span>
          <div className="flex gap-2">
            <input className="campo w-20" placeholder="Código" title="Código da empresa no Alterdata"
              value={empresa.codigo} onChange={(e) => { mudou(); setEmpresa({ ...empresa, codigo: e.target.value }); }} />
            <input className="campo flex-1" placeholder="Nome da empresa" value={empresa.nome}
              onChange={(e) => { mudou(); setEmpresa({ ...empresa, nome: e.target.value }); }} />
          </div>
          <span className="rotulo">CNPJ</span>
          <input className="campo w-52" value={empresa.cnpj} placeholder="Digite e saia do campo para buscar o nome"
            onChange={(e) => { mudou(); setEmpresa({ ...empresa, cnpj: e.target.value }); }}
            onBlur={(e) => cnpjDigitado(e.target.value)} />

          <span className="rotulo">Banco / Agência - Conta</span>
          <input className="campo" value={contaBancaria.rotulo} placeholder="ex.: 237 / 1234 - 567890-1"
            onChange={(e) => { mudou(); setContaBancaria({ ...contaBancaria, rotulo: e.target.value }); }}
            onBlur={(e) => contaDigitada(e.target.value)} />
          <span className="rotulo">Conta contábil do banco</span>
          <CampoConta codigo={contaBanco} contas={mapaPlano} onEscolher={(c) => { mudou(); setContaBanco(c); }} largura="w-96"
            placeholder="Conta do banco no plano (ex.: 63)" testId="conta-banco" lista={ID_LISTA_BANCOS} />

          <span className="rotulo">Período</span>
          <div className="flex flex-wrap items-center gap-2">
            <input className="campo w-28" placeholder="DD/MM/AAAA" value={periodo.ini}
              onChange={(e) => { mudou(); setPeriodo({ ...periodo, ini: e.target.value }); }} />
            <span>a</span>
            <input className="campo w-28" placeholder="DD/MM/AAAA" value={periodo.fim}
              onChange={(e) => { mudou(); setPeriodo({ ...periodo, fim: e.target.value }); }} />
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={periodo.so}
                onChange={(e) => { mudou(); setPeriodo({ ...periodo, so: e.target.checked }); }} />
              Importar só os lançamentos do período
            </label>
            {fora > 0 && <span className="text-[var(--vermelho)]">{fora} lançamento(s) fora do período não serão importados</span>}
            {foraImportados > 0 && <span className="text-[var(--vermelho)]">Atenção: {foraImportados} fora do período serão importados</span>}
          </div>
          <span className="rotulo">Saldos do período</span>
          <div className="flex items-center gap-2">
            <input key={`i${visao?.saldoInicial}`} className="campo w-36" placeholder="Saldo inicial"
              defaultValue={formatarValor(visao?.saldoInicial)} onBlur={(e) => editarSaldo("ini", e.target.value)} />
            <span>→</span>
            <input key={`f${visao?.saldoFinal}`} className="campo w-36" placeholder="Saldo final"
              defaultValue={formatarValor(visao?.saldoFinal)} onBlur={(e) => editarSaldo("fim", e.target.value)} />
          </div>
        </div>

        {avisos
          // o aviso do saldo do OFX some quando os dois saldos do período já foram informados
          .filter((a) => !(ext && ext.saldoInicial !== null && ext.saldoFinal !== null
            && (a.startsWith(AVISO_SALDO_OFX_FORA) || a.startsWith("O saldo do OFX é de"))))
          .map((a) => a.startsWith("ATENÇÃO")
            ? <p key={a} className="rounded border border-red-300 bg-red-50 px-3 py-2 font-medium text-[var(--vermelho)]" data-testid="aviso-outro-mes">{a}</p>
            : <p key={a} className="rounded bg-amber-50 px-3 py-2 text-amber-900">{a}</p>)}
        {msg && <p className={msg.ok ? "text-[var(--verde)]" : "text-[var(--vermelho)]"}>{msg.texto}</p>}
      </div>

      {visao && (
        <>
          <div className="flex items-center gap-4">
            {/* à esquerda: conferência do saldo, pendentes e estado; à direita: botões com o texto em duas linhas */}
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
              <span className={`font-semibold ${res?.ok ? "text-[var(--verde)]" : "text-[var(--vermelho)]"}`} data-testid="conferencia">
                {res?.ok ? "✔" : "✖"} {res?.mensagem}
              </span>
              <span className="text-slate-600">Pendentes: {pendentes} de {exportaveis.length}</span>
              {desprezados.length > 0 && (
                <span className="rounded bg-slate-200 px-1.5 text-sm text-slate-700" data-testid="desprezadas"
                  title={`Somam ${formatarValor(desprezados.reduce((s, l) => s + l.valor, 0))}: fora da conferência do saldo e do arquivo do Alterdata`}>
                  ⊘ {desprezados.length} desprezada(s)
                </span>
              )}
              <span className={`text-sm ${salvo ? "text-slate-500" : "text-amber-700"}`} data-testid="estado-salvo">
                {!salvo ? "Alterações não salvas" : salvoEm ? `Salva às ${new Date(salvoEm).toLocaleTimeString("pt-BR")}` : ""}
              </span>
              {qtdJa > 0 && (
                <label className="flex items-center gap-1 text-[var(--vermelho)]">
                  <input type="checkbox" checked={incluirJa} onChange={(e) => { mudou(); setIncluirJa(e.target.checked); }} />
                  {qtdJa} lançamento(s) já importados (em cinza) — incluir de novo
                </label>
              )}
              {!empresa.id && !empresa.nome.trim() && !soDigitos(empresa.cnpj) && visao.lancamentos.some((l) => opcoesDe(l).lembrar && opcoesDe(l).soEmpresa) && (
                <span className="text-xs text-amber-700">(sem empresa na tela: a regra vai valer para todas)</span>
              )}
            </div>
            {/* botões da mesma largura, com ícone e texto centralizados */}
            <div className="flex shrink-0 items-stretch gap-2 [&>button]:w-32 [&>button]:justify-center">
            {/* sempre ativo: gerar o Alterdata já salva, mas salvar de novo não faz mal (atualiza a mesma conciliação) */}
            <button className="botao-acao border-[var(--azul)] text-[var(--azul)] hover:bg-blue-50" onClick={salvarConciliacao}
              data-testid="salvar-conciliacao"
              title="Guarda a conciliação como está; ela fica no Histórico e pode ser reaberta">
              <Icone d="M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7" /><DuasLinhas a="Salvar" b="conciliação" />
            </button>
            <button className="botao-acao border-[var(--azul)] bg-[var(--azul)] text-white hover:brightness-110" onClick={gerarAlterdataArquivo}
              title="Baixa o arquivo de importação do Alterdata (.xls)">
              <Icone d="M12 3v12M7 10l5 5 5-5M5 21h14" /><DuasLinhas a="Gerar" b="Alterdata" />
            </button>
            <button className="botao-acao border-[var(--vermelho)] text-[var(--vermelho)] hover:bg-red-50"
              onClick={() => setConfirmarExclusao(true)} data-testid="excluir-conciliacao"
              title="Limpar a tela (a conciliação salva continua no Histórico) ou excluir a conciliação. As regras pedidas nas linhas são gravadas antes.">
              <Icone d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" /><DuasLinhas a="Limpar ou" b="excluir" />
            </button>
            </div>
          </div>

          {confirmarExclusao && ext && (() => {
            const pedidas = ext.lancamentos.filter((l) => !l.desprezado && l.contrapartida && opcoesDe(l).lembrar).length;
            return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
              onMouseDown={(e) => { if (e.target === e.currentTarget) setConfirmarExclusao(false); }}>
              <div role="dialog" aria-modal="true" aria-labelledby="titulo-excluir" data-testid="popup-excluir"
                className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-2xl">
                <div className="flex items-start gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-[var(--vermelho)]">
                    <Icone d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" tamanho={20} />
                  </span>
                  <div className="space-y-2">
                    <h2 id="titulo-excluir" className="text-base font-semibold">Limpar a tela ou excluir a conciliação?</h2>
                    <p className="text-slate-600"><b>{arquivo}</b></p>
                    {conciliacaoId ? (
                      <ul className="list-disc space-y-1 pl-5 text-slate-600">
                        <li><b>Só limpar a tela:</b> a conciliação continua no Histórico e pode ser reaberta
                          {salvo ? "." : <> (o que mudou desde que foi salva às {salvoEm || "—"} se perde).</>}</li>
                        <li><b>Excluir do Histórico:</b> ela sai do Histórico e não pode ser recuperada. Os arquivos já gerados para o
                          Alterdata continuam lá.</li>
                      </ul>
                    ) : (
                      <p className="text-slate-600">Ela não foi salva: a tela será limpa e o trabalho feito nela se perde.</p>
                    )}
                    {pedidas > 0 && (
                      <p className="rounded bg-green-50 px-2 py-1.5 text-sm text-green-800" data-testid="aviso-regras-pedidas">
                        As regras pedidas em {pedidas === 1 ? "1 linha" : `${pedidas} linhas`} (&quot;Criar regra&quot;) serão gravadas antes:
                        elas continuam valendo nos próximos extratos.
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button className="botao" autoFocus onClick={() => setConfirmarExclusao(false)}>Cancelar</button>
                  <button className="botao" onClick={() => void limparOuExcluir(false)} data-testid="so-limpar">
                    {conciliacaoId ? "Só limpar a tela" : "Limpar a tela"}
                  </button>
                  {conciliacaoId && (
                    <button className="rounded bg-[var(--vermelho)] px-3 py-1.5 text-sm font-medium text-white hover:brightness-110"
                      onClick={() => void limparOuExcluir(true)} data-testid="excluir-do-historico">Excluir do Histórico</button>
                  )}
                </div>
              </div>
            </div>
            );
          })()}

          {leitura && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
              <div role="dialog" aria-modal="true" aria-label="Documentos lidos" data-testid="janela-documentos"
                className="max-h-[92vh] w-full max-w-5xl space-y-3 overflow-auto rounded-xl bg-white p-6 shadow-2xl">
                <div className="flex items-start gap-3">
                  <div>
                    <h2 className="text-base font-semibold">Documentos</h2>
                    <p className="text-sm text-slate-500">
                      Lidos neste computador (o arquivo não sai daqui nem fica guardado). Confira o lançamento e o histórico de
                      cada um antes de aplicar.
                    </p>
                  </div>
                </div>
                {leitura.progresso && (
                  <p className="flex items-center gap-2 rounded bg-blue-50 px-3 py-2 text-sm text-[var(--azul)]" data-testid="documentos-progresso">
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-[var(--azul)] border-t-transparent" />
                    {leitura.progresso}
                  </p>
                )}
                {leitura.itens.map((it, i) => {
                  const l = visao.lancamentos.find((x) => x.id === it.lancId);
                  const cands = it.doc ? candidatos(it.doc, visao.lancamentos) : [];
                  const rotuloLanc = (x: Lancamento) => `${formatarData(x.data)} · ${formatarValor(x.valor)} · ${x.historico.slice(0, 60)}`;
                  return (
                    <div key={i} className={`space-y-2 rounded-lg border p-3 ${it.aplicar ? "border-[var(--azul)]" : "border-[var(--borda)]"}`}
                      data-testid={`documento-lido-${i}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{it.arquivo}</span>
                        {it.doc && (
                          <span className="text-sm text-slate-600">
                            <b className="text-[var(--texto)]">{it.doc.tipo}</b>
                            {it.doc.numero && <> · nº {it.doc.numero}</>}
                            {it.doc.fornecedor && <> · {it.doc.fornecedor}</>}
                            {it.doc.cnpj && <> · CNPJ {it.doc.cnpj}</>}
                            {it.doc.valores[0] != null && <> · R$ {formatarValor(it.doc.valores[0])}</>}
                            {it.doc.datas[0] && <> · {formatarData(it.doc.datas[0])}</>}
                          </span>
                        )}
                        {!it.doc && !it.erro && <span className="text-sm text-slate-400">aguardando…</span>}
                        {it.erro && <span className="text-sm text-[var(--vermelho)]">✖ {it.erro}</span>}
                      </div>
                      {it.doc && (
                        <div className="grid gap-2 md:grid-cols-[1fr_1.2fr_auto] md:items-end">
                          <label className="block space-y-1">
                            <span className="rotulo">Lançamento do extrato</span>
                            <select className="campo w-full" value={it.lancId} data-testid={`documento-lanc-${i}`}
                              onChange={(e) => mudarItem(i, { lancId: e.target.value })}>
                              <option value="">{cands.length ? "— não aplicar —" : "— nenhum com esse valor e data: escolha —"}</option>
                              {cands.length > 0 && (
                                <optgroup label="Mesmo valor e data próxima">
                                  {cands.map((x) => <option key={x.id} value={x.id}>{rotuloLanc(x)}</option>)}
                                </optgroup>
                              )}
                              <optgroup label="Todos os lançamentos">
                                {visao.lancamentos.filter((x) => !x.desprezado && !cands.includes(x))
                                  .map((x) => <option key={x.id} value={x.id}>{rotuloLanc(x)}</option>)}
                              </optgroup>
                            </select>
                          </label>
                          <label className="block space-y-1">
                            <span className="rotulo">Histórico (vai como &quot;Vr. ref. … conf. extrato&quot;)</span>
                            <input className="campo w-full" value={it.descricao} data-testid={`documento-desc-${i}`}
                              onChange={(e) => mudarItem(i, { descricao: e.target.value })} />
                          </label>
                          <label className="flex items-center gap-1.5 pb-1.5 text-sm">
                            <input type="checkbox" checked={it.aplicar} disabled={!it.lancId}
                              onChange={(e) => mudarItem(i, { aplicar: e.target.checked })} />
                            aplicar
                          </label>
                          {it.texto && (
                            <details className="text-xs text-slate-500 md:col-span-3">
                              <summary className="cursor-pointer select-none">Ver o texto lido do documento</summary>
                              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-slate-50 p-2" data-testid={`documento-texto-${i}`}>{it.texto}</pre>
                            </details>
                          )}
                          {l && it.doc && !it.doc.valores.includes(Math.abs(l.valor)) && (
                            <p className="text-xs text-amber-700 md:col-span-3">
                              ⚠ O valor lido no documento ({it.doc.valores.slice(0, 3).map((v) => formatarValor(v)).join(" / ")}) não é igual ao
                              do lançamento ({formatarValor(Math.abs(l.valor))}): pode ser erro de leitura ou o documento ser de outro lançamento. Confira.
                            </p>
                          )}
                          {l?.descricao && it.aplicar && (
                            <p className="text-xs text-amber-700 md:col-span-3">
                              ⚠ Este lançamento já tem histórico (&quot;{l.descricao}&quot;): será trocado por este.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
                <div className="flex justify-end gap-2 pt-1">
                  <button className="botao" onClick={() => setLeitura(null)} disabled={!!leitura.progresso}>Cancelar</button>
                  <button className="botao-principal" onClick={aplicarDocumentos} data-testid="aplicar-documentos"
                    disabled={!!leitura.progresso || !leitura.itens.some((x) => x.aplicar && x.lancId)}>
                    Aplicar em {leitura.itens.filter((x) => x.aplicar && x.lancId).length} lançamento(s)
                  </button>
                </div>
              </div>
            </div>
          )}

          {oferta && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--azul)] bg-blue-50 px-4 py-2" data-testid="oferta-iguais">
              <span>
                Há mais <b>{oferta.ids.length}</b> linha(s) com o histórico <b>{oferta.historico}</b>.
                {oferta.valor ? " Desprezar também?" : " Trazer de volta também?"}
              </span>
              <button className="botao-principal ml-auto" onClick={aceitarOferta}>
                {oferta.valor ? `Desprezar as ${oferta.ids.length}` : `Trazer de volta as ${oferta.ids.length}`}
              </button>
              <button className="botao" onClick={() => setOferta(null)}>Não</button>
            </div>
          )}

          <div className="overflow-auto rounded-lg border border-[var(--borda)] bg-white">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-100 text-left">
                <tr>
                  <th className="px-2 py-1">Data</th><th className="px-2 py-1 text-right">Valor</th>
                  <th className="px-2 py-1 text-right">Saldo acum.</th><th className="px-2 py-1">Histórico do banco</th>
                  <th className="px-2 py-1">Contrapartida</th><th className="px-2 py-1">Débito</th><th className="px-2 py-1">Crédito</th>
                  <th className="px-2 py-1">Descrição (histórico contábil)</th><th className="px-2 py-1">Origem</th>
                  <th className="px-2 py-1 text-center" title="Opções da linha (valem ao escolher a contrapartida ou mudar a descrição) e desprezar">Opções</th>
                </tr>
              </thead>
              <tbody>
                {visao.lancamentos.map((l, i) => {
                  const jaImp = jaDe(l);
                  const fora_ = jaImp && !incluirJa;
                  const [deb, cred] = contasDoLancamento(l, contaBanco);
                  const divergente = divergenteDe.has(l.id);
                  const op = opcoesDe(l);
                  if (l.desprezado) {
                    return (
                      <tr key={l.id} className="border-t bg-slate-50 text-slate-400" data-testid={`linha-${i}`}
                        title="Desprezada: não vai para o Alterdata, não é pendente e fica fora da conferência do saldo">
                        <td className="px-2 py-1 whitespace-nowrap line-through">{formatarData(l.data)}</td>
                        <td className="px-2 py-1 text-right whitespace-nowrap line-through">{formatarValor(l.valor)}</td>
                        <td className="px-2 py-1" />
                        <td className="px-2 py-1 line-through">{l.historico}</td>
                        <td className="px-2 py-1 italic" colSpan={4}>desprezada: não vai para o Alterdata</td>
                        <td className="px-2 py-1 whitespace-nowrap text-xs font-semibold" data-testid={`origem-${i}`}>DESPREZADA</td>
                        <td className="px-2 py-1">
                          <div className="flex justify-center">
                            <button type="button" data-testid={`desprezar-${i}`} onClick={() => desprezar(l, false)}
                              aria-label="Trazer de volta" title="Trazer de volta: volta a ser um lançamento normal"
                              className="rounded border border-[var(--borda)] bg-white px-1.5 py-1 text-slate-600 hover:border-[var(--azul)] hover:text-[var(--azul)]">
                              <Icone d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={l.id} className={`border-t ${fora_ ? "text-slate-400" : !l.contrapartida ? "bg-amber-50" : ""}`} data-testid={`linha-${i}`}
                      title={jaImp ? `Já importado em ${new Date(jaImp.criadoEm).toLocaleString("pt-BR")} (${jaImp.arquivoOrigem})` : ""}>
                      <td className="px-2 py-1 whitespace-nowrap">{formatarData(l.data)}</td>
                      <td className={`px-2 py-1 text-right whitespace-nowrap ${l.valor < 0 ? "text-[var(--vermelho)]" : ""}`}>{formatarValor(l.valor)}</td>
                      <td className={`px-2 py-1 text-right whitespace-nowrap ${divergente ? "font-semibold text-[var(--vermelho)]" : ""}`}>{formatarValor(acumuladoDe.get(l.id))}</td>
                      <td className="px-2 py-1">
                        {l.historico}{jaImp && <span className="ml-2 rounded bg-slate-200 px-1 text-xs">já importado</span>}
                        {l.documento && (
                          <span className="mt-0.5 flex items-center gap-1 text-xs text-[var(--azul)]" data-testid={`documento-${i}`}
                            title={`Documento lido: ${l.documento.arquivo}${l.documento.cnpj ? ` · CNPJ ${l.documento.cnpj}` : ""}`}>
                            <Icone d="M21 12l-8.5 8.5a5 5 0 0 1-7-7L14 5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.5 8" />
                            {[l.documento.tipo, l.documento.numero && `nº ${l.documento.numero}`, l.documento.fornecedor].filter(Boolean).join(" · ")}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-1 min-w-64">
                        <CampoConta codigo={l.contrapartida} contas={mapaPlano} onEscolher={(c) => classificar(l, c)} testId={`conta-${i}`} />
                      </td>
                      <td className="px-2 py-1">{deb}</td><td className="px-2 py-1">{cred}</td>
                      <td className="px-2 py-1 min-w-72">
                        <input key={`${l.id}-${l.descricao}`} className="campo w-full" defaultValue={l.descricao}
                          placeholder={historicoContabil(l)} title={historicoContabil(l)}
                          onBlur={(e) => mudarDescricao(l, e.target.value.trim())} />
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap" data-testid={`origem-${i}`}>
                        {l.origem === "regra" && l.regraId && regraPorId.get(l.regraId) ? (() => {
                          const r = regraPorId.get(l.regraId)!;
                          return (
                            <Link href={`/conciliador-2/regras?editar=${r.id}`} className="text-[var(--azul)] underline decoration-dotted underline-offset-2 hover:decoration-solid"
                              title={`Classificado pela regra "${r.padrao}" (${NOME_TIPO_REGRA[r.tipo]}${r.empresaId ? ", só desta empresa" : ""}) → ${r.conta}. Clique para abrir a regra.`}>
                              regra
                            </Link>
                          );
                        })() : ORIGEM[l.origem]}
                      </td>
                      <td className="px-2 py-1 whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          <MenuOpcoes op={op} onChange={(k, v) => void trocarOpcao(l, k, v)} testId={`opcoes-${i}`} />
                          <button type="button" data-testid={`anexar-${i}`}
                            onClick={() => { alvoDoc.current = l.id; entradaDocs.current?.click(); }}
                            className={`rounded border px-1.5 py-1 ${l.documento
                              ? "border-[var(--azul)] bg-blue-50 text-[var(--azul)]"
                              : "border-[var(--borda)] bg-white text-slate-500 hover:border-[var(--azul)] hover:text-[var(--azul)]"}`}
                            title={l.documento ? `Documento: ${l.documento.arquivo}. Clique para ler outro.`
                              : "Ler o documento deste lançamento (nota, boleto, guia, ART, comprovante…) e escrever o histórico"}>
                            <Icone d="M21 12l-8.5 8.5a5 5 0 0 1-7-7L14 5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.5 8" />
                          </button>
                          <button type="button" data-testid={`desprezar-${i}`} onClick={() => desprezar(l, true)}
                            className="rounded border border-[var(--borda)] bg-white px-1.5 py-1 text-slate-500 hover:border-[var(--vermelho)] hover:bg-red-50 hover:text-[var(--vermelho)]"
                            title="Desprezar: a linha não é lançamento contábil (ex.: Total, Saldo). Não vai para o Alterdata e fica fora do saldo.">
                            <Icone d="M5 5l14 14M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
