import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  ActualizarLocalDto,
  AsignarAlmacenLocalDto,
  CrearLocalDto,
  ListarLocalesQueryDto,
} from './dto/locales.dto';
import { DireccionAlmacenView, HistorialAlmacenView } from './config-almacenes.service';

export interface LocalDetalleView {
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
  direcciones: DireccionAlmacenView[];
  historial: HistorialAlmacenView[];
}

@Injectable()
export class LocalesService {
  private readonly logger = new Logger(LocalesService.name);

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

  private parseJsonSafe(raw: any, fallback: any = null) {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  private mapDetalleRow(r: any): LocalDetalleView {
    const dirsRaw = this.parseJsonSafe(r.direcciones_json, []) as any[];
    const histRaw = this.parseJsonSafe(r.historial_json, []) as any[];

    return {
      id: this.toNum(r.id),
      codigo: String(r.codigo || ''),
      nombre: String(r.nombre || ''),
      alcance: String(r.alcance || 'SEDE_CUSCO'),
      responsable: r.responsable ?? null,
      telefono: r.telefono ?? null,
      direccionResumen: r.direccion_resumen ?? null,
      almacenId: this.toNullableNum(r.almacen_id),
      almacenCodigo: r.almacen_codigo ?? null,
      almacenNombre: r.almacen_nombre ?? null,
      almacenActivo: r.almacen_activo !== null && r.almacen_activo !== undefined ? this.toBool(r.almacen_activo) : null,
      activo: this.toBool(r.activo),
      actualizadoPor: r.actualizado_por ?? null,
      actualizadoPorNombre: r.actualizado_por_nombre ?? null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      direcciones: dirsRaw.map((d) => ({
        id: this.toNum(d.id),
        etiqueta: String(d.etiqueta || 'Dirección Principal'),
        esPrincipal: this.toBool(d.esPrincipal),
        calle: String(d.calle || ''),
        numero: String(d.numero || ''),
        interior: d.interior ?? null,
        referencia: d.referencia ?? null,
        distrito: String(d.distrito || ''),
        provincia: String(d.provincia || ''),
        pais: String(d.pais || 'Perú'),
        codigoPostal: d.codigoPostal ?? null,
        activo: this.toBool(d.activo),
      })),
      historial: histRaw.map((h) => ({
        id: this.toNum(h.id),
        accion: String(h.accion || 'UPDATE'),
        usuarioId: h.usuarioId ?? null,
        usuarioNombre: h.usuarioNombre ?? null,
        valoresAnteriores: this.parseJsonSafe(h.valoresAnterioresJson, null),
        valoresNuevos: this.parseJsonSafe(h.valoresNuevosJson, null),
        resumenCambio: h.resumenCambio ?? null,
        ipAddress: h.ipAddress ?? null,
        createdAt: h.createdAt ? new Date(h.createdAt).toISOString() : new Date().toISOString(),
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

    if (rawCode === '51150' || rawMsg.includes('51150') || extracted.includes('local solicitado no existe')) {
      throw new NotFoundException(extracted);
    }

    if (
      rawCode === '51153' ||
      rawCode === '51154' ||
      rawMsg.includes('51153') ||
      rawMsg.includes('51154') ||
      extracted.includes('mismo código') ||
      extracted.includes('mismo nombre') ||
      extracted.includes('UQ_locales_')
    ) {
      throw new ConflictException(extracted);
    }

    if (/^5115\d$/.test(rawCode) || /5115\d/.test(rawMsg)) {
      throw new BadRequestException(extracted);
    }

    this.logger.error(`[LocalesService SQL Error] code=${rawCode} msg=${rawMsg}`);
    throw new InternalServerErrorException('Error al ejecutar la operación de gestión de locales.');
  }

  private validarDirecciones(direcciones: CrearLocalDto['direcciones']) {
    if (!direcciones || direcciones.length === 0) {
      throw new BadRequestException('Debe registrar al menos una dirección principal.');
    }
    const principales = direcciones.filter((d) => d.esPrincipal);
    if (principales.length !== 1) {
      throw new BadRequestException('Debe marcar exactamente una dirección como Principal.');
    }
  }

  async listar(query: ListarLocalesQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const estado = query.estado || 'TODOS';
    const search = query.search?.trim() || null;
    const ubicacion = query.ubicacion?.trim() || null;
    const almacenId = query.almacenId ?? null;
    const sinAlmacen =
      query.sinAlmacen === 'SI' ? 1 : query.sinAlmacen === 'NO' ? 0 : null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_locales_listar
          @search = ${search},
          @ubicacion = ${ubicacion},
          @estado = ${estado},
          @almacen_id = ${almacenId},
          @sin_almacen = ${sinAlmacen},
          @page = ${page},
          @limit = ${limit}`,
      );

      const total = rows.length > 0 ? this.toNum(rows[0].total_registros, 0) : 0;
      const items = rows.map((r) => ({
        id: this.toNum(r.id),
        codigo: String(r.codigo || ''),
        nombre: String(r.nombre || ''),
        alcance: String(r.alcance || 'SEDE_CUSCO'),
        responsable: r.responsable ?? null,
        telefono: r.telefono ?? null,
        almacenId: this.toNullableNum(r.almacen_id),
        almacenCodigo: r.almacen_codigo ?? null,
        almacenNombre: r.almacen_nombre ?? null,
        almacenActivo: r.almacen_activo !== null && r.almacen_activo !== undefined ? this.toBool(r.almacen_activo) : null,
        activo: this.toBool(r.activo),
        direccionPrincipal: String(r.direccion_principal || '-'),
        distritoPrincipal: r.distrito_principal ?? null,
        provinciaPrincipal: r.provincia_principal ?? null,
        paisPrincipal: r.pais_principal ?? null,
        totalDirecciones: this.toNum(r.total_direcciones, 0),
        actualizadoPorNombre: r.actualizado_por_nombre ?? null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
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

  async obtenerSiguienteCodigo() {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_siguiente_codigo @clave = ${'LOCAL'}`,
      );
      const row = rows?.[0];
      return {
        clave: 'LOCAL',
        codigoSugerido: String(row?.codigo_sugerido || 'LOC-000001'),
        siguienteNumero: this.toNum(row?.siguiente_numero, 1),
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async obtenerDetalle(id: number): Promise<LocalDetalleView> {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_locales_obtener_detalle @local_id = ${id}`,
      );
      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró el local con ID ${id}.`);
      }
      return this.mapDetalleRow(rows[0]);
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async crear(
    dto: CrearLocalDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<LocalDetalleView> {
    if (!dto.confirmado) {
      throw new BadRequestException('Debe confirmar explícitamente el registro del local antes de guardar.');
    }
    this.validarDirecciones(dto.direcciones);

    const codigoNormalizado = dto.codigo?.trim() ? dto.codigo.trim().toUpperCase() : null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_locales_crear
          @codigo = ${codigoNormalizado},
          @nombre = ${dto.nombre.trim()},
          @alcance = ${dto.alcance?.trim() || 'SEDE_CUSCO'},
          @responsable = ${dto.responsable?.trim() || null},
          @telefono = ${dto.telefono?.trim() || null},
          @almacen_id = ${dto.almacenId ?? null},
          @direcciones_json = ${JSON.stringify(dto.direcciones)},
          @usuario_id = ${userId || null},
          @ip_address = ${ipAddress || null}`,
      );

      const creado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'local',
        entityId: String(creado.id),
        changes: {
          new: {
            codigo: creado.codigo,
            nombre: creado.nombre,
            almacenId: creado.almacenId,
            direccionResumen: creado.direccionResumen,
          },
        },
        ipAddress,
        userAgent,
      });

      return creado;
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async actualizar(
    id: number,
    dto: ActualizarLocalDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<LocalDetalleView> {
    if (!dto.confirmado) {
      throw new BadRequestException('Debe confirmar explícitamente los cambios del local antes de guardar.');
    }
    this.validarDirecciones(dto.direcciones);

    const anterior = await this.obtenerDetalle(id);
    const codigoNormalizado = dto.codigo?.trim() ? dto.codigo.trim().toUpperCase() : null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_locales_actualizar
          @local_id = ${id},
          @nombre = ${dto.nombre.trim()},
          @alcance = ${dto.alcance?.trim() || anterior.alcance || 'SEDE_CUSCO'},
          @responsable = ${dto.responsable?.trim() || null},
          @telefono = ${dto.telefono?.trim() || null},
          @activo = ${dto.activo === false ? 0 : 1},
          @direcciones_json = ${JSON.stringify(dto.direcciones)},
          @usuario_id = ${userId || null},
          @ip_address = ${ipAddress || null},
          @codigo = ${codigoNormalizado}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'local',
        entityId: String(actualizado.id),
        changes: {
          old: {
            codigo: anterior.codigo,
            nombre: anterior.nombre,
            activo: anterior.activo,
            direccionResumen: anterior.direccionResumen,
          },
          new: {
            codigo: actualizado.codigo,
            nombre: actualizado.nombre,
            activo: actualizado.activo,
            direccionResumen: actualizado.direccionResumen,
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

  async asignarAlmacen(
    localId: number,
    dto: AsignarAlmacenLocalDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<LocalDetalleView> {
    const anterior = await this.obtenerDetalle(localId);

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_locales_asignar_almacen
          @local_id = ${localId},
          @almacen_id = ${dto.almacenId ?? null},
          @usuario_id = ${userId || null},
          @ip_address = ${ipAddress || null}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'local',
        entityId: String(actualizado.id),
        changes: {
          subAction: 'ASIGNAR_ALMACEN_A_LOCAL',
          old: {
            almacenId: anterior.almacenId,
            almacenNombre: anterior.almacenNombre,
          },
          new: {
            almacenId: actualizado.almacenId,
            almacenNombre: actualizado.almacenNombre,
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
}
