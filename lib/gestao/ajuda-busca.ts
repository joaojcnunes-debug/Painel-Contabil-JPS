// Ajuda da Gestão (0.3.357): os tipos do conteúdo e a busca. Puro, com teste.

export type BlocoAjuda =
  | { tipo: "p"; texto: string }
  | { tipo: "lista"; itens: string[] }
  | { tipo: "passos"; itens: string[] }
  | { tipo: "dica"; texto: string }
  | { tipo: "tabela"; cabecalho: string[]; linhas: string[][] };

export interface TopicoAjuda {
  id: string;
  grupo: string;
  titulo: string;
  resumo?: string;
  blocos: BlocoAjuda[];
}

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\*\*/g, "");

/** Todo o texto de um tópico (título, resumo e blocos), para a busca. */
export function textoDoTopico(t: TopicoAjuda): string {
  const blocos = t.blocos.map((b) =>
    b.tipo === "p" || b.tipo === "dica" ? b.texto : b.tipo === "tabela" ? [...b.cabecalho, ...b.linhas.flat()].join(" ") : b.itens.join(" "),
  );
  return norm([t.grupo, t.titulo, t.resumo ?? "", ...blocos].join(" "));
}

/** Os tópicos que têm TODAS as palavras da busca (sem acento, sem caixa). Busca vazia = todos. */
export function filtrarAjuda(topicos: TopicoAjuda[], busca: string): TopicoAjuda[] {
  const palavras = norm(busca).split(/\s+/).filter((p) => p.length > 1);
  if (!palavras.length) return topicos;
  return topicos.filter((t) => {
    const txt = textoDoTopico(t);
    return palavras.every((p) => txt.includes(p));
  });
}
