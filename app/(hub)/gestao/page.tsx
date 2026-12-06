"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { ArrowLeft, KanbanSquare, Menu as MenuIcon, Plus, Search, X, LayoutList, CalendarDays, GanttChartSquare, SlidersHorizontal, Tags, Tag, Zap, Settings, ChevronDown, Clock, CheckSquare, CheckCheck, BarChart3, FileText, Bell, Trash2, Users, UserSquare, Share2, MoreHorizontal, BellOff, ArrowDownUp, Check, Keyboard, LayoutTemplate, GripVertical } from "lucide-react";
import toast from "react-hot-toast";
import { useUserStore } from "@/lib/store";
import { useConfiguracao } from "@/lib/hooks/useConfiguracao";
import {
  useQuadros, useTarefas, useSubtarefasDoQuadro, useMinhasSubtarefasDoQuadro, useAbrirSubtarefa, useUsuarios, useReordenar, useUsuariosLista, useSalvarTarefa, useAcaoMassa,
  useSalvarVinculados, useRegistrarAtividade, DIAS_LIXEIRA,
  useMinhasTarefas, useNomesEmpresas, useVinculadosQuadro, buscarTarefa, useTodosStatus, useNotificacoes, useMarcarLida, useLimparNotificacoes,
  usePreferenciaVisao, useSalvarPreferenciaVisao,
  useStatusQuadro, statusPadrao, useCamposQuadro, useEtiquetasQuadro, useAutomacoes,
  useEspacos, usePastas, useTodasDependencias, useAutomacaoTick, useSyncGoogleAgenda, useTempoQuadro, useAnexosCountQuadro,
  useEtapasAvisadas, useAlternarAvisoEtapa, useSlaTarefas,
  corAvatar, formatarDuracao,
  PRIORIDADES, FILTRO_VAZIO, contarFiltros,
  type GestaoTarefa, type StatusTarefa, type VistaGestao, type AgruparPor, type GestaoStatus, type PrioridadeTarefa, type FiltrosGestao,
} from "@/lib/hooks/useGestao";
import GestaoSidebar from "@/components/gestao/GestaoSidebar";
import SidebarAlca from "@/components/gestao/ui/SidebarAlca";
import GestaoTopbar from "@/components/gestao/GestaoTopbar";
import SelectVerde from "@/components/gestao/SelectVerde";
import { useQueryClient } from "@tanstack/react-query";
import { montarSubtarefas, itensMostrar, trocarMaesPorMinhasSubtarefas, type MostrarItens } from "@/lib/gestao/subtarefas-vista";
import { itensDaContagem } from "@/lib/gestao/contagem-concluidas";
import { ehMinha, type CtxMinhas } from "@/lib/gestao/minhas";
import { OPCOES_ORDEM, campoTemValor, ordenarTarefas, proximaOrdem, type CampoOrdem, type OrdemColuna } from "@/lib/gestao/ordenar-coluna";
import { moverColuna } from "@/lib/gestao/ordem-colunas";
import { useMoverColunas } from "@/lib/hooks/useOrdemColunas";

/** 10/11/2026 (pedido do usuário): sem escolha da pessoa, cada coluna vem do mais recente para o mais antigo. */
const ORDEM_PADRAO_COLUNA: OrdemColuna = { campo: "criada", dir: "desc" };
import LixeiraModal from "@/components/gestao/LixeiraModal";
import ProdutosModal from "@/components/gestao/ProdutosModal";
import TarefaModal from "@/components/gestao/TarefaModal";
import NovaTarefaRapida from "@/components/gestao/NovaTarefaRapida";
import SlaConfigModal from "@/components/gestao/SlaConfigModal";
import AtalhoPopover from "@/components/gestao/AtalhoPopover";
import AtalhosAjuda from "@/components/gestao/AtalhosAjuda";
import { acaoDaTecla } from "@/lib/gestao/atalhos";
import { avisoAoMover, contarWip, estadoWip } from "@/lib/gestao/wip";
import { avisoRoteamento } from "@/lib/gestao/aviso-roteamento";
import { acoesDaRegra } from "@/lib/gestao/automacao-completa";
import { CAMPO_PRODUTOS_ID, REGIAO_PRODUTOS_LIGADO } from "@/lib/gestao/regiao-produtos";
import { ShieldCheck as IconeRequisito, Timer as IconePrazo } from "lucide-react";
import StatusManagerModal from "@/components/gestao/StatusManagerModal";
import CamposManagerModal from "@/components/gestao/CamposManagerModal";
import AutomacoesManagerModal from "@/components/gestao/AutomacoesManagerModal";
import TempoRelatorioModal from "@/components/gestao/TempoRelatorioModal";
import EtiquetasManagerModal from "@/components/gestao/EtiquetasManagerModal";
import FormulariosManagerModal from "@/components/gestao/FormulariosManagerModal";
import ModelosManagerModal from "@/components/gestao/ModelosManagerModal";
import CalendarioModal from "@/components/gestao/CalendarioModal";
import MembrosModal, { type AbaMembros } from "@/components/gestao/MembrosModal";
import PedirAcessoDialog from "@/components/gestao/acessos/PedirAcessoDialog";
import CompartilharModal from "@/components/gestao/acessos/CompartilharModal";
import MembrosDaLista from "@/components/gestao/acessos/MembrosDaLista";
import type { TipoRecurso } from "@/lib/gestao/acessos";
import { useMeuPapelGestao, useMeuNivel, nivelPodeEditar, nivelPodeComentar, nivelVeTodas, useColaboradores, useEquipes, useEquipeMembros, usePedidosAcesso } from "@/lib/hooks/useGestaoAcesso";
import ColaboradoresView from "@/components/gestao/ColaboradoresView";
import TarefaCard from "@/components/gestao/TarefaCard";
import FiltrosPanel from "@/components/gestao/FiltrosPanel";
import { nomesResponsaveis, temResponsavel, emailsDosNomes } from "@/lib/gestao/responsaveis";
import { eventosAlteracao } from "@/lib/gestao/alteracao-tarefa";
import { cartaoDaPessoa } from "@/lib/gestao/calendario-pessoa";
import MeuEspaco from "@/components/gestao/MeuEspaco";
import CaixaEntrada from "@/components/gestao/CaixaEntrada";
import PainelGestao from "@/components/gestao/PainelGestao";
import BarraAcoesMassa from "@/components/gestao/BarraAcoesMassa";
import { ConfirmHost, confirmar } from "@/components/ui/confirm";
import VistaLista from "@/components/gestao/VistaLista";
import VistaCalendario from "@/components/gestao/VistaCalendario";
import AgendaView from "@/components/gestao/AgendaView";
import LateralCalendario, { type CalDe } from "@/components/gestao/calendario/LateralCalendario";
import { passaFiltros, criadorDe, mapaApelidos, produtosDa, type CtxFiltro, type Criador, type TarefaFiltravel } from "@/lib/gestao/filtros";
import VistaTimeline from "@/components/gestao/VistaTimeline";
import { buscar } from "@/lib/busca/texto";
import AvisoBuscaAproximada from "@/components/ui/AvisoBuscaAproximada";

function diasAte(iso: string): number {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  return Math.round((new Date(iso + "T00:00:00").getTime() - hoje.getTime()) / 86_400_000);
}

/** Calendário de uma pessoa/equipe: os filtros de pessoa não se aplicam (já é a pessoa/equipe escolhida). */
// "mostrar" também: o calendário de pessoa/equipe só traz tarefas (as subtarefas estão na Agenda).
// 12/11/2026: como agora só entram tarefas DA LISTA aberta, o filtro de status volta a valer.
// 12/11/2026: Responsável, Seguidor e Criada por viraram o campo Pessoa (lib/gestao/filtros.ts) — fora daqui inteiro.
const IGNORAR_CAL_OUTROS: ReadonlySet<keyof FiltrosGestao> = new Set<keyof FiltrosGestao>(["pessoa", "semResponsavel", "equipe", "mostrar"]);

/** Textos em que a busca da barra procura (título, descrição, responsável, etiquetas e campos do formulário). */
function textosDaBusca(t: GestaoTarefa) {
  return [
    t.titulo,
    t.descricao,
    t.responsavel,
    ...(t.etiquetas ?? []),
    ...Object.values(t.campos ?? {}).map((v) => (Array.isArray(v) ? v.join(" ") : v == null ? "" : String(v))),
  ];
}

const VISTAS: { value: VistaGestao; label: string; icon: typeof KanbanSquare }[] = [
  { value: "quadro", label: "Quadro", icon: KanbanSquare },
  { value: "lista", label: "Lista", icon: LayoutList },
  { value: "calendario", label: "Calendário", icon: CalendarDays },
  { value: "timeline", label: "Timeline", icon: GanttChartSquare },
  // O Painel (gráficos) saiu do menu da esquerda: agora é uma visão de cada lista.
  { value: "painel", label: "Painel", icon: BarChart3 },
];

const LIMITE_COL = 100;
const SEM_IDS: ReadonlySet<string> = new Set();
/**
 * Lista vazia FIXA para o padrão de dados das consultas (16/11/2026, 0.3.289). Com `= []`, cada renderização criava uma
 * lista nova enquanto a consulta não tinha dados (ou estava desligada, como no Meu Espaço): o efeito que monta os itens
 * (setItems) via "mudou", gravava, renderizava de novo — laço até o React parar ("Maximum update depth exceeded").
 */
const VAZIA: never[] = [];
// Agrupar/Mostrar: SelectVerde no tamanho dos botões Quadro/Lista/Calendário (text-sm).
const SELECT_FILTRO = "w-auto min-w-[9rem]";
const ITEM_RODAPE = "flex w-full items-center gap-2.5 rounded-lg px-3 py-[7px] text-sm font-medium text-white/65 transition-colors hover:bg-white/[0.08] hover:text-white/90";

