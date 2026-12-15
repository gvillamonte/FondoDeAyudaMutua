'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import {
  ConversionResultado,
  FormatoEtiqueta,
  ImpactoMovimientoResultado,
  ProductoDetalle,
  ProductoUnidadItem,
} from '@/types/almacen';

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];

export default function ProductoDetallePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const productoId = Number(params?.id);

  const [producto, setProducto] = useState<ProductoDetalle | null>(null);
  const [barcodeSvgUrl, setBarcodeSvgUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(() => {
    if (searchParams?.get('creado') === '1') {
      return 'Producto registrado en su unidad más pequeña (Nivel 1) con código automático y EAN-13. Ahora puede definir sus conversiones ascendentes (Paquete → Caja → ...).';
    }
    if (searchParams?.get('actualizado') === '1') {
      return 'Datos del producto actualizados correctamente.';
    }
    return null;
  });

  // Formulario inline: Agregar siguiente nivel ascendente expresado en UNIDAD BASE
  const [nuevaUnidadMedidaId, setNuevaUnidadMedidaId] = useState<number>(0);
  const [nuevaEquivalenciaBase, setNuevaEquivalenciaBase] = useState<string>('6');
  const [nuevaEsCompra, setNuevaEsCompra] = useState<boolean>(true);
  const [nuevaEsVenta, setNuevaEsVenta] = useState<boolean>(false);
  const [nuevoPrecioCompra, setNuevoPrecioCompra] = useState<string>('');
  const [nuevoPrecioVenta, setNuevoPrecioVenta] = useState<string>('');
  const [nuevoCodigoPresentacion, setNuevoCodigoPresentacion] = useState<string>('');
  const [guardandoConversion, setGuardandoConversion] = useState(false);

  // Edición inline de una conversión existente (expresada en unidad base)
  const [editandoConvId, setEditandoConvId] = useState<number | null>(null);
  const [editEquivalenciaBase, setEditEquivalenciaBase] = useState<string>('');
  const [editEsCompra, setEditEsCompra] = useState<boolean>(false);
  const [editEsVenta, setEditEsVenta] = useState<boolean>(false);
  const [editPrecioCompra, setEditPrecioCompra] = useState<string>('');
  const [editPrecioVenta, setEditPrecioVenta] = useState<string>('');

  // Impresión de etiquetas/stickers
  const [formatoEtiqueta, setFormatoEtiqueta] = useState<FormatoEtiqueta>('50x25');
  const [copias, setCopias] = useState<number>(1);
  const [codigoPresentacionSel, setCodigoPresentacionSel] = useState<string>('');
  const [generandoPdf, setGenerandoPdf] = useState(false);

  // Simulador de Recepción/Compra -> Unidad Mínima y Conversor Bidireccional (SQL Function)
  const [cantidadConv, setCantidadConv] = useState<string>('1');
  const [unidadOrigenId, setUnidadOrigenId] = useState<number>(0);
  const [unidadDestinoId, setUnidadDestinoId] = useState<number>(0);
  const [resultadoConv, setResultadoConv] = useState<ConversionResultado | null>(null);
  const [convirtiendo, setConvirtiendo] = useState(false);
  const [errorConv, setErrorConv] = useState<string | null>(null);

  // Simulador de Entrada / Salida en cualquier unidad (Impacto en Stock Base)
  const [tipoMovSim, setTipoMovSim] = useState<'ENTRADA' | 'SALIDA'>('SALIDA');
  const [cantidadMovSim, setCantidadMovSim] = useState<string>('2');
  const [unidadMovSimId, setUnidadMovSimId] = useState<number>(0);
  const [resultadoMovSim, setResultadoMovSim] = useState<ImpactoMovimientoResultado | null>(null);
  const [simulandoMov, setSimulandoMov] = useState(false);
  const [errorMovSim, setErrorMovSim] = useState<string | null>(null);

  // Panel inline de baja lógica (sin popup)
  const [mostrarPanelBaja, setMostrarPanelBaja] = useState(false);
  const [motivoBaja, setMotivoBaja] = useState('');
  const [procesandoEstado, setProcesandoEstado] = useState(false);
  const [combosAsociados, setCombosAsociados] = useState<
    { id: number; codigo: string; nombre: string; cantidadRequerida: number }[]
  >([]);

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

  const sincronizarControlesConProducto = useCallback((data: ProductoDetalle) => {
    if (data.unidades.length > 0) {
      const mayor = data.unidades[data.unidades.length - 1];
      const base = data.unidades[0];
      setUnidadOrigenId(mayor.unidadMedidaId);
      setUnidadDestinoId(base.unidadMedidaId);
      setUnidadMovSimId(mayor.unidadMedidaId);
    }
    if (data.siguientesUnidadesPermitidas.length > 0) {
      const idsRegistrados = new Set(data.unidades.map((u) => u.unidadMedidaId));
      const ultimo = data.unidades[data.unidades.length - 1];
      const primera =
        data.siguientesUnidadesPermitidas.find(
          (s) =>
            !idsRegistrados.has(s.id) &&
            !(ultimo && s.familia === ultimo.familia && s.nivelJerarquia < ultimo.nivelJerarquia),
        ) ||
        data.siguientesUnidadesPermitidas.find((s) => !idsRegistrados.has(s.id)) ||
        data.siguientesUnidadesPermitidas[0];
      const factorAnterior = ultimo?.factorConversion || 1;
      setNuevaUnidadMedidaId(primera.id);
      setNuevaEquivalenciaBase(
        primera.codigoSunat === 'KGM' || primera.codigoSunat === 'LTR'
          ? String(factorAnterior * 1000)
          : primera.codigoSunat === 'MTR'
            ? String(factorAnterior * 100)
            : String(factorAnterior * 6),
      );
    } else {
      setNuevaUnidadMedidaId(0);
    }
  }, []);

  const cargarSvg = useCallback(async (id: number, codigoBarrasOverride?: string) => {
    try {
      const res = await api.get(`/almacen/productos/${id}/barcode.svg`, {
        params: codigoBarrasOverride ? { codigoBarras: codigoBarrasOverride } : undefined,
        responseType: 'blob',
      });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'image/svg+xml' }));
      setBarcodeSvgUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
    } catch {
      setBarcodeSvgUrl(null);
    }
  }, []);

  const cargarDetalle = useCallback(async () => {
    if (!Number.isFinite(productoId) || productoId <= 0) {
      setError('Identificador de producto inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [res, combosRes] = await Promise.all([
        api.get(`/almacen/productos/${productoId}`),
        api.get(`/almacen/combos/por-producto/${productoId}`).catch(() => ({ data: { data: [] } })),
      ]);
      const data: ProductoDetalle = res.data?.data;
      setProducto(data);
      setCombosAsociados(combosRes.data?.data || []);
      sincronizarControlesConProducto(data);
      await cargarSvg(productoId);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar el detalle del producto.');
    } finally {
      setLoading(false);
    }
  }, [productoId, cargarSvg, sincronizarControlesConProducto]);

  useEffect(() => {
    cargarDetalle();
    return () => {
      setBarcodeSvgUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, [cargarDetalle]);

  const handleAgregarConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!producto || !nuevaUnidadMedidaId) return;

    const eqBase = Number(nuevaEquivalenciaBase);
    if (!Number.isFinite(eqBase) || eqBase <= 1) {
      setError(`La equivalencia en unidad base (${producto.unidadBaseAbreviatura}) debe ser mayor a 1.`);
      return;
    }

    setGuardandoConversion(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.post(`/almacen/productos/${producto.id}/conversiones`, {
        unidadMedidaId: nuevaUnidadMedidaId,
        equivalenciaUnidadBase: eqBase,
        esUnidadCompra: nuevaEsCompra,
        esUnidadVenta: nuevaEsVenta,
        precioCompraRef: nuevoPrecioCompra.trim() !== '' ? Number(nuevoPrecioCompra) : null,
        precioVentaRef: nuevoPrecioVenta.trim() !== '' ? Number(nuevoPrecioVenta) : null,
        codigoBarrasPresentacion: nuevoCodigoPresentacion.trim() || null,
      });
      const actualizado: ProductoDetalle = res.data?.data;
      setProducto(actualizado);
      sincronizarControlesConProducto(actualizado);
      setNuevoPrecioCompra('');
      setNuevoPrecioVenta('');
      setNuevaEsVenta(false);
      setNuevoCodigoPresentacion('');
      setResultadoConv(null);
      setResultadoMovSim(null);
      setMensajeExito(
        'Conversión guardada y validada correctamente en orden ascendente.',
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo registrar la conversión.');
    } finally {
      setGuardandoConversion(false);
    }
  };

  const iniciarEdicionConversion = (u: ProductoUnidadItem) => {
    setEditandoConvId(u.id);
    setEditEquivalenciaBase(String(u.factorConversion));
    setEditEsCompra(u.esUnidadCompra);
    setEditEsVenta(u.esUnidadVenta);
    setEditPrecioCompra(u.precioCompraRef !== null ? String(u.precioCompraRef) : '');
    setEditPrecioVenta(u.precioVentaRef !== null ? String(u.precioVentaRef) : '');
    setError(null);
  };

  const handleGuardarEdicionConversion = async (conversionId: number) => {
    if (!producto) return;
    const eqBase = Number(editEquivalenciaBase);
    if (!Number.isFinite(eqBase) || eqBase <= 1) {
      setError(`La equivalencia en unidad base (${producto.unidadBaseAbreviatura}) debe ser mayor a 1.`);
      return;
    }

    setGuardandoConversion(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.put(
        `/almacen/productos/${producto.id}/conversiones/${conversionId}`,
        {
          equivalenciaUnidadBase: eqBase,
          esUnidadCompra: editEsCompra,
          esUnidadVenta: editEsVenta,
          precioCompraRef: editPrecioCompra.trim() !== '' ? Number(editPrecioCompra) : null,
          precioVentaRef: editPrecioVenta.trim() !== '' ? Number(editPrecioVenta) : null,
        },
      );
      const actualizado: ProductoDetalle = res.data?.data;
      setProducto(actualizado);
      sincronizarControlesConProducto(actualizado);
      setEditandoConvId(null);
      setResultadoConv(null);
      setResultadoMovSim(null);
      setMensajeExito(
        'Conversión actualizada y consistencia jerárquica verificada correctamente.',
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'Error al actualizar la conversión.');
    } finally {
      setGuardandoConversion(false);
    }
  };

  const handleEliminarConversionSuperior = async (conversionId: number) => {
    if (!producto) return;
    setGuardandoConversion(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.delete(
        `/almacen/productos/${producto.id}/conversiones/${conversionId}`,
      );
      const actualizado: ProductoDetalle = res.data?.data;
      setProducto(actualizado);
      sincronizarControlesConProducto(actualizado);
      setEditandoConvId(null);
      setResultadoConv(null);
      setMensajeExito('Nivel superior eliminado correctamente.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo eliminar la conversión.');
    } finally {
      setGuardandoConversion(false);
    }
  };

  const handleCambiarCodigoEtiqueta = async (nuevoCodigo: string) => {
    setCodigoPresentacionSel(nuevoCodigo);
    await cargarSvg(productoId, nuevoCodigo || undefined);
  };

  const handleGenerarPdf = async (descargar: boolean) => {
    if (!producto) return;
    setGenerandoPdf(true);
    setError(null);
    try {
      const res = await api.get(`/almacen/productos/${producto.id}/etiqueta-pdf`, {
        params: {
          formato: formatoEtiqueta,
          copias: Math.min(Math.max(1, copias), 100),
          ...(codigoPresentacionSel ? { codigoBarras: codigoPresentacionSel } : {}),
        },
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      if (descargar) {
        const a = document.createElement('a');
        a.href = url;
        a.download = `etiqueta-${producto.codigo}-${formatoEtiqueta}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo generar el PDF de la etiqueta.');
    } finally {
      setGenerandoPdf(false);
    }
  };

  const handleConvertir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!producto) return;
    setErrorConv(null);
    const cant = Number(cantidadConv);
    if (!Number.isFinite(cant) || cant <= 0) {
      setErrorConv('Ingrese una cantidad mayor a cero.');
      return;
    }

    setConvirtiendo(true);
    try {
      const res = await api.post(`/almacen/productos/${producto.id}/convertir`, {
        cantidad: cant,
        unidadOrigenId,
        unidadDestinoId,
      });
      setResultadoConv(res.data?.data || null);
    } catch (err: any) {
      setErrorConv(err.response?.data?.message || 'No se pudo realizar la conversión.');
      setResultadoConv(null);
    } finally {
      setConvirtiendo(false);
    }
  };

  const handleSimularMovimiento = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!producto) return;
    setErrorMovSim(null);
    const cant = Number(cantidadMovSim);
    if (!Number.isFinite(cant) || cant <= 0) {
      setErrorMovSim('Ingrese una cantidad mayor a cero.');
      return;
    }

    setSimulandoMov(true);
    try {
      const res = await api.post(`/almacen/productos/${producto.id}/simular-movimiento`, {
        tipoMovimiento: tipoMovSim,
        cantidad: cant,
        unidadId: unidadMovSimId,
      });
      setResultadoMovSim(res.data?.data || null);
    } catch (err: any) {
      setErrorMovSim(err.response?.data?.message || 'No se pudo calcular el impacto en stock.');
      setResultadoMovSim(null);
    } finally {
      setSimulandoMov(false);
    }
  };

  const handleConfirmarBaja = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!producto) return;
    if (motivoBaja.trim().length < 5) {
      setError('Ingrese un motivo de baja de al menos 5 caracteres.');
      return;
    }

    setProcesandoEstado(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.patch(`/almacen/productos/${producto.id}/baja`, {
        motivoBaja: motivoBaja.trim(),
      });
      setProducto(res.data?.data || producto);
      setMostrarPanelBaja(false);
      setMotivoBaja('');
      setMensajeExito('Producto dado de baja correctamente. Su trazabilidad permanece registrada.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al dar de baja el producto.');
    } finally {
      setProcesandoEstado(false);
    }
  };

  const handleReactivar = async () => {
    if (!producto) return;
    setProcesandoEstado(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.patch(`/almacen/productos/${producto.id}/reactivar`);
      setProducto(res.data?.data || producto);
      setMensajeExito('Producto reactivado correctamente.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'Error al reactivar el producto.');
    } finally {
      setProcesandoEstado(false);
    }
  };

  if (loading) {
    return (
      <div className="card text-sm text-text-sec py-12 text-center">
        Cargando detalle del producto...
      </div>
    );
  }

  if (!producto) {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-error">{error || 'Producto no encontrado.'}</p>
        <Link href="/dashboard/almacen/productos" className="btn-secondary inline-block text-sm">
          ← Volver al listado
        </Link>
      </div>
    );
  }

  const ultimoNivelActual = producto.unidades[producto.unidades.length - 1];
  const idsUnidadesRegistradas = new Set(producto.unidades.map((u) => u.unidadMedidaId));
  const unidadSiguienteSel = producto.siguientesUnidadesPermitidas.find(
    (s) => s.id === nuevaUnidadMedidaId,
  );
  const esUnidadDuplicadaPreview = unidadSiguienteSel
    ? idsUnidadesRegistradas.has(unidadSiguienteSel.id)
    : false;
  const esOrdenDescendentePreview =
    Boolean(unidadSiguienteSel && ultimoNivelActual) &&
    unidadSiguienteSel!.familia === ultimoNivelActual!.familia &&
    unidadSiguienteSel!.nivelJerarquia < ultimoNivelActual!.nivelJerarquia;
  const factorPrevioBase = ultimoNivelActual?.factorConversion || 1;
  const eqBaseIngresada = Number(nuevaEquivalenciaBase);
  const cocientePreview =
    Number.isFinite(eqBaseIngresada) && eqBaseIngresada > factorPrevioBase
      ? eqBaseIngresada / factorPrevioBase
      : null;
  const esMultiploExactoPreview =
    cocientePreview !== null &&
    Math.floor(cocientePreview) >= 2 &&
    Math.abs(Math.floor(cocientePreview) * factorPrevioBase - eqBaseIngresada) < 0.0001;

  const codigosDisponibles = [
    { label: `Principal (${producto.codigoBarras})`, value: '' },
    ...producto.unidades
      .filter((u) => u.codigoBarrasPresentacion)
      .map((u) => ({
        label: `Nivel ${u.nivelOrden} — ${u.unidadNombre} (${u.codigoBarrasPresentacion})`,
        value: u.codigoBarrasPresentacion || '',
      })),
  ];

  return (
    <div className="space-y-6">
      {/* Encabezado y Breadcrumbs */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <Link href="/dashboard/almacen/productos" className="hover:text-primary">
              Productos
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">{producto.codigo}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-text-main">{producto.nombre}</h1>
            <span className={producto.activo ? 'badge-approved' : 'badge-rejected'}>
              {producto.activo ? 'Activo' : 'Dado de baja'}
            </span>
            <span
              className={
                producto.usaStock
                  ? 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-300'
              }
            >
              {producto.usaStock ? 'Utiliza control de stock' : 'Sin control de stock'}
            </span>
          </div>
          <p className="text-xs font-mono text-text-sec mt-1">
            Código Interno: <strong className="text-text-main">{producto.codigo}</strong> • EAN-13:{' '}
            <strong className="text-text-main">{producto.codigoBarras}</strong> • Unidad base de stock:{' '}
            <strong className="text-primary">
              {producto.unidadBaseCodigo} ({producto.unidadBaseAbreviatura})
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/almacen/productos" className="btn-secondary text-sm">
            ← Listado
          </Link>
          {puedeEscribir && producto.activo && (
            <>
              <Link
                href={`/dashboard/almacen/productos/${producto.id}/editar`}
                className="btn-primary text-sm"
              >
                Editar Ficha
              </Link>
              <button
                type="button"
                onClick={() => setMostrarPanelBaja((v) => !v)}
                className="btn-danger text-sm"
              >
                {mostrarPanelBaja ? 'Cancelar Baja' : 'Dar de Baja'}
              </button>
            </>
          )}
          {puedeEscribir && !producto.activo && (
            <button
              type="button"
              disabled={procesandoEstado}
              onClick={handleReactivar}
              className="btn-success text-sm disabled:opacity-60"
            >
              {procesandoEstado ? 'Reactivando...' : 'Reactivar Producto'}
            </button>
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

      {/* Alerta informativa si el producto pertenece a uno o más Combos activos */}
      {combosAsociados.length > 0 && (
        <div
          role="status"
          className="p-4 rounded-lg bg-amber-50 border border-amber-300 text-sm text-amber-950 space-y-1.5"
        >
          <div className="font-semibold flex flex-wrap items-center gap-2">
            <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-200 text-amber-950 uppercase">
              Integridad de Combos
            </span>
            <span>
              Este producto forma parte de {combosAsociados.length} combo(s) activo(s):
            </span>
          </div>
          <ul className="list-disc pl-5 text-xs space-y-0.5">
            {combosAsociados.map((c) => (
              <li key={c.id}>
                <strong className="font-mono">{c.codigo}</strong> — {c.nombre} (requiere{' '}
                <strong className="font-mono">{c.cantidadRequerida}</strong>{' '}
                {producto.unidadBaseAbreviatura} por combo)
              </li>
            ))}
          </ul>
          <p className="text-xs text-amber-900">
            Si da de baja este producto, los combos listados quedarán con stock disponible 0 y bloqueados para entrega en Distintivos hasta que el producto sea reactivado o reemplazado.
          </p>
        </div>
      )}

      {/* Panel inline de Baja Lógica (sin popup) */}
      {mostrarPanelBaja && producto.activo && (
        <form onSubmit={handleConfirmarBaja} className="card border-red-300 bg-red-50/40 space-y-3">
          <h2 className="text-sm font-bold text-error">
            Confirmar Baja Lógica del Producto ({producto.codigo})
          </h2>
          {combosAsociados.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-100 border border-amber-400 text-xs text-amber-950 space-y-1">
              <p className="font-bold">
                ⚠ Atención: Este producto es componente activo de {combosAsociados.length} combo(s):
              </p>
              <p>
                {combosAsociados.map((c) => `${c.codigo} (${c.nombre})`).join(', ')}. Al darlo de baja, dichos combos no podrán ser entregados en Distintivos.
              </p>
            </div>
          )}
          <p className="text-xs text-text-sec">
            El producto quedará inactivo y conservará su historial de auditoría. Ingrese el motivo obligatorio:
          </p>
          <textarea
            rows={2}
            required
            minLength={5}
            maxLength={500}
            value={motivoBaja}
            onChange={(e) => setMotivoBaja(e.target.value)}
            placeholder="Ej: Producto descontinuado o reemplazado por nueva presentación..."
            className="input-field bg-white text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMostrarPanelBaja(false)}
              className="btn-secondary text-xs"
            >
              Cancelar
            </button>
            <button type="submit" disabled={procesandoEstado} className="btn-danger text-xs">
              {procesandoEstado ? 'Procesando...' : 'Confirmar Baja Definitiva'}
            </button>
          </div>
        </form>
      )}

      {!producto.activo && (
        <div className="card border-red-200 bg-red-50/30 text-sm space-y-1">
          <div className="font-semibold text-error">Producto dado de baja</div>
          <p className="text-text-main">
            <strong>Motivo:</strong> {producto.motivoBaja || 'No especificado'}
          </p>
          {producto.fechaBaja && (
            <p className="text-xs text-text-sec">
              Fecha de baja: {new Date(producto.fechaBaja).toLocaleString('es-PE')}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Columna izquierda: Ficha + Cadena de Conversiones Ascendentes + Conversor */}
        <div className="lg:col-span-7 space-y-6">
          {/* Información general */}
          <div className="card space-y-3">
            <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
              Ficha del Producto
            </h2>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-text-sec">Categoría</dt>
                <dd className="font-medium text-text-main mt-0.5">
                  {producto.categoriaNombre} ({producto.categoriaCodigo})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">Unidad Base de Inventario (Nivel 1)</dt>
                <dd className="font-medium text-text-main mt-0.5">
                  {producto.unidadBaseCodigo} — {producto.unidadBaseNombre} ({producto.unidadBaseAbreviatura})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">Control de Stock</dt>
                <dd className="font-medium text-text-main mt-0.5">
                  {producto.usaStock ? (
                    <span>
                      Sí controla inventario{' '}
                      <span className="text-xs text-text-sec">
                        (Stock total actual:{' '}
                        <strong className="font-mono text-text-main">
                          {producto.stockActualTotal} {producto.unidadBaseAbreviatura}
                        </strong>
                        )
                      </span>
                    </span>
                  ) : (
                    <span className="text-text-sec">No utiliza stock (artículo / servicio sin inventario)</span>
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">Stock Mínimo</dt>
                <dd className="font-medium text-text-main mt-0.5">
                  {producto.usaStock
                    ? `${producto.stockMinimo} ${producto.unidadBaseAbreviatura}`
                    : 'No aplica'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">Familia SUNAT / Niveles</dt>
                <dd className="font-medium text-text-main mt-0.5">
                  {producto.unidadBaseFamilia} • {producto.nivelMaximo} nivel(es) configurado(s)
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-text-sec">Descripción</dt>
                <dd className="text-text-main mt-0.5">
                  {producto.descripcion || 'Sin descripción registrada.'}
                </dd>
              </div>
            </dl>
          </div>

          {/* Cadena Jerárquica Ascendente de Unidades SUNAT */}
          <div className="card space-y-4">
            <div className="border-b border-border-main pb-2">
              <h2 className="text-base font-semibold text-text-main">
                Cadena de Conversiones Ascendentes en Unidad Base (Catálogo 03 SUNAT)
              </h2>
              <p className="text-xs text-text-sec mt-0.5">
                Cada unidad mayor se expresa en <strong>{producto.unidadBaseNombre} ({producto.unidadBaseAbreviatura})</strong>, sin repetir unidades y validando múltiplos exactos. Las <strong>entradas y salidas</strong> pueden efectuarse en cualquier unidad registrada (conversión automática a unidad base).
              </p>
            </div>

            <div className="overflow-x-auto border border-border-main rounded-lg">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="table-header border-b border-border-main text-xs">
                    <th className="py-2 px-3">Nivel</th>
                    <th className="py-2 px-3">Unidad SUNAT</th>
                    <th className="py-2 px-3">Equivalencia en Unidad Base</th>
                    <th className="py-2 px-3">Desglose Jerárquico</th>
                    <th className="py-2 px-3">Uso</th>
                    {puedeEscribir && producto.activo && (
                      <th className="py-2 px-3 text-right">Acciones</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-main">
                  {producto.unidades.map((u) => {
                    const esUltimoNivel = u.nivelOrden === producto.nivelMaximo && u.nivelOrden > 1;
                    const editando = editandoConvId === u.id;

                    return (
                      <tr key={u.id} className={u.esUnidadBase ? 'bg-slate-50/70' : 'bg-white'}>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-slate-100 border border-border-main">
                            N{u.nivelOrden}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-text-main">
                            <span className="font-mono text-xs font-bold mr-1.5">{u.codigoSunat}</span>
                            {u.unidadNombre}
                          </div>
                          {u.precioCompraRef !== null && (
                            <div className="text-[11px] text-text-sec font-mono">
                              P. Compra Ref: S/ {u.precioCompraRef.toFixed(2)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs whitespace-nowrap">
                          {u.esUnidadBase ? (
                            <span className="font-mono font-bold text-primary">
                              1 {producto.unidadBaseAbreviatura} (Base)
                            </span>
                          ) : editando ? (
                            <div className="flex items-center gap-1.5">
                              <span>1 {u.unidadAbreviatura} =</span>
                              <input
                                type="number"
                                min="1.0001"
                                step="any"
                                value={editEquivalenciaBase}
                                onChange={(e) => setEditEquivalenciaBase(e.target.value)}
                                className="input-field py-1 px-2 text-xs w-20"
                              />
                              <span>{producto.unidadBaseAbreviatura}</span>
                            </div>
                          ) : (
                            <span className="font-mono font-bold text-primary">
                              1 {u.unidadAbreviatura} = {u.factorConversion} {producto.unidadBaseAbreviatura}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-xs text-text-main whitespace-nowrap">
                          {u.esUnidadBase ? (
                            <span className="text-text-sec">Unidad más pequeña</span>
                          ) : (
                            <span>
                              {u.cantidadPorInferior} {u.unidadInferiorAbreviatura} ×{' '}
                              {Number((u.factorConversion / u.cantidadPorInferior).toFixed(4))}{' '}
                              {producto.unidadBaseAbreviatura}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1">
                            {u.esUnidadBase && (
                              <span className="badge bg-slate-100 text-slate-800">Base</span>
                            )}
                            {editando ? (
                              <div className="flex flex-col gap-1">
                                <label className="inline-flex items-center gap-1 text-xs cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editEsCompra}
                                    onChange={(e) => setEditEsCompra(e.target.checked)}
                                    className="accent-[#8f0404]"
                                  />
                                  Compra
                                </label>
                                <label className="inline-flex items-center gap-1 text-xs cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editEsVenta}
                                    onChange={(e) => setEditEsVenta(e.target.checked)}
                                    className="accent-[#8f0404]"
                                  />
                                  Salida / Venta
                                </label>
                              </div>
                            ) : (
                              <>
                                {u.esUnidadCompra && <span className="badge-paid">Compra</span>}
                                {u.esUnidadVenta && <span className="badge-approved">Salida / Venta</span>}
                              </>
                            )}
                          </div>
                        </td>
                        {puedeEscribir && producto.activo && (
                          <td className="py-2.5 px-3 text-right whitespace-nowrap text-xs">
                            {u.esUnidadBase ? (
                              <span className="text-text-sec">Base fija</span>
                            ) : editando ? (
                              <div className="inline-flex gap-2">
                                <button
                                  type="button"
                                  disabled={guardandoConversion}
                                  onClick={() => handleGuardarEdicionConversion(u.id)}
                                  className="font-semibold text-success hover:underline"
                                >
                                  Guardar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditandoConvId(null)}
                                  className="text-text-sec hover:underline"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => iniciarEdicionConversion(u)}
                                  className="font-semibold text-text-main hover:text-primary hover:underline"
                                >
                                  Editar
                                </button>
                                {esUltimoNivel ? (
                                  <button
                                    type="button"
                                    disabled={guardandoConversion}
                                    onClick={() => handleEliminarConversionSuperior(u.id)}
                                    className="font-semibold text-error hover:underline"
                                  >
                                    Quitar
                                  </button>
                                ) : (
                                  <span
                                    title="Debe eliminar primero los niveles superiores en orden descendente"
                                    className="text-text-sec"
                                  >
                                    Bloqueado
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Formulario inline para agregar conversión en orden ascendente con todas las unidades SUNAT */}
            {puedeEscribir && producto.activo && ultimoNivelActual && (
              <div className="p-4 rounded-lg bg-bg-layout border border-border-main space-y-3">
                {producto.siguientesUnidadesPermitidas.length > 0 ? (
                  <form onSubmit={handleAgregarConversion} className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-text-main">
                        + Agregar Conversión de Unidad de Medida
                      </h3>
                      <span className="text-xs text-text-sec">
                        Última unidad registrada:{' '}
                        <strong>
                          {ultimoNivelActual.unidadNombre} ({ultimoNivelActual.factorConversion}{' '}
                          {producto.unidadBaseAbreviatura})
                        </strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                      <div className="sm:col-span-5">
                        <label htmlFor="conv-nueva-um" className="label-field text-xs">
                          Unidad Mayor (Todas las unidades SUNAT)
                        </label>
                        <select
                          id="conv-nueva-um"
                          value={nuevaUnidadMedidaId}
                          onChange={(e) => setNuevaUnidadMedidaId(Number(e.target.value))}
                          className="input-field bg-white text-sm"
                          required
                        >
                          {producto.siguientesUnidadesPermitidas.map((s) => {
                            const yaReg = idsUnidadesRegistradas.has(s.id);
                            return (
                              <option key={s.id} value={s.id}>
                                {s.codigoSunat} — {s.nombre} ({s.abreviatura})
                                {yaReg ? ' [Ya registrada]' : ''}
                              </option>
                            );
                          })}
                        </select>
                      </div>

                      <div className="sm:col-span-4">
                        <label htmlFor="conv-nueva-cant" className="label-field text-xs">
                          Equivalencia en unidad base (¿cuántas {producto.unidadBaseAbreviatura} = 1{' '}
                          {unidadSiguienteSel?.abreviatura || 'unidad'}?)
                        </label>
                        <input
                          id="conv-nueva-cant"
                          type="number"
                          min="1.0001"
                          step="any"
                          required
                          value={nuevaEquivalenciaBase}
                          onChange={(e) => setNuevaEquivalenciaBase(e.target.value)}
                          className="input-field bg-white text-sm"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        <label htmlFor="conv-nueva-precio" className="label-field text-xs">
                          P. Compra Ref. (Opc.)
                        </label>
                        <input
                          id="conv-nueva-precio"
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="0.00"
                          value={nuevoPrecioCompra}
                          onChange={(e) => setNuevoPrecioCompra(e.target.value)}
                          className="input-field bg-white text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="space-y-1">
                        <div className="flex flex-wrap gap-4">
                          <label className="inline-flex items-center gap-2 text-xs text-text-main cursor-pointer">
                            <input
                              type="checkbox"
                              checked={nuevaEsCompra}
                              onChange={(e) => setNuevaEsCompra(e.target.checked)}
                              className="h-4 w-4 accent-[#8f0404]"
                            />
                            Predeterminada de compra / recepción
                          </label>
                          <label className="inline-flex items-center gap-2 text-xs text-text-main cursor-pointer">
                            <input
                              type="checkbox"
                              checked={nuevaEsVenta}
                              onChange={(e) => setNuevaEsVenta(e.target.checked)}
                              className="h-4 w-4 accent-[#8f0404]"
                            />
                            Predeterminada de salida / venta
                          </label>
                        </div>
                        {unidadSiguienteSel && (
                          esUnidadDuplicadaPreview ? (
                            <p className="text-xs text-error font-medium">
                              ✕ Unidad duplicada: {unidadSiguienteSel.codigoSunat} — {unidadSiguienteSel.nombre} ya está registrada en este producto.
                            </p>
                          ) : esOrdenDescendentePreview ? (
                            <p className="text-xs text-error font-medium">
                              ✕ Orden no ascendente: {unidadSiguienteSel.nombre} es menor que la última unidad registrada ({ultimoNivelActual.unidadNombre}).
                            </p>
                          ) : Number.isFinite(eqBaseIngresada) && eqBaseIngresada > 0 ? (
                            esMultiploExactoPreview && cocientePreview ? (
                              <p className="text-xs text-success font-medium">
                                ✓ Consistente: 1 {unidadSiguienteSel.abreviatura} = {eqBaseIngresada}{' '}
                                {producto.unidadBaseAbreviatura}
                                {factorPrevioBase > 1 && (
                                  <>
                                    {' '}
                                    (equivale a{' '}
                                    <strong>
                                      {Math.floor(cocientePreview)} {ultimoNivelActual.unidadAbreviatura}
                                    </strong>{' '}
                                    × {factorPrevioBase} {producto.unidadBaseAbreviatura})
                                  </>
                                )}
                                .
                              </p>
                            ) : eqBaseIngresada <= factorPrevioBase ? (
                              <p className="text-xs text-error font-medium">
                                ✕ Orden no ascendente: la equivalencia debe ser estrictamente mayor a{' '}
                                {factorPrevioBase} {producto.unidadBaseAbreviatura}.
                              </p>
                            ) : (
                              <p className="text-xs text-error font-medium">
                                ✕ Debe ser múltiplo entero exacto mayor a {factorPrevioBase}{' '}
                                {producto.unidadBaseAbreviatura} (ej.: {factorPrevioBase * 2},{' '}
                                {factorPrevioBase * 3}, {factorPrevioBase * 6}...).
                              </p>
                            )
                          ) : null
                        )}
                      </div>

                      <button
                        type="submit"
                        disabled={guardandoConversion}
                        className="btn-primary text-xs py-2 disabled:opacity-60"
                      >
                        {guardandoConversion ? 'Guardando...' : 'Guardar Conversión'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <p className="text-xs text-text-sec">
                    No hay unidades de medida activas disponibles en el Catálogo SUNAT.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Simulador de Entrada / Salida en Cualquier Unidad (Impacto en Stock Base) */}
          <div className="card space-y-4">
            <div>
              <h2 className="text-base font-semibold text-text-main">
                Simulador de Entrada / Salida en Cualquier Unidad (Impacto en Stock Base)
              </h2>
              <p className="text-xs text-text-sec mt-0.5">
                Permite recibir o dar salida (venta, consumo, transferencia) en cualquier unidad registrada, convirtiendo automáticamente a{' '}
                <strong>{producto.unidadBaseNombre} ({producto.unidadBaseAbreviatura})</strong> vía{' '}
                <code className="font-mono">sp_almacen_calcular_impacto_stock</code>.
              </p>
            </div>

            {!producto.usaStock ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-border-main text-xs text-text-sec">
                Este producto está configurado <strong>sin control de stock</strong>, por lo que no genera movimientos de ingreso, merma ni descuento de inventario.
              </div>
            ) : (
              <>

            <form onSubmit={handleSimularMovimiento} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-3">
                <label htmlFor="mov-tipo" className="label-field text-xs">
                  Movimiento
                </label>
                <select
                  id="mov-tipo"
                  value={tipoMovSim}
                  onChange={(e) => setTipoMovSim(e.target.value as 'ENTRADA' | 'SALIDA')}
                  className="input-field bg-white text-sm"
                >
                  <option value="SALIDA">Salida / Venta</option>
                  <option value="ENTRADA">Entrada / Compra</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="mov-cant" className="label-field text-xs">
                  Cantidad
                </label>
                <input
                  id="mov-cant"
                  type="number"
                  min="0.0001"
                  step="any"
                  value={cantidadMovSim}
                  onChange={(e) => setCantidadMovSim(e.target.value)}
                  className="input-field text-sm"
                  required
                />
              </div>
              <div className="sm:col-span-4">
                <label htmlFor="mov-unidad" className="label-field text-xs">
                  Unidad de operación
                </label>
                <select
                  id="mov-unidad"
                  value={unidadMovSimId}
                  onChange={(e) => setUnidadMovSimId(Number(e.target.value))}
                  className="input-field bg-white text-sm"
                >
                  {producto.unidades.map((u) => (
                    <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                      N{u.nivelOrden}: {u.codigoSunat} — {u.unidadNombre} (={u.factorConversion}{' '}
                      {producto.unidadBaseAbreviatura})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={simulandoMov}
                  className="btn-primary w-full text-sm disabled:opacity-60"
                >
                  {simulandoMov ? 'Calculando...' : 'Calcular Stock'}
                </button>
              </div>
            </form>

            {errorMovSim && <p className="text-xs text-error font-medium">{errorMovSim}</p>}

            {resultadoMovSim && (
              <div className="p-4 rounded-lg bg-bg-layout border border-border-main text-sm space-y-1">
                <div className="font-bold text-text-main">
                  {resultadoMovSim.tipoMovimiento === 'SALIDA' ? 'Descuento automático de stock:' : 'Ingreso automático a stock:'}{' '}
                  <span className={resultadoMovSim.tipoMovimiento === 'SALIDA' ? 'text-error' : 'text-success'}>
                    {resultadoMovSim.variacionStockBase > 0 ? '+' : ''}
                    {resultadoMovSim.variacionStockBase} {resultadoMovSim.unidadBase.abreviatura}
                  </span>
                </div>
                <div className="text-xs text-text-sec">
                  Operación: <strong>{resultadoMovSim.cantidadMovimiento} {resultadoMovSim.unidad.nombre} ({resultadoMovSim.unidad.abreviatura})</strong> × factor <strong>{resultadoMovSim.factorAUnidadBase}</strong> ={' '}
                  <strong>{resultadoMovSim.cantidadEnUnidadBase} {resultadoMovSim.unidadBase.abreviatura}</strong> en unidad base.
                </div>
              </div>
            )}
              </>
            )}
          </div>

          {/* Conversor Bidireccional Controlado (Compra/Recepción -> Unidad Mínima) */}
          <div className="card space-y-4">
            <div>
              <h2 className="text-base font-semibold text-text-main">
                Conversor de Recepción / Compra a Unidad Mínima
              </h2>
              <p className="text-xs text-text-sec mt-0.5">
                Simula el ingreso en unidades mayores y su conversión automática a{' '}
                <strong>{producto.unidadBaseNombre} ({producto.unidadBaseAbreviatura})</strong> mediante la función SQL{' '}
                <code className="font-mono">fn_almacen_convertir_unidades</code>.
              </p>
            </div>

            <form onSubmit={handleConvertir} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-3">
                <label htmlFor="conv-cant" className="label-field text-xs">
                  Cantidad
                </label>
                <input
                  id="conv-cant"
                  type="number"
                  min="0.0001"
                  step="any"
                  value={cantidadConv}
                  onChange={(e) => setCantidadConv(e.target.value)}
                  className="input-field text-sm"
                  required
                />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="conv-origen" className="label-field text-xs">
                  De (Origen)
                </label>
                <select
                  id="conv-origen"
                  value={unidadOrigenId}
                  onChange={(e) => setUnidadOrigenId(Number(e.target.value))}
                  className="input-field bg-white text-sm"
                >
                  {producto.unidades.map((u) => (
                    <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                      N{u.nivelOrden}: {u.codigoSunat} ({u.unidadAbreviatura})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="conv-destino" className="label-field text-xs">
                  A (Destino)
                </label>
                <select
                  id="conv-destino"
                  value={unidadDestinoId}
                  onChange={(e) => setUnidadDestinoId(Number(e.target.value))}
                  className="input-field bg-white text-sm"
                >
                  {producto.unidades.map((u) => (
                    <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                      N{u.nivelOrden}: {u.codigoSunat} ({u.unidadAbreviatura})
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={convirtiendo}
                  className="btn-primary w-full text-sm disabled:opacity-60"
                >
                  {convirtiendo ? 'Calculando...' : 'Convertir'}
                </button>
              </div>
            </form>

            {errorConv && <p className="text-xs text-error font-medium">{errorConv}</p>}

            {resultadoConv && (
              <div className="p-4 rounded-lg bg-bg-layout border border-border-main text-sm space-y-1">
                <div className="font-bold text-text-main">
                  {resultadoConv.cantidadOrigen} {resultadoConv.unidadOrigen.nombre} ({resultadoConv.unidadOrigen.abreviatura}) ={' '}
                  <span className="text-primary">
                    {resultadoConv.cantidadDestino} {resultadoConv.unidadDestino.nombre} ({resultadoConv.unidadDestino.abreviatura})
                  </span>
                </div>
                <div className="text-xs text-text-sec">
                  Stock automático en unidad mínima:{' '}
                  <strong>
                    {resultadoConv.cantidadUnidadBase} {resultadoConv.unidadBase.abreviatura}
                  </strong>{' '}
                  • Factor aplicado: <strong>{resultadoConv.factorConversionAplicado}</strong>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Columna derecha: Código de Barras e Impresión de Etiquetas/Stickers */}
        <div className="lg:col-span-5 space-y-6">
          <div className="card space-y-4">
            <div className="border-b border-border-main pb-2">
              <h2 className="text-base font-semibold text-text-main">
                Código de Barras e Impresión de Etiqueta / Sticker
              </h2>
              <p className="text-xs text-text-sec mt-0.5">
                Generado vectorialmente en el servidor (GS1 EAN-13) para escaneo preciso en lectores 1D/2D.
              </p>
            </div>

            <div className="p-4 rounded-lg border border-dashed border-border-main bg-white flex flex-col items-center justify-center min-h-[150px]">
              {barcodeSvgUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={barcodeSvgUrl}
                  alt={`Código de barras ${producto.codigoBarras}`}
                  className="max-w-full h-auto"
                />
              ) : (
                <span className="text-xs text-text-sec">Cargando código de barras...</span>
              )}
            </div>

            <div className="space-y-3">
              {codigosDisponibles.length > 1 && (
                <div>
                  <label htmlFor="etiq-codigo" className="label-field text-xs">
                    Código a imprimir
                  </label>
                  <select
                    id="etiq-codigo"
                    value={codigoPresentacionSel}
                    onChange={(e) => handleCambiarCodigoEtiqueta(e.target.value)}
                    className="input-field bg-white text-sm"
                  >
                    {codigosDisponibles.map((c) => (
                      <option key={c.value || 'main'} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="etiq-formato" className="label-field text-xs">
                    Formato de Sticker
                  </label>
                  <select
                    id="etiq-formato"
                    value={formatoEtiqueta}
                    onChange={(e) => setFormatoEtiqueta(e.target.value as FormatoEtiqueta)}
                    className="input-field bg-white text-sm"
                  >
                    <option value="50x25">Térmica 50 × 25 mm</option>
                    <option value="60x40">Térmica 60 × 40 mm</option>
                    <option value="70x30">Térmica 70 × 30 mm</option>
                    <option value="a4">Hoja A4 (grilla 3×8)</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="etiq-copias" className="label-field text-xs">
                    Cantidad de copias
                  </label>
                  <input
                    id="etiq-copias"
                    type="number"
                    min={1}
                    max={100}
                    value={copias}
                    onChange={(e) => setCopias(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                    className="input-field text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                <button
                  type="button"
                  disabled={generandoPdf}
                  onClick={() => handleGenerarPdf(false)}
                  className="btn-primary text-sm disabled:opacity-60"
                >
                  {generandoPdf ? 'Generando...' : 'Imprimir Etiqueta (PDF)'}
                </button>
                <button
                  type="button"
                  disabled={generandoPdf}
                  onClick={() => handleGenerarPdf(true)}
                  className="btn-secondary text-sm disabled:opacity-60"
                >
                  Descargar PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
