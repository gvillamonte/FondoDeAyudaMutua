import { ComboAlmacenItem } from './almacen';

export interface DistintivoCampana {
  id: number;
  codigo: string;
  nombre: string;
  fechaCorteOrdinario: string;
  cuotaMensualRef: number;
}

export interface DistintivoAlmacenCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  tipo: string;
}

export interface DistintivoProductoCatalogo {
  id: number;
  codigo: string;
  codigoBarras: string;
  nombre: string;
  descripcion: string | null;
  categoriaNombre: string;
  unidadBaseId: number;
  unidadBaseCodigo: string;
  unidadBaseAbreviatura: string;
  usaStock: boolean;
  stockMinimo?: number;
  stockPorAlmacen: Record<number, number>;
}

export interface DistintivoLocalCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string | null;
  responsable: string | null;
  almacenId: number | null;
  almacenCodigo: string | null;
  almacenNombre: string | null;
  almacenActivo: boolean | null;
  huelleroActivo?: boolean;
  firmaActiva?: boolean;
  padronActivo?: boolean;
  ticketsAutoActivo?: boolean;
  regularizarTerceroActivo?: boolean;
}

export interface ControlLocalDistintivo {
  localId: number;
  localCodigo: string;
  localNombre: string;
  direccion: string | null;
  responsable: string | null;
  almacenId: number | null;
  almacenCodigo: string | null;
  almacenNombre: string | null;
  totalEntregasRealizadas: number;
  totalEntregasAnuladas: number;
  totalRecibidoTransferenciasBase: number;
  totalDevueltoTransferenciasBase: number;
  totalDespachadoDistintivosBase: number;
  stockTotalUnidades: number;
  stockProductos: {
    productoId: number;
    productoCodigo: string;
    productoNombre: string;
    unidadBaseAbreviatura: string;
    stockActual: number;
  }[];
}

export interface DistintivoCatalogos {
  campana: DistintivoCampana;
  locales?: DistintivoLocalCatalogo[];
  almacenes: DistintivoAlmacenCatalogo[];
  productos: DistintivoProductoCatalogo[];
  combos: ComboAlmacenItem[];
  usuarios: {
    id: string;
    username: string;
    nombreCompleto: string;
    rol: string;
  }[];
  capitulos: string[];
  condiciones: string[];
}

export interface AlertaRestriccion {
  codigo: string;
  severidad: 'BLOQUEO' | 'INFO';
  titulo: string;
  descripcion: string;
  datos?: Record<string, any>;
}

export interface ComboAsignadoDistintivo {
  id: number;
  codigo: string;
  nombre: string;
  regla: 'COMBO_1_HASTA_2025' | 'COMBO_2_2026_ENE_NOV';
  descripcionRegla: string;
  fechaIncorporacion: string;
  componentes: string[];
}

