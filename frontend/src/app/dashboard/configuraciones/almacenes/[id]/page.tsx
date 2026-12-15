'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import AlmacenDireccionForm from '@/components/configuraciones/AlmacenDireccionForm';
import { AlmacenConfigDetalle } from '@/types/almacen';

const ROLES_EDICION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'SOPORTE_TI'];

export default function EditarConfigAlmacenPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = Number(params?.id);

  const [detalle, setDetalle] = useState<AlmacenConfigDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [errorApi, setErrorApi] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(() =>
    searchParams?.get('creado') === '1'
      ? 'Almacén / Local registrado correctamente en la configuración.'
      : null,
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

  const cargarDetalle = useCallback(async () => {
    if (!Number.isFinite(id) || id <= 0) {
      setErrorApi('Identificador inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorApi(null);
    try {
      const res = await api.get(`/almacen/ubicaciones/${id}`);
      setDetalle(res.data?.data || null);
    } catch (err: any) {
      setErrorApi(err.response?.data?.message || 'No se pudo cargar la configuración del almacén/local.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    cargarDetalle();
  }, [cargarDetalle]);

  const handleGuardar = async (payload: any) => {
    setGuardando(true);
    setErrorApi(null);
    setMensajeExito(null);
    try {
      const res = await api.put(`/almacen/ubicaciones/${id}`, payload);
      setDetalle(res.data?.data || detalle);
      setMensajeExito(
        'Cambios guardados y auditados correctamente. El nuevo nombre y dirección ya están vigentes en todo el sistema.',
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorApi(Array.isArray(msg) ? msg.join('. ') : msg || 'Error al guardar los cambios.');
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
            <span className="text-text-main font-medium">{detalle?.codigo || `#${id}`}</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">
            {puedeEditar ? 'Editar Almacén / Local' : 'Detalle de Almacén / Local'}
            {detalle ? ` — ${detalle.nombre}` : ''}
          </h1>
        </div>

        <Link href="/dashboard/configuraciones/almacenes" className="btn-secondary text-sm">
          ← Volver al listado
        </Link>
      </div>

      {mensajeExito && (
        <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800 font-medium">
          {mensajeExito}
        </div>
      )}

      {loading ? (
        <div className="card text-sm text-text-sec py-12 text-center">Cargando configuración...</div>
      ) : detalle ? (
        <>
          <AlmacenDireccionForm
            key={detalle.updatedAt}
            modo="editar"
            soloLectura={!puedeEditar}
            inicial={detalle}
            guardando={guardando}
            errorApi={errorApi}
            onConfirmarGuardar={handleGuardar}
            cancelHref="/dashboard/configuraciones/almacenes"
          />

          {/* Historial Inmutable de Cambios */}
          <div className="card space-y-3">
            <div className="border-b border-border-main pb-2">
              <h2 className="text-base font-semibold text-text-main">
                Historial de Cambios ({detalle.historial.length})
              </h2>
              <p className="text-xs text-text-sec mt-0.5">
                Registro inmutable de modificaciones en nombre, estado y direcciones (usuario, fecha/hora y valores anteriores vs. nuevos).
              </p>
            </div>

            {detalle.historial.length === 0 ? (
              <p className="text-sm text-text-sec py-4">
                Aún no se registran modificaciones históricas para este almacén/local.
              </p>
            ) : (
              <div className="overflow-x-auto border border-border-main rounded-lg">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="table-header border-b border-border-main">
                      <th className="py-2 px-3">Fecha / Hora</th>
                      <th className="py-2 px-3">Usuario</th>
                      <th className="py-2 px-3">Acción</th>
                      <th className="py-2 px-3">Resumen / Valores Anteriores → Nuevos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-main">
                    {detalle.historial.map((h) => (
                      <tr key={h.id}>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono text-text-sec">
                          {new Date(h.createdAt).toLocaleString('es-PE')}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium text-text-main">
                          {h.usuarioNombre || 'Sistema'}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className={h.accion === 'CREATE' ? 'badge-approved' : 'badge-paid'}>
                            {h.accion}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          {h.resumenCambio && (
                            <div className="font-semibold text-text-main">{h.resumenCambio}</div>
                          )}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                            {h.valoresAnteriores && (
                              <div className="p-2 rounded bg-slate-50 border border-border-main">
                                <div className="font-bold text-text-sec uppercase">Anterior</div>
                                <div>Nombre: {h.valoresAnteriores.nombre || '-'}</div>
                                <div>Dir.: {h.valoresAnteriores.direccionPrincipal || '-'}</div>
                              </div>
                            )}
                            {h.valoresNuevos && (
                              <div className="p-2 rounded bg-green-50/50 border border-green-200">
                                <div className="font-bold text-success uppercase">Nuevo</div>
                                <div>Nombre: {h.valoresNuevos.nombre || '-'}</div>
                                <div>Dir.: {h.valoresNuevos.direccionPrincipal || '-'}</div>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="card text-sm text-error">{errorApi || 'Registro no encontrado.'}</div>
      )}
    </div>
  );
}
