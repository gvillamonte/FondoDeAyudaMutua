import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { MermasService } from './mermas.service';

describe('MermasService (Stock, Kardex, Transaccionalidad, Auditoría y Excel)', () => {
  const mockMermaRow = {
    id: 1,
    codigo: 'MRM-000001',
    almacen_id: 1,
    almacen_codigo: 'ALM-CENTRAL',
    almacen_nombre: 'Almacén Central CIP Cusco',
    producto_id: 2,
    producto_codigo: 'PRD-000001',
    producto_codigo_barras: '2000000000015',
    producto_nombre: 'Lapicero Azul',
    producto_activo: true,
    unidad_medida_id: 3,
    unidad_codigo: 'PK',
    unidad_nombre: 'PAQUETE',
    unidad_abreviatura: 'PAQ',
    unidad_base_codigo: 'NIU',
    unidad_base_nombre: 'UNIDAD (BIENES)',
    unidad_base_abreviatura: 'UND',
    motivo_merma_id: 1,
    motivo_codigo: 'DETERIORO',
    motivo_nombre: 'Deterioro físico',
    cantidad: 2,
    factor_conversion: 6,
    cantidad_base: 12,
    observacion: 'Empaques dañados por humedad en depósito',
    estado: 'CONFIRMADA',
    fecha_merma: new Date('2026-12-05T12:00:00Z'),
    movimiento_descuento_id: 10,
    movimiento_reversion_id: null,
    motivo_anulacion: null,
    registrado_por: '11111111-1111-1111-1111-111111111111',
    registrado_por_nombre: 'Admin CIP',
    confirmado_por: '11111111-1111-1111-1111-111111111111',
    confirmado_por_nombre: 'Admin CIP',
    confirmado_at: new Date('2026-12-05T12:01:00Z'),
    anulado_por: null,
    anulado_por_nombre: null,
    anulado_at: null,
    created_at: new Date('2026-12-05T12:00:00Z'),
    updated_at: new Date('2026-12-05T12:01:00Z'),
    stock_disponible_actual: 18,
    movimientos_json: JSON.stringify([
      {
        id: 10,
        tipoMovimiento: 'MERMA',
        referenciaTipo: 'MERMA',
        referenciaId: 1,
        cantidadMovimiento: 2,
        unidadCodigo: 'PK',
        unidadAbreviatura: 'PAQ',
        factorConversion: 6,
        cantidadBase: 12,
        variacionStock: -12,
        stockAnterior: 30,
        stockPosterior: 18,
        observacion: 'Descuento por merma MRM-000001',
        usuarioId: '11111111-1111-1111-1111-111111111111',
        usuarioNombre: 'Admin CIP',
        createdAt: '2026-12-05T12:01:00Z',
      },
    ]),
  };

  let prismaMock: { $queryRaw: jest.Mock };
  let auditMock: { log: jest.Mock };
  let service: MermasService;

  beforeEach(() => {
    prismaMock = { $queryRaw: jest.fn() };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new MermasService(prismaMock as any, auditMock as any);
  });

  it('registra y confirma merma atómicamente, devolviendo movimiento Kardex y auditando CREATE', async () => {
    prismaMock.$queryRaw.mockResolvedValue([mockMermaRow]);

    const res = await service.registrarMerma(
      {
        almacenId: 1,
        productoId: 2,
        unidadMedidaId: 3,
        motivoMermaId: 1,
        cantidad: 2,
        observacion: 'Empaques dañados por humedad en depósito',
        confirmarInmediatamente: true,
      },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest',
    );

    expect(res.codigo).toBe('MRM-000001');
    expect(res.estado).toBe('CONFIRMADA');
    expect(res.cantidadBase).toBe(12);
    expect(res.movimientos).toHaveLength(1);
    expect(res.movimientos[0].variacionStock).toBe(-12);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'almacen_merma',
        entityId: '1',
      }),
    );
  });

  it('anula merma confirmada revirtiendo stock y registra auditoría DELETE', async () => {
    const anuladaRow = {
      ...mockMermaRow,
      estado: 'ANULADA',
      motivo_anulacion: 'Error de conteo en depósito',
      movimiento_reversion_id: 11,
      stock_disponible_actual: 30,
    };

    prismaMock.$queryRaw
      .mockResolvedValueOnce([mockMermaRow])
      .mockResolvedValueOnce([anuladaRow]);

    const res = await service.anularMerma(
      1,
      { motivoAnulacion: 'Error de conteo en depósito' },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest',
    );

    expect(res.estado).toBe('ANULADA');
    expect(res.movimientoReversionId).toBe(11);
    expect(res.stockDisponibleActual).toBe(30);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DELETE',
        entity: 'almacen_merma',
        entityId: '1',
      }),
    );
  });

  it('mapea errores SQL de stock insuficiente (51066), observación obligatoria (51068) y no encontrada (51064)', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51066. Message: Stock insuficiente en "Almacén Central". Disponible: 5 UND, requerido: 12 UND.',
    });
    await expect(
      service.registrarMerma(
        {
          almacenId: 1,
          productoId: 2,
          unidadMedidaId: 3,
          motivoMermaId: 1,
          cantidad: 2,
          observacion: 'Prueba sin stock',
          confirmarInmediatamente: true,
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51068. Message: La observación explicando el motivo de la merma es obligatoria.',
    });
    await expect(
      service.registrarMerma(
        {
          almacenId: 1,
          productoId: 2,
          unidadMedidaId: 3,
          motivoMermaId: 1,
          cantidad: 1,
          observacion: '   ',
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51064. Message: La merma solicitada no existe.',
    });
    await expect(service.obtenerMermaDetalle(99999)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('exporta reporte Excel (.xlsx) válido con buffer ZIP/OOXML', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        ...mockMermaRow,
        total_registros: 1,
      },
    ]);

    const buf = await service.exportarMermasExcel({ estado: 'TODOS' });
    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.length).toBeGreaterThan(1000);
    // Cabecera PK de archivo ZIP/XLSX
    expect(buf.slice(0, 2).toString('utf8')).toBe('PK');
  });
});
