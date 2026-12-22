export interface SunatUnidadMedida {
  id: number;
  codigoSunat: string;
  nombre: string;
  abreviatura: string;
  permiteDecimales: boolean;
  familia: string;
  nivelJerarquia: number;
  esUnidadMinima: boolean;
}

export interface AlmacenCategoria {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
}

export interface AlmacenCatalogos {
  unidades: SunatUnidadMedida[];
  categorias: AlmacenCategoria[];
}

export interface UnidadResumen {
  codigoSunat: string;
  abreviatura: string;
  nombre: string;
  factorConversion: number;
}

export interface ProductoListItem {
  id: number;
  codigo: string;
  codigoBarras: string;
  nombre: string;
  descripcion: string | null;
  categoriaId: number;
  categoriaCodigo: string;
  categoriaNombre: string;
  unidadBaseId: number;
  unidadBaseCodigo: string;
  unidadBaseNombre: string;
  unidadBaseAbreviatura: string;
  usaStock: boolean;
  stockMinimo: number;
  stockActualTotal: number;
  activo: boolean;
  motivoBaja: string | null;
  fechaBaja: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  totalUnidades: number;
  unidadCompra: UnidadResumen | null;
  unidadVenta: UnidadResumen | null;
}

export interface ProductoUnidadItem {
  id: number;
  unidadMedidaId: number;
  codigoSunat: string;
  unidadNombre: string;
  unidadAbreviatura: string;
  permiteDecimales: boolean;
  familia: string;
  nivelJerarquia: number;
  nivelOrden: number;
  unidadInferiorId: number | null;
  unidadInferiorCodigo: string | null;
  unidadInferiorNombre: string | null;
  unidadInferiorAbreviatura: string | null;
  cantidadPorInferior: number;
  factorConversion: number;
  esUnidadBase: boolean;
  esUnidadCompra: boolean;
  esUnidadVenta: boolean;
  precioCompraRef: number | null;
  precioVentaRef: number | null;
  codigoBarrasPresentacion: string | null;
  activo: boolean;
}

export interface SiguienteUnidadPermitida {
  id: number;
  codigoSunat: string;
  nombre: string;
  abreviatura: string;
  familia: string;
  nivelJerarquia: number;
  permiteDecimales: boolean;
}

export interface ProductoDetalle {
  id: number;
  codigo: string;
  codigoBarras: string;
  nombre: string;
  descripcion: string | null;
  categoriaId: number;
  categoriaCodigo: string;
  categoriaNombre: string;
  unidadBaseId: number;
  unidadBaseCodigo: string;
  unidadBaseNombre: string;
  unidadBaseAbreviatura: string;
  unidadBasePermiteDecimales: boolean;
  unidadBaseFamilia: string;
  nivelMaximo: number;
  usaStock: boolean;
  stockMinimo: number;
  stockActualTotal: number;
  almacenIds?: number[];
  activo: boolean;
  motivoBaja: string | null;
  fechaBaja: string | null;
  dadoDeBajaPor: string | null;
  creadoPor: string | null;
  actualizadoPor: string | null;
  createdAt: string;
  updatedAt: string;
  unidades: ProductoUnidadItem[];
  siguientesUnidadesPermitidas: SiguienteUnidadPermitida[];
}

export interface ProductoFormPayload {
  nombre: string;
  descripcion?: string;
  categoriaId?: number;
  unidadBaseId: number;
  usaStock: boolean;
  stockMinimo: number;
  precioCompraRef?: number | null;
  precioVentaRef?: number | null;
  almacenIds?: number[];
  unidadCompraId?: number | null;
  unidadVentaId?: number | null;
}

export interface AgregarConversionPayload {
  unidadMedidaId: number;
  equivalenciaUnidadBase: number;
  esUnidadCompra: boolean;
  esUnidadVenta?: boolean;
  precioCompraRef?: number | null;
  precioVentaRef?: number | null;
  codigoBarrasPresentacion?: string | null;
}

export interface ActualizarConversionPayload {
  equivalenciaUnidadBase: number;
  esUnidadCompra: boolean;
  esUnidadVenta?: boolean;
  precioCompraRef?: number | null;
  precioVentaRef?: number | null;
  codigoBarrasPresentacion?: string | null;
}

