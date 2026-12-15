'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import {
  KardexCatalogos,
  KardexMovimientoItem,
  KardexResumen,
} from '@/types/almacen';

const ETIQUETA_TIPO: Record<string, { label: string; cls: string }> = {
  INGRESO: { label: 'Ingreso', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  SALIDA: { label: 'Salida', cls: 'bg-rose-50 text-rose-800 border-rose-200' },
  MERMA: { label: 'Merma', cls: 'bg-red-50 text-red-800 border-red-200' },
  REVERSION_MERMA: { label: 'Rev. Merma', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  REVERSION_INGRESO: { label: 'Rev. Ingreso', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  TRANSFERENCIA_SALIDA: { label: 'Transf. Salida', cls: 'bg-orange-50 text-orange-800 border-orange-200' },
  TRANSFERENCIA_ENTRADA: { label: 'Transf. Entrada', cls: 'bg-blue-50 text-blue-800 border-blue-200' },
  REVERSION_TRANSFERENCIA: { label: 'Rev. Transf.', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  AJUSTE: { label: 'Ajuste', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
};

function enlaceReferencia(m: KardexMovimientoItem): string | null {
  if (!m.referenciaId) return null;
  if (m.referenciaTipo === 'INGRESO_ALMACEN') return `/dashboard/almacen/ingresos/${m.referenciaId}`;
  if (m.referenciaTipo === 'MERMA') return `/dashboard/almacen/mermas/${m.referenciaId}`;
  if (m.referenciaTipo === 'TRANSFERENCIA') return `/dashboard/almacen/transferencias/${m.referenciaId}`;
  return null;
}

export default function AlmacenKardexPage() {
  const searchParams = useSearchParams();
  const [catalogos, setCatalogos] = useState<KardexCatalogos>({
    almacenes: [],
    locales: [],
    productos: [],
    tiposMovimiento: [],
    referenciasTipo: [],
  });
  const [items, setItems] = useState<KardexMovimientoItem[]>([]);
  const [resumen, setResumen] = useState<KardexResumen>({
    totalMovimientos: 0,
    totalEntradasBase: 0,
    totalSalidasBase: 0,
    variacionNetaBase: 0,
  });
  const [loading, setLoading] = useState(true);
  const [exportando, setExportando] = useState<'excel' | 'pdf' | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filtros
  const [almacenId, setAlmacenId] = useState<string>(searchParams?.get('almacenId') || '');
  const [localId, setLocalId] = useState<string>(searchParams?.get('localId') || '');
  const [productoId, setProductoId] = useState<string>(searchParams?.get('productoId') || '');
  const [tipoMovimiento, setTipoMovimiento] = useState<string>('');
  const [referenciaTipo, setReferenciaTipo] = useState<string>('');
  const [fechaDesde, setFechaDesde] = useState<string>('');
  const [fechaHasta, setFechaHasta] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    let mounted = true;
    api
      .get('/almacen/kardex/catalogos')
      .then((res) => {
        if (mounted && res.data?.data) setCatalogos(res.data.data);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const buildParams = useCallback(() => {
    const params: Record<string, any> = { page, limit };
    if (almacenId) params.almacenId = Number(almacenId);
    if (localId) params.localId = Number(localId);
    if (productoId) params.productoId = Number(productoId);
    if (tipoMovimiento) params.tipoMovimiento = tipoMovimiento;
    if (referenciaTipo) params.referenciaTipo = referenciaTipo;
    if (fechaDesde) params.fechaDesde = fechaDesde;
    if (fechaHasta) params.fechaHasta = fechaHasta;
    if (search) params.search = search;
    return params;
  }, [almacenId, localId, productoId, tipoMovimiento, referenciaTipo, fechaDesde, fechaHasta, search, page, limit]);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/almacen/kardex', { params: buildParams() });
      const data = res.data?.data;
      setItems(data?.items || []);
      setResumen(
        data?.resumen || {
          totalMovimientos: 0,
          totalEntradasBase: 0,
          totalSalidasBase: 0,
          variacionNetaBase: 0,
        },
      );
      setTotal(data?.pagination?.total ?? 0);
      setTotalPages(data?.pagination?.totalPages ?? 1);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar el Kardex de Almacén.');
    } finally {
      setLoading(false);
    }
  }, [buildParams]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const exportar = async (formato: 'excel' | 'pdf') => {
    setExportando(formato);
    setError(null);
    try {
      const params = buildParams();
      delete params.page;
      delete params.limit;
      const endpoint =
        formato === 'excel' ? '/almacen/kardex/exportar-excel' : '/almacen/kardex/exportar-pdf';
      const res = await api.get(endpoint, { params, responseType: 'blob' });
      const mime =
        formato === 'excel'
          ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          : 'application/pdf';
      const blob = new Blob([res.data], { type: mime });
      const url = URL.createObjectURL(blob);
      if (formato === 'pdf') {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.download = `kardex-almacen-${new Date().toISOString().slice(0, 10)}.xlsx`;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo exportar el Kardex.');
    } finally {
      setExportando(null);
    }
  };

  const limpiarFiltros = () => {
    setAlmacenId('');
    setLocalId('');
    setProductoId('');
    setTipoMovimiento('');
    setReferenciaTipo('');
    setFechaDesde('');
    setFechaHasta('');
    setSearchInput('');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Kardex</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Almacén — Kardex de Inventario</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Registro histórico inmutable de entradas, salidas, transferencias entre almacenes, mermas y entregas de distintivos con saldos trazables.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => exportar('excel')}
            className="btn-secondary text-xs disabled:opacity-50"
          >
            {exportando === 'excel' ? 'Generando Excel...' : 'Exportar Excel (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={exportando !== null}
            onClick={() => exportar('pdf')}
            className="btn-primary text-xs disabled:opacity-50"
          >
            {exportando === 'pdf' ? 'Generando PDF...' : 'Exportar PDF'}
          </button>
        </div>
      </div>

      {/* Tarjetas Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card p-4">
          <div className="text-xs text-text-sec font-medium">Movimientos Filtrados</div>
          <div className="text-2xl font-bold font-mono text-text-main mt-1">
            {resumen.totalMovimientos}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-text-sec font-medium">Total Entradas (Unidad Base)</div>
          <div className="text-2xl font-bold font-mono text-success mt-1">
            +{resumen.totalEntradasBase}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-text-sec font-medium">Total Salidas (Unidad Base)</div>
          <div className="text-2xl font-bold font-mono text-error mt-1">
            -{resumen.totalSalidasBase}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-text-sec font-medium">Variación Neta (Unidad Base)</div>
          <div
            className={`text-2xl font-bold font-mono mt-1 ${
              resumen.variacionNetaBase >= 0 ? 'text-text-main' : 'text-error'
            }`}
          >
            {resumen.variacionNetaBase > 0 ? '+' : ''}
            {resumen.variacionNetaBase}
          </div>
        </div>
      </div>

      {/* Filtros */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="kdx-almacen" className="label-field text-xs">Almacén</label>
            <select
              id="kdx-almacen"
              value={almacenId}
              onChange={(e) => { setAlmacenId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los almacenes</option>
              {catalogos.almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} — {a.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="kdx-local" className="label-field text-xs">Local (por almacén asignado)</label>
            <select
              id="kdx-local"
              value={localId}
              onChange={(e) => { setLocalId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los locales</option>
              {catalogos.locales.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre} {l.almacenCodigo ? `(${l.almacenCodigo})` : '(Sin almacén)'}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="kdx-producto" className="label-field text-xs">Producto (con stock)</label>
            <select
              id="kdx-producto"
              value={productoId}
              onChange={(e) => { setProductoId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los productos</option>
              {catalogos.productos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo} — {p.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="kdx-tipo" className="label-field text-xs">Tipo de Movimiento</label>
            <select
              id="kdx-tipo"
              value={tipoMovimiento}
              onChange={(e) => { setTipoMovimiento(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los tipos</option>
              {catalogos.tiposMovimiento.map((t) => (
                <option key={t} value={t}>
                  {ETIQUETA_TIPO[t]?.label || t}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="kdx-ref" className="label-field text-xs">Módulo / Origen</label>
            <select
              id="kdx-ref"
              value={referenciaTipo}
              onChange={(e) => { setReferenciaTipo(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los módulos</option>
              <option value="INGRESO_ALMACEN">Ingresos de Almacén</option>
              <option value="TRANSFERENCIA">Transferencias entre Almacenes</option>
              <option value="DISTINTIVO">Entregas de Distintivos</option>
              <option value="MERMA">Mermas</option>
              <option value="INGRESO_STOCK">Ingreso Rápido de Stock</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="kdx-desde" className="label-field text-xs">Desde</label>
            <input
              id="kdx-desde"
              type="date"
              value={fechaDesde}
              onChange={(e) => { setFechaDesde(e.target.value); setPage(1); }}
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="kdx-hasta" className="label-field text-xs">Hasta</label>
            <input
              id="kdx-hasta"
              type="date"
              value={fechaHasta}
              onChange={(e) => { setFechaHasta(e.target.value); setPage(1); }}
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="kdx-search" className="label-field text-xs">Buscar (Código doc, observación...)</label>
            <input
              id="kdx-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ej: TRF-000001, DST-000001, CIP..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2 flex items-center gap-2">
            <select
              aria-label="Filas por página"
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
              className="input-field bg-white text-sm w-20"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
            <button
              type="button"
              onClick={limpiarFiltros}
              className="btn-secondary text-xs py-2 flex-1"
            >
              Limpiar
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Tabla de Movimientos */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="table-header border-b border-border-main">
                <th className="py-3 px-3">Fecha / Hora</th>
                <th className="py-3 px-3">Almacén</th>
                <th className="py-3 px-3">Producto</th>
                <th className="py-3 px-3">Tipo</th>
                <th className="py-3 px-3">Documento</th>
                <th className="py-3 px-3 text-right">Operación</th>
                <th className="py-3 px-3 text-right">Variación Base</th>
                <th className="py-3 px-3 text-right">Ant. → Post.</th>
                <th className="py-3 px-3">Usuario / Observación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-text-sec text-sm">
                    Cargando movimientos del Kardex...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-text-sec text-sm">
                    No existen movimientos en el Kardex con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                items.map((m) => {
                  const badge = ETIQUETA_TIPO[m.tipoMovimiento] || {
                    label: m.tipoMovimiento,
                    cls: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const href = enlaceReferencia(m);
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap text-text-main">
                        {new Date(m.createdAt).toLocaleString('es-PE')}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-semibold text-text-main">{m.almacenNombre}</div>
                        <div className="font-mono text-[11px] text-text-sec">{m.almacenCodigo}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <Link
                          href={`/dashboard/almacen/productos/${m.productoId}`}
                          className="font-semibold text-text-main hover:text-[#8f0404]"
                        >
                          {m.productoNombre}
                        </Link>
                        <div className="font-mono text-[11px] text-text-sec">{m.productoCodigo}</div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded border font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {href && m.referenciaCodigo ? (
                          <Link
                            href={href}
                            className="font-mono font-bold text-[#8f0404] hover:underline"
                          >
                            {m.referenciaCodigo}
                          </Link>
                        ) : (
                          <span className="font-mono text-text-sec">
                            {m.referenciaCodigo || m.referenciaTipo || '-'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap">
                        {m.cantidadMovimiento} {m.unidadAbreviatura}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-bold whitespace-nowrap ${
                          m.variacionStock >= 0 ? 'text-success' : 'text-error'
                        }`}
                      >
                        {m.variacionStock > 0 ? '+' : ''}
                        {m.variacionStock} {m.unidadBaseAbreviatura}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono whitespace-nowrap text-text-main">
                        {m.stockAnterior} → <strong>{m.stockPosterior}</strong> {m.unidadBaseAbreviatura}
                      </td>
                      <td className="py-2.5 px-3 max-w-xs">
                        <div className="font-medium text-text-main">{m.usuarioNombre || 'Sistema'}</div>
                        {m.observacion && (
                          <div className="text-[11px] text-text-sec truncate" title={m.observacion}>
                            {m.observacion}
                          </div>
                        )}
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
            <strong className="text-text-main">{total}</strong> movimiento(s)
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
