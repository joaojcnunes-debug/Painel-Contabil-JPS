"use client";

import { useQuery } from "@tanstack/react-query";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * <img> de um arquivo do Storage (bucket privado — no Painel, `anexos`).
 * Gera uma URL assinada (1 h) a partir do caminho salvo. blob:/data:/http(s) de fora
 * do Storage é mostrado direto (prévia de upload etc.).
 */
export default function StorageImg({
  stored,
  bucket = "anexos",
  alt = "",
  className,
  fallback = null,
  loading,
  width,
  height,
}: {
  stored: string | null | undefined;
  bucket?: string;
  alt?: string;
  className?: string;
  fallback?: React.ReactNode;
  loading?: "lazy" | "eager";
  width?: number;
  height?: number;
}) {
  const direto = !stored || /^(blob:|data:|https?:)/i.test(stored);
  const { data: assinada } = useQuery({
    queryKey: ["storage-img", bucket, stored],
    enabled: !direto,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const sb = createSupabaseBrowserClient();
      const { data, error } = await sb.storage.from(bucket).createSignedUrl(stored as string, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
  });

  if (!stored) return <>{fallback}</>;
  const src = direto ? stored : assinada;
  if (!src) return <span className={className} aria-hidden="true" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} referrerPolicy="no-referrer" loading={loading} width={width} height={height} />;
}
