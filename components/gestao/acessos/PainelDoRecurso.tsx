"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { ChevronDown, ChevronRight, Folder, Globe, LayoutGrid, List, Lock, ShieldCheck, Trash2, UserPlus, UserRound, Users } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import AvatarPessoa from "@/components/gestao/AvatarPessoa";
import SeletorNivel from "@/components/gestao/SeletorNivel";
import AbaEfetivo from "@/components/gestao/acessos/AbaEfetivo";
import BuscaUnica, { type OpcaoBusca } from "@/components/gestao/acessos/BuscaUnica";
import type { DadosAcessos } from "@/components/gestao/acessos/useDadosAcessos";
import type { Passo } from "@/components/gestao/acessos/useGravarAcessos";
import { passosTirarDiretos } from "@/components/gestao/acessos/diretosQueLimitam";
import { cadeiaDoRecurso, equipesDoRecurso, listasCobertas, pessoasDoRecurso, rotuloHeranca, ROTULO_TIPO, type TipoRecurso } from "@/lib/gestao/acessos";
import { ROTULO_PAPEL, rotuloNivel, type GestaoNivel } from "@/lib/gestao/niveis";
import { cn } from "@/lib/utils";

const ICONE: Record<TipoRecurso, typeof List> = { space: LayoutGrid, folder: Folder, list: List };
const inputCls = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-marca-primary focus:outline-none";

/**
 * O que um lugar (lista, pasta ou espaço) tem de acesso — quem pode ver, equipes com acesso e de onde vem, adicionar
 * pessoa, quem acessa de fato (lista) ou as listas cobertas (espaço/pasta). Nasceu no Compartilhar (Etapa 1 de Membros e
 * acessos, 0.3.351; pedido do usuário em 01/12/2026, inspirado no Share do ClickUp e nos membros do quadro do Trello) e
 * foi separado na 0.3.358 para a aba "Por espaço e lista" de Membros e acessos usar o mesmo painel.
 * 0.3.359 (pedido do usuário em 03/12/2026: "quero dar acesso independente da pessoa estar em uma equipe ou não"): volta o
 * acesso DIRETO à pessoa (o banco nunca deixou de ter: gestao_alterar_acesso, com histórico). Para não repetir o problema
 * que tirou o botão na 0.3.910 (acesso direto escondido segurando quem saía da equipe), as pessoas com acesso direto
 * ficam numa seção própria, com a origem e o botão de tirar. As gravações são as mesmas RPCs logadas de Membros e acessos.
 */
