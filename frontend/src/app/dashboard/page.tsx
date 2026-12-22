'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import api from '@/lib/api';

interface Estadisticas {
  solicitudes: {
    total: number;
    pendientes: number;
    aprobadas: number;
    rechazadas: number;
    pagadas: number;
  };
  pagos: {
    total: number;
    montoTotal: number;
    promedio: number;
  };
}

interface DistribucionDiaItem {
  fecha: string;
  totalEntregas: number;
  titulares: number;
  terceros: number;
  conCartaPoder: number;
  sinCartaPoder: number;
  ordinarios: number;
  vitalicios: number;
  totalItems: number;
  items: Record<string, number>;
}

interface DistribucionProducto {
  nombreItem: string;
  tipoItem: string;
  totalCantidad: number;
}

interface DistribucionDiariaResponse {
  filtros: {
    fechaDesde: string;
    fechaHasta: string;
    localId: number | null;
  };
  porDia: DistribucionDiaItem[];
  productos: DistribucionProducto[];
  totales: {
    totalEntregas: number;
    totalTitulares: number;
    totalTerceros: number;
    totalConCartaPoder: number;
    totalSinCartaPoder: number;
    totalOrdinarios: number;
    totalVitalicios: number;
    totalUnidadesRepartidas: number;
    diasConEntregas: number;
    promedioDiario: number;
  };
}

// Paleta sobria institucional (sin neón ni tonos morados)
const CHART_COLORS = [
  '#8f0404',
  '#1E293B',
  '#16A34A',
  '#D97706',
  '#0284C7',
  '#64748B',
  '#B91C1C',
  '#0F766E',
];

function getFechaLimaOffset(daysOffset = 0): string {
  const nowLima = new Date(Date.now() - 5 * 60 * 60 * 1000 + daysOffset * 24 * 60 * 60 * 1000);
  return nowLima.toISOString().slice(0, 10);
}

function formatFechaCorta(isoDate: string): string {
  if (!isoDate || isoDate.length < 10) return isoDate;
  const [, m, d] = isoDate.slice(0, 10).split('-');
  return `${d}/${m}`;
}

