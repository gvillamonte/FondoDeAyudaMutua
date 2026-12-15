'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';

interface CatalogoItemNum {
  id: number;
  nombre: string;
}

interface CatalogoItemCod {
  codigo: string;
  nombre: string;
}

interface PadronCatalogos {
  capitulos: CatalogoItemNum[];
  estadosColegiado: CatalogoItemCod[];
  tiposAsociado: CatalogoItemCod[];
  sexos: CatalogoItemCod[];
}

interface PadronResumen {
  total: number;
  habilitados: number;
  noHabilitados: number;
  ordinarios: number;
  vitalicios: number;
  conCorreo: number;
  conCelular: number;
}

interface PadronColegiadoRow {
  COLEGIADO_ID: number;
  NUM_COLEGIATURA: string;
  DNI: string;
  NOMBRES: string;
  APELLIDO_PATERNO: string;
  APELLIDO_MATERNO: string;
  ESPECIALIDAD: string;
  HABILITADO: number;
  ESTADO_COLEGIATURA: string;
  ESTADO_COLEGIADO: string;
  TIPO_ASOCIADO: string;
  SEXO: string;
  FECHA_INGRESO: string | null;
  FECHA_ULTIMO_PAGO: string | null;
  FECHA_HABILITADO: string | null;
  TELEFONO: string;
  EMAIL: string;
}

type SortBy = 'cip' | 'nombre' | 'capitulo' | 'fechaIngreso' | 'fechaUltimoPago' | 'habilitado';

