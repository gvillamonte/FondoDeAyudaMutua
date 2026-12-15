import { applyEmailTestRedirect, getLocalTestEmailRedirect } from './email-redirect.util';

describe('email-redirect.util (Redirección segura de correos SOLO en entorno local)', () => {
  const makeConfig = (values: Record<string, string | undefined>) =>
    ({
      get: (key: string) => values[key],
    }) as any;

  it('redirige todos los correos a asistsistemas@cipcusco.org.pe en local, agrega [PRUEBA], banner y limpia cc/bcc', () => {
    const cfg = makeConfig({
      NODE_ENV: 'development',
      EMAIL_TEST_REDIRECT_TO: 'asistsistemas@cipcusco.org.pe',
    });

    const result = applyEmailTestRedirect(cfg, {
      from: 'notificaciones@cipcusco.org.pe',
      to: 'colegiado.real@gmail.com',
      cc: 'copia@gmail.com',
      bcc: 'oculta@gmail.com',
      subject: 'Confirmación de Entrega de Distintivo',
      html: '<html><body><p>Hola Ingeniero</p></body></html>',
      text: 'Hola Ingeniero',
    });

    expect(result.redirected).toBe(true);
    expect(result.originalTo).toBe('colegiado.real@gmail.com');
    expect(result.effectiveTo).toBe('asistsistemas@cipcusco.org.pe');
    expect(result.mailOptions.to).toBe('asistsistemas@cipcusco.org.pe');
    expect(result.mailOptions.cc).toBeUndefined();
    expect(result.mailOptions.bcc).toBeUndefined();
    expect(result.mailOptions.subject).toContain('[PRUEBA]');
    expect(result.mailOptions.subject).toContain('colegiado.real@gmail.com');
    expect(result.mailOptions.html).toContain('CORREO DE PRUEBA (ENTORNO LOCAL)');
    expect(result.mailOptions.html).toContain('colegiado.real@gmail.com');
    expect(result.mailOptions.text).toContain('CORREO DE PRUEBA (ENTORNO LOCAL)');
  });

  it('NUNCA redirige cuando NODE_ENV === "production", incluso si EMAIL_TEST_REDIRECT_TO está configurada', () => {
    const cfg = makeConfig({
      NODE_ENV: 'production',
      EMAIL_TEST_REDIRECT_TO: 'asistsistemas@cipcusco.org.pe',
    });

    expect(getLocalTestEmailRedirect(cfg)).toBeNull();

    const original = {
      from: 'notificaciones@cipcusco.org.pe',
      to: 'colegiado.real@gmail.com',
      subject: 'Confirmación oficial',
      html: '<p>Mensaje</p>',
    };
    const result = applyEmailTestRedirect(cfg, original);

    expect(result.redirected).toBe(false);
    expect(result.mailOptions.to).toBe('colegiado.real@gmail.com');
    expect(result.mailOptions.subject).toBe('Confirmación oficial');
    expect(result.mailOptions.html).toBe('<p>Mensaje</p>');
  });

  it('no modifica el correo si EMAIL_TEST_REDIRECT_TO está vacía en local', () => {
    const cfg = makeConfig({
      NODE_ENV: 'development',
      EMAIL_TEST_REDIRECT_TO: '',
    });

    const result = applyEmailTestRedirect(cfg, {
      to: 'colegiado@gmail.com',
      subject: 'Aviso',
    });

    expect(result.redirected).toBe(false);
    expect(result.mailOptions.to).toBe('colegiado@gmail.com');
    expect(result.mailOptions.subject).toBe('Aviso');
  });
});
