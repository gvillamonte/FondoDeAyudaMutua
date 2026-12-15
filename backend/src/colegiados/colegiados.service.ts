import { BadRequestException, Injectable } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { LegacyService } from '../legacy/legacy.service';
import { PrismaService } from '../prisma/prisma.service';
import { PadronColegiadosQueryDto } from './dto/padron-colegiados.dto';

const MAX_PDF_ROWS = 2500;
const MAX_EXCEL_ROWS = 25000;

@Injectable()
export class ColegiadosService {
  constructor(
    private legacyService: LegacyService,
    private prisma: PrismaService,
  ) {}

  async search(params: { search?: string; page?: number; limit?: number }) {
    return this.legacyService.searchColegiados(params);
  }

  async getCatalogosPadron() {
    return this.legacyService.getCatalogosPadronColegiados();
  }

  async consultarPadron(query: PadronColegiadosQueryDto) {
    return this.legacyService.consultarPadronColegiados(query);
  }

  private fmtFecha(val: any): string {
    if (!val) return '-';
    const d = val instanceof Date ? val : new Date(val);
    if (isNaN(d.getTime())) return '-';
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}/${d.getUTCFullYear()}`;
  }

  private fmtNombreCompleto(r: any): string {
    return [r.APELLIDO_PATERNO, r.APELLIDO_MATERNO, r.NOMBRES]
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .join(' ');
  }

  private sanitizePdfText(val: any, maxLen = 60): string {
    const str = String(val ?? '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
      .trim();
    if (str.length <= maxLen) return str;
    return `${str.slice(0, Math.max(0, maxLen - 1))}…`.replace(/…/g, '...');
  }

  private describirFiltros(
    query: PadronColegiadosQueryDto,
    catalogos?: {
      capitulos: { id: number; nombre: string }[];
      estadosColegiado: { codigo: string; nombre: string }[];
      tiposAsociado: { codigo: string; nombre: string }[];
      sexos: { codigo: string; nombre: string }[];
    },
  ): string {
    const partes: string[] = [];
    if (query.search) partes.push(`Búsqueda: "${query.search}"`);
    if (query.capituloId) {
      const cap = catalogos?.capitulos.find((c) => c.id === query.capituloId);
      partes.push(`Capítulo: ${cap ? cap.nombre : `#${query.capituloId}`}`);
    }
    if (query.habilitado && query.habilitado !== 'TODOS') {
      partes.push(`Habilidad: ${query.habilitado === 'HABILITADO' ? 'Habilitado' : 'No Habilitado'}`);
    }
    if (query.estadoColegiado && query.estadoColegiado !== 'TODOS') {
      const est = catalogos?.estadosColegiado.find((e) => e.codigo === query.estadoColegiado);
      partes.push(`Estado: ${est ? est.nombre : query.estadoColegiado}`);
    }
    if (query.tipoAsociado && query.tipoAsociado !== 'TODOS') {
      const tip = catalogos?.tiposAsociado.find((t) => t.codigo === query.tipoAsociado);
      partes.push(`Tipo: ${tip ? tip.nombre : query.tipoAsociado}`);
    }
    if (query.sexo && query.sexo !== 'TODOS') {
      const sx = catalogos?.sexos.find((s) => s.codigo === query.sexo);
      partes.push(`Sexo: ${sx ? sx.nombre : query.sexo}`);
    }
    if (query.fechaIngresoDesde || query.fechaIngresoHasta) {
      partes.push(
        `Incorporación: ${query.fechaIngresoDesde || '...'} a ${query.fechaIngresoHasta || '...'}`,
      );
    }
    if (query.fechaUltimoPagoDesde || query.fechaUltimoPagoHasta) {
      partes.push(
        `Último pago: ${query.fechaUltimoPagoDesde || '...'} a ${query.fechaUltimoPagoHasta || '...'}`,
      );
    }
    if (query.conCorreo && query.conCorreo !== 'TODOS') {
      partes.push(`Correo: ${query.conCorreo === 'SI' ? 'Con correo' : 'Sin correo'}`);
    }
    if (query.conCelular && query.conCelular !== 'TODOS') {
      partes.push(`Celular: ${query.conCelular === 'SI' ? 'Con celular' : 'Sin celular'}`);
    }
    return partes.length > 0 ? partes.join(' | ') : 'Sin filtros (Padrón completo)';
  }

  async exportarPadronExcel(query: PadronColegiadosQueryDto): Promise<Buffer> {
    const [catalogos, data] = await Promise.all([
      this.legacyService.getCatalogosPadronColegiados(),
      this.legacyService.consultarPadronColegiados(query, {
        exportMode: true,
        maxExportRows: MAX_EXCEL_ROWS,
      }),
    ]);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sistema ERP CIP Cusco';
    wb.created = new Date();

    const ws = wb.addWorksheet('Padrón de Colegiados', {
      views: [{ state: 'frozen', ySplit: 6 }],
    });

    ws.mergeCells('A1:N1');
    const titleCell = ws.getCell('A1');
    titleCell.value = 'COLEGIO DE INGENIEROS DEL PERÚ — CONSEJO DEPARTAMENTAL CUSCO';
    titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8F0404' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(1).height = 26;

    ws.mergeCells('A2:N2');
    const subCell = ws.getCell('A2');
    subCell.value = 'REPORTE DE PADRÓN MAESTRO DE COLEGIADOS';
    subCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF1E293B' } };
    subCell.alignment = { vertical: 'middle', horizontal: 'center' };
    ws.getRow(2).height = 20;

    ws.mergeCells('A3:N3');
    ws.getCell('A3').value = `Filtros aplicados: ${this.describirFiltros(query, catalogos)}`;
    ws.getCell('A3').font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF475569' } };

    ws.mergeCells('A4:N4');
    ws.getCell('A4').value =
      `Fecha de generación: ${new Date().toLocaleString('es-PE')}   |   Total padrón: ${data.resumen.total}   |   Habilitados: ${data.resumen.habilitados}   |   No Habilitados: ${data.resumen.noHabilitados}   |   Vitalicios: ${data.resumen.vitalicios}   |   Ordinarios: ${data.resumen.ordinarios}`;
    ws.getCell('A4').font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF1E293B' } };

    ws.addRow([]);

    const headers = [
      'N°',
      'N° CIP',
      'DNI',
      'Apellidos y Nombres',
      'Capítulo / Especialidad',
      'Habilidad',
      'Estado Colegiado',
      'Tipo Asociado',
      'Sexo',
      'F. Incorporación',
      'Último Pago',
      'Habilitado Hasta',
      'Celular / Teléfono',
      'Correo Electrónico',
    ];
    const headerRow = ws.addRow(headers);
    headerRow.height = 22;
    headerRow.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8F0404' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    data.items.forEach((r: any, idx: number) => {
      const row = ws.addRow([
        idx + 1,
        r.NUM_COLEGIATURA || '-',
        r.DNI || '-',
        this.fmtNombreCompleto(r),
        r.ESPECIALIDAD || '-',
        r.ESTADO_COLEGIATURA || '-',
        r.ESTADO_COLEGIADO || 'Normal',
        r.TIPO_ASOCIADO || 'Ordinario',
        r.SEXO || '-',
        this.fmtFecha(r.FECHA_INGRESO),
        this.fmtFecha(r.FECHA_ULTIMO_PAGO),
        this.fmtFecha(r.FECHA_HABILITADO),
        r.TELEFONO || '-',
        r.EMAIL || '-',
      ]);
      row.font = { name: 'Calibri', size: 9.5, color: { argb: 'FF1E293B' } };
      if (idx % 2 === 1) {
        row.eachCell((cell) => {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
        });
      }
      const habCell = row.getCell(6);
      habCell.font = {
        name: 'Calibri',
        size: 9.5,
        bold: true,
        color: { argb: r.HABILITADO ? 'FF16A34A' : 'FFDC2626' },
      };
    });

    const widths = [7, 13, 13, 36, 26, 16, 16, 14, 13, 15, 15, 15, 16, 30];
    widths.forEach((w, i) => {
      ws.getColumn(i + 1).width = w;
    });

    const arrBuf = await wb.xlsx.writeBuffer();
    return Buffer.from(arrBuf);
  }

  async exportarPadronCsv(query: PadronColegiadosQueryDto): Promise<Buffer> {
    const data = await this.legacyService.consultarPadronColegiados(query, {
      exportMode: true,
      maxExportRows: MAX_EXCEL_ROWS,
    });

    const esc = (v: any) => {
      const s = String(v ?? '').replace(/"/g, '""');
      return `"${s}"`;
    };

    const lines: string[] = [
      [
        'N°',
        'N° CIP',
        'DNI',
        'Apellidos y Nombres',
        'Capítulo / Especialidad',
        'Habilidad',
        'Estado Colegiado',
        'Tipo Asociado',
        'Sexo',
        'Fecha Incorporación',
        'Último Pago',
        'Habilitado Hasta',
        'Teléfono / Celular',
        'Correo Electrónico',
        'Dirección',
      ]
        .map(esc)
        .join(','),
    ];

    data.items.forEach((r: any, idx: number) => {
      lines.push(
        [
          idx + 1,
          r.NUM_COLEGIATURA || '',
          r.DNI || '',
          this.fmtNombreCompleto(r),
          r.ESPECIALIDAD || '',
          r.ESTADO_COLEGIATURA || '',
          r.ESTADO_COLEGIADO || 'Normal',
          r.TIPO_ASOCIADO || 'Ordinario',
          r.SEXO || '',
          this.fmtFecha(r.FECHA_INGRESO),
          this.fmtFecha(r.FECHA_ULTIMO_PAGO),
          this.fmtFecha(r.FECHA_HABILITADO),
          r.TELEFONO || '',
          r.EMAIL || '',
          r.DIRECCION || '',
        ]
          .map(esc)
          .join(','),
      );
    });

    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
  }

  async exportarPadronPdf(query: PadronColegiadosQueryDto): Promise<Buffer> {
    const catalogos = await this.legacyService.getCatalogosPadronColegiados();
    const preview = await this.legacyService.consultarPadronColegiados(
      { ...query, page: 1, limit: 1 },
    );

    if (preview.resumen.total > MAX_PDF_ROWS) {
      throw new BadRequestException(
        `El padrón filtrado contiene ${preview.resumen.total.toLocaleString('es-PE')} registros, lo cual supera el límite máximo para PDF (${MAX_PDF_ROWS.toLocaleString('es-PE')}). Aplique filtros más específicos (por Capítulo, Estado o Fechas) o descargue en formato Excel (.xlsx) / CSV.`,
      );
    }

    const data = await this.legacyService.consultarPadronColegiados(query, {
      exportMode: true,
      maxExportRows: MAX_PDF_ROWS,
    });

    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontReg = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const pageW = 841.89; // A4 Landscape
    const pageH = 595.28;
    const marginX = 28;
    const brandRed = rgb(0.56, 0.016, 0.016); // #8f0404
    const textMain = rgb(0.118, 0.161, 0.231);
    const textSec = rgb(0.392, 0.455, 0.545);
    const borderCol = rgb(0.886, 0.91, 0.941);
    const stripeBg = rgb(0.973, 0.98, 0.988);
    const greenCol = rgb(0.086, 0.639, 0.29);
    const redCol = rgb(0.863, 0.149, 0.149);

    const cols = [
      { label: '#', x: marginX, w: 28 },
      { label: 'CIP', x: marginX + 28, w: 50 },
      { label: 'DNI', x: marginX + 78, w: 56 },
      { label: 'APELLIDOS Y NOMBRES', x: marginX + 134, w: 185 },
      { label: 'CAPITULO', x: marginX + 319, w: 122 },
      { label: 'HABILIDAD', x: marginX + 441, w: 68 },
      { label: 'ESTADO', x: marginX + 509, w: 58 },
      { label: 'TIPO', x: marginX + 567, w: 52 },
      { label: 'F. INGR.', x: marginX + 619, w: 55 },
      { label: 'ULT. PAGO', x: marginX + 674, w: 55 },
      { label: 'TELEFONO', x: marginX + 729, w: 56 },
    ];

    const filtrosTxt = this.sanitizePdfText(this.describirFiltros(query, catalogos), 145);
    const fechaGen = new Date().toLocaleString('es-PE');

    const drawHeader = (page: any, pageNum: number) => {
      page.drawRectangle({
        x: 0,
        y: pageH - 46,
        width: pageW,
        height: 46,
        color: brandRed,
      });
      page.drawText('COLEGIO DE INGENIEROS DEL PERU - CONSEJO DEPARTAMENTAL CUSCO', {
        x: marginX,
        y: pageH - 22,
        size: 11,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      page.drawText('REPORTE OFICIAL DE PADRON DE COLEGIADOS', {
        x: marginX,
        y: pageH - 37,
        size: 8.5,
        font: fontReg,
        color: rgb(0.98, 0.85, 0.85),
      });
      page.drawText(`Generado: ${this.sanitizePdfText(fechaGen, 30)}   |   Pag. ${pageNum}`, {
        x: pageW - 220,
        y: pageH - 30,
        size: 8,
        font: fontReg,
        color: rgb(1, 1, 1),
      });

      page.drawText(`Filtros: ${filtrosTxt}`, {
        x: marginX,
        y: pageH - 61,
        size: 7.5,
        font: fontReg,
        color: textSec,
      });
      page.drawText(
        `Total: ${data.resumen.total}  |  Habilitados: ${data.resumen.habilitados}  |  No Habilitados: ${data.resumen.noHabilitados}  |  Vitalicios: ${data.resumen.vitalicios}  |  Ordinarios: ${data.resumen.ordinarios}`,
        {
          x: marginX,
          y: pageH - 73,
          size: 8,
          font: fontBold,
          color: textMain,
        },
      );

      const headerY = pageH - 96;
      page.drawRectangle({
        x: marginX,
        y: headerY,
        width: pageW - marginX * 2,
        height: 18,
        color: brandRed,
      });
      cols.forEach((c) => {
        page.drawText(c.label, {
          x: c.x + 2,
          y: headerY + 5,
          size: 7,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
      });
      return headerY - 14;
    };

    let pageNum = 1;
    let page = pdfDoc.addPage([pageW, pageH]);
    let y = drawHeader(page, pageNum);
    const rowH = 14;

    if (data.items.length === 0) {
      page.drawText('No se encontraron colegiados con los filtros seleccionados.', {
        x: marginX + 6,
        y: y - 6,
        size: 9,
        font: fontReg,
        color: textSec,
      });
    } else {
      data.items.forEach((r: any, idx: number) => {
        if (y < 32) {
          pageNum += 1;
          page = pdfDoc.addPage([pageW, pageH]);
          y = drawHeader(page, pageNum);
        }

        if (idx % 2 === 1) {
          page.drawRectangle({
            x: marginX,
            y: y - 3,
            width: pageW - marginX * 2,
            height: rowH,
            color: stripeBg,
          });
        }

        const values = [
          String(idx + 1),
          this.sanitizePdfText(r.NUM_COLEGIATURA || '-', 10),
          this.sanitizePdfText(r.DNI || '-', 12),
          this.sanitizePdfText(this.fmtNombreCompleto(r), 38),
          this.sanitizePdfText(r.ESPECIALIDAD || '-', 24),
          r.HABILITADO ? 'HABILITADO' : 'NO HABIL.',
          this.sanitizePdfText(r.ESTADO_COLEGIADO || 'Normal', 11),
          this.sanitizePdfText(r.TIPO_ASOCIADO || 'Ordinario', 10),
          this.fmtFecha(r.FECHA_INGRESO),
          this.fmtFecha(r.FECHA_ULTIMO_PAGO),
          this.sanitizePdfText(r.TELEFONO || '-', 12),
        ];

        cols.forEach((c, ci) => {
          const isHabCol = ci === 5;
          page.drawText(values[ci], {
            x: c.x + 2,
            y,
            size: 6.8,
            font: isHabCol ? fontBold : fontReg,
            color: isHabCol ? (r.HABILITADO ? greenCol : redCol) : textMain,
          });
        });

        page.drawLine({
          start: { x: marginX, y: y - 3 },
          end: { x: pageW - marginX, y: y - 3 },
          thickness: 0.3,
          color: borderCol,
        });

        y -= rowH;
      });
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }

  async getById(id: string) {
    const colegiado = await this.legacyService.getColegiadoById(id);
    let beneficios: any[] = [];
    let pagos: any[] = [];

    if (this.prisma.databaseAvailable) {
      try {
        beneficios = await this.prisma.solicitudBeneficio.findMany({
          where: { colegiadoId: String(id) },
          include: { beneficio: true },
          orderBy: { fechaSolicitud: 'desc' },
          take: 10,
        });

        pagos = await this.prisma.pago.findMany({
          where: { colegiadoId: String(id) },
          orderBy: { fechaPago: 'desc' },
          take: 10,
        });
      } catch {
        beneficios = [];
        pagos = [];
      }
    }

    return {
      ...colegiado,
      beneficios,
      pagos,
    };
  }

  async getResumen(colegiadoId: string) {
    if (!this.prisma.databaseAvailable) {
      return {
        colegiadoId,
        totalSolicitudes: 0,
        solicitudesPendientes: 0,
        solicitudesAprobadas: 0,
        montoTotalPagado: 0,
      };
    }

    try {
      const [totalSolicitudes, solicitudesPendientes, solicitudesAprobadas, montoTotalPagado] =
        await Promise.all([
          this.prisma.solicitudBeneficio.count({ where: { colegiadoId } }),
          this.prisma.solicitudBeneficio.count({
            where: { colegiadoId, estado: 'PENDIENTE' },
          }),
          this.prisma.solicitudBeneficio.count({
            where: { colegiadoId, estado: 'APROBADA' },
          }),
          this.prisma.pago.aggregate({
            where: { colegiadoId, estado: 'COMPLETADO' },
            _sum: { montoPagado: true },
          }),
        ]);

      return {
        colegiadoId,
        totalSolicitudes,
        solicitudesPendientes,
        solicitudesAprobadas,
        montoTotalPagado: montoTotalPagado._sum.montoPagado || 0,
      };
    } catch {
      return {
        colegiadoId,
        totalSolicitudes: 0,
        solicitudesPendientes: 0,
        solicitudesAprobadas: 0,
        montoTotalPagado: 0,
      };
    }
  }
}
