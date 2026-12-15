'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import AlmacenDireccionForm from '@/components/configuraciones/AlmacenDireccionForm';

export default function NuevoConfigAlmacenPage() {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  const handleCrear = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    try {
      const res = await api.post('/almacen/ubicaciones', payload);
      const nuevoId = res.data?.data?.id;
      router.push(
        nuevoId
          ? `/dashboard/configuraciones/almacenes/${nuevoId}?creado=1`
          : '/dashboard/configuraciones/almacenes',
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'Error al registrar almacén/local.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Configuraciones</span> <span className="mx-1">/</span>
            <Link href="/dashboard/configuraciones/almacenes" className="hover:text-primary">
              Almacenes y Locales
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Nuevo</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Registrar Nuevo Almacén o Local</h1>
        </div>
        <Link href="/dashboard/configuraciones/almacenes" className="btn-secondary text-sm">
          ← Volver al listado
        </Link>
      </div>

      <AlmacenDireccionForm
        modo="crear"
        guardando={guardando}
        errorApi={errorApi}
        onConfirmarGuardar={handleCrear}
        cancelHref="/dashboard/configuraciones/almacenes"
      />
    </div>
  );
}
