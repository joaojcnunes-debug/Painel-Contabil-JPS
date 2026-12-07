import FormularioPublico from "@/components/gestao/FormularioPublico";

// Rota pública: /f/[token] — formulário da Gestão (Etapa 6: usa a rota /api/gestao/form, não mais a Edge Function).
export const metadata = { title: "Solicitação · JSP Contabilidade" };

export default async function FormularioPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <FormularioPublico token={token} />;
}
