import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { LocalesService } from './locales.service';

describe('LocalesService (Separación Locales, Direcciones y Asignación 1 Local -> 1 Almacén)', () => {
  const mockLocalRow = {
    id: 1,
    codigo: 'LOC-SEDE-CUSCO',
    nombre: 'Local Sede Principal CIP Cusco',
    alcance: 'SEDE_CUSCO',
    responsable: 'Administración General',
    telefono: '084-224466',
    direccion_resumen: 'Urb. Larapa Grande A-1, San Jerónimo, Cusco, Perú',
    almacen_id: 1,
    almacen_codigo: 'ALM-CENTRAL',
    almacen_nombre: 'Almacén Central CIP Cusco',
    almacen_activo: true,
    activo: true,
    actualizado_por: '11111111-1111-1111-1111-111111111111',
    actualizado_por_nombre: 'Admin CIP',
    created_at: new Date('2026-12-10T10:00:00Z'),
    updated_at: new Date('2026-12-10T10:00:00Z'),
    direcciones_json: JSON.stringify([
      {
        id: 1,
        etiqueta: 'Dirección Principal',
        esPrincipal: true,
        calle: 'Urb. Larapa Grande',
        numero: 'A-1',
        interior: null,
        referencia: null,
        distrito: 'San Jerónimo',
        provincia: 'Cusco',
        pais: 'Perú',
        codigoPostal: '08006',
        activo: true,
      },
    ]),
    historial_json: '[]',
  };

  let prismaMock: { $queryRaw: jest.Mock };
  let auditMock: { log: jest.Mock };
  let service: LocalesService;

  beforeEach(() => {
    prismaMock = { $queryRaw: jest.fn() };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new LocalesService(prismaMock as any, auditMock as any);
  });

  it('rechaza crear local sin confirmación explícita o sin exactamente 1 dirección principal', async () => {
    await expect(
      service.crear(
        {
          codigo: 'LOC-NEW',
          nombre: 'Local Nuevo',
          direcciones: [
            {
              esPrincipal: true,
              calle: 'Av. El Sol',
              numero: '100',
              distrito: 'Cusco',
              provincia: 'Cusco',
              pais: 'Perú',
            },
          ],
          confirmado: false,
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.crear(
        {
          codigo: 'LOC-NEW',
          nombre: 'Local Nuevo',
          direcciones: [
            {
              esPrincipal: false,
              calle: 'Av. El Sol',
              numero: '100',
              distrito: 'Cusco',
              provincia: 'Cusco',
              pais: 'Perú',
            },
          ],
          confirmado: true,
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('asigna un almacén a un local (1 Local -> 1 Almacén) y registra auditoría', async () => {
    const sinAlmacen = { ...mockLocalRow, almacen_id: null, almacen_codigo: null, almacen_nombre: null };
    prismaMock.$queryRaw
      .mockResolvedValueOnce([sinAlmacen])
      .mockResolvedValueOnce([mockLocalRow]);

    const res = await service.asignarAlmacen(1, { almacenId: 1 }, '11111111-1111-1111-1111-111111111111', '127.0.0.1');

    expect(res.almacenId).toBe(1);
    expect(res.almacenCodigo).toBe('ALM-CENTRAL');
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'local',
        entityId: '1',
        changes: expect.objectContaining({
          subAction: 'ASIGNAR_ALMACEN_A_LOCAL',
          old: { almacenId: null, almacenNombre: null },
          new: { almacenId: 1, almacenNombre: 'Almacén Central CIP Cusco' },
        }),
      }),
    );
  });

  it('mapea errores SQL 51150 a NotFoundException y 51153/51154 a ConflictException', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce({
      meta: { code: '51150', message: 'El local solicitado no existe.' },
    });
    await expect(service.obtenerDetalle(999)).rejects.toBeInstanceOf(NotFoundException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      meta: { code: '51153', message: 'Ya existe un local registrado con el mismo código.' },
    });
    await expect(
      service.crear(
        {
          codigo: 'LOC-SEDE-CUSCO',
          nombre: 'Duplicado',
          direcciones: [
            {
              esPrincipal: true,
              calle: 'Av. El Sol',
              numero: '100',
              distrito: 'Cusco',
              provincia: 'Cusco',
              pais: 'Perú',
            },
          ],
          confirmado: true,
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('obtiene el siguiente código correlativo automático para LOCAL y permite editar código con auditoría', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      { clave: 'LOCAL', codigo_sugerido: 'LOC-000001', siguiente_numero: 1 },
    ]);
    const sig = await service.obtenerSiguienteCodigo();
    expect(sig).toEqual({
      clave: 'LOCAL',
      codigoSugerido: 'LOC-000001',
      siguienteNumero: 1,
    });

    const creadoMock = { ...mockLocalRow, id: 20, codigo: 'LOC-000001', nombre: 'Oficina Enlace Sicuani' };
    prismaMock.$queryRaw.mockResolvedValueOnce([creadoMock]);

    const creado = await service.crear(
      {
        nombre: 'Oficina Enlace Sicuani',
        direcciones: [
          {
            esPrincipal: true,
            calle: 'Plaza de Armas',
            numero: '10',
            distrito: 'Sicuani',
            provincia: 'Canchis',
            pais: 'Perú',
          },
        ],
        confirmado: true,
      },
      'u1',
    );
    expect(creado.codigo).toBe('LOC-000001');

    const editadoMock = { ...creadoMock, codigo: 'LOC-000002' };
    prismaMock.$queryRaw
      .mockResolvedValueOnce([creadoMock])
      .mockResolvedValueOnce([editadoMock]);

    const editado = await service.actualizar(
      20,
      {
        codigo: 'loc-000002',
        nombre: 'Oficina Enlace Sicuani',
        direcciones: [
          {
            esPrincipal: true,
            calle: 'Plaza de Armas',
            numero: '10',
            distrito: 'Sicuani',
            provincia: 'Canchis',
            pais: 'Perú',
          },
        ],
        confirmado: true,
      },
      'u1',
    );
    expect(editado.codigo).toBe('LOC-000002');
    expect(auditMock.log).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'local',
        changes: expect.objectContaining({
          old: expect.objectContaining({ codigo: 'LOC-000001' }),
          new: expect.objectContaining({ codigo: 'LOC-000002' }),
        }),
      }),
    );
  });
});
