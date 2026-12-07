"use client";

import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Plus, Trash2, Users } from "lucide-react";
import { confirmar } from "@/components/ui/confirm";
import MultiChipInput from "@/components/ui/MultiChipInput";
import SeletorNivel from "@/components/gestao/SeletorNivel";
import { useExcluirPerfil, useGestaoUnidades, usePerfisAcesso, useSalvarPerfil } from "@/lib/hooks/useGestaoAcesso";
import { rotuloNivel } from "@/lib/gestao/niveis";
import type { EquipeDoPerfil, PapelEquipe, PerfilAcesso } from "@/lib/gestao/perfis";
import type { DadosAcessos } from "./useDadosAcessos";

const inputCls = "rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm focus:border-marca-primary focus:outline-none";
const VAZIO: Omit<PerfilAcesso, "id"> = { nome: "", descricao: null, equipes: [], unidades: null, cargos: [] };

/**
 * Perfis de acesso (Etapa 3 de Membros e acessos, 0.3.353, banco v382; como os esquemas de permissão do Jira): um modelo
 * com nome — as equipes (papel e nível em cada uma) e as unidades — que se aplica a quem chega em 1 clique, na aba Por
 * pessoa. Os cargos/funções do cadastro servem para sugerir o perfil certo. Aplicar só acrescenta: não tira a pessoa de
 * nenhuma equipe. Mudar o perfil depois não muda quem já recebeu.
 */
