'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import axios from 'axios';

interface DatosFirmaPublica {
  estado: 'PENDIENTE' | 'FIRMADO' | 'EXPIRADO' | 'ANULADO';
  nombreCompleto: string;
  cip: string;
  dni: string;
  capitulo: string;
  expiresAt: string;
  firmadoAt: string | null;
  kitDescripcion: string;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api';

export default function FirmarDistintivoPublicoPage() {
  const params = useParams();
  const token = String(params?.token || '');

  const [datos, setDatos] = useState<DatosFirmaPublica | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [firmadoOk, setFirmadoOk] = useState(false);
  const [tieneTrazos, setTieneTrazos] = useState(false);
  const [intentosFirma, setIntentosFirma] = useState<{ id: number; dataUrl: string }[]>([]);
  const [firmaSeleccionadaId, setFirmaSeleccionadaId] = useState<number | null>(null);
  const nextIntentoIdRef = useRef(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dibujandoRef = useRef(false);
  const puntosRef = useRef<{ x: number; y: number }[]>([]);

  useEffect(() => {
    if (!token) {
      setError('Enlace de firma inválido.');
      setLoading(false);
      return;
    }
    let mounted = true;
    axios
      .get(`${API_BASE}/distintivo/firma-publica/${encodeURIComponent(token)}`)
      .then((res) => {
        if (!mounted) return;
        const d: DatosFirmaPublica = res.data?.data;
        setDatos(d);
        if (d?.estado === 'FIRMADO') setFirmadoOk(true);
      })
      .catch((err: any) => {
        if (mounted) {
          setError(
            err.response?.data?.message ||
              'El enlace de firma no es válido o ya expiró. Solicite uno nuevo al operador.',
          );
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [token]);

  // Inicializar canvas con fondo blanco limpio
  useEffect(() => {
    if (loading || !datos || datos.estado !== 'PENDIENTE' || firmadoOk) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }, [loading, datos, firmadoOk]);

  const obtenerPosicion = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dibujandoRef.current = true;
    const pt = obtenerPosicion(e);
    puntosRef.current = [pt];
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.6, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();
      setTieneTrazos(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujandoRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = obtenerPosicion(e);
    const pts = puntosRef.current;
    pts.push(pt);

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length >= 3) {
      const p0 = pts[pts.length - 3];
      const p1 = pts[pts.length - 2];
      const p2 = pts[pts.length - 1];
      const mid1 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
      const mid2 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      ctx.beginPath();
      ctx.moveTo(mid1.x, mid1.y);
      ctx.quadraticCurveTo(p1.x, p1.y, mid2.x, mid2.y);
      ctx.stroke();
    } else if (pts.length === 2) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      ctx.lineTo(pts[1].x, pts[1].y);
      ctx.stroke();
    }
    setTieneTrazos(true);
  };

  const handlePointerUp = () => {
    if (dibujandoRef.current && puntosRef.current.length >= 2) {
      const ctx = canvasRef.current?.getContext('2d');
      const pts = puntosRef.current;
      if (ctx) {
        const last = pts[pts.length - 1];
        const prev = pts[pts.length - 2];
        const mid = { x: (prev.x + last.x) / 2, y: (prev.y + last.y) / 2 };
        ctx.beginPath();
        ctx.moveTo(mid.x, mid.y);
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
    }
    dibujandoRef.current = false;
    puntosRef.current = [];
  };

  const limpiarFirma = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    setTieneTrazos(false);
    setError(null);
  };

  const guardarIntentoEnHistorial = () => {
    if (!tieneTrazos || !canvasRef.current) return;
    if (intentosFirma.length >= 3) {
      setError('Ya guardó 3 firmas en el historial. Elimine una para agregar otra o seleccione la mejor.');
      return;
    }
    const dataUrl = canvasRef.current.toDataURL('image/png');
    const nuevoId = nextIntentoIdRef.current++;
    setIntentosFirma((prev) => [...prev, { id: nuevoId, dataUrl }]);
    setFirmaSeleccionadaId(nuevoId);
    limpiarFirma();
  };

  const eliminarIntento = (id: number) => {
    setIntentosFirma((prev) => {
      const filtrados = prev.filter((item) => item.id !== id);
      if (firmaSeleccionadaId === id) {
        setFirmaSeleccionadaId(filtrados.length > 0 ? filtrados[filtrados.length - 1].id : null);
      }
      return filtrados;
    });
    setError(null);
  };

  const firmaSeleccionadaObj = intentosFirma.find((i) => i.id === firmaSeleccionadaId) || null;
  const indiceSeleccionada = firmaSeleccionadaObj
    ? intentosFirma.findIndex((i) => i.id === firmaSeleccionadaObj.id) + 1
    : null;

  const handleEnviarFirma = async () => {
    const dataUrlFinal =
      firmaSeleccionadaObj?.dataUrl ||
      (tieneTrazos && canvasRef.current ? canvasRef.current.toDataURL('image/png') : null);

    if (!dataUrlFinal) {
      setError('Por favor trace su firma o seleccione una del historial antes de confirmar.');
      return;
    }

    setEnviando(true);
    setError(null);
    try {
      await axios.post(`${API_BASE}/distintivo/firma-publica/${encodeURIComponent(token)}`, {
        firmaBase64: dataUrlFinal,
      });
      setFirmadoOk(true);
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
          'No se pudo guardar la firma. Verifique si el enlace aún está vigente.',
      );
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="bg-[#8f0404] text-white px-4 py-4 shadow">
        <div className="max-w-lg mx-auto">
          <p className="text-[11px] uppercase tracking-wider text-rose-200 font-semibold">
            Colegio de Ingenieros del Perú — CD Cusco
          </p>
          <h1 className="text-lg font-bold mt-0.5">Firma de Recepción de Distintivo</h1>
        </div>
      </header>

      <main className="flex-1 px-4 py-6">
        <div className="max-w-lg mx-auto space-y-4">
          {loading ? (
            <div className="bg-white border border-[#E2E8F0] rounded-lg p-6 text-center text-sm text-[#64748B]">
              Validando enlace seguro de firma...
            </div>
          ) : error && !datos ? (
            <div className="bg-white border border-red-200 rounded-lg p-6 space-y-2">
              <h2 className="text-base font-bold text-[#DC2626]">Enlace no disponible</h2>
              <p className="text-sm text-[#1E293B]">{error}</p>
            </div>
          ) : firmadoOk ? (
            <div className="bg-white border border-green-300 rounded-lg p-6 space-y-3 text-center">
              <div className="w-12 h-12 rounded-full bg-green-100 text-[#16A34A] flex items-center justify-center mx-auto font-bold text-xl">
                ✓
              </div>
              <h2 className="text-lg font-bold text-[#16A34A]">¡Firma registrada con éxito!</h2>
              <p className="text-sm text-[#1E293B]">
                Gracias, <strong>{datos?.nombreCompleto}</strong> (CIP{' '}
                <strong className="font-mono">{datos?.cip}</strong>).
              </p>
              <p className="text-xs text-[#64748B]">
                Su firma fue recibida de forma segura. Indique al operador de ventanilla que ya completó su firma para finalizar la entrega de su distintivo institucional.
              </p>
            </div>
          ) : (
            datos && (
              <div className="bg-white border border-[#E2E8F0] rounded-lg p-5 space-y-4 shadow-sm">
                <div className="border-b border-[#E2E8F0] pb-3 space-y-1">
                  <p className="text-xs text-[#64748B] uppercase font-semibold">
                    Datos del Colegiado
                  </p>
                  <p className="text-base font-bold text-[#1E293B]">{datos.nombreCompleto}</p>
                  <div className="flex flex-wrap gap-3 text-xs text-[#64748B]">
                    <span>
                      CIP: <strong className="font-mono text-[#1E293B]">{datos.cip}</strong>
                    </span>
                    <span>
                      DNI: <strong className="font-mono text-[#1E293B]">{datos.dni}</strong>
                    </span>
                  </div>
                  {datos.capitulo && (
                    <p className="text-xs text-[#64748B]">Capítulo: {datos.capitulo}</p>
                  )}
                </div>

                <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs text-[#1E293B]">
                  <strong>Conformidad de recepción:</strong> Declaro recibir conforme mi Distintivo Institucional ({datos.kitDescripcion}).
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#DC2626] font-medium"
                  >
                    {error}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[#1E293B]">
                      Firme hasta 3 veces y elija la más parecida a su DNI:
                    </label>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!tieneTrazos || intentosFirma.length >= 3}
                        onClick={guardarIntentoEnHistorial}
                        className="px-2.5 py-1 rounded bg-[#1E293B] text-white text-xs font-semibold hover:bg-slate-700 disabled:opacity-40 shrink-0"
                      >
                        Guardar intento ({intentosFirma.length}/3)
                      </button>
                      <button
                        type="button"
                        onClick={limpiarFirma}
                        className="px-2.5 py-1 rounded border border-[#8f0404] text-xs font-semibold text-[#8f0404] hover:bg-rose-50 shrink-0"
                      >
                        Limpiar
                      </button>
                    </div>
                  </div>
                  <div className="relative border-2 border-dashed border-[#CBD5E1] rounded-lg overflow-hidden bg-white">
                    <canvas
                      ref={canvasRef}
                      width={900}
                      height={380}
                      style={{ touchAction: 'none' }}
                      onPointerDown={handlePointerDown}
                      onPointerMove={handlePointerMove}
                      onPointerUp={handlePointerUp}
                      onPointerCancel={handlePointerUp}
                      className="w-full h-56 block cursor-crosshair bg-white"
                    />
                    <div className="pointer-events-none absolute inset-x-8 bottom-10 border-b border-slate-300" />
                    <span className="pointer-events-none absolute left-8 bottom-4 text-[10px] text-slate-400">
                      Firme sobre la línea y presione &quot;Guardar intento&quot; para comparar hasta 3 firmas
                    </span>
                  </div>

                  {/* Historial de hasta 3 intentos para elegir la mejor firma */}
                  <div className="pt-2 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#1E293B]">
                        Historial de Firmas ({intentosFirma.length}/3) — Seleccione la mejor:
                      </span>
                      {indiceSeleccionada && (
                        <span className="text-[11px] font-semibold text-[#16A34A]">
                          Elegida: Firma #{indiceSeleccionada}
                        </span>
                      )}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {[0, 1, 2].map((slotIdx) => {
                        const intento = intentosFirma[slotIdx];
                        if (!intento) {
                          return (
                            <div
                              key={slotIdx}
                              className="h-24 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] flex flex-col items-center justify-center text-[11px] text-[#64748B] px-2 text-center"
                            >
                              <span className="font-semibold">Firma #{slotIdx + 1}</span>
                              <span className="text-[10px]">Vacía</span>
                            </div>
                          );
                        }
                        const seleccionada = firmaSeleccionadaId === intento.id;
                        return (
                          <div
                            key={intento.id}
                            onClick={() => setFirmaSeleccionadaId(intento.id)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setFirmaSeleccionadaId(intento.id);
                              }
                            }}
                            className={`relative h-24 rounded-lg border-2 bg-white p-1.5 cursor-pointer transition-colors flex flex-col justify-between ${
                              seleccionada
                                ? 'border-[#8f0404] ring-1 ring-[#8f0404]'
                                : 'border-[#E2E8F0] hover:border-[#64748B]'
                            }`}
                          >
                            <div className="flex items-center justify-between text-[10px]">
                              <span
                                className={`font-bold ${
                                  seleccionada ? 'text-[#8f0404]' : 'text-[#64748B]'
                                }`}
                              >
                                Firma #{slotIdx + 1} {seleccionada ? '✓' : ''}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  eliminarIntento(intento.id);
                                }}
                                className="text-[#DC2626] hover:underline font-semibold px-1"
                                title="Quitar intento"
                              >
                                ×
                              </button>
                            </div>
                            <img
                              src={intento.dataUrl}
                              alt={`Intento de firma ${slotIdx + 1}`}
                              className="w-full h-14 object-contain"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <p className="text-[11px] text-[#64748B]">
                    Enlace de un solo uso • Válido hasta{' '}
                    {new Date(datos.expiresAt).toLocaleTimeString('es-PE', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={enviando || (!firmaSeleccionadaObj && !tieneTrazos)}
                  onClick={handleEnviarFirma}
                  className="w-full py-3 px-4 rounded-lg bg-[#8f0404] hover:bg-[#730202] text-white font-semibold text-sm disabled:opacity-50 transition-colors"
                >
                  {enviando
                    ? 'Registrando firma...'
                    : indiceSeleccionada
                      ? `Confirmar y Enviar Firma (#${indiceSeleccionada})`
                      : 'Confirmar y Enviar Firma'}
                </button>
              </div>
            )
          )}
        </div>
      </main>
    </div>
  );
}
