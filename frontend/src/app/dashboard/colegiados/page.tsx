'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import DataTable from '@/components/ui/DataTable';
import api from '@/lib/api';

function fmtFechaUTC(val: any): string {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '-';
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

export default function ColegiadosPage() {
  const [colegiados, setColegiados] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');

  const fetchColegiados = async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = { page, limit };
      if (search.trim()) params.search = search.trim();

      const { data } = await api.get('/legacy/colegiados/search', { params, signal });
      setColegiados(Array.isArray(data?.data) ? data.data : []);
      setTotal(Number(data?.total || 0));
    } catch (err: any) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError') return;
      setColegiados([]);
      setTotal(0);
      const apiMsg = err?.response?.data?.message;
      setError(
        (Array.isArray(apiMsg) ? apiMsg.join('. ') : apiMsg) ||
          'Error al cargar colegiados. Verifique su sesión o intente nuevamente.',
      );
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    void fetchColegiados(controller.signal);
    return () => controller.abort();
  }, [page, limit, search]);

  const columns = [
    {
      key: 'NUM_COLEGIATURA',
      label: 'N° CIP',
      render: (item: any) => (
        <span className="font-mono font-semibold text-text-main">{item.NUM_COLEGIATURA || '-'}</span>
      ),
    },
    {
      key: 'DNI',
      label: 'DNI',
      render: (item: any) => <span className="font-mono">{item.DNI || '-'}</span>,
    },
    {
      key: 'nombre',
      label: 'Apellidos y Nombres',
      render: (item: any) => (
        <div>
          <div className="font-medium text-text-main">
            {[item.APELLIDO_PATERNO, item.APELLIDO_MATERNO, item.NOMBRES].filter(Boolean).join(' ')}
          </div>
          {item.EMAIL && <div className="text-xs text-text-sec">{item.EMAIL}</div>}
        </div>
      ),
    },
    {
      key: 'ESTADO_COLEGIATURA',
      label: 'Habilidad / Estado',
      render: (item: any) => (
        <div className="space-y-1">
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${
              item.HABILITADO
                ? 'bg-green-50 text-[#16A34A] border-green-200'
                : 'bg-red-50 text-[#DC2626] border-red-200'
            }`}
          >
            {item.ESTADO_COLEGIATURA || (item.HABILITADO ? 'HABILITADO' : 'NO HABILITADO')}
          </span>
          <div className="text-[11px] text-text-sec">
            {item.ESTADO_COLEGIADO || 'Normal'} • {item.TIPO_ASOCIADO || 'Ordinario'}
          </div>
        </div>
      ),
    },
    {
      key: 'ESPECIALIDAD',
      label: 'Capítulo / Especialidad',
      render: (item: any) => item.ESPECIALIDAD || '-',
    },
    {
      key: 'FECHA_INGRESO',
      label: 'F. Incorporación',
      render: (item: any) => fmtFechaUTC(item.FECHA_INGRESO),
    },
    {
      key: 'FECHA_ULTIMO_PAGO',
      label: 'Último Pago',
      render: (item: any) => fmtFechaUTC(item.FECHA_ULTIMO_PAGO),
    },
    {
      key: 'TELEFONO',
      label: 'Teléfono / Celular',
      render: (item: any) => item.TELEFONO || '-',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-semibold text-text-main">Colegiados</h2>
          <p className="text-sm text-text-sec mt-1">
            Consulta rápida del padrón maestro de colegiados ({total.toLocaleString('es-PE')} registros)
          </p>
        </div>
        <Link
          href="/dashboard/colegiados/reporte"
          className="btn-primary text-sm inline-flex items-center gap-2 self-start sm:self-auto"
        >
          <span>Reporte de Padrón con Filtros →</span>
        </Link>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm flex flex-wrap items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void fetchColegiados()}
            className="px-3 py-1 bg-[#8f0404] text-white rounded text-xs font-semibold hover:bg-[#730202]"
          >
            Reintentar
          </button>
        </div>
      )}

      <DataTable
        columns={columns}
        data={colegiados}
        totalItems={total}
        currentPage={page}
        pageSize={limit}
        onPageChange={setPage}
        onPageSizeChange={(size) => {
          setLimit(size);
          setPage(1);
        }}
        onSearch={(term) => {
          setSearch(term);
          setPage(1);
        }}
        loading={loading}
        emptyMessage="No se encontraron colegiados"
      />
    </div>
  );
}
