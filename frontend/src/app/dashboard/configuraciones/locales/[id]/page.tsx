'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import AlmacenDireccionForm from '@/components/configuraciones/AlmacenDireccionForm';
import { LocalDetalle } from '@/types/almacen';

const ROLES_EDICION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'SOPORTE_TI'];

export default function LocalDetallePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const localId = Number(params?.id);

  const [detalle, setDetalle] = useState<LocalDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(
    searchParams?.get('creado') === '1' ? 'Local registrado correctamente.' : null,
  );
  const [puedeEditar, setPuedeEditar] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const rol = String(JSON.parse(stored).rol || '').toUpperCase();
        setPuedeEditar(ROLES_EDICION.includes(rol));
      }
    } catch {}
  }, []);

  const cargar = useCallback(async () => {
    if (!Number.isFinite(localId) || localId <= 0) {
      setErrorApi('Identificador de local inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorApi(null);
    try {
      const res = await api.get(`/locales/${localId}`);
      setDetalle(res.data?.data || null);
    } catch (err: any) {
      setErrorApi(err.response?.data?.message || 'No se pudo cargar el detalle del local.');
    } finally {
      setLoading(false);
    }
  }, [localId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const handleActualizar = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    setExito(null);
    try {
      const { tipo: _ignored, ...rest } = payload;
      const res = await api.put(`/locales/${localId}`, rest);
      setDetalle(res.data?.data || null);
      setExito('Cambios del local guardados correctamente.');
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar el local.');
    } finally {
      setGuardando(false);
    }
  };

  if (loading) {
    return <div className="card py-12 text-center text-sm text-text-sec">Cargando local...</div>;
  }

  if (!detalle) {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-error">{errorApi || 'Local no encontrado.'}</p>
        <Link href="/dashboard/configuraciones/locales" className="btn-secondary text-sm inline-block">
          ← Volver a Locales
        </Link>
      </div>
    );
  }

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
            <span className="text-text-main font-medium">{detalle.codigo}</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">{detalle.nombre}</h1>
        </div>
        <Link href="/dashboard/configuraciones/locales" className="btn-secondary text-sm">
          ← Volver a Locales
        </Link>
      </div>

      {/* Tarjeta de almacén asignado */}
      <div className="card p-4 flex flex-wrap items-center justify-between gap-4 bg-bg-layout">
        <div>
          <div className="text-xs font-semibold uppercase text-text-sec">
            Almacén Asignado (Regla 1 Local → 1 Almacén)
          </div>
          {detalle.almacenId ? (
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-white border border-border-main font-bold">
                {detalle.almacenCodigo}
              </span>
              <span className="text-sm font-bold text-text-main">{detalle.almacenNombre}</span>
            </div>
          ) : (
            <p className="text-sm text-amber-800 font-medium mt-1">
              Este local aún no tiene un almacén asignado.
            </p>
          )}
        </div>
        <Link href="/dashboard/almacen/almacenes" className="btn-primary text-xs">
          Gestionar Asignación en Almacén →
        </Link>
      </div>

      {exito && (
        <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800 font-medium">
          {exito}
        </div>
      )}

      <AlmacenDireccionForm
        modo="editar"
        entidadFija="LOCAL"
        soloLectura={!puedeEditar}
        inicial={detalle}
        guardando={guardando}
        errorApi={errorApi}
        onConfirmarGuardar={handleActualizar}
        cancelHref="/dashboard/configuraciones/locales"
      />

      {/* Historial inmutable */}
      {detalle.historial.length > 0 && (
        <div className="card space-y-3">
          <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
            Historial de Cambios y Asignaciones
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="table-header border-b border-border-main">
                  <th className="py-2 px-3">Fecha</th>
                  <th className="py-2 px-3">Acción</th>
                  <th className="py-2 px-3">Resumen</th>
                  <th className="py-2 px-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-main">
                {detalle.historial.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2 px-3 whitespace-nowrap font-mono">
                      {new Date(h.createdAt).toLocaleString('es-PE')}
                    </td>
                    <td className="py-2 px-3 font-semibold">{h.accion}</td>
                    <td className="py-2 px-3">{h.resumenCambio || '-'}</td>
                    <td className="py-2 px-3">{h.usuarioNombre || 'Sistema'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
