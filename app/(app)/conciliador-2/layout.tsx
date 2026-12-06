import { MenuConciliador } from "@/components/conciliador2/Menu";
import "./conciliador.css";

// Conciliador 2.0: o Conciliador Web inteiro dentro do Painel (dados nas tabelas conc_* da migration 38).
export default function LayoutConciliador({ children }: { children: React.ReactNode }) {
  return (
    <div className="conc2 space-y-4">
      <MenuConciliador />
      {children}
    </div>
  );
}
