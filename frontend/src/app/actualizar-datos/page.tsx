'use client';

import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Image from 'next/image';
import api from '@/lib/api';
import {
  validarEmail,
  validarCelular,
  validarFechas,
  detectarSexoPorNombre,
  normalizarEstadoCivil,
} from '@/lib/validadores-actualizacion';

interface ColegiadoData {
  colegiadoId: string;
  cip: string;
  dni: string;
  tipoDocumento?: string;
  tipoDocumentoNombre?: string;
  esVitalicio?: boolean;
  tipoAsociado?: string;
  nombres: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  nombreCompleto: string;
  especialidad: string;
  estadoColegiatura: string;
  habilitado: boolean;
  fechaUltimoPago: string | null;
  fechaHabilitado: string | null;
  fechaIngreso: string | null;
  email: string;
  celular: string;
  fechaNacimiento: string;
  sexo: string;
  direccion: string;
  departamento: string;
  provincia: string;
  distrito: string;
  referencia: string;
  estadoCivil: string;
  estadoCivilCodigo: string;
  tieneActualizacionPrevia: boolean;
  ultimaActualizacionFecha: string | null;
}

interface PreguntaSeguridadPublica {
  id: number;
  enunciado: string;
  opciones: string[];
  ronda?: 1 | 2;
  preguntaEnRonda?: number;
  totalEnRonda?: number;
}

interface PoliticaPrivacidad {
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
}

type PasoVerificacion = 'IDENTIFICACION' | 'CONFIRMAR_CORREO' | 'CODIGO_CORREO' | 'PREGUNTAS' | 'FORM' | 'OTP_CAMBIO';

interface PaisTelefono {
  codigo: string;
  pais: string;
  iso: string;
  bandera: string;
}

const PAISES_TELEFONO: PaisTelefono[] = [
  { codigo: '+51', pais: 'Perú', iso: 'PE', bandera: '🇵🇪' },
  { codigo: '+54', pais: 'Argentina', iso: 'AR', bandera: '🇦🇷' },
  { codigo: '+591', pais: 'Bolivia', iso: 'BO', bandera: '🇧🇴' },
  { codigo: '+55', pais: 'Brasil', iso: 'BR', bandera: '🇧🇷' },
  { codigo: '+56', pais: 'Chile', iso: 'CL', bandera: '🇨🇱' },
  { codigo: '+57', pais: 'Colombia', iso: 'CO', bandera: '🇨🇴' },
  { codigo: '+593', pais: 'Ecuador', iso: 'EC', bandera: '🇪🇨' },
  { codigo: '+595', pais: 'Paraguay', iso: 'PY', bandera: '🇵🇾' },
  { codigo: '+598', pais: 'Uruguay', iso: 'UY', bandera: '🇺🇾' },
  { codigo: '+58', pais: 'Venezuela', iso: 'VE', bandera: '🇻🇪' },
  { codigo: '+1', pais: 'Estados Unidos / Canadá', iso: 'US', bandera: '🇺🇸' },
  { codigo: '+52', pais: 'México', iso: 'MX', bandera: '🇲🇽' },
  { codigo: '+34', pais: 'España', iso: 'ES', bandera: '🇪🇸' },
  { codigo: '+39', pais: 'Italia', iso: 'IT', bandera: '🇮🇹' },
  { codigo: '+33', pais: 'Francia', iso: 'FR', bandera: '🇫🇷' },
  { codigo: '+49', pais: 'Alemania', iso: 'DE', bandera: '🇩🇪' },
  { codigo: '+44', pais: 'Reino Unido', iso: 'GB', bandera: '🇬🇧' },
];

function parsearTelefono(raw: string | null | undefined): { codigoPais: string; numero: string } {
  if (!raw) return { codigoPais: '+51', numero: '' };
  const str = raw.trim();
  if (str.startsWith('+')) {
    const ordenados = [...PAISES_TELEFONO].sort((a, b) => b.codigo.length - a.codigo.length);
    const match = ordenados.find((p) => str.startsWith(p.codigo));
    if (match) {
      const resto = str.slice(match.codigo.length).replace(/[^\d]/g, '');
      return { codigoPais: match.codigo, numero: resto };
    }
  }
  const soloNum = str.replace(/[^\d]/g, '');
  if (soloNum.startsWith('51') && soloNum.length === 11 && soloNum.slice(2).startsWith('9')) {
    return { codigoPais: '+51', numero: soloNum.slice(2) };
  }
  return { codigoPais: '+51', numero: soloNum };
}

function normalizarCelularComparable(codigoPais: string, numero: string): string {
  const raw = `${codigoPais}${numero}`.replace(/\D/g, '');
  if (raw.startsWith('51') && raw.length === 11 && raw.slice(2).startsWith('9')) {
    return raw.slice(2);
  }
  return raw;
}

function formatearFechaDisplay(f: string | null | undefined): string {
  if (!f) return 'No registrada';
  const parte = f.slice(0, 10);
  const match = parte.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return parte;
}

const LINEAS_MANDATO = [
  {
    tipo: 'titulo',
    texto: 'Actualización Segura de Datos del Colegiado',
  },
  {
    tipo: 'intro',
    texto:
      'Su acceso está protegido por doble capa de seguridad verificada íntegramente en el servidor del Colegio de Ingenieros del Perú - Consejo Departamental Cusco:',
  },
  {
    tipo: 'item',
    tag: '1. Identificación + CAPTCHA de Servidor',
    texto: 'Ingrese su número de CIP, DNI y el código CAPTCHA generado y validado directamente por el servidor.',
  },
  {
    tipo: 'item',
    tag: '2. Código de Verificación de 5 Minutos',
    texto: 'Verá su correo registrado enmascarado y podrá solicitar el envío de un código de 6 dígitos válido por 5 minutos.',
  },
  {
    tipo: 'item',
    tag: '3. Segunda Capa: Dos Rondas de Preguntas Privadas',
    texto: 'Deberá responder dos rondas consecutivas de preguntas aleatorias sin repetición. El sistema validará cada respuesta en silencio; si acumula 3 fallos consecutivos se reinicia al inicio y los fallos posteriores aplican esperas progresivas (5 min, 10 min, 30 min y 24 h).',
  },
  {
    tipo: 'item',
    tag: '4. Protección de Datos (Ley N.º 29733)',
    texto: 'Información transparente de finalidades, consentimiento granular y canales gratuitos ARCO.',
  },
];