export interface ImpactoMovimientoResultado {
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  tipoMovimiento: 'ENTRADA' | 'SALIDA';
  cantidadMovimiento: number;
  unidad: {
    id: number;
    codigoSunat: string;
    nombre: string;
    abreviatura: string;
  };
  factorAUnidadBase: number;
  cantidadEnUnidadBase: number;
  variacionStockBase: number;
  unidadBase: {
    codigoSunat: string;
    nombre: string;
    abreviatura: string;
  };
}

export interface ConversionResultado {
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  cantidadOrigen: number;
  unidadOrigen: {
    id: number;
    codigoSunat: string;
    nombre: string;
    abreviatura: string;
  };
  cantidadUnidadBase: number;
  unidadBase: {
    codigoSunat: string;
    abreviatura: string;
  };
  cantidadDestino: number;
  unidadDestino: {
    id: number;
    codigoSunat: string;
    nombre: string;
    abreviatura: string;
  };
  factorConversionAplicado: number;
}

export type FormatoEtiqueta = '50x25' | '60x40' | '70x30' | 'a4';

// ============= SUBMÓDULO MERMAS, STOCK Y KARDEX =============

export interface AlmacenUbicacion {
  id: number;
  codigo: string;
  nombre: string;
  direccion: string | null;
  responsable: string | null;
}

export interface AlmacenMotivoMerma {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
}

export interface MermasCatalogos {
  almacenes: AlmacenUbicacion[];
  motivos: AlmacenMotivoMerma[];
}

export interface StockItem {
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  unidadBaseCodigo: string;
  unidadBaseAbreviatura: string;
  stockActual: number;
  stockMinimo: number;
  ultimaActualizacion: string | null;
}

export type EstadoMerma = 'BORRADOR' | 'CONFIRMADA' | 'ANULADA';

export interface MermaListItem {
  id: number;
  codigo: string;
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  unidadMedidaId: number;
  unidadCodigo: string;
  unidadAbreviatura: string;
  unidadBaseAbreviatura: string;
  motivoMermaId: number;
  motivoCodigo: string;
  motivoNombre: string;
  cantidad: number;
  factorConversion: number;
  cantidadBase: number;
  observacion: string;
  estado: EstadoMerma;
  fechaMerma: string | null;
  movimientoDescuentoId: number | null;
  movimientoReversionId: number | null;
  registradoPor: string | null;
  registradoPorNombre: string | null;
  confirmadoAt: string | null;
  anuladoAt: string | null;
}

export interface MovimientoKardex {
  id: number;
  tipoMovimiento: string;
  referenciaTipo: string | null;
  referenciaId: number | null;
  cantidadMovimiento: number;
  unidadCodigo: string;
  unidadAbreviatura: string;
  factorConversion: number;
  cantidadBase: number;
  variacionStock: number;
  stockAnterior: number;
  stockPosterior: number;
  observacion: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  createdAt: string;
}

export interface MermaDetalle {
  id: number;
  codigo: string;
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  productoId: number;
  productoCodigo: string;
  productoCodigoBarras: string;
  productoNombre: string;
  productoActivo: boolean;
  unidadMedidaId: number;
  unidadCodigo: string;
  unidadNombre: string;
  unidadAbreviatura: string;
  unidadBaseCodigo: string;
  unidadBaseNombre: string;
  unidadBaseAbreviatura: string;
  motivoMermaId: number;
  motivoCodigo: string;
  motivoNombre: string;
  cantidad: number;
  factorConversion: number;
  cantidadBase: number;
  observacion: string;
  estado: EstadoMerma;
  fechaMerma: string;
  movimientoDescuentoId: number | null;
  movimientoReversionId: number | null;
  motivoAnulacion: string | null;
  registradoPor: string | null;
  registradoPorNombre: string | null;
  confirmadoPor: string | null;
  confirmadoPorNombre: string | null;
  confirmadoAt: string | null;
  anuladoPor: string | null;
  anuladoPorNombre: string | null;
  anuladoAt: string | null;
  createdAt: string;
  updatedAt: string;
  stockDisponibleActual: number;
  movimientos: MovimientoKardex[];
}

