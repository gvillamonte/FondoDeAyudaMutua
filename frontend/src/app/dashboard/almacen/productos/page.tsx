'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { obtenerCatalogosAlmacen } from '@/lib/almacen-catalogos-cache';
import CombosPanel from '@/components/almacen/CombosPanel';
import {
  AlmacenCatalogos,
  AlmacenUbicacion,
  FormatoEtiqueta,
  ProductoListItem,
} from '@/types/almacen';

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];

export default function AlmacenProductosPage() {
  const [items, setItems] = useState<ProductoListItem[]>([]);
  const [catalogos, setCatalogos] = useState<AlmacenCatalogos>({ unidades: [], categorias: [] });
  const [almacenes, setAlmacenes] = useState<AlmacenUbicacion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filtros y paginación server-side
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [categoriaId, setCategoriaId] = useState<string>('');
  const [almacenId, setAlmacenId] = useState<string>('');
  const [estado, setEstado] = useState<'ACTIVO' | 'INACTIVO' | 'TODOS'>('ACTIVO');
  const [usaStockFiltro, setUsaStockFiltro] = useState<'TODOS' | 'SI' | 'NO'>('TODOS');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [sortBy, setSortBy] = useState<'created_at' | 'codigo' | 'nombre' | 'categoria' | 'activo'>('created_at');
  const [sortDir, setSortDir] = useState<'ASC' | 'DESC'>('DESC');
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Selección para impresión en lote de etiquetas (1 solo viaje HTTP al backend)
  const [seleccionados, setSeleccionados] = useState<Record<number, number>>({});
  const [formatoLote, setFormatoLote] = useState<FormatoEtiqueta>('a4');
  const [imprimiendoLote, setImprimiendoLote] = useState(false);

  const [puedeEscribir, setPuedeEscribir] = useState(false);
  const [vistaActiva, setVistaActiva] = useState<'productos' | 'combos'>('productos');
  const [abrirNuevoComboTrigger, setAbrirNuevoComboTrigger] = useState(0);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const u = JSON.parse(stored);
        setPuedeEscribir(ROLES_ESCRITURA.includes(String(u.rol || '').toUpperCase()));
      }
    } catch {}
  }, []);

  // Cargar catálogos desde caché compartida (1 sola petición por sesión) y lista de almacenes
  useEffect(() => {
    let mounted = true;
    obtenerCatalogosAlmacen()
      .then((data) => {
        if (mounted) setCatalogos(data);
      })
      .catch(() => {});
    api
      .get('/almacen/kardex/catalogos')
      .then((res) => {
        if (mounted) setAlmacenes(res.data?.data?.almacenes || []);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Debounce de búsqueda para minimizar llamadas al servidor
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const cargarProductos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = {
        page,
        limit,
        estado,
        sortBy,
        sortDir,
      };
      if (search) params.search = search;
      if (categoriaId) params.categoriaId = Number(categoriaId);
      if (almacenId) params.almacenId = Number(almacenId);
      if (usaStockFiltro !== 'TODOS') params.usaStock = usaStockFiltro;

      const res = await api.get('/almacen/productos', { params });
      const payload = res.data?.data;
      setItems(payload?.items || []);
      setTotal(payload?.pagination?.total ?? 0);
      setTotalPages(payload?.pagination?.totalPages ?? 1);
    } catch (err: any) {
      setError(err.response?.data?.message || err.friendlyMessage || 'No se pudo cargar el listado de productos.');
    } finally {
      setLoading(false);
    }
  }, [page, limit, estado, usaStockFiltro, sortBy, sortDir, search, categoriaId, almacenId]);

  useEffect(() => {
    cargarProductos();
  }, [cargarProductos]);

  const toggleOrden = (col: typeof sortBy) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'ASC' ? 'DESC' : 'ASC'));
    } else {
      setSortBy(col);
      setSortDir('ASC');
    }
    setPage(1);
  };

  const toggleSeleccion = (id: number) => {
    setSeleccionados((prev) => {
      const next = { ...prev };
      if (next[id]) delete next[id];
      else next[id] = 1;
      return next;
    });
  };

  const totalSeleccionados = Object.keys(seleccionados).length;

  const imprimirEtiquetasLote = async () => {
    if (totalSeleccionados === 0) return;
    setImprimiendoLote(true);
    setError(null);
    try {
      const loteItems = Object.entries(seleccionados).map(([productoId, copias]) => ({
        productoId: Number(productoId),
        copias,
      }));
      const res = await api.post(
        '/almacen/productos/etiquetas-lote-pdf',
        { items: loteItems, formato: formatoLote },
        { responseType: 'blob' },
      );
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al generar el PDF de etiquetas en lote.');
    } finally {
      setImprimiendoLote(false);
    }
  };

  const indicadorOrden = (col: typeof sortBy) => {
    if (sortBy !== col) return '';
    return sortDir === 'ASC' ? ' ▲' : ' ▼';
  };

  return (
    <div className="space-y-6">
      {/* Breadcrumb y Encabezado */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Productos</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Almacén — Productos</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Gestión de productos con códigos autogenerados, unidades de medida SUNAT, conversiones y etiquetas de código de barras.
          </p>
        </div>

        {puedeEscribir && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setVistaActiva('combos');
                setAbrirNuevoComboTrigger((n) => n + 1);
              }}
              className="btn-secondary inline-flex items-center gap-2 text-sm border-[#8f0404] text-[#8f0404] hover:bg-rose-50"
            >
              <span>+ Nuevo Combo</span>
            </button>
            <Link href="/dashboard/almacen/productos/nuevo" className="btn-primary inline-flex items-center gap-2">
              <span>+ Nuevo Producto</span>
            </Link>
          </div>
        )}
      </div>

      {/* Pestañas: Productos Individuales vs Combos (Kits) */}
      <div className="border-b border-border-main flex items-center gap-2">
        <button
          type="button"
          onClick={() => setVistaActiva('productos')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            vistaActiva === 'productos'
              ? 'border-[#8f0404] text-[#8f0404]'
              : 'border-transparent text-text-sec hover:text-text-main'
          }`}
        >
          Productos Individuales
        </button>
        <button
          type="button"
          onClick={() => setVistaActiva('combos')}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors inline-flex items-center gap-2 ${
            vistaActiva === 'combos'
              ? 'border-[#8f0404] text-[#8f0404]'
              : 'border-transparent text-text-sec hover:text-text-main'
          }`}
        >
          <span>Combos (Kits / Paquetes)</span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#8f0404]/10 text-[#8f0404] uppercase">
            Combo
          </span>
        </button>
      </div>

      {vistaActiva === 'combos' ? (
        <CombosPanel
          puedeEscribir={puedeEscribir}
          categorias={catalogos.categorias}
          abrirNuevoTrigger={abrirNuevoComboTrigger}
        />
      ) : (
        <>
      {/* Barra de filtros */}
      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="filtro-busqueda" className="label-field text-xs">
              Búsqueda (Código, EAN-13 o Nombre)
            </label>
            <input
              id="filtro-busqueda"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ej: PRD-000001, Papel Bond..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="filtro-almacen" className="label-field text-xs">
              Almacén
            </label>
            <select
              id="filtro-almacen"
              value={almacenId}
              onChange={(e) => {
                setAlmacenId(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los almacenes</option>
              {almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="filtro-categoria" className="label-field text-xs">
              Categoría
            </label>
            <select
              id="filtro-categoria"
              value={categoriaId}
              onChange={(e) => {
                setCategoriaId(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todas las categorías</option>
              {catalogos.categorias.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="filtro-usa-stock" className="label-field text-xs">
              Control de stock
            </label>
            <select
              id="filtro-usa-stock"
              value={usaStockFiltro}
              onChange={(e) => {
                setUsaStockFiltro(e.target.value as 'TODOS' | 'SI' | 'NO');
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="TODOS">Todos</option>
              <option value="SI">Con stock</option>
              <option value="NO">Sin stock</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="filtro-estado" className="label-field text-xs">
              Estado
            </label>
            <select
              id="filtro-estado"
              value={estado}
              onChange={(e) => {
                setEstado(e.target.value as 'ACTIVO' | 'INACTIVO' | 'TODOS');
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="ACTIVO">Activos</option>
              <option value="INACTIVO">Dados de baja</option>
              <option value="TODOS">Todos</option>
            </select>
          </div>

          <div className="md:col-span-1">
            <label htmlFor="filtro-limit" className="label-field text-xs">
              Pág.
            </label>
            <select
              id="filtro-limit"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        {/* Barra contextual de impresión masiva (sin popups) */}
        {totalSeleccionados > 0 && (
          <div className="mt-4 pt-3 border-t border-border-main flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-medium text-text-main">
              {totalSeleccionados} producto(s) seleccionado(s) para impresión de etiquetas
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Formato de etiqueta en lote"
                value={formatoLote}
                onChange={(e) => setFormatoLote(e.target.value as FormatoEtiqueta)}
                className="input-field bg-white text-xs py-1.5 w-44"
              >
                <option value="a4">Hoja A4 (24 etiquetas)</option>
                <option value="50x25">Térmica 50 × 25 mm</option>
                <option value="60x40">Térmica 60 × 40 mm</option>
                <option value="70x30">Térmica 70 × 30 mm</option>
              </select>
              <button
                type="button"
                onClick={imprimirEtiquetasLote}
                disabled={imprimiendoLote}
                className="btn-primary text-xs py-1.5"
              >
                {imprimiendoLote ? 'Generando PDF...' : 'Imprimir Etiquetas (PDF)'}
              </button>
              <button
                type="button"
                onClick={() => setSeleccionados({})}
                className="btn-secondary text-xs py-1.5"
              >
                Limpiar selección
              </button>
            </div>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Tabla paginada server-side */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="table-header border-b border-border-main text-xs">
                <th className="py-3 px-3 w-10 text-center">Sel.</th>
                <th className="py-3 px-4">
                  <button type="button" onClick={() => toggleOrden('codigo')} className="hover:text-text-main font-semibold uppercase">
                    Código / EAN-13{indicadorOrden('codigo')}
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button type="button" onClick={() => toggleOrden('nombre')} className="hover:text-text-main font-semibold uppercase">
                    Producto{indicadorOrden('nombre')}
                  </button>
                </th>
                <th className="py-3 px-4">
                  <button type="button" onClick={() => toggleOrden('categoria')} className="hover:text-text-main font-semibold uppercase">
                    Categoría{indicadorOrden('categoria')}
                  </button>
                </th>
                <th className="py-3 px-4">Unidades SUNAT (Compra / Venta)</th>
                <th className="py-3 px-4 text-right">{almacenId ? 'Stock (Almacén)' : 'Stock'}</th>
                <th className="py-3 px-4 text-center">
                  <button type="button" onClick={() => toggleOrden('activo')} className="hover:text-text-main font-semibold uppercase">
                    Estado{indicadorOrden('activo')}
                  </button>
                </th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-text-sec">
                    Cargando productos...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-text-sec">
                    No se encontraron productos con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                items.map((prod) => (
                  <tr key={prod.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(seleccionados[prod.id])}
                        onChange={() => toggleSeleccion(prod.id)}
                        aria-label={`Seleccionar ${prod.nombre}`}
                        className="h-4 w-4 accent-[#8f0404] cursor-pointer"
                      />
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-text-main">{prod.codigo}</div>
                      <div className="font-mono text-xs text-text-sec">{prod.codigoBarras}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/dashboard/almacen/productos/${prod.id}`}
                          className="font-semibold text-text-main hover:text-primary"
                        >
                          {prod.nombre}
                        </Link>
                        <span
                          className={
                            prod.usaStock
                              ? 'px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200'
                          }
                        >
                          {prod.usaStock ? 'Con stock' : 'Sin stock'}
                        </span>
                      </div>
                      {prod.descripcion && (
                        <p className="text-xs text-text-sec truncate max-w-xs">{prod.descripcion}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-text-main whitespace-nowrap">
                      {prod.categoriaNombre}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <div className="space-y-0.5">
                        <div>
                          <span className="text-text-sec">Base:</span>{' '}
                          <span className="font-mono font-semibold text-text-main">
                            {prod.unidadBaseCodigo}
                          </span>{' '}
                          ({prod.unidadBaseAbreviatura})
                        </div>
                        <div className="text-text-sec">
                          Compra:{' '}
                          <strong className="text-text-main">
                            {prod.unidadCompra
                              ? `${prod.unidadCompra.abreviatura} (x${prod.unidadCompra.factorConversion})`
                              : prod.unidadBaseAbreviatura}
                          </strong>{' '}
                          • Venta:{' '}
                          <strong className="text-text-main">
                            {prod.unidadVenta
                              ? `${prod.unidadVenta.abreviatura} (x${prod.unidadVenta.factorConversion})`
                              : prod.unidadBaseAbreviatura}
                          </strong>
                        </div>
                        {prod.totalUnidades > 1 && (
                          <span className="inline-block text-[11px] text-primary font-medium">
                            {prod.totalUnidades} presentaciones configuradas
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {prod.usaStock ? (
                        <div>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              (prod.stockActualTotal ?? 0) <= 0
                                ? 'text-red-600'
                                : prod.stockMinimo > 0 && (prod.stockActualTotal ?? 0) <= prod.stockMinimo
                                  ? 'text-amber-600'
                                  : 'text-emerald-700'
                            }`}
                          >
                            {Number(prod.stockActualTotal ?? 0)} {prod.unidadBaseAbreviatura}
                          </span>
                          {prod.stockMinimo > 0 && (
                            <div className="text-[11px] text-text-sec tabular-nums">
                              Mín: {prod.stockMinimo} {prod.unidadBaseAbreviatura}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-text-sec">No aplica</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      <span className={prod.activo ? 'badge-approved' : 'badge-rejected'}>
                        {prod.activo ? 'Activo' : 'Baja'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/dashboard/almacen/productos/${prod.id}`}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202]"
                        >
                          Ver / Etiqueta
                        </Link>
                        {puedeEscribir && prod.activo && (
                          <Link
                            href={`/dashboard/almacen/productos/${prod.id}/editar`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border-main bg-white text-text-main hover:bg-slate-50"
                          >
                            Editar
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
          <span>
            Mostrando <strong className="text-text-main">{items.length}</strong> de{' '}
            <strong className="text-text-main">{total}</strong> producto(s)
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
        </>
      )}
    </div>
  );
}
