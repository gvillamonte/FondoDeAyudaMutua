import { Injectable, BadRequestException } from '@nestjs/common';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { FormatoEtiqueta } from './dto/producto.dto';

// Tablas oficiales GS1 EAN-13
const EAN13_L_CODES = [
  '0001101', '0011001', '0010011', '0111101', '0100011',
  '0110001', '0101111', '0111011', '0110111', '0001011',
];

const EAN13_G_CODES = [
  '0100111', '0110011', '0011011', '0100001', '0011101',
  '0111001', '0000101', '0010001', '0001001', '0010111',
];

const EAN13_R_CODES = [
  '1110010', '1100110', '1101100', '1000010', '1011100',
  '1001110', '1010000', '1000100', '1001000', '1110100',
];

const EAN13_PARITY = [
  'LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG',
  'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL',
];

// Tabla estándar Code 128 (patrones 0..106) para códigos alfanuméricos
const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

export interface BarcodeEncoded {
  simbologia: 'EAN13' | 'CODE128';
  modulos: string;
  codigoNormalizado: string;
}

export interface EtiquetaProductoInput {
  codigo: string;
  codigoBarras: string;
  nombre: string;
  categoriaNombre?: string;
  unidadResumen?: string;
  copias: number;
}

const MM_TO_PT = 72 / 25.4;

