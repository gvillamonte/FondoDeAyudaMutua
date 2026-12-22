import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { DistintivoService, EntregaDistintivoReporteItem } from './distintivo.service';
import { ListarReporteDistintivoQueryDto } from './dto/distintivo.dto';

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

function escapeCsvCell(value: any): string {
  if (value === null || value === undefined) return '';
  const str = String(value).replace(/\r\n|\r|\n/g, ' ');
  if (/[",;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function cleanPngBase64(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  const clean = trimmed.includes(',') ? trimmed.split(',').pop()!.trim() : trimmed;
  if (!clean || clean.length < 40) return null;
  const buf = Buffer.from(clean, 'base64');
  const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  return isPng ? clean : null;
}

export interface DetalleDeudaPdfInput {
  validacionId: number;
  cip: string;
  dni: string;
  nombreCompleto: string;
  capitulo: string;
  tipoAsociado: string;
  estadoColegiado: string;
  elegible?: boolean;
  estadoValidacion?: string;
  fechaIngreso: string | null;
  fechaUltimoPago: string | null;
  fechaHabilitado?: string | null;
  email?: string | null;
  celular?: string | null;
  fechaCorteOrdinario: string;
  cuotaMensualRef: number;
  mesesAdeudados: number;
  montoAdeudado: number;
  condicionDetectada: string;
  motivoBloqueo: string | null;
  campanaNombre: string;
  alertas?: Array<{
    codigo: string;
    severidad: string;
    titulo: string;
    descripcion: string;
  }>;
  fraccionamiento?: {
    activo?: boolean;
    vigente?: boolean;
    idFraccionamiento: number | null;
    estado: string | null;
    nroCuotas: number | null;
    cuotasPagadas: number | null;
    deudaAportes: number;
    deudaMultas: number;
    fechaFraccionamiento: string | null;
    proximaFechaPago?: string | null;
    proximoMontoPago?: number | null;
    observacion: string | null;
  } | null;
  transferido?: {
    activo: boolean;
    expediente: string | null;
    departamentoOrigen: string | null;
    departamentoDestino: string | null;
    fechaSolicitud: string | null;
    fechaRegistro: string | null;
  } | null;
  fallecido?: {
    activo: boolean;
    fuente: string | null;
    observaciones: string | null;
    fechaDefuncion: string | null;
  } | null;
  entregaPrevia?: {
    existe: boolean;
    entregaId: number | null;
    codigo: string | null;
    fechaEntrega: string | null;
    entregadoPorNombre: string | null;
    localNombre?: string | null;
    numeroVale?: string | null;
    numeroPadron?: string | null;
    comboNombre?: string | null;
    itemsResumen?: string | null;
    tipoEntrega?: 'TITULAR' | 'TERCERO' | null;
    terceroNombreCompleto?: string | null;
    terceroDni?: string | null;
    codigoVerificacionTercero?: string | null;
  } | null;
  comboAsignado?: {
    id: number;
    codigo: string;
    nombre: string;
    descripcionRegla?: string;
    componentes?: string[];
  } | null;
}

@Injectable()
export class DistintivoReporteService {
  constructor(private readonly distintivoService: DistintivoService) {}

  private wrapPdfText(
    raw: string,
    maxWidth: number,
    font: any,
    fontSize: number,
  ): string[] {
    const clean = sanitizePdfText(raw || '').trim();
    if (!clean) return [];
    const words = clean.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(w, fontSize) <= maxWidth) {
          current = w;
        } else {
          let chunk = '';
          for (const ch of w) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  private formatFechaHoraPe(iso: string): { fecha: string; hora: string } {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return { fecha: '-', hora: '-' };
    const fecha = d.toLocaleDateString('es-PE', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const hora = d.toLocaleTimeString('es-PE', {
      timeZone: 'America/Lima',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    return { fecha, hora };
  }

  private formatItemsResumen(item: EntregaDistintivoReporteItem): string {
    return (item.items || [])
      .filter((x) => x.entregado)
      .map((x) => (x.codigoReferencia ? `${x.nombreItem} (${x.codigoReferencia})` : x.nombreItem))
      .join(', ');
  }

  async exportarCsv(query: ListarReporteDistintivoQueryDto, userId?: string): Promise<Buffer> {
    const reporte = await this.distintivoService.obtenerReporteEntregas(
      { ...query, page: 1 },
      { incluirImagenes: false, maxLimitOverride: 2000, userId },
    );

    const headers = [
      'Código Entrega',
      'N° Vale',
      'N° Padrón',
      'Tipo Entrega',
      'Código Verificación',
      'DNI',
      'CIP',
      'Nombres Completos',
      'Capítulo',
      'Condición',
      'Tercero (DNI / Nombre)',
      'Documentos Carta Poder',
      'Sede / Local',
      'Fecha',
      'Hora',
      'Estado Entrega',
      'Usuario que Entregó',
      'Producto Entregado',
      'Huella Digital',
      'Firma Digital',
      'Observaciones',
    ];

    const lines: string[] = [headers.map(escapeCsvCell).join(',')];

    for (const r of reporte.items) {
      const fh = this.formatFechaHoraPe(r.fechaEntrega);
      const esTercero = r.tipoEntrega === 'TERCERO';
      const terceroResumen = esTercero
        ? `${r.terceroNombreCompleto || '-'} (DNI ${r.terceroDni || '-'}${r.terceroParentesco ? `, ${r.terceroParentesco}` : ''})`
        : 'Titular';
      const docsResumen = esTercero
        ? [
            r.tieneCartaPoder ? 'Carta Poder' : null,
            r.tieneDniColegiado ? 'DNI Colegiado' : null,
            r.tieneDniTercero ? 'DNI Tercero' : null,
          ]
            .filter(Boolean)
            .join(' + ') || 'Sin adjuntos'
        : '-';
      lines.push(
        [
          r.codigo,
          r.numeroVale || '-',
          r.condicionColegiado === 'VITALICIO' ? (r.numeroPadron || '-') : '-',
          esTercero ? 'TERCERO (CARTA PODER)' : 'TITULAR',
          r.codigoVerificacionTercero || '-',
          r.dni,
          r.cip,
          r.nombreCompleto,
          r.capitulo,
          r.condicionColegiado,
          terceroResumen,
          docsResumen,
          r.localNombre || '-',
          fh.fecha,
          fh.hora,
          r.estado,
          r.entregadoPorNombre,
          this.formatItemsResumen(r),
          r.huellaRegistrada ? `REGISTRADA (${r.huellaDispositivo || 'SecuGen'})` : 'NO',
          r.firmaRegistrada ? 'REGISTRADA' : 'NO',
          r.observaciones || '',
        ]
          .map(escapeCsvCell)
          .join(','),
      );
    }

    lines.push('');
    lines.push(
      [
        'RESUMEN GENERAL',
        `Registros: ${reporte.totales.totalRegistros}`,
        `Entregados: ${reporte.totales.totalEntregados}`,
        `Anulados: ${reporte.totales.totalAnulados}`,
        `Ordinarios: ${reporte.totales.totalOrdinarios}`,
        `Vitalicios: ${reporte.totales.totalVitalicios}`,
      ]
        .map(escapeCsvCell)
        .join(','),
    );

    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8');
  }

  /**
   * Exporta Excel (.xlsx) general y detallado con logo CIP Cusco y miniaturas PNG de Huella Digital.
   */
  async exportarExcel(query: ListarReporteDistintivoQueryDto, userId?: string): Promise<Buffer> {
    const reporte = await this.distintivoService.obtenerReporteEntregas(
      { ...query, page: 1 },
      { incluirImagenes: true, maxLimitOverride: 500, userId },
    );

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Sistema CIP Cusco - Módulo Distintivo';
    wb.created = new Date();

    const ws = wb.addWorksheet('Reporte Entregas');

    // Definir anchos de columna sin auto-crear fila 1 (para colocar encabezado con logo en filas 1..4)
    ws.columns = [
      { key: 'codigo', width: 13 },
      { key: 'padron', width: 14 },
      { key: 'tipoEntrega', width: 18 },
      { key: 'codigoVerif', width: 16 },
      { key: 'dni', width: 11 },
      { key: 'cip', width: 11 },
      { key: 'nombre', width: 28 },
      { key: 'capitulo', width: 24 },
      { key: 'condicion', width: 13 },
      { key: 'tercero', width: 26 },
      { key: 'documentos', width: 24 },
      { key: 'sede', width: 24 },
      { key: 'fecha', width: 13 },
      { key: 'hora', width: 11 },
      { key: 'huella', width: 14 },
      { key: 'firma', width: 18 },
      { key: 'items', width: 32 },
      { key: 'usuario', width: 20 },
      { key: 'estado', width: 13 },
      { key: 'obs', width: 24 },
      { key: 'observaciones', width: 28 },
    ];

    // Encabezado Institucional con Logo CIP Cusco (ocupa celdas A1:D4 manteniendo proporción 1600x559)
    ws.getRow(1).height = 24;
    ws.getRow(2).height = 22;
    ws.getRow(3).height = 20;
    ws.getRow(4).height = 18;
    ws.getRow(5).height = 10;

    ws.mergeCells('A1:D4');
    const logoBuf = this.cargarLogoCipBuffer();
    if (logoBuf) {
      const logoId = wb.addImage({ buffer: logoBuf as any, extension: 'png' });
      ws.addImage(logoId, {
        tl: { col: 0.25, row: 0.2 } as any,
        ext: { width: 252, height: 88 },
        editAs: 'oneCell',
      });
    }

    ws.mergeCells('E1:O1');
    ws.getCell('E1').value = 'COLEGIO DE INGENIEROS DEL PERÚ — CONSEJO DEPARTAMENTAL CUSCO';
    ws.getCell('E1').font = { bold: true, size: 13, color: { argb: 'FF8F0404' } };
    ws.getCell('E1').alignment = { vertical: 'middle', horizontal: 'left' };

    ws.mergeCells('E2:O2');
    ws.getCell('E2').value = 'REPORTE GENERAL Y DETALLADO DE ENTREGAS DE DISTINTIVO INSTITUCIONAL';
    ws.getCell('E2').font = { bold: true, size: 10.5, color: { argb: 'FF1E293B' } };
    ws.getCell('E2').alignment = { vertical: 'middle', horizontal: 'left' };

    ws.mergeCells('E3:O4');
    ws.getCell('E3').value =
      `Generado: ${new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' })}   |   Total: ${reporte.totales.totalRegistros}   |   Entregados: ${reporte.totales.totalEntregados}   |   Anulados: ${reporte.totales.totalAnulados}   |   Ordinarios: ${reporte.totales.totalOrdinarios}   |   Vitalicios: ${reporte.totales.totalVitalicios}`;
    ws.getCell('E3').font = { size: 9.5, color: { argb: 'FF64748B' } };
    ws.getCell('E3').alignment = { vertical: 'middle', horizontal: 'left', wrapText: true };

    const headerLabels = [
      'Código',
      'N° Padrón',
      'Tipo Entrega',
      'Cód. Verificación',
      'DNI',
      'N° CIP',
      'Colegiado',
      'Capítulo',
      'Condición',
      'Tercero (Carta Poder)',
      'Documentos Adjuntos',
      'Sede / Local',
      'Fecha',
      'Hora',
      'Huella Digital',
      'Firma Digital',
      'Producto Entregado',
      'Usuario Entrega',
      'Estado',
      'Observaciones',
    ];

    const headerRow = ws.getRow(6);
    headerRow.values = headerLabels;
    headerRow.height = 24;
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF8F0404' },
      };
    });

    for (let idx = 0; idx < reporte.items.length; idx++) {
      const r = reporte.items[idx];
      const fh = this.formatFechaHoraPe(r.fechaEntrega);
      const rowNum = idx + 7; // header = fila 6
      const row = ws.getRow(rowNum);
      const esTercero = r.tipoEntrega === 'TERCERO';
      const terceroTexto = esTercero
        ? `${r.terceroNombreCompleto || '-'} (DNI ${r.terceroDni || '-'})`
        : 'Titular';
      const docsTexto = esTercero
        ? [
            r.tieneCartaPoder ? 'Carta Poder' : null,
            r.tieneDniColegiado ? 'DNI Col.' : null,
            r.tieneDniTercero ? 'DNI Terc.' : null,
          ]
            .filter(Boolean)
            .join(', ')
        : '-';
      row.values = [
        r.codigo,
        r.numeroVale || '-',
        r.condicionColegiado === 'VITALICIO' ? (r.numeroPadron || '-') : '-',
        esTercero ? 'TERCERO (CARTA PODER)' : 'TITULAR',
        r.codigoVerificacionTercero || '-',
        r.dni,
        r.cip,
        r.nombreCompleto,
        r.capitulo,
        r.condicionColegiado,
        terceroTexto,
        docsTexto,
        r.localNombre || '-',
        fh.fecha,
        fh.hora,
        r.huellaRegistrada ? '' : 'Sin huella',
        r.firmaRegistrada ? '' : 'Sin firma',
        this.formatItemsResumen(r),
        r.entregadoPorNombre,
        r.estado,
        r.observaciones || '',
      ];

      row.height = 56;
      row.alignment = { vertical: 'middle', wrapText: true };

      // Columna 15 (index 14) = Huella Digital
      const huellaB64 = cleanPngBase64(r.huellaPngBase64);
      if (huellaB64) {
        const imgId = wb.addImage({ base64: huellaB64, extension: 'png' });
        ws.addImage(imgId, {
          tl: { col: 14.15, row: rowNum - 1 + 0.08 } as any,
          ext: { width: 52, height: 64 },
        });
      }

      // Columna 16 (index 15) = Firma Digital
      const firmaB64 = cleanPngBase64(r.firmaBase64);
      if (firmaB64) {
        const firmaImgId = wb.addImage({ base64: firmaB64, extension: 'png' });
        ws.addImage(firmaImgId, {
          tl: { col: 15.1, row: rowNum - 1 + 0.14 } as any,
          ext: { width: 84, height: 48 },
        });
      }
    }

    // Hoja 2: Resumen General — Dashboard Estadístico por Producto y Sede
    const wsRes = wb.addWorksheet('Resumen General');
    wsRes.getColumn(1).width = 36;
    wsRes.getColumn(2).width = 22;
    wsRes.getColumn(3).width = 18;
    wsRes.getColumn(4).width = 18;
    wsRes.getColumn(5).width = 20;
    wsRes.getColumn(6).width = 18;

    const styleHeaderRow = (row: ExcelJS.Row, colCount: number) => {
      row.height = 22;
      row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
      row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      for (let c = 1; c <= colCount; c++) {
        row.getCell(c).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FF8F0404' },
        };
      }
    };

    const styleTotalRow = (row: ExcelJS.Row, colCount: number) => {
      row.height = 20;
      row.font = { bold: true, color: { argb: 'FF1E293B' }, size: 10 };
      for (let c = 1; c <= colCount; c++) {
        const cell = row.getCell(c);
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF1F5F9' },
        };
        cell.border = {
          top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
          bottom: { style: 'double', color: { argb: 'FF8F0404' } },
        };
      }
    };

    // Título del Dashboard
    wsRes.getRow(1).height = 26;
    wsRes.mergeCells('A1:F1');
    wsRes.getCell('A1').value =
      'DASHBOARD ESTADÍSTICO DE ENTREGAS — COLEGIO DE INGENIEROS DEL PERÚ CD CUSCO';
    wsRes.getCell('A1').font = { bold: true, size: 12, color: { argb: 'FF8F0404' } };
    wsRes.getCell('A1').alignment = { vertical: 'middle', horizontal: 'left' };

    wsRes.getRow(2).height = 18;
    wsRes.mergeCells('A2:F2');
    wsRes.getCell('A2').value =
      `Corte generado: ${new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' })}  |  Registros analizados: ${reporte.items.length}`;
    wsRes.getCell('A2').font = { size: 9.5, color: { argb: 'FF64748B' } };

    // Agregaciones estadísticas sobre entregas confirmadas (ENTREGADO)
    const entregasActivas = reporte.items.filter((x) => x.estado === 'ENTREGADO');
    const porSede = new Map<
      string,
      { entregas: number; ordinarios: number; vitalicios: number; unidades: number }
    >();
    const porProducto = new Map<string, { entregas: number; unidades: number }>();
    const matrizProdSede = new Map<string, Map<string, number>>();
    const sedesSet = new Set<string>();

    for (const r of entregasActivas) {
      const sedeNombre = r.localNombre || 'Sin sede asignada';
      sedesSet.add(sedeNombre);
      const sEntry = porSede.get(sedeNombre) || {
        entregas: 0,
        ordinarios: 0,
        vitalicios: 0,
        unidades: 0,
      };
      sEntry.entregas += 1;
      if (r.condicionColegiado === 'VITALICIO') sEntry.vitalicios += 1;
      else sEntry.ordinarios += 1;

      const itemsEntregados = (r.items || []).filter((it) => it.entregado);
      for (const it of itemsEntregados) {
        const cant = Number(it.cantidad || 1);
        const prodNombre = String(it.nombreItem || 'Producto');
        sEntry.unidades += cant;

        const pEntry = porProducto.get(prodNombre) || { entregas: 0, unidades: 0 };
        pEntry.entregas += 1;
        pEntry.unidades += cant;
        porProducto.set(prodNombre, pEntry);

        let prodMap = matrizProdSede.get(prodNombre);
        if (!prodMap) {
          prodMap = new Map<string, number>();
          matrizProdSede.set(prodNombre, prodMap);
        }
        prodMap.set(sedeNombre, (prodMap.get(sedeNombre) || 0) + cant);
      }

      porSede.set(sedeNombre, sEntry);
    }

    const sedesOrdenadas = Array.from(sedesSet).sort((a, b) => a.localeCompare(b));
    const productosOrdenados = Array.from(porProducto.entries()).sort(
      (a, b) => b[1].unidades - a[1].unidades,
    );

    // Asegurar ancho suficiente para columnas dinámicas de sedes si hay varias
    for (let i = 0; i < sedesOrdenadas.length + 2; i++) {
      const col = wsRes.getColumn(i + 1);
      if (!col.width || col.width < 20) col.width = 22;
    }

    // Bloque 1: Indicadores Generales
    let curRow = 4;
    const h1 = wsRes.getRow(curRow++);
    h1.values = ['1. INDICADORES GENERALES', 'Total'];
    styleHeaderRow(h1, 2);

    const kpis: [string, number][] = [
      ['Total Registros Filtrados', reporte.totales.totalRegistros],
      ['Entregas Confirmadas (ENTREGADO)', reporte.totales.totalEntregados],
      ['Entregas Anuladas', reporte.totales.totalAnulados],
      ['Colegiados Ordinarios Entregados', reporte.totales.totalOrdinarios],
      ['Colegiados Vitalicios Entregados', reporte.totales.totalVitalicios],
    ];
    for (const [label, val] of kpis) {
      const row = wsRes.getRow(curRow++);
      row.values = [label, val];
      row.getCell(2).alignment = { horizontal: 'right' };
      row.getCell(2).font = { bold: true };
    }

    // Bloque 2: Entregas por Sede / Local
    curRow += 1;
    const h2 = wsRes.getRow(curRow++);
    h2.values = [
      '2. ENTREGAS POR SEDE / LOCAL',
      'Entregas Confirmadas',
      'Ordinarios',
      'Vitalicios',
      'Unidades Entregadas',
      '% Participación',
    ];
    styleHeaderRow(h2, 6);

    const totalEntregasActivas = entregasActivas.length || 1;
    let sumSedeEnt = 0;
    let sumSedeOrd = 0;
    let sumSedeVit = 0;
    let sumSedeUnd = 0;

    for (const sede of sedesOrdenadas) {
      const d = porSede.get(sede)!;
      sumSedeEnt += d.entregas;
      sumSedeOrd += d.ordinarios;
      sumSedeVit += d.vitalicios;
      sumSedeUnd += d.unidades;
      const pct = `${((d.entregas / totalEntregasActivas) * 100).toFixed(1)}%`;
      const row = wsRes.getRow(curRow++);
      row.values = [sede, d.entregas, d.ordinarios, d.vitalicios, d.unidades, pct];
      for (let c = 2; c <= 6; c++) row.getCell(c).alignment = { horizontal: 'right' };
    }
    const totSedeRow = wsRes.getRow(curRow++);
    totSedeRow.values = [
      'TOTAL POR SEDES',
      sumSedeEnt,
      sumSedeOrd,
      sumSedeVit,
      sumSedeUnd,
      entregasActivas.length > 0 ? '100.0%' : '0.0%',
    ];
    for (let c = 2; c <= 6; c++) totSedeRow.getCell(c).alignment = { horizontal: 'right' };
    styleTotalRow(totSedeRow, 6);

    // Bloque 3: Cantidad Entregada por Producto
    curRow += 1;
    const h3 = wsRes.getRow(curRow++);
    h3.values = [
      '3. ENTREGAS POR PRODUCTO',
      'Colegiados que Recibieron',
      'Cantidad Total Entregada',
      '% del Total Unidades',
    ];
    styleHeaderRow(h3, 4);

    const totalUnidadesProductos =
      productosOrdenados.reduce((acc, [, v]) => acc + v.unidades, 0) || 1;
    let sumProdUnd = 0;

    for (const [prodNombre, d] of productosOrdenados) {
      sumProdUnd += d.unidades;
      const pct = `${((d.unidades / totalUnidadesProductos) * 100).toFixed(1)}%`;
      const row = wsRes.getRow(curRow++);
      row.values = [prodNombre, d.entregas, d.unidades, pct];
      for (let c = 2; c <= 4; c++) row.getCell(c).alignment = { horizontal: 'right' };
    }
    const totProdRow = wsRes.getRow(curRow++);
    totProdRow.values = [
      'TOTAL UNIDADES ENTREGADAS',
      entregasActivas.length,
      sumProdUnd,
      productosOrdenados.length > 0 ? '100.0%' : '0.0%',
    ];
    for (let c = 2; c <= 4; c++) totProdRow.getCell(c).alignment = { horizontal: 'right' };
    styleTotalRow(totProdRow, 4);

    // Bloque 4: Matriz Cruzada (Producto x Sede)
    if (sedesOrdenadas.length > 0 && productosOrdenados.length > 0) {
      curRow += 1;
      const colCountMatriz = sedesOrdenadas.length + 2;
      const h4 = wsRes.getRow(curRow++);
      h4.values = ['4. PRODUCTO POR SEDE (UNIDADES)', ...sedesOrdenadas, 'TOTAL PRODUCTO'];
      styleHeaderRow(h4, colCountMatriz);

      const totalesPorSedeCol = new Array<number>(sedesOrdenadas.length).fill(0);
      let granTotal = 0;

      for (const [prodNombre] of productosOrdenados) {
        const prodMap = matrizProdSede.get(prodNombre) || new Map<string, number>();
        let rowTotal = 0;
        const vals: (string | number)[] = [prodNombre];
        sedesOrdenadas.forEach((sede, sIdx) => {
          const cant = prodMap.get(sede) || 0;
          totalesPorSedeCol[sIdx] += cant;
          rowTotal += cant;
          vals.push(cant);
        });
        granTotal += rowTotal;
        vals.push(rowTotal);

        const row = wsRes.getRow(curRow++);
        row.values = vals;
        for (let c = 2; c <= colCountMatriz; c++) {
          row.getCell(c).alignment = { horizontal: 'right' };
        }
        row.getCell(colCountMatriz).font = { bold: true };
      }

      const totMatRow = wsRes.getRow(curRow++);
      totMatRow.values = ['TOTAL GENERAL POR SEDE', ...totalesPorSedeCol, granTotal];
      for (let c = 2; c <= colCountMatriz; c++) {
        totMatRow.getCell(c).alignment = { horizontal: 'right' };
      }
      styleTotalRow(totMatRow, colCountMatriz);
    }

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  /**
   * Exporta PDF (A4 Horizontal) general y detallado con encabezado con logo-cip.png,
   * fecha y hora separadas, sin columnas de firma ni notificaciones correo/WhatsApp.
   */
  async exportarPdf(query: ListarReporteDistintivoQueryDto, userId?: string): Promise<Buffer> {
    const reporte = await this.distintivoService.obtenerReporteEntregas(
      { ...query, page: 1 },
      { incluirImagenes: true, maxLimitOverride: 300, userId },
    );

    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const logoBytes = this.cargarLogoCipBuffer();
    let logoImg: any = null;
    if (logoBytes) {
      try {
        logoImg = await pdfDoc.embedPng(logoBytes);
      } catch {}
    }

    const pageW = 841.89;
    const pageH = 595.28;
    const marginX = 22;
    const marginBottom = 30;

    const colorPrimary = rgb(0.561, 0.016, 0.016); // #8f0404
    const colorText = rgb(0.118, 0.161, 0.231);
    const colorSec = rgb(0.392, 0.455, 0.545);
    const colorBorder = rgb(0.886, 0.91, 0.941);
    const colorRowAlt = rgb(0.973, 0.98, 0.988);

    // Suma = 797pt (841.89 - 44 margin)
    const cols = [
      { label: 'Codigo / Padron', width: 68 },
      { label: 'DNI / CIP', width: 54 },
      { label: 'Colegiado / Capitulo', width: 134 },
      { label: 'Sede / Condicion', width: 84 },
      { label: 'Fecha', width: 52 },
      { label: 'Hora', width: 44 },
      { label: 'Huella', width: 44 },
      { label: 'Firma', width: 52 },
      { label: 'Distintivo Entregado', width: 119 },
      { label: 'Usuario / Estado', width: 72 },
      { label: 'Observaciones', width: 74 },
    ];

    let page = pdfDoc.addPage([pageW, pageH]);
    let pageNum = 1;
    let cursorY = pageH - 28;

    const drawFooter = () => {
      page.drawLine({
        start: { x: marginX, y: 24 },
        end: { x: pageW - marginX, y: 24 },
        thickness: 0.5,
        color: colorBorder,
      });
      page.drawText(
        `CIP Consejo Departamental Cusco — Reporte Ejecutivo de Entregas de Distintivo  |  Pag. ${pageNum}`,
        { x: marginX, y: 13, size: 7.2, font: fontRegular, color: colorSec },
      );
    };

    const drawHeader = (isFirst: boolean) => {
      // Barra superior institucional
      page.drawRectangle({
        x: 0,
        y: pageH - 8,
        width: pageW,
        height: 8,
        color: colorPrimary,
      });

      let textStartX = marginX;
      if (logoImg) {
        const logoH = 38;
        const scale = logoH / logoImg.height;
        const logoW = logoImg.width * scale;
        page.drawImage(logoImg, {
          x: marginX,
          y: pageH - 14 - logoH,
          width: logoW,
          height: logoH,
        });
        textStartX = marginX + logoW + 10;
      }

      page.drawText('COLEGIO DE INGENIEROS DEL PERU - CONSEJO DEPARTAMENTAL CUSCO', {
        x: textStartX,
        y: pageH - 27,
        size: 10.5,
        font: fontBold,
        color: colorPrimary,
      });
      page.drawText('REPORTE GENERAL Y DETALLADO DE ENTREGAS DE DISTINTIVO INSTITUCIONAL', {
        x: textStartX,
        y: pageH - 42,
        size: 8.5,
        font: fontBold,
        color: colorText,
      });

      const metaRight = `Generado: ${new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' })} | Pag. ${pageNum}`;
      const mrW = fontRegular.widthOfTextAtSize(metaRight, 7.6);
      page.drawText(metaRight, {
        x: pageW - marginX - mrW,
        y: pageH - 27,
        size: 7.6,
        font: fontRegular,
        color: colorSec,
      });

      page.drawLine({
        start: { x: marginX, y: pageH - 56 },
        end: { x: pageW - marginX, y: pageH - 56 },
        thickness: 1.2,
        color: colorPrimary,
      });

      cursorY = pageH - 66;

      if (isFirst) {
        // Resumen ejecutivo para jefatura: KPIs + desglose por Sede
        const entregasActivas = reporte.items.filter((x) => x.estado === 'ENTREGADO');
        const sedesMap = new Map<string, number>();
        for (const r of entregasActivas) {
          const sede = r.localNombre || 'Sin sede';
          sedesMap.set(sede, (sedesMap.get(sede) || 0) + 1);
        }
        const sedesResumen = Array.from(sedesMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([s, n]) => `${s}: ${n}`)
          .join('  |  ');

        const boxH = sedesResumen ? 34 : 22;
        page.drawRectangle({
          x: marginX,
          y: cursorY - boxH,
          width: pageW - marginX * 2,
          height: boxH,
          color: colorRowAlt,
          borderColor: colorBorder,
          borderWidth: 0.6,
        });
        const resumen = sanitizePdfText(
          `RESUMEN GENERAL  |  Total: ${reporte.totales.totalRegistros}  |  Entregados: ${reporte.totales.totalEntregados}  |  Anulados: ${reporte.totales.totalAnulados}  |  Ordinarios: ${reporte.totales.totalOrdinarios}  |  Vitalicios: ${reporte.totales.totalVitalicios}`,
        );
        page.drawText(resumen, {
          x: marginX + 8,
          y: cursorY - 13,
          size: 8,
          font: fontBold,
          color: colorText,
        });
        if (sedesResumen) {
          page.drawText(sanitizePdfText(`ENTREGAS POR SEDE:  ${sedesResumen}`), {
            x: marginX + 8,
            y: cursorY - 26,
            size: 7.5,
            font: fontBold,
            color: colorPrimary,
          });
        }
        cursorY -= boxH + 6;
      }

      page.drawRectangle({
        x: marginX,
        y: cursorY - 16,
        width: pageW - marginX * 2,
        height: 16,
        color: colorPrimary,
      });

      let x = marginX + 3;
      for (const c of cols) {
        page.drawText(c.label, {
          x,
          y: cursorY - 11,
          size: 7.1,
          font: fontBold,
          color: rgb(1, 1, 1),
        });
        x += c.width;
      }
      cursorY -= 16;
    };

    drawHeader(true);

    if (reporte.items.length === 0) {
      page.drawText('No se encontraron entregas registradas con los filtros seleccionados.', {
        x: marginX,
        y: cursorY - 20,
        size: 9,
        font: fontRegular,
        color: colorSec,
      });
      drawFooter();
    } else {
      const lineStep = 8.8;
      for (let idx = 0; idx < reporte.items.length; idx++) {
        const r = reporte.items[idx];
        const fh = this.formatFechaHoraPe(r.fechaEntrega);

        // Precalcular todas las líneas envueltas por columna para que NINGÚN dato quede incompleto
        const col0Lines = [
          { text: r.codigo, font: fontBold, size: 6.9, color: colorPrimary },
          ...(r.numeroVale
            ? [{ text: `Vale: ${r.numeroVale}`, font: fontRegular, size: 6.4, color: colorText }]
            : []),
          ...(r.condicionColegiado === 'VITALICIO' && r.numeroPadron
            ? [{ text: `Pad: ${r.numeroPadron}`, font: fontRegular, size: 6.4, color: colorText }]
            : []),
        ];
        const col1Lines = [
          { text: r.dni, font: fontBold, size: 6.9, color: colorText },
          { text: `CIP: ${r.cip}`, font: fontRegular, size: 6.4, color: colorSec },
        ];
        const col2Lines = [
          ...this.wrapPdfText(r.nombreCompleto, cols[2].width - 6, fontBold, 6.8).map((t) => ({
            text: t, font: fontBold, size: 6.8, color: colorText,
          })),
          ...this.wrapPdfText(r.capitulo || 'Sin capitulo', cols[2].width - 6, fontRegular, 6.2).map((t) => ({
            text: t, font: fontRegular, size: 6.2, color: colorSec,
          })),
          ...(r.tipoEntrega === 'TERCERO'
            ? this.wrapPdfText(
                `TERCERO (CARTA PODER): ${r.terceroNombreCompleto || '-'} (DNI ${r.terceroDni || '-'}) | Verif: ${r.codigoVerificacionTercero || '-'}`,
                cols[2].width - 6,
                fontBold,
                6.0,
              ).map((t) => ({
                text: t, font: fontBold, size: 6.0, color: colorPrimary,
              }))
            : []),
        ];
        const col3Lines = [
          ...this.wrapPdfText(r.localNombre || 'Sin sede', cols[3].width - 6, fontBold, 6.5).map((t) => ({
            text: t, font: fontBold, size: 6.5, color: colorText,
          })),
          { text: sanitizePdfText(r.condicionColegiado), font: fontRegular, size: 6.3, color: colorSec },
        ];
        const col7Items = (r.items || [])
          .filter((it) => it.entregado)
          .flatMap((it) => {
            const label = it.codigoReferencia
              ? `- ${it.nombreItem} (${it.codigoReferencia})`
              : `- ${it.nombreItem}`;
            return this.wrapPdfText(label, cols[8].width - 6, fontRegular, 6.1).map((t) => ({
              text: t, font: fontRegular, size: 6.1, color: colorText,
            }));
          });
        const col8Lines = [
          ...this.wrapPdfText(r.entregadoPorNombre, cols[9].width - 6, fontRegular, 6.3).map((t) => ({
            text: t, font: fontRegular, size: 6.3, color: colorText,
          })),
          {
            text: sanitizePdfText(r.estado),
            font: fontBold,
            size: 6.3,
            color: r.estado === 'ENTREGADO' ? rgb(0.086, 0.639, 0.29) : colorPrimary,
          },
        ];
        const col9Lines = this.wrapPdfText(r.observaciones || '-', cols[10].width - 6, fontRegular, 6.1).map((t) => ({
          text: t, font: fontRegular, size: 6.1, color: colorSec,
        }));

        const maxLines = Math.max(
          col0Lines.length,
          col1Lines.length,
          col2Lines.length,
          col3Lines.length,
          col7Items.length,
          col8Lines.length,
          col9Lines.length,
          3,
        );
        const rowH = Math.max(44, maxLines * lineStep + 10);

        if (cursorY - rowH < marginBottom) {
          drawFooter();
          page = pdfDoc.addPage([pageW, pageH]);
          pageNum += 1;
          drawHeader(false);
        }

        if (idx % 2 === 1) {
          page.drawRectangle({
            x: marginX,
            y: cursorY - rowH,
            width: pageW - marginX * 2,
            height: rowH,
            color: colorRowAlt,
          });
        }

        const drawLines = (
          linesArr: { text: string; font: any; size: number; color: any }[],
          colX: number,
        ) => {
          let ly = cursorY - 12;
          for (const ln of linesArr) {
            page.drawText(sanitizePdfText(ln.text), {
              x: colX,
              y: ly,
              size: ln.size,
              font: ln.font,
              color: ln.color,
            });
            ly -= lineStep;
          }
        };

        let x = marginX + 3;
        drawLines(col0Lines, x);
        x += cols[0].width;

        drawLines(col1Lines, x);
        x += cols[1].width;

        drawLines(col2Lines, x);
        x += cols[2].width;

        drawLines(col3Lines, x);
        x += cols[3].width;

        // Col 4: Fecha (separada)
        page.drawText(fh.fecha, { x, y: cursorY - 12, size: 6.8, font: fontBold, color: colorText });
        x += cols[4].width;

        // Col 5: Hora (separada)
        page.drawText(fh.hora, { x, y: cursorY - 12, size: 6.8, font: fontRegular, color: colorText });
        x += cols[5].width;

        // Col 6: Miniatura Huella Digital
        const maxImgH = Math.min(36, rowH - 6);
        const huellaB64 = cleanPngBase64(r.huellaPngBase64);
        if (huellaB64) {
          try {
            const img = await pdfDoc.embedPng(Buffer.from(huellaB64, 'base64'));
            const dims = img.scaleToFit(34, maxImgH);
            page.drawImage(img, {
              x: x + 4,
              y: cursorY - rowH + (rowH - dims.height) / 2,
              width: dims.width,
              height: dims.height,
            });
          } catch {
            page.drawText('Registrada', { x, y: cursorY - rowH / 2 - 2, size: 6.2, font: fontRegular, color: colorSec });
          }
        } else {
          page.drawText('Sin huella', { x, y: cursorY - rowH / 2 - 2, size: 6.2, font: fontRegular, color: colorSec });
        }
        x += cols[6].width;

        // Separador visual entre Huella y Firma
        page.drawLine({
          start: { x: x - 1, y: cursorY - rowH + 4 },
          end: { x: x - 1, y: cursorY - 4 },
          thickness: 0.4,
          color: colorBorder,
        });

        // Col 7: Miniatura Firma Digital (misma altura que Huella)
        const firmaB64 = cleanPngBase64(r.firmaBase64);
        if (firmaB64) {
          try {
            const imgFirma = await pdfDoc.embedPng(Buffer.from(firmaB64, 'base64'));
            const dimsFirma = imgFirma.scaleToFit(44, maxImgH);
            page.drawImage(imgFirma, {
              x: x + 4,
              y: cursorY - rowH + (rowH - dimsFirma.height) / 2,
              width: dimsFirma.width,
              height: dimsFirma.height,
            });
          } catch {
            page.drawText('Registrada', { x: x + 3, y: cursorY - rowH / 2 - 2, size: 6.2, font: fontRegular, color: colorSec });
          }
        } else {
          page.drawText('Sin firma', { x: x + 3, y: cursorY - rowH / 2 - 2, size: 6.2, font: fontRegular, color: colorSec });
        }
        x += cols[7].width;

        // Col 8: Distintivo Entregado (completo sin truncar)
        drawLines(col7Items, x);
        x += cols[8].width;

        // Col 9: Usuario / Estado
        drawLines(col8Lines, x);
        x += cols[9].width;

        // Col 10: Observaciones (completo sin truncar)
        drawLines(col9Lines, x);

        page.drawLine({
          start: { x: marginX, y: cursorY - rowH },
          end: { x: pageW - marginX, y: cursorY - rowH },
          thickness: 0.4,
          color: colorBorder,
        });

        cursorY -= rowH;
      }
      drawFooter();
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }

  private cargarLogoCipJpegBuffer(): Buffer | null {
    const candidatos = [
      path.resolve(process.cwd(), '..', 'frontend', 'public', 'logo-cip.jpeg'),
      path.resolve(process.cwd(), 'frontend', 'public', 'logo-cip.jpeg'),
      path.resolve(process.cwd(), 'assets', 'logo-cip.jpeg'),
      path.resolve(process.cwd(), 'backend', 'assets', 'logo-cip.jpeg'),
    ];
    for (const p of candidatos) {
      try {
        if (fs.existsSync(p)) {
          return fs.readFileSync(p);
        }
      } catch {}
    }
    return null;
  }

  private cargarLogoCipBuffer(): Buffer | null {
    const candidatos = [
      path.resolve(process.cwd(), 'assets', 'logo-cip.png'),
      path.resolve(process.cwd(), 'backend', 'assets', 'logo-cip.png'),
      path.resolve(process.cwd(), '..', 'frontend', 'public', 'logo-cip.png'),
      path.resolve(process.cwd(), 'frontend', 'public', 'logo-cip.png'),
    ];
    for (const p of candidatos) {
      try {
        if (fs.existsSync(p)) {
          return fs.readFileSync(p);
        }
      } catch {}
    }
    return null;
  }

  /**
   * Genera un PDF institucional (A4 Vertical) con el logo y colores del CIP Cusco (#8f0404)
   * mostrando el detalle de deuda del colegiado hasta el mes de noviembre.
   */
  async generarPdfDetalleDeuda(data: DetalleDeudaPdfInput): Promise<Buffer> {
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

    const pageW = 595.28; // A4 vertical
    const pageH = 841.89;
    const marginX = 44;
    const contentW = pageW - marginX * 2;
    let page = pdfDoc.addPage([pageW, pageH]);

    // Paleta estricta corporativa: SOLO rojo institucional (#B30000) y escala de grises
    const colorRed = rgb(0.702, 0, 0);            // #B30000
    const colorDark = rgb(0.2, 0.2, 0.2);         // #333333
    const colorMed = rgb(0.4, 0.4, 0.4);          // #666666
    const colorLine = rgb(0.878, 0.878, 0.878);   // #E0E0E0
    const colorCallout = rgb(0.961, 0.961, 0.961); // #F5F5F5
    const colorThead = rgb(0.976, 0.976, 0.976);   // #F9F9F9

    const esElegible = Boolean(data.elegible);
    const tieneDeuda =
      !esElegible &&
      (data.mesesAdeudados > 0 ||
        data.montoAdeudado > 0 ||
        data.condicionDetectada === 'DEUDA_ORDINARIO' ||
        data.condicionDetectada === 'FRACCIONAMIENTO');

    const drawFooter = (targetPage: any) => {
      targetPage.drawLine({
        start: { x: marginX, y: 46 },
        end: { x: pageW - marginX, y: 46 },
        thickness: 0.75,
        color: colorLine,
      });
      targetPage.drawText(
        'Colegio de Ingenieros del Peru - Consejo Departamental Cusco | Documento oficial de validacion',
        { x: marginX, y: 33, size: 7.5, font: fontRegular, color: colorMed },
      );
    };

    const ensureSpace = (neededH: number) => {
      if (cursorY - neededH < 64) {
        drawFooter(page);
        page = pdfDoc.addPage([pageW, pageH]);
        page.drawRectangle({
          x: 0,
          y: pageH - 3,
          width: pageW,
          height: 3,
          color: colorRed,
        });
        cursorY = pageH - 36;
      }
    };

    // [1. CABECERA - HEADER] Línea superior muy fina (3px) en #B30000
    page.drawRectangle({
      x: 0,
      y: pageH - 3,
      width: pageW,
      height: 3,
      color: colorRed,
    });

    let headerTextX = marginX;
    const logoBytes = this.cargarLogoCipBuffer();
    if (logoBytes) {
      try {
        const logoImg = await pdfDoc.embedPng(logoBytes);
        const logoMaxH = 36;
        const scale = logoMaxH / logoImg.height;
        const logoW = logoImg.width * scale;
        page.drawImage(logoImg, {
          x: marginX,
          y: pageH - 22 - logoMaxH,
          width: logoW,
          height: logoMaxH,
        });
        headerTextX = marginX + logoW + 10;
      } catch {}
    }

    const leftTitle = 'COLEGIO DE INGENIEROS DEL PERU';
    const tituloDoc = tieneDeuda ? 'REPORTE DE VALIDACION Y DEUDA' : 'REPORTE DE VALIDACION';
    let leftSize = 9.5;
    let rightSize = 10;
    const minGap = 16;
    while (
      leftSize > 7.5 &&
      headerTextX +
        fontBold.widthOfTextAtSize(leftTitle, leftSize) +
        minGap +
        fontBold.widthOfTextAtSize(tituloDoc, rightSize) >
        pageW - marginX
    ) {
      leftSize -= 0.5;
      rightSize -= 0.5;
    }

    page.drawText(leftTitle, {
      x: headerTextX,
      y: pageH - 35,
      size: leftSize,
      font: fontBold,
      color: colorDark,
    });
    page.drawText('Consejo Departamental Cusco', {
      x: headerTextX,
      y: pageH - 48,
      size: 8.6,
      font: fontRegular,
      color: colorMed,
    });

    const tituloDocW = fontBold.widthOfTextAtSize(tituloDoc, rightSize);
    page.drawText(tituloDoc, {
      x: pageW - marginX - tituloDocW,
      y: pageH - 35,
      size: rightSize,
      font: fontBold,
      color: colorRed,
    });
    const subDoc = 'Distintivo Institucional CIP Cusco';
    const subDocW = fontRegular.widthOfTextAtSize(subDoc, 8.4);
    page.drawText(subDoc, {
      x: pageW - marginX - subDocW,
      y: pageH - 48,
      size: 8.4,
      font: fontRegular,
      color: colorMed,
    });

    let cursorY = pageH - 78;
    page.drawLine({
      start: { x: marginX, y: cursorY },
      end: { x: pageW - marginX, y: cursorY },
      thickness: 0.8,
      color: colorLine,
    });

    cursorY -= 15;
    const fechaGen = new Date().toLocaleString('es-PE', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
    page.drawText(`Referencia: VAL-${String(data.validacionId).padStart(6, '0')}`, {
      x: marginX,
      y: cursorY,
      size: 8.5,
      font: fontRegular,
      color: colorMed,
    });
    const fechaText = `Emitido: ${fechaGen}`;
    const fechaWidth = fontRegular.widthOfTextAtSize(fechaText, 8.5);
    page.drawText(fechaText, {
      x: pageW - marginX - fechaWidth,
      y: cursorY,
      size: 8.5,
      font: fontRegular,
      color: colorMed,
    });

    const fmtFecha = (iso: string | null | undefined) => {
      if (!iso) return 'Sin registro';
      const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
    };

    // [2. SECCIÓN: DATOS DEL COLEGIADO] — Grid 2 columnas limpio sin cajas
    cursorY -= 24;
    page.drawText('DATOS DEL COLEGIADO', {
      x: marginX,
      y: cursorY,
      size: 10,
      font: fontBold,
      color: colorRed,
    });
    cursorY -= 8;
    page.drawLine({
      start: { x: marginX, y: cursorY },
      end: { x: pageW - marginX, y: cursorY },
      thickness: 0.8,
      color: colorLine,
    });

    const gridCol1X = marginX;
    const gridCol2X = marginX + contentW / 2 + 12;
    const drawGridRow = (
      l1: string,
      v1: string,
      l2: string,
      v2: string,
      bold1 = false,
      bold2 = false,
    ) => {
      const rowH = 34;
      ensureSpace(rowH);
      const yLabel = cursorY - 12;
      const yVal = cursorY - 25;
      page.drawText(l1, { x: gridCol1X, y: yLabel, size: 8, font: fontRegular, color: colorMed });
      page.drawText(truncatePdfText(v1 || '-', 38), {
        x: gridCol1X,
        y: yVal,
        size: 10,
        font: bold1 ? fontBold : fontRegular,
        color: colorDark,
      });
      page.drawText(l2, { x: gridCol2X, y: yLabel, size: 8, font: fontRegular, color: colorMed });
      page.drawText(truncatePdfText(v2 || '-', 34), {
        x: gridCol2X,
        y: yVal,
        size: 10,
        font: bold2 ? fontBold : fontRegular,
        color: colorDark,
      });
      cursorY -= rowH;
      page.drawLine({
        start: { x: marginX, y: cursorY },
        end: { x: pageW - marginX, y: cursorY },
        thickness: 0.7,
        color: colorLine,
      });
    };

    const esFallecidoPdf = Boolean(data.fallecido?.activo || data.condicionDetectada === 'FALLECIDO');
    const esVitalicioPdf = String(data.tipoAsociado || '').toUpperCase() === 'VITALICIO';

    drawGridRow('NOMBRE COMPLETO', data.nombreCompleto, 'N° CIP', data.cip, true, true);
    drawGridRow('DNI', data.dni || '-', 'CONDICION / ESTADO', `${data.tipoAsociado} (${data.estadoColegiado})`);
    drawGridRow('CAPITULO', data.capitulo || 'No registrado', 'INCORPORACION', fmtFecha(data.fechaIngreso));
    drawGridRow(
      esFallecidoPdf ? 'FECHA DE FALLECIMIENTO' : 'ULTIMO PAGO',
      esFallecidoPdf ? fmtFecha(data.fallecido?.fechaDefuncion) : fmtFecha(data.fechaUltimoPago),
      esFallecidoPdf || esVitalicioPdf ? '' : 'HABILITADO HASTA',
      esFallecidoPdf || esVitalicioPdf ? '' : fmtFecha(data.fechaHabilitado),
    );
    drawGridRow('CORREO REGISTRADO', data.email || 'No registrado', 'CELULAR REGISTRADO', data.celular || 'No registrado');

    // [3. SECCIÓN: RESULTADO DE VALIDACIÓN] — Solo para casos bloqueados (no mostrar "ELEGIBLE" redundante)
    cursorY -= 18;
    if (!esElegible) {
      const motivoTexto =
        data.motivoBloqueo || 'Presenta restriccion para la entrega del distintivo.';
      const motivoLines = this.wrapPdfText(motivoTexto, contentW - 28, fontRegular, 9.2);
      const calloutH = 38 + Math.max(1, motivoLines.length) * 13;
      ensureSpace(calloutH + 14);

      page.drawRectangle({
        x: marginX,
        y: cursorY - calloutH,
        width: contentW,
        height: calloutH,
        color: colorCallout,
      });
      page.drawRectangle({
        x: marginX,
        y: cursorY - calloutH,
        width: 4,
        height: calloutH,
        color: colorRed,
      });

      const prefixRes = 'RESULTADO DE VALIDACION: ';
      const statusWord = 'BLOQUEADO';
      const condSuffix = String(data.condicionDetectada || 'RESTRICCION').trim();
      const rx = marginX + 14;
      const ry = cursorY - 18;
      page.drawText(prefixRes, { x: rx, y: ry, size: 9.5, font: fontBold, color: colorDark });
      const w1 = fontBold.widthOfTextAtSize(prefixRes, 9.5);
      page.drawText(statusWord, { x: rx + w1 + 4, y: ry, size: 9.5, font: fontBold, color: colorRed });
      const w2 = fontBold.widthOfTextAtSize(statusWord, 9.5);
      page.drawText(condSuffix, { x: rx + w1 + 4 + w2 + 10, y: ry, size: 9.5, font: fontBold, color: colorDark });

      let estadoLineY = cursorY - 34;
      for (const ln of motivoLines) {
        page.drawText(ln, { x: rx, y: estadoLineY, size: 9.2, font: fontRegular, color: colorMed });
        estadoLineY -= 13;
      }

      cursorY -= calloutH + 18;
    }

    const drawItemsEnColumnas = (titulo: string, rawItems: string[]) => {
      const items = rawItems.map((s) => s.trim()).filter(Boolean);
      if (items.length === 0) return;

      const colW = contentW / 2;
      const rowsCount = Math.ceil(items.length / 2);
      const blockH = 22 + rowsCount * 20 + 10;
      ensureSpace(blockH);

      page.drawRectangle({ x: marginX, y: cursorY - 20, width: contentW, height: 20, color: colorThead });
      page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      page.drawLine({ start: { x: marginX, y: cursorY - 20 }, end: { x: pageW - marginX, y: cursorY - 20 }, thickness: 0.7, color: colorLine });
      page.drawText(titulo, { x: marginX + 8, y: cursorY - 13, size: 7.8, font: fontBold, color: colorMed });
      cursorY -= 20;

      for (let i = 0; i < items.length; i += 2) {
        const leftTxt = `${i + 1}. ${items[i]}`;
        const rightTxt = items[i + 1] ? `${i + 2}. ${items[i + 1]}` : '';
        page.drawText(truncatePdfText(leftTxt, 44), {
          x: marginX + 8,
          y: cursorY - 13,
          size: 8.5,
          font: fontRegular,
          color: colorDark,
        });
        if (rightTxt) {
          page.drawText(truncatePdfText(rightTxt, 44), {
            x: marginX + colW + 8,
            y: cursorY - 13,
            size: 8.5,
            font: fontRegular,
            color: colorDark,
          });
        }
        cursorY -= 20;
        page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.6, color: colorLine });
      }
      cursorY -= 12;
    };

    // [4. SECCIÓN: DETALLE DE ENTREGA PREVIA / DEUDA / FRACCIONAMIENTO]
    if (data.entregaPrevia?.existe) {
      const fhEnt = data.entregaPrevia.fechaEntrega
        ? this.formatFechaHoraPe(data.entregaPrevia.fechaEntrega)
        : { fecha: '-', hora: '-' };
      const esTerceroPrevio = data.entregaPrevia.tipoEntrega === 'TERCERO';
      const receptorTexto = esTerceroPrevio
        ? `Receptor (Tercero con Carta Poder): ${data.entregaPrevia.terceroNombreCompleto || '-'} (DNI ${data.entregaPrevia.terceroDni || '-'})`
        : `Receptor (Titular): ${data.nombreCompleto}`;
      const distintivoDesc =
        data.entregaPrevia.itemsResumen ||
        data.entregaPrevia.comboNombre ||
        'Distintivo Institucional CIP Cusco';
      const itemsLista = distintivoDesc.split(',').map((s) => s.trim()).filter(Boolean);

      const tableH = 22 + 34 + 34 + 24;
      ensureSpace(tableH + 12);

      page.drawText('DETALLE DE ENTREGA PREVIA', {
        x: marginX,
        y: cursorY,
        size: 10,
        font: fontBold,
        color: colorRed,
      });
      cursorY -= 10;

      const tColW = contentW / 3;
      const tCol1 = marginX + 8;
      const tCol2 = marginX + tColW + 8;
      const tCol3 = marginX + tColW * 2 + 8;

      page.drawRectangle({
        x: marginX,
        y: cursorY - 22,
        width: contentW,
        height: 22,
        color: colorThead,
      });
      page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      page.drawLine({ start: { x: marginX, y: cursorY - 22 }, end: { x: pageW - marginX, y: cursorY - 22 }, thickness: 0.7, color: colorLine });

      page.drawText('CODIGO / REFERENCIA', { x: tCol1, y: cursorY - 14, size: 7.8, font: fontBold, color: colorMed });
      page.drawText('FECHA Y HORA / SEDE', { x: tCol2, y: cursorY - 14, size: 7.8, font: fontBold, color: colorMed });
      page.drawText('OPERADOR / PADRON', { x: tCol3, y: cursorY - 14, size: 7.8, font: fontBold, color: colorMed });
      cursorY -= 22;

      const drawTableRow = (h1: string, v1: string, h2: string, v2: string, h3: string, v3: string) => {
        const rh = 34;
        page.drawText(h1, { x: tCol1, y: cursorY - 12, size: 7.5, font: fontRegular, color: colorMed });
        page.drawText(truncatePdfText(v1, 26), { x: tCol1, y: cursorY - 25, size: 9, font: fontBold, color: colorDark });
        page.drawText(h2, { x: tCol2, y: cursorY - 12, size: 7.5, font: fontRegular, color: colorMed });
        page.drawText(truncatePdfText(v2, 26), { x: tCol2, y: cursorY - 25, size: 9, font: fontRegular, color: colorDark });
        page.drawText(h3, { x: tCol3, y: cursorY - 12, size: 7.5, font: fontRegular, color: colorMed });
        page.drawText(truncatePdfText(v3, 26), { x: tCol3, y: cursorY - 25, size: 9, font: fontRegular, color: colorDark });
        cursorY -= rh;
        page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      };

      drawTableRow(
        'CODIGO DE ENTREGA',
        data.entregaPrevia.codigo || '-',
        'FECHA Y HORA',
        `${fhEnt.fecha} ${fhEnt.hora}`,
        'SEDE',
        data.entregaPrevia.localNombre || 'No registrada',
      );
      drawTableRow(
        'RECIBIDO POR',
        esTerceroPrevio ? 'Tercero (Carta Poder)' : 'Titular',
        'ENTREGADO POR',
        data.entregaPrevia.entregadoPorNombre || 'Usuario del sistema',
        data.tipoAsociado === 'VITALICIO' ? 'N° VALE / PADRON' : 'N° VALE',
        data.tipoAsociado === 'VITALICIO'
          ? `${data.entregaPrevia.numeroVale ? `#${data.entregaPrevia.numeroVale}` : '-'} / ${data.entregaPrevia.numeroPadron ? `#${data.entregaPrevia.numeroPadron}` : '-'}`
          : data.entregaPrevia.numeroVale
            ? `#${data.entregaPrevia.numeroVale}`
            : '-',
      );

      cursorY -= 12;
      page.drawText(truncatePdfText(receptorTexto, 92), { x: marginX, y: cursorY, size: 8.2, font: fontItalic, color: colorMed });
      cursorY -= 12;

      drawItemsEnColumnas('ITEMS ENTREGADOS', itemsLista);
    }

    if (tieneDeuda) {
      ensureSpace(92);
      page.drawText('RESUMEN DE DEUDA HASTA NOVIEMBRE 2026', {
        x: marginX,
        y: cursorY,
        size: 10,
        font: fontBold,
        color: colorRed,
      });
      cursorY -= 10;
      page.drawRectangle({ x: marginX, y: cursorY - 22, width: contentW, height: 22, color: colorThead });
      page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      page.drawLine({ start: { x: marginX, y: cursorY - 22 }, end: { x: pageW - marginX, y: cursorY - 22 }, thickness: 0.7, color: colorLine });

      const dColW = contentW / 4;
      const dHeaders = ['ULTIMO PAGO', 'CORTE EVALUADO', 'MESES PENDIENTES', 'MONTO ESTIMADO'];
      const dVals = [
        fmtFecha(data.fechaUltimoPago),
        fmtFecha(data.fechaCorteOrdinario),
        `${data.mesesAdeudados} mes(es)`,
        `S/ ${Number(data.montoAdeudado || 0).toFixed(2)}`,
      ];
      for (let i = 0; i < 4; i++) {
        page.drawText(dHeaders[i], { x: marginX + i * dColW + 6, y: cursorY - 14, size: 7.5, font: fontBold, color: colorMed });
        page.drawText(dVals[i], {
          x: marginX + i * dColW + 6,
          y: cursorY - 38,
          size: 9.5,
          font: i >= 2 ? fontBold : fontRegular,
          color: i >= 2 ? colorRed : colorDark,
        });
      }
      cursorY -= 50;
      page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      cursorY -= 16;
    }

    if (data.fraccionamiento?.vigente || data.fraccionamiento?.activo) {
      ensureSpace(64);
      page.drawText('CONVENIO DE FRACCIONAMIENTO VIGENTE', { x: marginX, y: cursorY, size: 10, font: fontBold, color: colorRed });
      cursorY -= 14;
      const totalFracc = data.fraccionamiento.deudaAportes + data.fraccionamiento.deudaMultas;
      page.drawText(
        `Convenio #${data.fraccionamiento.idFraccionamiento ?? '-'} (${data.fraccionamiento.estado || 'VIGENTE'})  |  Cuotas: ${data.fraccionamiento.cuotasPagadas ?? 0}/${data.fraccionamiento.nroCuotas ?? 0}  |  Deuda total: S/ ${totalFracc.toFixed(2)}`,
        { x: marginX, y: cursorY, size: 9, font: fontRegular, color: colorDark },
      );
      if (data.fraccionamiento.proximaFechaPago) {
        cursorY -= 13;
        const montoProxTxt =
          data.fraccionamiento.proximoMontoPago !== null &&
          data.fraccionamiento.proximoMontoPago !== undefined
            ? ` (Monto: S/ ${Number(data.fraccionamiento.proximoMontoPago).toFixed(2)})`
            : '';
        page.drawText(
          `Proxima fecha de pago: ${fmtFecha(data.fraccionamiento.proximaFechaPago)}${montoProxTxt}`,
          { x: marginX, y: cursorY, size: 9, font: fontBold, color: colorRed },
        );
      }
      cursorY -= 10;
      page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      cursorY -= 16;
    }

    if (data.fallecido?.activo || data.condicionDetectada === 'FALLECIDO') {
      ensureSpace(60);
      page.drawText('DETALLE DE FALLECIMIENTO', { x: marginX, y: cursorY, size: 10, font: fontBold, color: colorRed });
      cursorY -= 14;
      const fecFal = fmtFecha(data.fallecido?.fechaDefuncion);
      const fuenteFal = data.fallecido?.fuente || 'Padron CIP';
      page.drawText(
        `Fecha de fallecimiento: ${fecFal}  |  Fuente: ${fuenteFal}`,
        { x: marginX, y: cursorY, size: 9.2, font: fontBold, color: colorDark },
      );
      if (data.fallecido?.observaciones) {
        cursorY -= 13;
        page.drawText(
          truncatePdfText(`Observaciones: ${data.fallecido.observaciones}`, 90),
          { x: marginX, y: cursorY, size: 8.4, font: fontRegular, color: colorMed },
        );
      }
      cursorY -= 10;
      page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      cursorY -= 16;
    }

    if (data.transferido?.activo) {
      ensureSpace(60);
      page.drawText('DETALLE DE TRANSFERENCIA DE CONSEJO', { x: marginX, y: cursorY, size: 10, font: fontBold, color: colorRed });
      cursorY -= 14;
      page.drawText(
        `Expediente: ${data.transferido.expediente || '-'}  |  ${data.transferido.departamentoOrigen || '-'} -> ${data.transferido.departamentoDestino || '-'}  |  Solicitud: ${fmtFecha(data.transferido.fechaSolicitud)}`,
        { x: marginX, y: cursorY, size: 9, font: fontRegular, color: colorDark },
      );
      cursorY -= 10;
      page.drawLine({ start: { x: marginX, y: cursorY }, end: { x: pageW - marginX, y: cursorY }, thickness: 0.7, color: colorLine });
      cursorY -= 16;
    }

    if (esElegible && data.comboAsignado) {
      ensureSpace(32);
      page.drawText(`KIT ASIGNADO: ${truncatePdfText(data.comboAsignado.nombre, 60)}`, {
        x: marginX,
        y: cursorY,
        size: 10,
        font: fontBold,
        color: colorRed,
      });
      cursorY -= 12;
      const comps =
        data.comboAsignado.componentes && data.comboAsignado.componentes.length > 0
          ? data.comboAsignado.componentes
          : ['Componentes estandar del kit'];
      drawItemsEnColumnas('COMPONENTES DEL KIT ASIGNADO', comps);
    }

    // [5. SECCIÓN: NOTAS Y REGULARIZACIÓN]
    if (Array.isArray(data.alertas) && data.alertas.length > 0) {
      const notaTexto = data.alertas
        .map((al) => `${al.titulo}: ${al.descripcion}`)
        .join(' ');
      const notaLines = this.wrapPdfText(notaTexto, contentW - 20, fontRegular, 8.2);
      const boxNotaH = 24 + notaLines.length * 11;
      ensureSpace(boxNotaH + 14);
      page.drawRectangle({
        x: marginX,
        y: cursorY - boxNotaH,
        width: contentW,
        height: boxNotaH,
        color: rgb(1, 1, 1),
        borderColor: colorLine,
        borderWidth: 1,
      });
      page.drawText('NOTA DEL SISTEMA', { x: marginX + 10, y: cursorY - 14, size: 7.8, font: fontBold, color: colorMed });
      let ny = cursorY - 26;
      for (const ln of notaLines) {
        page.drawText(ln, { x: marginX + 10, y: ny, size: 8.2, font: fontRegular, color: colorMed });
        ny -= 11;
      }
      cursorY -= boxNotaH + 16;
    }

    // Aviso / Indicaciones finales (omitir para colegiados fallecidos)
    if (!esFallecidoPdf) {
      const indH = esElegible ? 34 : 44;
      ensureSpace(indH + 16);
      page.drawRectangle({ x: marginX, y: cursorY - indH, width: 3, height: indH, color: colorMed });
      page.drawText(esElegible ? 'INDICACIONES DE ENTREGA' : 'INDICACIONES PARA REGULARIZACION', {
        x: marginX + 12,
        y: cursorY - 12,
        size: 8.8,
        font: fontBold,
        color: colorDark,
      });
      page.drawText(
        esElegible
          ? 'El colegiado se encuentra habilitado para proceder con la entrega de su distintivo institucional.'
          : 'Para regularizar su situacion y acceder a la entrega de su distintivo institucional, por favor acerquese',
        { x: marginX + 12, y: cursorY - 26, size: 8.5, font: fontRegular, color: colorDark },
      );
      if (!esElegible) {
        page.drawText('a ventanilla de Caja del CIP Consejo Departamental Cusco.', {
          x: marginX + 12,
          y: cursorY - 38,
          size: 8.2,
          font: fontRegular,
          color: colorMed,
        });
      }
    }

    drawFooter(page);

    const esSuspendidoPdf = Boolean(
      data.condicionDetectada === 'SUSPENDIDO' ||
        data.alertas?.some((al) => al.codigo === 'SUSPENDIDO'),
    );
    const esFraccionamientoPdf = Boolean(
      data.fraccionamiento?.vigente ||
        data.fraccionamiento?.activo ||
        data.condicionDetectada === 'FRACCIONAMIENTO' ||
        data.alertas?.some((al) => al.codigo?.includes('FRACCIONAMIENTO')),
    );
    const wmText =
      data.fallecido?.activo || data.condicionDetectada === 'FALLECIDO'
        ? 'FALLECIDO'
        : esSuspendidoPdf
          ? 'SUSPENDIDO'
          : esFraccionamientoPdf
            ? 'FRACCIONAMIENTO'
            : null;

    if (wmText) {
      const wmSize =
        wmText === 'FRACCIONAMIENTO' ? 54 : wmText === 'SUSPENDIDO' ? 72 : 78;
      const wmW = fontBold.widthOfTextAtSize(wmText, wmSize);
      for (const p of pdfDoc.getPages()) {
        p.drawText(wmText, {
          x: (pageW - wmW * 0.78) / 2,
          y: pageH * 0.36,
          size: wmSize,
          font: fontBold,
          color: colorRed,
          opacity: 0.18,
          rotate: degrees(38),
        });
      }
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }

  /**
   * Exporta Cuadro Estadístico de entregas por usuario en PDF A4 horizontal,
   * con tonos suaves neutros y apartados amplios para Nombre Completo, Firma y Huella Digital.
   */
  async exportarResumenUsuariosPdf(
    query: ListarReporteDistintivoQueryDto,
    userId?: string,
  ): Promise<Buffer> {
    const data = await this.distintivoService.obtenerResumenPorUsuario(query, userId);
    const items = data.items || [];
    const totales = data.totales;

    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageW = 841.89;
    const pageH = 595.28;
    const margin = 28;
    const contentW = pageW - margin * 2; // 785.89

    // Colores suaves neutros (sin colores fuertes)
    const cBgHeader = rgb(0.95, 0.96, 0.98);
    const cBgAlt = rgb(0.985, 0.988, 0.992);
    const cBorder = rgb(0.78, 0.81, 0.86);
    const cTextMain = rgb(0.14, 0.17, 0.23);
    const cTextSec = rgb(0.4, 0.45, 0.53);
    const cWhite = rgb(1, 1, 1);

    const cols = [
      { key: 'nro', label: 'N°', w: 28, align: 'center' as const },
      { key: 'usuario', label: 'Usuario / Sede', w: 148, align: 'left' as const },
      { key: 'total', label: 'Repartidos', w: 62, align: 'center' as const },
      { key: 'modalidad', label: 'Tit. / Terc.', w: 62, align: 'center' as const },
      { key: 'condicion', label: 'Ord. / Vit.', w: 62, align: 'center' as const },
      { key: 'nombreConfirm', label: 'Nombre Completo', w: 175, align: 'left' as const },
      { key: 'firma', label: 'Firma', w: 145, align: 'center' as const },
      { key: 'huella', label: 'Huella Digital', w: 103.89, align: 'center' as const },
    ];

    const fechaGen = new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' });
    const rangoTexto =
      data.filtros?.fechaDesde || data.filtros?.fechaHasta
        ? `Periodo: ${data.filtros.fechaDesde || 'Inicio'} al ${data.filtros.fechaHasta || 'Hoy'}`
        : 'Periodo: Todo el histórico';

    let page = pdfDoc.addPage([pageW, pageH]);
    let pageNum = 1;

    const drawHeader = () => {
      // Encabezado sobrio en tonos suaves
      page.drawRectangle({
        x: margin,
        y: pageH - margin - 52,
        width: contentW,
        height: 52,
        color: cBgHeader,
        borderColor: cBorder,
        borderWidth: 1,
      });

      page.drawText('COLEGIO DE INGENIEROS DEL PERÚ — CD CUSCO', {
        x: margin + 12,
        y: pageH - margin - 18,
        size: 10,
        font: fontBold,
        color: cTextMain,
      });
      page.drawText('CUADRO ESTADÍSTICO DE ENTREGAS POR USUARIO (CONFORMIDAD CON FIRMA Y HUELLA)', {
        x: margin + 12,
        y: pageH - margin - 33,
        size: 9.5,
        font: fontBold,
        color: cTextSec,
      });
      page.drawText(
        sanitizePdfText(`${rangoTexto}  |  Total Repartidos: ${totales.totalEntregados}  |  Usuarios: ${totales.totalUsuarios}`),
        {
          x: margin + 12,
          y: pageH - margin - 45,
          size: 8,
          font: fontRegular,
          color: cTextSec,
        },
      );
      page.drawText(sanitizePdfText(`Emitido: ${fechaGen} | Pág. ${pageNum}`), {
        x: pageW - margin - 170,
        y: pageH - margin - 18,
        size: 7.5,
        font: fontRegular,
        color: cTextSec,
      });

      // Cabecera de tabla
      const thY = pageH - margin - 80;
      const thH = 22;
      let cx = margin;
      for (const col of cols) {
        page.drawRectangle({
          x: cx,
          y: thY,
          width: col.w,
          height: thH,
          color: cBgHeader,
          borderColor: cBorder,
          borderWidth: 0.75,
        });
        page.drawText(col.label, {
          x: cx + 5,
          y: thY + 7,
          size: 8,
          font: fontBold,
          color: cTextMain,
        });
        cx += col.w;
      }
      return thY;
    };

    let cursorY = drawHeader();
    const rowH = 54;

    if (items.length === 0) {
      page.drawRectangle({
        x: margin,
        y: cursorY - 32,
        width: contentW,
        height: 32,
        color: cWhite,
        borderColor: cBorder,
        borderWidth: 0.75,
      });
      page.drawText('No se encontraron entregas registradas para los filtros seleccionados.', {
        x: margin + 12,
        y: cursorY - 20,
        size: 9,
        font: fontRegular,
        color: cTextSec,
      });
    } else {
      items.forEach((it, idx) => {
        if (cursorY - rowH < margin + 34) {
          page = pdfDoc.addPage([pageW, pageH]);
          pageNum += 1;
          cursorY = drawHeader();
        }
        const y = cursorY - rowH;
        const rowBg = idx % 2 === 1 ? cBgAlt : cWhite;
        let cx = margin;

        for (const col of cols) {
          page.drawRectangle({
            x: cx,
            y,
            width: col.w,
            height: rowH,
            color: rowBg,
            borderColor: cBorder,
            borderWidth: 0.75,
          });

          if (col.key === 'nro') {
            page.drawText(String(idx + 1), {
              x: cx + 9,
              y: y + rowH / 2 - 3,
              size: 8.5,
              font: fontBold,
              color: cTextSec,
            });
          } else if (col.key === 'usuario') {
            page.drawText(truncatePdfText(it.nombreCompleto, 26), {
              x: cx + 5,
              y: y + rowH - 17,
              size: 8.5,
              font: fontBold,
              color: cTextMain,
            });
            page.drawText(truncatePdfText(it.localNombre || 'Sin sede', 28), {
              x: cx + 5,
              y: y + rowH - 30,
              size: 7.5,
              font: fontRegular,
              color: cTextSec,
            });
            if (it.username) {
              page.drawText(truncatePdfText(`@${it.username}`, 26), {
                x: cx + 5,
                y: y + rowH - 42,
                size: 7,
                font: fontRegular,
                color: cTextSec,
              });
            }
          } else if (col.key === 'total') {
            page.drawText(String(it.totalEntregados), {
              x: cx + 22,
              y: y + rowH / 2 - 1,
              size: 11,
              font: fontBold,
              color: cTextMain,
            });
            if (it.totalAnulados > 0) {
              page.drawText(`Anul: ${it.totalAnulados}`, {
                x: cx + 10,
                y: y + 10,
                size: 7,
                font: fontRegular,
                color: cTextSec,
              });
            }
          } else if (col.key === 'modalidad') {
            page.drawText(`Tit: ${it.titulares}`, {
              x: cx + 8,
              y: y + rowH - 22,
              size: 8,
              font: fontRegular,
              color: cTextMain,
            });
            page.drawText(`Ter: ${it.terceros}`, {
              x: cx + 8,
              y: y + rowH - 36,
              size: 8,
              font: fontRegular,
              color: cTextSec,
            });
          } else if (col.key === 'condicion') {
            page.drawText(`Ord: ${it.ordinarios}`, {
              x: cx + 8,
              y: y + rowH - 22,
              size: 8,
              font: fontRegular,
              color: cTextMain,
            });
            page.drawText(`Vit: ${it.vitalicios}`, {
              x: cx + 8,
              y: y + rowH - 36,
              size: 8,
              font: fontRegular,
              color: cTextSec,
            });
          } else if (col.key === 'nombreConfirm') {
            page.drawText(truncatePdfText(it.nombreCompleto, 32), {
              x: cx + 6,
              y: y + rowH - 18,
              size: 8,
              font: fontRegular,
              color: cTextMain,
            });
            // Línea inferior para confirmar o escribir nombre completo en físico
            page.drawLine({
              start: { x: cx + 6, y: y + 12 },
              end: { x: cx + col.w - 6, y: y + 12 },
              thickness: 0.6,
              color: cBorder,
            });
          } else if (col.key === 'firma') {
            page.drawLine({
              start: { x: cx + 10, y: y + 12 },
              end: { x: cx + col.w - 10, y: y + 12 },
              thickness: 0.6,
              color: cBorder,
            });
          } else if (col.key === 'huella') {
            page.drawRectangle({
              x: cx + 18,
              y: y + 6,
              width: col.w - 36,
              height: rowH - 12,
              color: cWhite,
              borderColor: cBorder,
              borderWidth: 0.6,
            });
          }

          cx += col.w;
        }
        cursorY = y;
      });

      // Fila de Totales
      if (cursorY - 26 < margin) {
        page = pdfDoc.addPage([pageW, pageH]);
        pageNum += 1;
        cursorY = drawHeader();
      }
      const totY = cursorY - 24;
      let cx = margin;
      for (const col of cols) {
        page.drawRectangle({
          x: cx,
          y: totY,
          width: col.w,
          height: 24,
          color: cBgHeader,
          borderColor: cBorder,
          borderWidth: 0.75,
        });
        if (col.key === 'usuario') {
          page.drawText(`TOTAL GENERAL (${totales.totalUsuarios} usuarios)`, {
            x: cx + 5,
            y: totY + 8,
            size: 8,
            font: fontBold,
            color: cTextMain,
          });
        } else if (col.key === 'total') {
          page.drawText(String(totales.totalEntregados), {
            x: cx + 22,
            y: totY + 8,
            size: 9.5,
            font: fontBold,
            color: cTextMain,
          });
        } else if (col.key === 'modalidad') {
          page.drawText(`${totales.totalTitulares} / ${totales.totalTerceros}`, {
            x: cx + 8,
            y: totY + 8,
            size: 8,
            font: fontBold,
            color: cTextMain,
          });
        } else if (col.key === 'condicion') {
          page.drawText(`${totales.totalOrdinarios} / ${totales.totalVitalicios}`, {
            x: cx + 8,
            y: totY + 8,
            size: 8,
            font: fontBold,
            color: cTextMain,
          });
        }
        cx += col.w;
      }
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }

  /**
   * Exporta el Acta / Cierre individual por usuario:
   * - Cuadro estadístico de días trabajados
   * - Detalle completo de entregas realizadas por ese usuario
   * - Apartado final de cierre para Firma Física, Huella Digital y Nombre Completo
   * Todo en tonos suaves neutros (sin colores fuertes).
   */
  async exportarCierreUsuarioPdf(
    query: ListarReporteDistintivoQueryDto,
    userId?: string,
  ): Promise<Buffer> {
    const data = await this.distintivoService.obtenerDetalleCierreUsuario(query, userId);
    const { usuario, diasTrabajados, totales, productosResumen = [] } = data;

    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const pageW = 595.28; // A4 vertical
    const pageH = 841.89;
    const margin = 28;
    const contentW = pageW - margin * 2; // 539.28

    // Paleta institucional suave: rojos suaves y grises claros (nada tosco)
    const cRojo = rgb(0.580, 0.110, 0.110); // #941C1C (texto institucional)
    const cRojoSuave = rgb(0.761, 0.259, 0.259); // #C24242 (barras y acentos suaves)
    const cRojoSoft = rgb(0.992, 0.953, 0.953); // #FDF3F3 (fondo pastel rojo)
    const cRojoBorde = rgb(0.902, 0.784, 0.784); // #E6C8C8 (borde rojo suave)
    const cGrisClaro = rgb(0.961, 0.969, 0.980); // #F5F7FA (fondo gris claro)
    const cGrisMedio = rgb(0.420, 0.482, 0.565); // #6B7B90
    const cSlateHeader = rgb(0.322, 0.380, 0.459); // #526175
    const cBgHeader = cGrisClaro;
    const cBgAlt = rgb(0.980, 0.984, 0.992); // #FAFBFE
    const cBorder = rgb(0.847, 0.875, 0.910); // #D8DFE8
    const cTextMain = rgb(0.145, 0.192, 0.259); // #253142
    const cTextSec = cGrisMedio;
    const cWhite = rgb(1, 1, 1);

    // Cargar logo oficial JPEG (frontend/public/logo-cip.jpeg) sin modificarlo
    const logoJpgBytes = this.cargarLogoCipJpegBuffer();
    let logoImg: any = null;
    if (logoJpgBytes) {
      try {
        logoImg = await pdfDoc.embedJpg(logoJpgBytes);
      } catch {}
    }

    const fechaGen = new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' });

    let page = pdfDoc.addPage([pageW, pageH]);
    let pageNum = 1;
    let cursorY = pageH - margin;

    const drawRoundedRect = (
      x: number,
      y: number,
      w: number,
      h: number,
      r: number,
      opts: { color?: any; borderColor?: any; borderWidth?: number },
    ) => {
      const rad = Math.min(r, w / 2, h / 2);
      if (rad <= 0) {
        page.drawRectangle({ x, y, width: w, height: h, ...opts });
        return;
      }
      const d = `M ${rad} 0 H ${w - rad} Q ${w} 0 ${w} ${rad} V ${h - rad} Q ${w} ${h} ${w - rad} ${h} H ${rad} Q 0 ${h} 0 ${h - rad} V ${rad} Q 0 0 ${rad} 0 Z`;
      page.drawSvgPath(d, {
        x,
        y: y + h,
        color: opts.color,
        borderColor: opts.borderColor,
        borderWidth: opts.borderWidth,
      });
    };

    const drawMainHeader = () => {
      let textStartX = margin;
      if (logoImg) {
        const logoH = 54;
        const scale = logoH / logoImg.height;
        const logoW = logoImg.width * scale;
        page.drawImage(logoImg, {
          x: margin,
          y: pageH - margin - logoH,
          width: logoW,
          height: logoH,
        });
        textStartX = margin + logoW + 12;
      }

      page.drawText('COLEGIO DE INGENIEROS DEL PERÚ — CD CUSCO', {
        x: textStartX,
        y: pageH - margin - 14,
        size: 9.5,
        font: fontBold,
        color: cRojo,
      });
      page.drawText('ACTA DE CIERRE Y RESUMEN DE ENTREGAS DE DISTINTIVO POR USUARIO', {
        x: textStartX,
        y: pageH - margin - 29,
        size: 8.5,
        font: fontBold,
        color: cTextMain,
      });
      page.drawText(
        sanitizePdfText(`Responsable: ${usuario.nombreCompleto}  |  Sede: ${usuario.localNombre}`),
        {
          x: textStartX,
          y: pageH - margin - 45,
          size: 8.2,
          font: fontBold,
          color: cTextSec,
        },
      );
      page.drawText(sanitizePdfText(`Emitido: ${fechaGen} | Pág. ${pageNum}`), {
        x: pageW - margin - 155,
        y: pageH - margin - 14,
        size: 7.2,
        font: fontRegular,
        color: cTextSec,
      });

      // Línea divisoria horizontal sutil (sin recuadro)
      page.drawRectangle({
        x: margin,
        y: pageH - margin - 60,
        width: contentW,
        height: 0.9,
        color: cRojoBorde,
      });

      return pageH - margin - 72;
    };

    const ensureSpace = (needed: number) => {
      if (cursorY - needed < margin + 18) {
        page = pdfDoc.addPage([pageW, pageH]);
        pageNum += 1;
        cursorY = drawMainHeader();
      }
    };

    cursorY = drawMainHeader();

    // 1. CUADRO ESTADÍSTICO POR DÍAS TRABAJADOS
    page.drawText('1. RESUMEN ESTADÍSTICO POR DÍA TRABAJADO', {
      x: margin,
      y: cursorY - 10,
      size: 8.5,
      font: fontBold,
      color: cTextMain,
    });
    cursorY -= 16;

    const statCols = [
      { key: 'fecha', label: 'Fecha', w: 110 },
      { key: 'total', label: 'Entregados', w: 85 },
      { key: 'titulares', label: 'Titular', w: 85 },
      { key: 'terceros', label: 'Tercero', w: 85 },
      { key: 'ordinarios', label: 'Ordinarios', w: 87 },
      { key: 'vitalicios', label: 'Vitalicios', w: 87.28 },
    ];

    const drawStatHeader = () => {
      ensureSpace(22);
      const y = cursorY - 18;
      let cx = margin;
      for (const c of statCols) {
        page.drawRectangle({
          x: cx,
          y,
          width: c.w,
          height: 18,
          color: cBgHeader,
          borderColor: cBorder,
          borderWidth: 0.7,
        });
        page.drawText(c.label, {
          x: cx + 6,
          y: y + 5.5,
          size: 7.5,
          font: fontBold,
          color: cTextMain,
        });
        cx += c.w;
      }
      cursorY = y;
    };

    drawStatHeader();

    if (diasTrabajados.length === 0) {
      ensureSpace(22);
      const y = cursorY - 20;
      page.drawRectangle({
        x: margin,
        y,
        width: contentW,
        height: 20,
        color: cWhite,
        borderColor: cBorder,
        borderWidth: 0.7,
      });
      page.drawText('Sin entregas registradas para este usuario en el periodo seleccionado.', {
        x: margin + 8,
        y: y + 6,
        size: 7.5,
        font: fontRegular,
        color: cTextSec,
      });
      cursorY = y;
    } else {
      diasTrabajados.forEach((d, idx) => {
        ensureSpace(20);
        const y = cursorY - 18;
        const bg = idx % 2 === 1 ? cBgAlt : cWhite;
        let cx = margin;
        const vals: Record<string, string> = {
          fecha: d.fecha,
          total: String(d.total),
          titulares: String(d.titulares),
          terceros: String(d.terceros),
          ordinarios: String(d.ordinarios),
          vitalicios: String(d.vitalicios),
        };
        for (const c of statCols) {
          page.drawRectangle({
            x: cx,
            y,
            width: c.w,
            height: 18,
            color: bg,
            borderColor: cBorder,
            borderWidth: 0.7,
          });
          page.drawText(vals[c.key] || '0', {
            x: cx + 6,
            y: y + 5.5,
            size: 7.8,
            font: c.key === 'total' ? fontBold : fontRegular,
            color: cTextMain,
          });
          cx += c.w;
        }
        cursorY = y;
      });

      // Fila Total Estadístico
      ensureSpace(20);
      const yTot = cursorY - 19;
      let cx = margin;
      const totVals: Record<string, string> = {
        fecha: `TOTAL (${totales.totalDias} día(s))`,
        total: String(totales.totalEntregados),
        titulares: String(totales.totalTitulares),
        terceros: String(totales.totalTerceros),
        ordinarios: String(totales.totalOrdinarios),
        vitalicios: String(totales.totalVitalicios),
      };
      for (const c of statCols) {
        page.drawRectangle({
          x: cx,
          y: yTot,
          width: c.w,
          height: 19,
          color: cBgHeader,
          borderColor: cBorder,
          borderWidth: 0.7,
        });
        page.drawText(totVals[c.key] || '0', {
          x: cx + 6,
          y: yTot + 6,
          size: 7.8,
          font: fontBold,
          color: cTextMain,
        });
        cx += c.w;
      }
      cursorY = yTot;
    }

    // 2. BLOQUE FINAL: CUADRO ESTADÍSTICO SUAVE + CONFORMIDAD FÍSICA
    cursorY -= 16;
    ensureSpace(365);

    // Barra título suave del Cuadro Estadístico de Cierre (bordes ligeramente redondeados)
    drawRoundedRect(margin, cursorY - 22, contentW, 22, 4, {
      color: cRojoSoft,
      borderColor: cRojoBorde,
      borderWidth: 0.7,
    });
    page.drawText('2. CUADRO ESTADÍSTICO DE CIERRE Y CONFORMIDAD DEL RESPONSABLE', {
      x: margin + 10,
      y: cursorY - 14.5,
      size: 8.6,
      font: fontBold,
      color: cRojo,
    });
    cursorY -= 32;

    // 2A. 5 Tarjetas KPI suaves con bordes ligeramente redondeados
    const kpiGap = 7;
    const kpiW = (contentW - kpiGap * 4) / 5;
    const kpiH = 44;
    const kpis = [
      { label: 'TOTAL REPARTIDOS', val: String(totales.totalEntregados), bg: cRojoSoft, border: cRojoBorde, accent: cRojo },
      { label: 'TITULARES', val: String(totales.totalTitulares), bg: cGrisClaro, border: cBorder, accent: cSlateHeader },
      { label: 'TERCEROS (C. PODER)', val: String(totales.totalTerceros), bg: cRojoSoft, border: cRojoBorde, accent: cRojoSuave },
      { label: 'ORDINARIOS', val: String(totales.totalOrdinarios), bg: cGrisClaro, border: cBorder, accent: cSlateHeader },
      { label: 'VITALICIOS', val: String(totales.totalVitalicios), bg: cRojoSoft, border: cRojoBorde, accent: cRojo },
    ];
    kpis.forEach((k, i) => {
      const kx = margin + i * (kpiW + kpiGap);
      const ky = cursorY - kpiH;
      drawRoundedRect(kx, ky, kpiW, kpiH, 5, {
        color: k.bg,
        borderColor: k.border,
        borderWidth: 0.7,
      });
      page.drawText(k.label, {
        x: kx + 7,
        y: ky + kpiH - 14,
        size: 6.1,
        font: fontBold,
        color: k.accent,
      });
      page.drawText(k.val, {
        x: kx + 7,
        y: ky + 10,
        size: 13.5,
        font: fontBold,
        color: cTextMain,
      });
    });
    cursorY -= kpiH + 14;

    // 2B. Productos entregados consolidados
    if (productosResumen.length > 0) {
      cursorY -= 6;
      const prodRowH = 15;
      const prodNeeded = 20 + prodRowH * (productosResumen.length + 1);
      ensureSpace(prodNeeded + 140);

      page.drawText('PRODUCTOS ENTREGADOS EN ESTE CIERRE', {
        x: margin + 2,
        y: cursorY,
        size: 7.5,
        font: fontBold,
        color: cSlateHeader,
      });
      cursorY -= 10;

      const prodNameW = contentW - 85;
      const prodCantW = 85;
      // Encabezado compacto
      drawRoundedRect(margin, cursorY - prodRowH, contentW, prodRowH, 3, {
        color: cBgHeader,
        borderColor: cBorder,
        borderWidth: 0.6,
      });
      page.drawText('Producto / Concepto', {
        x: margin + 8,
        y: cursorY - 10.5,
        size: 7.1,
        font: fontBold,
        color: cSlateHeader,
      });
      page.drawText('Cant. Entregada', {
        x: margin + prodNameW + 8,
        y: cursorY - 10.5,
        size: 7.1,
        font: fontBold,
        color: cSlateHeader,
      });
      cursorY -= prodRowH;

      productosResumen.forEach((p: { nombre: string; cantidad: number }, idx: number) => {
        if (cursorY - prodRowH < margin + 24) {
          page = pdfDoc.addPage([pageW, pageH]);
          pageNum += 1;
          cursorY = drawMainHeader();
        }
        const yP = cursorY - prodRowH;
        const bgP = idx % 2 === 1 ? cBgAlt : cWhite;
        page.drawRectangle({
          x: margin,
          y: yP,
          width: prodNameW,
          height: prodRowH,
          color: bgP,
          borderColor: cBorder,
          borderWidth: 0.5,
        });
        page.drawRectangle({
          x: margin + prodNameW,
          y: yP,
          width: prodCantW,
          height: prodRowH,
          color: bgP,
          borderColor: cBorder,
          borderWidth: 0.5,
        });
        page.drawText(truncatePdfText(p.nombre, 74), {
          x: margin + 8,
          y: yP + 4.5,
          size: 7.3,
          font: fontRegular,
          color: cTextMain,
        });
        page.drawText(`${p.cantidad} UND`, {
          x: margin + prodNameW + 8,
          y: yP + 4.5,
          size: 7.3,
          font: fontBold,
          color: cRojo,
        });
        cursorY = yP;
      });
    }

    cursorY -= 10;
    ensureSpace(135);
    page.drawText(
      sanitizePdfText(
        `Declaro haber entregado conforme los ${totales.totalEntregados} distintivo(s) detallados en este cierre durante ${totales.totalDias} día(s) trabajado(s).`,
      ),
      {
        x: margin + 2,
        y: cursorY,
        size: 7.6,
        font: fontRegular,
        color: cTextSec,
      },
    );
    cursorY -= 12;

    const boxH = 114;
    const boxY = cursorY - boxH;
    const boxGap = 10;
    const colLeftW = 308;
    const colRightW = contentW - colLeftW - boxGap;

    // Bloque Izquierdo/Central: Operador / Quien Entrega (Nombre, Firma Física y Huella Digital)
    drawRoundedRect(margin, boxY, colLeftW, boxH, 5, {
      color: cWhite,
      borderColor: cBorder,
      borderWidth: 0.7,
    });
    drawRoundedRect(margin, boxY + boxH - 18, colLeftW, 18, 4, {
      color: cBgHeader,
      borderColor: cBorder,
      borderWidth: 0.7,
    });
    page.drawText('OPERADOR / RESPONSABLE DE ENTREGA (FIRMA Y HUELLA)', {
      x: margin + 8,
      y: boxY + boxH - 12,
      size: 6.8,
      font: fontBold,
      color: cSlateHeader,
    });

    // Datos y línea de firma a la izquierda del bloque
    const fpW = 68;
    const fpH = 78;
    const fpX = margin + colLeftW - fpW - 10;
    const fpY = boxY + 10;
    const sigAreaW = fpX - (margin + 10) - 10;

    page.drawText(truncatePdfText(usuario.nombreCompleto, 36), {
      x: margin + 10,
      y: boxY + boxH - 32,
      size: 8.2,
      font: fontBold,
      color: cTextMain,
    });
    page.drawText('DNI / Cargo: ____________________________', {
      x: margin + 10,
      y: boxY + boxH - 46,
      size: 7.0,
      font: fontRegular,
      color: cTextSec,
    });
    page.drawLine({
      start: { x: margin + 10, y: boxY + 24 },
      end: { x: margin + 10 + sigAreaW, y: boxY + 24 },
      thickness: 0.65,
      color: cBorder,
    });
    page.drawText('Firma Física del Operador / Responsable', {
      x: margin + 10,
      y: boxY + 12,
      size: 6.8,
      font: fontRegular,
      color: cTextSec,
    });

    // Recuadro de Huella Digital junto a la firma
    drawRoundedRect(fpX, fpY, fpW, fpH, 4, {
      color: cBgAlt,
      borderColor: cBorder,
      borderWidth: 0.7,
    });
    page.drawText('Huella Digital', {
      x: fpX + 12,
      y: fpY + 6,
      size: 6.6,
      font: fontRegular,
      color: cTextSec,
    });

    // Bloque Derecho: Firma exclusiva de la Encargada
    const colRightX = margin + colLeftW + boxGap;
    drawRoundedRect(colRightX, boxY, colRightW, boxH, 5, {
      color: cWhite,
      borderColor: cBorder,
      borderWidth: 0.7,
    });
    drawRoundedRect(colRightX, boxY + boxH - 18, colRightW, 18, 4, {
      color: cRojoSoft,
      borderColor: cRojoBorde,
      borderWidth: 0.7,
    });
    page.drawText('ENCARGADA (CONFORMIDAD)', {
      x: colRightX + 8,
      y: boxY + boxH - 12,
      size: 6.8,
      font: fontBold,
      color: cRojo,
    });
    page.drawLine({
      start: { x: colRightX + 12, y: boxY + 52 },
      end: { x: colRightX + colRightW - 12, y: boxY + 52 },
      thickness: 0.65,
      color: cBorder,
    });
    page.drawText('Nombre: ________________________________', {
      x: colRightX + 10,
      y: boxY + 37,
      size: 6.9,
      font: fontRegular,
      color: cTextSec,
    });
    page.drawText('Cargo:   ________________________________', {
      x: colRightX + 10,
      y: boxY + 24,
      size: 6.9,
      font: fontRegular,
      color: cTextSec,
    });
    page.drawText('Fecha:   ____/____/________', {
      x: colRightX + 10,
      y: boxY + 11,
      size: 6.9,
      font: fontRegular,
      color: cTextSec,
    });

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }

  private async obtenerTicketsFiltradosParaReporte(
    usuarioId?: number,
    estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
    q?: string,
  ) {
    const data = await this.distintivoService.listarTicketsAdmin(usuarioId, estado);
    const term = String(q || '').trim().toLowerCase();
    const items = !term
      ? data.items
      : data.items.filter(
          (t) =>
            t.numeroTicket.toLowerCase().includes(term) ||
            t.usuarioNombre.toLowerCase().includes(term) ||
            t.usuarioUsername.toLowerCase().includes(term) ||
            (t.colegiadoNombre || '').toLowerCase().includes(term) ||
            (t.colegiadoCip || '').toLowerCase().includes(term) ||
            (t.colegiadoDni || '').toLowerCase().includes(term) ||
            (t.entregaCodigo || '').toLowerCase().includes(term),
        );
    return { items };
  }

  async exportarTicketsAdminCsv(
    usuarioId?: number,
    estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
    q?: string,
  ): Promise<Buffer> {
    const { items } = await this.obtenerTicketsFiltradosParaReporte(usuarioId, estado, q);
    const headers = [
      'N° Ticket',
      'Usuario que Registra',
      'Username',
      'Estado',
      'Colegiado',
      'CIP',
      'DNI',
      'Codigo Entrega',
      'Fecha de Uso',
    ];
    const lines: string[] = [headers.map(escapeCsvCell).join(';')];
    for (const t of items) {
      const estadoTxt =
        t.estado === 'USADO' ? 'EN USO (USADO)' : t.estado === 'BLOQUEADO' ? 'BLOQUEADO' : 'DISPONIBLE';
      lines.push(
        [
          t.numeroTicket,
          t.usuarioNombre,
          t.usuarioUsername,
          estadoTxt,
          t.colegiadoNombre || '',
          t.colegiadoCip || '',
          t.colegiadoDni || '',
          t.entregaCodigo || '',
          t.usadoAt ? new Date(t.usadoAt).toLocaleString('es-PE') : '',
        ]
          .map(escapeCsvCell)
          .join(';'),
      );
    }
    return Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf-8');
  }

  async exportarTicketsAdminExcel(
    usuarioId?: number,
    estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
    q?: string,
  ): Promise<Buffer> {
    const { items } = await this.obtenerTicketsFiltradosParaReporte(usuarioId, estado, q);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Sistema CIP Cusco';
    workbook.created = new Date();

    const ws = workbook.addWorksheet('Detalle de Tickets');
    ws.views = [{ state: 'frozen', ySplit: 4 }];

    ws.mergeCells('A1:H1');
    const titleCell = ws.getCell('A1');
    titleCell.value = 'COLEGIO DE INGENIEROS DEL PERU - CONSEJO DEPARTAMENTAL CUSCO';
    titleCell.font = { bold: true, size: 13, color: { argb: 'FF8F0404' } };
    titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(1).height = 24;

    ws.mergeCells('A2:H2');
    const subCell = ws.getCell('A2');
    subCell.value = `REPORTE DETALLADO DE TICKETS POR USUARIO • Generado: ${new Date().toLocaleString('es-PE')} • Registros: ${items.length}`;
    subCell.font = { size: 10, color: { argb: 'FF64748B' } };
    subCell.alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getRow(2).height = 18;

    ws.columns = [
      { key: 'ticket', width: 16 },
      { key: 'usuario', width: 28 },
      { key: 'estado', width: 18 },
      { key: 'colegiado', width: 34 },
      { key: 'cip', width: 14 },
      { key: 'dni', width: 14 },
      { key: 'entrega', width: 18 },
      { key: 'fechaUso', width: 22 },
    ];

    const headerRow = ws.getRow(4);
    headerRow.values = [
      'N° Ticket',
      'Usuario que Registra',
      'Estado',
      'Colegiado',
      'N° CIP',
      'DNI',
      'Entrega',
      'Fecha de Uso',
    ];
    headerRow.height = 22;
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF8F0404' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };
    });

    items.forEach((t) => {
      const estadoTxt =
        t.estado === 'USADO' ? 'EN USO (USADO)' : t.estado === 'BLOQUEADO' ? 'BLOQUEADO' : 'DISPONIBLE';
      const row = ws.addRow({
        ticket: t.numeroTicket,
        usuario: `${t.usuarioNombre} (@${t.usuarioUsername})`,
        estado: estadoTxt,
        colegiado: t.colegiadoNombre || '—',
        cip: t.colegiadoCip || '—',
        dni: t.colegiadoDni || '—',
        entrega: t.entregaCodigo || '—',
        fechaUso: t.usadoAt ? new Date(t.usadoAt).toLocaleString('es-PE') : '—',
      });
      row.eachCell((cell) => {
        cell.font = { size: 9.5, color: { argb: 'FF1E293B' } };
        cell.alignment = { vertical: 'middle' };
        cell.border = {
          bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
          right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        };
      });
    });

    const out = await workbook.xlsx.writeBuffer();
    return Buffer.from(out);
  }

  async exportarTicketsAdminPdf(
    usuarioId?: number,
    estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
    q?: string,
  ): Promise<Buffer> {
    const { items } = await this.obtenerTicketsFiltradosParaReporte(usuarioId, estado, q);
    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const pageW = 841.89; // A4 horizontal
    const pageH = 595.28;
    const margin = 28;
    const contentW = pageW - margin * 2;
    const cRojo = rgb(143 / 255, 4 / 255, 4 / 255);
    const cText = rgb(30 / 255, 41 / 255, 59 / 255);
    const cTextSec = rgb(100 / 255, 116 / 255, 139 / 255);
    const cBorder = rgb(226 / 255, 232 / 255, 240 / 255);
    const cAlt = rgb(248 / 255, 250 / 255, 252 / 255);
    const cWhite = rgb(1, 1, 1);

    const cols = [
      { label: 'N° Ticket', w: 72 },
      { label: 'Usuario que Registra', w: 165 },
      { label: 'Estado', w: 88 },
      { label: 'Colegiado', w: 205 },
      { label: 'CIP / DNI', w: 110 },
      { label: 'Entrega / Fecha', w: contentW - (72 + 165 + 88 + 205 + 110) },
    ];

    let page = pdfDoc.addPage([pageW, pageH]);
    let pageNum = 1;

    const drawHeader = () => {
      page.drawRectangle({ x: margin, y: pageH - margin - 42, width: contentW, height: 42, color: cRojo });
      page.drawText('COLEGIO DE INGENIEROS DEL PERU - CD CUSCO', {
        x: margin + 12,
        y: pageH - margin - 17,
        size: 11,
        font: fontBold,
        color: cWhite,
      });
      page.drawText(
        `REPORTE DETALLADO DE TICKETS (COLEGIADO, N° TICKET Y USUARIO)  |  Total: ${items.length}  |  Pag. ${pageNum}`,
        {
          x: margin + 12,
          y: pageH - margin - 32,
          size: 8.5,
          font: fontRegular,
          color: cWhite,
        },
      );

      let cx = margin;
      const hy = pageH - margin - 64;
      page.drawRectangle({ x: margin, y: hy, width: contentW, height: 18, color: cAlt, borderColor: cBorder, borderWidth: 0.6 });
      for (const c of cols) {
        page.drawText(c.label, { x: cx + 5, y: hy + 5, size: 7.5, font: fontBold, color: cText });
        cx += c.w;
      }
      return hy - 18;
    };

    let y = drawHeader();
    if (items.length === 0) {
      page.drawText('No se encontraron tickets con los filtros seleccionados.', {
        x: margin + 8,
        y: y + 4,
        size: 9,
        font: fontRegular,
        color: cTextSec,
      });
    } else {
      items.forEach((t, idx) => {
        if (y < margin + 22) {
          page = pdfDoc.addPage([pageW, pageH]);
          pageNum += 1;
          y = drawHeader();
        }
        if (idx % 2 === 1) {
          page.drawRectangle({ x: margin, y, width: contentW, height: 18, color: cAlt });
        }
        page.drawLine({
          start: { x: margin, y },
          end: { x: margin + contentW, y },
          thickness: 0.4,
          color: cBorder,
        });

        const estadoTxt =
          t.estado === 'USADO' ? 'EN USO' : t.estado === 'BLOQUEADO' ? 'BLOQUEADO' : 'DISPONIBLE';
        const cipDni =
          t.colegiadoCip || t.colegiadoDni
            ? `${t.colegiadoCip ? `CIP ${t.colegiadoCip}` : ''}${t.colegiadoCip && t.colegiadoDni ? ' / ' : ''}${t.colegiadoDni ? `DNI ${t.colegiadoDni}` : ''}`
            : '—';
        const entregaFecha =
          t.estado === 'USADO'
            ? `${t.entregaCodigo || 'Entregado'}${t.usadoAt ? ` • ${new Date(t.usadoAt).toLocaleDateString('es-PE')}` : ''}`
            : t.estado === 'BLOQUEADO'
              ? 'Bloqueado'
              : 'Disponible';

        const vals = [
          truncatePdfText(`#${t.numeroTicket}`, 14),
          truncatePdfText(`${t.usuarioNombre} (@${t.usuarioUsername})`, 32),
          truncatePdfText(estadoTxt, 14),
          truncatePdfText(t.colegiadoNombre || '—', 38),
          truncatePdfText(cipDni, 22),
          truncatePdfText(entregaFecha, 28),
        ];

        let cx = margin;
        cols.forEach((c, ci) => {
          page.drawText(vals[ci], {
            x: cx + 5,
            y: y + 5,
            size: 7.4,
            font: ci === 0 ? fontBold : fontRegular,
            color: ci === 0 ? cRojo : cText,
          });
          cx += c.w;
        });

        y -= 18;
      });
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }
}
