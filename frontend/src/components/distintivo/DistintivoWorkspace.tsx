'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Download, Eye } from 'lucide-react';
import QRCode from 'qrcode';
import api from '@/lib/api';
import Swal from 'sweetalert2';
import { swalAdvertencia, swalError, swalExito } from '@/lib/swal';
import {
  capturarHuellaSecuGen,
  SECUGEN_DEFAULT_URL,
  SECUGEN_HTTP_FALLBACK_URL,
  SecuGenCaptureResult,
  SecuGenDiagnosticoResult,
  verificarConexionSecuGen,
} from '@/lib/secugen';
import {
  AutorizacionTerceroResult,
  ControlLocalDistintivo,
  DistintivoCatalogos,
  EntregaDistintivoDetalle,
  ReporteDistintivoItem,
  ReporteDistintivoResponse,
  ValidacionDistintivoResult,
} from '@/types/distintivo';
import { ValidacionDetalleModal } from './ValidacionDetalleModal';
import { esErrorDeRedOServidorCaido } from '@/lib/distintivo-offline';

const ROLES_ANULACION = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'SUPERVISOR_FAM'];

const PARENTESCOS_TERCERO = [
  'Cónyuge / Conviviente',
  'Hijo(a)',
  'Padre / Madre',
  'Hermano(a)',
  'Familiar',
  'Apoderado(a)',
  'Compañero(a) de trabajo',
];

const normalizarTextoComparacion = (texto: string | null | undefined) =>
  String(texto || '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');

interface DistintivoWorkspaceProps {
  vistaInicial?: 'entrega' | 'reporte';
  ocultarTabs?: boolean;
}

const getHoyLima = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

