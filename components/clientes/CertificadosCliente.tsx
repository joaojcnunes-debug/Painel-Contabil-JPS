"use client";

// Cadastro do cliente › "Certificados e acessos": os certificados digitais e procurações DESTE cliente, cadastrados
// aqui mesmo (a tela Integrações › Certificado Digital fica como visão geral). A janela do certificado é a mesma de
// sempre (upload do .pfx, senha encriptada), aberta por cima e já presa a este cliente.
// Quem mexe: igual à tela de certificados — Admin e Contador cadastram/editam; só o Admin exclui.
import { useState } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { FileLock2, Pencil, Plus, Trash2 } from "lucide-react";
import { CertificadoFormModal } from "@/components/integracoes/CertificadoFormModal";
import { useCertificadosDigitais } from "@/lib/hooks/useCertificadosDigitais";
import { useUserStore } from "@/lib/store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatCNPJ, formatCPF, formatDate } from "@/lib/utils";
import type { CertificadoDigital, Cliente } from "@/lib/supabase/types";

const TIPO_LABEL: Record<string, string> = {
  A1: "A1",
  A3: "A3",
  PROCURACAO_ECAC: "Procuração e-CAC",
  CONECTIVIDADE_SOCIAL: "Conectividade Social",
  OUTRO: "Outro",
};

export function diasParaVencer(validadeFim: string | null): number | null {
  if (!validadeFim) return null;
  const d = new Date(validadeFim + "T12:00");
  return Math.ceil((d.getTime() - Date.now()) / 86400000);
}

export function SituacaoValidade({ validadeFim }: { validadeFim: string | null }) {
  const dias = diasParaVencer(validadeFim);
  if (dias == null) return <span className="text-gray-400">sem validade</span>;
  const cor = dias < 0 ? "text-red-alert font-semibold" : dias <= 30 ? "text-amber-700 font-medium" : "text-green-700";
  const texto = dias < 0 ? `VENCIDO há ${-dias} dia(s)` : dias === 0 ? "Vence HOJE" : `${dias} dia(s)`;
  return <span className={cor}>{texto}</span>;
}

export function CertificadosCliente({
  cliente,
  onJanelaAberta,
}: {
  cliente: Cliente;
  /** Avisa o cadastro do cliente que a janela do certificado está aberta (o Esc não fecha as duas). */
  onJanelaAberta?: (aberta: boolean) => void;
}) {
  const user = useUserStore((s) => s.user);
  const isAdmin = user?.perfil === "Admin";
  const isEquipe = isAdmin || user?.perfil === "Contador";
  const qc = useQueryClient();
  const { data: certificados = [], isLoading } = useCertificadosDigitais({ idCliente: cliente.id_cliente });

  const [aberta, setAberta] = useState(false);
  const [editando, setEditando] = useState<CertificadoDigital | null>(null);

  function abrir(c: CertificadoDigital | null) {
    setEditando(c);
    setAberta(true);
    onJanelaAberta?.(true);
  }
  function fechar() {
    setAberta(false);
    setEditando(null);
    onJanelaAberta?.(false);
  }

  const excluir = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await createSupabaseBrowserClient().from("certificados_digitais").delete().eq("id_certificado", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["certificados-digitais"] });
      toast.success("Certificado removido");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!isEquipe) {
    return <p className="text-xs text-gray-500">Só Admin e Contador veem os certificados do cliente.</p>;
  }

  return (
    <div className="space-y-2" data-testid="certificados-cliente">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-verde-dark">
          <FileLock2 size={14} className="text-gold" /> Certificados digitais e procurações
        </p>
        <button type="button" onClick={() => abrir(null)} data-testid="novo-certificado-cliente"
          className="inline-flex items-center gap-1 rounded-md border border-card-border bg-white px-2.5 py-1 text-xs font-medium text-verde-dark hover:bg-verde-light">
          <Plus size={13} /> Novo certificado
        </button>
      </div>

      {isLoading ? (
        <p className="text-xs text-gray-500">Carregando…</p>
      ) : certificados.length === 0 ? (
        <p className="rounded-md border border-dashed border-card-border bg-white px-3 py-3 text-center text-xs text-gray-500">
          Nenhum certificado cadastrado para este cliente.
        </p>
      ) : (
        <div className="overflow-hidden rounded-md border border-card-border bg-white">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-[10px] uppercase tracking-wide text-gray-500">
              <tr>
                <th className="px-3 py-2 text-left">Titular</th>
                <th className="px-3 py-2 text-left">Tipo</th>
                <th className="px-3 py-2 text-left">Vence em</th>
                <th className="px-3 py-2 text-left">Situação</th>
                <th className="w-16" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {certificados.map((c) => (
                <tr key={c.id_certificado}>
                  <td className="px-3 py-2">
                    <div className="font-medium text-gray-800">{c.titular_nome}</div>
                    <div className="font-mono text-[10px] text-gray-500">
                      {c.titular_documento.length === 11 ? formatCPF(c.titular_documento) : formatCNPJ(c.titular_documento)}
                    </div>
                  </td>
                  <td className="px-3 py-2">
                    <span className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-700">{TIPO_LABEL[c.tipo] ?? c.tipo}</span>
                    {c.tipo === "A1" && !c.arquivo_path && <div className="mt-0.5 text-[10px] text-amber-700">sem arquivo .pfx</div>}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatDate(c.validade_fim)}</td>
                  <td className="px-3 py-2 whitespace-nowrap"><SituacaoValidade validadeFim={c.validade_fim} /></td>
                  <td className="px-2 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <button type="button" onClick={() => abrir(c)} title="Editar" className="p-1 text-gray-400 hover:text-verde-dark">
                        <Pencil size={13} />
                      </button>
                      {isAdmin && (
                        <button type="button" title="Excluir" className="p-1 text-gray-400 hover:text-red-alert"
                          onClick={() => { if (confirm(`Remover o certificado de ${c.titular_nome}?`)) excluir.mutate(c.id_certificado); }}>
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Por cima do cadastro e fora do formulário dele (formulário dentro de formulário quebra o Salvar) */}
      {aberta && typeof document !== "undefined" &&
        createPortal(
          <CertificadoFormModal open={aberta} onClose={fechar} certificado={editando} clientes={[cliente]} idClienteFixo={cliente.id_cliente} />,
          document.body,
        )}
    </div>
  );
}
