"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import {
  DESCRICAO_PAPEL,
  PAPEIS,
  PERMISSOES,
  ROTULO_PAPEL,
  eixosDoNivel,
  nivelDoPapel,
  papelDoNivel,
  rotuloNivel,
  type GestaoNivel,
  type PapelAcesso,
} from "@/lib/gestao/niveis";
import { cn } from "@/lib/utils";

/**
 * Escolha do nível de acesso. v381 (0.3.352, Etapa 2 de Membros e acessos): em vez de 6 combinações em texto longo,
 * o PAPEL (Leitor, Comentarista, Editor, Gestor da lista) e a chave "só as tarefas em que está". O Gestor da lista
 * sempre vê todas. Sem `value` mostra "Escolha o papel…": conceder exige escolher.
 * A API não muda (value/onChange em GestaoNivel), então quem já usava o seletor continua igual.
 */
export default function SeletorNivel({
  value,
  onChange,
  disabled,
  title,
  className,
}: {
  value: GestaoNivel | "";
  onChange: (n: GestaoNivel) => void;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  const papel = value ? papelDoNivel(value) : "";
  const soProprias = value ? eixosDoNivel(value).alcance === "proprias" : false;
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1.5" title={title}>
      <select
        value={papel}
        disabled={disabled}
        onChange={(e) => e.target.value && onChange(nivelDoPapel(e.target.value as PapelAcesso, soProprias))}
        className={cn(className, "!w-auto")}
        aria-label="Papel"
      >
        {!papel && <option value="">Escolha o papel…</option>}
        {PAPEIS.map((p) => (
          <option key={p} value={p} title={DESCRICAO_PAPEL[p]}>
            {ROTULO_PAPEL[p]}
          </option>
        ))}
      </select>
      <label
        className={cn("inline-flex items-center gap-1 text-[11px] text-gray-600", (disabled || !papel || papel === "gestor") && "opacity-50")}
        title={papel === "gestor" ? "O Gestor da lista sempre vê todas as tarefas" : "Só as tarefas em que a pessoa está (responsável, seguidor ou que criou)"}
      >
        <input
          type="checkbox"
          checked={soProprias}
          disabled={disabled || !papel || papel === "gestor"}
          onChange={(e) => papel && onChange(nivelDoPapel(papel, e.target.checked))}
          className="size-3.5 rounded accent-marca-primary"
        />
        só as próprias
      </label>
    </span>
  );
}

/** Legenda dos papéis, com a tabela de permissões (abre e fecha). */
export function LegendaNiveis() {
  const [aberta, setAberta] = useState(false);
  return (
    <div className="rounded-md bg-gray-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-gray-600">
      <p>
        <strong>Papel = o que a pessoa faz:</strong> {PAPEIS.map((p) => `${ROTULO_PAPEL[p]} (${DESCRICAO_PAPEL[p].replace(/\.$/, "").toLowerCase()})`).join(" · ")}.{" "}
        Marque <em>só as próprias</em> para a pessoa ver só as tarefas em que está.{" "}
        <button type="button" onClick={() => setAberta((v) => !v)} className="inline-flex items-center gap-0.5 font-medium text-marca-primary hover:underline" aria-expanded={aberta}>
          {aberta ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />} O que cada papel pode fazer
        </button>
      </p>
      {aberta && <TabelaPermissoes className="mt-2" />}
    </div>
  );
}

/** A tabela de permissões por papel (como a do Jira): uma linha por ação, um ✓ por papel que pode. */
export function TabelaPermissoes({ className }: { className?: string }) {
  return (
    <div className={cn("overflow-x-auto rounded-md border border-gray-200 bg-white", className)}>
      <table className="w-full min-w-[520px] text-[11px]">
        <thead>
          <tr className="bg-gray-50 text-gray-600">
            <th className="px-2 py-1.5 text-left font-medium">O que pode fazer</th>
            {PAPEIS.map((p) => (
              <th key={p} className="px-2 py-1.5 text-center font-medium">{ROTULO_PAPEL[p]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {PERMISSOES.map((l) => (
            <tr key={l.acao} className="border-t border-gray-100">
              <td className="px-2 py-1.5 text-gray-700">{l.acao}</td>
              {PAPEIS.map((p) => (
                <td key={p} className="px-2 py-1.5 text-center">
                  {l.papeis.includes(p) ? <Check className="mx-auto size-3.5 text-emerald-600" aria-label="pode" /> : <span className="text-gray-300">—</span>}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t border-gray-100 bg-gray-50/60">
            <td colSpan={5} className="px-2 py-1.5 text-gray-500">
              Dar e tirar acesso: só os gestores da Gestão (dono e administradores), que também veem e fazem tudo. O perfil Admin do painel segue o papel dele, como todos. Com &quot;só as
              próprias&quot;, o papel vale só nas tarefas em que a pessoa está. Exemplo: {rotuloNivel("edit")}.
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
