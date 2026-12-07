import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createSupabaseServerClient } from "@/lib/supabase/client";
import { supabaseServico } from "@/lib/ia/contexto";
import { comporTitulo, faltando, normalizarEtiquetaForm, perguntaVisivel, preencherComUsuario, type PreencherUsuario, type UsuarioForm } from "@/lib/gestao/formularios";
import { chaveTicketAnexo, gerarTicketAnexo } from "@/lib/gestao/anexo-ticket";

export const dynamic = "force-dynamic";

/**
 * Formulário público da Gestão (Painel Contábil, Etapa 6 — portado do JCN /api/gestao/form).
 * PÚBLICO (liberado no middleware), guardado pelo token do formulário; grava com a chave de serviço.
 *   GET  ?token=...  -> definição pública do formulário
 *   POST { token, titulo, descricao?, prazo?, prioridade?, respostas[] } -> cria a tarefa
 * Pergunta tipo "anexo": chega aqui só com os NOMES dos arquivos; o POST devolve { id_tarefa, ticket_anexo } e os
 * arquivos sobem em /api/gestao/form/anexo, que confere o ticket (lib/gestao/anexo-ticket.ts).
 * Diferença do JCN: a tabela `usuarios` do Painel tem `ativo` (não `ativo_sistema`).
 */
interface Pergunta {
  id?: string; label: string; obrigatorio: boolean; tipo?: string; opcoes?: string[]; destino?: string;
  ajuda?: string; condicao?: { pergunta: string; opcao: string } | null; pendente_anexo?: boolean;
  preencher?: PreencherUsuario | null; caixas?: boolean;
}
type Resposta = string | string[];
type Servico = ReturnType<typeof supabaseServico>;

/** Usuário do Painel com esse e-mail (comparação exata: `_`/`%` do e-mail não viram curinga). */
async function usuarioPorEmail(sb: Servico, email: string) {
  const { data: cands } = await sb.from("usuarios").select("email,nome,ativo,perfil").ilike("email", email);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((cands ?? []) as any[]).find((c) => (c.email as string).toLowerCase() === email.toLowerCase()) ?? null;
}

/**
 * Quem está logado no Painel ao abrir/enviar o form — o form continua público: sem sessão volta null e a pessoa
 * digita nome/e-mail. Só conta usuário interno ativo, e o nome vem do cadastro, nunca do navegador.
 */
async function usuarioDaSessao(sb: Servico): Promise<UsuarioForm | null> {
  try {
    const { data: { user } } = await createSupabaseServerClient(await cookies()).auth.getUser();
    const email = user?.email?.trim().toLowerCase();
    if (!email) return null;
    const u = await usuarioPorEmail(sb, email);
    if (!u || u.ativo === false || u.perfil === "Cliente") return null;
    return { nome: ((u.nome as string | null) ?? "").trim() || email, email };
  } catch {
    return null;
  }
}

function gerarIdTarefa(): string {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(4)))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
  return `TRF-${hex}`;
}

