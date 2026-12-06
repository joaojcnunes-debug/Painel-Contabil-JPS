import { cn } from "@/lib/utils";

/** Linhas "carregando" das telas da Gestão (veio do JCN; o Painel tem só o PageLoadingSkeleton). */
export default function LoadingSkeleton({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn("space-y-2.5", className)}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-11 w-full animate-pulse rounded-lg bg-gray-100" style={{ opacity: 1 - i * 0.08 }} />
      ))}
    </div>
  );
}
