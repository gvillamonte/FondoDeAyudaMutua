'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import TransferenciaForm from '@/components/almacen/TransferenciaForm';

export default function NuevaTransferenciaPage() {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  const handleCrear = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    try {
      const res = await api.post('/almacen/transferencias', payload);
      const id = res.data?.data?.id;
      router.push(
        id ? `/dashboard/almacen/transferencias/${id}?creado=1` : '/dashboard/almacen/transferencias',
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo registrar la transferencia.');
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
            <Link href="/dashboard/almacen/transferencias" className="hover:text-primary">
              Transferencias
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Nueva Transferencia</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Nueva Transferencia entre Almacenes</h1>
        </div>
        <Link href="/dashboard/almacen/transferencias" className="btn-secondary text-sm">
          ← Volver al listado
        </Link>
      </div>

      <TransferenciaForm
        modo="crear"
        guardando={guardando}
        errorApi={errorApi}
        onSubmit={handleCrear}
        cancelHref="/dashboard/almacen/transferencias"
      />
    </div>
  );
}
