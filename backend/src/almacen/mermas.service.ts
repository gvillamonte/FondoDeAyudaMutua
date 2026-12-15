import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  AnularMermaDto,
  ConsultarStockQueryDto,
  CrearMermaDto,
  EditarMermaDto,
  ListarMermasQueryDto,
  RegistrarIngresoStockDto,
} from './dto/merma.dto';

export interface MovimientoKardexView {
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

export interface MermaDetalleView {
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
  estado: 'BORRADOR' | 'CONFIRMADA' | 'ANULADA';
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
  movimientos: MovimientoKardexView[];
}

@Injectable()
export class MermasService {
  private readonly logger = new Logger(MermasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  private toNum(val: any, fallback = 0): number {
    if (val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  private toBool(val: any): boolean {
    return val === true || val === 1 || val === '1' || val === 'true';
  }

  private mapDetalleRow(r: any): MermaDetalleView {
    let movsRaw: any[] = [];
    if (typeof r.movimientos_json === 'string' && r.movimientos_json.trim()) {
      try {
        movsRaw = JSON.parse(r.movimientos_json);
      } catch {
        movsRaw = [];
      }
    }

    const movimientos: MovimientoKardexView[] = movsRaw.map((m) => ({
      id: this.toNum(m.id),
      tipoMovimiento: String(m.tipoMovimiento || ''),
      referenciaTipo: m.referenciaTipo ?? null,
      referenciaId: m.referenciaId !== null && m.referenciaId !== undefined ? this.toNum(m.referenciaId) : null,
      cantidadMovimiento: this.toNum(m.cantidadMovimiento),
      unidadCodigo: String(m.unidadCodigo || ''),
      unidadAbreviatura: String(m.unidadAbreviatura || ''),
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

    return {
      id: this.toNum(r.id),
      codigo: String(r.codigo || ''),
      almacenId: this.toNum(r.almacen_id),
      almacenCodigo: String(r.almacen_codigo || ''),
      almacenNombre: String(r.almacen_nombre || ''),
      productoId: this.toNum(r.producto_id),
      productoCodigo: String(r.producto_codigo || ''),
      productoCodigoBarras: String(r.producto_codigo_barras || ''),
      productoNombre: String(r.producto_nombre || ''),
      productoActivo: this.toBool(r.producto_activo),
      unidadMedidaId: this.toNum(r.unidad_medida_id),
      unidadCodigo: String(r.unidad_codigo || ''),
      unidadNombre: String(r.unidad_nombre || ''),
      unidadAbreviatura: String(r.unidad_abreviatura || ''),
      unidadBaseCodigo: String(r.unidad_base_codigo || ''),
      unidadBaseNombre: String(r.unidad_base_nombre || ''),
      unidadBaseAbreviatura: String(r.unidad_base_abreviatura || ''),
      motivoMermaId: this.toNum(r.motivo_merma_id),
      motivoCodigo: String(r.motivo_codigo || ''),
      motivoNombre: String(r.motivo_nombre || ''),
      cantidad: this.toNum(r.cantidad),
      factorConversion: this.toNum(r.factor_conversion, 1),
      cantidadBase: this.toNum(r.cantidad_base),
      observacion: String(r.observacion || ''),
      estado: String(r.estado || 'BORRADOR') as 'BORRADOR' | 'CONFIRMADA' | 'ANULADA',
      fechaMerma: r.fecha_merma ? new Date(r.fecha_merma).toISOString() : new Date().toISOString(),
      movimientoDescuentoId: r.movimiento_descuento_id !== null && r.movimiento_descuento_id !== undefined ? this.toNum(r.movimiento_descuento_id) : null,
      movimientoReversionId: r.movimiento_reversion_id !== null && r.movimiento_reversion_id !== undefined ? this.toNum(r.movimiento_reversion_id) : null,
      motivoAnulacion: r.motivo_anulacion ?? null,
      registradoPor: r.registrado_por ?? null,
      registradoPorNombre: r.registrado_por_nombre ?? null,
      confirmadoPor: r.confirmado_por ?? null,
      confirmadoPorNombre: r.confirmado_por_nombre ?? null,
      confirmadoAt: r.confirmado_at ? new Date(r.confirmado_at).toISOString() : null,
      anuladoPor: r.anulado_por ?? null,
      anuladoPorNombre: r.anulado_por_nombre ?? null,
      anuladoAt: r.anulado_at ? new Date(r.anulado_at).toISOString() : null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      stockDisponibleActual: this.toNum(r.stock_disponible_actual, 0),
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

    if (rawCode === '51064' || rawMsg.includes('51064') || extracted.includes('merma solicitada no existe')) {
      throw new NotFoundException(extracted);
    }

    if (rawCode === '51066' || rawMsg.includes('51066') || extracted.includes('Stock insuficiente')) {
      throw new ConflictException(extracted);
    }

    if (rawCode === '51067' || rawMsg.includes('51067') || extracted.includes('ya se encuentra anulada')) {
      throw new ConflictException(extracted);
    }

    if (
      /^510[67]\d$/.test(rawCode) ||
      /510[67]\d/.test(rawMsg) ||
      extracted.includes('cantidad de merma') ||
      extracted.includes('cantidad de ingreso') ||
      extracted.includes('observación') ||
      extracted.includes('motivo de anulación') ||
      extracted.includes('almacén') ||
      extracted.includes('producto seleccionado') ||
      extracted.includes('motivo de merma') ||
      extracted.includes('unidad de medida') ||
      extracted.includes('estado BORRADOR') ||
      extracted.includes('stock negativo')
    ) {
      throw new BadRequestException(extracted);
    }

    this.logger.error(`[MermasService SQL Error] code=${rawCode} msg=${rawMsg}`);
    throw new InternalServerErrorException(
      'Error al ejecutar la operación de Mermas en base de datos.',
    );
  }

  async listarCatalogosMermas() {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_catalogos_mermas`,
      );
      const row = rows?.[0];
      return {
        almacenes: row?.almacenes_json ? JSON.parse(row.almacenes_json) : [],
        motivos: row?.motivos_json ? JSON.parse(row.motivos_json) : [],
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async consultarStock(query: ConsultarStockQueryDto) {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_consultar_stock
          @almacen_id = ${query.almacenId ?? null},
          @producto_id = ${query.productoId ?? null}`,
      );
      return rows.map((r) => ({
        almacenId: this.toNum(r.almacen_id),
        almacenCodigo: String(r.almacen_codigo || ''),
        almacenNombre: String(r.almacen_nombre || ''),
        productoId: this.toNum(r.producto_id),
        productoCodigo: String(r.producto_codigo || ''),
        productoNombre: String(r.producto_nombre || ''),
        unidadBaseCodigo: String(r.unidad_base_codigo || ''),
        unidadBaseAbreviatura: String(r.unidad_base_abreviatura || ''),
        stockActual: this.toNum(r.stock_actual, 0),
        stockMinimo: this.toNum(r.stock_minimo, 0),
        ultimaActualizacion: r.ultima_actualizacion ? new Date(r.ultima_actualizacion).toISOString() : null,
      }));
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async registrarIngresoStock(
    dto: RegistrarIngresoStockDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_registrar_ingreso_stock
          @almacen_id = ${dto.almacenId},
          @producto_id = ${dto.productoId},
          @unidad_medida_id = ${dto.unidadMedidaId},
          @cantidad = ${dto.cantidad},
          @observacion = ${dto.observacion?.trim() || null},
          @usuario_id = ${userId || null}`,
      );

      const r = rows[0];
      const resultado = {
        movimientoId: this.toNum(r.movimiento_id),
        almacenId: this.toNum(r.almacen_id),
        productoId: this.toNum(r.producto_id),
        cantidadIngresada: this.toNum(r.cantidad_ingresada),
        factorConversion: this.toNum(r.factor_conversion, 1),
        cantidadBase: this.toNum(r.cantidad_base),
        stockAnterior: this.toNum(r.stock_anterior),
        stockActual: this.toNum(r.stock_actual),
      };

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'almacen_stock',
        entityId: `${dto.almacenId}:${dto.productoId}`,
        changes: {
          subAction: 'INGRESO_STOCK',
          new: resultado,
        },
        ipAddress,
        userAgent,
      });

      return resultado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async listarMermas(query: ListarMermasQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const estado = query.estado || 'TODOS';
    const search = query.search?.trim() || null;

    const fechaDesdeSql = query.fechaDesde
      ? Prisma.sql`${query.fechaDesde.slice(0, 10)}`
      : Prisma.sql`NULL`;
    const fechaHastaSql = query.fechaHasta
      ? Prisma.sql`${query.fechaHasta.slice(0, 10)}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_mermas
          @search = ${search},
          @almacen_id = ${query.almacenId ?? null},
          @producto_id = ${query.productoId ?? null},
          @motivo_merma_id = ${query.motivoMermaId ?? null},
          @usuario_id = ${query.usuarioId?.trim() || null},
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
        productoId: this.toNum(r.producto_id),
        productoCodigo: String(r.producto_codigo || ''),
        productoNombre: String(r.producto_nombre || ''),
        unidadMedidaId: this.toNum(r.unidad_medida_id),
        unidadCodigo: String(r.unidad_codigo || ''),
        unidadAbreviatura: String(r.unidad_abreviatura || ''),
        unidadBaseAbreviatura: String(r.unidad_base_abreviatura || ''),
        motivoMermaId: this.toNum(r.motivo_merma_id),
        motivoCodigo: String(r.motivo_codigo || ''),
        motivoNombre: String(r.motivo_nombre || ''),
        cantidad: this.toNum(r.cantidad),
        factorConversion: this.toNum(r.factor_conversion, 1),
        cantidadBase: this.toNum(r.cantidad_base),
        observacion: String(r.observacion || ''),
        estado: String(r.estado || 'BORRADOR') as 'BORRADOR' | 'CONFIRMADA' | 'ANULADA',
        fechaMerma: r.fecha_merma ? new Date(r.fecha_merma).toISOString() : null,
        movimientoDescuentoId: r.movimiento_descuento_id !== null && r.movimiento_descuento_id !== undefined ? this.toNum(r.movimiento_descuento_id) : null,
        movimientoReversionId: r.movimiento_reversion_id !== null && r.movimiento_reversion_id !== undefined ? this.toNum(r.movimiento_reversion_id) : null,
        registradoPor: r.registrado_por ?? null,
        registradoPorNombre: r.registrado_por_nombre ?? null,
        confirmadoAt: r.confirmado_at ? new Date(r.confirmado_at).toISOString() : null,
        anuladoAt: r.anulado_at ? new Date(r.anulado_at).toISOString() : null,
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

  async obtenerMermaDetalle(id: number): Promise<MermaDetalleView> {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_obtener_merma_detalle @merma_id = ${id}`,
      );
      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró la merma con ID ${id}.`);
      }
      return this.mapDetalleRow(rows[0]);
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async registrarMerma(
    dto: CrearMermaDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<MermaDetalleView> {
    const fechaMermaSql = dto.fechaMerma
      ? Prisma.sql`${new Date(dto.fechaMerma)}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_registrar_merma
          @almacen_id = ${dto.almacenId},
          @producto_id = ${dto.productoId},
          @unidad_medida_id = ${dto.unidadMedidaId},
          @motivo_merma_id = ${dto.motivoMermaId},
          @cantidad = ${dto.cantidad},
          @observacion = ${dto.observacion.trim()},
          @fecha_merma = ${fechaMermaSql},
          @confirmar_inmediatamente = ${dto.confirmarInmediatamente ? 1 : 0},
          @usuario_id = ${userId || null}`,
      );

      const merma = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'almacen_merma',
        entityId: String(merma.id),
        changes: {
          subAction: dto.confirmarInmediatamente ? 'CREAR_Y_CONFIRMAR_MERMA' : 'CREAR_MERMA_BORRADOR',
          new: {
            codigo: merma.codigo,
            estado: merma.estado,
            almacenId: merma.almacenId,
            productoId: merma.productoId,
            cantidad: merma.cantidad,
            unidadCodigo: merma.unidadCodigo,
            cantidadBase: merma.cantidadBase,
            motivoCodigo: merma.motivoCodigo,
            observacion: merma.observacion,
            movimientoDescuentoId: merma.movimientoDescuentoId,
          },
        },
        ipAddress,
        userAgent,
      });

      return merma;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async editarMerma(
    id: number,
    dto: EditarMermaDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<MermaDetalleView> {
    const anterior = await this.obtenerMermaDetalle(id);
    const fechaMermaSql = dto.fechaMerma
      ? Prisma.sql`${new Date(dto.fechaMerma)}`
      : Prisma.sql`NULL`;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_editar_merma
          @merma_id = ${id},
          @almacen_id = ${dto.almacenId},
          @producto_id = ${dto.productoId},
          @unidad_medida_id = ${dto.unidadMedidaId},
          @motivo_merma_id = ${dto.motivoMermaId},
          @cantidad = ${dto.cantidad},
          @observacion = ${dto.observacion.trim()},
          @fecha_merma = ${fechaMermaSql}`,
      );

      const actualizada = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_merma',
        entityId: String(actualizada.id),
        changes: {
          subAction: 'EDITAR_MERMA_BORRADOR',
          old: {
            almacenId: anterior.almacenId,
            productoId: anterior.productoId,
            cantidad: anterior.cantidad,
            unidadMedidaId: anterior.unidadMedidaId,
            motivoMermaId: anterior.motivoMermaId,
            observacion: anterior.observacion,
          },
          new: {
            almacenId: actualizada.almacenId,
            productoId: actualizada.productoId,
            cantidad: actualizada.cantidad,
            unidadMedidaId: actualizada.unidadMedidaId,
            motivoMermaId: actualizada.motivoMermaId,
            observacion: actualizada.observacion,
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

  async confirmarMerma(
    id: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<MermaDetalleView> {
    const anterior = await this.obtenerMermaDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_confirmar_merma
          @merma_id = ${id},
          @usuario_id = ${userId || null}`,
      );

      const confirmada = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_merma',
        entityId: String(confirmada.id),
        changes: {
          subAction: 'CONFIRMAR_MERMA',
          old: { estado: anterior.estado },
          new: {
            estado: confirmada.estado,
            movimientoDescuentoId: confirmada.movimientoDescuentoId,
            cantidadBaseDescontada: confirmada.cantidadBase,
            stockRestante: confirmada.stockDisponibleActual,
          },
        },
        ipAddress,
        userAgent,
      });

      return confirmada;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async anularMerma(
    id: number,
    dto: AnularMermaDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<MermaDetalleView> {
    const anterior = await this.obtenerMermaDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_anular_merma
          @merma_id = ${id},
          @motivo_anulacion = ${dto.motivoAnulacion.trim()},
          @usuario_id = ${userId || null}`,
      );

      const anulada = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'DELETE',
        entity: 'almacen_merma',
        entityId: String(anulada.id),
        changes: {
          subAction: 'ANULAR_MERMA',
          old: { estado: anterior.estado, stockPrevio: anterior.stockDisponibleActual },
          new: {
            estado: anulada.estado,
            motivoAnulacion: anulada.motivoAnulacion,
            movimientoReversionId: anulada.movimientoReversionId,
            stockPosterior: anulada.stockDisponibleActual,
          },
        },
        ipAddress,
        userAgent,
      });

      return anulada;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async exportarMermasExcel(query: ListarMermasQueryDto): Promise<Buffer> {
    const { items } = await this.listarMermas({ ...query, page: 1, limit: 500 });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sistema CIP Cusco - Almacén';
    wb.created = new Date();

    const ws = wb.addWorksheet('Reporte de Mermas');
    ws.columns = [
      { header: 'Código', key: 'codigo', width: 15 },
      { header: 'Fecha y Hora', key: 'fecha', width: 20 },
      { header: 'Estado', key: 'estado', width: 14 },
      { header: 'Almacén', key: 'almacen', width: 28 },
      { header: 'Cód. Producto', key: 'prodCodigo', width: 15 },
      { header: 'Producto', key: 'producto', width: 32 },
      { header: 'Cantidad', key: 'cantidad', width: 14 },
      { header: 'Unidad', key: 'unidad', width: 12 },
      { header: 'Cant. Base', key: 'cantidadBase', width: 14 },
      { header: 'UM Base', key: 'umBase', width: 10 },
      { header: 'Motivo', key: 'motivo', width: 26 },
      { header: 'Observación', key: 'observacion', width: 42 },
      { header: 'Registrado por', key: 'usuario', width: 24 },
      { header: 'ID Mov. Kardex', key: 'movId', width: 14 },
    ];

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF8F0404' },
    };

    for (const m of items) {
      ws.addRow({
        codigo: m.codigo,
        fecha: m.fechaMerma ? new Date(m.fechaMerma).toLocaleString('es-PE') : '',
        estado: m.estado,
        almacen: m.almacenNombre,
        prodCodigo: m.productoCodigo,
        producto: m.productoNombre,
        cantidad: m.cantidad,
        unidad: `${m.unidadCodigo} (${m.unidadAbreviatura})`,
        cantidadBase: m.cantidadBase,
        umBase: m.unidadBaseAbreviatura,
        motivo: m.motivoNombre,
        observacion: m.observacion,
        usuario: m.registradoPorNombre || 'Sistema',
        movId: m.movimientoDescuentoId || '-',
      });
    }

    const arrayBuf = await wb.xlsx.writeBuffer();
    return Buffer.from(arrayBuf);
  }
}
