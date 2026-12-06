// Interface única de dados do site. Duas implementações: "local" (no navegador, para testar sem banco)
// e "supabase" (projeto próprio do Conciliador, cada escritório só com os próprios dados).
import type { Extrato } from "../modelos";
import type { Conta } from "../plano";
import type { Regra } from "../regras";

/** A tela de conciliação inteira, como estava ao salvar (para reabrir pelo Histórico). */
export type TelaConciliacao = {
  versao: 1;
  arquivo: string;
  extrato: Extrato; // o arquivo inteiro, com contas e descrições já classificadas
  empresa: { id: string | null; codigo: string; nome: string; cnpj: string };
  contaBancaria: { id: string | null; chave: string; rotulo: string };
  contaBanco: string;
  periodo: { ini: string; fim: string; so: boolean };
  incluirJa: boolean;
  /** opções marcadas em cada linha (aplicar aos iguais, criar regra…), por id do lançamento; conciliações antigas não têm */
  opcoes?: [string, { iguais: boolean; lembrar: boolean; soEmpresa: boolean }][];
};

export type ConciliacaoResumo = {
  id: string; empresaId: string | null; contaBancariaId: string | null; importacaoId: string | null;
  empresaNome: string; contaRotulo: string; arquivoOrigem: string; periodoInicio: string | null;
  periodoFim: string | null; quantidade: number; pendentes: number; salvoPor: string; salvoEm: string;
};

export type ConciliacaoParaSalvar = Omit<ConciliacaoResumo, "id" | "salvoPor" | "salvoEm"> & {
  id?: string; tela: TelaConciliacao;
};

export type Empresa = { id: string; cnpj: string; nome: string; codigoAlterdata: string };
export type ContaBancaria = { id: string; chave: string; rotulo: string; empresaId: string | null; contaContabil: string };
export type Importacao = {
  id: string; empresaId: string | null; contaBancariaId: string | null; arquivoOrigem: string;
  periodoInicio: string | null; periodoFim: string | null; quantidade: number; totalCreditos: number;
  totalDebitos: number; geradoPor: string; criadoEm: string;
};
export type Movimento = { impressao: string; data: string; valor: number; historico: string; contrapartida: string };
export type MovimentoImportado = Omit<Movimento, "impressao"> & { contaBancariaId: string | null };
export type JaImportado ={ impressao: string; importacaoId: string; criadoEm: string; arquivoOrigem: string };

export interface Dados {
  modo: "local" | "supabase";
  // plano de contas único
  plano(): Promise<Conta[]>;
  /** Inclui ou atualiza contas pelo código (nunca apaga) */
  salvarContas(contas: Conta[]): Promise<void>;
  excluirContas(codigos: string[]): Promise<void>;
  // regras (todas as empresas)
  regras(): Promise<Regra[]>;
  salvarRegras(regras: Regra[]): Promise<void>; // insere ou atualiza (empresa + padrão + tipo + sentido)
  mudarRegra(id: string, campos: Partial<Omit<Regra, "id" | "usos">>): Promise<void>;
  excluirRegra(id: string): Promise<void>;
  // empresas e contas bancárias
  empresas(): Promise<Empresa[]>;
  salvarEmpresa(e: Omit<Empresa, "id"> & { id?: string }): Promise<Empresa>;
  contasBancarias(): Promise<ContaBancaria[]>;
  salvarContaBancaria(c: Omit<ContaBancaria, "id"> & { id?: string }): Promise<ContaBancaria>;
  // histórico e controle de duplicidade
  importacoes(): Promise<Importacao[]>;
  registrarImportacao(i: Omit<Importacao, "id" | "criadoEm">, movimentos: Movimento[]): Promise<Importacao>;
  excluirImportacao(id: string): Promise<void>;
  jaImportados(contaBancariaId: string, impressoes: string[]): Promise<JaImportado[]>;
  movimentosDaImportacao(importacaoId: string): Promise<Movimento[]>;
  /** Os lançamentos já gerados para o Alterdata (os mais recentes, até `limite`): base para testar as regras. */
  movimentosRecentes(limite: number): Promise<MovimentoImportado[]>;
  // conciliações salvas (Histórico)
  conciliacoes(): Promise<ConciliacaoResumo[]>;
  conciliacao(id: string): Promise<(ConciliacaoResumo & { tela: TelaConciliacao }) | null>;
  salvarConciliacao(c: ConciliacaoParaSalvar): Promise<ConciliacaoResumo>; // com id: atualiza a mesma
  excluirConciliacao(id: string): Promise<void>;
}
