// Conciliador 2.0: dados nas tabelas conc_* do banco do Painel Contábil (supabase/migrations/38_conciliador_2.sql).
// escritorio_id é preenchido pelo banco (escritório JSP Contábil, o único); o RLS deixa toda a equipe do Painel
// (fn_is_equipe: Admin/Contador/Assistente) ver e mudar.
import type { createBrowserClient } from "@supabase/ssr";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import type { Conta } from "../plano";
import type { Regra } from "../regras";
import type {
  ConciliacaoResumo, ContaBancaria, Dados, Empresa, Importacao, JaImportado, MovimentoImportado, TelaConciliacao,
} from "./tipos";

// O cliente do Painel (mesma sessão de login) é tipado só com as tabelas dele; aqui as conc_* vão sem tipos gerados.
export function clienteSupabase() {
  return createSupabaseBrowserClient() as unknown as ReturnType<typeof createBrowserClient>;
}

type Resposta = { data: unknown; error: { message: string; code?: string } | null };

/** Consulta com retorno: devolve as linhas no formato informado (o cliente não tem os tipos gerados). */
/** Mensagem do banco em português quando é uma recusa de acesso. */
function erro(e: { message: string; code?: string }): Error {
  if (e.code === "42501" || e.message.includes("row-level security")) {
    return new Error("Sem permissão para isso (empresa fora da sua carteira ou só o administrador pode fazer).");
  }
  return new Error(e.message);
}

function ok<T>(r: Resposta): T {
  if (r.error) throw erro(r.error);
  if (r.data === null || r.data === undefined) throw new Error("O banco não devolveu dados.");
  return r.data as T;
}

/** Gravação/exclusão sem retorno: só confere o erro. */
function semErro(r: Resposta): void {
  if (r.error) throw erro(r.error);
}

type LinhaConta = { codigo: string; classificacao: string | null; nome: string; analitica: boolean };
type LinhaEmpresa = { id: string; cnpj: string | null; nome: string; codigo_alterdata: string | null };
type LinhaContaBancaria = { id: string; chave: string; rotulo: string; empresa_id: string | null; conta_contabil: string | null };
type LinhaImportacao = {
  id: string; empresa_id: string | null; conta_bancaria_id: string | null; arquivo_origem: string | null;
  periodo_inicio: string | null; periodo_fim: string | null; quantidade: number; total_creditos: number | string;
  total_debitos: number | string; gerado_por: string | null; criado_em: string;
};
type LinhaMovimento = {
  impressao: string; importacao_id: string;
  conc_importacoes: { criado_em: string; arquivo_origem: string | null } | null;
};

type LinhaConciliacao = {
  id: string; empresa_id: string | null; conta_bancaria_id: string | null; importacao_id: string | null;
  empresa_nome: string | null; conta_rotulo: string | null; arquivo_origem: string | null; periodo_inicio: string | null;
  periodo_fim: string | null; quantidade: number; pendentes: number; salvo_por: string | null; salvo_em: string;
  dados?: TelaConciliacao;
};
const COLUNAS_RESUMO = "id, empresa_id, conta_bancaria_id, importacao_id, empresa_nome, conta_rotulo, arquivo_origem, " +
  "periodo_inicio, periodo_fim, quantidade, pendentes, salvo_por, salvo_em";
const resumo = (c: LinhaConciliacao): ConciliacaoResumo => ({
  id: c.id, empresaId: c.empresa_id, contaBancariaId: c.conta_bancaria_id, importacaoId: c.importacao_id,
  empresaNome: c.empresa_nome ?? "", contaRotulo: c.conta_rotulo ?? "", arquivoOrigem: c.arquivo_origem ?? "",
  periodoInicio: c.periodo_inicio, periodoFim: c.periodo_fim, quantidade: c.quantidade, pendentes: c.pendentes,
  salvoPor: c.salvo_por ?? "", salvoEm: c.salvo_em,
});

const centavos = (v: number | string) => Math.round(Number(v) * 100);
const reais = (c: number) => c / 100;
const empresa = (e: LinhaEmpresa): Empresa =>
  ({ id: e.id, cnpj: e.cnpj ?? "", nome: e.nome, codigoAlterdata: e.codigo_alterdata ?? "" });
