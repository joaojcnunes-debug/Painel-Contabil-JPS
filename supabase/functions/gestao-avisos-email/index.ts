// Edge Function: gestao-avisos-email  (Etapa 4 da Gestão no Painel Contábil)
//
// Envia por e-mail os avisos da Gestão (atribuição, comentário, menção, status, prazo, aprovação, coluna que a
// pessoa segue, mensagem de automação…). Os avisos nascem por gatilho no banco (gestao_notificacoes) já com a
// preferência de cada pessoa aplicada (quem desligou "Por e-mail" não entra na fila).
// Porte do lib/gestao/avisos-email.ts do JCN (lá rodava no Node, com nodemailer); aqui é Deno + denomailer, igual às
// outras funções do Painel, e com as cores da JSP.
//
// Quem chama: o pg_cron (job "gestao-avisos-email", a cada 2 minutos) — ver supabase/migrations/41_*.sql.
// Proteção: além do JWT do Supabase, exige o cabeçalho x-gestao-token igual ao segredo "gestao_avisos_token" do
// Vault (gerado ao acaso no banco pela migração 41; o cron lê de lá e o banco confere — ninguém vê o valor).
//
// Fila sem duplicar: gestao_aviso_email_reservar(p_limite) reserva no banco (outra chamada não pega o mesmo aviso);
// gestao_aviso_email_concluir(id, ok, erro) marca enviado ou conta a tentativa (até 5).
//
// Modos (POST, corpo JSON opcional):
//   {}                         → envia os avisos pendentes (até 20 por chamada)
//   { "dry_run": true }        → não reserva nem envia; só conta quantos estão na fila
//   { "teste_para": "x@y" }    → manda UM e-mail de exemplo para esse endereço (dados fictícios; a fila não muda)
//
// Secrets: GMAIL_USER, GMAIL_APP_PASSWORD (já usados pelas outras funções),
//          EMAIL_FROM_NAME (opcional), APP_URL (opcional; padrão https://painel-contabil-jps.vercel.app).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

interface AvisoReservado {
  id: string;
  destinatario: string;
  nome: string | null;
  tipo: string;
  titulo: string;
  id_tarefa: string | null;
  id_quadro: string | null;
  tarefa_titulo: string | null;
  quadro_nome: string | null;
  prazo: string | null;
  mensagem: string | null;
}

const ROTULO_TIPO: Record<string, string> = {
  atribuicao: "Você foi atribuído a uma tarefa",
  seguidor: "Você agora segue uma tarefa",
  status: "Uma tarefa sua mudou de status",
  comentario: "Novo comentário numa tarefa sua",
  mencao: "Você foi mencionado num comentário",
  comentario_atribuido: "Um comentário foi atribuído a você",
  prazo_atendimento: "Prazo de atendimento de uma tarefa",
  quadro: "Nova tarefa numa lista sua",
  prazo: "Prazo de uma tarefa sua",
  aprovacao: "Pedido de aprovação",
  automacao: "Mensagem automática da Gestão",
  etapa: "Uma tarefa entrou numa coluna que você segue",
  acesso: "Pedido de acesso à Gestão",
};

const APP_URL_PADRAO = "https://painel-contabil-jps.vercel.app";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-gestao-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}

