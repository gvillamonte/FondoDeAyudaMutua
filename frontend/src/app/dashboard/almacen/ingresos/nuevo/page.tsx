'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import IngresoForm, { IngresoSubmitPayload } from '@/components/almacen/IngresoForm';

export default function NuevoIngresoAlmacenPage() {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRegistrar = async (payload: IngresoSubmitPayload) => {
    setGuardando(true);
    setError(null);
    try {
      const res = await api.post('/almacen/ingresos', payload);
      const nuevoId = res.data?.data?.id;
      const estadoParam = payload.confirmarInmediatamente ? 'confirmado' : 'borrador';
      router.push(
        nuevoId
          ? `/dashboard/almacen/ingresos/${nuevoId}?creado=${estadoParam}`
          : '/dashboard/almacen/ingresos',
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo registrar el ingreso.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <Link href="/dashboard/almacen/ingresos" className="hover:text-primary">
              Ingresos de Almacén
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Nuevo Ingreso</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Registrar Ingreso de Almacén</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Registre la entrada de productos indicando origen, tipo (con documento o compra rápida), detalle de ítems y adjuntos de respaldo.
          </p>
        </div>

        <Link href="/dashboard/almacen/ingresos" className="btn-secondary text-sm">
          ← Volver al listado
        </Link>
      </div>

      <IngresoForm
        modo="crear"
        onSubmit={handleRegistrar}
        guardando={guardando}
        errorExterno={error}
      />
    </div>
  );
}
