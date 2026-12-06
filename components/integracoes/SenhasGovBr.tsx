"use client";

// Senhas do gov.br (Meu gov.br) — só para o perfil Admin. A lista mostra os titulares dos certificados e quem já
// tem senha cadastrada; a senha só aparece ao clicar no olho (o servidor abre e registra quem viu) e some sozinha.
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, X, Copy } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatCNPJ, formatCPF } from "@/lib/utils";
import type { CertificadoDigital } from "@/lib/supabase/types";

type Linha = {
  documento: string; titular_nome: string; login: string | null; observacao: string | null;
  atualizado_por: string | null; atualizado_em: string;
};
type Form = { documento: string; titular_nome: string; login: string; senha: string; observacao: string; novo: boolean; travado: boolean };

const fmtDoc = (d: string) => (d.length === 11 ? formatCPF(d) : formatCNPJ(d));
const SEGUNDOS_VISIVEL = 30;
const sem = (o: Record<string, string>, k: string) => Object.fromEntries(Object.entries(o).filter(([c]) => c !== k));

export function SenhasGovBr({ certificados }: { certificados: CertificadoDigital[] }) {
  const [salvas, setSalvas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [vistas, setVistas] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const { data, error } = await createSupabaseBrowserClient().from("senhas_govbr" as never)
      .select("documento, titular_nome, login, observacao, atualizado_por, atualizado_em").order("titular_nome");
    if (error) toast.error(`Senhas gov.br: ${error.message}`);
    setSalvas((data ?? []) as Linha[]);
    setCarregando(false);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  // titulares dos certificados (um por CPF/CNPJ) + quem tem senha sem certificado
  const linhas = useMemo(() => {
    const porDoc = new Map<string, { documento: string; nome: string; salva?: Linha; idCliente?: string }>();
    for (const c of certificados) {
      const d = c.titular_documento.replace(/\D/g, "");
      if (d && !porDoc.has(d)) porDoc.set(d, { documento: d, nome: c.titular_nome, idCliente: c.id_cliente ?? undefined });
    }
    for (const s of salvas) porDoc.set(s.documento, { ...porDoc.get(s.documento), documento: s.documento, nome: s.titular_nome, salva: s });
    return [...porDoc.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }, [certificados, salvas]);

  async function chamar(url: string, metodo: "POST" | "DELETE", corpo: object) {
    const r = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
    const j = await r.json().catch(() => ({ ok: false, erro: `Erro ${r.status}` }));
    if (!j.ok) throw new Error(j.erro ?? `Erro ${r.status}`);
    return j;
  }

  async function ver(documento: string) {
    if (vistas[documento]) { setVistas((v) => sem(v, documento)); return; }
    try {
      const { senha } = await chamar("/api/govbr/ver", "POST", { documento });
      setVistas((v) => ({ ...v, [documento]: senha }));
      setTimeout(() => setVistas((v) => sem(v, documento)), SEGUNDOS_VISIVEL * 1000);
    } catch (e) { toast.error((e as Error).message); }
  }

  async function salvar() {
    if (!form) return;
    if (form.novo && !form.senha) { toast.error("Digite a senha do gov.br"); return; }
    setOcupado(true);
    try {
      await chamar("/api/govbr/senha", "POST", form);
      toast.success("Senha do gov.br salva (criptografada)");
      setForm(null);
      setVistas((v) => sem(v, form.documento.replace(/\D/g, "")));
      await carregar();
    } catch (e) { toast.error((e as Error).message); } finally { setOcupado(false); }
  }

  async function excluir(l: { documento: string; nome: string }) {
    if (!window.confirm(`Excluir a senha do gov.br de ${l.nome}?`)) return;
    try {
      await chamar("/api/govbr/senha", "DELETE", { documento: l.documento });
      toast.success("Senha excluída");
      await carregar();
    } catch (e) { toast.error((e as Error).message); }
  }

  const abrir = (documento = "", nome = "", s?: Linha) => setForm({
    documento, titular_nome: nome, login: s?.login ?? "", senha: "", observacao: s?.observacao ?? "", novo: !s, travado: !!documento,
  });

  return (
    <div className="bg-white border border-card-border rounded-xl mt-6">
      <div className="px-5 py-3 border-b border-card-border flex flex-wrap items-center gap-2">
        <KeyRound size={16} className="text-gold" />
        <h2 className="font-serif font-semibold text-verde-dark">Senhas do gov.br (Meu gov.br)</h2>
        <span className="text-[11px] px-2 py-0.5 rounded bg-verde-light text-verde-dark">Só Admin</span>
        <button onClick={() => abrir()} data-testid="govbr-nova"
          className="ml-auto inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-verde-primary text-white hover:bg-verde-accent">
          <Plus size={13} /> Nova senha
        </button>
      </div>
      <p className="px-5 pt-3 text-[11px] text-gray-500">
        Guardadas criptografadas. Ao clicar no olho a senha aparece por {SEGUNDOS_VISIVEL} segundos e fica registrado quem viu.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="text-gray-600 text-left text-xs uppercase border-b border-card-border">
            <tr>
              <th className="px-4 py-2">Titular</th>
              <th className="px-4 py-2">Login (CPF)</th>
              <th className="px-4 py-2">Senha</th>
              <th className="px-4 py-2">Atualizada</th>
              <th className="px-4 py-2 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-card-border">
            {carregando && <tr><td colSpan={5} className="px-4 py-4 text-gray-500">Carregando…</td></tr>}
            {!carregando && linhas.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-4 text-gray-500">Nenhum titular ainda. Use “Nova senha”.</td></tr>
            )}
            {linhas.map((l) => {
              const vista = vistas[l.documento];
              return (
                <tr key={l.documento} className="hover:bg-gray-50" data-testid={`govbr-${l.documento}`}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-800">{l.nome}</div>
                    <div className="text-[11px] text-gray-500 font-mono">{fmtDoc(l.documento)}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-mono text-gray-700">
                    {l.salva ? (l.salva.login ? fmtDoc(l.salva.login) : fmtDoc(l.documento)) : "—"}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {!l.salva && <span className="text-gray-400 italic">não cadastrada</span>}
                    {l.salva && (
                      <span className="inline-flex items-center gap-2">
                        <span className="font-mono">{vista ?? "••••••••"}</span>
                        <button title={vista ? "Esconder" : "Ver a senha"} onClick={() => ver(l.documento)}
                          className="text-verde-primary hover:text-verde-accent">
                          {vista ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                        {vista && (
                          <button title="Copiar" className="text-verde-primary hover:text-verde-accent"
                            onClick={() => navigator.clipboard.writeText(vista).then(() => toast.success("Senha copiada"))}>
                            <Copy size={14} />
                          </button>
                        )}
                      </span>
                    )}
                    {l.salva?.observacao && <div className="text-[11px] text-gray-500 mt-0.5">{l.salva.observacao}</div>}
                  </td>
                  <td className="px-4 py-3 text-[11px] text-gray-500">
                    {l.salva ? <>{new Date(l.salva.atualizado_em).toLocaleString("pt-BR")}<br />{l.salva.atualizado_por}</> : ""}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {l.idCliente ? (
                      // titular de um cliente: o cadastro da senha fica no próprio cliente
                      <a href={`/clientes/${l.idCliente}?editar=acessos`}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-card-border hover:bg-verde-light">
                        {l.salva ? <><Pencil size={12} /> Alterar no cliente</> : <><Plus size={12} /> Cadastrar no cliente</>}
                      </a>
                    ) : (
                    <button onClick={() => abrir(l.documento, l.nome, l.salva)}
                      className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded border border-card-border hover:bg-verde-light">
                      {l.salva ? <><Pencil size={12} /> Alterar</> : <><Plus size={12} /> Cadastrar</>}
                    </button>
                    )}
                    {l.salva && (
                      <button onClick={() => excluir(l)} title="Excluir"
                        className="ml-1 inline-flex items-center text-xs px-2 py-1 rounded border border-card-border text-red-alert hover:bg-red-50">
                        <Trash2 size={12} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !ocupado && setForm(null)}>
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center">
              <h3 className="font-semibold text-verde-dark">{form.novo ? "Cadastrar" : "Alterar"} senha do gov.br</h3>
              <button className="ml-auto text-gray-500" onClick={() => setForm(null)}><X size={16} /></button>
            </div>
            <label className="block text-xs text-gray-600">CPF ou CNPJ do titular
              <input className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm font-mono disabled:bg-gray-50"
                value={form.documento} disabled={form.travado}
                onChange={(e) => setForm({ ...form, documento: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">Nome do titular
              <input className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm"
                value={form.titular_nome} onChange={(e) => setForm({ ...form, titular_nome: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">CPF de acesso ao gov.br (se for diferente do titular)
              <input className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm font-mono"
                value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">
              Senha do gov.br {form.novo ? "" : "(deixe em branco para manter a atual)"}
              <input type="password" autoComplete="new-password" data-testid="govbr-senha"
                className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm"
                value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">Observação
              <input className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm"
                value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button className="text-sm px-3 py-1.5 rounded border border-card-border" onClick={() => setForm(null)} disabled={ocupado}>
                Cancelar
              </button>
              <button className="text-sm px-3 py-1.5 rounded bg-verde-primary text-white hover:bg-verde-accent disabled:opacity-50"
                onClick={salvar} disabled={ocupado}>
                {ocupado ? "Salvando…" : "Salvar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
