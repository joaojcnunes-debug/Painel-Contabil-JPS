// Ajuda da Gestão — a parte de Membros e acessos (0.3.357). Escrita a partir do que a tela e o banco fazem desde as
// Etapas 1–4 de Membros e acessos (0.3.351–0.3.355), da reorganização da aba Equipes (0.3.356), da aba Por espaço e lista
// (0.3.358) e do acesso direto à pessoa (0.3.359).

import type { TopicoAjuda } from "./ajuda-busca";

const G = "Membros e acessos";

export const AJUDA_ACESSOS: TopicoAjuda[] = [
  {
    id: "acessos-visao",
    grupo: G,
    titulo: "Quem vê o quê",
    resumo: "O acesso é dado a uma **equipe** ou **direto à pessoa**, sempre com um papel.",
    blocos: [
      { tipo: "p", texto: "Toda lista é **privada** por padrão: só entra quem recebeu acesso (por uma equipe ou direto) e os gestores da Gestão. Quem não tem acesso nem vê a lista na barra lateral." },
      { tipo: "lista", itens: [
        "**Equipe** = um grupo de pessoas que trabalham nos mesmos lugares. Ela diz **onde** entram (espaços, pastas, listas) e **quem** entra.",
        "**Papel** = o que cada pessoa pode fazer nesses lugares: Leitor, Comentarista, Editor ou Gestor da lista.",
        "**Acesso direto** = uma pessoa recebe um lugar sozinha, sem entrar em equipe (no Compartilhar, em **Adicionar pessoa › Só nesta lista**). Bom para um caso pontual; para um grupo que trabalha junto, a equipe é mais fácil de manter.",
        "**Herança:** acesso dado num espaço vale para todas as pastas e listas dele; o dado numa pasta vale para as listas dela.",
        "**Gestores da Gestão** (o dono e os administradores dela) veem e fazem tudo, sem precisar de equipe. O **perfil Admin do painel** não: na Gestão ele vê só o que as equipes e os acessos diretos derem, como qualquer pessoa.",
      ] },
      { tipo: "dica", texto: "Só os **gestores da Gestão** (dono e administradores) dão e tiram acesso. Quem não é gestor pode **pedir acesso** (veja abaixo)." },
    ],
  },
  {
    id: "acessos-papeis",
    grupo: G,
    titulo: "Os 4 papéis",
    resumo: "Leitor, Comentarista, Editor e Gestor da lista — e a chave \"só as próprias\".",
    blocos: [
      { tipo: "tabela", cabecalho: ["O que pode fazer", "Leitor", "Comentarista", "Editor", "Gestor da lista"], linhas: [
        ["Ver as tarefas", "✓", "✓", "✓", "✓"],
        ["Comentar", "—", "✓", "✓", "✓"],
        ["Criar, editar, mover e excluir tarefas", "—", "—", "✓", "✓"],
        ["Pôr outras pessoas como responsável ou seguidor", "—", "—", "✓", "✓"],
        ["Configurar a lista (status, campos personalizados, automações, modelos, ordem das colunas)", "—", "—", "—", "✓"],
      ] },
      { tipo: "p", texto: "Ao lado do papel fica a chave **só as próprias**: marcada, a pessoa vê só as tarefas em que está (responsável, seguidora ou que criou). O Gestor da lista sempre vê todas." },
      { tipo: "p", texto: "Em Membros e acessos, o link **O que cada papel pode fazer** abre esta mesma tabela." },
    ],
  },
  {
    id: "acessos-equipes",
    grupo: G,
    titulo: "Equipes",
    resumo: "Membros e acessos › **Equipes**: criar a equipe, dizer onde ela entra e quem está nela.",
    blocos: [
      { tipo: "p", texto: "**Achar uma equipe:** use **Buscar equipe ou pessoa…**, embaixo de Nova equipe. Busca pelo nome da equipe ou pelo nome de quem está nela, sem acento — buscar uma pessoa mostra as equipes dela. Esc limpa." },
      { tipo: "p", texto: "**Criar uma equipe:** clique em **Nova equipe** e siga os 4 passos — nome, onde entra, quem entra e papel padrão. Só o nome é obrigatório: em Onde entra e Quem entra, sem nada marcado, o botão vira **Pular**, e os lugares e as pessoas podem ser dados depois." },
      { tipo: "p", texto: "Ao abrir uma equipe, o cartão do topo mostra quantas pessoas ela tem, onde entra e o **papel padrão**. Abaixo, duas abas:" },
      { tipo: "lista", itens: [
        "**Pessoas:** **+ Pessoas** põe gente na equipe (já no papel padrão). Quem segue o padrão aparece como \"padrão da equipe\"; quem tem papel próprio fica destacado em amarelo, com o botão para voltar ao padrão.",
        "**Onde entra:** **+ Onde entra** marca espaços, pastas ou listas. Acesso num espaço ou pasta mostra para quais listas ele vale.",
      ] },
      { tipo: "p", texto: "**Papel padrão:** ao trocar, a Gestão pergunta se quem estava no padrão antigo passa para o novo. As exceções ficam como estão." },
      { tipo: "p", texto: "**Supervisor** (o selo com o olho): vê e edita o **Meu Quadro** das pessoas daquela equipe. Não muda o papel nas listas." },
      { tipo: "dica", texto: "Equipe **inativa** não dá acesso a ninguém. Tirar alguém de uma equipe tira só o acesso que vinha dela: a pessoa **continua** responsável, seguidora ou alocada nas tarefas. Mas, sem acesso à lista, ela deixa de vê-las — por isso, se houver tarefa aberta dela numa lista que vai perder, a Gestão avisa e oferece **Manter só as próprias** (acesso direto como Editor · só as próprias nessas listas)." },
      { tipo: "p", texto: "**Voltando por outra equipe:** os vínculos da pessoa nas tarefas continuam lá e voltam a valer. Mas o acesso direto dado na lista vale mais do que o da equipe que entra pela pasta ou pelo espaço — a pessoa ficaria presa nele. Por isso, ao pôr alguém numa equipe, se ele tiver um acesso direto assim, a Gestão pergunta se **tira o acesso direto** para valer o papel da equipe." },
    ],
  },
  {
    id: "acessos-por-lugar",
    grupo: G,
    titulo: "Por espaço e lista",
    resumo: "Membros e acessos › **Por espaço e lista**: quem entra em cada lugar, olhando a partir do lugar.",
    blocos: [
      { tipo: "p", texto: "À esquerda fica a árvore **Espaço › Pasta › Lista**, com busca. Cada lugar mostra quantas equipes entram nele (dadas ali ou herdadas de cima) e quantas pessoas há nelas. O globo verde quer dizer que o lugar está **aberto para toda a Gestão**, e **sem acesso** quer dizer que só os gestores da Gestão veem." },
      { tipo: "p", texto: "Clique num lugar: à direita aparece o mesmo painel do **Compartilhar**, com Quem pode ver, as equipes com acesso e de onde vem cada uma, **Dar acesso a uma equipe**, **Adicionar pessoa** e, na lista, quem acessa pessoa por pessoa." },
      { tipo: "dica", texto: "Use esta aba para conferir uma lista ou um espaço inteiro, e a aba **Equipes** para montar uma equipe. Aqui também dá para dar acesso direto a uma pessoa, sem equipe." },
    ],
  },
  {
    id: "acessos-compartilhar",
    grupo: G,
    titulo: "Compartilhar uma lista ou um espaço",
    resumo: "O botão **Compartilhar** da lista (e o ícone de compartilhar no espaço e na pasta, na barra lateral).",
    blocos: [
      { tipo: "lista", itens: [
        "Mostra as **equipes com acesso** e de onde vem cada uma: \"dada nesta lista\" ou \"herdado do espaço\".",
        "**Dar acesso a uma equipe** ali mesmo.",
        "**Pessoas com acesso direto:** quem recebeu o lugar sem equipe, com o papel (dá para mudar), de onde vem (\"dado nesta lista\" ou \"herdado do espaço\") e o botão de tirar.",
        "**Adicionar pessoa:** **Só nesta lista** (ou pasta, ou espaço) dá acesso direto, sem equipe, e já vem marcado; **Numa equipe** põe a pessoa numa equipe que já tem acesso (e ela ganha todos os acessos da equipe). Quem ainda não é da Gestão entra nela.",
        "Na lista, **quem acessa pessoa por pessoa**, com o papel e a regra que manda.",
        "**Quem pode ver:** deixa a lista ou o espaço **privado** ou **aberto para toda a Gestão** como Leitor, Comentarista ou Editor.",
      ] },
      { tipo: "p", texto: "No topo de cada lista aparecem os **avatares dos membros**; para o gestor, clicar neles abre o Compartilhar." },
      { tipo: "dica", texto: "**Aberto** é um piso: todo membro da Gestão vê a lista naquele papel, e quem tem papel maior (por equipe ou direto) continua com o maior. O espaço aberto vale para todas as listas dele." },
    ],
  },
  {
    id: "acessos-pessoa",
    grupo: G,
    titulo: "Por pessoa: entrada e saída",
    resumo: "Membros e acessos › **Por pessoa**: o que cada pessoa acessa de fato, e entrada e saída de funcionários.",
    blocos: [
      { tipo: "p", texto: "Busque a pessoa: aparecem todas as listas que ela acessa, o papel e de onde vem (equipe, espaço, aberto, gestor da Gestão)." },
      { tipo: "lista", itens: [
        "**Aplicar perfil:** dá à pessoa um perfil de acesso pronto (veja Perfis). A Gestão sugere o perfil pelo cargo ou função dela.",
        "**Copiar acesso de…:** dá as mesmas equipes, papéis e unidades de outra pessoa.",
        "**Tirar da Gestão:** mostra as equipes, os acessos e as **tarefas abertas** dela; você escolhe para quem passar as tarefas em que ela é responsável (ou deixa sem responsável). As concluídas ficam no nome dela. A conta do painel continua.",
      ] },
      { tipo: "dica", texto: "Aplicar perfil e copiar acesso mostram uma **prévia** (entra / muda / já está assim) e só acrescentam: a pessoa não sai de nenhuma equipe." },
    ],
  },
  {
    id: "acessos-perfis",
    grupo: G,
    titulo: "Perfis de acesso",
    resumo: "Membros e acessos › **Perfis**: modelos prontos para cada função.",
    blocos: [
      { tipo: "passos", itens: [
        "Clique em **Novo perfil** e dê um nome (ex.: \"Técnico Teresópolis\").",
        "Acrescente as **equipes**, com o papel em cada uma.",
        "Escolha as **unidades** (ou \"não mexer\").",
        "Em **Sugerir para quem tem o cargo ou a função**, escreva os cargos que devem receber este perfil.",
        "Salve. Na aba Por pessoa, **Aplicar perfil** usa este modelo.",
      ] },
      { tipo: "p", texto: "Mudar o perfil depois não muda quem já recebeu." },
    ],
  },
  {
    id: "acessos-pedidos",
    grupo: G,
    titulo: "Pedir acesso e aprovar pedidos",
    resumo: "Quem não vê uma lista pede; o gestor aprova em **Pedidos**.",
    blocos: [
      { tipo: "p", texto: "**Para pedir:** clique em **Pedir acesso** na barra lateral, escolha a lista (aparecem só o nome e o caminho das listas que você não vê) e, se quiser, escreva o motivo. Quem abre o link de uma lista sem acesso também vê o botão." },
      { tipo: "p", texto: "**Para aprovar (gestores):** o aviso chega na Caixa de entrada e o contador aparece em Membros e acessos. Na aba **Pedidos**, escolha a equipe em que a pessoa entra e o papel, e clique em **Aprovar** (ou **Recusar**, com uma resposta). Se a equipe ainda não acessa a lista, ela passa a acessar." },
      { tipo: "dica", texto: "Quem pediu é avisado nos dois casos." },
    ],
  },
  {
    id: "acessos-historico",
    grupo: G,
    titulo: "Histórico de acessos",
    resumo: "Membros e acessos › **Histórico**: toda mudança de acesso, com quem fez e quando.",
    blocos: [
      { tipo: "p", texto: "Cada mudança (dar ou tirar acesso, mudar papel, padrão da equipe, abrir uma lista, pôr ou tirar da Gestão) fica registrada. O **motivo** é opcional; sem ele, aparece \"sem motivo informado\"." },
    ],
  },
];