export default function ActualizarDatosPage() {
  const [paso, setPaso] = useState<PasoVerificacion>('IDENTIFICACION');

  // Paso 1: Identificación con CIP + DNI + CAPTCHA generado en servidor
  const [cipIngreso, setCipIngreso] = useState('');
  const [dniIngreso, setDniIngreso] = useState('');
  const [captchaId, setCaptchaId] = useState('');
  const [captchaSvg, setCaptchaSvg] = useState('');
  const [captchaInput, setCaptchaInput] = useState('');
  const [cargandoCaptcha, setCargandoCaptcha] = useState(false);
  const [errorCaptcha, setErrorCaptcha] = useState('');
  const [identificando, setIdentificando] = useState(false);
  const [errorIngreso, setErrorIngreso] = useState('');

  // Sesión segura emitida por el backend + Paso 2 (Correo enmascarado y envío OTP)
  const [sessionToken, setSessionToken] = useState('');
  const [correoRegistradoEnmascarado, setCorreoRegistradoEnmascarado] = useState('');
  const [enviandoCodigoAuth, setEnviandoCodigoAuth] = useState(false);
  const [errorEnvioCodigo, setErrorEnvioCodigo] = useState('');
  const [cooldownEnvioAuth, setCooldownEnvioAuth] = useState(0);
  const [mensajeGenericoEnvio, setMensajeGenericoEnvio] = useState('');

  // Paso 2: Validación de código de 6 dígitos (5 minutos estrictos)
  const [codigoAuth, setCodigoAuth] = useState('');
  const [segundosCodigoAuth, setSegundosCodigoAuth] = useState(300);
  const [authOtpSimulado, setAuthOtpSimulado] = useState(false);
  const [validandoCodigoAuth, setValidandoCodigoAuth] = useState(false);
  const [errorCodigoAuth, setErrorCodigoAuth] = useState('');

  // Paso 3: Preguntas de seguridad UNA POR UNA en dos rondas consecutivas (en servidor)
  const [preguntaActualObj, setPreguntaActualObj] = useState<PreguntaSeguridadPublica | null>(null);
  const [preguntaActualNum, setPreguntaActualNum] = useState(1);
  const [totalPreguntas, setTotalPreguntas] = useState(4);
  const [rondaActual, setRondaActual] = useState<number>(1);
  const [totalRondas, setTotalRondas] = useState<number>(2);
  const [preguntaEnRonda, setPreguntaEnRonda] = useState<number>(1);
  const [totalEnRonda, setTotalEnRonda] = useState<number>(2);
  const [avisoCambioRonda, setAvisoCambioRonda] = useState(false);
  const [respuestaSeleccionada, setRespuestaSeleccionada] = useState('');
  const [enviandoPregunta, setEnviandoPregunta] = useState(false);
  const [errorPregunta, setErrorPregunta] = useState('');

  // Paso 4: Datos recuperados (recién entregados tras superar TODAS las preguntas)
  const [colegiado, setColegiado] = useState<ColegiadoData | null>(null);
  const [tieneCorreoPrevio, setTieneCorreoPrevio] = useState(false);
  const [emailAnteriorEnmascarado, setEmailAnteriorEnmascarado] = useState('');
  const [sinAccesoCorreoAnterior, setSinAccesoCorreoAnterior] = useState(false);

  // Catálogos y Cláusula Informativa (Ley N.º 29733)
  const [ubigeos, setUbigeos] = useState<any[]>([]);
  const [departamentos, setDepartamentos] = useState<string[]>([]);
  const [estadosCiviles, setEstadosCiviles] = useState<{ codigo: string; nombre: string }[]>([]);
  const [politicaPrivacidad, setPoliticaPrivacidad] = useState<PoliticaPrivacidad | null>(null);
  const [showPoliticaModal, setShowPoliticaModal] = useState(false);

  // Formulario de edición
  const [email, setEmail] = useState('');
  const [codigoPaisCelular, setCodigoPaisCelular] = useState<string>('+51');
  const [celular, setCelular] = useState('');
  const [fechaNacimiento, setFechaNacimiento] = useState('');
  const [sexo, setSexo] = useState('');
  const [direccion, setDireccion] = useState('');
  const [departamento, setDepartamento] = useState('');
  const [provincia, setProvincia] = useState('');
  const [distrito, setDistrito] = useState('');
  const [referencia, setReferencia] = useState('');
  const [estadoCivil, setEstadoCivil] = useState('');

  // Consentimientos separados (Ley N.º 29733)
  const [aceptoTerminos, setAceptoTerminos] = useState(false);
  const [consienteComunicacionesOpcionales, setConsienteComunicacionesOpcionales] = useState(false);

  // Paso 5: OTP adicional para cambios críticos de contacto dentro del formulario
  const [codigoOtpCambio, setCodigoOtpCambio] = useState('');
  const [otpDestinoEnmascarado, setOtpDestinoEnmascarado] = useState('');
  const [otpEnviadoACorreoAnterior, setOtpEnviadoACorreoAnterior] = useState(false);
  const [otpCambioSimulado, setOtpCambioSimulado] = useState(false);
  const [otpCooldownReenvio, setOtpCooldownReenvio] = useState(0);
  const [errorOtpCambio, setErrorOtpCambio] = useState('');
  const [confirmandoOtpCambio, setConfirmandoOtpCambio] = useState(false);
  const [reenviandoOtpCambio, setReenviandoOtpCambio] = useState(false);

  // Modales y estado de guardado
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showTimeoutModal, setShowTimeoutModal] = useState(false);
  const [reinicioPendiente, setReinicioPendiente] = useState<{ mensaje: string; segundos: number } | null>(null);
  const [resumenExito, setResumenExito] = useState<any | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState('');

  // Validaciones en tiempo real
  const [erroresValidacionCentral, setErroresValidacionCentral] = useState<string[]>([]);
  const [errorEmail, setErrorEmail] = useState('');
  const [sugerenciaEmail, setSugerenciaEmail] = useState('');
  const [errorCelular, setErrorCelular] = useState('');
  const [errorFechas, setErrorFechas] = useState('');
  const [infoSexo, setInfoSexo] = useState('');
  const centroErroresRef = useRef<HTMLDivElement>(null);

  // Temporizador de edición (180s)
  const TIEMPO_LIMITE_EDICION_SEGUNDOS = 180;
  const [segundosRestantes, setSegundosRestantes] = useState(TIEMPO_LIMITE_EDICION_SEGUNDOS);

  const cargarCaptchaServidor = useCallback(async () => {
    setCargandoCaptcha(true);
    setErrorCaptcha('');
    try {
      const res = await api.get('/actualizacion-datos/captcha', {
        params: { _t: Date.now() },
      });
      const id = res.data?.captchaId || '';
      const svg = res.data?.svgDataUri || '';
      if (!id || !svg) {
        throw new Error('Respuesta incompleta de CAPTCHA');
      }
      setCaptchaId(id);
      setCaptchaSvg(svg);
      setCaptchaInput('');
    } catch (err: any) {
      const status = err?.response?.status;
      if (status === 429) {
        setErrorCaptcha('Demasiadas recargas del código de seguridad. Espere unos segundos e intente nuevamente.');
      } else {
        setErrorCaptcha('No se pudo cargar el código de seguridad del servidor. Haga clic en Refrescar.');
      }
    } finally {
      setCargandoCaptcha(false);
    }
  }, []);

  useEffect(() => {
    setCipIngreso('');
    setDniIngreso('');
    setCaptchaInput('');
    cargarCaptchaServidor();

    api
      .get('/actualizacion-datos/politica-privacidad')
      .then((res) => {
        if (res.data) setPoliticaPrivacidad(res.data);
      })
      .catch(() => {});

    api
      .get('/actualizacion-datos/catalogos')
      .then((res) => {
        const uList = res.data?.ubigeos || [];
        setUbigeos(uList);
        const deps = (
          Array.from(new Set(uList.map((u: any) => u.departamento))).filter(Boolean) as string[]
        ).sort();
        setDepartamentos(deps);
        if (res.data?.estadosCiviles) setEstadosCiviles(res.data.estadosCiviles);
      })
      .catch(() => {});
  }, [cargarCaptchaServidor]);

  // Cuenta regresiva estricta de 5 minutos para código de ingreso
  useEffect(() => {
    if (paso !== 'CODIGO_CORREO') return;
    if (segundosCodigoAuth <= 0) return;
    const t = setInterval(() => {
      setSegundosCodigoAuth((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [paso, segundosCodigoAuth]);

  // Cuenta regresiva de 180s para edición
  useEffect(() => {
    if (paso !== 'FORM' || showSuccessModal) return;
    const interval = setInterval(() => {
      setSegundosRestantes((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setShowConfirmModal(false);
          setShowTimeoutModal(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [paso, showSuccessModal]);

  // Cooldown reenvío OTP de acceso
  useEffect(() => {
    if (cooldownEnvioAuth <= 0) return;
    const t = setInterval(() => {
      setCooldownEnvioAuth((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownEnvioAuth]);

  // Cooldown reenvío OTP de cambio
  useEffect(() => {
    if (otpCooldownReenvio <= 0) return;
    const t = setInterval(() => {
      setOtpCooldownReenvio((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [otpCooldownReenvio]);

  // Cuenta regresiva controlada dentro de /actualizar-datos antes de volver a cargar Paso 1 (CIP + DNI)
  useEffect(() => {
    if (!reinicioPendiente) return;
    if (reinicioPendiente.segundos <= 0) {
      const msg = reinicioPendiente.mensaje;
      setReinicioPendiente(null);
      handleReiniciar(msg);
      return;
    }
    const t = setTimeout(() => {
      setReinicioPendiente((prev) => (prev ? { ...prev, segundos: prev.segundos - 1 } : null));
    }, 1000);
    return () => clearTimeout(t);
  }, [reinicioPendiente]);

  const programarReinicioConEspera = (mensaje: string, segundos = 4) => {
    setReinicioPendiente({ mensaje, segundos });
  };

  const provincias = useMemo(() => {
    if (!departamento || ubigeos.length === 0) return [];
    return (
      Array.from(
        new Set(
          ubigeos
            .filter((u: any) => u.departamento?.toUpperCase() === departamento.toUpperCase())
            .map((u: any) => u.provincia),
        ),
      ).filter(Boolean) as string[]
    ).sort();
  }, [departamento, ubigeos]);

  const distritos = useMemo(() => {
    if (!departamento || !provincia || ubigeos.length === 0) return [];
    return (
      Array.from(
        new Set(
          ubigeos
            .filter(
              (u: any) =>
                u.departamento?.toUpperCase() === departamento.toUpperCase() &&
                u.provincia?.toUpperCase() === provincia.toUpperCase(),
            )
            .map((u: any) => u.distrito),
        ),
      ).filter(Boolean) as string[]
    ).sort();
  }, [departamento, provincia, ubigeos]);

  const cambioFiliacionDetectado = useMemo(() => {
    if (!colegiado) return false;
    const fNacOrig = (colegiado.fechaNacimiento || '').slice(0, 10);
    const cambioFN = Boolean(fNacOrig) && Boolean(fechaNacimiento) && fechaNacimiento.slice(0, 10) !== fNacOrig;
    const sexoOrig = String(colegiado.sexo || '').trim();
    const cambioSx = Boolean(sexoOrig) && Boolean(sexo) && sexo !== sexoOrig;
    return cambioFN || cambioSx;
  }, [colegiado, fechaNacimiento, sexo]);

  const cambioCorreoDetectado = useMemo(() => {
    if (!colegiado) return false;
    const emailOrig = (colegiado.email || '').trim().toLowerCase();
    const emailAct = email.trim().toLowerCase();
    return Boolean(emailAct) && emailAct !== emailOrig;
  }, [colegiado, email]);

  const cambioContactoDetectado = useMemo(() => {
    if (!colegiado) return false;
    const emailOrig = (colegiado.email || '').trim().toLowerCase();
    const emailAct = email.trim().toLowerCase();
    const celOrig = normalizarCelularComparable('', colegiado.celular || '');
    const celAct = normalizarCelularComparable(codigoPaisCelular, celular);
    return emailAct !== emailOrig || celAct !== celOrig;
  }, [colegiado, email, codigoPaisCelular, celular]);

  const resumenComparativo = useMemo(() => {
    if (!colegiado) return [];
    const formatearSexoLabel = (val: string | null | undefined) => {
      const s = String(val || '').trim().toUpperCase();
      if (s === 'M') return 'Masculino';
      if (s === 'F') return 'Femenino';
      return s || 'Sin registro';
    };
    const limpiar = (v: string | null | undefined) => {
      const s = String(v || '').trim();
      return s || 'Sin registro';
    };

    const emailOrig = (colegiado.email || '').trim().toLowerCase();
    const emailAct = email.trim().toLowerCase();
    const celOrigRaw = String(colegiado.celular || '').trim();
    const celActRaw = `${codigoPaisCelular} ${celular.trim()}`.trim();
    const celModificado =
      normalizarCelularComparable('', celOrigRaw) !== normalizarCelularComparable(codigoPaisCelular, celular);
    const fnOrig = (colegiado.fechaNacimiento || '').slice(0, 10);
    const fnAct = (fechaNacimiento || '').slice(0, 10);
    const estCivilOrig = normalizarEstadoCivil(colegiado.estadoCivil, colegiado.estadoCivilCodigo) || colegiado.estadoCivil || '';
    const estCivilAct = normalizarEstadoCivil(estadoCivil) || estadoCivil || '';

    const filas = [
      {
        campo: 'Correo electrónico',
        anterior: limpiar(emailOrig),
        nuevo: limpiar(emailAct),
        modificado: emailOrig !== emailAct,
      },
      {
        campo: 'Teléfono celular',
        anterior: limpiar(celOrigRaw),
        nuevo: limpiar(celActRaw),
        modificado: celModificado,
      },
      {
        campo: 'Dirección domiciliaria',
        anterior: limpiar(colegiado.direccion),
        nuevo: limpiar(direccion),
        modificado: limpiar(colegiado.direccion).toLowerCase() !== limpiar(direccion).toLowerCase(),
      },
      {
        campo: 'Referencia domiciliaria',
        anterior: limpiar(colegiado.referencia),
        nuevo: limpiar(referencia),
        modificado: limpiar(colegiado.referencia).toLowerCase() !== limpiar(referencia).toLowerCase(),
      },
      {
        campo: 'Departamento',
        anterior: limpiar(colegiado.departamento),
        nuevo: limpiar(departamento),
        modificado: limpiar(colegiado.departamento).toLowerCase() !== limpiar(departamento).toLowerCase(),
      },
      {
        campo: 'Provincia',
        anterior: limpiar(colegiado.provincia),
        nuevo: limpiar(provincia),
        modificado: limpiar(colegiado.provincia).toLowerCase() !== limpiar(provincia).toLowerCase(),
      },
      {
        campo: 'Distrito',
        anterior: limpiar(colegiado.distrito),
        nuevo: limpiar(distrito),
        modificado: limpiar(colegiado.distrito).toLowerCase() !== limpiar(distrito).toLowerCase(),
      },
      {
        campo: 'Fecha de nacimiento',
        anterior: fnOrig ? formatearFechaDisplay(fnOrig) : 'Sin registro',
        nuevo: fnAct ? formatearFechaDisplay(fnAct) : 'Sin registro',
        modificado: fnOrig !== fnAct,
      },
      {
        campo: 'Sexo',
        anterior: formatearSexoLabel(colegiado.sexo),
        nuevo: formatearSexoLabel(sexo),
        modificado: String(colegiado.sexo || '').trim().toUpperCase() !== String(sexo || '').trim().toUpperCase(),
      },
      {
        campo: 'Estado civil',
        anterior: limpiar(estCivilOrig),
        nuevo: limpiar(estCivilAct),
        modificado: limpiar(estCivilOrig).toLowerCase() !== limpiar(estCivilAct).toLowerCase(),
      },
    ];

    return filas;
  }, [
    colegiado,
    email,
    codigoPaisCelular,
    celular,
    direccion,
    referencia,
    departamento,
    provincia,
    distrito,
    fechaNacimiento,
    sexo,
    estadoCivil,
  ]);

  const estadoProcesamiento = useMemo(() => {
    if (identificando) {
      return { activo: true, titulo: 'Procesando...', detalle: 'Verificando su identidad en el servidor.' };
    }
    if (enviandoCodigoAuth) {
      return {
        activo: true,
        titulo: 'Procesando...',
        detalle: 'Enviando código de verificación de 6 dígitos a su correo registrado.',
      };
    }
    if (validandoCodigoAuth) {
      return { activo: true, titulo: 'Procesando...', detalle: 'Validando el código de verificación ingresado.' };
    }
    if (enviandoPregunta) {
      return {
        activo: true,
        titulo: 'Validando respuesta...',
        detalle: 'Por favor espere mientras verificamos su respuesta de seguridad.',
      };
    }
    if (guardando) {
      return { activo: true, titulo: 'Procesando...', detalle: 'Guardando y verificando la actualización de sus datos.' };
    }
    if (confirmandoOtpCambio) {
      return { activo: true, titulo: 'Procesando...', detalle: 'Confirmando el código OTP y aplicando sus cambios.' };
    }
    if (reenviandoOtpCambio) {
      return { activo: true, titulo: 'Procesando...', detalle: 'Reenviando un nuevo código OTP a su correo.' };
    }
    return { activo: false, titulo: '', detalle: '' };
  }, [
    identificando,
    enviandoCodigoAuth,
    validandoCodigoAuth,
    enviandoPregunta,
    guardando,
    confirmandoOtpCambio,
    reenviandoOtpCambio,
  ]);

  const formatearTiempo = (seg: number) => {
    const m = Math.floor(seg / 60);
    const s = seg % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // ============================================================================
  // PASO 1: IDENTIFICACIÓN CON CIP + DNI + CAPTCHA DE SERVIDOR
  // ============================================================================
  const handleIdentificar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (estadoProcesamiento.activo) return;
    setErrorIngreso('');
    setErrorCaptcha('');

    const cipLimpio = cipIngreso.replace(/\D/g, '').trim();
    const dniLimpio = dniIngreso.replace(/\D/g, '').trim();
    const captchaLimpio = captchaInput.trim().toUpperCase();

    if (!/^\d{3,10}$/.test(cipLimpio)) {
      setErrorIngreso('Ingrese un número de CIP válido (entre 3 y 10 dígitos).');
      return;
    }
    if (!/^\d{8}$/.test(dniLimpio)) {
      setErrorIngreso('Ingrese un número de DNI válido de 8 dígitos.');
      return;
    }
    if (!captchaId || !captchaLimpio) {
      setErrorCaptcha('Ingrese el código de seguridad de 5 caracteres.');
      return;
    }

    setIdentificando(true);
    try {
      const res = await api.post('/actualizacion-datos/auth/identificar', {
        cip: cipLimpio,
        dni: dniLimpio,
        captchaId,
        captchaCode: captchaLimpio,
      });

      const data = res.data;
      setSessionToken(data.sessionToken || '');
      setCorreoRegistradoEnmascarado(data.correoEnmascarado || '');
      setErrorEnvioCodigo('');
      setCodigoAuth('');
      setErrorCodigoAuth('');
      setCooldownEnvioAuth(0);
      setPaso('CONFIRMAR_CORREO');
    } catch (err: any) {
      const errData = err.response?.data;
      const status = err.response?.status;
      const msgRaw = String(errData?.message || errData?.error || err.message || '');

      // Regla estricta: ante cualquier error en identificación, limpiar CIP, DNI y CAPTCHA automáticamente
      setCipIngreso('');
      setDniIngreso('');
      setCaptchaInput('');

      if (status === 429) {
        setErrorIngreso('Demasiadas solicitudes en poco tiempo. Espere un minuto e intente nuevamente.');
        cargarCaptchaServidor();
        return;
      }
      if (errData?.codigoError === 'CAPTCHA_INVALIDO' || errData?.codigoError === 'CAPTCHA_INCORRECTO') {
        setErrorCaptcha(msgRaw);
        cargarCaptchaServidor();
        return;
      }
      setErrorIngreso(msgRaw || 'No se pudo validar su identidad. Verifique sus datos e intente nuevamente.');
      cargarCaptchaServidor();
    } finally {
      setIdentificando(false);
    }
  };

  // ============================================================================
  // PASO 2: ENVIAR CÓDIGO OTP DE 5 MINUTOS AL CORREO REGISTRADO
  // ============================================================================
  const handleEnviarCodigoAuth = async () => {
    if (!sessionToken || estadoProcesamiento.activo) return;
    if (paso === 'CODIGO_CORREO' && cooldownEnvioAuth > 0) {
      setErrorCodigoAuth(`Por seguridad, espere ${cooldownEnvioAuth} segundos antes de reenviar un nuevo código.`);
      return;
    }
    setErrorEnvioCodigo('');
    setErrorCodigoAuth('');
    setEnviandoCodigoAuth(true);
    try {
      const res = await api.post('/actualizacion-datos/auth/enviar-codigo', {
        sessionToken,
      });

      const data = res.data;
      setCorreoRegistradoEnmascarado(data.correoEnmascarado || correoRegistradoEnmascarado);
      setSegundosCodigoAuth(data.expiraEnSegundos || 300);
      setAuthOtpSimulado(Boolean(data.simulado));
      setMensajeGenericoEnvio(
        data.message ||
          `Hemos enviado un código de verificación de 6 dígitos a ${data.correoEnmascarado || correoRegistradoEnmascarado}, válido por 5 minutos.`,
      );
      setCodigoAuth('');
      setCooldownEnvioAuth(60);
      setPaso('CODIGO_CORREO');
    } catch (err: any) {
      const errData = err.response?.data;
      const status = err.response?.status;
      const msg = String(errData?.message || 'No se pudo enviar el código de verificación.');
      if (
        status === 403 &&
        (errData?.codigoError === 'SESION_EXPIRADA' ||
          errData?.codigoError === 'SESION_INVALIDA' ||
          errData?.codigoError === 'ACCESO_DENEGADO_REINICIAR' ||
          errData?.codigoError === 'BLOQUEO_SEGURIDAD_24H')
      ) {
        programarReinicioConEspera(msg);
        return;
      }
      setErrorEnvioCodigo(msg);
      setErrorCodigoAuth(msg);
    } finally {
      setEnviandoCodigoAuth(false);
    }
  };

  // ============================================================================
  // PASO 2: VALIDAR CÓDIGO DE 6 DÍGITOS (VALIDEZ ESTRICTA 5 MIN)
  // ============================================================================
  const handleValidarCodigoCorreo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (estadoProcesamiento.activo) return;
    setErrorCodigoAuth('');
    if (segundosCodigoAuth <= 0) {
      setErrorCodigoAuth('El código de 5 minutos ha expirado. Vuelva al paso 1 para solicitar uno nuevo.');
      return;
    }
    if (!/^\d{6}$/.test(codigoAuth.trim())) {
      setErrorCodigoAuth('Ingrese el código numérico de 6 dígitos enviado a su correo.');
      return;
    }

    setValidandoCodigoAuth(true);
    try {
      const res = await api.post('/actualizacion-datos/auth/validar-codigo', {
        sessionToken,
        codigoOtp: codigoAuth.trim(),
      });

      const data = res.data;
      setPreguntaActualObj(data.pregunta || null);
      setPreguntaActualNum(data.preguntaActual || 1);
      setTotalPreguntas(data.totalPreguntas || 4);
      setRondaActual(data.rondaActual || data.pregunta?.ronda || 1);
      setTotalRondas(data.totalRondas || 2);
      setPreguntaEnRonda(data.preguntaEnRonda || data.pregunta?.preguntaEnRonda || 1);
      setTotalEnRonda(data.totalEnRonda || data.pregunta?.totalEnRonda || 2);
      setAvisoCambioRonda(false);
      setRespuestaSeleccionada('');
      setErrorPregunta('');
      setPaso('PREGUNTAS');
    } catch (err: any) {
      const errData = err.response?.data;
      const status = err.response?.status;
      const msg = String(errData?.message || 'No fue posible validar el código ingresado.');
      if (status === 403 && (errData?.codigoError === 'ACCESO_DENEGADO_REINICIAR' || errData?.codigoError === 'OTP_EXPIRADO')) {
        programarReinicioConEspera(msg);
        return;
      }
      setErrorCodigoAuth(msg);
    } finally {
      setValidandoCodigoAuth(false);
    }
  };

  // ============================================================================
  // PASO 3: RESPONDER PREGUNTAS DE SEGURIDAD UNA POR UNA
  // ============================================================================
  const handleResponderPregunta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (estadoProcesamiento.activo) return;
    setErrorPregunta('');
    if (!respuestaSeleccionada) {
      setErrorPregunta('Seleccione una opción para continuar.');
      return;
    }

    setEnviandoPregunta(true);
    try {
      const [res] = await Promise.all([
        api.post('/actualizacion-datos/auth/responder-pregunta', {
          sessionToken,
          respuesta: respuestaSeleccionada,
        }),
        new Promise((resolve) => setTimeout(resolve, 400)),
      ]);

      const payload = res.data;
      if (!payload.completado) {
        setPreguntaActualObj(payload.pregunta || null);
        setPreguntaActualNum(payload.preguntaActual || preguntaActualNum + 1);
        setTotalPreguntas(payload.totalPreguntas || totalPreguntas);
        setRondaActual(payload.rondaActual || payload.pregunta?.ronda || rondaActual);
        setTotalRondas(payload.totalRondas || totalRondas);
        setPreguntaEnRonda(payload.preguntaEnRonda || payload.pregunta?.preguntaEnRonda || 1);
        setTotalEnRonda(payload.totalEnRonda || payload.pregunta?.totalEnRonda || 2);
        setErrorPregunta('');
        setAvisoCambioRonda(Boolean(payload.cambioDeRonda));
        setRespuestaSeleccionada('');
        return;
      }

      // Todas las preguntas validadas en servidor -> abrir formulario (180s)
      const data: ColegiadoData = payload.colegiado;
      setColegiado(data);
      setTieneCorreoPrevio(Boolean(payload.tieneCorreoPrevio));
      setEmailAnteriorEnmascarado(payload.emailAnteriorEnmascarado || '');
      setSinAccesoCorreoAnterior(false);

      setEmail(data.email || '');
      const parsedTel = parsearTelefono(data.celular);
      setCodigoPaisCelular(parsedTel.codigoPais);
      setCelular(parsedTel.numero);
      setFechaNacimiento(data.fechaNacimiento ? data.fechaNacimiento.slice(0, 10) : '');

      if (data.sexo === 'M' || data.sexo === 'F') {
        setSexo(data.sexo);
        setInfoSexo('Según registro oficial de padrón. Modificar este campo requerirá revisión administrativa.');
      } else {
        const deteccion = detectarSexoPorNombre(data.nombres || data.nombreCompleto, '');
        setSexo(deteccion.sexoDetectado || '');
        setInfoSexo(
          deteccion.sexoDetectado
            ? `Sugerido como ${deteccion.sexoDetectado === 'M' ? 'Masculino' : 'Femenino'} al no figurar en padrón; verifique antes de guardar.`
            : 'Seleccione su sexo según documento de identidad.',
        );
      }

      setDireccion(data.direccion || '');
      setReferencia(data.referencia || '');
      setDepartamento(data.departamento || '');
      setProvincia(data.provincia || '');
      setDistrito(data.distrito || '');
      setEstadoCivil(normalizarEstadoCivil(data.estadoCivil, data.estadoCivilCodigo) || '');

      setAceptoTerminos(false);
      setConsienteComunicacionesOpcionales(false);
      setErroresValidacionCentral([]);
      setErrorEmail('');
      setSugerenciaEmail('');
      setErrorCelular('');
      setErrorFechas('');
      setSegundosRestantes(payload.segundosRestantes || TIEMPO_LIMITE_EDICION_SEGUNDOS);
      setPaso('FORM');
    } catch (err: any) {
      const errData = err.response?.data;
      const status = err.response?.status;
      const msg = String(
        errData?.message ||
          'No fue posible validar su identidad. Por seguridad, debe iniciar el proceso nuevamente solicitando un nuevo código.',
      );
      if (
        status === 403 &&
        (errData?.codigoError === 'ACCESO_DENEGADO_REINICIAR' ||
          errData?.codigoError === 'BLOQUEO_SEGURIDAD_30M' ||
          errData?.codigoError === 'BLOQUEO_SEGURIDAD_24H' ||
          errData?.codigoError === 'SESION_EXPIRADA' ||
          errData?.codigoError === 'SESION_INVALIDA' ||
          errData?.bloqueado)
      ) {
        // Regla estricta: fallo en cualquier pregunta -> pausa informativa y reinicio en Paso 1 sin salir del portal
        programarReinicioConEspera(msg);
        return;
      }
      setErrorPregunta(msg);
    } finally {
      setEnviandoPregunta(false);
    }
  };

  // Validaciones de formulario
  const handleEmailChange = (val: string) => {
    setEmail(val);
    if (!val) {
      setErrorEmail('');
      setSugerenciaEmail('');
      return;
    }
    const res = validarEmail(val);
    setErrorEmail(res.valido ? '' : res.mensaje || 'Formato de correo no válido');
    setSugerenciaEmail(res.sugerenciaCorreccion || '');
  };

  const handleCodigoPaisChange = (nuevoCodigo: string) => {
    setCodigoPaisCelular(nuevoCodigo);
    if (!celular) {
      setErrorCelular('');
      return;
    }
    const res = validarCelular(celular, nuevoCodigo);
    setErrorCelular(res.valido ? '' : res.mensaje || 'Celular no válido');
  };

  const handleCelularChange = (val: string) => {
    const maxLen = codigoPaisCelular === '+51' ? 9 : 15;
    const soloNum = val.replace(/\D/g, '').slice(0, maxLen);
    setCelular(soloNum);
    if (!soloNum) {
      setErrorCelular('');
      return;
    }
    const res = validarCelular(soloNum, codigoPaisCelular);
    setErrorCelular(res.valido ? '' : res.mensaje || 'Celular no válido');
  };

  const handleFechaNacimientoChange = (val: string) => {
    setFechaNacimiento(val);
    if (!val) {
      setErrorFechas('');
      return;
    }
    const res = validarFechas(val, colegiado?.fechaIngreso);
    setErrorFechas(res.valido ? '' : res.mensaje || 'Fecha de nacimiento inconsistente');
  };

  // ============================================================================
  // PASO 4: GUARDAR / SOLICITAR ACTUALIZACIÓN
  // ============================================================================
  const handlePreGuardar = (e: React.FormEvent) => {
    e.preventDefault();
    if (segundosRestantes <= 0) {
      setShowTimeoutModal(true);
      return;
    }

    const listaErrores: string[] = [];
    const resEmail = validarEmail(email);
    if (!resEmail.valido) {
      listaErrores.push(`Correo Electrónico: ${resEmail.mensaje}`);
      setErrorEmail(resEmail.mensaje || '');
    }
    const resCelular = validarCelular(celular, codigoPaisCelular);
    if (!resCelular.valido) {
      listaErrores.push(`Número Celular: ${resCelular.mensaje}`);
      setErrorCelular(resCelular.mensaje || '');
    }
    const resFechas = validarFechas(fechaNacimiento, colegiado?.fechaIngreso);
    if (!resFechas.valido) {
      listaErrores.push(`Fecha de Nacimiento: ${resFechas.mensaje}`);
      setErrorFechas(resFechas.mensaje || '');
    }
    if (!sexo) listaErrores.push('Sexo: Debe seleccionar Masculino o Femenino.');
    if (!aceptoTerminos) {
      listaErrores.push('Declaración Jurada y Aviso de Privacidad: Debe marcar la casilla obligatoria.');
    }

    if (listaErrores.length > 0) {
      setErroresValidacionCentral(listaErrores);
      setTimeout(() => centroErroresRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
      return;
    }

    setErroresValidacionCentral([]);
    setErrorGuardar('');
    setShowConfirmModal(true);
  };

  const handleConfirmarGuardar = async () => {
    if (!colegiado || !sessionToken || estadoProcesamiento.activo) return;
    setGuardando(true);
    setErrorGuardar('');
    const celularCompleto = `${codigoPaisCelular} ${celular.trim()}`.trim();

    try {
      const res = await api.post('/actualizacion-datos/solicitar-actualizacion', {
        sessionToken,
        email: email.trim(),
        celular: celularCompleto,
        fechaNacimiento: fechaNacimiento || undefined,
        sexo: sexo || undefined,
        direccion: direccion ? direccion.trim() : undefined,
        departamento: departamento ? departamento.trim() : undefined,
        provincia: provincia ? provincia.trim() : undefined,
        distrito: distrito ? distrito.trim() : undefined,
        referencia: referencia ? referencia.trim() : undefined,
        estadoCivil: estadoCivil ? estadoCivil.trim() : undefined,
        aceptoTerminos: true,
        terminosVersion: politicaPrivacidad?.version,
        consienteComunicacionesOpcionales,
        sinAccesoCorreoAnterior,
      });

      const payload = res.data;
      if (payload?.requiereOtp) {
        setShowConfirmModal(false);
        setOtpDestinoEnmascarado(payload.destinoEnmascarado || '');
        setOtpEnviadoACorreoAnterior(Boolean(payload.enviadoACorreoAnterior));
        setOtpCambioSimulado(Boolean(payload.simulado));
        setCodigoOtpCambio('');
        setErrorOtpCambio('');
        setOtpCooldownReenvio(60);
        setPaso('OTP_CAMBIO');
        return;
      }

      const dataGuardada = payload?.data || payload;
      if (!payload?.requiereRevision && dataGuardada) {
        const emailConfirmado = String(dataGuardada.email || email).trim().toLowerCase();
        setEmail(emailConfirmado);
        setColegiado((prev) =>
          prev
            ? {
                ...prev,
                email: emailConfirmado,
                celular: dataGuardada.celular || prev.celular,
                fechaNacimiento: dataGuardada.fechaNacimiento || prev.fechaNacimiento,
                sexo: dataGuardada.sexo || prev.sexo,
                direccion: dataGuardada.direccion ?? prev.direccion,
                departamento: dataGuardada.departamento ?? prev.departamento,
                provincia: dataGuardada.provincia ?? prev.provincia,
                distrito: dataGuardada.distrito ?? prev.distrito,
                referencia: dataGuardada.referencia ?? prev.referencia,
                estadoCivil: dataGuardada.estadoCivil ?? prev.estadoCivil,
              }
            : prev,
        );
        setCorreoRegistradoEnmascarado('');
        setEmailAnteriorEnmascarado('');
      }
      setResumenExito({
        ...dataGuardada,
        codigoVerificacion: payload?.codigoVerificacion || dataGuardada?.codigoVerificacion || '',
        requiereRevision: Boolean(payload?.requiereRevision),
        motivoRevision: payload?.motivoRevision,
        emailEnviado: payload?.emailEnviado,
        alertaCorreoAnteriorEnviada: payload?.alertaCorreoAnteriorEnviada,
        message: payload?.message,
        avisoSeguridad: payload?.avisoSeguridad,
        cooldownHoras: payload?.cooldownHoras,
        proximaFechaStr: payload?.proximaFechaStr,
        canalArcoEmail: payload?.canalArcoEmail || politicaPrivacidad?.canalArcoEmail,
      });
      setShowConfirmModal(false);
      setShowSuccessModal(true);
    } catch (err: any) {
      const errData = err.response?.data;
      if (err.response?.status === 403 && errData?.codigoError === 'SESION_EXPIRADA') {
        setShowConfirmModal(false);
        setShowTimeoutModal(true);
        return;
      }
      setErrorGuardar(errData?.message || err.message || 'Ocurrió un error al procesar su solicitud.');
    } finally {
      setGuardando(false);
    }
  };

  // ============================================================================
  // PASO 5: CONFIRMAR OTP DE CAMBIO CRÍTICO DE CONTACTO
  // ============================================================================
  const handleConfirmarOtpCambio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (estadoProcesamiento.activo) return;
    setErrorOtpCambio('');
    if (!/^\d{6}$/.test(codigoOtpCambio.trim())) {
      setErrorOtpCambio('Ingrese el código numérico de 6 dígitos.');
      return;
    }

    setConfirmandoOtpCambio(true);
    try {
      const res = await api.post('/actualizacion-datos/confirmar-otp', {
        sessionToken,
        codigoOtp: codigoOtpCambio.trim(),
      });
      const payload = res.data;
      const dataGuardada = payload?.data || payload;
      if (dataGuardada) {
        const emailConfirmado = String(dataGuardada.email || email).trim().toLowerCase();
        setEmail(emailConfirmado);
        setColegiado((prev) =>
          prev
            ? {
                ...prev,
                email: emailConfirmado,
                celular: dataGuardada.celular || prev.celular,
                fechaNacimiento: dataGuardada.fechaNacimiento || prev.fechaNacimiento,
                sexo: dataGuardada.sexo || prev.sexo,
                direccion: dataGuardada.direccion ?? prev.direccion,
                departamento: dataGuardada.departamento ?? prev.departamento,
                provincia: dataGuardada.provincia ?? prev.provincia,
                distrito: dataGuardada.distrito ?? prev.distrito,
                referencia: dataGuardada.referencia ?? prev.referencia,
                estadoCivil: dataGuardada.estadoCivil ?? prev.estadoCivil,
              }
            : prev,
        );
        setCorreoRegistradoEnmascarado('');
        setEmailAnteriorEnmascarado('');
        setOtpDestinoEnmascarado('');
      }
      setResumenExito({
        ...dataGuardada,
        codigoVerificacion: payload?.codigoVerificacion || dataGuardada?.codigoVerificacion || '',
        requiereRevision: false,
        emailEnviado: payload?.emailEnviado,
        alertaCorreoAnteriorEnviada: payload?.alertaCorreoAnteriorEnviada,
        message: payload?.message,
        avisoSeguridad: payload?.avisoSeguridad,
        cooldownHoras: payload?.cooldownHoras,
        proximaFechaStr: payload?.proximaFechaStr,
        canalArcoEmail: payload?.canalArcoEmail || politicaPrivacidad?.canalArcoEmail,
      });
      setShowSuccessModal(true);
    } catch (err: any) {
      const errData = err.response?.data;
      const msg = String(errData?.message || 'Código incorrecto.');
      if (err.response?.status === 403) {
        programarReinicioConEspera(msg);
        return;
      }
      setErrorOtpCambio(msg);
    } finally {
      setConfirmandoOtpCambio(false);
    }
  };

  const handleReenviarOtpCambio = async () => {
    if (!sessionToken || estadoProcesamiento.activo) return;
    if (otpCooldownReenvio > 0) {
      setErrorOtpCambio(`Por seguridad, espere ${otpCooldownReenvio} segundos antes de reenviar un nuevo código.`);
      return;
    }
    setReenviandoOtpCambio(true);
    setErrorOtpCambio('');
    try {
      const res = await api.post('/actualizacion-datos/reenviar-otp', { sessionToken });
      setOtpCooldownReenvio(60);
      setOtpCambioSimulado(Boolean(res.data?.simulado));
      setCodigoOtpCambio('');
    } catch (err: any) {
      setErrorOtpCambio(err.response?.data?.message || 'No se pudo reenviar el código.');
    } finally {
      setReenviandoOtpCambio(false);
    }
  };

  const handleReiniciar = (mensajeAlerta?: string) => {
    setReinicioPendiente(null);
    setPaso('IDENTIFICACION');
    // Regla estricta: siempre limpiar CIP, DNI y CAPTCHA al reiniciar el proceso
    setCipIngreso('');
    setDniIngreso('');
    setCaptchaInput('');
    setSessionToken('');
    setCorreoRegistradoEnmascarado('');
    setErrorEnvioCodigo('');
    setCooldownEnvioAuth(0);
    setColegiado(null);
    setCodigoAuth('');
    setSegundosCodigoAuth(300);
    setAuthOtpSimulado(false);
    setErrorCodigoAuth('');
    setMensajeGenericoEnvio('');
    setPreguntaActualObj(null);
    setPreguntaActualNum(1);
    setTotalPreguntas(4);
    setRondaActual(1);
    setTotalRondas(2);
    setPreguntaEnRonda(1);
    setTotalEnRonda(2);
    setAvisoCambioRonda(false);
    setRespuestaSeleccionada('');
    setErrorPregunta('');
    setTieneCorreoPrevio(false);
    setEmailAnteriorEnmascarado('');
    setSinAccesoCorreoAnterior(false);
    setEmail('');
    setCodigoPaisCelular('+51');
    setCelular('');
    setFechaNacimiento('');
    setSexo('');
    setDireccion('');
    setReferencia('');
    setDepartamento('');
    setProvincia('');
    setDistrito('');
    setEstadoCivil('');
    setCodigoOtpCambio('');
    setOtpDestinoEnmascarado('');
    setErrorOtpCambio('');
    setErrorGuardar('');
    setErrorCaptcha('');
    setErroresValidacionCentral([]);
    setErrorEmail('');
    setSugerenciaEmail('');
    setErrorCelular('');
    setErrorFechas('');
    setInfoSexo('');
    setAceptoTerminos(false);
    setConsienteComunicacionesOpcionales(false);
    setShowConfirmModal(false);
    setShowSuccessModal(false);
    setShowTimeoutModal(false);
    setSegundosRestantes(TIEMPO_LIMITE_EDICION_SEGUNDOS);
    setErrorIngreso(mensajeAlerta || '');
    cargarCaptchaServidor();
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-800 font-sans">
      {/* COLUMNA IZQUIERDA INSTITUCIONAL */}
      {paso !== 'FORM' && (
        <aside className="w-full lg:w-5/12 bg-gradient-to-b from-[#8f0404] via-[#ac0505] to-[#730202] text-white p-6 sm:p-8 lg:p-10 flex flex-col justify-between shadow-2xl z-20 border-r border-black/20 shrink-0">
          <div className="flex flex-col space-y-6">
            <div className="flex flex-col gap-3">
              <div className="inline-flex items-center bg-white px-4 py-2.5 rounded-lg shadow-sm border border-white/30 w-fit">
                <div className="relative h-12 sm:h-14 w-48 sm:w-60 shrink-0">
                  <Image
                    src="/logo-cip.png"
                    alt="Colegio de Ingenieros del Perú - Consejo Departamental Cusco"
                    fill
                    sizes="(max-width: 640px) 192px, 240px"
                    className="object-contain object-left"
                    priority
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-black tracking-widest uppercase text-white bg-black/30 px-2.5 py-0.5 border border-white/20">
                  Consejo Departamental Cusco
                </span>
                <span className="text-[11px] font-semibold text-white/90 bg-white/10 px-2 py-0.5 border border-white/20">
                  Doble Capa de Seguridad
                </span>
              </div>
            </div>

            <div className="space-y-3">
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white leading-tight">
                {LINEAS_MANDATO[0].texto}
              </h1>
              <p className="text-xs sm:text-sm text-white/95 leading-relaxed">{LINEAS_MANDATO[1].texto}</p>
              <div className="space-y-2.5 pt-1 text-xs">
                {LINEAS_MANDATO.slice(2).map((item) => (
                  <div key={item.tag} className="flex items-start gap-2.5 bg-black/35 p-3.5 border border-white/20">
                    <span className="text-white font-bold text-sm leading-none mt-0.5 shrink-0">✓</span>
                    <div className="flex-1 text-white">
                      <strong className="uppercase tracking-wider text-[11px] block">{item.tag}</strong>
                      <span className="text-white/95 text-xs leading-snug block mt-0.5">{item.texto}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-6 mt-6 border-t border-white/15 text-[11px] text-white/85 flex items-center justify-between gap-2">
            <span>Colegio de Ingenieros del Perú - Consejo Departamental Cusco</span>
            <button
              type="button"
              onClick={() => setShowPoliticaModal(true)}
              className="underline font-bold text-white hover:text-red-100"
            >
              Aviso de Privacidad (Ley N.º 29733)
            </button>
          </div>
        </aside>
      )}

      {/* COLUMNA PRINCIPAL */}
      <main className={`w-full ${paso === 'FORM' ? 'w-full' : 'lg:w-7/12'} min-h-screen flex flex-col bg-slate-50`}>
        <div className="h-1.5 w-full bg-[#ac0505] shrink-0" />

        <header className="bg-white border-b border-slate-200 px-6 sm:px-10 py-4 flex items-center justify-between gap-4 sticky top-0 z-30 shadow-sm shrink-0">
          <div className="flex items-center gap-4">
            {paso === 'FORM' && (
              <div className="relative h-10 w-36 sm:w-44 shrink-0 hidden sm:block">
                <Image
                  src="/logo-cip.png"
                  alt="Colegio de Ingenieros del Perú - Consejo Departamental Cusco"
                  fill
                  sizes="176px"
                  className="object-contain object-left"
                  priority
                />
              </div>
            )}
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                <span>Portal de Actualización de Datos</span>
                <span className="text-xs font-semibold px-2 py-0.5 bg-red-50 text-[#ac0505] border border-red-200">
                  Verificación Reforzada
                </span>
              </h2>
              <p className="text-xs text-slate-500 font-medium">
                {paso === 'IDENTIFICACION'
                  ? 'Paso 1: Identificación con CIP, DNI y CAPTCHA de servidor'
                  : paso === 'CONFIRMAR_CORREO'
                  ? 'Paso 2: Confirmar envío de código al correo registrado'
                  : paso === 'CODIGO_CORREO'
                  ? 'Paso 3: Validación de código de 6 dígitos (validez 5 minutos)'
                  : paso === 'PREGUNTAS'
                  ? `Paso 4: Ronda ${rondaActual} de ${totalRondas} — Verificación de identidad`
                  : paso === 'FORM'
                  ? 'Paso 5: Edición de datos y declaración de privacidad'
                  : 'Paso 6: Confirmación OTP de cambio de contacto'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {paso === 'CODIGO_CORREO' && (
              <div
                className={`flex items-center gap-2 px-3 py-1.5 border text-xs font-semibold ${
                  segundosCodigoAuth <= 60 ? 'bg-red-50 border-red-300 text-[#ac0505]' : 'bg-slate-50 border-slate-300 text-slate-700'
                }`}
              >
                <span>Validez código:</span>
                <span className="font-mono font-bold">{formatearTiempo(segundosCodigoAuth)}</span>
              </div>
            )}
            {paso === 'FORM' && (
              <div
                className={`flex items-center gap-2 px-3 py-1.5 border text-xs font-semibold ${
                  segundosRestantes <= 20 ? 'bg-red-50 border-red-300 text-[#ac0505]' : 'bg-slate-50 border-slate-300 text-slate-700'
                }`}
              >
                <span>Tiempo:</span>
                <span className="font-mono font-bold">{formatearTiempo(segundosRestantes)}</span>
              </div>
            )}
            {paso !== 'IDENTIFICACION' && (
              <button
                type="button"
                onClick={() => handleReiniciar()}
                className="text-xs font-semibold px-4 py-2 border border-slate-300 bg-white hover:bg-slate-50 text-slate-700"
              >
                Inicio / Reiniciar
              </button>
            )}
          </div>
        </header>

        <div className={`flex-1 p-4 sm:p-6 lg:p-8 flex flex-col ${paso === 'FORM' ? 'w-full max-w-6xl mx-auto' : 'justify-center items-center'}`}>
          {/* ==================== PASO 1: IDENTIFICACIÓN CIP + DNI + CAPTCHA SERVIDOR ==================== */}
          {paso === 'IDENTIFICACION' && (
            <div className="max-w-xl mx-auto w-full my-auto">
              <div className="bg-white border border-slate-300 shadow-xl overflow-hidden">
                <div className="px-6 py-5 border-b border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#ac0505] block">
                    Paso 1 de 5
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Identificación del Colegiado</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Ingrese su Número de CIP, DNI y el código CAPTCHA generado por el servidor para ubicar su correo registrado.
                  </p>
                </div>

                <form onSubmit={handleIdentificar} className="p-6 sm:p-8 space-y-5">
                  {errorIngreso && (
                    <div className="p-4 text-xs sm:text-sm border border-red-200 bg-red-50 text-red-700 font-medium">
                      {errorIngreso}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                        Número de CIP <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={10}
                        value={cipIngreso}
                        onChange={(e) => setCipIngreso(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="Ej. 123456"
                        required
                        autoFocus
                        className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#ac0505] bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5">
                        Número de DNI <span className="text-red-600">*</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        maxLength={8}
                        value={dniIngreso}
                        onChange={(e) => setDniIngreso(e.target.value.replace(/\D/g, '').slice(0, 8))}
                        placeholder="8 dígitos"
                        required
                        className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#ac0505] bg-white"
                      />
                    </div>
                  </div>

                  {/* CAPTCHA generado en servidor */}
                  <div className="pt-3 border-t border-slate-200">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                      Código de Seguridad del Servidor (CAPTCHA) <span className="text-red-600">*</span>
                    </label>
                    <div className="p-3.5 border border-slate-300 bg-slate-50 flex flex-col sm:flex-row items-center gap-3">
                      <div className="border border-slate-300 bg-white w-[180px] h-[48px] flex items-center justify-center shrink-0 overflow-hidden">
                        {captchaSvg ? (
                          <img
                            key={captchaId || 'captcha-img'}
                            src={captchaSvg}
                            alt="Código de seguridad del servidor"
                            width={180}
                            height={48}
                            className="block w-[180px] h-[48px] select-none"
                            onError={() => setErrorCaptcha('Error al renderizar el código de seguridad. Presione Refrescar.')}
                          />
                        ) : (
                          <span className="text-xs text-slate-600 font-mono font-semibold">
                            {cargandoCaptcha ? 'Cargando...' : 'Sin código'}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!cargandoCaptcha) cargarCaptchaServidor();
                        }}
                        aria-busy={cargandoCaptcha}
                        className="px-3 py-2 text-xs font-bold border border-slate-400 bg-white hover:bg-slate-100 text-slate-800 shrink-0 cursor-pointer"
                      >
                        {cargandoCaptcha ? 'Cargando...' : 'Refrescar'}
                      </button>
                      <input
                        type="text"
                        autoComplete="off"
                        maxLength={5}
                        value={captchaInput}
                        onChange={(e) => {
                          setCaptchaInput(e.target.value.toUpperCase());
                          if (errorCaptcha) setErrorCaptcha('');
                        }}
                        placeholder="5 caracteres"
                        required
                        className="w-full px-3 py-2 text-sm border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#ac0505] font-mono tracking-widest text-center uppercase font-bold bg-white"
                      />
                    </div>
                    {errorCaptcha && <p className="text-xs text-red-600 font-semibold mt-1.5">✕ {errorCaptcha}</p>}
                  </div>

                  {/* Deber de Información Art. 18 Ley 29733 */}
                  <div className="p-3 bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed space-y-1">
                    <p>
                      <strong className="text-slate-800">Protección de Datos (Ley N.º 29733):</strong> Sus datos son tratados por el{' '}
                      <strong>{politicaPrivacidad?.titularBanco || 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco'}</strong>.{' '}
                      <button
                        type="button"
                        onClick={() => setShowPoliticaModal(true)}
                        className="text-[#8f0404] font-bold underline"
                      >
                        Leer Cláusula Informativa ({politicaPrivacidad?.version || 'LPDP'})
                      </button>
                    </p>
                  </div>

                  <button
                    type="submit"
                    aria-busy={identificando}
                    className="w-full py-3.5 px-6 font-bold text-white bg-[#ac0505] hover:bg-[#8f0404] focus:outline-none focus:ring-2 focus:ring-[#8f0404] focus:ring-offset-2 text-sm cursor-pointer transition-colors"
                  >
                    Verificar Identidad y Continuar →
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* ==================== PASO 2: MOSTRAR CORREO REGISTRADO Y ENVIAR TOKEN ==================== */}
          {paso === 'CONFIRMAR_CORREO' && (
            <div className="max-w-lg mx-auto w-full my-auto">
              <div className="bg-white border border-slate-300 shadow-xl overflow-hidden">
                <div className="px-6 py-5 border-b border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#ac0505] block">
                    Paso 2 de 5: Primera Capa de Seguridad
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Correo Electrónico Registrado</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Enviaremos un código de verificación de 6 dígitos (válido por 5 minutos) a su correo registrado en el padrón.
                  </p>
                </div>

                <div className="p-6 sm:p-8 space-y-5">
                  {errorEnvioCodigo && (
                    <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
                      ✕ {errorEnvioCodigo}
                    </div>
                  )}

                  <div className="p-4 bg-slate-50 border-2 border-slate-300 text-center space-y-1.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                      Correo registrado en el sistema
                    </span>
                    <p className="text-lg font-mono font-bold text-slate-900 break-all">
                      {correoRegistradoEnmascarado}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Por su privacidad, el correo se muestra parcialmente oculto.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleEnviarCodigoAuth}
                    aria-busy={enviandoCodigoAuth}
                    className="w-full py-3.5 px-6 font-bold text-white bg-[#ac0505] hover:bg-[#8f0404] focus:outline-none focus:ring-2 focus:ring-[#8f0404] focus:ring-offset-2 text-sm cursor-pointer transition-colors"
                  >
                    Enviar Código de Verificación a este Correo →
                  </button>

                  <div className="p-3.5 bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed space-y-2">
                    <p>
                      <strong>¿Ya no tiene acceso a este correo?</strong> Por seguridad, solicite la actualización de su correo comunicándose a{' '}
                      <a href="mailto:sistemas@cipcusco.org.pe" className="font-mono font-semibold text-[#8f0404] underline">
                        sistemas@cipcusco.org.pe
                      </a>{' '}
                      /{' '}
                      <a href="mailto:asistsistemas@cipcusco.org.pe" className="font-mono font-semibold text-[#8f0404] underline">
                        asistsistemas@cipcusco.org.pe
                      </a>{' '}
                      o escribiéndonos directamente por WhatsApp:
                    </p>
                    <div>
                      <a
                        href="https://wa.me/51989142651?text=Hola%2C%20necesito%20ayuda%20para%20actualizar%20mi%20correo%20registrado%20en%20el%20Portal%20de%20Actualizaci%C3%B3n%20de%20Datos%20del%20CIP%20Cusco."
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white font-bold text-xs"
                      >
                        <span>WhatsApp Soporte: +51 989 142 651</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ==================== PASO 3: VALIDAR CÓDIGO 5 MINUTOS ==================== */}
          {paso === 'CODIGO_CORREO' && (
            <div className="max-w-lg mx-auto w-full my-auto">
              <div className="bg-white border border-slate-300 shadow-xl overflow-hidden">
                <div className="px-6 py-5 border-b border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#ac0505] block">
                    Paso 3 de 5: Verificación de Código (5 Minutos)
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Ingrese el Código Enviado a su Correo</h3>
                </div>

                <form onSubmit={handleValidarCodigoCorreo} className="p-6 sm:p-8 space-y-5">
                  <div className="p-4 bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                    {mensajeGenericoEnvio}
                  </div>

                  {authOtpSimulado && (
                    <div className="p-3 bg-amber-50 border border-amber-300 text-xs text-amber-950">
                      <strong>Modo Prueba Local (sin SMTP):</strong> el código OTP de 6 dígitos fue impreso en la terminal/consola del backend.
                    </div>
                  )}

                  {segundosCodigoAuth <= 0 && (
                    <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
                      El código expiró tras 5 minutos. Solicite un nuevo código o vuelva al inicio.
                    </div>
                  )}

                  {errorCodigoAuth && (
                    <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
                      ✕ {errorCodigoAuth}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-700 mb-1.5 text-center">
                      Código de 6 Dígitos
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={codigoAuth}
                      onChange={(e) => setCodigoAuth(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      required
                      autoFocus
                      disabled={segundosCodigoAuth <= 0}
                      className="w-full px-4 py-3 text-2xl font-mono font-black tracking-[0.5em] text-center border border-slate-300 focus:outline-none focus:ring-1 focus:ring-[#ac0505] disabled:bg-slate-100"
                    />
                  </div>

                  <button
                    type="submit"
                    aria-busy={validandoCodigoAuth || enviandoCodigoAuth}
                    className="w-full py-3.5 px-6 font-bold text-white bg-[#ac0505] hover:bg-[#8f0404] focus:outline-none focus:ring-2 focus:ring-[#8f0404] focus:ring-offset-2 text-sm cursor-pointer transition-colors"
                  >
                    Validar Código y Pasar a Preguntas →
                  </button>

                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={handleEnviarCodigoAuth}
                      aria-busy={enviandoCodigoAuth}
                      className="font-bold text-[#8f0404] hover:text-[#730202] underline cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#8f0404] focus:ring-offset-1"
                    >
                      {cooldownEnvioAuth > 0 ? `Reenviar código (${cooldownEnvioAuth}s)` : 'Reenviar código'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReiniciar()}
                      className="font-semibold text-slate-600 underline"
                    >
                      Volver al inicio
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* ==================== PASO 4: SEGUNDA CAPA — DOS RONDAS DE PREGUNTAS PRIVADAS ==================== */}
          {paso === 'PREGUNTAS' && preguntaActualObj && (
            <div className="max-w-xl mx-auto w-full my-auto">
              <div className="bg-white border border-slate-300 shadow-xl overflow-hidden">
                <div className="px-6 py-5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[#ac0505] block">
                      Paso 4 de 5: Ronda {rondaActual} de {totalRondas}
                    </span>
                    <h3 className="text-base font-bold text-slate-900">Verificación de Identidad</h3>
                  </div>
                  <span className="px-2.5 py-1 text-xs font-bold bg-[#8f0404] text-white shrink-0">
                    Ronda {rondaActual} / {totalRondas}
                  </span>
                </div>

                <form onSubmit={handleResponderPregunta} className="p-6 sm:p-8 space-y-5">
                  {avisoCambioRonda && (
                    <div className="p-3 bg-emerald-50 border border-emerald-300 text-xs text-emerald-900 font-medium">
                      Ronda 1 completada. Ahora continúe con la Ronda {rondaActual} de verificación.
                    </div>
                  )}

                  <div className="p-3 bg-amber-50 border border-amber-300 text-xs text-amber-950">
                    <strong>Importante:</strong> Responda con exactitud las preguntas de verificación según su registro oficial. El sistema validará cada respuesta y continuará automáticamente. Si acumula 3 fallos consecutivos, el proceso se reiniciará al inicio (CIP y DNI) y los fallos posteriores aplicarán bloqueos progresivos (5 min, 10 min, 30 min y 24 h).
                  </div>

                  {errorPregunta && (
                    <div
                      role="alert"
                      className="p-3.5 bg-red-50 border border-red-300 border-l-4 border-l-red-600 text-xs sm:text-sm text-red-800 font-semibold"
                    >
                      ✕ {errorPregunta}
                    </div>
                  )}

                  <div className="p-4 border border-slate-200 bg-slate-50/70 space-y-3">
                    <p className="text-sm font-bold text-slate-900">{preguntaActualObj.enunciado}</p>
                    <div className="grid grid-cols-1 gap-2.5">
                      {preguntaActualObj.opciones.map((opc) => {
                        const selected = respuestaSeleccionada === opc;
                        return (
                          <button
                            key={opc}
                            type="button"
                            onClick={() => setRespuestaSeleccionada(opc)}
                            className={`text-left px-4 py-3 text-xs sm:text-sm border font-medium transition-colors ${
                              selected
                                ? 'bg-[#8f0404] text-white border-[#8f0404] font-bold'
                                : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {opc}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="submit"
                    aria-busy={enviandoPregunta}
                    className="w-full py-3.5 px-6 font-bold text-white bg-[#ac0505] hover:bg-[#8f0404] focus:outline-none focus:ring-2 focus:ring-[#8f0404] focus:ring-offset-2 text-sm cursor-pointer transition-colors"
                  >
                    {enviandoPregunta ? 'Validando respuesta...' : 'Validar Respuesta y Continuar →'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* ==================== PASO 4: FORMULARIO DE EDICIÓN ==================== */}
          {paso === 'FORM' && colegiado && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-300 shadow-sm overflow-hidden">
                <div className="bg-[#8f0404] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-bold text-base sm:text-lg">{colegiado.nombreCompleto}</h3>
                    <p className="text-xs text-red-100">{colegiado.especialidad || 'Ingeniería'}</p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="px-2.5 py-1 font-mono font-bold bg-black/25 border border-white/20">
                      CIP: {colegiado.cip}
                    </span>
                    <span className="px-2.5 py-1 font-mono font-bold bg-black/25 border border-white/20">
                      {colegiado.tipoDocumentoNombre || 'DNI'}: {colegiado.dni}
                    </span>
                    <span className={`px-2.5 py-1 font-bold ${colegiado.habilitado ? 'bg-emerald-600' : 'bg-red-600'}`}>
                      {colegiado.estadoColegiatura}
                    </span>
                  </div>
                </div>
                <div className="p-4 bg-slate-50 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="bg-white p-2.5 border border-slate-200">
                    <span className="text-slate-500 block">Fecha Colegiatura</span>
                    <strong className="text-slate-900">{formatearFechaDisplay(colegiado.fechaIngreso)}</strong>
                  </div>
                  <div className="bg-white p-2.5 border border-slate-200">
                    <span className="text-slate-500 block">Condición</span>
                    <strong className="text-slate-900">{colegiado.tipoAsociado || 'Ordinario'}</strong>
                  </div>
                  <div className="bg-white p-2.5 border border-slate-200">
                    <span className="text-slate-500 block">Correo en Padrón</span>
                    <strong className="text-[#8f0404] truncate block">{colegiado.email || 'Sin registrar'}</strong>
                  </div>
                  <div className="bg-white p-2.5 border border-slate-200">
                    <span className="text-slate-500 block">Último Pago</span>
                    <strong className="text-slate-900">
                      {colegiado.esVitalicio ? 'Vitalicio' : formatearFechaDisplay(colegiado.fechaUltimoPago)}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="bg-white border border-slate-300 shadow-md overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 bg-slate-50">
                  <h3 className="font-bold text-sm sm:text-base text-slate-900">Formulario de Actualización de Datos</h3>
                  <p className="text-xs text-slate-500">
                    Los campos marcados con <span className="text-red-600 font-bold">*</span> son obligatorios; los demás son facultativos (Art. 18, Ley N.º 29733).
                  </p>
                </div>

                <form onSubmit={handlePreGuardar} className="p-6 sm:p-8 space-y-6">
                  {erroresValidacionCentral.length > 0 && (
                    <div ref={centroErroresRef} className="p-4 border border-red-200 bg-red-50 text-red-700 text-xs space-y-1">
                      <p className="font-bold text-sm">Corrija los siguientes campos:</p>
                      <ul className="list-disc list-inside">
                        {erroresValidacionCentral.map((err, i) => (
                          <li key={i}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Casillas de Aceptación (Ubicadas al inicio del formulario, sin corchetes ni formato técnico) */}
                  <div className="p-5 border border-slate-300 bg-slate-50 space-y-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                        Declaración Jurada y Autorización de Datos Personales
                      </h4>
                      <button
                        type="button"
                        onClick={() => setShowPoliticaModal(true)}
                        className="text-xs font-bold text-[#8f0404] underline cursor-pointer"
                      >
                        Leer Aviso de Privacidad (Ley N.º 29733)
                      </button>
                    </div>
                    {politicaPrivacidad?.textoDeclaracionJurada && (
                      <p className="text-xs text-slate-700 leading-relaxed">{politicaPrivacidad.textoDeclaracionJurada}</p>
                    )}
                    <label
                      className={`flex items-start gap-3 cursor-pointer p-3.5 bg-white border transition-colors ${
                        aceptoTerminos ? 'border-emerald-400 bg-emerald-50/40' : 'border-slate-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={aceptoTerminos}
                        onChange={(e) => setAceptoTerminos(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[#8f0404] shrink-0"
                      />
                      <span className="text-xs sm:text-sm text-slate-900 leading-snug">
                        <strong className="text-[#8f0404]">Aceptación obligatoria <span className="text-red-600">*</span>:</strong>{' '}
                        He leído el Aviso de Privacidad y acepto la Declaración Jurada de Veracidad de los datos que voy a registrar o actualizar.
                      </span>
                    </label>
                    <label className="flex items-start gap-3 cursor-pointer p-3.5 bg-white border border-slate-200">
                      <input
                        type="checkbox"
                        checked={consienteComunicacionesOpcionales}
                        onChange={(e) => setConsienteComunicacionesOpcionales(e.target.checked)}
                        className="mt-0.5 w-4 h-4 accent-[#8f0404] shrink-0"
                      />
                      <span className="text-xs sm:text-sm text-slate-700 leading-snug">
                        <strong className="text-slate-800">Autorización opcional:</strong>{' '}
                        Deseo recibir comunicaciones informativas sobre cursos, congresos y actividades del capítulo.
                      </span>
                    </label>
                    {!aceptoTerminos && (
                      <p className="text-xs text-amber-800 font-medium">
                        Debe marcar la casilla obligatoria para poder guardar sus datos.
                      </p>
                    )}
                  </div>

                  {/* Sección 1: Contacto */}
                  <div className="bg-slate-50/70 p-5 border border-slate-200 space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#ac0505]">
                      1. Información de Contacto
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">
                          Correo Electrónico <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="email"
                          maxLength={100}
                          value={email}
                          onChange={(e) => handleEmailChange(e.target.value)}
                          required
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white"
                        />
                        {sugerenciaEmail && (
                          <p className="text-xs text-slate-600 mt-1">
                            ¿Quiso escribir{' '}
                            <button type="button" onClick={() => handleEmailChange(sugerenciaEmail)} className="underline font-bold text-[#ac0505]">
                              {sugerenciaEmail}
                            </button>
                            ?
                          </p>
                        )}
                        {errorEmail && <p className="text-xs text-red-600 font-semibold mt-1">✕ {errorEmail}</p>}
                      </div>

                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">
                          Teléfono Celular <span className="text-red-600">*</span>
                        </label>
                        <div className="flex gap-2">
                          <select
                            value={codigoPaisCelular}
                            onChange={(e) => handleCodigoPaisChange(e.target.value)}
                            className="w-40 px-2 py-2 text-xs font-semibold border border-slate-300 bg-white"
                          >
                            {PAISES_TELEFONO.map((p) => (
                              <option key={`${p.iso}-${p.codigo}`} value={p.codigo}>
                                {p.bandera} {p.pais} ({p.codigo})
                              </option>
                            ))}
                          </select>
                          <input
                            type="tel"
                            inputMode="numeric"
                            maxLength={codigoPaisCelular === '+51' ? 9 : 15}
                            value={celular}
                            onChange={(e) => handleCelularChange(e.target.value)}
                            placeholder={codigoPaisCelular === '+51' ? '9XXXXXXXX' : 'Número celular'}
                            required
                            className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 font-mono bg-white"
                          />
                        </div>
                        {errorCelular && <p className="text-xs text-red-600 font-semibold mt-1">✕ {errorCelular}</p>}
                      </div>
                    </div>

                    {cambioContactoDetectado && (
                      <div className="p-3.5 bg-amber-50 border border-amber-300 text-xs text-amber-950 leading-relaxed">
                        {cambioCorreoDetectado ? (
                          <p>
                            <strong>Confirmación de cambio de correo electrónico:</strong> Al confirmar el guardado, se enviará un código de verificación de 6 dígitos al <strong>nuevo correo ingresado</strong> para comprobar su acceso y aplicar el cambio de inmediato.
                          </p>
                        ) : (
                          <p>
                            <strong>Confirmación de cambio de número celular:</strong> Al confirmar el guardado, se enviará un código de verificación de 6 dígitos a su correo registrado{' '}
                            {emailAnteriorEnmascarado ? <strong className="font-mono">{emailAnteriorEnmascarado}</strong> : ''} para autorizar este cambio.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Sección 2: Filiación */}
                  <div className="bg-slate-50/70 p-5 border border-slate-200 space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#ac0505]">
                      2. Filiación y Estado Civil
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">
                          Fecha de Nacimiento <span className="text-red-600">*</span>
                        </label>
                        <input
                          type="date"
                          value={fechaNacimiento}
                          onChange={(e) => handleFechaNacimientoChange(e.target.value)}
                          required
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white"
                        />
                        {errorFechas && <p className="text-xs text-red-600 font-semibold mt-1">✕ {errorFechas}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">
                          Sexo <span className="text-red-600">*</span>
                        </label>
                        <select value={sexo} onChange={(e) => setSexo(e.target.value)} className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white">
                          <option value="">-- Seleccionar --</option>
                          <option value="M">Masculino</option>
                          <option value="F">Femenino</option>
                        </select>
                        {infoSexo && <p className="text-[11px] text-slate-500 mt-1">{infoSexo}</p>}
                      </div>
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">Estado Civil</label>
                        <select
                          value={normalizarEstadoCivil(estadoCivil) || estadoCivil}
                          onChange={(e) => setEstadoCivil(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white"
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
                            <option key={ec.codigo} value={ec.nombre}>
                              {ec.nombre}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    {cambioFiliacionDetectado && (
                      <div className="p-3 bg-amber-50 border border-amber-300 text-xs text-amber-950 font-medium">
                        ⚠️ Modificar fecha de nacimiento o sexo pasará a <strong>Revisión Administrativa</strong> antes de aplicarse al padrón oficial.
                      </div>
                    )}
                  </div>

                  {/* Sección 3: Residencia */}
                  <div className="bg-slate-50/70 p-5 border border-slate-200 space-y-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#ac0505]">
                      3. Residencia Domiciliaria y Ubigeo
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">Departamento</label>
                        <select
                          value={departamentos.find((d) => d.toUpperCase() === departamento.toUpperCase()) || departamento}
                          onChange={(e) => {
                            setDepartamento(e.target.value);
                            setProvincia('');
                            setDistrito('');
                          }}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white"
                        >
                          <option value="">-- Sin especificar --</option>
                          {departamentos.map((dep) => (
                            <option key={dep} value={dep}>
                              {dep}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">Provincia</label>
                        <select
                          value={provincias.find((p) => p.toUpperCase() === provincia.toUpperCase()) || provincia}
                          disabled={!departamento}
                          onChange={(e) => {
                            setProvincia(e.target.value);
                            setDistrito('');
                          }}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white disabled:bg-slate-100"
                        >
                          <option value="">-- Sin especificar --</option>
                          {provincias.map((prov) => (
                            <option key={prov} value={prov}>
                              {prov}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">Distrito</label>
                        <select
                          value={distritos.find((d) => d.toUpperCase() === distrito.toUpperCase()) || distrito}
                          disabled={!provincia}
                          onChange={(e) => setDistrito(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white disabled:bg-slate-100"
                        >
                          <option value="">-- Sin especificar --</option>
                          {distritos.map((dist) => (
                            <option key={dist} value={dist}>
                              {dist}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">Dirección Domiciliaria</label>
                        <input
                          type="text"
                          maxLength={200}
                          value={direccion}
                          onChange={(e) => setDireccion(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold uppercase text-slate-700 mb-1.5">Referencia</label>
                        <input
                          type="text"
                          maxLength={200}
                          value={referencia}
                          onChange={(e) => setReferencia(e.target.value)}
                          className="w-full px-3.5 py-2.5 text-sm border border-slate-300 bg-white"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row items-center justify-end gap-3 border-t border-slate-200">
                    <button
                      type="button"
                      onClick={() => handleReiniciar()}
                      className="w-full sm:w-auto px-5 py-2.5 border border-slate-300 text-sm font-semibold bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="w-full sm:w-auto px-6 py-2.5 text-white text-sm font-bold bg-[#ac0505] hover:bg-[#8f0404] cursor-pointer transition-colors"
                    >
                      Guardar datos →
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* ==================== PASO 5: OTP CAMBIO DE CONTACTO ==================== */}
          {paso === 'OTP_CAMBIO' && (
            <div className="max-w-lg mx-auto w-full my-auto">
              <div className="bg-white border border-slate-300 shadow-xl overflow-hidden">
                <div className="px-6 py-5 border-b border-slate-200 bg-slate-50">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[#ac0505] block">
                    Confirmación de Cambio Crítico
                  </span>
                  <h3 className="text-base font-bold text-slate-900">Ingrese el Código OTP de Confirmación</h3>
                </div>
                <form onSubmit={handleConfirmarOtpCambio} className="p-6 sm:p-8 space-y-5">
                  <p className="text-xs text-slate-700 p-4 bg-slate-50 border border-slate-200">
                    Código enviado {otpEnviadoACorreoAnterior ? 'a su correo anterior' : 'al correo ingresado'}:{' '}
                    <strong className="font-mono text-[#8f0404]">{otpDestinoEnmascarado}</strong>.
                  </p>
                  {otpCambioSimulado && (
                    <div className="p-3 bg-amber-50 border border-amber-300 text-xs text-amber-950">
                      <strong>Modo Prueba Local (sin SMTP):</strong> el código OTP apareció en la consola del backend.
                    </div>
                  )}
                  {errorOtpCambio && <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">✕ {errorOtpCambio}</div>}
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={codigoOtpCambio}
                    onChange={(e) => setCodigoOtpCambio(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="000000"
                    required
                    className="w-full px-4 py-3 text-2xl font-mono font-black tracking-[0.5em] text-center border border-slate-300"
                  />
                  <button
                    type="submit"
                    aria-busy={confirmandoOtpCambio || reenviandoOtpCambio}
                    className="w-full py-3 font-bold text-white bg-[#ac0505] hover:bg-[#8f0404] focus:outline-none focus:ring-2 focus:ring-[#8f0404] focus:ring-offset-2 text-sm cursor-pointer transition-colors"
                  >
                    Confirmar y Guardar Cambios
                  </button>
                  <div className="flex justify-between text-xs pt-2 border-t">
                    <button
                      type="button"
                      onClick={handleReenviarOtpCambio}
                      aria-busy={reenviandoOtpCambio}
                      className="text-[#8f0404] hover:text-[#730202] font-bold underline cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#8f0404] focus:ring-offset-1"
                    >
                      {otpCooldownReenvio > 0 ? `Reenviar código (${otpCooldownReenvio}s)` : 'Reenviar código'}
                    </button>
                    <button type="button" onClick={() => handleReiniciar()} className="text-slate-600">
                      Cancelar
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>

        <footer className="border-t border-slate-200 py-4 px-6 text-center text-xs text-slate-500 bg-white mt-auto shrink-0">
          <p className="font-semibold text-slate-700">Colegio de Ingenieros del Perú - Consejo Departamental Cusco</p>
        </footer>
      </main>

      {/* MODAL CLÁUSULA INFORMATIVA */}
      {showPoliticaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="max-w-2xl w-full bg-white border border-slate-300 shadow-2xl overflow-hidden my-8">
            <div className="px-6 py-4 bg-[#8f0404] text-white flex items-center justify-between">
              <h3 className="font-bold text-sm sm:text-base">{politicaPrivacidad?.titulo || 'Cláusula Informativa (Ley N.º 29733)'}</h3>
              <button type="button" onClick={() => setShowPoliticaModal(false)} className="font-bold px-2">✕</button>
            </div>
            <div className="p-6 space-y-3 text-xs text-slate-700 max-h-[70vh] overflow-y-auto leading-relaxed">
              <p><strong>Versión:</strong> <span className="font-mono">{politicaPrivacidad?.version}</span> • <strong>Titular:</strong> {politicaPrivacidad?.titularBanco}</p>
              <p><strong>Domicilio:</strong> {politicaPrivacidad?.domicilioTitular}</p>
              <p><strong>Finalidades necesarias:</strong> {politicaPrivacidad?.finalidadesNecesarias}</p>
              <p><strong>Finalidades opcionales:</strong> {politicaPrivacidad?.finalidadesOpcionales}</p>
              <p><strong>Plazo de conservación:</strong> {politicaPrivacidad?.plazoConservacion}</p>
              <p><strong>Decisiones automatizadas:</strong> {politicaPrivacidad?.infoDecisionesAutomatizadas}</p>
            </div>
            <div className="px-6 py-3 bg-slate-50 border-t flex justify-end">
              <button type="button" onClick={() => setShowPoliticaModal(false)} className="px-5 py-2 text-xs font-bold text-white bg-[#8f0404]">Entendido</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMACIÓN CON RESUMEN COMPLETO (ANTES Y DESPUÉS DE TODOS LOS DATOS) */}
      {showConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 overflow-y-auto">
          <div className="max-w-3xl w-full bg-white border border-slate-300 shadow-2xl overflow-hidden my-6">
            <div className="px-6 py-4 border-b border-slate-200 bg-[#8f0404] text-white flex items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm sm:text-base">Confirmar guardado de datos</h3>
                <p className="text-xs text-red-100 mt-0.5">
                  Revise el resumen completo de sus datos (antes y después) antes de confirmar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!guardando) setShowConfirmModal(false);
                }}
                className="font-bold px-2 py-1 text-white hover:bg-white/15 cursor-pointer"
                aria-label="Cerrar resumen"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs max-h-[70vh] overflow-y-auto">
              {cambioCorreoDetectado && (
                <div className="p-4 bg-red-50 border border-red-200 border-l-4 border-l-[#8f0404] space-y-1.5">
                  <p className="font-bold text-sm text-[#8f0404]">Cambio de correo electrónico detectado</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <div className="bg-white p-2.5 border border-slate-200">
                      <span className="text-[11px] font-semibold text-slate-500 block">Correo anterior</span>
                      <strong className="text-slate-800 break-all">{colegiado?.email || 'Sin registro'}</strong>
                    </div>
                    <div className="bg-white p-2.5 border border-emerald-300">
                      <span className="text-[11px] font-semibold text-emerald-700 block">Correo actual</span>
                      <strong className="text-emerald-800 break-all">{email.trim().toLowerCase()}</strong>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-700 pt-1">
                    <strong>Datos modificados:</strong>{' '}
                    {resumenComparativo
                      .filter((item) => item.modificado)
                      .map((item) => item.campo)
                      .join(', ')}
                  </p>
                </div>
              )}

              {!cambioCorreoDetectado && (
                <div className="p-3 bg-slate-50 border border-slate-200 text-slate-700">
                  <strong>Datos modificados:</strong>{' '}
                  {resumenComparativo.some((item) => item.modificado)
                    ? resumenComparativo
                        .filter((item) => item.modificado)
                        .map((item) => item.campo)
                        .join(', ')
                    : 'Sin modificaciones (todos los datos mantienen su valor actual)'}
                </div>
              )}

              <div className="border border-slate-200 overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100 border-b border-slate-300 text-slate-700">
                      <th className="py-2.5 px-3 font-bold">Dato</th>
                      <th className="py-2.5 px-3 font-bold">
                        {cambioCorreoDetectado ? 'Correo anterior' : 'Valor anterior'}
                      </th>
                      <th className="py-2.5 px-3 font-bold">
                        {cambioCorreoDetectado ? 'Correo actual' : 'Valor actual'}
                      </th>
                      <th className="py-2.5 px-3 font-bold text-center">Estado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resumenComparativo.map((fila) => (
                      <tr
                        key={fila.campo}
                        className={`border-b border-slate-200 ${fila.modificado ? 'bg-amber-50/50' : 'bg-white'}`}
                      >
                        <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">{fila.campo}</td>
                        <td className="py-2.5 px-3 text-slate-600 break-all">{fila.anterior}</td>
                        <td
                          className={`py-2.5 px-3 break-all ${
                            fila.modificado ? 'font-bold text-emerald-800' : 'text-slate-700'
                          }`}
                        >
                          {fila.nuevo}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {fila.modificado ? (
                            <span className="inline-block px-2 py-0.5 text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                              Modificado
                            </span>
                          ) : (
                            <span className="inline-block px-2 py-0.5 text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                              Sin cambios
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {errorGuardar && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 font-semibold">✕ {errorGuardar}</div>
              )}
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (!guardando) setShowConfirmModal(false);
                }}
                className="px-5 py-2.5 text-xs sm:text-sm font-semibold border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmarGuardar}
                aria-busy={guardando}
                className="px-6 py-2.5 text-xs sm:text-sm font-bold text-white bg-[#16A34A] hover:bg-[#15803D] focus:outline-none focus:ring-2 focus:ring-[#16A34A] focus:ring-offset-2 cursor-pointer transition-colors"
              >
                Confirmar y Guardar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL ÉXITO (SIN DESCARGA DE ARCHIVO JSON) */}
      {showSuccessModal && resumenExito && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
          <div className="max-w-lg w-full bg-white border border-slate-300 shadow-2xl overflow-hidden">
            <div className={`p-6 text-center border-b ${resumenExito.requiereRevision ? 'bg-amber-50' : 'bg-emerald-50'}`}>
              <h3 className="text-base font-bold text-slate-900">
                {resumenExito.requiereRevision ? 'Solicitud en Revisión Administrativa' : '¡Actualización Exitosa!'}
              </h3>
              <p className="text-xs text-slate-700 mt-1.5 leading-relaxed">{resumenExito.message}</p>
            </div>
            <div className="p-6 space-y-3 text-xs text-slate-700">
              {resumenExito.codigoVerificacion && (
                <div className="p-3.5 bg-slate-50 border border-slate-300 border-l-4 border-l-[#8f0404] text-center space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 block">
                    Código de Verificación de Registro
                  </span>
                  <p className="text-lg font-mono font-extrabold tracking-widest text-[#8f0404]">
                    {resumenExito.codigoVerificacion}
                  </p>
                </div>
              )}
              <div className="p-3 bg-slate-50 border border-slate-200 space-y-1.5">
                <p>
                  <strong>Código de operación:</strong> <span className="font-mono text-slate-900">{resumenExito.id}</span>
                </p>
                <p>
                  <strong>Correo actual:</strong> <span className="text-slate-900 break-all">{resumenExito.email || email}</span>
                </p>
                <p>
                  <strong>Teléfono celular:</strong> <span className="text-slate-900">{resumenExito.celular}</span>
                </p>
              </div>
              {resumenExito.avisoSeguridad && (
                <div className="p-3 bg-amber-50 border border-amber-200 text-amber-950 leading-relaxed">
                  <strong>Restricción de edición:</strong> {resumenExito.avisoSeguridad}
                </div>
              )}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => handleReiniciar()}
                  className="w-full py-2.5 text-xs sm:text-sm font-bold text-white bg-[#ac0505] hover:bg-[#8f0404] cursor-pointer transition-colors"
                >
                  Finalizar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL TIEMPO EXPIRADO */}
      {showTimeoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="bg-white border border-slate-300 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="bg-[#8f0404] p-5 text-white">
              <h3 className="text-base font-bold">Sesión Expirada</h3>
            </div>
            <div className="p-6 text-xs space-y-4">
              <p>El tiempo límite de seguridad ha expirado. Debe iniciar nuevamente desde el Paso 1.</p>
              <button type="button" onClick={() => handleReiniciar()} className="w-full py-2.5 text-white font-bold bg-[#ac0505] hover:bg-[#8f0404] cursor-pointer">
                Volver al Inicio
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE PAUSA Y REINICIO DENTRO DE /actualizar-datos (NUNCA EXPULSA DEL PORTAL) */}
      {reinicioPendiente && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-live="assertive"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/65 p-4"
        >
          <div className="w-full max-w-md bg-white border border-slate-300 shadow-2xl overflow-hidden">
            <div className="bg-[#8f0404] px-6 py-4 text-white">
              <h3 className="text-base font-bold">Validación Reiniciada por Seguridad</h3>
            </div>
            <div className="p-6 space-y-4 text-xs sm:text-sm text-slate-700 leading-relaxed">
              <p className="font-medium text-red-700 bg-red-50 border border-red-200 p-3">
                {reinicioPendiente.mensaje}
              </p>
              <div className="flex items-center justify-center gap-3 py-1">
                <div
                  aria-hidden="true"
                  className="w-5 h-5 rounded-full border-2 border-slate-200 border-t-[#8f0404] animate-spin shrink-0"
                />
                <p className="text-xs font-semibold text-slate-700">
                  Recargando el formulario de CIP y DNI en{' '}
                  <span className="font-mono font-bold text-[#8f0404]">{reinicioPendiente.segundos}s</span>...
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleReiniciar(reinicioPendiente.mensaje)}
                className="w-full py-2.5 px-4 text-xs sm:text-sm font-bold text-white bg-[#ac0505] hover:bg-[#8f0404] cursor-pointer"
              >
                Volver a ingresar CIP y DNI ahora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OVERLAY CENTRAL DE PROCESAMIENTO (BLOQUEA INTERACCIÓN Y CLICS REPETIDOS) */}
      {estadoProcesamiento.activo && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-live="assertive"
          aria-busy="true"
          aria-labelledby="procesando-titulo"
          aria-describedby="procesando-detalle"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="w-full max-w-sm bg-white border border-slate-300 shadow-2xl p-6 sm:p-7 text-center space-y-4">
            <div className="flex justify-center">
              <div
                aria-hidden="true"
                className="w-12 h-12 rounded-full border-4 border-slate-200 border-t-[#8f0404] animate-spin"
              />
            </div>
            <div className="space-y-1.5">
              <h3 id="procesando-titulo" className="text-base sm:text-lg font-bold text-[#1E293B]">
                {estadoProcesamiento.titulo}
              </h3>
              <p id="procesando-detalle" className="text-xs sm:text-sm text-[#475569] leading-relaxed">
                {estadoProcesamiento.detalle}
              </p>
            </div>
            <p className="text-[11px] font-medium text-[#64748B] pt-2 border-t border-slate-200">
              Por favor, espere un momento sin cerrar esta ventana.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
