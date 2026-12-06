"use client";

import { useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { mensagemErro } from "@/lib/errors";
import type { GestaoNivel } from "@/lib/gestao/niveis";

// v304: os níveis e as regras deles moram em lib/gestao/niveis.ts (reexportados aqui).
export type { GestaoNivel } from "@/lib/gestao/niveis";
export { nivelPodeVer, nivelPodeEditar, nivelPodeComentar, nivelVeTodas } from "@/lib/gestao/niveis";

export type GestaoPapel = "owner" | "admin" | "membro";
export type GestaoRecurso = "space" | "folder" | "list" | "task";
export type GestaoAcaoAcesso = "concedeu" | "revogou";

// As RPCs novas (gestao_*) ainda não estão nos tipos gerados do Supabase → cast tipado.
type GestaoRpc = {
  rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<{ data: T; error: { message: string } | null }>;
};

/** Meu papel na Gestão (owner/admin/membro) ou null se NÃO for membro (portão). */
export function useMeuPapelGestao() {
  return useQuery({
    queryKey: ["gestao-meu-papel"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc("gestao_meu_papel");
      if (error) throw error;
      return (data ?? null) as GestaoPapel | null;
    },
  });
}

/** Meu nível efetivo num recurso (view/comment/edit/full) ou null (negado). */
export function useMeuNivel(recursoTipo: GestaoRecurso, recursoId: string | null | undefined) {
  return useQuery({
    queryKey: ["gestao-meu-nivel", recursoTipo, recursoId],
    enabled: !!recursoId,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc("gestao_meu_nivel", { p_recurso_tipo: recursoTipo, p_recurso_id: recursoId });
      if (error) throw error;
      return (data ?? null) as GestaoNivel | null;
    },
  });
}

/** Meu nível em VÁRIOS quadros de uma vez (Map id_quadro → nível|null). Mesma queryKey do
 *  useMeuNivel("list", id) — compartilha o cache. Usado pela vista agregada (Meu Espaço), que
 *  mistura tarefas de quadros diferentes e precisa saber onde o usuário pode editar. */
export function useMeusNiveisQuadros(ids: string[], enabled = true) {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["gestao-meu-nivel", "list", id],
      enabled: enabled && !!id,
      staleTime: 60 * 1000,
      queryFn: async () => {
        const sb = createSupabaseBrowserClient();
        const { data, error } = await (sb as unknown as GestaoRpc).rpc("gestao_meu_nivel", { p_recurso_tipo: "list", p_recurso_id: id });
        if (error) throw error;
        return (data ?? null) as GestaoNivel | null;
      },
    })),
  });
  return useMemo(() => {
    const m = new Map<string, GestaoNivel | null>();
    results.forEach((r, i) => m.set(ids[i], r.data ?? null));
    return m;
  }, [results, ids]);
}

// ── Roster + concessão de acesso (base da Fase 4) ───────────────────────────
export interface GestaoMembro {
  id: string;
  usuario_email: string;
  papel: GestaoPapel;
  ativo: boolean;
  /** v294: unidades que o membro vê. null/vazio = todas. */
  unidades?: string[] | null;
  adicionado_por: string | null;
  created_at: string;
}

export function useGestaoMembros() {
  return useQuery({
    queryKey: ["gestao-membros"],
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_membros").select("*").order("papel").order("usuario_email");
      if (error) throw error;
      return (data ?? []) as unknown as GestaoMembro[];
    },
  });
}

/** Usuários internos (não-Cliente) para o seletor de adicionar membro. */
export function useUsuariosParaMembro() {
  return useQuery({
    queryKey: ["gestao-usuarios-membro"],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb
        .from("usuarios")
        .select("email, nome, perfil") // Painel: usuarios não tem cargo/função
        .neq("perfil", "Cliente")
        .order("nome", { ascending: true });
      if (error) throw error;
      // 0.3.353: cargo e função entram para sugerir o perfil de acesso (Etapa 3 de Membros e acessos).
      return (data ?? []) as unknown as { email: string; nome: string; perfil: string; cargo?: string | null; funcao?: string | null }[];
    },
  });
}

/** Gere o roster (adicionar/remover/mudar papel) — passa por gestao_definir_membro (log + motivo). */
export function useDefinirMembro() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { alvo: string; papel: GestaoPapel; ativo: boolean; motivo: string }) => {
      const sb = createSupabaseBrowserClient();
      const { error } = await (sb as unknown as GestaoRpc).rpc("gestao_definir_membro", {
        p_alvo: p.alvo, p_papel: p.papel, p_ativo: p.ativo, p_motivo: p.motivo,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gestao-membros"] });
      qc.invalidateQueries({ queryKey: ["gestao-meu-papel"] });
      toast.success("Roster atualizado");
    },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível atualizar o membro.")),
  });
}