export const PERGUNTAS_ACESSOS: TopicoAjuda[] = [
  { id: "faq-nao-vejo-lista", grupo: "Perguntas", titulo: "Não vejo uma lista que um colega vê. Por quê?", blocos: [
    { tipo: "p", texto: "A lista é privada e você não recebeu acesso a ela (nem por equipe, nem direto). Use **Pedir acesso** na barra lateral, ou peça a um gestor da Gestão." },
  ] },
  { id: "faq-nao-configuro", grupo: "Perguntas", titulo: "Por que não consigo mudar os status ou os campos da lista?", blocos: [
    { tipo: "p", texto: "Configurar a lista é do **Gestor da lista**. Editor cria e edita tarefas, mas não muda status, campos, automações nem a ordem das colunas." },
  ] },
  { id: "faq-so-minhas", grupo: "Perguntas", titulo: "Vejo só algumas tarefas da lista. É erro?", blocos: [
    { tipo: "p", texto: "Seu papel está com **só as próprias** marcado: você vê só as tarefas em que é responsável, seguidor ou que criou. Se você está só numa **subtarefa** (responsável ou alocado), o quadro mostra o cartão da subtarefa, com o nome da tarefa principal em cima, e não a tarefa principal inteira." },
  ] },
  { id: "faq-supervisor", grupo: "Perguntas", titulo: "O que o supervisor de uma equipe pode fazer?", blocos: [
    { tipo: "p", texto: "Vê e edita o **Meu Quadro** das pessoas da equipe. Nas listas, vale o papel dele, como para qualquer pessoa." },
  ] },
  // 0.3.359: tirar alguém de uma equipe não tira o acesso direto.
  { id: "faq-acesso-direto", grupo: "Perguntas", titulo: "Tirei a pessoa da equipe e ela ainda vê a lista. Por quê?", blocos: [
    { tipo: "p", texto: "Ela deve ter **acesso direto** à lista (ou ao espaço). Abra o **Compartilhar** da lista: a seção **Pessoas com acesso direto** mostra quem recebeu sem equipe; tire ali. Em Membros e acessos › **Por pessoa** aparece tudo o que a pessoa acessa e de onde vem." },
  ] },
];
