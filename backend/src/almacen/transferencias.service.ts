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
  AnularTransferenciaDto,
  CrearTransferenciaDto,
  EditarTransferenciaDto,
  ListarTransferenciasQueryDto,
} from './dto/transferencia.dto';

export type EstadoTransferencia = 'BORRADOR' | 'EN_TRANSITO' | 'RECIBIDA' | 'ANULADA';

export interface TransferenciaDetalleLineaView {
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

export interface TransferenciaMovimientoView {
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
}

export interface TransferenciaDetalleView {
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
  detalles: TransferenciaDetalleLineaView[];
  movimientos: TransferenciaMovimientoView[];
}

function sanitizePdfText(text: string): string {
  return String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

@Injectable()
export class TransferenciasService {
  private readonly logger = new Logger(TransferenciasService.name);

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

  private mapDetalleRow(r: any): TransferenciaDetalleView {
    const detsRaw = this.parseJsonSafe<any[]>(r.detalles_json, []);
    const movsRaw = this.parseJsonSafe<any[]>(r.movimientos_json, []);

    return {
      id: this.toNum(r.id),
      codigo: String(r.codigo || ''),
      almacenOrigenId: this.toNum(r.almacen_origen_id),
      almacenOrigenCodigo: String(r.almacen_origen_codigo || ''),
      almacenOrigenNombre: String(r.almacen_origen_nombre || ''),
      almacenDestinoId: this.toNum(r.almacen_destino_id),
      almacenDestinoCodigo: String(r.almacen_destino_codigo || ''),
      almacenDestinoNombre: String(r.almacen_destino_nombre || ''),
      motivoTransferenciaId: this.toNum(r.motivo_transferencia_id),
      motivoCodigo: String(r.motivo_codigo || ''),
      motivoNombre: String(r.motivo_nombre || ''),
      motivoRequiereLocal: this.toBool(r.motivo_requiere_local),
      localDestinoId: this.toNullableNum(r.local_destino_id),
      localDestinoCodigo: r.local_destino_codigo ?? null,
      localDestinoNombre: r.local_destino_nombre ?? null,
      fechaTransferencia: r.fecha_transferencia
        ? new Date(r.fecha_transferencia).toISOString()
        : new Date().toISOString(),
      referenciaDocumento: r.referencia_documento ?? null,
      observacion: r.observacion ?? null,
      estado: String(r.estado || 'BORRADOR') as EstadoTransferencia,
      motivoAnulacion: r.motivo_anulacion ?? null,
      creadoPor: r.creado_por ?? null,
      creadoPorNombre: r.creado_por_nombre ?? null,
      despachadoPor: r.despachado_por ?? null,
      despachadoPorNombre: r.despachado_por_nombre ?? null,
      despachadoAt: r.despachado_at ? new Date(r.despachado_at).toISOString() : null,
      recibidoPor: r.recibido_por ?? null,
      recibidoPorNombre: r.recibido_por_nombre ?? null,
      recibidoAt: r.recibido_at ? new Date(r.recibido_at).toISOString() : null,
      anuladoPor: r.anulado_por ?? null,
      anuladoPorNombre: r.anulado_por_nombre ?? null,
      anuladoAt: r.anulado_at ? new Date(r.anulado_at).toISOString() : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      detalles: detsRaw.map((d) => ({
        id: this.toNum(d.id),
        productoId: this.toNum(d.productoId),
        productoCodigo: String(d.productoCodigo || ''),
        productoNombre: String(d.productoNombre || ''),
        productoActivo: this.toBool(d.productoActivo),
        unidadMedidaId: this.toNum(d.unidadMedidaId),
        unidadCodigo: String(d.unidadCodigo || ''),
        unidadNombre: String(d.unidadNombre || ''),
        unidadAbreviatura: String(d.unidadAbreviatura || ''),
        unidadBaseAbreviatura: String(d.unidadBaseAbreviatura || ''),
        cantidad: this.toNum(d.cantidad),
        factorConversion: this.toNum(d.factorConversion, 1),
        cantidadBase: this.toNum(d.cantidadBase),
        observacion: d.observacion ?? null,
        movimientoSalidaId: this.toNullableNum(d.movimientoSalidaId),
        movimientoEntradaId: this.toNullableNum(d.movimientoEntradaId),
        movimientoReversionOrigenId: this.toNullableNum(d.movimientoReversionOrigenId),
        movimientoReversionDestinoId: this.toNullableNum(d.movimientoReversionDestinoId),
        stockActualOrigen: this.toNum(d.stockActualOrigen, 0),
        stockActualDestino: this.toNum(d.stockActualDestino, 0),
      })),
      movimientos: movsRaw.map((m) => ({
        id: this.toNum(m.id),
        almacenId: this.toNum(m.almacenId),
        almacenNombre: String(m.almacenNombre || ''),
        productoId: this.toNum(m.productoId),
        productoCodigo: String(m.productoCodigo || ''),
        productoNombre: String(m.productoNombre || ''),
        tipoMovimiento: String(m.tipoMovimiento || ''),
        cantidadMovimiento: this.toNum(m.cantidadMovimiento),
        unidadAbreviatura: String(m.unidadAbreviatura || ''),
        unidadBaseAbreviatura: String(m.unidadBaseAbreviatura || ''),
        factorConversion: this.toNum(m.factorConversion, 1),
        cantidadBase: this.toNum(m.cantidadBase),
        variacionStock: this.toNum(m.variacionStock),
        stockAnterior: this.toNum(m.stockAnterior),
        stockPosterior: this.toNum(m.stockPosterior),
        observacion: m.observacion ?? null,
        usuarioNombre: m.usuarioNombre ?? null,
        createdAt: m.createdAt ? new Date(m.createdAt).toISOString() : new Date().toISOString(),
      })),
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

    if (rawCode === '51210' || rawMsg.includes('51210')) {
      throw new NotFoundException(extracted);
    }

    if (
      rawCode === '51211' ||
      rawCode === '51212' ||
      rawMsg.includes('51211') ||
      rawMsg.includes('51212') ||
      extracted.includes('Stock insuficiente') ||
      extracted.includes('ya consumió parte del stock')
    ) {
      throw new ConflictException(extracted);
    }

    if (/^512[01]\d$/.test(rawCode) || /512[01]\d/.test(rawMsg)) {
      throw new BadRequestException(extracted);
    }

    this.logger.error(`[TransferenciasService SQL Error] code=${rawCode} msg=${rawMsg}`);
    throw new InternalServerErrorException('Error al ejecutar la operación de Transferencias en base de datos.');
  }

  async listarCatalogos() {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_catalogos_transferencias`,
      );
      const row = rows?.[0];
      return {
        almacenes: this.parseJsonSafe<any[]>(row?.almacenes_json, []),
        locales: this.parseJsonSafe<any[]>(row?.locales_json, []),
        motivos: this.parseJsonSafe<any[]>(row?.motivos_json, []),
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async listar(query: ListarTransferenciasQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const estado = query.estado || 'TODOS';
    const search = query.search?.trim() || null;

    const fechaDesdeSql = query.fechaDesde?.trim()
      ? Prisma.sql`${query.fechaDesde.trim()}`
      : Prisma.sql`NULL`;
    const fechaHastaSql = query.fechaHasta?.trim()
      ? Prisma.sql`${query.fechaHasta.trim()}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_transferencias
          @almacen_origen_id = ${query.almacenOrigenId ?? null},
          @almacen_destino_id = ${query.almacenDestinoId ?? null},
          @local_destino_id = ${query.localDestinoId ?? null},
          @motivo_transferencia_id = ${query.motivoTransferenciaId ?? null},
          @estado = ${estado},
          @fecha_desde = ${fechaDesdeSql},
          @fecha_hasta = ${fechaHastaSql},
          @search = ${search},
          @page = ${page},
          @limit = ${limit}`,
      );

      const total = rows.length > 0 ? this.toNum(rows[0].total_registros, 0) : 0;
      const items = rows.map((r) => ({
        id: this.toNum(r.id),
        codigo: String(r.codigo || ''),
        almacenOrigenId: this.toNum(r.almacen_origen_id),
        almacenOrigenCodigo: String(r.almacen_origen_codigo || ''),
        almacenOrigenNombre: String(r.almacen_origen_nombre || ''),
        almacenDestinoId: this.toNum(r.almacen_destino_id),
        almacenDestinoCodigo: String(r.almacen_destino_codigo || ''),
        almacenDestinoNombre: String(r.almacen_destino_nombre || ''),
        motivoTransferenciaId: this.toNum(r.motivo_transferencia_id),
        motivoCodigo: String(r.motivo_codigo || ''),
        motivoNombre: String(r.motivo_nombre || ''),
        localDestinoId: this.toNullableNum(r.local_destino_id),
        localDestinoCodigo: r.local_destino_codigo ?? null,
        localDestinoNombre: r.local_destino_nombre ?? null,
        fechaTransferencia: r.fecha_transferencia ? new Date(r.fecha_transferencia).toISOString() : null,
        referenciaDocumento: r.referencia_documento ?? null,
        observacion: r.observacion ?? null,
        estado: String(r.estado || 'BORRADOR') as EstadoTransferencia,
        creadoPor: r.creado_por ?? null,
        creadoPorNombre: r.creado_por_nombre ?? null,
        despachadoAt: r.despachado_at ? new Date(r.despachado_at).toISOString() : null,
        recibidoAt: r.recibido_at ? new Date(r.recibido_at).toISOString() : null,
        anuladoAt: r.anulado_at ? new Date(r.anulado_at).toISOString() : null,
        totalLineas: this.toNum(r.total_lineas, 0),
        totalCantidadBase: this.toNum(r.total_cantidad_base, 0),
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

  async obtenerDetalle(id: number): Promise<TransferenciaDetalleView> {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_obtener_transferencia_detalle @transferencia_id = ${id}`,
      );
      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró la transferencia con ID ${id}.`);
      }
      return this.mapDetalleRow(rows[0]);
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async crear(
    dto: CrearTransferenciaDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<TransferenciaDetalleView> {
    if (dto.almacenOrigenId === dto.almacenDestinoId) {
      throw new BadRequestException('El almacén de origen y el almacén de destino no pueden ser el mismo.');
    }

    const accionInicial = dto.accionInicial || 'BORRADOR';
    const fechaSql = dto.fechaTransferencia?.trim()
      ? Prisma.sql`${new Date(dto.fechaTransferencia)}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_registrar_transferencia
          @almacen_origen_id = ${dto.almacenOrigenId},
          @almacen_destino_id = ${dto.almacenDestinoId},
          @motivo_transferencia_id = ${dto.motivoTransferenciaId},
          @local_destino_id = ${dto.localDestinoId ?? null},
          @fecha_transferencia = ${fechaSql},
          @referencia_documento = ${dto.referenciaDocumento?.trim() || null},
          @observacion = ${dto.observacion?.trim() || null},
          @detalles_json = ${JSON.stringify(dto.detalles)},
          @accion_inicial = ${accionInicial},
          @usuario_id = ${userId || null}`,
      );

      const creada = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'almacen_transferencia',
        entityId: String(creada.id),
        changes: {
          subAction: `CREAR_TRANSFERENCIA_${accionInicial}`,
          new: {
            codigo: creada.codigo,
            almacenOrigenId: creada.almacenOrigenId,
            almacenDestinoId: creada.almacenDestinoId,
            localDestinoId: creada.localDestinoId,
            motivoCodigo: creada.motivoCodigo,
            estado: creada.estado,
            lineas: creada.detalles.length,
          },
        },
        ipAddress,
        userAgent,
      });

      return creada;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async editar(
    id: number,
    dto: EditarTransferenciaDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<TransferenciaDetalleView> {
    if (dto.almacenOrigenId === dto.almacenDestinoId) {
      throw new BadRequestException('El almacén de origen y el almacén de destino no pueden ser el mismo.');
    }
    const anterior = await this.obtenerDetalle(id);
    const fechaSql = dto.fechaTransferencia?.trim()
      ? Prisma.sql`${new Date(dto.fechaTransferencia)}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_editar_transferencia
          @transferencia_id = ${id},
          @almacen_origen_id = ${dto.almacenOrigenId},
          @almacen_destino_id = ${dto.almacenDestinoId},
          @motivo_transferencia_id = ${dto.motivoTransferenciaId},
          @local_destino_id = ${dto.localDestinoId ?? null},
          @fecha_transferencia = ${fechaSql},
          @referencia_documento = ${dto.referenciaDocumento?.trim() || null},
          @observacion = ${dto.observacion?.trim() || null},
          @detalles_json = ${JSON.stringify(dto.detalles)}`,
      );

      const actualizada = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_transferencia',
        entityId: String(id),
        changes: {
          old: {
            almacenOrigenId: anterior.almacenOrigenId,
            almacenDestinoId: anterior.almacenDestinoId,
            lineas: anterior.detalles.length,
          },
          new: {
            almacenOrigenId: actualizada.almacenOrigenId,
            almacenDestinoId: actualizada.almacenDestinoId,
            lineas: actualizada.detalles.length,
          },
        },
        ipAddress,
        userAgent,
      });

      return actualizada;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async despachar(
    id: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<TransferenciaDetalleView> {
    const anterior = await this.obtenerDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_despachar_transferencia
          @transferencia_id = ${id},
          @usuario_id = ${userId || null}`,
      );

      const resultado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_transferencia',
        entityId: String(id),
        changes: {
          subAction: 'DESPACHAR_TRANSFERENCIA',
          old: { estado: anterior.estado },
          new: { estado: resultado.estado, codigo: resultado.codigo },
        },
        ipAddress,
        userAgent,
      });

