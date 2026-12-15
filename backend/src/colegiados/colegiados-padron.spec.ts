import { BadRequestException } from '@nestjs/common';
import { ColegiadosService } from './colegiados.service';

describe('ColegiadosService — Reporte de Padrón con filtros y exportaciones', () => {
  let legacyMock: {
    searchColegiados: jest.Mock;
    getCatalogosPadronColegiados: jest.Mock;
    consultarPadronColegiados: jest.Mock;
    getColegiadoById: jest.Mock;
  };
  let prismaMock: any;
  let service: ColegiadosService;

  const mockCatalogos = {
    capitulos: [{ id: 2, nombre: 'CIVIL' }],
    estadosColegiado: [{ codigo: '1', nombre: 'Normal' }],
    tiposAsociado: [
      { codigo: '1', nombre: 'Ordinario' },
      { codigo: '2', nombre: 'Vitalicio' },
    ],
    sexos: [
      { codigo: '1', nombre: 'MASCULINO' },
      { codigo: '2', nombre: 'FEMENINO' },
    ],
  };

  const mockPadron = {
    items: [
      {
        COLEGIADO_ID: 101,
        NUM_COLEGIATURA: '140313',
        DNI: '45123456',
        NOMBRES: 'JUAN CARLOS',
        APELLIDO_PATERNO: 'QUISPE',
        APELLIDO_MATERNO: 'MAMANI',
        CAPITULO_ID: 2,
        ESPECIALIDAD: 'CIVIL',
        HABILITADO: 1,
        ESTADO_COLEGIATURA: 'HABILITADO',
        ESTADO_COLEGIADO_COD: '1',
        ESTADO_COLEGIADO: 'Normal',
        TIPO_ASOCIADO_COD: '1',
        TIPO_ASOCIADO: 'Ordinario',
        SEXO_COD: '1',
        SEXO: 'MASCULINO',
        FECHA_INGRESO: new Date('2018-05-10T00:00:00Z'),
        FECHA_ULTIMO_PAGO: new Date('2026-11-15T00:00:00Z'),
        FECHA_HABILITADO: new Date('2026-12-31T00:00:00Z'),
        TELEFONO: '984123456',
        EMAIL: 'jquispe@cipcusco.org.pe',
        DIRECCION: 'Av. La Cultura 1200',
      },
    ],
    resumen: {
      total: 1,
      habilitados: 1,
      noHabilitados: 0,
      ordinarios: 1,
      vitalicios: 0,
      conCorreo: 1,
      conCelular: 1,
    },
    pagination: { total: 1, page: 1, limit: 25, totalPages: 1 },
  };

  beforeEach(() => {
    legacyMock = {
      searchColegiados: jest.fn(),
      getCatalogosPadronColegiados: jest.fn().mockResolvedValue(mockCatalogos),
      consultarPadronColegiados: jest.fn().mockResolvedValue(mockPadron),
      getColegiadoById: jest.fn(),
    };
    prismaMock = { databaseAvailable: false };
    service = new ColegiadosService(legacyMock as any, prismaMock);
  });

  it('consulta el padrón filtrado delegando a LegacyService', async () => {
    const res = await service.consultarPadron({
      capituloId: 2,
      habilitado: 'HABILITADO',
      page: 1,
      limit: 25,
    });
    expect(res.resumen.total).toBe(1);
    expect(res.items[0].NUM_COLEGIATURA).toBe('140313');
    expect(legacyMock.consultarPadronColegiados).toHaveBeenCalledWith(
      expect.objectContaining({ capituloId: 2, habilitado: 'HABILITADO' }),
    );
  });

  it('genera Excel (.xlsx) y CSV (UTF-8 con BOM) válidos para el padrón filtrado', async () => {
    const xlsxBuf = await service.exportarPadronExcel({ capituloId: 2 });
    expect(Buffer.isBuffer(xlsxBuf)).toBe(true);
    expect(xlsxBuf.length).toBeGreaterThan(2000);
    // Firma PK de archivo ZIP/XLSX
    expect(xlsxBuf.subarray(0, 2).toString('utf8')).toBe('PK');

    const csvBuf = await service.exportarPadronCsv({ capituloId: 2 });
    const csvStr = csvBuf.toString('utf8');
    expect(csvStr.startsWith('\uFEFF')).toBe(true);
    expect(csvStr).toContain('140313');
    expect(csvStr).toContain('QUISPE MAMANI JUAN CARLOS');
  });

  it('genera PDF institucional válido y bloquea con BadRequestException si supera 2,500 registros', async () => {
    const pdfBuf = await service.exportarPadronPdf({ capituloId: 2 });
    expect(Buffer.isBuffer(pdfBuf)).toBe(true);
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    legacyMock.consultarPadronColegiados.mockResolvedValueOnce({
      ...mockPadron,
      resumen: { ...mockPadron.resumen, total: 5000 },
    });

    await expect(service.exportarPadronPdf({})).rejects.toBeInstanceOf(BadRequestException);
  });
});
