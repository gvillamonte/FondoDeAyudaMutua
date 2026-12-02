import * as crypto from 'crypto';

export interface PreguntaSeguridadPublica {
  id: number;
  enunciado: string;
  opciones: string[];
}

export interface PreguntaSeguridadCompleta extends PreguntaSeguridadPublica {
  respuestaCorrecta: string;
}

const CARACTERES_CAPTCHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const COLORES_TEXTO_CAPTCHA = ['#475569', '#52525B', '#6B2121', '#334155', '#64748B'];
const COLORES_RUIDO_CAPTCHA = ['#94A3B8', '#64748B', '#7F1D1D', '#475569', '#A1A1AA'];

// Trazos vectoriales normalizados (caja 0..10 x 0..14) para evitar nodos <text> en el SVG
const GLIFOS_CAPTCHA: Record<string, Array<Array<[number, number]>>> = {
  '2': [[[1, 3], [3, 0.6], [7, 0.6], [9, 3], [8.8, 5.5], [1, 13.5], [9.4, 13.5]]],
  '3': [[[1.5, 2.5], [4, 0.6], [7.5, 0.6], [9, 3], [8.5, 5.5], [5, 6.8], [8.8, 8.2], [9.2, 11], [7, 13.5], [3, 13.5], [1.2, 11.5]]],
  '4': [[[7.4, 13.8], [7.4, 0.8], [1, 9.4], [9.6, 9.4]]],
  '5': [[[8.8, 0.8], [2, 0.8], [1.5, 6.2], [6.5, 5.8], [9, 7.8], [9, 11], [6.5, 13.5], [3, 13.5], [1.2, 11.8]]],
  '6': [[[8.5, 2], [6, 0.6], [3, 1.5], [1.2, 5.5], [1.2, 11], [3.6, 13.5], [7, 13.5], [9, 11], [8.5, 8], [6, 6.6], [2, 7.5]]],
  '7': [[[1, 1], [9.4, 1], [4, 13.8]], [[4, 7.4], [7.6, 7.4]]],
  '8': [[[5, 6.8], [2.2, 5.4], [2, 2.4], [5, 0.6], [8, 2.4], [7.8, 5.4], [5, 6.8], [1.5, 8.6], [1.5, 11.6], [5, 13.6], [8.5, 11.6], [8.5, 8.6], [5, 6.8]]],
  '9': [[[8.5, 6.2], [5, 7.5], [2, 6], [1.6, 3], [4, 0.6], [7.5, 1.2], [9, 4], [8.5, 10], [6, 13.4], [2.5, 13]]],
  A: [[[1, 13.8], [5, 0.8], [9, 13.8]], [[2.6, 9.5], [7.4, 9.5]]],
  B: [[[1.5, 13.6], [1.5, 0.8], [6.5, 0.8], [8.5, 2.5], [8.5, 5], [6.2, 6.8], [1.5, 6.8]], [[6.2, 6.8], [9, 8.5], [9, 11.5], [6.8, 13.6], [1.5, 13.6]]],
  C: [[[9, 2.8], [6.8, 0.6], [3.2, 0.8], [1.2, 4], [1.2, 10.2], [3.2, 13.4], [6.8, 13.6], [9, 11.5]]],
  D: [[[1.5, 13.6], [1.5, 0.8], [5.8, 0.8], [8.8, 3.2], [9.2, 7.2], [8.8, 11.2], [5.8, 13.6], [1.5, 13.6]]],
  E: [[[8.8, 1], [1.5, 1], [1.5, 13.5], [8.8, 13.5]], [[1.5, 7], [7.2, 7]]],
  F: [[[8.8, 1], [1.5, 1], [1.5, 13.8]], [[1.5, 7], [7.2, 7]]],
  G: [[[8.8, 2.8], [6.5, 0.6], [3, 1], [1.2, 4.2], [1.2, 10.2], [3.2, 13.5], [7.5, 13.5], [9, 11.2], [9, 7.5], [5.5, 7.5]]],
  H: [[[1.5, 0.8], [1.5, 13.8]], [[8.8, 0.8], [8.8, 13.8]], [[1.5, 7], [8.8, 7]]],
  J: [[[2.5, 1], [8.5, 1]], [[6.8, 1], [6.8, 10.8], [5, 13.5], [2.5, 13.2], [1.2, 11.2]]],
  K: [[[1.5, 0.8], [1.5, 13.8]], [[8.8, 1], [1.8, 7.5], [9, 13.8]]],
  M: [[[1, 13.8], [1.2, 1], [5, 8.5], [8.8, 1], [9.2, 13.8]]],
  N: [[[1.5, 13.8], [1.5, 1], [8.8, 13.5], [8.8, 0.8]]],
  P: [[[1.5, 13.8], [1.5, 0.8], [6.5, 0.8], [8.8, 2.5], [8.8, 5.8], [6.5, 7.5], [1.5, 7.5]]],
  Q: [[[5, 0.6], [2, 2.2], [1.2, 7], [2, 11.8], [5, 13.4], [8, 11.8], [8.8, 7], [8, 2.2], [5, 0.6]], [[6, 10.2], [9.5, 13.8]]],
  R: [[[1.5, 13.8], [1.5, 0.8], [6.5, 0.8], [8.8, 2.5], [8.8, 5.5], [6.5, 7.2], [1.5, 7.2]], [[5.5, 7.2], [9, 13.8]]],
  S: [[[8.8, 2.5], [6.5, 0.6], [3, 0.8], [1.4, 2.8], [1.8, 5.4], [5, 6.8], [8.2, 8.4], [8.8, 11.2], [6.8, 13.5], [3, 13.5], [1.2, 11.5]]],
  T: [[[0.8, 1], [9.4, 1]], [[5.1, 1], [5.1, 13.8]]],
  U: [[[1.5, 0.8], [1.5, 10.2], [3.2, 13.4], [6.8, 13.4], [8.6, 10.2], [8.6, 0.8]]],
  V: [[[1, 0.8], [5, 13.8], [9.2, 0.8]]],
  W: [[[0.6, 0.8], [2.6, 13.6], [5, 6.5], [7.4, 13.6], [9.4, 0.8]]],
  X: [[[1.2, 1], [8.8, 13.6]], [[8.8, 1], [1.2, 13.6]]],
  Y: [[[1, 0.8], [5, 7.2], [9, 0.8]], [[5, 7.2], [5, 13.8]]],
  Z: [[[1.2, 1], [9, 1], [1.2, 13.5], [9, 13.5]]],
};