      return resultado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async recibir(
    id: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<TransferenciaDetalleView> {
    const anterior = await this.obtenerDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_recibir_transferencia
          @transferencia_id = ${id},
          @usuario_id = ${userId || null}`,
      );

      const resultado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_transferencia',
        entityId: String(id),
        changes: {
          subAction: 'RECIBIR_TRANSFERENCIA',
          old: { estado: anterior.estado },
          new: { estado: resultado.estado, codigo: resultado.codigo },
        },
        ipAddress,
        userAgent,
      });

      return resultado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async anular(
    id: number,
    dto: AnularTransferenciaDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<TransferenciaDetalleView> {
    const anterior = await this.obtenerDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_anular_transferencia
          @transferencia_id = ${id},
          @motivo_anulacion = ${dto.motivoAnulacion.trim()},
          @usuario_id = ${userId || null}`,
      );

      const resultado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'DELETE',
        entity: 'almacen_transferencia',
        entityId: String(id),
        changes: {
          subAction: 'ANULAR_TRANSFERENCIA',
          old: { estado: anterior.estado, codigo: anterior.codigo },
          new: { estado: resultado.estado, motivoAnulacion: resultado.motivoAnulacion },
        },
        ipAddress,
        userAgent,
      });

      return resultado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async generarGuiaPdf(id: number): Promise<{ buffer: Buffer; filename: string }> {
    const trf = await this.obtenerDetalle(id);
    const pdfDoc = await PDFDocument.create();
    const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
    const { width, height } = page.getSize();
    const margin = 40;

    page.drawRectangle({
      x: 0,
      y: height - 68,
      width,
      height: 68,
      color: rgb(0.561, 0.016, 0.016),
    });
    page.drawText('COLEGIO DE INGENIEROS DEL PERU — CD CUSCO', {
      x: margin,
      y: height - 28,
      size: 13,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    page.drawText(sanitizePdfText(`GUIA INTERNA DE TRANSFERENCIA DE STOCK: ${trf.codigo}  |  ESTADO: ${trf.estado}`), {
      x: margin,
      y: height - 48,
      size: 10,
      font: fontReg,
      color: rgb(0.98, 0.9, 0.9),
    });

    let y = height - 96;
    const drawMeta = (label: string, val: string) => {
      page.drawText(`${label}:`, { x: margin, y, size: 9, font: fontBold, color: rgb(0.2, 0.25, 0.33) });
      page.drawText(sanitizePdfText(val), { x: margin + 140, y, size: 9, font: fontReg, color: rgb(0.1, 0.14, 0.2) });
      y -= 16;
    };

    drawMeta('Fecha de transferencia', new Date(trf.fechaTransferencia).toLocaleString('es-PE'));
    drawMeta('Caso / Motivo', `${trf.motivoNombre} (${trf.motivoCodigo})`);
    drawMeta('Almacen Origen', `${trf.almacenOrigenCodigo} — ${trf.almacenOrigenNombre}`);
    drawMeta('Almacen Destino', `${trf.almacenDestinoCodigo} — ${trf.almacenDestinoNombre}`);
    if (trf.localDestinoNombre) {
      drawMeta('Local Destino', `${trf.localDestinoCodigo || ''} — ${trf.localDestinoNombre}`);
    }
    if (trf.referenciaDocumento) {
      drawMeta('Documento Referencia', trf.referenciaDocumento);
    }
    if (trf.observacion) {
      drawMeta('Observacion', trf.observacion.slice(0, 90));
    }

    y -= 12;
    page.drawRectangle({
      x: margin,
      y: y - 4,
      width: width - margin * 2,
      height: 20,
      color: rgb(0.94, 0.96, 0.98),
    });
    page.drawText('Codigo', { x: margin + 6, y: y + 2, size: 8.5, font: fontBold, color: rgb(0.12, 0.16, 0.23) });
    page.drawText('Producto', { x: margin + 80, y: y + 2, size: 8.5, font: fontBold, color: rgb(0.12, 0.16, 0.23) });
    page.drawText('Cantidad', { x: margin + 320, y: y + 2, size: 8.5, font: fontBold, color: rgb(0.12, 0.16, 0.23) });
    page.drawText('Equiv. Base', { x: margin + 415, y: y + 2, size: 8.5, font: fontBold, color: rgb(0.12, 0.16, 0.23) });
    y -= 20;

    for (const d of trf.detalles) {
      page.drawText(sanitizePdfText(d.productoCodigo), { x: margin + 6, y, size: 8.5, font: fontReg, color: rgb(0.15, 0.2, 0.28) });
      page.drawText(sanitizePdfText(d.productoNombre).slice(0, 44), { x: margin + 80, y, size: 8.5, font: fontReg, color: rgb(0.15, 0.2, 0.28) });
      page.drawText(sanitizePdfText(`${d.cantidad} ${d.unidadAbreviatura}`), { x: margin + 320, y, size: 8.5, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
      page.drawText(sanitizePdfText(`${d.cantidadBase} ${d.unidadBaseAbreviatura}`), { x: margin + 415, y, size: 8.5, font: fontReg, color: rgb(0.3, 0.35, 0.45) });
      y -= 16;
    }

    // Espacio de firmas
    const yFirma = Math.max(90, y - 70);
    page.drawLine({ start: { x: margin + 20, y: yFirma }, end: { x: margin + 210, y: yFirma }, thickness: 0.8, color: rgb(0.3, 0.35, 0.45) });
    page.drawLine({ start: { x: width - margin - 210, y: yFirma }, end: { x: width - margin - 20, y: yFirma }, thickness: 0.8, color: rgb(0.3, 0.35, 0.45) });
    page.drawText('Entregado por (Almacen Origen)', { x: margin + 35, y: yFirma - 14, size: 8.5, font: fontBold, color: rgb(0.2, 0.25, 0.33) });
    page.drawText('Recibido por (Almacen / Local Destino)', { x: width - margin - 205, y: yFirma - 14, size: 8.5, font: fontBold, color: rgb(0.2, 0.25, 0.33) });

    const bytes = await pdfDoc.save();
    return {
      buffer: Buffer.from(bytes),
      filename: `guia-transferencia-${trf.codigo}.pdf`,
    };
  }
}
