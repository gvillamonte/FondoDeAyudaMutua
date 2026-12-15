'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { EstadoTransferencia, TransferenciaDetalle } from '@/types/almacen';

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];

const BADGE_ESTADO: Record<EstadoTransferencia, { label: string; cls: string }> = {
  BORRADOR: { label: 'Borrador', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  EN_TRANSITO: { label: 'En Tránsito', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  RECIBIDA: { label: 'Recibida', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  ANULADA: { label: 'Anulada', cls: 'bg-red-50 text-red-800 border-red-200' },
};

export default function TransferenciaDetallePage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const trfId = Number(params?.id);

  const [trf, setTrf] = useState<TransferenciaDetalle | null>(null);
  const [loading, setLoading] = useState(true);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exito, setExito] = useState<string | null>(() => {
    if (searchParams?.get('creado') === '1') return 'Transferencia registrada correctamente.';
    if (searchParams?.get('actualizado') === '1') return 'Borrador de transferencia actualizado.';
    return null;
  });
  const [puedeEscribir, setPuedeEscribir] = useState(false);
  const [mostrarAnular, setMostrarAnular] = useState(false);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const rol = String(JSON.parse(stored).rol || '').toUpperCase();
        setPuedeEscribir(ROLES_ESCRITURA.includes(rol));
      }
    } catch {}
  }, []);

  const cargar = useCallback(async () => {
    if (!Number.isFinite(trfId) || trfId <= 0) {
      setError('Identificador de transferencia inválido.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/almacen/transferencias/${trfId}`);
      setTrf(res.data?.data || null);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar la transferencia.');
    } finally {
      setLoading(false);
    }
  }, [trfId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const ejecutarAccion = async (accion: 'despachar' | 'recibir') => {
    if (!trf) return;
    setProcesando(true);
    setError(null);
    setExito(null);
    try {
      const res = await api.patch(`/almacen/transferencias/${trf.id}/${accion}`);
      setTrf(res.data?.data || trf);
      setExito(
        accion === 'despachar'
          ? 'Transferencia despachada (EN TRÁNSITO). Stock descontado del almacén origen y registrado en Kardex.'
          : 'Recepción confirmada (RECIBIDA). Stock ingresado en almacén destino y registrado en Kardex.',
      );
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo ejecutar la operación.');
    } finally {
      setProcesando(false);
    }
  };

  const handleAnular = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trf || motivoAnulacion.trim().length < 5) {
      setError('Ingrese un motivo de anulación de al menos 5 caracteres.');
      return;
    }
    setProcesando(true);
    setError(null);
    setExito(null);
    try {
      const res = await api.patch(`/almacen/transferencias/${trf.id}/anular`, {
        motivoAnulacion: motivoAnulacion.trim(),
      });
      setTrf(res.data?.data || trf);
      setMostrarAnular(false);
      setMotivoAnulacion('');
      setExito('Transferencia anulada y stock revertido atómicamente en Kardex.');
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo anular la transferencia.');
    } finally {
      setProcesando(false);
    }
  };

  const abrirGuiaPdf = async () => {
    if (!trf) return;
    try {
      const res = await api.get(`/almacen/transferencias/${trf.id}/guia-pdf`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      setError('No se pudo generar la Guía Interna PDF.');
    }
  };

  if (loading) {
    return <div className="card py-12 text-center text-sm text-text-sec">Cargando transferencia...</div>;
  }

  if (!trf) {
    return (
      <div className="card space-y-3">
        <p className="text-sm text-error">{error || 'Transferencia no encontrada.'}</p>
        <Link href="/dashboard/almacen/transferencias" className="btn-secondary text-sm inline-block">
          ← Volver a Transferencias
        </Link>
      </div>
    );
  }

  const badge = BADGE_ESTADO[trf.estado] || BADGE_ESTADO.BORRADOR;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <Link href="/dashboard/almacen/transferencias" className="hover:text-primary">
              Transferencias
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">{trf.codigo}</span>
          </nav>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold font-mono text-text-main">{trf.codigo}</h1>
            <span className={`px-2.5 py-0.5 rounded border text-xs font-bold ${badge.cls}`}>
              {badge.label}
            </span>
          </div>
          <p className="text-sm text-text-sec mt-1">{trf.motivoNombre}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/almacen/transferencias" className="btn-secondary text-sm">
            ← Listado
          </Link>
          <button type="button" onClick={abrirGuiaPdf} className="btn-secondary text-sm">
            Guía Interna (PDF)
          </button>

          {puedeEscribir && trf.estado === 'BORRADOR' && (
            <>
              <Link
                href={`/dashboard/almacen/transferencias/${trf.id}/editar`}
                className="btn-secondary text-sm"
              >
                Editar Borrador
              </Link>
              <button
                type="button"
                disabled={procesando}
                onClick={() => ejecutarAccion('despachar')}
                className="px-3.5 py-2 rounded-lg text-sm font-semibold bg-amber-600 text-white hover:bg-amber-700 disabled:opacity-50"
              >
                Despachar (En Tránsito)
              </button>
            </>
          )}

          {puedeEscribir && trf.estado === 'EN_TRANSITO' && (
            <button
              type="button"
              disabled={procesando}
              onClick={() => ejecutarAccion('recibir')}
              className="btn-primary text-sm disabled:opacity-50"
            >
              Confirmar Recepción en Destino
            </button>
          )}

          {puedeEscribir && trf.estado !== 'ANULADA' && (
            <button
              type="button"
              onClick={() => setMostrarAnular((v) => !v)}
              className="btn-danger text-sm"
            >
              {mostrarAnular ? 'Cancelar Anulación' : 'Anular'}
            </button>
          )}
        </div>
      </div>

      {exito && (
        <div className="p-4 rounded-lg bg-green-50 border border-green-200 text-sm text-green-800 font-medium">
          {exito}
        </div>
      )}

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {mostrarAnular && trf.estado !== 'ANULADA' && (
        <form onSubmit={handleAnular} className="card border-red-300 bg-red-50/40 space-y-3">
          <h2 className="text-sm font-bold text-error">
            Confirmar Anulación de Transferencia ({trf.codigo})
          </h2>
          <p className="text-xs text-text-sec">
            {trf.estado === 'RECIBIDA'
              ? 'Se descontará el stock del almacén destino (si no fue consumido) y se devolverá al almacén origen generando asientos REVERSION_TRANSFERENCIA en Kardex.'
              : trf.estado === 'EN_TRANSITO'
                ? 'Se devolverá el stock al almacén origen generando asiento REVERSION_TRANSFERENCIA en Kardex.'
                : 'El borrador quedará anulado sin afectar inventario.'}
          </p>
          <textarea
            rows={2}
            required
            minLength={5}
            maxLength={500}
            value={motivoAnulacion}
            onChange={(e) => setMotivoAnulacion(e.target.value)}
            placeholder="Ingrese motivo de anulación (mín. 5 caracteres)..."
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

      {/* Cabecera de Datos */}
      <div className="card grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
        <div>
          <div className="text-xs text-text-sec">Almacén Origen</div>
          <div className="font-semibold text-text-main mt-0.5">{trf.almacenOrigenNombre}</div>
          <div className="font-mono text-xs text-text-sec">{trf.almacenOrigenCodigo}</div>
        </div>
        <div>
          <div className="text-xs text-text-sec">Almacén Destino</div>
          <div className="font-semibold text-text-main mt-0.5">{trf.almacenDestinoNombre}</div>
          <div className="font-mono text-xs text-text-sec">{trf.almacenDestinoCodigo}</div>
        </div>
        <div>
          <div className="text-xs text-text-sec">Local Destino / Caso</div>
          <div className="font-semibold text-text-main mt-0.5">
            {trf.localDestinoNombre || 'Sin local específico'}
          </div>
          <div className="text-xs text-text-sec">{trf.motivoNombre}</div>
        </div>
        <div>
          <div className="text-xs text-text-sec">Fecha / Documento Ref.</div>
          <div className="font-medium text-text-main mt-0.5">
            {new Date(trf.fechaTransferencia).toLocaleString('es-PE')}
          </div>
          <div className="font-mono text-xs text-text-sec">{trf.referenciaDocumento || 'Sin documento ref.'}</div>
        </div>
        <div className="md:col-span-2">
          <div className="text-xs text-text-sec">Trazabilidad de Operadores</div>
          <div className="text-xs text-text-main mt-0.5 space-y-0.5">
            <div>Creado por: <strong>{trf.creadoPorNombre || 'Sistema'}</strong></div>
            {trf.despachadoAt && (
              <div>
                Despachado por: <strong>{trf.despachadoPorNombre || 'Sistema'}</strong> ({new Date(trf.despachadoAt).toLocaleString('es-PE')})
              </div>
            )}
            {trf.recibidoAt && (
              <div>
                Recibido por: <strong>{trf.recibidoPorNombre || 'Sistema'}</strong> ({new Date(trf.recibidoAt).toLocaleString('es-PE')})
              </div>
            )}
            {trf.anuladoAt && (
              <div className="text-error">
                Anulado por: <strong>{trf.anuladoPorNombre || 'Sistema'}</strong> ({new Date(trf.anuladoAt).toLocaleString('es-PE')}) — {trf.motivoAnulacion}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Líneas de Productos */}
      <div className="card space-y-3">
        <h2 className="text-base font-semibold text-text-main border-b border-border-main pb-2">
          Productos Transferidos ({trf.detalles.length})
        </h2>
        <div className="overflow-x-auto border border-border-main rounded-lg">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="table-header border-b border-border-main">
                <th className="py-2.5 px-3">Producto</th>
                <th className="py-2.5 px-3 text-right">Cantidad</th>
                <th className="py-2.5 px-3 text-right">Equiv. Base</th>
                <th className="py-2.5 px-3 text-right">Stock Actual Origen</th>
                <th className="py-2.5 px-3 text-right">Stock Actual Destino</th>
                <th className="py-2.5 px-3">Observación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {trf.detalles.map((d) => (
                <tr key={d.id}>
                  <td className="py-2.5 px-3">
                    <div className="font-semibold text-text-main">{d.productoNombre}</div>
                    <div className="font-mono text-[11px] text-text-sec">{d.productoCodigo}</div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold">
                    {d.cantidad} {d.unidadAbreviatura}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono">
                    {d.cantidadBase} {d.unidadBaseAbreviatura}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-text-sec">
                    {d.stockActualOrigen} {d.unidadBaseAbreviatura}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono text-text-sec">
                    {d.stockActualDestino} {d.unidadBaseAbreviatura}
                  </td>
                  <td className="py-2.5 px-3 text-text-sec">{d.observacion || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Movimientos Kardex generados */}
      {trf.movimientos.length > 0 && (
        <div className="card space-y-3">
          <div className="flex items-center justify-between border-b border-border-main pb-2">
            <h2 className="text-base font-semibold text-text-main">
              Movimientos Registrados en Kardex ({trf.movimientos.length})
            </h2>
            <Link
              href={`/dashboard/almacen/kardex?search=${encodeURIComponent(trf.codigo)}`}
              className="text-xs font-semibold text-[#8f0404] hover:underline"
            >
              Ver en Kardex →
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="table-header border-b border-border-main">
                  <th className="py-2 px-3">Fecha</th>
                  <th className="py-2 px-3">Almacén</th>
                  <th className="py-2 px-3">Producto</th>
                  <th className="py-2 px-3">Tipo</th>
                  <th className="py-2 px-3 text-right">Variación</th>
                  <th className="py-2 px-3 text-right">Ant. → Post.</th>
                  <th className="py-2 px-3">Usuario</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-main">
                {trf.movimientos.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 px-3 font-mono whitespace-nowrap">
                      {new Date(m.createdAt).toLocaleString('es-PE')}
                    </td>
                    <td className="py-2 px-3 font-medium">{m.almacenNombre}</td>
                    <td className="py-2 px-3">{m.productoNombre}</td>
                    <td className="py-2 px-3 font-semibold">{m.tipoMovimiento}</td>
                    <td
                      className={`py-2 px-3 text-right font-mono font-bold ${
                        m.variacionStock >= 0 ? 'text-success' : 'text-error'
                      }`}
                    >
                      {m.variacionStock > 0 ? '+' : ''}
                      {m.variacionStock} {m.unidadBaseAbreviatura}
                    </td>
                    <td className="py-2 px-3 text-right font-mono">
                      {m.stockAnterior} → <strong>{m.stockPosterior}</strong>
                    </td>
                    <td className="py-2 px-3">{m.usuarioNombre || 'Sistema'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
