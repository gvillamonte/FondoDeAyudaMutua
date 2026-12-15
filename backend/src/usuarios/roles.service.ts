import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService, PORTAL_COLEGIADOS_SYSTEM_USER_ID } from '../audit/audit.service';
import { CreateRolDto } from './dto/create-rol.dto';
import { UpdateRolDto } from './dto/update-rol.dto';
import { MODULOS_SISTEMA } from './modulos.constant';

@Injectable()
export class RolesService {
  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
  ) {}

  getModulosCatalogo() {
    return MODULOS_SISTEMA;
  }

  private getTodosLosIdsModulosValidos(): Set<string> {
    const validos = new Set<string>();
    MODULOS_SISTEMA.forEach((m) => {
      validos.add(m.id);
      if (m.submodulos) {
        m.submodulos.forEach((s) => validos.add(s.id));
      }
    });
    return validos;
  }

  private resolveRolWhere(identifier: string | number): { id: number } | { codigo: string } {
    if (typeof identifier === 'number' && Number.isInteger(identifier) && identifier > 0) {
      return { id: identifier };
    }
    const raw = String(identifier).trim();
    if (/^\d+$/.test(raw)) {
      return { id: Number(raw) };
    }
    return { codigo: raw.toUpperCase() };
  }

  async findAll() {
    const roles = await this.prisma.rol.findMany({
      include: {
        _count: {
          select: { usuarios: true },
        },
      },
      orderBy: { id: 'asc' },
    });

    return roles.map((r) => {
      let modulos: string[] = [];
      try {
        modulos = JSON.parse(r.modulos);
      } catch {
        modulos = [];
      }
      return {
        id: r.id,
        codigo: r.codigo,
        nombre: r.nombre,
        descripcion: r.descripcion,
        modulos,
        activo: r.activo,
        usuariosCount: r._count.usuarios,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });
  }

  async findOne(idOrCodigo: string | number) {
    const rol = await this.prisma.rol.findUnique({
      where: this.resolveRolWhere(idOrCodigo),
      include: {
        _count: {
          select: { usuarios: true },
        },
      },
    });

    if (!rol) {
      throw new NotFoundException(`Rol con identificador '${idOrCodigo}' no encontrado`);
    }

    let modulos: string[] = [];
    try {
      modulos = JSON.parse(rol.modulos);
    } catch {
      modulos = [];
    }

    return {
      id: rol.id,
      codigo: rol.codigo,
      nombre: rol.nombre,
      descripcion: rol.descripcion,
      modulos,
      activo: rol.activo,
      usuariosCount: rol._count.usuarios,
      createdAt: rol.createdAt,
      updatedAt: rol.updatedAt,
    };
  }

  async create(dto: CreateRolDto, currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID, ip?: string, ua?: string) {
    const rolCodigo = dto.codigo.trim().toUpperCase();

    const existing = await this.prisma.rol.findUnique({
      where: { codigo: rolCodigo },
    });

    if (existing) {
      throw new ConflictException(`Ya existe un rol con el código '${rolCodigo}'`);
    }

    // Validar que los módulos existan en el catálogo (incluyendo submódulos)
    const modulosValidos = this.getTodosLosIdsModulosValidos();
    const modulosInvalidos = dto.modulos.filter((m) => !modulosValidos.has(m));
    if (modulosInvalidos.length > 0) {
      throw new BadRequestException(`Módulos no válidos: ${modulosInvalidos.join(', ')}`);
    }

    const rol = await this.prisma.rol.create({
      data: {
        codigo: rolCodigo,
        nombre: dto.nombre.trim(),
        descripcion: dto.descripcion?.trim() || null,
        modulos: JSON.stringify(dto.modulos),
        activo: dto.activo ?? true,
      },
    });

    await this.auditService.log({
      userId: currentUserId,
      action: 'CREATE',
      entity: 'rol',
      entityId: String(rol.id),
      changes: {
        id: { old: null, new: rol.id },
        codigo: { old: null, new: rol.codigo },
        nombre: { old: null, new: rol.nombre },
        modulos: { old: null, new: dto.modulos },
        activo: { old: null, new: rol.activo },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return this.findOne(rol.id);
  }

  async update(idOrCodigo: string | number, dto: UpdateRolDto, currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID, ip?: string, ua?: string) {
    const rol = await this.prisma.rol.findUnique({ where: this.resolveRolWhere(idOrCodigo) });
    if (!rol) {
      throw new NotFoundException(`Rol con identificador '${idOrCodigo}' no encontrado`);
    }

    if (rol.codigo === 'ADMINISTRADOR') {
      if (dto.activo === false) {
        throw new BadRequestException('No se puede desactivar el rol principal ADMINISTRADOR');
      }
      if (dto.modulos && !dto.modulos.includes('usuarios')) {
        throw new BadRequestException('El rol ADMINISTRADOR no puede perder acceso al módulo de usuarios');
      }
    }

    let modulosJson = rol.modulos;
    if (dto.modulos) {
      const modulosValidos = this.getTodosLosIdsModulosValidos();
      const modulosInvalidos = dto.modulos.filter((m) => !modulosValidos.has(m));
      if (modulosInvalidos.length > 0) {
        throw new BadRequestException(`Módulos no válidos: ${modulosInvalidos.join(', ')}`);
      }
      modulosJson = JSON.stringify(dto.modulos);
    }

    const dataToUpdate: any = {};
    if (dto.nombre !== undefined) dataToUpdate.nombre = dto.nombre.trim();
    if (dto.descripcion !== undefined) dataToUpdate.descripcion = dto.descripcion.trim();
    if (dto.modulos !== undefined) dataToUpdate.modulos = modulosJson;
    if (dto.activo !== undefined) dataToUpdate.activo = dto.activo;

    const updated = await this.prisma.rol.update({
      where: { id: rol.id },
      data: dataToUpdate,
    });

    await this.auditService.log({
      userId: currentUserId,
      action: 'UPDATE',
      entity: 'rol',
      entityId: String(rol.id),
      changes: {
        nombre: { old: rol.nombre, new: updated.nombre },
        modulos: { old: rol.modulos, new: updated.modulos },
        activo: { old: rol.activo, new: updated.activo },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return this.findOne(rol.id);
  }

  async toggleEstado(idOrCodigo: string | number, currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID, ip?: string, ua?: string) {
    const rol = await this.prisma.rol.findUnique({ where: this.resolveRolWhere(idOrCodigo) });
    if (!rol) {
      throw new NotFoundException(`Rol '${idOrCodigo}' no encontrado`);
    }

    if (rol.codigo === 'ADMINISTRADOR') {
      throw new BadRequestException('No se puede desactivar el rol ADMINISTRADOR');
    }

    const nuevoEstado = !rol.activo;
    await this.prisma.rol.update({
      where: { id: rol.id },
      data: { activo: nuevoEstado },
    });

    await this.auditService.log({
      userId: currentUserId,
      action: 'UPDATE',
      entity: 'rol',
      entityId: String(rol.id),
      changes: {
        activo: { old: rol.activo, new: nuevoEstado },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return this.findOne(rol.id);
  }

  async remove(idOrCodigo: string | number, currentUserId: string | number = PORTAL_COLEGIADOS_SYSTEM_USER_ID, ip?: string, ua?: string) {
    const rol = await this.prisma.rol.findUnique({
      where: this.resolveRolWhere(idOrCodigo),
      include: { _count: { select: { usuarios: true } } },
    });

    if (!rol) {
      throw new NotFoundException(`Rol '${idOrCodigo}' no encontrado`);
    }

    if (['ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR'].includes(rol.codigo)) {
      throw new BadRequestException(`No se puede eliminar el rol base '${rol.codigo}' del sistema`);
    }

    if (rol._count.usuarios > 0) {
      throw new ConflictException(`No se puede eliminar el rol '${rol.nombre}' porque tiene ${rol._count.usuarios} usuario(s) asignado(s)`);
    }

    await this.prisma.rol.delete({ where: { id: rol.id } });

    await this.auditService.log({
      userId: currentUserId,
      action: 'DELETE',
      entity: 'rol',
      entityId: String(rol.id),
      changes: {
        id: { old: rol.id, new: null },
        codigo: { old: rol.codigo, new: null },
        nombre: { old: rol.nombre, new: null },
      },
      ipAddress: ip,
      userAgent: ua,
    });

    return { message: `Rol '${rol.nombre}' eliminado correctamente` };
  }
}
