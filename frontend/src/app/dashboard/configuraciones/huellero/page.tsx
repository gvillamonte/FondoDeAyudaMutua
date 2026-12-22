'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import { swalError, swalExito } from '@/lib/swal';

interface SedeHuelleroConfig {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string | null;
  responsable: string | null;
  huelleroActivo: boolean;
  firmaActiva: boolean;
  padronActivo: boolean;
  ticketsAutoActivo: boolean;
  regularizarTerceroActivo: boolean;
}

export default function ConfiguracionHuelleroSedesPage() {
  const [sedes, setSedes] = useState<SedeHuelleroConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const cargarSedes = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/distintivo/configuracion-sedes');
      setSedes(res.data?.data || []);
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          'No se pudo cargar la configuración de sedes.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void cargarSedes();
  }, []);

  useEffect(() => {
    if (error) swalError(error, 'Error');
  }, [error]);

  useEffect(() => {
    if (toast) swalExito(toast, 'Configuración Actualizada');
  }, [toast]);

  const handleToggle = async (
    sede: SedeHuelleroConfig,
    campo:
      | 'huelleroActivo'
      | 'firmaActiva'
      | 'padronActivo'
      | 'ticketsAutoActivo'
      | 'regularizarTerceroActivo',
  ) => {
    setSavingId(sede.id);
    setError(null);
    setToast(null);
    const nuevoValor = !sede[campo];
    try {
      const res = await api.patch(`/distintivo/configuracion-sedes/${sede.id}`, {
        [campo]: nuevoValor,
      });
      const updated = res.data?.data;
      setSedes((prev) =>
        prev.map((item) =>
          item.id === sede.id
            ? {
                ...item,
                huelleroActivo:
                  updated?.huelleroActivo !== undefined
                    ? Boolean(updated.huelleroActivo)
                    : campo === 'huelleroActivo'
                      ? nuevoValor
                      : item.huelleroActivo,
                firmaActiva:
                  updated?.firmaActiva !== undefined
                    ? Boolean(updated.firmaActiva)
                    : campo === 'firmaActiva'
                      ? nuevoValor
                      : item.firmaActiva,
                padronActivo:
                  updated?.padronActivo !== undefined
                    ? Boolean(updated.padronActivo)
                    : campo === 'padronActivo'
                      ? nuevoValor
                      : item.padronActivo,
                ticketsAutoActivo:
                  updated?.ticketsAutoActivo !== undefined
                    ? Boolean(updated.ticketsAutoActivo)
                    : campo === 'ticketsAutoActivo'
                      ? nuevoValor
                      : item.ticketsAutoActivo,
                regularizarTerceroActivo:
                  updated?.regularizarTerceroActivo !== undefined
                    ? Boolean(updated.regularizarTerceroActivo)
                    : campo === 'regularizarTerceroActivo'
                      ? nuevoValor
                      : item.regularizarTerceroActivo,
              }
            : item,
        ),
      );
      const etiqueta =
        campo === 'huelleroActivo'
          ? 'Huellero SecuGen'
          : campo === 'firmaActiva'
            ? 'Firma Digital'
            : campo === 'padronActivo'
              ? 'N° de Padrón (Todos)'
              : campo === 'ticketsAutoActivo'
                ? 'Ticket Automático por Usuario'
                : 'Modificar Titular / Tercero (Operador)';
      setToast(
        `${etiqueta} ${nuevoValor ? 'activado' : 'desactivado'} para la sede "${sede.nombre}".`,
      );
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          err?.response?.data?.error ||
          `No se pudo actualizar la configuración de "${sede.nombre}".`,
      );
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <nav className="text-xs text-text-sec mb-1 flex items-center gap-1.5">
            <Link href="/dashboard/configuraciones" className="hover:underline">
              Configuraciones
            </Link>
            <span>/</span>
            <span className="text-text-main font-medium">Huellero y Firma por Sede</span>
          </nav>
          <h1 className="text-2xl font-bold text-text-main tracking-tight">
            Configuración de Huellero y Firma por Sede
          </h1>
          <p className="text-sm text-text-sec mt-1">
            Active o desactive la obligatoriedad del lector biométrico SecuGen y la captura de firma digital en cada sede de entrega de distintivos.
          </p>
        </div>
        <button
          type="button"
          onClick={cargarSedes}
          disabled={loading}
          className="btn-secondary text-xs"
        >
          {loading ? 'Actualizando...' : 'Actualizar lista'}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-300 text-red-900 text-sm">
          {error}
        </div>
      )}

      {toast && (
        <div className="p-3 rounded-lg bg-green-50 border border-green-300 text-green-900 text-sm font-medium">
          {toast}
        </div>
      )}

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 border-b border-border-main text-xs uppercase text-text-sec">
              <tr>
                <th className="px-4 py-3 font-semibold">Código</th>
                <th className="px-4 py-3 font-semibold">Sede / Local</th>
                <th className="px-4 py-3 font-semibold">Dirección / Responsable</th>
                <th className="px-4 py-3 font-semibold text-center">Huellero SecuGen</th>
                <th className="px-4 py-3 font-semibold text-center">Firma Digital</th>
                <th className="px-4 py-3 font-semibold text-center">N° de Padrón (Todos)</th>
                <th className="px-4 py-3 font-semibold text-center">Ticket Automático</th>
                <th className="px-4 py-3 font-semibold text-center">Modificar Titular / Tercero</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-main">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-text-sec">
                    Cargando sedes configuradas...
                  </td>
                </tr>
              ) : sedes.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-text-sec">
                    No se encontraron sedes activas.
                  </td>
                </tr>
              ) : (
                sedes.map((sede) => {
                  const busy = savingId === sede.id;
                  return (
                    <tr key={sede.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-text-main">
                        {sede.codigo}
                      </td>
                      <td className="px-4 py-3 font-semibold text-text-main">{sede.nombre}</td>
                      <td className="px-4 py-3 text-xs text-text-sec">
                        <div>{sede.direccion || 'Sin dirección registrada'}</div>
                        {sede.responsable && (
                          <div className="mt-0.5 text-[11px]">Resp.: {sede.responsable}</div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggle(sede, 'huelleroActivo')}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                            sede.huelleroActivo
                              ? 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
                              : 'bg-red-50 border-red-300 text-red-800 hover:bg-red-100'
                          } ${busy ? 'opacity-60 cursor-not-allowed' : ''}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              sede.huelleroActivo ? 'bg-green-600' : 'bg-red-600'
                            }`}
                          />
                          {sede.huelleroActivo ? 'ACTIVO (Obligatorio)' : 'DESACTIVADO (Opcional)'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggle(sede, 'firmaActiva')}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                            sede.firmaActiva
                              ? 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
                              : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                          } ${busy ? 'opacity-60 cursor-not-allowed' : ''}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              sede.firmaActiva ? 'bg-green-600' : 'bg-slate-500'
                            }`}
                          />
                          {sede.firmaActiva ? 'ACTIVA' : 'DESACTIVADA'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggle(sede, 'padronActivo')}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                            sede.padronActivo
                              ? 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
                              : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                          } ${busy ? 'opacity-60 cursor-not-allowed' : ''}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              sede.padronActivo ? 'bg-green-600' : 'bg-slate-500'
                            }`}
                          />
                          {sede.padronActivo ? 'HABILITADO (Todos)' : 'SOLO VITALICIOS'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggle(sede, 'ticketsAutoActivo')}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                            sede.ticketsAutoActivo
                              ? 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
                              : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                          } ${busy ? 'opacity-60 cursor-not-allowed' : ''}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              sede.ticketsAutoActivo ? 'bg-green-600' : 'bg-slate-500'
                            }`}
                          />
                          {sede.ticketsAutoActivo ? 'ACTIVO (Automático)' : 'INACTIVO (Manual)'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleToggle(sede, 'regularizarTerceroActivo')}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                            sede.regularizarTerceroActivo
                              ? 'bg-green-50 border-green-300 text-green-800 hover:bg-green-100'
                              : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                          } ${busy ? 'opacity-60 cursor-not-allowed' : ''}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              sede.regularizarTerceroActivo ? 'bg-green-600' : 'bg-slate-500'
                            }`}
                          />
                          {sede.regularizarTerceroActivo ? 'HABILITADO (Operador)' : 'DESHABILITADO'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
