import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { PrismaService } from '../prisma/prisma.service';
import {
  ListarKardexQueryDto,
  REFERENCIAS_KARDEX,
  TIPOS_MOVIMIENTO_KARDEX,
} from './dto/kardex.dto';

export interface KardexMovimientoItemView {
  id: number;
  almacenId: number;
  almacenCodigo: string;
  almacenNombre: string;
  productoId: number;
  productoCodigo: string;
  productoNombre: string;
  tipoMovimiento: string;
  referenciaTipo: string | null;
  referenciaId: number | null;
  referenciaCodigo: string | null;
  unidadMedidaId: number;
  unidadCodigo: string;
  unidadAbreviatura: string;
  unidadBaseAbreviatura: string;
  cantidadMovimiento: number;
  factorConversion: number;
  cantidadBase: number;
  variacionStock: number;
  stockAnterior: number;
  stockPosterior: number;
  observacion: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  createdAt: string;
}

function sanitizePdfText(text: string): string {
  return String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

function truncatePdfText(text: string, maxLen: number): string {
  const clean = sanitizePdfText(text);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 3)).trim()}...`;
}

@Injectable()
export class KardexService {
  private readonly logger = new Logger(KardexService.name);

  constructor(private readonly prisma: PrismaService) {}

  private toNum(val: any, fallback = 0): number {
    if (val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  private toNullableNum(val: any): number | null {
    if (val === null || val === undefined || val === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }

  async listarCatalogos() {
    const [almacenesRows, localesRows, productosRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT id, codigo, nombre, direccion, responsable
          FROM dbo.almacen_ubicaciones
          WHERE activo = 1 AND tipo = 'ALMACEN'
          ORDER BY id ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT l.id, l.codigo, l.nombre, l.almacen_id AS almacenId,
            a.codigo AS almacenCodigo, a.nombre AS almacenNombre
          FROM dbo.locales l
          LEFT JOIN dbo.almacen_ubicaciones a ON a.id = l.almacen_id AND a.activo = 1
          WHERE l.activo = 1
          ORDER BY l.nombre ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT p.id, p.codigo, p.nombre, ub.abreviatura AS unidadBaseAbreviatura
          FROM dbo.almacen_productos p
          INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
          WHERE p.activo = 1 AND p.usa_stock = 1
          ORDER BY p.nombre ASC`,
      ),
    ]);

    return {
      almacenes: almacenesRows.map((a) => ({
        id: this.toNum(a.id),
        codigo: String(a.codigo || ''),
        nombre: String(a.nombre || ''),
        direccion: a.direccion ?? null,
        responsable: a.responsable ?? null,
      })),
      locales: localesRows.map((l) => ({
        id: this.toNum(l.id),
        codigo: String(l.codigo || ''),
        nombre: String(l.nombre || ''),
        almacenId: this.toNullableNum(l.almacenId),
        almacenCodigo: l.almacenCodigo ?? null,
        almacenNombre: l.almacenNombre ?? null,
      })),
      productos: productosRows.map((p) => ({
        id: this.toNum(p.id),
        codigo: String(p.codigo || ''),
        nombre: String(p.nombre || ''),
        unidadBaseAbreviatura: String(p.unidadBaseAbreviatura || 'UND'),
      })),
      tiposMovimiento: [...TIPOS_MOVIMIENTO_KARDEX],
      referenciasTipo: [...REFERENCIAS_KARDEX],
    };
  }

  private async ejecutarConsulta(query: ListarKardexQueryDto, limitOverride?: number) {
    const page = limitOverride ? 1 : query.page || 1;
    const limit = limitOverride || query.limit || 25;
    const fechaDesdeSql = query.fechaDesde?.trim()
      ? Prisma.sql`${query.fechaDesde.trim()}`
      : Prisma.sql`NULL`;
    const fechaHastaSql = query.fechaHasta?.trim()
      ? Prisma.sql`${query.fechaHasta.trim()}`
      : Prisma.sql`NULL`;
    const search = query.search?.trim() || null;

    try {
      const rows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`EXEC dbo.sp_almacen_listar_kardex
          @almacen_id = ${query.almacenId ?? null},
          @local_id = ${query.localId ?? null},
          @producto_id = ${query.productoId ?? null},
          @tipo_movimiento = ${query.tipoMovimiento || null},
          @referencia_tipo = ${query.referenciaTipo || null},
          @fecha_desde = ${fechaDesdeSql},
          @fecha_hasta = ${fechaHastaSql},
          @search = ${search},
          @page = ${page},
          @limit = ${limit}`,
      );

      const total = rows.length > 0 ? this.toNum(rows[0].total_registros, 0) : 0;
      const resumen = {
        totalMovimientos: total,
        totalEntradasBase: rows.length > 0 ? this.toNum(rows[0].total_entradas_base, 0) : 0,
        totalSalidasBase: rows.length > 0 ? this.toNum(rows[0].total_salidas_base, 0) : 0,
        variacionNetaBase: rows.length > 0 ? this.toNum(rows[0].variacion_neta_base, 0) : 0,
      };

      const items: KardexMovimientoItemView[] = rows.map((r) => ({
        id: this.toNum(r.id),
        almacenId: this.toNum(r.almacen_id),
        almacenCodigo: String(r.almacen_codigo || ''),
        almacenNombre: String(r.almacen_nombre || ''),
        productoId: this.toNum(r.producto_id),
        productoCodigo: String(r.producto_codigo || ''),
        productoNombre: String(r.producto_nombre || ''),
        tipoMovimiento: String(r.tipo_movimiento || ''),
        referenciaTipo: r.referencia_tipo ?? null,
        referenciaId: this.toNullableNum(r.referencia_id),
        referenciaCodigo: r.referencia_codigo ?? null,
        unidadMedidaId: this.toNum(r.unidad_medida_id),
        unidadCodigo: String(r.unidad_codigo || ''),
        unidadAbreviatura: String(r.unidad_abreviatura || ''),
        unidadBaseAbreviatura: String(r.unidad_base_abreviatura || ''),
        cantidadMovimiento: this.toNum(r.cantidad_movimiento),
        factorConversion: this.toNum(r.factor_conversion, 1),
        cantidadBase: this.toNum(r.cantidad_base),
        variacionStock: this.toNum(r.variacion_stock),
        stockAnterior: this.toNum(r.stock_anterior),
        stockPosterior: this.toNum(r.stock_posterior),
        observacion: r.observacion ?? null,
        usuarioId: r.usuario_id ?? null,
        usuarioNombre: r.usuario_nombre ?? null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
      }));

      return {
        items,
        resumen,
        pagination: {
          total,
          page,
          limit,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      };
    } catch (err: any) {
      this.logger.error(`[KardexService] Error al consultar Kardex: ${err?.message}`);
      throw new InternalServerErrorException('Error al consultar el Kardex de Almacén.');
    }
  }

  async listar(query: ListarKardexQueryDto) {
    return this.ejecutarConsulta(query);
  }

  async exportarExcel(query: ListarKardexQueryDto): Promise<{ buffer: Buffer; filename: string }> {
    const data = await this.ejecutarConsulta(query, 5000);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Sistema CIP Cusco - Almacén';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Kardex de Almacén', {
      views: [{ state: 'frozen', ySplit: 4 }],
    });

    sheet.mergeCells('A1:M1');
    const title = sheet.getCell('A1');
    title.value = 'COLEGIO DE INGENIEROS DEL PERÚ — CD CUSCO | KARDEX DE INVENTARIO';
    title.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
    title.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8F0404' } };
    title.alignment = { vertical: 'middle', horizontal: 'center' };
    sheet.getRow(1).height = 28;

    sheet.mergeCells('A2:M2');
    const sub = sheet.getCell('A2');
    sub.value = `Generado: ${new Date().toLocaleString('es-PE')} | Movimientos: ${data.resumen.totalMovimientos} | Entradas: +${data.resumen.totalEntradasBase} | Salidas: -${data.resumen.totalSalidasBase} | Variación neta: ${data.resumen.variacionNetaBase}`;
    sub.font = { size: 10, color: { argb: 'FF334155' } };
    sub.alignment = { vertical: 'middle', horizontal: 'left' };
    sheet.getRow(2).height = 20;

    const headers = [
      'ID',
      'Fecha y Hora',
      'Almacén',
      'Código Prod.',
      'Producto',
      'Tipo Movimiento',
      'Módulo / Doc.',
      'Cant. Operación',
      'Variación Base',
      'Stock Anterior',
      'Stock Posterior',
      'Usuario',
      'Observación',
    ];
    const headerRow = sheet.getRow(4);
    headerRow.values = headers;
    headerRow.font = { bold: true, color: { argb: 'FF1E293B' }, size: 10 };
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    for (const m of data.items) {
      const refTxt = m.referenciaCodigo
        ? `${m.referenciaTipo || ''} (${m.referenciaCodigo})`
        : m.referenciaTipo || '-';
      sheet.addRow([
        m.id,
        new Date(m.createdAt).toLocaleString('es-PE'),
        `${m.almacenCodigo} - ${m.almacenNombre}`,
        m.productoCodigo,
        m.productoNombre,
        m.tipoMovimiento,
        refTxt,
        `${m.cantidadMovimiento} ${m.unidadAbreviatura}`,
        `${m.variacionStock > 0 ? '+' : ''}${m.variacionStock} ${m.unidadBaseAbreviatura}`,
        `${m.stockAnterior} ${m.unidadBaseAbreviatura}`,
        `${m.stockPosterior} ${m.unidadBaseAbreviatura}`,
        m.usuarioNombre || 'Sistema',
        m.observacion || '',
      ]);
    }

    sheet.columns = [
      { width: 8 },
      { width: 20 },
      { width: 28 },
      { width: 14 },
      { width: 32 },
      { width: 24 },
      { width: 26 },
      { width: 16 },
      { width: 16 },
      { width: 15 },
      { width: 15 },
      { width: 22 },
      { width: 42 },
    ];

    const arrayBuffer = await workbook.xlsx.writeBuffer();
    const fecha = new Date().toISOString().slice(0, 10);
    return {
      buffer: Buffer.from(arrayBuffer),
      filename: `kardex-almacen-${fecha}.xlsx`,
    };
  }

  async exportarPdf(query: ListarKardexQueryDto): Promise<{ buffer: Buffer; filename: string }> {
    const data = await this.ejecutarConsulta(query, 1000);
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageWidth = 841.89; // A4 landscape
    const pageHeight = 595.28;
    const margin = 32;

    const addHeader = (page: any, pageNum: number) => {
      page.drawRectangle({
        x: 0,
        y: pageHeight - 54,
        width: pageWidth,
        height: 54,
        color: rgb(0.561, 0.016, 0.016),
      });
      page.drawText('COLEGIO DE INGENIEROS DEL PERU - CD CUSCO | KARDEX DE ALMACEN', {
        x: margin,
        y: pageHeight - 30,
        size: 12,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      page.drawText(
        sanitizePdfText(
          `Emitido: ${new Date().toLocaleString('es-PE')} | Registros: ${data.resumen.totalMovimientos} | Entradas: +${data.resumen.totalEntradasBase} | Salidas: -${data.resumen.totalSalidasBase} | Pag. ${pageNum}`,
        ),
        {
          x: margin,
          y: pageHeight - 45,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.98, 0.9, 0.9),
        },
      );

      const yHead = pageHeight - 74;
      page.drawRectangle({
        x: margin,
        y: yHead - 4,
        width: pageWidth - margin * 2,
        height: 18,
        color: rgb(0.94, 0.96, 0.98),
      });
      const cols = [
        { x: margin + 4, label: 'Fecha' },
        { x: margin + 88, label: 'Almacen' },
        { x: margin + 195, label: 'Producto' },
        { x: margin + 355, label: 'Tipo Mov.' },
        { x: margin + 465, label: 'Ref.' },
        { x: margin + 548, label: 'Var. Base' },
        { x: margin + 610, label: 'Ant. -> Post.' },
        { x: margin + 695, label: 'Observacion' },
      ];
      for (const c of cols) {
        page.drawText(c.label, {
          x: c.x,
          y: yHead + 1,
          size: 8,
          font: fontBold,
          color: rgb(0.12, 0.16, 0.23),
        });
      }
      return yHead - 18;
    };

    let pageNum = 1;
    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = addHeader(page, pageNum);

    if (data.items.length === 0) {
      page.drawText('No se encontraron movimientos en el Kardex con los filtros seleccionados.', {
        x: margin + 6,
        y: y - 10,
        size: 9,
        font: fontRegular,
        color: rgb(0.4, 0.45, 0.54),
      });
    } else {
      for (const m of data.items) {
        if (y < 42) {
          pageNum += 1;
          page = pdfDoc.addPage([pageWidth, pageHeight]);
          y = addHeader(page, pageNum);
        }

        const fechaTxt = new Date(m.createdAt).toLocaleString('es-PE', {
          day: '2-digit',
          month: '2-digit',
          year: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        });
        const varTxt = `${m.variacionStock > 0 ? '+' : ''}${m.variacionStock} ${m.unidadBaseAbreviatura}`;
        const saldoTxt = `${m.stockAnterior} -> ${m.stockPosterior}`;
        const refTxt = m.referenciaCodigo || m.referenciaTipo || '-';

        page.drawText(truncatePdfText(fechaTxt, 16), { x: margin + 4, y, size: 7.5, font: fontRegular, color: rgb(0.12, 0.16, 0.23) });
        page.drawText(truncatePdfText(m.almacenNombre, 21), { x: margin + 88, y, size: 7.5, font: fontRegular, color: rgb(0.12, 0.16, 0.23) });
        page.drawText(truncatePdfText(`${m.productoCodigo} ${m.productoNombre}`, 32), { x: margin + 195, y, size: 7.5, font: fontRegular, color: rgb(0.12, 0.16, 0.23) });
        page.drawText(truncatePdfText(m.tipoMovimiento, 22), { x: margin + 355, y, size: 7.2, font: fontBold, color: m.variacionStock >= 0 ? rgb(0.08, 0.5, 0.24) : rgb(0.75, 0.15, 0.15) });
        page.drawText(truncatePdfText(refTxt, 16), { x: margin + 465, y, size: 7.5, font: fontRegular, color: rgb(0.3, 0.35, 0.45) });
        page.drawText(truncatePdfText(varTxt, 13), { x: margin + 548, y, size: 7.5, font: fontBold, color: m.variacionStock >= 0 ? rgb(0.08, 0.5, 0.24) : rgb(0.75, 0.15, 0.15) });
        page.drawText(truncatePdfText(saldoTxt, 16), { x: margin + 610, y, size: 7.5, font: fontRegular, color: rgb(0.12, 0.16, 0.23) });
        page.drawText(truncatePdfText(m.observacion || '-', 24), { x: margin + 695, y, size: 7.2, font: fontRegular, color: rgb(0.35, 0.4, 0.5) });

        y -= 15;
      }
    }

    const bytes = await pdfDoc.save();
    const fecha = new Date().toISOString().slice(0, 10);
    return {
      buffer: Buffer.from(bytes),
      filename: `kardex-almacen-${fecha}.pdf`,
    };
  }
}
