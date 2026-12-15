/**
 * Cliente para el servicio local oficial SecuGen WebAPI (SGIBioSrv).
 * Compatible con lectores SecuGen (Hamster Plus, Hamster Pro 20 / U20, Hamster Pro 30, etc.)
 * conectados por USB a la estación de trabajo (Windows o Linux Ubuntu).
 *
 * Endpoints estándar de SGIBioSrv:
 *   - HTTPS: https://localhost:8443/SGIFPCapture (recomendado en producción HTTPS)
 *   - HTTP:  http://localhost:8000/SGIFPCapture  (fallback automático en local HTTP sin certificado autofirmado)
 */

export const SECUGEN_DEFAULT_URL = 'https://localhost:8443/SGIFPCapture';
export const SECUGEN_HTTP_FALLBACK_URL = 'http://localhost:8000/SGIFPCapture';

export interface SecuGenCaptureResult {
  pngBase64: string; // PNG limpio sin prefijo data:image/png;base64,
  pngDataUrl: string;
  templateBase64: string | null;
  calidad: number;
  nfiq: number | null;
  dispositivo: string;
  serialNumber: string | null;
  urlUsada: string;
}

export interface SecuGenDiagnosticoResult {
  servicioActivo: boolean;
  lectorDetectado: boolean;
  urlActiva: string | null;
  dispositivo: string | null;
  mensaje: string;
}

const SECUGEN_ERROR_MESSAGES: Record<number, string> = {
  3: 'No se encontró la librería interna de SecuGen (verifique instalación de SGIBioSrv).',
  51: 'Fallo de carga del controlador del lector SecuGen (instale el driver SecuGen U20 / WBF).',
  52: 'Fallo de inicialización del sensor SecuGen.',
  53: 'Error de lectura de imagen desde el lector SecuGen.',
  54: 'Tiempo de espera agotado: coloque el dedo firmemente sobre el lector SecuGen e intente nuevamente.',
  55: 'SGIBioSrv activo, pero no detecta ningún lector SecuGen conectado por USB (instale el driver SecuGen U20 o reconecte el cable USB).',
  56: 'Error al extraer las minucias biométricas de la huella.',
  57: 'Imagen de huella vacía o borrosa. Limpie el sensor e intente nuevamente.',
  58: 'Lector SecuGen ocupado por otra aplicación.',
  59: 'El lector SecuGen fue desconectado durante la captura.',
  60: 'Calidad de huella insuficiente. Presione el dedo de manera uniforme sobre el sensor.',
  10001: 'No se pudo conectar al servicio local SecuGen WebAPI (SGIBioSrv).',
  10004: 'La licencia del servicio SecuGen WebAPI no es válida o expiró.',
};

function obtenerUrlsCandidatas(endpointUrl?: string): string[] {
  const primaria = (endpointUrl || SECUGEN_DEFAULT_URL).trim();
  const urls = [primaria];

  const paginaEsHttp =
    typeof window !== 'undefined' && window.location?.protocol === 'http:';

  if (paginaEsHttp) {
    if (primaria.includes('https://localhost:8443')) {
      urls.push(SECUGEN_HTTP_FALLBACK_URL);
    } else if (primaria.includes('http://localhost:8000')) {
      urls.push(SECUGEN_DEFAULT_URL);
    }
  }

  return Array.from(new Set(urls));
}

async function postSecuGen(url: string, body: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Convierte BMPBase64 retornado por SecuGen WebAPI a PNG limpio usando Canvas del navegador
 * (necesario para miniaturas ligeras en web, ExcelJS y pdf-lib).
 */
async function bmpBase64ToPng(bmpBase64: string): Promise<{ pngBase64: string; pngDataUrl: string }> {
  const cleanBmp = bmpBase64.includes(',') ? bmpBase64.split(',').pop()!.trim() : bmpBase64.trim();
  const dataUrl = `data:image/bmp;base64,${cleanBmp}`;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const maxW = 260;
        const maxH = 320;
        const ratio = Math.min(1, maxW / img.width, maxH / img.height);
        canvas.width = Math.max(1, Math.round(img.width * ratio));
        canvas.height = Math.max(1, Math.round(img.height * ratio));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo inicializar el contexto 2D para convertir la huella a PNG.'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngDataUrl = canvas.toDataURL('image/png');
        const pngBase64 = pngDataUrl.split(',')[1] || '';
        resolve({ pngBase64, pngDataUrl });
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen BMP devuelta por SecuGen.'));
    img.src = dataUrl;
  });
}

/**
 * Verifica si el servicio SecuGen WebAPI (SGIBioSrv) está corriendo en la PC local
 * y si reconoce el lector USB SecuGen.
 */
