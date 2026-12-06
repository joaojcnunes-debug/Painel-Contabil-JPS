"use client";

// Cadastro do cliente › "Certificados e acessos" › senhas do gov.br — SÓ o perfil Admin. Mostra a empresa (CNPJ, ou CPF
// no cadastro de pessoa física), o responsável legal (CPF) e os titulares dos certificados do cliente. As senhas são
// as mesmas da tela Certificado Digital (tabela senhas_govbr, guardadas pelo CPF/CNPJ): quem já tinha senha cadastrada
// aparece aqui sozinho. Guardar, ver (30 s, fica registrado quem viu) e excluir passam pelas rotas /api/govbr/*.
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";
import { Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, X } from "lucide-react";
import { useCertificadosDigitais } from "@/lib/hooks/useCertificadosDigitais";
import { useUserStore } from "@/lib/store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatCNPJ, formatCPF } from "@/lib/utils";
import type { Cliente } from "@/lib/supabase/types";

type Salva = { documento: string; titular_nome: string; login: string | null; observacao: string | null; atualizado_por: string | null; atualizado_em: string };
type Titular = { documento: string; nome: string; papel: string };
type Form = { documento: string; titular_nome: string; login: string; senha: string; observacao: string; novo: boolean };

const SEGUNDOS_VISIVEL = 30;
const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
const fmtDoc = (d: string) => (d.length === 11 ? formatCPF(d) : formatCNPJ(d));
const sem = (o: Record<string, string>, k: string) => Object.fromEntries(Object.entries(o).filter(([c]) => c !== k));

