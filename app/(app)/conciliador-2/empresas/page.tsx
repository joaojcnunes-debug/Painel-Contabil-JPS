"use client";

import { useEffect, useMemo, useState } from "react";
import { CampoConta, ListaPlano } from "@/components/conciliador2/CampoConta";
import { formatarCnpj } from "@/lib/conciliador2/cnpj";
import { dados, type ContaBancaria, type Empresa } from "@/lib/conciliador2/dados";
import { chaveDoRotulo } from "@/lib/conciliador2/modelos";
import type { Conta } from "@/lib/conciliador2/plano";

const nomeEmpresa = (e: Empresa) => [e.codigoAlterdata, e.nome].filter(Boolean).join(" - ");

export default function PaginaEmpresas() {
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [contas, setContas] = useState<ContaBancaria[]>([]);
  const [plano, setPlano] = useState<Conta[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  const mapa = useMemo(() => new Map(plano.map((c) => [c.codigo, c])), [plano]);

  const recarregar = async () => {
    setEmpresas(await dados().empresas());
    setContas(await dados().contasBancarias());
  };
  useEffect(() => { recarregar(); dados().plano().then(setPlano); }, []);

  async function salvarEmpresa(e: Empresa, campo: "nome" | "codigoAlterdata", valor: string) {
    if (e[campo] === valor) return;
    await dados().salvarEmpresa({ ...e, [campo]: valor });
    recarregar();
  }
  async function salvarConta(c: ContaBancaria, mudanca: Partial<ContaBancaria>) {
    setMsg(null);
    try {
      await dados().salvarContaBancaria({ ...c, ...mudanca });
      if (mudanca.empresaId !== undefined) {
        const e = empresas.find((x) => x.id === mudanca.empresaId);
        setMsg({ ok: true, texto: `Conta ${c.rotulo} ${e ? `ligada a ${nomeEmpresa(e)}` : "ficou sem empresa"}.` });
      }
    } catch (e) { setMsg({ ok: false, texto: `Não salvei: ${(e as Error).message}` }); }
    recarregar();
  }
  async function incluirConta(empresaId: string, rotulo: string, contaContabil: string): Promise<boolean> {
    setMsg(null);
    const chave = chaveDoRotulo(rotulo);
    if (!chave) { setMsg({ ok: false, texto: "Informe banco, agência e conta (ex.: 237 / 1234 - 567890-1)." }); return false; }
    const existe = contas.find((c) => c.chave === chave);
    if (existe && existe.empresaId && existe.empresaId !== empresaId && empresas.some((e) => e.id === existe.empresaId)) {
      const dona = empresas.find((e) => e.id === existe.empresaId)!;
      if (!confirm(`A conta ${existe.rotulo} já está cadastrada em ${nomeEmpresa(dona)}. Passar para esta empresa?`)) return false;
    }
    try {
      await dados().salvarContaBancaria({ id: existe?.id, chave, rotulo: rotulo.trim(), empresaId,
        contaContabil: contaContabil || existe?.contaContabil || "" });
      setMsg({ ok: true, texto: existe ? `Conta ${rotulo.trim()} (já cadastrada) ligada a esta empresa.` : `Conta ${rotulo.trim()} incluída.` });
      await recarregar();
      return true;
    } catch (e) { setMsg({ ok: false, texto: `Não salvei: ${(e as Error).message}` }); return false; }
  }

  const semEmpresa = contas.filter((c) => !c.empresaId || !empresas.some((e) => e.id === c.empresaId));
  return (
    <div className="space-y-4">
      <ListaPlano contas={plano} />
      <div className="cartao space-y-2">
        <h1 className="text-lg font-semibold">Empresas e contas bancárias</h1>
        <p className="text-slate-600">
          São cadastradas ao gerar o arquivo do Alterdata. Aqui dá para corrigir o código da empresa no Alterdata, incluir
          a conta bancária de uma empresa, mudar a empresa de uma conta e a conta contábil usada com cada conta bancária
          (ela é preenchida sozinha na próxima conciliação dessa conta).
        </p>
        {msg && <p className={msg.ok ? "text-[var(--verde)]" : "text-[var(--vermelho)]"}>{msg.texto}</p>}
      </div>
      {semEmpresa.length > 0 && (
        <div className="cartao space-y-2 border-amber-300">
          <h2 className="font-semibold">Contas bancárias sem empresa</h2>
          <p className="text-sm text-slate-600">Escolha a empresa de cada uma na coluna “Empresa”.</p>
          <TabelaContas contas={semEmpresa} mapa={mapa} empresas={empresas} salvar={salvarConta} />
        </div>
      )}
      {empresas.map((e) => (
        <div key={e.id} className="cartao space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input className="campo w-20" defaultValue={e.codigoAlterdata} placeholder="Código" title="Código no Alterdata"
              onBlur={(ev) => salvarEmpresa(e, "codigoAlterdata", ev.target.value.trim())} />
            <input className="campo w-[28rem] max-w-full font-medium" defaultValue={e.nome}
              onBlur={(ev) => salvarEmpresa(e, "nome", ev.target.value.trim())} />
            <span className="text-slate-600">{e.cnpj ? formatarCnpj(e.cnpj) : "sem CNPJ"}</span>
          </div>
          <TabelaContas contas={contas.filter((c) => c.empresaId === e.id)} mapa={mapa} empresas={empresas} salvar={salvarConta} />
          <NovaConta mapa={mapa} incluir={(rotulo, conta) => incluirConta(e.id, rotulo, conta)} />
        </div>
      ))}
      {!empresas.length && !contas.length && <p className="text-slate-500">Nada cadastrado ainda.</p>}
    </div>
  );
}

function TabelaContas({ contas, mapa, empresas, salvar }: {
  contas: ContaBancaria[]; mapa: Map<string, Conta>; empresas: Empresa[];
  salvar: (c: ContaBancaria, m: Partial<ContaBancaria>) => void;
}) {
  if (!contas.length) return <p className="text-sm text-slate-500">Nenhuma conta bancária.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-100 text-left">
          <tr><th className="px-2 py-1">Banco / Agência - Conta</th><th className="px-2 py-1">Conta contábil do banco</th>
            <th className="px-2 py-1">Empresa</th></tr>
        </thead>
        <tbody>
          {contas.map((c) => (
            <tr key={c.id} className="border-t">
              <td className="px-2 py-1">
                <input className="campo w-72" defaultValue={c.rotulo}
                  onBlur={(e) => e.target.value.trim() !== c.rotulo && salvar(c, { rotulo: e.target.value.trim() })} />
              </td>
              <td className="px-2 py-1">
                <CampoConta codigo={c.contaContabil} contas={mapa} largura="w-80"
                  onEscolher={(cod) => salvar(c, { contaContabil: cod })} />
              </td>
              <td className="px-2 py-1">
                <select className={`campo max-w-xs ${c.empresaId && empresas.some((e) => e.id === c.empresaId) ? "" : "border-amber-400 bg-amber-50"}`}
                  value={c.empresaId && empresas.some((e) => e.id === c.empresaId) ? c.empresaId : ""} aria-label={`Empresa da conta ${c.rotulo}`}
                  onChange={(e) => salvar(c, { empresaId: e.target.value || null })}>
                  <option value="">— sem empresa —</option>
                  {empresas.map((e) => <option key={e.id} value={e.id}>{nomeEmpresa(e)}</option>)}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NovaConta({ mapa, incluir }: { mapa: Map<string, Conta>; incluir: (rotulo: string, conta: string) => Promise<boolean> }) {
  const [aberta, setAberta] = useState(false);
  const [rotulo, setRotulo] = useState("");
  const [conta, setConta] = useState("");
  if (!aberta) return <button className="botao text-sm" onClick={() => setAberta(true)}>+ Conta bancária</button>;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded bg-slate-50 p-2">
      <input className="campo w-72" autoFocus placeholder="Banco / Agência - Conta (ex.: 237 / 1234 - 567890-1)" value={rotulo}
        onChange={(e) => setRotulo(e.target.value)} />
      <CampoConta codigo={conta} contas={mapa} largura="w-80" placeholder="Conta contábil do banco" onEscolher={setConta} />
      <button className="botao-principal" onClick={async () => {
        if (await incluir(rotulo, conta)) { setRotulo(""); setConta(""); setAberta(false); }
      }}>Incluir</button>
      <button className="botao" onClick={() => setAberta(false)}>Cancelar</button>
    </div>
  );
}
