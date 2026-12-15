'use client';

import { useEffect, useState, useMemo, useRef } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import {
  IngresoAdjuntoMeta,
  IngresoDetalle,
  IngresosCatalogos,
  ProductoDetalle,
  ProductoListItem,
  TipoDocumentoIngreso,
} from '@/types/almacen';

const TIPOS_DOC_OPCIONES: { value: TipoDocumentoIngreso; label: string }[] = [
  { value: 'FACTURA', label: 'Factura' },
  { value: 'BOLETA', label: 'Boleta de Venta' },
  { value: 'GUIA_REMISION', label: 'Guía de Remisión' },
  { value: 'ORDEN_COMPRA', label: 'Orden de Compra' },
  { value: 'RECIBO', label: 'Recibo / Comprobante' },
  { value: 'NOTA_CREDITO', label: 'Nota de Crédito' },
  { value: 'OTRO', label: 'Otro documento / Referencia' },
];

const MIME_PERMITIDOS = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

interface LineaFormState {
  tempId: string;
  productoId: number;
  unidadMedidaId: number;
  cantidad: string;
  costoUnitario: string;
  lote: string;
  numeroSerie: string;
  fechaVencimiento: string;
  observacion: string;
  mostrarExtra: boolean;
}

interface AdjuntoPendiente {
  tempId: string;
  nombreArchivo: string;
  mimeType: string;
  tamanoBytes: number;
  contenidoBase64: string;
  descripcion: string;
}

export interface IngresoSubmitPayload {
  almacenId: number;
  fechaRecepcion?: string;
  recibidoPor?: string;
  tipoIngresoId: number;
  origenIngresoId?: number;
  entidadOrigen?: string;
  entidadDocumento?: string;
  tipoDocumento?: TipoDocumentoIngreso;
  numeroDocumento?: string;
  llegoDocumento?: boolean;
  motivoSinDocumento?: string;
  observaciones?: string;
  detalles: {
    productoId: number;
    unidadMedidaId: number;
    cantidad: number;
    costoUnitario?: number;
    lote?: string;
    numeroSerie?: string;
    fechaVencimiento?: string;
    observacion?: string;
  }[];
  adjuntos?: {
    nombreArchivo: string;
    mimeType: string;
    contenidoBase64: string;
    descripcion?: string;
  }[];
  confirmarInmediatamente?: boolean;
}

interface IngresoFormProps {
  modo: 'crear' | 'editar';
  ingresoInicial?: IngresoDetalle | null;
  onSubmit: (payload: IngresoSubmitPayload) => Promise<void>;
  guardando: boolean;
  errorExterno?: string | null;
}