export async function verificarConexionSecuGen(
  endpointUrl?: string,
): Promise<SecuGenDiagnosticoResult> {
  const candidatas = obtenerUrlsCandidatas(endpointUrl);

  for (const url of candidatas) {
    const infoUrl = url.replace(/\/SGIFPCapture\/?$/i, '/SGIFPGetInfo');
    try {
      const res = await postSecuGen(infoUrl, 'licstr=', 3500);
      if (res.ok) {
        const data: any = await res.json().catch(() => ({}));
        const code = Number(data?.ErrorCode ?? 0);
        if (code === 0) {
          const fabricante = String(data.Manufacturer || 'SecuGen').trim();
          const modelo = String(data.Model || 'USB Reader').trim();
          const serial = data.SerialNumber ? String(data.SerialNumber).trim() : null;
          const dispositivo = serial
            ? `${fabricante} ${modelo} (SN: ${serial})`
            : `${fabricante} ${modelo}`;
          return {
            servicioActivo: true,
            lectorDetectado: true,
            urlActiva: url,
            dispositivo,
            mensaje: `Servicio SGIBioSrv activo en ${url}. Lector detectado: ${dispositivo}.`,
          };
        }
        return {
          servicioActivo: true,
          lectorDetectado: false,
          urlActiva: url,
          dispositivo: null,
          mensaje:
            SECUGEN_ERROR_MESSAGES[code] ||
            `Servicio SGIBioSrv respondió con código ${code}. Verifique el driver del lector SecuGen.`,
        };
      }
    } catch {
      // Intentar siguiente URL candidata (p.ej. http://localhost:8000 en dev local)
    }
  }

  return {
    servicioActivo: false,
    lectorDetectado: false,
    urlActiva: null,
    dispositivo: null,
    mensaje:
      'No se pudo conectar con SecuGen WebAPI (SGIBioSrv) en esta PC (puertos 8443 y 8000 sin respuesta). Instale el driver SecuGen U20 y el servicio SecuGen WebAPI Client (64-bit) y asegúrese de que SGIBioSrv esté en ejecución.',
  };
}

export async function capturarHuellaSecuGen(options?: {
  endpointUrl?: string;
  timeoutMs?: number;
  calidadMinima?: number;
}): Promise<SecuGenCaptureResult> {
  const candidatas = obtenerUrlsCandidatas(options?.endpointUrl);
  const timeoutMs = options?.timeoutMs ?? 12000;
  const calidadMinima = options?.calidadMinima ?? 50;

  const params = new URLSearchParams();
  params.append('Timeout', String(timeoutMs));
  params.append('Quality', String(calidadMinima));
  params.append('licstr', '');
  params.append('templateFormat', 'ISO');
  params.append('imageWSQRate', '0.75');

  let response: Response | null = null;
  let urlUsada = candidatas[0];
  let ultimoError: any = null;

  for (const url of candidatas) {
    try {
      response = await postSecuGen(url, params.toString(), timeoutMs + 4000);
      urlUsada = url;
      break;
    } catch (err: any) {
      ultimoError = err;
      // Si fue timeout esperando dedo, no reintentar otro puerto
      if (err?.name === 'AbortError') break;
    }
  }

  if (!response) {
    if (ultimoError?.name === 'AbortError') {
      throw new Error(
        'Tiempo agotado esperando al lector SecuGen. Verifique que el servicio SGIBioSrv esté en ejecución y coloque el dedo sobre el sensor.',
      );
    }
    throw new Error(
      `No se pudo comunicar con el lector SecuGen (intentado en ${candidatas.join(' y ')}). Verifique que el Driver SecuGen U20 y SecuGen WebAPI (SGIBioSrv) estén instalados y corriendo en esta PC. Si usa HTTPS, abra ${SECUGEN_DEFAULT_URL} una vez para aceptar el certificado local.`,
    );
  }

  if (!response.ok) {
    throw new Error(`El servicio SecuGen WebAPI respondió con HTTP ${response.status}.`);
  }

  const data: any = await response.json();
  const errorCode = Number(data?.ErrorCode ?? -1);

  if (errorCode !== 0) {
    const detalle =
      SECUGEN_ERROR_MESSAGES[errorCode] ||
      `Error del lector SecuGen (código ${errorCode}). Verifique conexión USB y vuelva a colocar el dedo.`;
    throw new Error(detalle);
  }

  if (!data?.BMPBase64) {
    throw new Error('El lector SecuGen no devolvió la imagen de la huella (BMPBase64 vacío).');
  }

  const { pngBase64, pngDataUrl } = await bmpBase64ToPng(String(data.BMPBase64));

  const fabricante = String(data.Manufacturer || 'SecuGen').trim();
  const modelo = String(data.Model || 'USB Reader').trim();
  const serial = data.SerialNumber ? String(data.SerialNumber).trim() : null;
  const dispositivo = serial ? `${fabricante} ${modelo} (SN: ${serial})` : `${fabricante} ${modelo}`;

  return {
    pngBase64,
    pngDataUrl,
    templateBase64: data.TemplateBase64 ? String(data.TemplateBase64) : null,
    calidad: Number.isFinite(Number(data.ImageQuality)) ? Number(data.ImageQuality) : 0,
    nfiq:
      Number.isFinite(Number(data.NFIQ)) && Number(data.NFIQ) >= 1 && Number(data.NFIQ) <= 5
        ? Number(data.NFIQ)
        : null,
    dispositivo: dispositivo.slice(0, 150),
    serialNumber: serial,
    urlUsada,
  };
}