function escapeXml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizePdfText(text: string): string {
  // Helvetica estándar soporta WinAnsi (Latin-1); reemplazamos caracteres fuera de rango con seguridad
  return String(text || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

function truncateText(text: string, maxLen: number): string {
  const clean = sanitizePdfText(text);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trim()}…`.replace('…', '...');
}

@Injectable()
export class BarcodeService {
  /**
   * Calcula dígito verificador GS1 EAN-13 sobre los primeros 12 dígitos.
   */
  calcularDigitoEan13(base12: string): string {
    if (!/^\d{12}$/.test(base12)) {
      throw new BadRequestException('La base EAN-13 debe contener exactamente 12 dígitos numéricos.');
    }
    let suma = 0;
    for (let i = 0; i < 12; i++) {
      const digito = Number(base12[i]);
      suma += i % 2 === 0 ? digito : digito * 3;
    }
    return String((10 - (suma % 10)) % 10);
  }

  /**
   * Verifica si una cadena es un EAN-13 válido con dígito de control correcto.
   */
  esEan13Valido(codigo: string): boolean {
    if (!/^\d{13}$/.test(codigo)) return false;
    return this.calcularDigitoEan13(codigo.slice(0, 12)) === codigo[12];
  }

  /**
   * Codifica en EAN-13 (si cumple estándar GS1 de 13 dígitos) o en Code 128B (fallback alfanumérico).
   */
  codificar(codigoRaw: string): BarcodeEncoded {
    const codigo = String(codigoRaw || '').trim();
    if (!codigo) {
      throw new BadRequestException('El código de barras no puede estar vacío.');
    }

    if (this.esEan13Valido(codigo)) {
      const firstDigit = Number(codigo[0]);
      const parity = EAN13_PARITY[firstDigit];
      let bits = '101'; // Guarda izquierda
      for (let i = 0; i < 6; i++) {
        const d = Number(codigo[i + 1]);
        bits += parity[i] === 'L' ? EAN13_L_CODES[d] : EAN13_G_CODES[d];
      }
      bits += '01010'; // Guarda central
      for (let i = 0; i < 6; i++) {
        const d = Number(codigo[i + 7]);
        bits += EAN13_R_CODES[d];
      }
      bits += '101'; // Guarda derecha (95 módulos exactos)
      return { simbologia: 'EAN13', modulos: bits, codigoNormalizado: codigo };
    }

    // Fallback Code 128B (ASCII 32..126)
    const ascii = codigo.replace(/[^\x20-\x7E]/g, '');
    if (!ascii) {
      throw new BadRequestException('El código contiene caracteres no soportados para Code 128.');
    }

    const startCodeB = 104;
    const stopCode = 106;
    const values: number[] = [startCodeB];
    let checksum = startCodeB;

    for (let i = 0; i < ascii.length; i++) {
      const val = ascii.charCodeAt(i) - 32;
      values.push(val);
      checksum += val * (i + 1);
    }
    values.push(checksum % 103);
    values.push(stopCode);

    let bits = '';
    for (const val of values) {
      const pattern = CODE128_PATTERNS[val];
      for (let j = 0; j < pattern.length; j++) {
        const width = Number(pattern[j]);
        bits += (j % 2 === 0 ? '1' : '0').repeat(width);
      }
    }

    return { simbologia: 'CODE128', modulos: bits, codigoNormalizado: ascii };
  }

  /**
   * Genera SVG vectorial nítido con dimensiones explícitas (compatible con CSS global del proyecto).
   */
  generarSvg(params: {
    codigoBarras: string;
    codigoInterno?: string;
    nombre?: string;
    unidadResumen?: string;
  }): string {
    const encoded = this.codificar(params.codigoBarras);
    const modulos = encoded.modulos;
    const quietZone = 10;
    const barWidth = 2;
    const totalModules = modulos.length + quietZone * 2;
    const width = totalModules * barWidth;
    const headerHeight = params.nombre ? 24 : 8;
    const barHeight = 64;
    const guardExtra = encoded.simbologia === 'EAN13' ? 8 : 0;
    const footerHeight = 32;
    const height = headerHeight + barHeight + guardExtra + footerHeight;

    const rects: string[] = [];
    for (let i = 0; i < modulos.length; i++) {
      if (modulos[i] !== '1') continue;
      const isGuard =
        encoded.simbologia === 'EAN13' &&
        (i < 3 || (i >= 45 && i < 50) || i >= 92);
      const x = (quietZone + i) * barWidth;
      const h = isGuard ? barHeight + guardExtra : barHeight;
      rects.push(`<rect x="${x}" y="${headerHeight}" width="${barWidth}" height="${h}" fill="#0F172A"/>`);
    }

    const titulo = params.nombre ? escapeXml(params.nombre.slice(0, 38)) : '';
    const subtitulo = [params.codigoInterno, params.unidadResumen].filter(Boolean).join(' • ');

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="Código de barras ${escapeXml(encoded.codigoNormalizado)}">`,
      `<rect x="0" y="0" width="${width}" height="${height}" fill="#FFFFFF"/>`,
      titulo
        ? `<text x="${width / 2}" y="16" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#1E293B">${titulo}</text>`
        : '',
      rects.join(''),
      `<text x="${width / 2}" y="${headerHeight + barHeight + guardExtra + 14}" text-anchor="middle" font-family="monospace" font-size="12" font-weight="700" letter-spacing="1.5" fill="#0F172A">${escapeXml(encoded.codigoNormalizado)}</text>`,
      subtitulo
        ? `<text x="${width / 2}" y="${headerHeight + barHeight + guardExtra + 27}" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="9" fill="#475569">${escapeXml(subtitulo)}</text>`
        : '',
      `</svg>`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  /**
   * Genera PDF vectorial de etiquetas/stickers listo para impresora térmica (50x25, 60x40, 70x30 mm) o hoja A4 (grilla 3x8).
   */
  async generarEtiquetasPdf(
    items: EtiquetaProductoInput[],
    formato: FormatoEtiqueta = '50x25',
  ): Promise<Buffer> {
    if (!items.length) {
      throw new BadRequestException('Debe especificar al menos un producto para generar etiquetas.');
    }

    const expandidas: Omit<EtiquetaProductoInput, 'copias'>[] = [];
    for (const item of items) {
      const copias = Math.min(Math.max(1, Math.floor(item.copias || 1)), 100);
      for (let i = 0; i < copias; i++) {
        expandidas.push({
          codigo: item.codigo,
          codigoBarras: item.codigoBarras,
          nombre: item.nombre,
          categoriaNombre: item.categoriaNombre,
          unidadResumen: item.unidadResumen,
        });
      }
      if (expandidas.length > 300) {
        throw new BadRequestException('El máximo permitido por lote es de 300 etiquetas.');
      }
    }

    const pdfDoc = await PDFDocument.create();
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontMono = await pdfDoc.embedFont(StandardFonts.CourierBold);

    const drawSticker = (
      page: any,
      x: number,
      y: number,
      w: number,
      h: number,
      etiqueta: Omit<EtiquetaProductoInput, 'copias'>,
      drawBorder: boolean,
    ) => {
      const encoded = this.codificar(etiqueta.codigoBarras);
      const padX = Math.max(4, w * 0.05);
      const padY = Math.max(3, h * 0.06);

      if (drawBorder) {
        page.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          borderColor: rgb(0.82, 0.85, 0.89),
          borderWidth: 0.5,
        });
      }

      // Franja superior institucional discreta
      const headerFontSize = Math.min(7, Math.max(5.5, h * 0.085));
      const titleFontSize = Math.min(8.5, Math.max(6.2, h * 0.105));
      const codeFontSize = Math.min(8.5, Math.max(6.2, h * 0.105));
      const metaFontSize = Math.min(6.5, Math.max(5, h * 0.075));

      const topY = y + h - padY - headerFontSize;
      page.drawText('CIP CUSCO - ALMACEN', {
        x: x + padX,
        y: topY,
        size: headerFontSize,
        font: fontBold,
        color: rgb(0.56, 0.016, 0.016), // #8f0404
      });

      const rightCode = sanitizePdfText(etiqueta.codigo);
      const rightCodeWidth = fontMono.widthOfTextAtSize(rightCode, headerFontSize);
      page.drawText(rightCode, {
        x: x + w - padX - rightCodeWidth,
        y: topY,
        size: headerFontSize,
        font: fontMono,
        color: rgb(0.12, 0.16, 0.23),
      });

      const nameY = topY - titleFontSize - 2;
      const maxChars = Math.max(18, Math.floor((w - padX * 2) / (titleFontSize * 0.54)));
      page.drawText(truncateText(etiqueta.nombre, maxChars), {
        x: x + padX,
        y: nameY,
        size: titleFontSize,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });

      // Zona de código de barras vectorial
      const footerBlock = codeFontSize + metaFontSize + 5;
      const barcodeBottom = y + padY + footerBlock;
      const barcodeTop = nameY - 3;
      const barcodeHeight = Math.max(14, barcodeTop - barcodeBottom);

      const quiet = 6;
      const totalModules = encoded.modulos.length + quiet * 2;
      const availWidth = w - padX * 2;
      const moduleWidth = availWidth / totalModules;

      let runStart = -1;
      const drawRun = (startIdx: number, endIdx: number, isGuard: boolean) => {
        const bx = x + padX + (quiet + startIdx) * moduleWidth;
        const bw = (endIdx - startIdx) * moduleWidth;
        const guardDrop = isGuard && encoded.simbologia === 'EAN13' ? 2.2 : 0;
        page.drawRectangle({
          x: bx,
          y: barcodeBottom - guardDrop,
          width: bw,
          height: barcodeHeight + guardDrop,
          color: rgb(0, 0, 0),
        });
      };

      for (let i = 0; i <= encoded.modulos.length; i++) {
        const bit = i < encoded.modulos.length ? encoded.modulos[i] : '0';
        const isGuard =
          encoded.simbologia === 'EAN13' &&
          (i < 3 || (i >= 45 && i < 50) || i >= 92);

        if (bit === '1') {
          if (runStart === -1) {
            runStart = i;
          } else {
            const prevGuard =
              encoded.simbologia === 'EAN13' &&
              (i - 1 < 3 || (i - 1 >= 45 && i - 1 < 50) || i - 1 >= 92);
            if (prevGuard !== isGuard) {
              drawRun(runStart, i, prevGuard);
              runStart = i;
            }
          }
        } else if (runStart !== -1) {
          const prevGuard =
            encoded.simbologia === 'EAN13' &&
            (i - 1 < 3 || (i - 1 >= 45 && i - 1 < 50) || i - 1 >= 92);
          drawRun(runStart, i, prevGuard);
          runStart = -1;
        }
      }

      // Texto numérico debajo del código de barras
      const barcodeText = encoded.codigoNormalizado;
      const barcodeTextW = fontMono.widthOfTextAtSize(barcodeText, codeFontSize);
      const codeY = y + padY + metaFontSize + 2;
      page.drawText(barcodeText, {
        x: x + (w - barcodeTextW) / 2,
        y: codeY,
        size: codeFontSize,
        font: fontMono,
        color: rgb(0, 0, 0),
      });

      const metaLine = truncateText(
        [etiqueta.unidadResumen, etiqueta.categoriaNombre].filter(Boolean).join(' | '),
        maxChars + 6,
      );
      if (metaLine) {
        const metaW = fontRegular.widthOfTextAtSize(metaLine, metaFontSize);
        page.drawText(metaLine, {
          x: x + (w - metaW) / 2,
          y: y + padY,
          size: metaFontSize,
          font: fontRegular,
          color: rgb(0.39, 0.45, 0.55),
        });
      }
    };

    if (formato === 'a4') {
      const pageW = 210 * MM_TO_PT;
      const pageH = 297 * MM_TO_PT;
      const cols = 3;
      const rows = 8;
      const perPage = cols * rows;
      const marginX = 9 * MM_TO_PT;
      const marginY = 10 * MM_TO_PT;
      const gapX = 3 * MM_TO_PT;
      const gapY = 3 * MM_TO_PT;
      const cellW = (pageW - marginX * 2 - gapX * (cols - 1)) / cols;
      const cellH = (pageH - marginY * 2 - gapY * (rows - 1)) / rows;

      for (let i = 0; i < expandidas.length; i++) {
        const indexInPage = i % perPage;
        if (indexInPage === 0) {
          pdfDoc.addPage([pageW, pageH]);
        }
        const page = pdfDoc.getPage(pdfDoc.getPageCount() - 1);
        const col = indexInPage % cols;
        const row = Math.floor(indexInPage / cols);
        const x = marginX + col * (cellW + gapX);
        const y = pageH - marginY - (row + 1) * cellH - row * gapY;
        drawSticker(page, x, y, cellW, cellH, expandidas[i], true);
      }
    } else {
      const dimensiones: Record<'50x25' | '60x40' | '70x30', [number, number]> = {
        '50x25': [50 * MM_TO_PT, 25 * MM_TO_PT],
        '60x40': [60 * MM_TO_PT, 40 * MM_TO_PT],
        '70x30': [70 * MM_TO_PT, 30 * MM_TO_PT],
      };
      const [w, h] = dimensiones[formato];
      for (const etiq of expandidas) {
        const page = pdfDoc.addPage([w, h]);
        drawSticker(page, 0, 0, w, h, etiq, false);
      }
    }

    const bytes = await pdfDoc.save();
    return Buffer.from(bytes);
  }
}