/** Concede/revoga acesso a um recurso — passa por gestao_alterar_acesso (log + motivo). */
export function useAlterarAcesso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { alvo: string; acao: GestaoAcaoAcesso; recursoTipo: GestaoRecurso; recursoId: string; nivel: GestaoNivel; motivo: string }) => {
      const sb = createSupabaseBrowserClient();
      const { error } = await (sb as unknown as GestaoRpc).rpc("gestao_alterar_acesso", {
        p_alvo: p.alvo, p_acao: p.acao, p_recurso_tipo: p.recursoTipo, p_recurso_id: p.recursoId, p_nivel_novo: p.nivel, p_motivo: p.motivo,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gestao-meu-nivel"] });
      // O RPC (v118) espelha id_quadro/papel → atualiza o modal e o podeEditar do cliente.
      qc.invalidateQueries({ queryKey: ["gestao-acessos"] });
      qc.invalidateQueries({ queryKey: ["gestao-meus-acessos"] });
      toast.success("Acesso atualizado");
    },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível alterar o acesso.")),
  });
}

// ── Unidades e setores na tela de usuários (v294) ────────────────────────────────
export interface GestaoUnidade { id_unidade: string; nome: string; ordem: number }

/** As 6 unidades da Gestão (RLS: membro do módulo lê). */
export function useGestaoUnidades(enabled = true) {
  return useQuery({
    queryKey: ["gestao-unidades"],
    enabled,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_unidades" as never).select("id_unidade,nome,ordem").order("ordem");
      if (error) throw error;
      return (data ?? []) as unknown as GestaoUnidade[];
    },
  });
}

/** Quadros com unidade e dono (Meu Quadro), p/ montar as colunas. Gestor vê todos pela RLS. */
export function useQuadrosAcesso(enabled = true) {
  return useQuery({
    queryKey: ["gestao-quadros", "acesso"],
    enabled,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_quadros").select("id_quadro,nome,id_unidade,dono_email,id_espaco,id_pasta" as "*");
      if (error) throw error;
      return (data ?? []) as unknown as {
        id_quadro: string; nome: string; id_unidade: string | null; dono_email: string | null; id_espaco: string | null; id_pasta: string | null;
      }[];
    },
  });
}

/** Grava as unidades do membro (vazio = todas) — gestao_definir_unidades (gestor, com log). */
export function useDefinirUnidades() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { alvo: string; unidades: string[]; motivo: string }) => {
      const sb = createSupabaseBrowserClient();
      const { error } = await (sb as unknown as GestaoRpc).rpc("gestao_definir_unidades", {
        p_alvo: p.alvo, p_unidades: p.unidades, p_motivo: p.motivo,
      });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gestao-membros"] }),
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível gravar as unidades.")),
  });
}

// ── Equipes, Meu Quadro e Colaboradores (v235 / GESTAO-EQUIPES-01) ─────────────
export type PapelEquipe = "membro" | "supervisor";
export interface GestaoEquipe { id: string; nome: string; descricao: string | null; ativo: boolean; created_by: string | null; created_at: string;
  /** v385 (0.3.356): papel padrão de quem entra na equipe. */
  nivel_padrao?: GestaoNivel | null }
export interface GestaoEquipeMembro { id: string; id_equipe: string; usuario_email: string; papel: PapelEquipe; created_at: string;
  /** v366: o que este membro pode fazer nos acessos da equipe (antes de 11/11 o nível era do acesso da equipe). */
  nivel?: GestaoNivel | null }
export interface Colaborador { usuario_email: string; nome: string | null; id_quadro: string | null; equipes: string[]; papel_gestao: string | null }

/** Equipes (RLS: qualquer membro do módulo lê). */
export function useEquipes() {
  return useQuery({
    queryKey: ["gestao-equipes"],
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_equipes").select("*").order("nome");
      if (error) throw error;
      return (data ?? []) as unknown as GestaoEquipe[];
    },
  });
}

/** Membros de TODAS as equipes (filtra no cliente por id_equipe). */
export function useEquipeMembros() {
  return useQuery({
    queryKey: ["gestao-equipe-membros"],
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_equipe_membros").select("*").order("usuario_email");
      if (error) throw error;
      return (data ?? []) as unknown as GestaoEquipeMembro[];
    },
  });
}