export interface ValidacionDistintivoResult {
  validacionId: number;
  campana: DistintivoCampana;
  colegiado: {
    colegiadoId: string;
    cip: string;
    dni: string;
    nombres: string;
    apellidoPaterno: string;
    apellidoMaterno: string;
    nombreCompleto: string;
    capitulo: string;
    tipoAsociadoCodigo: string;
    tipoAsociado: 'ORDINARIO' | 'VITALICIO' | 'OTRO';
    estadoColegiadoCodigo: string;
    estadoColegiado: string;
    habilitado: boolean;
    fechaUltimoPago: string | null;
    fechaHabilitado: string | null;
    fechaIngreso: string | null;
    observacionPadron: string | null;
    email: string;
    celular: string;
    direccion: string;
  };
  elegible: boolean;
  estadoValidacion: 'ELEGIBLE' | 'BLOQUEADO';
  condicionDetectada: string;
  motivoBloqueo: string | null;
  mesesAdeudados: number;
  montoAdeudado: number;
  derivarACaja: boolean;
  enlacePdfDeuda?: string | null;
  comboAsignado?: ComboAsignadoDistintivo | null;
  alertas: AlertaRestriccion[];
  casosEspeciales: {
    fallecido: {
      activo: boolean;
      fuente: string | null;
      observaciones: string | null;
      fechaDefuncion: string | null;
    };
    transferido: {
      activo: boolean;
      expediente: string | null;
      departamentoOrigen: string | null;
      departamentoDestino: string | null;
      fechaSolicitud: string | null;
      fechaRegistro: string | null;
      habilitado: boolean | null;
    };
    fraccionamiento: {
      activo: boolean;
      idFraccionamiento: number | null;
      estado: string | null;
      nroCuotas: number;
      cuotasPagadas: number;
      deudaAportes: number;
      deudaMultas: number;
      mesInicialDeuda: string | null;
      fechaFraccionamiento: string | null;
      proximaFechaPago?: string | null;
      proximoMontoPago?: number | null;
      observacion: string | null;
    };
    temporal: { activo: boolean; detalle: string | null };
    suspendido: { activo: boolean; detalle: string | null };
    entregaPrevia: {
      existe: boolean;
      entregaId: number | null;
      codigo: string | null;
      fechaEntrega: string | null;
      entregadoPorNombre: string | null;
      localNombre?: string | null;
      numeroVale?: string | null;
      numeroPadron?: string | null;
      comboNombre?: string | null;
      comboImagenBase64?: string | null;
      itemsResumen?: string | null;
      tipoEntrega?: 'TITULAR' | 'TERCERO' | null;
      terceroNombreCompleto?: string | null;
      terceroDni?: string | null;
      codigoVerificacionTercero?: string | null;
    };
  };
  whatsappRapido: {
    celularNormalizado: string | null;
    mensaje: string;
    url: string | null;
  };
  autorizacionTerceroPrevia?: {
    autorizacionId: number;
    codigoVerificacion: string;
    urlVerificacion: string;
    estado: string;
    terceroDni: string;
    terceroNombreCompleto: string;
    terceroCelular: string | null;
    terceroParentesco: string | null;
    aceptaAutorizacionTercero: boolean;
    fechaAceptacionTercero: string | null;
    documentos: {
      cartaPoder: boolean;
      cartaPoderNombre: string | null;
      dniColegiado: boolean;
      dniColegiadoNombre: string | null;
      dniTercero: boolean;
      dniTerceroNombre: string | null;
    };
  } | null;
}

export interface SesionFirmaRemota {
  firmaRemotaId: number;
  estado: 'PENDIENTE' | 'FIRMADO' | 'EXPIRADO' | 'ANULADO';
  expiresAt: string;
  expiraEnMinutos?: number;
  celularDestino?: string;
  enlaceFirma?: string;
  whatsappUrl?: string | null;
  firmadoAt?: string | null;
  firmadoIp?: string | null;
  firmaBase64?: string | null;
}

export interface EntregaDistintivoDetalle {
  id: number;
  codigo: string;
  numeroVale?: string | null;
  numeroPadron?: string | null;
  campanaId: number;
  validacionId: number;
  firmaRemotaId: number;
  colegiadoId: string;
  dni: string;
  cip: string;
  nombreCompleto: string;
  capitulo: string;
  emailColegiado: string;
  celularColegiado: string;
  condicionColegiado: string;
  estadoValidacion: string;
  fechaEntrega: string;
  estado: 'ENTREGADO' | 'ANULADO';
  observaciones: string | null;
  motivoAnulacion: string | null;
  entregadoPor: string | null;
  entregadoPorNombre: string;
  anuladoPorNombre?: string | null;
  anuladoAt?: string | null;
  huella: {
    pngBase64: string;
    sha256: string;
    calidad: number | null;
    nfiq: number | null;
    dispositivo: string;
    capturadaAt: string | null;
  };
  firma: {
    base64: string;
    sha256: string;
    firmadoAt: string | null;
    firmadoIp: string | null;
  };
  items: {
    id?: number;
    tipoItem: string;
    nombreItem: string;
    entregado: boolean;
    cantidad: number;
    codigoReferencia: string | null;
  }[];
  notificacionEmail: {
    id: number | null;
    estado: string;
    intentos: number;
    enviadoAt: string | null;
    ultimoError: string | null;
  } | null;
  notificacionWhatsapp: {
    id: number | null;
    estado: string;
    intentos: number;
    enviadoAt: string | null;
    whatsappUrl: string | null;
  } | null;
}

