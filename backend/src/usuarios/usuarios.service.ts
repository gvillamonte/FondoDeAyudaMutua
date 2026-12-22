import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, PORTAL_COLEGIADOS_SYSTEM_USER_ID } from '../audit/audit.service';
import { requireUserId } from '../common/utils/user-id.util';
import { CreateUsuarioDto } from './dto/create-usuario.dto';
import { UpdateUsuarioDto } from './dto/update-usuario.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { QueryUsuarioDto } from './dto/query-usuario.dto';

@Injectable()
export class UsuariosService {
  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
  ) {}

  private readonly localInclude = {
    select: {
      id: true,
      codigo: true,
      nombre: true,
      activo: true,
      almacenId: true,
      almacen: {
        select: {
          id: true,
          codigo: true,
          nombre: true,
        },
      },
    },
  };

  private resolveRolWhere(rolInput: string | number): { id: number } | { codigo: string } {
    if (typeof rolInput === 'number' && Number.isInteger(rolInput) && rolInput > 0) {
      return { id: rolInput };
    }
    const raw = String(rolInput).trim();
    if (/^\d+$/.test(raw)) {
      return { id: Number(raw) };
    }
    return { codigo: raw.toUpperCase() };
  }

  private sanitizeUser(user: any) {
    if (!user) return null;
    const { passwordHash, resetPasswordToken, local, ...sanitized } = user;
    let modulos: string[] = [];
    if (user.rolInfo?.modulos) {
      try {
        modulos = JSON.parse(user.rolInfo.modulos);
      } catch {
        modulos = [];
      }
    }
    const rolCodigo = user.rolInfo?.codigo || user.rol || '';
    return {
      ...sanitized,
      rolId: user.rolId ?? user.rolInfo?.id ?? null,
      rol: rolCodigo,
      debeCambiarPassword: Boolean(user.debeCambiarPassword),
      rolNombre: user.rolInfo?.nombre || rolCodigo,
      modulos,
      localId: user.localId ?? null,
      localCodigo: local?.codigo ?? null,
      localNombre: local?.nombre ?? null,
      almacenId: local?.almacenId ?? null,
      almacenNombre: local?.almacen?.nombre ?? null,
    };
  }

  async findAll(query: QueryUsuarioDto) {
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.max(1, Number(query.limit) || 25);
    const skip = (page - 1) * limit;

    const where: any = {};

    if (query.search) {
      const s = query.search.trim();
      where.OR = [
        { username: { contains: s } },
        { email: { contains: s } },
        { nombreCompleto: { contains: s } },
      ];
    }

    if (query.rol) {
      const rawRol = String(query.rol).trim();
      if (/^\d+$/.test(rawRol)) {
        where.rolId = Number(rawRol);
      } else {
        where.rolInfo = { codigo: rawRol.toUpperCase() };
      }
    }

    if (query.activo !== undefined && query.activo !== '') {
      where.activo = query.activo === 'true' || query.activo === '1';
    }

    if (query.localId !== undefined && query.localId !== '') {
      if (query.localId === 'SIN_SEDE') {
        where.localId = null;
      } else {
        const parsedLocalId = Number(query.localId);
        if (Number.isInteger(parsedLocalId) && parsedLocalId > 0) {
          where.localId = parsedLocalId;
        }
      }
    }

    const [total, usuarios] = await Promise.all([
      this.prisma.usuario.count({ where }),
      this.prisma.usuario.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          rolInfo: {
            select: {
              id: true,
              codigo: true,
              nombre: true,
              modulos: true,
              activo: true,
            },
          },
          local: this.localInclude,
        },
      }),
    ]);

    const userIds = usuarios.map((u) => u.id);
    const ticketsPorUsuario = new Map<
      number,
      {
        total: number;
        disponibles: number;
        usados: number;
        bloqueados: number;
        primero: string | null;
        ultimo: string | null;
      }
    >();

    if (userIds.length > 0) {
      try {
        const idsCsv = userIds.join(',');
        const ticketRows = await this.prisma.$queryRawUnsafe<any[]>(`
          SELECT
            t.usuario_id,
            COUNT(*) AS total,
            SUM(CASE WHEN t.estado = 'DISPONIBLE' THEN 1 ELSE 0 END) AS disponibles,
            SUM(CASE WHEN t.estado = 'USADO' THEN 1 ELSE 0 END) AS usados,
            SUM(CASE WHEN t.estado = 'BLOQUEADO' THEN 1 ELSE 0 END) AS bloqueados,
            (
              SELECT TOP 1 t1.numero_ticket
              FROM dbo.distintivo_usuario_tickets t1
              WHERE t1.usuario_id = t.usuario_id
              ORDER BY ISNULL(t1.numero_orden, 9223372036854775807) ASC, t1.id ASC
            ) AS primero,
            (
              SELECT TOP 1 t2.numero_ticket
              FROM dbo.distintivo_usuario_tickets t2
              WHERE t2.usuario_id = t.usuario_id
              ORDER BY ISNULL(t2.numero_orden, -1) DESC, t2.id DESC
            ) AS ultimo
          FROM dbo.distintivo_usuario_tickets t
          WHERE t.usuario_id IN (${idsCsv})
          GROUP BY t.usuario_id
        `);
        for (const row of ticketRows || []) {
          ticketsPorUsuario.set(Number(row.usuario_id), {
            total: Number(row.total || 0),
            disponibles: Number(row.disponibles || 0),
            usados: Number(row.usados || 0),
            bloqueados: Number(row.bloqueados || 0),
            primero: row.primero ? String(row.primero) : null,
            ultimo: row.ultimo ? String(row.ultimo) : null,
          });
        }
      } catch {
        // Si aún no existe la tabla en algún entorno, continuar sin fallar
      }
    }

    return {
      data: usuarios.map((u) => ({
        ...this.sanitizeUser(u),
        ticketsResumen: ticketsPorUsuario.get(u.id) || {
          total: 0,
          disponibles: 0,
          usados: 0,
          bloqueados: 0,
          primero: null,
          ultimo: null,
        },
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  async findOne(id: string | number) {
    const numericId = requireUserId(id, 'usuario');
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: numericId },
      include: {
        rolInfo: true,
        local: this.localInclude,
      },
    });

    if (!usuario) {
      throw new NotFoundException(`Usuario con ID '${id}' no encontrado`);
    }

    return this.sanitizeUser(usuario);
  }

  async create(
    dto: CreateUsuarioDto,
    currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID,
    ip?: string,
    ua?: string,
  ) {
    const username = dto.username.trim().toUpperCase();
    const email = dto.email.trim().toLowerCase();

    // Validar unicidad de username y email
    const existing = await this.prisma.usuario.findFirst({
      where: {
        OR: [
          { username },
          { username: username.toLowerCase() },
          { email },
          { email: email.toUpperCase() },
        ],
      },
    });

    if (existing) {
      if (existing.username.toUpperCase() === username) {
        throw new ConflictException(`El nombre de usuario '${username}' ya está registrado`);
      }
      if (existing.email.toLowerCase() === email) {
        throw new ConflictException(`El correo electrónico '${email}' ya está registrado`);
      }
    }

    // Validar que el rol exista
    const rol = await this.prisma.rol.findUnique({
      where: this.resolveRolWhere(dto.rol),
    });

    if (!rol) {
      throw new BadRequestException(`El rol '${dto.rol}' no existe en el sistema`);
    }

    if (!rol.activo) {
      throw new BadRequestException(`El rol '${rol.nombre}' está desactivado`);
    }

    // Validar sede/local si se asignó
    const localId = dto.localId ?? null;
    if (localId !== null) {
      const local = await this.prisma.local.findUnique({ where: { id: localId } });
      if (!local) {
        throw new BadRequestException(`La sede seleccionada (ID ${localId}) no existe en el sistema`);
      }
      if (!local.activo) {
        throw new BadRequestException(`La sede '${local.nombre}' se encuentra inactiva`);
      }
    }

    // Contraseña inicial: '123456' por defecto si no se especifica, y forzar cambio en primer login
    const rawPass = dto.password?.trim() || '123456';
    const passwordHash = await bcrypt.hash(rawPass, 10);

    const usuario = await this.prisma.usuario.create({
      data: {
        username,
        email,
        passwordHash,
        nombreCompleto: dto.nombreCompleto.trim(),
        rolId: rol.id,
        activo: dto.activo ?? true,
        debeCambiarPassword: true,
        localId,
      },
      include: {
        rolInfo: true,
        local: this.localInclude,
      },
    });

    await this.auditService.log({
      userId: currentUserId,
      action: 'CREATE',
      entity: 'usuario',
      entityId: String(usuario.id),
      changes: {
        username: { old: null, new: usuario.username },
        email: { old: null, new: usuario.email },
        nombreCompleto: { old: null, new: usuario.nombreCompleto },
        rolId: { old: null, new: rol.id },
        rol: { old: null, new: rol.codigo },
        activo: { old: null, new: usuario.activo },
        localId: { old: null, new: usuario.localId },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return this.sanitizeUser(usuario);
  }

  async update(
    id: string | number,
    dto: UpdateUsuarioDto,
    currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID,
    ip?: string,
    ua?: string,
  ) {
    const numericId = requireUserId(id, 'usuario');
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: numericId },
      include: { rolInfo: { select: { id: true, codigo: true } } },
    });
    if (!usuario) {
      throw new NotFoundException(`Usuario con ID '${id}' no encontrado`);
    }

    const dataToUpdate: any = {};
    const changes: Record<string, { old: any; new: any }> = {};

    if (dto.username !== undefined) {
      const username = dto.username.trim().toLowerCase();
      if (usuario.username.toLowerCase() === 'admin' && username !== 'admin') {
        throw new BadRequestException('No se puede cambiar el nombre de usuario del administrador principal');
      }
      if (username !== usuario.username.toLowerCase()) {
        const existingUsername = await this.prisma.usuario.findUnique({ where: { username } });
        if (existingUsername && existingUsername.id !== numericId) {
          throw new ConflictException(`El nombre de usuario '${username}' ya pertenece a otro usuario`);
        }
      }
      changes.username = { old: usuario.username, new: username };
      dataToUpdate.username = username;
    }

    if (dto.nombreCompleto !== undefined) {
      const nombreCompleto = dto.nombreCompleto.trim();
      changes.nombreCompleto = { old: usuario.nombreCompleto, new: nombreCompleto };
      dataToUpdate.nombreCompleto = nombreCompleto;
    }

    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase();
      if (email !== usuario.email.toLowerCase()) {
        const existingEmail = await this.prisma.usuario.findUnique({ where: { email } });
        if (existingEmail && existingEmail.id !== numericId) {
          throw new ConflictException(`El correo electrónico '${email}' ya pertenece a otro usuario`);
        }
      }
      changes.email = { old: usuario.email, new: email };
      dataToUpdate.email = email;
    }

    if (dto.rol !== undefined) {
      const rol = await this.prisma.rol.findUnique({ where: this.resolveRolWhere(dto.rol) });
      if (!rol) {
        throw new BadRequestException(`El rol '${dto.rol}' no existe`);
      }
      changes.rolId = { old: usuario.rolId, new: rol.id };
      changes.rol = { old: usuario.rolInfo?.codigo ?? null, new: rol.codigo };
      dataToUpdate.rolId = rol.id;
    }

    if (dto.activo !== undefined) {
      if (usuario.username === 'admin' && dto.activo === false) {
        throw new BadRequestException('No se puede desactivar la cuenta del administrador principal');
      }
      changes.activo = { old: usuario.activo, new: dto.activo };
      dataToUpdate.activo = dto.activo;

      if (!dto.activo) {
        await this.prisma.refreshToken.updateMany({
          where: { userId: numericId, revoked: false },
          data: { revoked: true },
        });
      }
    }

    if (dto.localId !== undefined) {
      if (dto.localId !== null) {
        const local = await this.prisma.local.findUnique({ where: { id: dto.localId } });
        if (!local) {
          throw new BadRequestException(`La sede seleccionada (ID ${dto.localId}) no existe en el sistema`);
        }
        if (!local.activo) {
          throw new BadRequestException(`La sede '${local.nombre}' se encuentra inactiva`);
        }
      }
      changes.localId = { old: (usuario as any).localId ?? null, new: dto.localId };
      dataToUpdate.localId = dto.localId;
    }

    const updated = await this.prisma.usuario.update({
      where: { id: numericId },
      data: dataToUpdate,
      include: { rolInfo: true, local: this.localInclude },
    });

    await this.auditService.log({
      userId: currentUserId,
      action: 'UPDATE',
      entity: 'usuario',
      entityId: String(numericId),
      changes,
      ipAddress: ip,
      userAgent: ua,
    });

    return this.sanitizeUser(updated);
  }

  async changePassword(
    id: string | number,
    dto: ChangePasswordDto,
    currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID,
    ip?: string,
    ua?: string,
  ) {
    const numericId = requireUserId(id, 'usuario');
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: numericId },
      include: { rolInfo: { select: { id: true, codigo: true } } },
    });
    if (!usuario) {
      throw new NotFoundException(`Usuario con ID '${id}' no encontrado`);
    }

    const newPasswordHash = await bcrypt.hash(dto.password, 12);

    await this.prisma.usuario.update({
      where: { id: numericId },
      data: {
        passwordHash: newPasswordHash,
        debeCambiarPassword: false,
      },
    });

    // Revocar tokens anteriores por seguridad
    await this.prisma.refreshToken.updateMany({
      where: { userId: numericId, revoked: false },
      data: { revoked: true },
    });

    await this.auditService.log({
      userId: currentUserId,
      action: 'CHANGE_PASSWORD',
      entity: 'usuario',
      entityId: String(numericId),
      changes: {
        password: { old: '***', new: '***' },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return { message: 'Contraseña actualizada correctamente' };
  }

  async resetPasswordToDefault(
    id: string | number,
    currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID,
    ip?: string,
    ua?: string,
  ) {
    const numericId = requireUserId(id, 'usuario');
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: numericId },
      include: { rolInfo: { select: { id: true, codigo: true } } },
    });
    if (!usuario) {
      throw new NotFoundException(`Usuario con ID '${id}' no encontrado`);
    }

    const defaultPasswordHash = await bcrypt.hash('123456', 10);

    await this.prisma.usuario.update({
      where: { id: numericId },
      data: {
        passwordHash: defaultPasswordHash,
        debeCambiarPassword: true,
      },
    });

    // Revocar tokens anteriores por seguridad
    await this.prisma.refreshToken.updateMany({
      where: { userId: numericId, revoked: false },
      data: { revoked: true },
    });

    await this.auditService.log({
      userId: currentUserId,
      action: 'RESET_PASSWORD',
      entity: 'usuario',
      entityId: String(numericId),
      changes: {
        password: { old: '***', new: '123456 (temporal)' },
        debeCambiarPassword: { old: usuario.debeCambiarPassword, new: true },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return {
      message: `Contraseña de '${usuario.username}' restablecida a '123456'. Se exigirá cambio obligatorio en su próximo inicio de sesión.`,
      tempPassword: '123456',
      debeCambiarPassword: true,
    };
  }

  async toggleEstado(
    id: string | number,
    currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID,
    ip?: string,
    ua?: string,
  ) {
    const numericId = requireUserId(id, 'usuario');
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: numericId },
      include: { rolInfo: { select: { id: true, codigo: true } } },
    });
    if (!usuario) {
      throw new NotFoundException(`Usuario con ID '${id}' no encontrado`);
    }

    if (usuario.username === 'admin') {
      throw new BadRequestException('No se puede desactivar la cuenta del administrador principal');
    }

    const nuevoEstado = !usuario.activo;

    const updated = await this.prisma.usuario.update({
      where: { id: numericId },
      data: { activo: nuevoEstado },
      include: { rolInfo: true, local: this.localInclude },
    });

    if (!nuevoEstado) {
      await this.prisma.refreshToken.updateMany({
        where: { userId: numericId, revoked: false },
        data: { revoked: true },
      });
    }

    await this.auditService.log({
      userId: currentUserId,
      action: 'UPDATE',
      entity: 'usuario',
      entityId: String(numericId),
      changes: {
        activo: { old: usuario.activo, new: nuevoEstado },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return this.sanitizeUser(updated);
  }

  async remove(
    id: string | number,
    currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID,
    ip?: string,
    ua?: string,
  ) {
    const numericId = requireUserId(id, 'usuario');
    if (Number(currentUserId) === numericId) {
      throw new BadRequestException('No puede eliminar su propio usuario en sesión');
    }

    const usuario = await this.prisma.usuario.findUnique({
      where: { id: numericId },
      include: {
        _count: {
          select: {
            beneficiosCreados: true,
            solicitudesResueltas: true,
            pagosRegistrados: true,
          },
        },
      },
    });

    if (!usuario) {
      throw new NotFoundException(`Usuario con ID '${id}' no encontrado`);
    }

    if (usuario.username === 'admin') {
      throw new BadRequestException('No se puede eliminar al administrador principal');
    }

    // No permitir eliminar usuarios que ya tienen tickets en uso (USADO)
    let ticketsUsadosCount = 0;
    try {
      const tktRows = await this.prisma.$queryRaw<any[]>`
        SELECT SUM(CASE WHEN estado = 'USADO' THEN 1 ELSE 0 END) AS usados
        FROM dbo.distintivo_usuario_tickets
        WHERE usuario_id = ${numericId}
      `;
      ticketsUsadosCount = Number(tktRows?.[0]?.usados || 0);
    } catch {
      ticketsUsadosCount = 0;
    }

    if (ticketsUsadosCount > 0) {
      throw new ConflictException(
        `No se puede eliminar al usuario '${usuario.username}' porque ya tiene ${ticketsUsadosCount} ticket(s) en uso.`,
      );
    }

    // Verificar también movimientos en auditoría, distintivos y almacén
    let movimientosExtra = 0;
    try {
      const extraRows = await this.prisma.$queryRaw<any[]>`
        SELECT
          (SELECT COUNT(*) FROM dbo.audit_logs WHERE user_id = ${numericId}) +
          (SELECT COUNT(*) FROM dbo.distintivo_entregas WHERE entregado_por = ${numericId} OR anulado_por = ${numericId}) +
          (SELECT COUNT(*) FROM dbo.almacen_movimientos WHERE usuario_id = ${numericId}) AS total
      `;
      movimientosExtra = Number(extraRows?.[0]?.total || 0);
    } catch {
      movimientosExtra = 0;
    }

    const totalRelations =
      usuario._count.beneficiosCreados +
      usuario._count.solicitudesResueltas +
      usuario._count.pagosRegistrados +
      movimientosExtra;

    const desactivarPorHistorial = async () => {
      await this.prisma.usuario.update({
        where: { id: numericId },
        data: { activo: false },
      });

      await this.prisma.refreshToken.updateMany({
        where: { userId: numericId, revoked: false },
        data: { revoked: true },
      });

      await this.auditService.log({
        userId: currentUserId,
        action: 'DEACTIVATE_USER',
        entity: 'usuario',
        entityId: String(numericId),
        changes: { activo: { old: true, new: false } },
        ipAddress: ip,
        userAgent: ua,
      });

      return {
        message: 'El usuario tiene movimientos o registros históricos asociados; la cuenta fue desactivada en lugar de eliminarse para preservar la integridad de datos.',
        deactivated: true,
      };
    };

    if (totalRelations > 0) {
      return desactivarPorHistorial();
    }

    // Si no tiene registros vinculados, eliminar físicamente (con respaldo ante cualquier FK)
    try {
      await this.prisma.refreshToken.deleteMany({ where: { userId: numericId } });
      await this.prisma.usuario.delete({ where: { id: numericId } });
    } catch {
      return desactivarPorHistorial();
    }

    await this.auditService.log({
      userId: currentUserId,
      action: 'DELETE',
      entity: 'usuario',
      entityId: String(numericId),
      changes: {
        username: { old: usuario.username, new: null },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return { message: `Usuario '${usuario.username}' eliminado correctamente`, deactivated: false };
  }
}
