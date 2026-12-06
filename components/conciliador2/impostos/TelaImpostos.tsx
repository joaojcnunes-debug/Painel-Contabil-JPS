"use client";

// Tela do módulo "Pagamentos de Impostos → Alterdata" (porte do docs/referencia/Conversor_Alterdata.html).
// Tudo acontece no navegador: os PDFs não saem do computador e nada é gravado no banco.
// A sessão fica na memória da aba (sobrevive à troca de página no menu; some no F5).

import { useCallback, useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { baixarPlanilha } from "./exportar";
import { lerPaginasPdf } from "./leitura";
import {
  ABAS, CONTAS_INICIAIS, HIST_MANUAL_PADRAO, PADROES, aplicarContas, arred2, atualizarAbaDestino,
  atualizarHistoricoFgtsPelaData, avisosExportacao, dataValida, formatarMoedaBr, importarArquivos,
  limparNumeroDocumento, mascaraData, motivosPendencia, novaSessao, novoLancamento, removerLinha, resumo,
  sanitizarNomeArquivo, sincronizarParMultaJuros, sugerirNomeExport, temComprovantes,
  type Aba, type ArquivoLido, type ChaveConta, type Config, type Lancamento, type Sessao, type TipoUpload,
} from "./motor";
import styles from "./impostos.module.css";

const c = (...nomes: (string | false | null | undefined)[]) => nomes.filter(Boolean).map((n) => styles[n as string]).join(" ");

const CHAVE_CONFIG = "impostosAlterdata.config.v1";
const CAMPOS: [ChaveConta, string][] = [
  ["credito", "Conta Crédito (método de pagamento)"],
  ["darf", "Conta Débito DARF"],
  ["das", "Conta Débito DAS / Simples"],
  ["fgts", "Conta Débito FGTS"],
  ["parc", "Conta Débito Parcelamento"],
  ["mj", "Conta Débito Multa/Juros"],
];
type Filtro = "TODOS" | "PRINCIPAL" | "MJ" | "DESMEMBRADOS" | "PENDENCIAS";
const FILTROS: [Filtro, string][] = [
  ["TODOS", "Todos"], ["PRINCIPAL", "Somente Principal"], ["MJ", "Somente Multa/Juros"],
  ["DESMEMBRADOS", "Guias c/ Multa/Juros"], ["PENDENCIAS", "⚠ Pendências"],
];
type Status = { msg: string; tipo: "" | "ok" | "erro" };
type Janela =
  | { tipo: "aviso"; titulo: string; texto: string }
  | { tipo: "confirmar"; titulo: string; texto: string; botao: string; aoConfirmar: () => void }
  | { tipo: "pdf"; nome: string };

// Memória da aba: mantém o trabalho ao trocar de página no menu (some no F5, como a conciliação aberta)
type Memoria = { sessao: Sessao; urls: Record<string, string>; nomeExport: string; nomeEditado: boolean; status: Status };
let memoria: Memoria | null = null;

function lerConfigSalva(): { contas: Config; cadastradas: string[] } {
  const contas = { ...PADROES };
  const cadastradas = [...CONTAS_INICIAIS];
  try {
    const salvo = JSON.parse(localStorage.getItem(CHAVE_CONFIG) || "null");
    if (salvo?.contas) for (const [k] of CAMPOS) if (salvo.contas[k]) contas[k] = salvo.contas[k];
    if (Array.isArray(salvo?.cadastradas)) for (const x of salvo.cadastradas) if (x && !cadastradas.includes(x)) cadastradas.push(x);
  } catch { /* armazenamento indisponível: segue com os padrões */ }
  for (const k of ["darf", "das", "fgts", "parc", "mj"] as ChaveConta[]) if (!cadastradas.includes(contas[k])) cadastradas.push(contas[k]);
  return { contas, cadastradas };
}

export default function TelaImpostos() {
  const sessao = useRef<Sessao>(memoria?.sessao ?? novaSessao());
  const urls = useRef<Record<string, string>>(memoria?.urls ?? {});
  const [, setVersao] = useState(0);
  const redesenhar = useCallback(() => setVersao((v) => v + 1), []);

  const [cfgTela, setCfgTela] = useState<Config>({ ...PADROES });
  const cfgAplicada = useRef<Config>({ ...PADROES });
  const [cadastradas, setCadastradas] = useState<string[]>([...CONTAS_INICIAIS]);
  const [novaConta, setNovaConta] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("TODOS");
  const [status, setStatusEstado] = useState<Status>(memoria?.status ?? { msg: "", tipo: "" });
  const [processando, setProcessando] = useState(false);
  const [nomeExport, setNomeExport] = useState(memoria?.nomeExport ?? "");
  const nomeEditado = useRef(memoria?.nomeEditado ?? false);
  const [janela, setJanela] = useState<Janela | null>(null);
  const [arrastando, setArrastando] = useState<TipoUpload | null>(null);
  const focarUltimaData = useRef(false);
  const caixaTabela = useRef<HTMLDivElement>(null);
  const inputs = { RELACAO: useRef<HTMLInputElement>(null), COMPROVANTE: useRef<HTMLInputElement>(null), FGTS: useRef<HTMLInputElement>(null) };

  const s = sessao.current;
  const setStatus = (msg: string, tipo: Status["tipo"] = "") => setStatusEstado({ msg, tipo });

  // Config salva no navegador (lida depois de montar, para não divergir do HTML do servidor)
  useEffect(() => {
    const { contas, cadastradas: lista } = lerConfigSalva();
    setCfgTela(contas);
    setCadastradas(lista);
    cfgAplicada.current = contas;
  }, []);

  // Guarda o trabalho na memória da aba a cada mudança
  useEffect(() => {
    memoria = { sessao: s, urls: urls.current, nomeExport, nomeEditado: nomeEditado.current, status };
  });

  // Aviso ao fechar/recarregar com lançamentos na tela; soltar PDF fora das áreas não abre o arquivo
  useEffect(() => {
    const antesDeSair = (e: BeforeUnloadEvent) => { if (sessao.current.lancamentos.length) { e.preventDefault(); e.returnValue = ""; } };
    const bloquear = (e: Event) => e.preventDefault();
    window.addEventListener("beforeunload", antesDeSair);
    window.addEventListener("dragover", bloquear);
    window.addEventListener("drop", bloquear);
    return () => {
      window.removeEventListener("beforeunload", antesDeSair);
      window.removeEventListener("dragover", bloquear);
      window.removeEventListener("drop", bloquear);
    };
  }, []);

  useEffect(() => {
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setJanela(null); };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  // Depois de "Adicionar linha": rola até o fim e põe o foco na data
  useEffect(() => {
    if (!focarUltimaData.current) return;
    focarUltimaData.current = false;
    const caixa = caixaTabela.current;
    if (!caixa) return;
    caixa.scrollTop = caixa.scrollHeight;
    const datas = caixa.querySelectorAll<HTMLInputElement>('input[data-campo="data"]');
    datas[datas.length - 1]?.focus();
  });

  /** Contas como a referência lê da tela: campo vazio usa o padrão. */
  const lerConfig = (): Config => {
    const cfg = { ...PADROES };
    for (const [k] of CAMPOS) cfg[k] = cfgTela[k].trim() || PADROES[k];
    return cfg;
  };

  const salvarConfig = (contas: Config, lista: string[]) => {
    try { localStorage.setItem(CHAVE_CONFIG, JSON.stringify({ contas, cadastradas: lista })); } catch { /* sem armazenamento */ }
  };

  const atualizarNomeSugerido = () => { if (!nomeEditado.current) setNomeExport(sugerirNomeExport(sessao.current)); };

  /* ---------- Contas ---------- */
  const adicionarNovaConta = () => {
    const conta = novaConta.trim();
    if (!conta) return;
    if (cadastradas.includes(conta)) { setStatus(`A conta ${conta} já está cadastrada.`); return; }
    const lista = [...cadastradas, conta];
    setCadastradas(lista);
    setNovaConta("");
    salvarConfig(lerConfig(), lista);
    setStatus(`Conta débito ${conta} cadastrada com sucesso!`, "ok");
  };

  const salvarEAplicar = () => {
    const nova = lerConfig();
    const lista = [...cadastradas];
    for (const k of ["darf", "das", "fgts", "parc", "mj"] as ChaveConta[]) if (!lista.includes(nova[k])) lista.push(nova[k]);
    const { alteradas, mantidas } = aplicarContas(s, cfgAplicada.current, nova);
    cfgAplicada.current = nova;
    setCadastradas(lista);
    salvarConfig(nova, lista);
    redesenhar();
    setStatus(`Contas salvas e aplicadas! ${alteradas} linha(s) atualizada(s)` +
      (mantidas ? `, ${mantidas} com conta personalizada mantida(s).` : "."), "ok");
  };

  /* ---------- Importação ---------- */
  const importar = async (files: File[], tipo: TipoUpload) => {
    if (processando || !files.length) return;
    setProcessando(true);
    const cfg = lerConfig();
    const lidos: ArquivoLido[] = [];
    const porNome: Record<string, File> = {};
    let r;
    try {
      for (const [n, file] of files.entries()) {
        porNome[file.name] = file;
        // FGTS já importado é ignorado sem ler de novo (a regra fica no motor)
        try {
          const paginas = await lerPaginasPdf(file, (p, total) =>
            setStatus(`Lendo ${file.name} (arquivo ${n + 1}/${files.length}, página ${p}/${total})...`));
          lidos.push({ nome: file.name, paginas });
        } catch (err) {
          console.error(`Erro ao processar ${file.name}:`, err);
          lidos.push({ nome: file.name, paginas: null });
        }
      }
      r = importarArquivos(s, lidos, tipo, cfg);
      for (const nome of r.registrados) {
        if (urls.current[nome]) URL.revokeObjectURL(urls.current[nome]);
        urls.current[nome] = URL.createObjectURL(porNome[nome]);
      }
    } finally {
      setProcessando(false);
    }
    redesenhar();
    atualizarNomeSugerido();

    if (r.rejeitados.length) {
      setJanela({ tipo: "aviso", titulo: `⛔ ${r.rejeitados.length} arquivo(s) NÃO foram importados`, texto: r.rejeitados.join("\n\n") });
    }
    let msg = `Leitura e cruzamento concluídos! Total de ${s.lancamentos.length} lançamento(s) na tabela.`;
    if (r.rejeitados.length) msg += `\n⛔ Recusado(s): ${r.rejeitados.join(" | ")}`;
    if (r.avisos.length) msg += `\n⚠ ${r.avisos.join(" | ")}`;
    if (r.ignorados.length) msg += `\nIgnorado(s) por já ter(em) sido importado(s): ${r.ignorados.join(", ")}`;
    if (r.erros.length) msg += `\nNão foi possível ler: ${r.erros.join(", ")}`;
    if (r.docsNaoLidos.length) {
      msg += `\n⚠ ${r.docsNaoLidos.length} documento(s) aparecem na relação mas não puderam ser lidos por completo: ${r.docsNaoLidos.join(", ")} — lance manualmente e avise para ajustar a leitura.`;
    }
    setStatus(msg, (r.erros.length || r.docsNaoLidos.length || r.rejeitados.length || r.avisos.length) ? "erro" : "ok");
  };

  const aoSoltar = (e: DragEvent, tipo: TipoUpload) => {
    e.preventDefault();
    setArrastando(null);
    const pdfs = Array.from(e.dataTransfer.files).filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (pdfs.length) void importar(pdfs, tipo);
    else setStatus("Solte apenas arquivos PDF.", "erro");
  };

  /* ---------- Limpar ---------- */
  const limparAgora = () => {
    Object.values(urls.current).forEach((u) => URL.revokeObjectURL(u));
    urls.current = {};
    sessao.current = novaSessao();
    nomeEditado.current = false;
    setNomeExport("");
    setFiltro("TODOS");
    setJanela(null);
    redesenhar();
    setStatus("Sessão limpa com sucesso. Pronto para novos lançamentos!", "ok");
  };
  const limparTudo = () => {
    if (s.lancamentos.length || s.arquivos.length) {
      setJanela({ tipo: "confirmar", titulo: "Limpar tudo", texto: "Tem certeza que deseja limpar todos os arquivos e lançamentos da tela?", botao: "🧹 Limpar tudo", aoConfirmar: limparAgora });
    } else limparAgora();
  };

  /* ---------- Linhas ---------- */
  const adicionarLinha = () => {
    const cfg = lerConfig();
    // Data em branco de propósito: obriga a informar a data real do pagamento
    s.lancamentos.push(novoLancamento(cfg, { aba: "DARF", data: "", contaDebito: cfg.darf, historico: HIST_MANUAL_PADRAO, origem: "MANUAL", editado: true }));
    setFiltro("TODOS");
    focarUltimaData.current = true;
    redesenhar();
    setStatus(`Lançamento manual criado (DARF/${cfg.darf}). Informe data, valor e documento na última linha da tabela.`, "ok");
  };

  /** Mesmo tratamento do evento "change" da referência: só o campo alterado, sem perder o foco. */
  const gravarCampo = (item: Lancamento, campo: "data" | "contaDebito" | "contaCredito" | "valor" | "historico" | "numDoc", bruto: string) => {
    let v: string | number = bruto;
    if (campo === "valor") v = arred2(bruto);
    else if (campo === "numDoc") v = limparNumeroDocumento(bruto);
    else if (campo === "contaDebito" || campo === "contaCredito") v = bruto.trim();
    const anterior = item[campo];
    if (anterior === v) { redesenhar(); return; }
    (item as Record<string, unknown>)[campo] = v;
    item.editado = true;
    if (campo === "data") atualizarHistoricoFgtsPelaData(item);
    if (campo === "contaDebito") sincronizarParMultaJuros(s, item, String(anterior));
    redesenhar();
  };

  const mudarAba = (item: Lancamento, aba: Aba) => { atualizarAbaDestino(s, item, aba, lerConfig()); redesenhar(); };
  const excluir = (item: Lancamento) => { removerLinha(s, item); redesenhar(); };

  /* ---------- Exportar ---------- */
  const exportarAgora = () => {
    setJanela(null);
    const nomeFinal = `${sanitizarNomeArquivo(nomeExport) || sugerirNomeExport(s)}.xlsx`;
    const { qtdDarf, qtdFgts } = baixarPlanilha(s.lancamentos, nomeFinal);
    setStatus(`Planilha "${nomeFinal}" exportada com sucesso! (${qtdDarf} DARF/DAS, ${qtdFgts} FGTS)`, "ok");
  };
  const exportar = () => {
    if (!s.lancamentos.length) { setJanela({ tipo: "aviso", titulo: "Nada para exportar", texto: "Não há lançamentos na tabela para exportar." }); return; }
    const avisos = avisosExportacao(s, lerConfig());
    if (avisos.length) {
      setJanela({
        tipo: "confirmar", titulo: "Atenção, foram encontradas pendências",
        texto: `${avisos.join("\n")}\n\nUse o filtro "⚠ Pendências" para revisá-las.\n\nDeseja exportar assim mesmo?`,
        botao: "Exportar assim mesmo", aoConfirmar: exportarAgora,
      });
    } else exportarAgora();
  };

  /* ---------- Desenho ---------- */
  const comComp = temComprovantes(s);
  const res = resumo(s);
  const temLinhas = s.lancamentos.length > 0;
  const opcoesConta = [...cadastradas];
  s.lancamentos.forEach((i) => { if (i.contaDebito && !opcoesConta.includes(i.contaDebito)) opcoesConta.push(i.contaDebito); });
  const passaFiltro = (i: Lancamento) => {
    switch (filtro) {
      case "PRINCIPAL": return !i.isMultaJurosLinha;
      case "MJ": return i.isMultaJurosLinha;
      case "DESMEMBRADOS": return i.desmembrada;
      case "PENDENCIAS": return motivosPendencia(i, comComp).length > 0;
      default: return true;
    }
  };
  const visiveis = s.lancamentos.filter(passaFiltro);

  const seloConferencia = (i: Lancamento) => {
    const mapa: Record<string, [string, string]> = {
      OK: i.cnpjOk == null ? ["imp-selo-aviso", "Conferido s/ CNPJ"] : ["imp-selo-ok", "✔ Conferido c/ DARF"],
      SO_RELACAO: comComp ? ["imp-selo-aviso", "Falta o DARF"] : ["imp-selo-neutro", "Lido da relação"],
      SO_COMPROVANTE: ["imp-selo-aviso", "DARF fora da relação"],
      DIVERGENTE: ["imp-selo-erro", "⚠ Divergente"],
    };
    const b = mapa[i.conferencia];
    return b ? <span className={c("imp-selo", b[0])} title={i.conferenciaMsg}>{b[1]}</span> : null;
  };

  const dicaCnpj = (i: Lancamento) => {
    if (i.cnpjOk === true) {
      return i.cnpjDarf === i.cnpjRelacao
        ? <span className={c("imp-dica-doc", "imp-dica-ok")}>✔ CNPJ do DARF {i.cnpjDarf} = relação</span>
        : <span className={c("imp-dica-doc", "imp-dica-ok")}>✔ CNPJ do DARF {i.cnpjDarf} — filial da mesma empresa da relação ({i.cnpjRelacao})</span>;
    }
    if (i.cnpjOk === false) return <span className={c("imp-dica-doc", "imp-dica-erro")}>✖ CNPJ do DARF diferente da relação</span>;
    if (i.conferencia === "OK") return <span className={c("imp-dica-doc", "imp-dica-aviso")}>CNPJ não lido — conferir</span>;
    return null;
  };

  const classeLinha = (i: Lancamento) =>
    !i.contaDebito ? c("imp-linha-pendente") : i.isMultaJurosLinha ? c("imp-linha-mj") : i.desmembrada ? c("imp-linha-desmembrada") : undefined;

  // Campo de texto que grava ao sair (Tab/Enter), como o "change" da referência; recria se o valor mudar por fora
  const campo = (i: Lancamento, nome: "data" | "contaCredito" | "valor" | "historico" | "numDoc", extra?: { invalido?: boolean; mascara?: (v: string) => string; tipo?: string }) => {
    const valor = nome === "valor" ? arred2(i.valor).toFixed(2) : String(i[nome] ?? "");
    return (
      <input key={`${i.id}-${nome}-${valor}`} data-campo={nome} defaultValue={valor}
        type={extra?.tipo ?? "text"} step={nome === "valor" ? "0.01" : undefined} min={nome === "valor" ? "0" : undefined}
        maxLength={nome === "data" ? 10 : undefined} placeholder={nome === "data" ? "DD/MM/AAAA" : undefined}
        inputMode={nome === "numDoc" ? "numeric" : undefined}
        className={extra?.invalido ? c("imp-invalido") : undefined}
        onInput={extra?.mascara ? (e) => { e.currentTarget.value = extra.mascara!(e.currentTarget.value); } : undefined}
        onBlur={(e) => {
          if (nome === "valor") e.currentTarget.value = arred2(e.currentTarget.value).toFixed(2);
          gravarCampo(i, nome, e.currentTarget.value);
        }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
    );
  };

  const UPLOADS: [TipoUpload, string, string, string][] = [
    ["RELACAO", "imp-upload-relacao", "1️⃣ Relação de Pagamentos (e-CAC)", 'Somente o relatório "Pagamentos Selecionados". Outro tipo de PDF é recusado.'],
    ["COMPROVANTE", "imp-upload-darf", "2️⃣ DARFs / DAS pagos (Comprovantes)", 'Somente "Comprovante de Arrecadação", em qualquer ordem — casados com a relação pelo nº do documento.'],
    ["FGTS", "imp-upload-fgts", "3️⃣ Guias / Comprovantes FGTS", "Guias GFIP, DAE, FGTS Digital ou comprovantes (pode arrastar)"],
  ];

  return (
    <div className={c("imp-raiz", processando && "imp-ocupado")}>
      <div className={c("imp-titulo")}>
        <h1>Impostos → Alterdata</h1>
        <span>Leitura e cruzamento entre a Relação de Pagamentos e os Comprovantes de DARF/DAS (e-CAC), mais guias de FGTS. Os PDFs não saem do seu computador.</span>
      </div>

      <details className={c("imp-config")} open>
        <summary>⚙️ Configurações e cadastro de contas</summary>
        <div className={c("imp-config-grade")}>
          {CAMPOS.map(([k, rotulo]) => (
            <label key={k} className={c("imp-rotulo")}>{rotulo}:
              <input className={c("imp-input")} value={cfgTela[k]} onChange={(e) => setCfgTela({ ...cfgTela, [k]: e.target.value })} />
            </label>
          ))}
        </div>
        <div className={c("imp-config-linha")}>
          <label className={c("imp-rotulo")} style={{ flexGrow: 1 }}>Cadastrar nova conta débito personalizada:
            <input className={c("imp-input")} value={novaConta} placeholder="Digite a conta (Ex: 33, 1547, 3358...)"
              onChange={(e) => setNovaConta(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") adicionarNovaConta(); }} />
          </label>
          <button className={c("imp-btn")} onClick={adicionarNovaConta}>+ Adicionar conta</button>
          <button className={c("imp-btn", "imp-btn-verde")} onClick={salvarEAplicar}>💾 Salvar e aplicar nas guias</button>
        </div>
        <div className={c("imp-dica")}>As contas ficam salvas neste navegador. Ao aplicar, só são trocadas as linhas que ainda usam a conta padrão anterior — contas escolhidas manualmente são mantidas.</div>
      </details>

      {s.empresa && (
        <div className={c("imp-empresa")}>
          🏢 Empresa desta sessão: <strong>CNPJ {s.empresa.cnpj}</strong> — definida por &quot;{s.empresa.arquivo}&quot;. Arquivos de outro CNPJ serão recusados.
        </div>
      )}

      <div className={c("imp-uploads")}>
        {UPLOADS.map(([tipo, classe, titulo, texto]) => (
          <div key={tipo} className={c("imp-upload", classe, arrastando === tipo && "imp-upload-sobre")}
            onClick={() => inputs[tipo].current?.click()}
            onDragOver={(e) => { e.preventDefault(); setArrastando(tipo); }}
            onDragLeave={() => setArrastando(null)}
            onDrop={(e) => aoSoltar(e, tipo)}>
            <h4>{titulo}</h4>
            <p>{texto}</p>
            <span className={c("imp-btn", "imp-btn-claro")}>Escolher PDFs ou arrastar aqui</span>
            <input ref={inputs[tipo]} type="file" accept="application/pdf" multiple
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; void importar(f, tipo); }} />
          </div>
        ))}
      </div>

      {!temLinhas && (
        <div style={{ textAlign: "center" }}>
          <button className={c("imp-btn", "imp-btn-roxo")} onClick={adicionarLinha}>➕ Adicionar lançamento manual (sem arquivo)</button>
        </div>
      )}

      {s.arquivos.length > 0 && (
        <div className={c("imp-arquivos")}>
          <strong>📌 PDFs processados (clique para ver a guia original):</strong>
          {s.arquivos.map((nome) => (
            <span key={nome} className={c("imp-chip")} onClick={() => setJanela({ tipo: "pdf", nome })}>📄 {nome} 👁️</span>
          ))}
        </div>
      )}

      {temLinhas && (
        <>
          <div className={c("imp-resumo")}>
            <div>Guias / Docs únicos: <strong>{res.docs}</strong></div>
            <div>Total lançamentos: <strong>{res.total}</strong></div>
            <div>Principal: <strong>{res.qtdPrincipal}</strong></div>
            <div>Multa/Juros: <strong className={c("imp-mj")}>{res.qtdMJ}</strong></div>
            <div>DARF / DAS: <strong>{res.qtdDarfDas}</strong></div>
            <div>FGTS / Parc.: <strong>{res.qtdFgtsParc}</strong></div>
            <div className={c("imp-resumo-pend", res.qtdPend > 0 && "imp-alerta")} title="Clique para ver só as linhas com pendência"
              onClick={() => setFiltro("PENDENCIAS")}>Pendências: <strong>{res.qtdPend}</strong></div>
            <div>Multa/Juros reclass.: <strong className={c("imp-mj")}>{formatarMoedaBr(res.totalMJValor)}</strong></div>
            <div>Total pago (caixa): <strong>{formatarMoedaBr(res.totalValor)}</strong></div>
          </div>

          <div className={c("imp-filtros")}>
            <div><strong>Guias com multa/juros:</strong> 1) D Imposto / C Caixa pelo valor total pago → 2) D Multa/Juros / C Imposto pela diferença (reclassificação).</div>
            <div className={c("imp-filtros-botoes")}>
              {FILTROS.map(([f, nome]) => (
                <button key={f} className={c("imp-filtro", f === "PENDENCIAS" && "imp-filtro-pend", filtro === f && "imp-filtro-ativo")}
                  onClick={() => setFiltro(f)}>{nome}</button>
              ))}
            </div>
            <div className={c("imp-legenda")}>
              <strong>⚠ Pendências</strong> são linhas que precisam de atenção antes de exportar: sem conta débito, data vazia/inválida, valor zerado,
              ou — quando você importa os comprovantes — guia sem comprovante ou com valor diferente da relação. O motivo aparece em vermelho embaixo do histórico.
              Se você subir só a relação, as guias aparecem como &quot;Lido da relação&quot; e <u>não</u> contam como pendência.<br />
              <strong>✔ Conferido c/ DARF</strong> = o DARF enviado tem o <u>mesmo nº de documento</u>, o <u>mesmo valor total</u> e o <u>mesmo CNPJ</u> da relação;
              o banco/Pix do DARF entra no histórico. Passe o mouse sobre o selo para ver o detalhe.
            </div>
          </div>

          <div className={c("imp-tabela-caixa")} ref={caixaTabela}>
            <table className={c("imp-tabela")}>
              <thead>
                <tr>
                  <th style={{ width: 120 }}>Aba destino</th>
                  <th style={{ width: 110 }}>Data pgto</th>
                  <th style={{ width: 120 }}>Conta débito</th>
                  <th style={{ width: 90 }}>Conta crédito</th>
                  <th style={{ width: 110 }}>Valor (R$)</th>
                  <th>Tipo / complemento do histórico (editável)</th>
                  <th style={{ width: 210 }}>Número do documento</th>
                  <th style={{ width: 90 }}>Ação</th>
                </tr>
              </thead>
              <tbody>
                {visiveis.map((i) => {
                  const motivos = motivosPendencia(i, comComp);
                  return (
                    <tr key={i.id} className={classeLinha(i)}>
                      <td>
                        <select value={i.aba} onChange={(e) => mudarAba(i, e.target.value as Aba)}>
                          {ABAS.map((a) => <option key={a} value={a}>{a}</option>)}
                        </select>
                      </td>
                      <td>{campo(i, "data", { invalido: !dataValida(i.data), mascara: mascaraData })}</td>
                      <td>
                        <select value={i.contaDebito} className={!i.contaDebito ? c("imp-select-pendente") : undefined}
                          onChange={(e) => gravarCampo(i, "contaDebito", e.target.value)}>
                          <option value="">-- Selecione / Pendente --</option>
                          {opcoesConta.map((conta) => <option key={conta} value={conta}>{conta}</option>)}
                        </select>
                      </td>
                      <td>{campo(i, "contaCredito")}</td>
                      <td>{campo(i, "valor", { invalido: !(i.valor > 0), tipo: "number" })}</td>
                      <td>
                        {i.isMultaJurosLinha
                          ? <span className={c("imp-selo", "imp-selo-mj")}>Multa / Juros · reclassificação</span>
                          : <span className={c("imp-selo", "imp-selo-principal")}>{i.desmembrada ? "Pagamento total c/ M/J" : "Pagamento"}</span>}
                        {i.origem === "MANUAL" && <span className={c("imp-selo", "imp-selo-manual")}>Manual</span>}
                        {campo(i, "historico")}
                        {motivos.length > 0 && <span className={c("imp-motivo")}>⚠ Pendência: {motivos.join(" · ")}</span>}
                      </td>
                      <td>
                        {seloConferencia(i)}
                        {campo(i, "numDoc", { mascara: (v) => v.replace(/\D/g, "") })}
                        {dicaCnpj(i)}
                        {i.desmembrada && i.totalGuia > 0 && (
                          <span className={c("imp-dica-doc")}>
                            {i.isMultaJurosLinha
                              ? "D Multa/Juros / C Imposto — tira o M/J de dentro do imposto"
                              : `Principal ${formatarMoedaBr(i.valorPrincipal)} + M/J ${formatarMoedaBr(i.valorMJ)} = ${formatarMoedaBr(i.totalGuia)}`}
                          </span>
                        )}
                      </td>
                      <td>
                        <div className={c("imp-acao")}>
                          {i.nomeArquivo && urls.current[i.nomeArquivo] && (
                            <button className={c("imp-mini", "imp-mini-ver")} title={`Visualizar ${i.nomeArquivo}`}
                              onClick={() => setJanela({ tipo: "pdf", nome: i.nomeArquivo })}>👁️ Ver</button>
                          )}
                          <button className={c("imp-mini", "imp-mini-x")} title="Remover lançamento" onClick={() => excluir(i)}>X</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!visiveis.length && <tr><td colSpan={8} className={c("imp-vazio")}>Nenhum lançamento neste filtro.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className={c("imp-rodape")}>
            <button className={c("imp-btn", "imp-btn-roxo")} onClick={adicionarLinha}>➕ Adicionar linha</button>
            <button className={c("imp-btn", "imp-btn-vermelho")} onClick={limparTudo}>🧹 Limpar tudo</button>
            <label className={c("imp-rotulo", "imp-nome")}>Nome da planilha (sugerido pelo PDF enviado):
              <div>
                <input className={c("imp-input")} value={nomeExport} placeholder="IMPORTACAO_ALTERDATA"
                  onChange={(e) => { setNomeExport(e.target.value); nomeEditado.current = e.target.value.trim() !== ""; }}
                  onBlur={atualizarNomeSugerido} />
                <span>.xlsx</span>
              </div>
            </label>
            <button className={c("imp-btn", "imp-btn-verde", "imp-btn-grande")} onClick={exportar}>Gerar planilha Alterdata (.xlsx)</button>
          </div>
        </>
      )}

      {s.arquivos.length > 0 && !temLinhas && (
        <div style={{ textAlign: "right" }}>
          <button className={c("imp-btn", "imp-btn-vermelho")} onClick={limparTudo}>🧹 Limpar tudo</button>
        </div>
      )}

      {status.msg && <div className={c("imp-status", status.tipo === "ok" && "imp-status-ok", status.tipo === "erro" && "imp-status-erro")}>{status.msg}</div>}

      {janela && (
        <div className={c("imp-fundo")} onClick={(e) => { if (e.target === e.currentTarget) setJanela(null); }}>
          {janela.tipo === "pdf" ? (
            <div className={c("imp-janela", "imp-janela-pdf")}>
              <div className={c("imp-janela-topo")}>
                <span>Visualizando guia: {janela.nome}</span>
                <button className={c("imp-btn", "imp-btn-vermelho")} onClick={() => setJanela(null)}>Fechar ✖ (Esc)</button>
              </div>
              <iframe title={janela.nome} src={urls.current[janela.nome]} />
            </div>
          ) : (
            <div className={c("imp-janela")} role="dialog" aria-modal="true">
              <div className={c("imp-janela-topo")}><span>{janela.titulo}</span></div>
              <div className={c("imp-janela-corpo")}>{janela.texto}</div>
              <div className={c("imp-janela-botoes")}>
                {janela.tipo === "confirmar" ? (
                  <>
                    <button className={c("imp-btn", "imp-btn-claro")} onClick={() => setJanela(null)}>Cancelar</button>
                    <button className={c("imp-btn", janela.botao.includes("Limpar") ? "imp-btn-vermelho" : "imp-btn-verde")} onClick={janela.aoConfirmar}>{janela.botao}</button>
                  </>
                ) : (
                  <button className={c("imp-btn")} onClick={() => setJanela(null)}>OK</button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
