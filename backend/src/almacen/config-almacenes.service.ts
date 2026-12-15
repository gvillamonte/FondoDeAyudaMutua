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
  ActualizarAlmacenConfigDto,
  CrearAlmacenConfigDto,
  ListarAlmacenesConfigQueryDto,
} from './dto/config-almacen.dto';

export interface DireccionAlmacenView {
  id: number;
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
  activo: boolean;
}

export interface HistorialAlmacenView {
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

export interface AlmacenConfigDetalleView {
  id: number;
  codigo: string;
  nombre: string;
  tipo: 'ALMACEN' | 'LOCAL';
  alcance: string;
  responsable: string | null;
  direccionResumen: string | null;
  activo: boolean;
  actualizadoPor: string | null;
  actualizadoPorNombre: string | null;
  createdAt: string;
  updatedAt: string;
  localesAsignados: LocalAsignadoResumen[];
  direcciones: DireccionAlmacenView[];
  historial: HistorialAlmacenView[];
}

@Injectable()
export class ConfigAlmacenesService {
  private readonly logger = new Logger(ConfigAlmacenesService.name);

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

  private parseJsonSafe(raw: any, fallback: any = null) {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  private mapDetalleRow(r: any): AlmacenConfigDetalleView {
    const dirsRaw = this.parseJsonSafe(r.direcciones_json, []) as any[];
    const histRaw = this.parseJsonSafe(r.historial_json, []) as any[];
    const localesRaw = this.parseJsonSafe(r.locales_asignados_json, []) as any[];

    return {
      id: this.toNum(r.id),
      codigo: String(r.codigo || ''),
      nombre: String(r.nombre || ''),
      tipo: String(r.tipo || 'ALMACEN') as 'ALMACEN' | 'LOCAL',
      alcance: String(r.alcance || 'SEDE_CUSCO'),
      responsable: r.responsable ?? null,
      direccionResumen: r.direccion_resumen ?? null,
      activo: this.toBool(r.activo),
      actualizadoPor: r.actualizado_por ?? null,
      actualizadoPorNombre: r.actualizado_por_nombre ?? null,
      createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      localesAsignados: localesRaw.map((l) => ({
        id: this.toNum(l.id),
        codigo: String(l.codigo || ''),
        nombre: String(l.nombre || ''),
        activo: this.toBool(l.activo),
        direccion: l.direccion ?? null,
      })),
      direcciones: dirsRaw.map((d) => ({
        id: this.toNum(d.id),
        etiqueta: String(d.etiqueta || 'Principal'),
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

    if (rawCode === '51080' || rawMsg.includes('51080') || extracted.includes('almacén o local solicitado no existe')) {
      throw new NotFoundException(extracted);
    }

    if (
      rawCode === '51083' ||
      rawCode === '51089' ||
      rawMsg.includes('51083') ||
      rawMsg.includes('51089') ||
      extracted.includes('mismo nombre') ||
      extracted.includes('mismo código') ||
      extracted.includes('UQ_almacen_ubicaciones')
    ) {
      throw new ConflictException(extracted);
    }

    if (
      /^5108\d$/.test(rawCode) ||
      /5108\d/.test(rawMsg) ||
      extracted.includes('dirección') ||
      extracted.includes('código postal') ||
      extracted.includes('nombre del almacén') ||
      extracted.includes('tipo debe ser')
    ) {
      throw new BadRequestException(extracted);
    }

    this.logger.error(`[ConfigAlmacenesService SQL Error] code=${rawCode} msg=${rawMsg}`);
    throw new InternalServerErrorException(
      'Error al ejecutar la operación de configuración de almacenes y locales.',
    );
  }

  async listar(query: ListarAlmacenesConfigQueryDto) {
    const page = query.page || 1;
    const limit = query.limit || 10;
    const tipo = query.tipo || 'TODOS';
    const estado = query.estado || 'TODOS';
    const search = query.search?.trim() || null;
    const ubicacion = query.ubicacion?.trim() || null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_config_listar_almacenes
          @search = ${search},
          @tipo = ${tipo},
          @estado = ${estado},
          @ubicacion = ${ubicacion},
          @page = ${page},
          @limit = ${limit}`,
      );

      const total = rows.length > 0 ? this.toNum(rows[0].total_registros, 0) : 0;
      const items = rows.map((r) => {
        const localesRaw = this.parseJsonSafe(r.locales_asignados_json, []) as any[];
        return {
          id: this.toNum(r.id),
          codigo: String(r.codigo || ''),
          nombre: String(r.nombre || ''),
          tipo: String(r.tipo || 'ALMACEN') as 'ALMACEN' | 'LOCAL',
          alcance: String(r.alcance || 'SEDE_CUSCO'),
          responsable: r.responsable ?? null,
          activo: this.toBool(r.activo),
          direccionPrincipal: String(r.direccion_principal || '-'),
          distritoPrincipal: r.distrito_principal ?? null,
          provinciaPrincipal: r.provincia_principal ?? null,
          paisPrincipal: r.pais_principal ?? null,
          totalDirecciones: this.toNum(r.total_direcciones, 0),
          localesAsignados: localesRaw.map((l) => ({
            id: this.toNum(l.id),
            codigo: String(l.codigo || ''),
            nombre: String(l.nombre || ''),
            activo: this.toBool(l.activo),
          })),
          actualizadoPorNombre: r.actualizado_por_nombre ?? null,
          createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
          updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
        };
      });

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

  async obtenerSiguienteCodigo(tipo: 'ALMACEN' | 'LOCAL' = 'ALMACEN') {
    const clave = tipo === 'LOCAL' ? 'LOCAL' : 'ALMACEN';
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_siguiente_codigo @clave = ${clave}`,
      );
      const row = rows?.[0];
      return {
        clave,
        codigoSugerido: String(
          row?.codigo_sugerido || (clave === 'LOCAL' ? 'LOC-000001' : 'ALM-000001'),
        ),
        siguienteNumero: this.toNum(row?.siguiente_numero, 1),
      };
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async obtenerDetalle(id: number): Promise<AlmacenConfigDetalleView> {
    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_config_obtener_almacen_detalle @ubicacion_id = ${id}`,
      );
      if (!rows || rows.length === 0) {
        throw new NotFoundException(`No se encontró el almacén o local con ID ${id}.`);
      }
      return this.mapDetalleRow(rows[0]);
    } catch (err) {
      this.mapSqlError(err);
    }
  }

  async crear(
    dto: CrearAlmacenConfigDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<AlmacenConfigDetalleView> {
    if (dto.confirmado !== true) {
      throw new BadRequestException('Debe confirmar explícitamente el registro antes de guardar.');
    }

    const principales = dto.direcciones.filter((d) => d.esPrincipal).length;
    if (principales !== 1) {
      throw new BadRequestException('Debe marcar exactamente una dirección como Principal.');
    }

    const codigoNormalizado = dto.codigo?.trim() ? dto.codigo.trim().toUpperCase() : null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_config_crear_almacen
          @codigo = ${codigoNormalizado},
          @nombre = ${dto.nombre.trim()},
          @tipo = ${dto.tipo},
          @alcance = ${dto.alcance?.trim() || 'SEDE_CUSCO'},
          @responsable = ${dto.responsable?.trim() || null},
          @direcciones_json = ${JSON.stringify(dto.direcciones)},
          @usuario_id = ${userId || null},
          @ip_address = ${ipAddress || null}`,
      );

      const creado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'config_almacen',
        entityId: String(creado.id),
        changes: {
          new: {
            codigo: creado.codigo,
            nombre: creado.nombre,
            tipo: creado.tipo,
            direccionResumen: creado.direccionResumen,
            direccionesCount: creado.direcciones.length,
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
    dto: ActualizarAlmacenConfigDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<AlmacenConfigDetalleView> {
    if (dto.confirmado !== true) {
      throw new BadRequestException('Debe confirmar explícitamente los cambios antes de guardar.');
    }

    const principales = dto.direcciones.filter((d) => d.esPrincipal).length;
    if (principales !== 1) {
      throw new BadRequestException('Debe marcar exactamente una dirección como Principal.');
    }

    const anterior = await this.obtenerDetalle(id);
    const codigoNormalizado = dto.codigo?.trim() ? dto.codigo.trim().toUpperCase() : null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_config_actualizar_almacen
          @ubicacion_id = ${id},
          @nombre = ${dto.nombre.trim()},
          @tipo = ${dto.tipo},
          @alcance = ${dto.alcance?.trim() || anterior.alcance || 'SEDE_CUSCO'},
          @responsable = ${dto.responsable?.trim() || null},
          @activo = ${dto.activo === undefined ? (anterior.activo ? 1 : 0) : dto.activo ? 1 : 0},
          @direcciones_json = ${JSON.stringify(dto.direcciones)},
          @usuario_id = ${userId || null},
          @ip_address = ${ipAddress || null},
          @codigo = ${codigoNormalizado}`,
      );

      const actualizado = this.mapDetalleRow(rows[0]);

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'config_almacen',
        entityId: String(actualizado.id),
        changes: {
          old: {
            codigo: anterior.codigo,
            nombre: anterior.nombre,
            tipo: anterior.tipo,
            activo: anterior.activo,
            direccionResumen: anterior.direccionResumen,
          },
          new: {
            codigo: actualizado.codigo,
            nombre: actualizado.nombre,
            tipo: actualizado.tipo,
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
}
