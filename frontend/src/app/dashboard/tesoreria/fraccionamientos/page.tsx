'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';

interface FraccionamientoItem {
  idFraccionamiento: number;
  colegiadoId: string;
  cip: string;
  dni: string;
  nombreCompleto: string;
  capitulo: string;
  estadoCodigo: string;
  estadoDesc: string;
  fechaFraccionamiento: string | null;
  porcentajeInicial: number;
  mesInicialDeuda: string | null;
  mesFinalDeuda: string | null;
  nroCuotas: number;
  nroCuotasPagadas: number;
  deudaAportes: number;
  deudaMultas: number;
  deudaTotal: number;
  centroLabores: string | null;
  observacion: string | null;
  proximaFechaPago: string | null;
  proximoMontoPago: number | null;
}

interface CuotaFraccionamientoItem {
  id: number;
  nroCuota: number;
  descripcion: string;
  monto: number;
  montoPagado: number;
  fechaVencimiento: string | null;
  fechaPago: string | null;
  comprobante: string | null;
  pagado: boolean;
}

interface FraccionamientosResponse {
  items: FraccionamientoItem[];
  resumen: {
    totalGeneral: number;
    vigentes: number;
    cancelados: number;
    anulados: number;
    montoTotalVigente: number;
  };
  capitulos: string[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

function fmtFechaPe(iso: string | null) {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export default function ListaFraccionamientosPage() {
  const [data, setData] = useState<FraccionamientosResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [estado, setEstado] = useState('');
  const [capitulo, setCapitulo] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [detalleModal, setDetalleModal] = useState<FraccionamientoItem | null>(null);
  const [cuotasDetalle, setCuotasDetalle] = useState<CuotaFraccionamientoItem[]>([]);
  const [loadingCuotas, setLoadingCuotas] = useState(false);

  const abrirDetalleModal = async (item: FraccionamientoItem) => {
    setDetalleModal(item);
    setCuotasDetalle([]);
    setLoadingCuotas(true);
    try {
      const res = await api.get(`/tesoreria/fraccionamientos/${item.idFraccionamiento}/cuotas`);
      setCuotasDetalle(res.data?.data ?? res.data ?? []);
    } catch {
      setCuotasDetalle([]);
    } finally {
      setLoadingCuotas(false);
    }
  };

  const cargarFraccionamientos = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params: Record<string, string | number> = { page, limit };
      if (search.trim()) params.search = search.trim();
      if (estado) params.estado = estado;
      if (capitulo) params.capitulo = capitulo;
      if (fechaDesde) params.fechaDesde = fechaDesde;
      if (fechaHasta) params.fechaHasta = fechaHasta;

      const res = await api.get('/tesoreria/fraccionamientos', { params });
      setData(res.data?.data ?? res.data);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          'No se pudo cargar la lista de fraccionamientos.',
      );
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, estado, capitulo, fechaDesde, fechaHasta]);

  useEffect(() => {
    void cargarFraccionamientos();
  }, [cargarFraccionamientos]);

  const limpiarFiltros = () => {
    setSearch('');
    setEstado('');
    setCapitulo('');
    setFechaDesde('');
    setFechaHasta('');
    setPage(1);
  };

