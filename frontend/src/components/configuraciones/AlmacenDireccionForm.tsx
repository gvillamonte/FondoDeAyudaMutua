'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import {
  AlmacenConfigDetalle,
  DireccionAlmacenConfig,
  TipoUbicacionAlmacen,
} from '@/types/almacen';

interface AlmacenDireccionFormProps {
  modo: 'crear' | 'editar';
  entidadFija?: TipoUbicacionAlmacen;
  soloLectura?: boolean;
  inicial?: (Partial<AlmacenConfigDetalle> & {
    codigo: string;
    nombre: string;
    alcance: string;
    responsable: string | null;
    telefono?: string | null;
    activo: boolean;
    direcciones: DireccionAlmacenConfig[];
  });
  guardando: boolean;
  errorApi: string | null;
  onConfirmarGuardar: (payload: {
    codigo?: string;
    nombre: string;
    tipo: TipoUbicacionAlmacen;
    alcance: string;
    responsable: string | null;
    telefono?: string | null;
    activo?: boolean;
    direcciones: DireccionAlmacenConfig[];
    confirmado: true;
  }) => Promise<void>;
  cancelHref: string;
}

function crearDireccionVacia(esPrincipal: boolean): DireccionAlmacenConfig {
  return {
    etiqueta: esPrincipal ? 'Dirección Principal' : 'Dirección Secundaria',
    esPrincipal,
    calle: '',
    numero: 'S/N',
    interior: '',
    referencia: '',
    distrito: '',
    provincia: 'Cusco',
    pais: 'Perú',
    codigoPostal: '',
  };
}

function formatearDireccionPreview(d: DireccionAlmacenConfig): string {
  const partes = [
    `${d.calle.trim()} ${d.numero.trim()}`.trim(),
    d.interior?.trim() ? `Int. ${d.interior.trim()}` : '',
    d.distrito.trim(),
    d.provincia.trim(),
    d.pais.trim(),
  ].filter(Boolean);
  return `${partes.join(', ')}${d.codigoPostal?.trim() ? ` (${d.codigoPostal.trim()})` : ''}`;
}

