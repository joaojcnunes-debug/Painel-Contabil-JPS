"use client";

import Dica from "@/components/ui/Dica";
import { DICAS_GESTAO_FORM_PUBLICO } from "@/lib/dicas/gestao";
import { useEffect, useRef, useState } from "react";
import { Loader2, CheckCircle2, Send, Paperclip, Upload, X, ChevronDown, Check, ClipboardPaste } from "lucide-react";
import { normalizarTexto } from "@/lib/busca/texto";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { faltando, perguntaVisivel, ordemExibicao, preencherComUsuario, preenchidaPeloLogin, type PerguntaBase, type UsuarioForm } from "@/lib/gestao/formularios";

const MAX_ANEXO = 50 * 1024 * 1024; // = MAX_BYTES_ANEXO_FORM (limite de upload do Storage)
const MAX_ARQUIVOS = 10; // = MAX_ANEXOS_FORM da rota /api/gestao/form/anexo

const PRIORIDADES = [
  { value: "Baixa", label: "Baixa" },
  { value: "Media", label: "Média" },
  { value: "Alta", label: "Alta" },
  { value: "Urgente", label: "Urgente" },
];

// F1.5: id/ajuda/condicao/pendente_anexo vêm da rota; regras puras em lib/gestao/formularios.ts.
type Pergunta = PerguntaBase;
interface FormDef {
  titulo: string;
  descricao: string | null;
  mostra_descricao: boolean;
  mostra_prazo: boolean;
  mostra_prioridade: boolean;
  prioridade_padrao: string;
  titulo_composto?: boolean;
  perguntas: Pergunta[];
  // Logado no painel (login Google) e o form tem pergunta `preencher`: elas somem e o servidor as responde.
  usuario?: UsuarioForm | null;
}

/** Respostas em branco, já com nome/e-mail de quem está logado (mesma regra do servidor). */
const respostasIniciais = (d: FormDef) =>
  preencherComUsuario(d.perguntas, d.perguntas.map((p) => (p.tipo === "multipla" ? [] : "")), d.usuario ?? null);

// Rota Next same-origin (Etapa 6: substitui a Edge Function gestao-form-submit).
const ENDPOINT = "/api/gestao/form";
const HEADERS = { "Content-Type": "application/json" };

