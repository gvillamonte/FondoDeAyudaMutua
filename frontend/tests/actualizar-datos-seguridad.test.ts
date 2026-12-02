import { describe, it, expect } from 'vitest';
import {
  validarEmail,
  validarCelular,
  validarFechas,
  detectarSexoPorNombre,
  normalizarEstadoCivil,
} from '../src/lib/validadores-actualizacion';

describe('Validadores y reglas cliente de Actualización de Datos', () => {
  it('rechaza correos temporales o ficticios y acepta correos válidos', () => {
    expect(validarEmail('test@gmail.com').valido).toBe(false);
    expect(validarEmail('usuario@yopmail.com').valido).toBe(false);
    expect(validarEmail('ing.perez@cipcusco.org.pe').valido).toBe(true);
  });

  it('valida celulares peruanos de 9 dígitos que inicien en 9 y bloquea números de prueba', () => {
    expect(validarCelular('984123456', '+51').valido).toBe(true);
    expect(validarCelular('999999999', '+51').valido).toBe(false);
    expect(validarCelular('884123456', '+51').valido).toBe(false);
    expect(validarCelular('98412345', '+51').valido).toBe(false);
  });

  it('valida coherencia entre fecha de nacimiento y fecha de colegiatura (>= 18 años)', () => {
    expect(validarFechas('1988-05-15', '2015-06-20').valido).toBe(true);
    expect(validarFechas('2005-05-15', '2015-06-20').valido).toBe(false);
    expect(validarFechas('2016-01-01', '2015-06-20').valido).toBe(false);
  });

  it('normaliza códigos y textos de estado civil sin inventar valores si viene vacío', () => {
    expect(normalizarEstadoCivil('', '')).toBe('');
    expect(normalizarEstadoCivil('CASADO', '2')).toBe('Casado(a)');
    expect(normalizarEstadoCivil('', '4')).toBe('Divorciado(a)');
  });

  it('detecta sexo solo como sugerencia y respeta nombres ambiguos preservando el padrón', () => {
    expect(detectarSexoPorNombre('ANDREA LOPEZ', 'F').sexoDetectado).toBe('F');
    expect(detectarSexoPorNombre('JUAN CARLOS', '').sexoDetectado).toBe('M');
  });
});
