'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { AlmacenConfigListItem, LocalListItem } from '@/types/almacen';

const ROLES_EDICION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO', 'SOPORTE_TI'];

export default function AlmacenAlmacenesPage() {
  const [items, setItems] = useState<AlmacenConfigListItem[]>([]);
  const [locales, setLocales] = useState<LocalListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [ubicacionInput, setUbicacionInput] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [estado, setEstado] = useState<'TODOS' | 'ACTIVO' | 'INACTIVO'>('TODOS');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [puedeEditar, setPuedeEditar] = useState(false);

  // Panel de asignación de almacenes a locales (regla 1 Local -> 1 Almacén)
  const [mostrarAsignacion, setMostrarAsignacion] = useState(false);
  const [guardandoLocalId, setGuardandoLocalId] = useState<number | null>(null);
  const [almacenesActivos, setAlmacenesActivos] = useState<AlmacenConfigListItem[]>([]);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const rol = String(JSON.parse(stored).rol || '').toUpperCase();
        setPuedeEditar(ROLES_EDICION.includes(rol));
      }
    } catch {}
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setUbicacion(ubicacionInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput, ubicacionInput]);

  const cargarTodo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = { page, limit, tipo: 'ALMACEN', estado };
      if (search) params.search = search;
      if (ubicacion) params.ubicacion = ubicacion;

      const [resAlm, resAlmAct, resLoc] = await Promise.all([
        api.get('/almacen/ubicaciones', { params }),
        api.get('/almacen/ubicaciones', { params: { tipo: 'ALMACEN', estado: 'ACTIVO', page: 1, limit: 100 } }),
        api.get('/locales', { params: { estado: 'ACTIVO', page: 1, limit: 100 } }),
      ]);

      const dataAlm = resAlm.data?.data;
      setItems(dataAlm?.items || []);
      setTotal(dataAlm?.pagination?.total ?? 0);
      setTotalPages(dataAlm?.pagination?.totalPages ?? 1);
      setAlmacenesActivos(resAlmAct.data?.data?.items || []);
      setLocales(resLoc.data?.data?.items || []);
    } catch (err: any) {
      setError(
        err.response?.status === 403
          ? 'No cuenta con permisos para acceder a la gestión de almacenes.'
          : err.response?.data?.message || 'No se pudo cargar el listado de almacenes.',
      );
    } finally {
      setLoading(false);
    }
  }, [page, limit, estado, search, ubicacion]);

  useEffect(() => {
    cargarTodo();
  }, [cargarTodo]);

  const handleAsignarAlmacenALocal = async (local: LocalListItem, nuevoAlmacenId: number | null) => {
    setGuardandoLocalId(local.id);
    setError(null);
    setExito(null);
    try {
      await api.patch(`/locales/${local.id}/asignar-almacen`, {
        almacenId: nuevoAlmacenId,
      });
      const almObj = almacenesActivos.find((a) => a.id === nuevoAlmacenId);
      setExito(
        nuevoAlmacenId && almObj
          ? `Almacén "${almObj.nombre}" asignado correctamente al local "${local.nombre}".`
          : `Se desasignó el almacén del local "${local.nombre}".`,
      );
      await cargarTodo();
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar la asignación.');
    } finally {
      setGuardandoLocalId(null);
    }
  };

  const localesSinAlmacen = locales.filter((l) => !l.almacenId).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Almacenes</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">
            Almacén — Gestión de Almacenes y Asignación a Locales
          </h1>
          <p className="text-sm text-text-sec mt-0.5">
            Administre los depósitos físicos de inventario y asigne el almacén correspondiente a cada Local institucional (1 Local → 1 Almacén) para el control de entregas y transferencias.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMostrarAsignacion((v) => !v)}
            className="btn-secondary text-sm border-[#8f0404] text-[#8f0404] hover:bg-rose-50 inline-flex items-center gap-2"
          >
            <span>{mostrarAsignacion ? 'Ocultar Asignación a Locales' : 'Asignar Almacén a Locales'}</span>
            {localesSinAlmacen > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900">
                {localesSinAlmacen} sin asignar
              </span>
            )}
          </button>
          {puedeEditar && (
            <Link href="/dashboard/almacen/almacenes/nuevo" className="btn-primary text-sm">
              + Nuevo Almacén
            </Link>
          )}
        </div>
      </div>

      {exito && (
        <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800 font-medium">
          {exito}
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Panel de Asignación 1 Local -> 1 Almacén */}
      {mostrarAsignacion && (
        <div className="card border-[#8f0404]/30 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-3">
            <div>
              <h2 className="text-base font-bold text-text-main">
                Asignación de Almacén por Local (1 Local → 1 Almacén)
              </h2>
              <p className="text-xs text-text-sec mt-0.5">
                Seleccione el almacén que abastece y descuenta stock para cada local institucional (usado en Distintivos, Transferencias y Kardex).
              </p>
            </div>
            <Link
              href="/dashboard/configuraciones/locales"
              className="text-xs font-semibold text-[#8f0404] hover:underline"
            >
              Administrar Locales en Configuraciones →
            </Link>
          </div>

          {locales.length === 0 ? (
            <p className="text-sm text-text-sec py-4 text-center">
              No existen locales activos registrados. Cree locales desde Configuraciones → Locales.
            </p>
          ) : (
            <div className="overflow-x-auto border border-border-main rounded-lg">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="table-header border-b border-border-main text-xs">
                    <th className="py-2.5 px-4">Local / Sede</th>
                    <th className="py-2.5 px-4">Dirección Principal</th>
                    <th className="py-2.5 px-4">Almacén Asignado</th>
                    <th className="py-2.5 px-4 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-main">
                  {locales.map((loc) => (
                    <tr key={loc.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4">
                        <div className="font-mono text-xs text-text-sec">{loc.codigo}</div>
                        <div className="font-semibold text-text-main">{loc.nombre}</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-text-sec max-w-xs truncate">
                        {loc.direccionPrincipal}
                      </td>
                      <td className="py-2.5 px-4">
                        <select
                          aria-label={`Almacén asignado para ${loc.nombre}`}
                          disabled={!puedeEditar || guardandoLocalId === loc.id}
                          value={loc.almacenId ?? ''}
                          onChange={(e) => {
                            const val = e.target.value ? Number(e.target.value) : null;
                            handleAsignarAlmacenALocal(loc, val);
                          }}
                          className="input-field bg-white text-xs py-1.5 min-w-[240px] disabled:bg-slate-100"
                        >
                          <option value="">— Sin almacén asignado —</option>
                          {almacenesActivos.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.codigo} — {a.nombre}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {guardandoLocalId === loc.id ? (
                          <span className="text-xs text-text-sec">Guardando...</span>
                        ) : loc.almacenId ? (
                          <span className="badge-approved">Asignado</span>
                        ) : (
                          <span className="badge-pending">Pendiente</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Filtros de Almacenes */}
      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label htmlFor="alm-search" className="label-field text-xs">
              Buscar Almacén (Código, Nombre o Dirección)
            </label>
            <input
              id="alm-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ej: ALM-CENTRAL, Eventos, Larapa..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="alm-ubicacion" className="label-field text-xs">
              Ubicación (Distrito / Provincia)
            </label>
            <input
              id="alm-ubicacion"
              type="text"
              value={ubicacionInput}
              onChange={(e) => setUbicacionInput(e.target.value)}
              placeholder="Ej: San Jerónimo, Cusco"
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="alm-estado" className="label-field text-xs">Estado</label>
            <select
              id="alm-estado"
              value={estado}
              onChange={(e) => { setEstado(e.target.value as 'TODOS' | 'ACTIVO' | 'INACTIVO'); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="TODOS">Todos</option>
              <option value="ACTIVO">Activos</option>
              <option value="INACTIVO">Inactivos</option>
            </select>
          </div>

          <div className="md:col-span-1">
            <label htmlFor="alm-limit" className="label-field text-xs">Filas</label>
            <select
              id="alm-limit"
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tabla de Almacenes */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="table-header border-b border-border-main text-xs">
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Almacén</th>
                <th className="py-3 px-4">Locales Asignados</th>
                <th className="py-3 px-4">Dirección Principal</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    Cargando almacenes...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    No se encontraron almacenes con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                items.map((alm) => {
                  const asignados = alm.localesAsignados || [];
                  return (
                    <tr key={alm.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono font-bold text-text-main whitespace-nowrap">
                        {alm.codigo}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-text-main">{alm.nombre}</div>
                        <div className="text-xs text-text-sec">
                          {alm.responsable ? `Resp.: ${alm.responsable}` : 'Sin responsable'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {asignados.length === 0 ? (
                          <span className="text-xs text-text-sec italic">Sin locales asignados</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {asignados.map((l) => (
                              <span
                                key={l.id}
                                className="px-2 py-0.5 rounded text-xs font-medium bg-slate-100 border border-border-main text-text-main"
                              >
                                {l.nombre}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-text-main max-w-xs">
                        <div className="truncate">{alm.direccionPrincipal}</div>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span className={alm.activo ? 'badge-approved' : 'badge-rejected'}>
                          {alm.activo ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/dashboard/almacen/kardex?almacenId=${alm.id}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border-main bg-white text-text-main hover:bg-slate-50"
                          >
                            Kardex
                          </Link>
                          <Link
                            href={`/dashboard/almacen/almacenes/${alm.id}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202]"
                          >
                            {puedeEditar ? 'Editar / Ver' : 'Ver Detalle'}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
          <span>
            Mostrando <strong className="text-text-main">{items.length}</strong> de{' '}
            <strong className="text-text-main">{total}</strong> almacén(es)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn-secondary py-1 px-3 text-xs disabled:opacity-40"
            >
              Anterior
            </button>
            <span className="font-medium text-text-main">
              Página {page} de {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="btn-secondary py-1 px-3 text-xs disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
