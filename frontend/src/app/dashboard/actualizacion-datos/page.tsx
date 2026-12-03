'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import api from '@/lib/api';
import * as XLSX from 'xlsx';

export interface BloqueoInfoResumen {
  tipo: 'SEGURIDAD' | 'COOLDOWN_EDICION' | 'AMBOS';
  descripcion: string;
  bloqueadoHasta: string | null;
  nivelBloqueo?: number;
}

export interface ColegiadoActualizacionItem {
  id: string;
  colegiadoId: string;
  cip: string;
  dni: string;
  nombres: string;
  emailAnterior: string | null;
  emailNuevo: string;
  celularAnterior: string | null;
  celularNuevo: string;
  fechaNacimientoAnterior: string | null;
  fechaNacimientoNuevo: string | null;
  sexoAnterior: string | null;
  sexoNuevo: string | null;
  direccionAnterior: string | null;
  direccionNuevo: string | null;
  departamentoAnterior: string | null;
  departamentoNuevo: string | null;
  provinciaAnterior: string | null;
  provinciaNuevo: string | null;
  distritoAnterior: string | null;
  distritoNuevo: string | null;
  referenciaAnterior: string | null;
  referenciaNuevo: string | null;
  estadoCivilAnterior: string | null;
  estadoCivilNuevo: string | null;
  ipAddress: string;
  userAgent: string;
  estado: string;
  aceptoTerminos?: boolean;
  terminosVersion?: string | null;
  terminosHash?: string | null;
  consienteComunicacionesOpcionales?: boolean;
  requiereRevision?: boolean;
  motivoRevision?: string | null;
  estadoRevision?: string;
  observacionRevision?: string | null;
  otpVerificado?: boolean;
  alertaCorreoAnteriorEnviada?: boolean;
  totalVersiones?: number;
  createdAt: string;
  updatedAt: string;
  fechaModificacion?: string;
  emailEnviado?: boolean;
  bloqueado?: boolean;
  estadoBloqueo?: 'BLOQUEADO' | 'DESBLOQUEADO';
  bloqueoInfo?: BloqueoInfoResumen | null;
}

interface BloqueoActivo {
  id: string;
  cip: string;
  nombres?: string | null;
  dni?: string | null;
  email?: string | null;
  intentosFallidos: number;
  bloqueadoHasta?: string | null;
  ipAddress?: string | null;
  motivo?: string | null;
  updatedAt: string;
}

interface FichaEdicionAdmin {
  colegiado: {
    colegiadoId: string;
    cip: string;
    dni: string;
    nombreCompleto: string;
    especialidad: string;
    estadoColegiatura: string;
    email: string;
    celular: string;
    fechaNacimiento: string;
    sexo: string;
    direccion: string;
    referencia: string;
    departamento: string;
    provincia: string;
    distrito: string;
    estadoCivil: string;
  };
  esFallecido: boolean;
  estadoColegiadoAviso: string | null;
  bloqueado: boolean;
  estadoBloqueo: 'BLOQUEADO' | 'DESBLOQUEADO';
  bloqueoInfo: BloqueoInfoResumen | null;
}

interface PoliticaVersion {
  id: number;
  version: string;
  titulo: string;
  titularBanco: string;
  domicilioTitular: string;
  codigoRnpdp?: string | null;
  finalidadesNecesarias: string;
  finalidadesOpcionales: string;
  destinatariosTransferencias?: string | null;
  plazoConservacion: string;
  infoDecisionesAutomatizadas: string;
  canalArcoEmail: string;
  canalArcoPresencial: string;
  urlPoliticaPrivacidad?: string | null;
  textoDeclaracionJurada: string;
  textoHash: string;
  aprobadoLegal: boolean;
  activo: boolean;
  createdAt: string;
}

type TabVista = 'PADRON' | 'REVISION' | 'BLOQUEOS' | 'PRIVACIDAD';

