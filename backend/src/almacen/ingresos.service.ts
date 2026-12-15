import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  AnularIngresoDto,
  CrearIngresoDto,
  EditarIngresoDto,
  IngresoAdjuntoInputDto,
  ListarIngresosQueryDto,
  MIME_TYPES_ADJUNTO_PERMITIDOS,
} from './dto/ingreso.dto';

const MAX_ADJUNTO_BYTES = 5 * 1024 * 1024; // 5 MB por archivo

export type EstadoIngreso = 'BORRADOR' | 'CONFIRMADO' | 'ANULADO';

export interface IngresoDetalleLineaView {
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

export interface IngresoAdjuntoMetaView {
  id: number;
  nombreArchivo: string;
  mimeType: string;
  tamanoBytes: number;
  descripcion: string | null;
  subidoPor: string | null;
  subidoPorNombre: string | null;
  createdAt: string;
}

export interface IngresoMovimientoKardexView {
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

export interface IngresoDetalleView {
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
  tipoDocumento: string | null;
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
  detalles: IngresoDetalleLineaView[];
  adjuntos: IngresoAdjuntoMetaView[];
  movimientos: IngresoMovimientoKardexView[];
}

export interface ReporteIngresoLineaView {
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
  tipoDocumento: string | null;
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

export interface ReporteTotalProductoView {
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  unidadBaseAbreviatura: string;
  totalIngresos: number;
  totalLineas: number;
  totalCantidadBase: number;
  totalCosto: number;
}

export interface ReporteTotalFechaView {
  fecha: string;
  totalIngresos: number;
  totalLineas: number;
  totalCantidadBase: number;
  totalCosto: number;
}

export interface ReporteIngresosResumenView {
  totalIngresos: number;
  totalLineas: number;
  totalCantidadBase: number;
  totalCosto: number;
  ingresosConDocumento: number;
  ingresosSinDocumento: number;
}

function sanitizePdfText(text: string): string {
  return String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

function truncatePdfText(text: string, maxLen: number): string {
  const clean = sanitizePdfText(text);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 3)).trim()}...`;
}

function escapeCsvCell(value: any): string {
  if (value === null || value === undefined) return '';
  const str = String(value).replace(/\r\n|\r|\n/g, ' ');
  if (/[",;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

@Injectable()
export class IngresosService {
  private readonly logger = new Logger(IngresosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private toNum(val: any, fallback = 0): number {
    if (val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  private toNullableNum(val: any): number | null {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  private toBool(val: any): boolean {
    return val === true || val === 1 || val === '1' || val === 'true';
  }

  private parseJsonSafe<T>(raw: any, fallback: T): T {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private sanitizarAdjuntos(adjuntos?: IngresoAdjuntoInputDto[]) {
    if (!adjuntos || adjuntos.length === 0) return [];
    const allowed = new Set<string>(MIME_TYPES_ADJUNTO_PERMITIDOS);

    return adjuntos.map((adj) => {
      const mimeType = String(adj.mimeType || '').toLowerCase().trim();
      if (!allowed.has(mimeType)) {
        throw new BadRequestException(
          `El tipo de archivo "${mimeType}" no está permitido. Use PDF, JPG, PNG o WEBP.`,
        );
      }

      const rawB64 = String(adj.contenidoBase64 || '').trim();
      const base64Clean = rawB64.includes(',') ? rawB64.split(',').pop()!.trim() : rawB64;
      if (!base64Clean || base64Clean.length < 10) {
        throw new BadRequestException(`El archivo adjunto "${adj.nombreArchivo}" está vacío o dañado.`);
      }

      const buf = Buffer.from(base64Clean, 'base64');
      if (buf.length <= 0) {
        throw new BadRequestException(`El archivo adjunto "${adj.nombreArchivo}" no contiene datos válidos.`);
      }
      if (buf.length > MAX_ADJUNTO_BYTES) {
        throw new BadRequestException(
          `El archivo "${adj.nombreArchivo}" supera el tamaño máximo permitido de 5 MB.`,
        );
      }

      return {
        nombreArchivo: String(adj.nombreArchivo || 'documento').trim().slice(0, 255),
        mimeType,
        tamanoBytes: buf.length,
        contenidoBase64: base64Clean,
        descripcion: adj.descripcion?.trim().slice(0, 300) || null,
      };
    });
  }

  private mapDetalleRow(r: any): IngresoDetalleView {
    const detallesRaw = this.parseJsonSafe<any[]>(r.detalles_json, []);
    const adjuntosRaw = this.parseJsonSafe<any[]>(r.adjuntos_json, []);
    const movsRaw = this.parseJsonSafe<any[]>(r.movimientos_json, []);

    const detalles: IngresoDetalleLineaView[] = detallesRaw.map((d) => ({
      id: this.toNum(d.id),
      productoId: this.toNum(d.productoId),
      productoCodigo: String(d.productoCodigo || ''),
      productoCodigoBarras: String(d.productoCodigoBarras || ''),
      productoNombre: String(d.productoNombre || ''),
      productoActivo: this.toBool(d.productoActivo),
      unidadMedidaId: this.toNum(d.unidadMedidaId),
      unidadCodigo: String(d.unidadCodigo || ''),
      unidadNombre: String(d.unidadNombre || ''),
      unidadAbreviatura: String(d.unidadAbreviatura || ''),
      unidadBaseCodigo: String(d.unidadBaseCodigo || ''),
      unidadBaseAbreviatura: String(d.unidadBaseAbreviatura || ''),
      cantidad: this.toNum(d.cantidad),
      factorConversion: this.toNum(d.factorConversion, 1),
      cantidadBase: this.toNum(d.cantidadBase),
      costoUnitario: this.toNullableNum(d.costoUnitario),
      subtotalCosto: this.toNullableNum(d.subtotalCosto),
      lote: d.lote ?? null,
      numeroSerie: d.numeroSerie ?? null,
      fechaVencimiento: d.fechaVencimiento ?? null,
      observacion: d.observacion ?? null,
      movimientoIngresoId: this.toNullableNum(d.movimientoIngresoId),
      movimientoReversionId: this.toNullableNum(d.movimientoReversionId),
      stockActualAlmacen: this.toNum(d.stockActualAlmacen, 0),
    }));

    const adjuntos: IngresoAdjuntoMetaView[] = adjuntosRaw.map((a) => ({
      id: this.toNum(a.id),
      nombreArchivo: String(a.nombreArchivo || ''),
      mimeType: String(a.mimeType || 'application/octet-stream'),
      tamanoBytes: this.toNum(a.tamanoBytes),
      descripcion: a.descripcion ?? null,
      subidoPor: a.subidoPor ?? null,
      subidoPorNombre: a.subidoPorNombre ?? null,
      createdAt: a.createdAt ? new Date(a.createdAt).toISOString() : new Date().toISOString(),
    }));

    const movimientos: IngresoMovimientoKardexView[] = movsRaw.map((m) => ({
      id: this.toNum(m.id),
      productoId: this.toNum(m.productoId),
      productoCodigo: String(m.productoCodigo || ''),
      productoNombre: String(m.productoNombre || ''),
      tipoMovimiento: String(m.tipoMovimiento || ''),
      referenciaTipo: m.referenciaTipo ?? null,
      referenciaId: this.toNullableNum(m.referenciaId),
      cantidadMovimiento: this.toNum(m.cantidadMovimiento),
      unidadCodigo: String(m.unidadCodigo || ''),
      unidadAbreviatura: String(m.unidadAbreviatura || ''),
      unidadBaseAbreviatura: String(m.unidadBaseAbreviatura || ''),
      factorConversion: this.toNum(m.factorConversion, 1),
      cantidadBase: this.toNum(m.cantidadBase),
      variacionStock: this.toNum(m.variacionStock),
      stockAnterior: this.toNum(m.stockAnterior),
      stockPosterior: this.toNum(m.stockPosterior),
      observacion: m.observacion ?? null,
      usuarioId: m.usuarioId ?? null,
      usuarioNombre: m.usuarioNombre ?? null,
      createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
    }));

    const totalCantidadBase = Number(
      detalles.reduce((acc, item) => acc + item.cantidadBase, 0).toFixed(4),
    );
    const montoTotal = Number(
      detalles.reduce((acc, item) => acc + (item.subtotalCosto ?? 0), 0).toFixed(2),
    );

    return {
      id: this.toNum(r.id),
      codigo: String(r.codigo || ''),
      almacenId: this.toNum(r.almacen_id),
      almacenCodigo: String(r.almacen_codigo || ''),
      almacenNombre: String(r.almacen_nombre || ''),
      fechaRecepcion: r.fecha_recepcion
        ? new Date(r.fecha_recepcion).toISOString()
        : new Date().toISOString(),
      recibidoPor: r.recibido_por ?? null,
      recibidoPorNombre: r.recibido_por_nombre ?? null,
      tipoIngresoId: this.toNum(r.tipo_ingreso_id),
      tipoIngresoCodigo: String(r.tipo_ingreso_codigo || ''),
      tipoIngresoNombre: String(r.tipo_ingreso_nombre || ''),
      tipoRequiereDocumento: this.toBool(r.tipo_requiere_documento),
      origenIngresoId: this.toNum(r.origen_ingreso_id),
      origenIngresoCodigo: String(r.origen_ingreso_codigo || ''),
      origenIngresoNombre: String(r.origen_ingreso_nombre || ''),
      origenRequiereEntidad: this.toBool(r.origen_requiere_entidad),
      entidadOrigen: r.entidad_origen ?? null,
      entidadDocumento: r.entidad_documento ?? null,
      tipoDocumento: r.tipo_documento ?? null,
      numeroDocumento: r.numero_documento ?? null,
      llegoDocumento: this.toBool(r.llego_documento),
      motivoSinDocumento: r.motivo_sin_documento ?? null,
      observaciones: r.observaciones ?? null,
      estado: String(r.estado || 'BORRADOR') as EstadoIngreso,
      motivoAnulacion: r.motivo_anulacion ?? null,
      creadoPor: r.creado_por ?? null,
      creadoPorNombre: r.creado_por_nombre ?? null,
      confirmadoPor: r.confirmado_por ?? null,
      confirmadoPorNombre: r.confirmado_por_nombre ?? null,
      confirmadoAt: r.confirmado_at ? new Date(r.confirmado_at).toISOString() : null,
      anuladoPor: r.anulado_por ?? null,
      anuladoPorNombre: r.anulado_por_nombre ?? null,
      anuladoAt: r.anulado_at ? new Date(r.anulado_at).toISOString() : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      totalLineas: detalles.length,
      totalCantidadBase,
      montoTotal,
      detalles,
      adjuntos,
      movimientos,
    };
  }

  private mapSqlError(err: any): never {
    if (
      err instanceof BadRequestException ||
      err instanceof NotFoundException ||
      err instanceof ConflictException
    ) {
      throw err;
    }

    const rawCode = String(err?.meta?.code || '');
    const rawMsg = String(err?.meta?.message || err?.message || '');
    const customMatch = rawMsg.match(/Message:\s*([^\r\n]+)/i);
    const extracted = customMatch ? customMatch[1].trim() : rawMsg;

    if (rawCode === '51111' || rawMsg.includes('51111') || extracted.includes('ingreso de almacén solicitado no existe')) {
      throw new NotFoundException(extracted);
    }

    if (
      rawCode === '51114' ||
      rawMsg.includes('51114') ||
      extracted.includes('Stock insuficiente para revertir')
    ) {
      throw new ConflictException(extracted);
    }

    if (
      rawCode === '51112' ||
      rawMsg.includes('51112') ||
      extracted.includes('ya se encuentra en estado ANULADO') ||
      extracted.includes('estado BORRADOR')
    ) {
      throw new ConflictException(extracted);
    }

    if (
      /^511[01]\d$/.test(rawCode) ||
      /511[01]\d/.test(rawMsg) ||
      extracted.includes('requiere documento') ||
      extracted.includes('exige registrar') ||
      extracted.includes('sin al menos un producto') ||
      extracted.includes('estrictamente mayor a cero') ||
      extracted.includes('motivo de anulación') ||
      extracted.includes('motivo de ingreso sin documento') ||
      extracted.includes('no llegó documento') ||
      extracted.includes('proveedor o entidad') ||
      extracted.includes('costo unitario') ||
      extracted.includes('unidades de medida') ||
      extracted.includes('almacén') ||
      extracted.includes('usuario receptor')
    ) {
      throw new BadRequestException(extracted);
    }

    this.logger.error(`[IngresosService SQL Error] code=${rawCode} msg=${rawMsg}`);
    throw new InternalServerErrorException(
      'Error al ejecutar la operación de Ingresos de Almacén en base de datos.',
    );
  }

  async listarCatalogosIngresos() {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_catalogos_ingresos`,
      );
      const row = rows?.[0];
      return {
        almacenes: this.parseJsonSafe<any[]>(row?.almacenes_json, []),
        tiposIngreso: this.parseJsonSafe<any[]>(row?.tipos_ingreso_json, []),
        origenesIngreso: this.parseJsonSafe<any[]>(row?.origenes_ingreso_json, []),
        usuarios: this.parseJsonSafe<any[]>(row?.usuarios_json, []),
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async listarIngresos(query: ListarIngresosQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const estado = query.estado || 'TODOS';
    const llegoDocumento = query.llegoDocumento || 'TODOS';
    const search = query.search?.trim() || null;
    const proveedor = query.proveedor?.trim() || null;
    const numeroDocumento = query.numeroDocumento?.trim() || null;
    const recibidoPor = query.recibidoPor?.trim() || null;

    const fechaDesdeSql = query.fechaDesde
      ? Prisma.sql`${query.fechaDesde.slice(0, 10)}`
      : Prisma.sql`NULL`;
    const fechaHastaSql = query.fechaHasta
      ? Prisma.sql`${query.fechaHasta.slice(0, 10)}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_ingresos
          @search = ${search},
          @almacen_id = ${query.almacenId ?? null},
          @producto_id = ${query.productoId ?? null},
          @tipo_ingreso_id = ${query.tipoIngresoId ?? null},
          @origen_ingreso_id = ${query.origenIngresoId ?? null},
          @proveedor = ${proveedor},
          @numero_documento = ${numeroDocumento},
          @llego_documento = ${llegoDocumento},
          @recibido_por = ${recibidoPor},
          @estado = ${estado},
          @fecha_desde = ${fechaDesdeSql},
          @fecha_hasta = ${fechaHastaSql},
          @page = ${page},
          @limit = ${limit}`,
      );

      const total = rows.length > 0 ? this.toNum(rows[0].total_registros, 0) : 0;
      const items = rows.map((r) => ({
        id: this.toNum(r.id),
        codigo: String(r.codigo || ''),
        almacenId: this.toNum(r.almacen_id),
        almacenCodigo: String(r.almacen_codigo || ''),
        almacenNombre: String(r.almacen_nombre || ''),
        fechaRecepcion: r.fecha_recepcion ? new Date(r.fecha_recepcion).toISOString() : null,
        recibidoPor: r.recibido_por ?? null,
        recibidoPorNombre: r.recibido_por_nombre ?? null,
        tipoIngresoId: this.toNum(r.tipo_ingreso_id),
        tipoIngresoCodigo: String(r.tipo_ingreso_codigo || ''),
        tipoIngresoNombre: String(r.tipo_ingreso_nombre || ''),
        origenIngresoId: this.toNum(r.origen_ingreso_id),
        origenIngresoCodigo: String(r.origen_ingreso_codigo || ''),
        origenIngresoNombre: String(r.origen_ingreso_nombre || ''),
        entidadOrigen: r.entidad_origen ?? null,
        entidadDocumento: r.entidad_documento ?? null,
        tipoDocumento: r.tipo_documento ?? null,
        numeroDocumento: r.numero_documento ?? null,
        llegoDocumento: this.toBool(r.llego_documento),
        motivoSinDocumento: r.motivo_sin_documento ?? null,
        observaciones: r.observaciones ?? null,
        estado: String(r.estado || 'BORRADOR') as EstadoIngreso,
        creadoPor: r.creado_por ?? null,
        creadoPorNombre: r.creado_por_nombre ?? null,
        confirmadoAt: r.confirmado_at ? new Date(r.confirmado_at).toISOString() : null,
        anuladoAt: r.anulado_at ? new Date(r.anulado_at).toISOString() : null,
        totalLineas: this.toNum(r.total_lineas),
        totalCantidadBase: this.toNum(r.total_cantidad_base),
        montoTotal: this.toNum(r.monto_total),
        totalAdjuntos: this.toNum(r.total_adjuntos),
      }));

      return {
        items,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async obtenerIngresoDetalle(id: number): Promise<IngresoDetalleView> {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_obtener_ingreso_detalle @ingreso_id = ${id}`,
      );
      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró el ingreso de almacén con ID ${id}.`);
      }
      return this.mapDetalleRow(rows[0]);
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async registrarIngreso(
    dto: CrearIngresoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<IngresoDetalleView> {
    if (!dto.detalles || dto.detalles.length === 0) {
      throw new BadRequestException('Debe agregar al menos un producto al ingreso.');
    }

    const adjuntosLimpios = this.sanitizarAdjuntos(dto.adjuntos);
    const fechaRecepcionSql = dto.fechaRecepcion
      ? Prisma.sql`${new Date(dto.fechaRecepcion)}`
      : Prisma.sql`NULL`;

    const detallesJson = JSON.stringify(
      dto.detalles.map((d) => ({
        productoId: d.productoId,
        unidadMedidaId: d.unidadMedidaId,
        cantidad: d.cantidad,
        costoUnitario: d.costoUnitario ?? null,
        lote: d.lote?.trim() || null,
        numeroSerie: d.numeroSerie?.trim() || null,
        fechaVencimiento: d.fechaVencimiento ? d.fechaVencimiento.slice(0, 10) : null,
        observacion: d.observacion?.trim() || null,
      })),
    );
    const adjuntosJson = adjuntosLimpios.length > 0 ? JSON.stringify(adjuntosLimpios) : null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_registrar_ingreso
          @almacen_id = ${dto.almacenId},
          @fecha_recepcion = ${fechaRecepcionSql},
          @recibido_por = ${dto.recibidoPor?.trim() || userId || null},
          @tipo_ingreso_id = ${dto.tipoIngresoId},
          @origen_ingreso_id = ${dto.origenIngresoId ?? null},
          @entidad_origen = ${dto.entidadOrigen?.trim() || null},
          @entidad_documento = ${dto.entidadDocumento?.trim() || null},
          @tipo_documento = ${dto.tipoDocumento || null},
          @numero_documento = ${dto.numeroDocumento?.trim() || null},
          @llego_documento = ${dto.llegoDocumento === undefined ? 1 : dto.llegoDocumento ? 1 : 0},
          @motivo_sin_documento = ${dto.motivoSinDocumento?.trim() || null},
          @observaciones = ${dto.observaciones?.trim() || null},
          @detalles_json = ${detallesJson},
          @adjuntos_json = ${adjuntosJson},
          @confirmar_inmediatamente = ${dto.confirmarInmediatamente ? 1 : 0},
          @usuario_id = ${userId || null}`,
      );

      const ingreso = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'almacen_ingreso',
        entityId: String(ingreso.id),
        changes: {
          subAction: dto.confirmarInmediatamente
            ? 'CREAR_Y_CONFIRMAR_INGRESO'
            : 'CREAR_INGRESO_BORRADOR',
          new: {
            codigo: ingreso.codigo,
            estado: ingreso.estado,
            almacenId: ingreso.almacenId,
            tipoIngresoCodigo: ingreso.tipoIngresoCodigo,
            origenIngresoCodigo: ingreso.origenIngresoCodigo,
            entidadOrigen: ingreso.entidadOrigen,
            llegoDocumento: ingreso.llegoDocumento,
            numeroDocumento: ingreso.numeroDocumento,
            observaciones: ingreso.observaciones,
            totalLineas: ingreso.totalLineas,
            totalCantidadBase: ingreso.totalCantidadBase,
            montoTotal: ingreso.montoTotal,
            totalAdjuntos: ingreso.adjuntos.length,
          },
        },
        ipAddress,
        userAgent,
      });

      return ingreso;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async editarIngreso(
    id: number,
    dto: EditarIngresoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<IngresoDetalleView> {
    const anterior = await this.obtenerIngresoDetalle(id);
    if (anterior.estado !== 'BORRADOR') {
      throw new ConflictException(
        `Solo se pueden editar ingresos en estado BORRADOR (estado actual: ${anterior.estado}).`,
      );
    }

    const adjuntosLimpios = this.sanitizarAdjuntos(dto.adjuntosNuevos);
    const fechaRecepcionSql = dto.fechaRecepcion
      ? Prisma.sql`${new Date(dto.fechaRecepcion)}`
      : Prisma.sql`NULL`;

    const detallesJson = JSON.stringify(
      dto.detalles.map((d) => ({
        productoId: d.productoId,
        unidadMedidaId: d.unidadMedidaId,
        cantidad: d.cantidad,
        costoUnitario: d.costoUnitario ?? null,
        lote: d.lote?.trim() || null,
        numeroSerie: d.numeroSerie?.trim() || null,
        fechaVencimiento: d.fechaVencimiento ? d.fechaVencimiento.slice(0, 10) : null,
        observacion: d.observacion?.trim() || null,
      })),
    );
    const adjuntosJson = adjuntosLimpios.length > 0 ? JSON.stringify(adjuntosLimpios) : null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_editar_ingreso
          @ingreso_id = ${id},
          @almacen_id = ${dto.almacenId},
          @fecha_recepcion = ${fechaRecepcionSql},
          @recibido_por = ${dto.recibidoPor?.trim() || null},
          @tipo_ingreso_id = ${dto.tipoIngresoId},
          @origen_ingreso_id = ${dto.origenIngresoId ?? null},
          @entidad_origen = ${dto.entidadOrigen?.trim() || null},
          @entidad_documento = ${dto.entidadDocumento?.trim() || null},
          @tipo_documento = ${dto.tipoDocumento || null},
          @numero_documento = ${dto.numeroDocumento?.trim() || null},
          @llego_documento = ${dto.llegoDocumento === undefined ? 1 : dto.llegoDocumento ? 1 : 0},
          @motivo_sin_documento = ${dto.motivoSinDocumento?.trim() || null},
          @observaciones = ${dto.observaciones?.trim() || null},
          @detalles_json = ${detallesJson},
          @adjuntos_nuevos_json = ${adjuntosJson},
          @usuario_id = ${userId || null}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_ingreso',
        entityId: String(actualizado.id),
        changes: {
          subAction: 'EDITAR_INGRESO_BORRADOR',
          old: {
            almacenId: anterior.almacenId,
            tipoIngresoId: anterior.tipoIngresoId,
            origenIngresoId: anterior.origenIngresoId,
            entidadOrigen: anterior.entidadOrigen,
            llegoDocumento: anterior.llegoDocumento,
            numeroDocumento: anterior.numeroDocumento,
            totalLineas: anterior.totalLineas,
            totalCantidadBase: anterior.totalCantidadBase,
          },
          new: {
            almacenId: actualizado.almacenId,
            tipoIngresoId: actualizado.tipoIngresoId,
            origenIngresoId: actualizado.origenIngresoId,
            entidadOrigen: actualizado.entidadOrigen,
            llegoDocumento: actualizado.llegoDocumento,
            numeroDocumento: actualizado.numeroDocumento,
            totalLineas: actualizado.totalLineas,
            totalCantidadBase: actualizado.totalCantidadBase,
          },
        },
        ipAddress,
        userAgent,
      });

      return actualizado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async confirmarIngreso(
    id: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<IngresoDetalleView> {
    const anterior = await this.obtenerIngresoDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_confirmar_ingreso
          @ingreso_id = ${id},
          @usuario_id = ${userId || null}`,
      );

      const confirmado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_ingreso',
        entityId: String(confirmado.id),
        changes: {
          subAction: 'CONFIRMAR_INGRESO',
          old: { estado: anterior.estado },
          new: {
            estado: confirmado.estado,
            totalLineas: confirmado.totalLineas,
            totalCantidadBase: confirmado.totalCantidadBase,
            movimientosGenerados: confirmado.movimientos.map((m) => m.id),
          },
        },
        ipAddress,
        userAgent,
      });

