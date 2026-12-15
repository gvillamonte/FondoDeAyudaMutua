import { ConfigService } from '@nestjs/config';

export interface EmailRedirectResult<T extends Record<string, any>> {
  mailOptions: T;
  redirected: boolean;
  originalTo: string;
  effectiveTo: string;
}

function escapeBannerHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatToField(to: any): string {
  if (Array.isArray(to)) return to.map((v) => String(v || '').trim()).filter(Boolean).join(', ');
  return String(to || '').trim();
}

/**
 * Obtiene el correo de redirección de pruebas SOLO en entornos no productivos
 * (`NODE_ENV !== 'production'`). En producción siempre devuelve `null` para
 * garantizar que los correos reales nunca se redirijan por accidente.
 */
export function getLocalTestEmailRedirect(configService?: ConfigService): string | null {
  const nodeEnv = String(
    configService?.get<string>('NODE_ENV') ?? process.env.NODE_ENV ?? 'development',
  )
    .trim()
    .toLowerCase();

  if (nodeEnv === 'production') {
    return null;
  }

  const raw = String(
    configService?.get<string>('EMAIL_TEST_REDIRECT_TO') ??
      process.env.EMAIL_TEST_REDIRECT_TO ??
      '',
  ).trim();

  if (!raw || !raw.includes('@')) {
    return null;
  }

  return raw;
}

/**
 * Aplica redirección de correos salientes hacia el buzón de pruebas configurado
 * EXCLUSIVAMENTE en entorno local (`NODE_ENV !== 'production'`), marcando el
 * asunto con `[PRUEBA]` y agregando un banner visible con el destinatario original.
 */
export function applyEmailTestRedirect<T extends Record<string, any>>(
  configService: ConfigService | undefined,
  mailOptions: T,
): EmailRedirectResult<T> {
  const originalTo = formatToField(mailOptions.to);
  const redirectTo = getLocalTestEmailRedirect(configService);

  if (!redirectTo) {
    return {
      mailOptions,
      redirected: false,
      originalTo,
      effectiveTo: originalTo,
    };
  }

  const rawSubject = String(mailOptions.subject || '').trim();
  const hasPruebaTag = /^\[PRUEBA\b/i.test(rawSubject);
  const subjectWithTag = hasPruebaTag ? rawSubject : `[PRUEBA] ${rawSubject}`;
  const subjectFinal =
    originalTo && !subjectWithTag.includes(originalTo)
      ? `${subjectWithTag} (Destinatario original: ${originalTo})`
      : subjectWithTag;

  const bannerHtml = `
<div style="background:#FFFBEB;border:2px solid #D97706;border-left:6px solid #8f0404;border-radius:6px;padding:12px 16px;margin:0 auto 16px;max-width:640px;font-family:Arial,Helvetica,sans-serif;color:#1E293B;font-size:12px;line-height:1.5;">
  <div style="font-weight:800;color:#8f0404;text-transform:uppercase;letter-spacing:0.4px;margin-bottom:4px;">
    CORREO DE PRUEBA (ENTORNO LOCAL)
  </div>
  <div>
    Este correo fue interceptado en el entorno local para evitar envíos a colegiados reales.<br/>
    <strong>Destinatario original bloqueado:</strong> <span style="font-family:monospace;">${escapeBannerHtml(originalTo || 'No especificado')}</span><br/>
    <strong>Redirigido a:</strong> <span style="font-family:monospace;">${escapeBannerHtml(redirectTo)}</span>
  </div>
</div>`;

  let nextHtml = mailOptions.html;
  if (typeof nextHtml === 'string' && nextHtml.trim().length > 0) {
    if (/<body[^>]*>/i.test(nextHtml)) {
      nextHtml = nextHtml.replace(/<body([^>]*)>/i, `<body$1>${bannerHtml}`);
    } else {
      nextHtml = `${bannerHtml}${nextHtml}`;
    }
  }

  let nextText = mailOptions.text;
  if (typeof nextText === 'string' && nextText.trim().length > 0) {
    nextText =
      `=== CORREO DE PRUEBA (ENTORNO LOCAL) ===\n` +
      `Destinatario original bloqueado: ${originalTo || 'No especificado'}\n` +
      `Redirigido a: ${redirectTo}\n` +
      `========================================\n\n` +
      nextText;
  }

  const updated: Record<string, any> = {
    ...mailOptions,
    to: redirectTo,
    subject: subjectFinal,
    ...(nextHtml !== undefined ? { html: nextHtml } : {}),
    ...(nextText !== undefined ? { text: nextText } : {}),
  };
  delete updated.cc;
  delete updated.bcc;

  return {
    mailOptions: updated as T,
    redirected: true,
    originalTo,
    effectiveTo: redirectTo,
  };
}
