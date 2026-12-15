'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import {
  ProductoDetalle,
  ProductoListItem,
  StockItem,
  TransferenciaDetalle,
  TransferenciasCatalogos,
} from '@/types/almacen';

interface LineaTransferenciaState {
  tempId: string;
  productoId: number;
  unidadMedidaId: number;
  cantidad: string;
  observacion: string;
}

interface TransferenciaFormProps {
  modo: 'crear' | 'editar';
  inicial?: TransferenciaDetalle;
  guardando: boolean;
  errorApi: string | null;
  onSubmit: (payload: any) => Promise<void>;
  cancelHref: string;
}

export default function TransferenciaForm({
  modo,
  inicial,
  guardando,
  errorApi,
  onSubmit,
  cancelHref,
}: TransferenciaFormProps) {
  const [catalogos, setCatalogos] = useState<TransferenciasCatalogos>({
    almacenes: [],
    locales: [],
    motivos: [],
  });
  const [productos, setProductos] = useState<ProductoListItem[]>([]);
  const [detallesPorProd, setDetallesPorProd] = useState<Record<number, ProductoDetalle>>({});
  const [stockOrigenPorProd, setStockOrigenPorProd] = useState<Record<number, number>>({});
  const [loadingInit, setLoadingInit] = useState(true);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  const [almacenOrigenId, setAlmacenOrigenId] = useState<number>(inicial?.almacenOrigenId || 0);
  const [almacenDestinoId, setAlmacenDestinoId] = useState<number>(inicial?.almacenDestinoId || 0);
  const [motivoId, setMotivoId] = useState<number>(inicial?.motivoTransferenciaId || 0);
  const [localDestinoId, setLocalDestinoId] = useState<string>(
    inicial?.localDestinoId ? String(inicial.localDestinoId) : '',
  );
  const [referenciaDocumento, setReferenciaDocumento] = useState<string>(
    inicial?.referenciaDocumento || '',
  );
  const [observacion, setObservacion] = useState<string>(inicial?.observacion || '');
  const [lineas, setLineas] = useState<LineaTransferenciaState[]>(() =>
    inicial && inicial.detalles.length > 0
      ? inicial.detalles.map((d, i) => ({
          tempId: `edit-${d.id}-${i}`,
          productoId: d.productoId,
          unidadMedidaId: d.unidadMedidaId,
          cantidad: String(d.cantidad),
          observacion: d.observacion || '',
        }))
      : [],
  );

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.get('/almacen/transferencias/catalogos'),
      api.get('/almacen/productos', { params: { estado: 'ACTIVO', usaStock: 'SI', page: 1, limit: 100 } }),
    ])
      .then(([resCat, resProd]) => {
        if (!mounted) return;
        const cat: TransferenciasCatalogos = resCat.data?.data || {
          almacenes: [],
          locales: [],
          motivos: [],
        };
        const prods: ProductoListItem[] = resProd.data?.data?.items || [];
        setCatalogos(cat);
        setProductos(prods);

        if (modo === 'crear') {
          if (cat.almacenes[0]) setAlmacenOrigenId(cat.almacenes[0].id);
          if (cat.almacenes[1]) setAlmacenDestinoId(cat.almacenes[1].id);
          if (cat.motivos[0]) setMotivoId(cat.motivos[0].id);
          if (prods[0]) {
            setLineas([
              {
                tempId: `new-${Date.now()}`,
                productoId: prods[0].id,
                unidadMedidaId: prods[0].unidadBaseId,
                cantidad: '1',
                observacion: '',
              },
            ]);
          }
        }
      })
      .finally(() => {
        if (mounted) setLoadingInit(false);
      });
    return () => {
      mounted = false;
    };
  }, [modo]);

  // Cargar stock actual del almacén origen
  useEffect(() => {
    if (!almacenOrigenId) return;
    let mounted = true;
    api
      .get('/almacen/stock', { params: { almacenId: almacenOrigenId } })
      .then((res) => {
        if (!mounted) return;
        const rows: StockItem[] = res.data?.data || [];
        const map: Record<number, number> = {};
        for (const r of rows) map[r.productoId] = r.stockActual;
        setStockOrigenPorProd(map);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [almacenOrigenId]);

  // Cargar unidades de cada producto usado en líneas
  useEffect(() => {
    const faltantes = Array.from(new Set(lineas.map((l) => l.productoId))).filter(
      (id) => id > 0 && !detallesPorProd[id],
    );
    if (faltantes.length === 0) return;
    let mounted = true;
    Promise.all(
      faltantes.map((id) =>
        api
          .get(`/almacen/productos/${id}`)
          .then((res) => ({ id, data: res.data?.data as ProductoDetalle }))
          .catch(() => null),
      ),
    ).then((results) => {
      if (!mounted) return;
      setDetallesPorProd((prev) => {
        const next = { ...prev };
        for (const r of results) {
          if (r?.data) next[r.id] = r.data;
        }
        return next;
      });
    });
    return () => {
      mounted = false;
    };
  }, [lineas, detallesPorProd]);

  const handleSeleccionarLocalDestino = (locIdStr: string) => {
    setLocalDestinoId(locIdStr);
    const loc = catalogos.locales.find((l) => String(l.id) === locIdStr);
    if (loc?.almacenId) {
      setAlmacenDestinoId(loc.almacenId);
    }
  };

  const agregarLinea = () => {
    const prodDefault = productos[0];
    if (!prodDefault) return;
    setLineas((prev) => [
      ...prev,
      {
        tempId: `new-${Date.now()}-${Math.random()}`,
        productoId: prodDefault.id,
        unidadMedidaId: prodDefault.unidadBaseId,
        cantidad: '1',
        observacion: '',
      },
    ]);
  };

  const actualizarLinea = (tempId: string, patch: Partial<LineaTransferenciaState>) => {
    setLineas((prev) =>
      prev.map((l) => {
        if (l.tempId !== tempId) return l;
        const next = { ...l, ...patch };
        if (patch.productoId !== undefined && patch.productoId !== l.productoId) {
          const p = productos.find((x) => x.id === patch.productoId);
          if (p) next.unidadMedidaId = p.unidadBaseId;
        }
        return next;
      }),
    );
  };

  const quitarLinea = (tempId: string) => {
    if (lineas.length <= 1) return;
    setLineas((prev) => prev.filter((l) => l.tempId !== tempId));
  };

  const ejecutarEnvio = async (accionInicial?: 'BORRADOR' | 'DESPACHAR' | 'RECIBIR_INMEDIATO') => {
    setErrorLocal(null);
    if (!almacenOrigenId || !almacenDestinoId) {
      setErrorLocal('Seleccione almacén origen y almacén destino.');
      return;
    }
    if (almacenOrigenId === almacenDestinoId) {
      setErrorLocal('El almacén origen y el almacén destino no pueden ser el mismo.');
      return;
    }
    if (!motivoId) {
      setErrorLocal('Seleccione el caso o motivo de la transferencia.');
      return;
    }
    if (lineas.length === 0) {
      setErrorLocal('Debe agregar al menos un producto a transferir.');
      return;
    }

    const detallesPayload = [];
    for (const l of lineas) {
      const cant = Number(l.cantidad);
      if (!l.productoId || !l.unidadMedidaId || !Number.isFinite(cant) || cant <= 0) {
        setErrorLocal('Verifique que todos los productos tengan unidad y cantidad mayor a cero.');
        return;
      }
      if (accionInicial && accionInicial !== 'BORRADOR') {
        const det = detallesPorProd[l.productoId];
        const um = det?.unidades.find((u) => u.unidadMedidaId === l.unidadMedidaId);
        const factor = um?.factorConversion || 1;
        const cantBase = cant * factor;
        const stk = stockOrigenPorProd[l.productoId] ?? 0;
        if (cantBase > stk) {
          const prod = productos.find((p) => p.id === l.productoId);
          setErrorLocal(
            `Stock insuficiente en origen para "${prod?.nombre || `#${l.productoId}`}" (disponible: ${stk}, requerido: ${cantBase}).`,
          );
          return;
        }
      }
      detallesPayload.push({
        productoId: l.productoId,
        unidadMedidaId: l.unidadMedidaId,
        cantidad: cant,
        observacion: l.observacion.trim() || null,
      });
    }

    await onSubmit({
      almacenOrigenId,
      almacenDestinoId,
      motivoTransferenciaId: motivoId,
      localDestinoId: localDestinoId ? Number(localDestinoId) : null,
      referenciaDocumento: referenciaDocumento.trim() || null,
      observacion: observacion.trim() || null,
      detalles: detallesPayload,
      ...(modo === 'crear' ? { accionInicial: accionInicial || 'BORRADOR' } : {}),
    });
  };

  if (loadingInit) {
    return <div className="card py-12 text-center text-sm text-text-sec">Cargando catálogos de transferencias...</div>;
  }

  const motivoSel = catalogos.motivos.find((m) => m.id === motivoId);

  return (
    <div className="space-y-6">
      {(errorLocal || errorApi) && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {errorLocal || errorApi}
        </div>
      )}

      {/* Cabecera */}
      <div className="card space-y-4">
        <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
          1. Datos de la Transferencia (Caso / Almacenes / Local Destino)
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="trf-form-motivo" className="label-field">
              Caso / Motivo de Transferencia <span className="text-error">*</span>
            </label>
            <select
              id="trf-form-motivo"
              value={motivoId}
              onChange={(e) => setMotivoId(Number(e.target.value))}
              className="input-field bg-white"
              required
            >
              <option value={0} disabled>Seleccione caso o motivo...</option>
              {catalogos.motivos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre}
                </option>
              ))}
            </select>
            {motivoSel?.descripcion && (
              <p className="text-xs text-text-sec mt-1">{motivoSel.descripcion}</p>
            )}
          </div>

          <div>
            <label htmlFor="trf-form-origen" className="label-field">
              Almacén Origen (descuenta stock) <span className="text-error">*</span>
            </label>
            <select
              id="trf-form-origen"
              value={almacenOrigenId}
              onChange={(e) => setAlmacenOrigenId(Number(e.target.value))}
              className="input-field bg-white"
              required
            >
              <option value={0} disabled>Seleccione almacén origen...</option>
              {catalogos.almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} — {a.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="trf-form-local" className="label-field">
              Local Destino (opcional — autoselecciona su almacén asignado)
            </label>
            <select
              id="trf-form-local"
              value={localDestinoId}
              onChange={(e) => handleSeleccionarLocalDestino(e.target.value)}
              className="input-field bg-white"
            >
              <option value="">— Sin local específico —</option>
              {catalogos.locales.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.codigo} — {l.nombre}
                  {l.almacenNombre ? ` → Almacén: ${l.almacenNombre}` : ' (Sin almacén asignado)'}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="trf-form-destino" className="label-field">
              Almacén Destino (recibe stock) <span className="text-error">*</span>
            </label>
            <select
              id="trf-form-destino"
              value={almacenDestinoId}
              onChange={(e) => setAlmacenDestinoId(Number(e.target.value))}
              className="input-field bg-white"
              required
            >
              <option value={0} disabled>Seleccione almacén destino...</option>
              {catalogos.almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} — {a.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="trf-form-doc" className="label-field">
              Documento / Memo de Referencia
            </label>
            <input
              id="trf-form-doc"
              type="text"
              maxLength={100}
              value={referenciaDocumento}
              onChange={(e) => setReferenciaDocumento(e.target.value)}
              placeholder="Ej: MEMO-045-2026, Campaña Distintivos..."
              className="input-field"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="trf-form-obs" className="label-field">
              Observaciones / Detalle operativo
            </label>
            <input
              id="trf-form-obs"
              type="text"
              maxLength={1000}
              value={observacion}
              onChange={(e) => setObservacion(e.target.value)}
              placeholder="Ej: Entrega programada para atención de colegiados en sede centro..."
              className="input-field"
            />
          </div>
        </div>
      </div>

      {/* Detalle de Productos */}
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
          <div>
            <h2 className="text-base font-semibold text-text-main">
              2. Productos a Transferir (solo productos con control de stock)
            </h2>
            <p className="text-xs text-text-sec">
              El stock disponible se consulta en vivo contra el Almacén Origen seleccionado.
            </p>
          </div>
          <button
            type="button"
            onClick={agregarLinea}
            disabled={productos.length === 0}
            className="btn-secondary text-xs"
          >
            + Agregar Producto
          </button>
        </div>

        <div className="overflow-x-auto border border-border-main rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="table-header border-b border-border-main">
                <th className="py-2.5 px-3">Producto</th>
                <th className="py-2.5 px-3">Unidad</th>
                <th className="py-2.5 px-3 text-right">Stock Origen</th>
                <th className="py-2.5 px-3 w-28">Cantidad</th>
                <th className="py-2.5 px-3">Equiv. Base</th>
                <th className="py-2.5 px-3">Observación</th>
                <th className="py-2.5 px-3 w-12"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {lineas.map((l) => {
                const prod = productos.find((p) => p.id === l.productoId);
                const det = detallesPorProd[l.productoId];
                const unidades = det?.unidades || [];
                const umSel = unidades.find((u) => u.unidadMedidaId === l.unidadMedidaId);
                const factor = umSel?.factorConversion || 1;
                const cantNum = Number(l.cantidad);
                const equivBase = Number.isFinite(cantNum) && cantNum > 0 ? Number((cantNum * factor).toFixed(4)) : 0;
                const stkDisp = stockOrigenPorProd[l.productoId] ?? 0;
                const excede = equivBase > stkDisp;

                return (
                  <tr key={l.tempId}>
                    <td className="py-2 px-3 min-w-[220px]">
                      <select
                        value={l.productoId}
                        onChange={(e) => actualizarLinea(l.tempId, { productoId: Number(e.target.value) })}
                        className="input-field bg-white text-xs py-1.5"
                      >
                        {productos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.codigo} — {p.nombre}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 px-3 min-w-[150px]">
                      <select
                        value={l.unidadMedidaId}
                        onChange={(e) => actualizarLinea(l.tempId, { unidadMedidaId: Number(e.target.value) })}
                        className="input-field bg-white text-xs py-1.5"
                      >
                        {unidades.length > 0 ? (
                          unidades.map((u) => (
                            <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                              {u.codigoSunat} ({u.unidadAbreviatura}) x{u.factorConversion}
                            </option>
                          ))
                        ) : (
                          <option value={l.unidadMedidaId}>
                            {prod?.unidadBaseAbreviatura || 'UND'}
                          </option>
                        )}
                      </select>
                    </td>
                    <td
                      className={`py-2 px-3 text-right font-mono font-bold whitespace-nowrap ${
                        stkDisp > 0 ? 'text-success' : 'text-error'
                      }`}
                    >
                      {stkDisp} {prod?.unidadBaseAbreviatura || ''}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="number"
                        min="0.0001"
                        step="any"
                        value={l.cantidad}
                        onChange={(e) => actualizarLinea(l.tempId, { cantidad: e.target.value })}
                        className={`input-field text-xs py-1.5 font-mono ${excede ? 'border-red-400 bg-red-50' : ''}`}
                      />
                    </td>
                    <td className={`py-2 px-3 font-mono whitespace-nowrap ${excede ? 'text-error font-bold' : 'text-text-sec'}`}>
                      {equivBase} {prod?.unidadBaseAbreviatura || ''}
                      {excede && <div className="text-[10px]">Excede stock</div>}
                    </td>
                    <td className="py-2 px-3">
                      <input
                        type="text"
                        maxLength={500}
                        value={l.observacion}
                        onChange={(e) => actualizarLinea(l.tempId, { observacion: e.target.value })}
                        placeholder="Opcional..."
                        className="input-field text-xs py-1.5"
                      />
                    </td>
                    <td className="py-2 px-3 text-center">
                      {lineas.length > 1 && (
                        <button
                          type="button"
                          onClick={() => quitarLinea(l.tempId)}
                          className="text-error font-bold hover:underline"
                          title="Quitar línea"
                        >
                          ✕
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Acciones */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link href={cancelHref} className="btn-secondary text-sm">
          Cancelar
        </Link>

        {modo === 'editar' ? (
          <button
            type="button"
            disabled={guardando}
            onClick={() => ejecutarEnvio()}
            className="btn-primary text-sm disabled:opacity-50"
          >
            {guardando ? 'Guardando...' : 'Guardar Cambios en Borrador'}
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={guardando}
              onClick={() => ejecutarEnvio('BORRADOR')}
              className="btn-secondary text-sm disabled:opacity-50"
            >
              Guardar Borrador
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={() => ejecutarEnvio('DESPACHAR')}
              className="px-4 py-2 rounded-lg text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
            >
              Despachar (En Tránsito)
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={() => ejecutarEnvio('RECIBIR_INMEDIATO')}
              className="btn-primary text-sm disabled:opacity-50"
            >
              {guardando ? 'Procesando...' : 'Transferir y Confirmar Recepción Inmediata'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
