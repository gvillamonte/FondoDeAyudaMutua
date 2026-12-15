import { KardexService } from './kardex.service';

describe('KardexService (Consulta paginada, totales y exportación Excel/PDF)', () => {
  const mockKardexRow = {
    id: 101,
    almacen_id: 1,
    almacen_codigo: 'ALM-CENTRAL',
    almacen_nombre: 'Almacén Central CIP Cusco',
    producto_id: 2,
    producto_codigo: 'PRD-000001',
    producto_nombre: 'Morral Institucional CIP',
    tipo_movimiento: 'TRANSFERENCIA_SALIDA',
    referencia_tipo: 'TRANSFERENCIA',
    referencia_id: 5,
    referencia_codigo: 'TRF-000005',
    unidad_medida_id: 1,
    unidad_codigo: 'NIU',
    unidad_abreviatura: 'UND',
    unidad_base_abreviatura: 'UND',
    cantidad_movimiento: 20,
    factor_conversion: 1,
    cantidad_base: 20,
    variacion_stock: -20,
    stock_anterior: 100,
    stock_posterior: 80,
    observacion: 'Transferencia TRF-000005 hacia Local Centro',
    usuario_id: '11111111-1111-1111-1111-111111111111',
    usuario_nombre: 'Admin CIP',
    created_at: new Date('2026-12-11T10:00:00Z'),
    total_registros: 1,
    total_entradas_base: 0,
    total_salidas_base: 20,
    variacion_neta_base: -20,
  };

  let prismaMock: { $queryRaw: jest.Mock };
  let service: KardexService;

  beforeEach(() => {
    prismaMock = { $queryRaw: jest.fn() };
    service = new KardexService(prismaMock as any);
  });

  it('retorna movimientos paginados y totales resumen de entradas, salidas y variación neta', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([mockKardexRow]);

    const res = await service.listar({ almacenId: 1, page: 1, limit: 25 });

    expect(res.items).toHaveLength(1);
    expect(res.items[0].referenciaCodigo).toBe('TRF-000005');
    expect(res.items[0].variacionStock).toBe(-20);
    expect(res.resumen.totalMovimientos).toBe(1);
    expect(res.resumen.totalSalidasBase).toBe(20);
    expect(res.resumen.variacionNetaBase).toBe(-20);
  });

  it('exporta Excel (.xlsx) y PDF válidos con buffer no vacío', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([mockKardexRow]);
    const excel = await service.exportarExcel({ almacenId: 1 });
    expect(excel.filename).toMatch(/^kardex-almacen-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(excel.buffer.length).toBeGreaterThan(1000);

    prismaMock.$queryRaw.mockResolvedValueOnce([mockKardexRow]);
    const pdf = await service.exportarPdf({ almacenId: 1 });
    expect(pdf.filename).toMatch(/^kardex-almacen-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(pdf.buffer.toString('utf8', 0, 4)).toBe('%PDF');
  });
});
