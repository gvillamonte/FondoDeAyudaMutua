'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { IngresoAdjuntoMeta, IngresoDetalle } from '@/types/almacen';

const ROLES_REGISTRO = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];
const ROLES_ANULACION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'SUPERVISOR_FAM'];

const MIME_PERMITIDOS = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function IngresoDetallePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const ingresoId = Number(params?.id);

  const [ingreso, setIngreso] = useState<IngresoDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(() => {
    const creado = searchParams?.get('creado');
    if (creado === 'confirmado') {
      return 'Ingreso registrado y confirmado atómicamente. El stock fue incrementado y se generaron los movimientos en Kardex.';
    }
    if (creado === 'borrador') {
      return 'Ingreso guardado como Borrador. Puede revisarlo, editarlo, adjuntar documentos o confirmarlo para actualizar el stock.';
    }
    if (searchParams?.get('editado') === '1') {
      return 'Borrador de ingreso actualizado correctamente.';
    }
    return null;
  });

  const [mostrarConfirmar, setMostrarConfirmar] = useState(false);
  const [mostrarAnular, setMostrarAnular] = useState(false);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [procesando, setProcesando] = useState(false);

  // Subida de nuevo adjunto desde el detalle
  const [subiendoAdjunto, setSubiendoAdjunto] = useState(false);
  const [descAdjunto, setDescAdjunto] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [puedeOperar, setPuedeOperar] = useState(false);
  const [puedeAnular, setPuedeAnular] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const rol = String(JSON.parse(stored).rol || '').toUpperCase();
        setPuedeOperar(ROLES_REGISTRO.includes(rol));
        setPuedeAnular(ROLES_ANULACION.includes(rol));
      }
    } catch {}
  }, []);

  const cargarDetalle = useCallback(async () => {
    if (!Number.isFinite(ingresoId) || ingresoId <= 0) {
      setError('Identificador de ingreso inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/almacen/ingresos/${ingresoId}`);
      setIngreso(res.data?.data || null);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar el detalle del ingreso.');
    } finally {
      setLoading(false);
    }
  }, [ingresoId]);

  useEffect(() => {
    cargarDetalle();
  }, [cargarDetalle]);

  const handleConfirmar = async () => {
    if (!ingreso) return;
    setProcesando(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.patch(`/almacen/ingresos/${ingreso.id}/confirmar`);
      setIngreso(res.data?.data || ingreso);
      setMostrarConfirmar(false);
      setMensajeExito(
        'Ingreso confirmado correctamente. El stock del almacén fue actualizado y se generaron los movimientos en Kardex.',
      );
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo confirmar el ingreso.');
    } finally {
      setProcesando(false);
    }
  };

  const handleAnular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ingreso) return;
    if (motivoAnulacion.trim().length < 5) {
      setError('Ingrese un motivo de anulación de al menos 5 caracteres.');
      return;
    }
    setProcesando(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.patch(`/almacen/ingresos/${ingreso.id}/anular`, {
        motivoAnulacion: motivoAnulacion.trim(),
      });
      setIngreso(res.data?.data || ingreso);
      setMostrarAnular(false);
      setMotivoAnulacion('');
      setMensajeExito(
        ingreso.estado === 'CONFIRMADO'
          ? 'Ingreso anulado correctamente. El incremento de stock fue revertido mediante movimiento REVERSION_INGRESO.'
          : 'Borrador de ingreso anulado correctamente.',
      );
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo anular el ingreso.');
    } finally {
      setProcesando(false);
    }
  };

  const handleVerAdjunto = async (adj: IngresoAdjuntoMeta) => {
    if (!ingreso) return;
    setError(null);
    try {
      const res = await api.get(`/almacen/ingresos/${ingreso.id}/adjuntos/${adj.id}`, {
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: adj.mimeType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo abrir el archivo adjunto.');
    }
  };

  const handleSubirAdjunto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!ingreso) return;
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    const mime = (file.type || '').toLowerCase();
    if (!MIME_PERMITIDOS.has(mime)) {
      setError('Solo se permiten archivos PDF o imágenes (JPG, PNG, WEBP).');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('El archivo supera el límite permitido de 5 MB.');
      return;
    }

    setSubiendoAdjunto(true);
    setError(null);
    setMensajeExito(null);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      const res = await api.post(`/almacen/ingresos/${ingreso.id}/adjuntos`, {
        nombreArchivo: file.name,
        mimeType: mime,
        contenidoBase64: base64,
        descripcion: descAdjunto.trim() || undefined,
      });
      setIngreso(res.data?.data || ingreso);
      setDescAdjunto('');
      setMensajeExito(`Archivo "${file.name}" adjuntado correctamente.`);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo adjuntar el documento.');
    } finally {
      setSubiendoAdjunto(false);
    }
  };

  const handleEliminarAdjunto = async (adjId: number) => {
    if (!ingreso) return;
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.delete(`/almacen/ingresos/${ingreso.id}/adjuntos/${adjId}`);
      setIngreso(res.data?.data || ingreso);
      setMensajeExito('Adjunto eliminado del borrador.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo eliminar el adjunto.');
    }
  };

  if (loading) {
    return (
      <div className="card text-sm text-text-sec py-12 text-center">
        Cargando detalle del ingreso...
      </div>
    );
  }

  if (!ingreso) {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-error">{error || 'Ingreso de almacén no encontrado.'}</p>
        <Link href="/dashboard/almacen/ingresos" className="btn-secondary inline-block text-sm">
          ← Volver al listado
        </Link>
      </div>
    );
  }

  const badgeClass =
    ingreso.estado === 'CONFIRMADO'
      ? 'badge-approved'
      : ingreso.estado === 'ANULADO'
        ? 'badge-rejected'
        : 'badge-pending';

  return (
    <div className="space-y-6">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <Link href="/dashboard/almacen/ingresos" className="hover:text-primary">
              Ingresos de Almacén
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">{ingreso.codigo}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-text-main">Ingreso {ingreso.codigo}</h1>
            <span className={badgeClass}>{ingreso.estado}</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 border border-border-main text-text-main">
              {ingreso.tipoIngresoNombre}
            </span>
          </div>
          <p className="text-xs text-text-sec mt-1">
            Recibido el {new Date(ingreso.fechaRecepcion).toLocaleString('es-PE')} • Almacén:{' '}
            <strong className="text-text-main">{ingreso.almacenNombre}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/almacen/ingresos" className="btn-secondary text-sm">
            ← Listado
          </Link>
          {puedeOperar && ingreso.estado === 'BORRADOR' && (
            <>
              <Link
                href={`/dashboard/almacen/ingresos/${ingreso.id}/editar`}
                className="btn-secondary text-sm"
              >
                Editar Borrador
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMostrarConfirmar((v) => !v);
                  setMostrarAnular(false);
                }}
                className="btn-success text-sm"
              >
                Confirmar Ingreso (Actualizar Stock)
              </button>
            </>
          )}
          {puedeAnular && ingreso.estado !== 'ANULADO' && (
            <button
              type="button"
              onClick={() => {
                setMostrarAnular((v) => !v);
                setMostrarConfirmar(false);
              }}
              className="btn-danger text-sm"
            >
              {mostrarAnular ? 'Cancelar Anulación' : 'Anular Ingreso'}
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

      {/* Panel inline de Confirmación */}
      {mostrarConfirmar && ingreso.estado === 'BORRADOR' && (
        <div className="card border-green-300 bg-green-50/40 space-y-3">
          <h2 className="text-sm font-bold text-text-main">
            Confirmar Ingreso de Stock ({ingreso.codigo})
          </h2>
          <p className="text-xs text-text-main">
            Se ingresarán <strong>{ingreso.totalLineas} línea(s)</strong> equivalentes a{' '}
            <strong className="font-mono">+{ingreso.totalCantidadBase}</strong> unidades base en{' '}
            <strong>{ingreso.almacenNombre}</strong> y se registrarán los movimientos de Kardex tipo{' '}
            <strong>INGRESO</strong>. Una vez confirmado no podrá editarse.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMostrarConfirmar(false)}
              className="btn-secondary text-xs"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={procesando}
              onClick={handleConfirmar}
              className="btn-success text-xs"
            >
              {procesando ? 'Confirmando...' : 'Sí, Confirmar y Actualizar Stock'}
            </button>
          </div>
        </div>
      )}

      {/* Panel inline de Anulación */}
      {mostrarAnular && ingreso.estado !== 'ANULADO' && (
        <form onSubmit={handleAnular} className="card border-red-300 bg-red-50/40 space-y-3">
          <h2 className="text-sm font-bold text-error">Anular Ingreso ({ingreso.codigo})</h2>
          <p className="text-xs text-text-main">
            {ingreso.estado === 'CONFIRMADO'
              ? 'Este ingreso ya incrementó el stock. Al anularlo, el sistema revertirá atómicamente el stock de cada producto mediante movimientos REVERSION_INGRESO (validando que haya stock disponible).'
              : 'Este borrador quedará marcado como ANULADO sin afectar el stock.'}
          </p>
          <textarea
            rows={2}
            required
            minLength={5}
            maxLength={500}
            value={motivoAnulacion}
            onChange={(e) => setMotivoAnulacion(e.target.value)}
            placeholder="Ingrese el motivo obligatorio de anulación..."
            className="input-field bg-white text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMostrarAnular(false)}
              className="btn-secondary text-xs"
            >
              Cancelar
            </button>
            <button type="submit" disabled={procesando} className="btn-danger text-xs">
              {procesando ? 'Anulando...' : 'Confirmar Anulación'}
            </button>
          </div>
        </form>
      )}

      {/* Información de Cabecera + Trazabilidad */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 card space-y-4">
          <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
            Datos de Recepción y Respaldo Documental
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-text-sec">Almacén de Destino</dt>
              <dd className="font-medium text-text-main mt-0.5">
                {ingreso.almacenCodigo} — {ingreso.almacenNombre}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Tipo de Ingreso</dt>
              <dd className="font-medium text-text-main mt-0.5">{ingreso.tipoIngresoNombre}</dd>
            </div>
            {ingreso.tipoIngresoCodigo !== 'COMPRA_RAPIDA' && (
              <>
                <div>
                  <dt className="text-xs text-text-sec">Origen</dt>
                  <dd className="font-medium text-text-main mt-0.5">{ingreso.origenIngresoNombre}</dd>
                </div>
                <div>
                  <dt className="text-xs text-text-sec">Proveedor / Entidad de Origen</dt>
                  <dd className="font-medium text-text-main mt-0.5">
                    {ingreso.entidadOrigen || 'No especificado'}
                    {ingreso.entidadDocumento ? ` (${ingreso.entidadDocumento})` : ''}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-text-sec">¿Llegó Documento?</dt>
                  <dd className="mt-0.5">
                    {ingreso.llegoDocumento ? (
                      <span className="font-semibold text-success">Sí, con documento de respaldo</span>
                    ) : (
                      <span className="font-semibold text-warning">No llegó documento</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-text-sec">
                    {ingreso.llegoDocumento ? 'Documento / Referencia' : 'Motivo sin documento'}
                  </dt>
                  <dd className="font-medium text-text-main mt-0.5">
                    {ingreso.llegoDocumento
                      ? [ingreso.tipoDocumento, ingreso.numeroDocumento].filter(Boolean).join(' — ') ||
                        'Sin número especificado'
                      : ingreso.motivoSinDocumento || 'No indicado'}
                  </dd>
                </div>
              </>
            )}
            {ingreso.observaciones && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-text-sec">
                  {ingreso.tipoIngresoCodigo === 'COMPRA_RAPIDA'
                    ? 'Observación de Compra Rápida'
                    : 'Observaciones Generales'}
                </dt>
                <dd className="mt-1 p-3 rounded-lg bg-bg-layout border border-border-main text-text-main">
                  {ingreso.observaciones}
                </dd>
              </div>
            )}
            {ingreso.estado === 'ANULADO' && ingreso.motivoAnulacion && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-error font-semibold">Motivo de Anulación</dt>
                <dd className="mt-1 p-3 rounded-lg bg-red-50 border border-red-200 text-red-900">
                  {ingreso.motivoAnulacion}
                </dd>
              </div>
            )}
          </dl>
        </div>

        <div className="lg:col-span-5 card space-y-3">
          <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
            Trazabilidad y Ciclo de Vida
          </h2>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-text-sec">Usuario que Recibió</dt>
              <dd className="font-medium text-text-main">
                {ingreso.recibidoPorNombre || 'Usuario del sistema'} •{' '}
                <span className="text-xs text-text-sec">
                  {new Date(ingreso.fechaRecepcion).toLocaleString('es-PE')}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Registrado (Creado) por</dt>
              <dd className="font-medium text-text-main">
                {ingreso.creadoPorNombre || 'Usuario del sistema'} •{' '}
                <span className="text-xs text-text-sec">
                  {new Date(ingreso.createdAt).toLocaleString('es-PE')}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Confirmación (Actualización de Stock)</dt>
              <dd className="font-medium text-text-main">
                {ingreso.confirmadoAt
                  ? `${ingreso.confirmadoPorNombre || 'Usuario del sistema'} • ${new Date(ingreso.confirmadoAt).toLocaleString('es-PE')}`
                  : 'Pendiente de confirmación'}
              </dd>
            </div>
            {ingreso.anuladoAt && (
              <div>
                <dt className="text-xs text-text-sec">Anulación</dt>
                <dd className="font-medium text-error">
                  {ingreso.anuladoPorNombre || 'Usuario del sistema'} •{' '}
                  {new Date(ingreso.anuladoAt).toLocaleString('es-PE')}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      {/* Tabla de Productos Recibidos */}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
          <h2 className="text-base font-semibold text-text-main">
            Detalle de Productos ({ingreso.totalLineas})
          </h2>
          <div className="text-xs text-text-sec flex items-center gap-4">
            <span>
              Total Base:{' '}
              <strong className="font-mono text-success">+{ingreso.totalCantidadBase}</strong>
            </span>
            {ingreso.montoTotal > 0 && (
              <span>
                Monto Total:{' '}
                <strong className="font-mono text-text-main">
                  S/ {ingreso.montoTotal.toFixed(2)}
                </strong>
              </span>
            )}
          </div>
        </div>

        <div className="overflow-x-auto border border-border-main rounded-lg">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="table-header border-b border-border-main text-xs">
                <th className="py-2.5 px-3">Producto</th>
                <th className="py-2.5 px-3 text-right">Cantidad Recibida</th>
                <th className="py-2.5 px-3 text-right">Equiv. Base</th>
                <th className="py-2.5 px-3 text-right">Costo Unit. / Subtotal</th>
                <th className="py-2.5 px-3">Lote / Serie / Venc.</th>
                <th className="py-2.5 px-3">Observación</th>
                <th className="py-2.5 px-3 text-right">Stock Actual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {ingreso.detalles.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 px-3">
                    <Link
                      href={`/dashboard/almacen/productos/${d.productoId}`}
                      className="font-semibold text-text-main hover:text-primary"
                    >
                      {d.productoCodigo} — {d.productoNombre}
                    </Link>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-semibold text-success whitespace-nowrap">
                    +{d.cantidad} {d.unidadCodigo} ({d.unidadAbreviatura})
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">
                    <strong>{d.cantidadBase}</strong> {d.unidadBaseAbreviatura}{' '}
                    <span className="text-text-sec">(×{d.factorConversion})</span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs whitespace-nowrap">
                    {d.costoUnitario !== null ? (
                      <>
                        <div>S/ {d.costoUnitario.toFixed(2)}</div>
                        <div className="text-text-sec">
                          Sub: S/ {(d.subtotalCosto ?? 0).toFixed(2)}
                        </div>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-text-sec">
                    {[
                      d.lote ? `Lote: ${d.lote}` : null,
                      d.numeroSerie ? `Serie: ${d.numeroSerie}` : null,
                      d.fechaVencimiento ? `Vence: ${d.fechaVencimiento}` : null,
                    ]
                      .filter(Boolean)
                      .join(' • ') || '—'}
                  </td>
                  <td className="py-2.5 px-3 text-xs text-text-sec">{d.observacion || '—'}</td>
                  <td className="py-2.5 px-3 text-right font-mono text-xs font-bold text-primary whitespace-nowrap">
                    {d.stockActualAlmacen} {d.unidadBaseAbreviatura}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Documentos Adjuntos */}
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-main pb-2">
          <div>
            <h2 className="text-base font-semibold text-text-main">
              Documentos Adjuntos ({ingreso.adjuntos.length})
            </h2>
            <p className="text-xs text-text-sec">
              Comprobantes escaneados, guías de remisión o fotos de respaldo del ingreso.
            </p>
          </div>
          {puedeOperar && ingreso.estado !== 'ANULADO' && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                maxLength={300}
                value={descAdjunto}
                onChange={(e) => setDescAdjunto(e.target.value)}
                placeholder="Descripción opcional..."
                className="input-field text-xs py-1.5 w-48"
              />
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                onChange={handleSubirAdjunto}
                className="hidden"
              />
              <button
                type="button"
                disabled={subiendoAdjunto}
                onClick={() => fileRef.current?.click()}
                className="btn-secondary text-xs disabled:opacity-60"
              >
                {subiendoAdjunto ? 'Subiendo...' : '+ Adjuntar Documento / Foto'}
              </button>
            </div>
          )}
        </div>

        {ingreso.adjuntos.length === 0 ? (
          <p className="text-sm text-text-sec py-2">
            No hay archivos adjuntos registrados en este ingreso.
          </p>
        ) : (
          <ul className="divide-y divide-border-main border border-border-main rounded-lg">
            {ingreso.adjuntos.map((adj) => (
              <li
                key={adj.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div>
                  <div className="font-semibold text-text-main">{adj.nombreArchivo}</div>
                  <div className="text-xs text-text-sec">
                    {adj.mimeType} • {formatBytes(adj.tamanoBytes)}
                    {adj.descripcion ? ` • ${adj.descripcion}` : ''}
                    {adj.subidoPorNombre ? ` • Subido por ${adj.subidoPorNombre}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleVerAdjunto(adj)}
                    className="btn-secondary py-1 px-3 text-xs"
                  >
                    Ver / Descargar
                  </button>
                  {puedeOperar && ingreso.estado === 'BORRADOR' && (
                    <button
                      type="button"
                      onClick={() => handleEliminarAdjunto(adj.id)}
                      className="text-xs font-semibold text-error hover:underline px-2"
                    >
                      Eliminar
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Movimientos de Inventario (Kardex) */}
      <div className="card space-y-3">
        <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
          Movimientos de Inventario Asociados (Kardex)
        </h2>
        {ingreso.movimientos.length === 0 ? (
          <p className="text-sm text-text-sec py-4">
            Aún no se han generado movimientos de inventario (el ingreso debe ser confirmado para actualizar el stock).
          </p>
        ) : (
          <div className="overflow-x-auto border border-border-main rounded-lg">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="table-header border-b border-border-main text-xs">
                  <th className="py-2 px-3">ID Mov.</th>
                  <th className="py-2 px-3">Tipo</th>
                  <th className="py-2 px-3">Producto</th>
                  <th className="py-2 px-3">Fecha y Hora</th>
                  <th className="py-2 px-3">Variación Stock</th>
                  <th className="py-2 px-3">Stock Anterior → Posterior</th>
                  <th className="py-2 px-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-main">
                {ingreso.movimientos.map((mv) => (
                  <tr key={mv.id}>
                    <td className="py-2.5 px-3 font-mono font-semibold">#{mv.id}</td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          mv.tipoMovimiento === 'INGRESO' ? 'badge-approved' : 'badge-rejected'
                        }
                      >
                        {mv.tipoMovimiento}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs font-medium text-text-main">
                      {mv.productoCodigo} — {mv.productoNombre}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-text-sec whitespace-nowrap">
                      {new Date(mv.createdAt).toLocaleString('es-PE')}
                    </td>
                    <td
                      className={`py-2.5 px-3 font-mono font-bold whitespace-nowrap ${
                        mv.variacionStock >= 0 ? 'text-success' : 'text-error'
                      }`}
                    >
                      {mv.variacionStock > 0 ? '+' : ''}
                      {mv.variacionStock} {mv.unidadBaseAbreviatura}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-text-main whitespace-nowrap">
                      {mv.stockAnterior} → <strong>{mv.stockPosterior}</strong>{' '}
                      {mv.unidadBaseAbreviatura}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-text-sec">
                      {mv.usuarioNombre || 'Sistema'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