function toDatetimeLocalValue(dateLike?: string | Date | null): string {
  const d = dateLike ? new Date(dateLike) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function IngresoForm({
  modo,
  ingresoInicial,
  onSubmit,
  guardando,
  errorExterno,
}: IngresoFormProps) {
  const [catalogos, setCatalogos] = useState<IngresosCatalogos>({
    almacenes: [],
    tiposIngreso: [],
    origenesIngreso: [],
    usuarios: [],
  });
  const [productos, setProductos] = useState<ProductoListItem[]>([]);
  const [detallesProductoCache, setDetallesProductoCache] = useState<Record<number, ProductoDetalle>>({});
  const [loadingCatalogos, setLoadingCatalogos] = useState(true);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  // Cabecera
  const [almacenId, setAlmacenId] = useState<number>(0);
  const [fechaRecepcion, setFechaRecepcion] = useState<string>(() => toDatetimeLocalValue(new Date()));
  const [recibidoPor, setRecibidoPor] = useState<string>('');
  const [tipoIngresoId, setTipoIngresoId] = useState<number>(0);
  const [origenIngresoId, setOrigenIngresoId] = useState<number>(0);
  const [entidadOrigen, setEntidadOrigen] = useState<string>('');
  const [entidadDocumento, setEntidadDocumento] = useState<string>('');
  const [llegoDocumento, setLlegoDocumento] = useState<boolean>(true);
  const [tipoDocumento, setTipoDocumento] = useState<TipoDocumentoIngreso | ''>('FACTURA');
  const [numeroDocumento, setNumeroDocumento] = useState<string>('');
  const [motivoSinDocumento, setMotivoSinDocumento] = useState<string>('');
  const [observaciones, setObservaciones] = useState<string>('');

  // Detalle de productos
  const [lineas, setLineas] = useState<LineaFormState[]>([]);

  // Adjuntos
  const [adjuntosPendientes, setAdjuntosPendientes] = useState<AdjuntoPendiente[]>([]);
  const [adjuntosExistentes, setAdjuntosExistentes] = useState<IngresoAdjuntoMeta[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Cargar catálogos y productos activos
  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.get('/almacen/ingresos/catalogos'),
      api.get('/almacen/productos', { params: { estado: 'ACTIVO', usaStock: 'SI', page: 1, limit: 100 } }),
    ])
      .then(([resCat, resProd]) => {
        if (!mounted) return;
        const cat: IngresosCatalogos = resCat.data?.data || {
          almacenes: [],
          tiposIngreso: [],
          origenesIngreso: [],
          usuarios: [],
        };
        const prods: ProductoListItem[] = resProd.data?.data?.items || [];
        setCatalogos(cat);
        setProductos(prods);

        if (modo === 'editar' && ingresoInicial) {
          setAlmacenId(ingresoInicial.almacenId);
          setFechaRecepcion(toDatetimeLocalValue(ingresoInicial.fechaRecepcion));
          setRecibidoPor(ingresoInicial.recibidoPor || '');
          setTipoIngresoId(ingresoInicial.tipoIngresoId);
          setOrigenIngresoId(ingresoInicial.origenIngresoId);
          setEntidadOrigen(ingresoInicial.entidadOrigen || '');
          setEntidadDocumento(ingresoInicial.entidadDocumento || '');
          setLlegoDocumento(ingresoInicial.llegoDocumento);
          setTipoDocumento(ingresoInicial.tipoDocumento || '');
          setNumeroDocumento(ingresoInicial.numeroDocumento || '');
          setMotivoSinDocumento(ingresoInicial.motivoSinDocumento || '');
          setObservaciones(ingresoInicial.observaciones || '');
          setAdjuntosExistentes(ingresoInicial.adjuntos || []);
          setLineas(
            ingresoInicial.detalles.map((d, idx) => ({
              tempId: `edit-${d.id}-${idx}`,
              productoId: d.productoId,
              unidadMedidaId: d.unidadMedidaId,
              cantidad: String(d.cantidad),
              costoUnitario: d.costoUnitario !== null ? String(d.costoUnitario) : '',
              lote: d.lote || '',
              numeroSerie: d.numeroSerie || '',
              fechaVencimiento: d.fechaVencimiento || '',
              observacion: d.observacion || '',
              mostrarExtra: Boolean(d.lote || d.numeroSerie || d.fechaVencimiento || d.observacion),
            })),
          );
        } else {
          if (cat.almacenes[0]) setAlmacenId(cat.almacenes[0].id);
          if (cat.tiposIngreso[0]) setTipoIngresoId(cat.tiposIngreso[0].id);
          if (cat.origenesIngreso[0]) setOrigenIngresoId(cat.origenesIngreso[0].id);

          try {
            const stored = localStorage.getItem('user');
            if (stored) {
              const u = JSON.parse(stored);
              const matched = cat.usuarios.find(
                (x) =>
                  String(x.id) === String(u.id) ||
                  String(x.username || '').toUpperCase() === String(u.username || '').toUpperCase(),
              );
              if (matched) setRecibidoPor(matched.id);
              else if (cat.usuarios[0]) setRecibidoPor(cat.usuarios[0].id);
            } else if (cat.usuarios[0]) {
              setRecibidoPor(cat.usuarios[0].id);
            }
          } catch {
            if (cat.usuarios[0]) setRecibidoPor(cat.usuarios[0].id);
          }

          if (prods[0]) {
            setLineas([
              {
                tempId: `row-${Date.now()}`,
                productoId: prods[0].id,
                unidadMedidaId: prods[0].unidadBaseId,
                cantidad: '1',
                costoUnitario: '',
                lote: '',
                numeroSerie: '',
                fechaVencimiento: '',
                observacion: '',
                mostrarExtra: false,
              },
            ]);
          }
        }
      })
      .catch((err: any) => {
        if (mounted) {
          setErrorLocal(err.response?.data?.message || 'Error al cargar catálogos de ingresos.');
        }
      })
      .finally(() => {
        if (mounted) setLoadingCatalogos(false);
      });

    return () => {
      mounted = false;
    };
  }, [modo, ingresoInicial]);

  // Cargar detalle de unidades de cualquier producto presente en las líneas que no esté en caché
  useEffect(() => {
    const idsFaltantes = Array.from(
      new Set(lineas.map((l) => l.productoId).filter((id) => id > 0 && !detallesProductoCache[id])),
    );
    if (idsFaltantes.length === 0) return;

    let mounted = true;
    Promise.all(
      idsFaltantes.map((id) =>
        api
          .get(`/almacen/productos/${id}`)
          .then((res) => ({ id, data: res.data?.data as ProductoDetalle }))
          .catch(() => null),
      ),
    ).then((results) => {
      if (!mounted) return;
      const updates: Record<number, ProductoDetalle> = {};
      for (const r of results) {
        if (r && r.data) updates[r.id] = r.data;
      }
      if (Object.keys(updates).length > 0) {
        setDetallesProductoCache((prev) => ({ ...prev, ...updates }));
        setLineas((prev) =>
          prev.map((l) => {
            const det = updates[l.productoId];
            if (!det) return l;
            const tieneUm = det.unidades.some((u) => u.unidadMedidaId === l.unidadMedidaId);
            if (tieneUm) return l;
            const compra = det.unidades.find((u) => u.esUnidadCompra) || det.unidades[0];
            return { ...l, unidadMedidaId: compra?.unidadMedidaId || det.unidadBaseId };
          }),
        );
      }
    });

    return () => {
      mounted = false;
    };
  }, [lineas, detallesProductoCache]);

  const tipoSeleccionado = useMemo(
    () => catalogos.tiposIngreso.find((t) => t.id === tipoIngresoId) || null,
    [catalogos.tiposIngreso, tipoIngresoId],
  );

  const origenSeleccionado = useMemo(
    () => catalogos.origenesIngreso.find((o) => o.id === origenIngresoId) || null,
    [catalogos.origenesIngreso, origenIngresoId],
  );

  const esCompraRapida = tipoSeleccionado?.codigo === 'COMPRA_RAPIDA';

  const agregarLinea = () => {
    const prod = productos[0];
    if (!prod) return;
    const det = detallesProductoCache[prod.id];
    const umCompra = det?.unidades.find((u) => u.esUnidadCompra) || det?.unidades[0];
    setLineas((prev) => [
      ...prev,
      {
        tempId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        productoId: prod.id,
        unidadMedidaId: umCompra?.unidadMedidaId || prod.unidadBaseId,
        cantidad: '1',
        costoUnitario: '',
        lote: '',
        numeroSerie: '',
        fechaVencimiento: '',
        observacion: '',
        mostrarExtra: false,
      },
    ]);
  };

  const eliminarLinea = (tempId: string) => {
    setLineas((prev) => (prev.length > 1 ? prev.filter((l) => l.tempId !== tempId) : prev));
  };

  const actualizarLinea = (tempId: string, patch: Partial<LineaFormState>) => {
    setLineas((prev) =>
      prev.map((l) => {
        if (l.tempId !== tempId) return l;
        const next = { ...l, ...patch };
        if (patch.productoId && patch.productoId !== l.productoId) {
          const det = detallesProductoCache[patch.productoId];
          if (det) {
            const compra = det.unidades.find((u) => u.esUnidadCompra) || det.unidades[0];
            next.unidadMedidaId = compra?.unidadMedidaId || det.unidadBaseId;
          } else {
            const p = productos.find((x) => x.id === patch.productoId);
            next.unidadMedidaId = p?.unidadBaseId || 0;
          }
        }
        return next;
      }),
    );
  };

  const handleSeleccionarArchivos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setErrorLocal(null);

    if (adjuntosPendientes.length + files.length > 5) {
      setErrorLocal('Puede cargar como máximo 5 archivos nuevos a la vez.');
      e.target.value = '';
      return;
    }

    const nuevos: AdjuntoPendiente[] = [];
    for (const file of files) {
      const mime = (file.type || '').toLowerCase();
      if (!MIME_PERMITIDOS.has(mime)) {
        setErrorLocal(`El archivo "${file.name}" no tiene un formato permitido (use PDF, JPG, PNG o WEBP).`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setErrorLocal(`El archivo "${file.name}" supera el límite de 5 MB.`);
        continue;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(file);
      });

      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      nuevos.push({
        tempId: `adj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        nombreArchivo: file.name,
        mimeType: mime,
        tamanoBytes: file.size,
        contenidoBase64: base64,
        descripcion: '',
      });
    }

    if (nuevos.length > 0) {
      setAdjuntosPendientes((prev) => [...prev, ...nuevos]);
    }
    e.target.value = '';
  };

  const resumenTotales = useMemo(() => {
    let totalBase = 0;
    let totalCosto = 0;
    for (const l of lineas) {
      const cant = Number(l.cantidad);
      const det = detallesProductoCache[l.productoId];
      const um = det?.unidades.find((u) => u.unidadMedidaId === l.unidadMedidaId);
      const factor = um?.factorConversion ?? 1;
      if (Number.isFinite(cant) && cant > 0) {
        totalBase += cant * factor;
        const cu = Number(l.costoUnitario);
        if (l.costoUnitario.trim() !== '' && Number.isFinite(cu) && cu >= 0) {
          totalCosto += cant * cu;
        }
      }
    }
    return {
      totalLineas: lineas.length,
      totalBase: Number(totalBase.toFixed(4)),
      totalCosto: Number(totalCosto.toFixed(2)),
    };
  }, [lineas, detallesProductoCache]);

  const validarYEnviar = async (confirmarInmediatamente: boolean) => {
    setErrorLocal(null);

    if (!almacenId || !tipoIngresoId || (!esCompraRapida && !origenIngresoId)) {
      setErrorLocal(
        esCompraRapida
          ? 'Complete los campos obligatorios de cabecera (almacén y tipo de ingreso).'
          : 'Complete los campos obligatorios de cabecera (almacén, tipo de ingreso y origen).',
      );
      return;
    }

    if (lineas.length === 0) {
      setErrorLocal('Debe agregar al menos un producto al ingreso.');
      return;
    }

    const detallesPayload: IngresoSubmitPayload['detalles'] = [];
    for (let i = 0; i < lineas.length; i++) {
      const l = lineas[i];
      const cant = Number(l.cantidad);
      if (!l.productoId || !l.unidadMedidaId) {
        setErrorLocal(`Línea #${i + 1}: seleccione un producto y una unidad de medida válidos.`);
        return;
      }
      if (!Number.isFinite(cant) || cant <= 0) {
        setErrorLocal(`Línea #${i + 1}: la cantidad recibida debe ser mayor a cero.`);
        return;
      }
      let costoUnitario: number | undefined;
      if (l.costoUnitario.trim() !== '') {
        const cu = Number(l.costoUnitario);
        if (!Number.isFinite(cu) || cu < 0) {
          setErrorLocal(`Línea #${i + 1}: el costo unitario no puede ser negativo.`);
          return;
        }
        costoUnitario = cu;
      }
      detallesPayload.push({
        productoId: l.productoId,
        unidadMedidaId: l.unidadMedidaId,
        cantidad: cant,
        costoUnitario,
        lote: l.lote.trim() || undefined,
        numeroSerie: l.numeroSerie.trim() || undefined,
        fechaVencimiento: l.fechaVencimiento.trim() || undefined,
        observacion: l.observacion.trim() || undefined,
      });
    }

    if (esCompraRapida) {
      if (observaciones.trim().length < 3) {
        setErrorLocal('Para una compra rápida debe registrar una observación (mínimo 3 caracteres).');
        return;
      }

      const origenOtro =
        catalogos.origenesIngreso.find((o) => o.codigo === 'OTRO') ||
        catalogos.origenesIngreso.find((o) => !o.requiereEntidad) ||
        null;

      await onSubmit({
        almacenId,
        fechaRecepcion: fechaRecepcion ? new Date(fechaRecepcion).toISOString() : undefined,
        recibidoPor: recibidoPor || undefined,
        tipoIngresoId,
        origenIngresoId: origenOtro?.id || undefined,
        llegoDocumento: false,
        observaciones: observaciones.trim(),
        detalles: detallesPayload,
        confirmarInmediatamente: modo === 'crear' ? confirmarInmediatamente : undefined,
      });
      return;
    }

    const totalAdjuntos = adjuntosExistentes.length + adjuntosPendientes.length;

    if (!llegoDocumento && motivoSinDocumento.trim().length < 3) {
      setErrorLocal('Si el producto llegó sin documento, indique el motivo (mínimo 3 caracteres).');
      return;
    }

    if (confirmarInmediatamente) {
      if (tipoSeleccionado?.requiereDocumento) {
        if (!llegoDocumento) {
          setErrorLocal(
            `El tipo "${tipoSeleccionado.nombre}" exige documento de respaldo. Para ingresar sin documento, seleccione "Compra rápida" u "Otro ingreso".`,
          );
          return;
        }
        if (!numeroDocumento.trim() && totalAdjuntos === 0) {
          setErrorLocal(
            `El tipo "${tipoSeleccionado.nombre}" requiere indicar el número de documento/referencia o adjuntar un documento escaneado/foto.`,
          );
          return;
        }
      }
      if (origenSeleccionado?.requiereEntidad && entidadOrigen.trim().length < 2) {
        setErrorLocal(
          `Para el origen "${origenSeleccionado.nombre}" debe especificar el proveedor o entidad de origen.`,
        );
        return;
      }
    }

    await onSubmit({
      almacenId,
      fechaRecepcion: fechaRecepcion ? new Date(fechaRecepcion).toISOString() : undefined,
      recibidoPor: recibidoPor || undefined,
      tipoIngresoId,
      origenIngresoId,
      entidadOrigen: entidadOrigen.trim() || undefined,
      entidadDocumento: entidadDocumento.trim() || undefined,
      tipoDocumento: llegoDocumento && tipoDocumento ? (tipoDocumento as TipoDocumentoIngreso) : undefined,
      numeroDocumento: llegoDocumento ? numeroDocumento.trim() || undefined : undefined,
      llegoDocumento,
      motivoSinDocumento: !llegoDocumento ? motivoSinDocumento.trim() || undefined : undefined,
      observaciones: observaciones.trim() || undefined,
      detalles: detallesPayload,
      adjuntos:
        adjuntosPendientes.length > 0
          ? adjuntosPendientes.map((a) => ({
              nombreArchivo: a.nombreArchivo,
              mimeType: a.mimeType,
              contenidoBase64: a.contenidoBase64,
              descripcion: a.descripcion.trim() || undefined,
            }))
          : undefined,
      confirmarInmediatamente: modo === 'crear' ? confirmarInmediatamente : undefined,
    });
  };

  if (loadingCatalogos) {
    return <div className="card text-sm text-text-sec py-10 text-center">Cargando catálogos y productos...</div>;
  }

  const mensajeError = errorLocal || errorExterno;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        validarYEnviar(false);
      }}
      className="space-y-6"
    >
      {mensajeError && (
        <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
          {mensajeError}
        </div>
      )}

      {/* SECCIÓN 1: CABECERA DEL INGRESO */}
      <div className="card space-y-5">
        <div className="border-b border-border-main pb-2">
          <h2 className="text-base font-semibold text-text-main">
            {esCompraRapida ? '1. Datos de Recepción — Compra Rápida' : '1. Datos de Recepción y Origen'}
          </h2>
          <p className="text-xs text-text-sec">
            {esCompraRapida
              ? 'Indique el almacén, receptor y registre la observación correspondiente a la compra rápida.'
              : 'Indique en qué almacén se recibe, cómo llegó el producto, su procedencia y el respaldo documental.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-4">
            <label htmlFor="ing-almacen" className="label-field">
              Almacén de Destino <span className="text-error">*</span>
            </label>
            <select
              id="ing-almacen"
              value={almacenId}
              onChange={(e) => setAlmacenId(Number(e.target.value))}
              className="input-field bg-white"
              required
            >
              {catalogos.almacenes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.codigo} — {a.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="ing-fecha" className="label-field">
              Fecha y Hora de Recepción <span className="text-error">*</span>
            </label>
            <input
              id="ing-fecha"
              type="datetime-local"
              value={fechaRecepcion}
              onChange={(e) => setFechaRecepcion(e.target.value)}
              className="input-field"
              required
            />
          </div>

          <div className="md:col-span-4">
            <label htmlFor="ing-receptor" className="label-field">
              Usuario que Recibe <span className="text-error">*</span>
            </label>
            <select
              id="ing-receptor"
              value={recibidoPor}
              onChange={(e) => setRecibidoPor(e.target.value)}
              className="input-field bg-white"
              required
            >
              {catalogos.usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombreCompleto} ({u.rol})
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4">
            <label htmlFor="ing-tipo" className="label-field">
              Tipo de Ingreso <span className="text-error">*</span>
            </label>
            <select
              id="ing-tipo"
              value={tipoIngresoId}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                setTipoIngresoId(nextId);
                const nextTipo = catalogos.tiposIngreso.find((t) => t.id === nextId);
                if (nextTipo?.codigo === 'COMPRA_RAPIDA') {
                  setLlegoDocumento(false);
                  setAdjuntosPendientes([]);
                  const origenOtro =
                    catalogos.origenesIngreso.find((o) => o.codigo === 'OTRO') ||
                    catalogos.origenesIngreso.find((o) => !o.requiereEntidad);
                  if (origenOtro) setOrigenIngresoId(origenOtro.id);
                } else if (nextTipo?.requiereDocumento) {
                  setLlegoDocumento(true);
                }
              }}
              className="input-field bg-white"
              required
            >
              {catalogos.tiposIngreso.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </select>
            {tipoSeleccionado?.descripcion && (
              <p className="text-[11px] text-text-sec mt-1">{tipoSeleccionado.descripcion}</p>
            )}
          </div>

          {!esCompraRapida && (
            <>
              <div className="md:col-span-4">
                <label htmlFor="ing-origen" className="label-field">
                  Origen <span className="text-error">*</span>
                </label>
                <select
                  id="ing-origen"
                  value={origenIngresoId}
                  onChange={(e) => setOrigenIngresoId(Number(e.target.value))}
                  className="input-field bg-white"
                  required
                >
                  {catalogos.origenesIngreso.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.nombre}
                    </option>
                  ))}
                </select>
                {origenSeleccionado?.descripcion && (
                  <p className="text-[11px] text-text-sec mt-1">{origenSeleccionado.descripcion}</p>
                )}
              </div>

              <div className="md:col-span-4">
                <label className="label-field">
                  ¿Llegó con Documento de Respaldo? <span className="text-error">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  <button
                    type="button"
                    onClick={() => setLlegoDocumento(true)}
                    className={`py-2 px-3 rounded-lg text-sm font-semibold border transition-colors ${
                      llegoDocumento
                        ? 'bg-[#8f0404] text-white border-[#8f0404]'
                        : 'bg-white text-text-main border-border-main hover:bg-slate-50'
                    }`}
                  >
                    Sí, llegó documento
                  </button>
                  <button
                    type="button"
                    onClick={() => setLlegoDocumento(false)}
                    className={`py-2 px-3 rounded-lg text-sm font-semibold border transition-colors ${
                      !llegoDocumento
                        ? 'bg-[#D97706] text-white border-[#D97706]'
                        : 'bg-white text-text-main border-border-main hover:bg-slate-50'
                    }`}
                  >
                    No llegó documento
                  </button>
                </div>
              </div>

              <div className="md:col-span-8">
                <label htmlFor="ing-entidad" className="label-field">
                  Proveedor o Entidad de Origen{' '}
                  {origenSeleccionado?.requiereEntidad && <span className="text-error">*</span>}
                </label>
                <input
                  id="ing-entidad"
                  type="text"
                  maxLength={200}
                  value={entidadOrigen}
                  onChange={(e) => setEntidadOrigen(e.target.value)}
                  placeholder="Ej: Papelera Andina S.A.C., Ferretería Local, Sede Centro..."
                  className="input-field"
                />
              </div>

              <div className="md:col-span-4">
                <label htmlFor="ing-entidad-doc" className="label-field">
                  RUC / DNI (Opcional)
                </label>
                <input
                  id="ing-entidad-doc"
                  type="text"
                  maxLength={30}
                  value={entidadDocumento}
                  onChange={(e) => setEntidadDocumento(e.target.value)}
                  placeholder="Ej: 20601234567"
                  className="input-field"
                />
              </div>

              {llegoDocumento ? (
                <>
                  <div className="md:col-span-4">
                    <label htmlFor="ing-tipo-doc" className="label-field">
                      Tipo de Documento
                    </label>
                    <select
                      id="ing-tipo-doc"
                      value={tipoDocumento}
                      onChange={(e) => setTipoDocumento(e.target.value as TipoDocumentoIngreso | '')}
                      className="input-field bg-white"
                    >
                      <option value="">— Seleccionar —</option>
                      {TIPOS_DOC_OPCIONES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-8">
                    <label htmlFor="ing-num-doc" className="label-field">
                      Número de Documento, Guía, Factura, Orden de Compra o Referencia{' '}
                      {tipoSeleccionado?.requiereDocumento && <span className="text-error">*</span>}
                    </label>
                    <input
                      id="ing-num-doc"
                      type="text"
                      maxLength={100}
                      value={numeroDocumento}
                      onChange={(e) => setNumeroDocumento(e.target.value)}
                      placeholder="Ej: F001-0004582, GR-002-1190, OC-2026-045..."
                      className="input-field"
                    />
                    {tipoSeleccionado?.requiereDocumento && (
                      <p className="text-[11px] text-text-sec mt-1">
                        Para confirmar este tipo de ingreso se exige número de documento o al menos un archivo adjunto.
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div className="md:col-span-12">
                  <label htmlFor="ing-motivo-sin-doc" className="label-field">
                    Motivo por el cual ingresó sin documento <span className="text-error">*</span>
                  </label>
                  <input
                    id="ing-motivo-sin-doc"
                    type="text"
                    maxLength={500}
                    value={motivoSinDocumento}
                    onChange={(e) => setMotivoSinDocumento(e.target.value)}
                    placeholder="Ej: Compra rápida urgente por caja chica; proveedor entregará boleta al cierre del día..."
                    className="input-field"
                  />
                  {tipoSeleccionado?.requiereDocumento && (
                    <p className="text-xs text-warning font-medium mt-1">
                      Aviso: El tipo &quot;{tipoSeleccionado.nombre}&quot; exige documento para confirmar. Cambie el tipo a &quot;Compra rápida&quot; u &quot;Otro ingreso&quot; si no habrá comprobante.
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          <div className={esCompraRapida ? 'md:col-span-8' : 'md:col-span-12'}>
            <label htmlFor="ing-observaciones" className="label-field">
              {esCompraRapida ? (
                <>
                  Observación de Compra Rápida <span className="text-error">*</span>
                </>
              ) : (
                'Observaciones Generales'
              )}
            </label>
            <textarea
              id="ing-observaciones"
              rows={esCompraRapida ? 3 : 2}
              maxLength={1000}
              value={observaciones}
              onChange={(e) => setObservaciones(e.target.value)}
              required={esCompraRapida}
              placeholder={
                esCompraRapida
                  ? 'Registre la observación o detalle de la compra rápida (ej. Compra rápida de insumos en librería local por caja chica)...'
                  : 'Condiciones de entrega, transportista, conformidad de empaques o notas adicionales...'
              }
              className="input-field"
            />
          </div>
        </div>
      </div>

      {/* SECCIÓN 2: DETALLE DE PRODUCTOS */}
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
          <div>
            <h2 className="text-base font-semibold text-text-main">2. Detalle de Productos Recibidos</h2>
            <p className="text-xs text-text-sec">
              Agregue uno o más productos con su cantidad, unidad de medida, costo unitario y datos de lote/vencimiento si aplica.
            </p>
          </div>
          <button type="button" onClick={agregarLinea} className="btn-secondary text-xs">
            + Agregar Producto
          </button>
        </div>

        <div className="space-y-3">
          {lineas.map((linea, idx) => {
            const detProd = detallesProductoCache[linea.productoId];
            const umSel = detProd?.unidades.find((u) => u.unidadMedidaId === linea.unidadMedidaId);
            const cantNum = Number(linea.cantidad);
            const cantBaseEst =
              Number.isFinite(cantNum) && cantNum > 0 && umSel
                ? Number((cantNum * umSel.factorConversion).toFixed(4))
                : null;
            const cuNum = Number(linea.costoUnitario);
            const subtotalEst =
              linea.costoUnitario.trim() !== '' &&
              Number.isFinite(cantNum) &&
              cantNum > 0 &&
              Number.isFinite(cuNum) &&
              cuNum >= 0
                ? Number((cantNum * cuNum).toFixed(2))
                : null;

            return (
              <div
                key={linea.tempId}
                className="p-4 rounded-lg border border-border-main bg-bg-layout space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-text-main uppercase tracking-wide">
                    Ítem #{idx + 1}
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => actualizarLinea(linea.tempId, { mostrarExtra: !linea.mostrarExtra })}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {linea.mostrarExtra
                        ? 'Ocultar lote / serie / vencimiento'
                        : '+ Lote, serie, vencimiento y obs.'}
                    </button>
                    {lineas.length > 1 && (
                      <button
                        type="button"
                        onClick={() => eliminarLinea(linea.tempId)}
                        className="text-xs font-semibold text-error hover:underline"
                      >
                        Quitar
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                  <div className="md:col-span-5">
                    <label className="label-field text-xs">
                      Producto <span className="text-error">*</span>
                    </label>
                    <select
                      value={linea.productoId}
                      onChange={(e) => actualizarLinea(linea.tempId, { productoId: Number(e.target.value) })}
                      className="input-field bg-white text-sm"
                      required
                    >
                      {productos.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.codigo} — {p.nombre}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-3">
                    <label className="label-field text-xs">
                      Unidad de Medida <span className="text-error">*</span>
                    </label>
                    <select
                      value={linea.unidadMedidaId}
                      onChange={(e) =>
                        actualizarLinea(linea.tempId, { unidadMedidaId: Number(e.target.value) })
                      }
                      className="input-field bg-white text-sm"
                      required
                    >
                      {(detProd?.unidades || []).map((u) => (
                        <option key={u.unidadMedidaId} value={u.unidadMedidaId}>
                          {u.codigoSunat} — {u.unidadNombre} (×{u.factorConversion} {detProd?.unidadBaseAbreviatura})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="md:col-span-2">
                    <label className="label-field text-xs">
                      Cantidad <span className="text-error">*</span>
                    </label>
                    <input
                      type="number"
                      min="0.0001"
                      step="any"
                      value={linea.cantidad}
                      onChange={(e) => actualizarLinea(linea.tempId, { cantidad: e.target.value })}
                      className="input-field bg-white text-sm"
                      required
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="label-field text-xs">Costo Unit. (S/)</label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={linea.costoUnitario}
                      onChange={(e) => actualizarLinea(linea.tempId, { costoUnitario: e.target.value })}
                      placeholder="Opcional"
                      className="input-field bg-white text-sm"
                    />
                  </div>
                </div>

                {/* Preview de conversión a unidad base y subtotal */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec pt-1">
                  <span>
                    Equivalente en stock:{' '}
                    <strong className="font-mono text-text-main">
                      {cantBaseEst !== null
                        ? `+${cantBaseEst} ${detProd?.unidadBaseAbreviatura || 'UND'}`
                        : '-'}
                    </strong>
                  </span>
                  {subtotalEst !== null && (
                    <span>
                      Subtotal línea:{' '}
                      <strong className="font-mono text-text-main">S/ {subtotalEst.toFixed(2)}</strong>
                    </span>
                  )}
                </div>

                {/* Campos opcionales: lote, serie, vencimiento, observación por línea */}
                {linea.mostrarExtra && (
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-2 border-t border-border-main">
                    <div className="md:col-span-3">
                      <label className="label-field text-xs">Lote</label>
                      <input
                        type="text"
                        maxLength={80}
                        value={linea.lote}
                        onChange={(e) => actualizarLinea(linea.tempId, { lote: e.target.value })}
                        placeholder="Ej: LT-2026-01"
                        className="input-field bg-white text-sm"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <label className="label-field text-xs">N° Serie</label>
                      <input
                        type="text"
                        maxLength={80}
                        value={linea.numeroSerie}
                        onChange={(e) => actualizarLinea(linea.tempId, { numeroSerie: e.target.value })}
                        placeholder="Ej: SN-00412"
                        className="input-field bg-white text-sm"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="label-field text-xs">Fecha Vencimiento</label>
                      <input
                        type="date"
                        value={linea.fechaVencimiento}
                        onChange={(e) =>
                          actualizarLinea(linea.tempId, { fechaVencimiento: e.target.value })
                        }
                        className="input-field bg-white text-sm"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <label className="label-field text-xs">Observación de línea</label>
                      <input
                        type="text"
                        maxLength={500}
                        value={linea.observacion}
                        onChange={(e) => actualizarLinea(linea.tempId, { observacion: e.target.value })}
                        placeholder="Detalle específico del producto recibido..."
                        className="input-field bg-white text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Barra de totales */}
        <div className="p-3.5 rounded-lg bg-slate-50 border border-border-main flex flex-wrap items-center justify-between gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-6">
            <span>
              Total ítems: <strong className="text-text-main">{resumenTotales.totalLineas}</strong>
            </span>
            <span>
              Total unidades base:{' '}
              <strong className="font-mono text-success">+{resumenTotales.totalBase}</strong>
            </span>
            <span>
              Monto estimado:{' '}
              <strong className="font-mono text-text-main">
                S/ {resumenTotales.totalCosto.toFixed(2)}
              </strong>
            </span>
          </div>
          <button type="button" onClick={agregarLinea} className="text-xs font-semibold text-primary hover:underline">
            + Agregar otra línea
          </button>
        </div>
      </div>

      {/* SECCIÓN 3: ADJUNTOS (DOCUMENTOS ESCANEADOS / FOTOS) */}
      {!esCompraRapida && (
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
          <div>
            <h2 className="text-base font-semibold text-text-main">
              3. Documentos Adjuntos (Escaneado o Foto)
            </h2>
            <p className="text-xs text-text-sec">
              Opcional o requerido según tipo de ingreso. Formatos admitidos: PDF, JPG, PNG o WEBP (máx. 5 MB por archivo).
            </p>
          </div>
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp"
              multiple
              onChange={handleSeleccionarArchivos}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary text-xs"
            >
              + Seleccionar Archivo / Foto
            </button>
          </div>
        </div>

        {adjuntosExistentes.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-text-sec uppercase">Adjuntos ya guardados</p>
            <ul className="divide-y divide-border-main border border-border-main rounded-lg bg-white">
              {adjuntosExistentes.map((a) => (
                <li key={a.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-medium text-text-main">{a.nombreArchivo}</span>{' '}
                    <span className="text-text-sec">({formatBytes(a.tamanoBytes)})</span>
                    {a.descripcion && <span className="text-text-sec"> — {a.descripcion}</span>}
                  </div>
                  <span className="text-success font-medium">Guardado</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {adjuntosPendientes.length === 0 && adjuntosExistentes.length === 0 ? (
          <p className="text-xs text-text-sec py-2">
            No se han adjuntado archivos aún. Puede adjuntar factura, boleta, guía de remisión o foto del comprobante.
          </p>
        ) : (
          adjuntosPendientes.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-text-sec uppercase">Archivos listos para subir</p>
              <div className="space-y-2">
                {adjuntosPendientes.map((adj) => (
                  <div
                    key={adj.tempId}
                    className="p-3 rounded-lg border border-border-main bg-bg-layout flex flex-wrap items-center gap-3"
                  >
                    <div className="min-w-[200px] flex-1">
                      <div className="text-xs font-semibold text-text-main">{adj.nombreArchivo}</div>
                      <div className="text-[11px] text-text-sec">
                        {adj.mimeType} • {formatBytes(adj.tamanoBytes)}
                      </div>
                    </div>
                    <input
                      type="text"
                      maxLength={300}
                      value={adj.descripcion}
                      onChange={(e) =>
                        setAdjuntosPendientes((prev) =>
                          prev.map((x) =>
                            x.tempId === adj.tempId ? { ...x, descripcion: e.target.value } : x,
                          ),
                        )
                      }
                      placeholder="Descripción opcional (ej. Guía firmada)..."
                      className="input-field bg-white text-xs max-w-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setAdjuntosPendientes((prev) => prev.filter((x) => x.tempId !== adj.tempId))
                      }
                      className="text-xs font-semibold text-error hover:underline"
                    >
                      Quitar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )
        )}
      </div>
      )}

      {/* ACCIONES */}
      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <Link href="/dashboard/almacen/ingresos" className="btn-secondary text-sm">
          Cancelar
        </Link>
        {modo === 'crear' ? (
          <>
            <button
              type="submit"
              disabled={guardando}
              className="btn-secondary text-sm disabled:opacity-60"
            >
              {guardando ? 'Guardando...' : 'Guardar como Borrador'}
            </button>
            <button
              type="button"
              disabled={guardando}
              onClick={() => validarYEnviar(true)}
              className="btn-primary text-sm disabled:opacity-60"
            >
              {guardando ? 'Procesando...' : 'Registrar y Confirmar (Actualizar Stock)'}
            </button>
          </>
        ) : (
          <button
            type="submit"
            disabled={guardando}
            className="btn-primary text-sm disabled:opacity-60"
          >
            {guardando ? 'Guardando cambios...' : 'Guardar Cambios del Borrador'}
          </button>
        )}
      </div>
    </form>
  );
}
