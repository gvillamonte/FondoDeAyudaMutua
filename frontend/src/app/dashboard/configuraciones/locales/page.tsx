'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { LocalListItem } from '@/types/almacen';

const ROLES_EDICION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'SOPORTE_TI'];

export default function ConfiguracionLocalesPage() {
  const [items, setItems] = useState<LocalListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [ubicacionInput, setUbicacionInput] = useState('');
  const [ubicacion, setUbicacion] = useState('');
  const [sinAlmacen, setSinAlmacen] = useState<'TODOS' | 'SI' | 'NO'>('TODOS');
  const [estado, setEstado] = useState<'TODOS' | 'ACTIVO' | 'INACTIVO'>('TODOS');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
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

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setUbicacion(ubicacionInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput, ubicacionInput]);

  const cargarListado = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = { page, limit, estado };
      if (search) params.search = search;
      if (ubicacion) params.ubicacion = ubicacion;
      if (sinAlmacen !== 'TODOS') params.sinAlmacen = sinAlmacen;

      const res = await api.get('/locales', { params });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.pagination?.total ?? 0);
      setTotalPages(data?.pagination?.totalPages ?? 1);
    } catch (err: any) {
      setError(
        err.response?.status === 403
          ? 'No cuenta con permisos para acceder a la configuración de locales.'
          : err.response?.data?.message || 'No se pudo cargar el listado de locales.',
      );
    } finally {
      setLoading(false);
    }
  }, [page, limit, estado, sinAlmacen, search, ubicacion]);

  useEffect(() => {
    cargarListado();
  }, [cargarListado]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Configuraciones</span> <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Locales</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">
            Configuración de Locales y Sedes
          </h1>
          <p className="text-sm text-text-sec mt-0.5">
            Administración de locales/puntos de atención del CIP Cusco. La asignación de almacén a cada local (1 Local → 1 Almacén) se realiza desde{' '}
            <Link href="/dashboard/almacen/almacenes" className="text-[#8f0404] font-semibold hover:underline">
              Almacén → Almacenes
            </Link>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/almacen/almacenes" className="btn-secondary text-sm">
            Ir a Almacenes y Asignaciones
          </Link>
          {puedeEditar && (
            <Link href="/dashboard/configuraciones/locales/nuevo" className="btn-primary text-sm">
              + Nuevo Local
            </Link>
          )}
        </div>
      </div>

      {/* Filtros */}
      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label htmlFor="loc-search" className="label-field text-xs">
              Buscar (Código, Nombre, Dirección o Almacén)
            </label>
            <input
              id="loc-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ej: LOC-CENTRO, Sede, Larapa..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="loc-ubicacion" className="label-field text-xs">
              Ubicación (Distrito / Provincia)
            </label>
            <input
              id="loc-ubicacion"
              type="text"
              value={ubicacionInput}
              onChange={(e) => setUbicacionInput(e.target.value)}
              placeholder="Ej: San Jerónimo, Cusco"
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="loc-almacen-filtro" className="label-field text-xs">
              Asignación Almacén
            </label>
            <select
              id="loc-almacen-filtro"
              value={sinAlmacen}
              onChange={(e) => { setSinAlmacen(e.target.value as 'TODOS' | 'SI' | 'NO'); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="TODOS">Todos</option>
              <option value="NO">Con almacén</option>
              <option value="SI">Sin almacén</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="loc-estado-filtro" className="label-field text-xs">Estado</label>
            <select
              id="loc-estado-filtro"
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
            <label htmlFor="loc-limit" className="label-field text-xs">Filas</label>
            <select
              id="loc-limit"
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

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="table-header border-b border-border-main text-xs">
                <th className="py-3 px-4">Código</th>
                <th className="py-3 px-4">Local / Sede</th>
                <th className="py-3 px-4">Almacén Asignado (1:1)</th>
                <th className="py-3 px-4">Dirección Principal</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    Cargando locales...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    No se encontraron locales con los filtros aplicados.
                  </td>
                </tr>
              ) : (
                items.map((loc) => (
                  <tr key={loc.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono font-bold text-text-main whitespace-nowrap">
                      {loc.codigo}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-text-main">{loc.nombre}</div>
                      <div className="text-xs text-text-sec">
                        {loc.responsable ? `Resp.: ${loc.responsable}` : 'Sin responsable'}
                        {loc.telefono ? ` • Tel.: ${loc.telefono}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {loc.almacenId ? (
                        <div>
                          <span className="inline-block px-2 py-0.5 rounded text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            {loc.almacenNombre}
                          </span>
                          <div className="text-[11px] font-mono text-text-sec mt-0.5">
                            {loc.almacenCodigo}
                          </div>
                        </div>
                      ) : (
                        <Link
                          href="/dashboard/almacen/almacenes"
                          className="inline-block px-2 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100"
                        >
                          Sin almacén asignado →
                        </Link>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-text-main max-w-xs">
                      <div className="truncate">{loc.direccionPrincipal}</div>
                      {loc.totalDirecciones > 1 && (
                        <span className="text-[11px] text-[#8f0404] font-medium">
                          +{loc.totalDirecciones - 1} dirección(es) adicional(es)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <span className={loc.activo ? 'badge-approved' : 'badge-rejected'}>
                        {loc.activo ? 'Activo' : 'Inactivo'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <Link
                        href={`/dashboard/configuraciones/locales/${loc.id}`}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202]"
                      >
                        {puedeEditar ? 'Editar / Ver' : 'Ver Detalle'}
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
          <span>
            Mostrando <strong className="text-text-main">{items.length}</strong> de{' '}
            <strong className="text-text-main">{total}</strong> local(es)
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
