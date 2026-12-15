import { Reflector } from '@nestjs/core';
import { NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UsuariosController } from './usuarios.controller';
import { UsuariosService } from './usuarios.service';
import { RolesGuard } from '../auth/roles.guard';
import { ROLES_KEY } from '../auth/roles.decorator';

describe('Reseteo de Contraseña a 123456 & Trazabilidad de Seguridad', () => {
  let controller: UsuariosController;
  let service: UsuariosService;
  let prismaService: any;
  let auditService: any;

  const reflector = new Reflector();
  const guard = new RolesGuard(reflector);

  const mockContext = (handler: any, rol?: string) =>
    ({
      getHandler: () => handler,
      getClass: () => UsuariosController,
      switchToHttp: () => ({
        getRequest: () => ({
          user: rol ? { rol, sub: '2' } : undefined,
          ip: '127.0.0.1',
          headers: { 'user-agent': 'Jest-Test-Agent' },
        }),
      }),
    } as any);

  const mockUser = {
    id: 123,
    username: 'JPEREZ',
    email: 'jperez@cipcusco.org.pe',
    nombreCompleto: 'Juan Perez',
    rolId: 7,
    activo: true,
    debeCambiarPassword: false,
    passwordHash: '$2a$10$oldHashValueWhichIsSecretAndNot123456',
    rolInfo: {
      id: 7,
      codigo: 'OPERADOR_FAM',
      nombre: 'Operador FAM',
      modulos: JSON.stringify(['fam', 'beneficios']),
      activo: true,
    },
  };

  beforeEach(() => {
    prismaService = {
      usuario: {
        findUnique: jest.fn(),
        findMany: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      refreshToken: {
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      rol: {
        findUnique: jest.fn(),
      },
    };

    auditService = {
      log: jest.fn().mockResolvedValue({ id: 'audit-log-uuid-999' }),
    };

    service = new UsuariosService(prismaService as any, auditService as any);
    controller = new UsuariosController(service);
  });

  describe('1. Control de Acceso y RBAC (Guards & Roles)', () => {
    it('POST :id/reset-password debe exigir roles ADMINISTRADOR o SUPER_ADMINISTRADOR', () => {
      const roles = reflector.get<string[]>(ROLES_KEY, UsuariosController.prototype.resetPassword);
      expect(roles).toEqual(['ADMINISTRADOR', 'SUPER_ADMINISTRADOR']);
    });

    it('PATCH :id/reset-password debe exigir roles ADMINISTRADOR o SUPER_ADMINISTRADOR', () => {
      const roles = reflector.get<string[]>(ROLES_KEY, UsuariosController.prototype.resetPasswordPatch);
      expect(roles).toEqual(['ADMINISTRADOR', 'SUPER_ADMINISTRADOR']);
    });

    it('RolesGuard bloquea acceso anónimo al reseteo de contraseña', () => {
      expect(guard.canActivate(mockContext(UsuariosController.prototype.resetPassword))).toBe(false);
      expect(guard.canActivate(mockContext(UsuariosController.prototype.resetPasswordPatch))).toBe(false);
    });

    it('RolesGuard bloquea roles no autorizados (OPERADOR_FAM, OPERADOR_PAGOS, AUDITOR)', () => {
      expect(guard.canActivate(mockContext(UsuariosController.prototype.resetPassword, 'OPERADOR_FAM'))).toBe(false);
      expect(guard.canActivate(mockContext(UsuariosController.prototype.resetPassword, 'OPERADOR_PAGOS'))).toBe(false);
      expect(guard.canActivate(mockContext(UsuariosController.prototype.resetPassword, 'AUDITOR'))).toBe(false);
    });

    it('RolesGuard autoriza exclusivamente a ADMINISTRADOR y SUPER_ADMINISTRADOR', () => {
      expect(guard.canActivate(mockContext(UsuariosController.prototype.resetPassword, 'ADMINISTRADOR'))).toBe(true);
      expect(guard.canActivate(mockContext(UsuariosController.prototype.resetPassword, 'SUPER_ADMINISTRADOR'))).toBe(true);
    });
  });

  describe('2. Funcionalidad Unitaria: resetPasswordToDefault', () => {
    it('debe restablecer la contraseña a 123456 con debeCambiarPassword: true', async () => {
      prismaService.usuario.findUnique.mockResolvedValue({ ...mockUser });
      prismaService.usuario.update.mockImplementation(async ({ data }: any) => {
        return {
          ...mockUser,
          ...data,
        };
      });

      const res = await service.resetPasswordToDefault(
        '123',
        '2',
        '192.168.1.50',
        'Mozilla/5.0 Chrome',
      );

      // Verificación de respuesta al admin
      expect(res.tempPassword).toBe('123456');
      expect(res.debeCambiarPassword).toBe(true);
      expect(res.message).toContain("restablecida a '123456'");
      expect(res.message).toContain('JPEREZ');

      // Verificación de actualización en base de datos
      expect(prismaService.usuario.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 123 },
          data: expect.objectContaining({
            debeCambiarPassword: true,
          }),
        }),
      );

      // Verificación de hash bcrypt válido para 123456
      const updateCall = prismaService.usuario.update.mock.calls[0][0];
      const savedHash = updateCall.data.passwordHash;
      const isMatch = await bcrypt.compare('123456', savedHash);
      expect(isMatch).toBe(true);
    });

    it('debe revocar todos los refresh tokens activos del usuario reseteado', async () => {
      prismaService.usuario.findUnique.mockResolvedValue({ ...mockUser });
      prismaService.usuario.update.mockResolvedValue({ ...mockUser });

      await service.resetPasswordToDefault('123', '2');

      expect(prismaService.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: 123, revoked: false },
        data: { revoked: true },
      });
    });

    it('debe registrar el evento inmutable en el Audit Log con la acción RESET_PASSWORD', async () => {
      prismaService.usuario.findUnique.mockResolvedValue({ ...mockUser });
      prismaService.usuario.update.mockResolvedValue({ ...mockUser });

      await service.resetPasswordToDefault(
        '123',
        '2',
        '10.0.0.4',
        'TestRunner',
      );

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: '2',
          action: 'RESET_PASSWORD',
          entity: 'usuario',
          entityId: '123',
          changes: expect.objectContaining({
            password: { old: '***', new: '123456 (temporal)' },
            debeCambiarPassword: { old: false, new: true },
          }),
          ipAddress: '10.0.0.4',
          userAgent: 'TestRunner',
        }),
      );
    });

    it('debe arrojar NotFoundException si el usuario no existe', async () => {
      prismaService.usuario.findUnique.mockResolvedValue(null);

      await expect(
        service.resetPasswordToDefault('999', '2'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('3. Trazabilidad de Ciclo de Vida y Pruebas de No Regresión', () => {
    it('Trazabilidad: cambio posterior de contraseña restablece debeCambiarPassword a false', async () => {
      const userAfterReset = {
        ...mockUser,
        debeCambiarPassword: true,
        passwordHash: await bcrypt.hash('123456', 10),
      };
      prismaService.usuario.findUnique.mockResolvedValue(userAfterReset);
      prismaService.usuario.update.mockResolvedValue({
        ...userAfterReset,
        debeCambiarPassword: false,
      });

      const changeResult = await service.changePassword(
        '123',
        { password: 'MiNuevaPasswordSegura2026!' },
        '123',
      );

      expect(changeResult.message).toBe('Contraseña actualizada correctamente');
      expect(prismaService.usuario.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 123 },
          data: expect.objectContaining({
            debeCambiarPassword: false,
          }),
        }),
      );

      // Verificamos que el nuevo hash corresponde a la contraseña elegida por el usuario
      const updateCall = prismaService.usuario.update.mock.calls[0][0];
      const newHash = updateCall.data.passwordHash;
      expect(await bcrypt.compare('MiNuevaPasswordSegura2026!', newHash)).toBe(true);
      expect(await bcrypt.compare('123456', newHash)).toBe(false);
    });

    it('No Regresión: actualización de datos de usuario no altera la contraseña ni el estado de reseteo', async () => {
      prismaService.usuario.findUnique.mockResolvedValue({ ...mockUser });
      prismaService.usuario.update.mockResolvedValue({
        ...mockUser,
        nombreCompleto: 'Juan Modificado',
      });

      await service.update(
        '123',
        { nombreCompleto: 'Juan Modificado' },
        '2',
      );

      const updateCall = prismaService.usuario.update.mock.calls[0][0];
      expect(updateCall.data.passwordHash).toBeUndefined();
      expect(updateCall.data.debeCambiarPassword).toBeUndefined();
      expect(updateCall.data.nombreCompleto).toBe('Juan Modificado');
    });

    it('No Regresión: Controller conecta correctamente POST y PATCH al servicio', async () => {
      const resetSpy = jest.spyOn(service, 'resetPasswordToDefault').mockResolvedValue({
        message: 'ok',
        tempPassword: '123456',
        debeCambiarPassword: true,
      });

      const mockReq = {
        user: { sub: '2' },
        ip: '127.0.0.1',
        headers: { 'user-agent': 'Chrome' },
      };

      const resPost = await controller.resetPassword('123', mockReq);
      expect(resetSpy).toHaveBeenCalledWith('123', '2', '127.0.0.1', 'Chrome');
      expect(resPost.tempPassword).toBe('123456');

      const resPatch = await controller.resetPasswordPatch('123', mockReq);
      expect(resetSpy).toHaveBeenCalledTimes(2);
      expect(resPatch.tempPassword).toBe('123456');
    });
  });
});
