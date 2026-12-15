'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { MermaDetalle } from '@/types/almacen';

const ROLES_REGISTRO = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];
const ROLES_ANULACION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'SUPERVISOR_FAM'];

export default function MermaDetallePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const mermaId = Number(params?.id);

  const [merma, setMerma] = useState<MermaDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mensajeExito, setMensajeExito] = useState<string | null>(() => {
    const creada = searchParams?.get('creada');
    if (creada === 'confirmada') {
      return 'Merma registrada y confirmada atómicamente. El stock fue descontado y se registró el movimiento en Kardex.';
    }
    if (creada === 'borrador') {
      return 'Merma guardada como Borrador. Puede revisarla, editarla o confirmarla para descontar el stock.';
    }
    if (searchParams?.get('editada') === '1') {
      return 'Borrador de merma actualizado correctamente.';
    }
    return null;
  });

  // Paneles inline sin popups
  const [mostrarConfirmar, setMostrarConfirmar] = useState(false);
  const [mostrarAnular, setMostrarAnular] = useState(false);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [procesando, setProcesando] = useState(false);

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
    if (!Number.isFinite(mermaId) || mermaId <= 0) {
      setError('Identificador de merma inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/almacen/mermas/${mermaId}`);
      setMerma(res.data?.data || null);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar el detalle de la merma.');
    } finally {
      setLoading(false);
    }
  }, [mermaId]);

  useEffect(() => {
    cargarDetalle();
  }, [cargarDetalle]);

  const handleConfirmarMerma = async () => {
    if (!merma) return;
    setProcesando(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.patch(`/almacen/mermas/${merma.id}/confirmar`);
      setMerma(res.data?.data || merma);
      setMostrarConfirmar(false);
      setMensajeExito('Merma confirmada correctamente. Stock descontado y movimiento tipo MERMA generado en Kardex.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo confirmar la merma.');
    } finally {
      setProcesando(false);
    }
  };

  const handleAnularMerma = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!merma) return;
    if (motivoAnulacion.trim().length < 5) {
      setError('Ingrese un motivo de anulación de al menos 5 caracteres.');
      return;
    }

    setProcesando(true);
    setError(null);
    setMensajeExito(null);
    try {
      const res = await api.patch(`/almacen/mermas/${merma.id}/anular`, {
        motivoAnulacion: motivoAnulacion.trim(),
      });
      setMerma(res.data?.data || merma);
      setMostrarAnular(false);
      setMotivoAnulacion('');
      setMensajeExito(
        merma.estado === 'CONFIRMADA'
          ? 'Merma anulada correctamente. El descuento de stock fue revertido mediante movimiento REVERSION_MERMA.'
          : 'Borrador de merma anulado correctamente.',
      );
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo anular la merma.');
    } finally {
      setProcesando(false);
    }
  };

  if (loading) {
    return <div className="card text-sm text-text-sec py-12 text-center">Cargando detalle de la merma...</div>;
  }

  if (!merma) {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-error">{error || 'Merma no encontrada.'}</p>
        <Link href="/dashboard/almacen/mermas" className="btn-secondary inline-block text-sm">
          ← Volver al listado
        </Link>
      </div>
    );
  }

  const badgeClass =
    merma.estado === 'CONFIRMADA'
      ? 'badge-approved'
      : merma.estado === 'ANULADA'
        ? 'badge-rejected'
        : 'badge-pending';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <Link href="/dashboard/almacen/mermas" className="hover:text-primary">Mermas</Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">{merma.codigo}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-text-main">Merma {merma.codigo}</h1>
            <span className={badgeClass}>{merma.estado}</span>
          </div>
          <p className="text-xs text-text-sec mt-1">
            Registrada el {new Date(merma.fechaMerma).toLocaleString('es-PE')} • Almacén:{' '}
            <strong className="text-text-main">{merma.almacenNombre}</strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/almacen/mermas" className="btn-secondary text-sm">
            ← Listado
          </Link>
          {puedeOperar && merma.estado === 'BORRADOR' && (
            <>
              <Link href={`/dashboard/almacen/mermas/${merma.id}/editar`} className="btn-secondary text-sm">
                Editar Borrador
              </Link>
              <button
                type="button"
                onClick={() => { setMostrarConfirmar((v) => !v); setMostrarAnular(false); }}
                className="btn-success text-sm"
              >
                Confirmar Merma (Descontar Stock)
              </button>
            </>
          )}
          {puedeAnular && merma.estado !== 'ANULADA' && (
            <button
              type="button"
              onClick={() => { setMostrarAnular((v) => !v); setMostrarConfirmar(false); }}
              className="btn-danger text-sm"
            >
              {mostrarAnular ? 'Cancelar Anulación' : 'Anular Merma'}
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
      {mostrarConfirmar && merma.estado === 'BORRADOR' && (
        <div className="card border-green-300 bg-green-50/40 space-y-3">
          <h2 className="text-sm font-bold text-text-main">
            Confirmar Descuento de Stock ({merma.codigo})
          </h2>
          <p className="text-xs text-text-main">
            Se descontarán <strong>{merma.cantidadBase} {merma.unidadBaseAbreviatura}</strong> del almacén{' '}
            <strong>{merma.almacenNombre}</strong> (stock actual disponible:{' '}
            <strong className="font-mono">{merma.stockDisponibleActual} {merma.unidadBaseAbreviatura}</strong>) y se generará el movimiento de Kardex tipo <strong>MERMA</strong>.
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setMostrarConfirmar(false)} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button
              type="button"
              disabled={procesando}
              onClick={handleConfirmarMerma}
              className="btn-success text-xs"
            >
              {procesando ? 'Confirmando...' : 'Sí, Confirmar y Descontar Stock'}
            </button>
          </div>
        </div>
      )}

      {/* Panel inline de Anulación */}
      {mostrarAnular && merma.estado !== 'ANULADA' && (
        <form onSubmit={handleAnularMerma} className="card border-red-300 bg-red-50/40 space-y-3">
          <h2 className="text-sm font-bold text-error">
            Anular Merma ({merma.codigo})
          </h2>
          <p className="text-xs text-text-main">
            {merma.estado === 'CONFIRMADA'
              ? `Esta merma ya descontó ${merma.cantidadBase} ${merma.unidadBaseAbreviatura}. Al anularla, el sistema revertirá automáticamente el stock mediante un movimiento REVERSION_MERMA.`
              : 'Este borrador quedará marcado como ANULADA sin afectar stock.'}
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
            <button type="button" onClick={() => setMostrarAnular(false)} className="btn-secondary text-xs">
              Cancelar
            </button>
            <button type="submit" disabled={procesando} className="btn-danger text-xs">
              {procesando ? 'Anulando...' : 'Confirmar Anulación'}
            </button>
          </div>
        </form>
      )}

      {/* Ficha principal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 card space-y-4">
          <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
            Detalle de la Merma
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-xs text-text-sec">Producto afectado</dt>
              <dd className="font-semibold text-text-main mt-0.5">
                <Link href={`/dashboard/almacen/productos/${merma.productoId}`} className="hover:text-primary">
                  {merma.productoCodigo} — {merma.productoNombre}
                </Link>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Almacén / Ubicación</dt>
              <dd className="font-medium text-text-main mt-0.5">
                {merma.almacenCodigo} — {merma.almacenNombre}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Cantidad registrada</dt>
              <dd className="font-mono font-bold text-error mt-0.5">
                {merma.cantidad} {merma.unidadCodigo} ({merma.unidadAbreviatura})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Equivalente en Unidad Base (Descuento)</dt>
              <dd className="font-mono font-bold text-text-main mt-0.5">
                {merma.cantidadBase} {merma.unidadBaseAbreviatura} (factor ×{merma.factorConversion})
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Motivo de Merma</dt>
              <dd className="font-medium text-text-main mt-0.5">{merma.motivoNombre}</dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Stock disponible actual en este almacén</dt>
              <dd className="font-mono font-bold text-primary mt-0.5">
                {merma.stockDisponibleActual} {merma.unidadBaseAbreviatura}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-text-sec">Observación obligatoria</dt>
              <dd className="mt-1 p-3 rounded-lg bg-bg-layout border border-border-main text-text-main">
                {merma.observacion}
              </dd>
            </div>
            {merma.estado === 'ANULADA' && merma.motivoAnulacion && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-error font-semibold">Motivo de Anulación</dt>
                <dd className="mt-1 p-3 rounded-lg bg-red-50 border border-red-200 text-red-900">
                  {merma.motivoAnulacion}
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
              <dt className="text-xs text-text-sec">Registrado por</dt>
              <dd className="font-medium text-text-main">
                {merma.registradoPorNombre || 'Usuario del sistema'} •{' '}
                <span className="text-xs text-text-sec">{new Date(merma.createdAt).toLocaleString('es-PE')}</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-sec">Confirmación (Descuento de stock)</dt>
              <dd className="font-medium text-text-main">
                {merma.confirmadoAt
                  ? `${merma.confirmadoPorNombre || 'Usuario del sistema'} • ${new Date(merma.confirmadoAt).toLocaleString('es-PE')}`
                  : 'Pendiente de confirmación'}
              </dd>
            </div>
            {merma.anuladoAt && (
              <div>
                <dt className="text-xs text-text-sec">Anulación (Reversión)</dt>
                <dd className="font-medium text-error">
                  {merma.anuladoPorNombre || 'Usuario del sistema'} •{' '}
                  {new Date(merma.anuladoAt).toLocaleString('es-PE')}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>

      {/* Movimientos de Inventario (Kardex) generados */}
      <div className="card space-y-3">
        <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
          Movimientos de Inventario Asociados (Kardex)
        </h2>
        {merma.movimientos.length === 0 ? (
          <p className="text-sm text-text-sec py-4">
            Aún no se han generado movimientos de inventario (la merma debe ser confirmada para descontar stock).
          </p>
        ) : (
          <div className="overflow-x-auto border border-border-main rounded-lg">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="table-header border-b border-border-main text-xs">
                  <th className="py-2 px-3">ID Mov.</th>
                  <th className="py-2 px-3">Tipo</th>
                  <th className="py-2 px-3">Fecha y Hora</th>
                  <th className="py-2 px-3">Variación Stock</th>
                  <th className="py-2 px-3">Stock Anterior → Posterior</th>
                  <th className="py-2 px-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-main">
                {merma.movimientos.map((mv) => (
                  <tr key={mv.id}>
                    <td className="py-2.5 px-3 font-mono font-semibold">#{mv.id}</td>
                    <td className="py-2.5 px-3">
                      <span className={mv.tipoMovimiento === 'MERMA' ? 'badge-rejected' : 'badge-paid'}>
                        {mv.tipoMovimiento}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-text-sec">
                      {new Date(mv.createdAt).toLocaleString('es-PE')}
                    </td>
                    <td className={`py-2.5 px-3 font-mono font-bold ${mv.variacionStock < 0 ? 'text-error' : 'text-success'}`}>
                      {mv.variacionStock > 0 ? '+' : ''}
                      {mv.variacionStock} {merma.unidadBaseAbreviatura}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs text-text-main">
                      {mv.stockAnterior} → <strong>{mv.stockPosterior}</strong> {merma.unidadBaseAbreviatura}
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
