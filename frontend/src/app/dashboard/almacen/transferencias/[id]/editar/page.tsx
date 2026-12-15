'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import api from '@/lib/api';
import TransferenciaForm from '@/components/almacen/TransferenciaForm';
import { TransferenciaDetalle } from '@/types/almacen';

export default function EditarTransferenciaPage() {
  const params = useParams();
  const router = useRouter();
  const trfId = Number(params?.id);

  const [trf, setTrf] = useState<TransferenciaDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(trfId) || trfId <= 0) {
      setErrorApi('Identificador inválido.');
      setLoading(false);
      return;
    }
    let mounted = true;
    api
      .get(`/almacen/transferencias/${trfId}`)
      .then((res) => {
        if (mounted) setTrf(res.data?.data || null);
      })
      .catch((err: any) => {
        if (mounted) setErrorApi(err.response?.data?.message || 'No se pudo cargar la transferencia.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [trfId]);

  const handleActualizar = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    try {
      await api.put(`/almacen/transferencias/${trfId}`, payload);
      router.push(`/dashboard/almacen/transferencias/${trfId}?actualizado=1`);
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar la transferencia.');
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
            <span className="text-text-main font-medium">Editar {trf?.codigo || `#${trfId}`}</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">
            Editar Borrador de Transferencia {trf ? `— ${trf.codigo}` : ''}
          </h1>
        </div>
        <Link href={`/dashboard/almacen/transferencias/${trfId}`} className="btn-secondary text-sm">
          ← Volver al detalle
        </Link>
      </div>

      {loading ? (
        <div className="card py-12 text-center text-sm text-text-sec">Cargando borrador...</div>
      ) : trf && trf.estado !== 'BORRADOR' ? (
        <div className="card space-y-3">
          <p className="text-sm text-error font-medium">
            Solo se pueden editar transferencias en estado BORRADOR (estado actual: {trf.estado}).
          </p>
          <Link href={`/dashboard/almacen/transferencias/${trfId}`} className="btn-secondary text-sm inline-block">
            Ver detalle
          </Link>
        </div>
      ) : trf ? (
        <TransferenciaForm
          modo="editar"
          inicial={trf}
          guardando={guardando}
          errorApi={errorApi}
          onSubmit={handleActualizar}
          cancelHref={`/dashboard/almacen/transferencias/${trfId}`}
        />
      ) : (
        <div className="card text-sm text-error">{errorApi || 'Transferencia no encontrada.'}</div>
      )}
    </div>
  );
}