const NOMBRES_MESES = [
  'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Setiembre', 'Octubre', 'Noviembre', 'Diciembre',
];

const DISTRITOS_DISTRACTORES = [
  'CUSCO', 'WANCHAQ', 'SAN SEBASTIÁN', 'SAN JERÓNIMO', 'SANTIAGO',
  'SAYLLA', 'POROY', 'URUBAMBA', 'CALCA', 'SICUANI',
  'QUILLABAMBA', 'ESPINAR', 'ABANCAY', 'MIRAFLORES', 'YANAHUARA',
];

const ESTADOS_CIVILES_OPCIONES = [
  'Soltero(a)',
  'Casado(a)',
  'Divorciado(a)',
  'Viudo(a)',
  'Conviviente',
];

const DIRECCIONES_DISTRACTORAS = [
  'AV. DE LA CULTURA NRO 1420 URB. MAGISTERIO',
  'AV. EL SOL NRO 618 CERCADO CUSCO',
  'URB. MARCAVALLE MZA. D LOTE 12 WANCHAQ',
  'AV. MANUEL PRADO NRO 315 URB. QUISPICANCHI',
  'URB. LARAPA GRANDE MZA. B LOTE 8 SAN JERÓNIMO',
  'CALLE TUPAC AMARU NRO 245 URB. TIO WANCHAQ',
  'URB. SANTA MÓNICA MZA. E LOTE 19 WANCHAQ',
  'AV. LOS INCAS NRO 842 WANCHAQ',
  'URB. BANCOPATA MZA. C LOTE 6 SANTIAGO',
  'AV. COLLASUYO NRO 1980 URB. MIRAVALLE',
];