export async function GET(req: NextRequest) {
  const token = new URL(req.url).searchParams.get("token");
  if (!token) return NextResponse.json({ error: "Token ausente." }, { status: 400 });
  const sb = supabaseServico();
  const { data } = await sb.from("gestao_formularios").select("*").eq("token", token).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const f = data as any;
  if (!f || !f.ativo) return NextResponse.json({ error: "Formulário indisponível." }, { status: 404 });
  const perguntasF = (f.perguntas ?? []) as Pergunta[];
  const usuario = await usuarioDaSessao(sb);
  return NextResponse.json({
    usuario,
    titulo: f.titulo,
    descricao: f.descricao,
    mostra_descricao: f.mostra_descricao,
    mostra_prazo: f.mostra_prazo,
    mostra_prioridade: f.mostra_prioridade,
    prioridade_padrao: f.prioridade_padrao,
    titulo_composto: Array.isArray(f.titulo_composicao) && f.titulo_composicao.length > 0,
    // Sem o `destino` (mapeamento interno).
    perguntas: perguntasF.map((p) => ({
      id: p.id ?? null, label: p.label, obrigatorio: p.obrigatorio, tipo: p.tipo ?? "texto", opcoes: p.opcoes ?? [],
      ajuda: p.ajuda ?? null, condicao: p.condicao ?? null, pendente_anexo: !!p.pendente_anexo, preencher: p.preencher ?? null,
      caixas: !!p.caixas,
    })),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as
    | { token?: string; titulo?: string; descricao?: string; prazo?: string; prioridade?: string; respostas?: Resposta[] }
    | null;
  if (!body?.token) return NextResponse.json({ error: "Token ausente." }, { status: 400 });

  const sb = supabaseServico();
  const { data } = await sb.from("gestao_formularios").select("*").eq("token", body.token).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const f = data as any;
  if (!f || !f.ativo) return NextResponse.json({ error: "Formulário indisponível." }, { status: 404 });

  const perguntas = (f.perguntas ?? []) as Pergunta[];
  // Logado: nome/e-mail das perguntas `preencher` vêm da SESSÃO (o que o navegador mandar é ignorado).
  const usuario = await usuarioDaSessao(sb);
  const respostas = preencherComUsuario(perguntas, Array.isArray(body.respostas) ? body.respostas : [], usuario);

  const tokensTitulo = Array.isArray(f.titulo_composicao) ? (f.titulo_composicao as string[]) : null;
  const titulo = (body.titulo ?? "").trim() || comporTitulo(tokensTitulo, f.titulo ?? "", perguntas, respostas);
  if (!titulo) return NextResponse.json({ error: "Informe o título da solicitação." }, { status: 400 });

  // Obrigatórias só entre as visíveis (pergunta condicional oculta não bloqueia o envio).
  const faltam = faltando(perguntas, respostas);
  if (faltam.length) return NextResponse.json({ error: `Responda: ${faltam[0].label}` }, { status: 400 });

  let status = f.status_inicial as string | null;
  if (!status) {
    const { data: st } = await sb
      .from("gestao_status")
      .select("slug")
      .eq("id_quadro", f.id_quadro)
      .order("ordem", { ascending: true })
      .limit(1)
      .maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    status = (st as any)?.slug ?? "A_FAZER";
  }

  // Campos personalizados do destino "campo:<id>" (valida contra as opções).
  const idsCampos = perguntas.map((p) => (p.destino ?? "").startsWith("campo:") ? (p.destino as string).slice(6) : "").filter(Boolean);
  const { data: camposDefRaw } = idsCampos.length
    ? await sb.from("gestao_campos").select("id,tipo,opcoes").in("id", idsCampos)
    : { data: [] as unknown[] };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const camposDef = new Map(((camposDefRaw ?? []) as any[]).map((c) => [c.id as string, c]));

  const strOf = (r: Resposta | undefined) => (Array.isArray(r) ? r.join(", ") : (r ?? "")).trim();
  const vaziaResp = (r: Resposta | undefined) =>
    Array.isArray(r) ? r.filter((x) => (x ?? "").trim()).length === 0 : !(r ?? "").trim();
  const arrOf = (r: Resposta | undefined) =>
    (Array.isArray(r) ? r : String(r ?? "").split(",")).map((x) => x.trim()).filter(Boolean);

  // Cada resposta vai para o seu `destino`: campo / etiqueta / prazo / descrição.
  const etiquetas: string[] = [...((f.etiquetas_padrao ?? []) as string[])];
  const campos: Record<string, unknown> = {};
  const linhasDesc: string[] = [];
  let prazoDeCampo: string | null = null;
  let anexoPendente = false;

  perguntas.forEach((p, i) => {
    if (!perguntaVisivel(p, perguntas, respostas)) return;
    const r = respostas[i];
    // Anexo: os arquivos sobem depois (rota /anexo) e aparecem nos anexos da tarefa.
    if (p.tipo === "anexo") return;
    if (p.pendente_anexo && !vaziaResp(r)) anexoPendente = true;
    const dest = p.destino ?? "descricao";
    if (dest === "etiquetas") {
      arrOf(r).map(normalizarEtiquetaForm).filter(Boolean).forEach((v) => { if (!etiquetas.includes(v)) etiquetas.push(v); });
    } else if (dest === "prazo") {
      const v = strOf(r); if (v) prazoDeCampo = v;
    } else if (dest.startsWith("campo:")) {
      const def = camposDef.get(dest.slice(6));
      if (def) {
        const ops = new Set((def.opcoes ?? []) as string[]);
        const ok = (v: string) => ops.size === 0 || ops.has(v);
        // Valor fora das opções do campo não some: vai para a descrição.
        const fora: string[] = [];
        if (p.tipo === "multipla" || def.tipo === "multi") {
          const todos = arrOf(r);
          const vals = todos.filter(ok);
          todos.filter((v) => !ok(v)).forEach((v) => fora.push(v));
          if (vals.length) campos[def.id] = vals;
        } else {
          const v = strOf(r);
          if (v && ok(v)) campos[def.id] = v; else if (v) fora.push(v);
        }
        if (fora.length) linhasDesc.push(`${p.label} (fora das opções): ${fora.join(", ")}`);
      } else {
        const v = strOf(r); if (v) linhasDesc.push(`${p.label}: ${v}`);
      }
    } else {
      const v = strOf(r); if (v) linhasDesc.push(`${p.label}: ${v}`);
    }
  });

  const partes: string[] = [];
  if (f.mostra_descricao && (body.descricao ?? "").trim()) partes.push((body.descricao ?? "").trim());
  if (linhasDesc.length) partes.push(linhasDesc.join("\n"));
  if (anexoPendente) partes.push("⚠️ Anexo pendente: o respondente indicou documentos; solicitar/anexar na tarefa.");
  const descricao = partes.join("\n\n") || null;

  const prioridade = f.mostra_prioridade && body.prioridade ? body.prioridade : f.prioridade_padrao;
  const prazo = prazoDeCampo ?? (f.mostra_prazo && body.prazo ? body.prazo : null);
  const now = new Date().toISOString();

  // Responsável fixo do formulário, por e-mail: só usuário interno ativo conta (nunca texto livre).
  const emailForm = (f.responsavel_email ?? "").trim();
  let responsavelEmailResolvido: string | null = null;
  if (emailForm) {
    const u = await usuarioPorEmail(sb, emailForm);
    if (u && u.ativo !== false && u.perfil !== "Cliente") responsavelEmailResolvido = u.email as string;
  }

  const idTarefa = gerarIdTarefa();
  const { error } = await sb.from("gestao_tarefas").insert({
    id_tarefa: idTarefa,
    id_quadro: f.id_quadro,
    titulo,
    descricao,
    status,
    prioridade,
    // Com responsável resolvido, o gatilho-espelho preenche pelo vínculo abaixo.
    responsavel: null,
    prazo,
    data_inicio: null,
    ordem: 0,
    etiquetas,
    subtarefas: [],
    campos,
    recorrencia: null,
    pontos: null,
    created_by: responsavelEmailResolvido ?? "Formulário",
    // Origem para as automações ("Origem da tarefa = Formulário") e para o "Criada por".
    origem: { tipo: "formulario", id_formulario: f.id, titulo_formulario: f.titulo ?? null, enviado_por: usuario?.email ?? null },
    created_at: now,
    updated_at: now,
  } as never);
  if (error) return NextResponse.json({ error: "Não foi possível registrar a solicitação." }, { status: 500 });

  // Vínculo + trilha só quando resolveu; falha aqui não derruba a tarefa já criada.
  if (responsavelEmailResolvido) {
    const emailLc = responsavelEmailResolvido.toLowerCase();
    const { error: vErr } = await sb.from("gestao_tarefa_vinculados").insert({
      id_tarefa: idTarefa,
      usuario_email: emailLc,
      tipo: "responsavel",
      origem: "form",
    } as never);
    if (!vErr) {
      await sb.from("gestao_vinculo_log").insert({
        ator_email: "Formulário",
        alvo_email: emailLc,
        acao: "vinculou",
        tipo: "responsavel",
        id_tarefa: idTarefa,
      } as never);
    }
  }

  const temAnexo = perguntas.some((p) => p.tipo === "anexo");
  const ticket_anexo = temAnexo ? gerarTicketAnexo(chaveTicketAnexo(), idTarefa) : undefined;
  return NextResponse.json({ ok: true, id_tarefa: idTarefa, ticket_anexo });
}
