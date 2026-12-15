'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import AlmacenDireccionForm from '@/components/configuraciones/AlmacenDireccionForm';
import { AlmacenConfigDetalle, LocalListItem } from '@/types/almacen';

const ROLES_EDICION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO', 'SOPORTE_TI'];

export default function AlmacenDetallePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const almacenId = Number(params?.id);

  const [detalle, setDetalle] = useState<AlmacenConfigDetalle | null>(null);
  const [localesActivos, setLocalesActivos] = useState<LocalListItem[]>([]);
  const [localParaAsignar, setLocalParaAsignar] = useState<string>('');
  const [asignando, setAsignando] = useState(false);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(
    searchParams?.get('creado') === '1' ? 'Almacén registrado correctamente.' : null,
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
    if (!Number.isFinite(almacenId) || almacenId <= 0) {
      setErrorApi('Identificador de almacén inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorApi(null);
    try {
      const [resDet, resLoc] = await Promise.all([
        api.get(`/almacen/ubicaciones/${almacenId}`),
        api.get('/locales', { params: { estado: 'ACTIVO', page: 1, limit: 100 } }),
      ]);
      setDetalle(resDet.data?.data || null);
      setLocalesActivos(resLoc.data?.data?.items || []);
    } catch (err: any) {
      setErrorApi(err.response?.data?.message || 'No se pudo cargar el detalle del almacén.');
    } finally {
      setLoading(false);
    }
  }, [almacenId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const handleActualizar = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    setExito(null);
    try {
      const res = await api.put(`/almacen/ubicaciones/${almacenId}`, {
        ...payload,
        tipo: 'ALMACEN',
      });
      setDetalle(res.data?.data || null);
      setExito('Cambios del almacén guardados correctamente.');
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar el almacén.');
    } finally {
      setGuardando(false);
    }
  };

  const handleAsignarLocal = async () => {
    const locId = Number(localParaAsignar);
    if (!locId) return;
    setAsignando(true);
    setErrorApi(null);
    setExito(null);
    try {
      await api.patch(`/locales/${locId}/asignar-almacen`, { almacenId });
      setLocalParaAsignar('');
      setExito('Local asignado correctamente a este almacén.');
      await cargar();
    } catch (err: any) {
      setErrorApi(err.response?.data?.message || 'No se pudo asignar el local.');
    } finally {
      setAsignando(false);
    }
  };

  const handleDesasignarLocal = async (locId: number) => {
    setAsignando(true);
    setErrorApi(null);
    setExito(null);
    try {
      await api.patch(`/locales/${locId}/asignar-almacen`, { almacenId: null });
      setExito('Local desasignado de este almacén.');
      await cargar();
    } catch (err: any) {
      setErrorApi(err.response?.data?.message || 'No se pudo desasignar el local.');
    } finally {
      setAsignando(false);
    }
  };

  if (loading) {
    return <div className="card py-12 text-center text-sm text-text-sec">Cargando almacén...</div>;
  }

  if (!detalle) {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-error">{errorApi || 'Almacén no encontrado.'}</p>
        <Link href="/dashboard/almacen/almacenes" className="btn-secondary text-sm inline-block">
          ← Volver a Almacenes
        </Link>
      </div>
    );
  }

  const localesAsignados = detalle.localesAsignados || [];
  const localesDisponiblesParaAsignar = localesActivos.filter((l) => l.almacenId !== almacenId);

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
            <span className="text-text-main font-medium">{detalle.codigo}</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">{detalle.nombre}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link href={`/dashboard/almacen/kardex?almacenId=${almacenId}`} className="btn-secondary text-sm">
            Ver Kardex
          </Link>
          <Link href="/dashboard/almacen/almacenes" className="btn-secondary text-sm">
            ← Volver a Almacenes
          </Link>
        </div>
      </div>

      {exito && (
        <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800 font-medium">
          {exito}
        </div>
      )}

      {/* Sección de asignación de Locales a este Almacén */}
      <div className="card space-y-4">
        <div className="border-b border-border-main pb-2">
          <h2 className="text-base font-semibold text-text-main">
            Locales Asignados a este Almacén (1 Local → 1 Almacén)
          </h2>
          <p className="text-xs text-text-sec mt-0.5">
            Cada local asignado aquí utilizará automáticamente este almacén para validar y descontar stock en entregas de Distintivos.
          </p>
        </div>

        {localesAsignados.length === 0 ? (
          <p className="text-xs text-text-sec">No hay locales asignados actualmente a este almacén.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {localesAsignados.map((l) => (
              <div
                key={l.id}
                className="p-3 rounded-lg border border-border-main bg-bg-layout flex items-center justify-between gap-2"
              >
                <div>
                  <div className="font-mono text-xs text-text-sec">{l.codigo}</div>
                  <div className="text-sm font-semibold text-text-main">{l.nombre}</div>
                </div>
                {puedeEditar && (
                  <button
                    type="button"
                    disabled={asignando}
                    onClick={() => handleDesasignarLocal(l.id)}
                    className="text-xs font-semibold text-error hover:underline disabled:opacity-50"
                  >
                    Desasignar
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {puedeEditar && detalle.activo && localesDisponiblesParaAsignar.length > 0 && (
          <div className="pt-2 border-t border-border-main flex flex-wrap items-end gap-2">
            <div className="flex-1 min-w-[240px]">
              <label htmlFor="sel-local-asignar" className="label-field text-xs">
                Asignar un Local a este Almacén
              </label>
              <select
                id="sel-local-asignar"
                value={localParaAsignar}
                onChange={(e) => setLocalParaAsignar(e.target.value)}
                className="input-field bg-white text-sm"
              >
                <option value="">Seleccione un local...</option>
                {localesDisponiblesParaAsignar.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.codigo} — {l.nombre}
                    {l.almacenNombre ? ` (actualmente en: ${l.almacenNombre})` : ' (sin almacén)'}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              disabled={!localParaAsignar || asignando}
              onClick={handleAsignarLocal}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {asignando ? 'Asignando...' : 'Asignar Local'}
            </button>
          </div>
        )}
      </div>

      <AlmacenDireccionForm
        modo="editar"
        entidadFija="ALMACEN"
        soloLectura={!puedeEditar}
        inicial={detalle}
        guardando={guardando}
        errorApi={errorApi}
        onConfirmarGuardar={handleActualizar}
        cancelHref="/dashboard/almacen/almacenes"
      />

      {detalle.historial.length > 0 && (
        <div className="card space-y-3">
          <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
            Historial de Cambios del Almacén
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
