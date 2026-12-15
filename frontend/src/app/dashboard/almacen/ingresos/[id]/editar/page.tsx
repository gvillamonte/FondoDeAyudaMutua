'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import api from '@/lib/api';
import { IngresoDetalle } from '@/types/almacen';
import IngresoForm, { IngresoSubmitPayload } from '@/components/almacen/IngresoForm';

export default function EditarIngresoAlmacenPage() {
  const params = useParams();
  const router = useRouter();
  const ingresoId = Number(params?.id);

  const [ingreso, setIngreso] = useState<IngresoDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(ingresoId) || ingresoId <= 0) {
      setError('Identificador de ingreso inválido.');
      setLoading(false);
      return;
    }

    let mounted = true;
    api
      .get(`/almacen/ingresos/${ingresoId}`)
      .then((res) => {
        if (!mounted) return;
        setIngreso(res.data?.data || null);
      })
      .catch((err: any) => {
        if (mounted) {
          setError(err.response?.data?.message || 'No se pudo cargar el ingreso para edición.');
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [ingresoId]);

  const handleActualizar = async (payload: IngresoSubmitPayload) => {
    setGuardando(true);
    setError(null);
    try {
      const { adjuntos, confirmarInmediatamente, ...rest } = payload;
      await api.put(`/almacen/ingresos/${ingresoId}`, {
        ...rest,
        adjuntosNuevos: adjuntos,
      });
      router.push(`/dashboard/almacen/ingresos/${ingresoId}?editado=1`);
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar el borrador.');
    } finally {
      setGuardando(false);
    }
  };

  if (loading) {
    return <div className="card text-sm text-text-sec py-12 text-center">Cargando ingreso...</div>;
  }

  if (!ingreso) {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-error">{error || 'Ingreso no encontrado.'}</p>
        <Link href="/dashboard/almacen/ingresos" className="btn-secondary inline-block text-sm">
          ← Volver al listado
        </Link>
      </div>
    );
  }

  if (ingreso.estado !== 'BORRADOR') {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-warning font-medium">
          El ingreso {ingreso.codigo} está en estado {ingreso.estado} y no puede editarse. Solo se editan borradores.
        </p>
        <Link
          href={`/dashboard/almacen/ingresos/${ingreso.id}`}
          className="btn-primary inline-block text-sm"
        >
          Ver Detalle del Ingreso
        </Link>
      </div>
    );
  }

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
            <Link href={`/dashboard/almacen/ingresos/${ingreso.id}`} className="hover:text-primary">
              {ingreso.codigo}
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Editar Borrador</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Editar Borrador {ingreso.codigo}</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Actualice cabecera, productos o agregue nuevos adjuntos antes de confirmar el ingreso.
          </p>
        </div>

        <Link href={`/dashboard/almacen/ingresos/${ingreso.id}`} className="btn-secondary text-sm">
          ← Volver al detalle
        </Link>
      </div>

      <IngresoForm
        modo="editar"
        ingresoInicial={ingreso}
        onSubmit={handleActualizar}
        guardando={guardando}
        errorExterno={error}
      />
    </div>
  );
}