      return confirmado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async anularIngreso(
    id: number,
    dto: AnularIngresoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<IngresoDetalleView> {
    const anterior = await this.obtenerIngresoDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_anular_ingreso
          @ingreso_id = ${id},
          @motivo_anulacion = ${dto.motivoAnulacion.trim()},
          @usuario_id = ${userId || null}`,
      );

      const anulado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'DELETE',
        entity: 'almacen_ingreso',
        entityId: String(anulado.id),
        changes: {
          subAction: 'ANULAR_INGRESO',
          old: { estado: anterior.estado, totalCantidadBase: anterior.totalCantidadBase },
          new: {
            estado: anulado.estado,
            motivoAnulacion: anulado.motivoAnulacion,
            reversionesGeneradas: anulado.detalles
              .map((d) => d.movimientoReversionId)
              .filter(Boolean),
          },
        },
        ipAddress,
        userAgent,
      });

      return anulado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async agregarAdjunto(
    ingresoId: number,
    dto: IngresoAdjuntoInputDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<IngresoDetalleView> {
    const ingreso = await this.obtenerIngresoDetalle(ingresoId);
    if (ingreso.estado === 'ANULADO') {
      throw new ConflictException('No se pueden adjuntar documentos a un ingreso anulado.');
    }
    if (ingreso.adjuntos.length >= 10) {
      throw new BadRequestException('Se alcanzó el límite máximo de 10 adjuntos por ingreso.');
    }

    const [limpio] = this.sanitizarAdjuntos([dto]);

    try {
      await this.prisma.$executeRaw(
        Prisma.sql`INSERT INTO dbo.almacen_ingreso_adjuntos (
            ingreso_id, nombre_archivo, mime_type, tamano_bytes, contenido_base64, descripcion, subido_por
          )
          VALUES (
            ${ingresoId},
            ${limpio.nombreArchivo},
            ${limpio.mimeType},
            ${limpio.tamanoBytes},
            ${limpio.contenidoBase64},
            ${limpio.descripcion},
            TRY_CONVERT(INT, ${userId || null})
          )`,
      );

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'almacen_ingreso_adjunto',
        entityId: String(ingresoId),
        changes: {
          subAction: 'AGREGAR_ADJUNTO_INGRESO',
          new: {
            ingresoCodigo: ingreso.codigo,
            nombreArchivo: limpio.nombreArchivo,
            mimeType: limpio.mimeType,
            tamanoBytes: limpio.tamanoBytes,
          },
        },
        ipAddress,
        userAgent,
      });

      return this.obtenerIngresoDetalle(ingresoId);
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async eliminarAdjunto(
    ingresoId: number,
    adjuntoId: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<IngresoDetalleView> {
    const ingreso = await this.obtenerIngresoDetalle(ingresoId);
    if (ingreso.estado !== 'BORRADOR') {
      throw new ConflictException(
        'Solo se pueden eliminar adjuntos mientras el ingreso está en estado BORRADOR.',
      );
    }

    const adj = ingreso.adjuntos.find((a) => a.id === adjuntoId);
    if (!adj) {
      throw new NotFoundException(`El adjunto #${adjuntoId} no pertenece al ingreso #${ingresoId}.`);
    }

    try {
      await this.prisma.$executeRaw(
        Prisma.sql`DELETE FROM dbo.almacen_ingreso_adjuntos
          WHERE id = ${adjuntoId} AND ingreso_id = ${ingresoId}`,
      );

      await this.auditService.log({
        userId,
        action: 'DELETE',
        entity: 'almacen_ingreso_adjunto',
        entityId: String(adjuntoId),
        changes: {
          subAction: 'ELIMINAR_ADJUNTO_INGRESO',
          old: {
            ingresoId,
            ingresoCodigo: ingreso.codigo,
            nombreArchivo: adj.nombreArchivo,
          },
        },
        ipAddress,
        userAgent,
      });

      return this.obtenerIngresoDetalle(ingresoId);
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async obtenerAdjuntoArchivo(ingresoId: number, adjuntoId: number) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT id, nombre_archivo, mime_type, contenido_base64
        FROM dbo.almacen_ingreso_adjuntos
        WHERE id = ${adjuntoId} AND ingreso_id = ${ingresoId}`,
    );

    if (!rows || rows.length === 0) {
      throw new NotFoundException('El documento adjunto solicitado no existe.');
    }

    const row = rows[0];
    const buffer = Buffer.from(String(row.contenido_base64 || ''), 'base64');
    return {
      nombreArchivo: String(row.nombre_archivo || `adjunto-${adjuntoId}`),
      mimeType: String(row.mime_type || 'application/octet-stream'),
      buffer,
    };
  }

  async obtenerReporteIngresos(query: ListarIngresosQueryDto, maxLimitOverride?: number) {
    const page = query.page || 1;
    const limit = maxLimitOverride ?? (query.limit || 25);
    const estado = query.estado || 'TODOS';
    const llegoDocumento = query.llegoDocumento || 'TODOS';
    const search = query.search?.trim() || null;
    const proveedor = query.proveedor?.trim() || null;
    const numeroDocumento = query.numeroDocumento?.trim() || null;
    const recibidoPor = query.recibidoPor?.trim() || null;

    const fechaDesdeSql = query.fechaDesde
      ? Prisma.sql`${query.fechaDesde.slice(0, 10)}`
      : Prisma.sql`NULL`;
    const fechaHastaSql = query.fechaHasta
      ? Prisma.sql`${query.fechaHasta.slice(0, 10)}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_reporte_ingresos
          @search = ${search},
          @almacen_id = ${query.almacenId ?? null},
          @producto_id = ${query.productoId ?? null},
          @tipo_ingreso_id = ${query.tipoIngresoId ?? null},
          @origen_ingreso_id = ${query.origenIngresoId ?? null},
          @proveedor = ${proveedor},
          @numero_documento = ${numeroDocumento},
          @llego_documento = ${llegoDocumento},
          @recibido_por = ${recibidoPor},
          @estado = ${estado},
          @fecha_desde = ${fechaDesdeSql},
          @fecha_hasta = ${fechaHastaSql},
          @page = ${page},
          @limit = ${limit}`,
      );

      const row = rows?.[0];
      const total = this.toNum(row?.total_registros, 0);
      const itemsRaw = this.parseJsonSafe<any[]>(row?.items_json, []);
      const totalesProdRaw = this.parseJsonSafe<any[]>(row?.totales_por_producto_json, []);
      const totalesFechaRaw = this.parseJsonSafe<any[]>(row?.totales_por_fecha_json, []);
      const resumenRaw = this.parseJsonSafe<any>(row?.resumen_json, {});

      const items: ReporteIngresoLineaView[] = itemsRaw.map((i) => ({
        detalleId: this.toNum(i.detalleId),
        ingresoId: this.toNum(i.ingresoId),
        ingresoCodigo: String(i.ingresoCodigo || ''),
        fechaRecepcion: i.fechaRecepcion
          ? new Date(i.fechaRecepcion).toISOString()
          : new Date().toISOString(),
        almacenId: this.toNum(i.almacenId),
        almacenCodigo: String(i.almacenCodigo || ''),
        almacenNombre: String(i.almacenNombre || ''),
        productoId: this.toNum(i.productoId),
        productoCodigo: String(i.productoCodigo || ''),
        productoNombre: String(i.productoNombre || ''),
        unidadMedidaId: this.toNum(i.unidadMedidaId),
        unidadCodigo: String(i.unidadCodigo || ''),
        unidadAbreviatura: String(i.unidadAbreviatura || ''),
        unidadBaseAbreviatura: String(i.unidadBaseAbreviatura || ''),
        cantidad: this.toNum(i.cantidad),
        factorConversion: this.toNum(i.factorConversion, 1),
        cantidadBase: this.toNum(i.cantidadBase),
        costoUnitario: this.toNullableNum(i.costoUnitario),
        subtotalCosto: this.toNullableNum(i.subtotalCosto),
        lote: i.lote ?? null,
        numeroSerie: i.numeroSerie ?? null,
        fechaVencimiento: i.fechaVencimiento ?? null,
        origenCodigo: String(i.origenCodigo || ''),
        origenNombre: String(i.origenNombre || ''),
        entidadOrigen: i.entidadOrigen ?? null,
        entidadDocumento: i.entidadDocumento ?? null,
        tipoIngresoCodigo: String(i.tipoIngresoCodigo || ''),
        tipoIngresoNombre: String(i.tipoIngresoNombre || ''),
        tipoDocumento: i.tipoDocumento ?? null,
        numeroDocumento: i.numeroDocumento ?? null,
        llegoDocumento: this.toBool(i.llegoDocumento),
        motivoSinDocumento: i.motivoSinDocumento ?? null,
        recibidoPor: i.recibidoPor ?? null,
        recibidoPorNombre: i.recibidoPorNombre ?? null,
        estado: String(i.estado || 'BORRADOR') as EstadoIngreso,
        observacionLinea: i.observacionLinea ?? null,
        observacionesCabecera: i.observacionesCabecera ?? null,
        totalAdjuntos: this.toNum(i.totalAdjuntos, 0),
      }));

      const totalesPorProducto: ReporteTotalProductoView[] = totalesProdRaw.map((p) => ({
        productoId: this.toNum(p.productoId),
        productoCodigo: String(p.productoCodigo || ''),
        productoNombre: String(p.productoNombre || ''),
        unidadBaseAbreviatura: String(p.unidadBaseAbreviatura || ''),
        totalIngresos: this.toNum(p.totalIngresos),
        totalLineas: this.toNum(p.totalLineas),
        totalCantidadBase: this.toNum(p.totalCantidadBase),
        totalCosto: this.toNum(p.totalCosto),
      }));

      const totalesPorFecha: ReporteTotalFechaView[] = totalesFechaRaw.map((f) => ({
        fecha: String(f.fecha || ''),
        totalIngresos: this.toNum(f.totalIngresos),
        totalLineas: this.toNum(f.totalLineas),
        totalCantidadBase: this.toNum(f.totalCantidadBase),
        totalCosto: this.toNum(f.totalCosto),
      }));

      const resumen: ReporteIngresosResumenView = {
        totalIngresos: this.toNum(resumenRaw?.totalIngresos),
        totalLineas: this.toNum(resumenRaw?.totalLineas),
        totalCantidadBase: this.toNum(resumenRaw?.totalCantidadBase),
        totalCosto: this.toNum(resumenRaw?.totalCosto),
        ingresosConDocumento: this.toNum(resumenRaw?.ingresosConDocumento),
        ingresosSinDocumento: this.toNum(resumenRaw?.ingresosSinDocumento),
      };

      return {
        items,
        totalesPorProducto,
        totalesPorFecha,
        resumen,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async exportarReporteCsv(query: ListarIngresosQueryDto): Promise<Buffer> {
    const reporte = await this.obtenerReporteIngresos({ ...query, page: 1 }, 2000);

    const headers = [
      'Código Ingreso',
      'Fecha y Hora Recepción',
      'Almacén',
      'Código Producto',
      'Producto',
      'Cantidad',
      'Unidad',
      'Cantidad Base',
      'UM Base',
      'Costo Unitario',
      'Subtotal',
      'Lote',
      'Serie',
      'Vencimiento',
      'Origen',
      'Proveedor / Entidad',
      'RUC/DNI Entidad',
      'Tipo de Ingreso',
      '¿Llegó Documento?',
      'Tipo Doc.',
      'Documento / Referencia',
      'Motivo Sin Documento',
      'Adjuntos',
      'Usuario Receptor',
      'Estado',
      'Observación Línea',
      'Observaciones Cabecera',
    ];

    const lines: string[] = [headers.map(escapeCsvCell).join(',')];

    for (const item of reporte.items) {
      lines.push(
        [
          item.ingresoCodigo,
          item.fechaRecepcion ? new Date(item.fechaRecepcion).toLocaleString('es-PE') : '',
          item.almacenNombre,
          item.productoCodigo,
          item.productoNombre,
          item.cantidad,
          item.unidadAbreviatura,
          item.cantidadBase,
          item.unidadBaseAbreviatura,
          item.costoUnitario ?? '',
          item.subtotalCosto ?? '',
          item.lote ?? '',
          item.numeroSerie ?? '',
          item.fechaVencimiento ?? '',
          item.origenNombre,
          item.entidadOrigen ?? '',
          item.entidadDocumento ?? '',
          item.tipoIngresoNombre,
          item.llegoDocumento ? 'SI' : 'NO',
          item.tipoDocumento ?? '',
          item.numeroDocumento ?? '',
          item.motivoSinDocumento ?? '',
          item.totalAdjuntos,
          item.recibidoPorNombre || 'Sistema',
          item.estado,
          item.observacionLinea ?? '',
          item.observacionesCabecera ?? '',
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    lines.push('');
    lines.push(escapeCsvCell('RESUMEN TOTALES POR PRODUCTO'));
    lines.push(
      ['Código Producto', 'Producto', 'Total Ingresos', 'Total Líneas', 'Cantidad Total Base', 'UM Base', 'Costo Total']
        .map(escapeCsvCell)
        .join(','),
    );
    for (const tp of reporte.totalesPorProducto) {
      lines.push(
        [
          tp.productoCodigo,
          tp.productoNombre,
          tp.totalIngresos,
          tp.totalLineas,
          tp.totalCantidadBase,
          tp.unidadBaseAbreviatura,
          tp.totalCosto,
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    lines.push('');
    lines.push(
      [
        'TOTAL GENERAL DEL RANGO',
        `Ingresos: ${reporte.resumen.totalIngresos}`,
        `Líneas: ${reporte.resumen.totalLineas}`,
        `Unidades Base: ${reporte.resumen.totalCantidadBase}`,
        `Costo Total: ${reporte.resumen.totalCosto.toFixed(2)}`,
        `Con Documento: ${reporte.resumen.ingresosConDocumento}`,
        `Sin Documento: ${reporte.resumen.ingresosSinDocumento}`,
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
  }

  async exportarReportePdf(query: ListarIngresosQueryDto): Promise<Buffer> {
    const reporte = await this.obtenerReporteIngresos({ ...query, page: 1 }, 1000);

    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    // A4 Horizontal: 841.89 x 595.28 pt
    const pageW = 841.89;
    const pageH = 595.28;
    const marginX = 28;
    const marginBottom = 34;

    const colorPrimary = rgb(0.561, 0.016, 0.016); // #8f0404
    const colorText = rgb(0.118, 0.161, 0.231); // #1E293B
    const colorSec = rgb(0.392, 0.455, 0.545); // #64748B
    const colorBorder = rgb(0.886, 0.91, 0.941); // #E2E8F0
    const colorRowAlt = rgb(0.973, 0.98, 0.988); // #F8FAFC

    const columns = [
      { label: 'Fecha/Hora', width: 72 },
      { label: 'Ingreso', width: 58 },
      { label: 'Producto', width: 120 },
      { label: 'Cantidad', width: 64 },
      { label: 'Origen / Proveedor', width: 108 },
      { label: 'Tipo Ingreso', width: 64 },
      { label: 'Doc. / Ref.', width: 88 },
      { label: 'Receptor', width: 78 },
      { label: 'Estado', width: 52 },
      { label: 'Observaciones', width: 82 },
    ];

    const rangoTexto =
      query.fechaDesde || query.fechaHasta
        ? `${query.fechaDesde?.slice(0, 10) || 'Inicio'} al ${query.fechaHasta?.slice(0, 10) || 'Hoy'}`
        : 'Todas las fechas';

    let page = pdfDoc.addPage([pageW, pageH]);
    let pageNum = 1;
    let cursorY = pageH - 28;

    const drawHeader = (isFirstPage: boolean) => {
      // Franja institucional
      page.drawRectangle({
        x: 0,
        y: pageH - 44,
        width: pageW,
        height: 44,
        color: colorPrimary,
      });

      page.drawText('COLEGIO DE INGENIEROS DEL PERU - CD CUSCO', {
        x: marginX,
        y: pageH - 20,
        size: 10,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      page.drawText('REPORTE DETALLADO DE INGRESOS DE ALMACEN', {
        x: marginX,
        y: pageH - 34,
        size: 9,
        font: fontRegular,
        color: rgb(0.98, 0.88, 0.88),
      });

      const generado = `Generado: ${new Date().toLocaleString('es-PE')} | Pag. ${pageNum}`;
      const genW = fontRegular.widthOfTextAtSize(generado, 8);
      page.drawText(generado, {
        x: pageW - marginX - genW,
        y: pageH - 27,
        size: 8,
        font: fontRegular,
        color: rgb(1, 1, 1),
      });

      cursorY = pageH - 60;

      if (isFirstPage) {
        const filtrosLine = sanitizePdfText(
          `Rango: ${rangoTexto} | Estado: ${query.estado || 'TODOS'} | Ingresos: ${reporte.resumen.totalIngresos} | Lineas: ${reporte.resumen.totalLineas} | Total Base: ${reporte.resumen.totalCantidadBase} | Con Doc: ${reporte.resumen.ingresosConDocumento} | Sin Doc: ${reporte.resumen.ingresosSinDocumento}`,
        );
        page.drawText(filtrosLine, {
          x: marginX,
          y: cursorY,
          size: 8,
          font: fontBold,
          color: colorText,
        });
        cursorY -= 16;
      }

      // Cabecera de tabla
      page.drawRectangle({
        x: marginX,
        y: cursorY - 14,
        width: pageW - marginX * 2,
        height: 16,
        color: rgb(0.945, 0.961, 0.976),
        borderColor: colorBorder,
        borderWidth: 0.5,
      });

      let colX = marginX + 3;
      for (const col of columns) {
        page.drawText(col.label, {
          x: colX,
          y: cursorY - 10,
          size: 7.2,
          font: fontBold,
          color: colorText,
        });
        colX += col.width;
      }
      cursorY -= 16;
    };

    const ensureSpace = (needed: number, redrawTableHeader = true) => {
      if (cursorY - needed < marginBottom) {
        page = pdfDoc.addPage([pageW, pageH]);
        pageNum += 1;
        drawHeader(false);
        if (!redrawTableHeader) {
          cursorY = pageH - 60;
        }
      }
    };

    drawHeader(true);

    if (reporte.items.length === 0) {
      page.drawText('No se encontraron registros de ingresos para los filtros seleccionados.', {
        x: marginX,
        y: cursorY - 18,
        size: 9,
        font: fontRegular,
        color: colorSec,
      });
      cursorY -= 32;
    } else {
      reporte.items.forEach((item, idx) => {
        ensureSpace(22, true);
        const rowH = 18;
        if (idx % 2 === 1) {
          page.drawRectangle({
            x: marginX,
            y: cursorY - rowH,
            width: pageW - marginX * 2,
            height: rowH,
            color: colorRowAlt,
          });
        }

        const fechaTxt = item.fechaRecepcion
          ? new Date(item.fechaRecepcion).toLocaleString('es-PE', {
              year: '2-digit',
              month: '2-digit',
              day: '2-digit',
              hour: '2-digit',
              minute: '2-digit',
            })
          : '-';
        const docTxt = item.llegoDocumento
          ? [item.tipoDocumento, item.numeroDocumento].filter(Boolean).join(' ') || 'Con doc.'
          : `Sin doc: ${item.motivoSinDocumento || '-'}`;
        const origenTxt = item.entidadOrigen
          ? `${item.origenNombre}: ${item.entidadOrigen}`
          : item.origenNombre;
        const obsTxt = item.observacionLinea || item.observacionesCabecera || '-';

        const values = [
          truncatePdfText(fechaTxt, 16),
          truncatePdfText(item.ingresoCodigo, 12),
          truncatePdfText(`${item.productoCodigo} ${item.productoNombre}`, 28),
          truncatePdfText(`${item.cantidad} ${item.unidadAbreviatura} (${item.cantidadBase} ${item.unidadBaseAbreviatura})`, 16),
          truncatePdfText(origenTxt, 25),
          truncatePdfText(item.tipoIngresoNombre, 14),
          truncatePdfText(docTxt, 20),
          truncatePdfText(item.recibidoPorNombre || 'Sistema', 17),
          truncatePdfText(item.estado, 11),
          truncatePdfText(obsTxt, 19),
        ];

        let colX = marginX + 3;
        values.forEach((val, cIdx) => {
          page.drawText(val, {
            x: colX,
            y: cursorY - 12,
            size: 6.8,
            font: cIdx === 1 ? fontBold : fontRegular,
            color: colorText,
          });
          colX += columns[cIdx].width;
        });

        page.drawLine({
          start: { x: marginX, y: cursorY - rowH },
          end: { x: pageW - marginX, y: cursorY - rowH },
          thickness: 0.3,
          color: colorBorder,
        });

        cursorY -= rowH;
      });
    }

    // Sección de Totales por Producto
    if (reporte.totalesPorProducto.length > 0) {
      cursorY -= 14;
      ensureSpace(46, false);

      page.drawText('TOTALES CONSOLIDADOS POR PRODUCTO (RANGO SELECCIONADO)', {
        x: marginX,
        y: cursorY,
        size: 8.5,
        font: fontBold,
        color: colorPrimary,
      });
      cursorY -= 14;

      const prodCols = [
        { label: 'Cod. Producto', width: 90 },
        { label: 'Producto', width: 290 },
        { label: 'Nro. Ingresos', width: 90 },
        { label: 'Lineas', width: 70 },
        { label: 'Total Cantidad Base', width: 130 },
        { label: 'Costo Total (S/)', width: 115 },
      ];

      page.drawRectangle({
        x: marginX,
        y: cursorY - 14,
        width: pageW - marginX * 2,
        height: 15,
        color: rgb(0.945, 0.961, 0.976),
      });

      let pX = marginX + 4;
      for (const pc of prodCols) {
        page.drawText(pc.label, {
          x: pX,
          y: cursorY - 10,
          size: 7.2,
          font: fontBold,
          color: colorText,
        });
        pX += pc.width;
      }
      cursorY -= 16;

      for (const tp of reporte.totalesPorProducto) {
        ensureSpace(18, false);
        const vals = [
          truncatePdfText(tp.productoCodigo, 16),
          truncatePdfText(tp.productoNombre, 58),
          String(tp.totalIngresos),
          String(tp.totalLineas),
          `${tp.totalCantidadBase} ${sanitizePdfText(tp.unidadBaseAbreviatura)}`,
          tp.totalCosto > 0 ? tp.totalCosto.toFixed(2) : '-',
        ];
        let x = marginX + 4;
        vals.forEach((v, i) => {
          page.drawText(v, {
            x,
            y: cursorY - 11,
            size: 7.2,
            font: i === 4 ? fontBold : fontRegular,
            color: colorText,
          });
          x += prodCols[i].width;
        });
        page.drawLine({
          start: { x: marginX, y: cursorY - 15 },
          end: { x: pageW - marginX, y: cursorY - 15 },
          thickness: 0.3,
          color: colorBorder,
        });
        cursorY -= 15;
      }
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }
}
