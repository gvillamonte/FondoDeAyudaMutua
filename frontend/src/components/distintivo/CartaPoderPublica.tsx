'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import axios from 'axios';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api';

interface ColegiadoEnlaceInfo {
  colegiadoId: string;
  cip: string;
  dni: string;
  nombreCompleto: string;
  capitulo: string;
}

interface ResultadoPreregistro {
  autorizacionId: number;
  codigoVerificacion: string;
  urlVerificacion: string;
  estado: string;
  terceroDni: string;
  terceroNombreCompleto: string;
  aceptaAutorizacionTercero: boolean;
}

export function CartaPoderPublica() {
  const searchParams = useSearchParams();
  const tokenParam = searchParams.get('token') || '';

  // Búsqueda directa por N° CIP y DNI (sin validación por correo)
  const [cip, setCip] = useState('');
  const [dni, setDni] = useState('');
  const [buscando, setBuscando] = useState(false);

  // Paso 2: Validar token del correo y subir documentos + garantía
  const [validandoToken, setValidandoToken] = useState(false);
  const [colegiadoInfo, setColegiadoInfo] = useState<ColegiadoEnlaceInfo | null>(null);
  const [expiraTokenAt, setExpiraTokenAt] = useState<string | null>(null);

  const [terceroDni, setTerceroDni] = useState('');
  const [terceroNombre, setTerceroNombre] = useState('');
  const [terceroParentesco, setTerceroParentesco] = useState('');
  const [terceroCelular, setTerceroCelular] = useState('');
  const [aceptaGarantia, setAceptaGarantia] = useState(false);

  const [cartaPoderFile, setCartaPoderFile] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [dniColegiadoFile, setDniColegiadoFile] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [dniTerceroFile, setDniTerceroFile] = useState<{ nombre: string; dataUri: string } | null>(null);

  const [guardando, setGuardando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoPreregistro | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!tokenParam) return;
    let mounted = true;
    setValidandoToken(true);
    setError(null);
    axios
      .get(`${API_BASE}/distintivo/publico/tercero/validar-enlace`, {
        params: { token: tokenParam },
      })
      .then((res) => {
        if (!mounted) return;
        const d = res.data?.data;
        setColegiadoInfo(d?.colegiado || null);
        setExpiraTokenAt(d?.expiresAt || null);
      })
      .catch((err: any) => {
        if (!mounted) return;
        const msg = err.response?.data?.message || err.response?.data?.error;
        setError(
          Array.isArray(msg)
            ? msg.join('. ')
            : msg || 'El enlace enviado a su correo es inválido o ya expiró.',
        );
      })
      .finally(() => {
        if (mounted) setValidandoToken(false);
      });
    return () => {
      mounted = false;
    };
  }, [tokenParam]);

  const leerArchivo = (
    file: File | null,
    setter: (v: { nombre: string; dataUri: string } | null) => void,
    etiqueta: string,
  ) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError(`El archivo de ${etiqueta} excede el límite de 10 MB.`);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      const rawDataUri = reader.result;

      // Comprimir imágenes pesadas de celular (JPG/PNG/WebP) para evitar cuelgues en la subida
      if (file.type.startsWith('image/') && file.size > 250 * 1024) {
        const img = new Image();
        img.onload = () => {
          const maxDim = 1400;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            if (width >= height) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            const compressed = canvas.toDataURL('image/jpeg', 0.78);
            setter({ nombre: file.name, dataUri: compressed });
            setError(null);
            return;
          }
          setter({ nombre: file.name, dataUri: rawDataUri });
          setError(null);
        };
        img.onerror = () => {
          setter({ nombre: file.name, dataUri: rawDataUri });
          setError(null);
        };
        img.src = rawDataUri;
        return;
      }

      if (file.size > 4.5 * 1024 * 1024) {
        setError(`El PDF de ${etiqueta} excede el límite de 4.5 MB.`);
        return;
      }
      setter({ nombre: file.name, dataUri: rawDataUri });
      setError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleBuscarColegiado = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (cip.trim().length < 3 || !/^\d{8,15}$/.test(dni.trim())) {
      setError('Ingrese su N° CIP y su DNI válido (8 a 15 dígitos).');
      return;
    }
    setBuscando(true);
    try {
      const res = await axios.post(`${API_BASE}/distintivo/publico/tercero/buscar-colegiado`, {
        cip: cip.trim(),
        dni: dni.trim(),
      });
      const d = res.data?.data;
      setColegiadoInfo(d?.colegiado || null);
      setExpiraTokenAt(d?.expiresAt || null);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.response?.data?.error;
      setError(
        Array.isArray(msg)
          ? msg.join('. ')
          : msg || 'No se pudo validar al colegiado con el CIP y DNI ingresados.',
      );
    } finally {
      setBuscando(false);
    }
  };

  const handleRegistrarPreregistro = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{8,15}$/.test(terceroDni.trim())) {
      setError('Ingrese el DNI válido de la persona que recogerá el distintivo.');
      return;
    }
    if (terceroNombre.trim().length < 4) {
      setError('Ingrese los nombres y apellidos completos de quien recogerá.');
      return;
    }
    if (!aceptaGarantia) {
      setError(
        'Debe marcar la casilla de garantía aceptando expresamente que el tercero recoja su distintivo.',
      );
      return;
    }
    if (!cartaPoderFile || !dniColegiadoFile || !dniTerceroFile) {
      setError(
        'Debe subir los 3 documentos obligatorios: Carta Poder, copia de DNI del colegiado y copia de DNI de quien recoge.',
      );
      return;
    }

    setGuardando(true);
    try {
      const res = await axios.post(
        `${API_BASE}/distintivo/publico/tercero/registrar`,
        {
          ...(tokenParam
            ? { token: tokenParam }
            : {
                cip: colegiadoInfo?.cip || cip.trim(),
                dni: colegiadoInfo?.dni || dni.trim(),
              }),
          terceroDni: terceroDni.trim(),
          terceroNombreCompleto: terceroNombre.trim(),
          terceroParentesco: terceroParentesco.trim() || undefined,
          terceroCelular: terceroCelular.trim() || undefined,
          aceptaAutorizacionTercero: true,
          cartaPoderBase64: cartaPoderFile.dataUri,
          cartaPoderNombre: cartaPoderFile.nombre,
          dniColegiadoBase64: dniColegiadoFile.dataUri,
          dniColegiadoNombre: dniColegiadoFile.nombre,
          dniTerceroBase64: dniTerceroFile.dataUri,
          dniTerceroNombre: dniTerceroFile.nombre,
        },
        { timeout: 45000 },
      );
      setResultado(res.data?.data);
    } catch (err: any) {
      const msg = err.response?.data?.message || err.response?.data?.error;
      setError(
        Array.isArray(msg)
          ? msg.join('. ')
          : msg || 'No se pudo registrar la autorización y los documentos.',
      );
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-[#8f0404] text-white px-4 py-4 shadow">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-rose-200 font-semibold">
              Colegio de Ingenieros del Perú — Consejo Departamental Cusco
            </p>
            <h1 className="text-lg font-bold mt-0.5">
              Autorización y Subida de Documentos para Tercero (Carta Poder)
            </h1>
          </div>
          <Link
            href="/verificar-distintivo"
            className="text-xs px-3 py-1.5 rounded bg-white/10 hover:bg-white/20 text-white font-semibold"
          >
            Consultar por Código
          </Link>
        </div>
      </header>

      <main className="flex-1 px-4 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] font-medium"
            >
              {error}
            </div>
          )}

          {validandoToken ? (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 text-center text-sm text-[#64748B]">
              Validando enlace de autorización...
            </div>
          ) : !colegiadoInfo ? (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 shadow-sm space-y-4">
              <div className="border-b border-[#E2E8F0] pb-3">
                <h2 className="text-base font-bold text-[#1E293B]">
                  Paso 1: Buscar Colegiado por N° CIP y DNI
                </h2>
                <p className="text-xs text-[#64748B] mt-1">
                  Ingrese el N° CIP y DNI del colegiado titular para registrar directamente los datos de quien recoge y subir los 3 documentos (Carta Poder y copias de DNI).
                </p>
              </div>

              <form onSubmit={handleBuscarColegiado} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="pub-cip" className="block text-xs font-semibold text-[#1E293B] mb-1">
                      N° de Colegiatura (CIP) *
                    </label>
                    <input
                      id="pub-cip"
                      type="text"
                      value={cip}
                      onChange={(e) => setCip(e.target.value)}
                      placeholder="Ingrese su N° CIP"
                      className="w-full px-3 py-2 border border-[#CBD5E1] rounded text-sm font-mono"
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor="pub-dni" className="block text-xs font-semibold text-[#1E293B] mb-1">
                      DNI del Colegiado Titular *
                    </label>
                    <input
                      id="pub-dni"
                      type="text"
                      value={dni}
                      onChange={(e) => setDni(e.target.value.replace(/\D/g, '').slice(0, 15))}
                      placeholder="Ingrese su DNI (8 dígitos)"
                      className="w-full px-3 py-2 border border-[#CBD5E1] rounded text-sm font-mono"
                      required
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={buscando}
                  className="px-5 py-2.5 rounded bg-[#8f0404] hover:bg-[#730303] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {buscando ? 'Buscando colegiado...' : 'Buscar Colegiado y Continuar'}
                </button>
              </form>
            </div>
          ) : resultado ? (
            <div className="bg-white border border-green-300 rounded-lg p-6 shadow-sm space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-green-100 text-[#16A34A] flex items-center justify-center font-bold text-lg">
                  ✓
                </div>
                <div>
                  <h2 className="text-base font-bold text-[#16A34A]">
                    Autorización y documentos registrados correctamente
                  </h2>
                  <p className="text-xs text-[#64748B]">
                    Código de verificación: <strong className="font-mono text-[#1E293B]">{resultado.codigoVerificacion}</strong>
                  </p>
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#1E293B] space-y-1">
                <p>
                  <strong>Tercero autorizado:</strong> {resultado.terceroNombreCompleto} (DNI{' '}
                  <span className="font-mono">{resultado.terceroDni}</span>)
                </p>
                <p>
                  Cuando el tercero se acerque a ventanilla con su DNI físico, el operador encontrará sus 3 documentos ya cargados automáticamente en el sistema.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={resultado.urlVerificacion}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-4 py-2 rounded bg-[#8f0404] text-white text-xs font-semibold hover:bg-[#730303]"
                >
                  Ver y Visualizar Documentos Subidos
                </a>
              </div>
            </div>
          ) : (
            colegiadoInfo && (
              <form
                onSubmit={handleRegistrarPreregistro}
                className="bg-white border border-[#E2E8F0] rounded-lg p-6 shadow-sm space-y-5"
              >
                <div className="border-b border-[#E2E8F0] pb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-[11px] uppercase font-bold text-[#64748B]">
                      Colegiado Titular Validado
                    </span>
                    <h2 className="text-base font-bold text-[#1E293B]">
                      {colegiadoInfo.nombreCompleto}
                    </h2>
                    <p className="text-xs text-[#64748B]">
                      CIP: <strong className="font-mono text-[#1E293B]">{colegiadoInfo.cip}</strong> • DNI:{' '}
                      <strong className="font-mono text-[#1E293B]">{colegiadoInfo.dni}</strong>
                      {colegiadoInfo.capitulo ? ` • ${colegiadoInfo.capitulo}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {expiraTokenAt && (
                      <span className="text-[11px] px-2.5 py-1 rounded bg-slate-100 border border-[#E2E8F0] text-[#64748B]">
                        Vigente hasta{' '}
                        {new Date(expiraTokenAt).toLocaleTimeString('es-PE', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                    {!tokenParam && (
                      <button
                        type="button"
                        onClick={() => {
                          setColegiadoInfo(null);
                          setError(null);
                        }}
                        className="text-xs px-2.5 py-1 rounded border border-[#CBD5E1] text-[#1E293B] hover:bg-slate-50 font-semibold"
                      >
                        Cambiar colegiado
                      </button>
                    )}
                  </div>
                </div>

                {/* Datos de quien recogerá */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#8f0404]">
                    1. Datos de la persona autorizada (Quien recoge)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                        DNI de quien recoge *
                      </label>
                      <input
                        type="text"
                        value={terceroDni}
                        onChange={(e) => setTerceroDni(e.target.value.replace(/\D/g, '').slice(0, 15))}
                        placeholder="8 dígitos"
                        className="w-full px-3 py-2 border border-[#CBD5E1] rounded text-sm font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                        Nombres y Apellidos completos *
                      </label>
                      <input
                        type="text"
                        value={terceroNombre}
                        onChange={(e) => setTerceroNombre(e.target.value)}
                        placeholder="Nombre completo según DNI"
                        className="w-full px-3 py-2 border border-[#CBD5E1] rounded text-sm"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                        Parentesco / Vínculo
                      </label>
                      <input
                        type="text"
                        value={terceroParentesco}
                        onChange={(e) => setTerceroParentesco(e.target.value)}
                        placeholder="Ej: Esposa, Hijo, Compañero..."
                        className="w-full px-3 py-2 border border-[#CBD5E1] rounded text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1E293B] mb-1">
                        Celular de quien recoge
                      </label>
                      <input
                        type="text"
                        value={terceroCelular}
                        onChange={(e) => setTerceroCelular(e.target.value.replace(/\D/g, '').slice(0, 15))}
                        placeholder="9 dígitos"
                        className="w-full px-3 py-2 border border-[#CBD5E1] rounded text-sm font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Subida de los 3 documentos */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#8f0404]">
                    2. Subir los 3 documentos obligatorios (PDF o Imagen)
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {[
                      {
                        key: 'carta',
                        label: '1. Carta Poder *',
                        file: cartaPoderFile,
                        setter: setCartaPoderFile,
                      },
                      {
                        key: 'dniCol',
                        label: '2. Copia DNI del Colegiado *',
                        file: dniColegiadoFile,
                        setter: setDniColegiadoFile,
                      },
                      {
                        key: 'dniTer',
                        label: '3. Copia DNI Quien Recoge *',
                        file: dniTerceroFile,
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
                        className="block p-3.5 rounded-lg border-2 border-dashed border-[#CBD5E1] hover:border-[#8f0404] bg-[#F8FAFC] cursor-pointer space-y-1.5"
                      >
                        <span className="text-xs font-bold text-[#1E293B] block">{item.label}</span>
                        <span className="text-[11px] text-[#64748B] block">
                          Toque aquí o arrastre el archivo
                        </span>
                        <input
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/webp"
                          onChange={(e) =>
                            leerArchivo(e.target.files?.[0] || null, item.setter, item.label)
                          }
                          className="sr-only"
                        />
                        {item.file && (
                          <span className="inline-block text-[11px] font-semibold text-[#16A34A] truncate max-w-full">
                            ✓ {item.file.nombre}
                          </span>
                        )}
                      </label>
                    ))}
                  </div>
                </div>

                {/* Apartado obligatorio de Garantía y Aceptación */}
                <div className="p-4 rounded-lg bg-[#F5F5F5] border-l-4 border-[#8f0404] space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#8f0404]">
                    3. Garantía y Aceptación Expresa de Entrega a Tercero *
                  </h3>
                  <p className="text-xs text-[#1E293B] leading-relaxed">
                    En mi calidad de colegiado titular, garantizo la autenticidad de la Carta Poder y copias de DNI adjuntas, y autorizo expresamente al Colegio de Ingenieros del Perú — Consejo Departamental Cusco a entregar mi Distintivo Institucional a la persona indicada, asumiendo plena responsabilidad por su recepción.
                  </p>
                  <label className="flex items-start gap-2.5 cursor-pointer text-xs font-semibold text-[#1E293B] pt-1">
                    <input
                      type="checkbox"
                      checked={aceptaGarantia}
                      onChange={(e) => setAceptaGarantia(e.target.checked)}
                      className="mt-0.5 rounded border-[#CBD5E1] text-[#8f0404] focus:ring-[#8f0404]"
                      required
                    />
                    <span>
                      Garantizo y acepto expresamente que el tercero indicado recoja mi Distintivo Institucional en mi representación.
                    </span>
                  </label>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={guardando}
                    className="px-6 py-2.5 rounded bg-[#8f0404] hover:bg-[#730303] text-white text-sm font-semibold disabled:opacity-50"
                  >
                    {guardando
                      ? 'Guardando autorización y documentos...'
                      : 'Confirmar Autorización y Subir Documentos'}
                  </button>
                </div>
              </form>
            )
          )}
        </div>
      </main>
    </div>
  );
}