function esc(s: string | null | undefined): string {
  return (s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function fmtData(iso: string | null): string | null {
  if (!iso) return null;
  const [a, m, d] = iso.slice(0, 10).split("-");
  return a && m && d ? `${d}/${m}/${a}` : null;
}

/** Mesmo endereço do "Copiar link" da tarefa (lib/gestao/link-tarefa.ts). */
function linkTarefa(appUrl: string, a: { id_quadro: string | null; id_tarefa: string | null }): string {
  const qs = new URLSearchParams();
  if (a.id_quadro) qs.set("quadro", a.id_quadro);
  if (a.id_tarefa) qs.set("tarefa", a.id_tarefa);
  const q = qs.toString();
  return `${appUrl.replace(/\/+$/, "")}/gestao${q ? `?${q}` : ""}`;
}

function montarEmailAviso(a: AvisoReservado, appUrl: string): { assunto: string; html: string } {
  const assunto = `[Gestão JSP] ${a.titulo}`.slice(0, 200);
  const primeiro = (a.nome ?? "").trim().split(/\s+/)[0];
  const linhas: [string, string][] = [];
  if (a.tarefa_titulo) linhas.push(["Tarefa", a.tarefa_titulo]);
  if (a.quadro_nome) linhas.push(["Lista", a.quadro_nome]);
  const prazo = fmtData(a.prazo);
  if (prazo) linhas.push(["Prazo", prazo]);
  const tabela = linhas
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#6b6b5a;">${esc(k)}</td><td style="padding:4px 0;color:#2A3014;font-weight:600;">${esc(v)}</td></tr>`)
    .join("");
  const html = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gestão JSP</title></head>
<body style="margin:0;padding:0;background:#F4EFE0;font-family:Arial,Helvetica,sans-serif;color:#2A3014;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 16px;">
    <table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #E3DBC4;">
      <tr><td style="background:#2A3014;padding:18px 24px;color:#ffffff;">
        <span style="font-family:Georgia,serif;font-size:20px;font-weight:bold;color:#D9C48A;">JSP</span>
        <span style="font-size:14px;font-weight:700;margin-left:8px;">Gestão</span>
      </td></tr>
      <tr><td style="padding:24px;">
        <p style="margin:0 0 6px;color:#6b6b5a;font-size:13px;">${esc(ROTULO_TIPO[a.tipo] ?? "Aviso da Gestão")}</p>
        <h2 style="margin:0 0 16px;font-size:18px;line-height:1.35;color:#2A3014;">${primeiro ? `${esc(primeiro)}, ` : ""}${esc(a.titulo)}</h2>
        ${a.mensagem ? `<p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#3f4530;white-space:pre-line;">${esc(a.mensagem)}</p>` : ""}
        ${tabela ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px;font-size:14px;">${tabela}</table>` : ""}
        <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#4A5326;border-radius:8px;">
          <a href="${esc(linkTarefa(appUrl, a))}" style="display:inline-block;padding:11px 24px;font-weight:700;color:#ffffff;text-decoration:none;font-size:14px;">Abrir no painel →</a>
        </td></tr></table>
      </td></tr>
      <tr><td style="padding:12px 24px;background:#F8F5EC;border-top:1px solid #E3DBC4;color:#6b6b5a;font-size:12px;">
        Você recebe este e-mail porque é responsável, seguidor ou foi mencionado nesta tarefa.
        Para parar, desligue "Por e-mail" no seu nome, no topo da Gestão.<br>© JSP Contabilidade Personalizada
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { assunto, html };
}

const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  // O token só existe no Vault (gerado no banco pela migração 41); o banco confere (gestao_avisos_token_confere,
  // só service_role). Assim ele não passa por ninguém nem fica em secret/arquivo.
  const recebido = req.headers.get("x-gestao-token") ?? "";
  if (recebido.length < 32) return json({ error: "Não autorizado" }, 401);
  const { data: confere, error: errTok } = await admin.rpc("gestao_avisos_token_confere", { p_token: recebido });
  if (errTok || confere !== true) return json({ error: "Não autorizado" }, 401);

  try {
    const GMAIL_USER = Deno.env.get("GMAIL_USER")?.trim();
    // A senha de app vem em 4 grupos com espaço ("abcd efgh ijkl mnop"); o SMTP quer sem espaço.
    const GMAIL_APP_PASSWORD = Deno.env.get("GMAIL_APP_PASSWORD")?.replace(/\s+/g, "");
    const FROM_NAME = Deno.env.get("EMAIL_FROM_NAME") ?? "JSP Contabilidade";
    const APP_URL = Deno.env.get("APP_URL") ?? APP_URL_PADRAO;
    // Sem Gmail não reserva nada: os avisos ficam na fila (nada se perde) e o sino continua funcionando.
    if (!GMAIL_USER || !GMAIL_APP_PASSWORD) return json({ error: "GMAIL_USER ou GMAIL_APP_PASSWORD não configurados" }, 500);
    const FROM = `${FROM_NAME} <${GMAIL_USER}>`;

    let body: { dry_run?: boolean; teste_para?: string; limite?: number } = {};
    try { body = await req.json(); } catch { /* corpo vazio é ok */ }

    if (body.dry_run) {
      const { count, error } = await admin
        .from("gestao_notificacoes")
        .select("id", { count: "exact", head: true })
        .eq("email_enviado", false)
        .lt("email_tentativas", 5);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, modo: "dry_run", na_fila: count ?? 0 });
    }

    const smtpNovo = () => new SMTPClient({
      connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: GMAIL_USER, password: GMAIL_APP_PASSWORD } },
    });

    if (body.teste_para) {
      const para = String(body.teste_para).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) return json({ error: "teste_para inválido" }, 400);
      const exemplo: AvisoReservado = {
        id: "exemplo", destinatario: para, nome: "Teste", tipo: "atribuicao",
        titulo: "Você foi atribuído: Tarefa de exemplo (teste do e-mail)",
        id_tarefa: null, id_quadro: null, tarefa_titulo: "Tarefa de exemplo (fictícia)",
        quadro_nome: "Lista de teste", prazo: new Date().toISOString().slice(0, 10),
        mensagem: "Este é um e-mail de teste dos avisos da Gestão. Nenhuma tarefa real foi alterada.",
      };
      const { assunto, html } = montarEmailAviso(exemplo, APP_URL);
      const smtp = smtpNovo();
      try {
        await smtp.send({ from: FROM, to: para, subject: assunto, html });
        return json({ ok: true, modo: "teste", destinatario: para, remetente: GMAIL_USER });
      } catch (e) {
        // remetente (só o endereço, nunca a senha): para conferir qual conta do Gmail está no secret GMAIL_USER.
        return json({ ok: false, modo: "teste", remetente: GMAIL_USER, erro: (e instanceof Error ? e.message : String(e)).slice(0, 200) }, 500);
      } finally {
        await smtp.close();
      }
    }

    const limite = Math.min(50, Math.max(1, Number(body.limite) || 20));
    const { data, error } = await admin.rpc("gestao_aviso_email_reservar", { p_limite: limite });
    if (error) return json({ error: error.message }, 500);
    const avisos = (data ?? []) as AvisoReservado[];
    if (avisos.length === 0) return json({ ok: true, enviados: 0, falhas: 0 });

    let enviados = 0;
    let falhas = 0;
    const smtp = smtpNovo();
    try {
      for (const a of avisos) {
        let erro: string | null = null;
        try {
          const { assunto, html } = montarEmailAviso(a, APP_URL);
          await smtp.send({ from: FROM, to: a.destinatario, subject: assunto, html });
        } catch (e) {
          // Sem a senha no texto: o denomailer não a inclui na mensagem de erro.
          erro = (e instanceof Error ? e.message : "falha").slice(0, 200);
        }
        const ok = erro === null;
        await admin.rpc("gestao_aviso_email_concluir", { p_id: a.id, p_ok: ok, p_erro: erro });
        if (ok) enviados++; else falhas++;
        await pausa(300);   // Gmail: um envio de cada vez, sem rajada
      }
    } finally {
      await smtp.close();
    }
    return json({ ok: true, enviados, falhas });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
