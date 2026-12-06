// Atualizações do Conciliador 2.0 (dentro do Painel): o que mudou PARA QUEM USA (não o que foi programado).
// Regra: entra o que a pessoa perceberia sozinha. Ajuste interno, banco, refatoração = não entra.
// Ao publicar algo que a equipe vai notar no Conciliador 2.0, acrescente uma entrada no topo de CATALOGO, no mesmo commit.

export type TipoNovidade = "novidade" | "melhoria" | "correcao";

export const ROTULO_TIPO: Record<TipoNovidade, string> = {
  novidade: "Novidade",
  melhoria: "Melhoria",
  correcao: "Correção",
};

export const COR_TIPO: Record<TipoNovidade, string> = {
  novidade: "bg-blue-50 text-blue-700 ring-blue-600/20",
  melhoria: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  correcao: "bg-amber-50 text-amber-800 ring-amber-600/20",
};

export type Novidade = {
  /** Fixo para sempre: é por ele que se sabe quem já viu. Mudou o texto? mantenha o id. */
  id: string;
  /** AAAA-MM-DD: o dia em que foi publicado. */
  data: string;
  tipo: TipoNovidade;
  titulo: string;
  /** O que mudou para a pessoa. Em correção, diga o que ela via de errado antes. */
  texto: string;
  /** Onde ver: "Conciliação › Opções da linha". */
  onde?: string;
};

