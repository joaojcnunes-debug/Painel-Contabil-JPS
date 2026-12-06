"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Edit2, FileBarChart2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { Cliente } from "@/lib/supabase/types";

const ClienteFormModal = dynamic(
  () =>
    import("@/components/clientes/ClienteFormModal").then((m) => ({
      default: m.ClienteFormModal,
    })),
  { ssr: false }
);

export function ClienteHeaderActions({ cliente }: { cliente: Cliente }) {
  const [open, setOpen] = useState(false);
  // ?editar=1 abre o Editar cliente; ?editar=acessos abre e rola até "Certificados e acessos"
  // (links da tela Certificado Digital). O parâmetro sai da barra de endereço depois de usado.
  useEffect(() => {
    const url = new URL(window.location.href);
    const editar = url.searchParams.get("editar");
    if (!editar) return;
    setOpen(true);
    url.searchParams.delete("editar");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if (editar === "acessos") {
      let tentativas = 0;
      const t = window.setInterval(() => {
        const alvo = document.querySelector("[data-testid=certificados-cliente]");
        if (alvo || ++tentativas > 30) {
          window.clearInterval(t);
          alvo?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 200);
      return () => window.clearInterval(t);
    }
  }, []);
  return (
    <>
      <Link
        href={`/clientes/${cliente.id_cliente}/relatorio`}
        className="px-4 py-2 rounded-lg text-sm font-medium bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 flex items-center gap-2"
      >
        <FileBarChart2 size={14} /> Relatório
      </Link>
      <Button
        variant="secondary"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2"
      >
        <Edit2 size={14} /> Editar
      </Button>
      <ClienteFormModal
        open={open}
        onClose={() => setOpen(false)}
        cliente={cliente}
      />
    </>
  );
}
