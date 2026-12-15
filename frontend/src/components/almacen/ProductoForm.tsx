'use client';

import { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import {
  AlmacenCatalogos,
  AlmacenUbicacion,
  ProductoDetalle,
  ProductoFormPayload,
} from '@/types/almacen';

interface ProductoFormProps {
  modo: 'crear' | 'editar';
  catalogos: AlmacenCatalogos;
  productoInicial?: ProductoDetalle;
  guardando: boolean;
  errorApi: string | null;
  onSubmit: (payload: ProductoFormPayload) => Promise<void>;
  cancelHref: string;
}

const ETIQUETAS_FAMILIA: Record<string, string> = {
  CONTEO: 'Conteo / Empaques (Unidad → Paquete → Caja → Cartón/Paleta)',
  MASA: 'Masa / Peso (Miligramo/Gramo → Kilogramo/Libra → Tonelada)',
  VOLUMEN: 'Volumen (Mililitro/cm³ → Litro → Galón/Barril/m³)',
  LONGITUD: 'Longitud (Milímetro/Centímetro → Metro/Pie → Kilómetro)',
  AREA: 'Área (mm²/cm² → m²/ft²)',
  TIEMPO: 'Tiempo (Hora → Día → Semana → Mes → Año)',
  ENERGIA: 'Energía (Wh → kWh → MWh)',
  SERVICIO: 'Servicios (ZZ — Unidad Servicios)',
};

export default function ProductoForm({
  modo,
  catalogos,
  productoInicial,
  guardando,
  errorApi,
  onSubmit,
  cancelHref,
}: ProductoFormProps) {
  // REGLA OBLIGATORIA: solo unidades mínimas (Nivel 1 SUNAT) están permitidas al registrar un producto
  const unidadesMinimas = useMemo(
    () => catalogos.unidades.filter((u) => u.esUnidadMinima && u.nivelJerarquia === 1),
    [catalogos.unidades],
  );

  const unidadBaseInicial = productoInicial?.unidades.find((u) => u.esUnidadBase);
  const unidadCompraInicial = productoInicial?.unidades.find((u) => u.esUnidadCompra);
  const unidadVentaInicial = productoInicial?.unidades.find((u) => u.esUnidadVenta);
  const tieneConversionesSuperiores = Boolean(productoInicial && productoInicial.nivelMaximo > 1);

  const defaultUnidadBaseId =
    productoInicial?.unidadBaseId ||
    unidadesMinimas.find((u) => u.codigoSunat === 'NIU')?.id ||
    unidadesMinimas[0]?.id ||
    0;

  const [nombre, setNombre] = useState(productoInicial?.nombre || '');
  const [descripcion, setDescripcion] = useState(productoInicial?.descripcion || '');
  const [unidadBaseId, setUnidadBaseId] = useState<number>(defaultUnidadBaseId);
  const [usaStock, setUsaStock] = useState<boolean>(
    productoInicial ? productoInicial.usaStock : true,
  );
  const [stockMinimo, setStockMinimo] = useState<string>(
    productoInicial ? String(productoInicial.stockMinimo) : '0',
  );
  const bloqueadoDesactivarStock =
    modo === 'editar' &&
    Boolean(productoInicial?.usaStock) &&
    Number(productoInicial?.stockActualTotal || 0) > 0;
  const [precioCompraRef, setPrecioCompraRef] = useState<string>(
    unidadBaseInicial?.precioCompraRef !== null && unidadBaseInicial?.precioCompraRef !== undefined
      ? String(unidadBaseInicial.precioCompraRef)
      : '',
  );
  const [precioVentaRef, setPrecioVentaRef] = useState<string>(
    unidadBaseInicial?.precioVentaRef !== null && unidadBaseInicial?.precioVentaRef !== undefined
      ? String(unidadBaseInicial.precioVentaRef)
      : '',
  );
  const [unidadCompraId, setUnidadCompraId] = useState<number>(
    unidadCompraInicial?.unidadMedidaId || defaultUnidadBaseId,
  );
  const [unidadVentaId, setUnidadVentaId] = useState<number>(
    unidadVentaInicial?.unidadMedidaId || defaultUnidadBaseId,
  );
  const [almacenesDisponibles, setAlmacenesDisponibles] = useState<AlmacenUbicacion[]>([]);
  const [almacenIds, setAlmacenIds] = useState<number[]>(productoInicial?.almacenIds || []);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    api
      .get('/almacen/kardex/catalogos')
      .then((res) => {
        if (!mounted) return;
        setAlmacenesDisponibles(res.data?.data?.almacenes || []);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const unidadBaseInfo = useMemo(
    () => unidadesMinimas.find((u) => u.id === unidadBaseId),
    [unidadesMinimas, unidadBaseId],
  );

  // Agrupar unidades mínimas por familia para claridad
  const unidadesPorFamilia = useMemo(() => {
    const grupos: Record<string, typeof unidadesMinimas> = {};
    for (const u of unidadesMinimas) {
      const fam = u.familia || 'CONTEO';
      if (!grupos[fam]) grupos[fam] = [];
      grupos[fam].push(u);
    }
    return grupos;
  }, [unidadesMinimas]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorLocal(null);

    if (nombre.trim().length < 2) {
      setErrorLocal('Ingrese un nombre de producto válido (mínimo 2 caracteres).');
      return;
    }
    if (!unidadBaseId) {
      setErrorLocal('Seleccione la unidad de medida más pequeña (Nivel 1 SUNAT).');
      return;
    }

    const stockNum = usaStock ? Number(stockMinimo) : 0;
    if (usaStock && (!Number.isFinite(stockNum) || stockNum < 0)) {
      setErrorLocal('El stock mínimo debe ser un número mayor o igual a 0.');
      return;
    }

    const pCompra = precioCompraRef.trim() !== '' ? Number(precioCompraRef) : null;
    const pVenta = precioVentaRef.trim() !== '' ? Number(precioVentaRef) : null;
    if ((pCompra !== null && (!Number.isFinite(pCompra) || pCompra < 0)) || (pVenta !== null && (!Number.isFinite(pVenta) || pVenta < 0))) {
      setErrorLocal('Los precios referenciales no pueden ser negativos.');
      return;
    }

    await onSubmit({
      nombre: nombre.trim(),
      descripcion: descripcion.trim() || undefined,
      unidadBaseId,
      usaStock,
      stockMinimo: stockNum,
      precioCompraRef: pCompra,
      precioVentaRef: pVenta,
      almacenIds: almacenIds.length > 0 ? almacenIds : undefined,
      ...(modo === 'editar' ? { unidadCompraId, unidadVentaId } : {}),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {(errorLocal || errorApi) && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium"
        >
          {errorLocal || errorApi}
        </div>
      )}

      {/* Aviso normativo de regla obligatoria */}
      <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
        <p className="font-bold">
          Regla obligatoria de unidades de medida (SUNAT — Jerarquía Ascendente):
        </p>
        <ul className="list-disc pl-5 space-y-0.5">
          <li>
            Catálogo oficial <strong>SUNAT Catálogo N.º 03 ({catalogos.unidades.length} códigos UN/ECE Rec. 20)</strong> precargado — sin creación manual ni duplicados.
          </li>
          <li>
            Todo producto se registra inicialmente en su <strong>unidad de medida más pequeña (Nivel 1 — unidad base)</strong>. No se permite registrarlo directamente en paquetes o cajas.
          </li>
          <li>
            Las <strong>entradas y salidas (venta, consumo, transferencia)</strong> pueden realizarse en <strong>cualquier unidad registrada del producto</strong>, convirtiéndose automáticamente a unidad base para el control de stock.
          </li>
          <li>
            {modo === 'crear'
              ? 'Tras guardar el producto, podrá agregar paso a paso sus conversiones ascendentes expresadas en unidad base (ej.: 1 Paquete = 6 Unidades → 1 Caja = 36 Unidades, validando que cada nivel sea múltiplo exacto del anterior).'
              : 'Las conversiones ascendentes expresadas en unidad base (Paquete, Caja, etc.) se gestionan de forma secuencial desde la ficha de detalle del producto.'}
          </li>
        </ul>
      </div>

      {/* Datos Maestros del Producto */}
      <div className="card space-y-4">
        <div className="border-b border-border-main pb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-text-main">
              Información del Producto y Unidad Mínima (Nivel 1)
            </h2>
            <p className="text-xs text-text-sec mt-0.5">
              {modo === 'crear'
                ? 'El código interno (PRD-XXXXXX) y el código de barras GS1 EAN-13 se generarán automáticamente en base de datos.'
                : `Editando producto ${productoInicial?.codigo} — EAN-13: ${productoInicial?.codigoBarras}`}
            </p>
          </div>
          {modo === 'editar' && productoInicial && (
            <span className="font-mono text-xs px-2.5 py-1 rounded bg-slate-100 border border-border-main text-text-main font-semibold">
              {productoInicial.codigo} • {productoInicial.codigoBarras}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="prod-nombre" className="label-field">
              Nombre del producto <span className="text-error">*</span>
            </label>
            <input
              id="prod-nombre"
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej: Lapicero Tinta Gel Azul 0.5mm, Papel Bond A4..."
              className="input-field"
            />
          </div>

          <div>
            <label htmlFor="prod-um-base" className="label-field">
              Unidad de Medida Más Pequeña — Nivel 1 (SUNAT) <span className="text-error">*</span>
            </label>
            <select
              id="prod-um-base"
              value={unidadBaseId}
              disabled={tieneConversionesSuperiores}
              onChange={(e) => {
                const nuevaUm = Number(e.target.value);
                const anteriorUm = unidadBaseId;
                setUnidadBaseId(nuevaUm);
                if (unidadCompraId === anteriorUm) {
                  setUnidadCompraId(nuevaUm);
                }
                if (unidadVentaId === anteriorUm) {
                  setUnidadVentaId(nuevaUm);
                }
              }}
              className="input-field bg-white disabled:bg-slate-100 disabled:text-text-sec"
              required
            >
              <option value={0} disabled>
                Seleccione unidad mínima SUNAT...
              </option>
              {Object.entries(unidadesPorFamilia).map(([fam, lista]) => (
                <optgroup key={fam} label={ETIQUETAS_FAMILIA[fam] || fam}>
                  {lista.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.codigoSunat} — {u.nombre} ({u.abreviatura})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <p className="text-xs text-text-sec mt-1">
              {tieneConversionesSuperiores
                ? 'Bloqueada porque este producto ya tiene conversiones ascendentes registradas.'
                : 'Única unidad habilitada para control de stock y salidas/ventas.'}
            </p>
          </div>

          {/* Control de Stock (Checkbox) */}
          <div className="md:col-span-2 rounded-lg border border-border-main bg-bg-layout p-4 space-y-2">
            <label
              htmlFor="prod-usa-stock"
              className={`flex items-start gap-3 ${
                bloqueadoDesactivarStock ? 'cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <input
                id="prod-usa-stock"
                type="checkbox"
                checked={usaStock}
                disabled={bloqueadoDesactivarStock}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setUsaStock(checked);
                  if (!checked) setStockMinimo('0');
                }}
                className="mt-0.5 h-4 w-4 accent-[#8f0404] rounded border-border-main disabled:opacity-60"
              />
              <div className="space-y-0.5">
                <span className="text-sm font-semibold text-text-main block">
                  Este producto / artículo utiliza control de stock
                </span>
                <p className="text-xs text-text-sec">
                  {usaStock
                    ? 'Activado: el producto participa en Ingresos de Almacén, Mermas, consulta de Stock y descuentos automáticos en entregas.'
                    : 'Desactivado: el producto se registra sin inventario físico (excluido de Ingresos, Mermas y Stock; en Combos y Distintivos se entrega sin validar ni descontar stock).'}
                </p>
              </div>
            </label>

            {bloqueadoDesactivarStock && productoInicial && (
              <div
                role="status"
                className="p-2.5 rounded border border-amber-300 bg-amber-50 text-xs text-amber-950"
              >
                <strong>No se puede desactivar el control de stock:</strong> este producto aún cuenta con{' '}
                <strong className="font-mono">
                  {productoInicial.stockActualTotal} {productoInicial.unidadBaseAbreviatura}
                </strong>{' '}
                de stock actual en almacén. Regularice el stock a 0 primero (su historial de Kardex se conservará intacto).
              </div>
            )}
          </div>

          {usaStock ? (
            <div>
              <label htmlFor="prod-stock-min" className="label-field">
                Stock mínimo (en {unidadBaseInfo?.abreviatura || 'unidad mínima'})
              </label>
              <input
                id="prod-stock-min"
                type="number"
                min="0"
                step={unidadBaseInfo?.permiteDecimales ? '0.01' : '1'}
                value={stockMinimo}
                onChange={(e) => setStockMinimo(e.target.value)}
                className="input-field"
              />
            </div>
          ) : (
            <div>
              <label className="label-field">Stock mínimo</label>
              <div className="input-field bg-slate-100 text-text-sec text-sm cursor-not-allowed">
                No aplica (producto sin control de stock)
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="prod-precio-compra" className="label-field">
                P. Compra Ref. ({unidadBaseInfo?.abreviatura || 'UND'})
              </label>
              <input
                id="prod-precio-compra"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={precioCompraRef}
                onChange={(e) => setPrecioCompraRef(e.target.value)}
                className="input-field"
              />
            </div>
            <div>
              <label htmlFor="prod-precio-venta" className="label-field">
                P. Salida/Venta Ref. ({unidadBaseInfo?.abreviatura || 'UND'})
              </label>
              <input
                id="prod-precio-venta"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={precioVentaRef}
                onChange={(e) => setPrecioVentaRef(e.target.value)}
                className="input-field"
              />
            </div>
          </div>

          {almacenesDisponibles.length > 0 && (
            <div className="md:col-span-2 p-3 rounded-lg border border-border-main bg-bg-layout space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="label-field m-0">
                  Asignar manualmente a Almacenes (Kardex)
                </span>
                <span className="text-xs text-text-sec">
                  Opcional: marque solo los almacenes donde se gestionará este producto
                </span>
              </div>
              <div className="flex flex-wrap gap-3">
                {almacenesDisponibles.map((alm) => {
                  const checked = almacenIds.includes(alm.id);
                  return (
                    <label
                      key={alm.id}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded border border-border-main bg-white text-xs cursor-pointer hover:border-primary"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setAlmacenIds((prev) => Array.from(new Set([...prev, alm.id])));
                          } else {
                            setAlmacenIds((prev) => prev.filter((id) => id !== alm.id));
                          }
                        }}
                        className="rounded border-border-main text-primary focus:ring-primary"
                      />
                      <span className="font-medium text-text-main">
                        {alm.nombre} ({alm.codigo})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {modo === 'editar' && productoInicial && productoInicial.unidades.length > 1 && (
            <>
              <div>
                <label htmlFor="prod-um-compra" className="label-field">
                  Unidad Predeterminada de Compra / Recepción
                </label>
                <select
                  id="prod-um-compra"
                  value={unidadCompraId}
                  onChange={(e) => setUnidadCompraId(Number(e.target.value))}
                  className="input-field bg-white"
                >
                  {productoInicial.unidades.map((u) => (
                    <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                      Nivel {u.nivelOrden}: {u.codigoSunat} — {u.unidadNombre} (={u.factorConversion}{' '}
                      {productoInicial.unidadBaseAbreviatura})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="prod-um-venta" className="label-field">
                  Unidad Predeterminada de Salida / Venta
                </label>
                <select
                  id="prod-um-venta"
                  value={unidadVentaId}
                  onChange={(e) => setUnidadVentaId(Number(e.target.value))}
                  className="input-field bg-white"
                >
                  {productoInicial.unidades.map((u) => (
                    <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                      Nivel {u.nivelOrden}: {u.codigoSunat} — {u.unidadNombre} (={u.factorConversion}{' '}
                      {productoInicial.unidadBaseAbreviatura})
                    </option>
                  ))}
                </select>
                <p className="text-xs text-text-sec mt-1">
                  Las salidas pueden hacerse en cualquiera de las unidades registradas (descuento automático en unidad base).
                </p>
              </div>
            </>
          )}

          <div className="md:col-span-2">
            <label htmlFor="prod-descripcion" className="label-field">
              Descripción / Especificación técnica
            </label>
            <input
              id="prod-descripcion"
              type="text"
              maxLength={1000}
              value={descripcion}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Marca, medidas, color o especificaciones adicionales (opcional)"
              className="input-field"
            />
          </div>
        </div>
      </div>

      {/* Acciones */}
      <div className="flex items-center justify-end gap-3">
        <Link href={cancelHref} className="btn-secondary">
          Cancelar
        </Link>
        <button type="submit" disabled={guardando} className="btn-primary disabled:opacity-60">
          {guardando
            ? 'Guardando...'
            : modo === 'crear'
              ? 'Registrar en Unidad Mínima y Continuar a Conversiones →'
              : 'Guardar Cambios'}
        </button>
      </div>
    </form>
  );
}
