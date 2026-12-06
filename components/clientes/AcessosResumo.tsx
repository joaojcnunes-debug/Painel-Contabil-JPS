"use client";

// Página do cliente › resumo de "Certificados e acessos": certificados com a validade e, só para o Admin, se a senha do
// gov.br da empresa e do responsável legal está cadastrada (nunca mostra a senha). O cadastro é no Editar cliente.
import { useEffect, useState } from "react";
import { CheckCircle2, CircleDashed, FileLock2, KeyRound } from "lucide-react";
import { SituacaoValidade } from "@/components/clientes/CertificadosCliente";
import { useCertificadosDigitais } from "@/lib/hooks/useCertificadosDigitais";
import { useUserStore } from "@/lib/store";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatDate } from "@/lib/utils";
import type { Cliente } from "@/lib/supabase/types";

const TIPO_LABEL: Record<string, string> = {
  A1: "A1", A3: "A3", PROCURACAO_ECAC: "Procuração e-CAC", CONECTIVIDADE_SOCIAL: "Conectividade Social", OUTRO: "Outro",
};
const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

export function AcessosResumo({ cliente }: { cliente: Cliente }) {
  const perfil = useUserStore((s) => s.user?.perfil);
  const isAdmin = perfil === "Admin";
  const isEquipe = isAdmin || perfil === "Contador";
  const { data: certificados = [], isLoading } = useCertificadosDigitais({ idCliente: cliente.id_cliente });

  const docEmpresa = digitos(cliente.tipo_cadastro === "PF" ? cliente.cpf : cliente.cnpj) || digitos(cliente.cnpj) || digitos(cliente.cpf);
  const docResp = digitos(cliente.responsavel_cpf);
  const [comSenha, setComSenha] = useState<Set<string> | null>(null);

  useEffect(() => {
    const docs = [docEmpresa, docResp].filter(Boolean);
    if (!isAdmin || docs.length === 0) return;
    createSupabaseBrowserClient().from("senhas_govbr" as never).select("documento").in("documento", docs)
      .then(({ data }) => setComSenha(new Set(((data ?? []) as { documento: string }[]).map((d) => d.documento))));
  }, [isAdmin, docEmpresa, docResp]);

  if (!isEquipe) return null;

  const linhaSenha = (rotulo: string, doc: string) => (
    <li className="flex items-center justify-between gap-2 text-xs">
      <span className="text-gray-600">{rotulo}</span>
      {!doc ? (
        <span className="text-gray-400">sem {rotulo === "Empresa" ? "CNPJ/CPF" : "CPF"} no cadastro</span>
      ) : comSenha === null ? (
        <span className="text-gray-400">…</span>
      ) : comSenha.has(doc) ? (
        <span className="inline-flex items-center gap-1 text-green-700"><CheckCircle2 size={12} /> cadastrada</span>
      ) : (
        <span className="inline-flex items-center gap-1 text-gray-500"><CircleDashed size={12} /> não cadastrada</span>
      )}
    </li>
  );

  return (
    <div className="mt-4 bg-white border border-card-border rounded-xl p-5" data-testid="acessos-resumo">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="font-serif text-sm font-semibold text-verde-dark flex items-center gap-2">
          <FileLock2 size={14} className="text-gold" /> Certificados e acessos
        </h3>
        {/* link comum (recarrega): o cabeçalho lê ?editar=acessos ao abrir e já abre o Editar cliente */}
        <a href={`/clientes/${cliente.id_cliente}?editar=acessos`} className="ml-auto text-xs font-medium text-verde-dark hover:underline">
          Cadastrar ou alterar →
        </a>
      </div>
      <div className={`grid gap-5 ${isAdmin ? "lg:grid-cols-[2fr_1fr]" : ""}`}>
        <div>
          {isLoading ? (
            <p className="text-xs text-gray-500">Carregando…</p>
          ) : certificados.length === 0 ? (
            <p className="text-xs text-gray-500">Nenhum certificado cadastrado.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {certificados.map((c) => (
                <li key={c.id_certificado} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 text-xs">
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-gray-700">{TIPO_LABEL[c.tipo] ?? c.tipo}</span>
                  <span className="min-w-0 flex-1 truncate font-medium text-gray-800">{c.titular_nome}</span>
                  <span className="text-gray-500">vence {formatDate(c.validade_fim)}</span>
                  <SituacaoValidade validadeFim={c.validade_fim} />
                </li>
              ))}
            </ul>
          )}
        </div>
        {isAdmin && (
          <div>
            <p className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-verde-dark">
              <KeyRound size={12} className="text-gold" /> Senha do gov.br <span className="text-[10px] font-normal text-gray-400">(só Admin)</span>
            </p>
            <ul className="space-y-1">
              {linhaSenha("Empresa", docEmpresa)}
              {linhaSenha("Responsável legal", docResp)}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
