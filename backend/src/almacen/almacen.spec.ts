import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import { BarcodeService } from './barcode.service';
import { AlmacenService } from './almacen.service';

describe('BarcodeService (EAN-13, Code 128B, SVG y Etiquetas PDF)', () => {
  const barcodeService = new BarcodeService();

  it('calcula correctamente el dígito verificador GS1 EAN-13', () => {
    expect(barcodeService.calcularDigitoEan13('200000000001')).toBe('5');
    expect(barcodeService.calcularDigitoEan13('200000000002')).toBe('2');
    expect(barcodeService.esEan13Valido('2000000000015')).toBe(true);
    expect(barcodeService.esEan13Valido('2000000000019')).toBe(false);
    expect(barcodeService.esEan13Valido('ABC')).toBe(false);
  });

  it('codifica EAN-13 en exactamente 95 módulos con guardas estándar 101 / 01010 / 101', () => {
    const res = barcodeService.codificar('2000000000015');
    expect(res.simbologia).toBe('EAN13');
    expect(res.modulos).toHaveLength(95);
    expect(res.modulos.startsWith('101')).toBe(true);
    expect(res.modulos.slice(45, 50)).toBe('01010');
    expect(res.modulos.endsWith('101')).toBe(true);
  });

  it('usa fallback Code 128B para códigos alfanuméricos de presentación', () => {
    const res = barcodeService.codificar('PRD-000001');
    expect(res.simbologia).toBe('CODE128');
    expect(res.modulos.length).toBeGreaterThan(80);
    expect(/^[01]+$/.test(res.modulos)).toBe(true);
  });

  it('genera SVG con atributos width/height explícitos y escapa caracteres XML peligrosos', () => {
    const svg = barcodeService.generarSvg({
      codigoBarras: '2000000000015',
      codigoInterno: 'PRD-000001',
      nombre: 'Papel <Bond> & "A4"',
      unidadResumen: 'NIU (UND)',
    });
    expect(svg).toContain('<svg ');
    expect(svg).toMatch(/width="\d+"/);
    expect(svg).toMatch(/height="\d+"/);
    expect(svg).toContain('Papel &lt;Bond&gt; &amp; &quot;A4&quot;');
    expect(svg).not.toContain('<Bond>');
  });

  it('genera PDF de etiqueta térmica 50x25mm con una página por copia', async () => {
    const buf = await barcodeService.generarEtiquetasPdf(
      [
        {
          codigo: 'PRD-000001',
          codigoBarras: '2000000000015',
          nombre: 'Lapicero Tinta Gel Azul',
          categoriaNombre: 'Útiles de Oficina',
          unidadResumen: 'UM: NIU (UND)',
          copias: 3,
        },
      ],
      '50x25',
    );
    const pdf = await PDFDocument.load(buf);
    expect(pdf.getPageCount()).toBe(3);
  });

  it('genera PDF en formato hoja A4 (24 stickers por página -> 25 copias generan 2 páginas)', async () => {
    const buf = await barcodeService.generarEtiquetasPdf(
      [
        {
          codigo: 'PRD-000002',
          codigoBarras: '2000000000022',
          nombre: 'Resma Papel Bond A4 75g',
          categoriaNombre: 'Papelería',
          unidadResumen: 'UM: NIU (UND)',
          copias: 25,
        },
      ],
      'a4',
    );
    const pdf = await PDFDocument.load(buf);
    expect(pdf.getPageCount()).toBe(2);
  });
});

