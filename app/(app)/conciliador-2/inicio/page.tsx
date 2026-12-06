"use client";

// Início: a primeira tela depois do login. Boas-vindas com a marca, a conciliação aberta (se houver), atalhos para
// o trabalho do dia e um resumo do escritório. Só lê; nada é gravado aqui.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useSessao } from "@/components/conciliador2/Acesso";
import { dados, type ConciliacaoResumo, type Importacao } from "@/lib/conciliador2/dados";
import { formatarData } from "@/lib/conciliador2/modelos";
import { memoria, type Rascunho } from "@/lib/conciliador2/rascunho";
import type { Regra } from "@/lib/conciliador2/regras";

type Resumo = { conciliacoes: ConciliacaoResumo[]; importacoes: Importacao[]; regras: Regra[]; empresas: number };

const saudacao = () => { const h = new Date().getHours(); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; };
const hoje = () => {
  const t = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  return t.charAt(0).toUpperCase() + t.slice(1); // "Segunda-feira, 30 de novembro de 2026"
};
const periodo = (c: ConciliacaoResumo) =>
  c.periodoInicio && c.periodoFim ? `${formatarData(c.periodoInicio)} a ${formatarData(c.periodoFim)}` : "";

const ATALHOS = [
  { href: "/conciliador-2", titulo: "Conciliar extrato", texto: "Abra o OFX, PDF, Excel ou CSV do banco, classifique e gere o arquivo do Alterdata.",
    icone: "M4 4h16v16H4zM8 9h8M8 13h8M8 17h5", principal: true },
  { href: "/conciliador-2/regras", titulo: "Regras", texto: "O que classifica sozinho: crie, teste e ajuste as regras do escritório.",
    icone: "M4 6h16M4 12h10M4 18h6M17 15l3 3-3 3" },
  { href: "/conciliador-2/historico", titulo: "Histórico", texto: "Conciliações salvas e arquivos gerados: reabra, baixe de novo ou desfaça.",
    icone: "M12 8v4l3 2M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" },
  { href: "/conciliador-2/plano", titulo: "Plano de contas", texto: "As contas do Alterdata usadas como contrapartida.",
    icone: "M4 5h16M4 10h16M4 15h10M4 20h10" },
  { href: "/conciliador-2/empresas", titulo: "Empresas e contas", texto: "Clientes do escritório e as contas bancárias de cada um.",
    icone: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6" },
];

export default function PaginaInicio() {
  const sessao = useSessao();
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erro, setErro] = useState("");
  // lida depois de montar: a Conciliação guarda a conciliação aberta ao sair, depois que esta página já desenhou
  const [aberta, setAberta] = useState<Rascunho | null>(null);
  const [agora, setAgora] = useState({ saudacao: "Olá", hoje: "" }); // pelo relógio deste computador

  useEffect(() => {
    setAberta(memoria.rascunho);
    setAgora({ saudacao: saudacao(), hoje: hoje() });
    Promise.all([dados().conciliacoes(), dados().importacoes(), dados().regras(), dados().empresas()])
      .then(([conciliacoes, importacoes, regras, empresas]) => setResumo({ conciliacoes, importacoes, regras, empresas: empresas.length }))
      .catch((e) => setErro((e as Error).message));
  }, []);

  const esc = sessao?.acesso.escritorio;
  const mes = new Date().toISOString().slice(0, 7);
  const comPendencia = resumo?.conciliacoes.filter((c) => c.pendentes > 0) ?? [];
  const arquivosMes = resumo?.importacoes.filter((i) => i.criadoEm.slice(0, 7) === mes).length ?? 0;
  const ativas = resumo?.regras.filter((r) => r.ativa !== false).length ?? 0;
  const pausadas = (resumo?.regras.length ?? 0) - ativas;

  return (
    <div className="space-y-5">
      {/* boas-vindas com a marca */}
      <section className="relative overflow-hidden rounded-xl bg-[var(--marca)] px-8 py-7 text-white">
        <div className="relative flex flex-wrap items-center gap-6">
          <div className="text-3xl font-bold tracking-tight">
            Conciliador <span className="text-[var(--dourado)]">2.0</span>
          </div>
          <div className="ml-2 border-l border-white/20 pl-6">
            <h1 className="text-2xl font-semibold" data-testid="saudacao">
              {agora.saudacao}{sessao?.nome ? `, ${sessao.nome.split(" ")[0]}` : ""}!
            </h1>
            <p className="text-white/75">
              {esc ? <><b className="text-white">{esc.nome}</b> · </> : null}<span>{agora.hoje}</span>
            </p>
          </div>
        </div>
      </section>

      {/* conciliação que ficou aberta ao sair da tela */}
      {aberta && (
        <Link href="/conciliador-2" data-testid="continuar"
          className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-[var(--azul)] bg-blue-50 px-5 py-4 hover:bg-blue-100">
          <Icone d="M5 12h14M13 6l6 6-6 6" />
          <span>
            <span className="block font-semibold text-[var(--azul)]">Continuar a conciliação de {aberta.arquivo}</span>
            <span className="text-sm text-slate-600">
              {[aberta.empresa.nome, `${aberta.ext.lancamentos.length} lançamentos`].filter(Boolean).join(" · ")}
              {!aberta.salvo && <span className="ml-2 rounded bg-amber-100 px-1.5 text-xs text-amber-900">⚠ alterações não salvas</span>}
            </span>
          </span>
          <span className="botao-principal ml-auto">Continuar</span>
        </Link>
      )}

      {/* atalhos */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {ATALHOS.map((a) => (
          <Link key={a.href} href={a.href} data-testid={`atalho-${a.href}`}
            className={`group flex flex-col gap-2 rounded-xl border p-4 transition hover:-translate-y-0.5 hover:shadow-md ${a.principal
              ? "border-[var(--azul)] bg-[var(--azul)] text-white" : "border-[var(--borda)] bg-white"}`}>
            <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${a.principal ? "bg-white/15" : "bg-blue-50 text-[var(--azul)]"}`}>
              <Icone d={a.icone} />
            </span>
            <span className="font-semibold">{a.titulo}</span>
            <span className={`text-sm ${a.principal ? "text-white/80" : "text-slate-500"}`}>{a.texto}</span>
          </Link>
        ))}
      </section>

      {/* resumo do escritório */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Resumo do escritório">
        <Numero rotulo="Conciliações salvas" valor={resumo?.conciliacoes.length} nota="no Histórico" />
        <Numero rotulo="Com lançamentos pendentes" valor={resumo ? comPendencia.length : undefined}
          nota={comPendencia.length ? "têm lançamento sem conta" : "nenhuma pendência"} alerta={comPendencia.length > 0} />
        <Numero rotulo="Arquivos gerados no mês" valor={resumo ? arquivosMes : undefined} nota="para o Alterdata" />
        <Numero rotulo="Regras ativas" valor={resumo ? ativas : undefined}
          nota={pausadas ? `${pausadas} pausada(s) · ${resumo?.empresas ?? 0} empresas` : `${resumo?.empresas ?? 0} empresas cadastradas`} />
      </section>

      {erro && <p className="rounded bg-red-50 px-3 py-2 text-[var(--vermelho)]">Não consegui carregar o resumo: {erro}</p>}

      {/* últimas conciliações */}
      <section className="cartao space-y-2">
        <div className="flex items-center">
          <h2 className="font-semibold">Últimas conciliações</h2>
          <Link href="/conciliador-2/historico" className="ml-auto text-sm text-[var(--azul)] hover:underline">Ver todas no Histórico →</Link>
        </div>
        {!resumo ? <p className="text-sm text-slate-500">Carregando…</p>
          : !resumo.conciliacoes.length ? (
            <p className="text-sm text-slate-500">Nenhuma conciliação salva ainda. Comece em <Link href="/conciliador-2" className="text-[var(--azul)] underline">Conciliar extrato</Link>.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr><th className="py-1">Empresa</th><th>Conta</th><th>Período</th><th>Arquivo</th><th className="text-right">Pendentes</th>
                  <th className="text-right">Salva em</th><th /></tr>
              </thead>
              <tbody>
                {resumo.conciliacoes.slice(0, 6).map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="py-1.5 font-medium">{c.empresaNome || "—"}</td>
                    <td>{c.contaRotulo}</td>
                    <td className="whitespace-nowrap">{periodo(c)}</td>
                    <td className="max-w-56 truncate text-slate-500" title={c.arquivoOrigem}>{c.arquivoOrigem}</td>
                    <td className="text-right">
                      {c.pendentes ? <span className="rounded bg-amber-100 px-1.5 text-amber-900">⚠ {c.pendentes}</span>
                        : <span className="text-[var(--verde)]">✔ 0</span>}
                    </td>
                    <td className="text-right whitespace-nowrap text-slate-500">{new Date(c.salvoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</td>
                    <td className="pl-3 text-right"><Link href={`/conciliador-2?conciliacao=${c.id}`} className="botao py-1">Abrir</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>
    </div>
  );
}

function Numero({ rotulo, valor, nota, alerta }: { rotulo: string; valor: number | undefined; nota: string; alerta?: boolean }) {
  return (
    <div className="rounded-xl border border-[var(--borda)] bg-white px-4 py-3">
      <span className="text-sm text-slate-500">{rotulo}</span>
      <span className="block text-3xl font-semibold tabular-nums text-[var(--texto)]">{valor ?? "…"}</span>
      <span className={`text-xs ${alerta ? "text-amber-800" : "text-slate-500"}`}>{alerta && "⚠ "}{nota}</span>
    </div>
  );
}

function Icone({ d }: { d: string }) {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
  );
}
