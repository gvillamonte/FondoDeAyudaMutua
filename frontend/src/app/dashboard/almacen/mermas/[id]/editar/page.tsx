'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import api from '@/lib/api';
import {
  MermaDetalle,
  MermasCatalogos,
  ProductoDetalle,
  ProductoListItem,
} from '@/types/almacen';

export default function EditarMermaPage() {
  const params = useParams();
  const router = useRouter();
  const mermaId = Number(params?.id);

  const [catalogos, setCatalogos] = useState<MermasCatalogos>({ almacenes: [], motivos: [] });
  const [productos, setProductos] = useState<ProductoListItem[]>([]);
  const [merma, setMerma] = useState<MermaDetalle | null>(null);
  const [productoDetalle, setProductoDetalle] = useState<ProductoDetalle | null>(null);

  const [almacenId, setAlmacenId] = useState<number>(0);
  const [productoId, setProductoId] = useState<number>(0);
  const [unidadMedidaId, setUnidadMedidaId] = useState<number>(0);
  const [motivoMermaId, setMotivoMermaId] = useState<number>(0);
  const [cantidad, setCantidad] = useState<string>('1');
  const [observacion, setObservacion] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(mermaId) || mermaId <= 0) {
      setError('Identificador de merma inválido.');
      setLoading(false);
      return;
    }

    let mounted = true;
    Promise.all([
      api.get('/almacen/mermas/catalogos'),
      api.get('/almacen/productos', { params: { estado: 'ACTIVO', usaStock: 'SI', page: 1, limit: 100 } }),
      api.get(`/almacen/mermas/${mermaId}`),
    ])
      .then(([resCat, resProd, resMerma]) => {
        if (!mounted) return;
        setCatalogos(resCat.data?.data || { almacenes: [], motivos: [] });
        setProductos(resProd.data?.data?.items || []);
        const m: MermaDetalle = resMerma.data?.data;
        setMerma(m);
        if (m) {
          setAlmacenId(m.almacenId);
          setProductoId(m.productoId);
          setUnidadMedidaId(m.unidadMedidaId);
          setMotivoMermaId(m.motivoMermaId);
          setCantidad(String(m.cantidad));
          setObservacion(m.observacion);
        }
      })
      .catch((err: any) => {
        if (mounted) setError(err.response?.data?.message || 'Error al cargar la merma.');
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [mermaId]);

  useEffect(() => {
    if (!productoId) return;
    let mounted = true;
    api
      .get(`/almacen/productos/${productoId}`)
      .then((res) => {
        if (!mounted) return;
        const det: ProductoDetalle = res.data?.data;
        setProductoDetalle(det);
        setUnidadMedidaId((prev) =>
          det.unidades.some((u) => u.unidadMedidaId === prev) ? prev : det.unidadBaseId,
        );
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [productoId]);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cant = Number(cantidad);
    if (!Number.isFinite(cant) || cant <= 0) {
      setError('La cantidad debe ser mayor a cero.');
      return;
    }
    if (observacion.trim().length < 5) {
      setError('La observación es obligatoria (mínimo 5 caracteres).');
      return;
    }

    setGuardando(true);
    try {
      await api.put(`/almacen/mermas/${mermaId}`, {
        almacenId,
        productoId,
        unidadMedidaId,
        motivoMermaId,
        cantidad: cant,
        observacion: observacion.trim(),
      });
      router.push(`/dashboard/almacen/mermas/${mermaId}?editada=1`);
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'Error al actualizar el borrador.');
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
            <span className="text-text-main font-medium">Editar {merma?.codigo || `#${mermaId}`}</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">Editar Borrador de Merma</h1>
        </div>
        <Link href={`/dashboard/almacen/mermas/${mermaId}`} className="btn-secondary text-sm">
          ← Volver al detalle
        </Link>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {loading ? (
        <div className="card text-sm text-text-sec py-10 text-center">Cargando merma...</div>
      ) : merma && merma.estado !== 'BORRADOR' ? (
        <div className="card space-y-3">
          <p className="text-sm text-error font-medium">
            Esta merma está en estado {merma.estado} y ya no puede editarse.
          </p>
          <Link href={`/dashboard/almacen/mermas/${mermaId}`} className="btn-secondary inline-block text-sm">
            Ir al detalle
          </Link>
        </div>
      ) : (
        <form onSubmit={handleGuardar} className="card space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="ed-alm" className="label-field">Almacén</label>
              <select id="ed-alm" value={almacenId} onChange={(e) => setAlmacenId(Number(e.target.value))} className="input-field bg-white" required>
                {catalogos.almacenes.map((a) => (
                  <option key={a.id} value={a.id}>{a.codigo} — {a.nombre}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ed-prod" className="label-field">Producto</label>
              <select id="ed-prod" value={productoId} onChange={(e) => setProductoId(Number(e.target.value))} className="input-field bg-white" required>
                {productos.map((p) => (
                  <option key={p.id} value={p.id}>{p.codigo} — {p.nombre}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ed-um" className="label-field">Unidad de Medida</label>
              <select id="ed-um" value={unidadMedidaId} onChange={(e) => setUnidadMedidaId(Number(e.target.value))} className="input-field bg-white" required>
                {(productoDetalle?.unidades || []).map((u) => (
                  <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                    {u.codigoSunat} — {u.unidadNombre} (={u.factorConversion} {productoDetalle?.unidadBaseAbreviatura})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ed-cant" className="label-field">Cantidad</label>
              <input id="ed-cant" type="number" min="0.0001" step="any" value={cantidad} onChange={(e) => setCantidad(e.target.value)} className="input-field" required />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ed-motivo" className="label-field">Motivo</label>
              <select id="ed-motivo" value={motivoMermaId} onChange={(e) => setMotivoMermaId(Number(e.target.value))} className="input-field bg-white" required>
                {catalogos.motivos.map((m) => (
                  <option key={m.id} value={m.id}>{m.nombre}</option>
                ))}
              </select>
            </div>
            <div className="md:col-span-2">
              <label htmlFor="ed-obs" className="label-field">Observación obligatoria</label>
              <textarea id="ed-obs" rows={3} required minLength={5} maxLength={1000} value={observacion} onChange={(e) => setObservacion(e.target.value)} className="input-field" />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2 border-t border-border-main">
            <Link href={`/dashboard/almacen/mermas/${mermaId}`} className="btn-secondary text-sm">Cancelar</Link>
            <button type="submit" disabled={guardando} className="btn-primary text-sm">
              {guardando ? 'Guardando...' : 'Guardar Cambios'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