export default function DistintivoWorkspace({
  vistaInicial = 'entrega',
  ocultarTabs = false,
}: DistintivoWorkspaceProps) {
  const [rolUsuario, setRolUsuario] = useState<string>('');
  const [tab, setTab] = useState<'entrega' | 'reporte'>(vistaInicial);
  const [catalogos, setCatalogos] = useState<DistintivoCatalogos | null>(null);

  // ================= PESTAÑA 1: FLUJO ENTREGA =================
  const [termino, setTermino] = useState('');
  const [buscando, setBuscando] = useState(false);
  const [errorFlujo, setErrorFlujo] = useState<string | null>(null);
  const [exitoFlujo, setExitoFlujo] = useState<string | null>(null);

  const [validacion, setValidacion] = useState<ValidacionDistintivoResult | null>(null);
  const [waCelularCustom, setWaCelularCustom] = useState('');

  // Huella SecuGen
  const [secugenUrl, setSecugenUrl] = useState<string>(SECUGEN_DEFAULT_URL);
  const [mostrarConfigSecugen, setMostrarConfigSecugen] = useState(false);
  const [capturandoHuella, setCapturandoHuella] = useState(false);
  const [probandoSecugen, setProbandoSecugen] = useState(false);
  const [diagnosticoSecugen, setDiagnosticoSecugen] = useState<SecuGenDiagnosticoResult | null>(null);
  const [huella, setHuella] = useState<SecuGenCaptureResult | null>(null);
  const [errorHuella, setErrorHuella] = useState<string | null>(null);
  // Firma Digital (presencial en pantalla o remota por WhatsApp)
  const firmaCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [dibujandoFirma, setDibujandoFirma] = useState(false);
  const [firmaBase64, setFirmaBase64] = useState<string | null>(null);
  const [firmaRemota, setFirmaRemota] = useState<{
    firmaRemotaId: number;
    whatsappUrl: string | null;
    enlaceFirma?: string | null;
    estado: 'PENDIENTE' | 'FIRMADO';
    firmaBase64?: string | null;
  } | null>(null);
  const [qrFirmaDataUrl, setQrFirmaDataUrl] = useState<string | null>(null);
  const [enviandoFirmaRemota, setEnviandoFirmaRemota] = useState(false);
  const [consultandoFirmaRemota, setConsultandoFirmaRemota] = useState(false);
  const [historialFirmasRecibidas, setHistorialFirmasRecibidas] = useState<
    { firmaRemotaId: number; firmaBase64: string }[]
  >([]);
  const [modoFirma, setModoFirma] = useState<'DIGITAL' | 'FISICA'>('DIGITAL');

  // Selección de Combo (Kit) o Productos Individuales desde Almacén y registro
  const [modoEntrega, setModoEntrega] = useState<'combo' | 'productos'>('productos');
  const [comboSeleccionadoId, setComboSeleccionadoId] = useState<number | null>(null);
  const [comboCantidad, setComboCantidad] = useState<number>(1);
  const [comboCodigosRef, setComboCodigosRef] = useState<Record<number, string>>({});
  const [localId, setLocalId] = useState<number>(0);
  const [almacenId, setAlmacenId] = useState<number>(0);
  const [usuarioLocalId, setUsuarioLocalId] = useState<number | null>(null);
  const [usuarioLocalNombre, setUsuarioLocalNombre] = useState<string | null>(null);
  const [descontarStock, setDescontarStock] = useState<boolean>(false);
  const [busquedaProducto, setBusquedaProducto] = useState<string>('');
  const [productosSeleccionados, setProductosSeleccionados] = useState<
    {
      productoId: number;
      codigo: string;
      nombre: string;
      unidadBaseAbreviatura: string;
      cantidad: number;
      codigoReferencia: string;
      observacion: string;
    }[]
  >([]);
  const [observaciones, setObservaciones] = useState('');
  const [numeroVale, setNumeroVale] = useState('');
  const [valeError, setValeError] = useState<string | null>(null);
  const [validandoVale, setValidandoVale] = useState(false);
  const [numeroPadron, setNumeroPadron] = useState('');
  const [padronError, setPadronError] = useState<string | null>(null);
  const [validandoPadron, setValidandoPadron] = useState(false);
  const [registrandoEntrega, setRegistrandoEntrega] = useState(false);
  const [entregaRegistrada, setEntregaRegistrada] = useState<EntregaDistintivoDetalle | null>(null);
  const [reenviandoEmail, setReenviandoEmail] = useState(false);
  const [enLinea, setEnLinea] = useState(true);
  const [mostrarModalSinConexion, setMostrarModalSinConexion] = useState(false);
  const [mostrarExcepcionAdmin, setMostrarExcepcionAdmin] = useState(false);
  const [motivoExcepcionAdmin, setMotivoExcepcionAdmin] = useState('');
  const [habilitandoExcepcion, setHabilitandoExcepcion] = useState(false);

  // Entrega a Tercero con Carta Poder
  const [tipoEntrega, setTipoEntrega] = useState<'TITULAR' | 'TERCERO'>('TITULAR');
  const [terceroDni, setTerceroDni] = useState('');
  const [terceroNombre, setTerceroNombre] = useState('');
  const [terceroCelular, setTerceroCelular] = useState('');
  const [terceroParentesco, setTerceroParentesco] = useState('');
  const [modoOtroParentesco, setModoOtroParentesco] = useState(false);
  const [buscandoDniTercero, setBuscandoDniTercero] = useState(false);
  const [infoDniTercero, setInfoDniTercero] = useState<{
    mensaje: string;
    tipo: 'local' | 'externo' | 'warn';
  } | null>(null);
  const [canalOtpTercero, setCanalOtpTercero] = useState<'AMBOS' | 'CORREO' | 'WHATSAPP'>('AMBOS');
  const [autorizacionTercero, setAutorizacionTercero] = useState<AutorizacionTerceroResult | null>(null);
  const [codigoOtpTercero, setCodigoOtpTercero] = useState('');
  const [otpVerificado, setOtpVerificado] = useState(false);
  const [enviandoOtpTercero, setEnviandoOtpTercero] = useState(false);
  const [verificandoOtpTercero, setVerificandoOtpTercero] = useState(false);
  const [cartaPoderDoc, setCartaPoderDoc] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [dniColegiadoDoc, setDniColegiadoDoc] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [dniTerceroDoc, setDniTerceroDoc] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [docsRemotosTercero, setDocsRemotosTercero] = useState<{
    cartaPoder: boolean;
    cartaPoderNombre: string | null;
    dniColegiado: boolean;
    dniColegiadoNombre: string | null;
    dniTercero: boolean;
    dniTerceroNombre: string | null;
  } | null>(null);
  const [consultandoEstadoTercero, setConsultandoEstadoTercero] = useState(false);
  const [generandoEnlaceInstantaneo, setGenerandoEnlaceInstantaneo] = useState(false);
  const [enlaceInstantaneoTercero, setEnlaceInstantaneoTercero] = useState<{
    urlSubida: string;
    whatsappUrl: string;
  } | null>(null);
  const [mostrarModalEliminarDocsTercero, setMostrarModalEliminarDocsTercero] = useState(false);
  const [textoConfirmarEliminarDocs, setTextoConfirmarEliminarDocs] = useState('');
  const [eliminandoDocsTercero, setEliminandoDocsTercero] = useState(false);

  // ================= PESTAÑA 2: REPORTE =================
  const [reporte, setReporte] = useState<ReporteDistintivoResponse | null>(null);
  const [controlLocales, setControlLocales] = useState<ControlLocalDistintivo[]>([]);
  const [resumenUsuarios, setResumenUsuarios] = useState<{
    items: {
      usuarioId: string;
      nombreCompleto: string;
      username: string;
      localNombre: string;
      totalEntregados: number;
      totalAnulados: number;
      titulares: number;
      terceros: number;
      ordinarios: number;
      vitalicios: number;
      ultimaEntrega: string | null;
    }[];
    totales: {
      totalUsuarios: number;
      totalEntregados: number;
      totalAnulados: number;
      totalTitulares: number;
      totalTerceros: number;
      totalOrdinarios: number;
      totalVitalicios: number;
    };
  } | null>(null);
  const [exportandoPdfUsuarios, setExportandoPdfUsuarios] = useState(false);
  const [loadingReporte, setLoadingReporte] = useState(false);
  const [errorReporte, setErrorReporte] = useState<string | null>(null);
  const [exportando, setExportando] = useState<'excel' | 'pdf' | 'csv' | null>(null);

  // Filtros reporte
  const [fltLocalId, setFltLocalId] = useState('');
  const [fltDni, setFltDni] = useState('');
  const [fltCip, setFltCip] = useState('');
  const [fltNombre, setFltNombre] = useState('');
  const [fltCapitulo, setFltCapitulo] = useState('');
  const [fltFechaDesde, setFltFechaDesde] = useState<string>(() => getHoyLima());
  const [fltFechaHasta, setFltFechaHasta] = useState<string>(() => getHoyLima());
  const [fltEstado, setFltEstado] = useState<'TODOS' | 'ENTREGADO' | 'ANULADO'>(
    vistaInicial === 'reporte' ? 'ENTREGADO' : 'TODOS',
  );
  const [fltCondicion, setFltCondicion] = useState('TODOS');
  const [fltUsuarioId, setFltUsuarioId] = useState('');
  const [fltEstadoEmail, setFltEstadoEmail] = useState<'TODOS' | 'ENVIADO' | 'PENDIENTE' | 'FALLIDO'>('TODOS');
  const [fltEstadoWa, setFltEstadoWa] = useState<'TODOS' | 'ENVIADO' | 'PENDIENTE' | 'FALLIDO'>('TODOS');
  const [fltTipoEntrega, setFltTipoEntrega] = useState<'TODOS' | 'TITULAR' | 'TERCERO'>('TODOS');
  const [fltCartaPoder, setFltCartaPoder] = useState<'TODOS' | 'CON' | 'SIN'>('TODOS');
  const [fltCodigoVerif, setFltCodigoVerif] = useState('');
  const [fltNumeroVale, setFltNumeroVale] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  // Visor modal simple para ampliar huella/firma en el reporte
  const [previewImagen, setPreviewImagen] = useState<{ titulo: string; src: string } | null>(null);
  // Subida rápida 1-clic / arrastrar y soltar de huella/firma para Administrador
  const [subiendoBiometriaKey, setSubiendoBiometriaKey] = useState<string | null>(null);
  // Modal completo de detalle de entrega desde el reporte
  const [detalleEntregaModal, setDetalleEntregaModal] = useState<ReporteDistintivoItem | null>(null);
  const [editandoValeModal, setEditandoValeModal] = useState(false);
  const [nuevoValeModal, setNuevoValeModal] = useState('');
  const [guardandoValeModal, setGuardandoValeModal] = useState(false);
  const [errorValeModal, setErrorValeModal] = useState<string | null>(null);
  const [editandoPadronModal, setEditandoPadronModal] = useState(false);
  const [nuevoPadronModal, setNuevoPadronModal] = useState('');
  const [guardandoPadronModal, setGuardandoPadronModal] = useState(false);
  const [errorPadronModal, setErrorPadronModal] = useState<string | null>(null);
  const [editandoFechaModal, setEditandoFechaModal] = useState(false);
  const [nuevaFechaModal, setNuevaFechaModal] = useState('');
  const [guardandoFechaModal, setGuardandoFechaModal] = useState(false);
  const [errorFechaModal, setErrorFechaModal] = useState<string | null>(null);
  // Regularizar entrega TITULAR -> TERCERO (Carta Poder) desde el detalle del reporte
  const [regularizarTerceroOpen, setRegularizarTerceroOpen] = useState(false);
  const [regTerDni, setRegTerDni] = useState('');
  const [regTerNombre, setRegTerNombre] = useState('');
  const [regTerParentesco, setRegTerParentesco] = useState('');
  const [regTerCelular, setRegTerCelular] = useState('');
  const [regTerObs, setRegTerObs] = useState('');
  const [regTerCartaDoc, setRegTerCartaDoc] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [regTerDniColDoc, setRegTerDniColDoc] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [regTerDniTerDoc, setRegTerDniTerDoc] = useState<{ nombre: string; dataUri: string } | null>(null);
  const [buscandoRegTerDni, setBuscandoRegTerDni] = useState(false);
  const [guardandoRegTercero, setGuardandoRegTercero] = useState(false);
  const [habilitandoRegTercero, setHabilitandoRegTercero] = useState(false);
  const [cambiandoATitular, setCambiandoATitular] = useState(false);
  const [editarDatosTerceroOpen, setEditarDatosTerceroOpen] = useState(false);
  const [guardandoDatosTercero, setGuardandoDatosTercero] = useState(false);
  const [errorRegTercero, setErrorRegTercero] = useState<string | null>(null);
  const [usuarioActualId, setUsuarioActualId] = useState<string | null>(null);

  // Gestión de tickets propios del usuario (asignación automática en entregas)
  const [misTickets, setMisTickets] = useState<{
    disponiblesCount: number;
    bloqueadosCount?: number;
    usadosCount: number;
    siguienteTicket: { id: number; numeroTicket: string } | null;
    lotes?: Array<{
      loteUid: string;
      loteTipo: 'RANGO' | 'INDIVIDUAL';
      etiqueta: string;
      total: number;
      disponibles: number;
      usados: number;
      bloqueados: number;
      puedeEliminar: boolean;
      createdAt: string | null;
    }>;
    items: Array<{
      id: number;
      numeroTicket: string;
      estado: 'DISPONIBLE' | 'BLOQUEADO' | 'USADO';
      entregaId: number | null;
      entregaCodigo: string | null;
      colegiadoNombre: string | null;
      colegiadoCip: string | null;
      usadoAt: string | null;
      createdAt: string | null;
    }>;
  } | null>(null);
  const [cargandoMisTickets, setCargandoMisTickets] = useState(false);
  const [modalMisTicketsOpen, setModalMisTicketsOpen] = useState(false);
  const [tabModalTickets, setTabModalTickets] = useState<'MIS' | 'ADMIN'>('MIS');
  const [adminTickets, setAdminTickets] = useState<
    Array<{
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
      usadoAt: string | null;
      createdAt: string | null;
    }>
  >([]);
  const [adminTicketsUsuarios, setAdminTicketsUsuarios] = useState<
    Array<{ id: number; username: string; nombreCompleto: string }>
  >([]);
  const [adminFiltroUsuarioId, setAdminFiltroUsuarioId] = useState<string>('');
  const [adminFiltroEstadoTickets, setAdminFiltroEstadoTickets] = useState<
    'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO'
  >('TODOS');
  const [cargandoAdminTickets, setCargandoAdminTickets] = useState(false);
  const [modoRegistroTickets, setModoRegistroTickets] = useState<'RANGO' | 'INDIVIDUAL'>('RANGO');
  const [ticketRangoDesde, setTicketRangoDesde] = useState('');
  const [ticketRangoHasta, setTicketRangoHasta] = useState('');
  const [ticketRangoPrefijo, setTicketRangoPrefijo] = useState('');
  const [ticketsIndividualesTexto, setTicketsIndividualesTexto] = useState('');
  const [guardandoTickets, setGuardandoTickets] = useState(false);
  const [validandoTicketsRegistro, setValidandoTicketsRegistro] = useState(false);
  const [validacionTicketsRegistro, setValidacionTicketsRegistro] = useState<{
    disponible: boolean;
    mensaje: string;
  } | null>(null);
  const [errorTicketsModal, setErrorTicketsModal] = useState<string | null>(null);
  const [exitoTicketsModal, setExitoTicketsModal] = useState<string | null>(null);
  const [filtroEstadoTickets, setFiltroEstadoTickets] = useState<'DISPONIBLE' | 'BLOQUEADO' | 'USADO' | 'TODOS'>('DISPONIBLE');
  const [editandoTicketId, setEditandoTicketId] = useState<number | null>(null);
  const [editandoTicketValor, setEditandoTicketValor] = useState('');
  const [procesandoTicketId, setProcesandoTicketId] = useState<number | null>(null);
  const [procesandoLoteUid, setProcesandoLoteUid] = useState<string | null>(null);
  // Simulador biométrico exclusivo para entorno local de desarrollo (nunca visible en producción)
  const [esEntornoLocal, setEsEntornoLocal] = useState(false);
  // Alerta centrada de stock insuficiente o menor al stock mínimo
  const [mostrarAlertaStock, setMostrarAlertaStock] = useState(false);
  // Popup automático con el detalle completo de validación y botón de WhatsApp + PDF
  const [mostrarPopupValidacion, setMostrarPopupValidacion] = useState(false);
  const [mostrarAlertaEspecial, setMostrarAlertaEspecial] = useState(false);
  const [enviandoWhatsappValidacion, setEnviandoWhatsappValidacion] = useState(false);
  // Panel inline de anulación en el reporte
  const [anulandoId, setAnulandoId] = useState<number | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState('');
  const [procesandoAccionId, setProcesandoAccionId] = useState<number | null>(null);

  useEffect(() => {
    const syncUser = () => {
      try {
        const stored = localStorage.getItem('user');
        if (stored) {
          const parsed = JSON.parse(stored);
          const rolUp = String(parsed.rol || '').toUpperCase();
          setRolUsuario(rolUp);
          setUsuarioActualId(parsed.id !== undefined && parsed.id !== null ? String(parsed.id) : null);
          const locId = parsed.localId ? Number(parsed.localId) : null;
          setUsuarioLocalId(Number.isFinite(locId) && locId && locId > 0 ? locId : null);
          setUsuarioLocalNombre(parsed.localNombre ? String(parsed.localNombre) : null);
        }
        const savedSg = localStorage.getItem('secugen_webapi_url');
        if (savedSg) setSecugenUrl(savedSg);
      } catch {}
    };
    syncUser();
    window.addEventListener('auth-updated', syncUser);
    window.addEventListener('storage', syncUser);
    return () => {
      window.removeEventListener('auth-updated', syncUser);
      window.removeEventListener('storage', syncUser);
    };
  }, []);

  const esAdminMultiSede =
    rolUsuario === 'ADMINISTRADOR' || rolUsuario === 'SUPER_ADMINISTRADOR';
  const puedeIngresarStockAlmacen =
    esAdminMultiSede || rolUsuario === 'ALMACENERO';
  const sedeFijaBloqueada = Boolean(usuarioLocalId) && !esAdminMultiSede;
  const localActual = catalogos?.locales?.find((l) => l.id === localId) || null;
  const huelleroActivoSede = localActual ? localActual.huelleroActivo !== false : true;
  const firmaActivaSede = localActual ? localActual.firmaActiva !== false : true;
  const padronActivoSede = localActual ? Boolean(localActual.padronActivo) : false;
  const ticketsAutoActivoSede = localActual
    ? Boolean(localActual.ticketsAutoActivo)
    : Boolean(catalogos?.locales?.some((l) => l.ticketsAutoActivo));
  const sinContactoColegiado = Boolean(
    validacion?.elegible &&
      (validacion.alertas?.some((a) => a.codigo === 'CONTACTO_INCOMPLETO') ||
        (!String(validacion?.colegiado?.email || '').includes('@') &&
          String(validacion?.colegiado?.celular || '').replace(/\D+/g, '').length < 6)),
  );

  useEffect(() => {
    if (!usuarioLocalId || !catalogos?.locales?.length) return;
    const locUser = catalogos.locales.find((l) => l.id === usuarioLocalId);
    if (locUser) {
      if (sedeFijaBloqueada) {
        setLocalId(locUser.id);
        setAlmacenId(locUser.almacenId || 0);
      }
      if (sedeFijaBloqueada && fltLocalId !== String(locUser.id)) {
        setFltLocalId(String(locUser.id));
      }
    }
  }, [usuarioLocalId, sedeFijaBloqueada, catalogos?.locales, fltLocalId]);

  useEffect(() => {
    const firmaId = firmaRemota?.firmaRemotaId;
    if (!firmaId || firmaRemota?.estado !== 'PENDIENTE') return;

    let cancelled = false;
    const consultarEstado = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await api.get(`/distintivo/firmas/${firmaId}/estado`);
        if (cancelled) return;
        const st = res.data?.data;
        if (st?.estado === 'FIRMADO') {
          setFirmaRemota((prev) =>
            prev && prev.firmaRemotaId === firmaId
              ? {
                  ...prev,
                  estado: 'FIRMADO',
                  firmaBase64: st.firmaBase64 || null,
                }
              : prev,
          );
          if (st.firmaBase64) {
            setHistorialFirmasRecibidas((prev) =>
              prev.some((item) => item.firmaRemotaId === firmaId)
                ? prev
                : [...prev, { firmaRemotaId: firmaId, firmaBase64: st.firmaBase64 }],
            );
          }
        }
      } catch {
        // Silencioso durante espera automática
      }
    };

    const intervalId = setInterval(consultarEstado, 5000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [firmaRemota?.firmaRemotaId, firmaRemota?.estado]);

  // Auto-sincronización cada 3s cuando se generó un enlace instantáneo de Tercero (agiliza ventanilla sin clics extra)
  useEffect(() => {
    const valId = validacion?.validacionId;
    if (!valId || !enlaceInstantaneoTercero || autorizacionTercero) return;

    let cancelled = false;
    const consultarTerceroPrevio = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await api.get(`/distintivo/validaciones/${valId}/tercero-previo`);
        if (cancelled) return;
        const pre = res.data?.data;
        if (
          pre &&
          pre.documentos?.cartaPoder &&
          pre.documentos?.dniColegiado &&
          pre.documentos?.dniTercero
        ) {
          setTipoEntrega('TERCERO');
          setTerceroDni(pre.terceroDni || '');
          setTerceroNombre(pre.terceroNombreCompleto || '');
          setTerceroCelular(pre.terceroCelular || '');
          setTerceroParentesco(pre.terceroParentesco || '');
          setAutorizacionTercero({
            autorizacionId: pre.autorizacionId,
            codigoVerificacion: pre.codigoVerificacion,
            urlVerificacion: pre.urlVerificacion,
            expiresAt: pre.fechaAceptacionTercero || new Date().toISOString(),
            emailEnviado: true,
            emailError: null,
            whatsappUrl: null,
            celularNormalizado: pre.terceroCelular || validacion?.colegiado?.celular || null,
          });
          setOtpVerificado(pre.estado === 'VERIFICADO');
          setDocsRemotosTercero(pre.documentos);
          setEnlaceInstantaneoTercero(null);
          setExitoFlujo('✓ Documentos y autorización a tercero recibidos automáticamente.');
        }
      } catch {
        // Silencioso durante espera automática
      }
    };

    const intervalId = setInterval(consultarTerceroPrevio, 5000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [validacion?.validacionId, enlaceInstantaneoTercero, autorizacionTercero, validacion?.colegiado?.celular]);

  // Auto-sincronización cada 3s de los 3 documentos cuando ya existe autorización de Tercero
  useEffect(() => {
    const autId = autorizacionTercero?.autorizacionId;
    const todosSubidos = Boolean(
      docsRemotosTercero?.cartaPoder &&
        docsRemotosTercero?.dniColegiado &&
        docsRemotosTercero?.dniTercero,
    );
    if (!autId || todosSubidos) return;

    let cancelled = false;
    const consultarDocsTercero = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await api.get(`/distintivo/tercero/${autId}/estado`);
        if (cancelled) return;
        const d = res.data?.data;
        if (d?.documentos) {
          setDocsRemotosTercero(d.documentos);
        }
        if (d?.verificado) {
          setOtpVerificado(true);
        }
      } catch {
        // Silencioso durante espera automática
      }
    };

    const intervalId = setInterval(consultarDocsTercero, 5000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [
    autorizacionTercero?.autorizacionId,
    docsRemotosTercero?.cartaPoder,
    docsRemotosTercero?.dniColegiado,
    docsRemotosTercero?.dniTercero,
  ]);

  const cargarMisTickets = async () => {
    setCargandoMisTickets(true);
    try {
      const res = await api.get('/distintivo/mis-tickets');
      setMisTickets(res.data?.data || null);
    } catch {
      // Silencioso si no hay sesión o red temporal
    } finally {
      setCargandoMisTickets(false);
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window.location.hostname;
    const esLocal =
      process.env.NODE_ENV !== 'production' &&
      (host === 'localhost' || host === '127.0.0.1' || /^192\.168\./.test(host));
    setEsEntornoLocal(esLocal);
  }, []);

  const handleSimularHuellaLocal = () => {
    if (!esEntornoLocal || typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 2;
    for (let r = 10; r <= 75; r += 7) {
      ctx.beginPath();
      ctx.ellipse(90, 112, r * 0.78, r * 1.12, 0, 0.15, Math.PI * 1.85);
      ctx.stroke();
    }
    ctx.fillStyle = '#64748B';
    ctx.font = '10px monospace';
    ctx.fillText('SIM-LOCAL', 62, 210);
    const pngBase64 = canvas.toDataURL('image/png');
    setHuella({
      pngBase64,
      pngDataUrl: pngBase64,
      templateBase64: '',
      calidad: 92,
      nfiq: 1,
      dispositivo: 'Simulador Local (Solo Pruebas)',
      serialNumber: 'SIM-LOCAL',
      urlUsada: 'local-simulator',
    });
    setErrorFlujo(null);
    setExitoFlujo('✓ Huella digital simulada generada (solo entorno local).');
  };

  const handleSimularFirmaLocal = () => {
    if (!esEntornoLocal || typeof document === 'undefined') return;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 110;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(32, 72);
    ctx.bezierCurveTo(60, 22, 92, 92, 128, 46);
    ctx.bezierCurveTo(155, 16, 178, 86, 216, 48);
    ctx.bezierCurveTo(242, 26, 265, 76, 290, 56);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(38, 84);
    ctx.lineTo(282, 80);
    ctx.stroke();
    const dataUrl = canvas.toDataURL('image/png');
    setModoFirma('DIGITAL');
    setFirmaRemota(null);
    setQrFirmaDataUrl(null);
    setFirmaBase64(dataUrl);
    setErrorFlujo(null);
    setExitoFlujo('✓ Firma digital simulada generada (solo entorno local).');
  };

  useEffect(() => {
    if (rolUsuario === 'DIRECTORIO') return;
    void cargarMisTickets();
  }, [rolUsuario]);

  useEffect(() => {
    if (!modalMisTicketsOpen || tabModalTickets !== 'MIS') return;
    if (modoRegistroTickets === 'RANGO') {
      if (!ticketRangoDesde.trim() || !ticketRangoHasta.trim()) {
        setValidacionTicketsRegistro(null);
        return;
      }
    } else {
      const lista = ticketsIndividualesTexto
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (lista.length === 0) {
        setValidacionTicketsRegistro(null);
        return;
      }
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setValidandoTicketsRegistro(true);
      try {
        const payload =
          modoRegistroTickets === 'RANGO'
            ? {
                modo: 'RANGO' as const,
                desde: ticketRangoDesde.trim(),
                hasta: ticketRangoHasta.trim(),
                ...(ticketRangoPrefijo.trim() ? { prefijo: ticketRangoPrefijo.trim() } : {}),
              }
            : {
                modo: 'INDIVIDUAL' as const,
                numeros: ticketsIndividualesTexto
                  .split(/[\s,;]+/)
                  .map((s) => s.trim())
                  .filter(Boolean),
              };
        const res = await api.post('/distintivo/mis-tickets/validar', payload);
        if (cancelled) return;
        const data = res.data?.data;
        if (data) {
          setValidacionTicketsRegistro({
            disponible: Boolean(data.disponible),
            mensaje: String(data.mensaje || ''),
          });
        }
      } catch {
        if (!cancelled) setValidacionTicketsRegistro(null);
      } finally {
        if (!cancelled) setValidandoTicketsRegistro(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    modalMisTicketsOpen,
    tabModalTickets,
    modoRegistroTickets,
    ticketRangoDesde,
    ticketRangoHasta,
    ticketRangoPrefijo,
    ticketsIndividualesTexto,
  ]);

  const handleRegistrarMisTickets = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorTicketsModal(null);
    setExitoTicketsModal(null);

    if (modoRegistroTickets === 'RANGO') {
      if (!ticketRangoDesde.trim() || !ticketRangoHasta.trim()) {
        setErrorTicketsModal('Debe ingresar el número inicial (Desde) y final (Hasta).');
        return;
      }
    } else {
      const lista = ticketsIndividualesTexto
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (lista.length === 0) {
        setErrorTicketsModal('Ingrese al menos un número de ticket individual.');
        return;
      }
    }

    setGuardandoTickets(true);
    try {
      const payload =
        modoRegistroTickets === 'RANGO'
          ? {
              modo: 'RANGO' as const,
              desde: ticketRangoDesde.trim(),
              hasta: ticketRangoHasta.trim(),
              ...(ticketRangoPrefijo.trim() ? { prefijo: ticketRangoPrefijo.trim() } : {}),
            }
          : {
              modo: 'INDIVIDUAL' as const,
              numeros: ticketsIndividualesTexto
                .split(/[\s,;]+/)
                .map((s) => s.trim())
                .filter(Boolean),
            };
      const res = await api.post('/distintivo/mis-tickets', payload);
      const data = res.data?.data;
      await cargarMisTickets();
      setExitoTicketsModal(`✓ Se registraron ${data?.registrados ?? 0} ticket(s) correctamente.`);
      setTicketRangoDesde('');
      setTicketRangoHasta('');
      setTicketsIndividualesTexto('');
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorTicketsModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudieron registrar los tickets.');
    } finally {
      setGuardandoTickets(false);
    }
  };

  const handleGuardarEdicionTicket = async (ticketId: number) => {
    const limpio = editandoTicketValor.trim();
    if (!limpio) {
      setErrorTicketsModal('El número de ticket no puede estar vacío.');
      return;
    }
    setProcesandoTicketId(ticketId);
    setErrorTicketsModal(null);
    setExitoTicketsModal(null);
    try {
      await api.patch(`/distintivo/mis-tickets/${ticketId}`, { numeroTicket: limpio });
      await cargarMisTickets();
      setEditandoTicketId(null);
      setEditandoTicketValor('');
      setExitoTicketsModal('✓ Ticket actualizado correctamente.');
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorTicketsModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar el ticket.');
    } finally {
      setProcesandoTicketId(null);
    }
  };

  const cargarAdminTickets = async (usuarioIdOverride?: string, estadoOverride?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO') => {
    if (!esAdminMultiSede) return;
    setCargandoAdminTickets(true);
    try {
      const uidParam = usuarioIdOverride !== undefined ? usuarioIdOverride : adminFiltroUsuarioId;
      const estParam = estadoOverride !== undefined ? estadoOverride : adminFiltroEstadoTickets;
      const params: Record<string, string> = { estado: estParam };
      if (uidParam) params.usuarioId = uidParam;
      const res = await api.get('/distintivo/admin/tickets', { params });
      const data = res.data?.data;
      setAdminTickets(data?.items || []);
      if (Array.isArray(data?.usuarios)) {
        setAdminTicketsUsuarios(data.usuarios);
      }
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorTicketsModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo cargar la lista administrativa de tickets.');
    } finally {
      setCargandoAdminTickets(false);
    }
  };

  const handleAdminGuardarEdicionTicket = async (ticketId: number) => {
    const limpio = editandoTicketValor.trim();
    if (!limpio) {
      setErrorTicketsModal('El número de ticket no puede estar vacío.');
      return;
    }
    setProcesandoTicketId(ticketId);
    setErrorTicketsModal(null);
    setExitoTicketsModal(null);
    try {
      await api.patch(`/distintivo/admin/tickets/${ticketId}`, { numeroTicket: limpio });
      await Promise.all([cargarAdminTickets(), cargarMisTickets()]);
      setEditandoTicketId(null);
      setEditandoTicketValor('');
      setExitoTicketsModal('✓ Ticket editado por Administrador correctamente.');
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorTicketsModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo editar el ticket.');
    } finally {
      setProcesandoTicketId(null);
    }
  };

  const handleAdminCambiarEstadoTicket = async (
    ticketId: number,
    nuevoEstado: 'DISPONIBLE' | 'BLOQUEADO',
    numeroTicket: string,
  ) => {
    setProcesandoTicketId(ticketId);
    setErrorTicketsModal(null);
    setExitoTicketsModal(null);
    try {
      await api.patch(`/distintivo/admin/tickets/${ticketId}/estado`, { estado: nuevoEstado });
      await Promise.all([cargarAdminTickets(), cargarMisTickets()]);
      setExitoTicketsModal(
        nuevoEstado === 'BLOQUEADO'
          ? `✓ Ticket #${numeroTicket} bloqueado.`
          : `✓ Ticket #${numeroTicket} desbloqueado (disponible).`,
      );
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorTicketsModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo cambiar el estado del ticket.');
    } finally {
      setProcesandoTicketId(null);
    }
  };

  const handleEliminarTicket = async (ticketId: number, numeroTicket: string) => {
    setProcesandoTicketId(ticketId);
    setErrorTicketsModal(null);
    setExitoTicketsModal(null);
    try {
      await api.delete(`/distintivo/mis-tickets/${ticketId}`);
      await cargarMisTickets();
      setExitoTicketsModal(`✓ Ticket #${numeroTicket} eliminado.`);
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorTicketsModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo eliminar el ticket.');
    } finally {
      setProcesandoTicketId(null);
    }
  };

  const handleBuscarDniRegTercero = async (dniVal: string) => {
    const clean = dniVal.replace(/\D+/g, '').trim();
    if (!/^\d{8}$/.test(clean)) return;
    setBuscandoRegTerDni(true);
    try {
      const res = await api.get(`/distintivo/tercero/buscar-dni/${clean}`);
      const d = res.data?.data;
      if (d?.nombreCompleto) setRegTerNombre(String(d.nombreCompleto));
      if (d?.celular && !regTerCelular) setRegTerCelular(String(d.celular));
      if (d?.parentescoSugerido && !regTerParentesco) setRegTerParentesco(String(d.parentescoSugerido));
    } catch {
      // Silencioso; puede escribirse manualmente
    } finally {
      setBuscandoRegTerDni(false);
    }
  };

  const handleLeerArchivoRegTercero = (
    file: File | undefined,
    setter: (v: { nombre: string; dataUri: string } | null) => void,
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setter({ nombre: file.name, dataUri: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleToggleHabilitarRegTercero = async (entregaId: number, habilitado: boolean) => {
    setHabilitandoRegTercero(true);
    setErrorRegTercero(null);
    try {
      await api.patch(`/distintivo/entregas/${entregaId}/habilitar-regularizacion-tercero`, {
        habilitado,
      });
      setDetalleEntregaModal((prev) =>
        prev && prev.id === entregaId
          ? { ...prev, regularizacionTerceroHabilitada: habilitado }
          : prev,
      );
      setExitoFlujo(
        habilitado
          ? '✓ Se activó la regularización a Tercero para el usuario que registró esta entrega.'
          : '✓ Se desactivó la regularización a Tercero para esta entrega.',
      );
      void cargarReporte();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message;
      setErrorRegTercero(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo cambiar el estado de habilitación.');
    } finally {
      setHabilitandoRegTercero(false);
    }
  };

  const handleRegularizarEntregaTercero = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detalleEntregaModal) return;
    setErrorRegTercero(null);
    if (!regTerCartaDoc || !regTerDniColDoc || !regTerDniTerDoc) {
      setErrorRegTercero('Debe adjuntar Carta Poder, copia DNI del colegiado y copia DNI de quien recoge.');
      return;
    }

    const tDni = regTerDni.replace(/\D+/g, '').trim();
    const tNom = regTerNombre.trim();
    const tPar = regTerParentesco.trim();
    const tCel = regTerCelular.replace(/\D+/g, '').trim();
    const tObs = regTerObs.trim();

    setGuardandoRegTercero(true);
    try {
      await api.patch(`/distintivo/entregas/${detalleEntregaModal.id}/regularizar-tercero`, {
        ...(tDni ? { terceroDni: tDni } : {}),
        ...(tNom ? { terceroNombreCompleto: tNom } : {}),
        ...(tPar ? { terceroParentesco: tPar } : {}),
        ...(tCel ? { terceroCelular: tCel } : {}),
        ...(tObs ? { observaciones: tObs } : {}),
        cartaPoderBase64: regTerCartaDoc.dataUri,
        cartaPoderNombre: regTerCartaDoc.nombre,
        dniColegiadoBase64: regTerDniColDoc.dataUri,
        dniColegiadoNombre: regTerDniColDoc.nombre,
        dniTerceroBase64: regTerDniTerDoc.dataUri,
        dniTerceroNombre: regTerDniTerDoc.nombre,
      });
      setRegularizarTerceroOpen(false);
      setDetalleEntregaModal((prev) =>
        prev
          ? {
              ...prev,
              tipoEntrega: 'TERCERO',
              regularizacionTerceroHabilitada: false,
              ...(tDni ? { terceroDni: tDni } : {}),
              ...(tNom ? { terceroNombreCompleto: tNom } : {}),
              ...(tPar ? { terceroParentesco: tPar } : {}),
              ...(tCel ? { terceroCelular: tCel } : {}),
              tieneCartaPoder: true,
              cartaPoderNombre: regTerCartaDoc.nombre,
              tieneDniColegiado: true,
              dniColegiadoNombre: regTerDniColDoc.nombre,
              tieneDniTercero: true,
              dniTerceroNombre: regTerDniTerDoc.nombre,
            }
          : null,
      );
      setExitoFlujo(
        `✓ Entrega ${detalleEntregaModal.codigo} regularizada con los documentos de Carta Poder.`,
      );
      void cargarReporte();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message;
      setErrorRegTercero(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo regularizar la entrega.');
    } finally {
      setGuardandoRegTercero(false);
    }
  };

  useEffect(() => {
    setRegularizarTerceroOpen(false);
    setEditarDatosTerceroOpen(false);
    setErrorRegTercero(null);
    setEditandoValeModal(false);
    setNuevoValeModal(detalleEntregaModal?.numeroVale || '');
    setErrorValeModal(null);
    setEditandoPadronModal(false);
    setNuevoPadronModal(detalleEntregaModal?.numeroPadron || '');
    setErrorPadronModal(null);
    setEditandoFechaModal(false);
    setNuevaFechaModal('');
    setErrorFechaModal(null);
    setRegTerDni('');
    setRegTerNombre('');
    setRegTerParentesco('');
    setRegTerCelular('');
    setRegTerObs('');
    setRegTerCartaDoc(null);
    setRegTerDniColDoc(null);
    setRegTerDniTerDoc(null);
  }, [detalleEntregaModal?.id]);

  const handleGuardarValeModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detalleEntregaModal) return;
    const valor = nuevoValeModal.trim();
    if (!valor) {
      setErrorValeModal('Ingrese un número de ticket/vale.');
      return;
    }
    setGuardandoValeModal(true);
    setErrorValeModal(null);
    try {
      await api.patch(`/distintivo/entregas/${detalleEntregaModal.id}/numero-vale`, {
        numeroVale: valor,
      });
      setDetalleEntregaModal((prev) => (prev ? { ...prev, numeroVale: valor } : prev));
      setEditandoValeModal(false);
      setExitoFlujo(`✓ Ticket/Vale de la entrega ${detalleEntregaModal.codigo} actualizado a #${valor}.`);
      void cargarReporte();
      void cargarMisTickets();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message;
      setErrorValeModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar el ticket/vale.');
    } finally {
      setGuardandoValeModal(false);
    }
  };

  const formatInputFechaLima = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .format(d)
      .replace(' ', 'T');
    return parts.slice(0, 16);
  };

  const handleGuardarFechaModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detalleEntregaModal) return;
    const valor = nuevaFechaModal.trim();
    if (!valor) {
      setErrorFechaModal('Seleccione una fecha y hora válida.');
      return;
    }
    setGuardandoFechaModal(true);
    setErrorFechaModal(null);
    try {
      const res = await api.patch(`/distintivo/entregas/${detalleEntregaModal.id}/fecha-entrega`, {
        fechaEntrega: valor,
      });
      const fechaActualizada = res.data?.data?.fechaEntrega || `${valor}:00-05:00`;
      setDetalleEntregaModal((prev) =>
        prev ? { ...prev, fechaEntrega: fechaActualizada } : prev,
      );
      setEditandoFechaModal(false);
      setExitoFlujo(`✓ Fecha de entrega de ${detalleEntregaModal.codigo} actualizada.`);
      void cargarReporte();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message;
      setErrorFechaModal(
        Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar la fecha de entrega.',
      );
    } finally {
      setGuardandoFechaModal(false);
    }
  };

  const handleGuardarPadronModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detalleEntregaModal) return;
    const valor = nuevoPadronModal.trim();
    if (!valor) {
      setErrorPadronModal('Ingrese un número de padrón.');
      return;
    }
    setGuardandoPadronModal(true);
    setErrorPadronModal(null);
    try {
      await api.patch(`/distintivo/entregas/${detalleEntregaModal.id}/numero-padron`, {
        numeroPadron: valor,
      });
      setDetalleEntregaModal((prev) => (prev ? { ...prev, numeroPadron: valor } : prev));
      setEditandoPadronModal(false);
      setExitoFlujo(`✓ N° de Padrón de la entrega ${detalleEntregaModal.codigo} actualizado a #${valor}.`);
      void cargarReporte();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message;
      setErrorPadronModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar el número de padrón.');
    } finally {
      setGuardandoPadronModal(false);
    }
  };

  const handleGuardarDatosTercero = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detalleEntregaModal) return;
    setErrorRegTercero(null);
    const tDni = regTerDni.replace(/\D+/g, '').trim();
    const tNom = regTerNombre.trim();
    const tPar = regTerParentesco.trim();
    const tCel = regTerCelular.replace(/\D+/g, '').trim();
    const tObs = regTerObs.trim();
    if (!tDni && !tNom) {
      setErrorRegTercero('Ingrese al menos el DNI o el nombre completo de la tercera persona.');
      return;
    }

    setGuardandoDatosTercero(true);
    try {
      await api.patch(`/distintivo/entregas/${detalleEntregaModal.id}/datos-tercero`, {
        terceroDni: tDni,
        terceroNombreCompleto: tNom,
        terceroParentesco: tPar,
        terceroCelular: tCel,
        ...(tObs ? { observaciones: tObs } : {}),
      });
      setEditarDatosTerceroOpen(false);
      setDetalleEntregaModal((prev) =>
        prev
          ? {
              ...prev,
              terceroDni: tDni || null,
              terceroNombreCompleto: tNom || null,
              terceroParentesco: tPar || null,
              terceroCelular: tCel || null,
              ...(tObs ? { observaciones: tObs } : {}),
            }
          : null,
      );
      setExitoFlujo(`✓ Datos del tercero actualizados en la entrega ${detalleEntregaModal.codigo}.`);
      void cargarReporte();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message;
      setErrorRegTercero(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudieron actualizar los datos del tercero.');
    } finally {
      setGuardandoDatosTercero(false);
    }
  };

  const handleCambiarATitular = async () => {
    if (!detalleEntregaModal) return;
    setCambiandoATitular(true);
    setErrorRegTercero(null);
    try {
      await api.patch(`/distintivo/entregas/${detalleEntregaModal.id}/cambiar-a-titular`);
      setDetalleEntregaModal((prev) =>
        prev ? { ...prev, tipoEntrega: 'TITULAR' } : null,
      );
      setExitoFlujo(`✓ Entrega ${detalleEntregaModal.codigo} actualizada a TITULAR.`);
      void cargarReporte();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.response?.data?.message;
      setErrorRegTercero(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo cambiar a Titular.');
    } finally {
      setCambiandoATitular(false);
    }
  };

  const handleEliminarLoteTickets = async (loteUid: string, etiqueta: string) => {
    setProcesandoLoteUid(loteUid);
    setErrorTicketsModal(null);
    setExitoTicketsModal(null);
    try {
      await api.delete(`/distintivo/mis-tickets/lote/${encodeURIComponent(loteUid)}`);
      await cargarMisTickets();
      setExitoTicketsModal(`✓ Rango/Ticket ${etiqueta} eliminado correctamente.`);
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setErrorTicketsModal(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo eliminar el rango.');
    } finally {
      setProcesandoLoteUid(null);
    }
  };

  useEffect(() => {
    if (rolUsuario === 'DIRECTORIO') return;
    let mounted = true;
    api
      .get('/distintivo/catalogos')
      .then((res) => {
        if (!mounted) return;
        const cat: DistintivoCatalogos | null = res.data?.data || null;
        setCatalogos(cat);
        if (cat) {
          try {
            localStorage.setItem('distintivo_catalogos_cache', JSON.stringify(cat));
          } catch {}
        }
        const localesAct = cat?.locales || [];
        const localUsuario = usuarioLocalId
          ? localesAct.find((l) => l.id === usuarioLocalId)
          : undefined;
        const localDefault =
          localUsuario || localesAct.find((l) => Boolean(l.almacenId)) || localesAct[0];
        if (sedeFijaBloqueada && localUsuario) {
          setLocalId(localUsuario.id);
          setAlmacenId(localUsuario.almacenId || 0);
        } else if (!esAdminMultiSede && localDefault) {
          setLocalId((prev) => prev || localDefault.id);
          setAlmacenId((prev) => prev || localDefault.almacenId || cat?.almacenes?.[0]?.id || 0);
        }
        if (cat?.combos && cat.combos.length > 0) {
          setModoEntrega((prev) => (prev === 'productos' ? 'combo' : prev));
          setComboSeleccionadoId((prev) => prev ?? cat.combos[0].id);
        }
      })
      .catch(() => {
        if (!mounted) return;
        try {
          const raw = localStorage.getItem('distintivo_catalogos_cache');
          if (raw) {
            setCatalogos(JSON.parse(raw));
          }
        } catch {}
      });
    return () => {
      mounted = false;
    };
  }, [rolUsuario, usuarioLocalId, sedeFijaBloqueada]);

  // Monitorear conectividad del navegador (sin almacenamiento ni sincronización offline)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onlineInicial = navigator.onLine;
    setEnLinea(onlineInicial);
    if (!onlineInicial) {
      setMostrarModalSinConexion(true);
    }
    const onOnline = () => {
      setEnLinea(true);
      setMostrarModalSinConexion(false);
    };
    const onOffline = () => {
      setEnLinea(false);
      setMostrarModalSinConexion(true);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Mostrar mensajes de error, éxito y advertencia centrados en pantalla con SweetAlert2
  useEffect(() => {
    if (errorFlujo) swalError(errorFlujo, 'Atención');
  }, [errorFlujo]);

  useEffect(() => {
    if (exitoFlujo) swalExito(exitoFlujo, 'Operación Exitosa');
  }, [exitoFlujo]);

  useEffect(() => {
    if (errorReporte) swalError(errorReporte, 'Error en Reporte');
  }, [errorReporte]);

  useEffect(() => {
    if (errorTicketsModal) swalError(errorTicketsModal, 'Tickets');
  }, [errorTicketsModal]);

  useEffect(() => {
    if (errorHuella) swalError(errorHuella, 'Huella Digital');
  }, [errorHuella]);

  useEffect(() => {
    if (!diagnosticoSecugen) return;
    if (diagnosticoSecugen.lectorDetectado) {
      swalExito(diagnosticoSecugen.mensaje, 'Lector SecuGen');
    } else {
      swalAdvertencia(diagnosticoSecugen.mensaje, 'Lector SecuGen');
    }
  }, [diagnosticoSecugen]);

  useEffect(() => {
    if (exitoTicketsModal) swalExito(exitoTicketsModal, 'Tickets');
  }, [exitoTicketsModal]);

  useEffect(() => {
    if (mostrarModalSinConexion) {
      swalAdvertencia(
        'No tiene acceso a internet en este momento. Necesita conexión a internet para consultar información y registrar entregas.',
        'SIN CONEXIÓN A INTERNET',
      );
    }
  }, [mostrarModalSinConexion]);

  const reiniciarFlujo = () => {
    setValidacion(null);
    setHuella(null);
    setErrorHuella(null);
    setFirmaBase64(null);
    setFirmaRemota(null);
    setQrFirmaDataUrl(null);
    setHistorialFirmasRecibidas([]);
    setModoFirma('DIGITAL');
    if (firmaCanvasRef.current) {
      const ctx = firmaCanvasRef.current.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, firmaCanvasRef.current.width, firmaCanvasRef.current.height);
      }
    }
    setEntregaRegistrada(null);
    setProductosSeleccionados([]);
    setBusquedaProducto('');
    setDescontarStock(false);
    setComboCantidad(1);
    setComboCodigosRef({});
    setNumeroVale('');
    setValeError(null);
    setNumeroPadron('');
    setPadronError(null);
    if (catalogos?.combos && catalogos.combos.length > 0) {
      setModoEntrega('combo');
      setComboSeleccionadoId(catalogos.combos[0].id);
    } else {
      setModoEntrega('productos');
      setComboSeleccionadoId(null);
    }
    setObservaciones('');
    setErrorFlujo(null);
    setExitoFlujo(null);
    setMostrarExcepcionAdmin(false);
    setMotivoExcepcionAdmin('');
    setMostrarPopupValidacion(false);
    setMostrarAlertaEspecial(false);
    setMostrarAlertaStock(false);
    setTipoEntrega('TITULAR');
    setTerceroDni('');
    setTerceroNombre('');
    setTerceroCelular('');
    setTerceroParentesco('');
    setInfoDniTercero(null);
    setAutorizacionTercero(null);
    setCodigoOtpTercero('');
    setOtpVerificado(false);
    setCartaPoderDoc(null);
    setDniColegiadoDoc(null);
    setDniTerceroDoc(null);
    setDocsRemotosTercero(null);
    setEnlaceInstantaneoTercero(null);
  };

  const agregarProductoSeleccion = (prod: NonNullable<DistintivoCatalogos['productos']>[number]) => {
    setProductosSeleccionados((prev) => {
      if (prev.some((x) => x.productoId === prod.id)) return prev;
      return [
        ...prev,
        {
          productoId: prod.id,
          codigo: prod.codigo,
          nombre: prod.nombre,
          unidadBaseAbreviatura: prod.unidadBaseAbreviatura,
          cantidad: 1,
          codigoReferencia: '',
          observacion: '',
        },
      ];
    });
  };

  const quitarProductoSeleccion = (productoId: number) => {
    setProductosSeleccionados((prev) => prev.filter((x) => x.productoId !== productoId));
  };

  const actualizarProductoSeleccion = (
    productoId: number,
    patch: Partial<{ cantidad: number; codigoReferencia: string; observacion: string }>,
  ) => {
    setProductosSeleccionados((prev) =>
      prev.map((x) => (x.productoId === productoId ? { ...x, ...patch } : x)),
    );
  };

  const productosDisponiblesFiltrados = (catalogos?.productos || []).filter((p) => {
    const q = busquedaProducto.trim().toLowerCase();
    if (!q) return true;
    return (
      p.nombre.toLowerCase().includes(q) ||
      p.codigo.toLowerCase().includes(q) ||
      p.codigoBarras.toLowerCase().includes(q) ||
      p.categoriaNombre.toLowerCase().includes(q)
    );
  });

  // Validación en vivo de stock del Combo seleccionado (feedback inmediato en Frontend)
  const combosDisponibles = catalogos?.combos || [];
  const comboAsignadoRegla = validacion?.comboAsignado || null;
  const comboBloqueadoPorRegla = Boolean(comboAsignadoRegla?.id);

  useEffect(() => {
    if (comboAsignadoRegla?.id) {
      setModoEntrega('combo');
      setComboSeleccionadoId(comboAsignadoRegla.id);
      setComboCantidad(1);
      setComboCodigosRef({});
    }
  }, [comboAsignadoRegla?.id]);

  const comboSeleccionado =
    combosDisponibles.find((c) => c.id === comboSeleccionadoId) || null;

  const comboValidacionComponentes = (comboSeleccionado?.componentes || []).map((comp) => {
    const prodCat = catalogos?.productos?.find((p) => p.id === comp.productoId);
    const stockMinimo = Number(prodCat?.stockMinimo ?? 0);
    const stockDisp = almacenId ? (comp.stockPorAlmacen?.[almacenId] ?? 0) : 0;
    const requerido = Number((comp.cantidad * Math.max(1, Number(comboCantidad) || 1)).toFixed(4));
    const inactivo = !comp.productoActivo;
    const controlaStock = comp.usaStock !== false;
    const sinStock = !inactivo && controlaStock && stockDisp < requerido;
    const bajoMinimo =
      !inactivo && controlaStock && !sinStock && stockMinimo > 0 && stockDisp <= stockMinimo;
    const ok = !inactivo && !sinStock;
    return {
      ...comp,
      stockMinimo,
      controlaStock,
      stockDisp,
      requerido,
      inactivo,
      sinStock,
      bajoMinimo,
      ok,
    };
  });

  const comboComponentesBloqueantes = comboValidacionComponentes.filter((c) => !c.ok);
  const comboComponentesBajoMinimo = comboValidacionComponentes.filter((c) => c.bajoMinimo);
  const comboMensajeBloqueo =
    modoEntrega === 'combo' && comboSeleccionado && comboComponentesBloqueantes.length > 0
      ? `No se puede guardar: ${comboComponentesBloqueantes
          .map((c) =>
            c.inactivo
              ? `el producto "${c.productoNombre}" está dado de baja`
              : `No hay stock suficiente de "${c.productoNombre}" (disponible: ${c.stockDisp} ${c.unidadBaseAbreviatura}, requerido: ${c.requerido} ${c.unidadBaseAbreviatura})`,
          )
          .join('; ')} para completar "${comboSeleccionado.nombre}".`
      : null;

  const seleccionEntregaValida =
    modoEntrega === 'combo'
      ? Boolean(comboSeleccionado && almacenId && comboComponentesBloqueantes.length === 0)
      : productosSeleccionados.length > 0;

  useEffect(() => {
    if (
      validacion?.elegible &&
      !entregaRegistrada &&
      !mostrarAlertaEspecial &&
      modoEntrega === 'combo' &&
      comboSeleccionado &&
      almacenId > 0 &&
      (comboComponentesBloqueantes.length > 0 || comboComponentesBajoMinimo.length > 0)
    ) {
      setMostrarAlertaStock(true);
    }
  }, [
    validacion?.validacionId,
    validacion?.elegible,
    entregaRegistrada,
    mostrarAlertaEspecial,
    modoEntrega,
    comboSeleccionado?.id,
    almacenId,
    comboComponentesBloqueantes.length,
    comboComponentesBajoMinimo.length,
  ]);

  // Paso 1 & 2: Buscar y validar colegiado (verificando primero internet y stock disponible)
  const handleBuscarValidar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setEnLinea(false);
      setMostrarModalSinConexion(true);
      setErrorFlujo(
        'No tiene conexión a internet. Necesita conexión a internet para validar al colegiado y registrar entregas.',
      );
      return;
    }

    const q = termino.trim();
    if (q.length < 3) {
      setErrorFlujo('Ingrese un DNI o número CIP válido (mínimo 3 caracteres).');
      return;
    }

    reiniciarFlujo();
    setBuscando(true);
    if (typeof window !== 'undefined') {
      void Swal.fire({
        title: 'Validando colegiado...',
        html: '<div style="display:flex;flex-direction:column;align-items:center;gap:10px;padding:6px 0;"><div style="width:40px;height:40px;border:4px solid #E2E8F0;border-top-color:#8f0404;border-radius:9999px;animation:spin 0.8s linear infinite;"></div><span style="font-size:13px;color:#475569;">Verificando conexión a internet, stock disponible y requisitos del colegiado...</span></div>',
        allowOutsideClick: false,
        allowEscapeKey: false,
        showConfirmButton: false,
        customClass: {
          popup: 'rounded-xl border border-slate-200 shadow-2xl',
        },
      });
    }
    try {
      // 1. Validar internamente si la sede usa tickets automáticos y si el usuario tiene tickets disponibles
      const catRes = await api.get('/distintivo/catalogos');
      const freshCat: DistintivoCatalogos | null = catRes.data?.data || null;
      if (freshCat) {
        setCatalogos(freshCat);
      }
      const locEfectivoId = localId || usuarioLocalId || 0;
      const locInfo = freshCat?.locales?.find((l) => l.id === locEfectivoId) || null;
      const ticketsAutoActivoEf = locInfo
        ? Boolean(locInfo.ticketsAutoActivo)
        : Boolean(freshCat?.locales?.some((l) => l.ticketsAutoActivo));
      if (ticketsAutoActivoEf) {
        const tktRes = await api.get('/distintivo/mis-tickets');
        const tktData = tktRes.data?.data || null;
        if (tktData) setMisTickets(tktData);
        if (!tktData?.siguienteTicket || (tktData?.disponiblesCount ?? 0) <= 0) {
          Swal.close();
          setModalMisTicketsOpen(true);
          setErrorFlujo(
            'No tiene tickets disponibles asignados a su usuario. Debe registrar nuevos tickets antes de validar o entregar.',
          );
          return;
        }
      }

      // 2. Validar internamente stock en vivo del almacén/sede antes de validar al colegiado
      const almacenEf = almacenId || locInfo?.almacenId || 0;
      if (almacenEf > 0 && freshCat) {
        const comboCheck =
          freshCat.combos?.find((c) => c.id === comboSeleccionadoId) ||
          freshCat.combos?.[0] ||
          null;
        if (comboCheck) {
          const faltantes = (comboCheck.componentes || []).filter((comp) => {
            if (!comp.productoActivo) return true;
            if (comp.usaStock === false) return false;
            const stockDisp = comp.stockPorAlmacen?.[almacenEf] ?? 0;
            return stockDisp < comp.cantidad;
          });
          if (faltantes.length > 0) {
            const detalle = faltantes
              .map((c) =>
                !c.productoActivo
                  ? `"${c.productoNombre}" está dado de baja`
                  : `"${c.productoNombre}" (disponible: ${c.stockPorAlmacen?.[almacenEf] ?? 0} ${c.unidadBaseAbreviatura}, requerido: ${c.cantidad} ${c.unidadBaseAbreviatura})`,
              )
              .join(', ');
            Swal.close();
            setMostrarAlertaStock(true);
            setErrorFlujo(
              `Sin stock suficiente en el almacén seleccionado para "${comboCheck.nombre}": ${detalle}. Ingrese stock en Almacén antes de continuar.`,
            );
            return;
          }
        } else if (freshCat.productos?.length > 0) {
          const algunoConStock = freshCat.productos.some(
            (p) => p.usaStock === false || (p.stockPorAlmacen?.[almacenEf] ?? 0) > 0,
          );
          if (!algunoConStock) {
            Swal.close();
            setMostrarAlertaStock(true);
            setErrorFlujo(
              'No hay stock disponible en el almacén seleccionado. Ingrese stock en Almacén antes de validar al colegiado.',
            );
            return;
          }
        }
      }

      const res = await api.post('/distintivo/validar', { termino: q });
      Swal.close();
      const data: ValidacionDistintivoResult = res.data?.data;
      setValidacion(data);
      setWaCelularCustom(data?.colegiado?.celular || '');
      if (String(data?.colegiado?.tipoAsociado || '').toUpperCase().includes('VITALIC')) {
        setModoFirma('FISICA');
      }

      if (data?.elegible && data?.autorizacionTerceroPrevia) {
        const pre = data.autorizacionTerceroPrevia;
        setTipoEntrega('TERCERO');
        setTerceroDni(pre.terceroDni || '');
        setTerceroNombre(pre.terceroNombreCompleto || '');
        setTerceroCelular(pre.terceroCelular || '');
        setTerceroParentesco(pre.terceroParentesco || '');
        setAutorizacionTercero({
          autorizacionId: pre.autorizacionId,
          codigoVerificacion: pre.codigoVerificacion,
          urlVerificacion: pre.urlVerificacion,
          expiresAt: pre.fechaAceptacionTercero || new Date().toISOString(),
          emailEnviado: true,
          emailError: null,
          whatsappUrl: null,
          celularNormalizado: pre.terceroCelular || data?.colegiado?.celular || null,
        });
        setOtpVerificado(pre.estado === 'VERIFICADO');
        setDocsRemotosTercero(pre.documentos);
      }
      const yaEntregado = Boolean(
        data?.casosEspeciales?.entregaPrevia?.existe ||
          data?.condicionDetectada === 'YA_ENTREGADO',
      );
      const codigosAlertaEspecial = new Set([
        'FALLECIDO',
        'SUSPENDIDO',
        'TRANSFERIDO',
        'TRANSFERIDO_A_CUSCO',
        'TEMPORAL',
        'TEMPORAL_PAGO_VIGENTE',
      ]);
      const tieneEstadoEspecial = Boolean(
        !yaEntregado &&
          data?.alertas?.some((al) => codigosAlertaEspecial.has(al.codigo)),
      );
      setMostrarAlertaEspecial(tieneEstadoEspecial);
      setMostrarPopupValidacion(yaEntregado || (!data?.elegible && !tieneEstadoEspecial));
    } catch (err: any) {
      Swal.close();
      if (esErrorDeRedOServidorCaido(err)) {
        setEnLinea(false);
        setMostrarModalSinConexion(true);
        setErrorFlujo(
          'No tiene conexión a internet. Necesita conexión a internet para validar al colegiado.',
        );
      } else {
        const msg = err.response?.data?.message || err.response?.data?.error;
        setErrorFlujo(
          Array.isArray(msg)
            ? msg.join('. ')
            : msg || `Error al buscar colegiado (HTTP ${err.response.status}).`,
        );
      }
    } finally {
      setBuscando(false);
    }
  };

  const handleEnviarWhatsappValidacion = async () => {
    if (!validacion || enviandoWhatsappValidacion) return;
    setErrorFlujo(null);
    setEnviandoWhatsappValidacion(true);
    try {
      const res = await api.post('/distintivo/validaciones/whatsapp', {
        validacionId: validacion.validacionId,
        celularDestino: waCelularCustom.trim() || undefined,
      });
      const url = res.data?.data?.whatsappUrl;
      if (url) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (err: any) {
      setErrorFlujo(
        err.response?.data?.message || 'Ingrese un número de celular válido para abrir WhatsApp Web.',
      );
    } finally {
      setEnviandoWhatsappValidacion(false);
    }
  };

  // Paso 3A: Diagnóstico y captura biométrica SecuGen
  const handleProbarSecuGen = async () => {
    setProbandoSecugen(true);
    setErrorHuella(null);
    try {
      const diag = await verificarConexionSecuGen(secugenUrl.trim() || SECUGEN_DEFAULT_URL);
      setDiagnosticoSecugen(diag);
      if (diag.urlActiva) {
        setSecugenUrl(diag.urlActiva);
        try {
          localStorage.setItem('secugen_webapi_url', diag.urlActiva);
        } catch {}
      }
    } finally {
      setProbandoSecugen(false);
    }
  };

  const handleBuscarDniTercero = async (dniOverride?: string) => {
    const dniLimpio = (dniOverride ?? terceroDni).replace(/\D/g, '').trim();
    if (!/^\d{8}$/.test(dniLimpio)) {
      setInfoDniTercero({
        mensaje: 'Ingrese un DNI de 8 dígitos para buscar.',
        tipo: 'warn',
      });
      return;
    }
    setBuscandoDniTercero(true);
    setInfoDniTercero(null);
    try {
      const res = await api.get(`/distintivo/tercero/buscar-dni/${dniLimpio}`);
      const d = res.data?.data;
      if (d?.encontrado && d?.nombreCompleto) {
        setTerceroNombre(d.nombreCompleto);
        if (d.celular && !terceroCelular.trim()) {
          setTerceroCelular(d.celular);
        }
        if (d.parentescoSugerido && !terceroParentesco.trim()) {
          setTerceroParentesco(d.parentescoSugerido);
        }
        if (d.fuente === 'LOCAL_TERCERO') {
          setInfoDniTercero({
            mensaje: `✓ Registrado en el sistema (${d.entregasPreviasComoTercero || 0} entrega(s) previa(s) como tercero).`,
            tipo: 'local',
          });
        } else if (d.fuente === 'LOCAL_LEGACY') {
          setInfoDniTercero({
            mensaje: '✓ Encontrado en el padrón CIP.',
            tipo: 'local',
          });
        } else {
          setInfoDniTercero({
            mensaje: '✓ Encontrado vía API externa (RENIEC).',
            tipo: 'externo',
          });
        }
      } else {
        setInfoDniTercero({
          mensaje: d?.requiereTokenExterno
            ? 'No figura en registros previos del sistema. Ingrese el nombre manualmente (o configure DNI_API_TOKEN).'
            : 'No encontrado. Ingrese el nombre manualmente.',
          tipo: 'warn',
        });
      }
    } catch {
      setInfoDniTercero({
        mensaje: 'No se pudo consultar el DNI. Puede ingresar el nombre manualmente.',
        tipo: 'warn',
      });
    } finally {
      setBuscandoDniTercero(false);
    }
  };

  const leerArchivoAdjunto = (
    file: File | null,
    setter: (v: { nombre: string; dataUri: string } | null) => void,
    etiqueta: string,
  ) => {
    if (!file) {
      setter(null);
      return;
    }
    const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
    if (!allowed.includes(file.type)) {
      setErrorFlujo(`El archivo de ${etiqueta} debe ser PDF, JPG, PNG o WebP.`);
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorFlujo(`El archivo de ${etiqueta} supera el tamaño máximo de 5 MB.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUri = String(reader.result || '');
      setter({ nombre: file.name, dataUri });
      setErrorFlujo(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSolicitarCodigoTercero = async () => {
    if (!validacion) return;
    if (!/^\d{8,12}$/.test(terceroDni.trim())) {
      setErrorFlujo('Ingrese un DNI válido de quien recoge (8 a 12 dígitos).');
      return;
    }
    if (terceroNombre.trim().length < 4) {
      setErrorFlujo('Ingrese el nombre completo de quien recoge.');
      return;
    }
    const cDni = String(validacion.colegiado.dni || '').replace(/\D+/g, '').trim();
    const tDni = terceroDni.replace(/\D+/g, '').trim();
    if (cDni && tDni && cDni === tDni) {
      setErrorFlujo('Debe ingresar el DNI de la persona que recoge, no el del colegiado titular.');
      return;
    }
    const cNom = normalizarTextoComparacion(validacion.colegiado.nombreCompleto);
    const tNom = normalizarTextoComparacion(terceroNombre);
    if (cNom && tNom && cNom === tNom) {
      setErrorFlujo('Debe ingresar el nombre de la persona que recoge, no el del colegiado titular.');
      return;
    }
    setEnviandoOtpTercero(true);
    setErrorFlujo(null);
    setExitoFlujo(null);
    try {
      const res = await api.post('/distintivo/tercero/solicitar-codigo', {
        validacionId: validacion.validacionId,
        terceroDni: terceroDni.trim(),
        terceroNombreCompleto: terceroNombre.trim(),
        terceroCelular: terceroCelular.trim() || undefined,
        terceroParentesco: terceroParentesco.trim() || undefined,
        canalEnvio: 'WHATSAPP',
        celularDestino: waCelularCustom.trim() || undefined,
      });
      const data: AutorizacionTerceroResult = res.data?.data;
      setAutorizacionTercero(data);
      setOtpVerificado(true);
      setCodigoOtpTercero('');
      setDocsRemotosTercero(null);
      setEnlaceInstantaneoTercero(null);
      setExitoFlujo(
        `Enlace generado (${data.codigoVerificacion}). Envíelo por WhatsApp o ábralo para subir los 3 documentos.`,
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorFlujo(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo generar el código de autorización.');
    } finally {
      setEnviandoOtpTercero(false);
    }
  };

  const handleVerificarCodigoTercero = async () => {
    if (!autorizacionTercero) return;
    if (!/^\d{6}$/.test(codigoOtpTercero.trim())) {
      setErrorFlujo('Ingrese el código de autorización de 6 dígitos.');
      return;
    }
    setVerificandoOtpTercero(true);
    setErrorFlujo(null);
    try {
      await api.post('/distintivo/tercero/verificar-codigo', {
        autorizacionId: autorizacionTercero.autorizacionId,
        codigoOtp: codigoOtpTercero.trim(),
      });
      setOtpVerificado(true);
      await handleSincronizarEstadoTercero(autorizacionTercero.autorizacionId);
      setExitoFlujo(
        `Autorización verificada correctamente (Código de plataforma: ${autorizacionTercero.codigoVerificacion}).`,
      );
    } catch (err: any) {
      const msg = err.response?.data?.message;
      setErrorFlujo(Array.isArray(msg) ? msg.join('. ') : msg || 'Código de autorización inválido.');
    } finally {
      setVerificandoOtpTercero(false);
    }
  };

  const handleSincronizarEstadoTercero = async (autIdParam?: number) => {
    const autId = autIdParam || autorizacionTercero?.autorizacionId;
    if (!autId) return;
    setConsultandoEstadoTercero(true);
    try {
      const res = await api.get(`/distintivo/tercero/${autId}/estado`);
      const d = res.data?.data;
      if (d?.documentos) {
        setDocsRemotosTercero(d.documentos);
      }
    } catch {
      // silencioso
    } finally {
      setConsultandoEstadoTercero(false);
    }
  };

  const abrirModalEliminarDocsTercero = () => {
    setTextoConfirmarEliminarDocs('');
    setMostrarModalEliminarDocsTercero(true);
  };

  const handleEliminarTodosDocsTercero = async () => {
    if (textoConfirmarEliminarDocs.trim().toLowerCase() !== 'eliminar') return;
    setEliminandoDocsTercero(true);
    setErrorFlujo(null);
    try {
      const autId =
        autorizacionTercero?.autorizacionId ??
        validacion?.autorizacionTerceroPrevia?.autorizacionId;
      if (autId) {
        await api.delete(`/distintivo/tercero/${autId}/documentos`);
      }
      setAutorizacionTercero(null);
      setDocsRemotosTercero(null);
      setCartaPoderDoc(null);
      setDniColegiadoDoc(null);
      setDniTerceroDoc(null);
      setEnlaceInstantaneoTercero(null);
      setTerceroDni('');
      setTerceroNombre('');
      setTerceroParentesco('');
      setTerceroCelular('');
      setCodigoOtpTercero('');
      setOtpVerificado(false);
      setValidacion((prev) =>
        prev ? { ...prev, autorizacionTerceroPrevia: null } : prev,
      );
      setTipoEntrega('TITULAR');
      setMostrarModalEliminarDocsTercero(false);
      setTextoConfirmarEliminarDocs('');
      setExitoFlujo(
        '✓ Documentos de tercero eliminados correctamente. Puede registrar la entrega directa al colegiado titular.',
      );
    } catch (err: any) {
      setErrorFlujo(
        err.response?.data?.message ||
          err.friendlyMessage ||
          'No se pudieron eliminar los documentos de tercero.',
      );
    } finally {
      setEliminandoDocsTercero(false);
    }
  };

  const convertirArchivoAPngDataUri = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      if (!file.type.startsWith('image/')) {
        reject(new Error('Solo se permiten archivos de imagen (PNG, JPG o WEBP).'));
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error('La imagen no debe superar los 5 MB.'));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxSide = 450;
          let w = img.width || 300;
          let h = img.height || 300;
          if (w > maxSide || h > maxSide) {
            const ratio = Math.min(maxSide / w, maxSide / h);
            w = Math.max(1, Math.round(w * ratio));
            h = Math.max(1, Math.round(h * ratio));
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('No se pudo procesar la imagen seleccionada.'));
            return;
          }
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/png'));
        };
        img.onerror = () => reject(new Error('No se pudo leer la imagen seleccionada.'));
        img.src = String(reader.result || '');
      };
      reader.onerror = () => reject(new Error('Error al leer el archivo de imagen.'));
      reader.readAsDataURL(file);
    });

  const subirBiometriaRapida = async (
    entregaId: number,
    tipo: 'huella' | 'firma',
    file: File | null,
  ) => {
    if (!file || !esAdminMultiSede) return;
    const key = `${entregaId}-${tipo}`;
    setSubiendoBiometriaKey(key);
    setErrorReporte(null);
    try {
      const dataUri = await convertirArchivoAPngDataUri(file);
      const cleanBase64 = dataUri.replace(/^data:image\/png;base64,/, '');
      await api.patch(`/distintivo/entregas/${entregaId}/biometria`, {
        ...(tipo === 'huella' ? { huellaPngBase64: dataUri } : { firmaBase64: dataUri }),
      });
      setReporte((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.map((it) =>
                it.id === entregaId
                  ? {
                      ...it,
                      ...(tipo === 'huella'
                        ? { huellaRegistrada: true, huellaPngBase64: cleanBase64 }
                        : { firmaRegistrada: true, firmaBase64: cleanBase64 }),
                    }
                  : it,
              ),
            }
          : prev,
      );
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message;
      setErrorReporte(
        Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo actualizar la huella o firma.',
      );
    } finally {
      setSubiendoBiometriaKey((curr) => (curr === key ? null : curr));
    }
  };

  const handleVerDocumentoTerceroInterno = async (
    entregaId: number,
    tipo: 'carta-poder' | 'dni-colegiado' | 'dni-tercero',
  ) => {
    try {
      const res = await api.get(`/distintivo/entregas/${entregaId}/documento/${tipo}`, {
        responseType: 'blob',
      });
      const url = window.URL.createObjectURL(res.data);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      setErrorReporte(err.response?.data?.message || 'No se pudo abrir el documento adjunto.');
    }
  };

  const handleCapturarHuella = async () => {
    setErrorHuella(null);
    setCapturandoHuella(true);
    try {
      localStorage.setItem('secugen_webapi_url', secugenUrl.trim() || SECUGEN_DEFAULT_URL);
      const res = await capturarHuellaSecuGen({
        endpointUrl: secugenUrl.trim() || SECUGEN_DEFAULT_URL,
        timeoutMs: 12000,
        calidadMinima: 50,
      });
      setHuella(res);
      if (res.urlUsada) {
        setSecugenUrl(res.urlUsada);
        try {
          localStorage.setItem('secugen_webapi_url', res.urlUsada);
        } catch {}
      }
      setDiagnosticoSecugen({
        servicioActivo: true,
        lectorDetectado: true,
        urlActiva: res.urlUsada,
        dispositivo: res.dispositivo,
        mensaje: `Huella capturada correctamente desde ${res.dispositivo}.`,
      });
    } catch (err: any) {
      setErrorHuella(err?.message || 'Error al capturar la huella desde el lector SecuGen.');
    } finally {
      setCapturandoHuella(false);
    }
  };

  const validarNumeroVale = async (valorRaw: string): Promise<boolean> => {
    const val = valorRaw.trim();
    if (!val) {
      setValeError('El N° de Vale es obligatorio.');
      return false;
    }
    if (!/^[A-Za-z0-9-]+$/.test(val)) {
      setValeError('El N° de Vale solo debe contener letras, números o guiones.');
      return false;
    }
    setValidandoVale(true);
    try {
      const res = await api.get('/distintivo/entregas/validar-vale', {
        params: { numeroVale: val },
      });
      const data = res.data?.data;
      if (data && data.disponible === false) {
        setValeError(data.mensaje || `El N° de Vale "${val}" ya fue registrado.`);
        return false;
      }
      setValeError(null);
      return true;
    } catch {
      return true;
    } finally {
      setValidandoVale(false);
    }
  };

  const validarNumeroPadron = async (valorRaw: string): Promise<boolean> => {
    const val = valorRaw.trim();
    if (!val) {
      setPadronError('El N° de Padrón es obligatorio.');
      return false;
    }
    if (!/^\d+$/.test(val)) {
      setPadronError('El N° de Padrón solo debe contener números.');
      return false;
    }
    setValidandoPadron(true);
    try {
      const res = await api.get('/distintivo/entregas/validar-padron', {
        params: {
          numeroPadron: val,
          ...(localId ? { localId } : {}),
        },
      });
      const data = res.data?.data;
      if (data && data.disponible === false) {
        setPadronError(data.mensaje || `El N° de Padrón "${val}" ya fue registrado.`);
        return false;
      }
      setPadronError(null);
      return true;
    } catch {
      return true;
    } finally {
      setValidandoPadron(false);
    }
  };

  // Confirmar y registrar entrega
  const handleRegistrarEntrega = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validacion || !validacion.elegible) return;

    if (modoEntrega === 'combo') {
      if (!comboSeleccionado) {
        setErrorFlujo('Debe seleccionar un Combo (Kit) para realizar la entrega.');
        return;
      }
      if (!almacenId) {
        setErrorFlujo('Debe seleccionar un Almacén de Despacho para descontar el stock del combo.');
        return;
      }
      if (comboMensajeBloqueo) {
        setErrorFlujo(comboMensajeBloqueo);
        setMostrarAlertaStock(true);
        return;
      }
    } else if (productosSeleccionados.length === 0) {
      setErrorFlujo('Debe seleccionar al menos un producto del catálogo de Almacén para entregar.');
      return;
    }

    const tieneCartaPoderOk = Boolean(cartaPoderDoc || docsRemotosTercero?.cartaPoder);
    const tieneDniColegiadoOk = Boolean(dniColegiadoDoc || docsRemotosTercero?.dniColegiado);
    const tieneDniTerceroOk = Boolean(dniTerceroDoc || docsRemotosTercero?.dniTercero);

    if (esAdminMultiSede && !localId) {
      setErrorFlujo('Primero debe indicar desde qué sede / almacén realizará la entrega.');
      return;
    }

    const esVitalicioEntrega = String(validacion?.colegiado?.tipoAsociado || '')
      .toUpperCase()
      .includes('VITALIC');

    if (tipoEntrega === 'TITULAR' && huelleroActivoSede && !huella) {
      setErrorFlujo('Paso en secuencia: debe capturar primero la huella digital con el lector SecuGen.');
      return;
    }
    if (
      tipoEntrega === 'TITULAR' &&
      firmaActivaSede &&
      !esVitalicioEntrega &&
      modoFirma === 'DIGITAL' &&
      !firmaBase64 &&
      firmaRemota?.estado !== 'FIRMADO'
    ) {
      setErrorFlujo(
        'Paso en secuencia: capture la firma digital (por celular WhatsApp o en pantalla), o seleccione "Firma Física en Padrón / Papel" si por edad no puede firmar digitalmente.',
      );
      return;
    }
    if (tipoEntrega === 'TERCERO') {
      if (!/^\d{8,12}$/.test(terceroDni.trim())) {
        setErrorFlujo('Ingrese el DNI válido (8 a 12 dígitos) de la persona que recoge.');
        return;
      }
      if (terceroNombre.trim().length < 4) {
        setErrorFlujo('Ingrese el nombre completo de la persona que recoge.');
        return;
      }
      const cDni = String(validacion.colegiado.dni || '').replace(/\D+/g, '').trim();
      const tDni = terceroDni.replace(/\D+/g, '').trim();
      if (cDni && tDni && cDni === tDni) {
        setErrorFlujo('Debe ingresar el DNI de la persona que recoge, no el del colegiado titular.');
        return;
      }
      const cNom = normalizarTextoComparacion(validacion.colegiado.nombreCompleto);
      const tNom = normalizarTextoComparacion(terceroNombre);
      if (cNom && tNom && cNom === tNom) {
        setErrorFlujo('Debe ingresar el nombre de la persona que recoge, no el del colegiado titular.');
        return;
      }
      if (!tieneCartaPoderOk || !tieneDniColegiadoOk || !tieneDniTerceroOk) {
        setErrorFlujo('Debe adjuntar desde el sistema (o mediante el enlace) los 3 documentos obligatorios: Carta Poder, copia de DNI del colegiado y copia de DNI de quien recoge.');
        return;
      }
    }
    let valeManualLimpio = '';
    if (ticketsAutoActivoSede) {
      const siguienteTicketAuto = misTickets?.siguienteTicket || null;
      if (!siguienteTicketAuto) {
        setValeError('No tiene tickets disponibles asignados a su usuario.');
        setErrorFlujo('No tiene tickets disponibles. Registre nuevos tickets antes de guardar la entrega.');
        setModalMisTicketsOpen(true);
        return;
      }
    } else {
      valeManualLimpio = numeroVale.trim();
      if (!valeManualLimpio) {
        setValeError('El N° de Vale es obligatorio para registrar la entrega.');
        setErrorFlujo('Debe ingresar el N° de Vale (Ticket) antes de registrar la entrega.');
        return;
      }
      const valeOk = await validarNumeroVale(valeManualLimpio);
      if (!valeOk) {
        setErrorFlujo('El N° de Vale ingresado ya existe o no es válido. Ingrese uno diferente.');
        return;
      }
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setEnLinea(false);
      setMostrarModalSinConexion(true);
      setErrorFlujo(
        'No tiene conexión a internet. Necesita conexión a internet para registrar la entrega.',
      );
      return;
    }
    const padronLimpio = numeroPadron.trim();
    const requierePadronEntrega = esVitalicioEntrega || padronActivoSede;
    if (requierePadronEntrega) {
      if (!padronLimpio) {
        setPadronError(
          esVitalicioEntrega
            ? 'El N° de Padrón es obligatorio para Vitalicios.'
            : 'El N° de Padrón es obligatorio para esta sede.',
        );
        setErrorFlujo('Debe ingresar el N° de Padrón antes de registrar la entrega.');
        return;
      }
      const padronOk = await validarNumeroPadron(padronLimpio);
      if (!padronOk) {
        setErrorFlujo('El N° de Padrón ingresado ya existe. Ingrese uno diferente.');
        return;
      }
    }

    const payloadBase = {
      ...(!ticketsAutoActivoSede && valeManualLimpio ? { numeroVale: valeManualLimpio } : {}),
      ...(requierePadronEntrega && padronLimpio ? { numeroPadron: padronLimpio } : {}),
      validacionId: validacion.validacionId,
      tipoEntrega,
      ...(tipoEntrega === 'TERCERO'
        ? {
            ...(autorizacionTercero?.autorizacionId
              ? { autorizacionTerceroId: autorizacionTercero.autorizacionId }
              : {}),
            terceroDni: terceroDni.trim(),
            terceroNombre: terceroNombre.trim(),
            ...(terceroParentesco.trim() ? { terceroParentesco: terceroParentesco.trim() } : {}),
            ...(terceroCelular.trim() ? { terceroCelular: terceroCelular.trim() } : {}),
            ...(cartaPoderDoc
              ? { cartaPoderBase64: cartaPoderDoc.dataUri, cartaPoderNombre: cartaPoderDoc.nombre }
              : {}),
            ...(dniColegiadoDoc
              ? { dniColegiadoBase64: dniColegiadoDoc.dataUri, dniColegiadoNombre: dniColegiadoDoc.nombre }
              : {}),
            ...(dniTerceroDoc
              ? { dniTerceroBase64: dniTerceroDoc.dataUri, dniTerceroNombre: dniTerceroDoc.nombre }
              : {}),
          }
        : {}),
      ...(huella
        ? {
            huellaPngBase64: huella.pngBase64,
            huellaTemplateBase64: huella.templateBase64 || undefined,
            huellaCalidad: huella.calidad,
            huellaNfiq: huella.nfiq ?? undefined,
            huellaDispositivo: huella.dispositivo,
          }
        : {}),
      ...(modoFirma === 'DIGITAL'
        ? firmaRemota?.estado === 'FIRMADO'
          ? { firmaRemotaId: firmaRemota.firmaRemotaId }
          : firmaBase64
            ? { firmaBase64 }
            : {}
        : {}),
      observaciones:
        modoFirma === 'FISICA'
          ? [observaciones.trim(), '[FIRMA FÍSICA EN PADRÓN / PAPEL]'].filter(Boolean).join(' • ')
          : observaciones.trim() || undefined,
    };

    const comboCodigosLimpios: Record<string, string> = {};
    for (const [prodId, ref] of Object.entries(comboCodigosRef)) {
      if (ref.trim().length > 0) {
        comboCodigosLimpios[prodId] = ref.trim();
      }
    }

    const payload =
      modoEntrega === 'combo' && comboSeleccionado
        ? {
            ...payloadBase,
            localId: localId || undefined,
            almacenId,
            descontarStock: true,
            comboId: comboSeleccionado.id,
            comboCantidad: Math.max(1, Math.min(20, Number(comboCantidad) || 1)),
            comboCodigosReferencia:
              Object.keys(comboCodigosLimpios).length > 0 ? comboCodigosLimpios : undefined,
          }
        : {
            ...payloadBase,
            localId: localId || undefined,
            almacenId: almacenId || undefined,
            descontarStock: descontarStock && Boolean(almacenId),
            productos: productosSeleccionados.map((p) => ({
              productoId: p.productoId,
              cantidad: Math.max(1, Number(p.cantidad) || 1),
              codigoReferencia: p.codigoReferencia.trim() || undefined,
              observacion: p.observacion.trim() || undefined,
            })),
          };

    setRegistrandoEntrega(true);
    setErrorFlujo(null);
    setExitoFlujo(null);
    try {

      const res = await api.post('/distintivo/entregas', payload);
      const det: EntregaDistintivoDetalle = res.data?.data;
      reiniciarFlujo();
      setTermino('');
      void cargarMisTickets();
      setExitoFlujo(
        `✓ Entrega ${det.codigo}${det.numeroVale ? ` (Vale #${det.numeroVale})` : ''} de ${det.nombreCompleto} guardada correctamente${
          modoEntrega === 'combo' && comboSeleccionado
            ? ` (Combo "${comboSeleccionado.nombre}" — stock descontado)`
            : ''
        }. Puede buscar al siguiente colegiado.`,
      );
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
      // Refrescar catálogos para actualizar stock disponible en vivo
      api
        .get('/distintivo/catalogos')
        .then((r) => setCatalogos(r.data?.data || null))
        .catch(() => {});
    } catch (err: any) {
      if (esErrorDeRedOServidorCaido(err)) {
        setEnLinea(false);
        setMostrarModalSinConexion(true);
        setErrorFlujo(
          'No tiene conexión a internet. Necesita conexión a internet para registrar la entrega.',
        );
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      } else {
        const msg = err.response?.data?.message;
        setErrorFlujo(Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo registrar la entrega.');
      }
    } finally {
      setRegistrandoEntrega(false);
    }
  };

  const handleAbrirWhatsappConfirmacion = async (notifId: number | null, url: string | null) => {
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
    if (notifId) {
      try {
        await api.patch(`/distintivo/notificaciones/${notifId}/confirmar-whatsapp`);
        if (entregaRegistrada && entregaRegistrada.notificacionWhatsapp?.id === notifId) {
          setEntregaRegistrada((prev) =>
            prev
              ? {
                  ...prev,
                  notificacionWhatsapp: prev.notificacionWhatsapp
                    ? { ...prev.notificacionWhatsapp, estado: 'ENVIADO', enviadoAt: new Date().toISOString() }
                    : null,
                }
              : null,
          );
        }
        if (tab === 'reporte') cargarReporte();
      } catch {}
    }
  };

  const handleReenviarCorreoPostEntrega = async () => {
    if (!entregaRegistrada) return;
    setReenviandoEmail(true);
    setErrorFlujo(null);
    try {
      const res = await api.post(
        `/distintivo/entregas/${entregaRegistrada.id}/reenviar-notificacion`,
        { canal: 'EMAIL' },
      );
      if (res.data?.data?.entrega) setEntregaRegistrada(res.data.data.entrega);
      if (res.data?.data?.sent) {
        setExitoFlujo('Correo de confirmación reenviado exitosamente.');
      } else {
        setErrorFlujo(`El reenvío de correo falló: ${res.data?.data?.error || 'Revise SMTP'}`);
      }
    } catch (err: any) {
      setErrorFlujo(err.response?.data?.message || 'Error al reenviar correo.');
    } finally {
      setReenviandoEmail(false);
    }
  };

  // ================= PESTAÑA 2: CARGA Y EXPORTACIÓN DE REPORTE =================
  const buildReporteParams = useCallback(() => {
    const params: Record<string, any> = {
      page,
      limit,
      estado: fltEstado,
      estadoEmail: fltEstadoEmail,
      estadoWhatsapp: fltEstadoWa,
    };
    if (fltLocalId) params.localId = Number(fltLocalId);
    if (fltDni.trim()) params.dni = fltDni.trim();
    if (fltCip.trim()) params.cip = fltCip.trim();
    if (fltNombre.trim()) params.nombre = fltNombre.trim();
    if (fltCapitulo.trim()) params.capitulo = fltCapitulo.trim();
    if (fltFechaDesde) params.fechaDesde = fltFechaDesde;
    if (fltFechaHasta) params.fechaHasta = fltFechaHasta;
    if (fltCondicion !== 'TODOS') params.condicion = fltCondicion;
    if (fltUsuarioId) params.usuarioId = fltUsuarioId;
    if (fltTipoEntrega !== 'TODOS') params.tipoEntrega = fltTipoEntrega;
    if (fltCartaPoder !== 'TODOS') params.cartaPoder = fltCartaPoder;
    if (fltCodigoVerif.trim()) params.codigoVerificacion = fltCodigoVerif.trim();
    if (fltNumeroVale.trim()) params.numeroVale = fltNumeroVale.trim();
    return params;
  }, [
    page,
    limit,
    fltLocalId,
    fltEstado,
    fltEstadoEmail,
    fltEstadoWa,
    fltDni,
    fltCip,
    fltNombre,
    fltCapitulo,
    fltFechaDesde,
    fltFechaHasta,
    fltCondicion,
    fltUsuarioId,
    fltTipoEntrega,
    fltCartaPoder,
    fltCodigoVerif,
    fltNumeroVale,
  ]);

  const cargarReporte = useCallback(async () => {
    if (rolUsuario === 'DIRECTORIO') return;
    setLoadingReporte(true);
    setErrorReporte(null);
    try {
      const [res, resCtrl, resUsuarios] = await Promise.all([
        api.get('/distintivo/reporte', { params: buildReporteParams() }),
        api.get('/distintivo/control-locales').catch(() => ({ data: { data: [] } })),
        api
          .get('/distintivo/reporte/por-usuario', { params: buildReporteParams() })
          .catch(() => ({ data: { data: null } })),
      ]);
      setReporte(res.data?.data || null);
      setControlLocales(resCtrl.data?.data || []);
      setResumenUsuarios(resUsuarios.data?.data || null);
    } catch (err: any) {
      setErrorReporte(err.response?.data?.message || 'No se pudo cargar el reporte de distintivos.');
    } finally {
      setLoadingReporte(false);
    }
  }, [buildReporteParams, rolUsuario]);

  const cargarReporteRef = useRef(cargarReporte);
  cargarReporteRef.current = cargarReporte;

  useEffect(() => {
    if (tab === 'reporte' && rolUsuario) {
      void cargarReporteRef.current();
    }
  }, [tab, rolUsuario, page, limit]);

  const handleExportar = async (formato: 'excel' | 'pdf' | 'csv') => {
    setExportando(formato);
    setErrorReporte(null);
    try {
      const map = {
        excel: {
          ep: '/distintivo/reporte/exportar-excel',
          mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          ext: 'xlsx',
        },
        pdf: {
          ep: '/distintivo/reporte/exportar-pdf',
          mime: 'application/pdf',
          ext: 'pdf',
        },
        csv: {
          ep: '/distintivo/reporte/exportar-csv',
          mime: 'text/csv;charset=utf-8',
          ext: 'csv',
        },
      }[formato];

      const res = await api.get(map.ep, {
        params: buildReporteParams(),
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: map.mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `reporte-distintivo-${new Date().toISOString().slice(0, 10)}.${map.ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setErrorReporte(err.response?.data?.message || `Error al exportar en ${formato.toUpperCase()}.`);
    } finally {
      setExportando(null);
    }
  };

  const handleExportarResumenUsuariosPdf = async () => {
    setExportandoPdfUsuarios(true);
    setErrorReporte(null);
    try {
      const res = await api.get('/distintivo/reporte/por-usuario/exportar-pdf', {
        params: buildReporteParams(),
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `cuadro-estadistico-usuarios-${new Date().toISOString().slice(0, 10)}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setErrorReporte(
        err.response?.data?.message || 'No se pudo generar el PDF del cuadro estadístico por usuario.',
      );
    } finally {
      setExportandoPdfUsuarios(false);
    }
  };

  const handleExportarCierreUsuarioPdf = async (
    usuarioIdOverride?: string,
    nombreUsuario?: string,
    modo: 'descargar' | 'ver' = 'descargar',
  ) => {
    setExportandoPdfUsuarios(true);
    setErrorReporte(null);
    try {
      const params = {
        ...buildReporteParams(),
        ...(usuarioIdOverride ? { usuarioId: usuarioIdOverride } : {}),
      };
      const res = await api.get('/distintivo/reporte/mi-cierre-pdf', {
        params,
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      if (modo === 'ver') {
        window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        const a = document.createElement('a');
        a.href = url;
        const slug = nombreUsuario
          ? `-${nombreUsuario.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}`
          : '';
        a.download = `cierre-entregas${slug}-${new Date().toISOString().slice(0, 10)}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      setErrorReporte(
        err.response?.data?.message || 'No se pudo generar el PDF de cierre por usuario.',
      );
    } finally {
      setExportandoPdfUsuarios(false);
    }
  };

  const handleReenviarDesdeReporte = async (item: ReporteDistintivoItem, canal: 'EMAIL' | 'WHATSAPP') => {
    setProcesandoAccionId(item.id);
    setErrorReporte(null);
    try {
      const res = await api.post(`/distintivo/entregas/${item.id}/reenviar-notificacion`, { canal });
      const d = res.data?.data;
      if (canal === 'WHATSAPP' && d?.whatsappUrl) {
        window.open(d.whatsappUrl, '_blank', 'noopener,noreferrer');
      } else if (canal === 'EMAIL' && !d?.sent) {
        setErrorReporte(`Error al reenviar correo a ${item.emailColegiado}: ${d?.error || 'Revise SMTP'}`);
      }
      await cargarReporte();
    } catch (err: any) {
      setErrorReporte(err.response?.data?.message || 'Error al reenviar notificación.');
    } finally {
      setProcesandoAccionId(null);
    }
  };

  const handleAnularEntrega = async (entregaId: number) => {
    if (motivoAnulacion.trim().length < 5) {
      setErrorReporte('Ingrese un motivo de anulación de al menos 5 caracteres.');
      return;
    }
    setProcesandoAccionId(entregaId);
    setErrorReporte(null);
    try {
      await api.patch(`/distintivo/entregas/${entregaId}/anular`, {
        motivoAnulacion: motivoAnulacion.trim(),
      });
      setAnulandoId(null);
      setMotivoAnulacion('');
      await cargarReporte();
    } catch (err: any) {
      setErrorReporte(err.response?.data?.message || 'No se pudo anular la entrega.');
    } finally {
      setProcesandoAccionId(null);
    }
  };

  if (rolUsuario === 'DIRECTORIO') {
    return (
      <div className="card space-y-2 border-red-200 bg-red-50/40">
        <h1 className="text-lg font-bold text-error">Acceso Restringido</h1>
        <p className="text-sm text-text-main">
          El perfil <strong>DIRECTORIO</strong> no tiene permisos habilitados para operar el submódulo Distintivo.
        </p>
      </div>
    );
  }

  const puedeAnular = ROLES_ANULACION.includes(rolUsuario);

  return (
    <div className="space-y-6">
      {/* Modal centrado en medio de la pantalla cuando no hay conexión */}

      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-xs text-text-sec mb-1">
            <span>Operaciones</span> <span className="mx-1">/</span>
            <span>Distintivo Institucional</span>
            {ocultarTabs && vistaInicial === 'reporte' && (
              <>
                <span className="mx-1">/</span>
                <span className="text-text-main font-medium">Entregas Realizadas</span>
              </>
            )}
          </nav>
          <h1 className="text-2xl font-bold text-text-main">
            {ocultarTabs && vistaInicial === 'reporte'
              ? 'Entregas de Distintivo Realizadas'
              : 'Entrega de Distintivo Institucional'}
          </h1>
          <p className="text-sm text-text-sec mt-0.5">
            {catalogos?.campana
              ? `${catalogos.campana.nombre} • Corte ordinarios: ${catalogos.campana.fechaCorteOrdinario}`
              : 'Búsqueda, validación de elegibilidad, huella SecuGen, notificaciones y reportes.'}
          </p>
        </div>

        {tab === 'entrega' && !ocultarTabs && (
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/dashboard/distintivo/entregas" className="btn-secondary text-sm">
              Ver Reporte Detallado de Distintivos →
            </Link>
          </div>
        )}

        {tab === 'reporte' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exportando !== null}
              onClick={() => handleExportar('excel')}
              className="btn-primary text-sm disabled:opacity-60"
            >
              {exportando === 'excel' ? 'Generando Excel...' : 'Exportar Excel (con miniaturas)'}
            </button>
            <button
              type="button"
              disabled={exportando !== null}
              onClick={() => handleExportar('pdf')}
              className="btn-secondary text-sm disabled:opacity-60"
            >
              {exportando === 'pdf' ? 'Generando PDF...' : 'Exportar PDF (con miniaturas)'}
            </button>
            <button
              type="button"
              disabled={exportando !== null}
              onClick={() => handleExportar('csv')}
              className="btn-secondary text-sm disabled:opacity-60"
            >
              {exportando === 'csv' ? 'Exportando CSV...' : 'Exportar CSV'}
            </button>
          </div>
        )}
      </div>

      {/* Pestañas */}
      {!ocultarTabs && (
        <div className="border-b border-border-main flex items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('entrega')}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              tab === 'entrega'
                ? 'border-[#8f0404] text-[#8f0404]'
                : 'border-transparent text-text-sec hover:text-text-main'
            }`}
          >
            Validar y Entregar Distintivo
          </button>
          <button
            type="button"
            onClick={() => setTab('reporte')}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
              tab === 'reporte'
                ? 'border-[#8f0404] text-[#8f0404]'
                : 'border-transparent text-text-sec hover:text-text-main'
            }`}
          >
            Reporte de Entregas y Notificaciones
          </button>
        </div>
      )}

      {/* ==================== PESTAÑA 1: FLUJO GUIADO ==================== */}
      {tab === 'entrega' && (
        <div className="space-y-6">
          {/* Barra de Mis Tickets del Usuario (solo si la sede tiene Ticket Automático activo) */}
          {ticketsAutoActivoSede && (
          <div
            className={`card flex flex-wrap items-center justify-between gap-3 border-2 ${
              !cargandoMisTickets && (misTickets?.disponiblesCount ?? 0) === 0
                ? 'border-error bg-red-50/70'
                : 'border-border-main bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-text-sec">
                  Mis Tickets de Entrega (Automático)
                </p>
                {cargandoMisTickets && !misTickets ? (
                  <p className="text-sm text-text-sec mt-0.5">Cargando tickets asignados...</p>
                ) : (misTickets?.disponiblesCount ?? 0) > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 mt-0.5">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-100 text-success">
                      {misTickets?.disponiblesCount} disponible(s)
                    </span>
                    <span className="text-sm text-text-main">
                      Próximo ticket a asignar:{' '}
                      <strong className="font-mono text-primary">
                        #{misTickets?.siguienteTicket?.numeroTicket}
                      </strong>
                    </span>
                    <span className="text-xs text-text-sec">
                      ({misTickets?.usadosCount ?? 0} usado(s))
                    </span>
                  </div>
                ) : (
                  <p className="text-sm font-semibold text-error mt-0.5">
                    No tiene tickets disponibles. Registre su numeración (por rango o individual) para continuar entregando.
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setErrorTicketsModal(null);
                  setExitoTicketsModal(null);
                  setModalMisTicketsOpen(true);
                }}
                className={
                  !cargandoMisTickets && (misTickets?.disponiblesCount ?? 0) === 0
                    ? 'btn-primary text-sm px-4 py-2'
                    : 'btn-secondary text-sm px-4 py-2'
                }
              >
                {!cargandoMisTickets && (misTickets?.disponiblesCount ?? 0) === 0
                  ? 'Se acabaron los tickets — Registrar más'
                  : 'Gestionar / Registrar Tickets'}
              </button>
            </div>
          </div>
          )}

          {/* Selector inicial de Sede / Almacén para Administrador */}
          {esAdminMultiSede && (catalogos?.locales || []).length > 0 && (
            <div
              className={`card space-y-2 border-2 ${
                !localId
                  ? 'border-amber-400 bg-amber-50/70'
                  : 'border-border-main bg-white'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-text-main">
                    1. Seleccione de qué Almacén / Sede entregará <span className="text-error">*</span>
                  </h2>
                  <p className="text-xs text-text-sec">
                    {!localId
                      ? 'Como administrador, indique primero desde qué sede / almacén realizará las entregas.'
                      : `Entregando desde: ${localActual?.nombre || ''} ${localActual?.almacenNombre ? `(${localActual.almacenNombre})` : ''}`}
                  </p>
                </div>
                <div className="w-full sm:w-80">
                  <select
                    aria-label="Seleccionar almacén o sede de entrega"
                    value={localId}
                    onChange={(e) => {
                      const newLocId = Number(e.target.value);
                      setLocalId(newLocId);
                      const locObj = (catalogos?.locales || []).find((l) => l.id === newLocId);
                      setAlmacenId(locObj?.almacenId || 0);
                      setPadronError(null);
                    }}
                    className="input-field bg-white text-sm font-medium"
                  >
                    <option value={0}>-- Seleccione sede / almacén de entrega --</option>
                    {(catalogos?.locales || []).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.almacenNombre ? `${l.almacenNombre} (${l.nombre})` : `${l.codigo} — ${l.nombre}`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Buscador DNI / CIP */}
          <form onSubmit={handleBuscarValidar} className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-text-main">
                Buscar Colegiado por DNI o N° CIP
              </h2>
              {(validacion || entregaRegistrada) && (
                <button
                  type="button"
                  onClick={() => {
                    setTermino('');
                    reiniciarFlujo();
                  }}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  Limpiar / Nueva búsqueda
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-3">
              <input
                type="text"
                value={termino}
                onChange={(e) => setTermino(e.target.value)}
                placeholder="Ingrese N° CIP, DNI del colegiado o DNI del tercero..."
                className="input-field flex-1 min-w-[240px]"
                required
              />
              <button type="submit" disabled={buscando} className="btn-primary text-sm px-6">
                {buscando ? 'Validando...' : 'Buscar y Validar'}
              </button>
            </div>
          </form>

          {/* PANTALLA POST-ENTREGA */}
          {entregaRegistrada && (
            <div className="card border-green-300 bg-green-50/30 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-green-200 pb-3">
                <div>
                  <span className="badge-approved">ENTREGA REGISTRADA</span>
                  <h2 className="text-xl font-bold text-text-main mt-1">
                    Constancia {entregaRegistrada.codigo} — {entregaRegistrada.nombreCompleto}
                  </h2>
                  <p className="text-xs text-text-sec">
                    CIP: <strong className="font-mono">{entregaRegistrada.cip}</strong> • DNI:{' '}
                    <strong className="font-mono">{entregaRegistrada.dni}</strong> • Entregado el{' '}
                    {new Date(entregaRegistrada.fechaEntrega).toLocaleString('es-PE')} por{' '}
                    <strong>{entregaRegistrada.entregadoPorNombre}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTermino('');
                    reiniciarFlujo();
                  }}
                  className="btn-primary text-sm"
                >
                  + Atender Siguiente Colegiado
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Estado Correo Automático */}
                <div className="p-4 rounded-lg bg-white border border-border-main space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-text-main">
                      Notificación por Correo ({entregaRegistrada.emailColegiado})
                    </h3>
                    <span
                      className={
                        entregaRegistrada.notificacionEmail?.estado === 'ENVIADO'
                          ? 'badge-approved'
                          : 'badge-rejected'
                      }
                    >
                      {entregaRegistrada.notificacionEmail?.estado || 'PENDIENTE'}
                    </span>
                  </div>
                  {entregaRegistrada.notificacionEmail?.estado === 'ENVIADO' ? (
                    <p className="text-xs text-success">
                      Correo enviado automáticamente desde notificaciones@cipcusco.org.pe con todos los detalles de la entrega (sin huella ni firma).
                    </p>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-xs text-error">
                        La entrega quedó registrada correctamente, pero el envío de correo falló:{' '}
                        {entregaRegistrada.notificacionEmail?.ultimoError || 'Verifique configuración SMTP.'}
                      </p>
                      <button
                        type="button"
                        disabled={reenviandoEmail}
                        onClick={handleReenviarCorreoPostEntrega}
                        className="btn-secondary text-xs"
                      >
                        {reenviandoEmail ? 'Reenviando...' : 'Reenviar Correo'}
                      </button>
                    </div>
                  )}
                </div>

                {/* Notificación Simbólica WhatsApp Web */}
                <div className="p-4 rounded-lg bg-white border border-border-main space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-text-main">
                      WhatsApp Simbólico ({entregaRegistrada.celularColegiado})
                    </h3>
                    <span
                      className={
                        entregaRegistrada.notificacionWhatsapp?.estado === 'ENVIADO'
                          ? 'badge-approved'
                          : 'badge-pending'
                      }
                    >
                      {entregaRegistrada.notificacionWhatsapp?.estado || 'PENDIENTE'}
                    </span>
                  </div>
                  <p className="text-xs text-text-sec">
                    &quot;Estimado(a) {entregaRegistrada.nombreCompleto} (CIP {entregaRegistrada.cip}), confirmamos que ha recibido su distintivo institucional del CIP Cusco. Gracias.&quot;
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      handleAbrirWhatsappConfirmacion(
                        entregaRegistrada.notificacionWhatsapp?.id || null,
                        entregaRegistrada.notificacionWhatsapp?.whatsappUrl || null,
                      )
                    }
                    className="btn-success text-xs w-full"
                  >
                    Abrir WhatsApp Web y Confirmar Envío
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* FICHA DEL COLEGIADO + VALIDACIÓN (PASO 2 — oculta si ya fue entregado, solo popup) */}
          {validacion &&
            !entregaRegistrada &&
            !validacion.casosEspeciales?.entregaPrevia?.existe &&
            validacion.condicionDetectada !== 'YA_ENTREGADO' && (
            <>
              <div className="card space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-main pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-text-main">
                        {validacion.colegiado.nombreCompleto}
                      </h2>
                      <span
                        className={validacion.elegible ? 'badge-approved' : 'badge-rejected'}
                      >
                        {validacion.elegible
                          ? 'ELEGIBLE PARA ENTREGA'
                          : `BLOQUEADO — ${validacion.condicionDetectada}`}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 border border-border-main text-text-main">
                        {validacion.colegiado.tipoAsociado}
                      </span>
                    </div>
                    <p className="text-xs text-text-sec mt-1">
                      Capítulo: <strong className="text-text-main">{validacion.colegiado.capitulo || 'No registrado'}</strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMostrarPopupValidacion(true)}
                    className="btn-secondary text-xs shrink-0"
                  >
                    Ver Detalle en Popup
                  </button>
                </div>

                <dl className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                  <div>
                    <dt className="text-xs text-text-sec">N° CIP</dt>
                    <dd className="font-mono font-bold text-text-main">{validacion.colegiado.cip}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-sec">DNI</dt>
                    <dd className="font-mono font-bold text-text-main">{validacion.colegiado.dni || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-sec">Estado en Padrón</dt>
                    <dd className="font-semibold text-text-main">
                      {validacion.colegiado.estadoColegiado} ({validacion.colegiado.habilitado ? 'Habilitado' : 'No habilitado'})
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-sec">Fecha de Incorporación</dt>
                    <dd className="font-mono font-semibold text-text-main">
                      {validacion.colegiado.fechaIngreso
                        ? validacion.colegiado.fechaIngreso.split('-').reverse().join('/')
                        : <span className="text-error font-semibold">Sin fecha</span>}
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
                          {validacion.colegiado.fechaUltimoPago || 'Sin registros'}
                        </dd>
                      </div>
                      {validacion.colegiado.tipoAsociado !== 'VITALICIO' && (
                        <div>
                          <dt className="text-xs text-text-sec">Habilitado Hasta</dt>
                          <dd className="font-mono text-text-main">
                            {validacion.colegiado.fechaHabilitado || '—'}
                          </dd>
                        </div>
                      )}
                    </>
                  )}
                  <div>
                    <dt className="text-xs text-text-sec">Correo Registrado</dt>
                    <dd className="text-text-main truncate" title={validacion.colegiado.email}>
                      {validacion.colegiado.email || <span className="text-error font-semibold">Falta registrar</span>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-text-sec">Celular Registrado</dt>
                    <dd className="font-mono text-text-main">
                      {validacion.colegiado.celular || <span className="text-error font-semibold">Falta registrar</span>}
                    </dd>
                  </div>
                  <div className="col-span-2 md:col-span-3">
                    <dt className="text-xs text-text-sec">Observación Padrón</dt>
                    <dd className="text-xs text-text-sec">
                      {validacion.colegiado.observacionPadron || 'Ninguna'}
                    </dd>
                  </div>
                </dl>

                {/* Alertas Detalladas de Validación / Restricciones */}
                {validacion.alertas.filter(
                  (al) =>
                    al.severidad === 'BLOQUEO' ||
                    ['CAMBIO_SEDE_2026', 'TEMPORAL_PAGO_VIGENTE', 'TRANSFERIDO_A_CUSCO'].includes(
                      al.codigo,
                    ),
                ).length > 0 && (
                  <div className="space-y-2.5 pt-2">
                    {validacion.alertas
                      .filter(
                        (al) =>
                          al.severidad === 'BLOQUEO' ||
                          ['CAMBIO_SEDE_2026', 'TEMPORAL_PAGO_VIGENTE', 'TRANSFERIDO_A_CUSCO'].includes(
                            al.codigo,
                          ),
                      )
                      .map((al, idx) => (
                      <div
                        key={`${al.codigo}-${idx}`}
                        className={`p-4 rounded-lg border space-y-2 ${
                          al.severidad === 'BLOQUEO'
                            ? 'bg-red-50 border-red-300 text-red-950'
                            : al.codigo === 'CAMBIO_SEDE_2026' || al.codigo === 'TEMPORAL_PAGO_VIGENTE'
                              ? 'bg-amber-50 border-amber-300 text-amber-950'
                              : al.codigo === 'TRANSFERIDO_A_CUSCO'
                                ? 'bg-slate-50 border-slate-300 text-slate-900'
                                : 'bg-green-50 border-green-300 text-green-950'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-bold">{al.titulo}</h3>
                          <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-white/80 border border-current/20">
                            {al.codigo}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed">{al.descripcion}</p>

                        {/* Desglose específico para entrega previa */}
                        {al.codigo === 'YA_ENTREGADO' && validacion.casosEspeciales.entregaPrevia?.existe && (
                          <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                            <div>
                              <span className="text-text-sec block">Fecha y Hora de Entrega</span>
                              <strong className="font-mono">
                                {validacion.casosEspeciales.entregaPrevia.fechaEntrega
                                  ? new Date(
                                      validacion.casosEspeciales.entregaPrevia.fechaEntrega,
                                    ).toLocaleString('es-PE', {
                                      timeZone: 'America/Lima',
                                      dateStyle: 'medium',
                                      timeStyle: 'short',
                                    })
                                  : 'Sin registro'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-text-sec block">Código de Entrega</span>
                              <strong className="font-mono">
                                {validacion.casosEspeciales.entregaPrevia.codigo || '—'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-text-sec block">Entregado por</span>
                              <strong>
                                {validacion.casosEspeciales.entregaPrevia.entregadoPorNombre ||
                                  'Usuario del sistema'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-text-sec block">Sede / Vale / Padrón</span>
                              <strong>
                                {validacion.casosEspeciales.entregaPrevia.localNombre || '—'}
                                {validacion.casosEspeciales.entregaPrevia.numeroVale
                                  ? ` • Vale #${validacion.casosEspeciales.entregaPrevia.numeroVale}`
                                  : ''}
                                {validacion.casosEspeciales.entregaPrevia.numeroPadron
                                  ? ` • Padrón #${validacion.casosEspeciales.entregaPrevia.numeroPadron}`
                                  : ''}
                              </strong>
                            </div>
                            {validacion.casosEspeciales.entregaPrevia.itemsResumen && (
                              <div className="col-span-2 md:col-span-4">
                                <span className="text-text-sec block">Detalle Entregado</span>
                                <strong>
                                  {validacion.casosEspeciales.entregaPrevia.itemsResumen}
                                </strong>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Desglose específico para deuda de Ordinario */}
                        {al.codigo === 'DEUDA_ORDINARIO' && (
                          <div className="space-y-2">
                            <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                              <div>
                                <span className="text-text-sec block">Último Pago</span>
                                <strong className="font-mono">{validacion.colegiado.fechaUltimoPago || 'Ninguno'}</strong>
                              </div>
                              <div>
                                <span className="text-text-sec block">Regla Corte</span>
                                <strong className="font-mono">{validacion.campana.fechaCorteOrdinario}</strong>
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
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={buscando}
                                onClick={() => handleBuscarValidar({ preventDefault: () => {} } as React.FormEvent)}
                                className="btn-primary text-xs disabled:opacity-60"
                              >
                                {buscando ? 'Actualizando...' : 'Actualizar / Verificar Pago'}
                              </button>
                              {validacion.enlacePdfDeuda && (
                                <>
                                  <button
                                    type="button"
                                    onClick={handleEnviarWhatsappValidacion}
                                    className="btn-success text-xs"
                                  >
                                    Enviar Detalle de Deuda + PDF por WhatsApp
                                  </button>
                                  <a
                                    href={validacion.enlacePdfDeuda}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn-secondary text-xs"
                                  >
                                    Ver PDF
                                  </a>
                                </>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Desglose específico para multas pendientes */}
                        {al.codigo === 'MULTA_PENDIENTE' && (
                          <div className="space-y-2">
                            <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                              <div>
                                <span className="text-text-sec block">Multas Pendientes</span>
                                <strong className="font-mono text-error">
                                  {String((al.datos as any)?.cantidadMultas ?? 1)} multa(s)
                                </strong>
                              </div>
                              <div>
                                <span className="text-text-sec block">Total Multas</span>
                                <strong className="font-mono text-error text-sm">
                                  S/ {Number((al.datos as any)?.totalMultas ?? validacion.montoAdeudado ?? 0).toFixed(2)}
                                </strong>
                              </div>
                            </div>
                            {Array.isArray((al.datos as any)?.multas) && (al.datos as any).multas.length > 0 ? (
                              <div className="overflow-x-auto rounded border border-red-200 bg-white">
                                <table className="w-full text-xs border-collapse">
                                  <thead>
                                    <tr className="bg-red-50 text-text-main border-b border-red-200">
                                      <th className="px-2.5 py-1.5 text-center w-10">N°</th>
                                      <th className="px-2.5 py-1.5 text-left">Detalle / Concepto de la Multa</th>
                                      <th className="px-2.5 py-1.5 text-center w-28">Fecha</th>
                                      <th className="px-2.5 py-1.5 text-right w-28">Monto</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {((al.datos as any).multas as Array<{ id?: number | null; descripcion: string; monto: number; fechaRegistro?: string | null }>).map((m, mIdx) => (
                                      <tr key={`${m.id ?? mIdx}-${mIdx}`} className="border-b border-red-100 last:border-b-0">
                                        <td className="px-2.5 py-1.5 text-center text-text-sec font-mono">{mIdx + 1}</td>
                                        <td className="px-2.5 py-1.5 font-medium text-text-main">{m.descripcion}</td>
                                        <td className="px-2.5 py-1.5 text-center font-mono text-text-sec">{m.fechaRegistro || '—'}</td>
                                        <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-error">
                                          S/ {Number(m.monto || 0).toFixed(2)}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              <div className="p-2.5 rounded bg-white border border-red-200 text-xs text-text-main">
                                <strong>Detalle:</strong> {String((al.datos as any)?.detalle || 'Multa pendiente en Caja')}
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={buscando}
                                onClick={() => handleBuscarValidar({ preventDefault: () => {} } as React.FormEvent)}
                                className="btn-primary text-xs disabled:opacity-60"
                              >
                                {buscando ? 'Actualizando...' : 'Actualizar / Verificar Pago'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Desglose Transferencia */}
                        {al.codigo === 'TRANSFERIDO' && validacion.casosEspeciales.transferido.expediente && (
                          <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                            <div>
                              <span className="text-text-sec block">N° Expediente</span>
                              <strong className="font-mono">{validacion.casosEspeciales.transferido.expediente}</strong>
                            </div>
                            <div>
                              <span className="text-text-sec block">Origen → Destino</span>
                              <strong>
                                {validacion.casosEspeciales.transferido.departamentoOrigen || '—'} →{' '}
                                {validacion.casosEspeciales.transferido.departamentoDestino || '—'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-text-sec block">Fecha Solicitud</span>
                              <strong className="font-mono">
                                {validacion.casosEspeciales.transferido.fechaSolicitud || '—'}
                              </strong>
                            </div>
                            <div>
                              <span className="text-text-sec block">Fecha Registro</span>
                              <strong className="font-mono">
                                {validacion.casosEspeciales.transferido.fechaRegistro || '—'}
                              </strong>
                            </div>
                          </div>
                        )}

                        {/* Desglose Fraccionamiento */}
                        {al.codigo === 'FRACCIONAMIENTO' && (
                          <div className="space-y-2">
                            <div className="p-3 rounded bg-white border border-red-200 grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
                              <div>
                                <span className="text-text-sec block">Convenio / Estado</span>
                                <strong>
                                  #{validacion.casosEspeciales.fraccionamiento.idFraccionamiento} (
                                  {validacion.casosEspeciales.fraccionamiento.estado})
                                </strong>
                              </div>
                              <div>
                                <span className="text-text-sec block">Cuotas Pagadas</span>
                                <strong className="font-mono">
                                  {validacion.casosEspeciales.fraccionamiento.cuotasPagadas} /{' '}
                                  {validacion.casosEspeciales.fraccionamiento.nroCuotas}
                                </strong>
                              </div>
                              <div>
                                <span className="text-text-sec block">Deuda Aportes / Multas</span>
                                <strong className="font-mono text-text-main">
                                  S/ {validacion.casosEspeciales.fraccionamiento.deudaAportes.toFixed(2)} / S/{' '}
                                  {validacion.casosEspeciales.fraccionamiento.deudaMultas.toFixed(2)}
                                </strong>
                              </div>
                              <div>
                                <span className="text-text-sec block">Total que Debe</span>
                                <strong className="font-mono text-error text-sm">
                                  S/{' '}
                                  {(
                                    validacion.casosEspeciales.fraccionamiento.deudaAportes +
                                    validacion.casosEspeciales.fraccionamiento.deudaMultas
                                  ).toFixed(2)}
                                </strong>
                              </div>
                              <div>
                                <span className="text-text-sec block">Próximo Pago / Monto</span>
                                <strong className="font-mono text-text-main">
                                  {validacion.casosEspeciales.fraccionamiento.proximaFechaPago || '—'}
                                  {validacion.casosEspeciales.fraccionamiento.proximoMontoPago !== null &&
                                  validacion.casosEspeciales.fraccionamiento.proximoMontoPago !== undefined
                                    ? ` (S/ ${Number(validacion.casosEspeciales.fraccionamiento.proximoMontoPago).toFixed(2)})`
                                    : ''}
                                </strong>
                              </div>
                              <div>
                                <span className="text-text-sec block">Fecha / Observación</span>
                                <span>
                                  {validacion.casosEspeciales.fraccionamiento.fechaFraccionamiento || '—'}{' '}
                                  {validacion.casosEspeciales.fraccionamiento.observacion
                                    ? `• ${validacion.casosEspeciales.fraccionamiento.observacion}`
                                    : ''}
                                </span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <button
                                type="button"
                                disabled={buscando}
                                onClick={() => handleBuscarValidar({ preventDefault: () => {} } as React.FormEvent)}
                                className="btn-primary text-xs disabled:opacity-60"
                              >
                                {buscando ? 'Actualizando...' : 'Actualizar / Verificar Pago'}
                              </button>
                              {validacion.enlacePdfDeuda && (
                                <>
                                  <button
                                    type="button"
                                    onClick={handleEnviarWhatsappValidacion}
                                    className="btn-success text-xs"
                                  >
                                    Enviar Detalle de Deuda + PDF por WhatsApp
                                  </button>
                                  <a
                                    href={validacion.enlacePdfDeuda}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="btn-secondary text-xs"
                                  >
                                    Ver PDF
                                  </a>
                                </>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Opción EXCLUSIVA para Administrador: habilitar entrega excepcional (ej. descuento por planilla) */}
                {!validacion.elegible &&
                  (rolUsuario === 'ADMINISTRADOR' || rolUsuario === 'SUPER_ADMINISTRADOR') &&
                  validacion.condicionDetectada !== 'YA_ENTREGADO' &&
                  validacion.condicionDetectada !== 'FALLECIDO' && (
                    <div className="p-4 rounded-lg border border-amber-300 bg-amber-50/70 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-xs font-bold uppercase tracking-wide text-[#8f0404]">
                            Autorización Excepcional (Solo Administrador)
                          </h3>
                          <p className="text-xs text-text-sec">
                            Si el colegiado cuenta con descuento por planilla o autorización especial, puede habilitar la entrega en este momento dejando el detalle registrado.
                          </p>
                        </div>
                        {!mostrarExcepcionAdmin && (
                          <button
                            type="button"
                            onClick={() => setMostrarExcepcionAdmin(true)}
                            className="btn-primary text-xs"
                          >
                            Habilitar Entrega Excepcional
                          </button>
                        )}
                      </div>

                      {mostrarExcepcionAdmin && (
                        <div className="space-y-2 pt-1">
                          <label
                            htmlFor="motivo-excepcion-admin"
                            className="label-field text-xs"
                          >
                            Observación / Motivo de habilitación (obligatorio) *
                          </label>
                          <textarea
                            id="motivo-excepcion-admin"
                            rows={2}
                            maxLength={500}
                            value={motivoExcepcionAdmin}
                            onChange={(e) => setMotivoExcepcionAdmin(e.target.value)}
                            placeholder="Ej: Descuento por planilla en empresa XXX — autorizado por Administración."
                            className="input-field text-sm bg-white"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={habilitandoExcepcion}
                              onClick={async () => {
                                if (!validacion) return;
                                const motivo = motivoExcepcionAdmin.trim();
                                if (motivo.length < 5) {
                                  setErrorFlujo(
                                    'Ingrese una observación de al menos 5 caracteres explicando el motivo.',
                                  );
                                  return;
                                }
                                setHabilitandoExcepcion(true);
                                setErrorFlujo(null);
                                try {
                                  const res = await api.post(
                                    `/distintivo/validaciones/${validacion.validacionId}/habilitar-excepcion`,
                                    { motivo },
                                  );
                                  const upd = res.data?.data;
                                  setValidacion((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          elegible: true,
                                          condicionDetectada: 'EXCEPCION_ADMIN',
                                          motivoBloqueo: null,
                                          alertas: [
                                            ...(upd?.alertaExcepcion ? [upd.alertaExcepcion] : []),
                                            ...prev.alertas,
                                          ],
                                        }
                                      : prev,
                                  );
                                  if (upd?.observacionSugerida) {
                                    setObservaciones((prev) =>
                                      prev.trim()
                                        ? `${prev.trim()} • ${upd.observacionSugerida}`
                                        : upd.observacionSugerida,
                                    );
                                  }
                                  setMostrarExcepcionAdmin(false);
                                  setMotivoExcepcionAdmin('');
                                  setExitoFlujo(
                                    '✓ Colegiado habilitado excepcionalmente por Administrador. Ya puede continuar con la entrega.',
                                  );
                                } catch (err: any) {
                                  const msg = err?.response?.data?.message;
                                  setErrorFlujo(
                                    Array.isArray(msg)
                                      ? msg.join('. ')
                                      : msg || 'No se pudo habilitar la excepción.',
                                  );
                                } finally {
                                  setHabilitandoExcepcion(false);
                                }
                              }}
                              className="btn-primary text-xs disabled:opacity-50"
                            >
                              {habilitandoExcepcion
                                ? 'Habilitando...'
                                : 'Activar y Considerar Elegible'}
                            </button>
                            <button
                              type="button"
                              disabled={habilitandoExcepcion}
                              onClick={() => {
                                setMostrarExcepcionAdmin(false);
                                setMotivoExcepcionAdmin('');
                              }}
                              className="btn-secondary text-xs"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                {/* Botón rápido de WhatsApp Web */}
                <div className="pt-2 border-t border-border-main flex flex-wrap items-end justify-between gap-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <label htmlFor="wa-cel-rapido" className="label-field text-xs">
                        Celular para WhatsApp rápido (colegiado o responsable)
                      </label>
                      <input
                        id="wa-cel-rapido"
                        type="text"
                        value={waCelularCustom}
                        onChange={(e) => setWaCelularCustom(e.target.value)}
                        placeholder="Ej: 984123456"
                        className="input-field text-sm w-56"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleEnviarWhatsappValidacion}
                      className="btn-success text-sm"
                    >
                      {validacion.enlacePdfDeuda
                        ? 'Enviar Detalle de Deuda + PDF por WhatsApp'
                        : 'Enviar Detalle por WhatsApp Web'}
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
                  </div>
                </div>
              </div>

              {/* IDENTIFICACIÓN BIOMÉTRICA Y MODALIDAD DE RECEPCIÓN (SOLO SI ES ELEGIBLE) */}
              {validacion.elegible && (
                <>
                  {/* Selector Titular vs Tercero con Carta Poder */}
                  <div className="card space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-main pb-2">
                      <div>
                        <h2 className="text-base font-semibold text-text-main">
                          Modalidad de Recepción
                        </h2>
                        <p className="text-xs text-text-sec">
                          Elija si recoge el colegiado titular o un tercero con Carta Poder y código de verificación.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={async () => {
                            const url = `${window.location.origin}/carta-poder-distintivo`;
                            try {
                              await navigator.clipboard.writeText(url);
                              setExitoFlujo(`Enlace público copiado: ${url}`);
                            } catch {
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          className="btn-secondary text-xs"
                          title="Copiar enlace público para que ingresen CIP + DNI y suban sus 3 documentos"
                        >
                          Copiar Enlace Público Colegiado
                        </button>
                        <button
                          type="button"
                          onClick={() => setTipoEntrega('TITULAR')}
                          className={tipoEntrega === 'TITULAR' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
                        >
                          Entrega Directa (Titular)
                        </button>
                        <button
                          type="button"
                          onClick={() => setTipoEntrega('TERCERO')}
                          className={tipoEntrega === 'TERCERO' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
                        >
                          Entrega a Tercero (Carta Poder)
                        </button>
                      </div>
                    </div>

                    {(validacion.autorizacionTerceroPrevia ||
                      autorizacionTercero ||
                      docsRemotosTercero?.cartaPoder ||
                      docsRemotosTercero?.dniColegiado ||
                      docsRemotosTercero?.dniTercero ||
                      cartaPoderDoc ||
                      dniColegiadoDoc ||
                      dniTerceroDoc) && (
                      <div className="p-3 rounded-lg bg-green-50 border border-green-300 text-xs text-green-900 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          {validacion.autorizacionTerceroPrevia?.aceptaAutorizacionTercero ? (
                            <>
                              <strong>✓ Pre-registro / documentos de tercero detectados:</strong> Aceptó y garantizó la entrega a{' '}
                              <strong>{validacion.autorizacionTerceroPrevia.terceroNombreCompleto}</strong> (DNI{' '}
                              <span className="font-mono">{validacion.autorizacionTerceroPrevia.terceroDni}</span>).
                            </>
                          ) : (
                            <>
                              <strong>✓ Documentos de tercero cargados:</strong> Existen archivos adjuntos para entrega a tercero.
                            </>
                          )}{' '}
                          Si el colegiado titular recoge personalmente, puede eliminarlos.
                        </div>
                        <button
                          type="button"
                          onClick={abrirModalEliminarDocsTercero}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-300 bg-white text-red-700 hover:bg-red-50 whitespace-nowrap"
                        >
                          Eliminar documentos de tercero
                        </button>
                      </div>
                    )}

                    {enlaceInstantaneoTercero && (
                      <div className="p-3 rounded-lg bg-slate-50 border border-border-main space-y-2 text-xs">
                        <div className="font-semibold text-text-main">
                          Enlace instantáneo generado para este colegiado (subida directa de los 3 documentos):
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            readOnly
                            value={enlaceInstantaneoTercero.urlSubida}
                            onFocus={(e) => e.currentTarget.select()}
                            className="input-field text-xs font-mono flex-1 min-w-[240px] bg-white"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(enlaceInstantaneoTercero.urlSubida);
                                setExitoFlujo('Enlace instantáneo copiado.');
                              } catch {}
                            }}
                            className="btn-secondary text-xs"
                          >
                            Copiar
                          </button>
                          <a
                            href={enlaceInstantaneoTercero.whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-success text-xs"
                          >
                            Reabrir WhatsApp
                          </a>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!validacion) return;
                              try {
                                const res = await api.get(
                                  `/distintivo/validaciones/${validacion.validacionId}/tercero-previo`,
                                );
                                const pre = res.data?.data;
                                if (pre) {
                                  setTipoEntrega('TERCERO');
                                  setTerceroDni(pre.terceroDni || '');
                                  setTerceroNombre(pre.terceroNombreCompleto || '');
                                  setTerceroCelular(pre.terceroCelular || '');
                                  setTerceroParentesco(pre.terceroParentesco || '');
                                  setAutorizacionTercero({
                                    autorizacionId: pre.autorizacionId,
                                    codigoVerificacion: pre.codigoVerificacion,
                                    urlVerificacion: pre.urlVerificacion,
                                    expiresAt: pre.fechaAceptacionTercero || new Date().toISOString(),
                                    emailEnviado: true,
                                    emailError: null,
                                    whatsappUrl: null,
                                    celularNormalizado:
                                      pre.terceroCelular || validacion.colegiado.celular || null,
                                  });
                                  setOtpVerificado(pre.estado === 'VERIFICADO');
                                  setDocsRemotosTercero(pre.documentos);
                                  setEnlaceInstantaneoTercero(null);
                                  setExitoFlujo('Documentos subidos sincronizados correctamente.');
                                } else {
                                  setErrorFlujo(
                                    'Aún no se han guardado los 3 documentos desde el enlace.',
                                  );
                                }
                              } catch {
                                setErrorFlujo('No se pudo consultar el estado del enlace.');
                              }
                            }}
                            className="btn-primary text-xs"
                          >
                            Sincronizar Docs Subidos
                          </button>
                        </div>
                      </div>
                    )}

                    {tipoEntrega === 'TERCERO' && (
                      <div className="space-y-4 pt-1">
                        {/* Datos de quien recoge */}
                        {(() => {
                          const cDni = String(validacion.colegiado.dni || '').replace(/\D+/g, '').trim();
                          const tDni = terceroDni.replace(/\D+/g, '').trim();
                          const mismoDni = Boolean(cDni && tDni && cDni === tDni);
                          const cNom = normalizarTextoComparacion(validacion.colegiado.nombreCompleto);
                          const tNom = normalizarTextoComparacion(terceroNombre);
                          const mismoNom = Boolean(cNom && tNom && cNom === tNom);
                          if (!mismoDni && !mismoNom) return null;
                          return (
                            <div className="p-2.5 rounded border border-red-300 bg-red-50 text-xs text-error font-medium">
                              {mismoDni
                                ? 'Debe ingresar el DNI de la persona que recoge, no el del colegiado titular.'
                                : 'Debe ingresar el nombre de la persona que recoge, no el del colegiado titular.'}
                            </div>
                          );
                        })()}
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                          <div>
                            <label className="label-field text-xs">DNI de quien recoge *</label>
                            <div className="flex gap-1.5">
                              <input
                                type="text"
                                value={terceroDni}
                                onChange={(e) => {
                                  const val = e.target.value.replace(/\D/g, '');
                                  setTerceroDni(val);
                                  setOtpVerificado(false);
                                  setInfoDniTercero(null);
                                  if (val.length === 8) {
                                    void handleBuscarDniTercero(val);
                                  }
                                }}
                                placeholder="Ej: 45123456"
                                maxLength={12}
                                className="input-field text-sm font-mono flex-1 min-w-0"
                              />
                              <button
                                type="button"
                                disabled={buscandoDniTercero || terceroDni.replace(/\D/g, '').length !== 8}
                                onClick={() => handleBuscarDniTercero()}
                                className="btn-secondary text-xs px-2.5 shrink-0 disabled:opacity-50"
                              >
                                {buscandoDniTercero ? '...' : 'Buscar'}
                              </button>
                            </div>
                            {infoDniTercero && (
                              <p
                                className={`text-[11px] mt-1 font-medium ${
                                  infoDniTercero.tipo === 'local'
                                    ? 'text-success'
                                    : infoDniTercero.tipo === 'externo'
                                      ? 'text-blue-700'
                                      : 'text-amber-700'
                                }`}
                              >
                                {infoDniTercero.mensaje}
                              </p>
                            )}
                          </div>
                          <div className="md:col-span-2">
                            <label className="label-field text-xs">Nombre completo de quien recoge *</label>
                            <input
                              type="text"
                              value={terceroNombre}
                              onChange={(e) => {
                                setTerceroNombre(e.target.value);
                                setOtpVerificado(false);
                              }}
                              placeholder="Apellidos y nombres"
                              className="input-field text-sm"
                            />
                          </div>
                          <div>
                            <label className="label-field text-xs">Parentesco / Vínculo</label>
                            <select
                              value={
                                PARENTESCOS_TERCERO.includes(terceroParentesco)
                                  ? terceroParentesco
                                  : modoOtroParentesco || terceroParentesco
                                  ? '__OTRO__'
                                  : ''
                              }
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === '__OTRO__') {
                                  setModoOtroParentesco(true);
                                  if (PARENTESCOS_TERCERO.includes(terceroParentesco)) {
                                    setTerceroParentesco('');
    setInfoDniTercero(null);
                                  }
                                } else {
                                  setModoOtroParentesco(false);
                                  setTerceroParentesco(val);
                                }
                              }}
                              className="input-field text-sm"
                            >
                              <option value="">Seleccionar parentesco...</option>
                              {PARENTESCOS_TERCERO.map((p) => (
                                <option key={p} value={p}>
                                  {p}
                                </option>
                              ))}
                              <option value="__OTRO__">Otro (escribir)...</option>
                            </select>
                            {(modoOtroParentesco ||
                              (terceroParentesco !== '' && !PARENTESCOS_TERCERO.includes(terceroParentesco))) && (
                              <input
                                type="text"
                                value={terceroParentesco}
                                onChange={(e) => setTerceroParentesco(e.target.value)}
                                placeholder="Escribir parentesco o vínculo"
                                className="input-field text-sm mt-1.5"
                              />
                            )}
                          </div>
                          <div>
                            <label className="label-field text-xs">Celular de quien recoge</label>
                            <input
                              type="text"
                              value={terceroCelular}
                              onChange={(e) => setTerceroCelular(e.target.value)}
                              placeholder="Ej: 984123456"
                              className="input-field text-sm font-mono"
                            />
                          </div>
                          <div className="md:col-span-3 flex items-end gap-2">
                            <button
                              type="button"
                              disabled={enviandoOtpTercero}
                              onClick={handleSolicitarCodigoTercero}
                              className="btn-primary text-xs"
                            >
                              {enviandoOtpTercero
                                ? 'Generando enlace...'
                                : autorizacionTercero
                                  ? 'Regenerar Enlace de Subida'
                                  : 'Generar Enlace para Subir Documentos'}
                            </button>
                            {autorizacionTercero && (
                              <span className="text-xs font-mono px-2 py-1 rounded bg-slate-100 border border-border-main">
                                Cód. Verif: <strong>{autorizacionTercero.codigoVerificacion}</strong>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Enlace directo para subir y visualizar los 3 archivos (sin código OTP) */}
                        {autorizacionTercero && (
                          <div className="p-3 rounded-lg border border-border-main bg-bg-layout space-y-3">
                            <div className="p-2.5 rounded border border-border-main bg-white space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-text-main">
                                  Enlace para subir y visualizar los 3 archivos ({autorizacionTercero.codigoVerificacion})
                                </span>
                                <button
                                  type="button"
                                  disabled={consultandoEstadoTercero}
                                  onClick={() => handleSincronizarEstadoTercero()}
                                  className="btn-secondary text-xs"
                                >
                                  {consultandoEstadoTercero
                                    ? 'Actualizando...'
                                    : 'Actualizar Docs Subidos'}
                                </button>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  readOnly
                                  value={autorizacionTercero.urlVerificacion}
                                  onFocus={(e) => e.currentTarget.select()}
                                  className="input-field text-xs font-mono flex-1 min-w-[240px] bg-slate-50"
                                />
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await navigator.clipboard.writeText(autorizacionTercero.urlVerificacion);
                                      setExitoFlujo('Enlace copiado al portapapeles para enviarlo.');
                                    } catch {
                                      setErrorFlujo('No se pudo copiar automáticamente; seleccione y copie el enlace.');
                                    }
                                  }}
                                  className="btn-secondary text-xs"
                                >
                                  Copiar Enlace
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const telRaw = (
                                      terceroCelular.trim() ||
                                      waCelularCustom.trim() ||
                                      validacion?.colegiado.celular ||
                                      ''
                                    ).replace(/\D/g, '');
                                    const telWa = telRaw.length === 9 ? `51${telRaw}` : telRaw;
                                    const msg = [
                                      `CIP Cusco - Entrega de Distintivo a Tercero`,
                                      `Colegiado: ${validacion?.colegiado.nombreCompleto || ''} (CIP ${validacion?.colegiado.cip || ''})`,
                                      `Tercero autorizado: ${terceroNombre.trim()} (DNI ${terceroDni.trim()})`,
                                      ``,
                                      `Ingrese al siguiente enlace para subir la Carta Poder, copia de DNI del colegiado y copia de DNI de quien recoge:`,
                                      autorizacionTercero.urlVerificacion,
                                    ].join('\n');
                                    const waUrl = telWa
                                      ? `https://wa.me/${telWa}?text=${encodeURIComponent(msg)}`
                                      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
                                    window.open(waUrl, '_blank', 'noopener,noreferrer');
                                  }}
                                  className="btn-success text-xs"
                                >
                                  Enviar Enlace por WhatsApp
                                </button>
                                <a
                                  href={autorizacionTercero.urlVerificacion}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn-primary text-xs"
                                >
                                  Abrir / Visualizar
                                </a>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Carga sencilla (arrastrar y soltar o clic) de 3 documentos */}
                        {(docsRemotosTercero?.cartaPoder ||
                          docsRemotosTercero?.dniColegiado ||
                          docsRemotosTercero?.dniTercero ||
                          cartaPoderDoc ||
                          dniColegiadoDoc ||
                          dniTerceroDoc ||
                          autorizacionTercero) && (
                          <div className="flex items-center justify-end">
                            <button
                              type="button"
                              onClick={abrirModalEliminarDocsTercero}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-red-300 bg-white text-red-700 hover:bg-red-50"
                            >
                              Eliminar todos los documentos
                            </button>
                          </div>
                        )}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                          {[
                            {
                              key: 'carta',
                              docTipo: 'carta-poder',
                              label: '1. Carta Poder (PDF o Imagen) *',
                              localDoc: cartaPoderDoc,
                              setter: setCartaPoderDoc,
                              remotoOk: Boolean(docsRemotosTercero?.cartaPoder),
                              remotoNombre: docsRemotosTercero?.cartaPoderNombre,
                              errLabel: 'Carta Poder',
                            },
                            {
                              key: 'dniCol',
                              docTipo: 'dni-colegiado',
                              label: '2. Copia DNI Colegiado (PDF o Imagen) *',
                              localDoc: dniColegiadoDoc,
                              setter: setDniColegiadoDoc,
                              remotoOk: Boolean(docsRemotosTercero?.dniColegiado),
                              remotoNombre: docsRemotosTercero?.dniColegiadoNombre,
                              errLabel: 'copia DNI del colegiado',
                            },
                            {
                              key: 'dniTer',
                              docTipo: 'dni-tercero',
                              label: '3. Copia DNI Quien Recoge (PDF o Imagen) *',
                              localDoc: dniTerceroDoc,
                              setter: setDniTerceroDoc,
                              remotoOk: Boolean(docsRemotosTercero?.dniTercero),
                              remotoNombre: docsRemotosTercero?.dniTerceroNombre,
                              errLabel: 'copia DNI de quien recoge',
                            },
                          ].map((docItem) => {
                            const apiBase = String(api.defaults.baseURL || '/api').replace(/\/$/, '');
                            const urlRemoto =
                              docItem.remotoOk && autorizacionTercero
                                ? `${apiBase}/distintivo/publico/verificar/${encodeURIComponent(
                                    autorizacionTercero.codigoVerificacion,
                                  )}/documento/${docItem.docTipo}`
                                : null;
                            return (
                              <label
                                key={docItem.key}
                                onDragOver={(e) => e.preventDefault()}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  leerArchivoAdjunto(
                                    e.dataTransfer.files?.[0] || null,
                                    docItem.setter,
                                    docItem.errLabel,
                                  );
                                }}
                                className="block p-3 rounded-lg border-2 border-dashed border-border-main hover:border-[#8f0404] bg-bg-layout cursor-pointer space-y-1.5 transition-colors"
                              >
                                <span className="label-field text-xs block">{docItem.label}</span>
                                <span className="text-[11px] text-text-sec block">
                                  Haga clic o arrastre el archivo aquí
                                </span>
                                <input
                                  type="file"
                                  accept="application/pdf,image/png,image/jpeg,image/webp"
                                  onChange={(e) =>
                                    leerArchivoAdjunto(
                                      e.target.files?.[0] || null,
                                      docItem.setter,
                                      docItem.errLabel,
                                    )
                                  }
                                  className="sr-only"
                                />
                                {docItem.localDoc ? (
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-[11px] text-success font-semibold truncate">
                                      ✓ Cargado: {docItem.localDoc.nombre}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        if (docItem.localDoc?.dataUri.startsWith('data:image/')) {
                                          setPreviewImagen({
                                            titulo: docItem.label,
                                            src: docItem.localDoc.dataUri,
                                          });
                                        } else if (docItem.localDoc) {
                                          window.open(docItem.localDoc.dataUri, '_blank', 'noopener,noreferrer');
                                        }
                                      }}
                                      className="text-[11px] font-semibold text-[#8f0404] underline shrink-0"
                                    >
                                      Visualizar
                                    </button>
                                  </div>
                                ) : docItem.remotoOk ? (
                                  <div className="flex items-center justify-between gap-2">
                                    <p className="text-[11px] text-success font-semibold truncate">
                                      ✓ Subido por enlace: {docItem.remotoNombre || 'Adjunto'}
                                    </p>
                                    {urlRemoto && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.preventDefault();
                                          e.stopPropagation();
                                          window.open(urlRemoto, '_blank', 'noopener,noreferrer');
                                        }}
                                        className="text-[11px] font-semibold text-[#8f0404] underline shrink-0"
                                      >
                                        Visualizar
                                      </button>
                                    )}
                                  </div>
                                ) : null}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                  <div className="card space-y-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between border-b border-border-main pb-2">
                      <div>
                        <h2 className="text-base font-semibold text-text-main">
                          Huella Digital (Lector SecuGen)
                          {!huelleroActivoSede
                            ? ' — Desactivado en esta sede'
                            : String(validacion?.colegiado?.tipoAsociado || '').toUpperCase().includes('VITALIC')
                              ? ' — Opcional para Vitalicio (Firma en físico)'
                              : tipoEntrega === 'TERCERO'
                                ? ' — Opcional para Tercero'
                                : ''}
                        </h2>
                        <p className="text-xs text-text-sec">
                          Conectado por USB vía servicio local SecuGen WebAPI (SGIBioSrv).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMostrarConfigSecugen((v) => !v)}
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        {mostrarConfigSecugen ? 'Ocultar config.' : 'Configurar URL'}
                      </button>
                    </div>

                    {String(validacion?.colegiado?.tipoAsociado || '').toUpperCase().includes('VITALIC') && (
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs font-medium">
                        <strong>Vitalicio:</strong> La huella digital es obligatoria. No se exige firma digital, ya que los colegiados Vitalicios firman en físico en el padrón impreso.
                      </div>
                    )}

                    {!huelleroActivoSede && (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs font-medium">
                        El huellero SecuGen está <strong>desactivado</strong> para esta sede en{' '}
                        <Link href="/dashboard/configuraciones/huellero" className="underline font-bold">
                          Configuraciones → Huellero por Sede
                        </Link>
                        . No es obligatorio capturar huella para registrar la entrega (opcional si desea tomarla).
                      </div>
                    )}

                    {mostrarConfigSecugen && (
                      <div className="p-3 rounded-lg bg-bg-layout border border-border-main space-y-2 text-xs">
                        <label htmlFor="secugen-url" className="label-field text-xs">
                          URL del servicio local SGIBioSrv
                        </label>
                        <input
                          id="secugen-url"
                          type="text"
                          value={secugenUrl}
                          onChange={(e) => setSecugenUrl(e.target.value)}
                          className="input-field bg-white text-xs font-mono"
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setSecugenUrl(SECUGEN_DEFAULT_URL)}
                            className="px-2 py-1 rounded border border-border-main bg-white text-[11px] font-mono hover:bg-slate-50"
                          >
                            HTTPS :8443 (Producción/Local)
                          </button>
                          <button
                            type="button"
                            onClick={() => setSecugenUrl(SECUGEN_HTTP_FALLBACK_URL)}
                            className="px-2 py-1 rounded border border-border-main bg-white text-[11px] font-mono hover:bg-slate-50"
                          >
                            HTTP :8000 (Solo Local)
                          </button>
                        </div>
                        <p className="text-[11px] text-text-sec">
                          Por defecto: <code>https://localhost:8443/SGIFPCapture</code> (con fallback automático a <code>http://localhost:8000</code> en local). Si el navegador bloquea el certificado de <code>:8443</code>, abra esa URL una vez y acepte el certificado local.
                        </p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-4">
                      <div className="w-32 h-40 rounded-lg border border-border-main bg-white flex items-center justify-center overflow-hidden flex-shrink-0">
                        {huella ? (
                          <img
                            src={huella.pngDataUrl}
                            alt="Huella digital capturada"
                            className="w-full h-full object-contain p-1"
                          />
                        ) : (
                          <span className="text-xs text-text-sec text-center px-2">
                            Sin huella capturada
                          </span>
                        )}
                      </div>

                      <div className="flex-1 space-y-2 text-xs">
                        {huella ? (
                          <>
                            <span className="badge-approved">HUELLA CAPTURADA</span>
                            <p className="text-text-main">
                              <strong>Dispositivo:</strong> {huella.dispositivo}
                            </p>
                            <p className="text-text-main">
                              <strong>Calidad:</strong> {huella.calidad}/100
                              {huella.nfiq ? ` • NFIQ: ${huella.nfiq}` : ''}
                            </p>
                          </>
                        ) : (
                          <p className="text-text-sec">
                            Indique al colegiado que coloque su dedo índice en el lector USB SecuGen y presione el botón capturar.
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={capturandoHuella}
                            onClick={handleCapturarHuella}
                            className="btn-primary text-xs"
                          >
                            {capturandoHuella
                              ? 'Esperando dedo en SecuGen...'
                              : huella
                                ? 'Recapturar Huella (SecuGen)'
                                : 'Capturar Huella (SecuGen)'}
                          </button>
                          <button
                            type="button"
                            disabled={probandoSecugen || capturandoHuella}
                            onClick={handleProbarSecuGen}
                            className="btn-secondary text-xs"
                          >
                            {probandoSecugen ? 'Probando...' : 'Probar lector'}
                          </button>
                          {esEntornoLocal && (
                            <button
                              type="button"
                              onClick={handleSimularHuellaLocal}
                              className="px-3 py-1.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-xs font-semibold"
                            >
                              Simular Huella (Local)
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                {/* Firma Digital (solo recibida del colegiado) o Física en Padrón */}
                {firmaActivaSede && (
                  <div className="card space-y-4 flex flex-col justify-between">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
                      <div>
                        <h2 className="text-base font-semibold text-text-main">
                          Firma del Colegiado / Receptor
                        </h2>
                        <p className="text-xs text-text-sec">
                          {validacion.colegiado.tipoAsociado === 'VITALICIO'
                            ? 'Vitalicio: envíe enlace por WhatsApp o seleccione Firma Física en Padrón si corresponde.'
                            : 'La firma aparecerá aquí automáticamente cuando el colegiado la envíe desde su enlace.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setModoFirma('DIGITAL')}
                          className={modoFirma === 'DIGITAL' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
                        >
                          1. Firma Digital (WhatsApp)
                        </button>
                        <button
                          type="button"
                          onClick={() => setModoFirma('FISICA')}
                          className={modoFirma === 'FISICA' ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
                        >
                          2. Firma Física (Padrón)
                        </button>
                      </div>
                    </div>

                    {modoFirma === 'FISICA' ? (
                      <div className="p-4 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-1">
                        <div className="font-bold">
                          Modo seleccionado: Firma Física en Padrón / Documento impreso
                        </div>
                        <p>
                          No se exigirá firma digital por celular. Recabe la firma manuscrita física del colegiado en el padrón impreso; el sistema registrará automáticamente la constancia <code>[FIRMA FÍSICA EN PADRÓN / PAPEL]</code>.
                        </p>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-4">
                        <div className="w-48 h-40 rounded-lg border border-border-main bg-white flex items-center justify-center overflow-hidden flex-shrink-0">
                          {firmaRemota?.estado === 'FIRMADO' && firmaRemota.firmaBase64 ? (
                            <img
                              src={`data:image/png;base64,${firmaRemota.firmaBase64}`}
                              alt="Firma digital recibida del colegiado"
                              className="w-full h-full object-contain p-1"
                            />
                          ) : firmaBase64 ? (
                            <img
                              src={firmaBase64}
                              alt="Firma digital simulada"
                              className="w-full h-full object-contain p-1"
                            />
                          ) : firmaRemota?.estado === 'PENDIENTE' && qrFirmaDataUrl ? (
                            <img
                              src={qrFirmaDataUrl}
                              alt="Código QR para firma digital"
                              className="w-36 h-36 object-contain"
                              title="El colegiado puede escanear este QR con su cámara sin usar WhatsApp"
                            />
                          ) : (
                            <span className="text-xs text-text-sec text-center px-3">
                              Sin firma recibida (genere el QR para escanear o envíe el enlace)
                            </span>
                          )}
                        </div>

                        <div className="flex-1 space-y-2 text-xs">
                          {firmaRemota?.estado === 'FIRMADO' ? (
                            <>
                              <span className="badge-approved">FIRMA RECIBIDA</span>
                              <p className="text-text-main">
                                <strong>Sesión:</strong> #{firmaRemota.firmaRemotaId}
                              </p>
                              <p className="text-text-sec">
                                Firma enviada por el colegiado desde su celular.
                              </p>
                            </>
                          ) : firmaBase64 ? (
                            <>
                              <span className="badge-approved">FIRMA SIMULADA (LOCAL)</span>
                              <p className="text-text-sec">
                                Firma digital de prueba generada localmente para validación.
                              </p>
                            </>
                          ) : firmaRemota ? (
                            <>
                              <span className="badge-pending">ESPERANDO FIRMA DEL COLEGIADO...</span>
                              <p className="text-text-main">
                                <strong>Sesión:</strong> #{firmaRemota.firmaRemotaId} (válido 3 min)
                              </p>
                              <p className="text-text-sec">
                                Pida al colegiado que <strong>escanee el código QR</strong> con la cámara de su celular (sin usar WhatsApp), o copie/envíe el enlace si está a distancia.
                              </p>
                            </>
                          ) : (
                            <p className="text-text-sec">
                              Genere el <strong>Código QR</strong> para que el colegiado firme desde su celular sin necesidad de enviar enlaces por WhatsApp (evita bloqueos).
                            </p>
                          )}

                          <div className="flex flex-wrap gap-2 pt-1">
                            <button
                              type="button"
                              disabled={enviandoFirmaRemota}
                              onClick={async () => {
                                if (!validacion) return;
                                setEnviandoFirmaRemota(true);
                                setErrorFlujo(null);
                                try {
                                  const res = await api.post('/distintivo/firmas', {
                                    validacionId: validacion.validacionId,
                                    celularDestino:
                                      waCelularCustom.trim() || validacion.colegiado.celular || undefined,
                                  });
                                  const d = res.data?.data;
                                  const linkFirma = d.enlaceFirma || null;
                                  if (linkFirma) {
                                    try {
                                      const qrUrl = await QRCode.toDataURL(linkFirma, {
                                        width: 180,
                                        margin: 1,
                                      });
                                      setQrFirmaDataUrl(qrUrl);
                                      swalExito(
                                        'Código QR de firma generado. Pida al colegiado que lo escanee con su celular.',
                                        'QR Generado',
                                      );
                                    } catch {
                                      setQrFirmaDataUrl(null);
                                    }
                                  } else {
                                    setQrFirmaDataUrl(null);
                                  }
                                  setFirmaRemota({
                                    firmaRemotaId: d.firmaRemotaId,
                                    whatsappUrl: d.whatsappUrl || null,
                                    enlaceFirma: linkFirma,
                                    estado: 'PENDIENTE',
                                  });
                                } catch (err: any) {
                                  setErrorFlujo(
                                    err?.response?.data?.message ||
                                      err?.response?.data?.error ||
                                      'No se pudo generar el QR / enlace de firma remota.',
                                  );
                                } finally {
                                  setEnviandoFirmaRemota(false);
                                }
                              }}
                              className="btn-primary text-xs"
                            >
                              {enviandoFirmaRemota
                                ? 'Generando...'
                                : firmaRemota || historialFirmasRecibidas.length > 0
                                  ? 'Generar nuevo QR'
                                  : 'Generar QR (Sin WhatsApp)'}
                            </button>

                            <button
                              type="button"
                              disabled={enviandoFirmaRemota}
                              onClick={async () => {
                                if (!validacion) return;
                                setEnviandoFirmaRemota(true);
                                setErrorFlujo(null);
                                const popup = window.open('about:blank', '_blank');
                                try {
                                  const res = await api.post('/distintivo/firmas', {
                                    validacionId: validacion.validacionId,
                                    celularDestino:
                                      waCelularCustom.trim() || validacion.colegiado.celular || undefined,
                                  });
                                  const d = res.data?.data;
                                  const linkFirma = d.enlaceFirma || null;
                                  if (linkFirma) {
                                    try {
                                      const qrUrl = await QRCode.toDataURL(linkFirma, {
                                        width: 180,
                                        margin: 1,
                                      });
                                      setQrFirmaDataUrl(qrUrl);
                                      swalExito(
                                        'Código QR de firma generado. Pida al colegiado que lo escanee con su celular.',
                                        'QR Generado',
                                      );
                                    } catch {
                                      setQrFirmaDataUrl(null);
                                    }
                                  } else {
                                    setQrFirmaDataUrl(null);
                                  }
                                  setFirmaRemota({
                                    firmaRemotaId: d.firmaRemotaId,
                                    whatsappUrl: d.whatsappUrl || null,
                                    enlaceFirma: linkFirma,
                                    estado: 'PENDIENTE',
                                  });
                                  if (d.whatsappUrl && popup) {
                                    popup.location.href = d.whatsappUrl;
                                  } else if (popup) {
                                    popup.close();
                                  }
                                } catch (err: any) {
                                  if (popup) popup.close();
                                  setErrorFlujo(
                                    err?.response?.data?.message ||
                                      err?.response?.data?.error ||
                                      'No se pudo generar el enlace de firma por WhatsApp.',
                                  );
                                } finally {
                                  setEnviandoFirmaRemota(false);
                                }
                              }}
                              className="btn-success text-xs"
                            >
                              {enviandoFirmaRemota
                                ? 'Abriendo...'
                                : firmaRemota || historialFirmasRecibidas.length > 0
                                  ? 'Enviar otro enlace por WhatsApp'
                                  : 'Enviar Firma por WhatsApp'}
                            </button>

                            {esEntornoLocal && (
                              <button
                                type="button"
                                onClick={handleSimularFirmaLocal}
                                className="px-3 py-1.5 rounded-md border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 text-xs font-semibold"
                              >
                                Simular Firma (Local)
                              </button>
                            )}

                            {firmaRemota && (
                              <button
                                type="button"
                                disabled={consultandoFirmaRemota}
                                onClick={async () => {
                                  setConsultandoFirmaRemota(true);
                                  try {
                                    const res = await api.get(
                                      `/distintivo/firmas/${firmaRemota.firmaRemotaId}/estado`,
                                    );
                                    const st = res.data?.data;
                                    setFirmaRemota((prev) =>
                                      prev
                                        ? {
                                            ...prev,
                                            estado: st.estado === 'FIRMADO' ? 'FIRMADO' : 'PENDIENTE',
                                            firmaBase64: st.firmaBase64 || null,
                                          }
                                        : null,
                                    );
                                    if (st?.estado === 'FIRMADO' && st?.firmaBase64) {
                                      setHistorialFirmasRecibidas((prev) =>
                                        prev.some((item) => item.firmaRemotaId === firmaRemota.firmaRemotaId)
                                          ? prev
                                          : [
                                              ...prev,
                                              {
                                                firmaRemotaId: firmaRemota.firmaRemotaId,
                                                firmaBase64: st.firmaBase64,
                                              },
                                            ],
                                      );
                                    }
                                  } finally {
                                    setConsultandoFirmaRemota(false);
                                  }
                                }}
                                className="btn-secondary text-xs"
                              >
                                {consultandoFirmaRemota ? 'Verificando...' : 'Verificar Estado'}
                              </button>
                            )}

                            {firmaRemota?.enlaceFirma && firmaRemota.estado !== 'FIRMADO' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(firmaRemota.enlaceFirma || '');
                                    setExitoFlujo('Enlace de firma copiado al portapapeles.');
                                  } catch {}
                                }}
                                className="btn-secondary text-xs"
                              >
                                Copiar enlace
                              </button>
                            )}

                            {firmaRemota?.whatsappUrl && firmaRemota.estado !== 'FIRMADO' && (
                              <a
                                href={firmaRemota.whatsappUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-success text-xs"
                              >
                                Abrir WhatsApp
                              </a>
                            )}
                          </div>

                          {historialFirmasRecibidas.length > 0 && (
                            <div className="pt-2 border-t border-border-main/60 space-y-1.5">
                              <p className="text-[11px] font-semibold text-text-main">
                                Historial de firmas recibidas ({historialFirmasRecibidas.length}) — elija la mejor:
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {historialFirmasRecibidas.map((item, idx) => {
                                  const activa =
                                    firmaRemota?.estado === 'FIRMADO' &&
                                    firmaRemota.firmaRemotaId === item.firmaRemotaId;
                                  return (
                                    <button
                                      key={item.firmaRemotaId}
                                      type="button"
                                      onClick={() =>
                                        setFirmaRemota({
                                          firmaRemotaId: item.firmaRemotaId,
                                          whatsappUrl: null,
                                          estado: 'FIRMADO',
                                          firmaBase64: item.firmaBase64,
                                        })
                                      }
                                      className={`w-28 h-16 rounded border-2 bg-white p-1 flex flex-col items-center justify-between transition-colors ${
                                        activa
                                          ? 'border-[#8f0404] ring-1 ring-[#8f0404]'
                                          : 'border-border-main hover:border-text-sec'
                                      }`}
                                      title={`Elegir firma #${idx + 1} (Sesión #${item.firmaRemotaId})`}
                                    >
                                      <span
                                        className={`text-[10px] font-bold self-start ${
                                          activa ? 'text-[#8f0404]' : 'text-text-sec'
                                        }`}
                                      >
                                        Firma #{idx + 1} {activa ? '✓' : ''}
                                      </span>
                                      <img
                                        src={`data:image/png;base64,${item.firmaBase64}`}
                                        alt={`Firma recibida ${idx + 1}`}
                                        className="w-full h-10 object-contain"
                                      />
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                  </div>
                </>
              )}
              {validacion.elegible && (
                <form onSubmit={handleRegistrarEntrega} className="card space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
                    <div>
                      <h2 className="text-base font-semibold text-text-main">
                        Entrega de Distintivo
                      </h2>
                      {esAdminMultiSede && (
                        <p className="text-xs text-text-sec">
                          Seleccione un Combo (Kit) con validación y descuento automático de stock por componente, o seleccione productos individuales del catálogo de Almacén.
                        </p>
                      )}
                    </div>
                    {esAdminMultiSede && (
                      <Link
                        href="/dashboard/almacen/productos"
                        className="text-xs font-semibold text-primary hover:underline"
                      >
                        Gestionar Productos y Combos en Almacén →
                      </Link>
                    )}
                  </div>

                  {/* Selector de modalidad y sede/almacén: visible solo para administradores */}
                  {esAdminMultiSede && (
                    <>
                  {/* Selector de modalidad: Combo (Kit) vs Productos Individuales */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setModoEntrega('combo')}
                      className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-2 ${
                        modoEntrega === 'combo'
                          ? 'bg-[#8f0404] text-white border-[#8f0404]'
                          : 'bg-white text-text-main border-border-main hover:bg-slate-50'
                      }`}
                    >
                      <span>Entregar Combo (Kit)</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          modoEntrega === 'combo'
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-100 text-text-sec'
                        }`}
                      >
                        {combosDisponibles.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={comboBloqueadoPorRegla}
                      onClick={() => {
                        if (comboBloqueadoPorRegla) return;
                        setModoEntrega('productos');
                      }}
                      title={
                        comboBloqueadoPorRegla
                          ? 'El combo fue asignado automáticamente según la fecha de incorporación del colegiado'
                          : undefined
                      }
                      className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed ${
                        modoEntrega === 'productos'
                          ? 'bg-[#8f0404] text-white border-[#8f0404]'
                          : 'bg-white text-text-main border-border-main hover:bg-slate-50'
                      }`}
                    >
                      <span>Entregar Productos Individuales</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                          modoEntrega === 'productos'
                            ? 'bg-white/20 text-white'
                            : 'bg-slate-100 text-text-sec'
                        }`}
                      >
                        {catalogos?.productos?.length ?? 0}
                      </span>
                    </button>
                    {comboBloqueadoPorRegla && comboAsignadoRegla && (
                      <span className="text-xs font-semibold text-[#8f0404] bg-rose-50 border border-[#8f0404]/30 px-2.5 py-1.5 rounded-md">
                        Regla aplicada: {comboAsignadoRegla.nombre} ({comboAsignadoRegla.codigo}) fijado automáticamente
                      </span>
                    )}
                  </div>

                  {/* Selección de Local de Entrega -> Almacén Asignado (1 Local -> 1 Almacén) */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    {(catalogos?.locales || []).length > 0 ? (
                      <>
                        <div className="md:col-span-5">
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label htmlFor="dist-local" className="label-field text-xs mb-0">
                              Local / Sede de Entrega <span className="text-error">*</span>
                            </label>
                            {sedeFijaBloqueada && (
                              <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-text-sec border border-border-main">
                                Sede asignada a su usuario
                              </span>
                            )}
                          </div>
                          <select
                            id="dist-local"
                            disabled={sedeFijaBloqueada}
                            value={localId}
                            onChange={(e) => {
                              if (sedeFijaBloqueada) return;
                              const newLocId = Number(e.target.value);
                              setLocalId(newLocId);
                              const locObj = (catalogos?.locales || []).find((l) => l.id === newLocId);
                              setAlmacenId(locObj?.almacenId || 0);
                            }}
                            title={
                              sedeFijaBloqueada && usuarioLocalNombre
                                ? `Sede fija asignada a su cuenta: ${usuarioLocalNombre}`
                                : undefined
                            }
                            className="input-field bg-white text-sm disabled:bg-slate-100 disabled:text-text-main disabled:cursor-not-allowed"
                          >
                            {!sedeFijaBloqueada && (
                              <option value={0}>-- Seleccione sede / almacén --</option>
                            )}
                            {(catalogos?.locales || []).map((l) => (
                              <option key={l.id} value={l.id}>
                                {l.codigo} — {l.nombre}
                                {l.almacenCodigo ? ` (${l.almacenCodigo})` : ' (Sin almacén)'}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-4">
                          <label className="label-field text-xs">
                            Almacén Asignado al Local (automático)
                          </label>
                          {(() => {
                            const locSel = (catalogos?.locales || []).find((l) => l.id === localId);
                            if (locSel?.almacenId) {
                              return (
                                <div className="input-field bg-slate-50 text-sm font-medium text-text-main flex items-center justify-between gap-2">
                                  <span className="truncate">
                                    {locSel.almacenCodigo} — {locSel.almacenNombre}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex-shrink-0">
                                    1:1
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <div className="p-2 rounded-lg bg-amber-50 border border-amber-300 text-xs text-amber-900">
                                Sin almacén asignado.{' '}
                                <Link href="/dashboard/almacen/almacenes" className="font-bold underline">
                                  Asignar en Almacenes →
                                </Link>
                              </div>
                            );
                          })()}
                        </div>
                      </>
                    ) : (
                      <div className="md:col-span-5">
                        <label htmlFor="dist-almacen" className="label-field text-xs">
                          Almacén de Despacho {modoEntrega === 'combo' ? '*' : ''}
                        </label>
                        <select
                          id="dist-almacen"
                          value={almacenId}
                          onChange={(e) => setAlmacenId(Number(e.target.value))}
                          className="input-field bg-white text-sm"
                        >
                          {(catalogos?.almacenes || []).map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.codigo} — {a.nombre}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {modoEntrega === 'combo' ? (
                      <div className="md:col-span-3">
                        <label htmlFor="dist-combo-cant" className="label-field text-xs">
                          Cantidad de Combos
                        </label>
                        <input
                          id="dist-combo-cant"
                          type="number"
                          min={1}
                          max={20}
                          disabled={comboBloqueadoPorRegla}
                          value={comboBloqueadoPorRegla ? 1 : comboCantidad}
                          onChange={(e) => {
                            if (comboBloqueadoPorRegla) return;
                            setComboCantidad(Math.max(1, Math.min(20, Number(e.target.value) || 1)));
                          }}
                          className="input-field text-sm font-mono disabled:bg-slate-100 disabled:cursor-not-allowed"
                        />
                      </div>
                    ) : (
                      <div className="md:col-span-3">
                        <label htmlFor="dist-buscar-prod" className="label-field text-xs">
                          Buscar producto
                        </label>
                        <input
                          id="dist-buscar-prod"
                          type="text"
                          value={busquedaProducto}
                          onChange={(e) => setBusquedaProducto(e.target.value)}
                          placeholder="Morral, Calendario..."
                          className="input-field text-sm"
                        />
                      </div>
                    )}
                  </div>
                    </>
                  )}

                  {modoEntrega === 'combo' ? (
                    <div className="space-y-4">
                      {/* Selector visual de Combos activos */}
                      <div className="space-y-2">
                        {(() => {
                          const combosVisibles =
                            comboBloqueadoPorRegla && comboAsignadoRegla
                              ? combosDisponibles.filter((c) => c.id === comboAsignadoRegla.id)
                              : combosDisponibles;
                          return (
                            <>
                              <p className="text-xs font-semibold text-text-sec uppercase">
                                {comboBloqueadoPorRegla
                                  ? 'Distintivo correspondiente al colegiado'
                                  : `Combos (Kits) activos disponibles (${combosVisibles.length})`}
                              </p>
                              {combosVisibles.length === 0 ? (
                                <div className="p-4 rounded-lg border border-dashed border-border-main bg-bg-layout text-xs text-text-sec text-center space-y-2">
                                  <p>No hay combos activos registrados en Almacén.</p>
                                  <Link
                                    href="/dashboard/almacen/productos"
                                    className="inline-block font-semibold text-primary hover:underline"
                                  >
                                    Ir a Almacén → Productos → Pestaña Combos para crear uno
                                  </Link>
                                </div>
                              ) : (
                                <div
                                  className={
                                    combosVisibles.length === 1
                                      ? 'grid grid-cols-1 gap-3'
                                      : 'grid grid-cols-1 md:grid-cols-2 gap-3'
                                  }
                                >
                                  {combosVisibles.map((combo) => {
                              const activoSel = combo.id === comboSeleccionadoId;
                              const sinControlStock =
                                !combo.requiereControlStock && !combo.tieneComponenteInactivo;
                              const stockComboAlm = almacenId
                                ? (combo.stockPorAlmacen?.[almacenId] ?? 0)
                                : 0;
                              const alcanza =
                                !combo.tieneComponenteInactivo &&
                                (sinControlStock ||
                                  (typeof stockComboAlm === 'number' &&
                                    stockComboAlm >= Math.max(1, Number(comboCantidad) || 1)));
                              const noCorrespondePorRegla =
                                comboBloqueadoPorRegla && combo.id !== comboAsignadoRegla?.id;
                              const esAsignadoPorRegla =
                                comboBloqueadoPorRegla && combo.id === comboAsignadoRegla?.id;
                              return (
                                <button
                                  key={combo.id}
                                  type="button"
                                  disabled={noCorrespondePorRegla}
                                  onClick={() => {
                                    if (noCorrespondePorRegla) return;
                                    setComboSeleccionadoId(combo.id);
                                    setComboCodigosRef({});
                                  }}
                                  title={
                                    noCorrespondePorRegla
                                      ? 'Este combo no corresponde a la fecha de incorporación del colegiado'
                                      : undefined
                                  }
                                  className={`text-left p-3.5 rounded-lg border transition-colors ${
                                    noCorrespondePorRegla
                                      ? 'border-border-main bg-slate-50 opacity-45 cursor-not-allowed'
                                      : activoSel
                                        ? 'border-[#16A34A] bg-green-50/40 ring-1 ring-[#16A34A]'
                                        : 'border-border-main bg-white hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="flex flex-col sm:flex-row items-start justify-between gap-4">
                                    <div className="flex-1 min-w-0 w-full space-y-2">
                                      <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[#16A34A] text-white uppercase">
                                              COMBO
                                            </span>
                                            <span className="text-xs font-mono text-text-sec">
                                              {combo.codigo}
                                            </span>
                                            {esAsignadoPorRegla && (
                                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-green-100 text-[#16A34A] border border-green-200">
                                                ASIGNADO
                                              </span>
                                            )}
                                            {noCorrespondePorRegla && (
                                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-200 text-slate-600">
                                                No corresponde
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-base font-bold text-text-main mt-1">
                                            {combo.nombre}
                                          </div>
                                        </div>
                                        <span
                                          className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold flex-shrink-0 ${
                                            sinControlStock
                                              ? 'bg-slate-100 text-slate-700 border border-slate-300'
                                              : alcanza
                                                ? 'bg-green-100 text-green-800'
                                                : 'bg-red-100 text-red-800'
                                          }`}
                                        >
                                          {sinControlStock ? 'Sin stock' : `Stock: ${stockComboAlm ?? 0}`}
                                        </span>
                                      </div>

                                      <div className="pt-2 border-t border-border-main/60 flex flex-col items-start gap-1.5">
                                        {combo.componentes.map((comp) => (
                                          <span
                                            key={comp.productoId}
                                            className="px-2.5 py-1 rounded bg-slate-100 border border-border-main text-xs text-text-main"
                                          >
                                            <strong className="font-mono">{comp.cantidad}×</strong>{' '}
                                            {comp.productoNombre}
                                          </span>
                                        ))}
                                      </div>
                                    </div>

                                    {combo.imagenBase64 && (
                                      <div
                                        className={`rounded-lg border border-border-main bg-white p-1.5 flex-shrink-0 flex items-center justify-center ${
                                          combosVisibles.length === 1
                                            ? 'w-44 h-44 sm:w-52 sm:h-52'
                                            : 'w-28 h-28 sm:w-32 sm:h-32'
                                        }`}
                                      >
                                        <img
                                          src={combo.imagenBase64}
                                          alt={combo.nombre}
                                          className="w-full h-full object-contain rounded"
                                        />
                                      </div>
                                    )}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        )}
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  ) : (
                    <>
                  {/* Catálogo interactivo de productos activos de Almacén */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-text-sec uppercase">
                      Productos disponibles en Almacén ({productosDisponiblesFiltrados.length})
                    </p>
                    {productosDisponiblesFiltrados.length === 0 ? (
                      <div className="p-4 rounded-lg border border-border-main bg-bg-layout text-xs text-text-sec text-center">
                        No se encontraron productos activos en Almacén con ese criterio.
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
                        {productosDisponiblesFiltrados.map((prod) => {
                          const seleccionado = productosSeleccionados.some(
                            (x) => x.productoId === prod.id,
                          );
                          const stockAlm = almacenId
                            ? prod.stockPorAlmacen?.[almacenId] ?? 0
                            : 0;
                          return (
                            <button
                              key={prod.id}
                              type="button"
                              onClick={() =>
                                seleccionado
                                  ? quitarProductoSeleccion(prod.id)
                                  : agregarProductoSeleccion(prod)
                              }
                              className={`text-left p-3 rounded-lg border transition-colors ${
                                seleccionado
                                  ? 'border-[#8f0404] bg-rose-50/40 ring-1 ring-[#8f0404]'
                                  : 'border-border-main bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-xs font-mono text-text-sec">
                                    {prod.codigo}
                                  </div>
                                  <div className="text-sm font-semibold text-text-main truncate">
                                    {prod.nombre}
                                  </div>
                                  <div className="text-[11px] text-text-sec truncate">
                                    {prod.categoriaNombre}
                                  </div>
                                </div>
                                <span
                                  className={`px-2 py-0.5 rounded text-[11px] font-semibold flex-shrink-0 ${
                                    seleccionado
                                      ? 'bg-[#8f0404] text-white'
                                      : 'bg-slate-100 text-text-main border border-border-main'
                                  }`}
                                >
                                  {seleccionado ? 'Seleccionado ✓' : '+ Agregar'}
                                </span>
                              </div>
                              <div className="mt-2 pt-1.5 border-t border-border-main/60 flex items-center justify-between text-[11px]">
                                <span className="text-text-sec">
                                  {prod.usaStock === false ? 'Control de stock:' : 'Stock en almacén:'}
                                </span>
                                {prod.usaStock === false ? (
                                  <strong className="font-medium text-slate-600">
                                    Sin control de stock
                                  </strong>
                                ) : (
                                  <strong
                                    className={`font-mono ${
                                      stockAlm > 0 ? 'text-success' : 'text-warning'
                                    }`}
                                  >
                                    {stockAlm} {prod.unidadBaseAbreviatura}
                                  </strong>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Lista de productos seleccionados para esta entrega */}
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-text-sec uppercase">
                      Productos seleccionados para entregar ({productosSeleccionados.length})
                    </p>
                    {productosSeleccionados.length === 0 ? (
                      <div className="p-4 rounded-lg border border-dashed border-border-main bg-bg-layout text-xs text-text-sec text-center">
                        Haga clic en uno o más productos de la lista superior para agregarlos a la entrega.
                      </div>
                    ) : (
                      <div className="overflow-x-auto border border-border-main rounded-lg">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="table-header border-b border-border-main">
                              <th className="py-2 px-3">Producto</th>
                              <th className="py-2 px-3 text-center w-24">Cantidad</th>
                              <th className="py-2 px-3 text-center w-36">Stock / Queda</th>
                              <th className="py-2 px-3">Código QR / Serie / Ref. (Opcional)</th>
                              <th className="py-2 px-3 text-right w-20">Acción</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border-main bg-white">
                            {productosSeleccionados.map((item) => {
                              const prodInfo = catalogos?.productos.find((p) => p.id === item.productoId);
                              const sinControlStock = prodInfo?.usaStock === false;
                              const stockActual = sinControlStock
                                ? null
                                : almacenId
                                  ? (prodInfo?.stockPorAlmacen?.[almacenId] ?? 0)
                                  : 0;
                              const stockQueda =
                                stockActual === null
                                  ? null
                                  : stockActual - (descontarStock && Boolean(almacenId) ? Number(item.cantidad || 1) : 0);
                              return (
                              <tr key={item.productoId}>
                                <td className="py-2 px-3">
                                  <div className="font-semibold text-text-main">
                                    {item.codigo} — {item.nombre}
                                  </div>
                                  <div className="text-[11px] text-text-sec">
                                    Unidad base: {item.unidadBaseAbreviatura}
                                  </div>
                                </td>
                                <td className="py-2 px-3">
                                  <input
                                    type="number"
                                    min={1}
                                    max={100}
                                    value={item.cantidad}
                                    onChange={(e) =>
                                      actualizarProductoSeleccion(item.productoId, {
                                        cantidad: Math.max(1, Number(e.target.value) || 1),
                                      })
                                    }
                                    className="input-field py-1 px-2 text-xs text-center font-mono"
                                  />
                                </td>
                                <td className="py-2 px-3 text-center font-mono">
                                  {sinControlStock ? (
                                    <span className="text-[11px] text-slate-500">Sin control</span>
                                  ) : (
                                    <div className="space-y-0.5">
                                      <div className="text-[11px] text-text-sec">
                                        Actual: <strong>{stockActual}</strong>
                                      </div>
                                      <div
                                        className={`text-[11px] font-bold ${
                                          (stockQueda ?? 0) < 0
                                            ? 'text-error'
                                            : (stockQueda ?? 0) === 0
                                              ? 'text-warning'
                                              : 'text-success'
                                        }`}
                                      >
                                        Queda: {stockQueda} {item.unidadBaseAbreviatura}
                                      </div>
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3">
                                  <input
                                    type="text"
                                    maxLength={120}
                                    value={item.codigoReferencia}
                                    onChange={(e) =>
                                      actualizarProductoSeleccion(item.productoId, {
                                        codigoReferencia: e.target.value,
                                      })
                                    }
                                    placeholder="Ej: código QR de tarjeta Beca o serie..."
                                    className="input-field py-1 px-2 text-xs font-mono"
                                  />
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => quitarProductoSeleccion(item.productoId)}
                                    className="text-xs font-semibold text-error hover:underline"
                                  >
                                    Quitar
                                  </button>
                                </td>
                              </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Opción de descuento de stock en Almacén */}
                  <div className="p-3 rounded-lg bg-bg-layout border border-border-main flex flex-wrap items-center justify-between gap-2 text-xs">
                    <label className="inline-flex items-center gap-2 font-medium text-text-main cursor-pointer">
                      <input
                        type="checkbox"
                        checked={descontarStock}
                        onChange={(e) => setDescontarStock(e.target.checked)}
                        className="w-4 h-4 accent-[#8f0404]"
                      />
                      Descontar stock automáticamente del almacén seleccionado (genera movimiento Kardex SALIDA)
                    </label>
                    <Link
                      href="/dashboard/almacen/ingresos/nuevo"
                      className="text-primary font-semibold hover:underline"
                    >
                      + Ingresar stock en Almacén
                    </Link>
                  </div>
                    </>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                    <div className="md:col-span-4">
                      {ticketsAutoActivoSede ? (
                        <>
                          <label className="label-field text-xs">
                            N° de Vale / Ticket (Automático) <span className="text-error">*</span>
                          </label>
                          {misTickets?.siguienteTicket ? (
                            <div className="rounded-lg border border-green-300 bg-green-50/70 px-3 py-2 flex items-center justify-between gap-2">
                              <div>
                                <p className="text-sm font-mono font-bold text-text-main">
                                  #{misTickets.siguienteTicket.numeroTicket}
                                </p>
                                <p className="text-[11px] text-success font-medium">
                                  Asignación automática ({misTickets.disponiblesCount} disp.)
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setModalMisTicketsOpen(true)}
                                className="text-xs font-semibold text-primary hover:underline"
                              >
                                Ver lista
                              </button>
                            </div>
                          ) : (
                            <div className="rounded-lg border border-error bg-red-50 px-3 py-2 flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-error">
                                Sin tickets disponibles
                              </span>
                              <button
                                type="button"
                                onClick={() => setModalMisTicketsOpen(true)}
                                className="btn-primary text-xs px-2.5 py-1"
                              >
                                Registrar Tickets
                              </button>
                            </div>
                          )}
                        </>
                      ) : (
                        <>
                          <label htmlFor="dist-vale" className="label-field text-xs">
                            N° de Vale / Ticket <span className="text-error">*</span>
                          </label>
                          <input
                            id="dist-vale"
                            type="text"
                            required
                            maxLength={50}
                            value={numeroVale}
                            onChange={(e) => {
                              const limpio = e.target.value.replace(/[^A-Za-z0-9-]/g, '');
                              setNumeroVale(limpio);
                              if (valeError) setValeError(null);
                            }}
                            onBlur={() => {
                              if (numeroVale.trim()) {
                                void validarNumeroVale(numeroVale);
                              }
                            }}
                            placeholder="Ej: 000125"
                            className={`input-field text-sm font-mono ${
                              valeError ? 'border-error focus:ring-error' : ''
                            }`}
                          />
                          {validandoVale && (
                            <p className="text-[11px] text-text-sec mt-1">Verificando disponibilidad...</p>
                          )}
                          {valeError && (
                            <p role="alert" className="text-[11px] text-error font-semibold mt-1">
                              {valeError}
                            </p>
                          )}
                        </>
                      )}
                    </div>

                    {(String(validacion?.colegiado?.tipoAsociado || '').toUpperCase().includes('VITALICIO') || padronActivoSede) && (
                      <div className="md:col-span-4">
                        <label htmlFor="dist-padron" className="label-field text-xs">
                          {padronActivoSede ? 'N° de Padrón' : 'N° de Padrón (Vitalicio)'}{' '}
                          <span className="text-error">*</span>
                        </label>
                        <input
                          id="dist-padron"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          required
                          maxLength={50}
                          value={numeroPadron}
                          onChange={(e) => {
                            const soloNumeros = e.target.value.replace(/\D+/g, '');
                            setNumeroPadron(soloNumeros);
                            if (padronError) setPadronError(null);
                          }}
                          onBlur={() => {
                            if (numeroPadron.trim()) {
                              void validarNumeroPadron(numeroPadron);
                            }
                          }}
                          placeholder="Ej: 000125"
                          className={`input-field text-sm font-mono ${
                            padronError ? 'border-error focus:ring-error' : ''
                          }`}
                        />
                        {validandoPadron && (
                          <p className="text-[11px] text-text-sec mt-1">Verificando disponibilidad...</p>
                        )}
                        {padronError && (
                          <p role="alert" className="text-[11px] text-error font-semibold mt-1">
                            {padronError}
                          </p>
                        )}
                      </div>
                    )}

                    <div
                      className={
                        String(validacion?.colegiado?.tipoAsociado || '').toUpperCase().includes('VITALICIO') ||
                        padronActivoSede
                          ? 'md:col-span-4'
                          : 'md:col-span-8'
                      }
                    >
                      <label htmlFor="dist-obs" className="label-field text-xs">
                        Observaciones de la entrega (opcional)
                      </label>
                      <textarea
                        id="dist-obs"
                        rows={2}
                        maxLength={1000}
                        value={observaciones}
                        onChange={(e) => setObservaciones(e.target.value)}
                        placeholder="Notas adicionales sobre la entrega en ventanilla..."
                        className="input-field text-sm"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border-main">
                    <div className="text-xs text-text-sec flex flex-wrap gap-4">
                      {modoEntrega === 'combo' ? (
                        <span>
                          Combo:{' '}
                          <strong
                            className={
                              seleccionEntregaValida ? 'text-success' : 'text-error'
                            }
                          >
                            {!comboSeleccionado
                              ? 'Seleccione un combo'
                              : comboComponentesBloqueantes.length > 0
                                ? `Bloqueado (falta stock en ${comboComponentesBloqueantes.length} componente(s))`
                                : `${comboSeleccionado.nombre} × ${comboCantidad} ✓`}
                          </strong>
                        </span>
                      ) : (
                        <span>
                          Productos:{' '}
                          <strong
                            className={
                              productosSeleccionados.length > 0 ? 'text-success' : 'text-error'
                            }
                          >
                            {productosSeleccionados.length > 0
                              ? `${productosSeleccionados.length} seleccionado(s) ✓`
                              : 'Seleccione al menos 1'}
                          </strong>
                        </span>
                      )}
                      <span>
                        {tipoEntrega === 'TERCERO' ? (
                          <>
                            Carta Poder + 3 Docs:{' '}
                            <strong
                              className={
                                /^\d{8,12}$/.test(terceroDni.trim()) &&
                                terceroNombre.trim().length >= 4 &&
                                (cartaPoderDoc || docsRemotosTercero?.cartaPoder) &&
                                (dniColegiadoDoc || docsRemotosTercero?.dniColegiado) &&
                                (dniTerceroDoc || docsRemotosTercero?.dniTercero)
                                  ? 'text-success'
                                  : 'text-error'
                              }
                            >
                              {/^\d{8,12}$/.test(terceroDni.trim()) &&
                              terceroNombre.trim().length >= 4 &&
                              (cartaPoderDoc || docsRemotosTercero?.cartaPoder) &&
                              (dniColegiadoDoc || docsRemotosTercero?.dniColegiado) &&
                              (dniTerceroDoc || docsRemotosTercero?.dniTercero)
                                ? 'Completo ✓'
                                : 'Pendiente'}
                            </strong>
                          </>
                        ) : (
                          <>
                            Huella SecuGen:{' '}
                            <strong
                              className={
                                !huelleroActivoSede || huella
                                  ? 'text-success'
                                  : 'text-error'
                              }
                            >
                              {!huelleroActivoSede
                                ? 'Desactivado en sede ✓'
                                : huella
                                  ? 'Lista ✓'
                                  : 'Pendiente'}
                            </strong>
                          </>
                        )}
                      </span>
                      <span>
                        {ticketsAutoActivoSede ? 'N° Ticket: ' : 'N° Vale: '}
                        {ticketsAutoActivoSede ? (
                          <strong className={misTickets?.siguienteTicket ? 'text-success' : 'text-error'}>
                            {misTickets?.siguienteTicket
                              ? `${misTickets.siguienteTicket.numeroTicket} (Auto) ✓`
                              : 'Sin tickets'}
                          </strong>
                        ) : (
                          <strong className={numeroVale.trim() && !valeError ? 'text-success' : 'text-error'}>
                            {numeroVale.trim() && !valeError
                              ? `${numeroVale.trim()} ✓`
                              : valeError
                                ? 'Inválido/Repetido'
                                : 'Pendiente'}
                          </strong>
                        )}
                      </span>
                      {(String(validacion?.colegiado?.tipoAsociado || '').toUpperCase().includes('VITALICIO') || padronActivoSede) && (
                        <span>
                          N° Padrón:{' '}
                          <strong className={numeroPadron.trim() && !padronError ? 'text-success' : 'text-error'}>
                            {numeroPadron.trim() && !padronError
                              ? `${numeroPadron.trim()} ✓`
                              : padronError
                                ? 'Repetido'
                                : 'Pendiente'}
                          </strong>
                        </span>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={
                        registrandoEntrega ||
                        validandoPadron ||
                        (esAdminMultiSede && !localId) ||
                        !seleccionEntregaValida ||
                        (tipoEntrega === 'TITULAR' &&
                          huelleroActivoSede &&
                          !huella) ||
                        (tipoEntrega === 'TERCERO' &&
                          (!/^\d{8,12}$/.test(terceroDni.trim()) ||
                            terceroNombre.trim().length < 4 ||
                            (String(validacion?.colegiado?.dni || '').replace(/\D+/g, '').trim() !== '' &&
                              terceroDni.replace(/\D+/g, '').trim() ===
                                String(validacion?.colegiado?.dni || '').replace(/\D+/g, '').trim()) ||
                            (normalizarTextoComparacion(validacion?.colegiado?.nombreCompleto) !== '' &&
                              normalizarTextoComparacion(terceroNombre) ===
                                normalizarTextoComparacion(validacion?.colegiado?.nombreCompleto)) ||
                            (!cartaPoderDoc && !docsRemotosTercero?.cartaPoder) ||
                            (!dniColegiadoDoc && !docsRemotosTercero?.dniColegiado) ||
                            (!dniTerceroDoc && !docsRemotosTercero?.dniTercero))) ||
                        (!ticketsAutoActivoSede && validandoVale) ||
                        (ticketsAutoActivoSede
                          ? !misTickets?.siguienteTicket
                          : !numeroVale.trim() || Boolean(valeError)) ||
                        (String(validacion?.colegiado?.tipoAsociado || '').toUpperCase().includes('VITALICIO') &&
                          (!numeroPadron.trim() || Boolean(padronError)))
                      }
                      className="btn-primary text-sm px-6 disabled:opacity-50"
                    >
                      {registrandoEntrega
                        ? 'Guardando...'
                        : 'Guardar Entrega'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== PESTAÑA 2: REPORTE DETALLADO ==================== */}
      {tab === 'reporte' && (
        <div className="space-y-6">
          {errorReporte && (
            <div role="alert" className="p-4 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
              {errorReporte}
            </div>
          )}

          {/* Totales KPI */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="card p-3.5">
              <p className="text-xs text-text-sec">Total Registros</p>
              <p className="text-xl font-bold text-text-main mt-1">
                {reporte?.totales.totalRegistros ?? 0}
              </p>
            </div>
            <div className="card p-3.5">
              <p className="text-xs text-text-sec">Entregados</p>
              <p className="text-xl font-bold text-success mt-1">
                {reporte?.totales.totalEntregados ?? 0}
              </p>
            </div>
            <div className="card p-3.5">
              <p className="text-xs text-text-sec">Con Carta Poder</p>
              <p className="text-xl font-bold text-amber-700 mt-1">
                {reporte?.totales.totalConCartaPoder ?? 0}
              </p>
            </div>
            <div className="card p-3.5">
              <p className="text-xs text-text-sec">Anulados</p>
              <p className="text-xl font-bold text-error mt-1">
                {reporte?.totales.totalAnulados ?? 0}
              </p>
            </div>
            <div className="card p-3.5">
              <p className="text-xs text-text-sec">Ordinarios</p>
              <p className="text-xl font-bold text-text-main mt-1">
                {reporte?.totales.totalOrdinarios ?? 0}
              </p>
            </div>
            <div className="card p-3.5">
              <p className="text-xs text-text-sec">Vitalicios</p>
              <p className="text-xl font-bold text-primary mt-1">
                {reporte?.totales.totalVitalicios ?? 0}
              </p>
            </div>
          </div>

          {/* Control Consolidado de Stock y Entregas por Local */}
          {controlLocales.length > 0 && (
            <div className="card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-main pb-2">
                <div>
                  <h2 className="text-base font-bold text-text-main">
                    Control de Stock y Entregas de Distintivos por Local
                  </h2>
                  <p className="text-xs text-text-sec">
                    Seguimiento consolidado de lo transferido al almacén de cada local, las entregas registradas y el saldo actual disponible.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Link href="/dashboard/almacen/transferencias/nuevo" className="btn-primary text-xs">
                    + Transferir Stock a Local
                  </Link>
                  <Link href="/dashboard/almacen/kardex?referenciaTipo=DISTINTIVO" className="btn-secondary text-xs">
                    Ver Kardex Distintivos
                  </Link>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {controlLocales.map((cl) => (
                  <div key={cl.localId} className="p-3.5 rounded-lg border border-border-main bg-bg-layout space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-[11px] text-text-sec">{cl.localCodigo}</div>
                        <div className="text-sm font-bold text-text-main">{cl.localNombre}</div>
                      </div>
                      {cl.almacenId ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                          {cl.almacenCodigo}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          Sin almacén
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center pt-1">
                      <div className="bg-white rounded p-1.5 border border-border-main">
                        <div className="text-[10px] text-text-sec">Recib. Transf.</div>
                        <div className="font-mono text-xs font-bold text-blue-700">
                          +{cl.totalRecibidoTransferenciasBase}
                        </div>
                      </div>
                      <div className="bg-white rounded p-1.5 border border-border-main">
                        <div className="text-[10px] text-text-sec">Entregas</div>
                        <div className="font-mono text-xs font-bold text-[#8f0404]">
                          {cl.totalEntregasRealizadas}
                        </div>
                      </div>
                      <div className="bg-white rounded p-1.5 border border-border-main">
                        <div className="text-[10px] text-text-sec">Stock Disp.</div>
                        <div className="font-mono text-xs font-bold text-success">
                          {cl.stockTotalUnidades}
                        </div>
                      </div>
                    </div>

                    {cl.stockProductos.length > 0 && (
                      <div className="pt-1 border-t border-border-main/60 flex flex-wrap gap-1">
                        {cl.stockProductos.slice(0, 4).map((sp) => (
                          <span
                            key={sp.productoId}
                            className="px-1.5 py-0.5 rounded bg-white border border-border-main text-[10px] font-mono text-text-main"
                          >
                            {sp.productoNombre}: <strong>{sp.stockActual}</strong> {sp.unidadBaseAbreviatura}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cuadro Estadístico de Entregas por Usuario (colores institucionales sobrios, con Nombre Completo, Firma y Huella) */}
          <div className="bg-white rounded-lg border border-slate-200 border-t-4 border-t-[#8f0404] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-base font-bold text-[#8f0404]">
                  Cuadro Estadístico de Entregas por Usuario
                </h2>
                <p className="text-xs text-slate-600">
                  Resumen de distintivos repartidos por cada operador, con descarga de cierre individual y apartado para Nombre Completo, Firma y Huella Digital.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={exportandoPdfUsuarios}
                  onClick={() => handleExportarCierreUsuarioPdf(undefined, undefined, 'ver')}
                  title="Ver Mi Cierre PDF"
                  className="btn-secondary inline-flex items-center gap-1.5 text-xs disabled:opacity-60"
                >
                  <Eye className="h-3.5 w-3.5" />
                  {exportandoPdfUsuarios ? 'Generando...' : 'Ver Mi Cierre PDF'}
                </button>
                <button
                  type="button"
                  disabled={exportandoPdfUsuarios}
                  onClick={() => handleExportarCierreUsuarioPdf(undefined, undefined, 'descargar')}
                  title="Descargar Mi Cierre PDF"
                  className="btn-primary inline-flex items-center gap-1.5 text-xs disabled:opacity-60"
                >
                  <Download className="h-3.5 w-3.5" />
                  {exportandoPdfUsuarios ? 'Generando PDF...' : 'Descargar Mi Cierre PDF'}
                </button>
                <button
                  type="button"
                  disabled={exportandoPdfUsuarios}
                  onClick={handleExportarResumenUsuariosPdf}
                  className="btn-secondary text-xs disabled:opacity-60"
                >
                  {exportandoPdfUsuarios
                    ? 'Generando PDF...'
                    : 'Exportar Cuadro General PDF'}
                </button>
              </div>
            </div>

            {!resumenUsuarios || resumenUsuarios.items.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">
                No hay entregas registradas por usuarios con los filtros actuales.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse border border-slate-200">
                  <thead>
                    <tr className="bg-[#F8FAFC] text-[#1E293B] border-b-2 border-[#8f0404]/30">
                      <th className="border border-slate-200 px-2.5 py-2 text-center w-10 font-semibold">N°</th>
                      <th className="border border-slate-200 px-3 py-2 text-left font-semibold">Usuario / Sede</th>
                      <th className="border border-slate-200 px-3 py-2 text-left font-semibold w-48">Repartidos (Estadístico)</th>
                      <th className="border border-slate-200 px-2.5 py-2 text-center font-semibold">Tit. / Terc.</th>
                      <th className="border border-slate-200 px-2.5 py-2 text-center font-semibold">Ord. / Vit.</th>
                      <th className="border border-slate-200 px-3 py-2 text-left font-semibold w-48">Nombre Completo</th>
                      <th className="border border-slate-200 px-3 py-2 text-center font-semibold w-40">Firma</th>
                      <th className="border border-slate-200 px-3 py-2 text-center font-semibold w-28">Huella</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resumenUsuarios.items.map((u, idx) => {
                      const pct =
                        resumenUsuarios.totales.totalEntregados > 0
                          ? Math.round((u.totalEntregados / resumenUsuarios.totales.totalEntregados) * 100)
                          : 0;
                      return (
                        <tr key={`${u.usuarioId}-${idx}`} className={idx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white'}>
                          <td className="border border-slate-200 px-2.5 py-3 text-center text-slate-600 font-semibold">
                            {idx + 1}
                          </td>
                          <td className="border border-slate-200 px-3 py-3">
                            <div className="font-semibold text-slate-800">{u.nombreCompleto}</div>
                            <div className="text-[11px] text-blue-700 font-medium">{u.localNombre}</div>
                            {/^\d+$/.test(u.usuarioId) && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={exportandoPdfUsuarios}
                                  onClick={() => handleExportarCierreUsuarioPdf(u.usuarioId, u.nombreCompleto, 'ver')}
                                  title="Ver Cierre PDF"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[10px] font-semibold text-slate-700 disabled:opacity-60"
                                >
                                  <Eye className="h-3 w-3" />
                                  Ver PDF
                                </button>
                                <button
                                  type="button"
                                  disabled={exportandoPdfUsuarios}
                                  onClick={() => handleExportarCierreUsuarioPdf(u.usuarioId, u.nombreCompleto, 'descargar')}
                                  title="Descargar Cierre PDF"
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#8f0404]/30 bg-red-50/70 hover:bg-red-100/70 text-[10px] font-semibold text-[#8f0404] disabled:opacity-60"
                                >
                                  <Download className="h-3 w-3" />
                                  Descargar PDF
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="border border-slate-200 px-3 py-3">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-sm font-bold text-[#8f0404]">{u.totalEntregados}</span>
                              <span className="text-[11px] font-semibold text-slate-600">{pct}%</span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-red-100/70 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-[#8f0404]"
                                style={{ width: `${Math.max(pct, u.totalEntregados > 0 ? 4 : 0)}%` }}
                              />
                            </div>
                            {u.totalAnulados > 0 && (
                              <div className="text-[10px] text-amber-700 mt-1">Anulados: {u.totalAnulados}</div>
                            )}
                          </td>
                          <td className="border border-slate-200 px-2.5 py-3 text-center font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-800 font-semibold">{u.titulares}</span>
                            <span className="mx-1 text-slate-400">/</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold">{u.terceros}</span>
                          </td>
                          <td className="border border-slate-200 px-2.5 py-3 text-center font-mono">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold">{u.ordinarios}</span>
                            <span className="mx-1 text-slate-400">/</span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-semibold">{u.vitalicios}</span>
                          </td>
                          <td className="border border-slate-200 px-3 py-3 align-bottom">
                            <div className="text-[11px] text-slate-700 mb-4">{u.nombreCompleto}</div>
                            <div className="border-b border-slate-300 w-full" />
                          </td>
                          <td className="border border-slate-200 px-3 py-3 align-bottom">
                            <div className="h-10" />
                            <div className="border-b border-slate-300 w-full" />
                          </td>
                          <td className="border border-slate-200 px-3 py-3">
                            <div className="w-16 h-12 mx-auto rounded border border-slate-300 bg-white" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="bg-red-50/60 font-semibold text-[#8f0404]">
                      <td colSpan={2} className="border border-slate-200 px-3 py-2 text-right">
                        TOTAL GENERAL ({resumenUsuarios.totales.totalUsuarios} usuarios):
                      </td>
                      <td className="border border-slate-200 px-3 py-2 text-sm">
                        {resumenUsuarios.totales.totalEntregados} repartidos
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2 text-center font-mono">
                        {resumenUsuarios.totales.totalTitulares} / {resumenUsuarios.totales.totalTerceros}
                      </td>
                      <td className="border border-slate-200 px-2.5 py-2 text-center font-mono">
                        {resumenUsuarios.totales.totalOrdinarios} / {resumenUsuarios.totales.totalVitalicios}
                      </td>
                      <td colSpan={3} className="border border-slate-200 px-3 py-2 text-[11px] font-normal text-slate-500">
                        Apartado reservado para conformidad física (Nombre Completo, Firma y Huella).
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {/* Filtros completos */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (page !== 1) {
                setPage(1);
              } else {
                void cargarReporte();
              }
            }}
            className="card p-4 space-y-3"
          >
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="label-field text-xs">Local de Entrega</label>
                <select
                  value={sedeFijaBloqueada && usuarioLocalId ? String(usuarioLocalId) : fltLocalId}
                  onChange={(e) => setFltLocalId(e.target.value)}
                  disabled={sedeFijaBloqueada}
                  className="input-field bg-white text-sm disabled:bg-slate-100 disabled:text-text-sec"
                >
                  {!sedeFijaBloqueada && <option value="">Todos los locales</option>}
                  {(catalogos?.locales || [])
                    .filter((l) => !sedeFijaBloqueada || l.id === usuarioLocalId)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.nombre}
                      </option>
                    ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">DNI</label>
                <input
                  type="text"
                  value={fltDni}
                  onChange={(e) => setFltDni(e.target.value)}
                  placeholder="DNI..."
                  className="input-field text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">CIP</label>
                <input
                  type="text"
                  value={fltCip}
                  onChange={(e) => setFltCip(e.target.value)}
                  placeholder="N° CIP..."
                  className="input-field text-sm"
                />
              </div>
              <div className="md:col-span-3">
                <label className="label-field text-xs">Nombre completo</label>
                <input
                  type="text"
                  value={fltNombre}
                  onChange={(e) => setFltNombre(e.target.value)}
                  placeholder="Apellidos o nombres..."
                  className="input-field text-sm"
                />
              </div>
              <div className="md:col-span-3">
                <label className="label-field text-xs">Capítulo</label>
                <select
                  value={fltCapitulo}
                  onChange={(e) => setFltCapitulo(e.target.value)}
                  className="input-field bg-white text-sm"
                >
                  <option value="">Todos los capítulos</option>
                  {(catalogos?.capitulos || []).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">Condición</label>
                <select
                  value={fltCondicion}
                  onChange={(e) => setFltCondicion(e.target.value)}
                  className="input-field bg-white text-sm"
                >
                  <option value="TODOS">Todas</option>
                  <option value="ORDINARIO">Ordinario</option>
                  <option value="VITALICIO">Vitalicio</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-2">
                <label className="label-field text-xs">Fecha Desde</label>
                <input
                  type="date"
                  value={fltFechaDesde}
                  onChange={(e) => setFltFechaDesde(e.target.value)}
                  className="input-field text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">Fecha Hasta</label>
                <input
                  type="date"
                  value={fltFechaHasta}
                  onChange={(e) => setFltFechaHasta(e.target.value)}
                  className="input-field text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">Usuario Entrega</label>
                <select
                  value={!esAdminMultiSede && usuarioActualId ? String(usuarioActualId) : fltUsuarioId}
                  onChange={(e) => setFltUsuarioId(e.target.value)}
                  disabled={!esAdminMultiSede}
                  className="input-field bg-white text-sm disabled:bg-slate-100 disabled:text-text-sec"
                >
                  {esAdminMultiSede ? (
                    <>
                      <option value="">Todos</option>
                      {(catalogos?.usuarios || []).map((u) => (
                        <option key={u.id} value={u.id}>{u.nombreCompleto}</option>
                      ))}
                    </>
                  ) : (
                    <option value={usuarioActualId ? String(usuarioActualId) : ''}>
                      Solo mis entregas
                    </option>
                  )}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">Estado Entrega</label>
                <select
                  value={fltEstado}
                  onChange={(e) => setFltEstado(e.target.value as any)}
                  className="input-field bg-white text-sm"
                >
                  <option value="TODOS">Todos</option>
                  <option value="ENTREGADO">Entregado</option>
                  <option value="ANULADO">Anulado</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">Carta Poder</label>
                <select
                  value={fltCartaPoder}
                  onChange={(e) => setFltCartaPoder(e.target.value as any)}
                  className="input-field bg-white text-sm"
                >
                  <option value="TODOS">Todos</option>
                  <option value="CON">Con Carta Poder</option>
                  <option value="SIN">Sin Carta Poder</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">Cód. Ticket / Vale</label>
                <input
                  type="text"
                  value={fltNumeroVale}
                  onChange={(e) => setFltNumeroVale(e.target.value.trim())}
                  placeholder="Ej: 000125"
                  className="input-field text-sm font-mono"
                />
              </div>
              <div className="md:col-span-2">
                <label className="label-field text-xs">Cód. Verificación</label>
                <input
                  type="text"
                  value={fltCodigoVerif}
                  onChange={(e) => setFltCodigoVerif(e.target.value.toUpperCase())}
                  placeholder="TER-..."
                  className="input-field text-sm font-mono"
                />
              </div>
              <div className="md:col-span-2 flex items-end">
                <button
                  type="submit"
                  disabled={loadingReporte}
                  className="btn-primary w-full text-sm py-2"
                >
                  {loadingReporte ? 'Buscando...' : 'Buscar'}
                </button>
              </div>
            </div>
          </form>

          {/* Tabla del Reporte con Fecha y Hora separadas */}
          <div className="card p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="table-header border-b border-border-main">
                    <th className="py-2.5 px-3">Código / DNI / CIP</th>
                    <th className="py-2.5 px-3">Colegiado / Capítulo</th>
                    <th className="py-2.5 px-3 text-center">Huella</th>
                    <th className="py-2.5 px-3 text-center">Firma</th>
                    <th className="py-2.5 px-3">Fecha</th>
                    <th className="py-2.5 px-3">Hora</th>
                    <th className="py-2.5 px-3">Usuario / Sede</th>
                    <th className="py-2.5 px-3">Condición</th>
                    <th className="py-2.5 px-3">Producto / Obs.</th>
                    <th className="py-2.5 px-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-main">
                  {loadingReporte ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-text-sec">
                        Cargando reporte de entregas...
                      </td>
                    </tr>
                  ) : !reporte || reporte.items.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-10 text-center text-text-sec">
                        No se encontraron entregas con los filtros seleccionados.
                      </td>
                    </tr>
                  ) : (
                    reporte.items.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-primary">{r.codigo}</div>
                          {r.numeroVale && (
                            <div className="font-mono font-semibold text-text-main">
                              Vale: {r.numeroVale}
                            </div>
                          )}
                          {r.numeroPadron && (
                            <div className="font-mono font-semibold text-text-main">
                              Padrón: {r.numeroPadron}
                            </div>
                          )}
                          <div className="font-mono text-text-main">DNI: {r.dni}</div>
                          <div className="font-mono text-text-sec">CIP: {r.cip}</div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-text-main">{r.nombreCompleto}</div>
                          <div className="text-text-sec">{r.capitulo || '—'}</div>
                          <div className="mt-1">
                            <span className={r.estado === 'ENTREGADO' ? 'badge-approved' : 'badge-rejected'}>
                              {r.estado}
                            </span>
                          </div>
                        </td>
                        <td
                          className="py-2.5 px-3 text-center align-middle"
                          onDragOver={
                            esAdminMultiSede ||
                            (!r.huellaPngBase64 &&
                              r.estado === 'ENTREGADO' &&
                              String(r.entregadoPor || '') === String(usuarioActualId || ''))
                              ? (e) => e.preventDefault()
                              : undefined
                          }
                          onDrop={
                            esAdminMultiSede ||
                            (!r.huellaPngBase64 &&
                              r.estado === 'ENTREGADO' &&
                              String(r.entregadoPor || '') === String(usuarioActualId || ''))
                              ? (e) => {
                                  e.preventDefault();
                                  void subirBiometriaRapida(
                                    r.id,
                                    'huella',
                                    e.dataTransfer.files?.[0] || null,
                                  );
                                }
                              : undefined
                          }
                        >
                          <div className="flex flex-col items-center gap-1">
                            {r.huellaPngBase64 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewImagen({
                                    titulo: `Huella Digital — ${r.nombreCompleto} (CIP ${r.cip})`,
                                    src: `data:image/png;base64,${r.huellaPngBase64}`,
                                  })
                                }
                                className="inline-flex items-center justify-center h-14 border border-border-main rounded bg-white p-1 hover:border-primary"
                                title="Clic para ampliar huella"
                              >
                                <img
                                  src={`data:image/png;base64,${r.huellaPngBase64}`}
                                  alt="Huella"
                                  className="w-10 h-12 object-contain"
                                />
                              </button>
                            ) : (
                              <span className="text-text-sec">Sin huella</span>
                            )}
                            {(esAdminMultiSede ||
                              (r.estado === 'ENTREGADO' &&
                                String(r.entregadoPor || '') === String(usuarioActualId || '') &&
                                (!r.huellaPngBase64 || Boolean(r.regularizacionTerceroHabilitada)))) && (
                              <label
                                title="Clic para subir al instante o arrastre una imagen aquí"
                                className="text-[11px] font-semibold text-[#8f0404] hover:underline cursor-pointer"
                              >
                                {subiendoBiometriaKey === `${r.id}-huella`
                                  ? 'Subiendo...'
                                  : r.huellaPngBase64
                                    ? 'Cambiar'
                                    : 'Subir huella'}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  disabled={subiendoBiometriaKey === `${r.id}-huella`}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0] || null;
                                    e.target.value = '';
                                    void subirBiometriaRapida(r.id, 'huella', file);
                                  }}
                                  className="sr-only"
                                />
                              </label>
                            )}
                          </div>
                        </td>
                        <td
                          className="py-2.5 px-3 text-center align-middle"
                          onDragOver={
                            esAdminMultiSede ||
                            (!r.firmaBase64 &&
                              r.estado === 'ENTREGADO' &&
                              String(r.entregadoPor || '') === String(usuarioActualId || ''))
                              ? (e) => e.preventDefault()
                              : undefined
                          }
                          onDrop={
                            esAdminMultiSede ||
                            (!r.firmaBase64 &&
                              r.estado === 'ENTREGADO' &&
                              String(r.entregadoPor || '') === String(usuarioActualId || ''))
                              ? (e) => {
                                  e.preventDefault();
                                  void subirBiometriaRapida(
                                    r.id,
                                    'firma',
                                    e.dataTransfer.files?.[0] || null,
                                  );
                                }
                              : undefined
                          }
                        >
                          <div className="flex flex-col items-center gap-1">
                            {r.firmaBase64 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setPreviewImagen({
                                    titulo: `Firma Digital — ${r.nombreCompleto} (CIP ${r.cip})`,
                                    src: `data:image/png;base64,${r.firmaBase64}`,
                                  })
                                }
                                className="inline-flex items-center justify-center h-14 border border-border-main rounded bg-white p-1 hover:border-primary"
                                title="Clic para ampliar firma"
                              >
                                <img
                                  src={`data:image/png;base64,${r.firmaBase64}`}
                                  alt="Firma"
                                  className="w-20 h-12 object-contain"
                                />
                              </button>
                            ) : (
                              <span className="text-text-sec">Sin firma</span>
                            )}
                            {(esAdminMultiSede ||
                              (r.estado === 'ENTREGADO' &&
                                String(r.entregadoPor || '') === String(usuarioActualId || '') &&
                                (!r.firmaBase64 || Boolean(r.regularizacionTerceroHabilitada)))) && (
                              <label
                                title="Clic para subir al instante o arrastre una imagen aquí"
                                className="text-[11px] font-semibold text-[#8f0404] hover:underline cursor-pointer"
                              >
                                {subiendoBiometriaKey === `${r.id}-firma`
                                  ? 'Subiendo...'
                                  : r.firmaBase64
                                    ? 'Cambiar'
                                    : 'Subir firma'}
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  disabled={subiendoBiometriaKey === `${r.id}-firma`}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0] || null;
                                    e.target.value = '';
                                    void subirBiometriaRapida(r.id, 'firma', file);
                                  }}
                                  className="sr-only"
                                />
                              </label>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono text-text-main">
                          {new Date(r.fechaEntrega).toLocaleDateString('es-PE', {
                            year: 'numeric',
                            month: '2-digit',
                            day: '2-digit',
                          })}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-mono text-text-sec">
                          {new Date(r.fechaEntrega).toLocaleTimeString('es-PE', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                            hour12: false,
                          })}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="text-text-main">{r.entregadoPorNombre}</div>
                          {r.localNombre && (
                            <div className="text-text-sec text-[11px]">{r.localNombre}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="font-semibold text-text-main">{r.condicionColegiado}</div>
                          {r.tipoEntrega === 'TERCERO' && (
                            <div className="mt-1 space-y-0.5 text-[11px]">
                              <span className="inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                                TERCERO (CARTA PODER)
                              </span>
                              <div className="text-text-main font-medium">
                                {r.terceroNombreCompleto} (DNI {r.terceroDni})
                              </div>
                              {r.codigoVerificacionTercero && (
                                <div className="font-mono text-[#8f0404]">
                                  Verif: {r.codigoVerificacionTercero}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 max-w-[240px]">
                          <div className="text-text-main">
                            {r.items
                              .filter((i) => i.entregado)
                              .map((i) =>
                                i.codigoReferencia ? `${i.nombreItem} (${i.codigoReferencia})` : i.nombreItem,
                              )
                              .join(', ')}
                          </div>
                          {r.tipoEntrega === 'TERCERO' && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {r.tieneCartaPoder && (
                                <button
                                  type="button"
                                  onClick={() => handleVerDocumentoTerceroInterno(r.id, 'carta-poder')}
                                  className="px-1.5 py-0.5 rounded border border-[#8f0404] text-[#8f0404] text-[10px] font-semibold hover:bg-red-50"
                                >
                                  Carta Poder
                                </button>
                              )}
                              {r.tieneDniColegiado && (
                                <button
                                  type="button"
                                  onClick={() => handleVerDocumentoTerceroInterno(r.id, 'dni-colegiado')}
                                  className="px-1.5 py-0.5 rounded border border-border-main text-text-main text-[10px] font-semibold hover:bg-slate-100"
                                >
                                  DNI Col.
                                </button>
                              )}
                              {r.tieneDniTercero && (
                                <button
                                  type="button"
                                  onClick={() => handleVerDocumentoTerceroInterno(r.id, 'dni-tercero')}
                                  className="px-1.5 py-0.5 rounded border border-border-main text-text-main text-[10px] font-semibold hover:bg-slate-100"
                                >
                                  DNI Terc.
                                </button>
                              )}
                            </div>
                          )}
                          {r.observaciones && (
                            <p className="text-text-sec truncate mt-0.5" title={r.observaciones}>
                              Obs: {r.observaciones}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="flex flex-col items-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setDetalleEntregaModal(r)}
                              title="Ver toda la información de la entrega"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#8f0404] text-[#8f0404] text-[11px] font-semibold hover:bg-red-50 transition-colors"
                            >
                              <svg
                                className="w-3.5 h-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                                />
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                                />
                              </svg>
                              Ver detalle
                            </button>
                            {puedeAnular && r.estado === 'ENTREGADO' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setAnulandoId(anulandoId === r.id ? null : r.id);
                                  setMotivoAnulacion('');
                                }}
                                className="text-[11px] font-semibold text-error hover:underline"
                              >
                                Anular
                              </button>
                            )}
                          </div>
                          {anulandoId === r.id && (
                            <div className="mt-2 p-2 rounded border border-red-200 bg-red-50 text-left space-y-1.5 w-52">
                              <input
                                type="text"
                                value={motivoAnulacion}
                                onChange={(e) => setMotivoAnulacion(e.target.value)}
                                placeholder="Motivo anulación (mín. 5)..."
                                className="input-field bg-white text-xs py-1"
                              />
                              <div className="flex justify-end gap-1">
                                <button
                                  type="button"
                                  onClick={() => setAnulandoId(null)}
                                  className="btn-secondary py-0.5 px-2 text-[11px]"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={procesandoAccionId === r.id}
                                  onClick={() => handleAnularEntrega(r.id)}
                                  className="btn-danger py-0.5 px-2 text-[11px]"
                                >
                                  Confirmar
                                </button>
                              </div>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-border-main bg-bg-layout flex flex-wrap items-center justify-between gap-2 text-xs text-text-sec">
              <span>
                Mostrando <strong className="text-text-main">{reporte?.items.length ?? 0}</strong> de{' '}
                <strong className="text-text-main">{reporte?.pagination.total ?? 0}</strong> entrega(s)
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={limit}
                  onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
                  className="input-field bg-white text-xs py-1 w-auto"
                >
                  <option value={15}>15 / pág.</option>
                  <option value={30}>30 / pág.</option>
                  <option value={50}>50 / pág.</option>
                </select>
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="btn-secondary py-1 px-3 text-xs disabled:opacity-40"
                >
                  Anterior
                </button>
                <span className="font-medium text-text-main">
                  Página {page} de {reporte?.pagination.totalPages ?? 1}
                </span>
                <button
                  type="button"
                  disabled={page >= (reporte?.pagination.totalPages ?? 1)}
                  onClick={() => setPage((p) => p + 1)}
                  className="btn-secondary py-1 px-3 text-xs disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Alerta grande en medio de la pantalla para Estados Especiales (Temporal, Transferido, Suspendido, Fallecido) */}
      {mostrarAlertaEspecial && validacion && (() => {
        const alertasEspeciales = validacion.alertas.filter((al) =>
          [
            'FALLECIDO',
            'SUSPENDIDO',
            'TRANSFERIDO',
            'TRANSFERIDO_A_CUSCO',
            'TEMPORAL',
            'TEMPORAL_PAGO_VIGENTE',
          ].includes(al.codigo),
        );
        if (alertasEspeciales.length === 0) return null;
        const tieneBloqueo = alertasEspeciales.some((al) => al.severidad === 'BLOQUEO');
        const esTemporalConPago = alertasEspeciales.some(
          (al) => al.codigo === 'TEMPORAL_PAGO_VIGENTE',
        );
        const esTransferidoCusco = alertasEspeciales.some(
          (al) => al.codigo === 'TRANSFERIDO_A_CUSCO',
        );

        return (
          <div
            className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
            onClick={() => setMostrarAlertaEspecial(false)}
          >
            <div
              className={`bg-white rounded-xl border-2 max-w-2xl w-full shadow-2xl overflow-hidden ${
                tieneBloqueo ? 'border-red-600' : 'border-amber-500'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className={`px-6 py-4 text-white flex items-center justify-between gap-3 ${
                  tieneBloqueo ? 'bg-[#8f0404]' : 'bg-amber-600'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/20 text-xl font-bold">
                    !
                  </span>
                  <div>
                    <h3 className="text-lg font-bold tracking-tight">
                      {tieneBloqueo
                        ? 'ALERTA DE RESTRICCIÓN EN PADRÓN'
                        : esTemporalConPago
                          ? 'VERIFICACIÓN DE COLEGIADO TEMPORAL (PAGO ANUAL)'
                          : 'AVISO DE TRANSFERENCIA AL CD CUSCO'}
                    </h3>
                    <p className="text-xs text-white/90">
                      {validacion.colegiado.nombreCompleto} • CIP {validacion.colegiado.cip} • DNI{' '}
                      {validacion.colegiado.dni}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded text-xs font-mono font-bold bg-white text-text-main">
                  {validacion.condicionDetectada}
                </span>
              </div>

              <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                {alertasEspeciales.map((al, idx) => (
                  <div
                    key={`${al.codigo}-modal-${idx}`}
                    className={`p-4 rounded-lg border space-y-2 ${
                      al.severidad === 'BLOQUEO'
                        ? 'bg-red-50 border-red-300 text-red-950'
                        : 'bg-amber-50 border-amber-300 text-amber-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-base font-bold">{al.titulo}</h4>
                      <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-white border border-current/20">
                        {al.codigo}
                      </span>
                    </div>
                    <p className="text-sm leading-relaxed">{al.descripcion}</p>

                    {al.codigo === 'FALLECIDO' && (() => {
                      const fecFalRaw =
                        al.datos?.fechaDefuncion ||
                        validacion.casosEspeciales?.fallecido?.fechaDefuncion ||
                        null;
                      const fecFalFmt = fecFalRaw
                        ? String(fecFalRaw).split('-').reverse().join('/')
                        : 'Sin registro';
                      return (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-current/15 text-xs">
                          <div>
                            <span className="text-text-sec block">Fecha de Fallecimiento</span>
                            <strong className="font-mono text-sm text-[#8f0404]">{fecFalFmt}</strong>
                          </div>
                          {(al.datos?.causaFallecimiento ||
                            validacion.casosEspeciales?.fallecido?.observaciones) && (
                            <div>
                              <span className="text-text-sec block">Detalle / Observación</span>
                              <strong>
                                {al.datos?.causaFallecimiento ||
                                  validacion.casosEspeciales?.fallecido?.observaciones}
                              </strong>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {(al.codigo === 'TEMPORAL' || al.codigo === 'TEMPORAL_PAGO_VIGENTE') && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-current/15 text-xs">
                        <div>
                          <span className="text-text-sec block">Régimen / Cuota Anual</span>
                          <strong className="font-mono">S/ 4,000.00 / año</strong>
                        </div>
                        <div>
                          <span className="text-text-sec block">Último Pago</span>
                          <strong className="font-mono">
                            {al.datos?.fechaUltimoPago || 'Sin registro'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-text-sec block">Habilitado Hasta</span>
                          <strong className="font-mono">
                            {al.datos?.fechaHabilitado || 'Sin registro'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-text-sec block">Estado en Colegio</span>
                          <strong className="font-mono">
                            {al.datos?.pagoVigente ? 'ACTIVO / VIGENTE' : 'INACTIVO / NO PAGÓ'}
                          </strong>
                        </div>
                      </div>
                    )}

                    {(al.codigo === 'TRANSFERIDO' || al.codigo === 'TRANSFERIDO_A_CUSCO') && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-current/15 text-xs">
                        <div>
                          <span className="text-text-sec block">Ruta Transferencia</span>
                          <strong>
                            {al.datos?.departamentoOrigen || '—'} →{' '}
                            {al.datos?.departamentoDestino || '—'}
                          </strong>
                        </div>
                        <div>
                          <span className="text-text-sec block">N° Expediente</span>
                          <strong className="font-mono">{al.datos?.expediente || '—'}</strong>
                        </div>
                        <div>
                          <span className="text-text-sec block">Fecha Solicitud</span>
                          <strong className="font-mono">{al.datos?.fechaSolicitud || '—'}</strong>
                        </div>
                        <div>
                          <span className="text-text-sec block">Fecha Registro</span>
                          <strong className="font-mono">{al.datos?.fechaRegistro || '—'}</strong>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-border-main flex flex-wrap items-center justify-end gap-3">
                {esTemporalConPago && !tieneBloqueo ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMostrarAlertaEspecial(false);
                        setValidacion(null);
                      }}
                      className="btn-secondary text-sm"
                    >
                      Cancelar / No Entregar
                    </button>
                    <button
                      type="button"
                      onClick={() => setMostrarAlertaEspecial(false)}
                      className="btn-primary text-sm"
                    >
                      Pago Verificado — Continuar
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMostrarAlertaEspecial(false)}
                    className={esTransferidoCusco && !tieneBloqueo ? 'btn-primary text-sm' : 'btn-secondary text-sm'}
                  >
                    Entendido / Cerrar Alerta
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Popup automático con toda la información de validación + WhatsApp (enlace PDF) */}
      <ValidacionDetalleModal
        open={mostrarPopupValidacion}
        validacion={validacion}
        waCelularCustom={waCelularCustom}
        onChangeWaCelular={setWaCelularCustom}
        onEnviarWhatsapp={handleEnviarWhatsappValidacion}
        enviandoWhatsapp={enviandoWhatsappValidacion}
        onClose={() => {
          setMostrarPopupValidacion(false);
    setMostrarAlertaEspecial(false);
    setMostrarAlertaStock(false);
          if (
            validacion?.casosEspeciales?.entregaPrevia?.existe ||
            validacion?.condicionDetectada === 'YA_ENTREGADO'
          ) {
            setValidacion(null);
          }
        }}
      />

      {/* Alerta centrada en medio de la pantalla para Stock Insuficiente o Stock <= Stock Mínimo */}
      {mostrarAlertaStock &&
        (comboComponentesBloqueantes.length > 0 || comboComponentesBajoMinimo.length > 0) && (() => {
          const esInsuficiente = comboComponentesBloqueantes.length > 0;
          return (
            <div
              className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
              onClick={() => setMostrarAlertaStock(false)}
            >
              <div
                className={`bg-white rounded-xl border-2 max-w-xl w-full shadow-2xl overflow-hidden ${
                  esInsuficiente ? 'border-[#8f0404]' : 'border-amber-500'
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  className={`px-6 py-4 text-white flex items-center justify-between gap-3 ${
                    esInsuficiente ? 'bg-[#8f0404]' : 'bg-amber-600'
                  }`}
                >
                  <div>
                    <h3 className="text-base font-bold">
                      {esInsuficiente
                        ? 'STOCK INSUFICIENTE EN ALMACÉN'
                        : 'STOCK MENOR O IGUAL AL STOCK MÍNIMO'}
                    </h3>
                    <p className="text-xs text-white/90 mt-0.5">
                      {comboSeleccionado?.nombre || 'Combo de Distintivo'} •{' '}
                      {localActual?.nombre || 'Sede actual'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMostrarAlertaStock(false)}
                    className="text-white/90 hover:text-white text-lg font-bold px-2"
                    aria-label="Cerrar"
                  >
                    ×
                  </button>
                </div>

                <div className="p-6 space-y-4 max-h-[65vh] overflow-y-auto text-xs">
                  {esInsuficiente ? (
                    <p className="text-sm text-text-main leading-relaxed">
                      {puedeIngresarStockAlmacen ? (
                        <>
                          No hay stock suficiente para completar la entrega de{' '}
                          <strong>{comboSeleccionado?.nombre}</strong>. Ingrese stock en Almacén
                          antes de continuar:
                        </>
                      ) : (
                        <>
                          No hay stock suficiente en esta sede para completar la entrega de{' '}
                          <strong>{comboSeleccionado?.nombre}</strong>. Por favor solicite al área
                          de <strong>Almacén o Administración</strong> la reposición de stock antes
                          de continuar:
                        </>
                      )}
                    </p>
                  ) : (
                    <p className="text-sm text-text-main leading-relaxed">
                      {puedeIngresarStockAlmacen ? (
                        <>
                          Uno o más productos del combo han alcanzado o están por debajo de su{' '}
                          <strong>stock mínimo</strong>. Se recomienda registrar un nuevo ingreso de
                          stock en Almacén:
                        </>
                      ) : (
                        <>
                          Uno o más productos del combo han alcanzado o están por debajo de su{' '}
                          <strong>stock mínimo</strong> en esta sede. Se recomienda informar al área
                          de <strong>Almacén</strong> para su reposición:
                        </>
                      )}
                    </p>
                  )}

                  <ul className="space-y-2">
                    {(esInsuficiente ? comboComponentesBloqueantes : comboComponentesBajoMinimo).map(
                      (c) => (
                        <li
                          key={c.productoId}
                          className={`p-3 rounded-lg border flex flex-wrap items-center justify-between gap-2 ${
                            esInsuficiente
                              ? 'bg-red-50 border-red-200 text-red-950'
                              : 'bg-amber-50 border-amber-200 text-amber-950'
                          }`}
                        >
                          <span className="font-semibold">{c.productoNombre}</span>
                          <span className="font-mono">
                            Disponible: <strong>{c.stockDisp}</strong> {c.unidadBaseAbreviatura} •{' '}
                            {esInsuficiente
                              ? `Requerido: ${c.requerido} ${c.unidadBaseAbreviatura}`
                              : `Stock mínimo: ${c.stockMinimo} ${c.unidadBaseAbreviatura}`}
                          </span>
                        </li>
                      ),
                    )}
                  </ul>
                </div>

                <div className="px-6 py-4 bg-slate-50 border-t border-border-main flex flex-wrap items-center justify-end gap-3">
                  {puedeIngresarStockAlmacen && (
                    <Link
                      href="/dashboard/almacen/ingresos/nuevo"
                      className="btn-primary text-xs"
                    >
                      + Registrar Ingreso de Stock en Almacén
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => setMostrarAlertaStock(false)}
                    className="btn-secondary text-xs"
                  >
                    {esInsuficiente ? 'Cerrar' : 'Entendido, continuar'}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

      {/* Modal completo de información de entrega (Titular vs Tercero con Carta Poder y Documentos) */}
      {detalleEntregaModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => setDetalleEntregaModal(null)}
        >
          <div
            className="bg-white rounded-xl border border-border-main max-w-3xl w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#8f0404] text-white px-6 py-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold">
                    Detalle Completo de Entrega • {detalleEntregaModal.codigo}
                  </h3>
                  <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-white text-text-main">
                    {detalleEntregaModal.estado}
                  </span>
                  <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-white/20 text-white">
                    {detalleEntregaModal.tipoEntrega === 'TERCERO'
                      ? 'TERCERO (CARTA PODER)'
                      : 'TITULAR'}
                  </span>
                </div>
                <div className="text-xs text-white/90 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>
                    Fecha:{' '}
                    {new Date(detalleEntregaModal.fechaEntrega).toLocaleString('es-PE', {
                      timeZone: 'America/Lima',
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </span>
                  {detalleEntregaModal.estado === 'ENTREGADO' &&
                    (esAdminMultiSede ||
                      ((Boolean(detalleEntregaModal.regularizacionTerceroHabilitada) ||
                        Boolean(
                          catalogos?.locales?.find((l) => l.id === detalleEntregaModal.localId)
                            ?.regularizarTerceroActivo,
                        )) &&
                        String(detalleEntregaModal.entregadoPor || '') ===
                          String(usuarioActualId || ''))) &&
                    !editandoFechaModal && (
                      <button
                        type="button"
                        onClick={() => {
                          setNuevaFechaModal(formatInputFechaLima(detalleEntregaModal.fechaEntrega));
                          setErrorFechaModal(null);
                          setEditandoValeModal(false);
                          setEditandoPadronModal(false);
                          setEditandoFechaModal(true);
                        }}
                        className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white text-[11px] font-semibold"
                      >
                        Editar Fecha
                      </button>
                    )}
                  <span>
                    • Sede: {detalleEntregaModal.localNombre || 'No registrada'} • Vale:{' '}
                    {detalleEntregaModal.numeroVale ? `#${detalleEntregaModal.numeroVale}` : '—'}
                  </span>
                  {esAdminMultiSede && !editandoValeModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setNuevoValeModal(detalleEntregaModal.numeroVale || '');
                        setErrorValeModal(null);
                        setEditandoValeModal(true);
                      }}
                      className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white text-[11px] font-semibold"
                    >
                      Editar Ticket
                    </button>
                  )}
                  <span>
                    • Padrón:{' '}
                    {detalleEntregaModal.numeroPadron ? `#${detalleEntregaModal.numeroPadron}` : '—'}
                  </span>
                  {esAdminMultiSede && !editandoPadronModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setNuevoPadronModal(detalleEntregaModal.numeroPadron || '');
                        setErrorPadronModal(null);
                        setEditandoValeModal(false);
                        setEditandoPadronModal(true);
                      }}
                      className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white text-[11px] font-semibold"
                    >
                      Editar Padrón
                    </button>
                  )}
                </div>
                {editandoFechaModal && (
                  <form onSubmit={handleGuardarFechaModal} className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      type="datetime-local"
                      value={nuevaFechaModal}
                      onChange={(e) => setNuevaFechaModal(e.target.value)}
                      disabled={guardandoFechaModal}
                      className="px-2 py-1 rounded text-xs font-mono text-text-main bg-white border border-white/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={guardandoFechaModal}
                      className="px-2.5 py-1 rounded bg-white text-[#8f0404] text-xs font-bold hover:bg-slate-100 disabled:opacity-50"
                    >
                      {guardandoFechaModal ? 'Guardando...' : 'Guardar'}
                    </button>
                    <button
                      type="button"
                      disabled={guardandoFechaModal}
                      onClick={() => {
                        setEditandoFechaModal(false);
                        setErrorFechaModal(null);
                      }}
                      className="px-2 py-1 rounded bg-white/20 text-white text-xs font-semibold hover:bg-white/30"
                    >
                      Cancelar
                    </button>
                    {errorFechaModal && (
                      <span className="text-[11px] bg-red-950/70 text-red-100 px-2 py-0.5 rounded">
                        {errorFechaModal}
                      </span>
                    )}
                  </form>
                )}
                {esAdminMultiSede && editandoPadronModal && (
                  <form onSubmit={handleGuardarPadronModal} className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={nuevoPadronModal}
                      onChange={(e) => setNuevoPadronModal(e.target.value)}
                      placeholder="N° de Padrón"
                      maxLength={50}
                      disabled={guardandoPadronModal}
                      className="px-2 py-1 rounded text-xs font-mono text-text-main bg-white border border-white/60 w-36 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={guardandoPadronModal}
                      className="px-2.5 py-1 rounded bg-white text-[#8f0404] text-xs font-bold hover:bg-slate-100 disabled:opacity-50"
                    >
                      {guardandoPadronModal ? 'Guardando...' : 'Guardar'}
                    </button>
                    <button
                      type="button"
                      disabled={guardandoPadronModal}
                      onClick={() => {
                        setEditandoPadronModal(false);
                        setErrorPadronModal(null);
                      }}
                      className="px-2 py-1 rounded bg-white/20 text-white text-xs font-semibold hover:bg-white/30"
                    >
                      Cancelar
                    </button>
                    {errorPadronModal && (
                      <span className="text-[11px] bg-red-950/70 text-red-100 px-2 py-0.5 rounded">
                        {errorPadronModal}
                      </span>
                    )}
                  </form>
                )}
                {esAdminMultiSede && editandoValeModal && (
                  <form onSubmit={handleGuardarValeModal} className="mt-2 flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      value={nuevoValeModal}
                      onChange={(e) => setNuevoValeModal(e.target.value)}
                      placeholder="N° Ticket / Vale"
                      maxLength={50}
                      disabled={guardandoValeModal}
                      className="px-2 py-1 rounded text-xs font-mono text-text-main bg-white border border-white/60 w-36 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={guardandoValeModal}
                      className="px-2.5 py-1 rounded bg-white text-[#8f0404] text-xs font-bold hover:bg-slate-100 disabled:opacity-50"
                    >
                      {guardandoValeModal ? 'Guardando...' : 'Guardar'}
                    </button>
                    <button
                      type="button"
                      disabled={guardandoValeModal}
                      onClick={() => {
                        setEditandoValeModal(false);
                        setErrorValeModal(null);
                      }}
                      className="px-2 py-1 rounded bg-white/20 text-white text-xs font-semibold hover:bg-white/30"
                    >
                      Cancelar
                    </button>
                    {errorValeModal && (
                      <span className="text-[11px] bg-red-950/70 text-red-100 px-2 py-0.5 rounded">
                        {errorValeModal}
                      </span>
                    )}
                  </form>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetalleEntregaModal(null)}
                className="text-white/90 hover:text-white text-lg font-bold px-2"
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto text-sm">
              {/* Información del Colegiado Titular */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#8f0404] border-b border-border-main pb-1">
                  Información del Colegiado Titular
                </h4>
                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="col-span-2 sm:col-span-2">
                    <dt className="text-text-sec">Nombre Completo</dt>
                    <dd className="font-bold text-text-main">
                      {detalleEntregaModal.nombreCompleto}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-sec">N° CIP</dt>
                    <dd className="font-mono font-bold text-[#8f0404]">
                      {detalleEntregaModal.cip}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-sec">DNI</dt>
                    <dd className="font-mono text-text-main">{detalleEntregaModal.dni || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-text-sec">Condición</dt>
                    <dd className="text-text-main">
                      {detalleEntregaModal.condicionColegiado || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-sec">Capítulo</dt>
                    <dd className="text-text-main">{detalleEntregaModal.capitulo || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-text-sec">Correo</dt>
                    <dd className="text-text-main break-all">
                      {detalleEntregaModal.emailColegiado || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-sec">Celular</dt>
                    <dd className="font-mono text-text-main">
                      {detalleEntregaModal.celularColegiado || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-sec">Entregado por</dt>
                    <dd className="text-text-main">
                      {detalleEntregaModal.entregadoPorNombre || '—'}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Solo si fue entrega a TERCERO con Carta Poder: datos del tercero + documentos */}
              {detalleEntregaModal.tipoEntrega === 'TERCERO' && (
                <div className="p-4 rounded-lg bg-amber-50/70 border border-amber-300 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-1.5">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-amber-950">
                      Entrega a Tercero con Carta Poder
                    </h4>
                    {detalleEntregaModal.codigoVerificacionTercero && (
                      <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-white border border-amber-300 text-amber-950">
                        Código: {detalleEntregaModal.codigoVerificacionTercero}
                      </span>
                    )}
                  </div>
                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="col-span-2">
                      <dt className="text-text-sec">Persona que Recoge</dt>
                      <dd className="font-bold text-text-main">
                        {detalleEntregaModal.terceroNombreCompleto || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-sec">DNI Tercero</dt>
                      <dd className="font-mono font-semibold text-text-main">
                        {detalleEntregaModal.terceroDni || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-sec">Parentesco</dt>
                      <dd className="text-text-main">
                        {detalleEntregaModal.terceroParentesco || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-text-sec">Celular Tercero</dt>
                      <dd className="font-mono text-text-main">
                        {detalleEntregaModal.terceroCelular || '—'}
                      </dd>
                    </div>
                  </dl>

                  <div className="pt-1 space-y-1.5">
                    <span className="text-xs font-semibold text-amber-950 block">
                      Documentos Adjuntos:
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {detalleEntregaModal.tieneCartaPoder && (
                        <button
                          type="button"
                          onClick={() =>
                            handleVerDocumentoTerceroInterno(detalleEntregaModal.id, 'carta-poder')
                          }
                          className="px-3 py-1.5 rounded border border-[#8f0404] bg-white text-[#8f0404] text-xs font-semibold hover:bg-red-50"
                        >
                          Ver Carta Poder
                          {detalleEntregaModal.cartaPoderNombre
                            ? ` (${detalleEntregaModal.cartaPoderNombre})`
                            : ''}
                        </button>
                      )}
                      {detalleEntregaModal.tieneDniColegiado && (
                        <button
                          type="button"
                          onClick={() =>
                            handleVerDocumentoTerceroInterno(
                              detalleEntregaModal.id,
                              'dni-colegiado',
                            )
                          }
                          className="px-3 py-1.5 rounded border border-border-main bg-white text-text-main text-xs font-semibold hover:bg-slate-100"
                        >
                          Ver DNI Colegiado
                          {detalleEntregaModal.dniColegiadoNombre
                            ? ` (${detalleEntregaModal.dniColegiadoNombre})`
                            : ''}
                        </button>
                      )}
                      {detalleEntregaModal.tieneDniTercero && (
                        <button
                          type="button"
                          onClick={() =>
                            handleVerDocumentoTerceroInterno(detalleEntregaModal.id, 'dni-tercero')
                          }
                          className="px-3 py-1.5 rounded border border-border-main bg-white text-text-main text-xs font-semibold hover:bg-slate-100"
                        >
                          Ver DNI Tercero
                          {detalleEntregaModal.dniTerceroNombre
                            ? ` (${detalleEntregaModal.dniTerceroNombre})`
                            : ''}
                        </button>
                      )}
                      {!detalleEntregaModal.tieneCartaPoder &&
                        !detalleEntregaModal.tieneDniColegiado &&
                        !detalleEntregaModal.tieneDniTercero && (
                          <span className="text-xs text-text-sec">
                            Sin documentos adjuntos registrados.
                          </span>
                        )}
                    </div>
                  </div>
                </div>
              )}

              {/* Ítems entregados y observaciones */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#8f0404] border-b border-border-main pb-1">
                  Ítems Entregados y Observaciones
                </h4>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                  {detalleEntregaModal.items
                    .filter((i) => i.entregado)
                    .map((it, idx) => (
                      <li
                        key={idx}
                        className="px-2.5 py-1.5 rounded bg-slate-50 border border-border-main text-text-main"
                      >
                        • {it.nombreItem} (x{it.cantidad})
                        {it.codigoReferencia ? ` — Ref: ${it.codigoReferencia}` : ''}
                      </li>
                    ))}
                </ul>
                {detalleEntregaModal.observaciones && (
                  <p className="text-xs text-text-sec pt-1">
                    <strong>Observaciones:</strong> {detalleEntregaModal.observaciones}
                  </p>
                )}
                {detalleEntregaModal.motivoAnulacion && (
                  <p className="text-xs text-red-700 pt-1">
                    <strong>Motivo de Anulación:</strong> {detalleEntregaModal.motivoAnulacion}
                  </p>
                )}
              </div>

              {/* Evidencia Biométrica y Firma */}
              {(detalleEntregaModal.huellaRegistrada || detalleEntregaModal.firmaRegistrada) && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#8f0404] border-b border-border-main pb-1">
                    Huella Digital y Firma
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    {detalleEntregaModal.huellaRegistrada &&
                      detalleEntregaModal.huellaPngBase64 && (
                        <div className="p-3 rounded border border-border-main bg-slate-50 flex items-center gap-3">
                          <img
                            src={`data:image/png;base64,${detalleEntregaModal.huellaPngBase64}`}
                            alt="Huella"
                            className="w-16 h-20 object-contain bg-white border border-border-main rounded p-1"
                          />
                          <div>
                            <div className="font-semibold text-text-main">Huella SecuGen</div>
                            <div className="text-text-sec">
                              {detalleEntregaModal.huellaDispositivo || 'SecuGen'}
                              {detalleEntregaModal.huellaCalidad != null
                                ? ` • Calidad: ${detalleEntregaModal.huellaCalidad}/100`
                                : ''}
                            </div>
                          </div>
                        </div>
                      )}
                    {detalleEntregaModal.firmaRegistrada && detalleEntregaModal.firmaBase64 && (
                      <div className="p-3 rounded border border-border-main bg-slate-50 flex items-center gap-3">
                        <img
                          src={`data:image/png;base64,${detalleEntregaModal.firmaBase64}`}
                          alt="Firma"
                          className="w-32 h-20 object-contain bg-white border border-border-main rounded p-1"
                        />
                        <div>
                          <div className="font-semibold text-text-main">Firma Digital</div>
                          <div className="text-text-sec">
                            {detalleEntregaModal.firmadoAt
                              ? new Date(detalleEntregaModal.firmadoAt).toLocaleString('es-PE', {
                                  timeZone: 'America/Lima',
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })
                              : 'Registrada'}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {regularizarTerceroOpen && detalleEntregaModal.estado === 'ENTREGADO' && (
                <form
                  onSubmit={handleRegularizarEntregaTercero}
                  className="p-4 rounded-lg border border-amber-300 bg-amber-50/60 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-text-main text-sm">
                      Regularizar Entrega como Tercero (Carta Poder)
                    </h4>
                    <button
                      type="button"
                      onClick={() => setRegularizarTerceroOpen(false)}
                      className="text-text-sec hover:text-text-main font-semibold"
                    >
                      Cancelar
                    </button>
                  </div>
                  {errorRegTercero && (
                    <div className="p-2.5 rounded border border-error bg-red-50 text-error font-medium">
                      {errorRegTercero}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="label-field text-xs">DNI del Tercero</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={regTerDni}
                          maxLength={8}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D+/g, '').slice(0, 8);
                            setRegTerDni(v);
                            if (v.length === 8) void handleBuscarDniRegTercero(v);
                          }}
                          placeholder="8 dígitos"
                          className="input-field text-xs font-mono bg-white"
                        />
                        <button
                          type="button"
                          disabled={buscandoRegTerDni || regTerDni.length !== 8}
                          onClick={() => void handleBuscarDniRegTercero(regTerDni)}
                          className="btn-secondary text-xs px-2.5 whitespace-nowrap disabled:opacity-50"
                        >
                          {buscandoRegTerDni ? '...' : 'Buscar'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="label-field text-xs">Nombre completo del Tercero</label>
                      <input
                        type="text"
                        value={regTerNombre}
                        onChange={(e) => setRegTerNombre(e.target.value)}
                        placeholder="Nombres y apellidos"
                        className="input-field text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="label-field text-xs">Parentesco / Vínculo</label>
                      <select
                        value={regTerParentesco}
                        onChange={(e) => setRegTerParentesco(e.target.value)}
                        className="input-field text-xs bg-white"
                      >
                        <option value="">Seleccione parentesco...</option>
                        {PARENTESCOS_TERCERO.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                        <option value="Representante / Apoderado">Representante / Apoderado</option>
                        <option value="Otro">Otro</option>
                      </select>
                    </div>
                    <div>
                      <label className="label-field text-xs">Celular del Tercero</label>
                      <input
                        type="text"
                        value={regTerCelular}
                        maxLength={15}
                        onChange={(e) => setRegTerCelular(e.target.value.replace(/\D+/g, ''))}
                        placeholder="9 dígitos"
                        className="input-field text-xs font-mono bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label-field text-xs">Observaciones (opcional)</label>
                      <input
                        type="text"
                        value={regTerObs}
                        onChange={(e) => setRegTerObs(e.target.value)}
                        placeholder="Motivo de regularización o notas adicionales..."
                        className="input-field text-xs bg-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="label-field text-xs">Carta Poder (PDF/Img) *</label>
                      <input
                        type="file"
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        onChange={(e) => handleLeerArchivoRegTercero(e.target.files?.[0], setRegTerCartaDoc)}
                        className="text-[11px] w-full"
                      />
                      {regTerCartaDoc && <p className="text-[10px] text-success mt-0.5 truncate">✓ {regTerCartaDoc.nombre}</p>}
                    </div>
                    <div>
                      <label className="label-field text-xs">DNI Colegiado (PDF/Img) *</label>
                      <input
                        type="file"
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        onChange={(e) => handleLeerArchivoRegTercero(e.target.files?.[0], setRegTerDniColDoc)}
                        className="text-[11px] w-full"
                      />
                      {regTerDniColDoc && <p className="text-[10px] text-success mt-0.5 truncate">✓ {regTerDniColDoc.nombre}</p>}
                    </div>
                    <div>
                      <label className="label-field text-xs">DNI Tercero (PDF/Img) *</label>
                      <input
                        type="file"
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        onChange={(e) => handleLeerArchivoRegTercero(e.target.files?.[0], setRegTerDniTerDoc)}
                        className="text-[11px] w-full"
                      />
                      {regTerDniTerDoc && <p className="text-[10px] text-success mt-0.5 truncate">✓ {regTerDniTerDoc.nombre}</p>}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={guardandoRegTercero}
                      className="btn-primary text-xs px-4 py-1.5 disabled:opacity-50"
                    >
                      {guardandoRegTercero ? 'Guardando...' : 'Guardar Documentos'}
                    </button>
                  </div>
                </form>
              )}

              {editarDatosTerceroOpen && detalleEntregaModal.estado === 'ENTREGADO' && (
                <form
                  onSubmit={handleGuardarDatosTercero}
                  className="p-4 rounded-lg border border-border-main bg-slate-50 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-text-main text-sm">
                      Ingresar / Editar Datos de la Tercera Persona
                    </h4>
                    <button
                      type="button"
                      onClick={() => setEditarDatosTerceroOpen(false)}
                      className="text-text-sec hover:text-text-main font-semibold"
                    >
                      Cancelar
                    </button>
                  </div>
                  {errorRegTercero && (
                    <div className="p-2.5 rounded border border-error bg-red-50 text-error font-medium">
                      {errorRegTercero}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="label-field text-xs">DNI del Tercero</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={regTerDni}
                          maxLength={8}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D+/g, '').slice(0, 8);
                            setRegTerDni(v);
                            if (v.length === 8) void handleBuscarDniRegTercero(v);
                          }}
                          placeholder="8 dígitos"
                          className="input-field text-xs font-mono bg-white"
                        />
                        <button
                          type="button"
                          disabled={buscandoRegTerDni || regTerDni.length !== 8}
                          onClick={() => void handleBuscarDniRegTercero(regTerDni)}
                          className="btn-secondary text-xs px-2.5 whitespace-nowrap disabled:opacity-50"
                        >
                          {buscandoRegTerDni ? '...' : 'Buscar'}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="label-field text-xs">Nombre completo del Tercero</label>
                      <input
                        type="text"
                        value={regTerNombre}
                        onChange={(e) => setRegTerNombre(e.target.value)}
                        placeholder="Nombres y apellidos"
                        className="input-field text-xs bg-white"
                      />
                    </div>
                    <div>
                      <label className="label-field text-xs">Parentesco / Vínculo</label>
                      <select
                        value={regTerParentesco}
                        onChange={(e) => setRegTerParentesco(e.target.value)}
                        className="input-field text-xs bg-white"
                      >
                        <option value="">Seleccione parentesco...</option>
                        {PARENTESCOS_TERCERO.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                        <option value="Representante / Apoderado">Representante / Apoderado</option>
                        <option value="Otro">Otro</option>
                      </select>
                    </div>
                    <div>
                      <label className="label-field text-xs">Celular del Tercero</label>
                      <input
                        type="text"
                        value={regTerCelular}
                        maxLength={15}
                        onChange={(e) => setRegTerCelular(e.target.value.replace(/\D+/g, ''))}
                        placeholder="9 dígitos"
                        className="input-field text-xs font-mono bg-white"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="label-field text-xs">Observaciones (opcional)</label>
                      <input
                        type="text"
                        value={regTerObs}
                        onChange={(e) => setRegTerObs(e.target.value)}
                        placeholder="Notas adicionales..."
                        className="input-field text-xs bg-white"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={guardandoDatosTercero}
                      className="btn-primary text-xs px-4 py-1.5 disabled:opacity-50"
                    >
                      {guardandoDatosTercero ? 'Guardando...' : 'Guardar Datos del Tercero'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="px-6 py-3 bg-slate-50 border-t border-border-main flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {esAdminMultiSede &&
                  detalleEntregaModal.estado === 'ENTREGADO' &&
                  (detalleEntregaModal.tipoEntrega !== 'TERCERO' ||
                    !detalleEntregaModal.huellaRegistrada ||
                    !detalleEntregaModal.firmaRegistrada) && (
                    <button
                      type="button"
                      disabled={habilitandoRegTercero}
                      onClick={() =>
                        handleToggleHabilitarRegTercero(
                          detalleEntregaModal.id,
                          !detalleEntregaModal.regularizacionTerceroHabilitada,
                        )
                      }
                      className={`text-xs px-3 py-1.5 rounded-md font-semibold border transition-colors ${
                        detalleEntregaModal.regularizacionTerceroHabilitada
                          ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                          : 'bg-white border-border-main text-text-main hover:bg-slate-100'
                      } disabled:opacity-50`}
                    >
                      {habilitandoRegTercero
                        ? 'Actualizando...'
                        : detalleEntregaModal.regularizacionTerceroHabilitada
                          ? '✓ Regularización activada al operador (Desactivar)'
                          : 'Activar regularización al operador'}
                    </button>
                  )}
                {(esAdminMultiSede ||
                  String(detalleEntregaModal.entregadoPor || '') ===
                    String(usuarioActualId || '')) &&
                  detalleEntregaModal.estado === 'ENTREGADO' && (
                    <>
                      {!detalleEntregaModal.huellaRegistrada && (
                        <label className="btn-secondary text-xs cursor-pointer">
                          {subiendoBiometriaKey === `${detalleEntregaModal.id}-huella`
                            ? 'Subiendo huella...'
                            : 'Subir Huella'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={subiendoBiometriaKey === `${detalleEntregaModal.id}-huella`}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.target.value = '';
                              void subirBiometriaRapida(detalleEntregaModal.id, 'huella', file);
                            }}
                            className="sr-only"
                          />
                        </label>
                      )}
                      {!detalleEntregaModal.firmaRegistrada && (
                        <label className="btn-secondary text-xs cursor-pointer">
                          {subiendoBiometriaKey === `${detalleEntregaModal.id}-firma`
                            ? 'Subiendo firma...'
                            : 'Subir Firma'}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            disabled={subiendoBiometriaKey === `${detalleEntregaModal.id}-firma`}
                            onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.target.value = '';
                              void subirBiometriaRapida(detalleEntregaModal.id, 'firma', file);
                            }}
                            className="sr-only"
                          />
                        </label>
                      )}
                    </>
                  )}
                {detalleEntregaModal.estado === 'ENTREGADO' &&
                  detalleEntregaModal.tipoEntrega !== 'TERCERO' &&
                  !regularizarTerceroOpen &&
                  (esAdminMultiSede ||
                    ((Boolean(detalleEntregaModal.regularizacionTerceroHabilitada) ||
                      Boolean(
                        catalogos?.locales?.find((l) => l.id === detalleEntregaModal.localId)
                          ?.regularizarTerceroActivo,
                      )) &&
                      String(detalleEntregaModal.entregadoPor || '') ===
                        String(usuarioActualId || ''))) && (
                    <button
                      type="button"
                      onClick={() => setRegularizarTerceroOpen(true)}
                      className="btn-primary text-xs"
                    >
                      Regularizar como Tercero (Carta Poder)
                    </button>
                  )}
                {detalleEntregaModal.estado === 'ENTREGADO' &&
                  detalleEntregaModal.tipoEntrega === 'TERCERO' &&
                  !regularizarTerceroOpen &&
                  !editarDatosTerceroOpen &&
                  (esAdminMultiSede ||
                    ((Boolean(detalleEntregaModal.regularizacionTerceroHabilitada) ||
                      Boolean(
                        catalogos?.locales?.find((l) => l.id === detalleEntregaModal.localId)
                          ?.regularizarTerceroActivo,
                      )) &&
                      String(detalleEntregaModal.entregadoPor || '') ===
                        String(usuarioActualId || ''))) && (
                    <button
                      type="button"
                      onClick={() => {
                        setRegTerDni(detalleEntregaModal.terceroDni || '');
                        setRegTerNombre(detalleEntregaModal.terceroNombreCompleto || '');
                        setRegTerParentesco(detalleEntregaModal.terceroParentesco || '');
                        setRegTerCelular(detalleEntregaModal.terceroCelular || '');
                        setRegTerObs(detalleEntregaModal.observaciones || '');
                        setErrorRegTercero(null);
                        setEditarDatosTerceroOpen(true);
                      }}
                      className="btn-primary text-xs"
                    >
                      Editar Datos del Tercero
                    </button>
                  )}
                {detalleEntregaModal.estado === 'ENTREGADO' &&
                  detalleEntregaModal.tipoEntrega === 'TERCERO' &&
                  !regularizarTerceroOpen &&
                  (esAdminMultiSede ||
                    (Boolean(
                      catalogos?.locales?.find((l) => l.id === detalleEntregaModal.localId)
                        ?.regularizarTerceroActivo,
                    ) &&
                      String(detalleEntregaModal.entregadoPor || '') ===
                        String(usuarioActualId || ''))) && (
                    <button
                      type="button"
                      disabled={cambiandoATitular}
                      onClick={() => void handleCambiarATitular()}
                      className="btn-secondary text-xs disabled:opacity-50"
                    >
                      {cambiandoATitular ? 'Cambiando...' : 'Cambiar a Titular'}
                    </button>
                  )}
              </div>
              <button
                type="button"
                onClick={() => setDetalleEntregaModal(null)}
                className="btn-secondary text-xs"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal simple de ampliación de huella / firma */}
      {previewImagen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPreviewImagen(null)}
        >
          <div
            className="bg-white rounded-lg border border-border-main max-w-md w-full p-4 space-y-3 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border-main pb-2">
              <h3 className="text-sm font-bold text-text-main">{previewImagen.titulo}</h3>
              <button
                type="button"
                onClick={() => setPreviewImagen(null)}
                className="text-xs font-bold text-text-sec hover:text-text-main"
              >
                Cerrar ✕
              </button>
            </div>
            <div className="flex items-center justify-center bg-bg-layout border border-border-main rounded-lg p-4">
              <img
                src={previewImagen.src}
                alt={previewImagen.titulo}
                className="max-h-72 object-contain"
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para eliminar todos los documentos de tercero */}
      {mostrarModalEliminarDocsTercero && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => !eliminandoDocsTercero && setMostrarModalEliminarDocsTercero(false)}
        >
          <div
            className="bg-white rounded-lg border border-border-main max-w-md w-full p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border-main pb-2">
              <h3 className="text-base font-bold text-red-700">
                Eliminar todos los documentos de tercero
              </h3>
              <button
                type="button"
                disabled={eliminandoDocsTercero}
                onClick={() => setMostrarModalEliminarDocsTercero(false)}
                className="text-xs font-bold text-text-sec hover:text-text-main"
              >
                Cerrar ✕
              </button>
            </div>

            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 space-y-1">
              <p className="font-semibold">
                Esta acción eliminará todos los documentos subidos por tercero (Carta Poder, copia de DNI del colegiado y copia de DNI del tercero) y anulará la autorización previa.
              </p>
              <p>Úsela cuando el colegiado titular recoja su distintivo personalmente.</p>
            </div>

            <div>
              <label htmlFor="confirmar-eliminar-docs" className="label-field text-xs">
                Para confirmar, escriba <strong className="font-mono text-red-700">eliminar</strong>:
              </label>
              <input
                id="confirmar-eliminar-docs"
                type="text"
                autoFocus
                value={textoConfirmarEliminarDocs}
                onChange={(e) => setTextoConfirmarEliminarDocs(e.target.value)}
                placeholder="Escriba eliminar"
                className="input-field text-sm font-mono mt-1"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border-main">
              <button
                type="button"
                disabled={eliminandoDocsTercero}
                onClick={() => setMostrarModalEliminarDocsTercero(false)}
                className="btn-secondary text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  eliminandoDocsTercero ||
                  textoConfirmarEliminarDocs.trim().toLowerCase() !== 'eliminar'
                }
                onClick={handleEliminarTodosDocsTercero}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {eliminandoDocsTercero ? 'Eliminando...' : 'Eliminar todos los documentos'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Mis Tickets de Entrega (Registro por Rango / Individual, Edición y Eliminación solo si no fueron usados) */}
      {modalMisTicketsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Mis Tickets de Entrega"
        >
          <div className="bg-white rounded-xl border border-border-main shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-border-main flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-text-main">
                  Mis Tickets de Entrega (Asignación Automática)
                </h3>
                <p className="text-xs text-text-sec mt-0.5">
                  Registre sus tickets por rango o de forma individual. Solo puede eliminar un rango o ticket unitario si ningún ticket del mismo ha sido utilizado. Solo el Administrador puede editar tickets.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalMisTicketsOpen(false);
                  setEditandoTicketId(null);
                }}
                className="btn-secondary text-xs px-3 py-1.5"
              >
                Cerrar
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {errorTicketsModal && (
                <div className="rounded-lg border border-error bg-red-50 px-3 py-2 text-xs font-medium text-error">
                  {errorTicketsModal}
                </div>
              )}
              {exitoTicketsModal && (
                <div className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-xs font-medium text-success">
                  {exitoTicketsModal}
                </div>
              )}

              {esAdminMultiSede && (
                <div className="flex items-center gap-2 border-b border-border-main pb-3">
                  <button
                    type="button"
                    onClick={() => {
                      setTabModalTickets('MIS');
                      setEditandoTicketId(null);
                      setErrorTicketsModal(null);
                      setExitoTicketsModal(null);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                      tabModalTickets === 'MIS'
                        ? 'bg-primary text-white border-primary'
                        : 'bg-white text-text-sec border-border-main hover:text-text-main'
                    }`}
                  >
                    Mis Tickets
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTabModalTickets('ADMIN');
                      setEditandoTicketId(null);
                      setErrorTicketsModal(null);
                      setExitoTicketsModal(null);
                      void cargarAdminTickets();
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold border ${
                      tabModalTickets === 'ADMIN'
                        ? 'bg-primary text-white border-primary'
                        : 'bg-white text-text-sec border-border-main hover:text-text-main'
                    }`}
                  >
                    Administrar Todos los Tickets (Editar / Bloquear)
                  </button>
                </div>
              )}

              {tabModalTickets === 'ADMIN' && esAdminMultiSede ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="w-full sm:w-64">
                      <select
                        aria-label="Filtrar por usuario"
                        value={adminFiltroUsuarioId}
                        onChange={(e) => {
                          const v = e.target.value;
                          setAdminFiltroUsuarioId(v);
                          void cargarAdminTickets(v, adminFiltroEstadoTickets);
                        }}
                        className="input-field text-xs bg-white"
                      >
                        <option value="">Todos los usuarios</option>
                        {adminTicketsUsuarios.map((u) => (
                          <option key={u.id} value={String(u.id)}>
                            {u.nombreCompleto} ({u.username})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['TODOS', 'DISPONIBLE', 'BLOQUEADO', 'USADO'] as const).map((est) => (
                        <button
                          key={est}
                          type="button"
                          onClick={() => {
                            setAdminFiltroEstadoTickets(est);
                            void cargarAdminTickets(adminFiltroUsuarioId, est);
                          }}
                          className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${
                            adminFiltroEstadoTickets === est
                              ? 'bg-primary text-white border-primary'
                              : 'bg-white text-text-sec border-border-main'
                          }`}
                        >
                          {est === 'TODOS'
                            ? 'Todos'
                            : est === 'DISPONIBLE'
                              ? 'Disponibles'
                              : est === 'BLOQUEADO'
                                ? 'Bloqueados'
                                : 'Usados'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border border-border-main rounded-lg overflow-hidden">
                    <div className="max-h-80 overflow-y-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="bg-slate-50 border-b border-border-main sticky top-0">
                          <tr>
                            <th className="px-3 py-2 font-semibold text-text-sec">Usuario</th>
                            <th className="px-3 py-2 font-semibold text-text-sec">N° Ticket</th>
                            <th className="px-3 py-2 font-semibold text-text-sec">Estado</th>
                            <th className="px-3 py-2 font-semibold text-text-sec">Detalle</th>
                            <th className="px-3 py-2 font-semibold text-text-sec text-right">Acciones Admin</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-main bg-white">
                          {cargandoAdminTickets ? (
                            <tr>
                              <td colSpan={5} className="px-3 py-6 text-center text-text-sec">
                                Cargando tickets...
                              </td>
                            </tr>
                          ) : adminTickets.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-3 py-6 text-center text-text-sec">
                                No se encontraron tickets con los filtros seleccionados.
                              </td>
                            </tr>
                          ) : (
                            adminTickets.map((t) => {
                              const estaEditando = editandoTicketId === t.id;
                              return (
                                <tr key={t.id} className="hover:bg-slate-50/60">
                                  <td className="px-3 py-2 text-text-main">
                                    <div className="font-medium">{t.usuarioNombre}</div>
                                    <div className="text-[11px] text-text-sec">@{t.usuarioUsername}</div>
                                  </td>
                                  <td className="px-3 py-2 font-mono font-semibold text-text-main">
                                    {estaEditando ? (
                                      <input
                                        type="text"
                                        maxLength={50}
                                        value={editandoTicketValor}
                                        onChange={(e) =>
                                          setEditandoTicketValor(
                                            e.target.value.replace(/[^A-Za-z0-9-]/g, ''),
                                          )
                                        }
                                        className="input-field text-xs font-mono py-1 px-2 w-32"
                                      />
                                    ) : (
                                      `#${t.numeroTicket}`
                                    )}
                                  </td>
                                  <td className="px-3 py-2">
                                    {t.estado === 'DISPONIBLE' ? (
                                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-green-100 text-success">
                                        DISPONIBLE
                                      </span>
                                    ) : t.estado === 'BLOQUEADO' ? (
                                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                                        BLOQUEADO
                                      </span>
                                    ) : (
                                      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200 text-text-sec">
                                        USADO
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-text-sec">
                                    {t.estado === 'USADO'
                                      ? `${t.entregaCodigo || 'Entregado'}${t.colegiadoCip ? ` • CIP ${t.colegiadoCip}` : ''}`
                                      : t.estado === 'BLOQUEADO'
                                        ? 'Bloqueado por Admin'
                                        : 'Listo para asignar'}
                                  </td>
                                  <td className="px-3 py-2 text-right whitespace-nowrap">
                                    {estaEditando ? (
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          disabled={procesandoTicketId === t.id}
                                          onClick={() => handleAdminGuardarEdicionTicket(t.id)}
                                          className="btn-primary text-[11px] px-2.5 py-1"
                                        >
                                          Guardar
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditandoTicketId(null);
                                            setEditandoTicketValor('');
                                          }}
                                          className="btn-secondary text-[11px] px-2.5 py-1"
                                        >
                                          Cancelar
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-2">
                                        <button
                                          type="button"
                                          disabled={procesandoTicketId === t.id}
                                          onClick={() => {
                                            setEditandoTicketId(t.id);
                                            setEditandoTicketValor(t.numeroTicket);
                                          }}
                                          className="text-xs font-semibold text-primary hover:underline"
                                        >
                                          Editar
                                        </button>
                                        {t.estado !== 'USADO' && (
                                          <button
                                            type="button"
                                            disabled={procesandoTicketId === t.id}
                                            onClick={() =>
                                              handleAdminCambiarEstadoTicket(
                                                t.id,
                                                t.estado === 'BLOQUEADO' ? 'DISPONIBLE' : 'BLOQUEADO',
                                                t.numeroTicket,
                                              )
                                            }
                                            className={`text-xs font-semibold hover:underline ${
                                              t.estado === 'BLOQUEADO' ? 'text-success' : 'text-amber-700'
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
                </div>
              ) : (
              <>
              {/* Formulario de Registro */}
              <form
                onSubmit={handleRegistrarMisTickets}
                className="rounded-lg border border-border-main bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-text-main">
                    Registrar Nuevos Tickets
                  </span>
                  <div className="inline-flex rounded-lg border border-border-main bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setModoRegistroTickets('RANGO')}
                      className={`px-3 py-1 text-xs font-semibold rounded-md ${
                        modoRegistroTickets === 'RANGO'
                          ? 'bg-primary text-white'
                          : 'text-text-sec hover:text-text-main'
                      }`}
                    >
                      Por Rango
                    </button>
                    <button
                      type="button"
                      onClick={() => setModoRegistroTickets('INDIVIDUAL')}
                      className={`px-3 py-1 text-xs font-semibold rounded-md ${
                        modoRegistroTickets === 'INDIVIDUAL'
                          ? 'bg-primary text-white'
                          : 'text-text-sec hover:text-text-main'
                      }`}
                    >
                      Individuales
                    </button>
                  </div>
                </div>

                {modoRegistroTickets === 'RANGO' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="label-field text-xs">Desde *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={ticketRangoDesde}
                        onChange={(e) => setTicketRangoDesde(e.target.value.replace(/\D+/g, ''))}
                        placeholder="Ej: 001"
                        className="input-field text-sm font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="label-field text-xs">Hasta *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={ticketRangoHasta}
                        onChange={(e) => setTicketRangoHasta(e.target.value.replace(/\D+/g, ''))}
                        placeholder="Ej: 050"
                        className="input-field text-sm font-mono bg-white"
                      />
                    </div>
                    <div>
                      <label className="label-field text-xs">Prefijo (opcional)</label>
                      <input
                        type="text"
                        maxLength={20}
                        value={ticketRangoPrefijo}
                        onChange={(e) =>
                          setTicketRangoPrefijo(e.target.value.replace(/[^A-Za-z0-9-]/g, ''))
                        }
                        placeholder="Ej: T-"
                        className="input-field text-sm font-mono bg-white"
                      />
                    </div>
                  </div>
                ) : (
                  <div>
                    <label className="label-field text-xs">
                      Números de Ticket (separados por coma, espacio o salto de línea)
                    </label>
                    <textarea
                      rows={2}
                      value={ticketsIndividualesTexto}
                      onChange={(e) => setTicketsIndividualesTexto(e.target.value)}
                      placeholder="Ej: 105, 108, 112"
                      className="input-field text-sm font-mono bg-white"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <div className="text-[11px]">
                    {validandoTicketsRegistro ? (
                      <span className="text-text-sec">Verificando si los tickets ya están en uso...</span>
                    ) : validacionTicketsRegistro ? (
                      <span
                        className={
                          validacionTicketsRegistro.disponible
                            ? 'text-success font-semibold'
                            : 'text-error font-semibold'
                        }
                      >
                        {validacionTicketsRegistro.mensaje}
                      </span>
                    ) : (
                      <span className="text-text-sec">
                        {modoRegistroTickets === 'RANGO'
                          ? 'Se preserva el formato con ceros a la izquierda (ej. 001 a 050).'
                          : 'Útil cuando necesita registrar números sueltos fuera del correlativo.'}
                      </span>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={
                      guardandoTickets ||
                      validandoTicketsRegistro ||
                      (validacionTicketsRegistro !== null && !validacionTicketsRegistro.disponible)
                    }
                    className="btn-primary text-xs px-4 py-2 disabled:opacity-50"
                  >
                    {guardandoTickets ? 'Registrando...' : 'Registrar Tickets'}
                  </button>
                </div>
              </form>

              {/* Lista de Rangos / Unitarios Registrados (sin detalle individual ni edición para operador) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-text-main uppercase tracking-wide">
                    Rangos y Unitarios Registrados ({misTickets?.lotes?.length ?? 0})
                  </span>
                  <span className="text-[11px] text-text-sec">
                    Solo eliminables si ningún ticket del rango fue utilizado
                  </span>
                </div>

                <div className="border border-border-main rounded-lg overflow-hidden">
                  <div className="max-h-64 overflow-y-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-slate-50 border-b border-border-main sticky top-0">
                        <tr>
                          <th className="px-3 py-2 font-semibold text-text-sec">Tipo</th>
                          <th className="px-3 py-2 font-semibold text-text-sec">Rango / Ticket</th>
                          <th className="px-3 py-2 font-semibold text-text-sec">Cantidad</th>
                          <th className="px-3 py-2 font-semibold text-text-sec">Estado</th>
                          <th className="px-3 py-2 font-semibold text-text-sec text-right">Acción</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-main bg-white">
                        {!misTickets?.lotes || misTickets.lotes.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-3 py-6 text-center text-text-sec">
                              No tiene rangos ni tickets registrados todavía.
                            </td>
                          </tr>
                        ) : (
                          misTickets.lotes.map((l) => (
                            <tr key={l.loteUid} className="hover:bg-slate-50/60">
                              <td className="px-3 py-2">
                                <span
                                  className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                                    l.loteTipo === 'RANGO'
                                      ? 'bg-slate-100 text-text-main'
                                      : 'bg-blue-50 text-blue-800'
                                  }`}
                                >
                                  {l.loteTipo === 'RANGO' ? 'Rango' : 'Unitario'}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-mono font-semibold text-text-main">
                                {l.etiqueta}
                              </td>
                              <td className="px-3 py-2 text-text-sec">
                                {l.total} ticket(s) ({l.disponibles} disp.)
                              </td>
                              <td className="px-3 py-2">
                                {l.usados === 0 ? (
                                  <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-green-100 text-success">
                                    Sin usar
                                  </span>
                                ) : (
                                  <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-200 text-text-sec">
                                    {l.usados} en uso
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-2 text-right whitespace-nowrap">
                                <div className="inline-flex items-center justify-end gap-2">
                                  {esAdminMultiSede && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTabModalTickets('ADMIN');
                                        void cargarAdminTickets();
                                      }}
                                      className="text-xs font-semibold text-[#8f0404] hover:underline"
                                    >
                                      Administrar / Editar
                                    </button>
                                  )}
                                  {l.puedeEliminar ? (
                                    <button
                                      type="button"
                                      disabled={procesandoLoteUid === l.loteUid}
                                      onClick={() => handleEliminarLoteTickets(l.loteUid, l.etiqueta)}
                                      className="text-xs font-semibold text-error hover:underline disabled:opacity-50"
                                    >
                                      {procesandoLoteUid === l.loteUid ? 'Eliminando...' : 'Eliminar'}
                                    </button>
                                  ) : (
                                    <span className="text-[11px] text-text-sec italic">
                                      En uso (no eliminable)
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
              </>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Modal centrado en medio de la pantalla: Aviso de Sin Internet */}
      {mostrarModalSinConexion && (
        <div
          className="fixed inset-0 z-[80] bg-black/65 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Sin conexión a internet"
        >
          <div className="bg-white rounded-xl border-2 border-[#8f0404] max-w-lg w-full shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#8f0404] text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold tracking-tight">SIN CONEXIÓN A INTERNET</h3>
                <p className="text-xs text-white/90 mt-0.5">
                  Se requiere conexión a internet para continuar
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMostrarModalSinConexion(false)}
                className="text-white/90 hover:text-white text-xl font-bold px-2"
                aria-label="Cerrar"
              >
                ×
              </button>
            </div>

            <div className="p-6 text-center space-y-3 text-text-main">
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-950 text-sm leading-relaxed">
                <p className="font-bold text-base mb-1">
                  Necesita conexión a internet
                </p>
                <p className="text-xs sm:text-sm">
                  No tiene acceso a internet en este momento. Por favor verifique su conexión de red e intente nuevamente.
                </p>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-border-main flex items-center justify-center">
              <button
                type="button"
                onClick={() => setMostrarModalSinConexion(false)}
                className="btn-primary text-sm px-6 py-2"
              >
                Entendido
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