// ============= CONFIGURACIÓN DE ALMACENES, LOCALES Y DIRECCIONES =============

export type TipoUbicacionAlmacen = 'ALMACEN' | 'LOCAL';

export interface DireccionAlmacenConfig {
  id?: number;
  etiqueta: string;
  esPrincipal: boolean;
  calle: string;
  numero: string;
  interior: string | null;
  referencia: string | null;
  distrito: string;
  provincia: string;
  pais: string;
  codigoPostal: string | null;
}

export interface HistorialAlmacenConfig {
  id: number;
  accion: string;
  usuarioId: string | null;
  usuarioNombre: string | null;
  valoresAnteriores: any | null;
  valoresNuevos: any | null;
  resumenCambio: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface LocalAsignadoResumen {
  id: number;
  codigo: string;
  nombre: string;
  activo: boolean;
  direccion?: string | null;
}

export interface AlmacenConfigListItem {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoUbicacionAlmacen;
  alcance: string;
  responsable: string | null;
  activo: boolean;
  direccionPrincipal: string;
  distritoPrincipal: string | null;
  provinciaPrincipal: string | null;
  paisPrincipal: string | null;
  totalDirecciones: number;
  localesAsignados?: LocalAsignadoResumen[];
  actualizadoPorNombre: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface AlmacenConfigDetalle {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoUbicacionAlmacen;
  alcance: string;
  responsable: string | null;
  direccionResumen: string | null;
  activo: boolean;
  actualizadoPor: string | null;
  actualizadoPorNombre: string | null;
  createdAt: string;
  updatedAt: string;
  localesAsignados?: LocalAsignadoResumen[];
  direcciones: DireccionAlmacenConfig[];
  historial: HistorialAlmacenConfig[];
}

export interface LocalListItem {
  id: number;
  codigo: string;
  nombre: string;
  alcance: string;
  responsable: string | null;
  telefono: string | null;
  almacenId: number | null;
  almacenCodigo: string | null;
  almacenNombre: string | null;
  almacenActivo: boolean | null;
  activo: boolean;
  direccionPrincipal: string;
  distritoPrincipal: string | null;
  provinciaPrincipal: string | null;
  paisPrincipal: string | null;
  totalDirecciones: number;
  actualizadoPorNombre: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface LocalDetalle {
  id: number;
  codigo: string;
  nombre: string;
  alcance: string;
  responsable: string | null;
  telefono: string | null;
  direccionResumen: string | null;
  almacenId: number | null;
  almacenCodigo: string | null;
  almacenNombre: string | null;
  almacenActivo: boolean | null;
  activo: boolean;
  actualizadoPor: string | null;
  actualizadoPorNombre: string | null;
  createdAt: string;
  updatedAt: string;
  direcciones: DireccionAlmacenConfig[];
  historial: HistorialAlmacenConfig[];
}

// ============= KARDEX INTEGRAL =============

export interface KardexCatalogos {
  almacenes: AlmacenUbicacion[];
  locales: {
    id: number;
    codigo: string;
    nombre: string;
    almacenId: number | null;
    almacenCodigo: string | null;
    almacenNombre: string | null;
  }[];
  productos: {
    id: number;
    codigo: string;
    nombre: string;
    unidadBaseAbreviatura: string;
  }[];
  tiposMovimiento: string[];
  referenciasTipo: string[];
}

export interface KardexMovimientoItem {
  id: number;
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  tipoMovimiento: string;
  referenciaTipo: string | null;
  referenciaId: number | null;
  referenciaCodigo: string | null;
  unidadMedidaId: number;
  unidadCodigo: string;
  unidadAbreviatura: string;
  unidadBaseAbreviatura: string;
  cantidadMovimiento: number;
  factorConversion: number;
  cantidadBase: number;
  variacionStock: number;
  stockAnterior: number;
  stockPosterior: number;
  observacion: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  createdAt: string;
}

export interface KardexResumen {
  totalMovimientos: number;
  totalEntradasBase: number;
  totalSalidasBase: number;
  variacionNetaBase: number;
}

// ============= TRANSFERENCIAS ENTRE ALMACENES =============

export type EstadoTransferencia = 'BORRADOR' | 'EN_TRANSITO' | 'RECIBIDA' | 'ANULADA';

export interface MotivoTransferenciaCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  requiereLocalDestino: boolean;
}

export interface TransferenciasCatalogos {
  almacenes: AlmacenUbicacion[];
  locales: {
    id: number;
    codigo: string;
    nombre: string;
    almacenId: number | null;
    almacenCodigo: string | null;
    almacenNombre: string | null;
  }[];
  motivos: MotivoTransferenciaCatalogo[];
}

export interface TransferenciaListItem {
  id: number;
  codigo: string;
  almacenOrigenId: number;
  almacenOrigenCodigo: string;
  almacenOrigenNombre: string;
  almacenDestinoId: number;
  almacenDestinoCodigo: string;
  almacenDestinoNombre: string;
  motivoTransferenciaId: number;
  motivoCodigo: string;
  motivoNombre: string;
  localDestinoId: number | null;
  localDestinoCodigo: string | null;
  localDestinoNombre: string | null;
  fechaTransferencia: string | null;
  referenciaDocumento: string | null;
  observacion: string | null;
  estado: EstadoTransferencia;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  despachadoAt: string | null;
  recibidoAt: string | null;
  anuladoAt: string | null;
  totalLineas: number;
  totalCantidadBase: number;
}

export interface TransferenciaDetalleLinea {
  id: number;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  productoActivo: boolean;
  unidadMedidaId: number;
  unidadCodigo: string;
  unidadNombre: string;
  unidadAbreviatura: string;
  unidadBaseAbreviatura: string;
  cantidad: number;
  factorConversion: number;
  cantidadBase: number;
  observacion: string | null;
  movimientoSalidaId: number | null;
  movimientoEntradaId: number | null;
  movimientoReversionOrigenId: number | null;
  movimientoReversionDestinoId: number | null;
  stockActualOrigen: number;
  stockActualDestino: number;
}

export interface TransferenciaDetalle {
  id: number;
  codigo: string;
  almacenOrigenId: number;
  almacenOrigenCodigo: string;
  almacenOrigenNombre: string;
  almacenDestinoId: number;
  almacenDestinoCodigo: string;
  almacenDestinoNombre: string;
  motivoTransferenciaId: number;
  motivoCodigo: string;
  motivoNombre: string;
  motivoRequiereLocal: boolean;
  localDestinoId: number | null;
  localDestinoCodigo: string | null;
  localDestinoNombre: string | null;
  fechaTransferencia: string;
  referenciaDocumento: string | null;
  observacion: string | null;
  estado: EstadoTransferencia;
  motivoAnulacion: string | null;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  despachadoPor: string | null;
  despachadoPorNombre: string | null;
  despachadoAt: string | null;
  recibidoPor: string | null;
  recibidoPorNombre: string | null;
  recibidoAt: string | null;
  anuladoPor: string | null;
  anuladoPorNombre: string | null;
  anuladoAt: string | null;
  createdAt: string;
  updatedAt: string;
  detalles: TransferenciaDetalleLinea[];
  movimientos: {
    id: number;
    almacenId: number;
    almacenNombre: string;
    productoId: number;
    productoCodigo: string;
    productoNombre: string;
    tipoMovimiento: string;
    cantidadMovimiento: number;
    unidadAbreviatura: string;
    unidadBaseAbreviatura: string;
    factorConversion: number;
    cantidadBase: number;
    variacionStock: number;
    stockAnterior: number;
    stockPosterior: number;
    observacion: string | null;
    usuarioNombre: string | null;
    createdAt: string;
  }[];
}

// ============= SUBMÓDULO INGRESOS DE ALMACÉN =============

export type EstadoIngreso = 'BORRADOR' | 'CONFIRMADO' | 'ANULADO';

export type TipoDocumentoIngreso =
  | 'FACTURA'
  | 'BOLETA'
  | 'GUIA_REMISION'
  | 'ORDEN_COMPRA'
  | 'RECIBO'
  | 'NOTA_CREDITO'
  | 'OTRO';

export interface TipoIngresoCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  requiereDocumento: boolean;
  descripcion: string | null;
}

export interface OrigenIngresoCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  requiereEntidad: boolean;
  descripcion: string | null;
}

