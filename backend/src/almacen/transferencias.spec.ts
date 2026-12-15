import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TransferenciasService } from './transferencias.service';

describe('TransferenciasService (Flujo BORRADOR -> EN_TRANSITO -> RECIBIDA, inmediata, anulación y Guía PDF)', () => {
  const mockTrfRow = {
    id: 1,
    codigo: 'TRF-000001',
    almacen_origen_id: 1,
    almacen_origen_codigo: 'ALM-CENTRAL',
    almacen_origen_nombre: 'Almacén Central CIP Cusco',
    almacen_destino_id: 2,
    almacen_destino_codigo: 'ALM-EVENTOS',
    almacen_destino_nombre: 'Almacén de Eventos y Protocolo',
    motivo_transferencia_id: 1,
    motivo_codigo: 'ABASTECIMIENTO_DISTINTIVOS',
    motivo_nombre: 'Abastecimiento de Campaña de Distintivos',
    motivo_requiere_local: true,
    local_destino_id: 2,
    local_destino_codigo: 'LOC-CENTRO',
    local_destino_nombre: 'Local Institucional Centro Histórico',
    fecha_transferencia: new Date('2026-12-11T10:00:00Z'),
    referencia_documento: 'MEMO-045-2026',
    observacion: 'Envío inicial de distintivos',
    estado: 'EN_TRANSITO',
    motivo_anulacion: null,
    creado_por: '11111111-1111-1111-1111-111111111111',
    creado_por_nombre: 'Admin CIP',
    despachado_por: '11111111-1111-1111-1111-111111111111',
    despachado_por_nombre: 'Admin CIP',
    despachado_at: new Date('2026-12-11T10:05:00Z'),
    recibido_por: null,
    recibido_por_nombre: null,
    recibido_at: null,
    anulado_por: null,
    anulado_por_nombre: null,
    anulado_at: null,
    created_at: new Date('2026-12-11T10:00:00Z'),
    updated_at: new Date('2026-12-11T10:05:00Z'),
    detalles_json: JSON.stringify([
      {
        id: 10,
        productoId: 2,
        productoCodigo: 'PRD-000001',
        productoNombre: 'Morral CIP',
        productoActivo: true,
        unidadMedidaId: 1,
        unidadCodigo: 'NIU',
        unidadNombre: 'UNIDAD',
        unidadAbreviatura: 'UND',
        unidadBaseAbreviatura: 'UND',
        cantidad: 20,
        factorConversion: 1,
        cantidadBase: 20,
        observacion: null,
        movimientoSalidaId: 101,
        movimientoEntradaId: null,
        movimientoReversionOrigenId: null,
        movimientoReversionDestinoId: null,
        stockActualOrigen: 80,
        stockActualDestino: 0,
      },
    ]),
    movimientos_json: '[]',
  };

  let prismaMock: { $queryRaw: jest.Mock };
  let auditMock: { log: jest.Mock };
  let service: TransferenciasService;

  beforeEach(() => {
    prismaMock = { $queryRaw: jest.fn() };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new TransferenciasService(prismaMock as any, auditMock as any);
  });

  it('rechaza crear transferencia cuando origen y destino son el mismo almacén', async () => {
    await expect(
      service.crear(
        {
          almacenOrigenId: 1,
          almacenDestinoId: 1,
          motivoTransferenciaId: 1,
          detalles: [{ productoId: 2, unidadMedidaId: 1, cantidad: 5 }],
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.$queryRaw).not.toHaveBeenCalled();
  });

  it('crea transferencia con acción RECIBIR_INMEDIATO y registra auditoría', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([{ ...mockTrfRow, estado: 'RECIBIDA' }]);

    const res = await service.crear(
      {
        almacenOrigenId: 1,
        almacenDestinoId: 2,
        motivoTransferenciaId: 1,
        localDestinoId: 2,
        accionInicial: 'RECIBIR_INMEDIATO',
        detalles: [{ productoId: 2, unidadMedidaId: 1, cantidad: 20 }],
      },
      '11111111-1111-1111-1111-111111111111',
    );

    expect(res.codigo).toBe('TRF-000001');
    expect(res.estado).toBe('RECIBIDA');
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'almacen_transferencia',
      }),
    );
  });

  it('mapea 51212 (stock insuficiente) a ConflictException y 51210 a NotFoundException', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce({
      meta: { code: '51212', message: 'Stock insuficiente en almacén origen.' },
    });
    await expect(
      service.crear(
        {
          almacenOrigenId: 1,
          almacenDestinoId: 2,
          motivoTransferenciaId: 1,
          accionInicial: 'DESPACHAR',
          detalles: [{ productoId: 2, unidadMedidaId: 1, cantidad: 500 }],
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      meta: { code: '51210', message: 'La transferencia solicitada no existe.' },
    });
    await expect(service.obtenerDetalle(999)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('genera Guía Interna PDF válida para una transferencia', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([mockTrfRow]);

    const pdf = await service.generarGuiaPdf(1);
    expect(pdf.filename).toBe('guia-transferencia-TRF-000001.pdf');
    expect(pdf.buffer.toString('utf8', 0, 4)).toBe('%PDF');
  });
});
