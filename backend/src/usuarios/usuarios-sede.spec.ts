import { BadRequestException } from '@nestjs/common';
import { UsuariosService } from './usuarios.service';

describe('UsuariosService — Asignación y Filtro por Sede / Local', () => {
  let prismaMock: any;
  let auditMock: { log: jest.Mock };
  let service: UsuariosService;

  const mockLocal = {
    id: 2,
    codigo: 'LOC-CENTRO',
    nombre: 'OFICINA DE ENLACE CANCHIS-SICUANI',
    activo: true,
    almacenId: 2,
    almacen: {
      id: 2,
      codigo: 'ALM-EVENTOS',
      nombre: 'ALMACEN SICUANI',
    },
  };

  const mockUsuario = {
    id: 5,
    username: 'BQUISPE',
    email: 'bquispe@cipcusco.org.pe',
    passwordHash: 'hash',
    resetPasswordToken: null,
    nombreCompleto: 'Betsabet Quispe',
    rolId: 7,
    activo: true,
    debeCambiarPassword: true,
    localId: 2,
    rolInfo: { id: 7, codigo: 'OPERADOR_FAM', nombre: 'Operador FAM', modulos: '["fam","distintivo"]', activo: true },
    local: mockLocal,
  };

  beforeEach(() => {
    prismaMock = {
      usuario: {
        count: jest.fn(),
        findMany: jest.fn(),
        findFirst: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      rol: {
        findUnique: jest.fn(),
      },
      local: {
        findUnique: jest.fn(),
      },
      refreshToken: {
        updateMany: jest.fn(),
      },
    };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new UsuariosService(prismaMock, auditMock as any);
  });

  it('crea usuario con Sede/Local activa asignada y expone localNombre y almacenNombre', async () => {
    prismaMock.usuario.findFirst.mockResolvedValueOnce(null);
    prismaMock.rol.findUnique.mockResolvedValueOnce({ id: 7, codigo: 'OPERADOR_FAM', nombre: 'Operador FAM', activo: true });
    prismaMock.local.findUnique.mockResolvedValueOnce(mockLocal);
    prismaMock.usuario.create.mockResolvedValueOnce(mockUsuario);

    const res = await service.create(
      {
        username: 'bquispe',
        email: 'bquispe@cipcusco.org.pe',
        nombreCompleto: 'Betsabet Quispe',
        rol: 'OPERADOR_FAM',
        localId: 2,
      },
      '2',
    );

    expect(res.localId).toBe(2);
    expect(res.localCodigo).toBe('LOC-CENTRO');
    expect(res.localNombre).toBe('OFICINA DE ENLACE CANCHIS-SICUANI');
    expect(res.almacenId).toBe(2);
    expect(res.almacenNombre).toBe('ALMACEN SICUANI');
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'usuario',
        changes: expect.objectContaining({
          localId: { old: null, new: 2 },
        }),
      }),
    );
  });

  it('rechaza asignar una Sede inexistente o inactiva al crear/actualizar usuario', async () => {
    prismaMock.usuario.findFirst.mockResolvedValueOnce(null);
    prismaMock.rol.findUnique.mockResolvedValueOnce({ id: 7, codigo: 'OPERADOR_FAM', nombre: 'Operador FAM', activo: true });
    prismaMock.local.findUnique.mockResolvedValueOnce({ ...mockLocal, activo: false });

    await expect(
      service.create({
        username: 'nuevo',
        email: 'nuevo@cipcusco.org.pe',
        nombreCompleto: 'Usuario Nuevo',
        rol: 'OPERADOR_FAM',
        localId: 2,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('permite cambiar la sede de un usuario o limpiarla a null (todas las sedes) registrando auditoría', async () => {
    prismaMock.usuario.findUnique.mockResolvedValueOnce({ ...mockUsuario, localId: 2 });
    prismaMock.usuario.update.mockResolvedValueOnce({ ...mockUsuario, localId: null, local: null });

    const updated = await service.update(mockUsuario.id, { localId: null }, '2');
    expect(updated.localId).toBeNull();
    expect(updated.localNombre).toBeNull();
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'usuario',
        changes: expect.objectContaining({
          localId: { old: 2, new: null },
        }),
      }),
    );
  });

  it('filtra findAll por localId numérico y por SIN_SEDE (localId: null)', async () => {
    prismaMock.usuario.count.mockResolvedValue(1);
    prismaMock.usuario.findMany.mockResolvedValue([mockUsuario]);

    await service.findAll({ localId: '2' });
    expect(prismaMock.usuario.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { localId: 2 } }),
    );

    await service.findAll({ localId: 'SIN_SEDE' });
    expect(prismaMock.usuario.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { localId: null } }),
    );
  });
});