function fmtBytes(n: number): string {
  if (n < 1048576) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

/**
 * Imagem colada (print, "Copiar imagem") chega como "image.png": ganha um nome que diz o que é e não repete
 * entre colagens. Arquivo copiado do Explorer mantém o nome dele.
 */
function nomearColado(f: File, ordem: number): File {
  if (f.name && !/^image\.\w+$/i.test(f.name)) return f;
  const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg").replace(/[^a-z0-9]/gi, "") || "png";
  const d = new Date();
  const dois = (n: number) => String(n).padStart(2, "0");
  const carimbo = `${d.getFullYear()}${dois(d.getMonth() + 1)}${dois(d.getDate())}-${dois(d.getHours())}${dois(d.getMinutes())}${dois(d.getSeconds())}`;
  return new File([f], `imagem-colada-${carimbo}-${ordem}.${ext}`, { type: f.type || "image/png" });
}

/** Miniatura de imagem na lista de arquivos (mostra o que foi colado); outros formatos ficam com o clipe. */
function Miniatura({ arquivo }: { arquivo: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo.type.startsWith("image/")) { setUrl(null); return; }
    const u = URL.createObjectURL(arquivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" className="size-9 shrink-0 rounded border border-gray-200 object-cover" /> : <Paperclip className="size-3.5 shrink-0 text-gray-400" />;
}

/**
 * Área "solte aqui os arquivos" da pergunta tipo anexo.
 * 11/11/2026 (pedido: "a opção de colar uma imagem tanto nas OS quanto nos formulários"): Ctrl+V em qualquer
 * ponto do formulário cola a imagem aqui (com mais de uma pergunta de anexo, vai para a que tem o foco, senão
 * para a primeira). Colando TEXTO num campo de texto, o texto entra normal — Word/Excel também mandam uma
 * imagem junto, e ela não deve virar anexo. O botão "Colar imagem copiada" lê a área de transferência (celular).
 */
function CampoAnexo({ arquivos, onChange }: { arquivos: File[]; onChange: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const [arrastando, setArrastando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  function adicionar(lista: FileList | File[] | null) {
    if (!lista?.length) return;
    const todos = Array.from(lista);
    const grandes = todos.filter((f) => f.size > MAX_ANEXO);
    const cabem = todos.filter((f) => f.size <= MAX_ANEXO);
    const novos = [...arquivos, ...cabem].slice(0, MAX_ARQUIVOS);
    const avisos: string[] = [];
    if (grandes.length) avisos.push(`Acima de 50 MB, não incluído: ${grandes.map((g) => g.name).join(", ")}`);
    if (arquivos.length + cabem.length > MAX_ARQUIVOS) avisos.push(`Máximo de ${MAX_ARQUIVOS} arquivos.`);
    setAviso(avisos.length ? avisos.join(" ") : null);
    onChange(novos);
    if (ref.current) ref.current.value = "";
  }
  const colados = (lista: File[]) => lista.map((f, k) => nomearColado(f, arquivos.length + k + 1));

  // Sem lista de dependências de propósito: re-registra a cada render para enxergar a lista atual de arquivos.
  useEffect(() => {
    function aoColar(e: ClipboardEvent) {
      const lista = Array.from(e.clipboardData?.files ?? []);
      const meu = caixa.current;
      if (!lista.length || !meu) return;
      const alvo = e.target instanceof Element ? e.target : null;
      const dono = alvo?.closest("[data-campo-anexo]") ?? document.querySelector("[data-campo-anexo]");
      if (dono !== meu) return;
      const emTexto = alvo instanceof HTMLTextAreaElement || (alvo instanceof HTMLInputElement && alvo.type !== "file")
        || (alvo instanceof HTMLElement && alvo.isContentEditable);
      if (emTexto && (e.clipboardData?.getData("text/plain") ?? "").trim()) return;
      e.preventDefault();
      adicionar(colados(lista));
      if (!alvo || !meu.contains(alvo)) meu.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    document.addEventListener("paste", aoColar);
    return () => document.removeEventListener("paste", aoColar);
  });

  async function colarDoBotao() {
    try {
      if (!navigator.clipboard?.read) throw new Error("sem clipboard.read");
      const itens = await navigator.clipboard.read();
      const lista: File[] = [];
      for (const it of itens) {
        const tipo = it.types.find((t) => t.startsWith("image/"));
        if (tipo) lista.push(new File([await it.getType(tipo)], `image.${tipo.split("/")[1] ?? "png"}`, { type: tipo }));
      }
      if (!lista.length) { setAviso("Não há imagem copiada. Copie uma imagem ou tire um print (Windows + Shift + S) e tente de novo."); return; }
      adicionar(colados(lista));
    } catch {
      setAviso("O navegador não deixou ler a imagem copiada. Clique na área acima e aperte Ctrl+V.");
    }
  }

  return (
    <div ref={caixa} data-campo-anexo="">
      <div
        role="button"
        tabIndex={0}
        onClick={() => ref.current?.click()}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ref.current?.click(); } }}
        onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => { e.preventDefault(); setArrastando(false); adicionar(e.dataTransfer.files); }}
        className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed px-3 py-6 text-center transition-colors ${arrastando ? "border-[#4A5326] bg-marca-light" : "border-gray-300 hover:border-[#4A5326]"}`}
      >
        <Upload className="size-5 text-gray-400" />
        <p className="text-sm font-medium text-gray-600">Solte aqui os arquivos</p>
        <p className="text-xs text-gray-400">Clique para escolher, arraste e solte, ou cole uma imagem com Ctrl+V</p>
        <p className="text-[11px] text-gray-400">Fotos, imagens, vídeos e documentos de qualquer formato · até {MAX_ARQUIVOS} arquivos de 50 MB</p>
        {/* image/* e video/* fazem o celular oferecer câmera e galeria; o "*\/*" mantém qualquer outro formato. */}
        <input ref={ref} type="file" multiple accept="image/*,video/*,*/*" className="hidden" onChange={(e) => adicionar(e.target.files)} />
      </div>
      <button type="button" onClick={colarDoBotao} className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-medium text-gray-600 hover:border-[#006B54] hover:text-[#006B54]">
        <ClipboardPaste className="size-3.5" /> Colar imagem copiada
      </button>
      {aviso && <p className="mt-1 text-[11px] text-amber-700">{aviso}</p>}
      {arquivos.length > 0 && (
        <ul className="mt-2 space-y-1">
          {arquivos.map((f, k) => (
            <li key={`${k}-${f.name}`} className="flex items-center gap-2 rounded-md bg-gray-50 px-2 py-1 text-xs text-gray-700">
              <Miniatura arquivo={f} />
              <span className="flex-1 truncate">{f.name}</span>
              <span className="text-gray-400">{fmtBytes(f.size)}</span>
              <button type="button" onClick={() => onChange(arquivos.filter((_, j) => j !== k))} className="text-gray-400 hover:text-red-600" title="Remover"><X className="size-3.5" /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const inputCls = "w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-[#4A5326] focus:outline-none focus:ring-1 focus:ring-[#4A5326]";

/**
 * Múltipla escolha como lista fechada (ex.: "Produtos (T.I)"): as opções só aparecem ao abrir,
 * dá para filtrar digitando, e na caixa ficam apenas as escolhidas (com X para tirar).
 */
function CampoMultipla({ opcoes, valor, onChange }: { opcoes: string[]; valor: string[]; onChange: (v: string[]) => void }) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const wrapRef = useRef<HTMLDivElement>(null);
  const buscaRef = useRef<HTMLInputElement>(null);

  // Fecha ao clicar fora.
  useEffect(() => {
    if (!aberto) return;
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) { setAberto(false); setBusca(""); }
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [aberto]);

  useEffect(() => { if (aberto) buscaRef.current?.focus(); }, [aberto]);

  const q = normalizarTexto(busca);
  const filtradas = q ? opcoes.filter((o) => normalizarTexto(o).includes(q)) : opcoes;
  const alternar = (o: string) => onChange(valor.includes(o) ? valor.filter((x) => x !== o) : [...valor, o]);

  if (opcoes.length === 0) return <p className="text-xs text-gray-400">Sem opções.</p>;
  return (
    <div ref={wrapRef} className="relative">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAberto((a) => !a); } else if (e.key === "Escape") setAberto(false); }}
        className={`${inputCls} flex min-h-[38px] cursor-pointer items-center gap-2 bg-white`}
      >
        <div className="flex flex-1 flex-wrap gap-1.5">
          {valor.length === 0 && <span className="text-gray-400">Selecione…</span>}
          {valor.map((o) => (
            <span key={o} className="inline-flex items-center gap-1 rounded-full bg-[#4A5326]/10 py-0.5 pl-2 pr-1 text-xs font-medium text-[#4A5326]">
              {o}
              <button type="button" aria-label={`Remover ${o}`} onClick={(e) => { e.stopPropagation(); alternar(o); }} className="rounded-full p-0.5 hover:bg-[#4A5326]/15">
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
        <ChevronDown className={`size-4 shrink-0 text-gray-400 transition ${aberto ? "rotate-180" : ""}`} />
      </div>
      {aberto && (
        <div className="absolute z-20 mt-1 w-full rounded-lg border border-gray-200 bg-white shadow-lg">
          <div className="border-b border-gray-100 p-2">
            <input
              ref={buscaRef}
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") { setAberto(false); setBusca(""); }
                else if (e.key === "Enter") { e.preventDefault(); if (filtradas.length === 1) { alternar(filtradas[0]); setBusca(""); } }
              }}
              placeholder="Buscar…"
              className="w-full rounded-md border border-gray-200 px-2 py-1.5 text-sm focus:border-[#4A5326] focus:outline-none"
            />
          </div>
          <ul className="max-h-60 overflow-y-auto py-1">
            {filtradas.map((o) => {
              const marcado = valor.includes(o);
              return (
                <li key={o}>
                  <button type="button" onClick={() => alternar(o)} className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-gray-50 ${marcado ? "font-medium text-[#4A5326]" : "text-gray-700"}`}>
                    <span className={`flex size-4 shrink-0 items-center justify-center rounded border ${marcado ? "border-[#4A5326] bg-[#4A5326] text-white" : "border-gray-300"}`}>
                      {marcado && <Check className="size-3" />}
                    </span>
                    {o}
                  </button>
                </li>
              );
            })}
            {filtradas.length === 0 && <li className="px-3 py-2 text-xs text-gray-400">Nada encontrado.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/**
 * Seleção (várias) com `caixas`: todas as opções à vista para marcar, como em Usuários › Unidades e
 * Acesso aos módulos. Com mais de 4 opções aparece "Marcar todas".
 */
function CampoCaixas({ opcoes, valor, onChange }: { opcoes: string[]; valor: string[]; onChange: (v: string[]) => void }) {
  const alternar = (o: string) => onChange(valor.includes(o) ? valor.filter((x) => x !== o) : [...valor, o]);
  const todas = opcoes.length > 0 && opcoes.every((o) => valor.includes(o));
  if (opcoes.length === 0) return <p className="text-xs text-gray-400">Sem opções.</p>;
  return (
    <div className="rounded-lg border border-gray-300 bg-white p-2">
      {opcoes.length > 4 && (
        <div className="mb-1 flex items-center justify-between px-2 text-[11px] text-gray-500">
          <span>{valor.length} de {opcoes.length} marcada(s)</span>
          <button type="button" onClick={() => onChange(todas ? [] : [...opcoes])} className="font-medium text-[#4A5326] hover:underline">
            {todas ? "Desmarcar todas" : "Marcar todas"}
          </button>
        </div>
      )}
      <div className="grid gap-x-2 sm:grid-cols-2">
        {opcoes.map((o) => (
          <label key={o} className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-gray-50">
            <input
              type="checkbox"
              checked={valor.includes(o)}
              onChange={() => alternar(o)}
              className="size-4 shrink-0 rounded border-gray-300 accent-[#4A5326]"
            />
            <span className="text-sm text-gray-700">{o}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * `embutido` (11/11/2026): o formulário dentro de uma janela do painel (ex.: "Cadastrar empresa" no Comercial), sem a
 * página em volta (logo, fundo verde, rodapé) e sem o título — quem abre a janela põe o título nela. Continua claro
 * (force-light), como na página. `onEnviado` avisa quem abriu que a solicitação foi registrada.
 */
export default function FormularioPublico({ token, embutido = false, onEnviado }: { token: string; embutido?: boolean; onEnviado?: () => void }) {
  const [def, setDef] = useState<FormDef | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroCarga, setErroCarga] = useState<string | null>(null);

  const [titulo, setTitulo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [prazo, setPrazo] = useState("");
  const [prioridade, setPrioridade] = useState("Media");
  const [respostas, setRespostas] = useState<(string | string[])[]>([]);
  // Arquivos por índice de pergunta (tipo "anexo"); a resposta enviada é a lista de nomes.
  const [arquivos, setArquivos] = useState<Record<number, File[]>>({});
  const [avisoEnvio, setAvisoEnvio] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [enviado, setEnviado] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetch(`${ENDPOINT}?token=${encodeURIComponent(token)}`, { headers: HEADERS });
        const j = await r.json();
        if (!r.ok) { setErroCarga(j.error ?? "Formulário indisponível."); return; }        setDef(j as FormDef);
        setPrioridade((j as FormDef).prioridade_padrao ?? "Media");
        setRespostas(respostasIniciais({ ...(j as FormDef), perguntas: (j as FormDef).perguntas ?? [] }));
      } catch {
        setErroCarga("Não foi possível carregar o formulário.");
      } finally {
        setCarregando(false);
      }
    })();
  }, [token]);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (!def?.titulo_composto && !titulo.trim()) { setErro("Informe o título da solicitação."); return; }
    // Obrigatórias só entre as visíveis (mesma regra do servidor) — erro claro antes do POST.
    const faltam = def ? faltando(def.perguntas, respostas) : [];
    if (faltam.length) { setErro(`Responda: ${faltam[0].label}`); return; }
    setEnviando(true);
    try {
      const r = await fetch(ENDPOINT, {
        method: "POST",
        headers: HEADERS,
        body: JSON.stringify({ token, titulo, descricao, prazo, prioridade, respostas }),
      });
      const j = await r.json();
      if (!r.ok) { setErro(j.error ?? "Não foi possível enviar."); return; }
      // A solicitação já existe; agora sobem os anexos, um a um, direto ao Storage (URL assinada):
      // preparar → enviar → confirmar. Na Vercel o arquivo não cabe no corpo de uma rota (4,5 MB).
      const falhas: string[] = [];
      const base = { token, id_tarefa: j.id_tarefa, ticket: j.ticket_anexo ?? "" };
      const sb = createSupabaseBrowserClient();
      for (const [idx, lista] of Object.entries(arquivos)) {
        // 0.3.285 (= Painel 0.3.952): pergunta de anexo escondida por condição não manda arquivo.
        const perg = def?.perguntas[Number(idx)];
        if (!perg || !perguntaVisivel(perg, def!.perguntas, respostas)) continue;
        for (const arq of lista) {
          try {
            const rp = await fetch(`${ENDPOINT}/anexo`, {
              method: "POST", headers: HEADERS,
              body: JSON.stringify({ ...base, acao: "preparar", nome: arq.name, tamanho: arq.size }),
            });
            if (!rp.ok) { falhas.push(arq.name); continue; }
            const { path, token_upload } = (await rp.json()) as { path: string; token_upload: string };
            const { error: upErr } = await sb.storage.from("anexos").uploadToSignedUrl(path, token_upload, arq, { contentType: arq.type || undefined });
            if (upErr) { falhas.push(arq.name); continue; }
            const rc = await fetch(`${ENDPOINT}/anexo`, {
              method: "POST", headers: HEADERS,
              body: JSON.stringify({ ...base, acao: "confirmar", path, nome: arq.name }),
            });
            if (!rc.ok) falhas.push(arq.name);
          } catch {
            falhas.push(arq.name);
          }
        }
      }
      setAvisoEnvio(falhas.length ? `A solicitação foi registrada, mas não conseguimos enviar: ${falhas.join(", ")}. Avise a equipe ou anexe pelo card da tarefa.` : null);
      setEnviado(true);
      onEnviado?.();
    } catch {
      setErro("Falha de conexão. Tente novamente.");
    } finally {
      setEnviando(false);
    }
  }

  const conteudo = (
    <>
          {carregando ? (
            <p className="flex items-center justify-center gap-2 py-8 text-sm text-gray-400"><Loader2 className="size-4 animate-spin" /> Carregando…</p>
          ) : erroCarga ? (
            <p className="py-8 text-center text-sm text-gray-500">{erroCarga}</p>
          ) : enviado ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto size-12 text-[#16a34a]" />
              <p className="mt-3 text-lg font-semibold text-gray-800">Solicitação enviada!</p>
              <p className="mt-1 text-sm text-gray-500">Recebemos sua solicitação. Obrigado.</p>
              {avisoEnvio && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-left text-sm text-amber-800">{avisoEnvio}</p>}
              <button type="button" onClick={() => { setEnviado(false); setAvisoEnvio(null); setArquivos({}); setTitulo(""); setDescricao(""); setPrazo(""); if (def) setRespostas(respostasIniciais(def)); }} className="mt-4 text-sm font-medium text-[#4A5326] hover:underline">
                Enviar outra
              </button>
            </div>
          ) : def ? (
            <form onSubmit={enviar} className="space-y-4">
              <div>
                {!embutido && <h1 className="text-xl font-bold text-gray-900">{def.titulo}</h1>}
                {def.descricao && <p className="mt-1 whitespace-pre-line text-sm text-gray-500">{def.descricao}</p>}
                <p className="mt-2 text-xs text-red-600">* Pergunta obrigatória</p>
              </div>
              {/* v0.3.935: em todo formulário — quem envia logado fica gravado como quem criou a tarefa. */}
              {def.usuario && (
                <p className="rounded-lg bg-[#f0f7f0] px-3 py-2 text-sm text-gray-700">
                  Enviando como <span className="font-semibold text-gray-900">{def.usuario.nome}</span> ({def.usuario.email})
                </p>
              )}

              {!def.titulo_composto && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600"><Dica texto={DICAS_GESTAO_FORM_PUBLICO.titulo}>Título / Assunto</Dica> *</label>
                  <input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Resuma sua solicitação" className={inputCls} />
                </div>
              )}

              {def.mostra_descricao && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-600"><Dica texto={DICAS_GESTAO_FORM_PUBLICO.detalhes}>Detalhes</Dica></label>
                  <textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} className={inputCls} />
                </div>
              )}

              {ordemExibicao(def.perguntas).map((i) => {
                const p = def.perguntas[i];
                const tipo = p.tipo ?? "texto";
                const val = respostas[i];
                const setVal = (v: string | string[]) => setRespostas((r) => r.map((x, j) => (j === i ? v : x)));
                // Pergunta condicional: só aparece quando a de origem tem a opção escolhida.
                if (!perguntaVisivel(p, def.perguntas, respostas)) return null;
                // Nome/e-mail de quem está logado: o servidor responde (ver "Enviando como").
                if (preenchidaPeloLogin(p, def.usuario ?? null)) return null;
                return (
                  <div key={p.id ?? i}>
                    <label className="mb-1 block text-xs font-medium text-gray-600">{p.label} {p.obrigatorio && <span className="text-red-600">*</span>}</label>
                    {p.ajuda && <p className="mb-1 text-[11px] text-gray-400">{p.ajuda}</p>}
                    {p.pendente_anexo && (
                      <p className="mb-1 inline-flex items-center gap-1 text-[11px] text-amber-700"><Paperclip className="size-3" /> Descreva os documentos ou cole links; os arquivos serão solicitados pela equipe.</p>
                    )}
                    {tipo === "anexo" ? (
                      <CampoAnexo
                        arquivos={arquivos[i] ?? []}
                        onChange={(lista) => { setArquivos((a) => ({ ...a, [i]: lista })); setVal(lista.map((x) => x.name)); }}
                      />
                    ) : tipo === "texto_longo" ? (
                      <textarea value={(val as string) ?? ""} onChange={(e) => setVal(e.target.value)} rows={3} className={inputCls} />
                    ) : tipo === "selecao" ? (
                      <select value={(val as string) ?? ""} onChange={(e) => setVal(e.target.value)} className={inputCls}>
                        <option value="">Selecione…</option>
                        {(p.opcoes ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : tipo === "multipla" && p.caixas ? (
                      <CampoCaixas opcoes={p.opcoes ?? []} valor={Array.isArray(val) ? val : []} onChange={setVal} />
                    ) : tipo === "multipla" ? (
                      <CampoMultipla opcoes={p.opcoes ?? []} valor={Array.isArray(val) ? val : []} onChange={setVal} />
                    ) : (
                      <input
                        type={tipo === "data" ? "date" : tipo === "data_hora" ? "datetime-local" : tipo === "email" ? "email" : tipo === "telefone" ? "tel" : "text"}
                        inputMode={tipo === "cnpj" || tipo === "cpf" || tipo === "telefone" ? "numeric" : undefined}
                        value={(val as string) ?? ""} onChange={(e) => setVal(e.target.value)} className={inputCls}
                      />
                    )}
                  </div>
                );
              })}

              <div className="grid grid-cols-2 gap-3">
                {def.mostra_prazo && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600"><Dica texto={DICAS_GESTAO_FORM_PUBLICO.prazo}>Prazo desejado</Dica></label>
                    <input type="date" value={prazo} onChange={(e) => setPrazo(e.target.value)} className={inputCls} />
                  </div>
                )}
                {def.mostra_prioridade && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-gray-600"><Dica texto={DICAS_GESTAO_FORM_PUBLICO.prioridade}>Prioridade</Dica></label>
                    <select value={prioridade} onChange={(e) => setPrioridade(e.target.value)} className={inputCls}>
                      {PRIORIDADES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                    </select>
                  </div>
                )}
              </div>

              {erro && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{erro}</p>}

              <button type="submit" disabled={enviando} className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#4A5326] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#00553f] disabled:opacity-60">
                {enviando ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Enviar solicitação
              </button>
            </form>
          ) : null}
    </>
  );

  if (embutido) {
    return <div className="force-light bg-white px-6 py-5 text-gray-900">{conteudo}</div>;
  }

  return (
    // Formulário aberto a gente de fora, como o login e o portal do cliente:
    // continua claro sempre. O tema é preferência de quem usa o painel interno.
    <div className="force-light min-h-screen bg-[#f0f7f0] px-4 py-10">
      {/* 0.3.252 (do Painel): era max-w-lg (512 px) e as caixas de múltipla escolha ficavam espremidas. */}
      <div className="mx-auto max-w-3xl">
        <div className="mb-5 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-gradient-to-br from-[#1C200C] to-[#4A5326] text-2xl">📋</div>
          <p className="mt-2 text-sm font-semibold text-[#00432F]">JSP Contabilidade · Gestão</p>
        </div>

        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm sm:p-8">
          {conteudo}
        </div>
        <p className="mt-4 text-center text-xs text-gray-400">Painel Contábil · JSP Contabilidade</p>
      </div>
    </div>
  );
}
