import { BadRequestException } from '@nestjs/common';
import { parseUserId, parseUserIdList, requireUserId } from './user-id.util';

describe('user-id.util', () => {
  it('parseUserId convierte enteros positivos y strings numéricos', () => {
    expect(parseUserId(2)).toBe(2);
    expect(parseUserId('2')).toBe(2);
    expect(parseUserId(' 42 ')).toBe(42);
  });

  it('parseUserId retorna null para UUIDs, ceros, negativos, textos o vacíos', () => {
    expect(parseUserId(null)).toBeNull();
    expect(parseUserId(undefined)).toBeNull();
    expect(parseUserId('')).toBeNull();
    expect(parseUserId(0)).toBeNull();
    expect(parseUserId(-5)).toBeNull();
    expect(parseUserId('Sistema')).toBeNull();
    expect(parseUserId('00000000-0000-0000-0000-000000000001')).toBeNull();
    expect(parseUserId('2.5')).toBeNull();
  });

  it('requireUserId devuelve entero válido o lanza BadRequestException', () => {
    expect(requireUserId('7')).toBe(7);
    expect(() => requireUserId('abc')).toThrow(BadRequestException);
    expect(() => requireUserId(0)).toThrow(BadRequestException);
  });

  it('parseUserIdList filtra valores inválidos y deduplica enteros', () => {
    expect(parseUserIdList([2, '2', '5', 'Sistema', null, '00000000-0000-0000-0000-000000000001', 5])).toEqual([2, 5]);
  });
});