const contaBancaria = (c: LinhaContaBancaria): ContaBancaria =>
  ({ id: c.id, chave: c.chave, rotulo: c.rotulo, empresaId: c.empresa_id, contaContabil: c.conta_contabil ?? "" });

// Regras: as colunas novas (014) podem não existir num banco antigo; quem lê usa o padrão "sem condição".
type LinhaRegra = {
  id: string; padrao: string; tipo: Regra["tipo"]; sentido: Regra["sentido"]; conta: string; descricao: string; usos: number;
  empresa_id: string | null; excecao?: string; valor_min?: number | string | null; valor_max?: number | string | null;
  conta_bancaria?: string; prioridade?: number; ativa?: boolean; observacao?: string;
};
const numOuNulo = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));
const deLinhaRegra = (l: LinhaRegra): Regra => ({
  id: l.id, padrao: l.padrao, tipo: l.tipo, sentido: l.sentido, conta: l.conta, descricao: l.descricao, usos: l.usos,
  empresaId: l.empresa_id, excecao: l.excecao ?? "", valorMin: numOuNulo(l.valor_min), valorMax: numOuNulo(l.valor_max),
  contaBancaria: l.conta_bancaria ?? "", prioridade: l.prioridade ?? 0, ativa: l.ativa ?? true, observacao: l.observacao ?? "",
});
/** campo da Regra -> coluna da tabela (para gravar só o que mudou) */
const COLUNA_REGRA: Record<string, string> = {
  padrao: "padrao", tipo: "tipo", sentido: "sentido", conta: "conta", descricao: "descricao", empresaId: "empresa_id",
  excecao: "excecao", valorMin: "valor_min", valorMax: "valor_max", contaBancaria: "conta_bancaria",
  prioridade: "prioridade", ativa: "ativa", observacao: "observacao",
};
const paraLinhaRegra = (r: Regra) => ({
  padrao: r.padrao, tipo: r.tipo, sentido: r.sentido, conta: r.conta, descricao: r.descricao,
  empresa_id: r.empresaId ?? null, excecao: r.excecao ?? "", valor_min: r.valorMin ?? null, valor_max: r.valorMax ?? null,
  conta_bancaria: r.contaBancaria ?? "", prioridade: r.prioridade ?? 0, ativa: r.ativa ?? true, observacao: r.observacao ?? "",
});

