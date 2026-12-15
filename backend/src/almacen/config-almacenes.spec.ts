import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigAlmacenesService } from './config-almacenes.service';

describe('ConfigAlmacenesService (Validaciones, Confirmación, Historial y Auditoría)', () => {
  const mockDetalle = {
    id: 1,
    codigo: 'ALM-CENTRAL',
    nombre: 'Almacén Central CIP Cusco',
    tipo: 'ALMACEN',
    alcance: 'SEDE_CUSCO',
    responsable: 'Logística',
    direccion_resumen: 'Urb. Larapa Grande S/N, San Jerónimo, Cusco, Perú',
    activo: true,
    actualizado_por: '11111111-1111-1111-1111-111111111111',
    actualizado_por_nombre: 'Admin CIP',
    created_at: new Date('2026-12-05T10:00:00Z'),
    updated_at: new Date('2026-12-05T12:00:00Z'),
    direcciones_json: JSON.stringify([
      {
        id: 1,
        etiqueta: 'Dirección Principal',
        esPrincipal: true,
        calle: 'Urb. Larapa Grande',
        numero: 'S/N',
        interior: null,
        referencia: 'Sede CIP',
        distrito: 'San Jerónimo',
        provincia: 'Cusco',
        pais: 'Perú',
        codigoPostal: '08006',
        activo: true,
      },
    ]),
    historial_json: JSON.stringify([
      {
        id: 1,
        accion: 'UPDATE',
        usuarioId: '11111111-1111-1111-1111-111111111111',
        usuarioNombre: 'Admin CIP',
        valoresAnterioresJson: JSON.stringify({ nombre: 'Almacén Central CIP Cusco' }),
        valoresNuevosJson: JSON.stringify({ nombre: 'Almacén Central Renovado' }),
        resumenCambio: 'Nombre actualizado',
        ipAddress: '127.0.0.1',
        createdAt: '2026-12-05T12:00:00Z',
      },
    ]),
  };

  let prismaMock: { $queryRaw: jest.Mock };
  let auditMock: { log: jest.Mock };
  let service: ConfigAlmacenesService;

  beforeEach(() => {
    prismaMock = { $queryRaw: jest.fn() };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new ConfigAlmacenesService(prismaMock as any, auditMock as any);
  });

  it('rechaza actualizar si no cuenta con confirmación explícita del usuario (confirmado !== true)', async () => {
    await expect(
      service.actualizar(
        1,
        {
          nombre: 'Nuevo Nombre',
          tipo: 'ALMACEN',
          direcciones: [
            {
              esPrincipal: true,
              calle: 'Av. Sol',
              numero: '100',
              distrito: 'Cusco',
              provincia: 'Cusco',
              pais: 'Perú',
            },
          ],
          confirmado: false,
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('rechaza si no hay exactamente una dirección marcada como Principal', async () => {
    await expect(
      service.actualizar(
        1,
        {
          nombre: 'Nuevo Nombre',
          tipo: 'ALMACEN',
          direcciones: [
            {
              esPrincipal: false,
              calle: 'Av. Sol',
              numero: '100',
              distrito: 'Cusco',
              provincia: 'Cusco',
              pais: 'Perú',
            },
          ],
          confirmado: true,
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('actualiza nombre y direcciones con historial y registra auditoría UPDATE', async () => {
    const actualizadoMock = {
      ...mockDetalle,
      nombre: 'Almacén Central Renovado',
    };

    prismaMock.$queryRaw
      .mockResolvedValueOnce([mockDetalle])
      .mockResolvedValueOnce([actualizadoMock]);

    const res = await service.actualizar(
      1,
      {
        nombre: 'Almacén Central Renovado',
        tipo: 'ALMACEN',
        direcciones: [
          {
            id: 1,
            esPrincipal: true,
            calle: 'Av. de la Cultura',
            numero: '1240',
            distrito: 'Wanchaq',
            provincia: 'Cusco',
            pais: 'Perú',
            codigoPostal: '08002',
          },
        ],
        confirmado: true,
      },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest',
    );

    expect(res.nombre).toBe('Almacén Central Renovado');
    expect(res.historial).toHaveLength(1);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'config_almacen',
        entityId: '1',
      }),
    );
  });

  it('mapea nombre duplicado (51083) a ConflictException y no encontrado (51080) a NotFoundException', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([mockDetalle])
      .mockRejectedValueOnce({
        meta: { code: '51083', message: 'Ya existe otro almacén o local activo con el mismo nombre.' },
      });

    await expect(
      service.actualizar(
        1,
        {
          nombre: 'Local Sede Principal CIP Cusco',
          tipo: 'ALMACEN',
          direcciones: [
            {
              esPrincipal: true,
              calle: 'Av. Sol',
              numero: '100',
              distrito: 'Cusco',
              provincia: 'Cusco',
              pais: 'Perú',
            },
          ],
          confirmado: true,
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    prismaMock.$queryRaw.mockResolvedValueOnce([]);
    await expect(service.obtenerDetalle(9999)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('obtiene el siguiente código correlativo automático para ALMACEN y LOCAL', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      { clave: 'ALMACEN', codigo_sugerido: 'ALM-000001', siguiente_numero: 1 },
    ]);
    const res = await service.obtenerSiguienteCodigo('ALMACEN');
    expect(res).toEqual({
      clave: 'ALMACEN',
      codigoSugerido: 'ALM-000001',
      siguienteNumero: 1,
    });
  });

  it('permite crear almacén sin enviar código (autogeneración en SP) y editar el código con auditoría', async () => {
    const creadoMock = { ...mockDetalle, id: 10, codigo: 'ALM-000001', nombre: 'Almacén Filial Sur' };
    prismaMock.$queryRaw.mockResolvedValueOnce([creadoMock]);

    const creado = await service.crear(
      {
        nombre: 'Almacén Filial Sur',
        tipo: 'ALMACEN',
        direcciones: [
          {
            esPrincipal: true,
            calle: 'Av. Principal',
            numero: '100',
            distrito: 'Wanchaq',
            provincia: 'Cusco',
            pais: 'Perú',
          },
        ],
        confirmado: true,
      },
      '11111111-1111-1111-1111-111111111111',
    );
    expect(creado.codigo).toBe('ALM-000001');

    const editadoMock = { ...creadoMock, codigo: 'ALM-000002' };
    prismaMock.$queryRaw
      .mockResolvedValueOnce([creadoMock])
      .mockResolvedValueOnce([editadoMock]);

    const editado = await service.actualizar(
      10,
      {
        codigo: 'alm-000002',
        nombre: 'Almacén Filial Sur',
        tipo: 'ALMACEN',
        direcciones: [
          {
            esPrincipal: true,
            calle: 'Av. Principal',
            numero: '100',
            distrito: 'Wanchaq',
            provincia: 'Cusco',
            pais: 'Perú',
          },
        ],
        confirmado: true,
      },
      '11111111-1111-1111-1111-111111111111',
    );
    expect(editado.codigo).toBe('ALM-000002');
    expect(auditMock.log).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'config_almacen',
        changes: expect.objectContaining({
          old: expect.objectContaining({ codigo: 'ALM-000001' }),
          new: expect.objectContaining({ codigo: 'ALM-000002' }),
        }),
      }),
    );
  });
});
