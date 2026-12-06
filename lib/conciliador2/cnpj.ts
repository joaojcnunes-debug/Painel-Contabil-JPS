// Razão social pelo CNPJ (BrasilAPI e, de reserva, CNPJ.ws). Só o CNPJ da empresa sai do navegador.
export const soDigitos = (s: string) => (s ?? "").replace(/\D/g, "");

export function formatarCnpj(s: string): string {
  const d = soDigitos(s);
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : s;
}

/** Confere os dígitos verificadores (evita consultar CNPJ digitado pela metade). */
export function cnpjValido(cnpj: string): boolean {
  const d = soDigitos(cnpj);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  for (const tam of [12, 13]) {
    const pesos = [...Array.from({ length: tam - 8 }, (_, i) => tam - 7 - i), 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = pesos.reduce((s, p, i) => s + Number(d[i]) * p, 0);
    const dv = soma % 11 < 2 ? 0 : 11 - (soma % 11);
    if (Number(d[tam]) !== dv) return false;
  }
  return true;
}

export async function consultarRazaoSocial(cnpj: string): Promise<string> {
  const d = soDigitos(cnpj);
  if (!cnpjValido(d)) return "";
  for (const url of [`https://brasilapi.com.br/api/cnpj/v1/${d}`, `https://publica.cnpj.ws/cnpj/${d}`]) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!r.ok) continue;
      const nome = String((await r.json())?.razao_social ?? "").trim();
      if (nome) return nome;
    } catch {
      // tenta o próximo serviço
    }
  }
  return "";
}