export interface AutorizacionTerceroResult {
  autorizacionId: number;
  codigoVerificacion: string;
  urlVerificacion: string;
  expiresAt: string;
  emailEnviado: boolean;
  emailError: string | null;
  whatsappUrl: string | null;
  celularNormalizado: string | null;
}

export interface VerificacionPublicaTercero {
  encontrado: boolean;
  origen: 'ENTREGA' | 'AUTORIZACION';
  codigoConsulta: string;
  codigoEntrega: string | null;
  codigoVerificacion: string;
  estado: string;
  tipoEntrega: string;
  fechaEntrega: string | null;
  numeroVale?: string | null;
  numeroPadron: string | null;
  sede: string | null;
  entregadoPor: string | null;
  colegiado: {
    cip: string;
    dni: string;
    nombreCompleto: string;
    capitulo: string;
    condicion: string;
  };
  tercero: {
    dni: string | null;
    nombreCompleto: string | null;
    celular: string | null;
    parentesco: string | null;
  } | null;
  documentos: {
    cartaPoder: boolean;
    cartaPoderNombre: string | null;
    dniColegiado: boolean;
    dniColegiadoNombre: string | null;
    dniTercero: boolean;
    dniTerceroNombre: string | null;
  };
  puedeSubirDocumentos?: boolean;
  items: {
    nombreItem: string;
    cantidad: number;
    codigoReferencia: string | null;
  }[];
}

export interface ReporteDistintivoItem {
  id: number;
  codigo: string;
  numeroVale?: string | null;
  numeroPadron?: string | null;
  tipoEntrega?: 'TITULAR' | 'TERCERO';
  codigoVerificacionTercero?: string | null;
  terceroDni?: string | null;
  terceroNombreCompleto?: string | null;
  terceroCelular?: string | null;
  terceroParentesco?: string | null;
  tieneCartaPoder?: boolean;
  tieneDniColegiado?: boolean;
  tieneDniTercero?: boolean;
  regularizacionTerceroHabilitada?: boolean;
  cartaPoderNombre?: string | null;
  dniColegiadoNombre?: string | null;
  dniTerceroNombre?: string | null;
  colegiadoId: string;
  dni: string;
  cip: string;
  nombreCompleto: string;
  capitulo: string;
  emailColegiado: string;
  celularColegiado: string;
  condicionColegiado: string;
  estadoValidacion: string;
  fechaEntrega: string;
  estado: 'ENTREGADO' | 'ANULADO';
  observaciones: string | null;
  motivoAnulacion: string | null;
  entregadoPor: string | null;
  entregadoPorNombre: string;
  localId?: number | null;
  localCodigo?: string | null;
  localNombre?: string | null;
  almacenNombre?: string | null;
  huellaRegistrada: boolean;
  huellaPngBase64: string;
  huellaCalidad: number | null;
  huellaDispositivo: string | null;
  firmaRegistrada: boolean;
  firmaBase64: string;
  firmadoAt: string | null;
  items: {
    tipoItem: string;
    nombreItem: string;
    entregado: boolean;
    cantidad: number;
    codigoReferencia: string | null;
  }[];
  notificacionEmail: {
    id: number | null;
    estado: string;
    intentos: number;
    enviadoAt: string | null;
    ultimoError: string | null;
  };
  notificacionWhatsapp: {
    id: number | null;
    estado: string;
    intentos: number;
    enviadoAt: string | null;
    whatsappUrl: string | null;
  };
}

export interface ReporteDistintivoResponse {
  items: ReporteDistintivoItem[];
  totales: {
    totalRegistros: number;
    totalEntregados: number;
    totalAnulados: number;
    totalOrdinarios: number;
    totalVitalicios: number;
    totalEmailEnviados: number;
    totalWhatsappEnviados: number;
    totalConCartaPoder: number;
    totalSinCartaPoder: number;
  };
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
