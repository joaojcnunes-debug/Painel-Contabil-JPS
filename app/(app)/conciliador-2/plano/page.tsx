"use client";

// Plano de contas do escritório: atualizar pela planilha (sem perder regras), incluir, editar e excluir contas.
// As regras e as contas bancárias guardam só o código da conta: por isso o código não muda na edição e as contas
// usadas são avisadas antes de sair do plano.
import { useEffect, useMemo, useState } from "react";
import { ehAdmin, useSessao } from "@/components/conciliador2/Acesso";
import { dados } from "@/lib/conciliador2/dados";
import { copiarPlano } from "@/lib/conciliador2/dados/escritorio";
import { excelPlano, nomeArquivo } from "@/lib/conciliador2/exportar";
import { compararPlano, importarPlano, rotulo, type ComparacaoPlano, type Conta } from "@/lib/conciliador2/plano";
import { baixar, lerPlanilha } from "@/lib/conciliador2/planilhas";
import { semAcentos } from "@/lib/conciliador2/modelos";

type Fora = "manter" | "nao-usadas" | "todas";
const norm = (s: string) => semAcentos(s).toLowerCase();
const VAZIA: Conta = { codigo: "", nome: "", classificacao: "", analitica: true };

export default function PaginaPlano() {
  const sessao = useSessao();
  const admin = ehAdmin(sessao);
  const [contas, setContas] = useState<Conta[]>([]);
  const [uso, setUso] = useState<Map<string, string[]>>(new Map()); // código -> onde é usada
  const [previa, setPrevia] = useState<{ arquivo: string; contas: Conta[]; dif: ComparacaoPlano } | null>(null);
  const [fora, setFora] = useState<Fora>("manter");
  const [termo, setTermo] = useState("");
  const [sinteticas, setSinteticas] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [editando, setEditando] = useState<Conta | null>(null);
  const [nova, setNova] = useState<Conta | null>(null);

  // copiar o plano: só para escritórios em que a pessoa também é administradora (o banco confere de novo)
  const [substituir, setSubstituir] = useState(false);
  const destinos = (sessao?.acesso.escritorios ?? [])
    .filter((x) => x.id !== sessao?.acesso.escritorio?.id && x.papel === "admin");
  async function copiarParaEscritorio(destinoId: string) {
    setOcupado(true); setMsg(null);
    try {
      const k = await copiarPlano(destinoId, substituir, false);
      const linhas = [`Copiar o plano de contas (${k.total} contas) para ${k.destino}?`, "",
        `• ${k.novas} conta(s) nova(s) serão incluídas lá.`];
      if (k.iguais) linhas.push(`• ${k.iguais} já existem lá iguais (nada muda).`);
      if (k.substituidas) linhas.push(`• ${k.substituidas} existem lá com outro nome e serão SUBSTITUÍDAS pelas daqui.`);
      else if (k.diferentes) linhas.push(`• ${k.diferentes} existem lá com outro nome e ficam como estão (marque "substituir" para trocar).`);
      linhas.push("", `Nada é apagado em ${k.destino}: as contas e as regras de lá continuam.`);
      if (!k.novas && !k.substituidas) {
        setMsg({ ok: true, texto: `Nada a copiar para ${k.destino}: ${linhas.slice(3, -2).join(" ")}` });
        return;
      }
      if (!confirm(linhas.join("\n"))) return;
      const g = await copiarPlano(destinoId, substituir, true);
      setMsg({ ok: true, texto: `Plano copiado para ${g.destino}: ${g.novas} conta(s) incluída(s)` +
        `${g.substituidas ? ` e ${g.substituidas} substituída(s)` : ""}. Para ver, troque para ${g.destino} na caixa do menu.` });
    } catch (e) {
      setMsg({ ok: false, texto: (e as Error).message });
    } finally { setOcupado(false); }
  }

  async function recarregar() {
    const [plano, regras, bancos] = await Promise.all([dados().plano(), dados().regras(), dados().contasBancarias()]);
    setContas(plano);
    const m = new Map<string, string[]>();
    const anotar = (codigo: string, onde: string) => { if (codigo) m.set(codigo, [...(m.get(codigo) ?? []), onde]); };
    regras.forEach((r) => anotar(r.conta, `regra “${r.padrao}”`));
    bancos.forEach((b) => anotar(b.contaContabil, `conta bancária ${b.rotulo}`));
    setUso(m);
  }
  useEffect(() => { recarregar(); }, []);

  const achadas = useMemo(() => {
    const partes = norm(termo).split(/\s+/).filter(Boolean);
    return contas.filter((c) => (sinteticas || c.analitica) && partes.every((p) => norm(rotulo(c)).includes(p))).slice(0, 300);
  }, [contas, termo, sinteticas]);

  async function fazer(acao: () => Promise<void>, ok: string) {
    setOcupado(true); setMsg(null);
    try { await acao(); await recarregar(); setMsg({ ok: true, texto: ok }); }
    catch (e) { setMsg({ ok: false, texto: `Erro ao salvar: ${(e as Error).message}` }); }
    finally { setOcupado(false); }
  }

  async function lerArquivo(arquivo: File) {
    setMsg(null);
    try {
      const lidas = importarPlano(lerPlanilha(await arquivo.arrayBuffer()));
      setPrevia({ arquivo: arquivo.name, contas: lidas, dif: compararPlano(contas, lidas) });
      setFora("manter");
    } catch (e) {
      setMsg({ ok: false, texto: `Não consegui ler ${arquivo.name}: ${(e as Error).message}` });
    }
  }

  const foraUsadas = previa ? previa.dif.foraDaPlanilha.filter((c) => uso.has(c.codigo)) : [];
  const aExcluir = !previa ? [] : fora === "todas" ? previa.dif.foraDaPlanilha
    : fora === "nao-usadas" ? previa.dif.foraDaPlanilha.filter((c) => !uso.has(c.codigo)) : [];

  function aplicar() {
    if (!previa) return;
    const { dif } = previa;
    if (fora === "todas" && foraUsadas.length && !confirm(`${foraUsadas.length} conta(s) que saem do plano são usadas em ` +
      "regras ou contas bancárias. Elas continuam existindo, mas vão apontar para uma conta que não está mais no plano. Continuar?")) return;
    const gravar = [...dif.novas, ...dif.alteradas.map((a) => a.depois)];
    fazer(async () => {
      await dados().salvarContas(gravar); // primeiro inclui/atualiza; só depois tira o que foi escolhido
      if (aExcluir.length) await dados().excluirContas(aExcluir.map((c) => c.codigo));
      setPrevia(null);
    }, `Plano atualizado: ${dif.novas.length} incluída(s), ${dif.alteradas.length} alterada(s)` +
      `${aExcluir.length ? `, ${aExcluir.length} excluída(s)` : ""}. Regras mantidas.`);
  }

  function salvarNova() {
    if (!nova) return;
    const c = { ...nova, codigo: nova.codigo.trim(), nome: nova.nome.trim().replace(/\s+/g, " "), classificacao: nova.classificacao.trim() };
    if (!c.codigo || !c.nome) { setMsg({ ok: false, texto: "Preencha o código e o nome da conta." }); return; }
    const existe = contas.find((x) => x.codigo === c.codigo);
    if (existe) { setMsg({ ok: false, texto: `O código ${c.codigo} já existe: ${rotulo(existe)}.` }); return; }
    fazer(async () => { await dados().salvarContas([c]); setNova(null); }, `Conta incluída: ${rotulo(c)}.`);
  }

  function salvarEdicao() {
    if (!editando) return;
    const c = { ...editando, nome: editando.nome.trim().replace(/\s+/g, " "), classificacao: editando.classificacao.trim() };
    if (!c.nome) { setMsg({ ok: false, texto: "O nome da conta não pode ficar vazio." }); return; }
    fazer(async () => { await dados().salvarContas([c]); setEditando(null); }, `Conta alterada: ${rotulo(c)}.`);
  }

  function excluir(c: Conta) {
    const onde = uso.get(c.codigo) ?? [];
    const aviso = onde.length ? `\n\nATENÇÃO: ela é usada em ${onde.length} lugar(es): ${onde.slice(0, 5).join("; ")}` +
      `${onde.length > 5 ? "…" : ""}.\nEles continuam existindo, mas vão apontar para uma conta que não está mais no plano.` : "";
    if (!confirm(`Excluir a conta ${rotulo(c)} do plano?${aviso}`)) return;
    fazer(() => dados().excluirContas([c.codigo]), `Conta excluída: ${rotulo(c)}.`);
  }

  const analiticas = contas.filter((c) => c.analitica).length;
  return (
    <div className="space-y-4">
      <div className="cartao space-y-3">
        <h1 className="text-lg font-semibold">Plano de contas</h1>
        <p className="text-slate-600">
          Um plano só para todos os clientes do escritório. Importe a planilha do plano (.xls, .xlsx ou .csv) com código e nome. A
          exportação do Alterdata (<code>ExpPContas.XLS</code>) é lida direto: o reduzido vira o código, que é o que
          vai no arquivo de importação. Contas sintéticas não aparecem na escolha. Atualizar pela planilha inclui as contas
          novas e corrige nomes, <b>sem perder as regras</b>.
        </p>
        {admin ? (
          <div className="flex flex-wrap gap-2">
            <label className="botao inline-block cursor-pointer">
              {contas.length ? "Atualizar pela planilha…" : "Importar planilha do plano…"}
              <input type="file" accept=".xls,.xlsx,.xlsm,.csv,.txt" className="hidden" data-testid="arquivo-plano"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) lerArquivo(f); e.target.value = ""; }} />
            </label>
            <button className="botao" onClick={() => { setNova({ ...VAZIA }); setEditando(null); }}>+ Incluir conta</button>
            {contas.length > 0 && (
              <button className="botao" title="Baixa o plano inteiro em Excel (pode ser importado de volta)"
                onClick={() => baixar(excelPlano(contas), nomeArquivo("Plano de contas", sessao?.acesso.escritorio?.nome),
                  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")}>
                Exportar Excel
              </button>
            )}
            {contas.length > 0 && destinos.length > 0 && (
              <span className="flex items-center gap-2">
                <select className="campo py-1" value="" disabled={ocupado} aria-label="Copiar para outro escritório"
                  onChange={(e) => { if (e.target.value) copiarParaEscritorio(e.target.value); }}>
                  <option value="">Copiar para outro escritório…</option>
                  {destinos.map((x) => <option key={x.id} value={x.id}>para {x.nome}</option>)}
                </select>
                <label className="flex items-center gap-1 text-sm" title="Se a conta já existir lá com outro nome">
                  <input type="checkbox" checked={substituir} onChange={(e) => setSubstituir(e.target.checked)} />
                  substituir o nome das que já existem lá
                </label>
              </span>
            )}
          </div>
        ) : (
          <p className="text-sm text-slate-500">Só o administrador do escritório muda o plano de contas.</p>
        )}

        {nova && (
          <div className="flex flex-wrap items-end gap-2 rounded border border-slate-300 bg-slate-50 p-3">
            <label><span className="rotulo">Código (reduzido)</span>
              <input className="campo w-32" value={nova.codigo} autoFocus onChange={(e) => setNova({ ...nova, codigo: e.target.value })} />
            </label>
            <label className="min-w-64 flex-1"><span className="rotulo">Nome</span>
              <input className="campo w-full" value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} />
            </label>
            <label><span className="rotulo">Classificação (opcional)</span>
              <input className="campo w-44" value={nova.classificacao} placeholder="ex.: 1-1-01-01-0001"
                onChange={(e) => setNova({ ...nova, classificacao: e.target.value })} />
            </label>
            <label className="flex items-center gap-1 pb-2">
              <input type="checkbox" checked={!nova.analitica} onChange={(e) => setNova({ ...nova, analitica: !e.target.checked })} />
              Sintética
            </label>
            <button className="botao-principal" disabled={ocupado} onClick={salvarNova}>Incluir</button>
            <button className="botao" onClick={() => setNova(null)}>Cancelar</button>
          </div>
        )}

        {previa && (
          <div className="space-y-2 rounded border border-amber-300 bg-amber-50 p-3">
            <p><b>{previa.arquivo}</b>: {previa.contas.length} contas. Comparando com o plano atual ({contas.length} contas):</p>
            <ul className="list-disc pl-6">
              <li><b>{previa.dif.novas.length}</b> nova(s) — serão incluídas
                {previa.dif.novas.length > 0 && <span className="text-slate-600">: {previa.dif.novas.slice(0, 5).map(rotulo).join("; ")}{previa.dif.novas.length > 5 ? "…" : ""}</span>}
              </li>
              <li><b>{previa.dif.alteradas.length}</b> alterada(s) — nome, classificação ou tipo serão atualizados
                {previa.dif.alteradas.length > 0 && (
                  <ul className="pl-4 text-sm text-slate-600">
                    {previa.dif.alteradas.slice(0, 8).map(({ antes, depois }) => (
                      <li key={antes.codigo}>{antes.codigo}: {rotulo(antes).slice(antes.codigo.length + 3)} → {rotulo(depois).slice(depois.codigo.length + 3)}
                        {antes.analitica !== depois.analitica && ` (${depois.analitica ? "analítica" : "sintética"})`}</li>
                    ))}
                    {previa.dif.alteradas.length > 8 && <li>e mais {previa.dif.alteradas.length - 8}</li>}
                  </ul>
                )}
              </li>
              <li><b>{previa.dif.iguais}</b> igual(is) — nada muda</li>
              <li><b>{previa.dif.foraDaPlanilha.length}</b> do plano atual não vieram na planilha
                {foraUsadas.length > 0 && <span> ({foraUsadas.length} usadas em regras ou contas bancárias)</span>}
              </li>
            </ul>
            {previa.dif.foraDaPlanilha.length > 0 && (
              <fieldset className="space-y-1 text-sm">
                <legend className="font-semibold">O que fazer com as {previa.dif.foraDaPlanilha.length} que não vieram na planilha?</legend>
                <label className="flex items-center gap-2"><input type="radio" checked={fora === "manter"} onChange={() => setFora("manter")} />
                  Manter no plano (recomendado)</label>
                <label className="flex items-center gap-2"><input type="radio" checked={fora === "nao-usadas"} onChange={() => setFora("nao-usadas")} />
                  Excluir só as que não são usadas ({previa.dif.foraDaPlanilha.length - foraUsadas.length})</label>
                <label className="flex items-center gap-2"><input type="radio" checked={fora === "todas"} onChange={() => setFora("todas")} />
                  Excluir todas — o plano fica igual à planilha (as regras continuam, mas {foraUsadas.length} ficam com conta fora do plano)</label>
              </fieldset>
            )}
            <div className="flex gap-2">
              <button className="botao-principal" onClick={aplicar} disabled={ocupado}>
                {ocupado ? "Gravando…" : "Atualizar o plano"}
              </button>
              <button className="botao" onClick={() => setPrevia(null)}>Cancelar</button>
            </div>
          </div>
        )}
        {msg && <p className={msg.ok ? "text-[var(--verde)]" : "text-[var(--vermelho)]"}>{msg.texto}</p>}
      </div>

      <div className="cartao space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-slate-600">{contas.length} contas ({analiticas} analíticas)</span>
          <input className="campo w-80" placeholder="Buscar por código ou nome (ex.: tarifa)" value={termo}
            onChange={(e) => setTermo(e.target.value)} />
          <label className="flex items-center gap-1 text-sm">
            <input type="checkbox" checked={sinteticas} onChange={(e) => setSinteticas(e.target.checked)} /> Mostrar sintéticas
          </label>
          {achadas.length === 300 && <span className="text-sm text-slate-500">mostrando as 300 primeiras; use a busca</span>}
        </div>
        <ul className="max-h-[60vh] divide-y overflow-auto">
          {achadas.map((c) => {
            const onde = uso.get(c.codigo) ?? [];
            if (editando?.codigo === c.codigo) {
              return (
                <li key={c.codigo} className="flex flex-wrap items-center gap-2 bg-slate-50 py-1">
                  <span className="w-20 font-semibold">{c.codigo}</span>
                  <input className="campo min-w-64 flex-1 py-0.5" value={editando.nome} autoFocus aria-label="Nome"
                    onChange={(e) => setEditando({ ...editando, nome: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") salvarEdicao(); if (e.key === "Escape") setEditando(null); }} />
                  <input className="campo w-44 py-0.5" value={editando.classificacao} placeholder="classificação" aria-label="Classificação"
                    onChange={(e) => setEditando({ ...editando, classificacao: e.target.value })} />
                  <label className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={!editando.analitica}
                      onChange={(e) => setEditando({ ...editando, analitica: !e.target.checked })} /> Sintética
                  </label>
                  <button className="botao-principal py-0.5" disabled={ocupado} onClick={salvarEdicao}>Salvar</button>
                  <button className="botao py-0.5" onClick={() => setEditando(null)}>Cancelar</button>
                </li>
              );
            }
            return (
              <li key={c.codigo} className="group flex items-center gap-2 py-1">
                <span className={c.analitica ? "" : "font-semibold text-slate-500"}>{rotulo(c)}</span>
                {!c.analitica && <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-600">sintética</span>}
                {onde.length > 0 && (
                  <span className="rounded bg-blue-50 px-1.5 text-xs text-[var(--azul)]" title={onde.join("\n")}>
                    usada em {onde.length}
                  </span>
                )}
                {admin && (
                  <span className="ml-auto flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    <button className="botao py-0.5" onClick={() => { setEditando({ ...c }); setNova(null); }}>Editar</button>
                    <button className="botao py-0.5" onClick={() => excluir(c)}>Excluir</button>
                  </span>
                )}
              </li>
            );
          })}
          {!achadas.length && <li className="py-2 text-slate-500">Nenhuma conta.</li>}
        </ul>
      </div>
    </div>
  );
}
