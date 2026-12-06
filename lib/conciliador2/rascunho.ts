// Conciliação aberta guardada na memória da aba do navegador ao ir para outra página do site (Início, Regras,
// Plano de contas…): ao voltar para Conciliação ela reaparece como estava, salva ou não. Recarregar a página,
// trocar de escritório ou sair apaga (o navegador avisa antes se houver alterações não salvas).
import type { JaImportado } from "./dados";
import type { Extrato } from "./modelos";

export type OpcoesLinha = { iguais: boolean; lembrar: boolean; soEmpresa: boolean };

export type Rascunho = {
  arquivo: string; ext: Extrato; empresa: { id: string | null; codigo: string; nome: string; cnpj: string };
  contaBancaria: { id: string | null; chave: string; rotulo: string }; contaBanco: string;
  periodo: { ini: string; fim: string; so: boolean }; ja: Map<string, JaImportado>; incluirJa: boolean;
  opcoes: Map<string, OpcoesLinha>; conciliacaoId: string | null; importacaoId: string | null; salvoEm: string;
  salvo: boolean; msg: { ok: boolean; texto: string } | null; avisos: string[];
};

/** A conciliação aberta (ou null). Só a página de Conciliação grava; o Início só lê. */
export const memoria: { rascunho: Rascunho | null } = { rascunho: null };
