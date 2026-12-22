import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  ActualizarComboDto,
  CambiarEstadoComboDto,
  CrearComboDto,
  ListarCombosQueryDto,
  ValidarStockComboDto,
} from './dto/combo.dto';

export interface ComboComponenteView {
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

export interface ComboView {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  categoriaId: number | null;
  categoriaNombre: string | null;
  precioCompraManual: number | null;
  precioVentaManual: number | null;
  imagenBase64: string | null;
  costoCalculado: number;
  precioCalculado: number;
  costoEfectivo: number;
  precioEfectivo: number;
  activo: boolean;
  motivoBaja: string | null;
  fechaBaja: string | null;
  createdAt: string;
  updatedAt: string;
  componentes: ComboComponenteView[];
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

@Injectable()
export class CombosService {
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

  /**
   * Regla de negocio:
   * El stock disponible de un combo en un almacén es el MÍNIMO de
   * FLOOR(stock_disponible_componente_i / cantidad_requerida_i) entre sus componentes que utilizan stock.
   * Si el combo no tiene componentes o alguno está inactivo, retorna 0.
   * Si todos sus componentes están activos y ninguno controla stock, retorna null (sin restricción de stock).
   */
  calcularStockComboEnAlmacen(
    componentes: {
      cantidad: number;
      productoActivo: boolean;
      usaStock?: boolean;
      stockPorAlmacen: Record<number, number>;
    }[],
    almacenId: number,
  ): number | null {
    if (!componentes || componentes.length === 0) return 0;

    for (const c of componentes) {
      if (!c.productoActivo || c.cantidad <= 0) return 0;
    }

    const conStock = componentes.filter((c) => c.usaStock !== false);
    if (conStock.length === 0) return null;

    let minimo = Number.POSITIVE_INFINITY;
    for (const c of conStock) {
      const stockComp = Math.max(0, this.toNum(c.stockPorAlmacen?.[almacenId], 0));
      const posibles = Math.floor(stockComp / c.cantidad);
      if (posibles < minimo) minimo = posibles;
    }

    return Number.isFinite(minimo) ? Math.max(0, minimo) : 0;
  }