export default function PainelDoRecurso({
  d,
  recurso,
  pedirMotivo,
  executar,
  gravando,
  onAbrirCompleto,
}: {
  d: DadosAcessos;
  recurso: { tipo: TipoRecurso; id: string };
  pedirMotivo: (titulo: string, resumo?: string) => Promise<string | null>;
  executar: (passos: Passo[], motivo: string, sucesso: string) => Promise<boolean>;
  gravando: boolean;
  /** Abre o modal completo de Membros e acessos (só no Compartilhar). */
  onAbrirCompleto?: () => void;
}) {
  const [aberta, setAberta] = useState<string | null>(null);
  const [novaEquipe, setNovaEquipe] = useState("");
  const [pessoa, setPessoa] = useState("");
  const [equipeDaPessoa, setEquipeDaPessoa] = useState("");
  const [nivelPessoa, setNivelPessoa] = useState<GestaoNivel>("edit_all");
  // 0.3.359: decisão do usuário — "Só neste lugar" vem marcado; "Numa equipe" fica a um clique.
  const [modoAdd, setModoAdd] = useState<"lugar" | "equipe">("lugar");

  const { tipo, id } = recurso;
  const cadeia = useMemo(() => cadeiaDoRecurso(d.arvore, tipo, id), [d.arvore, tipo, id]);
  const caminho = [...cadeia].reverse().map((r) => r.nome).join(" › ");
  const equipes = useMemo(() => equipesDoRecurso(d.arvore, tipo, id, d.acessos), [d.arvore, d.acessos, tipo, id]);
  const diretas = useMemo(() => pessoasDoRecurso(d.arvore, tipo, id, d.acessos), [d.arvore, d.acessos, tipo, id]);
  const cobertas = useMemo(() => (tipo !== "list" ? listasCobertas(d.arvore, tipo, id) : []), [d.arvore, tipo, id]);
  // 0.3.364 (v388): quem vê tudo na Gestão são os gestores dela (dono/administradores), não o perfil Admin do painel.
  const admins = useMemo(() => d.usuarios.filter((u) => ["owner", "admin"].includes(d.papelPorEmail.get(u.email.toLowerCase()) ?? "")), [d.usuarios, d.papelPorEmail]);
  const equipeMembros = d.equipeMembros;
  const membrosPorEquipe = useMemo(() => {
    const m = new Map<string, typeof equipeMembros>();
    for (const x of equipeMembros) m.set(x.id_equipe, [...(m.get(x.id_equipe) ?? []), x]);
    return m;
  }, [equipeMembros]);
  const comAcesso = new Set(equipes.map((e) => e.id_equipe));
  const equipesParaDar = d.equipes.filter((e) => e.ativo && !comAcesso.has(e.id));
  const equipesComAcessoAtivas = equipes.filter((e) => d.equipes.find((x) => x.id === e.id_equipe)?.ativo);
  const opcoesPessoa = useMemo<OpcaoBusca[]>(
    () =>
      d.usuarios.map((u) => ({
        id: u.email,
        titulo: u.nome,
        sub: u.email,
        marca: ["owner", "admin"].includes(d.papelPorEmail.get(u.email.toLowerCase()) ?? "") ? "gestor" : !d.membrosAtivos.has(u.email.toLowerCase()) ? "fora da Gestão" : undefined,
        marcaCls: ["owner", "admin"].includes(d.papelPorEmail.get(u.email.toLowerCase()) ?? "") ? "bg-marca-light text-marca-primary" : "bg-gray-100 text-gray-500",
      })),
    [d.usuarios, d.membrosAtivos, d.papelPorEmail],
  );
  const Icone = ICONE[tipo];
  const nomeRecurso = cadeia[0]?.nome ?? id;

  // v383 (0.3.354, Etapa 4a): privada ou aberta para toda a Gestão (lista e espaço; pasta não tem).
  const qc = useQueryClient();
  const espacoDaCadeia = cadeia.find((r) => r.tipo === "space");
  const aberto = useQuery({
    queryKey: ["gestao-acessos", "aberto", tipo, id],
    enabled: tipo !== "folder",
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const proprio =
        tipo === "list"
          ? await sb.from("gestao_quadros").select("aberta_nivel" as "*").eq("id_quadro", id).maybeSingle()
          : await sb.from("gestao_espacos").select("aberta_nivel" as "*").eq("id", id).maybeSingle();
      if (proprio.error) throw proprio.error;
      let doEspaco: GestaoNivel | null = null;
      if (tipo === "list" && espacoDaCadeia) {
        const e = await sb.from("gestao_espacos").select("aberta_nivel" as "*").eq("id", espacoDaCadeia.id).maybeSingle();
        if (!e.error) doEspaco = ((e.data as { aberta_nivel?: GestaoNivel | null } | null)?.aberta_nivel ?? null);
      }
      return { nivel: ((proprio.data as { aberta_nivel?: GestaoNivel | null } | null)?.aberta_nivel ?? null), doEspaco };
    },
  });
  const [salvandoAberto, setSalvandoAberto] = useState(false);
  async function definirAberto(nivel: GestaoNivel | null) {
    if (tipo === "folder") return;
    const motivo = await pedirMotivo(
      nivel ? "Abrir para toda a Gestão" : "Deixar privada",
      nivel
        ? `${caminho}: todo membro da Gestão passa a ver as tarefas como ${rotuloNivel(nivel)}. Quem tem acesso maior por equipe continua com o maior.`
        : `${caminho}: volta a ser só de quem recebeu acesso.`,
    );
    if (!motivo) return;
    setSalvandoAberto(true);
    try {
      const sb = createSupabaseBrowserClient() as unknown as { rpc: (fn: string, a: Record<string, unknown>) => Promise<{ error: { message: string } | null }> };
      const { error } = await sb.rpc("gestao_definir_aberto", { p_recurso_tipo: tipo, p_recurso_id: id, p_nivel: nivel, p_motivo: motivo });
      if (error) { toast.error(error.message); return; }
      toast.success(nivel ? `${nomeRecurso} aberta para toda a Gestão` : `${nomeRecurso} privada`);
      for (const k of ["gestao-acessos", "gestao-quadros", "gestao-espacos", "gestao-equipe-da-lista", "gestao-meu-nivel"]) qc.invalidateQueries({ queryKey: [k] });
    } finally {
      setSalvandoAberto(false);
    }
  }
  const nivelAberto = aberto.data?.nivel ?? null;

  async function darAcessoEquipe() {
    if (!novaEquipe) return;
    const nome = d.nomeEquipe.get(novaEquipe) ?? "a equipe";
    const motivo = await pedirMotivo("Dar acesso à equipe", `${nome} passa a acessar ${caminho} (cada pessoa no nível dela).`);
    if (!motivo) return;
    // Igual à aba Equipes (v366): a concessão da equipe vai como "Completo"; quem limita é o nível de cada membro.
    if (await executar([{ op: "equipe", id_equipe: novaEquipe, tipo, id, nivel: "full" }], motivo, `${nome} com acesso a ${nomeRecurso}`)) setNovaEquipe("");
  }

  async function tirarEquipe(idEquipe: string) {
    const nome = d.nomeEquipe.get(idEquipe) ?? "a equipe";
    const motivo = await pedirMotivo("Tirar o acesso da equipe", `${nome} deixa de acessar ${caminho} (por esta concessão).`);
    if (!motivo) return;
    await executar([{ op: "equipe", id_equipe: idEquipe, tipo, id, nivel: null }], motivo, `${nome} sem acesso a ${nomeRecurso}`);
  }

  async function adicionarPessoa() {
    if (!pessoa || !equipeDaPessoa) return;
    const nomeEq = d.nomeEquipe.get(equipeDaPessoa) ?? "a equipe";
    // Entrar na equipe não pede motivo no banco (como na aba Equipes); o nível diferente de Completo é um passo a mais.
    // 0.3.367: acesso direto que ficaria mandando sobre o da equipe → pergunta se tira.
    const tirarDiretos = await passosTirarDiretos({ arvore: d.arvore, idEquipe: equipeDaPessoa, nomeEquipe: nomeEq, emails: [pessoa], grants: d.acessos, nomeDe: (e) => d.nomePorEmail.get(e.toLowerCase()) ?? e });
    const passos: Passo[] = [
      ...tirarDiretos,
      { op: "entrar_equipe", id_equipe: equipeDaPessoa, email: pessoa, papel: "membro" },
      ...(nivelPessoa !== "full" ? [{ op: "nivel_membro" as const, id_equipe: equipeDaPessoa, email: pessoa, nivel: nivelPessoa }] : []),
    ];
    const nome = d.nomePorEmail.get(pessoa.toLowerCase()) ?? pessoa;
    if (await executar(passos, "entrada na equipe", `${nome} entrou na equipe ${nomeEq} — ${rotuloNivel(nivelPessoa)}`)) {
      setPessoa("");
    }
  }

  // ── 0.3.359: acesso direto à pessoa ──
  const nomeDe = (email: string) => d.nomePorEmail.get(email.toLowerCase()) ?? email;
  const jaDiretoAqui = !!pessoa && diretas.some((p) => p.aqui && p.email === pessoa.toLowerCase());

  async function darAcessoDireto() {
    if (!pessoa) return;
    const nome = nomeDe(pessoa);
    const motivo = await pedirMotivo("Dar acesso à pessoa", `${nome} passa a acessar ${caminho} como ${rotuloNivel(nivelPessoa)}, sem precisar de equipe.`);
    if (!motivo) return;
    // Quem ainda não está ativo na Gestão entra nela (0.3.364: inclusive o perfil Admin, que não vê mais tudo na Gestão).
    const foraDaGestao = !d.membrosAtivos.has(pessoa.toLowerCase());
    const passos: Passo[] = [
      ...(foraDaGestao ? [{ op: "membro" as const, email: pessoa }] : []),
      { op: "pessoa", email: pessoa, tipo, id, nivel: nivelPessoa },
    ];
    if (await executar(passos, motivo, `${nome} com acesso a ${nomeRecurso} — ${rotuloNivel(nivelPessoa)}`)) setPessoa("");
  }

  async function mudarNivelDireto(email: string, nivel: GestaoNivel) {
    const motivo = await pedirMotivo("Mudar o papel", `${nomeDe(email)} em ${caminho}: ${rotuloNivel(nivel)}.`);
    if (!motivo) return;
    await executar([{ op: "pessoa", email, tipo, id, nivel }], motivo, `${nomeDe(email)} — ${rotuloNivel(nivel)} em ${nomeRecurso}`);
  }

  async function tirarDireto(email: string) {
    const motivo = await pedirMotivo("Tirar o acesso direto", `${nomeDe(email)} deixa de acessar ${caminho} por este acesso direto (o que vem das equipes continua).`);
    if (!motivo) return;
    await executar([{ op: "pessoa", email, tipo, id, nivel: null }], motivo, `${nomeDe(email)} sem o acesso direto a ${nomeRecurso}`);
  }

  const jaNaEquipe = !!pessoa && !!equipeDaPessoa && (membrosPorEquipe.get(equipeDaPessoa) ?? []).some((m) => m.usuario_email.toLowerCase() === pessoa.toLowerCase());

  return (
        <div className="space-y-4">
          <div className="flex items-center gap-2 rounded-lg bg-gray-50 px-3 py-2">
            <Icone className="size-4 shrink-0 text-marca-primary" />
            <p className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800" title={caminho}>{caminho}</p>
            {cadeia.length > 1 && (
              <span className="shrink-0 text-[11px] text-gray-500">o acesso dado {cadeia.slice(1).map((r) => (r.tipo === "space" ? `no espaço ${r.nome}` : `na pasta ${r.nome}`)).join(" ou ")} também vale aqui</span>
            )}
          </div>

          {/* 0) Quem pode ver (v383) */}
          {tipo === "folder" ? (
            <p className="rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-500">Pasta não tem &quot;aberta para toda a Gestão&quot;: abra o espaço inteiro ou cada lista.</p>
          ) : (
            <section className="rounded-lg border border-gray-200 p-3">
              <p className="mb-2 text-xs font-semibold text-gray-700">Quem pode ver</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={salvandoAberto || aberto.isLoading || !nivelAberto}
                  onClick={() => definirAberto(null)}
                  className={cn("inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-sm", !nivelAberto ? "border-marca-primary bg-marca-light font-semibold text-marca-primary" : "border-gray-200 text-gray-600 hover:bg-gray-50")}
                >
                  <Lock className="size-4" /> Privada
                </button>
                <span className="text-xs text-gray-400">ou aberta para toda a Gestão como</span>
                {(["view_all", "comment_all", "edit_all"] as GestaoNivel[]).map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={salvandoAberto || aberto.isLoading || nivelAberto === n}
                    onClick={() => definirAberto(n)}
                    className={cn("inline-flex items-center gap-1 rounded-md border px-2.5 py-1.5 text-sm", nivelAberto === n ? "border-emerald-500 bg-emerald-50 font-semibold text-emerald-800" : "border-gray-200 text-gray-600 hover:bg-gray-50")}
                  >
                    <Globe className="size-4" /> {ROTULO_PAPEL[n === "view_all" ? "leitor" : n === "comment_all" ? "comentarista" : "editor"]}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[11px] text-gray-500">
                {nivelAberto
                  ? `Todo membro da Gestão vê as tarefas como ${rotuloNivel(nivelAberto)}. Quem tem acesso maior por equipe fica com o maior.`
                  : "Só quem recebeu acesso (pelas equipes abaixo) e os administradores."}
                {tipo === "space" && " Vale para todas as listas do espaço."}
                {tipo === "list" && aberto.data?.doEspaco && !nivelAberto && ` O espaço ${espacoDaCadeia?.nome} está aberto (${rotuloNivel(aberto.data.doEspaco)}), e isso vale aqui também.`}
              </p>
            </section>
          )}

          {/* 1) Equipes */}
          <section className="rounded-lg border border-gray-200">
            <div className="flex items-center justify-between border-b border-gray-100 bg-gray-50/70 px-3 py-1.5">
              <p className="text-xs font-semibold text-gray-700">Equipes com acesso ({equipes.length})</p>
            </div>
            <div className="space-y-1 p-2">
              {equipes.length === 0 && <p className="px-1 py-2 text-xs text-gray-400">Nenhuma equipe tem acesso. Só os gestores da Gestão veem.</p>}
              {equipes.map((e) => {
                const eq = d.equipes.find((x) => x.id === e.id_equipe);
                const membros = membrosPorEquipe.get(e.id_equipe) ?? [];
                const expandida = aberta === e.id_equipe;
                return (
                  <div key={e.id_equipe} className={cn("rounded-md border border-gray-100", eq && !eq.ativo && "opacity-60")}>
                    <div className="flex items-center gap-2 px-2 py-1.5">
                      <button type="button" onClick={() => setAberta(expandida ? null : e.id_equipe)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={expandida}>
                        {expandida ? <ChevronDown className="size-3.5 text-gray-400" /> : <ChevronRight className="size-3.5 text-gray-400" />}
                        <Users className="size-4 shrink-0 text-marca-primary" />
                        <span className="truncate text-sm font-medium text-gray-800">{d.nomeEquipe.get(e.id_equipe) ?? "Equipe"}</span>
                        <span className="text-[11px] text-gray-400">{membros.length} pessoa(s)</span>
                        {eq && !eq.ativo && <span className="text-[10px] text-gray-400">(inativa)</span>}
                      </button>
                      <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium", e.aqui ? "bg-marca-light text-marca-primary" : "bg-gray-100 text-gray-600")}>
                        {e.aqui ? `dada nesta ${ROTULO_TIPO[tipo].toLowerCase()}` : rotuloHeranca(e.de)}
                      </span>
                      {e.aqui ? (
                        <button type="button" disabled={gravando} title="Tirar o acesso desta equipe" onClick={() => tirarEquipe(e.id_equipe)} className="flex size-7 shrink-0 items-center justify-center rounded-md text-gray-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40">
                          <Trash2 className="size-4" />
                        </button>
                      ) : (
                        <span className="size-7 shrink-0" title={`Para tirar, mude no ${e.de.tipo === "space" ? "espaço" : "pasta"} ${e.de.nome}`} />
                      )}
                    </div>
                    {expandida && (
                      <div className="space-y-0.5 border-t border-gray-100 px-2 py-1.5">
                        {membros.length === 0 && <p className="text-[11px] text-gray-400">Equipe sem pessoas.</p>}
                        {membros.map((m) => {
                          const nome = d.nomePorEmail.get(m.usuario_email.toLowerCase()) ?? m.usuario_email;
                          return (
                            <div key={m.id} className="flex items-center gap-2 py-0.5">
                              <AvatarPessoa nome={nome} className="size-6 text-[9px]" />
                              <span className="min-w-0 flex-1 truncate text-xs text-gray-700">{nome}{m.papel === "supervisor" && <span className="ml-1 text-[10px] text-gray-400">supervisor</span>}</span>
                              <span className="shrink-0 text-[11px] text-gray-500">{rotuloNivel(m.nivel ?? "full")}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-gray-300 p-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-gray-500">Dar acesso a uma equipe</span>
                <select value={novaEquipe} onChange={(e) => setNovaEquipe(e.target.value)} className={`${inputCls} min-w-[12rem] flex-1`} aria-label="Equipe">
                  <option value="">{equipesParaDar.length ? "Escolha a equipe…" : "Todas as equipes ativas já têm acesso"}</option>
                  {equipesParaDar.map((e) => (
                    <option key={e.id} value={e.id}>{e.nome}</option>
                  ))}
                </select>
                <button type="button" onClick={darAcessoEquipe} disabled={!novaEquipe || gravando} className="rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
                  Dar acesso
                </button>
              </div>
            </div>
          </section>

          {/* 1b) Pessoas com acesso direto (0.3.359) */}
          <section className="rounded-lg border border-gray-200">
            <div className="border-b border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs font-semibold text-gray-700">Pessoas com acesso direto ({diretas.length})</div>
            <div className="space-y-1 p-2">
              {diretas.length === 0 && <p className="px-1 py-1 text-xs text-gray-400">Ninguém tem acesso direto aqui: o acesso vem só das equipes.</p>}
              {diretas.map((p) => (
                <div key={p.email} className="flex flex-wrap items-center gap-2 rounded-md border border-gray-100 px-2 py-1.5">
                  <AvatarPessoa nome={nomeDe(p.email)} className="size-6 text-[9px]" />
                  <span className="min-w-[10rem] flex-1 truncate text-sm text-gray-800" title={p.email}>{nomeDe(p.email)}</span>
                  {p.aqui ? (
                    <SeletorNivel value={(p.grant.nivel ?? "view_all") as GestaoNivel} onChange={(n) => mudarNivelDireto(p.email, n)} className={`${inputCls} w-[13rem] max-w-full py-1 text-xs`} title="Papel da pessoa neste lugar" />
                  ) : (
                    <span className="shrink-0 text-[11px] text-gray-500">{rotuloNivel((p.grant.nivel ?? "view_all") as GestaoNivel)}</span>
                  )}
                  <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium", p.aqui ? "bg-marca-light text-marca-primary" : "bg-gray-100 text-gray-600")}>
                    {p.aqui ? `dado nesta ${ROTULO_TIPO[tipo].toLowerCase()}` : rotuloHeranca(p.de)}
                  </span>
                  {p.aqui ? (
                    <button type="button" disabled={gravando} title="Tirar o acesso direto" onClick={() => tirarDireto(p.email)} className="flex size-7 shrink-0 items-center justify-center rounded-md text-gray-300 hover:bg-red-50 hover:text-red-600 disabled:opacity-40">
                      <Trash2 className="size-4" />
                    </button>
                  ) : (
                    <span className="size-7 shrink-0" title={`Para tirar, mude no ${p.de.tipo === "space" ? "espaço" : "pasta"} ${p.de.nome}`} />
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* 2) Pôr uma pessoa */}
          <section className="rounded-lg border border-gray-200">
            <div className="border-b border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs font-semibold text-gray-700">Adicionar pessoa</div>
            <div className="space-y-2 p-2">
              <div className="inline-flex rounded-md border border-gray-200 p-0.5 text-xs">
                {([["lugar", tipo === "space" ? "Só neste espaço" : tipo === "folder" ? "Só nesta pasta" : "Só nesta lista"], ["equipe", "Numa equipe"]] as const).map(([m, rot]) => (
                  <button key={m} type="button" onClick={() => setModoAdd(m)} className={cn("inline-flex items-center gap-1 rounded px-2.5 py-1 font-medium", modoAdd === m ? "bg-marca-primary text-white" : "text-gray-600 hover:bg-gray-50")}>
                    {m === "lugar" ? <UserRound className="size-3.5" /> : <Users className="size-3.5" />} {rot}
                  </button>
                ))}
              </div>
              {modoAdd === "lugar" ? (
                <>
                  <BuscaUnica opcoes={opcoesPessoa} value={pessoa} onChange={setPessoa} placeholder="Buscar pessoa por nome ou e-mail…" />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-500">com o papel</span>
                    <SeletorNivel value={nivelPessoa} onChange={setNivelPessoa} className={`${inputCls} w-[15.5rem] max-w-full`} title={`Papel da pessoa em ${nomeRecurso}`} />
                    <button type="button" onClick={darAcessoDireto} disabled={!pessoa || jaDiretoAqui || gravando} className="ml-auto inline-flex items-center gap-1 rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
                      <UserPlus className="size-4" /> Dar acesso
                    </button>
                  </div>
                  {jaDiretoAqui && <p className="text-[11px] text-amber-700">Esta pessoa já tem acesso direto aqui: mude o papel na lista acima.</p>}
                  <p className="text-[11px] text-gray-400">
                    A pessoa acessa só {tipo === "list" ? "esta lista" : tipo === "folder" ? "esta pasta e as listas dela" : "este espaço e as listas dele"}, sem entrar em equipe. Quem ainda não é da Gestão entra nela.
                  </p>
                </>
              ) : equipesComAcessoAtivas.length === 0 ? (
                <p className="text-xs text-gray-500">Nenhuma equipe tem acesso aqui ainda: dê acesso a uma equipe acima, ou use &quot;Só neste lugar&quot;.</p>
              ) : (
                <>
                  <BuscaUnica opcoes={opcoesPessoa} value={pessoa} onChange={setPessoa} placeholder="Buscar pessoa por nome ou e-mail…" />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-gray-500">na equipe</span>
                    <select value={equipeDaPessoa} onChange={(e) => setEquipeDaPessoa(e.target.value)} className={inputCls} aria-label="Equipe da pessoa">
                      <option value="">Escolha…</option>
                      {equipesComAcessoAtivas.map((e) => (
                        <option key={e.id_equipe} value={e.id_equipe}>{d.nomeEquipe.get(e.id_equipe)}</option>
                      ))}
                    </select>
                    <span className="text-xs text-gray-500">com o nível</span>
                    <SeletorNivel value={nivelPessoa} onChange={setNivelPessoa} className={`${inputCls} w-[15.5rem] max-w-full`} title="Vale para todos os acessos da equipe" />
                    <button type="button" onClick={adicionarPessoa} disabled={!pessoa || !equipeDaPessoa || jaNaEquipe || gravando} className="ml-auto inline-flex items-center gap-1 rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50">
                      <UserPlus className="size-4" /> Adicionar
                    </button>
                  </div>
                  {jaNaEquipe && <p className="text-[11px] text-amber-700">Esta pessoa já está nessa equipe.</p>}
                  <p className="text-[11px] text-gray-400">A pessoa entra na equipe e ganha todos os acessos dela, não só este.</p>
                </>
              )}
            </div>
          </section>

          {/* 3) Quem acessa de fato (lista) / listas cobertas (espaço, pasta) */}
          {tipo === "list" ? (
            <section className="rounded-lg border border-gray-200">
              <div className="border-b border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs font-semibold text-gray-700">Quem acessa esta lista, pessoa por pessoa</div>
              <div className="p-2">
                <AbaEfetivo d={d} modo="lista" quadroInicial={id} quadroFixo pedirMotivo={pedirMotivo} executar={executar} gravando={gravando} />
              </div>
            </section>
          ) : (
            <section className="rounded-lg border border-gray-200">
              <div className="border-b border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs font-semibold text-gray-700">
                Listas que recebem este acesso ({cobertas.length})
              </div>
              <div className="flex flex-wrap gap-1 p-2">
                {cobertas.length === 0 && <p className="text-xs text-gray-400">Nenhuma lista aqui ainda.</p>}
                {cobertas.map((l) => (
                  <span key={l.id} className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] text-gray-700">
                    <List className="size-3" /> {l.nome}
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* 4) Administradores */}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
            <ShieldCheck className="size-3.5" /> Gestores da Gestão veem tudo, sem precisar de acesso:
            <span className="flex -space-x-1.5">
              {admins.slice(0, 8).map((a) => (
                <span key={a.email} title={a.nome}><AvatarPessoa nome={a.nome} className="size-6 text-[9px] ring-2 ring-white" /></span>
              ))}
            </span>
            {admins.length > 8 && <span>+{admins.length - 8}</span>}
            {onAbrirCompleto && (
              <button type="button" onClick={onAbrirCompleto} className="ml-auto text-xs font-medium text-marca-primary hover:underline">
                Abrir Membros e acessos
              </button>
            )}
          </div>
        </div>
  );
}
