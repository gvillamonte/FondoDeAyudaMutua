'use client';

import React, { useEffect, useState } from 'react';
import api from '@/lib/api';
import type { ValidacionDistintivoResult } from '@/types/distintivo';

interface ValidacionDetalleModalProps {
  open: boolean;
  validacion: ValidacionDistintivoResult | null;
  waCelularCustom: string;
  onChangeWaCelular: (value: string) => void;
  onEnviarWhatsapp: () => void | Promise<void>;
  enviandoWhatsapp?: boolean;
  onClose: () => void;
}

export function ValidacionDetalleModal({
  open,
  validacion,
  waCelularCustom,
  onChangeWaCelular,
  onEnviarWhatsapp,
  enviandoWhatsapp = false,
  onClose,
}: ValidacionDetalleModalProps) {
  const [mostrarSubDetalle, setMostrarSubDetalle] = useState(false);
  const [cargandoDetalle, setCargandoDetalle] = useState(false);
  const [detalleEntrega, setDetalleEntrega] = useState<any | null>(null);
  const [errorDetalle, setErrorDetalle] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setMostrarSubDetalle(false);
      setDetalleEntrega(null);
      setErrorDetalle(null);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mostrarSubDetalle) {
          setMostrarSubDetalle(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, mostrarSubDetalle, onClose]);

  if (!open || !validacion) return null;

  const { colegiado, campana, alertas, casosEspeciales, comboAsignado } = validacion;
  const entregaPrevia = casosEspeciales?.entregaPrevia;
  const esYaEntregado = Boolean(
    entregaPrevia?.existe || validacion.condicionDetectada === 'YA_ENTREGADO',
  );

  const formatFechaHoraPe = (iso: string | null | undefined) => {
    if (!iso) return 'Sin registro';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  const handleAbrirSubDetalle = async () => {
    setMostrarSubDetalle(true);
    setErrorDetalle(null);
    if (entregaPrevia?.entregaId && !detalleEntrega) {
      setCargandoDetalle(true);
      try {
        const res = await api.get(`/distintivo/entregas/${entregaPrevia.entregaId}`);
        setDetalleEntrega(res.data?.data || null);
      } catch (err: any) {
        setErrorDetalle(
          err?.response?.data?.error ||
            err?.response?.data?.message ||
            'No se pudo cargar el detalle completo de la entrega.',
        );
      } finally {
        setCargandoDetalle(false);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="validacion-popup-title"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-lg border border-border-main max-w-4xl w-full shadow-xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Encabezado institucional del popup */}
        <div className="bg-[#8f0404] text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="validacion-popup-title" className="text-base font-bold truncate">
                {esYaEntregado
                  ? 'El distintivo ya se entregó al colegiado'
                  : 'Detalle Completo de Validación'}
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/15 border border-white/25">
                VAL-{String(validacion.validacionId).padStart(6, '0')}
              </span>
            </div>
            <p className="text-xs text-white/85 truncate mt-0.5">
              {campana.nombre} • Corte ordinario: {campana.fechaCorteOrdinario}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar popup"
            className="shrink-0 w-8 h-8 rounded border border-white/30 hover:bg-white/15 flex items-center justify-center text-sm font-bold"
          >
            ✕
          </button>
        </div>

        {/* Cuerpo con toda la información */}
        <div className="p-5 overflow-y-auto space-y-4 bg-[#F8FAFC]">
          {esYaEntregado && (
            <div className="p-4 rounded-lg border-2 border-red-500 bg-red-50 text-red-950 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-base font-bold text-red-900">
                  El distintivo ya se entregó al colegiado
                </h4>
                {entregaPrevia?.codigo && (
                  <span className="text-xs font-mono font-bold px-2.5 py-1 rounded bg-white border border-red-300 text-red-900">
                    {entregaPrevia.codigo}
                  </span>
                )}
              </div>

              {entregaPrevia?.tipoEntrega === 'TERCERO' && (
                <div className="p-3.5 rounded-lg border-2 border-amber-500 bg-amber-100 text-amber-950 flex flex-wrap items-center justify-between gap-2 shadow-sm">
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold uppercase tracking-wide text-amber-900">
                      ENTREGADO A TERCERA PERSONA (CARTA PODER)
                    </div>
                    <div className="text-sm font-bold text-text-main">
                      Recogió: {entregaPrevia.terceroNombreCompleto || '—'}{' '}
                      <span className="font-mono text-xs font-semibold text-amber-900">
                        (DNI {entregaPrevia.terceroDni || '—'})
                      </span>
                    </div>
                  </div>
                  {entregaPrevia.codigoVerificacionTercero && (
                    <span className="px-2.5 py-1 rounded bg-white border border-amber-400 font-mono text-xs font-bold text-amber-950">
                      Cód. {entregaPrevia.codigoVerificacionTercero}
                    </span>
                  )}
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-white border border-red-200 flex flex-col sm:flex-row gap-4 items-start">
                {entregaPrevia?.comboImagenBase64 && (
                  <div className="shrink-0 w-28 h-28 rounded-lg border border-border-main bg-slate-50 p-1.5 flex items-center justify-center">
                    <img
                      src={
                        entregaPrevia.comboImagenBase64.startsWith('data:')
                          ? entregaPrevia.comboImagenBase64
                          : `data:image/png;base64,${entregaPrevia.comboImagenBase64}`
                      }
                      alt={entregaPrevia.comboNombre || 'Producto entregado'}
                      className="max-w-full max-h-full object-contain"
                    />
                  </div>
                )}

                <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs w-full">
                  <div className="sm:col-span-2 lg:col-span-1">
                    <span className="text-text-sec block">Producto / Distintivo Recibido</span>
                    <strong className="text-text-main text-sm">
                      {entregaPrevia?.itemsResumen ||
                        entregaPrevia?.comboNombre ||
                        'Distintivo Institucional'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-sec block">Cuándo se entregó (Fecha y Hora)</span>
                    <strong className="font-mono text-text-main">
                      {formatFechaHoraPe(entregaPrevia?.fechaEntrega)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-sec block">Dónde se entregó (Sede / Local)</span>
                    <strong className="text-text-main">
                      {entregaPrevia?.localNombre || 'No registrada'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-sec block">Modalidad / Quién recibió</span>
                    {entregaPrevia?.tipoEntrega === 'TERCERO' ? (
                      <strong className="text-[#8f0404]">
                        TERCERO — {entregaPrevia.terceroNombreCompleto || '—'} (DNI{' '}
                        {entregaPrevia.terceroDni || '—'})
                      </strong>
                    ) : (
                      <strong className="text-text-main">
                        TITULAR — {colegiado.nombreCompleto}
                      </strong>
                    )}
                  </div>
                  <div>
                    <span className="text-text-sec block">Entregado por (Operador)</span>
                    <strong className="text-text-main">
                      {entregaPrevia?.entregadoPorNombre || 'Usuario del sistema'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-text-sec block">N° Ticket / Padrón</span>
                    <strong className="font-mono text-text-main">
                      {entregaPrevia?.numeroVale ? `Ticket #${entregaPrevia.numeroVale}` : 'Sin ticket'}
                      {entregaPrevia?.numeroPadron ? ` • Padrón #${entregaPrevia.numeroPadron}` : ''}
                    </strong>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Banner de estado y datos principales */}
          <div className="bg-white rounded-lg border border-border-main p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-main pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-text-main">{colegiado.nombreCompleto}</h3>
                  <span className={validacion.elegible ? 'badge-approved' : 'badge-rejected'}>
                    {validacion.elegible
                      ? 'ELEGIBLE PARA ENTREGA'
                      : `BLOQUEADO — ${validacion.condicionDetectada}`}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 border border-border-main text-text-main">
                    {colegiado.tipoAsociado}
                  </span>
                </div>
                <p className="text-xs text-text-sec mt-1">
                  Capítulo:{' '}
                  <strong className="text-text-main">
                    {colegiado.capitulo || 'No registrado'}
                  </strong>
                </p>
              </div>
            </div>

            {validacion.motivoBloqueo && (
              <div className="p-3 rounded border border-red-200 bg-red-50 text-xs text-red-900">
                <strong className="block mb-0.5">Motivo / Observación de Validación:</strong>
                {validacion.motivoBloqueo}
              </div>
            )}

            <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <dt className="text-xs text-text-sec">N° CIP</dt>
                <dd className="font-mono font-bold text-text-main">{colegiado.cip}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">DNI</dt>
                <dd className="font-mono font-bold text-text-main">{colegiado.dni || '—'}</dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">Estado en Padrón</dt>
                <dd className="font-semibold text-text-main">
                  {colegiado.estadoColegiado} ({colegiado.habilitado ? 'Habilitado' : 'No habilitado'})
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">Fecha de Incorporación</dt>
                <dd className="font-mono font-semibold text-text-main">
                  {colegiado.fechaIngreso
                    ? colegiado.fechaIngreso.split('-').reverse().join('/')
                    : 'Sin fecha'}
                </dd>
              </div>
              {validacion.condicionDetectada === 'FALLECIDO' ||
              validacion.casosEspeciales?.fallecido?.activo ? (
                <div>
                  <dt className="text-xs text-text-sec">Fecha de Fallecimiento</dt>
                  <dd className="font-mono font-bold text-[#8f0404]">
                    {validacion.casosEspeciales?.fallecido?.fechaDefuncion
                      ? validacion.casosEspeciales.fallecido.fechaDefuncion
                          .split('-')
                          .reverse()
                          .join('/')
                      : 'Sin registro'}
                  </dd>
                </div>
              ) : (
                <>
                  <div>
                    <dt className="text-xs text-text-sec">Última Fecha de Pago</dt>
                    <dd className="font-mono font-semibold text-text-main">
                      {colegiado.fechaUltimoPago || 'Sin registros'}
                    </dd>
                  </div>
                  {colegiado.tipoAsociado !== 'VITALICIO' && (
                    <div>
                      <dt className="text-xs text-text-sec">Habilitado Hasta</dt>
                      <dd className="font-mono text-text-main">
                        {colegiado.fechaHabilitado || '—'}
                      </dd>
                    </div>
                  )}
                </>
              )}
              <div>
                <dt className="text-xs text-text-sec">Correo Registrado</dt>
                <dd className="text-text-main truncate" title={colegiado.email}>
                  {colegiado.email || <span className="text-error font-semibold">Falta registrar</span>}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-sec">Celular Registrado</dt>
                <dd className="font-mono text-text-main">
                  {colegiado.celular || <span className="text-error font-semibold">Falta registrar</span>}
                </dd>
              </div>
              <div className="col-span-2 md:col-span-4">
                <dt className="text-xs text-text-sec">Observación Padrón</dt>
                <dd className="text-xs text-text-sec">{colegiado.observacionPadron || 'Ninguna'}</dd>
              </div>
            </dl>
          </div>

          {/* Kit / Combo asignado cuando es elegible */}
          {validacion.elegible && comboAsignado && (
            <div className="bg-green-50 border border-green-300 rounded-lg p-4 space-y-1.5 text-xs text-green-950">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold">
                  Kit Asignado: {comboAsignado.nombre} ({comboAsignado.codigo})
                </h4>
                <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white border border-green-300">
                  {comboAsignado.regla}
                </span>
              </div>
              <p>{comboAsignado.descripcionRegla}</p>
              {comboAsignado.componentes?.length > 0 && (
                <p className="text-green-900">
                  <strong>Componentes:</strong> {comboAsignado.componentes.join(', ')}
                </p>
              )}
            </div>
          )}

          {/* Alertas detalladas */}
          {alertas.length > 0 && (
            <div className="space-y-2.5">
              {alertas.map((al, idx) => (
                <div
                  key={`${al.codigo}-${idx}`}
                  className={`p-4 rounded-lg border space-y-2 ${
                    al.severidad === 'BLOQUEO'
                      ? 'bg-red-50 border-red-300 text-red-950'
                      : al.codigo === 'CAMBIO_SEDE_2026'
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : 'bg-white border-border-main text-text-main'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-sm font-bold">{al.titulo}</h4>
                    <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-white/80 border border-current/20">
                      {al.codigo}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed">{al.descripcion}</p>

                  {al.codigo === 'DEUDA_ORDINARIO' && (
                    <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div>
                        <span className="text-text-sec block">Último Pago</span>
                        <strong className="font-mono">{colegiado.fechaUltimoPago || 'Ninguno'}</strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Regla Corte</span>
                        <strong className="font-mono">{campana.fechaCorteOrdinario}</strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Meses Pendientes</span>
                        <strong className="font-mono text-error">{validacion.mesesAdeudados} mes(es)</strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Monto Adeudado Estimado</span>
                        <strong className="font-mono text-error text-sm">
                          S/ {validacion.montoAdeudado.toFixed(2)}
                        </strong>
                      </div>
                    </div>
                  )}

                  {al.codigo === 'TRANSFERIDO' && casosEspeciales.transferido.expediente && (
                    <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                      <div>
                        <span className="text-text-sec block">N° Expediente</span>
                        <strong className="font-mono">{casosEspeciales.transferido.expediente}</strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Origen → Destino</span>
                        <strong>
                          {casosEspeciales.transferido.departamentoOrigen || '—'} →{' '}
                          {casosEspeciales.transferido.departamentoDestino || '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Fecha Solicitud</span>
                        <strong className="font-mono">
                          {casosEspeciales.transferido.fechaSolicitud || '—'}
                        </strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Fecha Registro</span>
                        <strong className="font-mono">
                          {casosEspeciales.transferido.fechaRegistro || '—'}
                        </strong>
                      </div>
                    </div>
                  )}

                  {al.codigo === 'FRACCIONAMIENTO' && (
                    <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                      <div>
                        <span className="text-text-sec block">Convenio / Estado</span>
                        <strong>
                          #{casosEspeciales.fraccionamiento.idFraccionamiento} (
                          {casosEspeciales.fraccionamiento.estado})
                        </strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Cuotas Pagadas</span>
                        <strong className="font-mono">
                          {casosEspeciales.fraccionamiento.cuotasPagadas} /{' '}
                          {casosEspeciales.fraccionamiento.nroCuotas}
                        </strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Total que Debe</span>
                        <strong className="font-mono text-error text-sm">
                          S/{' '}
                          {(
                            casosEspeciales.fraccionamiento.deudaAportes +
                            casosEspeciales.fraccionamiento.deudaMultas
                          ).toFixed(2)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Próximo Pago / Monto</span>
                        <strong className="font-mono text-text-main">
                          {casosEspeciales.fraccionamiento.proximaFechaPago || '—'}
                          {casosEspeciales.fraccionamiento.proximoMontoPago !== null &&
                          casosEspeciales.fraccionamiento.proximoMontoPago !== undefined
                            ? ` (S/ ${Number(casosEspeciales.fraccionamiento.proximoMontoPago).toFixed(2)})`
                            : ''}
                        </strong>
                      </div>
                      <div>
                        <span className="text-text-sec block">Fecha / Observación</span>
                        <span>
                          {casosEspeciales.fraccionamiento.fechaFraccionamiento || '—'}{' '}
                          {casosEspeciales.fraccionamiento.observacion
                            ? `• ${casosEspeciales.fraccionamiento.observacion}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Pie del popup con envío a WhatsApp (enlace PDF) y botón Cerrar */}
        <div className="bg-white border-t border-border-main px-5 py-3.5 flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor="popup-wa-cel" className="label-field text-xs">
                Celular WhatsApp
              </label>
              <input
                id="popup-wa-cel"
                type="text"
                value={waCelularCustom}
                onChange={(e) => onChangeWaCelular(e.target.value)}
                placeholder="Ej: 984123456"
                className="input-field text-sm w-44"
              />
            </div>
            <button
              type="button"
              disabled={enviandoWhatsapp}
              onClick={onEnviarWhatsapp}
              className="btn-success text-sm"
            >
              {enviandoWhatsapp ? 'Abriendo WhatsApp...' : 'Enviar por WhatsApp (Enlace PDF)'}
            </button>
            {validacion.enlacePdfDeuda && (
              <a
                href={validacion.enlacePdfDeuda}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary text-sm"
              >
                Ver PDF
              </a>
            )}
            <button
              type="button"
              onClick={handleAbrirSubDetalle}
              className="btn-primary text-sm"
            >
              Ver Detalle
            </button>
          </div>
          <button type="button" onClick={onClose} className="btn-secondary text-sm">
            Cerrar
          </button>
        </div>
      </div>

      {/* Sub-popup: Detalle Completo (Entrega realizada o Ficha de Validación) */}
      {mostrarSubDetalle && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setMostrarSubDetalle(false)}
        >
          <div
            className="bg-white rounded-lg border border-border-main max-w-2xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#8f0404] text-white px-5 py-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold">
                  {esYaEntregado ? 'Detalle Completo de la Entrega' : 'Detalle Completo del Colegiado y Validación'}
                </h3>
                <p className="text-xs text-white/85">
                  CIP {colegiado.cip} • {colegiado.nombreCompleto}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMostrarSubDetalle(false)}
                className="w-7 h-7 rounded border border-white/30 hover:bg-white/15 flex items-center justify-center text-xs font-bold"
              >
                ✕
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {cargandoDetalle ? (
                <p className="text-center text-text-sec py-6">Cargando detalle...</p>
              ) : errorDetalle ? (
                <div className="p-3 rounded border border-error bg-red-50 text-error font-medium">
                  {errorDetalle}
                </div>
              ) : esYaEntregado && detalleEntrega ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 border border-border-main rounded-lg p-3">
                    <div>
                      <span className="text-text-sec block">Código Entrega</span>
                      <strong className="font-mono text-primary">{detalleEntrega.codigo}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">N° Ticket / Vale</span>
                      <strong className="font-mono">{detalleEntrega.numeroVale || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">N° Padrón</span>
                      <strong className="font-mono">{detalleEntrega.numeroPadron || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Fecha y Hora</span>
                      <strong>{formatFechaHoraPe(detalleEntrega.fechaEntrega)}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Entregado por</span>
                      <strong>{detalleEntrega.entregadoPorNombre || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Modalidad</span>
                      <strong>{detalleEntrega.tipoEntrega === 'TERCERO' ? 'Tercero (Carta Poder)' : 'Titular'}</strong>
                    </div>
                  </div>

                  {detalleEntrega.observaciones && (
                    <div className="p-3 rounded border border-border-main bg-white">
                      <span className="text-text-sec block font-semibold mb-0.5">Observaciones</span>
                      <p className="text-text-main">{detalleEntrega.observaciones}</p>
                    </div>
                  )}

                  {(detalleEntrega.huellaPngBase64 || detalleEntrega.firmaBase64) && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {detalleEntrega.huellaPngBase64 && (
                        <div className="border border-border-main rounded-lg p-3 text-center">
                          <p className="font-semibold text-text-main mb-2">Huella Digital</p>
                          <img
                            src={
                              String(detalleEntrega.huellaPngBase64).startsWith('data:')
                                ? detalleEntrega.huellaPngBase64
                                : `data:image/png;base64,${detalleEntrega.huellaPngBase64}`
                            }
                            alt="Huella digital"
                            className="h-28 mx-auto object-contain border border-border-main rounded bg-white p-1"
                          />
                        </div>
                      )}
                      {detalleEntrega.firmaBase64 && (
                        <div className="border border-border-main rounded-lg p-3 text-center">
                          <p className="font-semibold text-text-main mb-2">Firma Digital</p>
                          <img
                            src={
                              String(detalleEntrega.firmaBase64).startsWith('data:')
                                ? detalleEntrega.firmaBase64
                                : `data:image/png;base64,${detalleEntrega.firmaBase64}`
                            }
                            alt="Firma digital"
                            className="h-28 mx-auto object-contain border border-border-main rounded bg-white p-1"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 border border-border-main rounded-lg p-3">
                    <div>
                      <span className="text-text-sec block">DNI</span>
                      <strong className="font-mono">{colegiado.dni}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">N° CIP</span>
                      <strong className="font-mono">{colegiado.cip}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Condición</span>
                      <strong>{colegiado.tipoAsociado} ({colegiado.estadoColegiado})</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Capítulo</span>
                      <strong>{colegiado.capitulo || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Fecha Incorporación</span>
                      <strong className="font-mono">{colegiado.fechaIngreso || 'Sin registro'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Último Pago</span>
                      <strong className="font-mono">{colegiado.fechaUltimoPago || 'Sin registro'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Habilitado Hasta</span>
                      <strong className="font-mono">{colegiado.fechaHabilitado || '—'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Correo</span>
                      <strong className="break-all">{colegiado.email || 'Sin registro'}</strong>
                    </div>
                    <div>
                      <span className="text-text-sec block">Celular</span>
                      <strong className="font-mono">{colegiado.celular || 'Sin registro'}</strong>
                    </div>
                  </div>
                  <div className="p-3 rounded border border-border-main bg-white">
                    <span className="text-text-sec block font-semibold mb-0.5">Observación del Padrón</span>
                    <p className="text-text-main">{colegiado.observacionPadron || 'Ninguna'}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-border-main bg-slate-50 flex justify-end">
              <button
                type="button"
                onClick={() => setMostrarSubDetalle(false)}
                className="btn-secondary text-xs"
              >
                Cerrar Detalle
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
