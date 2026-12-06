// Ferramentas que o Claude usa para ler e mexer no Painel.
//
// Uma definição só, usada em dois lugares:
// - chat do Painel (app/api/ia/chat) via Tool Runner do SDK da Anthropic;
// - servidor MCP (app/api/mcp) para o Claude Code, o app e o claude.ai.
//
// Regras de acesso (valem nos dois caminhos — no MCP o RLS não roda):
// - quem chega aqui já passou por lib/ia/contexto.ts (equipe ativa);
// - Gestão: cada quadro é conferido com gestao_resolver_nivel(email, quadro),
//   a mesma função das políticas RLS. Ler exige qualquer nível; gravar exige "edit".

import "server-only";
import { z } from "zod";
import { gerarId } from "@/lib/utils";
import type { ContextoIA } from "./contexto";

export type Ferramenta<S extends z.ZodObject = z.ZodObject> = {
  nome: string;
  titulo: string;
  descricao: string;
  escrita: boolean;
  schema: S;
  run: (ctx: ContextoIA, input: z.infer<S>) => Promise<unknown>;
};

function definir<S extends z.ZodObject>(f: Ferramenta<S>): Ferramenta<S> {
  return f;
}

// ─── Utilidades ───────────────────────────────────────────────

const NIVEIS = ["view", "comment", "edit", "full"];