export function SenhasGovBrCliente({ cliente, onJanelaAberta }: { cliente: Cliente; onJanelaAberta?: (aberta: boolean) => void }) {
  const isAdmin = useUserStore((s) => s.user?.perfil === "Admin");
  const { data: certificados = [] } = useCertificadosDigitais({ idCliente: cliente.id_cliente });
  const [salvas, setSalvas] = useState<Salva[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [vistas, setVistas] = useState<Record<string, string>>({});
  const [form, setFormEstado] = useState<Form | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const setForm = (f: Form | null) => { setFormEstado(f); onJanelaAberta?.(!!f); };

  // Quem pode ter senha do gov.br neste cliente: a empresa, o responsável legal e os titulares dos certificados.
  const titulares = useMemo(() => {
    const lista: Titular[] = [];
    const add = (documento: string, nome: string, papel: string) => {
      if (/^(\d{11}|\d{14})$/.test(documento) && !lista.some((t) => t.documento === documento)) lista.push({ documento, nome, papel });
    };
    const docEmpresa = digitos(cliente.tipo_cadastro === "PF" ? cliente.cpf : cliente.cnpj) || digitos(cliente.cnpj) || digitos(cliente.cpf);
    add(docEmpresa, cliente.razao_social, cliente.tipo_cadastro === "PF" ? "Cliente" : "Empresa");
    add(digitos(cliente.responsavel_cpf), cliente.responsavel_nome || "Responsável legal", "Responsável legal");
    for (const c of certificados) add(digitos(c.titular_documento), c.titular_nome, "Titular de certificado");
    return lista;
  }, [cliente, certificados]);

  const docs = titulares.map((t) => t.documento).join(",");
  const carregar = useCallback(async () => {
    if (!isAdmin || !docs) { setSalvas([]); setCarregando(false); return; }
    const { data, error } = await createSupabaseBrowserClient().from("senhas_govbr" as never)
      .select("documento, titular_nome, login, observacao, atualizado_por, atualizado_em").in("documento", docs.split(","));
    if (error) toast.error(`Senhas gov.br: ${error.message}`);
    setSalvas((data ?? []) as Salva[]);
    setCarregando(false);
  }, [isAdmin, docs]);
  useEffect(() => { carregar(); }, [carregar]);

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
      setVistas((v) => sem(v, form.documento));
      setForm(null);
      await carregar();
    } catch (e) { toast.error((e as Error).message); } finally { setOcupado(false); }
  }

  async function excluir(t: Titular) {
    if (!window.confirm(`Excluir a senha do gov.br de ${t.nome}?`)) return;
    try {
      await chamar("/api/govbr/senha", "DELETE", { documento: t.documento });
      toast.success("Senha excluída");
      await carregar();
    } catch (e) { toast.error((e as Error).message); }
  }

  if (!isAdmin) return null; // a senha do gov.br é só do Admin (o servidor também confere)

  return (
    <div className="space-y-2" data-testid="govbr-cliente">
      <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-verde-dark">
        <KeyRound size={14} className="text-gold" /> Senhas do gov.br
        <span className="rounded bg-verde-light px-1.5 py-0.5 text-[10px] text-verde-dark">Só Admin</span>
        <span className="text-[11px] font-normal text-gray-500">
          Guardadas criptografadas; no olho a senha aparece por {SEGUNDOS_VISIVEL} s e fica registrado quem viu.
        </span>
      </p>

      {!digitos(cliente.responsavel_cpf) && (
        <p className="text-[11px] text-amber-700">
          Para guardar a senha do responsável legal, preencha o CPF dele acima e salve o cliente.
        </p>
      )}

      <div className="overflow-hidden rounded-md border border-card-border bg-white">
        <table className="w-full text-xs">
          <thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-500">
            <tr>
              <th className="px-3 py-2 text-left">Titular</th>
              <th className="px-3 py-2 text-left">Login (CPF)</th>
              <th className="px-3 py-2 text-left">Senha</th>
              <th className="w-32" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {carregando && <tr><td colSpan={4} className="px-3 py-3 text-gray-500">Carregando…</td></tr>}
            {!carregando && titulares.length === 0 && (
              <tr><td colSpan={4} className="px-3 py-3 text-gray-500">Preencha o CNPJ/CPF do cliente ou o CPF do responsável e salve.</td></tr>
            )}
            {!carregando && titulares.map((t) => {
              const s = salvas.find((x) => x.documento === t.documento);
              const vista = vistas[t.documento];
              return (
                <tr key={t.documento} data-testid={`govbr-cliente-${t.documento}`}>
                  <td className="px-3 py-2">
                    <div className="font-medium text-gray-800">{t.nome}</div>
                    <div className="text-[10px] text-gray-500"><span className="font-mono">{fmtDoc(t.documento)}</span> · {t.papel}</div>
                  </td>
                  <td className="px-3 py-2 font-mono text-gray-700">{s ? fmtDoc(s.login || t.documento) : "—"}</td>
                  <td className="px-3 py-2">
                    {!s ? (
                      <span className="italic text-gray-400">não cadastrada</span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <span className="font-mono">{vista ?? "••••••••"}</span>
                        <button type="button" title={vista ? "Esconder" : "Ver a senha"} onClick={() => ver(t.documento)}
                          className="text-verde-primary hover:text-verde-accent">
                          {vista ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                        {vista && (
                          <button type="button" title="Copiar" className="text-verde-primary hover:text-verde-accent"
                            onClick={() => navigator.clipboard.writeText(vista).then(() => toast.success("Senha copiada"))}>
                            <Copy size={13} />
                          </button>
                        )}
                      </span>
                    )}
                    {s?.observacao && <div className="mt-0.5 text-[10px] text-gray-500">{s.observacao}</div>}
                  </td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    <button type="button" data-testid={`govbr-cliente-editar-${t.documento}`}
                      onClick={() => setForm({ documento: t.documento, titular_nome: s?.titular_nome ?? t.nome, login: s?.login ?? "", senha: "", observacao: s?.observacao ?? "", novo: !s })}
                      className="inline-flex items-center gap-1 rounded border border-card-border px-2 py-1 hover:bg-verde-light">
                      {s ? <><Pencil size={11} /> Trocar</> : <><Plus size={11} /> Cadastrar</>}
                    </button>
                    {s && (
                      <button type="button" title="Excluir" onClick={() => excluir(t)}
                        className="ml-1 inline-flex items-center rounded border border-card-border px-2 py-1 text-red-alert hover:bg-red-50">
                        <Trash2 size={11} />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Por cima do cadastro e fora do formulário dele */}
      {form && typeof document !== "undefined" && createPortal(
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/40 p-4"
          onKeyDown={(e) => { if (e.key === "Escape" && !ocupado) { e.stopPropagation(); setForm(null); } }}>
          <div role="dialog" aria-modal="true" className="w-full max-w-md space-y-3 rounded-xl bg-white p-5 shadow-xl">
            <div className="flex items-center">
              <h3 className="font-semibold text-verde-dark">{form.novo ? "Cadastrar" : "Trocar"} senha do gov.br</h3>
              <button type="button" className="ml-auto text-gray-500" onClick={() => setForm(null)} aria-label="Fechar"><X size={16} /></button>
            </div>
            <p className="text-xs text-gray-600">
              <b>{form.titular_nome}</b> · <span className="font-mono">{fmtDoc(form.documento)}</span>
            </p>
            <label className="block text-xs text-gray-600">CPF de acesso ao gov.br (se for diferente do titular)
              <input className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm font-mono"
                value={form.login} onChange={(e) => setForm({ ...form, login: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">
              Senha do gov.br {form.novo ? "" : "(deixe em branco para manter a atual)"}
              <input type="password" autoComplete="new-password" autoFocus data-testid="govbr-cliente-senha"
                className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm"
                value={form.senha} onChange={(e) => setForm({ ...form, senha: e.target.value })} />
            </label>
            <label className="block text-xs text-gray-600">Observação
              <input className="mt-1 w-full rounded border border-card-border px-2 py-1.5 text-sm"
                value={form.observacao} onChange={(e) => setForm({ ...form, observacao: e.target.value })} />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="rounded border border-card-border px-3 py-1.5 text-sm" onClick={() => setForm(null)} disabled={ocupado}>
                Cancelar
              </button>
              <button type="button" className="rounded bg-verde-primary px-3 py-1.5 text-sm text-white hover:bg-verde-accent disabled:opacity-50"
                onClick={salvar} disabled={ocupado} data-testid="govbr-cliente-salvar">
                {ocupado ? "Salvando…" : "Salvar"}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
