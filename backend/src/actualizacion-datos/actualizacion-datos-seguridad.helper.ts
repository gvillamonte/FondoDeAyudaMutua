import * as crypto from 'crypto';

export interface PreguntaSeguridadPublica {
  id: number;
  ronda: 1 | 2;
  preguntaEnRonda: number;
  totalEnRonda: number;
  enunciado: string;
  opciones: string[];
}

export interface PreguntaSeguridadCompleta extends PreguntaSeguridadPublica {
  clave: string;
  respuestaCorrecta: string;
}

const CARACTERES_CAPTCHA = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const COLORES_TEXTO_CAPTCHA = ['#1E293B', '#334155', '#6B1D1D', '#3F3F46', '#475569'];
const COLORES_RUIDO_CAPTCHA = ['#94A3B8', '#64748B', '#7F1D1D', '#9CA3AF'];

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
 * Genera un CAPTCHA SVG ofuscado en el servidor (trazos vectoriales curvos <path> sin nodos <text>
 * y sin filtros SVG frágiles para garantizar renderizado 100% consistente en todos los navegadores).
 */
export function generarCaptchaSvg(longitud = 5): { codigo: string; svgDataUri: string } {
  let codigo = '';
  const width = 180;
  const height = 48;
  const step = (width - 28) / longitud;

  // 1. Trama diagonal sutil de fondo
  const gridLines: string[] = [];
  for (let gx = -height; gx < width + height; gx += 12) {
    const jitter = crypto.randomInt(-2, 3);
    gridLines.push(
      `<line x1="${gx + jitter}" y1="0" x2="${gx + height - jitter}" y2="${height}" stroke="#94A3B8" stroke-width="0.7" opacity="0.24" />`,
    );
  }

  // 2. Líneas curvas de interferencia detrás de los caracteres
  const backLines: string[] = [];
  for (let i = 0; i < 5; i++) {
    const y1 = crypto.randomInt(3, height - 3);
    const cy1 = crypto.randomInt(3, height - 3);
    const cy2 = crypto.randomInt(3, height - 3);
    const y2 = crypto.randomInt(3, height - 3);
    const color = COLORES_RUIDO_CAPTCHA[crypto.randomInt(0, COLORES_RUIDO_CAPTCHA.length)];
    const sw = (1.0 + crypto.randomInt(0, 7) / 10).toFixed(1);
    const op = (0.30 + crypto.randomInt(0, 16) / 100).toFixed(2);
    backLines.push(
      `<path d="M 2 ${y1} C 58 ${cy1}, 122 ${cy2}, ${width - 2} ${y2}" stroke="${color}" stroke-width="${sw}" fill="none" opacity="${op}" />`,
    );
  }

  // 3. Ruido granular ligero
  const noise: string[] = [];
  for (let i = 0; i < 36; i++) {
    const cx = crypto.randomInt(4, width - 4);
    const cy = crypto.randomInt(4, height - 4);
    const r = (0.7 + crypto.randomInt(0, 10) / 10).toFixed(1);
    const color = COLORES_RUIDO_CAPTCHA[crypto.randomInt(0, COLORES_RUIDO_CAPTCHA.length)];
    const op = (0.24 + crypto.randomInt(0, 20) / 100).toFixed(2);
    noise.push(`<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color}" opacity="${op}" />`);
  }

  // 4. Caracteres dibujados como trazos vectoriales curvos <path> (Q) con distorsión geométrica (CERO <text>)
  const glyphPaths: string[] = [];
  for (let i = 0; i < longitud; i++) {
    const c = CARACTERES_CAPTCHA[crypto.randomInt(0, CARACTERES_CAPTCHA.length)];
    codigo += c;
    const strokes = GLIFOS_CAPTCHA[c] || GLIFOS_CAPTCHA['X'];
    const scaleX = 1.38 + crypto.randomInt(0, 20) / 100;
    const scaleY = 1.45 + crypto.randomInt(0, 22) / 100;
    const baseX = 15 + i * step + (crypto.randomInt(0, 9) - 4) * 0.6;
    const baseY = 12 + (crypto.randomInt(0, 11) - 5) * 0.6;
    const rotate = crypto.randomInt(-20, 21);
    const skewX = crypto.randomInt(-12, 13);
    const color = COLORES_TEXTO_CAPTCHA[crypto.randomInt(0, COLORES_TEXTO_CAPTCHA.length)];
    const sw = (2.7 + crypto.randomInt(0, 5) / 10).toFixed(1);
    const op = (0.86 + crypto.randomInt(0, 10) / 100).toFixed(2);

    const cx = (baseX + 5 * scaleX).toFixed(1);
    const cy = (baseY + 7 * scaleY).toFixed(1);

    const dParts = strokes.map((poly) => {
      const pts = poly.map(([px, py]) => {
        const jx = (crypto.randomInt(0, 7) - 3) * 0.14;
        const jy = (crypto.randomInt(0, 7) - 3) * 0.14;
        return [baseX + (px + jx) * scaleX, baseY + (py + jy) * scaleY] as [number, number];
      });
      return pts
        .map(([x, y], idx) => {
          if (idx === 0) return `M ${x.toFixed(1)} ${y.toFixed(1)}`;
          const [prevX, prevY] = pts[idx - 1];
          const midX = ((prevX + x) / 2 + (crypto.randomInt(0, 7) - 3) * 0.35).toFixed(1);
          const midY = ((prevY + y) / 2 + (crypto.randomInt(0, 7) - 3) * 0.35).toFixed(1);
          return `Q ${midX} ${midY} ${x.toFixed(1)} ${y.toFixed(1)}`;
        })
        .join(' ');
    });

    glyphPaths.push(
      `<g transform="translate(${cx} ${cy}) rotate(${rotate}) skewX(${skewX}) translate(-${cx} -${cy})"><path d="${dParts.join(' ')}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${op}" /></g>`,
    );
  }

  // 5. Dos trazos sutiles discontinuos por encima para dificultar OCR sin ocultar los caracteres
  const frontLines: string[] = [];
  for (let i = 0; i < 2; i++) {
    const x1 = crypto.randomInt(0, 20);
    const y1 = crypto.randomInt(8, height - 8);
    const cx1 = crypto.randomInt(45, 95);
    const cy1 = crypto.randomInt(4, height - 4);
    const cx2 = crypto.randomInt(95, 145);
    const cy2 = crypto.randomInt(4, height - 4);
    const x2 = crypto.randomInt(width - 20, width);
    const y2 = crypto.randomInt(8, height - 8);
    const color = COLORES_RUIDO_CAPTCHA[crypto.randomInt(0, COLORES_RUIDO_CAPTCHA.length)];
    frontLines.push(
      `<path d="M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}" stroke="${color}" stroke-width="1.1" fill="none" opacity="0.38" stroke-dasharray="5,4" />`,
    );
  }

  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>`,
    `<linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#E2E8F0"/><stop offset="50%" stop-color="#EDF2F7"/><stop offset="100%" stop-color="#CBD5E1"/></linearGradient>`,
    `</defs>`,
    `<rect width="${width}" height="${height}" fill="url(#bg)" stroke="#94A3B8" stroke-width="1.5"/>`,
    ...gridLines,
    ...backLines,
    ...noise,
    ...glyphPaths,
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

const PROVINCIAS_DISTRACTORAS = [
  'CUSCO', 'URUBAMBA', 'CALCA', 'CANCHIS', 'LA CONVENCIÓN',
  'ESPINAR', 'ANTA', 'QUISPICANCHI', 'CHUMBIVILCAS', 'PAUCARTAMBO',
  'AREQUIPA', 'LIMA', 'ABANCAY', 'PUNO', 'SAN ROMÁN',
];

const DEPARTAMENTOS_DISTRACTORES = [
  'CUSCO', 'LIMA', 'AREQUIPA', 'PUNO', 'APURÍMAC',
  'AYACUCHO', 'MADRE DE DIOS', 'TACNA', 'MOQUEGUA', 'JUNÍN', 'LA LIBERTAD', 'PIURA',
];

const DOMINIOS_CORREO_DISTRACTORES = [
  'gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com',
  'yahoo.es', 'icloud.com', 'live.com', 'cipcusco.org.pe', 'proton.me',
];

function elegirFraseAleatoria(frases: string[]): string {
  return frases[crypto.randomInt(0, frases.length)];
}

function generarDistractoresUltimos4Digitos(reales: string): string[] {
  const bloqueados = new Set<string>([reales, '0000', '1111', '1234', '4321', '9999']);
  const distractores = new Set<string>();
  let intentos = 0;
  while (distractores.size < 3 && intentos < 120) {
    intentos++;
    const cand = String(crypto.randomInt(1000, 10000));
    if (!bloqueados.has(cand)) {
      distractores.add(cand);
    }
  }
  return Array.from(distractores).map((d) => `•••• ${d}`);
}

function generarDistractores3DigitosCentrales(reales: string): string[] {
  const bloqueados = new Set<string>([reales, '000', '111', '123', '999']);
  const distractores = new Set<string>();
  let intentos = 0;
  while (distractores.size < 3 && intentos < 120) {
    intentos++;
    const cand = String(crypto.randomInt(100, 1000));
    if (!bloqueados.has(cand)) {
      distractores.add(cand);
    }
  }
  return Array.from(distractores).map((d) => `••• ${d} •••`);
}

interface CandidataPreguntaInterna {
  clave: string;
  grupo: string;
  prioridad: 1 | 2;
  enunciado: string;
  opciones: string[];
  respuestaCorrecta: string;
}

/**
 * Genera 2 rondas consecutivas de preguntas de seguridad aleatorias en el SERVIDOR usando CSPRNG
 * (4 preguntas distintas en total: Ronda 1 = 2 preguntas, Ronda 2 = 2 preguntas).
 * - Banco amplio de 14+ plantillas privadas con distractores dinámicos aleatorios en cada intento.
 * - Garantiza cero repetición de preguntas ni de temas dentro de una misma sesión.
 * - Excluye estrictamente datos públicos (año/mes de incorporación, habilitación, capítulo y dígitos CIP).
 * - Devuelve `completas` (solo para BD) y `publicas` (sin `respuestaCorrecta`).
 */
export function generarPreguntasSeguridadServidor(col: {
  direccion?: string | null;
  referencia?: string | null;
  celular?: string | null;
  email?: string | null;
  fechaUltimoPago?: string | null;
  fechaHabilitado?: string | null;
  fechaNacimiento?: string | null;
  esVitalicio?: boolean;
  distrito?: string | null;
  provincia?: string | null;
  departamento?: string | null;
  estadoCivil?: string | null;
}): {
  completas: PreguntaSeguridadCompleta[];
  publicas: PreguntaSeguridadPublica[];
  reserva: PreguntaSeguridadCompleta[];
} {
  const porGrupo = new Map<string, CandidataPreguntaInterna[]>();
  const agregar = (c: CandidataPreguntaInterna) => {
    const lista = porGrupo.get(c.grupo) || [];
    lista.push(c);
    porGrupo.set(c.grupo, lista);
  };

  // 1. Dirección domiciliaria registrada
  const dirReal = String(col.direccion || '').trim();
  if (dirReal.length >= 4) {
    const dirNorm = dirReal.toUpperCase().replace(/\s+/g, ' ');
    const distractoresDir = secureShuffle(
      DIRECCIONES_DISTRACTORAS.filter(
        (d) => normalizarTextoComparacion(d) !== normalizarTextoComparacion(dirNorm),
      ),
    ).slice(0, 3);
    agregar({
      clave: 'direccion_domicilio',
      grupo: 'direccion',
      prioridad: 1,
      enunciado: elegirFraseAleatoria([
        '¿Cuál es la dirección domiciliaria que figura registrada en su ficha colegial?',
        'Seleccione la dirección de domicilio actualmente registrada en su expediente CIP:',
        '¿Qué dirección domiciliaria corresponde a su registro oficial en el CIP Cusco?',
      ]),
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
    agregar({
      clave: 'referencia_domicilio',
      grupo: 'referencia',
      prioridad: 1,
      enunciado: elegirFraseAleatoria([
        '¿Cuál es la última referencia domiciliaria registrada en su ficha del CIP Cusco?',
        'Seleccione la referencia de ubicación que figura en su ficha personal:',
      ]),
      opciones: secureShuffle([refNorm, ...distractoresRef]),
      respuestaCorrecta: refNorm,
    });
  }

  // 3. Teléfono / celular registrado (dos plantillas aleatorias en el mismo grupo para variar entre intentos)
  const digitosTel = String(col.celular || '').replace(/\D/g, '');
  if (digitosTel.length >= 4) {
    const ultimos4 = digitosTel.slice(-4);
    const respDisplay = `•••• ${ultimos4}`;
    agregar({
      clave: 'telefono_ultimos_4',
      grupo: 'telefono',
      prioridad: 1,
      enunciado: elegirFraseAleatoria([
        '¿Cuáles son los últimos 4 dígitos del número de teléfono o celular registrado en su ficha?',
        'Seleccione los 4 dígitos finales del teléfono que figura en su registro colegial:',
      ]),
      opciones: secureShuffle([respDisplay, ...generarDistractoresUltimos4Digitos(ultimos4)]),
      respuestaCorrecta: respDisplay,
    });

    if (digitosTel.length >= 9) {
      const tel9 = digitosTel.slice(-9);
      const centrales3 = tel9.slice(3, 6);
      const respCentral = `••• ${centrales3} •••`;
      agregar({
        clave: 'telefono_centrales_3',
        grupo: 'telefono',
        prioridad: 1,
        enunciado: '¿Cuáles son los 3 dígitos centrales de su número de celular de 9 dígitos registrado?',
        opciones: secureShuffle([respCentral, ...generarDistractores3DigitosCentrales(centrales3)]),
        respuestaCorrecta: respCentral,
      });
    }
  }

  // 4. Último pago registrado (solo si NO es Vitalicio — dos variantes: fecha exacta o mes/año)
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
      agregar({
        clave: 'ultimo_pago_fecha',
        grupo: 'ultimo_pago',
        prioridad: 1,
        enunciado: elegirFraseAleatoria([
          '¿Cuál es la fecha de su último pago registrado en el CIP Cusco?',
          'Seleccione la fecha exacta correspondiente a su último pago en el padrón:',
        ]),
        opciones: secureShuffle([fechaRealDisplay, ...Array.from(distFechas)]),
        respuestaCorrecta: fechaRealDisplay,
      });

      const mesPago = NOMBRES_MESES[baseDate.getUTCMonth()];
      const anioPago = baseDate.getUTCFullYear();
      const mesAnioReal = `${mesPago} ${anioPago}`;
      const distMesAnio = new Set<string>();
      for (const offMes of secureShuffle([-8, -6, -4, -3, -2, -1, 1, 2, 3, 5])) {
        const dCand = new Date(Date.UTC(anioPago, baseDate.getUTCMonth() + offMes, 15));
        if (dCand.getTime() <= hoy) {
          const txt = `${NOMBRES_MESES[dCand.getUTCMonth()]} ${dCand.getUTCFullYear()}`;
          if (txt !== mesAnioReal) {
            distMesAnio.add(txt);
            if (distMesAnio.size >= 3) break;
          }
        }
      }
      let fbMes = 9;
      while (distMesAnio.size < 3) {
        const dCand = new Date(Date.UTC(anioPago, baseDate.getUTCMonth() - fbMes, 15));
        const txt = `${NOMBRES_MESES[dCand.getUTCMonth()]} ${dCand.getUTCFullYear()}`;
        if (txt !== mesAnioReal) distMesAnio.add(txt);
        fbMes += 2;
      }
      agregar({
        clave: 'ultimo_pago_mes_anio',
        grupo: 'ultimo_pago',
        prioridad: 1,
        enunciado: '¿En qué mes y año realizó su último pago registrado en el CIP Cusco?',
        opciones: secureShuffle([mesAnioReal, ...Array.from(distMesAnio)]),
        respuestaCorrecta: mesAnioReal,
      });
    }
  }

  // 5. Fecha / Año / Mes / Día de nacimiento (privado — dos grupos independientes)
  if (col.fechaNacimiento) {
    const fNacStr = String(col.fechaNacimiento).slice(0, 10);
    const d = new Date(`${fNacStr}T12:00:00Z`);
    const y = d.getUTCFullYear();
    const mIdx = d.getUTCMonth();
    const dia = d.getUTCDate();

    if (!isNaN(y) && y > 1925 && y < 2010) {
      const yearNac = String(y);
      const deltas = secureShuffle([-8, -7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8]);
      const distSet = new Set<string>();
      for (const delta of deltas) {
        const cand = String(y + delta);
        if (cand !== yearNac && y + delta > 1925 && y + delta < 2010) {
          distSet.add(cand);
          if (distSet.size >= 3) break;
        }
      }
      let fb = 1;
      while (distSet.size < 3) {
        distSet.add(String(y - 9 - fb));
        fb++;
      }
      agregar({
        clave: 'nacimiento_anio',
        grupo: 'nacimiento_anio_fecha',
        prioridad: 2,
        enunciado: elegirFraseAleatoria([
          '¿Cuál es su año de nacimiento según su registro en el padrón?',
          'Seleccione el año de nacimiento que figura en su ficha colegial:',
        ]),
        opciones: secureShuffle([yearNac, ...Array.from(distSet)]),
        respuestaCorrecta: yearNac,
      });

      const fechaNacDisplay = formatearFechaCorta(fNacStr);
      const distFechasNac = new Set<string>();
      for (const off of secureShuffle([-420, -210, -95, -40, 35, 110, 260, 410])) {
        const cand = new Date(d.getTime() + off * 24 * 60 * 60 * 1000);
        const candStr = formatearFechaCorta(cand.toISOString().slice(0, 10));
        if (candStr !== fechaNacDisplay) {
          distFechasNac.add(candStr);
          if (distFechasNac.size >= 3) break;
        }
      }
      agregar({
        clave: 'nacimiento_fecha_exacta',
        grupo: 'nacimiento_anio_fecha',
        prioridad: 2,
        enunciado: '¿Cuál es su fecha completa de nacimiento registrada en su ficha?',
        opciones: secureShuffle([fechaNacDisplay, ...Array.from(distFechasNac)]),
        respuestaCorrecta: fechaNacDisplay,
      });
    }

    if (!isNaN(mIdx) && mIdx >= 0 && mIdx < 12) {
      const mesNac = NOMBRES_MESES[mIdx];
      const distractoresMesNac = secureShuffle(NOMBRES_MESES.filter((m) => m !== mesNac)).slice(0, 3);
      agregar({
        clave: 'nacimiento_mes',
        grupo: 'nacimiento_mes_dia',
        prioridad: 2,
        enunciado: elegirFraseAleatoria([
          '¿En qué mes nació según su registro oficial en el padrón?',
          'Seleccione su mes de nacimiento registrado en la ficha institucional:',
        ]),
        opciones: secureShuffle([mesNac, ...distractoresMesNac]),
        respuestaCorrecta: mesNac,
      });
    }

    if (!isNaN(dia) && dia >= 1 && dia <= 31) {
      const diaReal = `Día ${dia}`;
      const distDias = new Set<string>();
      while (distDias.size < 3) {
        const cand = crypto.randomInt(1, 29);
        if (cand !== dia) distDias.add(`Día ${cand}`);
      }
      agregar({
        clave: 'nacimiento_dia',
        grupo: 'nacimiento_mes_dia',
        prioridad: 2,
        enunciado: '¿Qué día del mes corresponde a su fecha de nacimiento registrada?',
        opciones: secureShuffle([diaReal, ...Array.from(distDias)]),
        respuestaCorrecta: diaReal,
      });
    }
  }

  // 6. Distrito de domicilio registrado (privado)
  if (col.distrito && col.distrito.trim().length >= 3) {
    const distReal = col.distrito.toUpperCase().trim();
    const distractores = secureShuffle(
      DISTRITOS_DISTRACTORES.filter(
        (d) => normalizarTextoComparacion(d) !== normalizarTextoComparacion(distReal),
      ),
    ).slice(0, 3);
    agregar({
      clave: 'domicilio_distrito',
      grupo: 'distrito',
      prioridad: 2,
      enunciado: elegirFraseAleatoria([
        '¿En qué distrito figura registrado su domicilio en el CIP Cusco?',
        'Seleccione el distrito de residencia registrado en su ficha:',
      ]),
      opciones: secureShuffle([distReal, ...distractores]),
      respuestaCorrecta: distReal,
    });
  }

  // 7. Provincia de domicilio registrada (privado)
  if (col.provincia && col.provincia.trim().length >= 3) {
    const provReal = col.provincia.toUpperCase().trim();
    const distractores = secureShuffle(
      PROVINCIAS_DISTRACTORAS.filter(
        (p) => normalizarTextoComparacion(p) !== normalizarTextoComparacion(provReal),
      ),
    ).slice(0, 3);
    agregar({
      clave: 'domicilio_provincia',
      grupo: 'provincia',
      prioridad: 2,
      enunciado: '¿En qué provincia figura registrado su domicilio actual en el padrón?',
      opciones: secureShuffle([provReal, ...distractores]),
      respuestaCorrecta: provReal,
    });
  }

  // 8. Departamento de domicilio (privado)
  if (col.departamento && col.departamento.trim().length >= 3) {
    const depReal = col.departamento.toUpperCase().trim();
    const distractores = secureShuffle(
      DEPARTAMENTOS_DISTRACTORES.filter(
        (d) => normalizarTextoComparacion(d) !== normalizarTextoComparacion(depReal),
      ),
    ).slice(0, 3);
    agregar({
      clave: 'domicilio_departamento',
      grupo: 'departamento',
      prioridad: 2,
      enunciado: '¿En qué departamento o región está registrado su domicilio en el CIP Cusco?',
      opciones: secureShuffle([depReal, ...distractores]),
      respuestaCorrecta: depReal,
    });
  }

  // 9. Estado civil registrado (privado)
  const ecReal = ESTADOS_CIVILES_OPCIONES.find(
    (ec) => normalizarTextoComparacion(ec) === normalizarTextoComparacion(col.estadoCivil || ''),
  );
  if (ecReal) {
    const distractoresEc = secureShuffle(ESTADOS_CIVILES_OPCIONES.filter((ec) => ec !== ecReal)).slice(0, 3);
    agregar({
      clave: 'estado_civil',
      grupo: 'estado_civil',
      prioridad: 2,
      enunciado: elegirFraseAleatoria([
        '¿Cuál es el estado civil que figura actualmente registrado en su ficha?',
        'Seleccione el estado civil consignado en su expediente colegial:',
      ]),
      opciones: secureShuffle([ecReal, ...distractoresEc]),
      respuestaCorrecta: ecReal,
    });
  }

  // 10. Proveedor/dominio del correo registrado (privado)
  const emailClean = String(col.email || '').trim().toLowerCase();
  if (emailClean.includes('@')) {
    const dominioReal = emailClean.split('@')[1]?.trim() || '';
    if (dominioReal.length >= 4 && dominioReal.includes('.')) {
      const distractoresDom = secureShuffle(
        DOMINIOS_CORREO_DISTRACTORES.filter((dom) => dom !== dominioReal),
      ).slice(0, 3);
      agregar({
        clave: 'correo_dominio',
        grupo: 'correo_dominio',
        prioridad: 2,
        enunciado: '¿A qué proveedor o dominio pertenece el correo electrónico registrado en su ficha?',
        opciones: secureShuffle([dominioReal, ...distractoresDom]),
        respuestaCorrecta: dominioReal,
      });
    }
  }

  // 11. Mes/año de vigencia de pago/habilitación (solo si existe fechaHabilitado y no es Vitalicio)
  if (!col.esVitalicio && col.fechaHabilitado) {
    const fhStr = String(col.fechaHabilitado).slice(0, 10);
    const dHab = new Date(`${fhStr}T12:00:00Z`);
    if (!isNaN(dHab.getTime()) && dHab.getUTCFullYear() >= 2000) {
      const vigReal = `${NOMBRES_MESES[dHab.getUTCMonth()]} ${dHab.getUTCFullYear()}`;
      const distVig = new Set<string>();
      for (const offMes of secureShuffle([-6, -4, -3, -2, -1, 1, 2, 3, 4, 6])) {
        const dc = new Date(Date.UTC(dHab.getUTCFullYear(), dHab.getUTCMonth() + offMes, 15));
        const txt = `${NOMBRES_MESES[dc.getUTCMonth()]} ${dc.getUTCFullYear()}`;
        if (txt !== vigReal) {
          distVig.add(txt);
          if (distVig.size >= 3) break;
        }
      }
      agregar({
        clave: 'vigencia_mes_anio',
        grupo: 'vigencia',
        prioridad: 2,
        enunciado: '¿Hasta qué mes y año figura registrada la vigencia de sus aportaciones?',
        opciones: secureShuffle([vigReal, ...Array.from(distVig)]),
        respuestaCorrecta: vigReal,
      });
    }
  }

  // Elegir exactamente 1 plantilla aleatoria por cada grupo independiente (evita preguntas duplicadas o redundantes)
  const elegidasPrioridad1: CandidataPreguntaInterna[] = [];
  const elegidasPrioridad2: CandidataPreguntaInterna[] = [];

  for (const variantes of porGrupo.values()) {
    const elegida = variantes[crypto.randomInt(0, variantes.length)];
    if (elegida.prioridad === 1) elegidasPrioridad1.push(elegida);
    else elegidasPrioridad2.push(elegida);
  }

  // Mezclar aleatoriamente todo el banco (garantizando presencia de preguntas intensas sin orden memorizable)
  const poolMezclado = [
    ...secureShuffle(elegidasPrioridad1),
    ...secureShuffle(elegidasPrioridad2),
  ];

  // Seleccionar hasta 4 preguntas principales distintas (2 rondas consecutivas de 2 preguntas cada una)
  // y conservar el resto del banco como preguntas de reserva (sin repetición) para reemplazo ante fallos.
  const seleccionadas: CandidataPreguntaInterna[] = [];
  const reservaCandidatas: CandidataPreguntaInterna[] = [];
  const clavesUsadas = new Set<string>();
  for (const cand of poolMezclado) {
    if (clavesUsadas.has(cand.clave)) continue;
    clavesUsadas.add(cand.clave);
    if (seleccionadas.length < 4) {
      seleccionadas.push(cand);
    } else {
      reservaCandidatas.push(cand);
    }
  }

  const ordenFinal = secureShuffle(seleccionadas);
  const mitad = Math.max(1, Math.ceil(ordenFinal.length / 2));
  const totalRonda1 = Math.min(mitad, ordenFinal.length);
  const totalRonda2 = Math.max(0, ordenFinal.length - totalRonda1);

  const completas: PreguntaSeguridadCompleta[] = ordenFinal.map((p, idx) => {
    const esRonda1 = idx < totalRonda1;
    return {
      id: idx + 1,
      clave: p.clave,
      ronda: esRonda1 ? 1 : 2,
      preguntaEnRonda: esRonda1 ? idx + 1 : idx - totalRonda1 + 1,
      totalEnRonda: esRonda1 ? totalRonda1 : totalRonda2,
      enunciado: p.enunciado,
      opciones: secureShuffle(p.opciones),
      respuestaCorrecta: p.respuestaCorrecta,
    };
  });

  const reserva: PreguntaSeguridadCompleta[] = secureShuffle(reservaCandidatas).map((p, idx) => ({
    id: completas.length + idx + 1,
    clave: p.clave,
    ronda: 1,
    preguntaEnRonda: 1,
    totalEnRonda: totalRonda1,
    enunciado: p.enunciado,
    opciones: secureShuffle(p.opciones),
    respuestaCorrecta: p.respuestaCorrecta,
  }));

  const publicas: PreguntaSeguridadPublica[] = completas.map(
    ({ id, ronda, preguntaEnRonda, totalEnRonda, enunciado, opciones }) => ({
      id,
      ronda,
      preguntaEnRonda,
      totalEnRonda,
      enunciado,
      opciones,
    }),
  );

  return { completas, publicas, reserva };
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

const CONECTORES_SIGLAS = new Set([
  'DE',
  'DEL',
  'LA',
  'LAS',
  'LOS',
  'Y',
  'DA',
  'DO',
  'DOS',
  'VAN',
  'VON',
]);

function normalizarAlfanumericoBasico(texto: string): string {
  return String(texto || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ñ/gi, 'N')
    .toUpperCase();
}

/**
 * Genera un código de verificación oficial tipo número de seguro/expediente ofuscado:
 * SIGLAS-MITAD1_DNI_INVERTIDA-MITAD2_DNI_INVERTIDA-ULTIMO_DIGITO_ANIO
 * Ejemplo: "Juan Pérez Gómez" + "12345678" + 2024 -> { conGuiones: "JPG-4321-8765-4", sinGuiones: "JPG432187654" }
 */
export function generarCodigoVerificacionOfuscado(
  nombreCompleto: string,
  dni: string,
  anio: number = new Date().getFullYear(),
): { conGuiones: string; sinGuiones: string } {
  const palabras = normalizarAlfanumericoBasico(nombreCompleto)
    .split(/\s+/)
    .map((p) => p.replace(/[^A-Z]/g, ''))
    .filter(Boolean);

  const significativas = palabras.filter((p) => !CONECTORES_SIGLAS.has(p));
  const fuenteSiglas = significativas.length > 0 ? significativas : palabras;
  const siglas = fuenteSiglas.map((p) => p[0]).join('') || 'CIP';

  let docLimpio = normalizarAlfanumericoBasico(dni).replace(/[^A-Z0-9]/g, '');
  if (!docLimpio) {
    docLimpio = '00000000';
  } else if (/^\d+$/.test(docLimpio) && docLimpio.length < 8) {
    docLimpio = docLimpio.padStart(8, '0');
  }

  const puntoCorte = Math.floor(docLimpio.length / 2);
  const mitad1Inv = docLimpio.slice(0, puntoCorte).split('').reverse().join('');
  const mitad2Inv = docLimpio.slice(puntoCorte).split('').reverse().join('');

  const anioValido = Number.isFinite(anio) ? Math.abs(Math.trunc(anio)) : new Date().getFullYear();
  const digitoAnio = String(anioValido % 10);

  const conGuiones = `${siglas}-${mitad1Inv}-${mitad2Inv}-${digitoAnio}`;
  const sinGuiones = `${siglas}${mitad1Inv}${mitad2Inv}${digitoAnio}`;
  return { conGuiones, sinGuiones };
}

/**
 * Valida un código de verificación recalculándolo desde los datos maestros del usuario
 * y comparando ambos valores en tiempo constante (acepta con o sin guiones).
 */
export function validarCodigoVerificacionOfuscado(
  codigoIngresado: string,
  nombreCompleto: string,
  dni: string,
  anio: number,
): boolean {
  const recibido = normalizarAlfanumericoBasico(codigoIngresado).replace(/[-\s]/g, '');
  if (!recibido) return false;

  const esperado = generarCodigoVerificacionOfuscado(nombreCompleto, dni, anio).sinGuiones;
  return compararHashConstante(recibido, esperado);
}
