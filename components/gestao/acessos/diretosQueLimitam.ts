import { confirmar } from "@/components/ui/confirm";
import { diretosQueLimitam } from "@/lib/gestao/equipes";
import { rotuloNivel } from "@/lib/gestao/niveis";
import type { GrantDireto, GrantEquipe, NoEspaco } from "@/lib/gestao/acessos";
import type { Passo } from "@/components/gestao/acessos/useGravarAcessos";

/**
 * 0.3.367: antes de pôr pessoas numa equipe, procura acessos diretos delas que ficariam mandando (mais específicos que o
 * acesso da equipe — ver diretosQueLimitam) e pergunta se tira. Devolve os passos que tiram (vazio = manter ou não há).
 * "Tirar" vem como o botão principal; "Cancelar" põe na equipe e mantém os acessos diretos (dito na pergunta).
 */
export async function passosTirarDiretos(p: {
  arvore: NoEspaco[];
  idEquipe: string;
  nomeEquipe: string;
  emails: string[];
  grants: (GrantEquipe & GrantDireto)[];
  nomeDe: (email: string) => string;
}): Promise<Passo[]> {
  const achados = p.emails
    .map((email) => ({ email, itens: diretosQueLimitam(p.arvore, p.idEquipe, email, p.grants) }))
    .filter((x) => x.itens.length > 0);
  if (!achados.length) return [];
  const linhas = achados
    .map((x) => `${p.nomeDe(x.email)}: ${x.itens.map((i) => `${i.nome} (${i.nivel ? rotuloNivel(i.nivel) : "acesso direto"})`).join(", ")}`)
    .join(" · ");
  const tirar = await confirmar({
    title: "Acesso direto que limita o papel na equipe",
    description:
      `${linhas}. Esse acesso direto vale mais do que o da equipe "${p.nomeEquipe}" (a equipe entra pelo espaço ou pela pasta), ` +
      `então a pessoa ficaria presa nele. "Tirar o acesso direto" deixa valer o papel da equipe. Em "Cancelar", a pessoa entra ` +
      `na equipe e o acesso direto continua.`,
    confirmLabel: "Tirar o acesso direto",
    variant: "primary",
  });
  if (!tirar) return [];
  return achados.flatMap((x) => x.itens.map((i): Passo => ({ op: "pessoa", email: x.email, tipo: i.tipo, id: i.id, nivel: null })));
}
