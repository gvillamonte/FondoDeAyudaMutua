'use client';

import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import api from '@/lib/api';
import {
  MermasCatalogos,
  ProductoDetalle,
  ProductoListItem,
  StockItem,
} from '@/types/almacen';

export default function NuevaMermaPage() {
  const router = useRouter();
  const [catalogos, setCatalogos] = useState<MermasCatalogos>({ almacenes: [], motivos: [] });
  const [productos, setProductos] = useState<ProductoListItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [almacenId, setAlmacenId] = useState<number>(0);
  const [productoId, setProductoId] = useState<number>(0);
  const [productoDetalle, setProductoDetalle] = useState<ProductoDetalle | null>(null);
  const [stockDisponible, setStockDisponible] = useState<number | null>(null);
  const [unidadMedidaId, setUnidadMedidaId] = useState<number>(0);
  const [motivoMermaId, setMotivoMermaId] = useState<number>(0);
  const [cantidad, setCantidad] = useState<string>('1');
  const [observacion, setObservacion] = useState<string>('');

  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        setProductos(prods);
        if (cat.almacenes[0]) setAlmacenId(cat.almacenes[0].id);
        if (cat.motivos[0]) setMotivoMermaId(cat.motivos[0].id);
        if (prods[0]) setProductoId(prods[0].id);
      })
      .catch((err: any) => {
        if (mounted) setError(err.response?.data?.message || 'Error al cargar catálogos de mermas.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Cargar detalle de unidades y stock real cuando cambia almacén o producto
  useEffect(() => {
    if (!almacenId || !productoId) return;
    let mounted = true;
    Promise.all([
      api.get(`/almacen/productos/${productoId}`),
      api.get('/almacen/stock', { params: { almacenId, productoId } }),
    ])
      .then(([resProd, resStock]) => {
        if (!mounted) return;
        const det: ProductoDetalle = resProd.data?.data;
        const stocks: StockItem[] = resStock.data?.data || [];
        setProductoDetalle(det);
        setStockDisponible(stocks[0]?.stockActual ?? 0);
        setUnidadMedidaId((prev) =>
          det.unidades.some((u) => u.unidadMedidaId === prev) ? prev : det.unidadBaseId,
        );
      })
      .catch(() => {
        if (mounted) {
          setProductoDetalle(null);
          setStockDisponible(null);
        }
      });
    return () => {
      mounted = false;
    };
  }, [almacenId, productoId]);

  const unidadSeleccionada = useMemo(
    () => productoDetalle?.unidades.find((u) => u.unidadMedidaId === unidadMedidaId),
    [productoDetalle, unidadMedidaId],
  );

  const cantidadNum = Number(cantidad);
  const cantidadBaseEstimada =
    Number.isFinite(cantidadNum) && cantidadNum > 0 && unidadSeleccionada
      ? Number((cantidadNum * unidadSeleccionada.factorConversion).toFixed(4))
      : null;

  const excedeStock =
    stockDisponible !== null &&
    cantidadBaseEstimada !== null &&
    cantidadBaseEstimada > stockDisponible;

  const enviarMerma = async (confirmarInmediatamente: boolean) => {
    setError(null);

    if (!almacenId || !productoId || !unidadMedidaId || !motivoMermaId) {
      setError('Complete todos los campos obligatorios (almacén, producto, unidad y motivo).');
      return;
    }
    if (!Number.isFinite(cantidadNum) || cantidadNum <= 0) {
      setError('La cantidad de merma debe ser estrictamente mayor a cero.');
      return;
    }
    if (observacion.trim().length < 5) {
      setError('La observación explicando el motivo de la merma es obligatoria (mínimo 5 caracteres).');
      return;
    }

    setGuardando(true);
    try {
      const res = await api.post('/almacen/mermas', {
        almacenId,
        productoId,
        unidadMedidaId,
        motivoMermaId,
        cantidad: cantidadNum,
        observacion: observacion.trim(),
        confirmarInmediatamente,
      });
      const nuevoId = res.data?.data?.id;
      router.push(
        nuevoId
          ? `/dashboard/almacen/mermas/${nuevoId}?creada=${confirmarInmediatamente ? 'confirmada' : 'borrador'}`
          : '/dashboard/almacen/mermas',
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo registrar la merma.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <Link href="/dashboard/almacen/mermas" className="hover:text-primary">Mermas</Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Registrar Merma</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Registrar Merma por Deterioro</h1>
          <p className="text-sm text-text-sec mt-0.5">
            Indique el producto afectado, almacén, cantidad, motivo y observación obligatoria. Al confirmar se descontará automáticamente del stock.
          </p>
        </div>

        <Link href="/dashboard/almacen/mermas" className="btn-secondary text-sm">
          ← Volver al listado
        </Link>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card text-sm text-text-sec py-10 text-center">Cargando datos...</div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            enviarMerma(false);
          }}
          className="card space-y-5"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="merma-almacen-id" className="label-field">
                Almacén / Ubicación <span className="text-error">*</span>
              </label>
              <select
                id="merma-almacen-id"
                value={almacenId}
                onChange={(e) => setAlmacenId(Number(e.target.value))}
                className="input-field bg-white"
                required
              >
                {catalogos.almacenes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.codigo} — {a.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="merma-producto-id" className="label-field">
                Producto / Artículo <span className="text-error">*</span>
              </label>
              <select
                id="merma-producto-id"
                value={productoId}
                onChange={(e) => setProductoId(Number(e.target.value))}
                className="input-field bg-white"
                required
              >
                {productos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.codigo} — {p.nombre}
                  </option>
                ))}
              </select>
            </div>

            {/* Indicador en vivo de Stock Disponible en el Almacén */}
            {productoDetalle && stockDisponible !== null && (
              <div className="md:col-span-2 p-3.5 rounded-lg bg-bg-layout border border-border-main flex flex-wrap items-center justify-between gap-2 text-sm">
                <div>
                  <span className="text-text-sec">Stock disponible en este almacén:</span>{' '}
                  <strong className={stockDisponible > 0 ? 'text-success font-mono' : 'text-error font-mono'}>
                    {stockDisponible} {productoDetalle.unidadBaseAbreviatura}
                  </strong>
                </div>
                {cantidadBaseEstimada !== null && (
                  <div className="text-xs">
                    Equivalente a descontar:{' '}
                    <strong className={excedeStock ? 'text-error' : 'text-text-main'}>
                      {cantidadBaseEstimada} {productoDetalle.unidadBaseAbreviatura}
                    </strong>
                    {excedeStock && (
                      <span className="ml-2 text-error font-bold">
                        (Supera el stock disponible — no podrá confirmarse)
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}

            <div>
              <label htmlFor="merma-unidad-id" className="label-field">
                Unidad de Medida <span className="text-error">*</span>
              </label>
              <select
                id="merma-unidad-id"
                value={unidadMedidaId}
                onChange={(e) => setUnidadMedidaId(Number(e.target.value))}
                className="input-field bg-white"
                required
              >
                {(productoDetalle?.unidades || []).map((u) => (
                  <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                    {u.codigoSunat} — {u.unidadNombre} (={u.factorConversion}{' '}
                    {productoDetalle?.unidadBaseAbreviatura})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="merma-cantidad" className="label-field">
                Cantidad de Merma <span className="text-error">*</span>
              </label>
              <input
                id="merma-cantidad"
                type="number"
                min="0.0001"
                step="any"
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
                className="input-field"
                required
              />
            </div>

            <div className="md:col-span-2">
              <label htmlFor="merma-motivo-id" className="label-field">
                Motivo de la Merma <span className="text-error">*</span>
              </label>
              <select
                id="merma-motivo-id"
                value={motivoMermaId}
                onChange={(e) => setMotivoMermaId(Number(e.target.value))}
                className="input-field bg-white"
                required
              >
                {catalogos.motivos.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nombre} {m.descripcion ? `— ${m.descripcion}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="merma-observacion" className="label-field">
                Observación detallada (obligatoria) <span className="text-error">*</span>
              </label>
              <textarea
                id="merma-observacion"
                rows={3}
                required
                minLength={5}
                maxLength={1000}
                value={observacion}
                onChange={(e) => setObservacion(e.target.value)}
                placeholder="Explique detalladamente la causa del deterioro, lote afectado, circunstancias y responsable de inspección..."
                className="input-field"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-border-main">
            <Link href="/dashboard/almacen/mermas" className="btn-secondary text-sm">
              Cancelar
            </Link>
            <button
              type="submit"
              disabled={guardando}
              className="btn-secondary text-sm disabled:opacity-60"
            >
              {guardando ? 'Guardando...' : 'Guardar como Borrador'}
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={() => enviarMerma(true)}
              className="btn-primary text-sm disabled:opacity-60"
            >
              {guardando ? 'Procesando...' : 'Registrar y Confirmar (Descontar Stock)'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