export default function DashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<Estadisticas | null>(null);
  const [distribucion, setDistribucion] = useState<DistribucionDiariaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDist, setLoadingDist] = useState(false);
  const [errorDist, setErrorDist] = useState<string | null>(null);
  const [isRedirecting, setIsRedirecting] = useState(false);

  const [fechaDesde, setFechaDesde] = useState<string>(() => getFechaLimaOffset(-13));
  const [fechaHasta, setFechaHasta] = useState<string>(() => getFechaLimaOffset(0));
  const [modoGrafico, setModoGrafico] = useState<'productos' | 'modalidad'>('productos');

  const fetchDistribucion = useCallback(async (desde: string, hasta: string) => {
    setLoadingDist(true);
    setErrorDist(null);
    try {
      const { data } = await api.get('/distintivo/reporte/distribucion-diaria', {
        params: { fechaDesde: desde, fechaHasta: hasta },
      });
      setDistribucion(data?.data || data || null);
    } catch (err: any) {
      setErrorDist(err?.response?.data?.message || 'No se pudo cargar el cuadro estadístico de distribución diaria.');
      setDistribucion(null);
    } finally {
      setLoadingDist(false);
    }
  }, []);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('user');
      if (stored) {
        const u = JSON.parse(stored);
        const userRol = u?.rol;
        const userMods: string[] = Array.isArray(u?.modulos) ? u.modulos : [];
        if (userRol === 'OPERADOR_FAM' || (!userMods.includes('dashboard') && userMods.includes('fam'))) {
          setIsRedirecting(true);
          if (typeof window !== 'undefined') {
            window.location.replace('/dashboard/fam');
          } else {
            router.replace('/dashboard/fam');
          }
          return;
        }
        if (userMods.length > 0 && !userMods.includes('dashboard')) {
          setIsRedirecting(true);
          if (typeof window !== 'undefined') {
            window.location.replace(`/dashboard/${userMods[0]}`);
          } else {
            router.replace(`/dashboard/${userMods[0]}`);
          }
          return;
        }
      }
    } catch {}

    const init = async () => {
      setLoading(true);
      await Promise.all([
        api
          .get('/pagos/estadisticas')
          .then(({ data }) => setStats(data?.data || data))
          .catch(() => setStats(null)),
        fetchDistribucion(fechaDesde, fechaHasta),
      ]);
      setLoading(false);
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const aplicarRangoRapido = (dias: number) => {
    const hasta = getFechaLimaOffset(0);
    const desde = getFechaLimaOffset(-(dias - 1));
    setFechaDesde(desde);
    setFechaHasta(hasta);
    fetchDistribucion(desde, hasta);
  };

  const chartData = useMemo(() => {
    if (!distribucion?.porDia) return [];
    return distribucion.porDia.map((d) => ({
      fecha: formatFechaCorta(d.fecha),
      fechaCompleta: d.fecha,
      totalEntregas: d.totalEntregas,
      Titular: d.titulares,
      'Con Carta Poder': d.conCartaPoder,
      'Sin Carta Poder': d.sinCartaPoder,
      ...d.items,
    }));
  }, [distribucion]);

  if (isRedirecting) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-slate-500">
        <div className="w-8 h-8 border-3 border-[#8f0404] border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-sm font-semibold text-[#1E293B]">Redirigiendo a su módulo correspondiente...</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="flex items-center gap-2 text-slate-500 text-sm font-medium">
          <div className="w-5 h-5 border-2 border-[#8f0404] border-t-transparent rounded-full animate-spin" />
          <span>Cargando estadísticas del sistema...</span>
        </div>
      </div>
    );
  }

  const productos = distribucion?.productos || [];
  const porDia = distribucion?.porDia || [];
  const totDist = distribucion?.totales || {
    totalEntregas: 0,
    totalTitulares: 0,
    totalTerceros: 0,
    totalConCartaPoder: 0,
    totalSinCartaPoder: 0,
    totalOrdinarios: 0,
    totalVitalicios: 0,
    totalUnidadesRepartidas: 0,
    diasConEntregas: 0,
    promedioDiario: 0,
  };

  return (
    <div className="space-y-6">
      {/* Encabezado y filtros de rango */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-text-main">Dashboard — Distribución Diaria</h2>
          <p className="text-sm text-text-sec mt-0.5">
            Cuadro estadístico comparativo de entregas y productos repartidos por día
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div>
            <label htmlFor="dash-desde" className="label-field text-xs">
              Desde
            </label>
            <input
              id="dash-desde"
              type="date"
              value={fechaDesde}
              onChange={(e) => setFechaDesde(e.target.value)}
              className="input-field text-xs py-1.5"
            />
          </div>
          <div>
            <label htmlFor="dash-hasta" className="label-field text-xs">
              Hasta
            </label>
            <input
              id="dash-hasta"
              type="date"
              value={fechaHasta}
              onChange={(e) => setFechaHasta(e.target.value)}
              className="input-field text-xs py-1.5"
            />
          </div>
          <button
            type="button"
            onClick={() => fetchDistribucion(fechaDesde, fechaHasta)}
            disabled={loadingDist}
            className="btn-primary text-xs py-2"
          >
            {loadingDist ? 'Cargando...' : 'Consultar'}
          </button>
          <div className="inline-flex rounded-lg border border-border-main bg-white overflow-hidden">
            {[
              { label: 'Hoy', dias: 1 },
              { label: '7d', dias: 7 },
              { label: '14d', dias: 14 },
              { label: '30d', dias: 30 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => aplicarRangoRapido(p.dias)}
                className="px-2.5 py-1.5 text-xs font-medium text-text-main hover:bg-slate-50 border-r last:border-r-0 border-border-main"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {errorDist && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {errorDist}
        </div>
      )}

      {/* KPIs de distribución en el período */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="card border-l-4 border-l-[#8f0404]">
          <p className="text-xs text-text-sec font-medium">Entregas Realizadas</p>
          <p className="text-2xl font-bold text-text-main mt-1 tabular-nums">{totDist.totalEntregas}</p>
          <p className="text-xs text-text-sec mt-1">
            Promedio: <strong className="text-text-main">{totDist.promedioDiario}</strong> / día ({totDist.diasConEntregas} día(s))
          </p>
        </div>

        <div className="card border-l-4 border-l-emerald-600">
          <p className="text-xs text-text-sec font-medium">Total Unidades Repartidas</p>
          <p className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{totDist.totalUnidadesRepartidas}</p>
          <p className="text-xs text-text-sec mt-1">
            {productos.length} tipo(s) de producto/ítem entregado(s)
          </p>
        </div>

        <div className="card border-l-4 border-l-slate-700">
          <p className="text-xs text-text-sec font-medium">Titular vs Tercero</p>
          <p className="text-2xl font-bold text-text-main mt-1 tabular-nums">
            {totDist.totalTitulares} <span className="text-sm font-normal text-text-sec">/ {totDist.totalTerceros}</span>
          </p>
          <p className="text-xs text-text-sec mt-1">
            Titular ({totDist.totalEntregas > 0 ? Math.round((totDist.totalTitulares / totDist.totalEntregas) * 100) : 0}%) • Tercero ({totDist.totalTerceros})
          </p>
        </div>

        <div className="card border-l-4 border-l-amber-600">
          <p className="text-xs text-text-sec font-medium">Con Carta Poder</p>
          <p className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">{totDist.totalConCartaPoder}</p>
          <p className="text-xs text-text-sec mt-1">
            Sin carta poder: <strong className="text-text-main">{totDist.totalSinCartaPoder}</strong>
          </p>
        </div>
      </div>

      {/* Gráfico comparativo por día + Totales por producto */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="card lg:col-span-2 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-bold text-text-main">Comparativo de Distribución por Día</h3>
              <p className="text-xs text-text-sec">
                Comparación diaria de todo lo que se está repartiendo en el rango seleccionado
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-border-main bg-bg-layout p-0.5">
              <button
                type="button"
                onClick={() => setModoGrafico('productos')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  modoGrafico === 'productos'
                    ? 'bg-[#8f0404] text-white'
                    : 'text-text-sec hover:text-text-main'
                }`}
              >
                Por Producto
              </button>
              <button
                type="button"
                onClick={() => setModoGrafico('modalidad')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
                  modoGrafico === 'modalidad'
                    ? 'bg-[#8f0404] text-white'
                    : 'text-text-sec hover:text-text-main'
                }`}
              >
                Titular / Carta Poder
              </button>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-16 text-sm text-text-sec">
              No hay entregas registradas en el rango de fechas seleccionado.
            </div>
          ) : (
            <div className="w-full h-80">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="fecha" tick={{ fontSize: 12, fill: '#64748B' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748B' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E2E8F0',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  {modoGrafico === 'productos' ? (
                    productos.map((prod, idx) => (
                      <Bar
                        key={prod.nombreItem}
                        dataKey={prod.nombreItem}
                        fill={CHART_COLORS[idx % CHART_COLORS.length]}
                        radius={[3, 3, 0, 0]}
                      />
                    ))
                  ) : (
                    <>
                      <Bar dataKey="Titular" fill="#1E293B" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="Con Carta Poder" fill="#D97706" radius={[3, 3, 0, 0]} />
                      <Bar dataKey="totalEntregas" name="Total Entregas" fill="#8f0404" radius={[3, 3, 0, 0]} />
                    </>
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Resumen acumulado por producto */}
        <div className="card flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-base font-bold text-text-main">Total por Producto Repartido</h3>
              <p className="text-xs text-text-sec">Acumulado en el período</p>
            </div>
            <Link href="/dashboard/distintivo/entregas" className="text-xs font-semibold text-[#8f0404] hover:underline">
              Ver detalle →
            </Link>
          </div>

          {productos.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-10 text-sm text-text-sec">
              Sin ítems repartidos.
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {productos.map((prod, idx) => {
                const maxCant = productos[0]?.totalCantidad || 1;
                const pct = Math.round((prod.totalCantidad / maxCant) * 100);
                return (
                  <div key={prod.nombreItem}>
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-medium text-text-main truncate pr-2" title={prod.nombreItem}>
                        {prod.nombreItem}
                      </span>
                      <span className="font-mono font-bold text-text-main tabular-nums">
                        {prod.totalCantidad}
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2">
                      <div
                        className="h-2 rounded-full"
                        style={{
                          width: `${Math.max(pct, 4)}%`,
                          backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Tabla comparativa día por día */}
      <div className="card p-0 overflow-hidden">
        <div className="px-4 py-3 border-b border-border-main flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-text-main">Cuadro Comparativo Diario de Entregas y Productos</h3>
            <p className="text-xs text-text-sec">
              Detalle comparativo día a día ({fechaDesde} al {fechaHasta})
            </p>
          </div>
          <Link href="/dashboard/distintivo/entregas" className="btn-secondary text-xs py-1.5">
            Ir a Reporte de Entregas
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="table-header border-b border-border-main">
                <th className="py-2.5 px-4 whitespace-nowrap">Fecha</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Entregas</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Titular</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Con Carta Poder</th>
                {productos.map((p) => (
                  <th key={p.nombreItem} className="py-2.5 px-3 text-right whitespace-nowrap">
                    {p.nombreItem}
                  </th>
                ))}
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Total Ítems</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {porDia.length === 0 ? (
                <tr>
                  <td colSpan={5 + productos.length} className="py-8 text-center text-text-sec">
                    No se encontraron registros para comparar en este rango de fechas.
                  </td>
                </tr>
              ) : (
                porDia.map((d) => (
                  <tr key={d.fecha} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono font-semibold text-text-main whitespace-nowrap">
                      {d.fecha}
                    </td>
                    <td className="py-2.5 px-3 text-right font-bold text-[#8f0404] tabular-nums">
                      {d.totalEntregas}
                    </td>
                    <td className="py-2.5 px-3 text-right text-text-main tabular-nums">
                      {d.titulares}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-amber-700 tabular-nums">
                      {d.conCartaPoder}
                    </td>
                    {productos.map((p) => (
                      <td key={p.nombreItem} className="py-2.5 px-3 text-right font-mono text-text-main tabular-nums">
                        {d.items[p.nombreItem] ?? 0}
                      </td>
                    ))}
                    <td className="py-2.5 px-4 text-right font-bold text-emerald-700 tabular-nums">
                      {d.totalItems}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {porDia.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-border-main font-bold text-text-main">
                  <td className="py-2.5 px-4">TOTAL PERÍODO</td>
                  <td className="py-2.5 px-3 text-right text-[#8f0404] tabular-nums">
                    {totDist.totalEntregas}
                  </td>
                  <td className="py-2.5 px-3 text-right tabular-nums">
                    {totDist.totalTitulares}
                  </td>
                  <td className="py-2.5 px-3 text-right text-amber-700 tabular-nums">
                    {totDist.totalConCartaPoder}
                  </td>
                  {productos.map((p) => (
                    <td key={p.nombreItem} className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {p.totalCantidad}
                    </td>
                  ))}
                  <td className="py-2.5 px-4 text-right text-emerald-700 tabular-nums">
                    {totDist.totalUnidadesRepartidas}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Resumen FAM (Solicitudes y Pagos) si el rol tiene acceso */}
      {stats && (
        <div className="space-y-4 pt-2 border-t border-border-main">
          <div>
            <h3 className="text-lg font-semibold text-text-main">Resumen FAM — Solicitudes y Pagos</h3>
            <p className="text-xs text-text-sec">Indicadores generales de beneficios y tesorería</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard title="Total Solicitudes" value={stats.solicitudes.total} color="primary" />
            <StatCard title="Pendientes" value={stats.solicitudes.pendientes} color="warning" />
            <StatCard title="Aprobadas" value={stats.solicitudes.aprobadas} color="success" />
            <StatCard title="Pagos Completados" value={stats.pagos.total} color="primary" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="card flex flex-col">
              <h3 className="text-lg font-semibold text-text-main">Monto Total Pagado</h3>
              <div className="flex-1 flex items-center">
                <p className="text-3xl font-bold text-primary">
                  S/ {stats.pagos.montoTotal.toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                </p>
              </div>
              <div className="mt-auto pt-4 border-t border-border-main space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-text-sec">Pagos completados</span>
                  <span className="text-text-main font-medium">{stats.pagos.total}</span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-text-sec">Promedio por pago</span>
                  <span className="text-text-main font-medium">
                    S/ {stats.pagos.promedio.toLocaleString('es-PE', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>

            <div className="card flex flex-col">
              <h3 className="text-lg font-semibold text-text-main">Distribución de Solicitudes</h3>
              <div className="space-y-3 mt-4 flex-1 flex flex-col justify-between">
                <StatusRow label="Pendientes" value={stats.solicitudes.pendientes} total={stats.solicitudes.total} color="bg-warning" />
                <StatusRow label="Aprobadas" value={stats.solicitudes.aprobadas} total={stats.solicitudes.total} color="bg-success" />
                <StatusRow label="Rechazadas" value={stats.solicitudes.rechazadas} total={stats.solicitudes.total} color="bg-error" />
                <StatusRow label="Pagadas" value={stats.solicitudes.pagadas} total={stats.solicitudes.total} color="bg-primary" />
              </div>
              <div className="mt-auto pt-4 border-t border-border-main flex items-center justify-between text-sm">
                <span className="text-text-sec">Total de solicitudes</span>
                <span className="text-text-main font-medium">{stats.solicitudes.total}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({ title, value, color }: { title: string; value: number; color: string }) {
  const colorMap: Record<string, string> = {
    primary: 'border-l-primary',
    warning: 'border-l-warning',
    success: 'border-l-success',
    error: 'border-l-error',
  };
  return (
    <div className={`card border-l-4 ${colorMap[color] || 'border-l-primary'}`}>
      <p className="text-sm text-text-sec">{title}</p>
      <p className="text-2xl font-bold text-text-main mt-1">{value}</p>
    </div>
  );
}

function StatusRow({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  return (
    <div>
      <div className="flex justify-between text-sm">
        <span className="text-text-sec">{label}</span>
        <span className="text-text-main font-medium">{value}</span>
      </div>
      <div className="w-full bg-gray-200 rounded-full h-2 mt-1">
        <div className={`${color} h-2 rounded-full transition-all duration-500`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