function fmtFechaUTC(val: string | null): string {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '-';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

export default function ReportePadronColegiadosPage() {
  const [catalogos, setCatalogos] = useState<PadronCatalogos>({
    capitulos: [],
    estadosColegiado: [],
    tiposAsociado: [],
    sexos: [],
  });

  // Filtros del padrón
  const [search, setSearch] = useState('');
  const [searchApplied, setSearchApplied] = useState('');
  const [capituloId, setCapituloId] = useState('');
  const [habilitado, setHabilitado] = useState<'TODOS' | 'HABILITADO' | 'NO_HABILITADO'>('TODOS');
  const [estadoColegiado, setEstadoColegiado] = useState('TODOS');
  const [tipoAsociado, setTipoAsociado] = useState('TODOS');
  const [sexo, setSexo] = useState('TODOS');
  const [fechaIngresoDesde, setFechaIngresoDesde] = useState('');
  const [fechaIngresoHasta, setFechaIngresoHasta] = useState('');
  const [fechaUltimoPagoDesde, setFechaUltimoPagoDesde] = useState('');
  const [fechaUltimoPagoHasta, setFechaUltimoPagoHasta] = useState('');
  const [conCorreo, setConCorreo] = useState<'TODOS' | 'SI' | 'NO'>('TODOS');
  const [conCelular, setConCelular] = useState<'TODOS' | 'SI' | 'NO'>('TODOS');

  // Ordenamiento y paginación
  const [sortBy, setSortBy] = useState<SortBy>('nombre');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);

  // Resultados
  const [items, setItems] = useState<PadronColegiadoRow[]>([]);
  const [resumen, setResumen] = useState<PadronResumen>({
    total: 0,
    habilitados: 0,
    noHabilitados: 0,
    ordinarios: 0,
    vitalicios: 0,
    conCorreo: 0,
    conCelular: 0,
  });
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportando, setExportando] = useState<'excel' | 'csv' | 'pdf' | null>(null);

  // Debounce búsqueda de texto
  useEffect(() => {
    const t = setTimeout(() => {
      setSearchApplied(search.trim());
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  // Cargar catálogos iniciales
  useEffect(() => {
    const controller = new AbortController();
    api
      .get('/colegiados/padron/catalogos', { signal: controller.signal })
      .then((res) => {
        const d = res.data?.data;
        if (d) setCatalogos(d);
      })
      .catch((err) => {
        if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
        console.error('Error cargando catálogos de padrón:', err);
      });
    return () => controller.abort();
  }, []);

  const buildParams = useCallback(
    (includePagination = true) => {
      const params: Record<string, string | number> = {
        sortBy,
        sortDir,
      };
      if (includePagination) {
        params.page = page;
        params.limit = limit;
      }
      if (searchApplied) params.search = searchApplied;
      if (capituloId) params.capituloId = Number(capituloId);
      if (habilitado !== 'TODOS') params.habilitado = habilitado;
      if (estadoColegiado !== 'TODOS') params.estadoColegiado = estadoColegiado;
      if (tipoAsociado !== 'TODOS') params.tipoAsociado = tipoAsociado;
      if (sexo !== 'TODOS') params.sexo = sexo;
      if (fechaIngresoDesde) params.fechaIngresoDesde = fechaIngresoDesde;
      if (fechaIngresoHasta) params.fechaIngresoHasta = fechaIngresoHasta;
      if (fechaUltimoPagoDesde) params.fechaUltimoPagoDesde = fechaUltimoPagoDesde;
      if (fechaUltimoPagoHasta) params.fechaUltimoPagoHasta = fechaUltimoPagoHasta;
      if (conCorreo !== 'TODOS') params.conCorreo = conCorreo;
      if (conCelular !== 'TODOS') params.conCelular = conCelular;
      return params;
    },
    [
      searchApplied,
      capituloId,
      habilitado,
      estadoColegiado,
      tipoAsociado,
      sexo,
      fechaIngresoDesde,
      fechaIngresoHasta,
      fechaUltimoPagoDesde,
      fechaUltimoPagoHasta,
      conCorreo,
      conCelular,
      sortBy,
      sortDir,
      page,
      limit,
    ],
  );

  const cargarPadron = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/colegiados/padron', {
          params: buildParams(true),
          signal,
        });
        const data = res.data?.data;
        setItems(Array.isArray(data?.items) ? data.items : []);
        if (data?.resumen) setResumen(data.resumen);
        setTotalPages(Number(data?.pagination?.totalPages || 1));
      } catch (err: any) {
        if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
        const apiMsg = err?.response?.data?.message;
        setError(
          (Array.isArray(apiMsg) ? apiMsg.join('. ') : apiMsg) ||
            'No se pudo generar el padrón de colegiados. Intente nuevamente.',
        );
        setItems([]);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [buildParams],
  );

  useEffect(() => {
    const controller = new AbortController();
    void cargarPadron(controller.signal);
    return () => controller.abort();
  }, [cargarPadron]);

  const handleSort = (col: SortBy) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
    setPage(1);
  };

  const limpiarFiltros = () => {
    setSearch('');
    setSearchApplied('');
    setCapituloId('');
    setHabilitado('TODOS');
    setEstadoColegiado('TODOS');
    setTipoAsociado('TODOS');
    setSexo('TODOS');
    setFechaIngresoDesde('');
    setFechaIngresoHasta('');
    setFechaUltimoPagoDesde('');
    setFechaUltimoPagoHasta('');
    setConCorreo('TODOS');
    setConCelular('TODOS');
    setSortBy('nombre');
    setSortDir('asc');
    setPage(1);
  };

  const handleExportar = async (formato: 'excel' | 'csv' | 'pdf') => {
    setExportando(formato);
    setError(null);
    try {
      const endpoint =
        formato === 'excel'
          ? '/colegiados/padron/exportar-excel'
          : formato === 'csv'
            ? '/colegiados/padron/exportar-csv'
            : '/colegiados/padron/exportar-pdf';

      const res = await api.get(endpoint, {
        params: buildParams(false),
        responseType: 'blob',
      });

      const fecha = new Date().toISOString().slice(0, 10);
      const ext = formato === 'excel' ? 'xlsx' : formato;
      const contentType = String(res.headers?.['content-type'] || 'application/octet-stream');
      const blob = new Blob([res.data], { type: contentType });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `padron-colegiados-${fecha}.${ext}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      // Extraer mensaje JSON si el error vino dentro de un blob
      let msg = 'No se pudo exportar el padrón en el formato seleccionado.';
      if (err?.response?.data instanceof Blob) {
        try {
          const text = await err.response.data.text();
          const parsed = JSON.parse(text);
          if (parsed?.message) {
            msg = Array.isArray(parsed.message) ? parsed.message.join('. ') : parsed.message;
          }
        } catch {}
      } else if (err?.response?.data?.message) {
        const m = err.response.data.message;
        msg = Array.isArray(m) ? m.join('. ') : m;
      }
      setError(msg);
    } finally {
      setExportando(null);
    }
  };

  const renderSortIndicator = (col: SortBy) => {
    if (sortBy !== col) return <span className="text-slate-300 ml-1">↕</span>;
    return <span className="text-[#8f0404] ml-1">{sortDir === 'asc' ? '↑' : '↓'}</span>;
  };

  const pctHabilitados =
    resumen.total > 0 ? Math.round((resumen.habilitados / resumen.total) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Encabezado y Acciones de Exportación */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <Link href="/dashboard/colegiados" className="hover:text-[#8f0404]">
              Colegiados
            </Link>
            <span className="mx-1">/</span>
            <span className="text-text-main font-medium">Reporte de Padrón</span>
          </nav>
          <h1 className="text-xl sm:text-2xl font-bold text-[#1E293B]">
            Reporte de Padrón de Colegiados
          </h1>
          <p className="text-sm text-[#64748B] mt-0.5">
            Genere, filtre y exporte el padrón oficial de ingenieros colegiados (consulta de solo lectura)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading || exportando !== null || resumen.total === 0}
            onClick={() => void handleExportar('excel')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#16A34A] hover:bg-green-700 text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
          >
            {exportando === 'excel' ? 'Generando Excel...' : 'Exportar Excel (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={loading || exportando !== null || resumen.total === 0}
            onClick={() => void handleExportar('csv')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-white hover:bg-[#F8FAFC] text-[#1E293B] border border-[#E2E8F0] text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
          >
            {exportando === 'csv' ? 'Generando CSV...' : 'Exportar CSV'}
          </button>
          <button
            type="button"
            disabled={loading || exportando !== null || resumen.total === 0}
            onClick={() => void handleExportar('pdf')}
            title={
              resumen.total > 2500
                ? 'El formato PDF admite hasta 2,500 registros filtrados; use Excel para padrones más grandes'
                : 'Descargar padrón filtrado en PDF institucional'
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#8f0404] hover:bg-[#730202] text-white text-xs font-semibold shadow-sm disabled:opacity-50 transition-colors"
          >
            {exportando === 'pdf' ? 'Generando PDF...' : 'Exportar PDF'}
          </button>
        </div>
      </div>

      {/* Tarjetas KPI del Padrón Filtrado */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-[#64748B]">Total Padrón</p>
          <p className="text-xl font-bold text-[#1E293B] mt-1">
            {resumen.total.toLocaleString('es-PE')}
          </p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-[#64748B]">Habilitados</p>
          <p className="text-xl font-bold text-[#16A34A] mt-1">
            {resumen.habilitados.toLocaleString('es-PE')}
            <span className="text-xs font-medium text-[#64748B] ml-1.5">({pctHabilitados}%)</span>
          </p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-[#64748B]">No Habilitados</p>
          <p className="text-xl font-bold text-[#DC2626] mt-1">
            {resumen.noHabilitados.toLocaleString('es-PE')}
          </p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-[#64748B]">Ordinarios / Vitalicios</p>
          <p className="text-sm font-bold text-[#1E293B] mt-2">
            {resumen.ordinarios.toLocaleString('es-PE')}{' '}
            <span className="text-[#64748B] font-normal">/</span>{' '}
            <span className="text-[#8f0404]">{resumen.vitalicios.toLocaleString('es-PE')}</span>
          </p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-[#64748B]">Con Correo</p>
          <p className="text-xl font-bold text-[#1E293B] mt-1">
            {resumen.conCorreo.toLocaleString('es-PE')}
          </p>
        </div>
        <div className="bg-white p-3.5 rounded-lg border border-[#E2E8F0] shadow-sm">
          <p className="text-[11px] font-semibold uppercase text-[#64748B]">Con Celular</p>
          <p className="text-xl font-bold text-[#1E293B] mt-1">
            {resumen.conCelular.toLocaleString('es-PE')}
          </p>
        </div>
      </div>

      {/* Panel de Filtros del Padrón */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2">
          <h2 className="text-sm font-bold text-[#1E293B]">Filtros del Padrón</h2>
          <button
            type="button"
            onClick={limpiarFiltros}
            className="text-xs font-semibold text-[#8f0404] hover:underline"
          >
            Limpiar todos los filtros
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Búsqueda rápida (N° CIP, DNI o Apellidos/Nombres)
            </label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ej: 140313, 45123456 o Quispe..."
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Capítulo / Especialidad
            </label>
            <select
              value={capituloId}
              onChange={(e) => {
                setCapituloId(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
            >
              <option value="">Todos los capítulos</option>
              {catalogos.capitulos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Condición de Habilidad
            </label>
            <select
              value={habilitado}
              onChange={(e) => {
                setHabilitado(e.target.value as 'TODOS' | 'HABILITADO' | 'NO_HABILITADO');
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
            >
              <option value="TODOS">Todos</option>
              <option value="HABILITADO">Solo Habilitados</option>
              <option value="NO_HABILITADO">Solo No Habilitados</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Estado del Colegiado
            </label>
            <select
              value={estadoColegiado}
              onChange={(e) => {
                setEstadoColegiado(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
            >
              <option value="TODOS">Todos los estados</option>
              {catalogos.estadosColegiado.map((e) => (
                <option key={e.codigo} value={e.codigo}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Tipo de Asociado
            </label>
            <select
              value={tipoAsociado}
              onChange={(e) => {
                setTipoAsociado(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
            >
              <option value="TODOS">Todos</option>
              {catalogos.tiposAsociado.map((t) => (
                <option key={t.codigo} value={t.codigo}>
                  {t.nombre}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">Sexo</label>
            <select
              value={sexo}
              onChange={(e) => {
                setSexo(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
            >
              <option value="TODOS">Todos</option>
              {catalogos.sexos.map((s) => (
                <option key={s.codigo} value={s.codigo}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Correo</label>
              <select
                value={conCorreo}
                onChange={(e) => {
                  setConCorreo(e.target.value as 'TODOS' | 'SI' | 'NO');
                  setPage(1);
                }}
                className="w-full px-2 py-2 border border-[#E2E8F0] rounded-md text-xs text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
              >
                <option value="TODOS">Todos</option>
                <option value="SI">Con correo</option>
                <option value="NO">Sin correo</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#1E293B] mb-1">Celular</label>
              <select
                value={conCelular}
                onChange={(e) => {
                  setConCelular(e.target.value as 'TODOS' | 'SI' | 'NO');
                  setPage(1);
                }}
                className="w-full px-2 py-2 border border-[#E2E8F0] rounded-md text-xs text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
              >
                <option value="TODOS">Todos</option>
                <option value="SI">Con celular</option>
                <option value="NO">Sin celular</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Incorporación (Desde)
            </label>
            <input
              type="date"
              value={fechaIngresoDesde}
              onChange={(e) => {
                setFechaIngresoDesde(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Incorporación (Hasta)
            </label>
            <input
              type="date"
              value={fechaIngresoHasta}
              onChange={(e) => {
                setFechaIngresoHasta(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Último Pago (Desde)
            </label>
            <input
              type="date"
              value={fechaUltimoPagoDesde}
              onChange={(e) => {
                setFechaUltimoPagoDesde(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1E293B] mb-1">
              Último Pago (Hasta)
            </label>
            <input
              type="date"
              value={fechaUltimoPagoHasta}
              onChange={(e) => {
                setFechaUltimoPagoHasta(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] focus:outline-none focus:border-[#8f0404]"
            />
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-[#DC2626] flex flex-wrap items-center justify-between gap-2"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void cargarPadron()}
            className="px-3 py-1 bg-[#8f0404] text-white rounded text-xs font-semibold hover:bg-[#730202]"
          >
            Reintentar
          </button>
        </div>
      )}

      {/* Tabla del Padrón Filtrado */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg shadow-sm overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 bg-[#F8FAFC]">
          <span className="text-xs font-semibold text-[#64748B]">
            Mostrando página {page} de {totalPages} ({resumen.total.toLocaleString('es-PE')} colegiados encontrados)
          </span>
          <div className="flex items-center gap-2 text-xs text-[#64748B]">
            <span>Filas por página:</span>
            <select
              value={limit}
              onChange={(e) => {
                setLimit(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 border border-[#E2E8F0] rounded bg-white text-[#1E293B]"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-[#1E293B] min-w-[960px]">
            <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] uppercase text-[11px] font-semibold text-[#64748B]">
              <tr>
                <th
                  onClick={() => handleSort('cip')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-100 select-none"
                >
                  N° CIP {renderSortIndicator('cip')}
                </th>
                <th className="px-4 py-3">DNI</th>
                <th
                  onClick={() => handleSort('nombre')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-100 select-none"
                >
                  Apellidos y Nombres {renderSortIndicator('nombre')}
                </th>
                <th
                  onClick={() => handleSort('capitulo')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-100 select-none"
                >
                  Capítulo {renderSortIndicator('capitulo')}
                </th>
                <th
                  onClick={() => handleSort('habilitado')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-100 select-none"
                >
                  Habilidad / Estado {renderSortIndicator('habilitado')}
                </th>
                <th className="px-4 py-3">Tipo</th>
                <th
                  onClick={() => handleSort('fechaIngreso')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-100 select-none"
                >
                  F. Incorporación {renderSortIndicator('fechaIngreso')}
                </th>
                <th
                  onClick={() => handleSort('fechaUltimoPago')}
                  className="px-4 py-3 cursor-pointer hover:bg-slate-100 select-none"
                >
                  Último Pago {renderSortIndicator('fechaUltimoPago')}
                </th>
                <th className="px-4 py-3">Contacto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-[#64748B]">
                    Cargando padrón de colegiados...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-[#64748B]">
                    No se encontraron colegiados con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                items.map((r) => (
                  <tr key={r.COLEGIADO_ID} className="hover:bg-[#F8FAFC] transition-colors">
                    <td className="px-4 py-3 font-mono font-semibold text-[#1E293B]">
                      {r.NUM_COLEGIATURA || '-'}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#64748B]">{r.DNI || '-'}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1E293B]">
                        {[r.APELLIDO_PATERNO, r.APELLIDO_MATERNO, r.NOMBRES].filter(Boolean).join(' ')}
                      </div>
                      {r.SEXO && <div className="text-[11px] text-[#64748B]">{r.SEXO}</div>}
                    </td>
                    <td className="px-4 py-3 text-[#1E293B]">{r.ESPECIALIDAD || '-'}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          r.HABILITADO
                            ? 'bg-green-50 text-[#16A34A] border-green-200'
                            : 'bg-red-50 text-[#DC2626] border-red-200'
                        }`}
                      >
                        {r.ESTADO_COLEGIATURA}
                      </span>
                      <div className="text-[11px] text-[#64748B] mt-0.5">
                        {r.ESTADO_COLEGIADO || 'Normal'}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium border ${
                          r.TIPO_ASOCIADO?.toUpperCase() === 'VITALICIO'
                            ? 'bg-amber-50 text-[#D97706] border-amber-200'
                            : 'bg-slate-50 text-[#1E293B] border-[#E2E8F0]'
                        }`}
                      >
                        {r.TIPO_ASOCIADO || 'Ordinario'}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#64748B]">
                      {fmtFechaUTC(r.FECHA_INGRESO)}
                    </td>
                    <td className="px-4 py-3 font-mono text-[#64748B]">
                      {fmtFechaUTC(r.FECHA_ULTIMO_PAGO)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-[#1E293B]">{r.TELEFONO || '-'}</div>
                      {r.EMAIL && (
                        <div className="text-[11px] text-[#64748B] truncate max-w-[180px]" title={r.EMAIL}>
                          {r.EMAIL}
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        <div className="px-4 py-3 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[#64748B]">
            Total: <strong>{resumen.total.toLocaleString('es-PE')}</strong> registros
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 border border-[#E2E8F0] rounded hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              Anterior
            </button>
            <span className="px-2 text-[#1E293B] font-medium">
              Página {page} de {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 border border-[#E2E8F0] rounded hover:bg-[#F8FAFC] disabled:opacity-40"
            >
              Siguiente
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