export interface UsuarioReceptorCatalogo {
  id: string;
  username: string;
  nombreCompleto: string;
  rol: string;
}

export interface IngresosCatalogos {
  almacenes: AlmacenUbicacion[];
  tiposIngreso: TipoIngresoCatalogo[];
  origenesIngreso: OrigenIngresoCatalogo[];
  usuarios: UsuarioReceptorCatalogo[];
}

export interface IngresoListItem {
  id: number;
  codigo: string;
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  fechaRecepcion: string | null;
  recibidoPor: string | null;
  recibidoPorNombre: string | null;
  tipoIngresoId: number;
  tipoIngresoCodigo: string;
  tipoIngresoNombre: string;
  origenIngresoId: number;
  origenIngresoCodigo: string;
  origenIngresoNombre: string;
  entidadOrigen: string | null;
  entidadDocumento: string | null;
  tipoDocumento: TipoDocumentoIngreso | null;
  numeroDocumento: string | null;
  llegoDocumento: boolean;
  motivoSinDocumento: string | null;
  observaciones: string | null;
  estado: EstadoIngreso;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  confirmadoAt: string | null;
  anuladoAt: string | null;
  totalLineas: number;
  totalCantidadBase: number;
  montoTotal: number;
  totalAdjuntos: number;
}

