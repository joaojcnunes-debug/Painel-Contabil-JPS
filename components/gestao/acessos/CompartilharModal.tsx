"use client";

import Modal from "@/components/gestao/ui/Modal";
import PainelDoRecurso from "@/components/gestao/acessos/PainelDoRecurso";
import { useMotivo } from "@/components/gestao/acessos/MotivoDialog";
import { useDadosAcessos } from "@/components/gestao/acessos/useDadosAcessos";
import { useGravarAcessos } from "@/components/gestao/acessos/useGravarAcessos";
import { ROTULO_TIPO, type TipoRecurso } from "@/lib/gestao/acessos";

/**
 * Compartilhar a partir do recurso (Etapa 1 de Membros e acessos, 0.3.351): numa lista, pasta ou espaço, quem tem acesso
 * e DE ONDE vem. O conteúdo mora em PainelDoRecurso (0.3.358), o mesmo da aba "Por espaço e lista" de Membros e acessos.
 */
export default function CompartilharModal({
  open,
  onClose,
  recurso,
  onAbrirCompleto,
}: {
  open: boolean;
  onClose: () => void;
  recurso: { tipo: TipoRecurso; id: string } | null;
  /** Abre o modal completo de Membros e acessos (equipes, por pessoa, histórico). */
  onAbrirCompleto?: () => void;
}) {
  const d = useDadosAcessos(open);
  const { pedirMotivo, dialogo } = useMotivo();
  const { executar, gravando } = useGravarAcessos();
  const tipo = recurso?.tipo ?? "list";

  return (
    <Modal open={open} onClose={onClose} title={`Compartilhar ${ROTULO_TIPO[tipo].toLowerCase()}`} size="xl">
      {recurso && open && (
        <PainelDoRecurso key={`${recurso.tipo}:${recurso.id}`} d={d} recurso={recurso} pedirMotivo={pedirMotivo} executar={executar} gravando={gravando} onAbrirCompleto={onAbrirCompleto} />
      )}
      {dialogo}
    </Modal>
  );
}
