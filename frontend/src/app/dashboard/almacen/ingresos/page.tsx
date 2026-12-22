'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import {
  EstadoIngreso,
  IngresoListItem,
  IngresosCatalogos,
  ProductoListItem,
  ReporteIngresosResponse,
} from '@/types/almacen';

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];

export default function AlmacenIngresosPage() {
  const [tab, setTab] = useState<'ingresos' | 'reporte'>('ingresos');

  const [catalogos, setCatalogos] = useState<IngresosCatalogos>({
    almacenes: [],
    tiposIngreso: [],
    origenesIngreso: [],
    usuarios: [],
  });
  const [productosActivos, setProductosActivos] = useState<ProductoListItem[]>([]);
  const [localesActivos, setLocalesActivos] = useState<
    Array<{ id: number; codigo: string; nombre: string; almacenId?: number | null; almacenNombre?: string | null }>
  >([]);

  // Datos pestaña 1: Listado de ingresos
  const [items, setItems] = useState<IngresoListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  // Datos pestaña 2: Reporte detallado
  const [reporte, setReporte] = useState<ReporteIngresosResponse | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportandoCsv, setExportandoCsv] = useState(false);
  const [exportandoPdf, setExportandoPdf] = useState(false);

  // Filtros compartidos (aplican al listado y al reporte)
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [localId, setLocalId] = useState('');
  const [almacenId, setAlmacenId] = useState('');
  const [productoId, setProductoId] = useState('');
  const [tipoIngresoId, setTipoIngresoId] = useState('');
  const [origenIngresoId, setOrigenIngresoId] = useState('');
  const [proveedorInput, setProveedorInput] = useState('');
  const [proveedor, setProveedor] = useState('');
  const [numeroDocInput, setNumeroDocInput] = useState('');
  const [numeroDocumento, setNumeroDocumento] = useState('');
  const [llegoDocumento, setLlegoDocumento] = useState<'TODOS' | 'SI' | 'NO'>('TODOS');
  const [recibidoPor, setRecibidoPor] = useState('');
  const [estado, setEstado] = useState<'TODOS' | EstadoIngreso>('TODOS');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [puedeEscribir, setPuedeEscribir] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const u = JSON.parse(stored);
        setPuedeEscribir(ROLES_ESCRITURA.includes(String(u.rol || '').toUpperCase()));
      }
    } catch {}
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.get('/almacen/ingresos/catalogos'),
      api.get('/almacen/productos', { params: { estado: 'ACTIVO', usaStock: 'SI', page: 1, limit: 100 } }),
      api.get('/almacen/locales', { params: { activo: 'SI', page: 1, limit: 100 } }),
    ])
      .then(([resCat, resProd, resLoc]) => {
        if (!mounted) return;
        setCatalogos(
          resCat.data?.data || {
            almacenes: [],
            tiposIngreso: [],
            origenesIngreso: [],
            usuarios: [],
          },
        );
        setProductosActivos(resProd.data?.data?.items || []);
        const locs = resLoc.data?.data?.items || resLoc.data?.data || [];
        setLocalesActivos(Array.isArray(locs) ? locs : []);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Debounce campos de texto
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setProveedor(proveedorInput.trim());
      setNumeroDocumento(numeroDocInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput, proveedorInput, numeroDocInput]);

  const buildFilterParams = useCallback(() => {
    const params: Record<string, any> = {
      page,
      limit,
      estado,
      llegoDocumento,
    };
    if (search) params.search = search;
    if (almacenId) params.almacenId = Number(almacenId);
    if (productoId) params.productoId = Number(productoId);
    if (tipoIngresoId) params.tipoIngresoId = Number(tipoIngresoId);
    if (origenIngresoId) params.origenIngresoId = Number(origenIngresoId);
    if (proveedor) params.proveedor = proveedor;
    if (numeroDocumento) params.numeroDocumento = numeroDocumento;
    if (recibidoPor) params.recibidoPor = recibidoPor;
    if (fechaDesde) params.fechaDesde = fechaDesde;
    if (fechaHasta) params.fechaHasta = fechaHasta;
    return params;
  }, [
    page,
    limit,
    estado,
    llegoDocumento,
    search,
    almacenId,
    productoId,
    tipoIngresoId,
    origenIngresoId,
    proveedor,
    numeroDocumento,
    recibidoPor,
    fechaDesde,
    fechaHasta,
  ]);

  const cargarDatos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = buildFilterParams();
      if (tab === 'ingresos') {
        const res = await api.get('/almacen/ingresos', { params });
        const data = res.data?.data;
        setItems(data?.items || []);
        setTotal(data?.pagination?.total ?? 0);
        setTotalPages(data?.pagination?.totalPages ?? 1);
      } else {
        const res = await api.get('/almacen/ingresos/reporte', { params });
        const data: ReporteIngresosResponse = res.data?.data;
        setReporte(data || null);
        setTotal(data?.pagination?.total ?? 0);
        setTotalPages(data?.pagination?.totalPages ?? 1);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar la información de ingresos.');
    } finally {
      setLoading(false);
    }
  }, [tab, buildFilterParams]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  const descargarArchivo = async (formato: 'csv' | 'pdf') => {
    if (formato === 'csv') setExportandoCsv(true);
    else setExportandoPdf(true);
    setError(null);
    try {
      const endpoint =
        formato === 'csv'
          ? '/almacen/ingresos/reporte/exportar-csv'
          : '/almacen/ingresos/reporte/exportar-pdf';
      const mime = formato === 'csv' ? 'text/csv;charset=utf-8' : 'application/pdf';
      const res = await api.get(endpoint, {
        params: buildFilterParams(),
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `reporte-ingresos-almacen-${new Date().toISOString().slice(0, 10)}.${formato}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setError(err.response?.data?.message || `Error al exportar el reporte en formato ${formato.toUpperCase()}.`);
    } finally {
      if (formato === 'csv') setExportandoCsv(false);
      else setExportandoPdf(false);
    }
  };

  const limpiarFiltros = () => {
    setSearchInput('');
    setSearch('');
    setLocalId('');
    setAlmacenId('');
    setProductoId('');
    setTipoIngresoId('');
    setOrigenIngresoId('');
    setProveedorInput('');
    setProveedor('');
    setNumeroDocInput('');
    setNumeroDocumento('');
    setLlegoDocumento('TODOS');
    setRecibidoPor('');
    setEstado('TODOS');
    setFechaDesde('');
    setFechaHasta('');
    setPage(1);
  };

  const badgeEstado = (est: EstadoIngreso) => {
    if (est === 'CONFIRMADO') return <span className="badge-approved">Confirmado</span>;
    if (est === 'ANULADO') return <span className="badge-rejected">Anulado</span>;
    return <span className="badge-pending">Borrador</span>;
  };

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Ingresos de Almacén</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Almacén — Ingresos de Stock</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Gestión de entradas de productos al almacén (con documento o compra rápida), actualización de stock y reporte detallado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportandoCsv}
            onClick={() => descargarArchivo('csv')}
            className="btn-secondary text-sm disabled:opacity-60"
          >
            {exportandoCsv ? 'Exportando CSV...' : 'Exportar CSV'}
          </button>
          <button
            type="button"
            disabled={exportandoPdf}
            onClick={() => descargarArchivo('pdf')}
            className="btn-secondary text-sm disabled:opacity-60"
          >
            {exportandoPdf ? 'Exportando PDF...' : 'Exportar PDF'}
          </button>
          {puedeEscribir && (
            <Link href="/dashboard/almacen/ingresos/nuevo" className="btn-primary text-sm">
              + Registrar Ingreso
            </Link>
          )}
        </div>
      </div>

      {/* Pestañas: Gestión de Ingresos vs Reporte Detallado */}
      <div className="border-b border-border-main flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setTab('ingresos');
            setPage(1);
          }}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            tab === 'ingresos'
              ? 'border-[#8f0404] text-[#8f0404]'
              : 'border-transparent text-text-sec hover:text-text-main'
          }`}
        >
          Registro de Ingresos
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('reporte');
            setPage(1);
          }}
          className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            tab === 'reporte'
              ? 'border-[#8f0404] text-[#8f0404]'
              : 'border-transparent text-text-sec hover:text-text-main'
          }`}
        >
          Reporte Detallado y Totales
        </button>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {/* Filtros completos */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="flt-search" className="label-field text-xs">
              Búsqueda rápida
            </label>
            <input
              id="flt-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Código ING, producto, obs..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="flt-producto" className="label-field text-xs">
              Producto
            </label>
            <select
              id="flt-producto"
              value={productoId}
              onChange={(e) => {
                setProductoId(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los productos</option>
              {productosActivos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo} — {p.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-tipo" className="label-field text-xs">
              Tipo de ingreso
            </label>
            <select
              id="flt-tipo"
              value={tipoIngresoId}
              onChange={(e) => {
                setTipoIngresoId(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos</option>
              {catalogos.tiposIngreso.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-origen" className="label-field text-xs">
              Origen
            </label>
            <select
              id="flt-origen"
              value={origenIngresoId}
              onChange={(e) => {
                setOrigenIngresoId(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos</option>
              {catalogos.origenesIngreso.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-estado" className="label-field text-xs">
              Estado
            </label>
            <select
              id="flt-estado"
              value={estado}
              onChange={(e) => {
                setEstado(e.target.value as 'TODOS' | EstadoIngreso);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="TODOS">Todos</option>
              <option value="BORRADOR">Borrador</option>
              <option value="CONFIRMADO">Confirmado</option>
              <option value="ANULADO">Anulado</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-2">
            <label htmlFor="flt-proveedor" className="label-field text-xs">
              Proveedor / Entidad
            </label>
            <input
              id="flt-proveedor"
              type="text"
              value={proveedorInput}
              onChange={(e) => setProveedorInput(e.target.value)}
              placeholder="Nombre o RUC..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-numdoc" className="label-field text-xs">
              N° Documento / Ref.
            </label>
            <input
              id="flt-numdoc"
              type="text"
              value={numeroDocInput}
              onChange={(e) => setNumeroDocInput(e.target.value)}
              placeholder="Ej: F001-, GR-..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-receptor" className="label-field text-xs">
              Usuario receptor
            </label>
            <select
              id="flt-receptor"
              value={recibidoPor}
              onChange={(e) => {
                setRecibidoPor(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos</option>
              {catalogos.usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombreCompleto}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-desde" className="label-field text-xs">
              Fecha Desde
            </label>
            <input
              id="flt-desde"
              type="date"
              value={fechaDesde}
              onChange={(e) => {
                setFechaDesde(e.target.value);
                setPage(1);
              }}
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-hasta" className="label-field text-xs">
              Fecha Hasta
            </label>
            <input
              id="flt-hasta"
              type="date"
              value={fechaHasta}
              onChange={(e) => {
                setFechaHasta(e.target.value);
                setPage(1);
              }}
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-local" className="label-field text-xs">
              Local / Sede
            </label>
            <select
              id="flt-local"
              value={localId}
              onChange={(e) => {
                const newLocId = e.target.value;
                setLocalId(newLocId);
                if (!newLocId) {
                  setAlmacenId('');
                } else {
                  const locObj = localesActivos.find((l) => String(l.id) === newLocId);
                  setAlmacenId(locObj?.almacenId ? String(locObj.almacenId) : '');
                }
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los locales</option>
              {localesActivos.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nombre}
                  {l.almacenNombre ? ` (${l.almacenNombre})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="flt-almacen" className="label-field text-xs">
              Almacén
            </label>
            <select
              id="flt-almacen"
              value={almacenId}
              onChange={(e) => {
                const newAlmId = e.target.value;
                setAlmacenId(newAlmId);
                const locMatch = newAlmId
                  ? localesActivos.find((l) => String(l.almacenId || '') === newAlmId)
                  : undefined;
                setLocalId(locMatch ? String(locMatch.id) : '');
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos</option>
              {catalogos.almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="text-text-sec font-medium">¿Llegó documento?:</span>
            {(['TODOS', 'SI', 'NO'] as const).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setLlegoDocumento(val);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded border font-medium transition-colors ${
                  llegoDocumento === val
                    ? 'bg-[#8f0404] text-white border-[#8f0404]'
                    : 'bg-white text-text-main border-border-main hover:bg-slate-50'
                }`}
              >
                {val === 'TODOS' ? 'Todos' : val === 'SI' ? 'Sí (Con doc.)' : 'No (Sin doc.)'}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <select
              aria-label="Registros por página"
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="input-field bg-white text-xs py-1.5 w-auto"
            >
              <option value={10}>10 por página</option>
              <option value={25}>25 por página</option>
              <option value={50}>50 por página</option>
            </select>
            <button type="button" onClick={limpiarFiltros} className="text-xs font-semibold text-primary hover:underline">
              Limpiar filtros
            </button>
          </div>
        </div>
      </div>

      {/* PESTAÑA 1: LISTADO DE CABECERAS DE INGRESO */}
      {tab === 'ingresos' && (
        <div className="card p-0 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="table-header border-b border-border-main text-xs">
                  <th className="py-3 px-4">Código / Recepción</th>
                  <th className="py-3 px-4">Almacén / Receptor</th>
                  <th className="py-3 px-4">Tipo / Origen / Proveedor</th>
                  <th className="py-3 px-4">Documento de Respaldo</th>
                  <th className="py-3 px-4 text-right">Ítems / Cant. Base</th>
                  <th className="py-3 px-4 text-center">Estado</th>
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-main text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-text-sec">
                      Cargando ingresos...
                    </td>
                  </tr>
                ) : items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-text-sec">
                      No se encontraron ingresos de almacén con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  items.map((ing) => (
                    <tr key={ing.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Link
                          href={`/dashboard/almacen/ingresos/${ing.id}`}
                          className="font-mono font-bold text-text-main hover:text-primary"
                        >
                          {ing.codigo}
                        </Link>
                        <div className="text-xs text-text-sec">
                          {ing.fechaRecepcion ? new Date(ing.fechaRecepcion).toLocaleString('es-PE') : '-'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-text-main text-xs">{ing.almacenNombre}</div>
                        <div className="text-xs text-text-sec">
                          Recibió: {ing.recibidoPorNombre || 'Sistema'}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-border-main text-[11px] font-semibold text-text-main">
                            {ing.tipoIngresoNombre}
                          </span>
                          {ing.tipoIngresoCodigo !== 'COMPRA_RAPIDA' && (
                            <span className="text-xs font-medium text-text-main">
                              {ing.origenIngresoNombre}
                            </span>
                          )}
                        </div>
                        {ing.tipoIngresoCodigo !== 'COMPRA_RAPIDA' && (
                          <div className="text-xs text-text-sec truncate max-w-xs mt-0.5">
                            {ing.entidadOrigen || 'Sin entidad especificada'}
                            {ing.entidadDocumento ? ` (${ing.entidadDocumento})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {ing.tipoIngresoCodigo === 'COMPRA_RAPIDA' ? (
                          <div>
                            <span className="text-xs font-semibold text-warning">Compra rápida</span>
                            <div
                              className="text-xs text-text-sec truncate max-w-[220px]"
                              title={ing.observaciones || ''}
                            >
                              {ing.observaciones || 'Sin observación'}
                            </div>
                          </div>
                        ) : ing.llegoDocumento ? (
                          <div>
                            <span className="text-xs font-semibold text-success">Con documento</span>
                            <div className="text-xs text-text-main font-mono">
                              {[ing.tipoDocumento, ing.numeroDocumento].filter(Boolean).join(' ') || 'Sin número'}
                            </div>
                          </div>
                        ) : (
                          <div>
                            <span className="text-xs font-semibold text-warning">Sin documento</span>
                            <div
                              className="text-xs text-text-sec truncate max-w-[200px]"
                              title={ing.motivoSinDocumento || ''}
                            >
                              {ing.motivoSinDocumento || 'Sin motivo registrado'}
                            </div>
                          </div>
                        )}
                        {ing.totalAdjuntos > 0 && (
                          <div className="text-[11px] text-primary font-medium mt-0.5">
                            {ing.totalAdjuntos} adjunto(s)
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="font-mono font-bold text-success">
                          +{ing.totalCantidadBase} base
                        </div>
                        <div className="text-xs text-text-sec">
                          {ing.totalLineas} producto(s)
                          {ing.montoTotal > 0 ? ` • S/ ${ing.montoTotal.toFixed(2)}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {badgeEstado(ing.estado)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/dashboard/almacen/ingresos/${ing.id}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202]"
                          >
                            Ver Detalle
                          </Link>
                          {puedeEscribir && ing.estado === 'BORRADOR' && (
                            <Link
                              href={`/dashboard/almacen/ingresos/${ing.id}/editar`}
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

          <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
            <span>
              Mostrando <strong className="text-text-main">{items.length}</strong> de{' '}
              <strong className="text-text-main">{total}</strong> ingreso(s)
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
      )}

      {/* PESTAÑA 2: REPORTE DETALLADO CON TOTALES POR PRODUCTO Y POR FECHA */}
      {tab === 'reporte' && (
        <div className="space-y-6">
          {/* Tarjetas Resumen del Rango */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="card p-4">
              <p className="text-xs text-text-sec">Total Ingresos</p>
              <p className="text-2xl font-bold text-text-main mt-1">
                {reporte?.resumen.totalIngresos ?? 0}
              </p>
              <p className="text-[11px] text-text-sec mt-0.5">
                {reporte?.resumen.totalLineas ?? 0} línea(s) de producto
              </p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-text-sec">Total Cantidad Base</p>
              <p className="text-2xl font-bold font-mono text-success mt-1">
                +{reporte?.resumen.totalCantidadBase ?? 0}
              </p>
              <p className="text-[11px] text-text-sec mt-0.5">Unidades consolidadas</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-text-sec">Monto Valorizado</p>
              <p className="text-2xl font-bold font-mono text-text-main mt-1">
                S/ {(reporte?.resumen.totalCosto ?? 0).toFixed(2)}
              </p>
              <p className="text-[11px] text-text-sec mt-0.5">Según costos registrados</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-text-sec">Con Documento</p>
              <p className="text-2xl font-bold text-success mt-1">
                {reporte?.resumen.ingresosConDocumento ?? 0}
              </p>
              <p className="text-[11px] text-text-sec mt-0.5">Ingresos respaldados</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-text-sec">Sin Documento</p>
              <p className="text-2xl font-bold text-warning mt-1">
                {reporte?.resumen.ingresosSinDocumento ?? 0}
              </p>
              <p className="text-[11px] text-text-sec mt-0.5">Compras rápidas / otros</p>
            </div>
          </div>

          {/* Tabla detallada por línea */}
          <div className="card p-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-border-main flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-text-main">
                Detalle de Productos Recibidos
              </h2>
              <span className="text-xs text-text-sec">
                {total} línea(s) encontrada(s)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="table-header border-b border-border-main">
                    <th className="py-2.5 px-3">Fecha / Hora</th>
                    <th className="py-2.5 px-3">Producto</th>
                    <th className="py-2.5 px-3 text-right">Cantidad</th>
                    <th className="py-2.5 px-3">Origen</th>
                    <th className="py-2.5 px-3">Proveedor / Entidad</th>
                    <th className="py-2.5 px-3">Tipo de Ingreso</th>
                    <th className="py-2.5 px-3">Documento / Referencia</th>
                    <th className="py-2.5 px-3">Usuario Receptor</th>
                    <th className="py-2.5 px-3 text-center">Estado</th>
                    <th className="py-2.5 px-3">Observaciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-main">
                  {loading ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-text-sec">
                        Generando reporte...
                      </td>
                    </tr>
                  ) : !reporte || reporte.items.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-text-sec">
                        No existen registros de ingresos para los filtros aplicados.
                      </td>
                    </tr>
                  ) : (
                    reporte.items.map((r) => (
                      <tr key={r.detalleId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <Link
                            href={`/dashboard/almacen/ingresos/${r.ingresoId}`}
                            className="font-mono font-bold text-primary hover:underline block"
                          >
                            {r.ingresoCodigo}
                          </Link>
                          <span className="text-text-sec">
                            {new Date(r.fechaRecepcion).toLocaleString('es-PE')}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-text-main">
                            {r.productoCodigo} — {r.productoNombre}
                          </div>
                          <div className="text-[11px] text-text-sec">
                            {r.almacenNombre}
                            {r.lote ? ` • Lote: ${r.lote}` : ''}
                            {r.fechaVencimiento ? ` • Vence: ${r.fechaVencimiento}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="font-mono font-bold text-success">
                            +{r.cantidad} {r.unidadAbreviatura}
                          </div>
                          <div className="text-[11px] text-text-sec font-mono">
                            Base: {r.cantidadBase} {r.unidadBaseAbreviatura}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium text-text-main">
                          {r.origenNombre}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-text-main">{r.entidadOrigen || '—'}</div>
                          {r.entidadDocumento && (
                            <div className="text-[11px] text-text-sec font-mono">{r.entidadDocumento}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">{r.tipoIngresoNombre}</td>
                        <td className="py-2.5 px-3">
                          {r.tipoIngresoCodigo === 'COMPRA_RAPIDA' ? (
                            <div>
                              <span className="font-semibold text-warning">Compra rápida</span>
                              <div
                                className="text-[11px] text-text-sec truncate max-w-[160px]"
                                title={r.observacionesCabecera || ''}
                              >
                                {r.observacionesCabecera || '—'}
                              </div>
                            </div>
                          ) : r.llegoDocumento ? (
                            <div>
                              <span className="font-semibold text-success">Sí</span>{' '}
                              <span className="font-mono text-text-main">
                                {[r.tipoDocumento, r.numeroDocumento].filter(Boolean).join(' ') || '—'}
                              </span>
                            </div>
                          ) : (
                            <div>
                              <span className="font-semibold text-warning">No</span>
                              <div className="text-[11px] text-text-sec truncate max-w-[160px]" title={r.motivoSinDocumento || ''}>
                                {r.motivoSinDocumento || 'Sin motivo'}
                              </div>
                            </div>
                          )}
                          {r.totalAdjuntos > 0 && (
                            <span className="text-[10px] text-primary font-semibold">
                              {r.totalAdjuntos} adj.
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          {r.recibidoPorNombre || 'Sistema'}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {badgeEstado(r.estado)}
                        </td>
                        <td className="py-2.5 px-3 max-w-[200px]">
                          <p
                            className="truncate text-text-sec"
                            title={r.observacionLinea || r.observacionesCabecera || ''}
                          >
                            {r.observacionLinea || r.observacionesCabecera || '—'}
                          </p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
              <span>
                Mostrando <strong className="text-text-main">{reporte?.items.length ?? 0}</strong> de{' '}
                <strong className="text-text-main">{total}</strong> línea(s)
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

          {/* Totales por Producto y Totales por Fecha */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 card p-0 overflow-hidden">
              <div className="px-4 py-3 border-b border-border-main">
                <h2 className="text-sm font-bold text-text-main">Totales por Producto</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="table-header border-b border-border-main">
                      <th className="py-2 px-3">Producto</th>
                      <th className="py-2 px-3 text-right">Ingresos</th>
                      <th className="py-2 px-3 text-right">Total Cantidad Base</th>
                      <th className="py-2 px-3 text-right">Costo Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-main">
                    {!reporte || reporte.totalesPorProducto.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-text-sec">
                          Sin totales para mostrar.
                        </td>
                      </tr>
                    ) : (
                      reporte.totalesPorProducto.map((tp) => (
                        <tr key={tp.productoId}>
                          <td className="py-2 px-3 font-medium text-text-main">
                            {tp.productoCodigo} — {tp.productoNombre}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">{tp.totalIngresos}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-success">
                            +{tp.totalCantidadBase} {tp.unidadBaseAbreviatura}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            {tp.totalCosto > 0 ? `S/ ${tp.totalCosto.toFixed(2)}` : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-5 card p-0 overflow-hidden">
              <div className="px-4 py-3 border-b border-border-main">
                <h2 className="text-sm font-bold text-text-main">Totales por Fecha (Rango)</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="table-header border-b border-border-main">
                      <th className="py-2 px-3">Fecha</th>
                      <th className="py-2 px-3 text-right">Ingresos</th>
                      <th className="py-2 px-3 text-right">Total Base</th>
                      <th className="py-2 px-3 text-right">Costo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-main">
                    {!reporte || reporte.totalesPorFecha.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-text-sec">
                          Sin fechas en el rango seleccionado.
                        </td>
                      </tr>
                    ) : (
                      reporte.totalesPorFecha.map((tf) => (
                        <tr key={tf.fecha}>
                          <td className="py-2 px-3 font-mono font-medium text-text-main">
                            {tf.fecha}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">{tf.totalIngresos}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-success">
                            +{tf.totalCantidadBase}
                          </td>
                          <td className="py-2 px-3 text-right font-mono">
                            {tf.totalCosto > 0 ? `S/ ${tf.totalCosto.toFixed(2)}` : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
