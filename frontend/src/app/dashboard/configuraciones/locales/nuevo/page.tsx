'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import AlmacenDireccionForm from '@/components/configuraciones/AlmacenDireccionForm';

export default function NuevoLocalPage() {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  const handleCrear = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    try {
      const { tipo: _ignored, ...rest } = payload;
      const res = await api.post('/locales', rest);
      const id = res.data?.data?.id;
      router.push(id ? `/dashboard/configuraciones/locales/${id}?creado=1` : '/dashboard/configuraciones/locales');
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo registrar el local.');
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
            <Link href="/dashboard/configuraciones/locales" className="hover:text-primary">
              Locales
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Nuevo Local</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Registrar Nuevo Local / Sede</h1>
        </div>
        <Link href="/dashboard/configuraciones/locales" className="btn-secondary text-sm">
          ← Volver a Locales
        </Link>
      </div>

      <AlmacenDireccionForm
        modo="crear"
        entidadFija="LOCAL"
        guardando={guardando}
        errorApi={errorApi}
        onConfirmarGuardar={handleCrear}
        cancelHref="/dashboard/configuraciones/locales"
      />
    </div>
  );
}