function invalidarEquipes(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: ["gestao-equipes"] });
  qc.invalidateQueries({ queryKey: ["gestao-equipe-membros"] });
  qc.invalidateQueries({ queryKey: ["gestao-membros"] });
  qc.invalidateQueries({ queryKey: ["gestao-acessos"] });
  qc.invalidateQueries({ queryKey: ["gestao-meu-nivel"] });
  qc.invalidateQueries({ queryKey: ["gestao-meu-papel"] });
  qc.invalidateQueries({ queryKey: ["gestao-colaboradores"] });
  qc.invalidateQueries({ queryKey: ["gestao-quadros"] });
}

export function useSalvarEquipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id?: string | null; nome: string; descricao?: string | null; ativo?: boolean }) => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc<string>("gestao_equipe_salvar", {
        p_id: p.id ?? null, p_nome: p.nome, p_descricao: p.descricao ?? null, p_ativo: p.ativo ?? true,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => { invalidarEquipes(qc); toast.success("Equipe salva"); },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível salvar a equipe.")),
  });
}

export function useExcluirEquipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const sb = createSupabaseBrowserClient();
      const { error } = await (sb as unknown as GestaoRpc).rpc("gestao_equipe_excluir", { p_id: id });
      if (error) throw error;
    },
    onSuccess: () => { invalidarEquipes(qc); toast.success("Equipe excluída"); },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível excluir a equipe.")),
  });
}

/** Entrar/sair/mudar papel na equipe (gestor). Entrar já libera o módulo (roster). */
export function useDefinirMembroEquipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id_equipe: string; email: string; papel: PapelEquipe; ativo: boolean }) => {
      const sb = createSupabaseBrowserClient();
      const { error } = await (sb as unknown as GestaoRpc).rpc("gestao_equipe_definir_membro", {
        p_id_equipe: p.id_equipe, p_email: p.email, p_papel: p.papel, p_ativo: p.ativo,
      });
      if (error) throw error;
    },
    onSuccess: () => invalidarEquipes(qc),
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível alterar o membro da equipe.")),
  });
}

/** Grant de recurso para a equipe (nivel null = revoga). Exige motivo (≥5). */
export function useAlterarAcessoEquipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: { id_equipe: string; recursoTipo: GestaoRecurso; recursoId: string; nivel: GestaoNivel | null; motivo: string }) => {
      const sb = createSupabaseBrowserClient();
      const { error } = await (sb as unknown as GestaoRpc).rpc("gestao_equipe_alterar_acesso", {
        p_id_equipe: p.id_equipe, p_recurso_tipo: p.recursoTipo, p_recurso_id: p.recursoId, p_nivel: p.nivel, p_motivo: p.motivo,
      });
      if (error) throw error;
    },
    onSuccess: () => invalidarEquipes(qc),
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível alterar o acesso da equipe.")),
  });
}

/** Meu Quadro do usuário logado (criado sob demanda pelo servidor). */
export function useMeuQuadro(enabled = true) {
  return useQuery({
    queryKey: ["gestao-meu-quadro"],
    enabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc<string>("gestao_meu_quadro");
      if (error) throw error;
      return (data ?? null) as string | null;
    },
  });
}

/** Meu Quadro de OUTRO usuário (gestor/supervisor) — cria sob demanda; devolve o id do quadro. */
export function useAbrirQuadroPessoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (email: string) => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc<string>("gestao_quadro_pessoal_de", { p_email: email });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["gestao-quadros"] }); qc.invalidateQueries({ queryKey: ["gestao-colaboradores"] }); },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível abrir o quadro do colaborador.")),
  });
}

/** Colaboradores visíveis (gestor: todos; supervisor: os das equipes dele; demais: vazio). */
export function useColaboradores(enabled = true) {
  return useQuery({
    queryKey: ["gestao-colaboradores"],
    enabled,
    staleTime: 60 * 1000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc<Colaborador[]>("gestao_colaboradores_visiveis");
      if (error) throw error;
      return (data ?? []) as Colaborador[];
    },
  });
}

// ── Membros e acessos: espaço/pasta, acesso efetivo e histórico (v305) ─────────

/** TODOS os grants (espaço, pasta, lista e tarefa; pessoas e equipes). Só gestor abre o modal. */
export function useTodosAcessosGestao(enabled = true) {
  return useQuery({
    queryKey: ["gestao-acessos", "todos-recursos"],
    enabled,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_acessos").select("*").order("recurso_tipo").order("recurso_id");
      if (error) throw error;
      return (data ?? []) as unknown as import("@/lib/hooks/useGestao").GestaoAcesso[];
    },
  });
}

export interface AcessoEfetivo {
  email: string;
  nome: string | null;
  id_quadro: string;
  quadro: string;
  nivel: GestaoNivel;
  origens: import("@/lib/gestao/acessos").OrigemAcesso[];
  unidades: string[] | null;
}

