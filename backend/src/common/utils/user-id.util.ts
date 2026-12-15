import { BadRequestException } from '@nestjs/common';

/**
 * Convierte un identificador de usuario (number o string numérico) a entero positivo (> 0).
 * Retorna null si el valor es nulo, vacío o no representa un entero positivo válido
 * (ej. registros históricos con UUID o 'Sistema').
 */
export function parseUserId(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  const raw = String(value).trim();
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Igual que parseUserId, pero lanza BadRequestException si el identificador no es válido.
 */
export function requireUserId(value: unknown, label = 'usuario'): number {
  const parsed = parseUserId(value);
  if (parsed === null) {
    throw new BadRequestException(`El ID de ${label} '${String(value ?? '')}' no es válido`);
  }
  return parsed;
}

/**
 * Filtra y deduplica una colección heterogénea devolviendo solo IDs enteros positivos.
 */
export function parseUserIdList(values: Iterable<unknown>): number[] {
  const result = new Set<number>();
  for (const v of values) {
    const parsed = parseUserId(v);
    if (parsed !== null) {
      result.add(parsed);
    }
  }
  return Array.from(result);
}
