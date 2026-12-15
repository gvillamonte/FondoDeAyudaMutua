'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import AlmacenDireccionForm from '@/components/configuraciones/AlmacenDireccionForm';

export default function NuevoAlmacenPage() {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  const handleCrear = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    try {
      const res = await api.post('/almacen/ubicaciones', {
        ...payload,
        tipo: 'ALMACEN',
      });
      const id = res.data?.data?.id;
      router.push(id ? `/dashboard/almacen/almacenes/${id}?creado=1` : '/dashboard/almacen/almacenes');
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo registrar el almacén.');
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
            <Link href="/dashboard/almacen/almacenes" className="hover:text-primary">
              Almacenes
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Nuevo Almacén</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Registrar Nuevo Almacén</h1>
        </div>
        <Link href="/dashboard/almacen/almacenes" className="btn-secondary text-sm">
          ← Volver a Almacenes
        </Link>
      </div>

      <AlmacenDireccionForm
        modo="crear"
        entidadFija="ALMACEN"
        guardando={guardando}
        errorApi={errorApi}
        onConfirmarGuardar={handleCrear}
        cancelHref="/dashboard/almacen/almacenes"
      />
    </div>
  );
}