  const badgeEstado = (cod: string, desc: string) => {
    if (cod === '0' || desc.toUpperCase() === 'VIGENTE') {
      return 'bg-amber-50 border-amber-300 text-amber-900';
    }
    if (cod === '1' || desc.toUpperCase() === 'CANCELADO') {
      return 'bg-green-50 border-green-300 text-green-800';
    }
    return 'bg-red-50 border-red-300 text-red-800';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav className="text-xs text-text-sec mb-1 flex items-center gap-1.5">
            <span>Tesorería</span>
            <span>/</span>
            <span className="text-text-main font-medium">Lista de Fraccionamientos</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main tracking-tight">
            Colegiados con Convenio de Fraccionamiento
          </h1>
          <p className="text-sm text-text-sec mt-1">
            Listado completo de colegiados con fraccionamiento registrado en padrón, con filtros por estado, capítulo, fechas y búsqueda.
          </p>
        </div>
        <Link href="/dashboard/tesoreria/fraccionamiento-deuda" className="btn-secondary text-xs">
          Ir a Cálculo de Fraccionamiento
        </Link>
      </div>

      {/* Tarjetas resumen */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="card p-4">
          <div className="text-xs text-text-sec">Total Convenios</div>
          <div className="text-xl font-bold text-text-main font-mono mt-1">
            {data?.resumen.totalGeneral ?? 0}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-text-sec">Vigentes</div>
          <div className="text-xl font-bold text-amber-700 font-mono mt-1">
            {data?.resumen.vigentes ?? 0}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-text-sec">Cancelados</div>
          <div className="text-xl font-bold text-green-700 font-mono mt-1">
            {data?.resumen.cancelados ?? 0}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-text-sec">Anulados</div>
          <div className="text-xl font-bold text-red-700 font-mono mt-1">
            {data?.resumen.anulados ?? 0}
          </div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-text-sec">Deuda Vigente Total</div>
          <div className="text-xl font-bold text-[#8f0404] font-mono mt-1">
            S/ {(data?.resumen.montoTotalVigente ?? 0).toFixed(2)}
          </div>
        </div>
      </div>

      {/* Filtros */}
      <div className="card space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2">
            <label className="label-field text-xs">Buscar (DNI, CIP o Nombre)</label>
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Ej: 412452, 45123456 o apellido..."
              className="input-field bg-white text-sm"
            />
          </div>
          <div>
            <label className="label-field text-xs">Estado</label>
            <select
              value={estado}
              onChange={(e) => {
                setEstado(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los estados</option>
              <option value="0">VIGENTE</option>
              <option value="1">CANCELADO</option>
              <option value="2">ANULADO</option>
            </select>
          </div>
          <div>
            <label className="label-field text-xs">Capítulo</label>
            <select
              value={capitulo}
              onChange={(e) => {
                setCapitulo(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value="">Todos los capítulos</option>
              {(data?.capitulos || []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-field text-xs">Registros por página</label>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className="label-field text-xs">Fecha Desde</label>
            <input
              type="date"
              value={fechaDesde}
              onChange={(e) => {
                setFechaDesde(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            />
          </div>
          <div>
            <label className="label-field text-xs">Fecha Hasta</label>
            <input
              type="date"
              value={fechaHasta}
              onChange={(e) => {
                setFechaHasta(e.target.value);
                setPage(1);
              }}
              className="input-field bg-white text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={limpiarFiltros} className="btn-secondary text-xs">
              Limpiar filtros
            </button>
            <button
              type="button"
              onClick={cargarFraccionamientos}
              disabled={loading}
              className="btn-primary text-xs"
            >
              {loading ? 'Consultando...' : 'Actualizar'}
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-red-900 text-sm">
          {error}
        </div>
      )}

      {/* Tabla */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 border-b border-border-main uppercase text-text-sec">
              <tr>
                <th className="py-3 px-3 font-semibold"># Conv.</th>
                <th className="py-3 px-3 font-semibold">CIP / DNI</th>
                <th className="py-3 px-3 font-semibold">Colegiado</th>
                <th className="py-3 px-3 font-semibold">Capítulo</th>
                <th className="py-3 px-3 font-semibold">Fecha Conv.</th>
                <th className="py-3 px-3 font-semibold">Próx. Fecha Pago</th>
                <th className="py-3 px-3 font-semibold text-center">Cuotas</th>
                <th className="py-3 px-3 font-semibold text-right">Deuda Aportes</th>
                <th className="py-3 px-3 font-semibold text-right">Deuda Multas</th>
                <th className="py-3 px-3 font-semibold text-right">Total</th>
                <th className="py-3 px-3 font-semibold text-center">Estado</th>
                <th className="py-3 px-3 font-semibold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {loading ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-text-sec">
                    Cargando convenios de fraccionamiento...
                  </td>
                </tr>
              ) : (data?.items.length ?? 0) === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-text-sec">
                    No se encontraron registros con los filtros aplicados.
                  </td>
                </tr>
              ) : (
                data!.items.map((item) => (
                  <tr key={item.idFraccionamiento} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 font-mono font-semibold text-text-main">
                      #{item.idFraccionamiento}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      <div className="font-bold text-[#8f0404]">{item.cip || '—'}</div>
                      <div className="text-[11px] text-text-sec">{item.dni || '—'}</div>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-text-main">
                      {item.nombreCompleto}
                    </td>
                    <td className="py-2.5 px-3 text-text-sec">{item.capitulo || '—'}</td>
                    <td className="py-2.5 px-3 font-mono">
                      {fmtFechaPe(item.fechaFraccionamiento)}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {item.proximaFechaPago ? (
                        <div>
                          <div className="font-semibold text-[#8f0404]">
                            {fmtFechaPe(item.proximaFechaPago)}
                          </div>
                          {item.proximoMontoPago !== null && (
                            <div className="text-[11px] text-text-sec">
                              S/ {item.proximoMontoPago.toFixed(2)}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-text-sec">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono">
                      {item.nroCuotasPagadas}/{item.nroCuotas}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      S/ {item.deudaAportes.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono">
                      S/ {item.deudaMultas.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-text-main">
                      S/ {item.deudaTotal.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badgeEstado(
                          item.estadoCodigo,
                          item.estadoDesc,
                        )}`}
                      >
                        {item.estadoDesc}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => abrirDetalleModal(item)}
                        className="px-2 py-1 rounded border border-[#8f0404] text-[#8f0404] text-[11px] font-semibold hover:bg-red-50"
                      >
                        Ver detalle
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
          <span>
            Mostrando <strong className="text-text-main">{data?.items.length ?? 0}</strong> de{' '}
            <strong className="text-text-main">{data?.pagination.total ?? 0}</strong> registros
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
              Página {page} de {data?.pagination.totalPages ?? 1}
            </span>
            <button
              type="button"
              disabled={page >= (data?.pagination.totalPages ?? 1)}
              onClick={() => setPage((p) => p + 1)}
              className="btn-secondary py-1 px-3 text-xs disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        </div>
      </div>

      {/* Modal de detalle del convenio */}
      {detalleModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setDetalleModal(null)}
        >
          <div
            className="bg-white rounded-xl border border-border-main max-w-3xl w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#8f0404] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold">
                  Convenio de Fraccionamiento #{detalleModal.idFraccionamiento}
                </h3>
                <p className="text-xs text-white/90">
                  {detalleModal.nombreCompleto} • CIP {detalleModal.cip} • DNI {detalleModal.dni}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetalleModal(null)}
                className="text-white/90 hover:text-white text-lg font-bold px-2"
              >
                ×
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
              <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <dt className="text-text-sec">Estado</dt>
                  <dd className="font-bold text-text-main">{detalleModal.estadoDesc}</dd>
                </div>
                <div>
                  <dt className="text-text-sec">Fecha Convenio</dt>
                  <dd className="font-mono">{fmtFechaPe(detalleModal.fechaFraccionamiento)}</dd>
                </div>
                <div>
                  <dt className="text-text-sec">Próxima Fecha de Pago</dt>
                  <dd className="font-mono font-bold text-[#8f0404]">
                    {detalleModal.proximaFechaPago
                      ? `${fmtFechaPe(detalleModal.proximaFechaPago)}${
                          detalleModal.proximoMontoPago !== null
                            ? ` (S/ ${detalleModal.proximoMontoPago.toFixed(2)})`
                            : ''
                        }`
                      : '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-text-sec">Cuotas Pagadas</dt>
                  <dd className="font-mono font-bold">
                    {detalleModal.nroCuotasPagadas}/{detalleModal.nroCuotas}
                  </dd>
                </div>
                <div>
                  <dt className="text-text-sec">Cuota Inicial (%)</dt>
                  <dd className="font-mono">{detalleModal.porcentajeInicial}%</dd>
                </div>
                <div>
                  <dt className="text-text-sec">Mes Inicial Deuda</dt>
                  <dd className="font-mono">{detalleModal.mesInicialDeuda || '—'}</dd>
                </div>
                <div>
                  <dt className="text-text-sec">Mes Final Deuda</dt>
                  <dd className="font-mono">{detalleModal.mesFinalDeuda || '—'}</dd>
                </div>
                <div>
                  <dt className="text-text-sec">Deuda Aportes</dt>
                  <dd className="font-mono">S/ {detalleModal.deudaAportes.toFixed(2)}</dd>
                </div>
                <div>
                  <dt className="text-text-sec">Deuda Multas</dt>
                  <dd className="font-mono">S/ {detalleModal.deudaMultas.toFixed(2)}</dd>
                </div>
                <div>
                  <dt className="text-text-sec">Deuda Total</dt>
                  <dd className="font-mono font-bold text-[#8f0404]">
                    S/ {detalleModal.deudaTotal.toFixed(2)}
                  </dd>
                </div>
              </dl>
              {detalleModal.centroLabores && (
                <div className="pt-2 border-t border-border-main">
                  <span className="text-text-sec block">Centro de Labores</span>
                  <strong className="text-text-main">{detalleModal.centroLabores}</strong>
                </div>
              )}
              {detalleModal.observacion && (
                <div className="pt-2 border-t border-border-main">
                  <span className="text-text-sec block">Observación</span>
                  <p className="text-text-main">{detalleModal.observacion}</p>
                </div>
              )}

              <div className="pt-3 border-t border-border-main space-y-2">
                <h4 className="font-bold text-[#8f0404] uppercase tracking-wider text-[11px]">
                  Cronograma de Cuotas, Fechas de Pago y Montos
                </h4>
                {loadingCuotas ? (
                  <p className="text-text-sec py-3 text-center">Cargando cuotas...</p>
                ) : cuotasDetalle.length === 0 ? (
                  <p className="text-text-sec py-3 text-center">
                    No se encontraron cuotas registradas en el cronograma.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-border-main rounded-lg">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 border-b border-border-main text-text-sec uppercase">
                        <tr>
                          <th className="py-2 px-2.5 font-semibold">Cuota</th>
                          <th className="py-2 px-2.5 font-semibold">Descripción</th>
                          <th className="py-2 px-2.5 font-semibold">Fec. Vencimiento</th>
                          <th className="py-2 px-2.5 font-semibold">Fec. Pago</th>
                          <th className="py-2 px-2.5 font-semibold text-right">Monto</th>
                          <th className="py-2 px-2.5 font-semibold text-right">Pagado</th>
                          <th className="py-2 px-2.5 font-semibold">Comprobante</th>
                          <th className="py-2 px-2.5 font-semibold text-center">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-main">
                        {cuotasDetalle.map((c) => (
                          <tr key={c.id} className="hover:bg-slate-50/60">
                            <td className="py-2 px-2.5 font-mono font-semibold">
                              {c.nroCuota === 0 ? 'Inicial' : `#${c.nroCuota}`}
                            </td>
                            <td className="py-2 px-2.5 text-text-main">{c.descripcion || '—'}</td>
                            <td className="py-2 px-2.5 font-mono">
                              {fmtFechaPe(c.fechaVencimiento)}
                            </td>
                            <td className="py-2 px-2.5 font-mono font-semibold text-text-main">
                              {fmtFechaPe(c.fechaPago)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono">
                              S/ {c.monto.toFixed(2)}
                            </td>
                            <td className="py-2 px-2.5 text-right font-mono font-semibold text-green-700">
                              S/ {c.montoPagado.toFixed(2)}
                            </td>
                            <td className="py-2 px-2.5 font-mono text-text-sec">
                              {c.comprobante || '—'}
                            </td>
                            <td className="py-2 px-2.5 text-center">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  c.pagado
                                    ? 'bg-green-50 border-green-300 text-green-800'
                                    : 'bg-amber-50 border-amber-300 text-amber-900'
                                }`}
                              >
                                {c.pagado ? 'PAGADO' : 'PENDIENTE'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t border-border-main flex justify-end">
              <button
                type="button"
                onClick={() => setDetalleModal(null)}
                className="btn-secondary text-xs"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
