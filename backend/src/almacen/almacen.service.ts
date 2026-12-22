import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BarcodeService, EtiquetaProductoInput } from './barcode.service';
import {
  ActualizarConversionDto,
  ActualizarProductoDto,
  AgregarConversionDto,
  ConvertirUnidadDto,
  CrearProductoDto,
  DarBajaProductoDto,
  EtiquetaPdfQueryDto,
  EtiquetasLoteDto,
  ListarProductosQueryDto,
  SimularMovimientoStockDto,
} from './dto/producto.dto';

export interface ProductoUnidadView {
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

export interface SiguienteUnidadPermitidaView {
  id: number;
  codigoSunat: string;
  nombre: string;
  abreviatura: string;
  familia: string;
  nivelJerarquia: number;
  permiteDecimales: boolean;
}

export interface ProductoDetalleView {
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
  unidades: ProductoUnidadView[];
  siguientesUnidadesPermitidas: SiguienteUnidadPermitidaView[];
}

@Injectable()
export class AlmacenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly barcodeService: BarcodeService,
  ) {}

  private toNum(val: any, fallback = 0): number {
    if (val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  private toBool(val: any): boolean {
    return val === true || val === 1 || val === '1' || val === 'true';
  }

  private mapDetalleRow(row: any): ProductoDetalleView {
    let unidadesRaw: any[] = [];
    if (typeof row.unidades_json === 'string' && row.unidades_json.trim()) {
      try {
        unidadesRaw = JSON.parse(row.unidades_json);
      } catch {
        unidadesRaw = [];
      }
    }

    let siguientesRaw: any[] = [];
    if (typeof row.siguientes_unidades_json === 'string' && row.siguientes_unidades_json.trim()) {
      try {
        siguientesRaw = JSON.parse(row.siguientes_unidades_json);
      } catch {
        siguientesRaw = [];
      }
    }

    const unidades: ProductoUnidadView[] = unidadesRaw.map((u) => ({
      id: this.toNum(u.id),
      unidadMedidaId: this.toNum(u.unidadMedidaId),
      codigoSunat: String(u.codigoSunat || ''),
      unidadNombre: String(u.unidadNombre || ''),
      unidadAbreviatura: String(u.unidadAbreviatura || ''),
      permiteDecimales: this.toBool(u.permiteDecimales),
      familia: String(u.familia || 'CONTEO'),
      nivelJerarquia: this.toNum(u.nivelJerarquia, 1),
      nivelOrden: this.toNum(u.nivelOrden, 1),
      unidadInferiorId: u.unidadInferiorId !== null && u.unidadInferiorId !== undefined ? this.toNum(u.unidadInferiorId) : null,
      unidadInferiorCodigo: u.unidadInferiorCodigo || null,
      unidadInferiorNombre: u.unidadInferiorNombre || null,
      unidadInferiorAbreviatura: u.unidadInferiorAbreviatura || null,
      cantidadPorInferior: this.toNum(u.cantidadPorInferior, 1),
      factorConversion: this.toNum(u.factorConversion, 1),
      esUnidadBase: this.toBool(u.esUnidadBase),
      esUnidadCompra: this.toBool(u.esUnidadCompra),
      esUnidadVenta: this.toBool(u.esUnidadVenta),
      precioCompraRef: u.precioCompraRef !== null && u.precioCompraRef !== undefined ? this.toNum(u.precioCompraRef) : null,
      precioVentaRef: u.precioVentaRef !== null && u.precioVentaRef !== undefined ? this.toNum(u.precioVentaRef) : null,
      codigoBarrasPresentacion: u.codigoBarrasPresentacion || null,
      activo: this.toBool(u.activo),
    }));

    const siguientesUnidadesPermitidas: SiguienteUnidadPermitidaView[] = siguientesRaw.map((s) => ({
      id: this.toNum(s.id),
      codigoSunat: String(s.codigoSunat || ''),
      nombre: String(s.nombre || ''),
      abreviatura: String(s.abreviatura || ''),
      familia: String(s.familia || 'CONTEO'),
      nivelJerarquia: this.toNum(s.nivelJerarquia, 2),
      permiteDecimales: this.toBool(s.permiteDecimales),
    }));

    return {
      id: this.toNum(row.id),
      codigo: String(row.codigo || ''),
      codigoBarras: String(row.codigo_barras || ''),
      nombre: String(row.nombre || ''),
      descripcion: row.descripcion ?? null,
      categoriaId: this.toNum(row.categoria_id),
      categoriaCodigo: String(row.categoria_codigo || ''),
      categoriaNombre: String(row.categoria_nombre || ''),
      unidadBaseId: this.toNum(row.unidad_base_id),
      unidadBaseCodigo: String(row.unidad_base_codigo || ''),
      unidadBaseNombre: String(row.unidad_base_nombre || ''),
      unidadBaseAbreviatura: String(row.unidad_base_abreviatura || ''),
      unidadBasePermiteDecimales: this.toBool(row.unidad_base_permite_decimales),
      unidadBaseFamilia: String(row.unidad_base_familia || 'CONTEO'),
      nivelMaximo: this.toNum(row.nivel_maximo, 1),
      usaStock: row.usa_stock === undefined ? true : this.toBool(row.usa_stock),
      stockMinimo: this.toNum(row.stock_minimo, 0),
      stockActualTotal: this.toNum(row.stock_actual_total, 0),
      activo: this.toBool(row.activo),
      motivoBaja: row.motivo_baja ?? null,
      fechaBaja: row.fecha_baja ? new Date(row.fecha_baja).toISOString() : null,
      dadoDeBajaPor: row.dado_de_baja_por ?? null,
      creadoPor: row.creado_por ?? null,
      actualizadoPor: row.actualizado_por ?? null,
      createdAt: row.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
      updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
      unidades,
      siguientesUnidadesPermitidas,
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

    const rawMsg = String(err?.meta?.message || err?.message || '');
    const customMatch = rawMsg.match(/Message:\s*([^\r\n]+)/i);
    const extracted = customMatch ? customMatch[1].trim() : rawMsg;

    if (extracted.includes('no existe') && extracted.toLowerCase().includes('producto')) {
      throw new NotFoundException(extracted);
    }

    if (extracted.includes('DUPLICADO:') || rawMsg.includes('51049')) {
      throw new ConflictException(extracted.replace(/^DUPLICADO:\s*/i, ''));
    }

    if (rawMsg.includes('51051') || extracted.includes('desactivar el control de stock')) {
      throw new ConflictException(extracted);
    }

    if (
      extracted.includes('UNIQUE') ||
      extracted.includes('duplicate key') ||
      extracted.includes('UX_almacen_prod_um_barcode_pres') ||
      extracted.includes('UQ_almacen_')
    ) {
      throw new ConflictException(
        'Ya existe un registro con el mismo código único o unidad de medida duplicada.',
      );
    }

    if (
      /510[0-4]\d/.test(rawMsg) ||
      extracted.includes('Inconsistencia matemática') ||
      extracted.includes('múltiplo entero exacto') ||
      extracted.includes('rompe la consistencia') ||
      extracted.includes('unidad más pequeña') ||
      extracted.includes('unidad mínima') ||
      extracted.includes('Orden no ascendente') ||
      extracted.includes('saltar niveles') ||
      extracted.includes('orden descendente') ||
      extracted.includes('nivel superior') ||
      extracted.includes('El nombre del producto') ||
      extracted.includes('unidad de medida') ||
      extracted.includes('categoría') ||
      extracted.includes('factor') ||
      extracted.includes('equivalente') ||
      extracted.includes('equivalencia') ||
      extracted.includes('estrictamente mayor') ||
      extracted.includes('motivo de baja') ||
      extracted.includes('dado de baja') ||
      extracted.includes('encuentra activo') ||
      extracted.includes('cantidad a convertir') ||
      extracted.includes('familia incompatible') ||
      extracted.includes('ya se encuentra registrada') ||
      extracted.includes('conversión solicitada')
    ) {
      throw new BadRequestException(extracted);
    }

    throw new InternalServerErrorException(
      'Error al ejecutar la operación en base de datos de Almacén.',
    );
  }

  async listarCatalogos() {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_catalogos`,
      );
      const row = rows?.[0];
      const unidades = row?.unidades_json ? JSON.parse(row.unidades_json) : [];
      const categorias = row?.categorias_json ? JSON.parse(row.categorias_json) : [];

      return {
        unidades: unidades.map((u: any) => ({
          id: this.toNum(u.id),
          codigoSunat: String(u.codigoSunat || ''),
          nombre: String(u.nombre || ''),
          abreviatura: String(u.abreviatura || ''),
          permiteDecimales: this.toBool(u.permiteDecimales),
          familia: String(u.familia || 'CONTEO'),
          nivelJerarquia: this.toNum(u.nivelJerarquia, 1),
          esUnidadMinima: this.toBool(u.esUnidadMinima),
        })),
        categorias: categorias.map((c: any) => ({
          id: this.toNum(c.id),
          codigo: String(c.codigo || ''),
          nombre: String(c.nombre || ''),
          descripcion: c.descripcion ?? null,
        })),
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async listarProductos(query: ListarProductosQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const estado = query.estado || 'ACTIVO';
    const sortBy = query.sortBy || 'created_at';
    const sortDir = query.sortDir || 'DESC';
    const search = query.search?.trim() || null;
    const categoriaId = query.categoriaId ?? null;
    const almacenId = query.almacenId ?? null;
    const usaStockParam =
      query.usaStock === 'SI' ? 1 : query.usaStock === 'NO' ? 0 : null;

    try {
      const offset = (page - 1) * limit;
      const dirSql = sortDir === 'ASC' ? 'ASC' : 'DESC';
      const orderColMap: Record<string, string> = {
        codigo: 'p.codigo',
        nombre: 'p.nombre',
        categoria: 'c.nombre',
        activo: 'p.activo',
      };
      const orderCol = orderColMap[sortBy] || 'p.created_at';
      const orderBySql = Prisma.raw(`${orderCol} ${dirSql}, p.id DESC`);

      const rows = almacenId
        ? await this.prisma.$queryRaw<any[]>(
            Prisma.sql`SELECT
                p.id,
                p.codigo,
                p.codigo_barras,
                p.nombre,
                p.descripcion,
                p.categoria_id,
                c.codigo AS categoria_codigo,
                c.nombre AS categoria_nombre,
                p.unidad_base_id,
                ub.codigo_sunat AS unidad_base_codigo,
                ub.nombre AS unidad_base_nombre,
                ub.abreviatura AS unidad_base_abreviatura,
                p.usa_stock,
                p.stock_minimo,
                ISNULL(s.stock_actual, 0) AS stock_actual_total,
                p.activo,
                p.motivo_baja,
                p.fecha_baja,
                p.created_at,
                p.updated_at,
                ISNULL(ru.total_unidades, 1) AS total_unidades,
                ru.unidad_compra_codigo,
                ru.unidad_compra_abreviatura,
                ru.unidad_compra_nombre,
                ru.unidad_compra_factor,
                ru.unidad_venta_codigo,
                ru.unidad_venta_abreviatura,
                ru.unidad_venta_nombre,
                ru.unidad_venta_factor,
                COUNT(1) OVER() AS total_registros
              FROM dbo.almacen_productos p
              INNER JOIN dbo.almacen_stock s ON s.producto_id = p.id AND s.almacen_id = ${almacenId}
              INNER JOIN dbo.almacen_categorias c ON c.id = p.categoria_id
              INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
              OUTER APPLY dbo.fn_almacen_resumen_unidades_producto(p.id) ru
              WHERE 1 = 1
                ${categoriaId !== null ? Prisma.sql`AND p.categoria_id = ${categoriaId}` : Prisma.empty}
                ${usaStockParam !== null ? Prisma.sql`AND p.usa_stock = ${usaStockParam}` : Prisma.empty}
                ${
                  estado === 'ACTIVO'
                    ? Prisma.sql`AND p.activo = 1`
                    : estado === 'INACTIVO'
                      ? Prisma.sql`AND p.activo = 0`
                      : Prisma.empty
                }
                ${
                  search
                    ? Prisma.sql`AND (
                        p.codigo LIKE N'%' + ${search} + N'%'
                        OR p.codigo_barras LIKE N'%' + ${search} + N'%'
                        OR p.nombre LIKE N'%' + ${search} + N'%'
                        OR c.nombre LIKE N'%' + ${search} + N'%'
                      )`
                    : Prisma.empty
                }
              ORDER BY ${orderBySql}
              OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`,
          )
        : await this.prisma.$queryRaw<any[]>(
            Prisma.sql`EXEC dbo.sp_almacen_listar_productos
              @search = ${search},
              @categoria_id = ${categoriaId},
              @estado = ${estado},
              @usa_stock = ${usaStockParam},
              @page = ${page},
              @limit = ${limit},
              @sort_by = ${sortBy},
              @sort_dir = ${sortDir}`,
          );

      const total = rows.length > 0 ? this.toNum(rows[0].total_registros, 0) : 0;

      // Fallback si el SP aún no retorna stock_actual_total en algún entorno
      const stockMap: Record<number, number> = {};
      if (
        rows.length > 0 &&
        rows[0].stock_actual_total === undefined &&
        this.prisma.almacenStock?.groupBy
      ) {
        const productIds = rows
          .map((r) => this.toNum(r.id))
          .filter((id) => id > 0);
        if (productIds.length > 0) {
          const stockRows = await this.prisma.almacenStock.groupBy({
            by: ['productoId'],
            where: { productoId: { in: productIds } },
            _sum: { stockActual: true },
          });
          for (const sr of stockRows) {
            stockMap[sr.productoId] = this.toNum(sr._sum?.stockActual, 0);
          }
        }
      }

      const items = rows.map((r) => ({
        id: this.toNum(r.id),
        codigo: String(r.codigo || ''),
        codigoBarras: String(r.codigo_barras || ''),
        nombre: String(r.nombre || ''),
        descripcion: r.descripcion ?? null,
        categoriaId: this.toNum(r.categoria_id),
        categoriaCodigo: String(r.categoria_codigo || ''),
        categoriaNombre: String(r.categoria_nombre || ''),
        unidadBaseId: this.toNum(r.unidad_base_id),
        unidadBaseCodigo: String(r.unidad_base_codigo || ''),
        unidadBaseNombre: String(r.unidad_base_nombre || ''),
        unidadBaseAbreviatura: String(r.unidad_base_abreviatura || ''),
        usaStock: r.usa_stock === undefined ? true : this.toBool(r.usa_stock),
        stockMinimo: this.toNum(r.stock_minimo, 0),
        stockActualTotal:
          r.stock_actual_total !== undefined
            ? this.toNum(r.stock_actual_total, 0)
            : (stockMap[this.toNum(r.id)] ?? 0),
        activo: this.toBool(r.activo),
        motivoBaja: r.motivo_baja ?? null,
        fechaBaja: r.fecha_baja ? new Date(r.fecha_baja).toISOString() : null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
        totalUnidades: this.toNum(r.total_unidades, 1),
        unidadCompra: r.unidad_compra_codigo
          ? {
              codigoSunat: String(r.unidad_compra_codigo),
              abreviatura: String(r.unidad_compra_abreviatura || ''),
              nombre: String(r.unidad_compra_nombre || ''),
              factorConversion: this.toNum(r.unidad_compra_factor, 1),
            }
          : null,
        unidadVenta: r.unidad_venta_codigo
          ? {
              codigoSunat: String(r.unidad_venta_codigo),
              abreviatura: String(r.unidad_venta_abreviatura || ''),
              nombre: String(r.unidad_venta_nombre || ''),
              factorConversion: this.toNum(r.unidad_venta_factor, 1),
            }
          : null,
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

  async obtenerProductoDetalle(id: number): Promise<ProductoDetalleView> {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_obtener_producto_detalle @producto_id = ${id}`,
      );
      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró el producto con ID ${id}.`);
      }
      const detalle = this.mapDetalleRow(rows[0]);
      detalle.almacenIds = await this.obtenerAlmacenIdsProducto(id);
      return detalle;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async registrarProducto(
    dto: CrearProductoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ProductoDetalleView> {
    const usaStock = dto.usaStock !== false;
    const stockMinimo = usaStock ? (dto.stockMinimo ?? 0) : 0;
    const categoriaId = dto.categoriaId ?? (await this.resolverCategoriaDefaultId());

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_registrar_producto
          @nombre = ${dto.nombre.trim()},
          @descripcion = ${dto.descripcion?.trim() || null},
          @categoria_id = ${categoriaId},
          @unidad_base_id = ${dto.unidadBaseId},
          @usa_stock = ${usaStock ? 1 : 0},
          @stock_minimo = ${stockMinimo},
          @precio_compra_ref = ${dto.precioCompraRef ?? null},
          @precio_venta_ref = ${dto.precioVentaRef ?? null},
          @usuario_id = ${userId || null}`,
      );

      if (!rows || rows.length === 0) {
        throw new InternalServerErrorException('El procedimiento no devolvió el producto registrado.');
      }

      const producto = this.mapDetalleRow(rows[0]);
      await this.asignarProductoAAlmacenes(producto.id, dto.almacenIds);
      producto.almacenIds = await this.obtenerAlmacenIdsProducto(producto.id);

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'almacen_producto',
        entityId: String(producto.id),
        changes: {
          new: {
            codigo: producto.codigo,
            codigoBarras: producto.codigoBarras,
            nombre: producto.nombre,
            categoriaId: producto.categoriaId,
            unidadBaseId: producto.unidadBaseId,
            unidadBaseCodigo: producto.unidadBaseCodigo,
            usaStock: producto.usaStock,
            stockMinimo: producto.stockMinimo,
          },
        },
        ipAddress,
        userAgent,
      });

      return producto;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async actualizarProducto(
    id: number,
    dto: ActualizarProductoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ProductoDetalleView> {
    const anterior = await this.obtenerProductoDetalle(id);
    const usaStock = dto.usaStock === undefined ? anterior.usaStock : dto.usaStock;
    const stockMinimo = usaStock ? (dto.stockMinimo ?? 0) : 0;
    const categoriaId =
      dto.categoriaId ?? anterior.categoriaId ?? (await this.resolverCategoriaDefaultId());
    const cambioUnidadBase = dto.unidadBaseId !== anterior.unidadBaseId;
    const unidadCompraIdEfectiva =
      cambioUnidadBase && dto.unidadCompraId === anterior.unidadBaseId
        ? dto.unidadBaseId
        : (dto.unidadCompraId ?? null);
    const unidadVentaIdEfectiva =
      cambioUnidadBase && dto.unidadVentaId === anterior.unidadBaseId
        ? dto.unidadBaseId
        : (dto.unidadVentaId ?? null);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_actualizar_producto
          @producto_id = ${id},
          @nombre = ${dto.nombre.trim()},
          @descripcion = ${dto.descripcion?.trim() || null},
          @categoria_id = ${categoriaId},
          @unidad_base_id = ${dto.unidadBaseId},
          @usa_stock = ${usaStock ? 1 : 0},
          @stock_minimo = ${stockMinimo},
          @precio_compra_ref = ${dto.precioCompraRef ?? null},
          @precio_venta_ref = ${dto.precioVentaRef ?? null},
          @unidad_compra_id = ${unidadCompraIdEfectiva},
          @unidad_venta_id = ${unidadVentaIdEfectiva},
          @usuario_id = ${userId || null}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_producto',
        entityId: String(actualizado.id),
        changes: {
          old: {
            nombre: anterior.nombre,
            categoriaId: anterior.categoriaId,
            unidadBaseId: anterior.unidadBaseId,
            usaStock: anterior.usaStock,
            stockMinimo: anterior.stockMinimo,
          },
          new: {
            nombre: actualizado.nombre,
            categoriaId: actualizado.categoriaId,
            unidadBaseId: actualizado.unidadBaseId,
            usaStock: actualizado.usaStock,
            stockMinimo: actualizado.stockMinimo,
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

  async agregarConversion(
    productoId: number,
    dto: AgregarConversionDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ProductoDetalleView> {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_agregar_conversion
          @producto_id = ${productoId},
          @unidad_medida_id = ${dto.unidadMedidaId},
          @equivalencia_unidad_base = ${dto.equivalenciaUnidadBase},
          @es_unidad_compra = ${dto.esUnidadCompra ? 1 : 0},
          @es_unidad_venta = ${dto.esUnidadVenta ? 1 : 0},
          @precio_compra_ref = ${dto.precioCompraRef ?? null},
          @precio_venta_ref = ${dto.precioVentaRef ?? null},
          @codigo_barras_presentacion = ${dto.codigoBarrasPresentacion?.trim() || null},
          @usuario_id = ${userId || null}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);
      const agregada = actualizado.unidades.find((u) => u.unidadMedidaId === dto.unidadMedidaId);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_producto',
        entityId: String(productoId),
        changes: {
          subAction: 'AGREGAR_CONVERSION_ASCENDENTE',
          new: {
            unidadMedidaId: dto.unidadMedidaId,
            codigoSunat: agregada?.codigoSunat,
            nivelOrden: agregada?.nivelOrden,
            equivalenciaUnidadBase: dto.equivalenciaUnidadBase,
            cantidadPorInferior: agregada?.cantidadPorInferior,
            esUnidadCompra: Boolean(dto.esUnidadCompra),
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

  async actualizarConversion(
    productoId: number,
    conversionId: number,
    dto: ActualizarConversionDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ProductoDetalleView> {
    const anterior = await this.obtenerProductoDetalle(productoId);
    const convAnterior = anterior.unidades.find((u) => u.id === conversionId);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_actualizar_conversion
          @producto_id = ${productoId},
          @conversion_id = ${conversionId},
          @equivalencia_unidad_base = ${dto.equivalenciaUnidadBase},
          @es_unidad_compra = ${dto.esUnidadCompra ? 1 : 0},
          @es_unidad_venta = ${dto.esUnidadVenta ? 1 : 0},
          @precio_compra_ref = ${dto.precioCompraRef ?? null},
          @precio_venta_ref = ${dto.precioVentaRef ?? null},
          @codigo_barras_presentacion = ${dto.codigoBarrasPresentacion?.trim() || null},
          @usuario_id = ${userId || null}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);
      const convNueva = actualizado.unidades.find((u) => u.id === conversionId);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_producto',
        entityId: String(productoId),
        changes: {
          subAction: 'ACTUALIZAR_CONVERSION_ASCENDENTE',
          old: convAnterior
            ? {
                conversionId,
                nivelOrden: convAnterior.nivelOrden,
                cantidadPorInferior: convAnterior.cantidadPorInferior,
                factorConversion: convAnterior.factorConversion,
              }
            : null,
          new: convNueva
            ? {
                conversionId,
                nivelOrden: convNueva.nivelOrden,
                cantidadPorInferior: convNueva.cantidadPorInferior,
                factorConversion: convNueva.factorConversion,
              }
            : null,
        },
        ipAddress,
        userAgent,
      });

      return actualizado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async eliminarConversion(
    productoId: number,
    conversionId: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ProductoDetalleView> {
    const anterior = await this.obtenerProductoDetalle(productoId);
    const convEliminada = anterior.unidades.find((u) => u.id === conversionId);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_eliminar_conversion
          @producto_id = ${productoId},
          @conversion_id = ${conversionId},
          @usuario_id = ${userId || null}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_producto',
        entityId: String(productoId),
        changes: {
          subAction: 'ELIMINAR_CONVERSION_SUPERIOR',
          old: convEliminada
            ? {
                conversionId,
                codigoSunat: convEliminada.codigoSunat,
                nivelOrden: convEliminada.nivelOrden,
                factorConversion: convEliminada.factorConversion,
              }
            : { conversionId },
          new: { nivelMaximoActual: actualizado.nivelMaximo },
        },
        ipAddress,
        userAgent,
      });

      return actualizado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async darBajaProducto(
    id: number,
    dto: DarBajaProductoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ProductoDetalleView> {
    const anterior = await this.obtenerProductoDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_dar_baja_producto
          @producto_id = ${id},
          @motivo_baja = ${dto.motivoBaja.trim()},
          @usuario_id = ${userId || null}`,
      );

      const resultado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'DELETE',
        entity: 'almacen_producto',
        entityId: String(resultado.id),
        changes: {
          old: { activo: anterior.activo, codigo: anterior.codigo, nombre: anterior.nombre },
          new: { activo: false, motivoBaja: resultado.motivoBaja },
        },
        ipAddress,
        userAgent,
      });

      return resultado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async reactivarProducto(
    id: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ProductoDetalleView> {
    const anterior = await this.obtenerProductoDetalle(id);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_reactivar_producto
          @producto_id = ${id},
          @usuario_id = ${userId || null}`,
      );

      const resultado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'almacen_producto',
        entityId: String(resultado.id),
        changes: {
          subAction: 'REACTIVAR_PRODUCTO',
          old: { activo: anterior.activo, motivoBaja: anterior.motivoBaja },
          new: { activo: true, motivoBaja: null },
        },
        ipAddress,
        userAgent,
      });

      return resultado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async convertirUnidades(id: number, dto: ConvertirUnidadDto) {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_convertir_cantidad
          @producto_id = ${id},
          @cantidad = ${dto.cantidad},
          @unidad_origen_id = ${dto.unidadOrigenId},
          @unidad_destino_id = ${dto.unidadDestinoId}`,
      );

      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró el producto con ID ${id}.`);
      }

      const r = rows[0];
      return {
        productoId: this.toNum(r.producto_id),
        productoCodigo: String(r.producto_codigo || ''),
        productoNombre: String(r.producto_nombre || ''),
        cantidadOrigen: this.toNum(r.cantidad_origen),
        unidadOrigen: {
          id: this.toNum(r.unidad_origen_id),
          codigoSunat: String(r.unidad_origen_codigo || ''),
          nombre: String(r.unidad_origen_nombre || ''),
          abreviatura: String(r.unidad_origen_abreviatura || ''),
        },
        cantidadUnidadBase: this.toNum(r.cantidad_unidad_base),
        unidadBase: {
          codigoSunat: String(r.unidad_base_codigo || ''),
          abreviatura: String(r.unidad_base_abreviatura || ''),
        },
        cantidadDestino: this.toNum(r.cantidad_destino),
        unidadDestino: {
          id: this.toNum(r.unidad_destino_id),
          codigoSunat: String(r.unidad_destino_codigo || ''),
          nombre: String(r.unidad_destino_nombre || ''),
          abreviatura: String(r.unidad_destino_abreviatura || ''),
        },
        factorConversionAplicado: this.toNum(r.factor_conversion_aplicado),
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async calcularImpactoStock(id: number, dto: SimularMovimientoStockDto) {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_calcular_impacto_stock
          @producto_id = ${id},
          @tipo_movimiento = ${dto.tipoMovimiento},
          @cantidad = ${dto.cantidad},
          @unidad_id = ${dto.unidadId}`,
      );

      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró el producto con ID ${id}.`);
      }

      const r = rows[0];
      return {
        productoId: this.toNum(r.producto_id),
        productoCodigo: String(r.producto_codigo || ''),
        productoNombre: String(r.producto_nombre || ''),
        tipoMovimiento: String(r.tipo_movimiento || 'SALIDA') as 'ENTRADA' | 'SALIDA',
        cantidadMovimiento: this.toNum(r.cantidad_movimiento),
        unidad: {
          id: this.toNum(r.unidad_id),
          codigoSunat: String(r.unidad_codigo || ''),
          nombre: String(r.unidad_nombre || ''),
          abreviatura: String(r.unidad_abreviatura || ''),
        },
        factorAUnidadBase: this.toNum(r.factor_a_unidad_base, 1),
        cantidadEnUnidadBase: this.toNum(r.cantidad_en_unidad_base),
        variacionStockBase: this.toNum(r.variacion_stock_base),
        unidadBase: {
          codigoSunat: String(r.unidad_base_codigo || ''),
          nombre: String(r.unidad_base_nombre || ''),
          abreviatura: String(r.unidad_base_abreviatura || ''),
        },
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async generarBarcodeSvg(id: number, codigoBarrasOverride?: string): Promise<string> {
    const producto = await this.obtenerProductoDetalle(id);
    const codigo = codigoBarrasOverride?.trim() || producto.codigoBarras;

    return this.barcodeService.generarSvg({
      codigoBarras: codigo,
      codigoInterno: producto.codigo,
      nombre: producto.nombre,
      unidadResumen: `${producto.unidadBaseCodigo} (${producto.unidadBaseAbreviatura})`,
    });
  }

  async generarEtiquetaPdf(
    id: number,
    query: EtiquetaPdfQueryDto,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const producto = await this.obtenerProductoDetalle(id);
    const formato = query.formato || '50x25';
    const copias = query.copias || 1;
    const codigoBarras = query.codigoBarras?.trim() || producto.codigoBarras;

    const buffer = await this.barcodeService.generarEtiquetasPdf(
      [
        {
          codigo: producto.codigo,
          codigoBarras,
          nombre: producto.nombre,
          categoriaNombre: producto.categoriaNombre,
          unidadResumen: `UM: ${producto.unidadBaseCodigo} (${producto.unidadBaseAbreviatura})`,
          copias,
        },
      ],
      formato,
    );

    return {
      buffer,
      filename: `etiqueta-${producto.codigo}-${formato}.pdf`,
    };
  }

  async generarEtiquetasLotePdf(dto: EtiquetasLoteDto): Promise<{ buffer: Buffer; filename: string }> {
    if (!dto.items || dto.items.length === 0) {
      throw new BadRequestException('Debe incluir al menos un producto en el lote.');
    }

    const etiquetas: EtiquetaProductoInput[] = [];
    for (const item of dto.items) {
      const producto = await this.obtenerProductoDetalle(item.productoId);
      etiquetas.push({
        codigo: producto.codigo,
        codigoBarras: producto.codigoBarras,
        nombre: producto.nombre,
        categoriaNombre: producto.categoriaNombre,
        unidadResumen: `UM: ${producto.unidadBaseCodigo} (${producto.unidadBaseAbreviatura})`,
        copias: item.copias,
      });
    }

    const formato = dto.formato || 'a4';
    const buffer = await this.barcodeService.generarEtiquetasPdf(etiquetas, formato);
    return {
      buffer,
      filename: `etiquetas-almacen-${formato}.pdf`,
    };
  }

  private async resolverCategoriaDefaultId(): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ id: number }>>(
      Prisma.sql`SELECT TOP 1 id FROM dbo.almacen_categorias WHERE activo = 1 ORDER BY id ASC`,
    );
    return rows?.[0]?.id ? this.toNum(rows[0].id, 1) : 1;
  }

  private async obtenerAlmacenIdsProducto(productoId: number): Promise<number[]> {
    try {
      const rows = await this.prisma.$queryRawUnsafe<Array<{ almacen_id: number }>>(
        `SELECT s.almacen_id
         FROM dbo.almacen_stock s
         INNER JOIN dbo.almacen_ubicaciones u
           ON u.id = s.almacen_id AND u.activo = 1 AND u.tipo = 'ALMACEN'
         WHERE s.producto_id = @P1
         ORDER BY s.almacen_id ASC`,
        productoId,
      );
      return (rows || []).map((r) => this.toNum(r.almacen_id)).filter((n) => n > 0);
    } catch {
      return [];
    }
  }

  private async asignarProductoAAlmacenes(productoId: number, almacenIds?: number[]): Promise<void> {
    const idsUnicos = Array.from(
      new Set((almacenIds || []).map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)),
    );
    if (idsUnicos.length === 0) return;

    await this.prisma.$queryRaw(
      Prisma.sql`INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
        SELECT u.id, ${productoId}, 0
        FROM dbo.almacen_ubicaciones u
        WHERE u.activo = 1
          AND u.tipo = 'ALMACEN'
          AND u.id IN (${Prisma.join(idsUnicos)})
          AND NOT EXISTS (
            SELECT 1 FROM dbo.almacen_stock s
            WHERE s.almacen_id = u.id AND s.producto_id = ${productoId}
          )`,
    );
  }
}
