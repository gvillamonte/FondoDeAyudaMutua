'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import {
  EstadoMerma,
  MermaListItem,
  MermasCatalogos,
  ProductoDetalle,
  ProductoListItem,
} from '@/types/almacen';

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];

export default function AlmacenMermasPage() {
  const [items, setItems] = useState<MermaListItem[]>([]);
  const [catalogos, setCatalogos] = useState<MermasCatalogos>({ almacenes: [], motivos: [] });
  const [productosActivos, setProductosActivos] = useState<ProductoListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(null);

  // Filtros y paginación server-side
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [almacenId, setAlmacenId] = useState('');
  const [productoId, setProductoId] = useState('');
  const [motivoMermaId, setMotivoMermaId] = useState('');
  const [estado, setEstado] = useState<'TODOS' | EstadoMerma>('TODOS');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [exportando, setExportando] = useState(false);

  // Panel inline opcional: Ingreso rápido de stock (para abastecer almacenes sin salir)
  const [mostrarIngresoStock, setMostrarIngresoStock] = useState(false);
  const [ingAlmacenId, setIngAlmacenId] = useState<number>(0);
  const [ingProductoId, setIngProductoId] = useState<number>(0);
  const [ingProductoDetalle, setIngProductoDetalle] = useState<ProductoDetalle | null>(null);
  const [ingUnidadId, setIngUnidadId] = useState<number>(0);
  const [ingCantidad, setIngCantidad] = useState<string>('10');
  const [ingObs, setIngObs] = useState<string>('');
  const [guardandoIngreso, setGuardandoIngreso] = useState(false);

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
      api.get('/almacen/mermas/catalogos'),
      api.get('/almacen/productos', { params: { estado: 'ACTIVO', usaStock: 'SI', page: 1, limit: 100 } }),
    ])
      .then(([resCat, resProd]) => {
        if (!mounted) return;
        const cat: MermasCatalogos = resCat.data?.data || { almacenes: [], motivos: [] };
        const prods: ProductoListItem[] = resProd.data?.data?.items || [];
        setCatalogos(cat);
        setProductosActivos(prods);
        if (cat.almacenes[0]) setIngAlmacenId(cat.almacenes[0].id);
        if (prods[0]) setIngProductoId(prods[0].id);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Cargar unidades del producto cuando el panel de ingreso de stock está abierto
  useEffect(() => {
    if (!mostrarIngresoStock || !ingProductoId) return;
    let mounted = true;
    api
      .get(`/almacen/productos/${ingProductoId}`)
      .then((res) => {
        if (!mounted) return;
        const det: ProductoDetalle = res.data?.data;
        setIngProductoDetalle(det);
        const compra = det.unidades.find((u) => u.esUnidadCompra) || det.unidades[0];
        setIngUnidadId(compra?.unidadMedidaId || det.unidadBaseId);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [mostrarIngresoStock, ingProductoId]);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const buildFilterParams = useCallback(() => {
    const params: Record<string, any> = {
      page,
      limit,
      estado,
    };
    if (search) params.search = search;
    if (almacenId) params.almacenId = Number(almacenId);
    if (productoId) params.productoId = Number(productoId);
    if (motivoMermaId) params.motivoMermaId = Number(motivoMermaId);
    if (fechaDesde) params.fechaDesde = fechaDesde;
    if (fechaHasta) params.fechaHasta = fechaHasta;
    return params;
  }, [page, limit, estado, search, almacenId, productoId, motivoMermaId, fechaDesde, fechaHasta]);

  const cargarMermas = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/almacen/mermas', { params: buildFilterParams() });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.pagination?.total ?? 0);
      setTotalPages(data?.pagination?.totalPages ?? 1);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar el listado de mermas.');
    } finally {
      setLoading(false);
    }
  }, [buildFilterParams]);

  useEffect(() => {
    cargarMermas();
  }, [cargarMermas]);

  const handleExportarExcel = async () => {
    setExportando(true);
    setError(null);
    try {
      const res = await api.get('/almacen/mermas/exportar-excel', {
        params: buildFilterParams(),
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `reporte-mermas-${new Date().toISOString().slice(0, 10)}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al exportar el reporte Excel.');
    } finally {
      setExportando(false);
    }
  };

  const handleRegistrarIngresoStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingAlmacenId || !ingProductoId || !ingUnidadId) return;
    const cant = Number(ingCantidad);
    if (!Number.isFinite(cant) || cant <= 0) {
      setError('La cantidad de ingreso debe ser mayor a cero.');
      return;
    }

    setGuardandoIngreso(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.post('/almacen/stock/ingresar', {
        almacenId: ingAlmacenId,
        productoId: ingProductoId,
        unidadMedidaId: ingUnidadId,
        cantidad: cant,
        observacion: ingObs.trim() || undefined,
      });
      const d = res.data?.data;
      setMensajeExito(
        `Stock ingresado correctamente (+${d.cantidadBase} ${ingProductoDetalle?.unidadBaseAbreviatura || 'UND'}). Nuevo stock disponible: ${d.stockActual} ${ingProductoDetalle?.unidadBaseAbreviatura || 'UND'}.`,
      );
      setIngObs('');
      setMostrarIngresoStock(false);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al registrar el ingreso de stock.');
    } finally {
      setGuardandoIngreso(false);
    }
  };

  const badgeEstado = (est: EstadoMerma) => {
    if (est === 'CONFIRMADA') return <span className="badge-approved">Confirmada</span>;
    if (est === 'ANULADA') return <span className="badge-rejected">Anulada</span>;
    return <span className="badge-pending">Borrador</span>;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Mermas</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Almacén — Control de Mermas</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Registro, confirmación con descuento atómico de stock, anulación con reversión de Kardex y trazabilidad de mermas por deterioro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportando}
            onClick={handleExportarExcel}
            className="btn-secondary text-sm disabled:opacity-60"
          >
            {exportando ? 'Exportando...' : 'Exportar Excel'}
          </button>
          {puedeEscribir && (
            <>
              <button
                type="button"
                onClick={() => setMostrarIngresoStock((v) => !v)}
                className="btn-secondary text-sm"
              >
                {mostrarIngresoStock ? 'Cerrar Ingreso Stock' : '+ Ingreso de Stock'}
              </button>
              <Link href="/dashboard/almacen/mermas/nuevo" className="btn-primary text-sm">
                + Registrar Merma
              </Link>
            </>
          )}
        </div>
      </div>

      {mensajeExito && (
        <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800 font-medium">
          {mensajeExito}
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {/* Panel inline colapsable: Ingreso de Stock */}
      {mostrarIngresoStock && puedeEscribir && (
        <form onSubmit={handleRegistrarIngresoStock} className="card space-y-4 border-primary/30">
          <div className="border-b border-border-main pb-2">
            <h2 className="text-base font-semibold text-text-main">
              Registrar Ingreso de Stock al Almacén
            </h2>
            <p className="text-xs text-text-sec">
              Abastece el stock del almacén en cualquier unidad configurada del producto (conversión automática a unidad base).
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-3">
              <label htmlFor="ing-almacen" className="label-field text-xs">Almacén</label>
              <select
                id="ing-almacen"
                value={ingAlmacenId}
                onChange={(e) => setIngAlmacenId(Number(e.target.value))}
                className="input-field bg-white text-sm"
                required
              >
                {catalogos.almacenes.map((a) => (
                  <option key={a.id} value={a.id}>{a.nombre}</option>
                ))}
              </select>
            </div>
            <div className="md:col-span-3">
              <label htmlFor="ing-producto" className="label-field text-xs">Producto</label>
              <select
                id="ing-producto"
                value={ingProductoId}
                onChange={(e) => setIngProductoId(Number(e.target.value))}
                className="input-field bg-white text-sm"
                required
              >
                {productosActivos.map((p) => (
                  <option key={p.id} value={p.id}>{p.codigo} — {p.nombre}</option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ing-unidad" className="label-field text-xs">Unidad</label>
              <select
                id="ing-unidad"
                value={ingUnidadId}
                onChange={(e) => setIngUnidadId(Number(e.target.value))}
                className="input-field bg-white text-sm"
                required
              >
                {(ingProductoDetalle?.unidades || []).map((u) => (
                  <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                    {u.codigoSunat} ({u.unidadAbreviatura}, ={u.factorConversion} {ingProductoDetalle?.unidadBaseAbreviatura})
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ing-cant" className="label-field text-xs">Cantidad</label>
              <input
                id="ing-cant"
                type="number"
                min="0.0001"
                step="any"
                value={ingCantidad}
                onChange={(e) => setIngCantidad(e.target.value)}
                className="input-field text-sm"
                required
              />
            </div>
            <div className="md:col-span-2">
              <button type="submit" disabled={guardandoIngreso} className="btn-primary w-full text-sm">
                {guardandoIngreso ? 'Guardando...' : 'Ingresar Stock'}
              </button>
            </div>
            <div className="md:col-span-12">
              <input
                type="text"
                value={ingObs}
                onChange={(e) => setIngObs(e.target.value)}
                placeholder="Referencia u observación del ingreso (ej. Orden de Compra, Inventario Inicial)..."
                className="input-field text-sm"
              />
            </div>
          </div>
        </form>
      )}

      {/* Filtros de búsqueda */}
      <div className="card p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label htmlFor="merma-busqueda" className="label-field text-xs">
              Búsqueda (Código MRM, Producto u Observación)
            </label>
            <input
              id="merma-busqueda"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ej: MRM-000001, humedad, lapicero..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="merma-almacen" className="label-field text-xs">Almacén / Ubicación</label>
            <select
              id="merma-almacen"
              value={almacenId}
              onChange={(e) => { setAlmacenId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los almacenes</option>
              {catalogos.almacenes.map((a) => (
                <option key={a.id} value={a.id}>{a.nombre}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="merma-motivo" className="label-field text-xs">Motivo de Merma</label>
            <select
              id="merma-motivo"
              value={motivoMermaId}
              onChange={(e) => { setMotivoMermaId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los motivos</option>
              {catalogos.motivos.map((m) => (
                <option key={m.id} value={m.id}>{m.nombre}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="merma-estado" className="label-field text-xs">Estado</label>
            <select
              id="merma-estado"
              value={estado}
              onChange={(e) => { setEstado(e.target.value as 'TODOS' | EstadoMerma); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="TODOS">Todos</option>
              <option value="BORRADOR">Borrador</option>
              <option value="CONFIRMADA">Confirmada</option>
              <option value="ANULADA">Anulada</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label htmlFor="merma-producto" className="label-field text-xs">Producto</label>
            <select
              id="merma-producto"
              value={productoId}
              onChange={(e) => { setProductoId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los productos</option>
              {productosActivos.map((p) => (
                <option key={p.id} value={p.id}>{p.codigo} — {p.nombre}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="merma-desde" className="label-field text-xs">Fecha Desde</label>
            <input
              id="merma-desde"
              type="date"
              value={fechaDesde}
              onChange={(e) => { setFechaDesde(e.target.value); setPage(1); }}
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="merma-hasta" className="label-field text-xs">Fecha Hasta</label>
            <input
              id="merma-hasta"
              type="date"
              value={fechaHasta}
              onChange={(e) => { setFechaHasta(e.target.value); setPage(1); }}
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="merma-limit" className="label-field text-xs">Por página</label>
            <select
              id="merma-limit"
              value={limit}
              onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value={10}>10 registros</option>
              <option value={25}>25 registros</option>
              <option value={50}>50 registros</option>
            </select>
          </div>
        </div>
      </div>

      {/* Tabla paginada de Mermas */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="table-header border-b border-border-main text-xs">
                <th className="py-3 px-4">Código / Fecha</th>
                <th className="py-3 px-4">Producto / Almacén</th>
                <th className="py-3 px-4">Cantidad Mermada</th>
                <th className="py-3 px-4">Motivo / Observación</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">Cargando mermas...</td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    No se encontraron mermas con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                items.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-text-main">{m.codigo}</div>
                      <div className="text-xs text-text-sec">
                        {m.fechaMerma ? new Date(m.fechaMerma).toLocaleString('es-PE') : '-'}
                      </div>
                      {m.registradoPorNombre && (
                        <div className="text-[11px] text-text-sec">{m.registradoPorNombre}</div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <Link
                        href={`/dashboard/almacen/mermas/${m.id}`}
                        className="font-semibold text-text-main hover:text-primary"
                      >
                        {m.productoCodigo} — {m.productoNombre}
                      </Link>
                      <div className="text-xs text-text-sec">{m.almacenNombre}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-error">
                        -{m.cantidad} {m.unidadAbreviatura}
                      </div>
                      <div className="text-xs text-text-sec">
                        Base: <strong>{m.cantidadBase} {m.unidadBaseAbreviatura}</strong>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-text-main text-xs">{m.motivoNombre}</div>
                      <p className="text-xs text-text-sec truncate max-w-xs" title={m.observacion}>
                        {m.observacion}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-center whitespace-nowrap">
                      {badgeEstado(m.estado)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <Link
                          href={`/dashboard/almacen/mermas/${m.id}`}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202]"
                        >
                          Ver Detalle
                        </Link>
                        {puedeEscribir && m.estado === 'BORRADOR' && (
                          <Link
                            href={`/dashboard/almacen/mermas/${m.id}/editar`}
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
            <strong className="text-text-main">{total}</strong> merma(s)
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
