'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import {
  EstadoTransferencia,
  TransferenciaListItem,
  TransferenciasCatalogos,
} from '@/types/almacen';

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];

const BADGE_ESTADO: Record<EstadoTransferencia, { label: string; cls: string }> = {
  BORRADOR: { label: 'Borrador', cls: 'bg-slate-100 text-slate-700 border-slate-300' },
  EN_TRANSITO: { label: 'En Tránsito', cls: 'bg-amber-50 text-amber-800 border-amber-300' },
  RECIBIDA: { label: 'Recibida', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  ANULADA: { label: 'Anulada', cls: 'bg-red-50 text-red-800 border-red-200' },
};

export default function AlmacenTransferenciasPage() {
  const [catalogos, setCatalogos] = useState<TransferenciasCatalogos>({
    almacenes: [],
    locales: [],
    motivos: [],
  });
  const [items, setItems] = useState<TransferenciaListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [puedeEscribir, setPuedeEscribir] = useState(false);

  const [almacenOrigenId, setAlmacenOrigenId] = useState('');
  const [almacenDestinoId, setAlmacenDestinoId] = useState('');
  const [localDestinoId, setLocalDestinoId] = useState('');
  const [motivoId, setMotivoId] = useState('');
  const [estado, setEstado] = useState<'TODOS' | EstadoTransferencia>('TODOS');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const rol = String(JSON.parse(stored).rol || '').toUpperCase();
        setPuedeEscribir(ROLES_ESCRITURA.includes(rol));
      }
    } catch {}
  }, []);

  useEffect(() => {
    let mounted = true;
    api
      .get('/almacen/transferencias/catalogos')
      .then((res) => {
        if (mounted && res.data?.data) setCatalogos(res.data.data);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  const cargar = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, any> = { page, limit, estado };
      if (almacenOrigenId) params.almacenOrigenId = Number(almacenOrigenId);
      if (almacenDestinoId) params.almacenDestinoId = Number(almacenDestinoId);
      if (localDestinoId) params.localDestinoId = Number(localDestinoId);
      if (motivoId) params.motivoTransferenciaId = Number(motivoId);
      if (search) params.search = search;

      const res = await api.get('/almacen/transferencias', { params });
      const data = res.data?.data;
      setItems(data?.items || []);
      setTotal(data?.pagination?.total ?? 0);
      setTotalPages(data?.pagination?.totalPages ?? 1);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo cargar el listado de transferencias.');
    } finally {
      setLoading(false);
    }
  }, [page, limit, estado, almacenOrigenId, almacenDestinoId, localDestinoId, motivoId, search]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Almacén</span> <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Transferencias</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main">
            Almacén — Transferencias de Stock entre Almacenes
          </h1>
          <p className="text-sm text-text-sec mt-0.5">
            Traslade mercadería y distintivos entre almacenes por caso/motivo con control de tránsito, confirmación de recepción, Guía PDF y trazabilidad automática en Kardex.
          </p>
        </div>

        {puedeEscribir && (
          <Link href="/dashboard/almacen/transferencias/nuevo" className="btn-primary text-sm">
            + Nueva Transferencia
          </Link>
        )}
      </div>

      {/* Filtros */}
      <div className="card p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="trf-search" className="label-field text-xs">
              Buscar (Código, Documento o Producto)
            </label>
            <input
              id="trf-search"
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Ej: TRF-000001, Morral..."
              className="input-field text-sm"
            />
          </div>

          <div className="md:col-span-2">
            <label htmlFor="trf-motivo" className="label-field text-xs">Caso / Motivo</label>
            <select
              id="trf-motivo"
              value={motivoId}
              onChange={(e) => { setMotivoId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los casos</option>
              {catalogos.motivos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="trf-origen" className="label-field text-xs">Almacén Origen</label>
            <select
              id="trf-origen"
              value={almacenOrigenId}
              onChange={(e) => { setAlmacenOrigenId(e.target.value); setPage(1); }}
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

          <div className="md:col-span-2">
            <label htmlFor="trf-destino" className="label-field text-xs">Almacén Destino</label>
            <select
              id="trf-destino"
              value={almacenDestinoId}
              onChange={(e) => { setAlmacenDestinoId(e.target.value); setPage(1); }}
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

          <div className="md:col-span-2">
            <label htmlFor="trf-estado" className="label-field text-xs">Estado</label>
            <select
              id="trf-estado"
              value={estado}
              onChange={(e) => { setEstado(e.target.value as 'TODOS' | EstadoTransferencia); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="TODOS">Todos</option>
              <option value="BORRADOR">Borrador</option>
              <option value="EN_TRANSITO">En Tránsito</option>
              <option value="RECIBIDA">Recibida</option>
              <option value="ANULADA">Anulada</option>
            </select>
          </div>

          <div className="md:col-span-1">
            <label htmlFor="trf-local" className="label-field text-xs">Local</label>
            <select
              id="trf-local"
              value={localDestinoId}
              onChange={(e) => { setLocalDestinoId(e.target.value); setPage(1); }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos</option>
              {catalogos.locales.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.codigo}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Tabla */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="table-header border-b border-border-main text-xs">
                <th className="py-3 px-4">Código / Fecha</th>
                <th className="py-3 px-4">Caso / Motivo</th>
                <th className="py-3 px-4">Origen → Destino</th>
                <th className="py-3 px-4 text-center">Ítems / Cant. Base</th>
                <th className="py-3 px-4 text-center">Estado</th>
                <th className="py-3 px-4 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    Cargando transferencias...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-text-sec">
                    No se encontraron transferencias con los filtros aplicados.
                  </td>
                </tr>
              ) : (
                items.map((t) => {
                  const badge = BADGE_ESTADO[t.estado] || BADGE_ESTADO.BORRADOR;
                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Link
                          href={`/dashboard/almacen/transferencias/${t.id}`}
                          className="font-mono font-bold text-[#8f0404] hover:underline"
                        >
                          {t.codigo}
                        </Link>
                        <div className="text-xs text-text-sec">
                          {t.fechaTransferencia
                            ? new Date(t.fechaTransferencia).toLocaleString('es-PE')
                            : '-'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-semibold text-text-main">{t.motivoNombre}</div>
                        {t.localDestinoNombre && (
                          <div className="text-text-sec">Local: {t.localDestinoNombre}</div>
                        )}
                        {t.referenciaDocumento && (
                          <div className="font-mono text-[11px] text-text-sec">
                            Doc.: {t.referenciaDocumento}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-medium text-text-main">{t.almacenOrigenNombre}</div>
                        <div className="text-text-sec">→ {t.almacenDestinoNombre}</div>
                      </td>
                      <td className="py-3 px-4 text-center font-mono text-xs whitespace-nowrap">
                        <div>
                          <strong>{t.totalLineas}</strong> ítem(s)
                        </div>
                        <div className="text-text-sec">{t.totalCantidadBase} base</div>
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded border text-xs font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <Link
                            href={`/dashboard/almacen/transferencias/${t.id}`}
                            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202]"
                          >
                            {t.estado === 'EN_TRANSITO' ? 'Recibir / Ver' : 'Ver Detalle'}
                          </Link>
                          {puedeEscribir && t.estado === 'BORRADOR' && (
                            <Link
                              href={`/dashboard/almacen/transferencias/${t.id}/editar`}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-border-main bg-white text-text-main hover:bg-slate-50"
                            >
                              Editar
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
          <span>
            Mostrando <strong className="text-text-main">{items.length}</strong> de{' '}
            <strong className="text-text-main">{total}</strong> transferencia(s)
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