export interface IngresoDetalleLinea {
  id: number;
  productoId: number;
  productoCodigo: string;
  productoCodigoBarras: string;
  productoNombre: string;
  productoActivo: boolean;
  unidadMedidaId: number;
  unidadCodigo: string;
  unidadNombre: string;
  unidadAbreviatura: string;
  unidadBaseCodigo: string;
  unidadBaseAbreviatura: string;
  cantidad: number;
  factorConversion: number;
  cantidadBase: number;
  costoUnitario: number | null;
  subtotalCosto: number | null;
  lote: string | null;
  numeroSerie: string | null;
  fechaVencimiento: string | null;
  observacion: string | null;
  movimientoIngresoId: number | null;
  movimientoReversionId: number | null;
  stockActualAlmacen: number;
}

export interface IngresoAdjuntoMeta {
  id: number;
  nombreArchivo: string;
  mimeType: string;
  tamanoBytes: number;
  descripcion: string | null;
  subidoPor: string | null;
  subidoPorNombre: string | null;
  createdAt: string;
}

export interface IngresoMovimientoKardex {
  id: number;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  tipoMovimiento: string;
  referenciaTipo: string | null;
  referenciaId: number | null;
  cantidadMovimiento: number;
  unidadCodigo: string;
  unidadAbreviatura: string;
  unidadBaseAbreviatura: string;
  factorConversion: number;
  cantidadBase: number;
  variacionStock: number;
  stockAnterior: number;
  stockPosterior: number;
  observacion: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  createdAt: string;
}

export interface IngresoDetalle {
  id: number;
  codigo: string;
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  fechaRecepcion: string;
  recibidoPor: string | null;
  recibidoPorNombre: string | null;
  tipoIngresoId: number;
  tipoIngresoCodigo: string;
  tipoIngresoNombre: string;
  tipoRequiereDocumento: boolean;
  origenIngresoId: number;
  origenIngresoCodigo: string;
  origenIngresoNombre: string;
  origenRequiereEntidad: boolean;
  entidadOrigen: string | null;
  entidadDocumento: string | null;
  tipoDocumento: TipoDocumentoIngreso | null;
  numeroDocumento: string | null;
  llegoDocumento: boolean;
  motivoSinDocumento: string | null;
  observaciones: string | null;
  estado: EstadoIngreso;
  motivoAnulacion: string | null;
  creadoPor: string | null;
  creadoPorNombre: string | null;
  confirmadoPor: string | null;
  confirmadoPorNombre: string | null;
  confirmadoAt: string | null;
  anuladoPor: string | null;
  anuladoPorNombre: string | null;
  anuladoAt: string | null;
  createdAt: string;
  updatedAt: string;
  totalLineas: number;
  totalCantidadBase: number;
  montoTotal: number;
  detalles: IngresoDetalleLinea[];
  adjuntos: IngresoAdjuntoMeta[];
  movimientos: IngresoMovimientoKardex[];
}