export function hojeBrasilia(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

function somarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function falhar(msg: string): never {
  throw new Error(msg);
}

async function nivelQuadro(ctx: ContextoIA, idQuadro: string): Promise<string | null> {
  const { data, error } = await ctx.sb.rpc("gestao_resolver_nivel", {
    p_email: ctx.email,
    p_recurso_tipo: "list",
    p_recurso_id: idQuadro,
  });
  if (error) falhar(error.message);
  return (data as string | null) ?? null;
}

async function exigirEdicao(ctx: ContextoIA, idQuadro: string) {
  // Para Admin a função de nível responde "full" antes de olhar se o quadro existe.
  const { data: quadro } = await ctx.sb
    .from("gestao_quadros")
    .select("id_quadro")
    .eq("id_quadro", idQuadro)
    .maybeSingle();
  if (!quadro) falhar(`Quadro ${idQuadro} não encontrado. Use listar_quadros.`);
  const nivel = await nivelQuadro(ctx, idQuadro);
  if (!nivel || NIVEIS.indexOf(nivel) < NIVEIS.indexOf("edit")) {
    falhar("Sem permissão para alterar tarefas neste quadro.");
  }
}

type QuadroLite = { id_quadro: string; nome: string; restrito: boolean };

async function quadrosVisiveis(ctx: ContextoIA): Promise<QuadroLite[]> {
  const { data, error } = await ctx.sb
    .from("gestao_quadros")
    .select("id_quadro, nome, restrito")
    .order("ordem")
    .order("nome");
  if (error) falhar(error.message);
  const todos = (data ?? []) as QuadroLite[];
  const niveis = await Promise.all(todos.map((q) => nivelQuadro(ctx, q.id_quadro)));
  return todos.filter((_, i) => niveis[i] !== null);
}

async function statusDoQuadro(ctx: ContextoIA, idQuadro: string) {
  const { data, error } = await ctx.sb
    .from("gestao_status")
    .select("slug, nome, tipo")
    .eq("id_quadro", idQuadro)
    .order("ordem");
  if (error) falhar(error.message);
  return (data ?? []) as { slug: string; nome: string; tipo: string }[];
}

// Aceita o slug ("EM_ANDAMENTO") ou o nome ("Em andamento").
async function resolverStatus(ctx: ContextoIA, idQuadro: string, valor: string) {
  const lista = await statusDoQuadro(ctx, idQuadro);
  const alvo = valor.trim().toLowerCase();
  const achado = lista.find((s) => s.slug.toLowerCase() === alvo || s.nome.toLowerCase() === alvo);
  if (!achado) {
    falhar(`Status "${valor}" não existe neste quadro. Opções: ${lista.map((s) => s.slug).join(", ")}`);
  }
  return achado.slug;
}

async function tarefaComAcesso(ctx: ContextoIA, idTarefa: string) {
  const { data, error } = await ctx.sb
    .from("gestao_tarefas")
    .select("id_tarefa, id_quadro, titulo")
    .eq("id_tarefa", idTarefa)
    .maybeSingle();
  if (error) falhar(error.message);
  const t = data as { id_tarefa: string; id_quadro: string; titulo: string } | null;
  if (!t) falhar(`Tarefa ${idTarefa} não encontrada.`);
  await exigirEdicao(ctx, t.id_quadro);
  return t;
}

const DATA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use o formato AAAA-MM-DD");
const PRIORIDADE = z.enum(["Baixa", "Media", "Alta", "Urgente"]);

// ─── Leitura ──────────────────────────────────────────────────

const resumoEscritorio = definir({
  nome: "resumo_escritorio",
  titulo: "Resumo do escritório",
  descricao:
    "Números do dia: clientes ativos, obrigações pendentes e atrasadas, obrigações vencendo nos próximos 7 dias, faturas em aberto e atrasadas, e tarefas da Gestão atrasadas ou vencendo hoje. Bom ponto de partida para perguntas gerais.",
  escrita: false,
  schema: z.object({}),
  run: async (ctx) => {
    const hoje = hojeBrasilia();
    const semana = somarDias(hoje, 7);
    type Consulta = ReturnType<ReturnType<ContextoIA["sb"]["from"]>["select"]>;
    const contar = async (tabela: string, filtro: (q: Consulta) => Consulta) => {
      const { count, error } = await filtro(
        ctx.sb.from(tabela).select("*", { count: "exact", head: true })
      );
      if (error) falhar(error.message);
      return count ?? 0;
    };
    const quadros = await quadrosVisiveis(ctx);
    const ids = quadros.map((q) => q.id_quadro);
    const [clientes, obrigPend, obrigAtras, obrigSemana, fatAbertas, fatAtras] = await Promise.all([
      contar("clientes", (q) => q.eq("status", "Ativo")),
      contar("obrigacoes", (q) => q.in("status", ["PENDENTE", "EM_ANDAMENTO"])),
      contar("obrigacoes", (q) =>
        q.or(`status.eq.ATRASADA,and(status.in.(PENDENTE,EM_ANDAMENTO),data_vencimento.lt.${hoje})`)
      ),
      contar("obrigacoes", (q) =>
        q.in("status", ["PENDENTE", "EM_ANDAMENTO"]).gte("data_vencimento", hoje).lte("data_vencimento", semana)
      ),
      contar("faturas", (q) => q.eq("status", "ABERTA")),
      contar("faturas", (q) => q.eq("status", "ATRASADA")),
    ]);
    let tarefasAtrasadas = 0;
    let tarefasHoje = 0;
    if (ids.length) {
      const { data } = await ctx.sb
        .from("gestao_tarefas")
        .select("id_quadro, status, prazo")
        .in("id_quadro", ids)
        .not("prazo", "is", null)
        .lte("prazo", hoje);
      const concluidos = new Set<string>();
      for (const id of ids) {
        for (const s of await statusDoQuadro(ctx, id)) {
          if (s.tipo === "concluido") concluidos.add(`${id}:${s.slug}`);
        }
      }
      for (const t of (data ?? []) as { id_quadro: string; status: string; prazo: string }[]) {
        if (concluidos.has(`${t.id_quadro}:${t.status}`)) continue;
        if (t.prazo < hoje) tarefasAtrasadas++;
        else tarefasHoje++;
      }
    }
    return {
      data_de_hoje: hoje,
      clientes_ativos: clientes,
      obrigacoes: { pendentes: obrigPend, atrasadas: obrigAtras, vencendo_7_dias: obrigSemana },
      faturas: { abertas: fatAbertas, atrasadas: fatAtras },
      tarefas_gestao: { atrasadas: tarefasAtrasadas, vencendo_hoje: tarefasHoje },
    };
  },
});

const listarClientes = definir({
  nome: "listar_clientes",
  titulo: "Listar clientes",
  descricao:
    "Lista clientes do escritório. Filtra por parte do nome, CNPJ ou CPF (busca) e por situação. Devolve id_cliente, razão social, documento, regime, honorário e responsável.",
  escrita: false,
  schema: z.object({
    busca: z.string().optional().describe("Parte da razão social, nome fantasia, CNPJ ou CPF"),
    status: z.enum(["Ativo", "Inativo", "Suspenso"]).optional(),
    limite: z.number().int().min(1).max(200).optional(),
  }),
  run: async (ctx, { busca, status, limite }) => {
    let q = ctx.sb
      .from("clientes")
      .select("id_cliente, razao_social, nome_fantasia, cnpj, cpf, regime, anexo_simples, status, honorario_mensal, dia_vencimento, municipio, estado, responsavel_nome")
      .order("razao_social")
      .limit(limite ?? 50);
    if (status) q = q.eq("status", status);
    if (busca) {
      const b = busca.replace(/[,()]/g, " ").trim();
      const digitos = b.replace(/\D/g, "");
      const ors = [`razao_social.ilike.%${b}%`, `nome_fantasia.ilike.%${b}%`];
      if (digitos.length >= 3) ors.push(`cnpj.ilike.%${digitos}%`, `cpf.ilike.%${digitos}%`);
      q = q.or(ors.join(","));
    }
    const { data, error } = await q;
    if (error) falhar(error.message);
    return data;
  },
});

const detalharCliente = definir({
  nome: "detalhar_cliente",
  titulo: "Detalhar cliente",
  descricao:
    "Visão 360° de um cliente: cadastro, sócios, obrigações em aberto, faturas em aberto, certificados digitais (sem senha) e últimas NFS-e. Use o id_cliente vindo de listar_clientes.",
  escrita: false,
  schema: z.object({ id_cliente: z.string() }),
  run: async (ctx, { id_cliente }) => {
    const [cli, socios, obrig, fat, certs, nfse] = await Promise.all([
      ctx.sb.from("clientes").select("*").eq("id_cliente", id_cliente).maybeSingle(),
      ctx.sb.from("socios").select("nome, participacao_pct, pro_labore_mensal, status").eq("id_cliente", id_cliente),
      ctx.sb
        .from("obrigacoes")
        .select("id_obrigacao, competencia, data_vencimento, status, responsavel, obrigacoes_catalogo(sigla, nome)")
        .eq("id_cliente", id_cliente)
        .in("status", ["PENDENTE", "EM_ANDAMENTO", "ATRASADA"])
        .order("data_vencimento"),
      ctx.sb
        .from("faturas")
        .select("id_fatura, competencia, valor, data_vencimento, status")
        .eq("id_cliente", id_cliente)
        .in("status", ["ABERTA", "ATRASADA"])
        .order("data_vencimento"),
      ctx.sb.from("certificados_digitais").select("tipo, titular_nome, validade_fim").eq("id_cliente", id_cliente),
      ctx.sb
        .from("nfse_recebidas")
        .select("numero_nfse, dh_emissao, papel, tomador_nome, prestador_nome, valor_servicos, status")
        .eq("id_cliente", id_cliente)
        .order("dh_emissao", { ascending: false })
        .limit(10),
    ]);
    if (cli.error) falhar(cli.error.message);
    if (!cli.data) falhar(`Cliente ${id_cliente} não encontrado.`);
    return {
      cliente: cli.data,
      socios: socios.data ?? [],
      obrigacoes_em_aberto: obrig.data ?? [],
      faturas_em_aberto: fat.data ?? [],
      certificados: certs.data ?? [],
      ultimas_nfse: nfse.data ?? [],
    };
  },
});

const listarObrigacoes = definir({
  nome: "listar_obrigacoes",
  titulo: "Listar obrigações",
  descricao:
    "Lista obrigações fiscais e trabalhistas (DAS, DCTFWeb, FGTS etc.). Filtros: cliente, situação, competência (MM/AAAA ou AAAA-MM, como gravado) e intervalo de vencimento. 'atrasadas: true' traz as vencidas e não entregues.",
  escrita: false,
  schema: z.object({
    id_cliente: z.string().optional(),
    status: z.enum(["PENDENTE", "EM_ANDAMENTO", "ENTREGUE", "ATRASADA", "DISPENSADA"]).optional(),
    atrasadas: z.boolean().optional(),
    vencimento_de: DATA.optional(),
    vencimento_ate: DATA.optional(),
    competencia: z.string().optional(),
    limite: z.number().int().min(1).max(300).optional(),
  }),
  run: async (ctx, f) => {
    let q = ctx.sb
      .from("obrigacoes")
      .select("id_obrigacao, competencia, data_vencimento, data_entrega, status, responsavel, observacoes, clientes(id_cliente, razao_social), obrigacoes_catalogo(sigla, nome)")
      .order("data_vencimento")
      .limit(f.limite ?? 100);
    if (f.id_cliente) q = q.eq("id_cliente", f.id_cliente);
    if (f.status) q = q.eq("status", f.status);
    if (f.atrasadas) {
      q = q.or(`status.eq.ATRASADA,and(status.in.(PENDENTE,EM_ANDAMENTO),data_vencimento.lt.${hojeBrasilia()})`);
    }
    if (f.vencimento_de) q = q.gte("data_vencimento", f.vencimento_de);
    if (f.vencimento_ate) q = q.lte("data_vencimento", f.vencimento_ate);
    if (f.competencia) q = q.eq("competencia", f.competencia);
    const { data, error } = await q;
    if (error) falhar(error.message);
    return data;
  },
});

const listarFaturas = definir({
  nome: "listar_faturas",
  titulo: "Listar faturas de honorários",
  descricao: "Lista faturas de honorários do escritório, por cliente e situação.",
  escrita: false,
  schema: z.object({
    id_cliente: z.string().optional(),
    status: z.enum(["ABERTA", "PAGA", "ATRASADA", "CANCELADA"]).optional(),
    limite: z.number().int().min(1).max(300).optional(),
  }),
  run: async (ctx, f) => {
    let q = ctx.sb
      .from("faturas")
      .select("id_fatura, competencia, valor, data_vencimento, data_pagamento, status, descricao, clientes(id_cliente, razao_social)")
      .order("data_vencimento", { ascending: false })
      .limit(f.limite ?? 100);
    if (f.id_cliente) q = q.eq("id_cliente", f.id_cliente);
    if (f.status) q = q.eq("status", f.status);
    const { data, error } = await q;
    if (error) falhar(error.message);
    return data;
  },
});

const listarNfse = definir({
  nome: "listar_nfse",
  titulo: "Listar NFS-e",
  descricao:
    "Lista NFS-e capturadas (emitidas ou tomadas pelo cliente), com valor, tomador/prestador e situação. Filtros: cliente e período de emissão.",
  escrita: false,
  schema: z.object({
    id_cliente: z.string().optional(),
    emissao_de: DATA.optional(),
    emissao_ate: DATA.optional(),
    limite: z.number().int().min(1).max(300).optional(),
  }),
  run: async (ctx, f) => {
    let q = ctx.sb
      .from("nfse_recebidas")
      .select("chave, numero_nfse, dh_emissao, papel, status, origem, prestador_nome, prestador_cnpj, tomador_nome, tomador_cnpj, valor_servicos, valor_iss, discriminacao, clientes(id_cliente, razao_social)")
      .order("dh_emissao", { ascending: false })
      .limit(f.limite ?? 50);
    if (f.id_cliente) q = q.eq("id_cliente", f.id_cliente);
    if (f.emissao_de) q = q.gte("dh_emissao", `${f.emissao_de}T00:00:00-03:00`);
    if (f.emissao_ate) q = q.lte("dh_emissao", `${f.emissao_ate}T23:59:59-03:00`);
    const { data, error } = await q;
    if (error) falhar(error.message);
    return data;
  },
});

const listarQuadros = definir({
  nome: "listar_quadros",
  titulo: "Listar quadros da Gestão",
  descricao:
    "Lista os quadros da Gestão que a pessoa pode ver, com os status de cada um (slug, nome e tipo). Use antes de criar ou mover tarefas.",
  escrita: false,
  schema: z.object({}),
  run: async (ctx) => {
    const quadros = await quadrosVisiveis(ctx);
    return Promise.all(
      quadros.map(async (q) => ({ ...q, status: await statusDoQuadro(ctx, q.id_quadro) }))
    );
  },
});

const listarTarefas = definir({
  nome: "listar_tarefas",
  titulo: "Listar tarefas da Gestão",
  descricao:
    "Lista tarefas da Gestão. Sem id_quadro, procura em todos os quadros visíveis. Filtros: responsável (e-mail), status (slug), prazo (atrasadas, hoje, semana, sem-prazo), busca no título/descrição e incluir_concluidas.",
  escrita: false,
  schema: z.object({
    id_quadro: z.string().optional(),
    responsavel: z.string().optional().describe("E-mail do responsável"),
    status: z.string().optional(),
    prazo: z.enum(["atrasadas", "hoje", "semana", "sem-prazo"]).optional(),
    busca: z.string().optional(),
    incluir_concluidas: z.boolean().optional(),
    limite: z.number().int().min(1).max(300).optional(),
  }),
  run: async (ctx, f) => {
    const visiveis = await quadrosVisiveis(ctx);
    const nomes = new Map(visiveis.map((q) => [q.id_quadro, q.nome]));
    if (f.id_quadro && !nomes.has(f.id_quadro)) falhar("Quadro não encontrado ou sem acesso.");
    const ids = f.id_quadro ? [f.id_quadro] : [...nomes.keys()];
    if (!ids.length) return [];

    const concluidos = new Set<string>();
    for (const id of ids) {
      for (const s of await statusDoQuadro(ctx, id)) {
        if (s.tipo === "concluido") concluidos.add(`${id}:${s.slug}`);
      }
    }
    const hoje = hojeBrasilia();
    let q = ctx.sb
      .from("gestao_tarefas")
      .select("id_tarefa, id_quadro, titulo, descricao, status, prioridade, responsavel, data_inicio, prazo, etiquetas, subtarefas")
      .in("id_quadro", ids)
      .order("prazo", { ascending: true, nullsFirst: false })
      .limit(f.limite ?? 100);
    if (f.responsavel) q = q.ilike("responsavel", f.responsavel);
    if (f.status) q = q.eq("status", f.status);
    if (f.prazo === "atrasadas") q = q.lt("prazo", hoje);
    if (f.prazo === "hoje") q = q.eq("prazo", hoje);
    if (f.prazo === "semana") q = q.gte("prazo", hoje).lte("prazo", somarDias(hoje, 7));
    if (f.prazo === "sem-prazo") q = q.is("prazo", null);
    if (f.busca) {
      const b = f.busca.replace(/[,()]/g, " ").trim();
      q = q.or(`titulo.ilike.%${b}%,descricao.ilike.%${b}%`);
    }
    const { data, error } = await q;
    if (error) falhar(error.message);
    type Linha = { id_quadro: string; status: string; subtarefas: { concluida: boolean }[] | null } & Record<string, unknown>;
    return ((data ?? []) as Linha[])
      .map((t) => ({
        ...t,
        quadro: nomes.get(t.id_quadro),
        concluida: concluidos.has(`${t.id_quadro}:${t.status}`),
        subtarefas: `${(t.subtarefas ?? []).filter((s) => s.concluida).length}/${(t.subtarefas ?? []).length}`,
      }))
      .filter((t) => f.incluir_concluidas || f.status || !t.concluida);
  },
});

// ─── Escrita ──────────────────────────────────────────────────

const criarTarefa = definir({
  nome: "criar_tarefa",
  titulo: "Criar tarefa na Gestão",
  descricao:
    "Cria uma tarefa num quadro da Gestão. Precisa de id_quadro (use listar_quadros) e título. Status aceita slug ou nome; sem status, entra no primeiro status do quadro. Subtarefas é uma lista de textos.",
  escrita: true,
  schema: z.object({
    id_quadro: z.string(),
    titulo: z.string().min(1).max(300),
    descricao: z.string().optional(),
    status: z.string().optional(),
    prioridade: PRIORIDADE.optional(),
    responsavel: z.string().optional().describe("E-mail do responsável"),
    data_inicio: DATA.optional(),
    prazo: DATA.optional(),
    etiquetas: z.array(z.string()).optional(),
    subtarefas: z.array(z.string()).optional(),
  }),
  run: async (ctx, f) => {
    await exigirEdicao(ctx, f.id_quadro);
    const status = f.status
      ? await resolverStatus(ctx, f.id_quadro, f.status)
      : (await statusDoQuadro(ctx, f.id_quadro))[0]?.slug ?? "A_FAZER";
    const { data, error } = await ctx.sb
      .from("gestao_tarefas")
      .insert({
        id_tarefa: gerarId("TRF"),
        id_quadro: f.id_quadro,
        titulo: f.titulo,
        descricao: f.descricao ?? null,
        status,
        prioridade: f.prioridade ?? "Media",
        responsavel: f.responsavel?.toLowerCase() ?? null,
        data_inicio: f.data_inicio ?? null,
        prazo: f.prazo ?? null,
        etiquetas: f.etiquetas ?? [],
        subtarefas: (f.subtarefas ?? []).map((titulo) => ({
          id: gerarId("SUB"),
          titulo,
          concluida: false,
        })),
        created_by: ctx.email,
      })
      .select("id_tarefa, id_quadro, titulo, status, prioridade, responsavel, prazo")
      .single();
    if (error) falhar(error.message);
    return { criada: data };
  },
});

const atualizarTarefa = definir({
  nome: "atualizar_tarefa",
  titulo: "Atualizar tarefa da Gestão",
  descricao:
    "Altera uma tarefa existente: mover de status, mudar prioridade, responsável, prazo, título ou descrição. Só os campos enviados mudam. Para tirar o prazo ou o responsável, envie null.",
  escrita: true,
  schema: z.object({
    id_tarefa: z.string(),
    titulo: z.string().min(1).max(300).optional(),
    descricao: z.string().nullable().optional(),
    status: z.string().optional(),
    prioridade: PRIORIDADE.optional(),
    responsavel: z.string().nullable().optional(),
    prazo: DATA.nullable().optional(),
  }),
  run: async (ctx, { id_tarefa, ...f }) => {
    const t = await tarefaComAcesso(ctx, id_tarefa);
    const mudancas: Record<string, unknown> = {};
    if (f.titulo !== undefined) mudancas.titulo = f.titulo;
    if (f.descricao !== undefined) mudancas.descricao = f.descricao;
    if (f.status !== undefined) mudancas.status = await resolverStatus(ctx, t.id_quadro, f.status);
    if (f.prioridade !== undefined) mudancas.prioridade = f.prioridade;
    if (f.responsavel !== undefined) mudancas.responsavel = f.responsavel?.toLowerCase() ?? null;
    if (f.prazo !== undefined) mudancas.prazo = f.prazo;
    if (!Object.keys(mudancas).length) falhar("Nenhum campo para alterar.");
    const { data, error } = await ctx.sb
      .from("gestao_tarefas")
      .update(mudancas)
      .eq("id_tarefa", id_tarefa)
      .select("id_tarefa, id_quadro, titulo, status, prioridade, responsavel, prazo")
      .single();
    if (error) falhar(error.message);
    return { atualizada: data };
  },
});

const comentarTarefa = definir({
  nome: "comentar_tarefa",
  titulo: "Comentar numa tarefa",
  descricao: "Adiciona um comentário numa tarefa da Gestão, assinado pela pessoa que está usando o assistente.",
  escrita: true,
  schema: z.object({ id_tarefa: z.string(), texto: z.string().min(1).max(5000) }),
  run: async (ctx, { id_tarefa, texto }) => {
    await tarefaComAcesso(ctx, id_tarefa);
    const { error } = await ctx.sb.from("gestao_comentarios").insert({
      id_comentario: gerarId("CMT"),
      id_tarefa,
      autor: ctx.email,
      texto,
    });
    if (error) falhar(error.message);
    return { ok: true };
  },
});

const atualizarObrigacao = definir({
  nome: "atualizar_obrigacao",
  titulo: "Atualizar obrigação",
  descricao:
    "Muda a situação de uma obrigação (por exemplo, marcar como ENTREGUE com a data de entrega), o responsável ou as observações. Use o id_obrigacao vindo de listar_obrigacoes.",
  escrita: true,
  schema: z.object({
    id_obrigacao: z.string(),
    status: z.enum(["PENDENTE", "EM_ANDAMENTO", "ENTREGUE", "ATRASADA", "DISPENSADA"]).optional(),
    data_entrega: DATA.optional().describe("Padrão: hoje, quando o status for ENTREGUE"),
    responsavel: z.string().optional(),
    observacoes: z.string().optional(),
  }),
  run: async (ctx, { id_obrigacao, ...f }) => {
    const mudancas: Record<string, unknown> = {};
    if (f.status) mudancas.status = f.status;
    if (f.status === "ENTREGUE") mudancas.data_entrega = f.data_entrega ?? hojeBrasilia();
    else if (f.data_entrega) mudancas.data_entrega = f.data_entrega;
    if (f.responsavel !== undefined) mudancas.responsavel = f.responsavel;
    if (f.observacoes !== undefined) mudancas.observacoes = f.observacoes;
    if (!Object.keys(mudancas).length) falhar("Nenhum campo para alterar.");
    const { data, error } = await ctx.sb
      .from("obrigacoes")
      .update(mudancas)
      .eq("id_obrigacao", id_obrigacao)
      .select("id_obrigacao, competencia, data_vencimento, data_entrega, status, responsavel")
      .maybeSingle();
    if (error) falhar(error.message);
    if (!data) falhar(`Obrigação ${id_obrigacao} não encontrada.`);
    return { atualizada: data };
  },
});

export const FERRAMENTAS: Ferramenta[] = [
  resumoEscritorio,
  listarClientes,
  detalharCliente,
  listarObrigacoes,
  listarFaturas,
  listarNfse,
  listarQuadros,
  listarTarefas,
  criarTarefa,
  atualizarTarefa,
  comentarTarefa,
  atualizarObrigacao,
] as unknown as Ferramenta[];

export async function executarFerramenta(f: Ferramenta, ctx: ContextoIA, input: unknown): Promise<string> {
  const parsed = f.schema.safeParse(input);
  if (!parsed.success) throw new Error(`Parâmetros inválidos: ${parsed.error.message}`);
  const resultado = await f.run(ctx, parsed.data);
  return JSON.stringify(resultado ?? null);
}
