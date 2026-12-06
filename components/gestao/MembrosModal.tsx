"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, FolderTree, History, KeyRound, ShieldCheck, UserSearch, Users } from "lucide-react";
import Modal from "@/components/gestao/ui/Modal";
import EquipesTab from "@/components/gestao/EquipesTab";
import { LegendaNiveis } from "@/components/gestao/SeletorNivel";
import AbaEfetivo from "@/components/gestao/acessos/AbaEfetivo";
import AbaHistorico from "@/components/gestao/acessos/AbaHistorico";
import AbaPerfis from "@/components/gestao/acessos/AbaPerfis";
import AbaPedidos from "@/components/gestao/acessos/AbaPedidos";
import AbaPorLugar from "@/components/gestao/acessos/AbaPorLugar";
import { usePedidosAcesso } from "@/lib/hooks/useGestaoAcesso";
import { useMotivo } from "@/components/gestao/acessos/MotivoDialog";
import { useDadosAcessos } from "@/components/gestao/acessos/useDadosAcessos";
import { useGravarAcessos } from "@/components/gestao/acessos/useGravarAcessos";
import { chaveRecurso } from "@/lib/gestao/acessos";
import { cn } from "@/lib/utils";

export type AbaMembros = "equipes" | "por_lugar" | "por_pessoa" | "perfis" | "pedidos" | "historico";
type Aba = AbaMembros;

const ABAS: { id: Aba; label: string; icon: typeof Users }[] = [
  { id: "equipes", label: "Equipes", icon: Users },
  // 0.3.358 (pedido do usuário em 03/12/2026): a visão a partir do lugar.
  { id: "por_lugar", label: "Por espaço e lista", icon: FolderTree },
  { id: "por_pessoa", label: "Por pessoa", icon: UserSearch },
  // 0.3.353 (Etapa 3): perfis de acesso por função.
  { id: "perfis", label: "Perfis", icon: BadgeCheck },
  // 0.3.355 (Etapa 4b): pedidos de acesso.
  { id: "pedidos", label: "Pedidos", icon: KeyRound },
  { id: "historico", label: "Histórico", icon: History },
];

/**
 * Membros e acessos da Gestão (v227+; reorganizado na v305). Só gestor abre.
 * - Equipes: o acesso é dado à equipe e herdado por quem entra nela.
 * - Por espaço e lista (0.3.358): a árvore com as equipes que entram em cada lugar e o painel do Compartilhar.
 * - Por pessoa: o acesso que vale DE FATO e de onde vem (RPC gestao_acessos_efetivos);
 *   tirar de uma lista ou da Gestão.
 * - Histórico: gestao_acesso_log.
 * v0.3.910: saíram "Dar acesso" e "Por lista" (davam acesso direto à pessoa, em paralelo às
 * equipes, e o acesso direto segurava quem saía da equipe). O "Compartilhar" da lista abre em
 * Equipes, com a lista já marcada. Os acessos diretos antigos continuam valendo e aparecem em
 * "Por pessoa" como "Direto na lista…".
 * O motivo é pedido na hora de confirmar cada alteração (o banco exige ≥ 5 e grava no log).
 */
export default function MembrosModal({
  open,
  onClose,
  quadroFoco,
  abaInicial,
}: {
  open: boolean;
  onClose: () => void;
  /** Botão Compartilhar: abre em Equipes com esta lista já marcada em "Dar acesso". */
  quadroFoco?: string | null;
  /** 0.3.355: aba em que abre (ex.: Pedidos, pelo aviso de pedido de acesso). */
  abaInicial?: AbaMembros;
}) {
  const d = useDadosAcessos(open);
  const { pedirMotivo, dialogo } = useMotivo();
  const { executar, gravando } = useGravarAcessos();
  const [aba, setAba] = useState<Aba>("equipes");

  const pendentes = (usePedidosAcesso(open).data ?? []).filter((p) => p.status === "pendente").length;
  useEffect(() => {
    if (open) setAba(abaInicial ?? "equipes");
  }, [open, quadroFoco, abaInicial]);

  return (
    <Modal open={open} onClose={onClose} title="Membros e acessos da Gestão" size="xl">
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1 border-b border-gray-200">
          {ABAS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setAba(a.id)}
              className={cn(
                "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-sm font-medium",
                aba === a.id ? "border-marca-primary text-marca-primary" : "border-transparent text-gray-500 hover:text-gray-700",
              )}
            >
              <a.icon className="size-4" /> {a.label}
              {a.id === "pedidos" && pendentes > 0 && <span className="ml-0.5 rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold text-white">{pendentes}</span>}
            </button>
          ))}
        </div>

        {aba === "equipes" && <LegendaNiveis />}

        {aba === "equipes" && (
          <EquipesTab
            key={quadroFoco ?? ""}
            d={d}
            recursosIniciais={quadroFoco ? [chaveRecurso("list", quadroFoco)] : undefined}
            pedirMotivo={pedirMotivo}
            executar={executar}
            gravando={gravando}
          />
        )}
        {aba === "por_lugar" && <AbaPorLugar d={d} pedirMotivo={pedirMotivo} executar={executar} gravando={gravando} />}
        {aba === "por_pessoa" && <AbaEfetivo d={d} modo="pessoa" pedirMotivo={pedirMotivo} executar={executar} gravando={gravando} />}
        {aba === "perfis" && <AbaPerfis d={d} />}
        {aba === "pedidos" && <AbaPedidos d={d} />}
        {aba === "historico" && <AbaHistorico d={d} />}

        <p className="flex items-center gap-1 text-[11px] text-gray-400">
          <ShieldCheck className="size-3.5" /> Gestores da Gestão (dono e administradores) veem tudo e não precisam de acesso; o perfil Admin do painel não. Toda alteração fica no Histórico (o motivo é opcional).
        </p>
      </div>
      {dialogo}
    </Modal>
  );
}