/** Nível que cada pessoa TEM em cada lista e de onde vem (gestao_acessos_efetivos, só gestor). */
export function useAcessosEfetivos(p: { email?: string | null; idQuadro?: string | null }, enabled = true) {
  return useQuery({
    queryKey: ["gestao-acessos", "efetivos", p.email ?? null, p.idQuadro ?? null],
    enabled: enabled && !!(p.email || p.idQuadro),
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc<AcessoEfetivo[]>("gestao_acessos_efetivos", {
        p_email: p.email ?? null, p_id_quadro: p.idQuadro ?? null,
      });
      if (error) throw error;
      return data ?? [];
    },
  });
}

export interface LogAcesso {
  id: string;
  ator_email: string | null;
  alvo_email: string | null;
  acao: string;
  recurso_tipo: string | null;
  recurso_id: string | null;
  nivel_anterior: GestaoNivel | null;
  nivel_novo: GestaoNivel | null;
  motivo: string | null;
  created_at: string;
}

/** Histórico das alterações de acesso (gestao_acesso_log; RLS: só gestor). As mais recentes primeiro. */
export function useLogAcessos(limite = 300, enabled = true) {
  return useQuery({
    queryKey: ["gestao-acessos", "log", limite],
    enabled,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb
        .from("gestao_acesso_log" as never)
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limite);
      if (error) throw error;
      return (data ?? []) as unknown as LogAcesso[];
    },
  });
}

// ── Etapa 3 de Membros e acessos (0.3.353, banco v382): perfis de acesso e tarefas de quem sai ─────────────────

/** Perfis de acesso (RLS: só gestor). */
export function usePerfisAcesso(enabled = true) {
  return useQuery({
    queryKey: ["gestao-acessos", "perfis"],
    enabled,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_perfis_acesso" as never).select("*").order("nome");
      if (error) throw error;
      const { normalizarPerfil } = await import("@/lib/gestao/perfis");
      return ((data ?? []) as Record<string, unknown>[]).map(normalizarPerfil);
    },
  });
}

export function useSalvarPerfil() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (p: import("@/lib/gestao/perfis").PerfilAcesso | Omit<import("@/lib/gestao/perfis").PerfilAcesso, "id">) => {
      const sb = createSupabaseBrowserClient();
      const linha = {
        nome: p.nome.trim(),
        descricao: p.descricao?.trim() || null,
        equipes: p.equipes,
        unidades: p.unidades,
        cargos: p.cargos.map((c) => c.trim()).filter(Boolean),
        atualizado_em: new Date().toISOString(),
      };
      if ("id" in p && p.id) {
        const { error } = await sb.from("gestao_perfis_acesso" as never).update(linha as never).eq("id", p.id);
        if (error) throw error;
        return p.id;
      }
      const { data, error } = await sb.from("gestao_perfis_acesso" as never).insert(linha as never).select("id").single();
      if (error) throw error;
      return (data as { id: string }).id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gestao-acessos", "perfis"] }),
    onError: (e: unknown) => toast.error(/duplicate|unique/i.test(String((e as { message?: string })?.message)) ? "Já existe um perfil com esse nome." : mensagemErro(e, "Não foi possível salvar o perfil.")),
  });
}

export function useExcluirPerfil() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const sb = createSupabaseBrowserClient();
      const { error } = await sb.from("gestao_perfis_acesso" as never).delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gestao-acessos", "perfis"] }),
    onError: (e: unknown) => toast.error(mensagemErro(e, "Não foi possível excluir o perfil.")),
  });
}

/** Tarefas ABERTAS (status que não é do tipo concluído) em que a pessoa é responsável ou seguidora. */
export function useTarefasAbertasDe(email: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["gestao-acessos", "tarefas-abertas", email?.toLowerCase() ?? null],
    enabled: enabled && !!email,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb
        .from("gestao_tarefa_vinculados")
        .select("tipo, gestao_tarefas!inner(id_quadro, status)")
        .eq("usuario_email", email!.toLowerCase());
      if (error) throw error;
      const linhas = (data ?? []) as unknown as { tipo: string; gestao_tarefas: { id_quadro: string; status: string } }[];
      const quadros = [...new Set(linhas.map((l) => l.gestao_tarefas.id_quadro))];
      const concluido = new Set<string>();
      if (quadros.length) {
        const { data: st, error: e2 } = await sb.from("gestao_status").select("id_quadro, slug, tipo").in("id_quadro", quadros);
        if (e2) throw e2;
        for (const s of (st ?? []) as { id_quadro: string; slug: string; tipo: string | null }[]) if (s.tipo === "concluido") concluido.add(`${s.id_quadro}|${s.slug}`);
      }
      const abertas = linhas.filter((l) => !concluido.has(`${l.gestao_tarefas.id_quadro}|${l.gestao_tarefas.status}`));
      return { responsavel: abertas.filter((l) => l.tipo === "responsavel").length, seguidor: abertas.filter((l) => l.tipo === "seguidor").length };
    },
  });
}