const REFERENCIAS_DISTRACTORAS = [
  'FRENTE AL PARQUE ZONAL DE WANCHAQ',
  'A DOS CUADRAS DEL ÓVALO PACHACÚTEC',
  'AL COSTADO DE LA I.E. INCA GARCILASO DE LA VEGA',
  'CERCA AL MERCADO DE TÍO WANCHAQ',
  'A MEDIA CUADRA DEL HOSPITAL ADOLFO GUEVARA',
  'FRENTE A LA PLAZA TÚPAC AMARU',
  'ESQUINA CON AV. DE LA CULTURA PARADERO MAGISTERIO',
  'A UNA CUADRA DE LA MUNICIPALIDAD DE SAN SEBASTIÁN',
  'DETRÁS DEL REAL PLAZA CUSCO',
  'CERCA AL PARADERO FINAL DE LARAPA',
];

function formatearFechaCorta(isoDate: string): string {
  const m = String(isoDate).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

export function secureShuffle<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function generarTokenOpaco(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function generarCodigoOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashSeguro(valor: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(String(valor)).digest('hex');
}

export function compararHashConstante(hashA: string | null | undefined, hashB: string | null | undefined): boolean {
  if (!hashA || !hashB) return false;
  const bufA = Buffer.from(hashA, 'utf8');
  const bufB = Buffer.from(hashB, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function enmascararNombre(nombreCompleto: string): string {
  return String(nombreCompleto || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => (p.length > 2 ? p[0] + '*'.repeat(Math.min(5, p.length - 2)) + p[p.length - 1] : p))
    .join(' ');
}

export function enmascararCorreo(email: string | null | undefined): string {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean || !clean.includes('@')) return '';
  const [user, domain] = clean.split('@');
  if (!user || !domain) return '';
  const visibleUser =
    user.length <= 2
      ? `${user[0]}*`
      : `${user.slice(0, 2)}${'*'.repeat(Math.min(5, Math.max(2, user.length - 3)))}${user.slice(-1)}`;
  return `${visibleUser}@${domain}`;
}

/**
 * Genera un CAPTCHA SVG ofuscado en el servidor (trazos vectoriales <path> sin nodos <text>).
 */
export function generarCaptchaSvg(longitud = 5): { codigo: string; svgDataUri: string } {
  let codigo = '';
  const width = 180;
  const height = 48;
  const step = (width - 28) / longitud;
  const warpSeed = crypto.randomInt(1, 9999);

  // 1. Trama diagonal de fondo para bajar contraste y dificultar binarización OCR
  const gridLines: string[] = [];
  for (let gx = -height; gx < width + height; gx += 11) {
    const jitter = crypto.randomInt(-2, 3);
    gridLines.push(
      `<line x1="${gx + jitter}" y1="0" x2="${gx + height - jitter}" y2="${height}" stroke="#94A3B8" stroke-width="0.7" opacity="0.32" />`,
    );
  }

  // 2. Líneas curvas de interferencia detrás de los trazos
  const backLines: string[] = [];
  for (let i = 0; i < 6; i++) {
    const y1 = crypto.randomInt(2, height - 2);
    const cy1 = crypto.randomInt(2, height - 2);
    const cy2 = crypto.randomInt(2, height - 2);
    const y2 = crypto.randomInt(2, height - 2);
    const color = COLORES_RUIDO_CAPTCHA[crypto.randomInt(0, COLORES_RUIDO_CAPTCHA.length)];
    const sw = (1.1 + crypto.randomInt(0, 12) / 10).toFixed(1);
    const op = (0.42 + crypto.randomInt(0, 22) / 100).toFixed(2);
    backLines.push(
      `<path d="M 2 ${y1} C 58 ${cy1}, 122 ${cy2}, ${width - 2} ${y2}" stroke="${color}" stroke-width="${sw}" fill="none" opacity="${op}" />`,
    );
  }

  // 3. Ruido granular (puntos y microsegmentos)
  const noise: string[] = [];
  for (let i = 0; i < 48; i++) {
    const cx = crypto.randomInt(4, width - 4);
    const cy = crypto.randomInt(4, height - 4);
    const r = (0.7 + crypto.randomInt(0, 13) / 10).toFixed(1);
    const color = COLORES_RUIDO_CAPTCHA[crypto.randomInt(0, COLORES_RUIDO_CAPTCHA.length)];
    const op = (0.28 + crypto.randomInt(0, 28) / 100).toFixed(2);
    noise.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" opacity="${op}" />`);
  }

  // 4. Caracteres dibujados como trazos vectoriales <path> deformados (CERO nodos <text>)
  const glyphPaths: string[] = [];
  for (let i = 0; i < longitud; i++) {
    const c = CARACTERES_CAPTCHA[crypto.randomInt(0, CARACTERES_CAPTCHA.length)];
    codigo += c;
    const strokes = GLIFOS_CAPTCHA[c] || GLIFOS_CAPTCHA['X'];
    const scaleX = 1.32 + crypto.randomInt(0, 22) / 100;
    const scaleY = 1.38 + crypto.randomInt(0, 24) / 100;
    const baseX = 16 + i * step + (crypto.randomInt(0, 11) - 5) * 0.7;
    const baseY = 13 + (crypto.randomInt(0, 13) - 6) * 0.7;
    const rotate = crypto.randomInt(-24, 25);
    const skewX = crypto.randomInt(-15, 16);
    const color = COLORES_TEXTO_CAPTCHA[crypto.randomInt(0, COLORES_TEXTO_CAPTCHA.length)];
    const sw = (2.1 + crypto.randomInt(0, 6) / 10).toFixed(1);
    const op = (0.68 + crypto.randomInt(0, 15) / 100).toFixed(2);

    const cx = (baseX + 5 * scaleX).toFixed(1);
    const cy = (baseY + 7 * scaleY).toFixed(1);

    const dParts = strokes.map((poly) =>
      poly
        .map(([px, py], idx) => {
          const jx = (crypto.randomInt(0, 9) - 4) * 0.14;
          const jy = (crypto.randomInt(0, 9) - 4) * 0.14;
          const x = (baseX + (px + jx) * scaleX).toFixed(1);
          const y = (baseY + (py + jy) * scaleY).toFixed(1);
          return `${idx === 0 ? 'M' : 'L'} ${x} ${y}`;
        })
        .join(' '),
    );

    glyphPaths.push(
      `<g transform="translate(${cx} ${cy}) rotate(${rotate}) skewX(${skewX}) translate(-${cx} -${cy})"><path d="${dParts.join(' ')}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}" /></g>`,
    );
  }

  // 5. Curvas de interferencia POR ENCIMA de los caracteres para reducir visibilidad excesiva
  const frontLines: string[] = [];
  for (let i = 0; i < 4; i++) {
    const x1 = crypto.randomInt(0, 24);
    const y1 = crypto.randomInt(6, height - 6);
    const cx1 = crypto.randomInt(45, 95);
    const cy1 = crypto.randomInt(2, height - 2);
    const cx2 = crypto.randomInt(95, 145);
    const cy2 = crypto.randomInt(2, height - 2);
    const x2 = crypto.randomInt(width - 24, width);
    const y2 = crypto.randomInt(6, height - 6);
    const color = COLORES_RUIDO_CAPTCHA[crypto.randomInt(0, COLORES_RUIDO_CAPTCHA.length)];
    const sw = (1.2 + crypto.randomInt(0, 9) / 10).toFixed(1);
    const op = (0.48 + crypto.randomInt(0, 20) / 100).toFixed(2);
    const dash = i % 2 === 0 ? '' : ' stroke-dasharray="5,3"';
    frontLines.push(
      `<path d="M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}" stroke="${color}" stroke-width="${sw}" fill="none" opacity="${op}"${dash} />`,
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>`,
    `<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#D8DEE6"/><stop offset="50%" stop-color="#E2E8F0"/><stop offset="100%" stop-color="#CBD5E1"/></linearGradient>`,
    `<filter id="warp" x="-10%" y="-10%" width="120%" height="120%"><feTurbulence type="fractalNoise" baseFrequency="0.045 0.09" numOctaves="2" seed="${warpSeed}" result="turb"/><feDisplacementMap in="SourceGraphic" in2="turb" scale="2.6" xChannelSelector="R" yChannelSelector="G"/></filter>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="url(#bg)" stroke="#94A3B8" stroke-width="1.5"/>`,
    ...gridLines,
    ...backLines,
    ...noise,
    `<g filter="url(#warp)">`,
    ...glyphPaths,
    `</g>`,
    ...frontLines,
    `</svg>`,
  ].join('');

  const svgDataUri = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
  return { codigo, svgDataUri };
}

function normalizarTextoComparacion(s: string): string {
  return String(s || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function generarDistractoresUltimos4Digitos(reales: string): string[] {
  const bloqueados = new Set<string>([reales, '0000', '1111', '1234', '4321', '9999']);
  const distractores = new Set<string>();
  let intentos = 0;
  while (distractores.size < 3 && intentos < 100) {
    intentos++;
    const cand = String(crypto.randomInt(1000, 10000));
    if (!bloqueados.has(cand)) {
      distractores.add(cand);
    }
  }
  return Array.from(distractores).map((d) => `•••• ${d}`);
}

/**
 * Genera 3 preguntas de seguridad privadas en el SERVIDOR usando CSPRNG.
 * - Excluye estrictamente datos públicos del buscador CIP (año/mes de incorporación,
 *   estado de habilitación, capítulo/especialidad y dígitos del CIP).
 * - Prioriza preguntas privadas de alta intensidad:
 *   1) Dirección domiciliaria registrada
 *   2) Última referencia domiciliaria registrada
 *   3) Últimos 4 dígitos del teléfono/celular registrado
 *   4) Fecha del último pago (solo si no es Vitalicio y registra pago)
 * - Completa hasta 3 preguntas únicamente con otros datos privados del padrón
 *   (año/mes de nacimiento, distrito de domicilio, estado civil).
 * - Devuelve `completas` (solo para almacenar en BD) y `publicas` (sin `respuestaCorrecta`).
 */
export function generarPreguntasSeguridadServidor(col: {
  direccion?: string | null;
  referencia?: string | null;
  celular?: string | null;
  fechaUltimoPago?: string | null;
  fechaNacimiento?: string | null;
  esVitalicio?: boolean;
  distrito?: string | null;
  estadoCivil?: string | null;
}): {
  completas: PreguntaSeguridadCompleta[];
  publicas: PreguntaSeguridadPublica[];
} {
  const candidatasIntensas: Omit<PreguntaSeguridadCompleta, 'id'>[] = [];
  const candidatasPrivadas: Omit<PreguntaSeguridadCompleta, 'id'>[] = [];
  const candidatasRespaldo: Omit<PreguntaSeguridadCompleta, 'id'>[] = [];

  // 1. Dirección domiciliaria registrada
  const dirReal = String(col.direccion || '').trim();
  if (dirReal.length >= 4) {
    const dirNorm = dirReal.toUpperCase().replace(/\s+/g, ' ');
    const distractoresDir = secureShuffle(
      DIRECCIONES_DISTRACTORAS.filter(
        (d) => normalizarTextoComparacion(d) !== normalizarTextoComparacion(dirNorm),
      ),
    ).slice(0, 3);
    candidatasIntensas.push({
      enunciado: '¿Cuál es la dirección domiciliaria que figura registrada en su ficha colegial?',
      opciones: secureShuffle([dirNorm, ...distractoresDir]),
      respuestaCorrecta: dirNorm,
    });
  }

  // 2. Última referencia domiciliaria registrada
  const refReal = String(col.referencia || '').trim();
  if (refReal.length >= 4) {
    const refNorm = refReal.toUpperCase().replace(/\s+/g, ' ');
    const distractoresRef = secureShuffle(
      REFERENCIAS_DISTRACTORAS.filter(
        (r) => normalizarTextoComparacion(r) !== normalizarTextoComparacion(refNorm),
      ),
    ).slice(0, 3);
    candidatasIntensas.push({
      enunciado: '¿Cuál es la última referencia domiciliaria registrada en su ficha del CIP Cusco?',
      opciones: secureShuffle([refNorm, ...distractoresRef]),
      respuestaCorrecta: refNorm,
    });
  }

  // 3. Últimos 4 dígitos del teléfono/celular registrado
  const digitosTel = String(col.celular || '').replace(/\D/g, '');
  if (digitosTel.length >= 4) {
    const ultimos4 = digitosTel.slice(-4);
    const respDisplay = `•••• ${ultimos4}`;
    const distractoresTel = generarDistractoresUltimos4Digitos(ultimos4);
    candidatasIntensas.push({
      enunciado: '¿Cuáles son los últimos 4 dígitos del número de teléfono o celular registrado en su ficha?',
      opciones: secureShuffle([respDisplay, ...distractoresTel]),
      respuestaCorrecta: respDisplay,
    });
  }

  // 4. Fecha del último pago (solo si NO es Vitalicio y existe fecha válida)
  if (!col.esVitalicio && col.fechaUltimoPago) {
    const fStr = String(col.fechaUltimoPago).slice(0, 10);
    const baseDate = new Date(`${fStr}T12:00:00Z`);
    if (!isNaN(baseDate.getTime()) && baseDate.getUTCFullYear() >= 1990) {
      const fechaRealDisplay = formatearFechaCorta(fStr);
      const offsetsDias = secureShuffle([-120, -90, -65, -45, -31, -19, -11, 12, 23, 37, 54, 78, 105]);
      const distFechas = new Set<string>();
      const hoy = Date.now();
      for (const off of offsetsDias) {
        const candDate = new Date(baseDate.getTime() + off * 24 * 60 * 60 * 1000);
        if (candDate.getTime() <= hoy) {
          const candDisplay = formatearFechaCorta(candDate.toISOString().slice(0, 10));
          if (candDisplay !== fechaRealDisplay) {
            distFechas.add(candDisplay);
            if (distFechas.size >= 3) break;
          }
        }
      }
      let fallbackDays = 140;
      while (distFechas.size < 3) {
        const candDate = new Date(baseDate.getTime() - fallbackDays * 24 * 60 * 60 * 1000);
        const candDisplay = formatearFechaCorta(candDate.toISOString().slice(0, 10));
        if (candDisplay !== fechaRealDisplay) distFechas.add(candDisplay);
        fallbackDays += 35;
      }
      candidatasPrivadas.push({
        enunciado: '¿Cuál es la fecha de su último pago registrado en el CIP Cusco?',
        opciones: secureShuffle([fechaRealDisplay, ...Array.from(distFechas)]),
        respuestaCorrecta: fechaRealDisplay,
      });
    }
  }

  // 5 y 6. Año y mes de nacimiento (privado)
  let yearNac = '';
  let mesNac = '';
  if (col.fechaNacimiento) {
    const d = new Date(col.fechaNacimiento);
    const y = d.getUTCFullYear();
    const mIdx = d.getUTCMonth();
    if (!isNaN(y) && y > 1925 && y < 2010) yearNac = String(y);
    if (!isNaN(mIdx) && mIdx >= 0 && mIdx < 12) mesNac = NOMBRES_MESES[mIdx];
  }

  if (yearNac) {
    const yNum = parseInt(yearNac, 10);
    const deltas = secureShuffle([-8, -7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8]);
    const distSet = new Set<string>();
    for (const d of deltas) {
      const cand = String(yNum + d);
      if (cand !== yearNac && yNum + d > 1925 && yNum + d < 2010) {
        distSet.add(cand);
        if (distSet.size >= 3) break;
      }
    }
    let fb = 1;
    while (distSet.size < 3) {
      distSet.add(String(yNum - 9 - fb));
      fb++;
    }
    candidatasPrivadas.push({
      enunciado: '¿Cuál es su año de nacimiento según su registro en el padrón?',
      opciones: secureShuffle([yearNac, ...Array.from(distSet)]),
      respuestaCorrecta: yearNac,
    });
  }

  if (mesNac) {
    const distractoresMesNac = secureShuffle(NOMBRES_MESES.filter((m) => m !== mesNac)).slice(0, 3);
    candidatasPrivadas.push({
      enunciado: '¿En qué mes nació según su registro oficial en el padrón?',
      opciones: secureShuffle([mesNac, ...distractoresMesNac]),
      respuestaCorrecta: mesNac,
    });
  }

  // 7. Distrito de domicilio registrado (privado)
  if (col.distrito && col.distrito.trim().length >= 3) {
    const distReal = col.distrito.toUpperCase().trim();
    const distractores = secureShuffle(
      DISTRITOS_DISTRACTORES.filter(
        (d) => normalizarTextoComparacion(d) !== normalizarTextoComparacion(distReal),
      ),
    ).slice(0, 3);
    candidatasPrivadas.push({
      enunciado: '¿En qué distrito figura registrado su domicilio en el CIP Cusco?',
      opciones: secureShuffle([distReal, ...distractores]),
      respuestaCorrecta: distReal,
    });
  }

  // 8. Estado civil registrado (respaldo privado)
  const ecReal = ESTADOS_CIVILES_OPCIONES.find(
    (ec) => normalizarTextoComparacion(ec) === normalizarTextoComparacion(col.estadoCivil || ''),
  );
  if (ecReal) {
    const distractoresEc = secureShuffle(ESTADOS_CIVILES_OPCIONES.filter((ec) => ec !== ecReal)).slice(0, 3);
    candidatasRespaldo.push({
      enunciado: '¿Cuál es el estado civil que figura actualmente registrado en su ficha?',
      opciones: secureShuffle([ecReal, ...distractoresEc]),
      respuestaCorrecta: ecReal,
    });
  }

  // Priorizar siempre Dirección, Referencia y Últimos 4 dígitos del teléfono, completando hasta 3
  const seleccionBase = [
    ...secureShuffle(candidatasIntensas),
    ...secureShuffle(candidatasPrivadas),
    ...secureShuffle(candidatasRespaldo),
  ].slice(0, 3);

  const completas: PreguntaSeguridadCompleta[] = secureShuffle(seleccionBase).map((p, idx) => ({
    id: idx + 1,
    enunciado: p.enunciado,
    opciones: secureShuffle(p.opciones),
    respuestaCorrecta: p.respuestaCorrecta,
  }));

  const publicas: PreguntaSeguridadPublica[] = completas.map(({ id, enunciado, opciones }) => ({
    id,
    enunciado,
    opciones,
  }));

  return { completas, publicas };
}

export function calcularHashPolitica(politica: {
  version: string;
  titulo: string;
  titularBanco: string;
  domicilioTitular: string;
  codigoRnpdp?: string | null;
  finalidadesNecesarias: string;
  finalidadesOpcionales: string;
  destinatariosTransferencias?: string | null;
  plazoConservacion: string;
  infoDecisionesAutomatizadas: string;
  canalArcoEmail: string;
  canalArcoPresencial: string;
  urlPoliticaPrivacidad?: string | null;
  textoDeclaracionJurada: string;
}): string {
  const canonico = JSON.stringify({
    version: politica.version,
    titulo: politica.titulo,
    titularBanco: politica.titularBanco,
    domicilioTitular: politica.domicilioTitular,
    codigoRnpdp: politica.codigoRnpdp || null,
    finalidadesNecesarias: politica.finalidadesNecesarias,
    finalidadesOpcionales: politica.finalidadesOpcionales,
    destinatariosTransferencias: politica.destinatariosTransferencias || null,
    plazoConservacion: politica.plazoConservacion,
    infoDecisionesAutomatizadas: politica.infoDecisionesAutomatizadas,
    canalArcoEmail: politica.canalArcoEmail,
    canalArcoPresencial: politica.canalArcoPresencial,
    urlPoliticaPrivacidad: politica.urlPoliticaPrivacidad || null,
    textoDeclaracionJurada: politica.textoDeclaracionJurada,
  });
  return crypto.createHash('sha256').update(canonico, 'utf8').digest('hex');
}
