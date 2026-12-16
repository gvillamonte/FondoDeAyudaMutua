import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import {
  applyEmailTestRedirect,
  getLocalTestEmailRedirect,
} from '../common/utils/email-redirect.util';

export interface EntregaEmailPayload {
  codigoEntrega: string;
  numeroVale?: string | null;
  numeroPadron?: string | null;
  nombreCompleto: string;
  dni: string;
  cip: string;
  capitulo: string;
  emailDestino: string;
  fechaEntrega: Date;
  items: {
    tipoItem: string;
    nombreItem: string;
    entregado: boolean;
    codigoReferencia?: string | null;
  }[];
  usuarioEntregaNombre: string;
  estadoEntrega: string;
  observaciones?: string | null;
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

@Injectable()
export class DistintivoEmailService {
  private readonly logger = new Logger(DistintivoEmailService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(private readonly configService: ConfigService) {
    this.initTransporter();
  }

  private initTransporter() {
    const host = this.configService.get<string>('SMTP_HOST');
    const port = Number(this.configService.get<number>('SMTP_PORT', 465));
    const secure = this.configService.get<string>('SMTP_SECURE', 'true') === 'true' || port === 465;
    const user = this.configService.get<string>('SMTP_USER');
    const pass = this.configService.get<string>('SMTP_PASS');
    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    const tlsRejectEnv = this.configService.get<string>('SMTP_TLS_REJECT_UNAUTHORIZED');
    const rejectUnauthorized =
      tlsRejectEnv !== undefined && tlsRejectEnv !== ''
        ? tlsRejectEnv.toLowerCase() !== 'false'
        : isProd;

    if (host && user && pass) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure,
        auth: { user, pass },
        tls: { rejectUnauthorized },
        connectionTimeout: 8000,
        greetingTimeout: 8000,
        socketTimeout: 12000,
      });
      this.logger.log(`SMTP Distintivo configurado en ${host}:${port} (${user})`);
      const redirectTo = getLocalTestEmailRedirect(this.configService);
      if (redirectTo) {
        this.logger.warn(
          `[MODO PRUEBA LOCAL] Todos los correos de Distintivo serán redirigidos a ${redirectTo} (etiquetados con [PRUEBA]).`,
        );
      }
    } else {
      this.logger.warn(
        'SMTP_HOST/SMTP_USER/SMTP_PASS no configurados para DistintivoEmailService. El envío fallará controladamente hasta configurar SMTP.',
      );
    }
  }

  private getRemitente(): string {
    return (
      this.configService.get<string>('SMTP_FROM') ||
      '"Colegio de Ingenieros del Perú - CD Cusco" <notificaciones@cipcusco.org.pe>'
    );
  }

  construirAsunto(payload: EntregaEmailPayload): string {
    return `Confirmación de Entrega de Distintivo Institucional (${payload.codigoEntrega}) — CIP ${payload.cip}`;
  }

  construirHtml(payload: EntregaEmailPayload): string {
    const fechaFormateada = payload.fechaEntrega.toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });

    const itemsHtml = payload.items
      .filter((i) => i.entregado)
      .map((i) => {
        const ref = i.codigoReferencia
          ? ` <span style="color:#475569;font-family:monospace;">(Código/QR: ${escapeHtml(i.codigoReferencia)})</span>`
          : '';
        return `<li style="margin:6px 0;color:#1E293B;"><strong>${escapeHtml(i.nombreItem)}</strong>${ref}</li>`;
      })
      .join('');

    const obsBlock = payload.observaciones?.trim()
      ? `<tr>
          <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;width:36%;">Observaciones</td>
          <td style="padding:8px 12px;color:#1E293B;border:1px solid #E2E8F0;">${escapeHtml(payload.observaciones.trim())}</td>
        </tr>`
      : '';

    return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><title>Confirmación de Entrega de Distintivo</title></head>