// ── Etapa 4b de Membros e acessos (0.3.355, banco v384): pedir acesso a uma lista ───────────────────────────────

type RpcPedidos = { rpc: <T = unknown>(fn: string, a?: Record<string, unknown>) => Promise<{ data: T | null; error: { message: string } | null }> };

export interface ListaSemAcesso { id_quadro: string; nome: string; caminho: string; pedido_pendente: boolean }
export interface PedidoAcesso {
  id: string;
  solicitante: string;
  id_quadro: string;
  mensagem: string | null;
  status: "pendente" | "aprovado" | "recusado";
  criado_em: string;
  decidido_por: string | null;
  decidido_em: string | null;
  resposta: string | null;
  id_equipe: string | null;
}

/** Nome e caminho das listas que eu não vejo (gestor: vazio, ele vê tudo). */
export function useListasSemAcesso(enabled = true) {
  return useQuery({
    queryKey: ["gestao-pedidos", "listas-sem-acesso"],
    enabled,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient() as unknown as RpcPedidos;
      const { data, error } = await sb.rpc<ListaSemAcesso[]>("gestao_listas_sem_acesso");
      if (error) throw error;
      return data ?? [];
    },
  });
}

/** Pedidos de acesso: os meus (membro) ou todos (gestor), os mais novos primeiro. */
export function usePedidosAcesso(enabled = true) {
  return useQuery({
    queryKey: ["gestao-pedidos", "lista"],
    enabled,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.from("gestao_pedidos_acesso" as never).select("*").order("criado_em", { ascending: false }).limit(200);
      if (error) throw error;
      return (data ?? []) as unknown as PedidoAcesso[];
    },
  });
}

export function usePedirAcesso() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { idQuadro: string; mensagem: string }) => {
      const sb = createSupabaseBrowserClient() as unknown as RpcPedidos;
      const { error } = await sb.rpc("gestao_pedir_acesso", { p_id_quadro: a.idQuadro, p_mensagem: a.mensagem || null });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gestao-pedidos"] });
      toast.success("Pedido enviado: os gestores da Gestão foram avisados");
    },
    onError: (e: unknown) => toast.error(mensagemErro(e, "Não foi possível enviar o pedido.")),
  });
}

export function useDecidirPedido() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { id: string; aprovar: boolean; idEquipe?: string | null; nivel?: GestaoNivel | null; resposta?: string }) => {
      const sb = createSupabaseBrowserClient() as unknown as RpcPedidos;
      const { error } = await sb.rpc("gestao_decidir_pedido", {
        p_id: a.id, p_aprovar: a.aprovar, p_id_equipe: a.idEquipe ?? null, p_nivel: a.nivel ?? "edit_all", p_resposta: a.resposta || null,
      });
      if (error) throw error;
      return a.aprovar;
    },
    onSuccess: (aprovou) => {
      for (const k of ["gestao-pedidos", "gestao-acessos", "gestao-equipe-membros", "gestao-equipes", "gestao-membros", "gestao-equipe-da-lista"]) qc.invalidateQueries({ queryKey: [k] });
      toast.success(aprovou ? "Pedido aprovado: a pessoa foi avisada" : "Pedido recusado: a pessoa foi avisada");
    },
    onError: (e: unknown) => toast.error(mensagemErro(e, "Não foi possível decidir o pedido.")),
  });
}

/** v385 (0.3.356): papel padrão da equipe; com `aplicar`, quem estava no padrão antigo passa para o novo. */
export function useDefinirPadraoEquipe() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: { idEquipe: string; nivel: GestaoNivel; aplicar: boolean; motivo?: string }) => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await (sb as unknown as GestaoRpc).rpc<number>("gestao_equipe_definir_padrao", {
        p_id_equipe: a.idEquipe, p_nivel: a.nivel, p_aplicar: a.aplicar, p_motivo: a.motivo ?? null,
      });
      if (error) throw error;
      return data ?? 0;
    },
    onSuccess: () => {
      invalidarEquipes(qc);
      for (const k of ["gestao-acessos", "gestao-equipe-membros", "gestao-meu-nivel"]) qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => toast.error(mensagemErro(e, "Não foi possível mudar o papel padrão.")),
  });
}
