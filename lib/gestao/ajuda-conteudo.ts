// Ajuda da Gestão (0.3.357; pedido do usuário em 03/12/2026: "criar a página Ajuda com toda a explicação de como funciona
// a Gestão"). Escrita a partir do comportamento real do código (levantamento de app/(hub)/gestao, components/gestao,
// lib/gestao) e das dicas oficiais (lib/dicas/gestao.ts). Membros e acessos fica em ajuda-acessos.ts.
// REGRA (decisão do usuário, 03/12/2026): TODA mudança na Gestão (comportamento, botão, nome de tela, permissão) atualiza
// esta Ajuda no mesmo commit — e, no Painel, no mesmo MD. Sem isso, quem usa fica perdido.

import { AJUDA_ACESSOS, PERGUNTAS_ACESSOS } from "./ajuda-acessos";
import type { TopicoAjuda } from "./ajuda-busca";

export { filtrarAjuda, type BlocoAjuda, type TopicoAjuda } from "./ajuda-busca";

const COMECO = "Começando";
const TAREFAS = "Tarefas";
const VER = "Modos de ver";
const DIA = "O seu dia";
const CONFIG = "Configurar a lista";
const MAIS = "Mais ferramentas";

const BASE: TopicoAjuda[] = [
  // ── Começando ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "estrutura",
    grupo: COMECO,
    titulo: "Espaço, pasta, lista e tarefa",
    resumo: "Como o trabalho se organiza.",
    blocos: [
      { tipo: "p", texto: "A Gestão é um quadro de tarefas. Tudo fica em quatro níveis: **Espaço › Pasta › Lista › Tarefa**. A pasta é opcional, e cada tarefa pode ter **subtarefas**." },
      { tipo: "lista", itens: [
        "**Espaço:** o grupo maior (ex.: Fiscal, Departamento Pessoal).",
        "**Pasta:** junta listas parecidas dentro de um espaço.",
        "**Lista** (ou quadro): onde ficam as tarefas, em colunas de status.",
        "**Tarefa:** o cartão de trabalho, com responsável, prazo, comentários e anexos.",
      ] },
      { tipo: "p", texto: "Na barra lateral, em **Espaços**, clique no **⋯** ao lado de um espaço, pasta ou lista: Nova lista, Nova pasta, Compartilhar, Renomear e Excluir. **+ Lista** fica dentro do espaço e **+ Novo espaço** no fim do menu." },
      { tipo: "lista", itens: [
        "**Excluir lista:** vai para a **Lixeira** com as tarefas, status, campos, etiquetas, automações e formulários. Só o gestor da lista exclui; para os outros aparece o motivo.",
        "**Excluir espaço:** as listas dele vão juntas para a Lixeira, de uma vez (a confirmação mostra quais). Se você não for gestor de alguma delas, nada é excluído e o aviso diz por quê.",
        "**Excluir pasta:** as listas da pasta continuam no espaço, fora da pasta. Nenhuma lista é excluída.",
      ] },
      { tipo: "dica", texto: "Só os **gestores da Gestão** criam, renomeiam e excluem espaços, pastas e listas." },
      { tipo: "p", texto: "**Pesquisar listas…** procura no nome da lista, da pasta e do espaço, sem acento. Esc limpa." },
    ],
  },
  {
    id: "meu-espaco",
    grupo: COMECO,
    titulo: "Meu Espaço e Meu Quadro",
    resumo: "A primeira tela: o seu trabalho, de todas as listas.",
    blocos: [
      { tipo: "p", texto: "A Gestão sempre abre no **Meu Espaço**. Em cima fica o **Meu Quadro**, uma lista só sua; embaixo, **Tarefas em que estou vinculado** (onde você é responsável ou seguidor, em todas as listas)." },
      { tipo: "lista", itens: [
        "**Meu Quadro:** use **Nova tarefa** para anotações e tarefas pessoais (você já entra como responsável) e **Abrir completo** para ver em Lista, Calendário ou Timeline. Arrastar o cartão muda o status.",
        "**Tarefas em que estou vinculado:** três modos — **Por urgência** (uma fila por prioridade; arrastar muda a prioridade), **Por quadro** e **Agenda**. **Mostrar concluídas** traz as já feitas.",
      ] },
      { tipo: "dica", texto: "O **supervisor** de uma equipe vê o Meu Quadro das pessoas dela pelo menu **Colaboradores**." },
    ],
  },
  // ── Tarefas ────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "tarefa-criar",
    grupo: TAREFAS,
    titulo: "Criar e salvar uma tarefa",
    blocos: [
      { tipo: "lista", itens: [
        "**Nova tarefa** na barra da lista, o **+** no topo de cada coluna, ou **+ Adicionar tarefa** no pé da coluna (digite o título e aperte Enter). A tecla **N** também cria.",
        "**Criar outra** deixa a janela aberta para a próxima (responsável, datas e etiquetas continuam).",
        "**Usar modelo…** preenche com um modelo pronto, sem apagar o que você já escreveu.",
      ] },
      { tipo: "p", texto: "**Salvar** (ou Ctrl+Enter) grava e não fecha a janela; feche pelo X ou Esc. Trocar o **Status** já grava e move o cartão." },
      { tipo: "p", texto: "No topo da janela ficam o número da tarefa, **Copiar link**, quem criou (ou o formulário de origem) e o botão do **cronômetro**." },
    ],
  },
  {
    id: "tarefa-campos",
    grupo: TAREFAS,
    titulo: "Os campos da tarefa",
    resumo: "Coluna da direita da janela. Campo vazio aparece como \"Adicionar\".",
    blocos: [
      { tipo: "tabela", cabecalho: ["Campo", "Para que serve"], linhas: [
        ["Status", "A coluna em que a tarefa está. Ao mudar, todos na tarefa são avisados; status concluído tira a tarefa do calendário assinado (.ics). Mostra o que a coluna exige para entrar (checklist, anexo)."],
        ["Responsável(eis)", "Quem faz; pode ser mais de um. Cada um recebe aviso e e-mail. Só aparecem pessoas da equipe da lista."],
        ["Seguidores", "Quem acompanha sem executar: recebe avisos de status e comentários, mas não o aviso de prazo."],
        ["Prioridade", "Baixa, Média, Alta ou Urgente. Muda a cor da borda do cartão; Alta e Urgente ganham bandeira."],
        ["Início e Término", "Término é o prazo: sem ele a tarefa não entra na Agenda nem no calendário assinado (.ics); no dia, os responsáveis recebem o aviso \"Vence hoje\". A hora é opcional."],
        ["Recorrência", "Repete a tarefa: uma cópia nova nasce a cada período, contado a partir do término (às 7h). Subtarefas não vão junto. Para parar, escolha \"Não repete\" na tarefa mais recente."],
        ["Cliente", "Liga a tarefa a um cliente do escritório (busca por nome, CNPJ/CPF ou cidade). O ícone ao lado abre a ficha do cliente."],
        ["Etiquetas, Pontos, Campos personalizados", "Marcações livres da lista."],
        ["Tempo gasto e Estimativa", "Horas trabalhadas × estimadas, com barra. Clique em Tempo gasto para lançar horas à mão."],
        ["Atendimento", "Só aparece se a lista conta o Prazo de atendimento."],
      ] },
    ],
  },
  {
    id: "tarefa-abas",
    grupo: TAREFAS,
    titulo: "Descrição, subtarefas, checklist e comentários",
    resumo: "As abas da janela da tarefa.",
    blocos: [
      { tipo: "lista", itens: [
        "**Descrição:** texto com imagens (Ctrl+V ou Inserir imagem). **Redigir com IA** acrescenta texto ao que já existe.",
        "**Subtarefas:** divida o trabalho, com alocados, etapa, status, horas e datas próprias. **+ Subtarefa** abre a janela completa (com a tarefa já salva); **IA** sugere subtarefas; duplo clique abre a subtarefa. Entrega vencida fica em vermelho.",
        "**Checklist:** itens de marcar. Colar uma lista cria um item por linha; **Sugerir com IA** propõe itens.",
        "**Comentários:** Enter envia, Shift+Enter desce a linha. **@** marca pessoas da lista e do cartão. **Atribuir** transforma o comentário em pendência da pessoa até ser resolvido. **Resumir com IA** aparece com 3 ou mais comentários.",
        "**Anexos:** até 25 MB por arquivo.",
        "**Histórico:** tudo o que mudou na tarefa, com quem fez.",
        "**Dependências:** \"Depende de\" e \"Bloqueia\". Não dá para concluir uma tarefa enquanto a que ela depende não estiver concluída.",
      ] },
      { tipo: "dica", texto: "Quem é **Comentarista** comenta sem poder editar a tarefa. Quem não edita a lista só consegue se colocar ou se tirar como alocado numa subtarefa." },
    ],
  },
  {
    id: "tarefa-tempo-aprovacao",
    grupo: TAREFAS,
    titulo: "Tempo, aprovação e excluir",
    blocos: [
      { tipo: "lista", itens: [
        "**Tempo:** **Iniciar/Parar** no topo da janela conta o tempo; em **Tempo gasto** dá para lançar horas à mão e ver os apontamentos.",
        "**Aprovação:** é pedida por automação. Aparece na tarefa e na Caixa de entrada com **Aprovar**, **Recusar** e motivo opcional. Decide quem foi indicado como aprovador ou quem edita a lista. O cartão mostra \"Aguardando aprovação\".",
        "**Excluir:** o botão no rodapé manda a tarefa para a **Lixeira**, com comentários, checklist, anexos e subtarefas. O botão ⚡ ao lado roda as automações manuais.",
      ] },
    ],
  },
  // ── Modos de ver ───────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "ver-quadro",
    grupo: VER,
    titulo: "Quadro, Lista, Calendário, Timeline e Painel",
    resumo: "Os botões abaixo do nome da lista. A escolha fica salva para você, em cada lista.",
    blocos: [
      { tipo: "tabela", cabecalho: ["Modo", "O que mostra"], linhas: [
        ["Quadro", "Colunas de cartões. **Agrupar** por status, responsável, prioridade ou etiqueta; arrastar o cartão muda o que está agrupado (por etiqueta não arrasta). Arrastar o título da coluna muda a ordem para todos (só o Gestor da lista)."],
        ["Lista", "Tabela com edição direto na linha, com os mesmos agrupamentos."],
        ["Calendário", "Mês, Semana, Dia e Agenda. Arrastar muda o dia ou a hora; clicar num dia vazio cria a tarefa com a data. Dá para ver o calendário de uma pessoa ou equipe (só os cartões desta lista)."],
        ["Timeline", "Barras do início ao término, com as dependências."],
        ["Painel", "Indicadores (total, concluídas, atrasadas, pontos, tempo) e gráficos por status, prioridade e responsável."],
      ] },
      { tipo: "p", texto: "No menu **…** de cada coluna: **Habilitar notificações** (avisa quando uma tarefa entra nela) e **Ordenar por** (preferência só sua)." },
    ],
  },
  {
    id: "ver-filtros",
    grupo: VER,
    titulo: "Buscar, filtrar e atalhos",
    blocos: [
      { tipo: "lista", itens: [
        "**Buscar tarefa…** tolera acento e erro de digitação e procura no título, descrição, responsável, etiquetas e campos.",
        "**Filtros:** tarefas e/ou subtarefas, pessoa (responsável, seguidor, criada por, sem responsável), equipe, situação, prazo, prioridade, status e etiquetas. **Filtros salvos** guarda a combinação para você.",
        "**Minhas:** o que você criou, em que é responsável ou alocado e que segue.",
        "**Selecionar** (no Quadro, para quem edita): marque vários cartões e mova, troque responsável ou prioridade, acrescente etiqueta, rode ⚡ ou exclua de uma vez.",
      ] },
      { tipo: "tabela", cabecalho: ["Atalho", "O que faz"], linhas: [
        ["N", "Nova tarefa"], ["/", "Vai para a busca"], ["? ", "Mostra os atalhos"],
        ["Espaço (mouse sobre o cartão)", "Entra ou sai como responsável"], ["D", "Muda o prazo"], ["L", "Marca etiquetas"], ["Enter", "Abre o cartão"],
      ] },
    ],
  },
  // ── O seu dia ──────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "agenda",
    grupo: DIA,
    titulo: "Agenda e calendário no celular",
    blocos: [
      { tipo: "p", texto: "**Agenda** (barra lateral): tarefas e subtarefas com data, em todas as listas que você vê. Escolha uma pessoa, várias ou uma equipe na lateral. Subtarefas aparecem com ↳. Para mudar a data, abra a tarefa." },
      { tipo: "p", texto: "**No celular ou no Outlook:** o gestor da lista abre **Configurar › Assinar calendário** e copia o link .ics. No Google Agenda: Outras agendas › **De URL**; no Outlook: Adicionar calendário › **Da Internet**. Entram as tarefas da lista com prazo e ainda não concluídas; o app de calendário atualiza sozinho de tempos em tempos (pode levar algumas horas)." },
      { tipo: "dica", texto: "Quem tem o link vê as tarefas da lista. Se ele vazar, o gestor clica em **Regenerar** e o link antigo para de funcionar." },
    ],
  },
  {
    id: "avisos",
    grupo: DIA,
    titulo: "Avisos e Caixa de entrada",
    blocos: [
      { tipo: "p", texto: "Os avisos ficam no **sino**, no canto de cima: a bolinha vermelha conta os não lidos e o clique abre a Caixa de entrada (Notificações)." },
      { tipo: "lista", itens: [
        "Seções: **Aprovações pendentes**, **Comentários para você resolver**, **Não lidas**, **Precisam de atenção** (prazo em até 7 dias) e **Lidas**.",
        "**Marcar todas como lidas** e **Limpar notificações**.",
        "Clique no **seu nome**, ao lado do sino: **No sistema** e **Por e-mail** ligam ou desligam os avisos. Com as duas desligadas, você não recebe aviso nenhum.",
        "**Por e-mail:** cada aviso chega também no seu e-mail em até uns 2 minutos, com o botão **Abrir no painel**, que abre a tarefa direto.",
        "**Prazo de atendimento:** quando a 1ª resposta ou a resolução de uma tarefa está para vencer, o responsável é avisado (o sistema confere a cada 5 minutos).",
      ] },
      { tipo: "dica", texto: "Você recebe aviso de atribuição, mudança de status, comentário, menção, prazo do dia, aprovação e pedido de acesso (se for gestor). Quem fez a ação não é avisado." },
    ],
  },
  // ── Configurar a lista ─────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "config-status",
    grupo: CONFIG,
    titulo: "Status e regras das colunas",
    resumo: "Configurar ▾ › **Status** (Gestor da lista).",
    blocos: [
      { tipo: "lista", itens: [
        "Cada status tem cor, nome e tipo: **Não iniciado** (onde nascem as tarefas novas), **Ativo** ou **Concluído** (risca a tarefa e ignora atraso).",
        "**Exigir checklist todo marcado** ou **exigir anexo** para entrar na coluna. O perfil Admin pode forçar a mudança, nas listas que acessa (fica no histórico).",
        "**Limite (WIP)**, inclusive por pessoa: é um aviso, não trava.",
        "Só dá para excluir um status sem tarefas nele.",
      ] },
    ],
  },
  {
    id: "config-campos",
    grupo: CONFIG,
    titulo: "Campos personalizados e etiquetas",
    blocos: [
      { tipo: "p", texto: "Configurar ▾ › **Campos personalizados** (Gestor da lista): Texto, Número, Data, Seleção única, Seleção múltipla, Checkbox, Moeda e URL." },
      { tipo: "p", texto: "Configurar ▾ › **Etiquetas** (quem edita): catálogo com cor. Excluir tira do catálogo; as tarefas mantêm o nome, sem cor." },
    ],
  },
  {
    id: "config-formularios",
    grupo: CONFIG,
    titulo: "Formulários de entrada",
    blocos: [
      { tipo: "p", texto: "Configurar ▾ › **Formulários**: um link público para receber pedidos. **Cada envio vira uma tarefa nesta lista, sem login.**" },
      { tipo: "passos", itens: [
        "**Novo formulário** e monte as perguntas (cada uma pode cair num campo da tarefa).",
        "**Link** copia o endereço para mandar a quem vai pedir.",
        "Use **Ativar/Desativar** para abrir ou fechar o formulário.",
      ] },
      { tipo: "dica", texto: "Quem envia logado aparece em \"Criada por\"; sem login, aparece o nome do formulário. Respostas fora das opções do campo vão para a descrição." },
    ],
  },
  {
    id: "config-automacoes",
    grupo: CONFIG,
    titulo: "Automações",
    resumo: "Configurar ▾ › **Automações** (Gestor da lista). Regras do tipo \"quando… se… então…\".",
    blocos: [
      { tipo: "lista", itens: [
        "**1. Quando:** algo na tarefa, nas pessoas, nas datas, nas subtarefas, no tempo (tarefa parada, agenda) ou o botão ⚡ manual.",
        "**2. Se:** condições opcionais (ex.: prioridade, etiqueta).",
        "**3. Então:** mover status, concluir, definir responsável (inclusive por rodízio ou menor carga), pedir aprovação, notificar, mandar e-mail, comentar, criar ou mover tarefa em outra lista, criar subtarefas de um modelo, e outras.",
      ] },
      { tipo: "p", texto: "**Usar uma receita pronta** começa por um modelo. A regra só pode ser ligada com todas as ações completas; a cópia de uma regra nasce desligada. As da tarefa rodam na hora; as de prazo, às 7h; agenda e prazo de atendimento, a cada 10 minutos." },
      { tipo: "dica", texto: "A página **Automações** (barra lateral) mostra as regras das listas que você acessa; aparece para a T.I. e o perfil Admin." },
    ],
  },
  {
    id: "config-modelos",
    grupo: CONFIG,
    titulo: "Modelos de tarefa",
    blocos: [
      { tipo: "p", texto: "Configurar ▾ › **Modelos de tarefa** (Gestor da lista): guardam descrição, checklist, subtarefas, prioridade, etiquetas e prazo em dias. Use em **Usar modelo…** na tarefa ou em automações." },
      { tipo: "dica", texto: "Se trocar o código do modelo depois, as automações que usam o código antigo param." },
    ],
  },
  {
    id: "config-prazo",
    grupo: CONFIG,
    titulo: "Prazo de atendimento",
    resumo: "Botão **Prazo** na barra da lista (gestores).",
    blocos: [
      { tipo: "p", texto: "Liga a contagem de prazo de **1ª resposta** e de **resolução**, por prioridade, em horário de expediente. 1ª resposta = primeiro comentário ou mudança de coluna feita por outra pessoa; resolução = entrar numa coluna Concluído." },
      { tipo: "dica", texto: "Os responsáveis são avisados aos 75% do prazo e quando estoura. Vale para tarefas criadas depois de ligar." },
    ],
  },
  {
    id: "config-calendario-tempo",
    grupo: CONFIG,
    titulo: "Assinar calendário e relatório de tempo",
    blocos: [
      { tipo: "p", texto: "**Assinar calendário** (Gestor da lista): gera um link .ics com as tarefas de prazo, para assinar no Google Agenda (De URL) ou no Outlook. **Regenerar** invalida o link antigo." },
      { tipo: "p", texto: "**Relatório de tempo:** o total da lista e o tempo de cada pessoa." },
    ],
  },
  // ── Mais ferramentas ───────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "colaboradores",
    grupo: MAIS,
    titulo: "Colaboradores",
    blocos: [
      { tipo: "p", texto: "Acompanhe o Meu Quadro de cada pessoa. O supervisor vê as equipes que supervisiona; o dono da Gestão vê todos. Quem não é supervisor nem dono não vê este item." },
    ],
  },
  {
    id: "lixeira",
    grupo: MAIS,
    titulo: "Lixeira",
    resumo: "Barra lateral › **Configuração**.",
    blocos: [
      { tipo: "p", texto: "**Lixeira:** cartões e listas excluídos ficam **180 dias**. Cada pessoa vê o que excluiu; os gestores veem tudo. **Restaurar** devolve como estava. Se a lista ou a tarefa-mãe não existir mais, restaure ela antes. Lista de um espaço que foi excluído volta no espaço **Restaurados**; de lá, mova para onde quiser." },
    ],
  },
];