export function dadosSupabase(): Dados {
  const sb = clienteSupabase();
  const email = async () => (await sb.auth.getUser()).data.user?.email ?? "";

  return {
    modo: "supabase",

    async plano() {
      const contas: Conta[] = [];
      for (let de = 0; ; de += 1000) { // o Supabase devolve no máximo 1000 linhas por consulta
        const linhas = ok<LinhaConta[]>(await sb.from("conc_plano_contas")
          .select("codigo, classificacao, nome, analitica").order("codigo").range(de, de + 999));
        contas.push(...linhas.map((l) => ({ ...l, classificacao: l.classificacao ?? "" })));
        if (linhas.length < 1000) return contas;
      }
    },
    async salvarContas(contas) {
      const agora = new Date().toISOString();
      for (let i = 0; i < contas.length; i += 500) {
        semErro(await sb.from("conc_plano_contas").upsert(
          contas.slice(i, i + 500).map((c) => ({ codigo: c.codigo, classificacao: c.classificacao, nome: c.nome,
            analitica: c.analitica, atualizado_em: agora })),
          { onConflict: "escritorio_id,codigo" }));
      }
    },
    async excluirContas(codigos) {
      for (let i = 0; i < codigos.length; i += 200) {
        semErro(await sb.from("conc_plano_contas").delete().in("codigo", codigos.slice(i, i + 200)));
      }
    },

    async regras() {
      const regras: Regra[] = [];
      for (let de = 0; ; de += 1000) { // no máximo 1000 linhas por consulta
        const linhas = ok<LinhaRegra[]>(await sb.from("conc_regras").select("*").order("id").range(de, de + 999));
        regras.push(...linhas.map(deLinhaRegra));
        if (linhas.length < 1000) return regras;
      }
    },
    async salvarRegras(regras) {
      if (!regras.length) return;
      const quem = await email();
      semErro(await sb.from("conc_regras").upsert(
        regras.map((r) => ({ ...paraLinhaRegra(r), usos: r.usos, atualizado_por: quem, atualizado_em: new Date().toISOString() })),
        { onConflict: "escritorio_id,empresa_id,padrao,tipo,sentido,conta_bancaria,valor_min,valor_max" }));
    },
    async mudarRegra(id, campos) {
      const linha: Record<string, unknown> = { atualizado_por: await email(), atualizado_em: new Date().toISOString() };
      const todos = paraLinhaRegra(campos as Regra);
      for (const [campo, coluna] of Object.entries(COLUNA_REGRA)) {
        if (campos[campo as keyof typeof campos] !== undefined) linha[coluna] = todos[coluna as keyof typeof todos];
      }
      const r = await sb.from("conc_regras").update(linha).eq("id", id);
      if (r.error?.code === "23505") throw new Error("Já existe esta mesma regra para essa empresa (ou para todas).");
      semErro(r);
    },
    async excluirRegra(id) { semErro(await sb.from("conc_regras").delete().eq("id", id)); },

    async empresas() {
      return ok<LinhaEmpresa[]>(await sb.from("conc_empresas").select("id, cnpj, nome, codigo_alterdata").order("nome"))
        .map(empresa);
    },
    async salvarEmpresa(e) {
      const linha = { cnpj: e.cnpj || null, nome: e.nome, codigo_alterdata: e.codigoAlterdata || null };
      const r = e.id
        ? await sb.from("conc_empresas").update(linha).eq("id", e.id).select().single()
        : await sb.from("conc_empresas").upsert(linha, { onConflict: "escritorio_id,cnpj" }).select().single();
      return empresa(ok<LinhaEmpresa>(r));
    },
    async contasBancarias() {
      return ok<LinhaContaBancaria[]>(await sb.from("conc_contas_bancarias")
        .select("id, chave, rotulo, empresa_id, conta_contabil")).map(contaBancaria);
    },
    async salvarContaBancaria(c) {
      return contaBancaria(ok<LinhaContaBancaria>(await sb.from("conc_contas_bancarias").upsert(
        { chave: c.chave, rotulo: c.rotulo, empresa_id: c.empresaId, conta_contabil: c.contaContabil || null },
        { onConflict: "escritorio_id,chave" }).select().single()));
    },

    async importacoes() {
      const l = ok<LinhaImportacao[]>(await sb.from("conc_importacoes").select("*")
        .order("criado_em", { ascending: false }).limit(500));
      return l.map((i): Importacao => ({
        id: i.id, empresaId: i.empresa_id, contaBancariaId: i.conta_bancaria_id, arquivoOrigem: i.arquivo_origem ?? "",
        periodoInicio: i.periodo_inicio, periodoFim: i.periodo_fim, quantidade: i.quantidade,
        totalCreditos: centavos(i.total_creditos), totalDebitos: centavos(i.total_debitos),
        geradoPor: i.gerado_por ?? "", criadoEm: i.criado_em,
      }));
    },
    async registrarImportacao(i, movimentos) {
      const s = ok<LinhaImportacao>(await sb.from("conc_importacoes").insert({
        empresa_id: i.empresaId, conta_bancaria_id: i.contaBancariaId, arquivo_origem: i.arquivoOrigem,
        periodo_inicio: i.periodoInicio, periodo_fim: i.periodoFim, quantidade: i.quantidade,
        total_creditos: reais(i.totalCreditos), total_debitos: reais(i.totalDebitos), gerado_por: await email(),
      }).select().single());
      const r = await sb.from("conc_movimentos").insert(movimentos.map((m) => ({
        importacao_id: s.id, conta_bancaria_id: i.contaBancariaId, impressao: m.impressao, data: m.data,
        valor: reais(m.valor), historico: m.historico, contrapartida: m.contrapartida || null })));
      if (r.error) { // não deixa importação sem os lançamentos (ex.: duplicidade descoberta agora)
        await sb.from("conc_importacoes").delete().eq("id", s.id);
        throw new Error(r.error.code === "23505" ? "Algum lançamento já tinha sido importado nesta conta." : r.error.message);
      }
      return { ...i, id: s.id, criadoEm: s.criado_em, geradoPor: s.gerado_por ?? "" };
    },
    async excluirImportacao(id) { semErro(await sb.from("conc_importacoes").delete().eq("id", id)); },

    async movimentosDaImportacao(importacaoId) {
      const l = ok<{ impressao: string; data: string; valor: number | string; historico: string; contrapartida: string | null }[]>(
        await sb.from("conc_movimentos").select("impressao, data, valor, historico, contrapartida")
          .eq("importacao_id", importacaoId).order("id"));
      return l.map((m) => ({ impressao: m.impressao, data: m.data, valor: centavos(m.valor), historico: m.historico,
        contrapartida: m.contrapartida ?? "" }));
    },

    async movimentosRecentes(limite) {
      const todos: MovimentoImportado[] = [];
      for (let de = 0; de < limite; de += 1000) { // no máximo 1000 linhas por consulta
        const l = ok<{ data: string; valor: number | string; historico: string; contrapartida: string | null; conta_bancaria_id: string | null }[]>(
          await sb.from("conc_movimentos").select("data, valor, historico, contrapartida, conta_bancaria_id")
            .order("data", { ascending: false }).order("id").range(de, Math.min(de + 999, limite - 1)));
        todos.push(...l.map((m) => ({ data: m.data, valor: centavos(m.valor), historico: m.historico,
          contrapartida: m.contrapartida ?? "", contaBancariaId: m.conta_bancaria_id })));
        if (l.length < 1000) break;
      }
      return todos;
    },

    async conciliacoes() {
      return ok<LinhaConciliacao[]>(await sb.from("conc_conciliacoes").select(COLUNAS_RESUMO)
        .order("salvo_em", { ascending: false }).limit(500)).map(resumo);
    },
    async conciliacao(id) {
      const r = await sb.from("conc_conciliacoes").select(`${COLUNAS_RESUMO}, dados`).eq("id", id).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      const c = r.data as LinhaConciliacao | null;
      return c ? { ...resumo(c), tela: c.dados! } : null;
    },
    async salvarConciliacao(c) {
      const linha = {
        empresa_id: c.empresaId, conta_bancaria_id: c.contaBancariaId, importacao_id: c.importacaoId,
        empresa_nome: c.empresaNome, conta_rotulo: c.contaRotulo, arquivo_origem: c.arquivoOrigem,
        periodo_inicio: c.periodoInicio, periodo_fim: c.periodoFim, quantidade: c.quantidade, pendentes: c.pendentes,
        dados: c.tela, salvo_por: await email(), salvo_em: new Date().toISOString(),
      };
      const r = c.id
        ? await sb.from("conc_conciliacoes").update(linha).eq("id", c.id).select(COLUNAS_RESUMO).single()
        : await sb.from("conc_conciliacoes").insert(linha).select(COLUNAS_RESUMO).single();
      return resumo(ok<LinhaConciliacao>(r));
    },
    async excluirConciliacao(id) { semErro(await sb.from("conc_conciliacoes").delete().eq("id", id)); },
    async jaImportados(contaBancariaId, impressoes) {
      const achados: JaImportado[] = [];
      for (let i = 0; i < impressoes.length; i += 200) {
        const l = ok<LinhaMovimento[]>(await sb.from("conc_movimentos")
          .select("impressao, importacao_id, conc_importacoes(criado_em, arquivo_origem)")
          .eq("conta_bancaria_id", contaBancariaId).in("impressao", impressoes.slice(i, i + 200)));
        for (const m of l) {
          achados.push({ impressao: m.impressao, importacaoId: m.importacao_id,
            criadoEm: m.conc_importacoes?.criado_em ?? "", arquivoOrigem: m.conc_importacoes?.arquivo_origem ?? "" });
        }
      }
      return achados;
    },
  };
}