export default function AbaPerfis({ d }: { d: DadosAcessos }) {
  const { data: perfis = [], isLoading } = usePerfisAcesso(true);
  const { data: unidades = [] } = useGestaoUnidades();
  const salvar = useSalvarPerfil();
  const excluir = useExcluirPerfil();
  const [sel, setSel] = useState<string | "novo" | null>(null);
  const [form, setForm] = useState<Omit<PerfilAcesso, "id"> & { id?: string }>(VAZIO);
  const [equipeNova, setEquipeNova] = useState("");

  const atual = perfis.find((p) => p.id === sel) ?? null;
  useEffect(() => {
    if (sel === "novo") setForm(VAZIO);
    else if (atual) setForm(atual);
  }, [sel, atual]);

  const cargosConhecidos = useMemo(
    () => [...new Set(d.usuarios.flatMap((u) => [u.cargo, u.funcao]).map((x) => (x ?? "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")),
    [d.usuarios],
  );
  const naoUsadas = d.equipes.filter((e) => e.ativo && !form.equipes.some((q) => q.id_equipe === e.id));
  const mudarEquipe = (i: number, patch: Partial<EquipeDoPerfil>) =>
    setForm((f) => ({ ...f, equipes: f.equipes.map((q, j) => (j === i ? { ...q, ...patch } : q)) }));
  const valido = form.nome.trim().length >= 2 && form.equipes.length > 0;

  async function gravar() {
    if (!valido) return;
    const id = await salvar.mutateAsync(form.id ? (form as PerfilAcesso) : form);
    setSel(id);
  }

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[200px_1fr]">
      <div className="space-y-1">
        <button type="button" onClick={() => setSel("novo")} className="flex w-full items-center gap-1.5 rounded-md border border-dashed border-marca-primary/50 px-2 py-1.5 text-sm font-medium text-marca-primary hover:bg-marca-light">
          <Plus className="size-4" /> Novo perfil
        </button>
        <div className="max-h-[26rem] space-y-0.5 overflow-auto">
          {perfis.map((p) => (
            <button key={p.id} type="button" onClick={() => setSel(p.id)} className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${sel === p.id ? "bg-marca-light text-marca-primary" : "text-gray-700 hover:bg-gray-50"}`}>
              <BadgeCheck className="size-4 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{p.nome}</span>
              <span className="text-[11px] text-gray-400">{p.equipes.length}</span>
            </button>
          ))}
          {!isLoading && perfis.length === 0 && <p className="px-2 py-3 text-xs text-gray-400">Nenhum perfil ainda.</p>}
        </div>
      </div>

      {!sel ? (
        <div className="rounded-lg border border-dashed border-gray-200 p-6 text-center text-sm text-gray-400">
          Um perfil reúne as equipes (com o papel em cada uma) de uma função — por exemplo, &quot;Departamento
          Fiscal&quot;. Na aba Por pessoa, quem chega recebe o perfil em 1 clique.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block text-xs text-gray-600">
              Nome do perfil
              <input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Departamento Fiscal" className={`${inputCls} mt-1 w-full`} />
            </label>
            <label className="block text-xs text-gray-600">
              Descrição (opcional)
              <input value={form.descricao ?? ""} onChange={(e) => setForm({ ...form, descricao: e.target.value })} className={`${inputCls} mt-1 w-full`} />
            </label>
          </div>

          <div className="rounded-lg border border-gray-100">
            <div className="border-b border-gray-100 bg-gray-50/70 px-3 py-1.5 text-xs font-semibold text-gray-700">Equipes ({form.equipes.length})</div>
            <div className="space-y-1 p-2">
              {form.equipes.map((q, i) => (
                <div key={q.id_equipe} className="flex flex-wrap items-center gap-2 rounded-md px-1 py-1">
                  <Users className="size-4 shrink-0 text-marca-primary" />
                  <span className="min-w-[8rem] flex-1 truncate text-sm text-gray-800">{d.nomeEquipe.get(q.id_equipe) ?? "Equipe apagada"}</span>
                  <select value={q.papel} onChange={(e) => mudarEquipe(i, { papel: e.target.value as PapelEquipe })} className="rounded-md border border-gray-200 px-1.5 py-1 text-xs text-gray-700">
                    <option value="membro">Membro</option>
                    <option value="supervisor">Supervisor</option>
                  </select>
                  <SeletorNivel value={q.nivel} onChange={(n) => mudarEquipe(i, { nivel: n })} className="rounded-md border border-gray-200 px-1.5 py-1 text-xs text-gray-700" />
                  <button type="button" title="Tirar do perfil" onClick={() => setForm((f) => ({ ...f, equipes: f.equipes.filter((_, j) => j !== i) }))} className="flex size-7 items-center justify-center rounded-md text-gray-300 hover:bg-red-50 hover:text-red-600"><Trash2 className="size-4" /></button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-gray-300 p-2">
                <select value={equipeNova} onChange={(e) => setEquipeNova(e.target.value)} className={`${inputCls} min-w-[12rem] flex-1`} aria-label="Equipe">
                  <option value="">{naoUsadas.length ? "Acrescentar equipe…" : d.equipes.some((e) => e.ativo) ? "Todas as equipes ativas já estão no perfil" : "Nenhuma equipe criada ainda (aba Equipes)"}</option>
                  {naoUsadas.map((e) => (
                    <option key={e.id} value={e.id}>{e.nome}</option>
                  ))}
                </select>
                <button type="button" disabled={!equipeNova} onClick={() => { setForm((f) => ({ ...f, equipes: [...f.equipes, { id_equipe: equipeNova, papel: "membro", nivel: "edit_all" }] })); setEquipeNova(""); }} className="rounded-md border border-marca-primary px-3 py-1.5 text-sm font-medium text-marca-primary hover:bg-marca-light disabled:opacity-40">
                  Acrescentar
                </button>
              </div>
            </div>
          </div>

          {/* Painel Contábil: sem unidades cadastradas (hoje não usa), o bloco some e o perfil não mexe nas unidades. */}
          {unidades.length > 0 && (
          <div className="rounded-lg border border-gray-100 p-2">
            <p className="mb-1 text-xs font-semibold text-gray-700">Unidades</p>
            <div className="flex flex-wrap gap-3 text-xs text-gray-700">
              <label className="inline-flex items-center gap-1"><input type="radio" checked={form.unidades === null} onChange={() => setForm({ ...form, unidades: null })} /> Não mexer nas unidades da pessoa</label>
              <label className="inline-flex items-center gap-1"><input type="radio" checked={Array.isArray(form.unidades) && form.unidades.length === 0} onChange={() => setForm({ ...form, unidades: [] })} /> Todas</label>
              <label className="inline-flex items-center gap-1"><input type="radio" checked={Array.isArray(form.unidades) && form.unidades.length > 0} onChange={() => setForm({ ...form, unidades: unidades.slice(0, 1).map((u) => u.id_unidade) })} /> Só estas:</label>
            </div>
            {Array.isArray(form.unidades) && form.unidades.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {unidades.map((u) => (
                  <label key={u.id_unidade} className="inline-flex items-center gap-1 text-xs text-gray-700">
                    <input
                      type="checkbox"
                      checked={form.unidades!.includes(u.id_unidade)}
                      onChange={(e) => {
                        const nov = e.target.checked ? [...form.unidades!, u.id_unidade] : form.unidades!.filter((x) => x !== u.id_unidade);
                        setForm({ ...form, unidades: nov.length ? nov : [] });
                      }}
                    />
                    {u.nome}
                  </label>
                ))}
              </div>
            )}
          </div>
          )}

          <div className="rounded-lg border border-gray-100 p-2">
            <p className="mb-1 text-xs font-semibold text-gray-700">Sugerir para quem tem o cargo ou a função</p>
            <MultiChipInput value={form.cargos} onChange={(v) => setForm({ ...form, cargos: v })} placeholder="Ex.: Assistente fiscal" sugestoes={cargosConhecidos} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {form.equipes.length > 0 && (
              <span className="mr-auto text-[11px] text-gray-500">
                Quem recebe entra em: {form.equipes.map((q) => `${d.nomeEquipe.get(q.id_equipe) ?? "?"} (${rotuloNivel(q.nivel)})`).join(", ")}
              </span>
            )}
            {form.id && (
              <button type="button" onClick={async () => { if (await confirmar({ title: `Excluir o perfil "${form.nome}"?`, description: "Quem já recebeu o perfil continua com os acessos.", variant: "danger" })) { excluir.mutate(form.id!); setSel(null); } }} className="rounded-md border border-red-200 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50">
                Excluir
              </button>
            )}
            <button type="button" onClick={gravar} disabled={!valido || salvar.isPending} className="rounded-md bg-marca-primary px-3 py-1.5 text-sm font-semibold text-white hover:bg-marca-accent disabled:opacity-50" title={valido ? "" : "Dê um nome e acrescente ao menos uma equipe"}>
              Salvar perfil
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