function formatearFecha(f?: string | null): string {
  if (!f) return '-';
  const fecha = new Date(f);
  if (isNaN(fecha.getTime())) return f;
  return fecha.toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatearHora(f?: string | null): string {
  if (!f) return '';
  const fecha = new Date(f);
  if (isNaN(fecha.getTime())) return '';
  return fecha.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export default function QuienesActualizaronPage() {
  const [tab, setTab] = useState<TabVista>('PADRON');
  const [userRol, setUserRol] = useState<string>('');

  const [items, setItems] = useState<ColegiadoActualizacionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPendientesRevision, setTotalPendientesRevision] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filtros
  const [search, setSearch] = useState('');
  const [fechaDesde, setFechaDesde] = useState('');
  const [fechaHasta, setFechaHasta] = useState('');
  const [estadoBloqueoFiltro, setEstadoBloqueoFiltro] = useState<'TODOS' | 'BLOQUEADO' | 'DESBLOQUEADO'>('TODOS');
  const [cipBusquedaRapida, setCipBusquedaRapida] = useState('');
  const [buscandoCipRapido, setBuscandoCipRapido] = useState(false);

  // Catálogos Ubigeo y Estado Civil (para edición in-situ)
  const [ubigeos, setUbigeos] = useState<any[]>([]);
  const [departamentos, setDepartamentos] = useState<string[]>([]);
  const [estadosCiviles, setEstadosCiviles] = useState<{ codigo: string; nombre: string }[]>([]);

  // Modal de confirmación de desbloqueo in-situ
  const [desbloqueoTarget, setDesbloqueoTarget] = useState<{
    cip: string;
    nombres?: string | null;
    dni?: string | null;
    descripcion?: string | null;
    bloqueadoHasta?: string | null;
    tipo?: string | null;
  } | null>(null);
  const [motivoDesbloqueo, setMotivoDesbloqueo] = useState('');
  const [liberarCooldownEnDesbloqueo, setLiberarCooldownEnDesbloqueo] = useState(false);
  const [procesandoDesbloqueo, setProcesandoDesbloqueo] = useState(false);
  const [errorDesbloqueoModal, setErrorDesbloqueoModal] = useState('');

  // Drawer lateral de edición in-situ
  const [edicionAbierta, setEdicionAbierta] = useState(false);
  const [cargandoEdicion, setCargandoEdicion] = useState(false);
  const [fichaEdicion, setFichaEdicion] = useState<FichaEdicionAdmin | null>(null);
  const [formEdit, setFormEdit] = useState({
    email: '',
    celular: '',
    fechaNacimiento: '',
    sexo: '',
    direccion: '',
    referencia: '',
    departamento: '',
    provincia: '',
    distrito: '',
    estadoCivil: '',
    motivo: '',
    desbloquearAlGuardar: false,
    notificarCorreo: true,
  });
  const [confirmarEdicionVisible, setConfirmarEdicionVisible] = useState(false);
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);
  const [errorEdicionDrawer, setErrorEdicionDrawer] = useState('');

  // Detalle + Historial completo del colegiado
  const [selectedItem, setSelectedItem] = useState<ColegiadoActualizacionItem | null>(null);
  const [historialColegiado, setHistorialColegiado] = useState<ColegiadoActualizacionItem[]>([]);
  const [cargandoHistorialCol, setCargandoHistorialCol] = useState(false);

  // Revisión manual
  const [observacionRevision, setObservacionRevision] = useState('');
  const [procesandoRevision, setProcesandoRevision] = useState(false);

  // Bloqueos 24h
  const [bloqueos, setBloqueos] = useState<BloqueoActivo[]>([]);
  const [cargandoBloqueos, setCargandoBloqueos] = useState(false);

  // Privacidad (Ley N.º 29733)
  const [politicas, setPoliticas] = useState<PoliticaVersion[]>([]);
  const [cargandoPoliticas, setCargandoPoliticas] = useState(false);
  const [guardandoPolitica, setGuardandoPolitica] = useState(false);
  const [formPol, setFormPol] = useState({
    version: 'LPDP-2026-v2',
    titulo: 'Cláusula Informativa de Protección de Datos Personales (Ley N.º 29733 y D.S. N.º 016-2024-JUS)',
    titularBanco: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
    domicilioTitular: '',
    codigoRnpdp: '',
    finalidadesNecesarias: '',
    finalidadesOpcionales: '',
    destinatariosTransferencias: '',
    plazoConservacion: '',
    infoDecisionesAutomatizadas: '',
    canalArcoEmail: 'mesadepartes@cipcusco.org.pe',
    canalArcoPresencial: 'Mesa de Partes del Consejo Departamental Cusco',
    urlPoliticaPrivacidad: '',
    textoDeclaracionJurada: '',
    aprobadoLegal: false,
  });

  // Correos / Exportación
  const [exportando, setExportando] = useState(false);
  const [reenviandoId, setReenviandoId] = useState<string | null>(null);
  const [reenviandoPendientes, setReenviandoPendientes] = useState(false);
  const [mensajeExito, setMensajeExito] = useState('');
  const [mensajeError, setMensajeError] = useState('');

  const esAdmin = userRol === 'ADMINISTRADOR' || userRol === 'SUPER_ADMINISTRADOR';
  const puedeEditar = esAdmin || userRol === 'OPERADOR_PAGOS';

  useEffect(() => {
    try {
      const raw = localStorage.getItem('user');
      if (raw) setUserRol(JSON.parse(raw)?.rol || '');
    } catch {}

    api
      .get('/actualizacion-datos/catalogos')
      .then((res) => {
        const uList = res.data?.ubigeos || [];
        setUbigeos(uList);
        const deps = (Array.from(new Set(uList.map((u: any) => u.departamento))).filter(Boolean) as string[]).sort();
        setDepartamentos(deps);
        if (res.data?.estadosCiviles) setEstadosCiviles(res.data.estadosCiviles);
      })
      .catch(() => {});
  }, []);

  const provinciasEdit = useMemo(() => {
    if (!formEdit.departamento || ubigeos.length === 0) return [];
    return (
      Array.from(
        new Set(
          ubigeos
            .filter((u: any) => u.departamento?.toUpperCase() === formEdit.departamento.toUpperCase())
            .map((u: any) => u.provincia),
        ),
      ).filter(Boolean) as string[]
    ).sort();
  }, [formEdit.departamento, ubigeos]);

  const distritosEdit = useMemo(() => {
    if (!formEdit.departamento || !formEdit.provincia || ubigeos.length === 0) return [];
    return (
      Array.from(
        new Set(
          ubigeos
            .filter(
              (u: any) =>
                u.departamento?.toUpperCase() === formEdit.departamento.toUpperCase() &&
                u.provincia?.toUpperCase() === formEdit.provincia.toUpperCase(),
            )
            .map((u: any) => u.distrito),
        ),
      ).filter(Boolean) as string[]
    ).sort();
  }, [formEdit.departamento, formEdit.provincia, ubigeos]);

  const cambiosEdicionPreview = useMemo(() => {
    if (!fichaEdicion) return [];
    const orig = fichaEdicion.colegiado;
    const norm = (v?: string | null) => String(v || '').trim();
    const campos: Array<{ campo: string; anterior: string; nuevo: string }> = [];
    const check = (campo: string, a: string, n: string, caseSensitive = false) => {
      const eq = caseSensitive ? a === n : a.toLowerCase() === n.toLowerCase();
      if (!eq) {
        campos.push({ campo, anterior: a || 'Sin registro', nuevo: n || 'Sin registro' });
      }
    };
    check('Correo electrónico', norm(orig.email).toLowerCase(), norm(formEdit.email).toLowerCase());
    check('Teléfono celular', norm(orig.celular), norm(formEdit.celular));
    check('Dirección domiciliaria', norm(orig.direccion), norm(formEdit.direccion));
    check('Referencia domiciliaria', norm(orig.referencia), norm(formEdit.referencia));
    check('Departamento', norm(orig.departamento), norm(formEdit.departamento));
    check('Provincia', norm(orig.provincia), norm(formEdit.provincia));
    check('Distrito', norm(orig.distrito), norm(formEdit.distrito));
    check('Estado civil', norm(orig.estadoCivil), norm(formEdit.estadoCivil));
    if (esAdmin) {
      check('Fecha de nacimiento', norm(orig.fechaNacimiento).slice(0, 10), norm(formEdit.fechaNacimiento).slice(0, 10));
      check(
        'Sexo',
        orig.sexo === 'M' ? 'Masculino' : orig.sexo === 'F' ? 'Femenino' : norm(orig.sexo),
        formEdit.sexo === 'M' ? 'Masculino' : formEdit.sexo === 'F' ? 'Femenino' : norm(formEdit.sexo),
      );
    }
    return campos;
  }, [fichaEdicion, formEdit, esAdmin]);

  const cargarDatos = useCallback(async () => {
    if (tab !== 'PADRON' && tab !== 'REVISION') return;
    setLoading(true);
    setError('');
    try {
      const params: Record<string, any> = { page, limit };
      if (search.trim()) params.search = search.trim();
      if (fechaDesde) params.fechaDesde = fechaDesde;
      if (fechaHasta) params.fechaHasta = fechaHasta;
      if (tab === 'REVISION') params.estadoRevision = 'PENDIENTE';
      if (tab === 'PADRON' && estadoBloqueoFiltro !== 'TODOS') {
        params.estadoBloqueo = estadoBloqueoFiltro;
      }

      const res = await api.get('/actualizacion-datos/historial', { params });
      const payload = res.data;
      setItems(payload.data || []);
      setTotal(payload.total || 0);
      setTotalPendientesRevision(payload.totalPendientesRevision ?? 0);
      setTotalPages(payload.totalPages || 1);
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Error al cargar actualizaciones');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [tab, page, limit, search, fechaDesde, fechaHasta, estadoBloqueoFiltro]);

  useEffect(() => {
    cargarDatos();
  }, [cargarDatos]);

  const cargarBloqueos = useCallback(async () => {
    setCargandoBloqueos(true);
    try {
      const res = await api.get('/actualizacion-datos/bloqueos');
      setBloqueos(res.data?.data || []);
    } catch (err: any) {
      setMensajeError(err.response?.data?.message || 'No se pudieron cargar los bloqueos de seguridad.');
    } finally {
      setCargandoBloqueos(false);
    }
  }, []);

  const cargarPoliticas = useCallback(async () => {
    setCargandoPoliticas(true);
    try {
      const res = await api.get('/actualizacion-datos/politica-privacidad/historial');
      const list: PoliticaVersion[] = res.data || [];
      setPoliticas(list);
      const activa = list.find((p) => p.activo) || list[0];
      if (activa) {
        setFormPol({
          version: `${activa.version.replace(/-v\d+$/, '')}-v${list.length + 1}`,
          titulo: activa.titulo,
          titularBanco: activa.titularBanco,
          domicilioTitular: activa.domicilioTitular,
          codigoRnpdp: activa.codigoRnpdp || '',
          finalidadesNecesarias: activa.finalidadesNecesarias,
          finalidadesOpcionales: activa.finalidadesOpcionales,
          destinatariosTransferencias: activa.destinatariosTransferencias || '',
          plazoConservacion: activa.plazoConservacion,
          infoDecisionesAutomatizadas: activa.infoDecisionesAutomatizadas,
          canalArcoEmail: activa.canalArcoEmail,
          canalArcoPresencial: activa.canalArcoPresencial,
          urlPoliticaPrivacidad: activa.urlPoliticaPrivacidad || '',
          textoDeclaracionJurada: activa.textoDeclaracionJurada,
          aprobadoLegal: activa.aprobadoLegal,
        });
      }
    } catch (err: any) {
      setMensajeError(err.response?.data?.message || 'No se pudo cargar el historial de políticas de privacidad.');
    } finally {
      setCargandoPoliticas(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'BLOQUEOS') cargarBloqueos();
    if (tab === 'PRIVACIDAD') cargarPoliticas();
  }, [tab, cargarBloqueos, cargarPoliticas]);

  const abrirDetalle = async (row: ColegiadoActualizacionItem) => {
    setSelectedItem(row);
    setObservacionRevision('');
    setCargandoHistorialCol(true);
    try {
      const res = await api.get(`/actualizacion-datos/historial-colegiado/${encodeURIComponent(row.cip)}`);
      setHistorialColegiado(res.data?.data || []);
    } catch {
      setHistorialColegiado([]);
    } finally {
      setCargandoHistorialCol(false);
    }
  };

  const handleAprobarRevision = async (id: string) => {
    setProcesandoRevision(true);
    setMensajeExito('');
    setMensajeError('');
    try {
      const res = await api.post(`/actualizacion-datos/${id}/aprobar-revision`, {
        observacion: observacionRevision.trim() || undefined,
      });
      setMensajeExito(res.data?.message || 'Solicitud aprobada y sincronizada en el padrón.');
      setSelectedItem(null);
      cargarDatos();
    } catch (err: any) {
      setMensajeError(err.response?.data?.message || 'Error al aprobar solicitud.');
    } finally {
      setProcesandoRevision(false);
    }
  };

  const handleRechazarRevision = async (id: string) => {
    if (!observacionRevision.trim()) {
      alert('Debe escribir una observación o motivo para rechazar la solicitud.');
      return;
    }
    setProcesandoRevision(true);
    setMensajeExito('');
    setMensajeError('');
    try {
      const res = await api.post(`/actualizacion-datos/${id}/rechazar-revision`, {
        observacion: observacionRevision.trim(),
      });
      setMensajeExito(res.data?.message || 'Solicitud rechazada.');
      setSelectedItem(null);
      cargarDatos();
    } catch (err: any) {
      setMensajeError(err.response?.data?.message || 'Error al rechazar solicitud.');
    } finally {
      setProcesandoRevision(false);
    }
  };

  const abrirModalDesbloqueo = (target: {
    cip: string;
    nombres?: string | null;
    dni?: string | null;
    descripcion?: string | null;
    bloqueadoHasta?: string | null;
    tipo?: string | null;
  }) => {
    setDesbloqueoTarget(target);
    setMotivoDesbloqueo('');
    setLiberarCooldownEnDesbloqueo(target.tipo === 'COOLDOWN_EDICION' || target.tipo === 'AMBOS');
    setErrorDesbloqueoModal('');
  };

  const handleConfirmarDesbloqueo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!desbloqueoTarget) return;
    const motivoLimpio = motivoDesbloqueo.trim();
    if (motivoLimpio.length < 10) {
      setErrorDesbloqueoModal('Debe ingresar un motivo válido (mínimo 10 caracteres) para registrar esta acción en auditoría.');
      return;
    }

    setProcesandoDesbloqueo(true);
    setErrorDesbloqueoModal('');
    setMensajeExito('');
    setMensajeError('');
    try {
      const res = await api.post(`/actualizacion-datos/bloqueos/${encodeURIComponent(desbloqueoTarget.cip)}/desbloquear`, {
        motivo: motivoLimpio,
        liberarCooldownEdicion: liberarCooldownEnDesbloqueo,
      });
      setMensajeExito(
        res.data?.message || `El colegiado CIP ${desbloqueoTarget.cip} fue desbloqueado correctamente. La acción quedó registrada en auditoría.`,
      );
      setDesbloqueoTarget(null);
      setMotivoDesbloqueo('');
      cargarDatos();
      cargarBloqueos();
    } catch (err: any) {
      setErrorDesbloqueoModal(err.response?.data?.message || 'Error al desbloquear CIP.');
    } finally {
      setProcesandoDesbloqueo(false);
    }
  };

  const abrirDrawerEdicion = async (cip: string) => {
    const cipClean = String(cip || '').trim();
    if (!cipClean) return;
    setEdicionAbierta(true);
    setCargandoEdicion(true);
    setFichaEdicion(null);
    setErrorEdicionDrawer('');
    setConfirmarEdicionVisible(false);
    try {
      const res = await api.get(`/actualizacion-datos/colegiado/${encodeURIComponent(cipClean)}`);
      const data: FichaEdicionAdmin = res.data;
      setFichaEdicion(data);
      const c = data.colegiado;
      setFormEdit({
        email: c.email || '',
        celular: c.celular || '',
        fechaNacimiento: c.fechaNacimiento ? c.fechaNacimiento.slice(0, 10) : '',
        sexo: c.sexo || '',
        direccion: c.direccion || '',
        referencia: c.referencia || '',
        departamento: c.departamento || '',
        provincia: c.provincia || '',
        distrito: c.distrito || '',
        estadoCivil: c.estadoCivil || '',
        motivo: '',
        desbloquearAlGuardar: Boolean(data.bloqueado && esAdmin),
        notificarCorreo: true,
      });
    } catch (err: any) {
      setErrorEdicionDrawer(err.response?.data?.message || `No se pudo cargar la ficha del CIP ${cipClean}.`);
    } finally {
      setCargandoEdicion(false);
    }
  };

  const handleBuscarCipRapido = async (e: React.FormEvent) => {
    e.preventDefault();
    const cipLimpio = cipBusquedaRapida.replace(/\D/g, '').trim();
    if (!cipLimpio) return;
    setBuscandoCipRapido(true);
    await abrirDrawerEdicion(cipLimpio);
    setBuscandoCipRapido(false);
    setCipBusquedaRapida('');
  };

  const handlePreGuardarEdicion = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorEdicionDrawer('');
    if (!fichaEdicion) return;
    if (fichaEdicion.esFallecido) {
      setErrorEdicionDrawer('No es posible editar los datos de un colegiado registrado con estado FALLECIDO.');
      return;
    }
    if (!formEdit.email.trim() || !formEdit.email.includes('@')) {
      setErrorEdicionDrawer('Verifique el formato del correo electrónico antes de guardar.');
      return;
    }
    if (!formEdit.celular.trim()) {
      setErrorEdicionDrawer('El número de celular es obligatorio.');
      return;
    }
    if (formEdit.motivo.trim().length < 10) {
      setErrorEdicionDrawer('Debe ingresar un motivo válido (mínimo 10 caracteres) para registrar esta acción en auditoría.');
      return;
    }
    if (cambiosEdicionPreview.length === 0 && !formEdit.desbloquearAlGuardar) {
      setErrorEdicionDrawer('No se detectaron modificaciones en los datos del colegiado.');
      return;
    }
    setConfirmarEdicionVisible(true);
  };

  const handleConfirmarGuardarEdicion = async () => {
    if (!fichaEdicion) return;
    setGuardandoEdicion(true);
    setErrorEdicionDrawer('');
    setMensajeExito('');
    setMensajeError('');
    try {
      const res = await api.put(
        `/actualizacion-datos/colegiado/${encodeURIComponent(fichaEdicion.colegiado.cip)}`,
        {
          email: formEdit.email.trim().toLowerCase(),
          celular: formEdit.celular.trim(),
          fechaNacimiento: esAdmin ? formEdit.fechaNacimiento || undefined : undefined,
          sexo: esAdmin ? formEdit.sexo || undefined : undefined,
          direccion: formEdit.direccion.trim(),
          referencia: formEdit.referencia.trim(),
          departamento: formEdit.departamento.trim(),
          provincia: formEdit.provincia.trim(),
          distrito: formEdit.distrito.trim(),
          estadoCivil: formEdit.estadoCivil.trim(),
          motivo: formEdit.motivo.trim(),
          desbloquearAlGuardar: esAdmin ? formEdit.desbloquearAlGuardar : false,
          notificarCorreo: formEdit.notificarCorreo,
        },
      );
      setMensajeExito(
        res.data?.message || `Los datos del colegiado CIP ${fichaEdicion.colegiado.cip} se actualizaron correctamente.`,
      );
      setConfirmarEdicionVisible(false);
      setEdicionAbierta(false);
      setFichaEdicion(null);
      cargarDatos();
      cargarBloqueos();
    } catch (err: any) {
      setConfirmarEdicionVisible(false);
      setErrorEdicionDrawer(err.response?.data?.message || 'No se pudo guardar la modificación.');
    } finally {
      setGuardandoEdicion(false);
    }
  };

  const handleGuardarPolitica = async (e: React.FormEvent) => {
    e.preventDefault();
    setGuardandoPolitica(true);
    setMensajeExito('');
    setMensajeError('');
    try {
      const res = await api.post('/actualizacion-datos/politica-privacidad', {
        ...formPol,
        codigoRnpdp: formPol.codigoRnpdp || null,
        destinatariosTransferencias: formPol.destinatariosTransferencias || null,
        urlPoliticaPrivacidad: formPol.urlPoliticaPrivacidad || null,
      });
      setMensajeExito(res.data?.message || 'Nueva versión de Cláusula Informativa publicada.');
      cargarPoliticas();
    } catch (err: any) {
      setMensajeError(err.response?.data?.message || 'No se pudo guardar la nueva versión.');
    } finally {
      setGuardandoPolitica(false);
    }
  };

  const handleReenviarCorreo = async (id: string, cip: string, email: string) => {
    if (!email) {
      alert(`El colegiado con CIP ${cip} no tiene correo registrado.`);
      return;
    }
    setReenviandoId(id);
    setMensajeExito('');
    setMensajeError('');
    try {
      const res = await api.post(`/actualizacion-datos/${id}/reenviar-correo`);
      setMensajeExito(res.data?.message || `Constancia enviada a ${email}`);
      cargarDatos();
    } catch (err: any) {
      setMensajeError(err.response?.data?.message || 'Error al reenviar correo.');
    } finally {
      setReenviandoId(null);
    }
  };

  const handleReenviarPendientes = async () => {
    if (!window.confirm('¿Desea reenviar la constancia por correo a todos los colegiados pendientes?')) return;
    setReenviandoPendientes(true);
    setMensajeExito('');
    setMensajeError('');
    try {
      const res = await api.post('/actualizacion-datos/reenviar-pendientes');
      setMensajeExito(res.data?.message || 'Reenvío completado.');
      cargarDatos();
    } catch (err: any) {
      setMensajeError(err.response?.data?.message || 'Error al reenviar pendientes.');
    } finally {
      setReenviandoPendientes(false);
    }
  };

  const handleExportarExcel = async () => {
    setExportando(true);
    try {
      const params: Record<string, any> = {};
      if (search.trim()) params.search = search.trim();
      if (fechaDesde) params.fechaDesde = fechaDesde;
      if (fechaHasta) params.fechaHasta = fechaHasta;
      if (tab === 'REVISION') params.estadoRevision = 'PENDIENTE';

      const res = await api.get('/actualizacion-datos/exportar', { params });
      const registros: ColegiadoActualizacionItem[] = res.data || [];
      if (registros.length === 0) {
        alert('No hay registros para exportar.');
        return;
      }

      const excelRows = registros.map((r, index) => ({
        'N°': index + 1,
        'N° CIP': r.cip,
        DNI: r.dni,
        Colegiado: r.nombres,
        'Correo Electrónico': r.emailNuevo || '-',
        Celular: r.celularNuevo || '-',
        'Fecha Nacimiento': r.fechaNacimientoNuevo || '-',
        Sexo: r.sexoNuevo === 'M' ? 'Masculino' : r.sexoNuevo === 'F' ? 'Femenino' : r.sexoNuevo || '-',
        'Estado Civil': r.estadoCivilNuevo || '-',
        Departamento: r.departamentoNuevo || '-',
        Provincia: r.provinciaNuevo || '-',
        Distrito: r.distritoNuevo || '-',
        Dirección: r.direccionNuevo || '-',
        'Estado Revisión': r.estadoRevision || 'NO_REQUIERE',
        'OTP Verificado': r.otpVerificado ? 'Sí' : 'No',
        'Política LPDP': r.terminosVersion || '-',
        'Comunicaciones Opcionales': r.consienteComunicacionesOpcionales ? 'Sí' : 'No',
        Fecha: new Date(r.createdAt || r.updatedAt).toLocaleString('es-PE'),
      }));

      const ws = XLSX.utils.json_to_sheet(excelRows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Datos_Actualizados');
      XLSX.writeFile(wb, `Colegiados_Actualizacion_${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch (err: any) {
      alert('Error al exportar: ' + (err.message || 'Desconocido'));
    } finally {
      setExportando(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <Link href="/dashboard" className="hover:text-[#8f0404]">Inicio</Link>
            <span>/</span>
            <span className="text-slate-900 font-semibold">Actualización de Datos</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Gestión de Actualización de Datos de Colegiados
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Historial inmutable, revisión de cambios críticos, control de bloqueos 24h y Cláusula Informativa (Ley N.º 29733).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/actualizacion-datos/correo"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202]"
          >
            Plantilla de Correo
          </Link>
          <button
            type="button"
            onClick={handleReenviarPendientes}
            disabled={reenviandoPendientes}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold text-[#730202] bg-red-50 border border-red-200 hover:bg-red-100 disabled:opacity-50"
          >
            {reenviandoPendientes ? 'Reenviando...' : 'Reenviar Pendientes'}
          </button>
          <button
            type="button"
            onClick={handleExportarExcel}
            disabled={exportando}
            className="px-3.5 py-2 rounded-lg text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50"
          >
            {exportando ? 'Exportando...' : 'Exportar Excel'}
          </button>
        </div>
      </div>

      {/* Pestañas */}
      <div className="flex border-b border-slate-200 gap-4 sm:gap-6 text-xs sm:text-sm overflow-x-auto">
        <button
          type="button"
          onClick={() => { setTab('PADRON'); setPage(1); }}
          className={`pb-3 border-b-2 font-semibold whitespace-nowrap ${tab === 'PADRON' ? 'border-[#8f0404] text-[#8f0404]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
        >
          Quiénes Actualizaron (Agrupado)
        </button>
        <button
          type="button"
          onClick={() => { setTab('REVISION'); setPage(1); }}
          className={`pb-3 border-b-2 font-semibold whitespace-nowrap flex items-center gap-1.5 ${tab === 'REVISION' ? 'border-[#8f0404] text-[#8f0404]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
        >
          <span>Pendientes de Revisión</span>
          {totalPendientesRevision > 0 && (
            <span className="px-2 py-0.5 text-[11px] font-bold rounded-full bg-amber-100 text-amber-900 border border-amber-300">
              {totalPendientesRevision}
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setTab('BLOQUEOS')}
          className={`pb-3 border-b-2 font-semibold whitespace-nowrap ${tab === 'BLOQUEOS' ? 'border-[#8f0404] text-[#8f0404]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
        >
          Bloqueos 24h
        </button>
        <button
          type="button"
          onClick={() => setTab('PRIVACIDAD')}
          className={`pb-3 border-b-2 font-semibold whitespace-nowrap ${tab === 'PRIVACIDAD' ? 'border-[#8f0404] text-[#8f0404]' : 'border-transparent text-slate-500 hover:text-slate-800'}`}
        >
          Privacidad (Ley N.º 29733)
        </button>
        <Link
          href="/actualizar-datos"
          target="_blank"
          className="pb-3 border-b-2 border-transparent text-slate-500 hover:text-slate-800 font-medium ml-auto whitespace-nowrap"
        >
          Abrir Portal Colegiado ↗
        </Link>
      </div>

      {/* Mensajes */}
      {mensajeExito && (
        <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex justify-between">
          <span>{mensajeExito}</span>
          <button onClick={() => setMensajeExito('')} className="font-bold">✕</button>
        </div>
      )}
      {mensajeError && (
        <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex justify-between">
          <span>{mensajeError}</span>
          <button onClick={() => setMensajeError('')} className="font-bold">✕</button>
        </div>
      )}

      {/* ==================== TAB PADRON / REVISION ==================== */}
      {(tab === 'PADRON' || tab === 'REVISION') && (
        <>
          <div className="rounded-xl border border-[#E2E8F0] p-4 bg-white space-y-3">
            <form
              onSubmit={(e) => { e.preventDefault(); setPage(1); cargarDatos(); }}
              className="flex flex-col md:flex-row items-center gap-3"
            >
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por CIP, DNI, Colegiado, Correo, Celular o Distrito..."
                className="flex-1 w-full px-3.5 py-2 text-xs sm:text-sm rounded-lg border border-[#E2E8F0]"
              />
              {tab === 'PADRON' && (
                <select
                  value={estadoBloqueoFiltro}
                  onChange={(e) => {
                    setEstadoBloqueoFiltro(e.target.value as 'TODOS' | 'BLOQUEADO' | 'DESBLOQUEADO');
                    setPage(1);
                  }}
                  aria-label="Filtrar por estado de bloqueo"
                  className="px-2.5 py-2 text-xs rounded-lg border border-[#E2E8F0] bg-white font-medium text-slate-700"
                >
                  <option value="TODOS">Bloqueo: Todos</option>
                  <option value="BLOQUEADO">Solo Bloqueados</option>
                  <option value="DESBLOQUEADO">Solo Desbloqueados</option>
                </select>
              )}
              <input type="date" value={fechaDesde} onChange={(e) => setFechaDesde(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0]" />
              <input type="date" value={fechaHasta} onChange={(e) => setFechaHasta(e.target.value)} className="px-2.5 py-1.5 text-xs rounded-lg border border-[#E2E8F0]" />
              <button type="submit" className="px-4 py-2 rounded-lg text-white text-xs font-semibold bg-[#8f0404] hover:bg-[#730202] cursor-pointer">
                Filtrar
              </button>
              <select
                value={limit}
                onChange={(e) => { setLimit(Number(e.target.value)); setPage(1); }}
                className="px-2.5 py-2 text-xs rounded-lg border border-[#E2E8F0]"
              >
                <option value={10}>10 por pág.</option>
                <option value={25}>25 por pág.</option>
                <option value={50}>50 por pág.</option>
              </select>
            </form>

            {puedeEditar && (
              <form
                onSubmit={handleBuscarCipRapido}
                className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 text-xs"
              >
                <span className="font-semibold text-slate-700 whitespace-nowrap">
                  Gestión directa por CIP (Editar / Desbloquear in-situ):
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={cipBusquedaRapida}
                  onChange={(e) => setCipBusquedaRapida(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="Ej. 153403"
                  className="w-full sm:w-44 px-3 py-1.5 font-mono text-xs rounded-lg border border-[#E2E8F0] bg-slate-50 focus:bg-white"
                />
                <button
                  type="submit"
                  disabled={buscandoCipRapido || !cipBusquedaRapida.trim()}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 disabled:opacity-50 cursor-pointer"
                >
                  {buscandoCipRapido ? 'Buscando...' : 'Abrir Ficha del Colegiado'}
                </button>
              </form>
            )}
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
            {error && <div className="p-4 bg-red-50 text-red-700 text-xs">{error}</div>}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-slate-50 text-slate-600 uppercase">
                    <th className="py-3 px-4">Colegiado</th>
                    <th className="py-3 px-3">CIP / DNI</th>
                    <th className="py-3 px-3">Fecha</th>
                    <th className="py-3 px-3">Contacto Actual</th>
                    <th className="py-3 px-3 text-center">Estado de Acceso</th>
                    <th className="py-3 px-3 text-center">Estado Envío</th>
                    <th className="py-3 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr><td colSpan={7} className="py-10 text-center text-slate-500">Cargando...</td></tr>
                  ) : items.length === 0 ? (
                    <tr><td colSpan={7} className="py-10 text-center text-slate-500">No se encontraron registros.</td></tr>
                  ) : (
                    items.map((row) => (
                      <tr key={row.id} className="hover:bg-red-50/30 cursor-pointer" onClick={() => abrirDetalle(row)}>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <span>{row.nombres}</span>
                            {(row.totalVersiones || 1) > 1 && (
                              <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 border border-slate-300 text-slate-700">
                                {row.totalVersiones} vers.
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">{row.distritoNuevo || 'Sin distrito'}</div>
                        </td>
                        <td className="py-3 px-3 font-mono">
                          <div className="font-bold text-slate-900">{row.cip}</div>
                          <div className="text-[11px] text-slate-500">{row.dni}</div>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="font-semibold">{formatearFecha(row.fechaModificacion || row.createdAt)}</div>
                          <div className="text-[11px] text-slate-400">{formatearHora(row.fechaModificacion || row.createdAt)}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 break-all max-w-[230px]">{row.emailNuevo}</div>
                          <div className="font-mono text-[11px] text-slate-600">{row.celularNuevo}</div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          {row.bloqueado ? (
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-[#DC2626] border border-red-300">
                                BLOQUEADO
                              </span>
                              {row.bloqueoInfo?.descripcion && (
                                <span className="text-[10px] text-red-700 font-medium max-w-[160px] leading-tight">
                                  {row.bloqueoInfo.descripcion}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                              DESBLOQUEADO
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center whitespace-nowrap">
                          {row.estadoRevision === 'PENDIENTE' ? (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                              Pendiente Revisión
                            </span>
                          ) : row.estadoRevision === 'RECHAZADA' ? (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
                              Rechazada
                            </span>
                          ) : row.estado === 'EMAIL_ENVIADO' ? (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              ✓ Enviado
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                              {row.estado}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <div className="flex flex-wrap justify-center gap-1.5">
                            {row.bloqueado && esAdmin && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  abrirModalDesbloqueo({
                                    cip: row.cip,
                                    nombres: row.nombres,
                                    dni: row.dni,
                                    descripcion: row.bloqueoInfo?.descripcion,
                                    bloqueadoHasta: row.bloqueoInfo?.bloqueadoHasta,
                                    tipo: row.bloqueoInfo?.tipo,
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-white bg-[#DC2626] hover:bg-red-700 cursor-pointer"
                              >
                                Desbloquear
                              </button>
                            )}
                            {puedeEditar && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  abrirDrawerEdicion(row.cip);
                                }}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 cursor-pointer"
                              >
                                Editar
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); abrirDetalle(row); }}
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202] cursor-pointer"
                            >
                              {row.estadoRevision === 'PENDIENTE' ? 'Revisar' : 'Detalle'}
                            </button>
                            {row.estadoRevision !== 'PENDIENTE' && row.estadoRevision !== 'RECHAZADA' && puedeEditar && (
                              <button
                                type="button"
                                disabled={reenviandoId === row.id}
                                onClick={(e) => { e.stopPropagation(); handleReenviarCorreo(row.id, row.cip, row.emailNuevo); }}
                                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
                              >
                                Reenviar
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-[#E2E8F0] bg-slate-50/50 flex items-center justify-between text-xs text-slate-600">
              <span>Total: <strong>{total}</strong></span>
              <div className="flex items-center gap-2">
                <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="px-3 py-1 rounded border bg-white disabled:opacity-40">
                  Anterior
                </button>
                <span>Página {page} de {totalPages}</span>
                <button disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="px-3 py-1 rounded border bg-white disabled:opacity-40">
                  Siguiente
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ==================== TAB BLOQUEOS ACTIVOS ==================== */}
      {tab === 'BLOQUEOS' && (
        <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E8F0] flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Bloqueos de Seguridad Activos</h2>
            <button onClick={cargarBloqueos} className="text-xs font-semibold text-[#8f0404] underline cursor-pointer">Actualizar</button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50 border-b text-slate-600 uppercase">
                  <th className="py-3 px-4">CIP / Colegiado</th>
                  <th className="py-3 px-4">Motivo / Nivel</th>
                  <th className="py-3 px-4">Estado</th>
                  <th className="py-3 px-4">Bloqueado Hasta</th>
                  <th className="py-3 px-4">IP</th>
                  <th className="py-3 px-4 text-center">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cargandoBloqueos ? (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-500">Cargando...</td></tr>
                ) : bloqueos.length === 0 ? (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-500">No hay bloqueos de seguridad activos en este momento.</td></tr>
                ) : (
                  bloqueos.map((b) => (
                    <tr key={b.id}>
                      <td className="py-3 px-4">
                        <div className="font-mono font-bold text-slate-900">{b.cip}</div>
                        {b.nombres && <div className="text-[11px] font-semibold text-slate-700">{b.nombres}</div>}
                        {b.email && <div className="text-[11px] text-slate-500 break-all">{b.email}</div>}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-800">{b.motivo || 'Seguridad'}</div>
                        <div className="text-[11px] text-slate-500">Nivel / Intentos: {b.intentosFallidos}</div>
                      </td>
                      <td className="py-3 px-4">
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-[#DC2626] border border-red-300">
                          BLOQUEADO
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">{formatearFecha(b.bloqueadoHasta)} {formatearHora(b.bloqueadoHasta)}</td>
                      <td className="py-3 px-4 font-mono">{b.ipAddress || '-'}</td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        <div className="flex justify-center gap-1.5">
                          {esAdmin ? (
                            <button
                              type="button"
                              onClick={() =>
                                abrirModalDesbloqueo({
                                  cip: b.cip,
                                  nombres: b.nombres,
                                  dni: b.dni,
                                  descripcion: `${b.motivo || 'Bloqueo de seguridad'} (Nivel ${b.intentosFallidos})`,
                                  bloqueadoHasta: b.bloqueadoHasta,
                                  tipo: 'SEGURIDAD',
                                })
                              }
                              className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-[#DC2626] hover:bg-red-700 cursor-pointer"
                            >
                              Desbloquear
                            </button>
                          ) : (
                            <span className="text-slate-400">Solo Admin</span>
                          )}
                          {puedeEditar && b.cip && (
                            <button
                              type="button"
                              onClick={() => abrirDrawerEdicion(b.cip)}
                              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 cursor-pointer"
                            >
                              Editar
                            </button>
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
      )}

      {/* ==================== TAB PRIVACIDAD (LEY N.º 29733) ==================== */}
      {tab === 'PRIVACIDAD' && (
        <div className="space-y-6">
          {politicas[0] && !politicas[0].aprobadoLegal && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-xs">
              <strong>⚠️ Borrador técnico pendiente de validación legal:</strong> La versión activa ({politicas[0].version}) aún no está marcada como aprobada por Asesoría Legal del CIP Cusco ni registra código RNPDP. Complete la dirección exacta, correo ARCO y código RNPDP cuando cuente con la validación legal.
            </div>
          )}

          {esAdmin && (
            <form onSubmit={handleGuardarPolitica} className="rounded-xl border border-[#E2E8F0] bg-white p-6 space-y-4 text-xs">
              <h2 className="text-sm font-bold text-slate-900">
                Publicar Nueva Versión de Cláusula Informativa (Art. 18, Ley N.º 29733 y D.S. N.º 016-2024-JUS)
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Versión *</label>
                  <input required value={formPol.version} onChange={(e) => setFormPol({ ...formPol, version: e.target.value })} className="w-full px-3 py-2 border rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Código RNPDP (ANPD)</label>
                  <input value={formPol.codigoRnpdp} onChange={(e) => setFormPol({ ...formPol, codigoRnpdp: e.target.value })} placeholder="Ej. PJ-2026-XXXXX" className="w-full px-3 py-2 border rounded-lg font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Correo Canal ARCO *</label>
                  <input type="email" required value={formPol.canalArcoEmail} onChange={(e) => setFormPol({ ...formPol, canalArcoEmail: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Titular del Banco de Datos *</label>
                  <input required value={formPol.titularBanco} onChange={(e) => setFormPol({ ...formPol, titularBanco: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Domicilio Institucional *</label>
                  <input required value={formPol.domicilioTitular} onChange={(e) => setFormPol({ ...formPol, domicilioTitular: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Finalidades Necesarias *</label>
                <textarea required rows={2} value={formPol.finalidadesNecesarias} onChange={(e) => setFormPol({ ...formPol, finalidadesNecesarias: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Finalidades Opcionales *</label>
                <textarea required rows={2} value={formPol.finalidadesOpcionales} onChange={(e) => setFormPol({ ...formPol, finalidadesOpcionales: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Texto de Declaración Jurada *</label>
                <textarea required rows={2} value={formPol.textoDeclaracionJurada} onChange={(e) => setFormPol({ ...formPol, textoDeclaracionJurada: e.target.value })} className="w-full px-3 py-2 border rounded-lg" />
              </div>
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-800">
                <input type="checkbox" checked={formPol.aprobadoLegal} onChange={(e) => setFormPol({ ...formPol, aprobadoLegal: e.target.checked })} />
                <span>Texto validado por Asesoría Legal del CIP Cusco</span>
              </label>
              <button type="submit" disabled={guardandoPolitica} className="px-5 py-2.5 rounded-lg text-white font-semibold bg-[#8f0404] hover:bg-[#730202] disabled:opacity-50">
                {guardandoPolitica ? 'Publicando...' : 'Publicar Nueva Versión'}
              </button>
            </form>
          )}

          <div className="rounded-xl border border-[#E2E8F0] bg-white overflow-hidden">
            <div className="px-5 py-3.5 border-b font-bold text-xs uppercase text-slate-600 bg-slate-50">
              Historial de Versiones Publicadas
            </div>
            <div className="divide-y divide-slate-100 text-xs">
              {cargandoPoliticas ? (
                <div className="p-6 text-center text-slate-500">Cargando...</div>
              ) : (
                politicas.map((p) => (
                  <div key={p.id} className="p-4 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{p.version}</span>{' '}
                      {p.activo && <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-50 text-emerald-700 border border-emerald-200">Activa</span>}{' '}
                      {p.aprobadoLegal ? (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-blue-50 text-blue-700 border border-blue-200">Validada Legal</span>
                      ) : (
                        <span className="px-2 py-0.5 text-[10px] font-bold rounded bg-amber-50 text-amber-800 border border-amber-200">Pendiente Legal</span>
                      )}
                      <div className="text-slate-500 mt-0.5">{p.domicilioTitular} • ARCO: {p.canalArcoEmail}</div>
                      <div className="text-[10px] font-mono text-slate-400">SHA-256: {p.textoHash}</div>
                    </div>
                    <div className="text-slate-500">{formatearFecha(p.createdAt)}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL DETALLE + REVISIÓN + HISTORIAL ==================== */}
      {selectedItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden border border-[#E2E8F0] bg-white flex flex-col max-h-[92vh]">
            <div className="px-6 py-4 bg-[#8f0404] text-white flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base">{selectedItem.nombres}</h3>
                <p className="text-xs text-rose-100 font-mono">CIP: {selectedItem.cip} • DNI: {selectedItem.dni}</p>
              </div>
              <button onClick={() => setSelectedItem(null)} className="px-2 py-1 font-bold text-white">✕</button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto text-xs">
              {/* Comparativa */}
              <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
                <table className="w-full">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-semibold border-b">
                      <th className="py-2 px-3 text-left">Campo</th>
                      <th className="py-2 px-3 text-left">Anterior</th>
                      <th className="py-2 px-3 text-left">Nuevo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr><td className="py-2 px-3 font-semibold">Correo</td><td className="py-2 px-3 text-slate-500">{selectedItem.emailAnterior || '-'}</td><td className="py-2 px-3 font-bold text-[#8f0404]">{selectedItem.emailNuevo}</td></tr>
                    <tr><td className="py-2 px-3 font-semibold">Celular</td><td className="py-2 px-3 text-slate-500">{selectedItem.celularAnterior || '-'}</td><td className="py-2 px-3 font-mono font-bold text-emerald-700">{selectedItem.celularNuevo}</td></tr>
                    <tr><td className="py-2 px-3 font-semibold">Fecha Nac.</td><td className="py-2 px-3 text-slate-500">{selectedItem.fechaNacimientoAnterior || '-'}</td><td className="py-2 px-3 font-bold">{selectedItem.fechaNacimientoNuevo || '-'}</td></tr>
                    <tr><td className="py-2 px-3 font-semibold">Sexo</td><td className="py-2 px-3 text-slate-500">{selectedItem.sexoAnterior || '-'}</td><td className="py-2 px-3 font-bold">{selectedItem.sexoNuevo || '-'}</td></tr>
                    <tr><td className="py-2 px-3 font-semibold">Estado Civil</td><td className="py-2 px-3 text-slate-500">{selectedItem.estadoCivilAnterior || '-'}</td><td className="py-2 px-3">{selectedItem.estadoCivilNuevo || '-'}</td></tr>
                    <tr><td className="py-2 px-3 font-semibold">Ubicación</td><td className="py-2 px-3 text-slate-500">{[selectedItem.departamentoAnterior, selectedItem.provinciaAnterior, selectedItem.distritoAnterior].filter(Boolean).join(' / ') || '-'}</td><td className="py-2 px-3">{[selectedItem.departamentoNuevo, selectedItem.provinciaNuevo, selectedItem.distritoNuevo].filter(Boolean).join(' / ') || '-'}</td></tr>
                    <tr><td className="py-2 px-3 font-semibold">Dirección</td><td className="py-2 px-3 text-slate-500">{selectedItem.direccionAnterior || '-'}</td><td className="py-2 px-3">{selectedItem.direccionNuevo || '-'}</td></tr>
                  </tbody>
                </table>
              </div>

              {/* Bloque de Revisión Manual si está PENDIENTE */}
              {selectedItem.estadoRevision === 'PENDIENTE' && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-300 space-y-3">
                  <p className="font-bold text-amber-950">
                    Revisión Administrativa Requerida — Motivo: {selectedItem.motivoRevision}
                  </p>
                  <textarea
                    rows={2}
                    value={observacionRevision}
                    onChange={(e) => setObservacionRevision(e.target.value)}
                    placeholder="Observación administrativa (obligatoria para rechazar, opcional para aprobar)..."
                    className="w-full px-3 py-2 border border-amber-300 rounded-lg bg-white"
                  />
                  <div className="flex flex-wrap gap-2 justify-end">
                    <button
                      type="button"
                      disabled={procesandoRevision}
                      onClick={() => handleRechazarRevision(selectedItem.id)}
                      className="px-4 py-2 rounded-lg font-bold text-red-700 bg-white border border-red-300 hover:bg-red-50 disabled:opacity-50"
                    >
                      Rechazar Solicitud
                    </button>
                    <button
                      type="button"
                      disabled={procesandoRevision}
                      onClick={() => handleAprobarRevision(selectedItem.id)}
                      className="px-4 py-2 rounded-lg font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50"
                    >
                      {procesandoRevision ? 'Procesando...' : 'Aprobar y Sincronizar con Padrón'}
                    </button>
                  </div>
                </div>
              )}

              {/* Trazabilidad técnica & LPDP */}
              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-1 text-slate-600">
                <p><strong>Política LPDP aceptada:</strong> <span className="font-mono">{selectedItem.terminosVersion || '-'}</span> {selectedItem.terminosHash ? `(SHA-256: ${selectedItem.terminosHash.slice(0, 16)}...)` : ''}</p>
                <p><strong>Comunicaciones opcionales:</strong> {selectedItem.consienteComunicacionesOpcionales ? 'Sí autorizó' : 'No autorizó'} • <strong>OTP verificado:</strong> {selectedItem.otpVerificado ? 'Sí' : 'No'}</p>
                <p><strong>IP:</strong> <span className="font-mono">{selectedItem.ipAddress || 'unknown'}</span> • <strong>ID:</strong> <span className="font-mono">{selectedItem.id}</span></p>
              </div>

              {/* Historial inmutable completo del colegiado */}
              <div>
                <h4 className="font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Historial Completo Inmutable del Colegiado ({historialColegiado.length})
                </h4>
                {cargandoHistorialCol ? (
                  <p className="text-slate-500">Cargando historial...</p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {historialColegiado.map((h) => (
                      <div key={h.id} className="p-3 flex flex-wrap justify-between gap-2 bg-white">
                        <div>
                          <span className="font-semibold text-slate-900">{formatearFecha(h.createdAt)} {formatearHora(h.createdAt)}</span>
                          <span className="ml-2 text-slate-600">{h.emailNuevo} • {h.celularNuevo}</span>
                        </div>
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-slate-100 border">
                          {h.estadoRevision !== 'NO_REQUIERE' ? `REV: ${h.estadoRevision}` : h.estado}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-3 bg-slate-50 border-t flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                {selectedItem.bloqueado && esAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedItem;
                      setSelectedItem(null);
                      abrirModalDesbloqueo({
                        cip: target.cip,
                        nombres: target.nombres,
                        dni: target.dni,
                        descripcion: target.bloqueoInfo?.descripcion,
                        bloqueadoHasta: target.bloqueoInfo?.bloqueadoHasta,
                        tipo: target.bloqueoInfo?.tipo,
                      });
                    }}
                    className="px-3.5 py-2 rounded-lg text-xs font-bold text-white bg-[#DC2626] hover:bg-red-700 cursor-pointer"
                  >
                    Desbloquear CIP
                  </button>
                )}
                {puedeEditar && (
                  <button
                    type="button"
                    onClick={() => {
                      const cipTarget = selectedItem.cip;
                      setSelectedItem(null);
                      abrirDrawerEdicion(cipTarget);
                    }}
                    className="px-3.5 py-2 rounded-lg text-xs font-semibold text-white bg-slate-800 hover:bg-slate-900 cursor-pointer"
                  >
                    Editar Datos In-Situ
                  </button>
                )}
              </div>
              <button onClick={() => setSelectedItem(null)} className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-[#8f0404] hover:bg-[#730202] cursor-pointer">
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== MODAL CONFIRMACIÓN DESBLOQUEO IN-SITU ==================== */}
      {desbloqueoTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-w-lg w-full rounded-xl bg-white border border-[#E2E8F0] shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-[#8f0404] text-white flex items-center justify-between">
              <h3 className="font-bold text-sm sm:text-base">Confirmar desbloqueo de colegiado</h3>
              <button
                type="button"
                onClick={() => { if (!procesandoDesbloqueo) setDesbloqueoTarget(null); }}
                className="font-bold px-2 text-white cursor-pointer"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleConfirmarDesbloqueo} className="p-6 space-y-4 text-xs">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                <p>
                  <strong>Colegiado:</strong> {desbloqueoTarget.nombres || 'Consultado por CIP'}
                </p>
                <p className="font-mono">
                  <strong>CIP:</strong> {desbloqueoTarget.cip}
                  {desbloqueoTarget.dni ? ` • DNI: ${desbloqueoTarget.dni}` : ''}
                </p>
                {desbloqueoTarget.descripcion && (
                  <p className="text-[#DC2626] font-semibold">
                    <strong>Bloqueo activo:</strong> {desbloqueoTarget.descripcion}
                  </p>
                )}
                {desbloqueoTarget.bloqueadoHasta && (
                  <p className="text-slate-600">
                    <strong>Expira:</strong> {formatearFecha(desbloqueoTarget.bloqueadoHasta)} {formatearHora(desbloqueoTarget.bloqueadoHasta)}
                  </p>
                )}
              </div>

              {errorDesbloqueoModal && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[#DC2626] font-semibold">
                  ✕ {errorDesbloqueoModal}
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-800 mb-1.5">
                  Motivo del desbloqueo <span className="text-[#DC2626]">*</span>{' '}
                  <span className="font-normal text-slate-500">(mínimo 10 caracteres, queda registrado en auditoría)</span>
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  maxLength={300}
                  value={motivoDesbloqueo}
                  onChange={(e) => setMotivoDesbloqueo(e.target.value)}
                  placeholder="Ej. Colegiado verificó su identidad presencialmente en oficina con DNI original."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#8f0404]"
                />
                <div className="text-[11px] text-slate-500 mt-1 text-right">
                  {motivoDesbloqueo.trim().length} / 300 caracteres
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={liberarCooldownEnDesbloqueo}
                  onChange={(e) => setLiberarCooldownEnDesbloqueo(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#8f0404]"
                />
                <span className="text-amber-950 leading-snug">
                  <strong>Liberar también espera de edición (2 h / 24 h):</strong> marque esta opción si el colegiado necesita editar nuevamente sus datos de inmediato.
                </span>
              </label>

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={procesandoDesbloqueo}
                  onClick={() => setDesbloqueoTarget(null)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={procesandoDesbloqueo}
                  className="px-5 py-2 rounded-lg text-xs font-bold text-white bg-[#DC2626] hover:bg-red-700 cursor-pointer disabled:opacity-60"
                >
                  {procesandoDesbloqueo ? 'Desbloqueando...' : 'Confirmar desbloqueo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== DRAWER LATERAL DE EDICIÓN IN-SITU ==================== */}
      {edicionAbierta && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/55">
          <div className="w-full max-w-xl bg-white h-full shadow-2xl border-l border-[#E2E8F0] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-[#8f0404] text-white flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base">Editar Datos del Colegiado</h3>
                <p className="text-xs text-red-100">
                  Edición in-situ sincronizada con el padrón institucional y auditada
                </p>
              </div>
              <button
                type="button"
                onClick={() => { if (!guardandoEdicion) { setEdicionAbierta(false); setConfirmarEdicionVisible(false); } }}
                className="font-bold px-2 py-1 text-white hover:bg-white/15 rounded cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 text-xs space-y-5">
              {cargandoEdicion ? (
                <div className="py-12 text-center text-slate-500">Cargando ficha del colegiado...</div>
              ) : !fichaEdicion ? (
                <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-[#DC2626] font-semibold">
                  ✕ {errorEdicionDrawer || 'No se pudo cargar la ficha del colegiado.'}
                </div>
              ) : (
                <>
                  {/* Identidad en solo lectura + estado de bloqueo */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-sm text-slate-900">{fichaEdicion.colegiado.nombreCompleto}</p>
                        <p className="text-[11px] text-slate-600">{fichaEdicion.colegiado.especialidad || 'Ingeniería'}</p>
                      </div>
                      {fichaEdicion.bloqueado ? (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-[#DC2626] border border-red-300">
                          BLOQUEADO
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-[#16A34A] border border-emerald-200">
                          DESBLOQUEADO
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-3 font-mono text-[11px] text-slate-700 pt-1 border-t border-slate-200">
                      <span><strong>CIP:</strong> {fichaEdicion.colegiado.cip}</span>
                      <span><strong>DNI:</strong> {fichaEdicion.colegiado.dni}</span>
                      <span><strong>Condición:</strong> {fichaEdicion.colegiado.estadoColegiatura}</span>
                    </div>
                    {fichaEdicion.bloqueado && fichaEdicion.bloqueoInfo && (
                      <div className="p-2.5 rounded bg-red-50 border border-red-200 text-[#DC2626] flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <strong>Bloqueo activo:</strong> {fichaEdicion.bloqueoInfo.descripcion}
                        </span>
                        {esAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setEdicionAbierta(false);
                              abrirModalDesbloqueo({
                                cip: fichaEdicion.colegiado.cip,
                                nombres: fichaEdicion.colegiado.nombreCompleto,
                                dni: fichaEdicion.colegiado.dni,
                                descripcion: fichaEdicion.bloqueoInfo?.descripcion,
                                bloqueadoHasta: fichaEdicion.bloqueoInfo?.bloqueadoHasta,
                                tipo: fichaEdicion.bloqueoInfo?.tipo,
                              });
                            }}
                            className="px-2.5 py-1 rounded text-[11px] font-bold bg-[#DC2626] text-white hover:bg-red-700 cursor-pointer"
                          >
                            Solo Desbloquear
                          </button>
                        )}
                      </div>
                    )}
                    {fichaEdicion.esFallecido && (
                      <div className="p-2.5 rounded bg-red-100 border border-red-300 text-red-900 font-bold">
                        No es posible editar ni desbloquear a un colegiado registrado con estado FALLECIDO.
                      </div>
                    )}
                  </div>

                  {errorEdicionDrawer && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-[#DC2626] font-semibold">
                      ✕ {errorEdicionDrawer}
                    </div>
                  )}

                  {!confirmarEdicionVisible ? (
                    <form id="form-edicion-admin" onSubmit={handlePreGuardarEdicion} className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            Correo electrónico <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="email"
                            required
                            disabled={fichaEdicion.esFallecido}
                            value={formEdit.email}
                            onChange={(e) => setFormEdit({ ...formEdit, email: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            Teléfono celular <span className="text-[#DC2626]">*</span>
                          </label>
                          <input
                            type="text"
                            required
                            disabled={fichaEdicion.esFallecido}
                            value={formEdit.celular}
                            onChange={(e) => setFormEdit({ ...formEdit, celular: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono bg-white disabled:bg-slate-100"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Departamento</label>
                          <select
                            disabled={fichaEdicion.esFallecido}
                            value={departamentos.find((d) => d.toUpperCase() === formEdit.departamento.toUpperCase()) || formEdit.departamento}
                            onChange={(e) => setFormEdit({ ...formEdit, departamento: e.target.value, provincia: '', distrito: '' })}
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          >
                            <option value="">-- Sin especificar --</option>
                            {departamentos.map((d) => <option key={d} value={d}>{d}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Provincia</label>
                          <select
                            disabled={fichaEdicion.esFallecido || !formEdit.departamento}
                            value={provinciasEdit.find((p) => p.toUpperCase() === formEdit.provincia.toUpperCase()) || formEdit.provincia}
                            onChange={(e) => setFormEdit({ ...formEdit, provincia: e.target.value, distrito: '' })}
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          >
                            <option value="">-- Sin especificar --</option>
                            {provinciasEdit.map((p) => <option key={p} value={p}>{p}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Distrito</label>
                          <select
                            disabled={fichaEdicion.esFallecido || !formEdit.provincia}
                            value={distritosEdit.find((d) => d.toUpperCase() === formEdit.distrito.toUpperCase()) || formEdit.distrito}
                            onChange={(e) => setFormEdit({ ...formEdit, distrito: e.target.value })}
                            className="w-full px-2.5 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          >
                            <option value="">-- Sin especificar --</option>
                            {distritosEdit.map((d) => <option key={d} value={d}>{d}</option>)}
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Dirección domiciliaria</label>
                        <input
                          type="text"
                          maxLength={200}
                          disabled={fichaEdicion.esFallecido}
                          value={formEdit.direccion}
                          onChange={(e) => setFormEdit({ ...formEdit, direccion: e.target.value })}
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Referencia domiciliaria</label>
                          <input
                            type="text"
                            maxLength={200}
                            disabled={fichaEdicion.esFallecido}
                            value={formEdit.referencia}
                            onChange={(e) => setFormEdit({ ...formEdit, referencia: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Estado civil</label>
                          <select
                            disabled={fichaEdicion.esFallecido}
                            value={formEdit.estadoCivil}
                            onChange={(e) => setFormEdit({ ...formEdit, estadoCivil: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          >
                            <option value="">-- Sin especificar --</option>
                            {(estadosCiviles.length > 0
                              ? estadosCiviles
                              : [
                                  { codigo: '1', nombre: 'Soltero(a)' },
                                  { codigo: '2', nombre: 'Casado(a)' },
                                  { codigo: '3', nombre: 'Viudo(a)' },
                                  { codigo: '4', nombre: 'Divorciado(a)' },
                                  { codigo: '5', nombre: 'Conviviente' },
                                ]
                            ).map((ec) => (
                              <option key={ec.codigo} value={ec.nombre}>{ec.nombre}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-2 border-t border-slate-200">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            Fecha de nacimiento {!esAdmin && <span className="font-normal text-slate-400">(solo Admin)</span>}
                          </label>
                          <input
                            type="date"
                            disabled={fichaEdicion.esFallecido || !esAdmin}
                            value={formEdit.fechaNacimiento}
                            onChange={(e) => setFormEdit({ ...formEdit, fechaNacimiento: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">
                            Sexo {!esAdmin && <span className="font-normal text-slate-400">(solo Admin)</span>}
                          </label>
                          <select
                            disabled={fichaEdicion.esFallecido || !esAdmin}
                            value={formEdit.sexo}
                            onChange={(e) => setFormEdit({ ...formEdit, sexo: e.target.value })}
                            className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                          >
                            <option value="">-- Seleccionar --</option>
                            <option value="M">Masculino</option>
                            <option value="F">Femenino</option>
                          </select>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200">
                        <label className="block font-bold text-slate-800 mb-1">
                          Motivo de la modificación <span className="text-[#DC2626]">*</span>{' '}
                          <span className="font-normal text-slate-500">(mín. 10 caracteres, auditoría)</span>
                        </label>
                        <textarea
                          rows={2}
                          required
                          minLength={10}
                          maxLength={300}
                          disabled={fichaEdicion.esFallecido}
                          value={formEdit.motivo}
                          onChange={(e) => setFormEdit({ ...formEdit, motivo: e.target.value })}
                          placeholder="Ej. Actualización de correo solicitada presencialmente con DNI por pérdida de acceso."
                          className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white disabled:bg-slate-100"
                        />
                      </div>

                      <div className="space-y-2">
                        {fichaEdicion.bloqueado && esAdmin && (
                          <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-amber-50 border border-amber-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={formEdit.desbloquearAlGuardar}
                              onChange={(e) => setFormEdit({ ...formEdit, desbloquearAlGuardar: e.target.checked })}
                              className="mt-0.5 w-4 h-4 accent-[#8f0404]"
                            />
                            <span className="text-amber-950 font-semibold">
                              Desbloquear también al colegiado al guardar los cambios
                            </span>
                          </label>
                        )}
                        <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={formEdit.notificarCorreo}
                            onChange={(e) => setFormEdit({ ...formEdit, notificarCorreo: e.target.checked })}
                            className="mt-0.5 w-4 h-4 accent-[#8f0404]"
                          />
                          <span className="text-slate-700">
                            Enviar notificación de cambios por correo electrónico al colegiado
                          </span>
                        </label>
                      </div>
                    </form>
                  ) : (
                    /* Confirmación Antes vs. Después dentro del mismo Drawer */
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950">
                        <p className="font-bold text-sm">Confirmar cambios antes de guardar</p>
                        <p className="mt-0.5">
                          Revise el resumen de modificaciones que se sincronizarán en el padrón oficial y quedarán auditadas.
                        </p>
                      </div>

                      <div className="border border-slate-200 rounded-lg overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                              <th className="py-2 px-3 font-bold">Dato</th>
                              <th className="py-2 px-3 font-bold">Valor anterior</th>
                              <th className="py-2 px-3 font-bold">Valor actual</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {cambiosEdicionPreview.length === 0 ? (
                              <tr>
                                <td colSpan={3} className="py-3 px-3 text-slate-500 text-center">
                                  Sin cambios en campos (solo desbloqueo administrativo).
                                </td>
                              </tr>
                            ) : (
                              cambiosEdicionPreview.map((c) => (
                                <tr key={c.campo}>
                                  <td className="py-2 px-3 font-semibold text-slate-900">{c.campo}</td>
                                  <td className="py-2 px-3 text-slate-500 break-all">{c.anterior}</td>
                                  <td className="py-2 px-3 font-bold text-[#16A34A] break-all">{c.nuevo}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>

                      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                        <p><strong>Motivo registrado:</strong> {formEdit.motivo.trim()}</p>
                        {formEdit.desbloquearAlGuardar && esAdmin && (
                          <p className="text-[#16A34A] font-semibold">✓ Se levantará el bloqueo activo al guardar.</p>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {fichaEdicion && !fichaEdicion.esFallecido && (
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
                {!confirmarEdicionVisible ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setEdicionAbierta(false)}
                      className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      form="form-edicion-admin"
                      className="px-5 py-2 rounded-lg text-xs font-bold text-white bg-[#8f0404] hover:bg-[#730202] cursor-pointer"
                    >
                      Revisar y Guardar Cambios →
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={guardandoEdicion}
                      onClick={() => setConfirmarEdicionVisible(false)}
                      className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                    >
                      Volver a editar
                    </button>
                    <button
                      type="button"
                      disabled={guardandoEdicion}
                      onClick={handleConfirmarGuardarEdicion}
                      className="px-5 py-2 rounded-lg text-xs font-bold text-white bg-[#16A34A] hover:bg-emerald-700 cursor-pointer disabled:opacity-60"
                    >
                      {guardandoEdicion ? 'Guardando...' : 'Confirmar y Guardar'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
