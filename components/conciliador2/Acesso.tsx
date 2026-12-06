"use client";

// Conciliador 2.0: a sessão vem do login do Painel (useUserStore). Só existe o escritório JSP Contábil, então a
// lista de "outros escritórios" é vazia (as telas escondem mover/copiar para outro escritório).
import { useUserStore } from "@/lib/store";

export const ESCRITORIO_JSP = { id: "25b3cf35-9639-4283-9b6f-5439b5900df9", nome: "JSP Contábil" };

export type Sessao = {
  email: string;
  nome: string;
  acesso: {
    escritorio: { id: string; nome: string };
    escritorios: { id: string; nome: string; papel?: "admin" | "profissional" }[];
    papel: "admin" | "profissional";
  };
} | null;

export function useSessao(): Sessao {
  const user = useUserStore((s) => s.user);
  if (!user) return null;
  return {
    email: user.email,
    nome: user.nome ?? "",
    acesso: {
      escritorio: ESCRITORIO_JSP,
      escritorios: [ESCRITORIO_JSP],
      papel: user.perfil === "Admin" ? "admin" : "profissional",
    },
  };
}

/** Só o perfil Admin do Painel (ex.: mudar o plano de contas) */
export const ehAdmin = (s: Sessao) => s?.acesso.papel === "admin";
