'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import api from '@/lib/api';
import { swalError, swalExito } from '@/lib/swal';

interface AdminTicketItem {
  id: number;
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  numeroTicket: string;
  estado: 'DISPONIBLE' | 'BLOQUEADO' | 'USADO';
  entregaId: number | null;
  entregaCodigo: string | null;
  colegiadoNombre: string | null;
  colegiadoCip: string | null;
  colegiadoDni?: string | null;
  usadoAt: string | null;
  createdAt: string | null;
}

interface AdminTicketUsuario {
  id: number;
  username: string;
  nombreCompleto: string;
}

function DetalleTicketsContent() {
  const searchParams = useSearchParams();
  const initialUsuarioId = searchParams.get('usuarioId') || '';

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [items, setItems] = useState<AdminTicketItem[]>([]);
  const [usuarios, setUsuarios] = useState<AdminTicketUsuario[]>([]);

  const [filtroUsuarioId, setFiltroUsuarioId] = useState<string>(initialUsuarioId);
  const [filtroEstado, setFiltroEstado] = useState<'TODOS' | 'DISPONIBLE' | 'USADO' | 'BLOQUEADO'>('TODOS');
  const [busqueda, setBusqueda] = useState('');

  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [editandoValor, setEditandoValor] = useState('');
  const [procesandoId, setProcesandoId] = useState<number | null>(null);
  const [exportando, setExportando] = useState<'excel' | 'pdf' | 'csv' | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<5 | 10 | 25 | 50 | 100>(25);

  const cargarTickets = useCallback(async (uidOverride?: string) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const uid = uidOverride !== undefined ? uidOverride : filtroUsuarioId;
      const params: Record<string, string> = { estado: 'TODOS' };
      if (uid) params.usuarioId = uid;
      const res = await api.get('/distintivo/admin/tickets', { params });
      const data = res.data?.data;
      setItems(data?.items || []);
      if (Array.isArray(data?.usuarios)) {
        setUsuarios(data.usuarios);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorMsg(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo cargar el detalle de tickets.');
    } finally {
      setLoading(false);
    }
  }, [filtroUsuarioId]);

  useEffect(() => {
    void cargarTickets();
  }, [cargarTickets]);

  useEffect(() => {
    if (errorMsg) swalError(errorMsg, 'Atención');
  }, [errorMsg]);

  useEffect(() => {
    if (successMsg) swalExito(successMsg, 'Operación Exitosa');
  }, [successMsg]);

  const resumen = useMemo(() => {
    return {
      total: items.length,
      disponibles: items.filter((t) => t.estado === 'DISPONIBLE').length,
      usados: items.filter((t) => t.estado === 'USADO').length,
      bloqueados: items.filter((t) => t.estado === 'BLOQUEADO').length,
    };
  }, [items]);

  const itemsFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return items.filter((t) => {
      if (filtroEstado !== 'TODOS' && t.estado !== filtroEstado) return false;
      if (!q) return true;
      return (
        t.numeroTicket.toLowerCase().includes(q) ||
        t.usuarioNombre.toLowerCase().includes(q) ||
        t.usuarioUsername.toLowerCase().includes(q) ||
        (t.colegiadoNombre || '').toLowerCase().includes(q) ||
        (t.colegiadoCip || '').toLowerCase().includes(q) ||
        (t.colegiadoDni || '').toLowerCase().includes(q) ||
        (t.entregaCodigo || '').toLowerCase().includes(q)
      );
    });
  }, [items, filtroEstado, busqueda]);

  useEffect(() => {
    setPage(1);
  }, [filtroEstado, filtroUsuarioId, busqueda, pageSize]);

  const totalPaginas = Math.max(1, Math.ceil(itemsFiltrados.length / pageSize));
  const paginaActual = Math.min(page, totalPaginas);
  const itemsPaginados = useMemo(() => {
    const start = (paginaActual - 1) * pageSize;
    return itemsFiltrados.slice(start, start + pageSize);
  }, [itemsFiltrados, paginaActual, pageSize]);

  const handleGuardarEdicion = async (ticketId: number) => {
    const limpio = editandoValor.trim();
    if (!limpio) {
      setErrorMsg('El número de ticket no puede estar vacío.');
      return;
    }
    setProcesandoId(ticketId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.patch(`/distintivo/admin/tickets/${ticketId}`, { numeroTicket: limpio });
      setEditandoId(null);
      setEditandoValor('');
      setSuccessMsg(`Ticket actualizado a #${limpio}.`);
      await cargarTickets();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorMsg(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo editar el ticket.');
    } finally {
      setProcesandoId(null);
    }
  };

  const handleCambiarEstado = async (
    ticketId: number,
    nuevoEstado: 'DISPONIBLE' | 'BLOQUEADO',
    numeroTicket: string,
  ) => {
    setProcesandoId(ticketId);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await api.patch(`/distintivo/admin/tickets/${ticketId}/estado`, { estado: nuevoEstado });
      setSuccessMsg(
        nuevoEstado === 'BLOQUEADO'
          ? `Ticket #${numeroTicket} bloqueado correctamente.`
          : `Ticket #${numeroTicket} desbloqueado (disponible).`,
      );
      await cargarTickets();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorMsg(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo cambiar el estado del ticket.');
    } finally {
      setProcesandoId(null);
    }
  };

  const handleExportarReporte = async (formato: 'excel' | 'pdf' | 'csv') => {
    setExportando(formato);
    setErrorMsg(null);
    try {
      const params: Record<string, string> = { estado: filtroEstado };
      if (filtroUsuarioId) params.usuarioId = filtroUsuarioId;
      if (busqueda.trim()) params.q = busqueda.trim();

      const res = await api.get(`/distintivo/admin/tickets/exportar-${formato}`, {
        params,
        responseType: 'blob',
      });
      const blob = new Blob([res.data], {
        type:
          formato === 'excel'
            ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            : formato === 'pdf'
              ? 'application/pdf'
              : 'text/csv;charset=utf-8;',
      });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      const fecha = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `reporte-tickets-${fecha}.${formato === 'excel' ? 'xlsx' : formato}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorMsg(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo exportar el reporte de tickets.');
    } finally {
      setExportando(null);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Encabezado y navegación */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 shadow-sm">
        <nav aria-label="Breadcrumb" className="text-xs text-[#64748B] mb-2">
          <Link href="/dashboard/usuarios" className="hover:text-[#8f0404]">
            Usuarios y Roles
          </Link>
          <span className="mx-1.5">/</span>
          <span className="text-[#1E293B] font-medium">Detalle de Tickets</span>
        </nav>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#1E293B]">
              Detalle de Tickets por Usuario (Disponibles y En Uso)
            </h1>
            <p className="text-sm text-[#64748B] mt-1">
              Control centralizado de numeración de tickets asignados por usuario: disponibles, en uso (entregados) y bloqueados.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportando !== null}
              onClick={() => handleExportarReporte('excel')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#8f0404] text-white rounded-md hover:bg-[#730202] text-sm font-medium disabled:opacity-60"
            >
              {exportando === 'excel' ? 'Generando Excel...' : 'Exportar Excel'}
            </button>
            <button
              type="button"
              disabled={exportando !== null}
              onClick={() => handleExportarReporte('pdf')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#E2E8F0] bg-white text-[#1E293B] rounded-md hover:bg-[#F8FAFC] text-sm font-medium disabled:opacity-60"
            >
              {exportando === 'pdf' ? 'Generando PDF...' : 'Exportar PDF'}
            </button>
            <button
              type="button"
              disabled={exportando !== null}
              onClick={() => handleExportarReporte('csv')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#E2E8F0] bg-white text-[#1E293B] rounded-md hover:bg-[#F8FAFC] text-sm font-medium disabled:opacity-60"
            >
              {exportando === 'csv' ? 'Exportando...' : 'CSV'}
            </button>
            <Link
              href="/dashboard/usuarios"
              className="inline-flex items-center gap-2 px-4 py-2 border border-[#E2E8F0] bg-white text-[#1E293B] rounded-md hover:bg-[#F8FAFC] text-sm font-medium"
            >
              ← Volver a Usuarios
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-6 mt-6 border-b border-[#E2E8F0]">
          <Link
            href="/dashboard/usuarios"
            className="pb-3 text-sm font-semibold transition-colors border-b-2 border-transparent text-[#64748B] hover:text-[#1E293B]"
          >
            Usuarios Registrados
          </Link>
          <Link
            href="/dashboard/roles"
            className="pb-3 text-sm font-semibold transition-colors border-b-2 border-transparent text-[#64748B] hover:text-[#1E293B]"
          >
            Roles y Permisos
          </Link>
          <span className="pb-3 text-sm font-semibold border-b-2 border-[#8f0404] text-[#8f0404]">
            Detalle de Tickets
          </span>
        </div>
      </div>

      {/* Tarjetas de resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-[#64748B]">Total Asignados</p>
          <p className="text-2xl font-bold text-[#1E293B] mt-1">{resumen.total}</p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-[#16A34A]">Disponibles</p>
          <p className="text-2xl font-bold text-[#16A34A] mt-1">{resumen.disponibles}</p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-[#1E293B]">En Uso (Usados)</p>
          <p className="text-2xl font-bold text-[#1E293B] mt-1">{resumen.usados}</p>
        </div>
        <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-[#D97706]">Bloqueados</p>
          <p className="text-2xl font-bold text-[#D97706] mt-1">{resumen.bloqueados}</p>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-[#DC2626] bg-red-50 px-4 py-3 text-sm font-medium text-[#DC2626]">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-lg border border-[#16A34A] bg-green-50 px-4 py-3 text-sm font-medium text-[#16A34A]">
          {successMsg}
        </div>
      )}

      {/* Filtros y pestañas de estado */}
      <div className="bg-white border border-[#E2E8F0] rounded-lg p-4 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setFiltroEstado('DISPONIBLE')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                filtroEstado === 'DISPONIBLE'
                  ? 'bg-[#8f0404] text-white border-[#8f0404]'
                  : 'bg-white text-[#64748B] border-[#E2E8F0] hover:text-[#1E293B]'
              }`}
            >
              Disponibles ({resumen.disponibles})
            </button>
            <button
              type="button"
              onClick={() => setFiltroEstado('USADO')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                filtroEstado === 'USADO'
                  ? 'bg-[#8f0404] text-white border-[#8f0404]'
                  : 'bg-white text-[#64748B] border-[#E2E8F0] hover:text-[#1E293B]'
              }`}
            >
              En Uso / Usados ({resumen.usados})
            </button>
            <button
              type="button"
              onClick={() => setFiltroEstado('BLOQUEADO')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                filtroEstado === 'BLOQUEADO'
                  ? 'bg-[#8f0404] text-white border-[#8f0404]'
                  : 'bg-white text-[#64748B] border-[#E2E8F0] hover:text-[#1E293B]'
              }`}
            >
              Bloqueados ({resumen.bloqueados})
            </button>
            <button
              type="button"
              onClick={() => setFiltroEstado('TODOS')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                filtroEstado === 'TODOS'
                  ? 'bg-[#8f0404] text-white border-[#8f0404]'
                  : 'bg-white text-[#64748B] border-[#E2E8F0] hover:text-[#1E293B]'
              }`}
            >
              Todos ({resumen.total})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
            <select
              aria-label="Filtrar por usuario"
              value={filtroUsuarioId}
              onChange={(e) => {
                const v = e.target.value;
                setFiltroUsuarioId(v);
              }}
              className="px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
            >
              <option value="">Todos los usuarios</option>
              {usuarios.map((u) => (
                <option key={u.id} value={String(u.id)}>
                  {u.nombreCompleto} (@{u.username})
                </option>
              ))}
            </select>

            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar N° ticket, CIP o colegiado..."
              className="px-3 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404] min-w-[230px]"
            />

            <div className="flex items-center gap-1.5 text-xs text-[#64748B]">
              <span>Mostrar</span>
              <select
                aria-label="Registros por página"
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value) as 5 | 10 | 25 | 50 | 100)}
                className="px-2.5 py-2 border border-[#E2E8F0] rounded-md text-sm text-[#1E293B] bg-white focus:outline-none focus:border-[#8f0404]"
              >
                <option value={5}>5</option>
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>
        </div>

        {/* Tabla detallada */}
        <div className="border border-[#E2E8F0] rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-[#1E293B]">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-xs font-semibold text-[#64748B] uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3">N° Ticket</th>
                  <th className="px-5 py-3">Usuario Asignado</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3">Detalle de Uso / Entrega</th>
                  <th className="px-5 py-3 text-right">Acciones Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] bg-white">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-[#64748B]">
                      Cargando detalle de tickets...
                    </td>
                  </tr>
                ) : itemsFiltrados.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-[#64748B]">
                      No hay tickets registrados con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  itemsPaginados.map((t) => {
                    const estaEditando = editandoId === t.id;
                    return (
                      <tr key={t.id} className="hover:bg-[#F8FAFC]">
                        <td className="px-5 py-3 font-mono font-bold text-[#1E293B]">
                          {estaEditando ? (
                            <input
                              type="text"
                              maxLength={50}
                              value={editandoValor}
                              onChange={(e) =>
                                setEditandoValor(e.target.value.replace(/[^A-Za-z0-9-]/g, ''))
                              }
                              className="px-2 py-1 border border-[#E2E8F0] rounded text-xs font-mono w-32"
                            />
                          ) : (
                            `#${t.numeroTicket}`
                          )}
                        </td>
                        <td className="px-5 py-3">
                          <div className="font-medium text-[#1E293B]">{t.usuarioNombre}</div>
                          <div className="text-xs font-mono text-[#64748B]">@{t.usuarioUsername}</div>
                        </td>
                        <td className="px-5 py-3">
                          {t.estado === 'DISPONIBLE' ? (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-green-50 text-[#16A34A] border border-green-200">
                              DISPONIBLE
                            </span>
                          ) : t.estado === 'BLOQUEADO' ? (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-[#D97706] border border-amber-200">
                              BLOQUEADO
                            </span>
                          ) : (
                            <span className="inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-[#1E293B] border border-[#CBD5E1]">
                              EN USO (USADO)
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-xs text-[#64748B]">
                          {t.estado === 'USADO' ? (
                            <div className="space-y-0.5">
                              <div className="font-semibold text-[#1E293B]">
                                {t.entregaCodigo || `Entrega #${t.entregaId}`}
                                {t.colegiadoCip ? ` • CIP ${t.colegiadoCip}` : ''}
                                {t.colegiadoDni ? ` • DNI ${t.colegiadoDni}` : ''}
                              </div>
                              {t.colegiadoNombre && <div>{t.colegiadoNombre}</div>}
                              {t.usadoAt && (
                                <div>Usado el {new Date(t.usadoAt).toLocaleString('es-PE')}</div>
                              )}
                            </div>
                          ) : t.estado === 'BLOQUEADO' ? (
                            'Bloqueado por Administrador'
                          ) : (
                            'Disponible para asignar automáticamente'
                          )}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          {estaEditando ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={procesandoId === t.id}
                                onClick={() => handleGuardarEdicion(t.id)}
                                className="px-2.5 py-1 bg-[#8f0404] text-white rounded text-xs font-semibold hover:bg-[#730202]"
                              >
                                Guardar
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditandoId(null);
                                  setEditandoValor('');
                                }}
                                className="px-2.5 py-1 border border-[#E2E8F0] bg-white text-[#64748B] rounded text-xs font-semibold"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-3">
                              <button
                                type="button"
                                disabled={procesandoId === t.id}
                                onClick={() => {
                                  setEditandoId(t.id);
                                  setEditandoValor(t.numeroTicket);
                                }}
                                className="text-xs font-semibold text-[#8f0404] hover:underline"
                              >
                                Editar
                              </button>
                              {t.estado !== 'USADO' && (
                                <button
                                  type="button"
                                  disabled={procesandoId === t.id}
                                  onClick={() =>
                                    handleCambiarEstado(
                                      t.id,
                                      t.estado === 'BLOQUEADO' ? 'DISPONIBLE' : 'BLOQUEADO',
                                      t.numeroTicket,
                                    )
                                  }
                                  className={`text-xs font-semibold hover:underline ${
                                    t.estado === 'BLOQUEADO' ? 'text-[#16A34A]' : 'text-[#D97706]'
                                  }`}
                                >
                                  {t.estado === 'BLOQUEADO' ? 'Desbloquear' : 'Bloquear'}
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Paginación */}
        {!loading && itemsFiltrados.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-[#64748B]">
            <span>
              Mostrando{' '}
              <strong className="text-[#1E293B]">
                {(paginaActual - 1) * pageSize + 1}
              </strong>
              –
              <strong className="text-[#1E293B]">
                {Math.min(paginaActual * pageSize, itemsFiltrados.length)}
              </strong>{' '}
              de <strong className="text-[#1E293B]">{itemsFiltrados.length}</strong> registro(s)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={paginaActual <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 border border-[#E2E8F0] rounded-md bg-white text-[#1E293B] font-medium hover:bg-[#F8FAFC] disabled:opacity-40"
              >
                ← Anterior
              </button>
              <span className="font-medium text-[#1E293B]">
                Página {paginaActual} de {totalPaginas}
              </span>
              <button
                type="button"
                disabled={paginaActual >= totalPaginas}
                onClick={() => setPage((p) => Math.min(totalPaginas, p + 1))}
                className="px-3 py-1.5 border border-[#E2E8F0] rounded-md bg-white text-[#1E293B] font-medium hover:bg-[#F8FAFC] disabled:opacity-40"
              >
                Siguiente →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function DetalleTicketsUsuariosPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6 text-sm text-[#64748B]">Cargando detalle de tickets...</div>
      }
    >
      <DetalleTicketsContent />
    </Suspense>
  );
}
