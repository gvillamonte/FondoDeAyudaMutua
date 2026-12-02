import type { Request } from 'express';

/**
 * Extrae la IP del cliente de forma segura sin confiar ciegamente en headers
 * X-Forwarded-For falsificables cuando Express no está detrás de un proxy de confianza.
 * Cuando `TRUST_PROXY=true` está habilitado en main.ts, Express resuelve `req.ip`
 * usando únicamente los saltos confiables configurados.
 */
export function extractClientIp(req: Request | any): string {
  if (!req) return 'unknown';

  const rawIp =
    (typeof req.ip === 'string' && req.ip.trim()) ||
    (typeof req.socket?.remoteAddress === 'string' && req.socket.remoteAddress.trim()) ||
    'unknown';

  // Normalizar prefijo IPv4-mapped IPv6 (::ffff:127.0.0.1 -> 127.0.0.1)
  const normalized = rawIp.startsWith('::ffff:') ? rawIp.slice(7) : rawIp;
  return normalized.slice(0, 45);
}
