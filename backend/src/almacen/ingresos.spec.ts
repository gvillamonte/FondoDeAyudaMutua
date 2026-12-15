import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { IngresosService } from './ingresos.service';

describe('IngresosService (Registro, Confirmación, Anulación, Adjuntos, Reporte CSV/PDF)', () => {
  const mockIngresoRow = {
    id: 1,
    codigo: 'ING-000001',
    almacen_id: 1,
    almacen_codigo: 'ALM-CENTRAL',
    almacen_nombre: 'Almacén Central CIP Cusco',
    fecha_recepcion: new Date('2026-12-10T10:30:00Z'),
    recibido_por: '11111111-1111-1111-1111-111111111111',
    recibido_por_nombre: 'Admin CIP',
    tipo_ingreso_id: 1,
    tipo_ingreso_codigo: 'CON_DOCUMENTO',
    tipo_ingreso_nombre: 'Con documento',
    tipo_requiere_documento: true,
    origen_ingreso_id: 1,
    origen_ingreso_codigo: 'PROVEEDOR',
    origen_ingreso_nombre: 'Proveedor',
    origen_requiere_entidad: true,
    entidad_origen: 'Papelera Andina S.A.C.',
    entidad_documento: '20601234567',
    tipo_documento: 'FACTURA',
    numero_documento: 'F001-0004582',
    llego_documento: true,
    motivo_sin_documento: null,
    observaciones: 'Recepción conforme en almacén central',
    estado: 'CONFIRMADO',
    motivo_anulacion: null,
    creado_por: '11111111-1111-1111-1111-111111111111',
    creado_por_nombre: 'Admin CIP',
    confirmado_por: '11111111-1111-1111-1111-111111111111',
    confirmado_por_nombre: 'Admin CIP',
    confirmado_at: new Date('2026-12-10T10:31:00Z'),
    anulado_por: null,
    anulado_por_nombre: null,
    anulado_at: null,
    created_at: new Date('2026-12-10T10:30:00Z'),
    updated_at: new Date('2026-12-10T10:31:00Z'),
    detalles_json: JSON.stringify([
      {
        id: 10,
        productoId: 2,
        productoCodigo: 'PRD-000002',
        productoCodigoBarras: '2000000000022',
        productoNombre: 'Papel Bond A4 75g',
        productoActivo: true,
        unidadMedidaId: 3,
        unidadCodigo: 'BX',
        unidadNombre: 'CAJA',
        unidadAbreviatura: 'CJA',
        unidadBaseCodigo: 'NIU',
        unidadBaseAbreviatura: 'UND',
        cantidad: 5,
        factorConversion: 10,
        cantidadBase: 50,
        costoUnitario: 120,
        subtotalCosto: 600,
        lote: 'LT-2026-12',
        numeroSerie: null,
        fechaVencimiento: null,
        observacion: 'Cajas selladas',
        movimientoIngresoId: 40,
        movimientoReversionId: null,
        stockActualAlmacen: 50,
      },
    ]),
    adjuntos_json: JSON.stringify([
      {
        id: 1,
        nombreArchivo: 'factura-F001.pdf',
        mimeType: 'application/pdf',
        tamanoBytes: 1200,
        descripcion: 'Factura escaneada',
        subidoPor: '11111111-1111-1111-1111-111111111111',
        subidoPorNombre: 'Admin CIP',
        createdAt: '2026-12-10T10:30:00Z',
      },
    ]),
    movimientos_json: JSON.stringify([
      {
        id: 40,
        productoId: 2,
        productoCodigo: 'PRD-000002',
        productoNombre: 'Papel Bond A4 75g',
        tipoMovimiento: 'INGRESO',
        referenciaTipo: 'INGRESO_ALMACEN',
        referenciaId: 1,
        cantidadMovimiento: 5,
        unidadCodigo: 'BX',
        unidadAbreviatura: 'CJA',
        unidadBaseAbreviatura: 'UND',
        factorConversion: 10,
        cantidadBase: 50,
        variacionStock: 50,
        stockAnterior: 0,
        stockPosterior: 50,
        observacion: 'Ingreso ING-000001 (Con documento / Proveedor) Doc: F001-0004582',
        usuarioId: '11111111-1111-1111-1111-111111111111',
        usuarioNombre: 'Admin CIP',
        createdAt: '2026-12-10T10:31:00Z',
      },
    ]),
  };

  let prismaMock: { $queryRaw: jest.Mock; $executeRaw: jest.Mock };
  let auditMock: { log: jest.Mock };
  let service: IngresosService;

  beforeEach(() => {
    prismaMock = { $queryRaw: jest.fn(), $executeRaw: jest.fn() };
    auditMock = { log: jest.fn().mockResolvedValue(null) };
    service = new IngresosService(prismaMock as any, auditMock as any);
  });

  it('registra y confirma ingreso con documento atómicamente, generando Kardex INGRESO y auditando CREATE', async () => {
    prismaMock.$queryRaw.mockResolvedValue([mockIngresoRow]);

    const res = await service.registrarIngreso(
      {
        almacenId: 1,
        tipoIngresoId: 1,
        origenIngresoId: 1,
        entidadOrigen: 'Papelera Andina S.A.C.',
        tipoDocumento: 'FACTURA',
        numeroDocumento: 'F001-0004582',
        llegoDocumento: true,
        observaciones: 'Recepción conforme en almacén central',
        detalles: [
          {
            productoId: 2,
            unidadMedidaId: 3,
            cantidad: 5,
            costoUnitario: 120,
            lote: 'LT-2026-12',
          },
        ],
        confirmarInmediatamente: true,
      },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest',
    );

    expect(res.codigo).toBe('ING-000001');
    expect(res.estado).toBe('CONFIRMADO');
    expect(res.totalCantidadBase).toBe(50);
    expect(res.montoTotal).toBe(600);
    expect(res.movimientos).toHaveLength(1);
    expect(res.movimientos[0].variacionStock).toBe(50);
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'almacen_ingreso',
        entityId: '1',
      }),
    );
  });

  it('registra compra rápida sin documento indicando motivo y observaciones', async () => {
    const compraRapidaRow = {
      ...mockIngresoRow,
      id: 2,
      codigo: 'ING-000002',
      tipo_ingreso_id: 2,
      tipo_ingreso_codigo: 'COMPRA_RAPIDA',
      tipo_ingreso_nombre: 'Compra rápida',
      tipo_requiere_documento: false,
      llego_documento: false,
      tipo_documento: null,
      numero_documento: null,
      motivo_sin_documento: 'Compra urgente por caja chica en ferretería local',
      observaciones: 'Urgencia para evento institucional',
      adjuntos_json: '[]',
    };
    prismaMock.$queryRaw.mockResolvedValue([compraRapidaRow]);

    const res = await service.registrarIngreso(
      {
        almacenId: 1,
        tipoIngresoId: 2,
        origenIngresoId: 1,
        entidadOrigen: 'Ferretería San Sebastián',
        llegoDocumento: false,
        motivoSinDocumento: 'Compra urgente por caja chica en ferretería local',
        observaciones: 'Urgencia para evento institucional',
        detalles: [{ productoId: 2, unidadMedidaId: 3, cantidad: 1 }],
        confirmarInmediatamente: true,
      },
      '11111111-1111-1111-1111-111111111111',
    );

    expect(res.tipoIngresoCodigo).toBe('COMPRA_RAPIDA');
    expect(res.llegoDocumento).toBe(false);
    expect(res.motivoSinDocumento).toContain('caja chica');
    expect(res.estado).toBe('CONFIRMADO');
  });

  it('rechaza ingreso sin productos y rechaza adjunto con MIME no permitido', async () => {
    await expect(
      service.registrarIngreso(
        {
          almacenId: 1,
          tipoIngresoId: 1,
          origenIngresoId: 1,
          llegoDocumento: true,
          detalles: [],
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.registrarIngreso(
        {
          almacenId: 1,
          tipoIngresoId: 1,
          origenIngresoId: 1,
          llegoDocumento: true,
          detalles: [{ productoId: 2, unidadMedidaId: 3, cantidad: 1 }],
          adjuntos: [
            {
              nombreArchivo: 'malware.exe',
              mimeType: 'application/x-msdownload',
              contenidoBase64: Buffer.from('binary-content').toString('base64'),
            },
          ],
        },
        '11111111-1111-1111-1111-111111111111',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('mapea errores SQL de documento requerido (51109), stock insuficiente al anular (51114) y no encontrado (51111)', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ ...mockIngresoRow, estado: 'BORRADOR' }])
      .mockRejectedValueOnce({
        message: 'Code: 51109. Message: El tipo de ingreso "Con documento" exige registrar el número de documento o adjuntar un archivo.',
      });
    await expect(
      service.confirmarIngreso(1, '11111111-1111-1111-1111-111111111111'),
    ).rejects.toBeInstanceOf(BadRequestException);

    prismaMock.$queryRaw
      .mockResolvedValueOnce([mockIngresoRow])
      .mockRejectedValueOnce({
        message: 'Code: 51114. Message: Stock insuficiente para revertir el producto "Papel Bond A4 75g".',
      });
    await expect(
      service.anularIngreso(1, { motivoAnulacion: 'Error de registro en guía' }, '11111111-1111-1111-1111-111111111111'),
    ).rejects.toBeInstanceOf(ConflictException);

    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Code: 51111. Message: El ingreso de almacén solicitado no existe.',
    });
    await expect(service.obtenerIngresoDetalle(99999)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('anula ingreso confirmado y registra auditoría DELETE', async () => {
    const anuladoRow = {
      ...mockIngresoRow,
      estado: 'ANULADO',
      motivo_anulacion: 'Ingreso duplicado en recepción',
    };
    prismaMock.$queryRaw
      .mockResolvedValueOnce([mockIngresoRow])
      .mockResolvedValueOnce([anuladoRow]);

    const res = await service.anularIngreso(
      1,
      { motivoAnulacion: 'Ingreso duplicado en recepción' },
      '11111111-1111-1111-1111-111111111111',
      '127.0.0.1',
      'jest',
    );

    expect(res.estado).toBe('ANULADO');
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DELETE',
        entity: 'almacen_ingreso',
        entityId: '1',
      }),
    );
  });

  it('exporta reporte detallado en CSV (UTF-8 BOM) y PDF (%PDF-) con totales por producto', async () => {
    const mockReporteRow = {
      total_registros: 1,
      items_json: JSON.stringify([
        {
          detalleId: 10,
          ingresoId: 1,
          ingresoCodigo: 'ING-000001',
          fechaRecepcion: '2026-12-10T10:30:00Z',
          almacenId: 1,
          almacenCodigo: 'ALM-CENTRAL',
          almacenNombre: 'Almacén Central CIP Cusco',
          productoId: 2,
          productoCodigo: 'PRD-000002',
          productoNombre: 'Papel Bond A4 75g',
          unidadMedidaId: 3,
          unidadCodigo: 'BX',
          unidadAbreviatura: 'CJA',
          unidadBaseAbreviatura: 'UND',
          cantidad: 5,
          factorConversion: 10,
          cantidadBase: 50,
          costoUnitario: 120,
          subtotalCosto: 600,
          lote: 'LT-2026-12',
          numeroSerie: null,
          fechaVencimiento: null,
          origenCodigo: 'PROVEEDOR',
          origenNombre: 'Proveedor',
          entidadOrigen: 'Papelera Andina S.A.C.',
          entidadDocumento: '20601234567',
          tipoIngresoCodigo: 'CON_DOCUMENTO',
          tipoIngresoNombre: 'Con documento',
          tipoDocumento: 'FACTURA',
          numeroDocumento: 'F001-0004582',
          llegoDocumento: true,
          motivoSinDocumento: null,
          recibidoPor: '11111111-1111-1111-1111-111111111111',
          recibidoPorNombre: 'Admin CIP',
          estado: 'CONFIRMADO',
          observacionLinea: 'Cajas selladas',
          observacionesCabecera: 'Recepción conforme',
          totalAdjuntos: 1,
        },
      ]),
      totales_por_producto_json: JSON.stringify([
        {
          productoId: 2,
          productoCodigo: 'PRD-000002',
          productoNombre: 'Papel Bond A4 75g',
          unidadBaseAbreviatura: 'UND',
          totalIngresos: 1,
          totalLineas: 1,
          totalCantidadBase: 50,
          totalCosto: 600,
        },
      ]),
      totales_por_fecha_json: JSON.stringify([
        {
          fecha: '2026-12-10',
          totalIngresos: 1,
          totalLineas: 1,
          totalCantidadBase: 50,
          totalCosto: 600,
        },
      ]),
      resumen_json: JSON.stringify({
        totalIngresos: 1,
        totalLineas: 1,
        totalCantidadBase: 50,
        totalCosto: 600,
        ingresosConDocumento: 1,
        ingresosSinDocumento: 0,
      }),
    };

    prismaMock.$queryRaw.mockResolvedValueOnce([mockReporteRow]);
    const csvBuf = await service.exportarReporteCsv({ estado: 'TODOS' });
    const csvText = csvBuf.toString('utf8');
    expect(csvText.charCodeAt(0)).toBe(0xfeff);
    expect(csvText).toContain('ING-000001');
    expect(csvText).toContain('Papel Bond A4 75g');
    expect(csvText).toContain('RESUMEN TOTALES POR PRODUCTO');

    prismaMock.$queryRaw.mockResolvedValueOnce([mockReporteRow]);
    const pdfBuf = await service.exportarReportePdf({ estado: 'TODOS' });
    expect(Buffer.isBuffer(pdfBuf)).toBe(true);
    expect(pdfBuf.slice(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(800);
  });

  it('registra y confirma Compra rápida enviando únicamente observación (sin origen, proveedor ni documentos)', async () => {
    const mockCompraRapidaRow = {
      ...mockIngresoRow,
      id: 2,
      codigo: 'ING-000002',
      tipo_ingreso_id: 2,
      tipo_ingreso_codigo: 'COMPRA_RAPIDA',
      tipo_ingreso_nombre: 'Compra rápida',
      tipo_requiere_documento: false,
      origen_ingreso_id: 6,
      origen_ingreso_codigo: 'OTRO',
      origen_ingreso_nombre: 'Otro origen',
      origen_requiere_entidad: false,
      entidad_origen: null,
      entidad_documento: null,
      tipo_documento: null,
      numero_documento: null,
      llego_documento: false,
      motivo_sin_documento: null,
      observaciones: 'Compra rápida de 5 cajas en librería local por caja chica',
      adjuntos_json: '[]',
    };
    prismaMock.$queryRaw.mockResolvedValueOnce([mockCompraRapidaRow]);

    const res = await service.registrarIngreso(
      {
        almacenId: 1,
        tipoIngresoId: 2,
        llegoDocumento: false,
        observaciones: 'Compra rápida de 5 cajas en librería local por caja chica',
        detalles: [{ productoId: 2, unidadMedidaId: 3, cantidad: 5 }],
        confirmarInmediatamente: true,
      },
      '2',
    );

    expect(res.tipoIngresoCodigo).toBe('COMPRA_RAPIDA');
    expect(res.llegoDocumento).toBe(false);
    expect(res.entidadOrigen).toBeNull();
    expect(res.numeroDocumento).toBeNull();
    expect(res.motivoSinDocumento).toBeNull();
    expect(res.observaciones).toContain('Compra rápida');
    expect(auditMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'almacen_ingreso',
        changes: expect.objectContaining({
          new: expect.objectContaining({
            tipoIngresoCodigo: 'COMPRA_RAPIDA',
            observaciones: 'Compra rápida de 5 cajas en librería local por caja chica',
          }),
        }),
      }),
    );
  });

  it('lanza BadRequestException si SQL rechaza Compra rápida sin observación (error 51110)', async () => {
    prismaMock.$queryRaw.mockRejectedValueOnce({
      message: 'Para confirmar una compra rápida debe registrar una observación (mínimo 3 caracteres).',
      meta: { code: '51110', message: 'Para confirmar una compra rápida debe registrar una observación (mínimo 3 caracteres).' },
    });

    await expect(
      service.registrarIngreso(
        {
          almacenId: 1,
          tipoIngresoId: 2,
          llegoDocumento: false,
          detalles: [{ productoId: 2, unidadMedidaId: 3, cantidad: 1 }],
          confirmarInmediatamente: true,
        },
        '2',
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