  private async enriquecerCombos(comboRows: any[], almacenIdFiltro?: number): Promise<ComboView[]> {
    if (!comboRows || comboRows.length === 0) return [];

    const comboIds = comboRows.map((c) => this.toNum(c.id));
    const [compRows, almacenesRows, stockRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            cc.id, cc.combo_id AS comboId, cc.producto_id AS productoId, cc.cantidad,
            p.codigo AS productoCodigo, p.nombre AS productoNombre, p.activo AS productoActivo,
            p.usa_stock AS productoUsaStock,
            p.unidad_base_id AS unidadBaseId,
            um.abreviatura AS unidadBaseAbreviatura,
            pu.precio_compra_ref AS precioCompraRef,
            pu.precio_venta_ref AS precioVentaRef
          FROM dbo.almacen_combo_componentes cc
          INNER JOIN dbo.almacen_productos p ON p.id = cc.producto_id
          INNER JOIN dbo.sunat_unidades_medida um ON um.id = p.unidad_base_id
          LEFT JOIN dbo.almacen_producto_unidades pu
            ON pu.producto_id = p.id AND pu.unidad_medida_id = p.unidad_base_id AND pu.activo = 1
          WHERE cc.combo_id IN (${Prisma.join(comboIds)})
          ORDER BY cc.id ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT id FROM dbo.almacen_ubicaciones WHERE activo = 1 AND tipo = 'ALMACEN' ORDER BY id ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT almacen_id AS almacenId, producto_id AS productoId, stock_actual AS stockActual
          FROM dbo.almacen_stock`,
      ),
    ]);

    const almacenIds = almacenesRows.map((a) => this.toNum(a.id));
    const stockPorProducto = new Map<number, Record<number, number>>();
    for (const s of stockRows) {
      const pId = this.toNum(s.productoId);
      const aId = this.toNum(s.almacenId);
      const map = stockPorProducto.get(pId) || {};
      map[aId] = this.toNum(s.stockActual, 0);
      stockPorProducto.set(pId, map);
    }

    const compsPorCombo = new Map<number, ComboComponenteView[]>();
    for (const r of compRows) {
      const cId = this.toNum(r.comboId);
      const pId = this.toNum(r.productoId);
      const sMap = stockPorProducto.get(pId) || {};
      const stockTotal = almacenIds.reduce((sum, aId) => sum + this.toNum(sMap[aId], 0), 0);

      const list = compsPorCombo.get(cId) || [];
      list.push({
        id: this.toNum(r.id),
        productoId: pId,
        productoCodigo: String(r.productoCodigo || ''),
        productoNombre: String(r.productoNombre || ''),
        productoActivo: this.toBool(r.productoActivo),
        usaStock: r.productoUsaStock === undefined ? true : this.toBool(r.productoUsaStock),
        unidadBaseId: this.toNum(r.unidadBaseId),
        unidadBaseAbreviatura: String(r.unidadBaseAbreviatura || 'UND'),
        cantidad: this.toNum(r.cantidad),
        precioCompraRef: this.toNullableNum(r.precioCompraRef),
        precioVentaRef: this.toNullableNum(r.precioVentaRef),
        stockPorAlmacen: sMap,
        stockTotal: Number(stockTotal.toFixed(4)),
      });
      compsPorCombo.set(cId, list);
    }

    return comboRows.map((row) => {
      const id = this.toNum(row.id);
      const componentes = compsPorCombo.get(id) || [];

      const inactivos = componentes.filter((c) => !c.productoActivo);
      const requiereControlStock = componentes.some((c) => c.usaStock);
      const stockPorAlmacen: Record<number, number | null> = {};
      let stockTotalDisponible: number | null = requiereControlStock
        ? 0
        : inactivos.length > 0
          ? 0
          : null;
      for (const aId of almacenIds) {
        const s = this.calcularStockComboEnAlmacen(componentes, aId);
        stockPorAlmacen[aId] = s;
        if (requiereControlStock && typeof s === 'number') {
          stockTotalDisponible = (stockTotalDisponible ?? 0) + s;
        }
      }

      const costoCalculado = Number(
        componentes
          .reduce((sum, c) => sum + (c.precioCompraRef ?? 0) * c.cantidad, 0)
          .toFixed(2),
      );
      const precioCalculado = Number(
        componentes
          .reduce((sum, c) => sum + (c.precioVentaRef ?? 0) * c.cantidad, 0)
          .toFixed(2),
      );

      const precioCompraManual = this.toNullableNum(row.precio_compra_manual);
      const precioVentaManual = this.toNullableNum(row.precio_venta_manual);

      return {
        id,
        codigo: String(row.codigo || ''),
        nombre: String(row.nombre || ''),
        descripcion: row.descripcion ? String(row.descripcion) : null,
        categoriaId: this.toNullableNum(row.categoria_id),
        categoriaNombre: row.categoria_nombre ? String(row.categoria_nombre) : null,
        precioCompraManual,
        precioVentaManual,
        imagenBase64: row.imagen_base64 ? String(row.imagen_base64) : null,
        costoCalculado,
        precioCalculado,
        costoEfectivo: precioCompraManual !== null ? precioCompraManual : costoCalculado,
        precioEfectivo: precioVentaManual !== null ? precioVentaManual : precioCalculado,
        activo: this.toBool(row.activo),
        motivoBaja: row.motivo_baja ? String(row.motivo_baja) : null,
        fechaBaja: row.fecha_baja ? new Date(row.fecha_baja).toISOString() : null,
        createdAt: new Date(row.created_at).toISOString(),
        updatedAt: new Date(row.updated_at).toISOString(),
        componentes,
        requiereControlStock,
        stockPorAlmacen,
        stockDisponibleAlmacen:
          almacenIdFiltro !== undefined
            ? (stockPorAlmacen[almacenIdFiltro] !== undefined
                ? stockPorAlmacen[almacenIdFiltro]
                : requiereControlStock
                  ? 0
                  : null)
            : null,
        stockTotalDisponible,
        tieneComponenteInactivo: inactivos.length > 0,
        alertaComponentes:
          inactivos.length > 0
            ? `Contiene producto(s) dado(s) de baja: ${inactivos.map((x) => x.productoNombre).join(', ')}.`
            : null,
      };
    });
  }

  async listarCombos(query: ListarCombosQueryDto): Promise<ComboView[]> {
    const estado = query.estado || 'ACTIVO';
    const searchTrim = query.search?.trim() || '';
    const searchLike = searchTrim ? `%${searchTrim}%` : '';
    const almacenId = query.almacenId ?? null;

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT c.*, cat.nombre AS categoria_nombre
        FROM dbo.almacen_combos c
        LEFT JOIN dbo.almacen_categorias cat ON cat.id = c.categoria_id
        WHERE (
            ${estado} = 'TODOS'
            OR (${estado} = 'ACTIVO' AND c.activo = 1)
            OR (${estado} = 'INACTIVO' AND c.activo = 0)
          )
          ${
            searchTrim
              ? Prisma.sql`AND (
                  c.codigo LIKE ${searchLike}
                  OR c.nombre LIKE ${searchLike}
                  OR c.descripcion LIKE ${searchLike}
                  OR EXISTS (
                    SELECT 1 FROM dbo.almacen_combo_componentes cc
                    INNER JOIN dbo.almacen_productos p ON p.id = cc.producto_id
                    WHERE cc.combo_id = c.id
                      AND (p.nombre LIKE ${searchLike} OR p.codigo LIKE ${searchLike})
                  )
                )`
              : Prisma.empty
          }
          ${
            almacenId !== null
              ? Prisma.sql`AND EXISTS (
                  SELECT 1 FROM dbo.almacen_combo_componentes cc
                  INNER JOIN dbo.almacen_stock s ON s.producto_id = cc.producto_id AND s.almacen_id = ${almacenId}
                  WHERE cc.combo_id = c.id
                )`
              : Prisma.empty
          }
        ORDER BY c.activo DESC, c.created_at DESC, c.id DESC`,
    );

    return this.enriquecerCombos(rows, query.almacenId);
  }