<body style="margin:0;padding:24px;background:#F8FAFC;font-family:Inter,Arial,Helvetica,sans-serif;color:#1E293B;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background:#8f0404;color:#FFFFFF;padding:20px 24px;">
        <div style="font-size:12px;letter-spacing:0.8px;text-transform:uppercase;opacity:0.9;">Colegio de Ingenieros del Perú — Consejo Departamental Cusco</div>
        <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;">Constancia de Entrega de Distintivo Institucional</h1>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;">
        <p style="margin:0 0 14px;font-size:14px;line-height:1.5;">
          Estimado(a) <strong>Ing. ${escapeHtml(payload.nombreCompleto)}</strong>,
        </p>
        <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#334155;">
          Le confirmamos que la entrega de su <strong>Distintivo Institucional</strong> ha sido registrada satisfactoriamente en nuestro sistema. A continuación encontrará el detalle oficial de su recepción:
        </p>

        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;font-size:13px;margin-bottom:18px;">
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;width:36%;">Código de Entrega</td>
            <td style="padding:8px 12px;color:#1E293B;font-weight:700;font-family:monospace;border:1px solid #E2E8F0;">${escapeHtml(payload.codigoEntrega)}</td>
          </tr>
          ${
            payload.numeroVale
              ? `<tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">N° de Vale (Ticket)</td>
            <td style="padding:8px 12px;color:#1E293B;font-weight:700;font-family:monospace;border:1px solid #E2E8F0;">${escapeHtml(payload.numeroVale)}</td>
          </tr>`
              : ''
          }
          ${
            payload.numeroPadron
              ? `<tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">N° de Padrón (Vitalicio)</td>
            <td style="padding:8px 12px;color:#1E293B;font-weight:700;font-family:monospace;border:1px solid #E2E8F0;">${escapeHtml(payload.numeroPadron)}</td>
          </tr>`
              : ''
          }
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">Nombre Completo</td>
            <td style="padding:8px 12px;color:#1E293B;border:1px solid #E2E8F0;">${escapeHtml(payload.nombreCompleto)}</td>
          </tr>
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">DNI</td>
            <td style="padding:8px 12px;color:#1E293B;font-family:monospace;border:1px solid #E2E8F0;">${escapeHtml(payload.dni)}</td>
          </tr>
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">N° CIP</td>
            <td style="padding:8px 12px;color:#1E293B;font-family:monospace;border:1px solid #E2E8F0;">${escapeHtml(payload.cip)}</td>
          </tr>
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">Capítulo</td>
            <td style="padding:8px 12px;color:#1E293B;border:1px solid #E2E8F0;">${escapeHtml(payload.capitulo || 'No registrado')}</td>
          </tr>
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">Fecha y Hora de Entrega</td>
            <td style="padding:8px 12px;color:#1E293B;border:1px solid #E2E8F0;">${escapeHtml(fechaFormateada)}</td>
          </tr>
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">Registrado / Entregado por</td>
            <td style="padding:8px 12px;color:#1E293B;border:1px solid #E2E8F0;">${escapeHtml(payload.usuarioEntregaNombre)}</td>
          </tr>
          <tr>
            <td style="padding:8px 12px;background:#F8FAFC;color:#64748B;font-weight:600;border:1px solid #E2E8F0;">Estado de Entrega</td>
            <td style="padding:8px 12px;color:#16A34A;font-weight:700;border:1px solid #E2E8F0;">${escapeHtml(payload.estadoEntrega)}</td>
          </tr>
          ${obsBlock}
        </table>

        <div style="background:#F8FAFC;border:1px solid #E2E8F0;border-left:4px solid #8f0404;border-radius:6px;padding:14px 16px;margin-bottom:18px;">
          <div style="font-size:13px;font-weight:700;color:#1E293B;margin-bottom:6px;">Detalle del Producto Entregado:</div>
          <ul style="margin:0;padding-left:18px;font-size:13px;">
            ${itemsHtml}
          </ul>
        </div>

        <p style="margin:0 0 12px;font-size:12px;color:#64748B;line-height:1.5;">
          Por seguridad y protección de datos personales, este correo constituye únicamente una constancia informativa de su entrega y no adjunta datos biométricos ni firma manuscrita.
        </p>
        <p style="margin:0;font-size:13px;color:#1E293B;font-weight:600;">
          Atentamente,<br/>
          Colegio de Ingenieros del Perú — Consejo Departamental Cusco
        </p>
      </td>
    </tr>
    <tr>
      <td style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:12px 24px;font-size:11px;color:#64748B;text-align:center;">
        Mensaje enviado automáticamente desde notificaciones@cipcusco.org.pe — Por favor no responda a este correo.
      </td>
    </tr>
  </table>
