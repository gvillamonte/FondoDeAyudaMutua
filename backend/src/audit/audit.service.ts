import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { parseUserId } from '../common/utils/user-id.util';

export const PORTAL_COLEGIADOS_SYSTEM_USER_ID = '1';
const FALLBACK_SYSTEM_USER_ID = 0;
const VALID_AUDIT_ACTIONS = new Set(['CREATE', 'UPDATE', 'DELETE']);

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private prisma: PrismaService) {}

  async log(params: {
    userId: string | number;
    action: string;
    entity: string;
    entityId: string | number;
    changes?: Record<string, any>;
    ipAddress?: string;
    userAgent?: string;
  }) {
    // Nunca reasignar silenciosamente acciones del portal o de usuarios desconocidos al primer ADMINISTRADOR.
    const rawUserId = String(params.userId ?? '').trim();
    const parsedUserId = parseUserId(params.userId);
    const resolvedUserId = parsedUserId ?? FALLBACK_SYSTEM_USER_ID;

    // Respetar CHECK (action IN ('CREATE', 'UPDATE', 'DELETE')) de SQL Server.
    // Si llega una subacción descriptiva (ej. UPDATE_EMAIL_CONFIG), se normaliza a UPDATE y se guarda en changesJson.
    const rawAction = String(params.action || 'UPDATE').toUpperCase().trim();
    const normalizedAction = VALID_AUDIT_ACTIONS.has(rawAction)
      ? rawAction
      : rawAction.startsWith('DELETE') || rawAction.startsWith('REMOVE')
      ? 'DELETE'
      : rawAction.startsWith('CREATE') || rawAction.startsWith('INSERT')
      ? 'CREATE'
      : 'UPDATE';

    let payloadObj: Record<string, any> | null = params.changes ? { ...params.changes } : null;
    if (!VALID_AUDIT_ACTIONS.has(rawAction)) {
      payloadObj = { ...(payloadObj || {}), subAction: rawAction };
    }
    if (parsedUserId === null && rawUserId) {
      payloadObj = { ...(payloadObj || {}), actorRef: rawUserId };
    }

    let changesJson: string | null = payloadObj ? JSON.stringify(payloadObj) : null;
    if (changesJson && changesJson.length > 3900) {
      changesJson = JSON.stringify({
        truncated: true,
        preview: changesJson.slice(0, 3800),
      });
    }

    try {
      return await this.prisma.auditLog.create({
        data: {
          userId: resolvedUserId,
          action: normalizedAction,
          entity: String(params.entity || 'unknown').slice(0, 50),
          entityId: String(params.entityId || 'unknown').slice(0, 100),
          changesJson,
          ipAddress: String(params.ipAddress || 'unknown').slice(0, 45),
          userAgent: String(params.userAgent || 'unknown').slice(0, 1000),
        },
      });
    } catch (err: any) {
      this.logger.error(
        `[AUDIT_FAILURE] Error al registrar audit_logs (${normalizedAction} ${params.entity}:${params.entityId}): ${err.message}`,
      );
      return null;
    }
  }

  async findAll(filters: {
    entity?: string;
    action?: string;
    actionCategory?: string;
    userId?: string;
    startDate?: Date;
    endDate?: Date;
    page?: number;
    limit?: number;
  }) {
    const { entity, action, actionCategory, userId, startDate, endDate, page, limit } = filters;
    const p = Number(page);
    const l = Number(limit);
    const pageNum = Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
    const limitNum = Number.isFinite(l) && l >= 1 ? Math.floor(l) : 10;
    const skip = (pageNum - 1) * limitNum;

    const where: any = {};
    if (entity) where.entity = entity;
    if (action) where.action = action;
    if (actionCategory) where.actionCategory = actionCategory;
    if (userId) {
      const parsedFilterId = parseUserId(userId);
      if (this.prisma.databaseAvailable) {
        try {
          const orConditions: any[] = [
            { username: { contains: userId } },
            { nombreCompleto: { contains: userId } },
          ];
          if (parsedFilterId !== null) {
            orConditions.unshift({ id: parsedFilterId });
          }
          const matchingUsers = await this.prisma.usuario.findMany({
            where: { OR: orConditions },
            select: { id: true },
          });
          if (matchingUsers.length > 0) {
            where.userId = { in: matchingUsers.map((u) => u.id) };
          } else if (parsedFilterId !== null) {
            where.userId = parsedFilterId;
          } else {
            where.userId = -1;
          }
        } catch {
          where.userId = parsedFilterId ?? -1;
        }
      } else {
        where.userId = parsedFilterId ?? -1;
      }
    }
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = startDate;
      if (endDate) where.createdAt.lte = endDate;
    }

    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limitNum,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    const userIds = Array.from(
      new Set(data.map((d) => d.userId).filter((id): id is number => typeof id === 'number' && id > 0)),
    );
    let userMap = new Map<number, { username: string; nombreCompleto: string; rol: string }>();

    if (userIds.length > 0 && this.prisma.databaseAvailable) {
      try {
        const usuarios = await this.prisma.usuario.findMany({
          where: { id: { in: userIds } },
          select: {
            id: true,
            username: true,
            nombreCompleto: true,
            rolInfo: { select: { codigo: true } },
          },
        });
        userMap = new Map(
          usuarios.map((u) => [
            u.id,
            { username: u.username, nombreCompleto: u.nombreCompleto, rol: u.rolInfo?.codigo || '' },
          ]),
        );
      } catch (err: any) {
        console.warn('Advertencia al enriquecer logs con usuarios:', err.message);
      }
    }

    const enrichedData = data.map((log) => {
      const u = userMap.get(log.userId);
      const shortEntityId =
        log.entityId && log.entityId.length > 8
          ? `#${log.entityId.split('-')[0].toUpperCase()}`
          : `#${log.entityId || '-'}`;
      const shortId =
        log.id && log.id.length > 8
          ? `#${log.id.split('-')[0].toUpperCase()}`
          : `#${log.id}`;

      return {
        ...log,
        shortEntityId,
        shortId,
        usuarioNombre: u?.nombreCompleto || null,
        usuarioUsername: u?.username ? u.username.toUpperCase() : null,
        usuarioRol: u?.rol || null,
      };
    });

    return {
      data: enrichedData,
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) },
    };
  }
}