/** Do mais novo para o mais antigo. */
export const CATALOGO: Novidade[] = [
  {
    id: "2026-12-06-plano-regras-excel-copiar",
    data: "2026-12-06",
    tipo: "novidade",
    titulo: "Exportar o plano de contas e as regras para Excel",
    texto: "O administrador agora tem, no Plano de contas e em Regras, o botão \"Exportar Excel\". A planilha do plano pode " +
      "ser importada de volta em \"Atualizar pela planilha\"; a das regras traz a conta, a empresa e as condições de cada uma.",
    onde: "Plano de contas e Regras (só administrador)",
  },
  {
    id: "2026-12-06-omie-cash-pdf",
    data: "2026-12-06",
    tipo: "correcao",
    titulo: "Extrato do Omie.CASH em PDF",
    texto: "No PDF do Omie.CASH, a situação (\"Conciliado\") vem antes da data: o Conciliador punha todos os lançamentos no " +
      "dia do saldo anterior e lia o \"Total de saídas\" do resumo como um lançamento, e o saldo não fechava. Agora cada " +
      "lançamento sai com a data, o valor e o sinal certos, a agência/conta é preenchida e o saldo confere. Esse extrato " +
      "não traz o nome nem o CNPJ da empresa: preencha à mão.",
    onde: "Conciliação › abrir extrato em PDF",
  },
  {
    id: "2026-12-06-nubank-pdf",
    data: "2026-12-06",
    tipo: "correcao",
    titulo: "Extrato do Nubank em PDF",
    texto: "O Conciliador não reconhecia nenhum lançamento no PDF do Nubank e achava que o banco era o Itaú (por causa do " +
      "nome de outro banco no histórico). Agora lê cada lançamento com o sinal certo (entradas e saídas do dia), junta o " +
      "banco e a conta do favorecido no histórico, pega empresa, CNPJ, conta e período do cabeçalho, e o saldo confere.",
    onde: "Conciliação › abrir extrato em PDF",
  },
  {
    id: "2026-12-06-sicoob-pdf",
    data: "2026-12-06",
    tipo: "correcao",
    titulo: "Extrato do Sicoob em PDF lido certo",
    texto: "No PDF do Sicoob, o valor e o D/C vêm em linhas separadas: o Conciliador perdia o sinal dos débitos e lia o " +
      "\"saldo em RDC automático\" do resumo como saldo final. Agora cada lançamento sai com o valor e o sinal certos e o " +
      "saldo confere. O aviso de \"arquivo de outro mês\" também não confunde mais a data em que o arquivo foi baixado " +
      "(ex.: \"..._09-03-2026\") com o mês do extrato.",
    onde: "Conciliador 2.0 › Conciliação",
  },
  {
    id: "2026-12-06-arquivo-outro-mes",
    data: "2026-12-06",
    tipo: "melhoria",
    titulo: "Aviso de arquivo de outro mês",
    texto: "Quando o nome do arquivo diz um mês (ex.: \"Extrato 01-2026\") e os lançamentos dentro dele são de outro " +
      "(ex.: dezembro/2025), aparece um aviso em vermelho ao abrir. Assim não se importa no Alterdata um mês no lugar do outro.",
    onde: "Conciliador 2.0 › Conciliação",
  },
  {
    id: "2026-12-06-limpar-regras",
    data: "2026-12-06",
    tipo: "correcao",
    titulo: "\"Limpar ou excluir\" e as regras pedidas gravadas ao salvar",
    texto: "As regras marcadas em \"Criar regra\" agora também são gravadas ao Salvar a conciliação, ao Gerar o Alterdata e " +
      "antes de limpar ou excluir — antes podiam se perder. O botão Excluir virou \"Limpar ou excluir\": dá para só " +
      "limpar a tela, deixando a conciliação no Histórico. As opções marcadas nas linhas ficam salvas com a conciliação.",
    onde: "Conciliador 2.0 › Conciliação",
  },
  {
    id: "2026-12-06-abrir-extrato",
    data: "2026-12-06",
    tipo: "melhoria",
    titulo: "\"Abrir extrato\" é o botão principal da Conciliação",
    texto: "Com a tela vazia, aparece só o botão Abrir extrato. O botão Nova conciliação (que limpa a tela) aparece " +
      "depois que um extrato está aberto.",
    onde: "Conciliador 2.0 › Conciliação",
  },
  {
    id: "2026-12-06-atualizacoes",
    data: "2026-12-06",
    tipo: "novidade",
    titulo: "Atualizações do Conciliador 2.0",
    texto: "Sempre que o Conciliador 2.0 mudar, um aviso aparece ao entrar nele, uma vez só. A lista completa fica na aba " +
      "Atualizações.",
    onde: "Conciliador 2.0 › Atualizações",
  },
  {
    id: "2026-12-06-aplicar-iguais",
    data: "2026-12-06",
    tipo: "correcao",
    titulo: "\"Aplicar aos iguais\" e \"Criar regra\" agem na hora",
    texto: "Antes, marcar a opção depois de escolher a conta não fazia nada. Agora, ao marcar \"Aplicar aos iguais\", as outras linhas " +
      "com o mesmo histórico recebem a conta na hora; ao marcar \"Criar regra\", a regra é gravada na hora. Uma mensagem confirma.",
    onde: "Conciliador 2.0 › Conciliação › Opções da linha",
  },
  {
    id: "2026-12-06-conta-banco",
    data: "2026-12-06",
    tipo: "melhoria",
    titulo: "Conta contábil do banco mostra só contas de banco",
    texto: "Ao digitar a conta contábil do banco, a lista sugere só as contas do grupo de bancos do plano (ex.: BANCOS C/ MOVIMENTO), " +
      "e não o plano inteiro.",
    onde: "Conciliador 2.0 › Conciliação › Conta contábil do banco",
  },
  {
    id: "2026-12-06-valor-impostos",
    data: "2026-12-06",
    tipo: "correcao",
    titulo: "Valor da planilha de Impostos como número",
    texto: "A coluna Valor da planilha de Impostos vinha com formato de moeda e era preciso trocar a formatação no Excel. " +
      "Agora vem como número simples (ex.: 1856.47), pronto para o Alterdata.",
    onde: "Conciliador 2.0 › Impostos › Gerar planilha",
  },
  {
    id: "2026-12-06-saldo-ofx-salvar",
    data: "2026-12-06",
    tipo: "melhoria",
    titulo: "Aviso do saldo do OFX mais claro e Salvar sempre disponível",
    texto: "O aviso do saldo do OFX agora mostra o valor e a data, e some quando os saldos do período são preenchidos. " +
      "O botão Salvar conciliação fica sempre ativo (gerar o Alterdata já salva). O botão Gerar Excel foi retirado.",
    onde: "Conciliador 2.0 › Conciliação",
  },
  {
    id: "2026-12-05-conciliador-2",
    data: "2026-12-05",
    tipo: "novidade",
    titulo: "Conciliador 2.0 dentro do Painel",
    texto: "O Conciliador de Extratos passou a funcionar dentro do Painel, com o mesmo login: conciliação de extratos (OFX, PDF, " +
      "Excel, CSV), regras, histórico, empresas, plano de contas, leitura de documentos e Impostos → Alterdata. Os dados da " +
      "JSP foram trazidos do Conciliador Web.",
    onde: "Menu › Conciliador 2.0",
  },
];

/** Quantas aparecem no aviso de uma vez; o resto fica na página Atualizações. */
export const LIMITE_AVISO = 5;

export function naoVistas(vistos: string[] | null): Novidade[] {
  const ja = new Set(vistos ?? []);
  return CATALOGO.filter((n) => !ja.has(n.id));
}

export const dataBr = (d: string) => d.split("-").reverse().join("/");
