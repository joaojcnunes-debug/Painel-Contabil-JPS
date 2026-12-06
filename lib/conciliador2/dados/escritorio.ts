/* eslint-disable @typescript-eslint/no-unused-vars -- funções de mentira, só com a assinatura das originais */
// Conciliador 2.0: no Painel há um escritório só (JSP Contábil) e o login/usuários são os do Painel.
// Os recursos de "vários escritórios" do Conciliador (mover conciliação/arquivo, copiar regras para outro
// escritório) ficam desligados: a lista de outros escritórios é sempre vazia, então as telas não os mostram.
// As funções existem só para as telas copiadas compilarem; se forem chamadas, avisam.

const indisponivel = (): never => {
  throw new Error("No Painel há um escritório só: não há para onde mover ou copiar.");
};

/** Data AAAA-MM-DD → DD/MM/AAAA (sem fuso: é só a data) */
export const dataCurta = (d: string | null | undefined) => (d ? d.slice(0, 10).split("-").reverse().join("/") : "");
/** Texto do período ("sem prazo", "até 31/12/2026", "de 01/11/2026 a 31/12/2026") */
export function textoPeriodo(de: string | null | undefined, ate: string | null | undefined): string {
  if (!de && !ate) return "sem prazo";
  if (!de) return `até ${dataCurta(ate)}`;
  if (!ate) return `a partir de ${dataCurta(de)}`;
  return `de ${dataCurta(de)} a ${dataCurta(ate)}`;
}

export type ConferenciaMover = {
  destino: string;
  empresa: { nome: string; cnpj: string | null; existe_no_destino: boolean } | null;
  conta_bancaria: { rotulo: string; existe_no_destino: boolean } | null;
  arquivo_gerado: boolean;
  contas_faltando: string[];
  conciliacao_junto?: boolean;
};
export type SaiuDaOrigem = { empresa_saiu: string | null; conta_saiu: string | null } | null;
export type ResultadoCopiaRegras = {
  destino: string; novas: number; substituidas: number; iguais: number; diferentes: number;
  sem_empresa: string[]; contas_faltando: string[];
};

export async function conferirMover(_conciliacaoId: string, _destinoId: string): Promise<ConferenciaMover> { return indisponivel(); }
export async function moverConciliacao(_conciliacaoId: string, _destinoId: string): Promise<SaiuDaOrigem> { return indisponivel(); }
export async function conferirMoverArquivo(_importacaoId: string, _destinoId: string): Promise<ConferenciaMover> { return indisponivel(); }
export async function moverArquivo(_importacaoId: string, _destinoId: string): Promise<SaiuDaOrigem> { return indisponivel(); }
export async function copiarRegras(_ids: string[], _destinoId: string, _substituir: boolean, _gravar: boolean): Promise<ResultadoCopiaRegras> {
  return indisponivel();
}
export type ResultadoCopiaPlano = {
  destino: string; total: number; novas: number; iguais: number; diferentes: number; substituidas: number;
};
export async function copiarPlano(_destinoId: string, _substituir: boolean, _gravar: boolean): Promise<ResultadoCopiaPlano> {
  return indisponivel();
}