export default function GestaoChabraPage() {
  const router = useRouter();
  const user = useUserStore((s) => s.user);
  // Rodapé do menu igual ao da Visão geral (Sistema, tema, OS), com "Voltar" para Módulos no lugar do "Sair".
  const { data: meuPapelGestao, isFetched: papelGestaoFetched } = useMeuPapelGestao();
  const souGestor = meuPapelGestao === "owner" || meuPapelGestao === "admin";
  const { data: configs } = useConfiguracao();
  const { data: quadros = [], isLoading: loadingQuadros } = useQuadros();
  const { data: espacos = [] } = useEspacos();
  const { data: pastas = [] } = usePastas();
  const { data: usuarios = [] } = useUsuariosLista();
  const reordenar = useReordenar();

  const [quadroId, setQuadroId] = useState<string | null>(null);
  const quadro = quadros.find((q) => q.id_quadro === quadroId) ?? quadros[0] ?? null;
  // Edição decidida pelo MESMO resolver do banco (v117: gestao_meu_nivel → view/comment/edit/full).
  // Fail-closed nos dois estados: sem quadro a query fica enabled:false e meuNivel = undefined;
  // enquanto não resolveu ou em erro, meuNivel = undefined. nivelPodeEditar(undefined) = false.
  // Sem `?? true`, sem `|| true`, sem atalho de perfil no cliente (o resolver já devolve `full`
  // para Admin/gestor server-side).
  const { data: meuNivel } = useMeuNivel("list", quadro?.id_quadro);
  const podeEditar = !!quadro && nivelPodeEditar(meuNivel);
  // "Ver e comentar" (comment/comment_all): comenta na janela da tarefa sem poder editá-la.
  const podeComentar = !!quadro && nivelPodeComentar(meuNivel);
  // Menu Configurar — itens sensíveis (Compartilhar, Assinar calendário, Automações) exigem
  // gestor do roster OU nível `full`; os demais itens seguem em podeEditar (decisão 5 da rubrica).
  const podeConfigurarAvancado = souGestor || meuNivel === "full";
  useEffect(() => {
    if (!quadroId && quadros.length) setQuadroId(quadros[0].id_quadro);
  }, [quadros, quadroId]);

  const { data: tarefas = VAZIA, isLoading: loadingTarefas } = useTarefas(quadro?.id_quadro);
  const { data: pref } = usePreferenciaVisao(quadro?.id_quadro);
  const salvarPref = useSalvarPreferenciaVisao();
  const { data: statusList = VAZIA, isLoading: loadingStatus } = useStatusQuadro(quadro?.id_quadro);
  const { data: campos = [] } = useCamposQuadro(quadro?.id_quadro);
  // 0.3.318: as automações do quadro, para avisar antes de concluir um cartão que o roteamento não vai levar.
  const { data: automacoesQuadro = [] } = useAutomacoes(quadro?.id_quadro);
  const { data: etiquetasCat = [] } = useEtiquetasQuadro(quadro?.id_quadro);
  useAutomacaoTick();  // fallback de agendamento sem pg_cron (.107): scan de prazos 1x/dia
  useSyncGoogleAgenda();  // F3.A: tarefas com prazo → Agenda Google (ao abrir e após cada gravação)
  const salvar = useSalvarTarefa();
  const salvarVinc = useSalvarVinculados();
  const registrarAtiv = useRegistrarAtividade();
  const acaoMassa = useAcaoMassa();
  const { data: tempoEntries = [] } = useTempoQuadro(quadro?.id_quadro, tarefas.map((t) => t.id_tarefa));
  const { data: anexosCount = new Map<string, number>() } = useAnexosCountQuadro(quadro?.id_quadro, tarefas.map((t) => t.id_tarefa));
  const etiquetaCor = useMemo(() => new Map(etiquetasCat.map((e) => [e.nome, e.cor])), [etiquetasCat]);
  // 0.3.272 (= Painel 0.3.923, item 14): atalhos de teclado como no Trello — agem no cartão sob o mouse (hoverRef, sem re-render).
  const hoverRef = useRef<string | null>(null);
  const buscaRef = useRef<HTMLInputElement>(null);
  const [popAtalho, setPopAtalho] = useState<{ tipo: "prazo" | "etiqueta"; t: GestaoTarefa; x: number; y: number } | null>(null);
  const [ajudaAtalhos, setAjudaAtalhos] = useState(false);
  const salvarVincAtalho = useSalvarVinculados();

  const [items, setItems] = useState<GestaoTarefa[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [colHover, setColHover] = useState<StatusTarefa | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editando, setEditando] = useState<GestaoTarefa | null>(null);
  const [statusNovo, setStatusNovo] = useState<StatusTarefa>("A_FAZER");
  // v0.3.914: tarefa nova criada pelo calendário (clique num dia/horário vazio) já vem com a data.
  const [inicialNova, setInicialNova] = useState<{ prazo: string; hora?: string } | null>(null);

  const [busca, setBusca] = useState("");
  const [filtros, setFiltros] = useState<FiltrosGestao>(FILTRO_VAZIO);
  const [vista, setVista] = useState<VistaGestao>("quadro");
  // Etapa 2 do calendário: "Calendário de" (esta lista, uma pessoa ou uma equipe) e o período na tela.
  const [calDe, setCalDe] = useState<CalDe>({ tipo: "lista" });
  const [periodoCal, setPeriodoCal] = useState<[string, string]>(["", ""]);
  const [agruparPor, setAgruparPor] = useState<AgruparPor | null>(null);
  const [soMinhas, setSoMinhas] = useState(false);
  const [dropAlvo, setDropAlvo] = useState<{ col: StatusTarefa; beforeId: string | null } | null>(null);
  // 11/11/2026: arrastar a COLUNA pelo título muda a ordem das colunas do quadro (a mesma de Configurar › Status, para
  // todos da lista). colAlvo = sobre qual coluna está e de que lado vai entrar.
  const [colArrastando, setColArrastando] = useState<string | null>(null);
  const [colAlvo, setColAlvo] = useState<{ slug: string; depois: boolean } | null>(null);
  const moverColunas = useMoverColunas();
  const { data: dependencias = [] } = useTodasDependencias(vista === "timeline");

  const [managerOpen, setManagerOpen] = useState(false);
  const [camposOpen, setCamposOpen] = useState(false);
  const [autoOpen, setAutoOpen] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [relatorioOpen, setRelatorioOpen] = useState(false);
  const [etiquetasOpen, setEtiquetasOpen] = useState(false);
  const [formulariosOpen, setFormulariosOpen] = useState(false);
  const [modelosOpen, setModelosOpen] = useState(false);
  const [calendarioOpen, setCalendarioOpen] = useState(false);
  const [membrosOpen, setMembrosOpen] = useState(false);
  // 0.3.355 (Etapa 4b de Membros e acessos): pedir acesso, aba inicial do modal e o link de lista sem acesso.
  const [membrosAba, setMembrosAba] = useState<AbaMembros | undefined>(undefined);
  const [pedirAcesso, setPedirAcesso] = useState<{ idQuadro: string | null } | null>(null);
  const [quadroDoLink, setQuadroDoLink] = useState<string | null>(null);
  // 0.3.355 (Etapa 4b): pedidos esperando o gestor; e o link para uma lista que a pessoa não vê.
  const pedidosPendentes = (usePedidosAcesso(souGestor).data ?? []).filter((p) => p.status === "pendente").length;
  const linkSemAcesso = !!quadroDoLink && !souGestor && !!meuPapelGestao && !loadingQuadros && !quadros.some((q) => q.id_quadro === quadroDoLink);
  // v361: Lixeira (cartões e listas excluídos, 180 dias).
  const [lixeiraOpen, setLixeiraOpen] = useState(false);
  // v363: Produtos (só gestor).
  const [produtosOpen, setProdutosOpen] = useState(false);
  // "Compartilhar" abre o mesmo modal; desde a v0.3.910 na aba Equipes, com esta lista já marcada
  // (antes abria em "Por lista", que saiu)
  const [membrosFoco, setMembrosFoco] = useState<string | null>(null);
  // 0.3.351 (Etapa 1 de Membros e acessos): o Compartilhar abre a partir da lista, pasta ou espaço.
  const [compartilhar, setCompartilhar] = useState<{ tipo: TipoRecurso; id: string } | null>(null);
  const [quadroAgrupar, setQuadroAgrupar] = useState<"status" | "responsavel" | "prioridade" | "etiqueta">("status");
  // Filtro "Mostrar": só tarefas (padrão), só subtarefas ou as duas. Com subtarefas o volume cresce
  // muito (milhares no Psicossocial), então cada coluna mostra LIMITE_COL por vez ("Mostrar mais").
  // 11/11/2026: faz parte dos filtros (só no "Filtros"; entra no "Limpar" e nos filtros salvos).
  const mostrar: MostrarItens = filtros.mostrar ?? "tarefas";
  const [limiteCol, setLimiteCol] = useState<Record<string, number>>({});
  // v335: menu "…" de cada coluna (como no Runrun): "Habilitar notificações" e "Ordenar por".
  // A ordem é preferência de quem olha (localStorage por quadro e agrupamento), não muda o quadro dos outros.
  const [menuCol, setMenuCol] = useState<string | null>(null);
  const [ordemCols, setOrdemCols] = useState<Record<string, OrdemColuna>>({});
  const [online, setOnline] = useState(true);
  const [boardScrolled, setBoardScrolled] = useState(false);
  const [menuAberto, setMenuAberto] = useState(false);
  const [inboxView, setInboxView] = useState(false);
  // "Meu Espaço" (UX-C1): container pessoal, mutuamente exclusivo com as demais vistas
  // de topo (inbox/painel/quadro). Consolidou a antiga aba "Minhas tarefas" (removida no
  // ciclo 2) — é a única vista que exibe a agregação useMinhasTarefas (responsável+
  // seguidor). A UX-C(2) preenche este container com o quadro pessoal.
  // Abre sempre no Meu Espaço (0.3.252, do Painel): abria no 1º quadro. Link direto para quadro/tarefa
  // (/gestao?quadro=…&tarefa=…, avisos e e-mails) continua abrindo o quadro — ver o efeito abaixo.
  const [meuEspacoView, setMeuEspacoView] = useState(true);
  // "Colaboradores" (v235): acompanhar o Meu Quadro dos colaboradores. A entrada só aparece quando o servidor
  // devolve alguém — v358 (0.3.293): todos só para o dono da Gestão (v388, 0.3.364: o perfil Admin não mais); o supervisor, as equipes dele.
  const [colabView, setColabView] = useState(false);
  // Agenda (10/11/2026): tarefas e subtarefas de uma ou várias pessoas, por dia, em todas as listas.
  const [agendaView, setAgendaView] = useState(false);
  const { data: colaboradores = [] } = useColaboradores(!!user && user.perfil !== "Cliente");
  const mostrarColab = colaboradores.length > 0;
  const [selecaoModo, setSelecaoModo] = useState(false);
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const { data: minhasTodas = [] } = useMinhasTarefas(meuEspacoView || inboxView);
  // v300: as filhas de subtarefa ficam fora das listas, mas o aviso (prazo, comentário) abre por elas.
  const minhas = useMemo(() => minhasTodas.filter((t) => !t.id_tarefa_pai), [minhasTodas]);
  // 12/11/2026 (pedido do usuário): o calendário de uma lista mostra SÓ os cartões dela. Saiu o que o Meu Quadro
  // juntava das outras listas (pedido de 20/10, "criada na Recepção…") e o de pessoa/equipe agora é DESTA lista; a
  // visão de todas as listas de cada pessoa fica na página Agenda.
  const ehMeuQuadro = !!quadro?.dono_email && !!user?.email && quadro.dono_email.toLowerCase() === user.email.toLowerCase();
  // Calendário de uma pessoa ou equipe: as tarefas desta lista em que a pessoa (ou alguém da equipe) é responsável.
  const calDeOutros = vista === "calendario" && !meuEspacoView && !inboxView && calDe.tipo !== "lista";
  const calendarioPessoal = ehMeuQuadro && vista === "calendario" && !meuEspacoView && !inboxView && !calDeOutros;
  const { data: todosStatus = [] } = useTodosStatus(meuEspacoView || inboxView || calendarioPessoal || calDeOutros || agendaView);
  const statusGlobalMap = useMemo(() => new Map(todosStatus.map((s) => [`${s.id_quadro}|${s.slug}`, s])), [todosStatus]);
  const { data: notificacoes = [] } = useNotificacoes();
  const marcarLida = useMarcarLida();
  const limparNotif = useLimparNotificacoes();
  const inboxCount = useMemo(() => notificacoes.filter((n) => !n.lida).length, [notificacoes]);

  // Altura das colunas do Quadro = o que sobra da tela abaixo da barra de ferramentas
  // (pedido do operador: a área de cards usa o espaço livre, com rolagem interna). Medido
  // no DOM porque a barra quebra linha em larguras menores e o topo do quadro muda.
  const boardRef = useRef<HTMLDivElement>(null);
  const [boardTop, setBoardTop] = useState(0);
  useLayoutEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const medir = () => setBoardTop((prev) => { const v = Math.round(el.getBoundingClientRect().top + window.scrollY); return v !== prev ? v : prev; });
    medir();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    if (ro && el.parentElement) ro.observe(el.parentElement);
    window.addEventListener("resize", medir);
    return () => { ro?.disconnect(); window.removeEventListener("resize", medir); };
  }, [vista, inboxView, meuEspacoView, loadingQuadros, loadingTarefas, loadingStatus]);
  // 3.5rem = rodapé (dica "Arraste os cards" + pb-7); piso de 320px para telas baixas.
  const alturaColuna = boardTop > 0 ? `max(320px, calc(100vh - ${boardTop}px - 3.5rem))` : undefined;

  useEffect(() => {
    if (user?.perfil === "Cliente") { router.replace("/portal-cliente/inicio"); return; }
    // Portão de membership: quem não é membro da Gestão não entra. Só dispara quando a
    // query resolveu com NULL explícito (não-membro) — erro/loading mantém a guarda dormindo.
    if (papelGestaoFetched && meuPapelGestao === null && user) router.replace("/inicio");
  }, [user, user?.perfil, papelGestaoFetched, meuPapelGestao, router]);

  // Volta do consentimento do Google (/api/gestao/google/callback → /gestao?google=<flag>; Conectar fica no menu da foto): avisa,
  // abre o Meu Espaço e limpa a flag da URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const flag = params.get("google");
    if (!flag) return;
    if (flag === "conectado") {
      const n = Number(params.get("enviadas") ?? 0);
      toast.success(
        n > 0
          ? `Google Agenda conectada! ${n === 1 ? "1 tarefa sua com prazo está indo" : `${n} tarefas suas com prazo estão indo`} para a sua agenda — em instantes aparecem lá.`
          : "Google Agenda conectada! Suas tarefas com prazo vão aparecer na sua agenda.",
        { duration: 6000 },
      );
    } else if (flag === "sem_refresh") toast.error("O Google não liberou o acesso contínuo. Tente conectar de novo e aceite todas as permissões.");
    else toast.error("Não foi possível conectar a Google Agenda. Tente de novo.");
    setMeuEspacoView(true);
    params.delete("google");
    params.delete("enviadas");
    const resto = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${resto ? `?${resto}` : ""}`);
  }, []);

  // Link direto para uma tarefa (/gestao?quadro=<id>&tarefa=<id>) — usado pelo sino de
  // notificações da página inicial. Abre a lista da tarefa e, quando ela carregar, a tarefa.
  const tarefaDoLink = useRef<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tarefa = params.get("tarefa");
    const q = params.get("quadro");
    if (!tarefa && !q) return;
    setMeuEspacoView(false);
    if (q) { setQuadroId(q); setQuadroDoLink(q); }
    tarefaDoLink.current = tarefa;
    params.delete("tarefa");
    params.delete("quadro");
    const resto = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${resto ? `?${resto}` : ""}`);
  }, []);
  useEffect(() => {
    const id = tarefaDoLink.current;
    if (!id) return;
    const t = items.find((x) => x.id_tarefa === id);
    if (t) { tarefaDoLink.current = null; setEditando(t); setModalOpen(true); return; }
    // v300: a filha de uma subtarefa não vem na lista do quadro — lê direto quando a lista já carregou.
    if (loadingTarefas || !items.length) return;
    tarefaDoLink.current = null;
    buscarTarefa(id).then((x) => { if (x) { setEditando(x); setModalOpen(true); } });
  }, [items, loadingTarefas]);

  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const recompute = () => {
      if (navigator.onLine) { if (t) clearTimeout(t); setOnline(true); }
      else { if (t) clearTimeout(t); t = setTimeout(() => setOnline(false), 3000); }
    };
    recompute();
    window.addEventListener("online", recompute);
    window.addEventListener("offline", recompute);
    return () => { if (t) clearTimeout(t); window.removeEventListener("online", recompute); window.removeEventListener("offline", recompute); };
  }, []);

  const qc = useQueryClient();
  const abrirSub = useAbrirSubtarefa();
  // v338: nome da empresa ligada, no cartão.
  const { data: nomesEmpresas } = useNomesEmpresas(tarefas.map((t) => t.id_empresa));
  const { data: usuariosEmail = VAZIA } = useUsuarios();
  // O Painel sempre precisa das subtarefas: pela regra da contagem (lib/gestao/contagem-concluidas.ts)
  // subtarefa feita vale uma tarefa feita, mesmo com "Mostrar = Tarefas".
  // 0.3.320: quem vê "só as próprias" vê as subtarefas dele no lugar do cartão em que só está por elas.
  const soProprias = !!meuNivel && !nivelVeTodas(meuNivel);
  const precisaSubs = mostrar !== "tarefas" || vista === "painel" || soProprias;
  const { data: subsQuadro } = useSubtarefasDoQuadro(quadro?.id_quadro, precisaSubs);
  const subItens = useMemo(() => {
    if (!precisaSubs || !subsQuadro) return VAZIA;
    const nomes = new Map(usuariosEmail.map((u) => [u.email.toLowerCase(), u.nome]));
    const sts = statusList.length ? statusList : quadro ? statusPadrao(quadro.id_quadro) : [];
    return montarSubtarefas({ maes: tarefas, linhas: subsQuadro.linhas, filhas: subsQuadro.filhas, statuses: sts, nomeDe: (e) => nomes.get(e.toLowerCase()) ?? null });
  }, [precisaSubs, subsQuadro, tarefas, usuariosEmail, statusList, quadro]);
  useEffect(() => setLimiteCol({}), [quadroId, mostrar, quadroAgrupar]);

  /** Abre a janela da tarefa; a subtarefa ainda sem filha ganha a filha na hora (v300). */
  async function abrirItem(t: GestaoTarefa) {
    if (t.sub_linha && t.id_tarefa_pai) {
      const filha = await abrirSub.mutateAsync({ id_subtarefa: t.sub_linha, id_tarefa: t.id_tarefa_pai }).catch(() => null);
      if (!filha) return;
      qc.invalidateQueries({ queryKey: ["gestao-subtarefas-quadro", t.id_quadro] });
      setEditando({ ...filha, titulo_mae: t.titulo_mae });
    } else setEditando(t);
    setModalOpen(true);
  }

  // Limpa a seleção ao trocar de lista ou de visão.
  useEffect(() => { setSelecaoModo(false); setSelecionados(new Set()); }, [quadroId, vista]);

  // Aplica a preferência de visão salva (por usuário/quadro).
  useEffect(() => {
    if (pref) { setVista(pref.vista); setAgruparPor(pref.agrupar_por); }
  }, [pref]);

  function mudarVista(v: VistaGestao) {
    setVista(v);
    if (quadro) salvarPref.mutate({ id_quadro: quadro.id_quadro, vista: v, agrupar_por: agruparPor });
  }
  function mudarAgrupar(a: AgruparPor | null) {
    setAgruparPor(a);
    if (quadro) salvarPref.mutate({ id_quadro: quadro.id_quadro, vista, agrupar_por: a });
  }

  const etiquetasSugeridas = useMemo(
    () => [...new Set([...etiquetasCat.map((e) => e.nome), ...items.flatMap((t) => t.etiquetas ?? [])])].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [items, etiquetasCat],
  );

  const tempoPorTarefa = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of tempoEntries) {
      const seg = e.fim ? (e.segundos ?? 0) : Math.max(0, Math.round((Date.now() - new Date(e.inicio).getTime()) / 1000));
      m.set(e.id_tarefa, (m.get(e.id_tarefa) ?? 0) + seg);
    }
    return m;
  }, [tempoEntries]);

  // ── Etapa 2 do calendário: equipe, seguidor, criada por, região e produtos; calendário de pessoa/equipe ──
  const { data: equipesTodas = [] } = useEquipes();
  const { data: membrosEquipes = [] } = useEquipeMembros();
  const { data: vincQuadro } = useVinculadosQuadro(quadro?.id_quadro);
  useEffect(() => {
    if (!soProprias) { setItems(itensMostrar(mostrar, tarefas, subItens)); return; }
    // 0.3.320 (pedido do João, 26/11): "só as próprias" — o cartão em que a pessoa só está por causa da subtarefa dá
    // lugar às subtarefas dela (lib/gestao/subtarefas-vista.ts). Com "Mostrar" subtarefas, elas já estão lá.
    const r = trocarMaesPorMinhasSubtarefas({
      tarefas, subtarefas: subItens, linhas: subsQuadro?.linhas ?? [], eu: user?.email,
      vinculadosDe: (id) => vincQuadro?.get(id) ?? [],
      criouEu: (t) => !!user?.email && (t.created_by ?? "").toLowerCase() === user.email.toLowerCase(),
    });
    setItems(mostrar === "tarefas" ? [...r.tarefas, ...r.minhas] : itensMostrar(mostrar, r.tarefas, subItens));
  }, [soProprias, tarefas, subItens, subsQuadro, mostrar, vincQuadro, user?.email]);
  const nomePorEmail = useMemo(() => new Map(usuariosEmail.map((u) => [u.email.toLowerCase(), u.nome])), [usuariosEmail]);
  const apelidosRunrun = useMemo(() => mapaApelidos(usuariosEmail), [usuariosEmail]);
  /** E-mails dos membros de cada equipe — só os que eu vejo (a RLS mostra a gestor e a supervisor). */
  const membrosPorEquipe = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const x of membrosEquipes) {
      const e = x.usuario_email.toLowerCase();
      if (!nomePorEmail.has(e)) continue; // conta que não aparece na lista de pessoas: fora
      if (!m.has(x.id_equipe)) m.set(x.id_equipe, []);
      m.get(x.id_equipe)!.push(e);
    }
    return m;
  }, [membrosEquipes, nomePorEmail]);
  // Só equipes em que vejo alguém além de mim (quem não é gestor/supervisor só se vê na própria equipe).
  const equipesVisiveis = useMemo(() => {
    const eu = (user?.email ?? "").toLowerCase();
    return equipesTodas
      .filter((e) => e.ativo !== false && (membrosPorEquipe.get(e.id) ?? []).some((m) => m !== eu))
      .map((e) => ({ id: e.id, nome: e.nome }));
  }, [equipesTodas, membrosPorEquipe, user?.email]);

  const emailsCalDe = calDe.tipo === "pessoa" ? [calDe.email] : calDe.tipo === "equipe" ? membrosPorEquipe.get(calDe.id) ?? [] : [];
  const aoPeriodoCal = useCallback((a: string, b: string) => setPeriodoCal((p) => (p[0] === a && p[1] === b ? p : [a, b])), []);

  const chaveCriador = useCallback((t: TarefaFiltravel) => criadorDe(t, nomePorEmail, apelidosRunrun)?.chave ?? null, [nomePorEmail, apelidosRunrun]);
  // 12/11/2026 (pedidos do usuário): o calendário de pessoa/equipe usa os cartões DESTA lista (já carregados) em que a
  // pessoa — ou alguém da equipe — é responsável, seguidora ou criou o cartão (lib/gestao/calendario-pessoa.ts).
  const chaveEmailsCalDe = emailsCalDe.map((e) => e.toLowerCase()).sort().join(",");
  const tarefasDe = useMemo(() => {
    if (!calDeOutros || !chaveEmailsCalDe) return [];
    const emails = new Set(chaveEmailsCalDe.split(","));
    const nomes = [...emails].map((e) => nomePorEmail.get(e) ?? "").filter(Boolean);
    return tarefas.filter((t) => cartaoDaPessoa(t, emails, nomes, vincQuadro?.get(t.id_tarefa) ?? [], chaveCriador(t)));
  }, [calDeOutros, chaveEmailsCalDe, tarefas, vincQuadro, nomePorEmail, chaveCriador]);
  const buscandoDe = false;
  const baseOpcoes = calDeOutros ? tarefasDe : items;
  const criadoresOpcoes = useMemo(() => {
    const m = new Map<string, Criador>();
    for (const t of baseOpcoes) {
      const c = criadorDe(t, nomePorEmail, apelidosRunrun);
      if (c) m.set(c.chave, c);
    }
    return [...m.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }, [baseOpcoes, nomePorEmail, apelidosRunrun]);
  const produtosOpcoes = useMemo(
    () => [...new Set([...filtros.produtos, ...baseOpcoes.flatMap((t) => produtosDa(t.campos))])].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [baseOpcoes, filtros.produtos],
  );
  const nomesDaEquipe = useMemo(
    () => (membrosPorEquipe.get(filtros.equipe) ?? []).map((e) => nomePorEmail.get(e) ?? "").filter(Boolean),
    [membrosPorEquipe, filtros.equipe, nomePorEmail],
  );

  const temFiltro = !!(busca.trim() || soMinhas || contarFiltros(filtros));
  // Busca tolerante (acento, ordem das palavras, erro de digitação) sobre título,
  // descrição, responsável, etiquetas e campos do formulário. Resolvida uma vez
  // aqui e consultada por id no predicado, que roda coluna a coluna no quadro.
  const { idsDaBusca, buscaAproximada } = useMemo(() => {
    if (!busca.trim()) return { idsDaBusca: null, buscaAproximada: false };
    const r = buscar(items, busca, textosDaBusca);
    return { idsDaBusca: new Set(r.itens.map((t) => t.id_tarefa)), buscaAproximada: r.aproximado };
  }, [items, busca]);
  const ctxFiltro: CtxFiltro = {
    hoje: format(new Date(), "yyyy-MM-dd"),
    concluida: (t) => statusMap.get(t.status)?.tipo === "concluido",
    nomesDaEquipe,
    seguidoresDe: (id) => (vincQuadro?.get(id) ?? []).filter((v) => v.tipo === "seguidor").map((v) => v.usuario_email),
    chaveCriador,
    nomeDe: (e) => nomePorEmail.get(e.toLowerCase()),
  };
  // "Minhas" (12/11/2026): criei, sou responsável, sigo ou estou alocado(a) numa subtarefa aberta — ver lib/gestao/minhas.ts.
  const { data: minhasSubs } = useMinhasSubtarefasDoQuadro(quadro?.id_quadro, user?.email, soMinhas);
  const ctxMinhas: CtxMinhas = {
    email: user?.email ?? null,
    nome: user?.nome ?? null,
    vinculadosDe: (id) => vincQuadro?.get(id) ?? [],
    chaveCriador: (t) => criadorDe(t, nomePorEmail, apelidosRunrun)?.chave ?? null,
    tarefasPorSubtarefa: minhasSubs?.tarefas ?? SEM_IDS,
    subtarefasMinhas: minhasSubs?.subtarefas ?? SEM_IDS,
  };
  const passaFiltro = (t: GestaoTarefa) => {
    if (soMinhas && !ehMinha(t, ctxMinhas)) return false;
    if (!passaFiltros(t, filtros, ctxFiltro)) return false;
    if (idsDaBusca && !idsDaBusca.has(t.id_tarefa)) return false;
    return true;
  };

  const statuses = useMemo<GestaoStatus[]>(
    () => (statusList.length ? statusList : quadro ? statusPadrao(quadro.id_quadro) : []),
    [statusList, quadro],
  );
  const statusMap = useMemo(() => new Map(statuses.map((s) => [s.slug, s])), [statuses]);
  // Tarefa de outra lista: o status se resolve pela lista dela.
  const concluidaEmQualquerLista = (t: { id_quadro: string; status: string }) =>
    (t.id_quadro === quadro?.id_quadro ? statusMap.get(t.status)?.tipo : statusGlobalMap.get(`${t.id_quadro}|${t.status}`)?.tipo) === "concluido";
  const idsBuscaDe = useMemo(() => {
    if (!calDeOutros || !busca.trim()) return null;
    return new Set(buscar(tarefasDe, busca, textosDaBusca).itens.map((t) => t.id_tarefa));
  }, [calDeOutros, tarefasDe, busca]);
  const tarefasCalOutros = calDeOutros
    ? tarefasDe.filter((t) =>
        passaFiltros(t, filtros, { ...ctxFiltro, concluida: concluidaEmQualquerLista, ignorar: IGNORAR_CAL_OUTROS }) &&
        (!idsBuscaDe || idsBuscaDe.has(t.id_tarefa)))
    : [];
  const statusInicialSlug = statuses.find((s) => s.tipo === "nao_iniciado")?.slug ?? statuses[0]?.slug ?? "A_FAZER";

  // Colunas do Kanban = status do quadro + quaisquer slugs órfãos presentes nas tarefas (nada some).
  const colunasDef = useMemo<GestaoStatus[]>(() => {
    const conhecidos = new Set(statuses.map((s) => s.slug));
    const extras = [...new Set(items.map((t) => t.status))].filter((slug) => !conhecidos.has(slug));
    return [
      ...statuses,
      ...extras.map((slug, i) => ({ id: slug, id_quadro: quadro?.id_quadro ?? "", slug, nome: slug, cor: "#cbd5e1", ordem: 9990 + i, tipo: "ativo" as const })),
    ];
  }, [statuses, items, quadro]);
  // Só as colunas gravadas no banco mudam de lugar (não as de status órfão nem as padrão enquanto carrega), e só no
  // quadro agrupado por status, para quem pode editar a lista.
  // v381 (0.3.352): mover coluna grava a ordem dos status = configurar a lista (Gestor da lista).
  const podeMoverColunas = podeEditar && podeConfigurarAvancado && quadroAgrupar === "status" && statusList.length > 0;
  const colunaReal = (slug: string) => statusList.some((s) => s.slug === slug);

  // Grupos do Quadro: por status (default) ou por responsável/prioridade/etiqueta.
  const gruposQuadro = useMemo<{ slug: string; nome: string; cor: string }[]>(() => {
    if (quadroAgrupar === "status") return colunasDef.map((c) => ({ slug: c.slug, nome: c.nome, cor: c.cor }));
    if (quadroAgrupar === "prioridade") return PRIORIDADES.map((p) => ({ slug: p.value, nome: p.label, cor: p.cor }));
    if (quadroAgrupar === "responsavel") {
      const nomes = [...new Set(items.flatMap((t) => nomesResponsaveis(t.responsavel)))].sort((a, b) => a.localeCompare(b, "pt-BR"));
      return [...nomes.map((n) => ({ slug: n, nome: n, cor: corAvatar(n) })), { slug: "__none__", nome: "Sem responsável", cor: "#cbd5e1" }];
    }
    const tags = [...new Set(items.flatMap((t) => t.etiquetas ?? []))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    return [...tags.map((tg) => ({ slug: tg, nome: tg, cor: etiquetaCor.get(tg) ?? "#94a3b8" })), { slug: "__none__", nome: "Sem etiqueta", cor: "#cbd5e1" }];
  }, [quadroAgrupar, colunasDef, items, etiquetaCor]);

  const porGrupo = useMemo(() => {
    const pertence = (t: GestaoTarefa, chave: string) => {
      if (quadroAgrupar === "status") return t.status === chave;
      if (quadroAgrupar === "prioridade") return t.prioridade === chave;
      if (quadroAgrupar === "responsavel") return chave === "__none__" ? nomesResponsaveis(t.responsavel).length === 0 : temResponsavel(t.responsavel, chave);
      return chave === "__none__" ? (t.etiquetas?.length ?? 0) === 0 : (t.etiquetas ?? []).includes(chave);
    };
    const m: Record<string, GestaoTarefa[]> = {};
    for (const g of gruposQuadro) {
      m[g.slug] = items.filter((t) => pertence(t, g.slug));
      m[g.slug].sort(quadroAgrupar === "status"
        ? (a, b) => a.ordem - b.ordem || a.created_at.localeCompare(b.created_at)
        : (a, b) => a.created_at.localeCompare(b.created_at));
    }
    return m;
  }, [gruposQuadro, items, quadroAgrupar]);

  // v335: colunas que eu sigo (aviso quando uma tarefa entra nelas) e a ordem escolhida em cada coluna.
  const { data: etapasAvisadas = [] } = useEtapasAvisadas(quadro?.id_quadro);
  // v353: prazo de atendimento das tarefas do quadro (vazio se o quadro não tem prazo ligado).
  const { data: slaMap } = useSlaTarefas(quadro?.id_quadro);
  const [slaOpen, setSlaOpen] = useState(false);
  const alternarAviso = useAlternarAvisoEtapa();
  const chaveOrdem = quadro ? `gestao-ordem-colunas:${quadro.id_quadro}:${quadroAgrupar}` : null;
  useEffect(() => {
    setMenuCol(null);
    if (!chaveOrdem) { setOrdemCols({}); return; }
    try {
      const salvo = JSON.parse(localStorage.getItem(chaveOrdem) ?? "{}");
      setOrdemCols(salvo && typeof salvo === "object" && !Array.isArray(salvo) ? salvo : {});
    } catch {
      setOrdemCols({});
    }
  }, [chaveOrdem]);
  // Cliente/Projeto só aparecem no "Ordenar por" se alguma tarefa do quadro tem (vêm do Runrun).
  const opcoesOrdem = useMemo(
    () => OPCOES_ORDEM.filter((o) => (o.campo !== "cliente" && o.campo !== "projeto") || campoTemValor(items, o.campo)),
    [items],
  );

  function mudarOrdem(slug: string, campo: CampoOrdem) {
    const n = { ...ordemCols };
    // "Ordem do quadro" fica gravada como escolha explícita (sem escolha = ORDEM_PADRAO_COLUNA, mais recente primeiro).
    if (campo === "manual") n[slug] = { campo: "manual", dir: "asc" };
    else {
      const prox = proximaOrdem(n[slug] ?? ORDEM_PADRAO_COLUNA, campo);
      if (prox) n[slug] = prox; else delete n[slug];
    }
    setOrdemCols(n);
    setMenuCol(null);
    if (chaveOrdem) {
      try { localStorage.setItem(chaveOrdem, JSON.stringify(n)); } catch { /* sem storage: vale só nesta tela */ }
    }
  }

  function alternarNotificacao(slug: string, nome: string) {
    if (!quadro) return;
    setMenuCol(null);
    alternarAviso.mutate({ id_quadro: quadro.id_quadro, slug }, {
      onSuccess: (ligado) => toast.success(ligado
        ? `Você vai ser avisado quando uma tarefa entrar em "${nome}".`
        : `Avisos de "${nome}" desligados.`),
    });
  }

  // ── Atalhos de teclado (item 14) ──────────────────────────────────────────────────────────────────────────────
  const atalhosAtivos = !!quadro && !inboxView && !colabView && !meuEspacoView && !agendaView;
  const atalhoRef = useRef<(e: KeyboardEvent) => void>(() => {});
  atalhoRef.current = (e: KeyboardEvent) => {
    if (!atalhosAtivos || popAtalho || ajudaAtalhos) return;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return; // janela aberta: as teclas são dela
    const alvo = e.target instanceof HTMLElement ? e.target : null;
    const id = hoverRef.current;
    const t = id ? items.find((x) => x.id_tarefa === id) ?? null : null;
    const acao = acaoDaTecla(
      { key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, repeat: e.repeat, alvo: alvo ? { tagName: alvo.tagName, isContentEditable: alvo.isContentEditable, role: alvo.getAttribute("role") } : null },
      !!t,
    );
    if (!acao) return;
    if (acao === "ajuda") { e.preventDefault(); setAjudaAtalhos(true); return; }
    if (acao === "buscar") { e.preventDefault(); buscaRef.current?.focus(); return; }
    if (acao === "nova") { if (podeEditar) { e.preventDefault(); novaTarefa(statusInicialSlug); } return; }
    if (!t) return;
    e.preventDefault();
    if (acao === "abrir") { abrirItem(t); return; }
    if (t.sub_linha) { toast("Numa linha de subtarefa, abra a tarefa (Enter) para mudar."); return; }
    if (!podeEditar) { toast.error("Você só pode ver este quadro."); return; }
    if (acao === "me_atribuir") {
      const eu = (user?.email ?? "").toLowerCase();
      if (!eu) return;
      const atuais = vincQuadro?.get(t.id_tarefa) ?? [];
      const resp = atuais.filter((v) => v.tipo === "responsavel").map((v) => v.usuario_email.toLowerCase());
      const seg = atuais.filter((v) => v.tipo === "seguidor").map((v) => v.usuario_email.toLowerCase());
      const sou = resp.includes(eu);
      salvarVincAtalho.mutate(
        {
          id_tarefa: t.id_tarefa,
          responsaveisEmails: sou ? resp.filter((x) => x !== eu) : [...resp, eu],
          seguidoresEmails: sou ? seg : seg.filter((x) => x !== eu),
          base: { responsaveisEmails: resp, seguidoresEmails: seg }, // só a minha linha muda
        },
        { onSuccess: () => toast.success(sou ? "Você saiu dos responsáveis" : "Você entrou como responsável") },
      );
      return;
    }
    const el = document.querySelector<HTMLElement>(`[data-id-tarefa="${CSS.escape(t.id_tarefa)}"]`);
    const r = el?.getBoundingClientRect();
    setPopAtalho({ tipo: acao === "prazo" ? "prazo" : "etiqueta", t, x: r ? r.left : window.innerWidth / 2 - 128, y: r ? r.bottom + 4 : 120 });
  };
  useEffect(() => {
    const ouvir = (e: KeyboardEvent) => atalhoRef.current(e);
    document.addEventListener("keydown", ouvir);
    return () => document.removeEventListener("keydown", ouvir);
  }, []);

  function novaTarefa(status: StatusTarefa) {
    setEditando(null);
    setStatusNovo(status);
    setInicialNova(null);
    setModalOpen(true);
  }

  function novaTarefaNoDia(dia: string, hora?: string) {
    setEditando(null);
    setStatusNovo(statusInicialSlug);
    setInicialNova({ prazo: dia, hora });
    setModalOpen(true);
  }

  // v348: responsáveis de cada cartão (vínculos) e nome para os avisos do limite da coluna (WIP).
  const responsaveisDe = (id: string) => (vincQuadro?.get(id) ?? []).filter((v) => v.tipo === "responsavel").map((v) => v.usuario_email);
  const nomeDoEmail = (e: string) => usuariosEmail.find((u) => u.email.toLowerCase() === e.toLowerCase())?.nome ?? e;

  async function soltar(targetStatus: StatusTarefa, beforeId?: string) {
    setColHover(null);
    setDropAlvo(null);
    const dragged = items.find((t) => t.id_tarefa === dragId);
    setDragId(null);
    if (!dragged || !podeEditar || dragged.sub_linha) return;
    // v348: coluna com limite de cartões (WIP) — avisa e deixa a pessoa decidir (não é trava).
    const colunaAlvo = statusMap.get(targetStatus);
    if (colunaAlvo && dragged.status !== targetStatus) {
      const aviso = avisoAoMover(colunaAlvo, contarWip(items, targetStatus, responsaveisDe), responsaveisDe(dragged.id_tarefa), false, nomeDoEmail);
      if (aviso && !(await confirmar({ title: "Limite de cartões da coluna", description: `${aviso} Mover mesmo assim?`, confirmLabel: "Mover" }))) return;
      // 0.3.318 (pedido do João, 23/11): o cartão vai entrar numa coluna que dispara roteamento, mas falta o campo da
      // condição (ex.: Produtos) ou a Região — avisa antes, em vez de a automação não fazer nada calada.
      const avisoRota = avisoRoteamento(
        dragged,
        targetStatus,
        automacoesQuadro.map((a) => ({ nome: a.nome, ativo: a.ativo, gatilho: a.gatilho, condicao: a.condicao as never, acoes: acoesDaRegra(a) as never })),
        (id) => campos.find((c) => c.id === id)?.nome ?? (id === CAMPO_PRODUTOS_ID ? "Produtos" : "o campo da condição"),
      );
      if (avisoRota && !(await confirmar({
        title: "Este cartão não vai ser encaminhado",
        description: `${avisoRota} Abra o cartão e preencha antes, ou mova mesmo assim.`,
        confirmLabel: "Mover mesmo assim",
        variant: "primary",
      }))) return;
    }
    const rest = items.filter((t) => t.id_tarefa !== dragId);
    const col = rest.filter((t) => t.status === targetStatus).sort((a, b) => a.ordem - b.ordem);
    const fora = rest.filter((t) => t.status !== targetStatus);
    let idx = col.length;
    if (beforeId && beforeId !== dragId) {
      const i = col.findIndex((t) => t.id_tarefa === beforeId);
      if (i >= 0) idx = i;
    }
    col.splice(idx, 0, { ...dragged, status: targetStatus });
    const reindex = col.map((t, i) => ({ ...t, ordem: i }));
    setItems([...fora, ...reindex]);
    // Cartões de subtarefa sem filha (sub_linha) não existem em gestao_tarefas: ficam fora da gravação.
    reordenar.mutate(reindex.filter((t) => !t.sub_linha).map((t) => ({ id_tarefa: t.id_tarefa, status: targetStatus, ordem: t.ordem })));
  }

  // Soltar num grupo: por status reaproveita soltar(); nos demais, define o campo do grupo.
  function soltarGrupo(chave: string, beforeId?: string) {
    if (quadroAgrupar === "status") { void soltar(chave, beforeId); return; }
    setColHover(null);
    const dragged = items.find((t) => t.id_tarefa === dragId);
    setDragId(null);
    if (!dragged || !podeEditar || dragged.sub_linha) return;
    const base = { id_tarefa: dragged.id_tarefa, id_quadro: dragged.id_quadro };
    if (quadroAgrupar === "prioridade") {
      const prio = chave as PrioridadeTarefa;
      setItems((arr) => arr.map((t) => (t.id_tarefa === dragged.id_tarefa ? { ...t, prioridade: prio } : t)));
      salvar.mutate({ ...base, prioridade: prio });
    } else if (quadroAgrupar === "responsavel") {
      const novo = chave === "__none__" ? null : chave;
      setItems((arr) => arr.map((t) => (t.id_tarefa === dragged.id_tarefa ? { ...t, responsavel: novo } : t)));
      salvar.mutate({ ...base, responsavel: novo });
    }
  }

  /** Soltar uma coluna arrastada pelo título: grava a nova ordem das colunas do quadro. */
  function soltarColuna(alvo: string) {
    const de = colArrastando;
    const depois = colAlvo?.slug === alvo ? colAlvo.depois : false;
    setColArrastando(null);
    setColAlvo(null);
    if (!de || !quadro || !podeMoverColunas) return;
    const atual = statusList.map((s) => s.slug);
    const nova = moverColuna(atual, de, alvo, depois);
    if (nova === atual) return;
    moverColunas.mutate({ id_quadro: quadro.id_quadro, colunas: statusList, novaOrdem: nova });
  }

  // Ações em massa
  const limparSel = () => { setSelecionados(new Set()); setSelecaoModo(false); };
  const toggleSel = (id: string) => setSelecionados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const aplicarMassa = (patch: Partial<GestaoTarefa>) => acaoMassa.mutate({ ids: [...selecionados], patch }, { onSuccess: limparSel });
  // Responsável em massa: grava o VÍNCULO (gestao_vincular, como a janela da tarefa), não só o texto —
  // é o vínculo que avisa a pessoa e põe a tarefa na agenda; o texto `responsavel` o banco espelha.
  // Substitui os responsáveis e mantém os seguidores de cada tarefa. Uma por vez: na 1ª falha
  // (ex.: sem permissão de vincular outra pessoa) o hook avisa e o resto não é tentado.
  async function responsavelMassa(nome: string | null) {
    const email = nome ? emailsDosNomes(nome, usuariosEmail).emails[0] : null;
    if (nome && !email) { toast.error(`"${nome}" não tem e-mail cadastrado — não dá para vincular.`); return; }
    const alvo = items.filter((t) => selecionados.has(t.id_tarefa) && !t.sub_linha);
    try {
      for (const t of alvo) {
        await salvarVinc.mutateAsync({ id_tarefa: t.id_tarefa, responsaveisEmails: email ? [email] : [], seguidoresEmails: [], manterSeguidoresAtuais: true });
        const ev = eventosAlteracao(t, { responsavel: nome }, (s) => statusMap.get(s)?.nome ?? s);
        if (ev.length) registrarAtiv.mutate({ id_tarefa: t.id_tarefa, ator: user?.nome ?? null, eventos: ev });
      }
      limparSel();
    } catch { /* o hook já mostrou o erro */ }
  }
  function aplicarEtiquetaMassa(nome: string) {
    const alvo = items.filter((t) => selecionados.has(t.id_tarefa));
    Promise.all(alvo.map((t) => salvar.mutateAsync({ id_tarefa: t.id_tarefa, id_quadro: t.id_quadro, etiquetas: [...new Set([...(t.etiquetas ?? []), nome])] }))).then(limparSel).catch(() => {});
  }
  async function excluirMassa() {
    if (await confirmar({ title: `Excluir ${selecionados.size} tarefa(s)?`, description: `Vão para a Lixeira (menu da Gestão › Lixeira) e podem ser restauradas por ${DIAS_LIXEIRA} dias.` })) { const n = selecionados.size; acaoMassa.mutate({ ids: [...selecionados], excluir: true }, { onSuccess: () => { limparSel(); toast.success(n === 1 ? "Tarefa enviada para a Lixeira" : `${n} tarefas enviadas para a Lixeira`); } }); }
  }

  /**
   * A árvore de Espaços/pastas/Inbox, desenhada uma vez e montada em dois
   * lugares: a barra do desktop e a gaveta do celular. `aoNavegar` fecha a
   * gaveta ao escolher uma lista.
   */
  // v0.3.931: o seletor "Mostrar" da barra saiu (a escolha fica só no Filtros); resta o aviso enquanto as subtarefas chegam.
  const avisoSubs = mostrar !== "tarefas" && !subsQuadro ? <span className="text-xs text-gray-400">carregando subtarefas…</span> : null;

  const menuLateral = (aoNavegar: () => void) => (
    <>
      <Link href="/inicio" className="flex items-center gap-2.5 border-b border-white/[0.09] px-4 py-3.5 transition-colors hover:bg-white/[0.05]">
        {configs?.logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={configs.logo_url} alt="Logo do escritório" className="h-8 w-auto max-w-[36px] shrink-0 rounded-md bg-white object-contain p-0.5 shadow" referrerPolicy="no-referrer" />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-marca-primary text-white shadow"><KanbanSquare className="size-4" /></span>
        )}
        <div className="min-w-0 leading-tight">
          <p className="truncate text-[13px] font-bold tracking-tight text-white">Gestão Chabra</p>
          <p className="inline-flex items-center gap-1 text-[10px] tracking-wide text-white/50"><ArrowLeft className="size-3" /> Início</p>
        </div>
      </Link>
      <div className="flex-1 overflow-y-auto px-2 py-2">
        <p className="mb-1 px-2 text-[9px] font-semibold uppercase tracking-[0.16em] text-white/30">Espaços</p>
        <GestaoSidebar espacos={espacos} pastas={pastas} quadros={quadros} quadroId={inboxView || meuEspacoView || colabView || agendaView ? null : (quadro?.id_quadro ?? null)} onSelect={(id) => { setQuadroId(id); setInboxView(false); setMeuEspacoView(false); setColabView(false); setAgendaView(false); aoNavegar(); }} podeEditar={souGestor} agendaAtiva={agendaView} onAgenda={() => { setAgendaView(true); setMeuEspacoView(false); setInboxView(false); setColabView(false); aoNavegar(); }} meuEspacoAtivo={meuEspacoView} onMeuEspaco={() => { setMeuEspacoView(true); setInboxView(false); setColabView(false); setAgendaView(false); aoNavegar(); }} mostrarColab={mostrarColab} colabAtivo={colabView} onColab={() => { setColabView(true); setInboxView(false); setMeuEspacoView(false); setAgendaView(false); aoNavegar(); }} onAcessos={souGestor ? () => { setMembrosFoco(null); setMembrosAba(undefined); setMembrosOpen(true); aoNavegar(); } : undefined} onPedirAcesso={meuPapelGestao && !souGestor ? () => { setPedirAcesso({ idQuadro: null }); aoNavegar(); } : undefined} pedidosPendentes={pedidosPendentes} onLixeira={() => { setLixeiraOpen(true); aoNavegar(); }} onProdutos={REGIAO_PRODUTOS_LIGADO && souGestor ? () => { setProdutosOpen(true); aoNavegar(); } : undefined} onCompartilhar={souGestor ? (tipo, id) => setCompartilhar({ tipo, id }) : undefined} />
      </div>
      <div className="space-y-0.5 border-t border-white/[0.09] p-2">
        {user?.perfil === "Admin" && (
          <Link href="/usuarios" onClick={aoNavegar} className={ITEM_RODAPE}>
            <Settings className="size-[15px] shrink-0 text-white/40" /> Sistema
          </Link>
        )}
        <Link href="/modulos" onClick={aoNavegar} className={ITEM_RODAPE}>
          <ArrowLeft className="size-[15px] shrink-0 text-white/40" /> Voltar
        </Link>
      </div>
    </>
  );

  return (
    <div className="casca min-h-screen bg-app-bg">
      {/* Hambúrguer (celular): abaixo de 768px a árvore some, e sem ele
          Espaços, pastas e Inbox ficavam inalcançáveis. */}
      <button
        type="button"
        onClick={() => setMenuAberto(true)}
        aria-label="Abrir listas"
        className="fixed left-3 top-3 z-30 flex size-10 items-center justify-center rounded-md text-white shadow md:hidden print:hidden"
        style={{ background: "linear-gradient(180deg, #4A5326 0%, #2A3014 60%, #1C200C 100%)" }}
      >
        <MenuIcon className="size-5" />
      </button>

      {/* Menu lateral fixo (verde, igual ao app). `md:flex` + 220px: o resto do
          painel abre a barra a partir de 768px e esta abria só em 1024px —
          entre os dois números a /gestao ficava sem navegação nenhuma. */}
      {/* Largura em --sidebar-w (a mesma do resto do painel, arrastável pela alça).
          Classes próprias, não as da SidebarShell: a Gestão não recolhe (mini). */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[var(--sidebar-w)] flex-col md:flex print:hidden" style={{ background: "linear-gradient(180deg, #4A5326 0%, #2A3014 60%, #1C200C 100%)" }}>
        {menuLateral(() => {})}
        <SidebarAlca />
      </aside>

      {/* Gaveta do celular */}
      {menuAberto && (
        <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setMenuAberto(false)}>
          <aside
            className="absolute inset-y-0 left-0 flex w-[248px] flex-col shadow-2xl"
            style={{ background: "linear-gradient(180deg, #4A5326 0%, #2A3014 60%, #1C200C 100%)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMenuAberto(false)}
              aria-label="Fechar listas"
              className="absolute right-2 top-2 z-10 rounded p-1 text-white/70 hover:bg-white/10"
            >
              <X className="size-5" />
            </button>
            {menuLateral(() => setMenuAberto(false))}
          </aside>
        </div>
      )}

      {/* Conteúdo: desloca pela sidebar e ocupa toda a largura restante */}
      <div className="casca-folha md:pl-[var(--sidebar-w)] print:pl-0">
        {/* Barra superior igual à dos outros módulos (nome/perfil de quem está logado, tema, unidade).
            No celular o hambúrguer fixo fica por cima dela, no espaço que ela já reserva (ml-12). */}
        <GestaoTopbar avisos={inboxCount} onAvisos={() => { setInboxView(true); setMeuEspacoView(false); setColabView(false); setAgendaView(false); }} />
        <div className="px-5 pb-7 pt-5 sm:px-8 md:pt-7">
          {!online && (
            <div className="fixed inset-x-0 top-0 z-[60] bg-amber-500 px-3 py-1.5 text-center text-sm font-medium text-white shadow-md">
              Sem conexão — as alterações podem não ser salvas até reconectar.
            </div>
          )}
          <Link href="/inicio" className="mb-4 inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 md:hidden">
            <ArrowLeft className="size-4" /> Início
          </Link>

        {agendaView && !inboxView ? (
          <div>
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-marca-light text-marca-primary"><CalendarDays className="size-6" /></span>
              <div>
                <h1 className="text-2xl font-bold text-gray-900">Agenda</h1>
                <p className="text-sm text-gray-500">Tarefas e subtarefas com data de cada pessoa, em todas as listas que você vê</p>
              </div>
            </div>
            <AgendaView
              quadros={quadros}
              statusGlobalMap={statusGlobalMap}
              pessoas={usuariosEmail}
              equipes={equipesVisiveis}
              membrosPorEquipe={membrosPorEquipe}
              eu={user?.email ?? null}
              onAbrir={async (t) => {
                // Relê do banco: o calendário trocou o texto do responsável só para desenhar.
                const x = await buscarTarefa(t.id_tarefa);
                if (!x) { toast.error("Não foi possível abrir a tarefa."); return; }
                setQuadroId(x.id_quadro);
                setEditando({ ...x, titulo_mae: t.titulo_mae });
                setModalOpen(true);
              }}
            />
          </div>
        ) : inboxView ? (
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-marca-light text-marca-primary"><Bell className="size-6" /></span>
              <div className="min-w-0 flex-1">
                <h1 className="text-2xl font-bold text-gray-900">Notificações</h1>
                <p className="text-sm text-gray-500">Avisos, aprovações e tarefas que precisam de você</p>
              </div>
              {/* Ações globais da caixa: "marcar todas" só faz sentido com não lidas; "limpar"
                  apaga TODAS as minhas (lidas e não lidas) — por isso confirma antes. */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={inboxCount === 0 || marcarLida.isPending}
                  onClick={() => marcarLida.mutate({ todas: true })}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCheck className="size-4" /> Marcar todas como lidas
                </button>
                <button
                  type="button"
                  disabled={notificacoes.length === 0 || limparNotif.isPending}
                  onClick={async () => {
                    if (await confirmar({ title: "Limpar todas as notificações?", description: `As ${notificacoes.length} notificações (lidas e não lidas) serão apagadas. Aprovações pendentes e prazos continuam aparecendo.`, confirmLabel: "Limpar", variant: "danger" })) {
                      limparNotif.mutate(undefined, {
                        onSuccess: () => toast.success("Notificações limpas."),
                        onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível limpar as notificações."),
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium text-gray-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Trash2 className="size-4" /> Limpar notificações
                </button>
              </div>
            </div>
            <CaixaEntrada
              souGestor={souGestor}
              notificacoes={notificacoes}
              tarefas={minhas}
              quadros={quadros}
              statusMap={statusGlobalMap}
              onAbrirNotif={(n) => { if (!n.lida) marcarLida.mutate({ id: n.id }); if (n.tipo === "comercial") { router.push("/comercial"); return; } if (n.tipo === "pedido_acesso" && souGestor) { setMembrosFoco(null); setMembrosAba("pedidos"); setMembrosOpen(true); return; } if (n.id_quadro) setQuadroId(n.id_quadro); setInboxView(false); const t = n.id_tarefa ? minhasTodas.find((x) => x.id_tarefa === n.id_tarefa) : undefined; if (t) { setEditando(t); setModalOpen(true); } }}
              onMarcarLida={(id) => marcarLida.mutate({ id })}
              onAbrirTarefa={(t) => { setQuadroId(t.id_quadro); setInboxView(false); setEditando(t); setModalOpen(true); }}
              onAbrirComentario={(c) => {
                buscarTarefa(c.id_tarefa).then((x) => {
                  if (!x) return;
                  setQuadroId(x.id_quadro); setInboxView(false); setEditando(x); setModalOpen(true);
                });
              }}
            />
          </div>
        ) : colabView ? (
          <div>
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-marca-light text-marca-primary"><Users className="size-6" /></span>
              <div>
                <h1 className="text-2xl font-bold text-gray-900">Colaboradores</h1>
                <p className="text-sm text-gray-500">Acompanhe o Meu Quadro de cada colaborador — {colaboradores.length} visíve{colaboradores.length === 1 ? "l" : "is"}</p>
              </div>
            </div>
            <ColaboradoresView onAbrirQuadro={(id) => { setQuadroId(id); setColabView(false); setAgendaView(false); }} />
          </div>
        ) : meuEspacoView ? (
          <div>
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-marca-light text-marca-primary"><UserSquare className="size-6" /></span>
              <div>
                <h1 className="text-2xl font-bold text-gray-900">Meu Espaço</h1>
                <p className="text-sm text-gray-500">Tarefas em que sou responsável ou seguidor — {minhas.length} em todos os quadros</p>
              </div>
              {/* 12/11/2026: o sino saiu (pedido do usuário) — as notificações ficam na foto do topo (Notificações → Caixa de entrada). */}
            </div>
            {/* UX-C1: vista agregada. O container MeuEspaco reserva o ponto de extensão
                para o quadro pessoal (UX-C2), sem construí-lo aqui. */}
            <MeuEspaco tarefas={minhas} quadros={quadros} statusMap={statusGlobalMap} souGestor={souGestor} onAbrir={(t) => { setQuadroId(t.id_quadro); setEditando(t); setModalOpen(true); }} onAbrirQuadro={(id) => { setQuadroId(id); setMeuEspacoView(false); }} />
          </div>
        ) : (
        <>
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-marca-light text-marca-primary">
            <KanbanSquare className="size-6" />
          </span>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{quadro?.nome ?? "Gestão Chabra"}</h1>
            <p className="text-sm text-gray-500">{items.length} tarefa(s) nesta lista</p>
          </div>
          {quadro && (
            <div className="ml-auto">
              <MembrosDaLista idQuadro={quadro.id_quadro} onClick={souGestor ? () => setCompartilhar({ tipo: "list", id: quadro.id_quadro }) : undefined} />
            </div>
          )}
        </div>

        {/* Seletor de lista (mobile, já que a árvore fica oculta em telas pequenas) */}
        <div className="mt-4 md:hidden">
          <select value={quadro?.id_quadro ?? ""} onChange={(e) => setQuadroId(e.target.value)} className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm">
            {quadros.map((q) => <option key={q.id_quadro} value={q.id_quadro}>{q.nome}</option>)}
          </select>
        </div>

        {/* Barra de ferramentas: busca + filtros + ações, tudo agrupado */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {podeEditar && (
            <button type="button" onClick={() => novaTarefa(statusInicialSlug)} className="inline-flex items-center gap-2 rounded-lg bg-marca-primary px-3.5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-marca-accent active:scale-95">
              <Plus className="size-4" /> Nova tarefa
            </button>
          )}
          {/* 0.3.276 (= Painel 0.3.926): na lista Comercial, o mesmo botão do módulo Comercial. */}
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
            <input ref={buscaRef} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar tarefa…  /" aria-label="Buscar tarefa (atalho /)" className="w-full rounded-lg border border-gray-200 bg-white py-2 pl-9 pr-3 text-sm shadow-sm focus:border-marca-primary focus:outline-none" />
          </div>
          {atalhosAtivos && (
            <button type="button" onClick={() => setAjudaAtalhos(true)} title="Atalhos de teclado (?)" aria-label="Atalhos de teclado" className="hidden rounded-lg border border-gray-200 bg-white p-2 text-gray-500 shadow-sm hover:bg-gray-50 hover:text-gray-800 lg:inline-flex">
              <Keyboard className="size-4" />
            </button>
          )}
          {vista !== "calendario" && (
            <FiltrosPanel filtros={filtros} onChange={setFiltros} idQuadro={quadro?.id_quadro ?? ""}
              opcoes={{ statuses, etiquetas: etiquetasCat, pessoas: usuariosEmail, equipes: equipesVisiveis, criadores: criadoresOpcoes, produtos: produtosOpcoes }} />
          )}
          {(user?.nome || user?.email) && !calDeOutros && (
            <button type="button" onClick={() => setSoMinhas((v) => !v)} title="Tarefas que criei, em que estou alocado(a) (inclusive numa subtarefa aberta) e que sigo" className={`rounded-lg px-3 py-2 text-sm font-medium transition ${soMinhas ? "bg-marca-primary text-white" : "border border-gray-200 bg-white text-gray-600 hover:bg-gray-50"}`}>
              Minhas
            </button>
          )}
          {temFiltro && (
            <button type="button" onClick={() => { setBusca(""); setFiltros(FILTRO_VAZIO); setSoMinhas(false); }} className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800">
              <X className="size-4" /> Limpar
            </button>
          )}
          {souGestor && quadro && (
            <button type="button" onClick={() => setSlaOpen(true)} title="Prazo de atendimento deste quadro (1ª resposta e resolução, em horário comercial)" className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">
              <IconePrazo className="size-4" /> Prazo
            </button>
          )}
          {souGestor && quadro && (
            <button type="button" onClick={() => setCompartilhar({ tipo: "list", id: quadro.id_quadro })} title="Quem tem acesso a esta lista e de onde vem; dar acesso a uma equipe" className="inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">
              <Share2 className="size-4" /> Compartilhar
            </button>
          )}
          {podeEditar && (
            <div className="relative">
              <button type="button" onClick={() => setConfigOpen((v) => !v)} title="Configurar quadro" className="relative z-40 inline-flex items-center gap-1 rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50">
                <Settings className="size-4" /> Configurar <ChevronDown className="size-3.5 text-gray-400" />
              </button>
              {configOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setConfigOpen(false)} />
                  <div className="absolute right-0 z-40 mt-1 w-44 overflow-hidden rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                    {/* v381 (0.3.352): Status e Campos personalizados são do Gestor da lista (o banco também exige). */}
                    {podeConfigurarAvancado && (
                      <button type="button" onClick={() => { setConfigOpen(false); setManagerOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><SlidersHorizontal className="size-4 text-gray-400" /> Status</button>
                    )}
                    {podeConfigurarAvancado && (
                      <button type="button" onClick={() => { setConfigOpen(false); setCamposOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><Tags className="size-4 text-gray-400" /> Campos personalizados</button>
                    )}
                    <button type="button" onClick={() => { setConfigOpen(false); setEtiquetasOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><Tag className="size-4 text-gray-400" /> Etiquetas</button>
                    {podeConfigurarAvancado && (
                      <button type="button" onClick={() => { setConfigOpen(false); setAutoOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><Zap className="size-4 text-gray-400" /> Automações</button>
                    )}
                    <button type="button" onClick={() => { setConfigOpen(false); setFormulariosOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><FileText className="size-4 text-gray-400" /> Formulários</button>
                    {podeConfigurarAvancado && (
                      <button type="button" onClick={() => { setConfigOpen(false); setModelosOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><LayoutTemplate className="size-4 text-gray-400" /> Modelos de tarefa</button>
                    )}
                    {podeConfigurarAvancado && (
                      <button type="button" onClick={() => { setConfigOpen(false); setCalendarioOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><CalendarDays className="size-4 text-gray-400" /> Assinar calendário</button>
                    )}
                    <button type="button" onClick={() => { setConfigOpen(false); setRelatorioOpen(true); }} className="flex w-full items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><Clock className="size-4 text-gray-400" /> Relatório de tempo</button>
                  </div>
                </>
              )}
            </div>
          )}
          {podeEditar && vista === "quadro" && (
            <button type="button" onClick={() => { if (selecaoModo) limparSel(); else setSelecaoModo(true); }} className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-2 text-sm font-medium ${selecaoModo ? "border-marca-primary bg-marca-light/60 text-marca-primary" : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"}`}>
              <CheckSquare className="size-4" /> {selecaoModo ? "Cancelar" : "Selecionar"}
            </button>
          )}
        </div>

        {/* Modo de exibição (abaixo da busca) + agrupar */}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5 text-sm font-medium">
            {VISTAS.map((v) => {
              const Icon = v.icon;
              return (
                <button key={v.value} type="button" onClick={() => mudarVista(v.value)} className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 ${vista === v.value ? "bg-marca-primary text-white" : "text-gray-500 hover:bg-gray-100"}`}>
                  <Icon className="size-4" /> {v.label}
                </button>
              );
            })}
          </div>
          {vista === "quadro" && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500">
                Agrupar:
                <SelectVerde valor={quadroAgrupar} onChange={setQuadroAgrupar} className={SELECT_FILTRO}
                  opcoes={[{ value: "status", label: "Status" }, { value: "responsavel", label: "Responsável" }, { value: "prioridade", label: "Prioridade" }, { value: "etiqueta", label: "Etiqueta" }]} />
              </div>
              {avisoSubs}
            </div>
          )}
          {((vista === "calendario" && !calDeOutros) || vista === "timeline" || vista === "painel") && avisoSubs}
        </div>

        <AvisoBuscaAproximada
          aproximado={buscaAproximada}
          busca={busca}
          total={idsDaBusca?.size ?? 0}
          className="mt-4"
        />

        {(loadingQuadros || loadingTarefas || loadingStatus) ? (
          <div className="mt-5 flex gap-3 overflow-hidden">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="w-72 shrink-0 rounded-xl border border-gray-200 bg-gray-50/60 p-2.5">
                <div className="mb-3 h-4 w-24 animate-pulse rounded bg-gray-200" />
                <div className="space-y-2">
                  <div className="h-16 animate-pulse rounded-lg bg-white" />
                  <div className="h-16 animate-pulse rounded-lg bg-white" />
                </div>
              </div>
            ))}
          </div>
        ) : vista === "quadro" ? (
          <div ref={boardRef} className="relative mt-5">
          {boardScrolled && <div className="pointer-events-none absolute inset-y-0 left-0 z-[1] w-10 bg-gradient-to-r from-[var(--esteira-fade)] to-transparent" />}
          <div className="flex gap-3 overflow-x-auto pb-2" onScroll={(e) => { const s = e.currentTarget.scrollLeft > 4; setBoardScrolled((p) => (p !== s ? s : p)); }}>
            {gruposQuadro.map((col) => {
              const todas = porGrupo[col.slug] ?? [];
              // v335: "Ordenar por" da coluna (sem escolha = ordem do quadro, a de arrastar).
              // Painel 0.3.919: sem escolha da pessoa, a coluna mostra do mais recente para o mais antigo ('Criada em' desc).
              // A ordem do quadro (arrastar) continua no menu da coluna como "manual".
              const ordemCol = ordemCols[col.slug] ?? ORDEM_PADRAO_COLUNA;
              const lista = ordenarTarefas(todas.filter(passaFiltro), ordemCol);
              const seguindo = quadroAgrupar === "status" && etapasAvisadas.includes(col.slug);
              const rotuloOrdem = ordemCol ? OPCOES_ORDEM.find((o) => o.campo === ordemCol.campo)?.label : null;
              const atrasadasCol = todas.filter((t) => t.prazo && diasAte(t.prazo) < 0 && statusMap.get(t.status)?.tipo !== "concluido").length;
              const tempoCol = todas.reduce((s, t) => s + (tempoPorTarefa.get(t.id_tarefa) ?? 0), 0);
              // v348: limite de cartões da coluna (WIP), só agrupando por status.
              const colStatus = quadroAgrupar === "status" ? statusMap.get(col.slug) : undefined;
              const wip = colStatus ? estadoWip(colStatus, contarWip(todas, col.slug, responsaveisDe), nomeDoEmail) : null;
              return (
                <div
                  key={col.slug}
                  data-coluna={col.slug}
                  onDragOver={(e) => {
                    if (colArrastando) {
                      // Arrastando uma COLUNA: a metade em que o mouse está diz se ela entra antes ou depois desta.
                      if (!podeMoverColunas || !colunaReal(col.slug)) return;
                      e.preventDefault();
                      const r = e.currentTarget.getBoundingClientRect();
                      const depois = e.clientX > r.left + r.width / 2;
                      setColAlvo((a) => (a?.slug === col.slug && a.depois === depois ? a : { slug: col.slug, depois }));
                      return;
                    }
                    if (dragId) { e.preventDefault(); setColHover(col.slug); setDropAlvo({ col: col.slug, beforeId: null }); }
                  }}
                  onDragLeave={(e) => { if (dragId && !e.currentTarget.contains(e.relatedTarget as Node)) setColHover((c) => (c === col.slug ? null : c)); }}
                  onDrop={(e) => {
                    if (colArrastando) { e.preventDefault(); soltarColuna(col.slug); return; }
                    soltarGrupo(col.slug);
                  }}
                  /* Altura = o que sobra da tela (alturaColuna, medida no DOM) e a
                     lista de cards rola por dentro — o quadro cabe na tela e as
                     colunas param no rodapé. Sem a medida (1º paint), cai no
                     `min-h` e na altura da coluna mais alta, como antes. */
                  style={alturaColuna ? { height: alturaColuna } : undefined}
                  className={`relative flex min-h-[220px] w-72 shrink-0 flex-col rounded-xl border bg-gray-50/60 p-2.5 transition ${colHover === col.slug ? "border-marca-primary ring-2 ring-marca-primary/20" : "border-gray-200"} ${colArrastando === col.slug ? "opacity-40" : ""}`}
                >
                  {colArrastando && colArrastando !== col.slug && colAlvo?.slug === col.slug && (
                    <span aria-hidden className={`pointer-events-none absolute inset-y-1 w-1 rounded-full bg-marca-primary ${colAlvo.depois ? "-right-2" : "-left-2"}`} />
                  )}
                  <div
                    className={`mb-2 flex items-center justify-between px-1 ${podeMoverColunas && colunaReal(col.slug) ? "cursor-grab active:cursor-grabbing" : ""}`}
                    draggable={podeMoverColunas && colunaReal(col.slug)}
                    onDragStart={(e) => {
                      if (!podeMoverColunas || !colunaReal(col.slug)) return;
                      e.stopPropagation();
                      e.dataTransfer.effectAllowed = "move";
                      // Tipo próprio (não text/plain): soltar fora do quadro, numa caixa de texto, não escreve o slug nela.
                      e.dataTransfer.setData("application/x-gestao-coluna", col.slug);
                      const coluna = e.currentTarget.closest<HTMLElement>("[data-coluna]");
                      if (coluna) e.dataTransfer.setDragImage(coluna, 24, 16);
                      setColArrastando(col.slug);
                    }}
                    onDragEnd={() => { setColArrastando(null); setColAlvo(null); }}
                    title={podeMoverColunas && colunaReal(col.slug) ? "Arraste para mudar a coluna de lugar" : undefined}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      {podeMoverColunas && colunaReal(col.slug) && <GripVertical className="-ml-1 size-3.5 shrink-0 text-gray-300" aria-hidden />}
                      <span className="size-2.5 rounded-full" style={{ background: col.cor }} />
                      <p className="text-sm font-semibold text-gray-700">{col.nome}</p>
                      {quadroAgrupar === "status" && (statusMap.get(col.slug)?.requer_checklist || statusMap.get(col.slug)?.requer_anexo) && (
                        <span title={`Para entrar: ${[statusMap.get(col.slug)?.requer_checklist && "checklist todo marcado", statusMap.get(col.slug)?.requer_anexo && "pelo menos um anexo"].filter(Boolean).join(" e ")}`}>
                          <IconeRequisito className="size-3.5 text-gray-400" />
                        </span>
                      )}
                      <span className="rounded-full bg-gray-200 px-1.5 text-[11px] font-semibold text-gray-600">{temFiltro ? `${lista.length}/${todas.length}` : todas.length}</span>
                      {wip?.texto && (
                        <span title={wip.dica ?? undefined} className={`rounded-full px-1.5 text-[11px] font-semibold ${wip.excedido ? "bg-red-600 text-white" : "bg-white text-gray-500 ring-1 ring-gray-200"}`}>
                          WIP {wip.texto}
                        </span>
                      )}
                      {atrasadasCol > 0 && <span className="rounded-full bg-red-50 px-1.5 text-[11px] font-semibold text-red-600" title="Atrasadas">{atrasadasCol} atras.</span>}
                      {tempoCol > 0 && <span className="inline-flex items-center gap-0.5 text-[11px] text-gray-400" title="Tempo total"><Clock className="size-3" />{formatarDuracao(tempoCol)}</span>}
                      {seguindo && <span title="Você é avisado quando uma tarefa entra nesta coluna"><Bell className="size-3.5 text-marca-primary" /></span>}
                      {ordemCol && rotuloOrdem && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-gray-200 px-1 text-[10px] font-medium text-gray-600" title={`Ordenada por ${rotuloOrdem} (${ordemCol.dir === "asc" ? "crescente" : "decrescente"})`}>
                          <ArrowDownUp className="size-3" /> {rotuloOrdem} {ordemCol.dir === "asc" ? "↑" : "↓"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center">
                      {podeEditar && (
                        <button type="button" onClick={() => novaTarefa(quadroAgrupar === "status" ? col.slug : statusInicialSlug)} className="rounded-md p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700" title="Nova tarefa aqui">
                          <Plus className="size-4" />
                        </button>
                      )}
                      {/* v335: menu "…" da coluna, como no Runrun */}
                      <div className="relative">
                        <button type="button" onClick={() => setMenuCol((m) => (m === col.slug ? null : col.slug))} aria-label={`Opções da coluna ${col.nome}`} aria-expanded={menuCol === col.slug} className="rounded-md p-1 text-gray-400 hover:bg-gray-200 hover:text-gray-700" title="Opções da coluna">
                          <MoreHorizontal className="size-4" />
                        </button>
                        {menuCol === col.slug && (
                          <>
                            <div className="fixed inset-0 z-30" onClick={() => setMenuCol(null)} />
                            <div className="absolute right-0 top-full z-40 mt-1 w-60 rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
                              {quadroAgrupar === "status" && (
                                <button type="button" onClick={() => alternarNotificacao(col.slug, col.nome)} disabled={alternarAviso.isPending} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-60">
                                  {seguindo ? <BellOff className="size-4 text-gray-400" /> : <Bell className="size-4 text-gray-400" />}
                                  {seguindo ? "Desativar notificações" : "Habilitar notificações"}
                                </button>
                              )}
                              <p className={`px-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400 ${quadroAgrupar === "status" ? "mt-1 border-t border-gray-100 pt-2" : "pt-1"}`}>Ordenar por</p>
                              <button type="button" onClick={() => mudarOrdem(col.slug, "manual")} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50">
                                {ordemCol.campo !== "manual" ? <span className="size-3.5" /> : <Check className="size-3.5 text-marca-primary" />} Ordem do quadro
                              </button>
                              {opcoesOrdem.map((o) => {
                                const ativa = ordemCol?.campo === o.campo;
                                return (
                                  <button key={o.campo} type="button" onClick={() => mudarOrdem(col.slug, o.campo)} title={ativa ? "Clique de novo para inverter" : undefined} className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm text-gray-700 hover:bg-gray-50">
                                    {ativa ? <Check className="size-3.5 text-marca-primary" /> : <span className="size-3.5" />}
                                    <span className="flex-1">{o.label}</span>
                                    {ativa && <span className="text-xs text-gray-400">{ordemCol.dir === "asc" ? "↑ crescente" : "↓ decrescente"}</span>}
                                  </button>
                                );
                              })}
                            </div>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="min-h-[40px] flex-1 space-y-2 overflow-y-auto overscroll-contain p-0.5">
                    {(mostrar === "tarefas" ? lista : lista.slice(0, limiteCol[col.slug] ?? LIMITE_COL)).map((t) => (
                      <div key={t.id_tarefa}>
                        {quadroAgrupar === "status" && dropAlvo?.col === col.slug && dropAlvo.beforeId === t.id_tarefa && dragId !== t.id_tarefa && (
                          <div className="mb-2 h-1 rounded-full bg-marca-primary/70" />
                        )}
                        <TarefaCard
                          t={t}
                          statusMap={statusMap}
                          etiquetaCor={etiquetaCor}
                          tempoSeg={tempoPorTarefa.get(t.id_tarefa) ?? 0}
                          anexos={anexosCount.get(t.id_tarefa) ?? 0}
                          campos={campos}
                          sla={slaMap?.get(t.id_tarefa)}
                          onPassar={(dentro) => { if (dentro) hoverRef.current = t.id_tarefa; else if (hoverRef.current === t.id_tarefa) hoverRef.current = null; }}
                          arrastavel={podeEditar && quadroAgrupar !== "etiqueta" && !t.sub_linha}
                          arrastando={dragId === t.id_tarefa}
                          selecionavel={selecaoModo && !t.sub_linha}
                          selecionado={selecionados.has(t.id_tarefa)}
                          onToggleSel={() => toggleSel(t.id_tarefa)}
                          onAbrir={() => abrirItem(t)}
                          empresa={t.id_empresa ? nomesEmpresas?.get(t.id_empresa)?.nome ?? null : null}
                          onDragStart={() => setDragId(t.id_tarefa)}
                          onDragEnd={() => { setDragId(null); setColHover(null); setDropAlvo(null); }}
                          /* Coluna com "Ordenar por": a posição de soltar não vale (a ordem é a escolhida) — só troca de coluna. */
                          onDragOver={(e) => { if (dragId) { e.preventDefault(); e.stopPropagation(); setColHover(col.slug); setDropAlvo({ col: col.slug, beforeId: ordemCol ? null : t.id_tarefa }); } }}
                          onDrop={(e) => { if (colArrastando) return; e.stopPropagation(); soltarGrupo(col.slug, ordemCol ? undefined : t.id_tarefa); }}
                        />
                      </div>
                    ))}
                    {quadroAgrupar === "status" && dropAlvo?.col === col.slug && dropAlvo.beforeId === null && dragId && (
                      <div className="h-1 rounded-full bg-marca-primary/70" />
                    )}
                    {mostrar !== "tarefas" && lista.length > (limiteCol[col.slug] ?? LIMITE_COL) && (
                      <button type="button" onClick={() => setLimiteCol((m) => ({ ...m, [col.slug]: (m[col.slug] ?? LIMITE_COL) + LIMITE_COL }))}
                        className="w-full rounded-lg border border-dashed border-gray-300 py-1.5 text-xs font-medium text-gray-500 hover:border-marca-primary hover:text-marca-primary">
                        Mostrar mais ({lista.length - (limiteCol[col.slug] ?? LIMITE_COL)} restantes)
                      </button>
                    )}
                    {lista.length === 0 && (
                      <div className="rounded-lg border border-dashed border-gray-200 px-2 py-6 text-center text-xs text-gray-300">{todas.length > 0 ? "Nada no filtro" : "Sem tarefas"}</div>
                    )}
                  </div>
                  {/* Criação rápida no pé da coluna (como no Trello). Só quando a coluna diz o que a tarefa
                      nasce sendo: por status ou por prioridade (por responsável/etiqueta, use o "+" do topo). */}
                  {podeEditar && (quadroAgrupar === "status" || quadroAgrupar === "prioridade") && (
                    <NovaTarefaRapida
                      idQuadro={quadro.id_quadro}
                      status={quadroAgrupar === "status" ? col.slug : statusInicialSlug}
                      prioridade={quadroAgrupar === "prioridade" ? (col.slug as PrioridadeTarefa) : undefined}
                      ordem={quadroAgrupar === "status" ? todas.reduce((m, t) => Math.max(m, t.ordem ?? 0), 0) + 1 : undefined}
                    />
                  )}
                </div>
              );
            })}
          </div>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-[var(--esteira-fade)] to-transparent" />
          </div>
        ) : vista === "lista" ? (
          <VistaLista
            tarefas={items.filter(passaFiltro)}
            tarefasQuadro={items}
            statuses={statuses}
            campos={campos}
            agruparPor={agruparPor}
            onAgruparPor={mudarAgrupar}
            podeEditar={podeEditar}
            avisoBarra={avisoSubs}
            onAbrir={abrirItem}
          />
        ) : vista === "calendario" ? (
          <VistaCalendario
            tarefas={calDeOutros ? tarefasCalOutros : items.filter(passaFiltro)}
            statuses={statuses}
            podeEditar={calDeOutros || calendarioPessoal ? (t) => podeEditar && t.id_quadro === quadro.id_quadro : podeEditar}
            concluida={calDeOutros || calendarioPessoal ? concluidaEmQualquerLista : undefined}
            rotulo={undefined}
            inicioSemPrazo={calDeOutros || calendarioPessoal}
            statusDe={calDeOutros || calendarioPessoal ? (t) => (t.id_quadro === quadro.id_quadro ? statusMap.get(t.status) : statusGlobalMap.get(`${t.id_quadro}|${t.status}`)) : undefined}
            onCriarNoDia={podeEditar && !calDeOutros ? novaTarefaNoDia : undefined}
            onAbrir={(t) => { if (t.id_quadro !== quadro.id_quadro) setQuadroId(t.id_quadro); setEditando(t); setModalOpen(true); }}
            onPeriodo={aoPeriodoCal}
            carregando={calDeOutros && buscandoDe}
            nFiltros={contarFiltros(filtros)}
            lateral={
              <LateralCalendario
                calDe={calDe}
                onCalDe={setCalDe}
                eu={user?.email ?? null}
                pessoas={usuariosEmail}
                equipes={equipesVisiveis}
                filtros={filtros}
                onFiltros={setFiltros}
                opcoes={{ statuses, etiquetas: etiquetasCat, pessoas: usuariosEmail, equipes: equipesVisiveis, criadores: criadoresOpcoes, produtos: produtosOpcoes }}
                esconder={calDeOutros ? IGNORAR_CAL_OUTROS : undefined}
                idQuadro={quadro.id_quadro}
                nomeLista={quadro.nome}
              />
            }
          />
        ) : vista === "painel" ? (
          <PainelGestao tarefas={items.filter(passaFiltro)} contagem={itensDaContagem(tarefas, subItens).filter(passaFiltro)} carregandoSubs={!!quadro && !subsQuadro} statuses={statuses} tempoPorTarefa={tempoPorTarefa} />
        ) : (
          <VistaTimeline
            tarefas={items.filter(passaFiltro)}
            statuses={statuses}
            dependencias={dependencias}
            onAbrir={abrirItem}
          />
        )}

        {podeEditar && vista === "quadro" && (
          <p className="mt-3 text-center text-xs text-gray-400">
            {quadroAgrupar === "etiqueta"
              ? "Agrupado por etiqueta — arraste desabilitado neste modo."
              : `Arraste os cards entre as colunas para mudar ${quadroAgrupar === "responsavel" ? "o responsável" : quadroAgrupar === "prioridade" ? "a prioridade" : "o status"}.${podeMoverColunas ? " Arraste o título de uma coluna para mudá-la de lugar." : ""}`}
          </p>
        )}
        </>
        )}
        </div>
      </div>

      {quadro && (
        <TarefaModal
          open={modalOpen}
          onClose={() => { setModalOpen(false); if (mostrar !== "tarefas") qc.invalidateQueries({ queryKey: ["gestao-subtarefas-quadro", quadro.id_quadro] }); }}
          idQuadro={quadro.id_quadro}
          tarefa={editando}
          statusInicial={statusNovo}
          statuses={statuses}
          campos={campos}
          tarefasQuadro={items}
          podeEditar={podeEditar}
          podeComentar={podeComentar}
          etiquetasSugeridas={etiquetasSugeridas}
          inicial={inicialNova}
        />
      )}

      {quadro && slaOpen && (
        <SlaConfigModal open onClose={() => setSlaOpen(false)} idQuadro={quadro.id_quadro} nomeQuadro={quadro.nome} podeEditar={podeEditar} />
      )}

      {quadro && (
        <StatusManagerModal
          open={managerOpen}
          onClose={() => setManagerOpen(false)}
          idQuadro={quadro.id_quadro}
          statuses={statuses}
          podeEditar={podeEditar}
        />
      )}

      {quadro && (
        <CamposManagerModal
          open={camposOpen}
          onClose={() => setCamposOpen(false)}
          idQuadro={quadro.id_quadro}
          campos={campos}
          podeEditar={podeEditar}
          onProdutos={souGestor ? () => { setCamposOpen(false); setProdutosOpen(true); } : undefined}
        />
      )}

      {quadro && (
        <AutomacoesManagerModal
          open={autoOpen}
          onClose={() => setAutoOpen(false)}
          idQuadro={quadro.id_quadro}
          statuses={statuses}
          campos={campos}
          podeEditar={podeEditar}
        />
      )}

      <TempoRelatorioModal open={relatorioOpen} onClose={() => setRelatorioOpen(false)} entries={tempoEntries} />

      {quadro && (
        <EtiquetasManagerModal
          open={etiquetasOpen}
          onClose={() => setEtiquetasOpen(false)}
          idQuadro={quadro.id_quadro}
          etiquetas={etiquetasCat}
          podeEditar={podeEditar}
        />
      )}

      {quadro && (
        <FormulariosManagerModal
          open={formulariosOpen}
          onClose={() => setFormulariosOpen(false)}
          idQuadro={quadro.id_quadro}
          podeEditarOutras={souGestor}
          statuses={statuses}
          etiquetas={etiquetasCat}
          usuarios={usuarios}
          podeEditar={podeEditar}
        />
      )}

      {popAtalho && (
          <AtalhoPopover
            tipo={popAtalho.tipo}
            tarefa={popAtalho.t}
            x={popAtalho.x}
            y={popAtalho.y}
            etiquetas={etiquetasCat}
            onFechar={() => setPopAtalho(null)}
            onPrazo={(iso) => {
              const t = popAtalho.t;
              setPopAtalho(null);
              salvar.mutate({ id_tarefa: t.id_tarefa, id_quadro: t.id_quadro, prazo: iso }, { onSuccess: () => toast.success(iso ? "Prazo mudado" : "Prazo tirado") });
            }}
            onEtiquetas={(lista) => {
              const t = popAtalho.t;
              salvar.mutate({ id_tarefa: t.id_tarefa, id_quadro: t.id_quadro, etiquetas: lista });
            }}
          />
      )}
      <AtalhosAjuda open={ajudaAtalhos} onClose={() => setAjudaAtalhos(false)} />

      {quadro && (
        <ModelosManagerModal
          open={modelosOpen}
          onClose={() => setModelosOpen(false)}
          idQuadro={quadro.id_quadro}
          podeEditar={podeEditar}
        />
      )}

      {quadro && (
        <CalendarioModal
          open={calendarioOpen}
          onClose={() => setCalendarioOpen(false)}
          quadro={quadro}
          podeEditar={podeEditar}
        />
      )}

      <MembrosModal open={membrosOpen} onClose={() => setMembrosOpen(false)} quadroFoco={membrosFoco} abaInicial={membrosAba} />
      <PedirAcessoDialog open={!!pedirAcesso} onClose={() => setPedirAcesso(null)} idQuadroInicial={pedirAcesso?.idQuadro ?? null} />
      {linkSemAcesso && (
        <div className="fixed bottom-4 left-1/2 z-40 flex max-w-[92vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-white px-4 py-3 text-sm shadow-lg print:hidden">
          <span className="text-gray-700">Você não tem acesso à lista deste link.</span>
          <button type="button" onClick={() => { setPedirAcesso({ idQuadro: quadroDoLink }); setQuadroDoLink(null); }} className="rounded-md bg-marca-primary px-3 py-1.5 font-semibold text-white hover:bg-marca-accent">Pedir acesso</button>
          <button type="button" onClick={() => setQuadroDoLink(null)} className="rounded-md px-2 py-1.5 text-gray-500 hover:bg-gray-100">Fechar</button>
        </div>
      )}
      {souGestor && (
        <CompartilharModal
          open={!!compartilhar}
          onClose={() => setCompartilhar(null)}
          recurso={compartilhar}
          onAbrirCompleto={() => { setMembrosFoco(compartilhar?.tipo === "list" ? compartilhar.id : null); setCompartilhar(null); setMembrosOpen(true); }}
        />
      )}
      {souGestor && <ProdutosModal open={produtosOpen} onClose={() => setProdutosOpen(false)} />}
      <LixeiraModal open={lixeiraOpen} onClose={() => setLixeiraOpen(false)}
        onAbrirQuadro={(id) => { setQuadroId(id); setInboxView(false); setMeuEspacoView(false); setColabView(false); setAgendaView(false); }} />

      {selecaoModo && selecionados.size > 0 && (
        <BarraAcoesMassa
          count={selecionados.size}
          idQuadro={quadro?.id_quadro}
          ids={[...selecionados]}
          statuses={statuses}
          usuarios={usuarios}
          etiquetas={etiquetasCat}
          onStatus={(slug) => aplicarMassa({ status: slug })}
          onResponsavel={responsavelMassa}
          onPrioridade={(p) => aplicarMassa({ prioridade: p as PrioridadeTarefa })}
          onEtiqueta={aplicarEtiquetaMassa}
          onExcluir={excluirMassa}
          onCancelar={limparSel}
        />
      )}

      <ConfirmHost />
    </div>
  );
}
