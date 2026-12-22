'use client';

import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import type { VerificacionPublicaTercero } from '@/types/distintivo';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api';

interface VerificarDistintivoPublicoProps {
  codigoInicial?: string;
}

export function VerificarDistintivoPublico({ codigoInicial = '' }: VerificarDistintivoPublicoProps) {
  const [codigo, setCodigo] = useState(codigoInicial);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<VerificacionPublicaTercero | null>(null);
  const [cartaPoderFile, setCartaPoderFile] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [dniColegiadoFile, setDniColegiadoFile] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [dniTerceroFile, setDniTerceroFile] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [subiendoDocs, setSubiendoDocs] = useState(false);
  const [exitoSubida, setExitoSubida] = useState<string | null>(null);
  const [mostrarAvisoImpreso, setMostrarAvisoImpreso] = useState(false);

  const consultarCodigo = useCallback(async (cod: string) => {
    const clean = cod.trim().toUpperCase();
    if (clean.length < 4) {
      setError('Ingrese un código de verificación válido (ej. TER-XXXXXX o DST-XXXXXX).');
      return;
    }
    setBuscando(true);
    setError(null);
    setResultado(null);
    try {
      const res = await axios.get(
        `${API_BASE}/distintivo/publico/verificar/${encodeURIComponent(clean)}`,
      );
      setResultado(res.data?.data || null);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.response?.data?.error;
      setError(
        Array.isArray(msg)
          ? msg.join('. ')
          : msg || 'No se encontró ninguna entrega o autorización con ese código.',
      );
    } finally {
      setBuscando(false);
    }
  }, []);

  useEffect(() => {
    if (codigoInicial && codigoInicial.trim().length >= 4) {
      consultarCodigo(codigoInicial);
    }
  }, [codigoInicial, consultarCodigo]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    consultarCodigo(codigo);
  };

  const docUrl = (tipo: 'carta-poder' | 'dni-colegiado' | 'dni-tercero') =>
    resultado
      ? `${API_BASE}/distintivo/publico/verificar/${encodeURIComponent(
          resultado.codigoVerificacion,
        )}/documento/${tipo}`
      : '#';

  const leerArchivo = (
    file: File | null,
    setter: (v: { nombre: string; dataUri: string } | null) => void,
    etiqueta: string,
  ) => {
    if (!file) return;
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setError(`El archivo de ${etiqueta} debe ser PDF o imagen (JPG, PNG o WebP).`);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError(`El archivo de ${etiqueta} supera el tamaño máximo de 5 MB.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setter({ nombre: file.name, dataUri: String(reader.result || '') });
      setError(null);
      setExitoSubida(null);
    };
    reader.readAsDataURL(file);
  };

  const handleGuardarDocumentosPublico = async () => {
    if (!resultado) return;
    if (!cartaPoderFile && !dniColegiadoFile && !dniTerceroFile) {
      setError('Seleccione al menos un documento para subir.');
      return;
    }
    setSubiendoDocs(true);
    setError(null);
    setExitoSubida(null);
    try {
      await axios.post(
        `${API_BASE}/distintivo/publico/verificar/${encodeURIComponent(
          resultado.codigoVerificacion,
        )}/documentos`,
        {
          ...(cartaPoderFile
            ? { cartaPoderBase64: cartaPoderFile.dataUri, cartaPoderNombre: cartaPoderFile.nombre }
            : {}),
          ...(dniColegiadoFile
            ? { dniColegiadoBase64: dniColegiadoFile.dataUri, dniColegiadoNombre: dniColegiadoFile.nombre }
            : {}),
          ...(dniTerceroFile
            ? { dniTerceroBase64: dniTerceroFile.dataUri, dniTerceroNombre: dniTerceroFile.nombre }
            : {}),
        },
      );
      setCartaPoderFile(null);
      setDniColegiadoFile(null);
      setDniTerceroFile(null);
      setExitoSubida('Documentos guardados correctamente. Ya están disponibles para la entrega en ventanilla. Recuerde traer IMPRESA la Carta Poder, el DNI del colegiado y el DNI de la persona que recoge.');
      setMostrarAvisoImpreso(true);
      await consultarCodigo(resultado.codigoVerificacion);
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setError(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudieron subir los documentos.');
    } finally {
      setSubiendoDocs(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#1E293B]">
      {/* Header institucional */}
      <header className="bg-[#8f0404] text-white border-b border-red-900">
        <div className="max-w-4xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base md:text-lg font-bold">
              CIP Cusco — Plataforma de Verificación de Distintivo
            </h1>
            <p className="text-xs text-white/85">
              Consulta pública de entregas a terceros, Carta Poder y documentos de respaldo
            </p>
          </div>
          <span className="text-xs font-mono px-2.5 py-1 rounded bg-white/15 border border-white/25">
            VERIFICACIÓN OFICIAL
          </span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-5">
        {/* Buscador por código */}
        <section className="bg-white rounded-lg border border-[#E2E8F0] p-5 space-y-3">
          <h2 className="text-sm font-bold text-[#1E293B]">
            Buscar por Código de Verificación o Entrega
          </h2>
          <form onSubmit={handleSubmit} className="flex flex-wrap gap-3">
            <input
              type="text"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
              placeholder="Ej: TER-A1B2C3 o DST-000001"
              className="flex-1 min-w-[220px] px-3 py-2 text-sm font-mono rounded border border-[#E2E8F0] focus:outline-none focus:border-[#8f0404]"
            />
            <button
              type="submit"
              disabled={buscando}
              className="px-5 py-2 rounded text-sm font-semibold bg-[#8f0404] text-white hover:bg-[#730303] disabled:opacity-50"
            >
              {buscando ? 'Verificando...' : 'Verificar Código'}
            </button>
          </form>
          {error && (
            <div className="p-3 rounded border border-red-300 bg-red-50 text-xs text-red-900">
              {error}
            </div>
          )}
        </section>

        {/* Resultado de verificación */}
        {resultado && (
          <section className="bg-white rounded-lg border border-[#E2E8F0] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-[#1E293B]">
                    Código: <span className="font-mono text-[#8f0404]">{resultado.codigoVerificacion}</span>
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      resultado.estado === 'ENTREGADO' || resultado.estado === 'VERIFICADO'
                        ? 'bg-green-100 text-green-800 border border-green-300'
                        : resultado.estado === 'ANULADO' || resultado.estado === 'EXPIRADO'
                          ? 'bg-red-100 text-red-800 border border-red-300'
                          : 'bg-amber-100 text-amber-800 border border-amber-300'
                    }`}
                  >
                    {resultado.estado}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 border border-[#E2E8F0]">
                    {resultado.tipoEntrega === 'TERCERO'
                      ? 'ENTREGA A TERCERO (CARTA PODER)'
                      : 'ENTREGA AL TITULAR'}
                  </span>
                </div>
                {resultado.codigoEntrega && (
                  <p className="text-xs text-[#64748B] mt-1">
                    Entrega registrada: <strong className="font-mono text-[#1E293B]">{resultado.codigoEntrega}</strong>
                    {resultado.numeroVale ? ` • Vale #${resultado.numeroVale}` : ''}
                    {resultado.numeroPadron ? ` • Padrón #${resultado.numeroPadron}` : ''}
                  </p>
                )}
              </div>
            </div>

            {/* Datos del Colegiado y de la Entrega */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                <h4 className="font-bold text-[#8f0404] uppercase tracking-wide">
                  Colegiado Titular
                </h4>
                <div>
                  <span className="text-[#64748B] block">Nombre Completo</span>
                  <strong className="text-sm text-[#1E293B]">{resultado.colegiado.nombreCompleto}</strong>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <span className="text-[#64748B] block">N° CIP</span>
                    <strong className="font-mono">{resultado.colegiado.cip}</strong>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">DNI</span>
                    <strong className="font-mono">{resultado.colegiado.dni}</strong>
                  </div>
                </div>
                <div>
                  <span className="text-[#64748B] block">Capítulo</span>
                  <strong>{resultado.colegiado.capitulo || 'No registrado'}</strong>
                </div>
              </div>

              <div className="p-4 rounded bg-[#F8FAFC] border border-[#E2E8F0] space-y-2">
                <h4 className="font-bold text-[#8f0404] uppercase tracking-wide">
                  Datos de Entrega
                </h4>
                <div>
                  <span className="text-[#64748B] block">Fecha y Hora</span>
                  <strong className="font-mono">
                    {resultado.fechaEntrega
                      ? new Date(resultado.fechaEntrega).toLocaleString('es-PE', {
                          timeZone: 'America/Lima',
                          dateStyle: 'medium',
                          timeStyle: 'short',
                        })
                      : 'Pendiente de entrega física'}
                  </strong>
                </div>
                <div>
                  <span className="text-[#64748B] block">Sede / Local</span>
                  <strong>{resultado.sede || '—'}</strong>
                </div>
                <div>
                  <span className="text-[#64748B] block">Entregado por</span>
                  <strong>{resultado.entregadoPor || '—'}</strong>
                </div>
              </div>
            </div>

            {/* Datos del Tercero Autorizado */}
            {resultado.tercero && (
              <div className="p-4 rounded border border-amber-300 bg-amber-50/60 space-y-2 text-xs">
                <h4 className="font-bold text-[#1E293B] uppercase tracking-wide">
                  Persona Autorizada que Recoge (Carta Poder)
                </h4>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <span className="text-[#64748B] block">Nombre Completo</span>
                    <strong>{resultado.tercero.nombreCompleto || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">DNI</span>
                    <strong className="font-mono">{resultado.tercero.dni || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Parentesco / Vínculo</span>
                    <strong>{resultado.tercero.parentesco || '—'}</strong>
                  </div>
                  <div>
                    <span className="text-[#64748B] block">Celular</span>
                    <strong className="font-mono">{resultado.tercero.celular || '—'}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* Subida sencilla de documentos por la misma persona (cuando aún está pendiente de entrega) */}
            {resultado.origen === 'AUTORIZACION' && resultado.puedeSubirDocumentos && (
              <div className="p-4 rounded-lg border border-[#8f0404]/30 bg-red-50/40 space-y-3 text-xs">
                <div>
                  <h4 className="font-bold text-[#8f0404] text-sm">
                    Subir Documentos para Entrega a Tercero
                  </h4>
                  <p className="text-[#64748B]">
                    Adjunte o arrastre la Carta Poder y las copias de DNI (PDF o foto JPG/PNG, máx. 5 MB c/u). Una vez guardados, el operador los verá automáticamente en ventanilla.
                  </p>
                </div>

                {exitoSubida && (
                  <div className="p-3 rounded border border-green-300 bg-green-50 text-green-900 font-medium">
                    {exitoSubida}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[
                    {
                      key: 'carta',
                      label: '1. Carta Poder',
                      subido: resultado.documentos.cartaPoder,
                      nombreSubido: resultado.documentos.cartaPoderNombre,
                      seleccionado: cartaPoderFile,
                      setter: setCartaPoderFile,
                    },
                    {
                      key: 'dniCol',
                      label: '2. Copia DNI del Colegiado',
                      subido: resultado.documentos.dniColegiado,
                      nombreSubido: resultado.documentos.dniColegiadoNombre,
                      seleccionado: dniColegiadoFile,
                      setter: setDniColegiadoFile,
                    },
                    {
                      key: 'dniTer',
                      label: '3. Copia DNI Quien Recoge',
                      subido: resultado.documentos.dniTercero,
                      nombreSubido: resultado.documentos.dniTerceroNombre,
                      seleccionado: dniTerceroFile,
                      setter: setDniTerceroFile,
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        leerArchivo(e.dataTransfer.files?.[0] || null, item.setter, item.label);
                      }}
                      className="block p-3.5 rounded-lg border-2 border-dashed border-[#CBD5E1] hover:border-[#8f0404] bg-white cursor-pointer space-y-1.5 transition-colors"
                    >
                      <span className="font-bold text-[#1E293B] block">{item.label}</span>
                      <span className="text-[11px] text-[#64748B] block">
                        Toque aquí o arrastre su archivo (PDF / Foto)
                      </span>
                      <input
                        type="file"
                        accept="application/pdf,image/png,image/jpeg,image/webp"
                        onChange={(e) =>
                          leerArchivo(e.target.files?.[0] || null, item.setter, item.label)
                        }
                        className="sr-only"
                      />
                      {item.seleccionado ? (
                        <span className="inline-block text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 truncate max-w-full">
                          Listo para subir: {item.seleccionado.nombre}
                        </span>
                      ) : item.subido ? (
                        <span className="inline-block text-[11px] font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded border border-green-200 truncate max-w-full">
                          ✓ Ya subido: {item.nombreSubido || 'Documento adjunto'}
                        </span>
                      ) : (
                        <span className="inline-block text-[11px] text-[#64748B]">
                          Pendiente de subir
                        </span>
                      )}
                    </label>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={subiendoDocs || (!cartaPoderFile && !dniColegiadoFile && !dniTerceroFile)}
                    onClick={handleGuardarDocumentosPublico}
                    className="px-4 py-2 rounded text-xs font-semibold bg-[#8f0404] text-white hover:bg-[#730303] disabled:opacity-50"
                  >
                    {subiendoDocs ? 'Subiendo documentos...' : 'Guardar Documentos Subidos'}
                  </button>
                </div>
              </div>
            )}

            {/* Documentos adjuntos */}
            {resultado.tipoEntrega === 'TERCERO' && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#1E293B] uppercase tracking-wide">
                    Documentos de Respaldo Adjuntos
                  </h4>
                  {(resultado.origen === 'ENTREGA' || !resultado.puedeSubirDocumentos) && (
                    <span className="text-[11px] font-semibold text-[#64748B] bg-[#F8FAFC] px-2 py-0.5 rounded border border-[#E2E8F0]">
                      Solo lectura (no editable)
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                    <div>
                      <strong className="block">Carta Poder</strong>
                      <span className="text-[#64748B] truncate block max-w-[160px]">
                        {resultado.documentos.cartaPoderNombre || (resultado.documentos.cartaPoder ? 'Adjunto' : 'No adjunto')}
                      </span>
                    </div>
                    {resultado.documentos.cartaPoder && (
                      <a
                        href={docUrl('carta-poder')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded bg-[#8f0404] text-white font-semibold shrink-0"
                      >
                        Ver
                      </a>
                    )}
                  </div>
                  <div className="p-3 rounded border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                    <div>
                      <strong className="block">DNI del Colegiado</strong>
                      <span className="text-[#64748B] truncate block max-w-[160px]">
                        {resultado.documentos.dniColegiadoNombre || (resultado.documentos.dniColegiado ? 'Adjunto' : 'No adjunto')}
                      </span>
                    </div>
                    {resultado.documentos.dniColegiado && (
                      <a
                        href={docUrl('dni-colegiado')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded bg-[#8f0404] text-white font-semibold shrink-0"
                      >
                        Ver
                      </a>
                    )}
                  </div>
                  <div className="p-3 rounded border border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
                    <div>
                      <strong className="block">DNI de Quien Recoge</strong>
                      <span className="text-[#64748B] truncate block max-w-[160px]">
                        {resultado.documentos.dniTerceroNombre || (resultado.documentos.dniTercero ? 'Adjunto' : 'No adjunto')}
                      </span>
                    </div>
                    {resultado.documentos.dniTercero && (
                      <a
                        href={docUrl('dni-tercero')}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded bg-[#8f0404] text-white font-semibold shrink-0"
                      >
                        Ver
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Ítems entregados */}
            {resultado.items.length > 0 && (
              <div className="space-y-1.5 text-xs">
                <h4 className="font-bold text-[#1E293B] uppercase tracking-wide">
                  Distintivo / Productos Entregados
                </h4>
                <ul className="list-disc pl-5 space-y-0.5">
                  {resultado.items.map((it, i) => (
                    <li key={i}>
                      <strong>{it.nombreItem}</strong> (Cant: {it.cantidad})
                      {it.codigoReferencia ? ` — Ref: ${it.codigoReferencia}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </main>

      {mostrarAvisoImpreso && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl border-2 border-[#8f0404] max-w-lg w-full p-6 sm:p-8 shadow-2xl text-center space-y-5">
            <div className="mx-auto w-16 h-16 rounded-full bg-amber-100 border-2 border-amber-400 text-amber-700 flex items-center justify-center text-3xl font-extrabold">
              !
            </div>
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-[#8f0404]">
                Aviso Obligatorio para Entrega a Tercero
              </p>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#1E293B] leading-tight">
                DEBE TRAER IMPRESA LA CARTA PODER, EL DNI DEL COLEGIADO Y EL DNI DE QUIEN RECOGE
              </h2>
            </div>
            <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 text-sm sm:text-base text-[#1E293B] leading-relaxed font-medium text-left space-y-2">
              <p>
                Sus documentos fueron guardados en el sistema. Para poder entregar el distintivo en ventanilla, la persona que recoge{' '}
                <strong className="text-[#8f0404]">debe presentar obligatoriamente en físico</strong>:
              </p>
              <ul className="list-disc pl-5 space-y-1 font-bold text-[#1E293B]">
                <li>Carta Poder impresa</li>
                <li>Copia / DNI del colegiado titular</li>
                <li>DNI original de la persona que recoge</li>
              </ul>
            </div>
            <button
              type="button"
              onClick={() => setMostrarAvisoImpreso(false)}
              className="w-full py-3 rounded-lg bg-[#8f0404] hover:bg-[#730303] text-white text-base font-bold"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