export default function AlmacenDireccionForm({
  modo,
  entidadFija,
  soloLectura = false,
  inicial,
  guardando,
  errorApi,
  onConfirmarGuardar,
  cancelHref,
}: AlmacenDireccionFormProps) {
  const [codigo, setCodigo] = useState(inicial?.codigo || '');
  const [codigoSugerido, setCodigoSugerido] = useState<string>('');
  const [codigoEditadoManual, setCodigoEditadoManual] = useState<boolean>(modo === 'editar');
  const [cargandoCodigo, setCargandoCodigo] = useState<boolean>(false);
  const [nombre, setNombre] = useState(inicial?.nombre || '');
  const [tipo, setTipo] = useState<TipoUbicacionAlmacen>(entidadFija || inicial?.tipo || 'ALMACEN');
  const [alcance, setAlcance] = useState(inicial?.alcance || 'SEDE_CUSCO');
  const [responsable, setResponsable] = useState(inicial?.responsable || '');
  const [telefono, setTelefono] = useState(inicial?.telefono || '');
  const [activo, setActivo] = useState<boolean>(inicial ? inicial.activo : true);
  const etiquetaEntidad = entidadFija === 'LOCAL' ? 'Local' : entidadFija === 'ALMACEN' ? 'Almacén' : 'Almacén / Local';
  const [direcciones, setDirecciones] = useState<DireccionAlmacenConfig[]>(() =>
    inicial && inicial.direcciones.length > 0
      ? inicial.direcciones.map((d) => ({
          ...d,
          interior: d.interior || '',
          referencia: d.referencia || '',
          codigoPostal: d.codigoPostal || '',
        }))
      : [crearDireccionVacia(true)],
  );

  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [esperandoConfirmacion, setEsperandoConfirmacion] = useState(false);

  const solicitarSiguienteCodigo = useCallback(
    async (tipoObjetivo: TipoUbicacionAlmacen) => {
      if (soloLectura) return;
      setCargandoCodigo(true);
      try {
        const endpoint =
          entidadFija === 'LOCAL'
            ? '/locales/siguiente-codigo'
            : `/almacen/ubicaciones/siguiente-codigo?tipo=${tipoObjetivo}`;
        const res = await api.get(endpoint);
        const sugerido = String(res.data?.data?.codigoSugerido || '').trim().toUpperCase();
        if (sugerido) {
          setCodigoSugerido(sugerido);
          setCodigo(sugerido);
          setCodigoEditadoManual(false);
          setEsperandoConfirmacion(false);
        }
      } catch {
        // Si falla la vista previa, el usuario aún puede escribir un código o dejarlo vacío para generación en servidor
      } finally {
        setCargandoCodigo(false);
      }
    },
    [entidadFija, soloLectura],
  );

  useEffect(() => {
    if (modo === 'editar' && inicial?.codigo) {
      setCodigo(inicial.codigo);
      setCodigoEditadoManual(true);
    }
  }, [modo, inicial?.codigo]);

  useEffect(() => {
    if (modo === 'crear' && !soloLectura && !codigoEditadoManual) {
      void solicitarSiguienteCodigo(entidadFija || tipo);
    }
  }, [modo, soloLectura, entidadFija, tipo, codigoEditadoManual, solicitarSiguienteCodigo]);

  const actualizarDireccion = (
    idx: number,
    campo: keyof DireccionAlmacenConfig,
    valor: string | boolean,
  ) => {
    setEsperandoConfirmacion(false);
    setDirecciones((prev) =>
      prev.map((d, i) => {
        if (campo === 'esPrincipal' && valor === true) {
          return { ...d, esPrincipal: i === idx };
        }
        if (i !== idx) return d;
        return { ...d, [campo]: valor };
      }),
    );
  };

  const agregarDireccionSecundaria = () => {
    setEsperandoConfirmacion(false);
    setDirecciones((prev) => [...prev, crearDireccionVacia(false)]);
  };

  const quitarDireccion = (idx: number) => {
    if (direcciones.length <= 1) return;
    setEsperandoConfirmacion(false);
    setDirecciones((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (!next.some((d) => d.esPrincipal) && next[0]) {
        next[0] = { ...next[0], esPrincipal: true };
      }
      return next;
    });
  };

  const validarFormulario = (): boolean => {
    setErrorLocal(null);

    const cod = codigo.trim().toUpperCase();
    if (modo === 'crear') {
      if (cod.length > 0 && (cod.length < 3 || cod.length > 20 || !/^[A-Z0-9\-_]+$/.test(cod))) {
        setErrorLocal('El código debe tener entre 3 y 20 caracteres (solo letras, números, guiones o guion bajo), o dejarse vacío para generarlo automáticamente.');
        return false;
      }
    } else {
      if (cod.length < 3 || cod.length > 20 || !/^[A-Z0-9\-_]+$/.test(cod)) {
        setErrorLocal('El código es obligatorio (entre 3 y 20 caracteres alfanuméricos, guiones o guion bajo).');
        return false;
      }
    }

    if (nombre.trim().length < 3) {
      setErrorLocal('El nombre del almacén o local es obligatorio (mínimo 3 caracteres).');
      return false;
    }

    if (direcciones.length === 0) {
      setErrorLocal('Debe registrar al menos una dirección principal.');
      return false;
    }

    const principales = direcciones.filter((d) => d.esPrincipal);
    if (principales.length !== 1) {
      setErrorLocal('Debe marcar exactamente una dirección como Principal.');
      return false;
    }

    for (let i = 0; i < direcciones.length; i++) {
      const d = direcciones[i];
      const label = d.esPrincipal ? 'Dirección Principal' : `Dirección #${i + 1}`;
      if (d.calle.trim().length < 2) {
        setErrorLocal(`${label}: la calle o avenida es obligatoria (mínimo 2 caracteres).`);
        return false;
      }
      if (d.numero.trim().length < 1) {
        setErrorLocal(`${label}: el número es obligatorio (use S/N si no tiene numeración).`);
        return false;
      }
      if (d.distrito.trim().length < 2) {
        setErrorLocal(`${label}: el distrito / ciudad es obligatorio.`);
        return false;
      }
      if (d.provincia.trim().length < 2) {
        setErrorLocal(`${label}: la provincia / estado es obligatoria.`);
        return false;
      }
      if (d.pais.trim().length < 2) {
        setErrorLocal(`${label}: el país es obligatorio.`);
        return false;
      }
      if (d.codigoPostal && !/^[A-Za-z0-9\- ]*$/.test(d.codigoPostal.trim())) {
        setErrorLocal(`${label}: el código postal tiene caracteres no válidos.`);
        return false;
      }
    }

    return true;
  };

  const handleSolicitarConfirmacion = (e: React.FormEvent) => {
    e.preventDefault();
    if (soloLectura) return;
    if (!validarFormulario()) return;
    setEsperandoConfirmacion(true);
  };

  const handleConfirmarDefinitivo = async () => {
    if (soloLectura || !validarFormulario()) return;

    const codNormalizado = codigo.trim().toUpperCase();
    // En creación, si el usuario conservó el código sugerido sin editarlo manualmente (o lo dejó vacío),
    // omitimos codigo para que el SP lo asigne de forma atómica y evite colisiones entre usuarios concurrentes.
    const usarAutogeneracionEnServidor =
      modo === 'crear' &&
      (codNormalizado === '' || (!codigoEditadoManual && codNormalizado === codigoSugerido));

    await onConfirmarGuardar({
      ...(usarAutogeneracionEnServidor ? {} : { codigo: codNormalizado }),
      nombre: nombre.trim(),
      tipo: entidadFija || tipo,
      alcance: alcance.trim() || 'SEDE_CUSCO',
      responsable: responsable.trim() || null,
      ...(entidadFija === 'LOCAL' ? { telefono: telefono.trim() || null } : {}),
      ...(modo === 'editar' ? { activo } : {}),
      direcciones: direcciones.map((d) => ({
        ...(d.id ? { id: d.id } : {}),
        etiqueta: d.etiqueta.trim() || (d.esPrincipal ? 'Dirección Principal' : 'Dirección Secundaria'),
        esPrincipal: d.esPrincipal,
        calle: d.calle.trim(),
        numero: d.numero.trim(),
        interior: d.interior?.trim() || null,
        referencia: d.referencia?.trim() || null,
        distrito: d.distrito.trim(),
        provincia: d.provincia.trim(),
        pais: d.pais.trim(),
        codigoPostal: d.codigoPostal?.trim() || null,
      })),
      confirmado: true,
    });
    setEsperandoConfirmacion(false);
  };

  const dirPrincipalActual = direcciones.find((d) => d.esPrincipal) || direcciones[0];

  return (
    <form onSubmit={handleSolicitarConfirmacion} className="space-y-6">
      {(errorLocal || errorApi) && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {errorLocal || errorApi}
        </div>
      )}

      {soloLectura && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
          Modo solo lectura: su rol permite consultar almacenes, locales e historial, pero no modificar configuraciones.
        </div>
      )}

      {/* Datos maestros del Almacén / Local */}
      <div className="card space-y-4">
        <div className="border-b border-border-main pb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-text-main">
              1. Datos Maestros del {etiquetaEntidad}
            </h2>
            <p className="text-xs text-text-sec mt-0.5">
              Los cambios aquí actualizan los datos de configuración en todo el sistema sin alterar stock ni movimientos de inventario.
            </p>
          </div>
          {modo === 'editar' && inicial && (
            <span className="font-mono text-xs px-2.5 py-1 rounded bg-slate-100 border border-border-main font-semibold">
              {inicial.codigo}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="cfg-codigo" className="label-field">
              Código único{' '}
              {modo === 'editar' ? (
                <span className="text-error">*</span>
              ) : (
                <span className="text-xs font-normal text-text-sec">(Automático / Editable)</span>
              )}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="cfg-codigo"
                type="text"
                required={modo === 'editar'}
                minLength={3}
                maxLength={20}
                disabled={soloLectura}
                value={codigo}
                onChange={(e) => {
                  setCodigo(e.target.value.toUpperCase());
                  setCodigoEditadoManual(true);
                  setEsperandoConfirmacion(false);
                }}
                placeholder={
                  (entidadFija || tipo) === 'LOCAL'
                    ? 'Ej: LOC-000001'
                    : 'Ej: ALM-000001'
                }
                className="input-field font-mono uppercase flex-1 disabled:bg-slate-100"
              />
              {!soloLectura && (
                <button
                  type="button"
                  disabled={cargandoCodigo || guardando}
                  onClick={() => void solicitarSiguienteCodigo(entidadFija || tipo)}
                  title="Obtener el siguiente código correlativo automático disponible"
                  className="btn-secondary text-xs whitespace-nowrap py-2 px-3 disabled:opacity-60"
                >
                  {cargandoCodigo ? 'Generando...' : 'Generar automático'}
                </button>
              )}
            </div>
            <p className="text-[11px] text-text-sec mt-1">
              {modo === 'crear'
                ? 'Sugerido automáticamente por el sistema. Puedes modificarlo o dejarlo vacío para generarlo al guardar.'
                : 'Puedes editar el código manualmente o pulsar "Generar automático" para asignar el siguiente correlativo libre.'}
            </p>
          </div>

          <div>
            <label htmlFor="cfg-nombre" className="label-field">
              Nombre del {etiquetaEntidad} <span className="text-error">*</span>
            </label>
            <input
              id="cfg-nombre"
              type="text"
              required
              minLength={3}
              maxLength={150}
              disabled={soloLectura}
              value={nombre}
              onChange={(e) => { setNombre(e.target.value); setEsperandoConfirmacion(false); }}
              placeholder={
                entidadFija === 'LOCAL'
                  ? 'Ej: Local Sede Principal CIP Cusco'
                  : 'Ej: Almacén Central CIP Cusco — Sede Larapa'
              }
              className="input-field disabled:bg-slate-100"
            />
          </div>

          {!entidadFija && (
            <div>
              <label htmlFor="cfg-tipo" className="label-field">
                Tipo <span className="text-error">*</span>
              </label>
              <select
                id="cfg-tipo"
                disabled={soloLectura}
                value={tipo}
                onChange={(e) => { setTipo(e.target.value as TipoUbicacionAlmacen); setEsperandoConfirmacion(false); }}
                className="input-field bg-white disabled:bg-slate-100"
              >
                <option value="ALMACEN">Almacén</option>
                <option value="LOCAL">Local / Sede</option>
              </select>
            </div>
          )}

          {entidadFija === 'LOCAL' && (
            <div>
              <label htmlFor="cfg-telefono" className="label-field">
                Teléfono de Contacto
              </label>
              <input
                id="cfg-telefono"
                type="text"
                maxLength={40}
                disabled={soloLectura}
                value={telefono}
                onChange={(e) => { setTelefono(e.target.value); setEsperandoConfirmacion(false); }}
                placeholder="Ej: 084-224466 / 984123456"
                className="input-field disabled:bg-slate-100"
              />
            </div>
          )}

          <div>
            <label htmlFor="cfg-alcance" className="label-field">
              Alcance / Sucursal
            </label>
            <select
              id="cfg-alcance"
              disabled={soloLectura}
              value={alcance}
              onChange={(e) => { setAlcance(e.target.value); setEsperandoConfirmacion(false); }}
              className="input-field bg-white disabled:bg-slate-100"
            >
              <option value="SEDE_CUSCO">Sede Cusco</option>
              <option value="GLOBAL">Global / Institucional</option>
              <option value="FILIAL">Filial / Sucursal</option>
            </select>
          </div>

          <div>
            <label htmlFor="cfg-responsable" className="label-field">
              Responsable / Área encargada
            </label>
            <input
              id="cfg-responsable"
              type="text"
              maxLength={150}
              disabled={soloLectura}
              value={responsable}
              onChange={(e) => { setResponsable(e.target.value); setEsperandoConfirmacion(false); }}
              placeholder="Ej: Jefatura de Logística"
              className="input-field disabled:bg-slate-100"
            />
          </div>

          {modo === 'editar' && (
            <div className="flex items-center pt-6">
              <label className="inline-flex items-center gap-2 text-sm text-text-main cursor-pointer">
                <input
                  id="cfg-activo"
                  type="checkbox"
                  disabled={soloLectura}
                  checked={activo}
                  onChange={(e) => { setActivo(e.target.checked); setEsperandoConfirmacion(false); }}
                  className="h-4 w-4 accent-[#8f0404]"
                />
                <span>
                  Registro <strong>{activo ? 'Activo' : 'Inactivo'}</strong> (no se eliminan registros físicamente)
                </span>
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Direcciones Asociadas (Principal + Secundarias) */}
      <div className="card space-y-4">
        <div className="border-b border-border-main pb-2 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-text-main">
              2. Direcciones Asociadas ({direcciones.length})
            </h2>
            <p className="text-xs text-text-sec mt-0.5">
              Debe existir una dirección marcada como <strong>Principal</strong> con todos los campos obligatorios (<span className="text-error">*</span>).
            </p>
          </div>

          {!soloLectura && (
            <button
              type="button"
              onClick={agregarDireccionSecundaria}
              className="btn-secondary text-xs py-1.5"
            >
              + Agregar Dirección Secundaria
            </button>
          )}
        </div>

        <div className="space-y-4">
          {direcciones.map((dir, idx) => (
            <div
              key={dir.id || `dir-${idx}`}
              className={`p-4 rounded-lg border space-y-3 ${
                dir.esPrincipal ? 'border-primary/40 bg-red-50/15' : 'border-border-main bg-bg-layout'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-text-main cursor-pointer">
                    <input
                      type="radio"
                      name="direccionPrincipal"
                      disabled={soloLectura}
                      checked={dir.esPrincipal}
                      onChange={() => actualizarDireccion(idx, 'esPrincipal', true)}
                      className="h-4 w-4 accent-[#8f0404]"
                    />
                    {dir.esPrincipal ? (
                      <span className="text-primary">Dirección Principal</span>
                    ) : (
                      <span>Marcar como Principal</span>
                    )}
                  </label>
                  <input
                    type="text"
                    disabled={soloLectura}
                    value={dir.etiqueta}
                    onChange={(e) => actualizarDireccion(idx, 'etiqueta', e.target.value)}
                    placeholder="Etiqueta (ej. Puerta de Carga)"
                    className="input-field py-1 px-2 text-xs w-48 bg-white"
                  />
                </div>

                {!soloLectura && direcciones.length > 1 && (
                  <button
                    type="button"
                    onClick={() => quitarDireccion(idx)}
                    className="text-xs font-semibold text-error hover:underline"
                  >
                    Quitar dirección
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-6">
                  <label htmlFor={`dir-calle-${idx}`} className="label-field text-xs">
                    Calle / Avenida <span className="text-error">*</span>
                  </label>
                  <input
                    id={`dir-calle-${idx}`}
                    type="text"
                    required
                    minLength={2}
                    maxLength={200}
                    disabled={soloLectura}
                    value={dir.calle}
                    onChange={(e) => actualizarDireccion(idx, 'calle', e.target.value)}
                    placeholder="Ej: Av. de la Cultura / Urb. Larapa Grande"
                    className="input-field bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor={`dir-numero-${idx}`} className="label-field text-xs">
                    Número <span className="text-error">*</span>
                  </label>
                  <input
                    id={`dir-numero-${idx}`}
                    type="text"
                    required
                    maxLength={30}
                    disabled={soloLectura}
                    value={dir.numero}
                    onChange={(e) => actualizarDireccion(idx, 'numero', e.target.value)}
                    placeholder="Ej: 1240 o S/N"
                    className="input-field bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor={`dir-interior-${idx}`} className="label-field text-xs">
                    Interior / Piso / Of.
                  </label>
                  <input
                    id={`dir-interior-${idx}`}
                    type="text"
                    maxLength={50}
                    disabled={soloLectura}
                    value={dir.interior || ''}
                    onChange={(e) => actualizarDireccion(idx, 'interior', e.target.value)}
                    placeholder="Opcional"
                    className="input-field bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label htmlFor={`dir-distrito-${idx}`} className="label-field text-xs">
                    Distrito / Ciudad <span className="text-error">*</span>
                  </label>
                  <input
                    id={`dir-distrito-${idx}`}
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    disabled={soloLectura}
                    value={dir.distrito}
                    onChange={(e) => actualizarDireccion(idx, 'distrito', e.target.value)}
                    placeholder="Ej: San Jerónimo, Wanchaq"
                    className="input-field bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor={`dir-provincia-${idx}`} className="label-field text-xs">
                    Provincia / Estado <span className="text-error">*</span>
                  </label>
                  <input
                    id={`dir-provincia-${idx}`}
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    disabled={soloLectura}
                    value={dir.provincia}
                    onChange={(e) => actualizarDireccion(idx, 'provincia', e.target.value)}
                    placeholder="Ej: Cusco"
                    className="input-field bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label htmlFor={`dir-pais-${idx}`} className="label-field text-xs">
                    País <span className="text-error">*</span>
                  </label>
                  <input
                    id={`dir-pais-${idx}`}
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    disabled={soloLectura}
                    value={dir.pais}
                    onChange={(e) => actualizarDireccion(idx, 'pais', e.target.value)}
                    placeholder="Ej: Perú"
                    className="input-field bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor={`dir-cp-${idx}`} className="label-field text-xs">
                    Cód. Postal
                  </label>
                  <input
                    id={`dir-cp-${idx}`}
                    type="text"
                    maxLength={20}
                    disabled={soloLectura}
                    value={dir.codigoPostal || ''}
                    onChange={(e) => actualizarDireccion(idx, 'codigoPostal', e.target.value)}
                    placeholder="08006"
                    className="input-field bg-white text-sm"
                  />
                </div>

                <div className="sm:col-span-12">
                  <label htmlFor={`dir-ref-${idx}`} className="label-field text-xs">
                    Referencia adicional
                  </label>
                  <input
                    id={`dir-ref-${idx}`}
                    type="text"
                    maxLength={300}
                    disabled={soloLectura}
                    value={dir.referencia || ''}
                    onChange={(e) => actualizarDireccion(idx, 'referencia', e.target.value)}
                    placeholder="Ej: A dos cuadras del paradero Larapa, puerta posterior..."
                    className="input-field bg-white text-sm"
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Panel de Confirmación Explícita Inline (OBLIGATORIO antes de guardar, sin popups) */}
      {!soloLectura && esperandoConfirmacion && (
        <div
          role="region"
          aria-label="Confirmación de cambios"
          className="card border-amber-400 bg-amber-50/60 space-y-3"
        >
          <h3 className="text-sm font-bold text-amber-950">
            Confirme los cambios antes de guardar
          </h3>
          <div className="text-xs text-text-main space-y-1.5">
            {modo === 'editar' && inicial && inicial.codigo !== codigo.trim().toUpperCase() ? (
              <p>
                <strong>Código:</strong>{' '}
                <span className="font-mono line-through text-text-sec">{inicial.codigo}</span> →{' '}
                <strong className="font-mono text-primary">{codigo.trim().toUpperCase()}</strong>
              </p>
            ) : (
              <p>
                <strong>Código:</strong>{' '}
                <span className="font-mono font-semibold">
                  {codigo.trim().toUpperCase() || '(Se generará automáticamente al guardar)'}
                </span>
                {modo === 'crear' && !codigoEditadoManual && codigoSugerido && (
                  <span className="ml-1.5 text-text-sec">(correlativo automático)</span>
                )}
              </p>
            )}
            {modo === 'editar' && inicial && inicial.nombre !== nombre.trim() ? (
              <p>
                <strong>Nombre:</strong>{' '}
                <span className="line-through text-text-sec">{inicial.nombre}</span> →{' '}
                <strong className="text-primary">{nombre.trim()}</strong>
              </p>
            ) : (
              <p>
                <strong>Nombre:</strong> {nombre.trim()}
              </p>
            )}
            <p>
              <strong>Tipo / Estado:</strong> {tipo} • {activo ? 'Activo' : 'Inactivo'}
            </p>
            {dirPrincipalActual && (
              <p>
                <strong>Dirección Principal:</strong>{' '}
                <span className="font-medium text-text-main">
                  {formatearDireccionPreview(dirPrincipalActual)}
                </span>
              </p>
            )}
            <p className="text-text-sec">
              Total de direcciones activas: <strong>{direcciones.length}</strong>. Este cambio quedará registrado en el historial de auditoría y se reflejará en todos los módulos sin alterar stock ni Kardex.
            </p>
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={guardando}
              onClick={() => setEsperandoConfirmacion(false)}
              className="btn-secondary text-xs"
            >
              Volver a editar
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={handleConfirmarDefinitivo}
              className="btn-success text-xs disabled:opacity-60"
            >
              {guardando ? 'Guardando...' : 'Confirmar y Guardar Cambios'}
            </button>
          </div>
        </div>
      )}

      {/* Botones de acción */}
      {!soloLectura && !esperandoConfirmacion && (
        <div className="flex justify-end gap-3">
          <Link href={cancelHref} className="btn-secondary text-sm">
            Cancelar
          </Link>
          <button type="submit" disabled={guardando} className="btn-primary text-sm">
            Revisar y Confirmar Cambios →
          </button>
        </div>
      )}
    </form>
  );
}