export interface ReporteIngresoLinea {
  detalleId: number;
  ingresoId: number;
  ingresoCodigo: string;
  fechaRecepcion: string;
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  unidadMedidaId: number;
  unidadCodigo: string;
  unidadAbreviatura: string;
  unidadBaseAbreviatura: string;
  cantidad: number;
  factorConversion: number;
  cantidadBase: number;
  costoUnitario: number | null;
  subtotalCosto: number | null;
  lote: string | null;
  numeroSerie: string | null;
  fechaVencimiento: string | null;
  origenCodigo: string;
  origenNombre: string;
  entidadOrigen: string | null;
  entidadDocumento: string | null;
  tipoIngresoCodigo: string;
  tipoIngresoNombre: string;
  tipoDocumento: TipoDocumentoIngreso | null;
  numeroDocumento: string | null;
  llegoDocumento: boolean;
  motivoSinDocumento: string | null;
  recibidoPor: string | null;
  recibidoPorNombre: string | null;
  estado: EstadoIngreso;
  observacionLinea: string | null;
  observacionesCabecera: string | null;
  totalAdjuntos: number;
}

export interface ReporteTotalProducto {
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  unidadBaseAbreviatura: string;
  totalIngresos: number;
  totalLineas: number;
  totalCantidadBase: number;
  totalCosto: number;
}

export interface ReporteTotalFecha {
  fecha: string;
  totalIngresos: number;
  totalLineas: number;
  totalCantidadBase: number;
  totalCosto: number;
}

export interface ReporteIngresosResumen {
  totalIngresos: number;
  totalLineas: number;
  totalCantidadBase: number;
  totalCosto: number;
  ingresosConDocumento: number;
  ingresosSinDocumento: number;
}

export interface ReporteIngresosResponse {
  items: ReporteIngresoLinea[];
  totalesPorProducto: ReporteTotalProducto[];
  totalesPorFecha: ReporteTotalFecha[];
  resumen: ReporteIngresosResumen;
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

// ============= SUBMÓDULO COMBOS (KITS / PAQUETES) =============

export interface ComboComponenteItem {
  id: number;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  productoActivo: boolean;
  usaStock: boolean;
  unidadBaseId: number;
  unidadBaseAbreviatura: string;
  cantidad: number;
  precioCompraRef: number | null;
  precioVentaRef: number | null;
  stockPorAlmacen: Record<number, number>;
  stockTotal: number;
}

export interface ComboAlmacenItem {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  categoriaId: number | null;
  categoriaNombre: string | null;
  precioCompraManual: number | null;
  precioVentaManual: number | null;
  imagenBase64?: string | null;
  costoCalculado: number;
  precioCalculado: number;
  costoEfectivo: number;
  precioEfectivo: number;
  activo: boolean;
  motivoBaja: string | null;
  fechaBaja: string | null;
  createdAt: string;
  updatedAt: string;
  componentes: ComboComponenteItem[];
  requiereControlStock: boolean;
  stockPorAlmacen: Record<number, number | null>;
  stockDisponibleAlmacen: number | null;
  stockTotalDisponible: number | null;
  tieneComponenteInactivo: boolean;
  alertaComponentes: string | null;
}

export interface ValidacionStockComboResult {
  comboId: number;
  comboCodigo: string;
  comboNombre: string;
  almacenId: number;
  cantidadCombos: number;
  disponible: boolean;
  stockMaximoCombo: number | null;
  mensajeError: string | null;
  faltantes: {
    productoId: number;
    productoCodigo: string;
    productoNombre: string;
    unidadBaseAbreviatura: string;
    stockDisponible: number;
    cantidadRequerida: number;
    productoActivo: boolean;
  }[];
  componentes: {
    productoId: number;
    productoCodigo: string;
    productoNombre: string;
    unidadBaseAbreviatura: string;
    cantidadPorCombo: number;
    cantidadRequerida: number;
    stockDisponible: number;
    suficiente: boolean;
    productoActivo: boolean;
    usaStock: boolean;
  }[];
}