describe('AlmacenService (Unidad Mínima Obligatoria, Conversiones Ascendentes y Auditoría)', () => {
  const mockDetalleNivel1 = {
    id: 1,
    codigo: 'PRD-000001',
    codigo_barras: '2000000000015',
    nombre: 'Lapicero Tinta Gel Azul',
    descripcion: 'Punta fina 0.5mm',
    categoria_id: 1,
    categoria_codigo: 'UTILES',
    categoria_nombre: 'Útiles de Oficina',
    unidad_base_id: 1,
    unidad_base_codigo: 'NIU',
    unidad_base_nombre: 'UNIDAD (BIENES)',
    unidad_base_abreviatura: 'UND',
    unidad_base_permite_decimales: false,
    unidad_base_familia: 'CONTEO',
    nivel_maximo: 1,
    usa_stock: true,
    stock_minimo: 20,
    stock_actual_total: 0,
    activo: true,
    motivo_baja: null,
    fecha_baja: null,
    dado_de_baja_por: null,
    creado_por: '11111111-1111-1111-1111-111111111111',
    actualizado_por: '11111111-1111-1111-1111-111111111111',
    created_at: new Date('2026-12-05T10:00:00Z'),
    updated_at: new Date('2026-12-05T10:00:00Z'),
    unidades_json: JSON.stringify([
      {
        id: 10,
        unidadMedidaId: 1,
        codigoSunat: 'NIU',
        unidadNombre: 'UNIDAD (BIENES)',
        unidadAbreviatura: 'UND',
        permiteDecimales: false,
        familia: 'CONTEO',
        nivelJerarquia: 1,
        nivelOrden: 1,
        unidadInferiorId: null,
        unidadInferiorCodigo: null,
        unidadInferiorNombre: null,
        unidadInferiorAbreviatura: null,
        cantidadPorInferior: 1,
        factorConversion: 1,
        esUnidadBase: true,
        esUnidadCompra: true,
        esUnidadVenta: true,
        precioCompraRef: 1.5,
        precioVentaRef: 2.0,
        codigoBarrasPresentacion: null,
        activo: true,
      },
    ]),
    siguientes_unidades_json: JSON.stringify([
      {
        id: 3,
        codigoSunat: 'PK',
        nombre: 'PAQUETE',
        abreviatura: 'PAQ',
        familia: 'CONTEO',
        nivelJerarquia: 2,
        permiteDecimales: false,
      },
    ]),
  };

  let prismaMock: { $queryRaw: jest.Mock };
  let auditMock: { log: jest.Mock };
  let service: AlmacenService;

  beforeEach(() => {
    prismaMock = { $queryRaw: jest.fn() };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new AlmacenService(prismaMock as any, auditMock as any, new BarcodeService());
  });

  it('registra producto obligatoriamente en su unidad mínima (Nivel 1) y registra auditoría CREATE', async () => {
    prismaMock.$queryRaw.mockResolvedValue([mockDetalleNivel1]);

    const res = await service.registrarProducto(
      {
        nombre: 'Lapicero Tinta Gel Azul',
        descripcion: 'Punta fina 0.5mm',
        categoriaId: 1,
        unidadBaseId: 1,
        stockMinimo: 20,
        precioCompraRef: 1.5,
        precioVentaRef: 2.0,
      },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest-agent',
    );

    expect(res.codigo).toBe('PRD-000001');
    expect(res.codigoBarras).toBe('2000000000015');
    expect(res.nivelMaximo).toBe(1);
    expect(res.unidades[0].esUnidadVenta).toBe(true);
    expect(res.siguientesUnidadesPermitidas[0].codigoSunat).toBe('PK');
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'almacen_producto',
        entityId: '1',
      }),
    );
  });

  it('agrega conversión ascendente Nivel 2 (Paquete = 12 Unidades) y audita el cambio', async () => {
    const detalleConNivel2 = {
      ...mockDetalleNivel1,
      nivel_maximo: 2,
      unidades_json: JSON.stringify([
        ...JSON.parse(mockDetalleNivel1.unidades_json),
        {
          id: 11,
          unidadMedidaId: 3,
          codigoSunat: 'PK',
          unidadNombre: 'PAQUETE',
          unidadAbreviatura: 'PAQ',
          permiteDecimales: false,
          familia: 'CONTEO',
          nivelJerarquia: 2,
          nivelOrden: 2,
          unidadInferiorId: 10,
          unidadInferiorCodigo: 'NIU',
          unidadInferiorNombre: 'UNIDAD (BIENES)',
          unidadInferiorAbreviatura: 'UND',
          cantidadPorInferior: 12,
          factorConversion: 12,
          esUnidadBase: false,
          esUnidadCompra: true,
          esUnidadVenta: false,
          precioCompraRef: 16,
          precioVentaRef: null,
          codigoBarrasPresentacion: null,
          activo: true,
        },
      ]),
      siguientes_unidades_json: JSON.stringify([
        {
          id: 2,
          codigoSunat: 'BX',
          nombre: 'CAJA',
          abreviatura: 'CAJ',
          familia: 'CONTEO',
          nivelJerarquia: 3,
          permiteDecimales: false,
        },
      ]),
    };

    prismaMock.$queryRaw.mockResolvedValue([detalleConNivel2]);

    const res = await service.agregarConversion(
      1,
      { unidadMedidaId: 3, equivalenciaUnidadBase: 12, esUnidadCompra: true, precioCompraRef: 16 },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest-agent',
    );

    expect(res.nivelMaximo).toBe(2);
    expect(res.unidades[1].factorConversion).toBe(12);
    expect(res.unidades[1].esUnidadVenta).toBe(false);
    expect(res.siguientesUnidadesPermitidas[0].codigoSunat).toBe('BX');
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'almacen_producto',
        entityId: '1',
      }),
    );
  });

  it('mapea infracciones de unidad mínima (51040), salto de nivel (51041) y borrado intermedio (51044) a BadRequestException', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51040. Message: Todo producto debe registrarse obligatoriamente con su unidad de medida más pequeña (Nivel 1).',
    });
    await expect(
      service.registrarProducto(
        { nombre: 'Test Caja', categoriaId: 1, unidadBaseId: 2 },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51041. Message: No se permite saltar niveles de conversión. Debe registrar primero una unidad de nivel 2 antes de registrar CAJA (nivel 3).',
    });
    await expect(
      service.agregarConversion(
        1,
        { unidadMedidaId: 2, equivalenciaUnidadBase: 36 },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51047. Message: Inconsistencia matemática: 35 UND no es múltiplo entero exacto de PAQUETE (6 UND).',
    });
    await expect(
      service.agregarConversion(
        1,
        { unidadMedidaId: 2, equivalenciaUnidadBase: 35 },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.$queryRaw
      .mockResolvedValueOnce([mockDetalleNivel1])
      .mockRejectedValueOnce({
        message: 'Code: 51048. Message: No puede cambiar PAQUETE a 7 UND porque rompe la consistencia con el nivel superior CAJA (36 UND).',
      });
    await expect(
      service.actualizarConversion(
        1,
        11,
        { equivalenciaUnidadBase: 7 },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51020. Message: El producto solicitado no existe.',
    });
    await expect(service.obtenerProductoDetalle(9999)).rejects.toBeInstanceOf(NotFoundException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51049. Message: DUPLICADO: La unidad PK (PAQUETE) ya está registrada en las conversiones de este producto.',
    });
    await expect(
      service.agregarConversion(
        1,
        { unidadMedidaId: 3, equivalenciaUnidadBase: 6 },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ConflictException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Violation of UNIQUE KEY constraint UQ_almacen_productos_codigo.',
    });
    await expect(
      service.registrarProducto(
        { nombre: 'Duplicado', categoriaId: 1, unidadBaseId: 1 },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('calcula impacto automático en unidad base para SALIDA en Paquete o Caja', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        producto_id: 1,
        producto_codigo: 'PRD-000001',
        producto_nombre: 'Lapicero Tinta Gel Azul',
        tipo_movimiento: 'SALIDA',
        cantidad_movimiento: 2,
        unidad_id: 3,
        unidad_codigo: 'PK',
        unidad_nombre: 'PAQUETE',
        unidad_abreviatura: 'PAQ',
        factor_a_unidad_base: 6,
        cantidad_en_unidad_base: 12,
        variacion_stock_base: -12,
        unidad_base_codigo: 'NIU',
        unidad_base_nombre: 'UNIDAD (BIENES)',
        unidad_base_abreviatura: 'UND',
      },
    ]);

    const res = await service.calcularImpactoStock(1, {
      tipoMovimiento: 'SALIDA',
      cantidad: 2,
      unidadId: 3,
    });

    expect(res.tipoMovimiento).toBe('SALIDA');
    expect(res.cantidadEnUnidadBase).toBe(12);
    expect(res.variacionStockBase).toBe(-12);
  });

  it('registra producto sin control de stock (usaStock = false), fuerza stockMinimo = 0 y audita', async () => {
    prismaMock.$queryRaw.mockResolvedValueOnce([
      {
        ...mockDetalleNivel1,
        usa_stock: false,
        stock_minimo: 0,
        stock_actual_total: 0,
      },
    ]);

    const res = await service.registrarProducto(
      {
        nombre: 'Constancia Digital de Habilidad',
        categoriaId: 1,
        unidadBaseId: 1,
        usaStock: false,
        stockMinimo: 15,
      },
      '11111111-1111-1111-1111-111111111111',
    );

    expect(res.usaStock).toBe(false);
    expect(res.stockMinimo).toBe(0);
    const sqlArg = prismaMock.$queryRaw.mock.calls[0][0];
    expect(sqlArg.values).toContain(0);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'almacen_producto',
        changes: expect.objectContaining({
          new: expect.objectContaining({
            usaStock: false,
            stockMinimo: 0,
          }),
        }),
      }),
    );
  });

  it('lanza ConflictException (51051) al intentar desactivar usaStock cuando existe stock actual > 0', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ ...mockDetalleNivel1, usa_stock: true, stock_actual_total: 12 }])
      .mockRejectedValueOnce({
        message:
          'Code: 51051. Message: No se puede desactivar el control de stock porque el producto aún tiene stock actual (12 UND) en almacén.',
      });

    await expect(
      service.actualizarProducto(
        1,
        {
          nombre: 'Lapicero Tinta Gel Azul',
          categoriaId: 1,
          unidadBaseId: 1,
          usaStock: false,
          stockMinimo: 0,
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
