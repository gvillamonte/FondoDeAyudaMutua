import { Suspense } from 'react';
import { CartaPoderPublica } from '@/components/distintivo/CartaPoderPublica';

export default function CartaPoderDistintivoPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center text-sm text-[#64748B]">
          Cargando plataforma de autorización...
        </div>
      }
    >
      <CartaPoderPublica />
    </Suspense>
  );
}
