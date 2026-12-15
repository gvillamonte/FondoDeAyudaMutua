import { BadRequestException, ConflictException } from '@nestjs/common';
import { CombosService } from './combos.service';

describe('CombosService (Cálculo dinámico de stock, validación de componentes y auditoría)', () => {
  let prismaMock: { $queryRaw: jest.Mock; $executeRaw: jest.Mock; $transaction: jest.Mock };
  let auditMock: { log: jest.Mock };
  let service: CombosService;

  beforeEach(() => {
    prismaMock = {
      $queryRaw: jest.fn(),
      $executeRaw: jest.fn().mockResolvedValue(1),
      $transaction: jest.fn(),
    };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new CombosService(prismaMock as any, auditMock as any);
  });

  it('calcula stock dinámico del combo como el mínimo FLOOR(stock_i / cantidad_i) entre sus componentes', () => {
    const componentes = [
      { cantidad: 1, productoActivo: true, stockPorAlmacen: { 1: 10, 2: 4 } }, // Morral
      { cantidad: 1, productoActivo: true, stockPorAlmacen: { 1: 3, 2: 0 } },  // Calendario
      { cantidad: 2, productoActivo: true, stockPorAlmacen: { 1: 7, 2: 10 } }, // Beca (requiere 2 -> floor(7/2)=3)
    ];

    expect(service.calcularStockComboEnAlmacen(componentes, 1)).toBe(3);
    expect(service.calcularStockComboEnAlmacen(componentes, 2)).toBe(0);
    // Si un componente está inactivo, stock del combo = 0
    expect(
      service.calcularStockComboEnAlmacen(
        [{ cantidad: 1, productoActivo: false, stockPorAlmacen: { 1: 20 } }],
        1,
      ),
    ).toBe(0);
  });

  it('rechaza crear combo sin componentes, con cantidades <= 0 o productos repetidos', async () => {
    await expect(
      service.crearCombo({ nombre: 'Combo Vacío', componentes: [] }, 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.crearCombo(
        { nombre: 'Combo Cero', componentes: [{ productoId: 2, cantidad: 0 }] },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.crearCombo(
        {
          nombre: 'Combo Repetido',
          componentes: [
            { productoId: 2, cantidad: 1 },
            { productoId: 2, cantidad: 2 },
          ],
        },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('bloquea validarStockCombo con mensaje claro cuando falta stock de algún componente', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 1,
          codigo: 'COMBO-000001',
          nombre: 'Combo 1',
          descripcion: 'Morral + Calendario',
          categoria_id: 1,
          categoria_nombre: 'General',
          precio_compra_manual: null,
          precio_venta_manual: null,
          activo: true,
          motivo_baja: null,
          fecha_baja: null,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 10,
          comboId: 1,
          productoId: 2,
          cantidad: 1,
          productoCodigo: 'PRD-000001',
          productoNombre: 'MORRAL',
          productoActivo: true,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
          precioCompraRef: 30,
          precioVentaRef: 40,
        },
        {
          id: 11,
          comboId: 1,
          productoId: 16,
          cantidad: 1,
          productoCodigo: 'PRD-000009',
          productoNombre: 'Calendario 2027',
          productoActivo: true,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
          precioCompraRef: 10,
          precioVentaRef: 15,
        },
      ])
      .mockResolvedValueOnce([{ id: 1 }]) // almacenes
      .mockResolvedValueOnce([
        { almacenId: 1, productoId: 2, stockActual: 10 },
        { almacenId: 1, productoId: 16, stockActual: 0 }, // SIN Calendarios
      ]);

    const res = await service.validarStockCombo(1, { almacenId: 1, cantidadCombos: 1 });
    expect(res.disponible).toBe(false);
    expect(res.stockMaximoCombo).toBe(0);
    expect(res.faltantes).toHaveLength(1);
    expect(res.faltantes[0].productoNombre).toBe('Calendario 2027');
    expect(res.mensajeError).toContain('No hay stock suficiente');
    expect(res.mensajeError).toContain('Calendario 2027');
    expect(res.mensajeError).toContain('Combo 1');
  });

  it('rechaza crear combo si ya existe otro con el mismo nombre', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ id: 2, nombre: 'MORRAL', activo: true }])
      .mockResolvedValueOnce([{ id: 5 }]); // nombre duplicado

    await expect(
      service.crearCombo(
        { nombre: 'Combo 1', componentes: [{ productoId: 2, cantidad: 1 }] },
        'u1',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('ignora componentes sin control de stock (usaStock = false) en cálculo y validación de combos', async () => {
    // Combo mixto: 1 producto con stock (5 disponibles) + 1 sin stock (0 en tabla stock)
    expect(
      service.calcularStockComboEnAlmacen(
        [
          { cantidad: 1, productoActivo: true, usaStock: true, stockPorAlmacen: { 1: 5 } },
          { cantidad: 1, productoActivo: true, usaStock: false, stockPorAlmacen: {} },
        ],
        1,
      ),
    ).toBe(5);

    // Combo 100% sin stock -> retorna null (sin restricción de inventario)
    expect(
      service.calcularStockComboEnAlmacen(
        [{ cantidad: 1, productoActivo: true, usaStock: false, stockPorAlmacen: {} }],
        1,
      ),
    ).toBeNull();

    // Si el producto sin stock está inactivo -> retorna 0 (bloqueado)
    expect(
      service.calcularStockComboEnAlmacen(
        [{ cantidad: 1, productoActivo: false, usaStock: false, stockPorAlmacen: {} }],
        1,
      ),
    ).toBe(0);

    // validarStockCombo con componente usaStock = false debe aprobar cuando el componente con stock alcanza
    prismaMock.$queryRaw
      .mockResolvedValueOnce([
        {
          id: 2,
          codigo: 'COMBO-000002',
          nombre: 'Combo Mixto',
          descripcion: null,
          categoria_id: 1,
          categoria_nombre: 'General',
          precio_compra_manual: null,
          precio_venta_manual: null,
          activo: true,
          motivo_baja: null,
          fecha_baja: null,
          created_at: new Date(),
          updated_at: new Date(),
        },
      ])
      .mockResolvedValueOnce([
        {
          id: 20,
          comboId: 2,
          productoId: 2,
          cantidad: 1,
          productoCodigo: 'PRD-000001',
          productoNombre: 'MORRAL',
          productoActivo: true,
          productoUsaStock: true,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
          precioCompraRef: 30,
          precioVentaRef: 40,
        },
        {
          id: 21,
          comboId: 2,
          productoId: 99,
          cantidad: 1,
          productoCodigo: 'PRD-000099',
          productoNombre: 'Beca Virtual (Sin Stock)',
          productoActivo: true,
          productoUsaStock: false,
          unidadBaseId: 1,
          unidadBaseAbreviatura: 'UND',
          precioCompraRef: 0,
          precioVentaRef: 0,
        },
      ])
      .mockResolvedValueOnce([{ id: 1 }])
      .mockResolvedValueOnce([{ almacenId: 1, productoId: 2, stockActual: 4 }]);

    const res = await service.validarStockCombo(2, { almacenId: 1, cantidadCombos: 2 });
    expect(res.disponible).toBe(true);
    expect(res.stockMaximoCombo).toBe(4);
    expect(res.faltantes).toHaveLength(0);
    expect(res.componentes.find((c) => c.productoId === 99)?.usaStock).toBe(false);
    expect(res.componentes.find((c) => c.productoId === 99)?.suficiente).toBe(true);
  });
});
