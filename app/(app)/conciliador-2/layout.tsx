import { MenuConciliador } from "@/components/conciliador2/Menu";
import { ProvedorNovidades } from "@/components/conciliador2/Novidades";
import "./conciliador.css";

// Conciliador 2.0: o Conciliador Web inteiro dentro do Painel (dados nas tabelas conc_* da migration 38).
// O aviso de Atualizações fica dentro de .conc2 para usar as cores do Conciliador.
export default function LayoutConciliador({ children }: { children: React.ReactNode }) {
  return (
    <div className="conc2 space-y-4">
      <ProvedorNovidades>
        <MenuConciliador />
        {children}
      </ProvedorNovidades>
    </div>
  );
}