</body>
</html>`;
  }

  async enviarConfirmacionEntrega(
    payload: EntregaEmailPayload,
  ): Promise<{ sent: boolean; asunto: string; error: string | null }> {
    const asunto = this.construirAsunto(payload);
    const html = this.construirHtml(payload);

    if (!this.transporter) {
      return {
        sent: false,
        asunto,
        error: 'Servicio SMTP no configurado (verifique SMTP_HOST, SMTP_USER y SMTP_PASS en el servidor).',
      };
    }

    try {
      const { mailOptions, redirected, originalTo, effectiveTo } = applyEmailTestRedirect(
        this.configService,
        {
          from: this.getRemitente(),
          to: payload.emailDestino,
          subject: asunto,
          html,
        },
      );
      await this.transporter.sendMail(mailOptions);
      if (redirected) {
        this.logger.warn(
          `[MODO PRUEBA LOCAL] Correo de distintivo interceptado (original: ${originalTo}) y enviado a ${effectiveTo}.`,
        );
      }
      return { sent: true, asunto: mailOptions.subject, error: null };
    } catch (err: any) {
      const msg = String(err?.message || 'Error desconocido al enviar correo SMTP');
      this.logger.error(`[DistintivoEmailService] Error enviando correo a ${payload.emailDestino}: ${msg}`);
      return { sent: false, asunto, error: msg };
    }
  }

  private escapeHtml(raw: string): string {
    return String(raw || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  async enviarCodigoAutorizacionTercero(payload: {
    emailDestino: string;
    nombreCompleto: string;
    cip: string;
    terceroDni: string;
    terceroNombreCompleto: string;
    terceroParentesco?: string | null;
    codigoOtp: string;
    codigoVerificacion: string;
    urlVerificacion: string;
    expiraMinutos: number;
  }): Promise<{ sent: boolean; error: string | null }> {
    const asunto = `CIP Cusco — Código de Autorización Entrega a Tercero (CIP ${payload.cip})`;
    const html = `
      <div style="font-family: Inter, Arial, sans-serif; color: #1E293B; max-width: 600px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden;">
        <div style="background: #8f0404; color: #FFFFFF; padding: 16px 20px;">
          <h2 style="margin: 0; font-size: 16px;">Colegio de Ingenieros del Perú — Consejo Departamental Cusco</h2>
          <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.9;">Autorización de Entrega de Distintivo a Tercero (Carta Poder)</p>
        </div>
        <div style="padding: 20px; background: #FFFFFF; font-size: 14px; line-height: 1.5;">
          <p>Estimado(a) Ing. <strong>${this.escapeHtml(payload.nombreCompleto)}</strong> (CIP <strong>${this.escapeHtml(payload.cip)}</strong>):</p>
          <p>Se ha solicitado la entrega de su distintivo institucional mediante <strong>Carta Poder</strong> a favor de:</p>
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 6px; padding: 12px; margin: 12px 0;">
            <div><strong>Persona que recoge:</strong> ${this.escapeHtml(payload.terceroNombreCompleto)}</div>
            <div><strong>DNI:</strong> ${this.escapeHtml(payload.terceroDni)}</div>
            ${payload.terceroParentesco ? `<div><strong>Vínculo:</strong> ${this.escapeHtml(payload.terceroParentesco)}</div>` : ''}
          </div>
          <p>Su código de autorización (válido por ${payload.expiraMinutos} minutos) es:</p>
          <div style="text-align: center; margin: 16px 0;">
            <span style="display: inline-block; font-size: 26px; font-weight: 700; letter-spacing: 6px; color: #8f0404; background: #FEF2F2; border: 1px solid #FECACA; padding: 10px 22px; border-radius: 8px; font-family: monospace;">
              ${this.escapeHtml(payload.codigoOtp)}
            </span>
          </div>
          <p style="font-size: 13px; color: #64748B;">
            Código de seguimiento para verificación en plataforma: <strong>${this.escapeHtml(payload.codigoVerificacion)}</strong><br/>
            Enlace de verificación: <a href="${this.escapeHtml(payload.urlVerificacion)}" style="color: #8f0404;">${this.escapeHtml(payload.urlVerificacion)}</a>
          </p>
        </div>
      </div>
    `;

    if (!this.transporter) {
      return { sent: false, error: 'Servicio SMTP no configurado.' };
    }

    try {
      const { mailOptions } = applyEmailTestRedirect(this.configService, {
        from: this.getRemitente(),
        to: payload.emailDestino,
        subject: asunto,
        html,
      });
      await this.transporter.sendMail(mailOptions);
      return { sent: true, error: null };
    } catch (err: any) {
      return { sent: false, error: String(err?.message || 'Error enviando correo SMTP') };
    }
  }

  async enviarEnlacePreregistroTercero(payload: {
    emailDestino: string;
    nombreCompleto: string;
    cip: string;
    urlSubida: string;
    expiraMinutos: number;
  }): Promise<{ sent: boolean; error: string | null }> {
    const asunto = `CIP Cusco — Enlace para autorizar entrega a tercero (CIP ${payload.cip})`;
    const html = `
      <div style="font-family: Inter, Arial, sans-serif; color: #1E293B; max-width: 600px; margin: 0 auto; border: 1px solid #E2E8F0; border-radius: 8px; overflow: hidden;">
        <div style="background: #8f0404; color: #FFFFFF; padding: 18px 22px;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; opacity: 0.9;">Colegio de Ingenieros del Perú — CD Cusco</div>
          <h2 style="margin: 6px 0 0; font-size: 17px;">Autorización de Entrega de Distintivo a Tercero</h2>
        </div>
        <div style="padding: 22px; background: #FFFFFF; font-size: 14px; line-height: 1.55;">
          <p style="margin-top: 0;">Estimado(a) Ing. <strong>${this.escapeHtml(payload.nombreCompleto)}</strong> (CIP <strong>${this.escapeHtml(payload.cip)}</strong>):</p>
          <p>Usted solicitó un enlace seguro para autorizar a un tercero a recoger su Distintivo Institucional y subir sus documentos de respaldo (<strong>Carta Poder</strong>, <strong>copia de su DNI</strong> y <strong>copia del DNI de quien recoge</strong>).</p>
          <p style="margin: 18px 0; text-align: center;">
            <a href="${this.escapeHtml(payload.urlSubida)}" style="display: inline-block; background: #8f0404; color: #FFFFFF; text-decoration: none; font-weight: 700; padding: 12px 22px; border-radius: 6px;">
              Subir Documentos y Aceptar Autorización
            </a>
          </p>
          <p style="font-size: 12px; color: #64748B;">
            Si el botón no funciona, copie y pegue este enlace en su navegador:<br />
            <a href="${this.escapeHtml(payload.urlSubida)}" style="color: #8f0404; word-break: break-all;">${this.escapeHtml(payload.urlSubida)}</a>
          </p>
          <p style="font-size: 12px; color: #64748B; margin-bottom: 0;">
            Este enlace personal tiene una vigencia de <strong>${payload.expiraMinutos} minutos</strong>. Si usted no solicitó este trámite, ignore este mensaje.
          </p>
        </div>
      </div>
    `;

    if (!this.transporter) {
      return { sent: false, error: 'Servicio SMTP no configurado.' };
    }

    try {
      const { mailOptions } = applyEmailTestRedirect(this.configService, {
        from: this.getRemitente(),
        to: payload.emailDestino,
        subject: asunto,
        html,
      });
      await this.transporter.sendMail(mailOptions);
      return { sent: true, error: null };
    } catch (err: any) {
      return { sent: false, error: String(err?.message || 'Error enviando correo SMTP') };
    }
  }
}