  async obtenerComboDetalle(id: number, almacenId?: number): Promise<ComboView> {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 c.*, cat.nombre AS categoria_nombre
        FROM dbo.almacen_combos c
        LEFT JOIN dbo.almacen_categorias cat ON cat.id = c.categoria_id
        WHERE c.id = ${id}`,
    );
    if (!rows || rows.length === 0) {
      throw new NotFoundException(`No se encontró el combo con ID ${id}.`);
    }
    const [view] = await this.enriquecerCombos(rows, almacenId);
    return view;
  }

  async listarCombosActivosPorProducto(productoId: number) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT c.id, c.codigo, c.nombre, cc.cantidad
        FROM dbo.almacen_combo_componentes cc
        INNER JOIN dbo.almacen_combos c ON c.id = cc.combo_id
        WHERE cc.producto_id = ${productoId} AND c.activo = 1
        ORDER BY c.nombre ASC`,
    );

    return rows.map((r) => ({
      id: this.toNum(r.id),
      codigo: String(r.codigo),
      nombre: String(r.nombre),
      cantidadRequerida: this.toNum(r.cantidad),
    }));
  }

  private async validarComponentesInput(componentes: { productoId: number; cantidad: number }[]) {
    if (!componentes || componentes.length === 0) {
      throw new BadRequestException('Un combo debe tener al menos un producto componente asociado.');
    }
    const ids = new Set<number>();
    for (const c of componentes) {
      if (!Number.isFinite(c.cantidad) || c.cantidad <= 0) {
        throw new BadRequestException('La cantidad requerida de cada componente debe ser estrictamente mayor a cero.');
      }
      if (ids.has(c.productoId)) {
        throw new BadRequestException('No puede repetir el mismo producto dentro de un combo.');
      }
      ids.add(c.productoId);
    }

    const prodIds = Array.from(ids);
    const prodRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT id, nombre, activo FROM dbo.almacen_productos WHERE id IN (${Prisma.join(prodIds)})`,
    );
    const map = new Map(prodRows.map((p) => [this.toNum(p.id), p]));

    for (const pId of prodIds) {
      const p = map.get(pId);
      if (!p) {
        throw new BadRequestException(`El producto ID #${pId} no existe en el catálogo de Almacén.`);
      }
      if (!this.toBool(p.activo)) {
        throw new BadRequestException(
          `El producto "${p.nombre}" se encuentra dado de baja y no puede agregarse a un combo.`,
        );
      }
    }
  }

  async crearCombo(
    dto: CrearComboDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ComboView> {
    const nombre = dto.nombre.trim();
    if (nombre.length < 2) {
      throw new BadRequestException('El nombre del combo es obligatorio (mínimo 2 caracteres).');
    }

    await this.validarComponentesInput(dto.componentes);

    // Verificar nombre único
    const dupRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id FROM dbo.almacen_combos WHERE LOWER(LTRIM(RTRIM(nombre))) = LOWER(${nombre})`,
    );
    if (dupRows?.length > 0) {
      throw new ConflictException(`Ya existe un combo registrado con el nombre "${nombre}".`);
    }

    const comboId = await this.prisma.$transaction(async (tx) => {
      const seqRows = await tx.$queryRaw<any[]>(
        Prisma.sql`SELECT ultimo_numero + 1 AS nuevo_num, prefijo, longitud_correlativo
          FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
          WHERE clave = 'COMBO'`,
      );
      let nuevoNum = 1;
      let prefijo = 'COMBO';
      let longitud = 6;

      if (seqRows?.length > 0) {
        nuevoNum = this.toNum(seqRows[0].nuevo_num, 1);
        prefijo = String(seqRows[0].prefijo || 'COMBO');
        longitud = this.toNum(seqRows[0].longitud_correlativo, 6);
        await tx.$executeRaw(
          Prisma.sql`UPDATE dbo.almacen_secuencias SET ultimo_numero = ${nuevoNum}, updated_at = GETDATE() WHERE clave = 'COMBO'`,
        );
      } else {
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo) VALUES ('COMBO', 'COMBO', 1, 6)`,
        );
      }

      const codigo = `${prefijo}-${String(nuevoNum).padStart(longitud, '0')}`;

      const inserted = await tx.$queryRaw<any[]>(
        Prisma.sql`INSERT INTO dbo.almacen_combos (
            codigo, nombre, descripcion, categoria_id,
            precio_compra_manual, precio_venta_manual, imagen_base64, activo, creado_por
          )
          OUTPUT INSERTED.id
          VALUES (
            ${codigo}, ${nombre}, ${dto.descripcion?.trim() || null}, ${dto.categoriaId ?? null},
            ${dto.precioCompraManual ?? null}, ${dto.precioVentaManual ?? null}, ${dto.imagenBase64 ?? null}, 1,
            TRY_CONVERT(INT, ${userId || null})
          )`,
      );

      const newId = this.toNum(inserted[0].id);

      const almacenIdsUnicos = Array.from(
        new Set((dto.almacenIds || []).map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)),
      );

      for (const comp of dto.componentes) {
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO dbo.almacen_combo_componentes (combo_id, producto_id, cantidad)
            VALUES (${newId}, ${comp.productoId}, ${comp.cantidad})`,
        );
        if (almacenIdsUnicos.length > 0) {
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
              SELECT u.id, ${comp.productoId}, 0
              FROM dbo.almacen_ubicaciones u
              WHERE u.activo = 1
                AND u.tipo = 'ALMACEN'
                AND u.id IN (${Prisma.join(almacenIdsUnicos)})
                AND NOT EXISTS (
                  SELECT 1 FROM dbo.almacen_stock s
                  WHERE s.almacen_id = u.id AND s.producto_id = ${comp.productoId}
                )`,
          );
        }
      }

      return newId;
    });

    const detalle = await this.obtenerComboDetalle(comboId);

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'almacen_combo',
      entityId: String(detalle.id),
      changes: {
        subAction: 'CREAR_COMBO',
        new: {
          codigo: detalle.codigo,
          nombre: detalle.nombre,
          componentes: detalle.componentes.map((c) => ({
            productoId: c.productoId,
            nombre: c.productoNombre,
            cantidad: c.cantidad,
          })),
        },
      },
      ipAddress,
      userAgent,
    });

    return detalle;
  }

  async actualizarCombo(
    id: number,
    dto: ActualizarComboDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ComboView> {
    const anterior = await this.obtenerComboDetalle(id);
    const nombre = dto.nombre.trim();

    await this.validarComponentesInput(dto.componentes);

    const dupRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id FROM dbo.almacen_combos
        WHERE LOWER(LTRIM(RTRIM(nombre))) = LOWER(${nombre}) AND id <> ${id}`,
    );
    if (dupRows?.length > 0) {
      throw new ConflictException(`Ya existe otro combo con el nombre "${nombre}".`);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`UPDATE dbo.almacen_combos
          SET nombre = ${nombre},
              descripcion = ${dto.descripcion?.trim() || null},
              categoria_id = ${dto.categoriaId ?? null},
              precio_compra_manual = ${dto.precioCompraManual ?? null},
              precio_venta_manual = ${dto.precioVentaManual ?? null},
              imagen_base64 = ${dto.imagenBase64 === undefined ? anterior.imagenBase64 : dto.imagenBase64},
              actualizado_por = TRY_CONVERT(INT, ${userId || null}),
              updated_at = GETDATE()
          WHERE id = ${id}`,
      );

      await tx.$executeRaw(
        Prisma.sql`DELETE FROM dbo.almacen_combo_componentes WHERE combo_id = ${id}`,
      );

      const almacenIdsUnicos = Array.from(
        new Set((dto.almacenIds || []).map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)),
      );

      for (const comp of dto.componentes) {
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO dbo.almacen_combo_componentes (combo_id, producto_id, cantidad)
            VALUES (${id}, ${comp.productoId}, ${comp.cantidad})`,
        );
        if (almacenIdsUnicos.length > 0) {
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
              SELECT u.id, ${comp.productoId}, 0
              FROM dbo.almacen_ubicaciones u
              WHERE u.activo = 1
                AND u.tipo = 'ALMACEN'
                AND u.id IN (${Prisma.join(almacenIdsUnicos)})
                AND NOT EXISTS (
                  SELECT 1 FROM dbo.almacen_stock s
                  WHERE s.almacen_id = u.id AND s.producto_id = ${comp.productoId}
                )`,
          );
        }
      }
    });

    const actualizado = await this.obtenerComboDetalle(id);

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'almacen_combo',
      entityId: String(id),
      changes: {
        subAction: 'ACTUALIZAR_COMBO',
        old: { nombre: anterior.nombre, componentes: anterior.componentes.length },
        new: { nombre: actualizado.nombre, componentes: actualizado.componentes.length },
      },
      ipAddress,
      userAgent,
    });

    return actualizado;
  }

  async cambiarEstadoCombo(
    id: number,
    dto: CambiarEstadoComboDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<ComboView> {
    const anterior = await this.obtenerComboDetalle(id);

    if (!dto.activo && (!dto.motivoBaja || dto.motivoBaja.trim().length < 3)) {
      throw new BadRequestException('Debe indicar un motivo de desactivación (mínimo 3 caracteres).');
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.almacen_combos
        SET activo = ${dto.activo ? 1 : 0},
            motivo_baja = ${dto.activo ? null : dto.motivoBaja!.trim()},
            fecha_baja = ${dto.activo ? Prisma.sql`NULL` : Prisma.sql`GETDATE()`},
            dado_de_baja_por = ${dto.activo ? Prisma.sql`NULL` : Prisma.sql`TRY_CONVERT(INT, ${userId || null})`},
            actualizado_por = TRY_CONVERT(INT, ${userId || null}),
            updated_at = GETDATE()
        WHERE id = ${id}`,
    );

    const actualizado = await this.obtenerComboDetalle(id);

    await this.auditService.log({
      userId,
      action: dto.activo ? 'UPDATE' : 'DELETE',
      entity: 'almacen_combo',
      entityId: String(id),
      changes: {
        subAction: dto.activo ? 'REACTIVAR_COMBO' : 'DESACTIVAR_COMBO',
        old: { activo: anterior.activo },
        new: { activo: actualizado.activo, motivoBaja: actualizado.motivoBaja },
      },
      ipAddress,
      userAgent,
    });

    return actualizado;
  }

  async validarStockCombo(
    comboId: number,
    dto: ValidarStockComboDto,
  ): Promise<ValidacionStockComboResult> {
    const combo = await this.obtenerComboDetalle(comboId, dto.almacenId);
    const cantidadCombos = dto.cantidadCombos || 1;
    const stockMaximoCombo = combo.requiereControlStock
      ? (combo.stockPorAlmacen[dto.almacenId] ?? 0)
      : combo.tieneComponenteInactivo
        ? 0
        : null;

    const componentes = combo.componentes.map((c) => {
      const cantidadRequerida = Number((c.cantidad * cantidadCombos).toFixed(4));
      const stockDisponible = this.toNum(c.stockPorAlmacen[dto.almacenId], 0);
      const suficiente = c.productoActivo && (!c.usaStock || stockDisponible >= cantidadRequerida);
      return {
        productoId: c.productoId,
        productoCodigo: c.productoCodigo,
        productoNombre: c.productoNombre,
        unidadBaseAbreviatura: c.unidadBaseAbreviatura,
        cantidadPorCombo: c.cantidad,
        cantidadRequerida,
        stockDisponible,
        suficiente,
        productoActivo: c.productoActivo,
        usaStock: c.usaStock,
      };
    });

    const faltantes = componentes
      .filter((c) => !c.suficiente)
      .map((c) => ({
        productoId: c.productoId,
        productoCodigo: c.productoCodigo,
        productoNombre: c.productoNombre,
        unidadBaseAbreviatura: c.unidadBaseAbreviatura,
        stockDisponible: c.stockDisponible,
        cantidadRequerida: c.cantidadRequerida,
        productoActivo: c.productoActivo,
      }));

    const disponible = combo.activo && combo.componentes.length > 0 && faltantes.length === 0;

    let mensajeError: string | null = null;
    if (!combo.activo) {
      mensajeError = `No se puede usar el combo "${combo.nombre}" porque se encuentra inactivo.`;
    } else if (faltantes.length > 0) {
      const detalleFalt = faltantes
        .map((f) =>
          !f.productoActivo
            ? `"${f.productoNombre}" (producto dado de baja)`
            : `"${f.productoNombre}" (disponible: ${f.stockDisponible} ${f.unidadBaseAbreviatura}, requerido: ${f.cantidadRequerida} ${f.unidadBaseAbreviatura})`,
        )
        .join('; ');
      mensajeError = `No se puede guardar: No hay stock suficiente de ${detalleFalt} para completar "${combo.nombre}".`;
    }

    return {
      comboId: combo.id,
      comboCodigo: combo.codigo,
      comboNombre: combo.nombre,
      almacenId: dto.almacenId,
      cantidadCombos,
      disponible,
      stockMaximoCombo,
      mensajeError,
      faltantes,
      componentes,
    };
  }
}