export const AJUDA_GESTAO: TopicoAjuda[] = [...BASE, ...AJUDA_ACESSOS];

export const PERGUNTAS_GESTAO: TopicoAjuda[] = [
  { id: "faq-salvar", grupo: "Perguntas", titulo: "Mudei a tarefa e não salvou. O que aconteceu?", blocos: [
    { tipo: "p", texto: "Clique em **Salvar** (ou Ctrl+Enter) antes de fechar. Só o **Status** grava sozinho." },
  ] },
  { id: "faq-agenda", grupo: "Perguntas", titulo: "A tarefa não aparece no calendário do celular.", blocos: [
    { tipo: "p", texto: "Precisa ter **Término** (prazo) e não estar concluída. O Google e o Outlook só buscam o calendário assinado de tempos em tempos: a mudança pode levar algumas horas para aparecer." },
  ] },
  { id: "faq-concluir", grupo: "Perguntas", titulo: "Não consigo mover a tarefa para uma coluna.", blocos: [
    { tipo: "p", texto: "A coluna pode exigir **checklist todo marcado** ou **um anexo**, ou a tarefa depende de outra que ainda não foi concluída. A janela mostra o que falta." },
  ] },
  { id: "faq-recorrencia", grupo: "Perguntas", titulo: "Como paro uma tarefa que se repete?", blocos: [
    { tipo: "p", texto: "Abra a **cópia mais recente** e escolha \"Não repete\" em Recorrência." },
  ] },
  { id: "faq-avisos", grupo: "Perguntas", titulo: "Não recebo avisos.", blocos: [
    { tipo: "p", texto: "No menu da sua foto, confira as chaves **No sistema** e **Por e-mail**. Você também não é avisado do que você mesmo fez." },
  ] },
  { id: "faq-excluida", grupo: "Perguntas", titulo: "Excluí uma tarefa sem querer.", blocos: [
    { tipo: "p", texto: "Ela está na **Lixeira** (Configuração › Lixeira) por 180 dias. Clique em **Restaurar**." },
  ] },
  ...PERGUNTAS_ACESSOS,
];
