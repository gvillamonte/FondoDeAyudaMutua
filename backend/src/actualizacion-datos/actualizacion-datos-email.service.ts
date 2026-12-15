import { Injectable, Logger, Optional, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import * as fs from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { ActualizarEmailConfigDto } from './dto/actualizacion-datos-email-config.dto';
import {
  applyEmailTestRedirect,
  getLocalTestEmailRedirect,
} from '../common/utils/email-redirect.util';

export function escapeHtml(value: string | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface CambioCampoEmail {
  campo: string;
  anterior: string;
  nuevo: string;
}

export interface DatosActualizadosEmailParams {
  cip: string;
  dni: string;
  nombres: string;
  fechaIngreso?: string | null;
  fechaUltimoPago?: string | null;
  email: string;
  correoAnterior?: string | null;
  cambiosRealizados?: CambioCampoEmail[];
  celular: string;
  fechaNacimiento?: string | null;
  sexo?: string | null;
  estadoCivil?: string | null;
  departamento?: string | null;
  provincia?: string | null;
  distrito?: string | null;
  direccion?: string | null;
  referencia?: string | null;
  fechaRegistro: Date | string;
  idOperacion: string;
  codigoVerificacion?: string | null;
}

export interface ActualizacionEmailConfig {
  asunto: string;
  nombreRemitente: string;
  correoRemitente?: string;
  colorPrimario: string;
  colorSecundario: string;
  colorFondo: string;
  colorTexto: string;
  colorBorde: string;
  colorAlertaBg: string;
  colorAlertaTexto: string;
  tituloInstitucional: string;
  subtituloInstitucional: string;
  mensajeBienvenida: string;
  avisoSeguridad: string;
  piePagina: string;
  logoTipo: 'default' | 'custom' | 'none';
  logoBase64?: string | null;
  logoMime?: string | null;
  logoFilename?: string | null;
  logoUrl?: string | null;
  logoAncho?: number;
  logoAlto?: number;
  usarCodigoPersonalizado: boolean;
  codigoHtmlPersonalizado?: string | null;
  updatedAt?: string;
  updatedBy?: string;
}

export const CONFIG_EMAIL_CLAVE = 'ACTUALIZACION_DATOS_EMAIL_CONFIG';

export const NOMBRE_INSTITUCIONAL_OFICIAL =
  'Colegio de Ingenieros del Perú - Consejo Departamental Cusco';

export const CONFIG_EMAIL_DEFAULT: ActualizacionEmailConfig = {
  asunto: 'Constancia de Actualización de Datos - CIP {{cip}} ({{nombres}})',
  nombreRemitente: NOMBRE_INSTITUCIONAL_OFICIAL,
  correoRemitente: '',
  colorPrimario: '#781622', // Rojo Granate CIP Cusco
  colorSecundario: '#1E293B',
  colorFondo: '#F8FAFC',
  colorTexto: '#1E293B',
  colorBorde: '#E2E8F0',
  colorAlertaBg: '#FEF2F2',
  colorAlertaTexto: '#991B1B',
  tituloInstitucional: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
  subtituloInstitucional: 'Actualización de Datos de Colegiados',
  mensajeBienvenida:
    'Le confirmamos que sus datos de contacto, residencia y filiación han sido actualizados satisfactoriamente en el padrón del Colegio de Ingenieros del Perú - Consejo Departamental Cusco. A continuación, se detalla el resumen de la información registrada:',
  avisoSeguridad:
    'Aviso de Seguridad: Si usted no reconoció esta operación o detecta alguna inconsistencia, comuníquese de inmediato a sistemas@cipcusco.org.pe / asistsistemas@cipcusco.org.pe o al WhatsApp +51 989 142 651. Por seguridad, deberá esperar 2 horas antes de realizar otra edición (o 24 horas si supera 2 ediciones recientes).',
  piePagina:
    'Colegio de Ingenieros del Perú - Consejo Departamental Cusco\nEste mensaje ha sido generado automáticamente, por favor no responda a esta dirección de correo.',
  logoTipo: 'default',
  logoBase64: null,
  logoMime: 'image/png',
  logoFilename: 'logo-cip.png',
  logoUrl: null,
  logoAncho: 180,
  logoAlto: 75,
  usarCodigoPersonalizado: false,
  codigoHtmlPersonalizado: null,
};

@Injectable()
export class ActualizacionDatosEmailService {
  private readonly logger = new Logger(ActualizacionDatosEmailService.name);
  private transporter: nodemailer.Transporter | null = null;

  constructor(
    private configService: ConfigService,
    @Optional() private prisma?: PrismaService,
  ) {
    this.initTransporter();
  }

  private initTransporter() {
    const host = this.configService.get<string>('SMTP_HOST');
    const port = Number(this.configService.get<number>('SMTP_PORT', 587));
    const secure = this.configService.get<string>('SMTP_SECURE', 'false') === 'true' || port === 465;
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
        tls: {
          rejectUnauthorized,
        },
      });
      this.logger.log(`Servicio SMTP configurado para host: ${host}:${port} (TLS estricto: ${rejectUnauthorized})`);
      const redirectTo = getLocalTestEmailRedirect(this.configService);
      if (redirectTo) {
        this.logger.warn(
          `[MODO PRUEBA LOCAL] Todos los correos de Actualización de Datos serán redirigidos a ${redirectTo} (etiquetados con [PRUEBA]).`,
        );
      }
    } else {
      this.logger.warn(
        'Variables SMTP_HOST, SMTP_USER o SMTP_PASS no configuradas. Los correos se registrarán en modo simulación.',
      );
    }
  }

  isSmtpConfigured(): boolean {
    return this.transporter !== null;
  }

  /**
   * Obtiene la configuración del correo desde fam_configuracion,
   * o retorna la predeterminada si no existe.
   */
  async obtenerConfiguracion(): Promise<ActualizacionEmailConfig> {
    if (this.prisma) {
      try {
        const item = await this.prisma.famConfiguracion.findUnique({
          where: { clave: CONFIG_EMAIL_CLAVE },
        });
        if (item?.valor) {
          const parsed = JSON.parse(item.valor);
          const config: ActualizacionEmailConfig = {
            ...CONFIG_EMAIL_DEFAULT,
            ...parsed,
          };
          if (config.nombreRemitente && /CD\s+Cusco|Fondo de Ayuda|FAM/i.test(config.nombreRemitente)) {
            config.nombreRemitente = NOMBRE_INSTITUCIONAL_OFICIAL;
          }
          if (config.tituloInstitucional && /CD\s+Cusco|Fondo de Ayuda|FAM/i.test(config.tituloInstitucional)) {
            config.tituloInstitucional = NOMBRE_INSTITUCIONAL_OFICIAL;
          }
          if (config.subtituloInstitucional && /Fondo de Ayuda Mutua|FAM/i.test(config.subtituloInstitucional)) {
            config.subtituloInstitucional = config.subtituloInstitucional
              .replace(/\s*[—–-]\s*Fondo de Ayuda Mutua/gi, '')
              .replace(/Fondo de Ayuda Mutua/gi, '')
              .trim();
          }
          if (config.piePagina && /Fondo de Ayuda Mutua|Sistema de Gestión y Actualización|—\s*Consejo Departamental/i.test(config.piePagina)) {
            config.piePagina = CONFIG_EMAIL_DEFAULT.piePagina;
          }
          return config;
        }
      } catch (err: any) {
        this.logger.warn(`Error al leer configuración de correo: ${err.message}`);
      }
    }
    return { ...CONFIG_EMAIL_DEFAULT };
  }

  /**
   * Guarda o actualiza la configuración del correo.
   */
  async guardarConfiguracion(
    dto: ActualizarEmailConfigDto,
    username: string,
  ): Promise<ActualizacionEmailConfig> {
    if (!this.prisma) {
      throw new BadRequestException('Base de datos no disponible');
    }

    const configCompleta: ActualizacionEmailConfig = {
      ...CONFIG_EMAIL_DEFAULT,
      ...dto,
      updatedAt: new Date().toISOString(),
      updatedBy: username,
    };

    const valorJson = JSON.stringify(configCompleta);

    await this.prisma.famConfiguracion.upsert({
      where: { clave: CONFIG_EMAIL_CLAVE },
      update: {
        valor: valorJson,
        descripcion: 'Configuración y plantilla del correo de actualización de datos de colegiados',
        activo: true,
      },
      create: {
        clave: CONFIG_EMAIL_CLAVE,
        valor: valorJson,
        grupo: 'ACTUALIZACION_DATOS',
        descripcion: 'Configuración y plantilla del correo de actualización de datos de colegiados',
        activo: true,
      },
    });

    this.logger.log(`Configuración de correo de actualización guardada por ${username}`);
    return configCompleta;
  }

  /**
   * Restaura la configuración a los valores de fábrica.
   */
  async restaurarConfiguracion(username: string): Promise<ActualizacionEmailConfig> {
    if (!this.prisma) {
      return { ...CONFIG_EMAIL_DEFAULT };
    }

    const configDefault: ActualizacionEmailConfig = {
      ...CONFIG_EMAIL_DEFAULT,
      updatedAt: new Date().toISOString(),
      updatedBy: username,
    };

    await this.prisma.famConfiguracion.upsert({
      where: { clave: CONFIG_EMAIL_CLAVE },
      update: {
        valor: JSON.stringify(configDefault),
        activo: true,
      },
      create: {
        clave: CONFIG_EMAIL_CLAVE,
        valor: JSON.stringify(configDefault),
        grupo: 'ACTUALIZACION_DATOS',
        descripcion: 'Configuración y plantilla del correo de actualización de datos de colegiados',
        activo: true,
      },
    });

    return configDefault;
  }

  /**
   * Obtiene el logo institucional del CIP (mismo origen que Estados de Habilidad)
   */
  async obtenerLogoCip(): Promise<{ buffer: Buffer; filename: string; mime: string } | null> {
    if (this.prisma) {
      try {
        const cfg = await this.prisma.famConfiguracion.findUnique({
          where: { clave: 'LOGO_CIP' },
        });
        if (cfg?.valor) {
          const parsed = JSON.parse(cfg.valor);
          if (parsed?.data) {
            return {
              buffer: Buffer.from(parsed.data, 'base64'),
              filename: parsed.filename || 'Logo.jpeg',
              mime: parsed.mime || 'image/jpeg',
            };
          }
        }
      } catch (err: any) {
        this.logger.warn(`No se pudo leer LOGO_CIP de la base de datos: ${err.message}`);
      }
    }

    const posiblesRutas: Array<{ ruta: string; filename: string; mime: string }> = [
      { ruta: path.join(process.cwd(), 'assets', 'logo-cip.png'), filename: 'logo-cip.png', mime: 'image/png' },
      { ruta: path.join(process.cwd(), '..', 'frontend', 'public', 'logo-cip.png'), filename: 'logo-cip.png', mime: 'image/png' },
      { ruta: path.join(__dirname, '..', '..', 'assets', 'logo-cip.png'), filename: 'logo-cip.png', mime: 'image/png' },
      { ruta: path.join(process.cwd(), 'assets', 'logo-cip.jpeg'), filename: 'logo-cip.jpeg', mime: 'image/jpeg' },
      { ruta: path.join(process.cwd(), '..', 'frontend', 'public', 'logo-cip.jpeg'), filename: 'logo-cip.jpeg', mime: 'image/jpeg' },
      { ruta: path.join(__dirname, '..', '..', 'assets', 'logo-cip.jpeg'), filename: 'logo-cip.jpeg', mime: 'image/jpeg' },
    ];

    for (const item of posiblesRutas) {
      try {
        if (fs.existsSync(item.ruta)) {
          return {
            buffer: fs.readFileSync(item.ruta),
            filename: item.filename,
            mime: item.mime,
          };
        }
      } catch {}
    }

    return null;
  }

  /**
   * Resuelve el logo según la configuración: custom, default, o none.
   */
  async resolverLogo(
    config: ActualizacionEmailConfig,
    paraVistaPreviaWeb = false,
  ): Promise<{
    html: string;
    attachments: any[];
    srcParaHtml?: string;
  }> {
    if (config.logoTipo === 'none') {
      return { html: '', attachments: [] };
    }

    const ancho = config.logoAncho || 180;
    const alto = config.logoAlto || 75;

    // Caso 1: Logo Custom en Base64 o URL
    if (config.logoTipo === 'custom') {
      if (config.logoBase64) {
        const mime = config.logoMime || 'image/png';
        const filename = config.logoFilename || 'logo-personalizado.png';

        if (paraVistaPreviaWeb) {
          const dataUri = `data:${mime};base64,${config.logoBase64}`;
          return {
            html: `
              <div style="margin-bottom: 12px; text-align: center;">
                <img src="${dataUri}" alt="Logo CIP" style="max-height: ${alto}px; max-width: ${ancho}px; height: auto; width: auto; display: inline-block; object-fit: contain;" />
              </div>
            `,
            attachments: [],
            srcParaHtml: dataUri,
          };
        }

        const buffer = Buffer.from(config.logoBase64, 'base64');
        return {
          html: `
            <div style="margin-bottom: 12px; text-align: center;">
              <img src="cid:logo_personalizado" alt="Logo CIP" style="max-height: ${alto}px; max-width: ${ancho}px; height: auto; width: auto; display: inline-block; object-fit: contain;" />
            </div>
          `,
          attachments: [
            {
              filename,
              content: buffer,
              cid: 'logo_personalizado',
            },
          ],
          srcParaHtml: 'cid:logo_personalizado',
        };
      } else if (config.logoUrl) {
        return {
          html: `
            <div style="margin-bottom: 12px; text-align: center;">
              <img src="${config.logoUrl}" alt="Logo CIP" style="max-height: ${alto}px; max-width: ${ancho}px; height: auto; width: auto; display: inline-block; object-fit: contain;" />
            </div>
          `,
          attachments: [],
          srcParaHtml: config.logoUrl,
        };
      }
    }

    // Caso 2: Logo Default Institucional
    const logoCip = await this.obtenerLogoCip();
    if (logoCip) {
      if (paraVistaPreviaWeb) {
        const dataUri = `data:${logoCip.mime};base64,${logoCip.buffer.toString('base64')}`;
        return {
          html: `
            <div style="margin-bottom: 12px; text-align: center;">
              <img src="${dataUri}" alt="Logo CIP" style="max-height: ${alto}px; max-width: ${ancho}px; height: auto; width: auto; display: inline-block; object-fit: contain;" />
            </div>
          `,
          attachments: [],
          srcParaHtml: dataUri,
        };
      }

      return {
        html: `
          <div style="margin-bottom: 12px; text-align: center;">
            <img src="cid:logo_cip" alt="Logo CIP" style="max-height: ${alto}px; max-width: ${ancho}px; height: auto; width: auto; display: inline-block; object-fit: contain;" />
          </div>
        `,
        attachments: [
          {
            filename: logoCip.filename,
            content: logoCip.buffer,
            cid: 'logo_cip',
          },
        ],
        srcParaHtml: 'cid:logo_cip',
      };
    }

    // Fallback texto sobrio
    return {
      html: `
        <div style="display: inline-block; background-color: #FFFFFF; color: ${config.colorPrimario}; font-weight: bold; font-size: 15px; padding: 6px 14px; border-radius: 6px; letter-spacing: 1.5px; margin-bottom: 12px;">
          CIP
        </div>
      `,
      attachments: [],
      srcParaHtml: '',
    };
  }

  /**
   * Genera el HTML completo reemplazando placeholders y aplicando diseño visual.
   */
  async generarHtml(
    config: ActualizacionEmailConfig,
    datos: DatosActualizadosEmailParams,
    paraVistaPreviaWeb = false,
  ): Promise<{ html: string; attachments: any[]; subject: string }> {
    const {
      cip,
      dni,
      nombres,
      fechaIngreso,
      fechaUltimoPago,
      email,
      celular,
      fechaNacimiento,
      sexo,
      estadoCivil,
      departamento,
      provincia,
      distrito,
      direccion,
      referencia,
      fechaRegistro,
      idOperacion,
    } = datos;

    const formatearFecha = (f?: string | null) => {
      if (!f) return null;
      const m = String(f).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : f;
    };
    const fechaIngresoTxt = formatearFecha(fechaIngreso) || 'No especificada';
    const fechaUltimoPagoTxt = formatearFecha(fechaUltimoPago) || 'No registrado';

    const fechaFormateada = new Date(fechaRegistro).toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    const sexoTexto =
      sexo === 'M' || sexo === 'MASCULINO'
        ? 'Masculino'
        : sexo === 'F' || sexo === 'FEMENINO'
        ? 'Femenino'
        : sexo || 'No especificado';

    const logoRes = await this.resolverLogo(config, paraVistaPreviaWeb);

    const safeCip = escapeHtml(cip);
    const safeDni = escapeHtml(dni);
    const safeNombres = escapeHtml(nombres);
    const safeEmail = escapeHtml(email);
    const safeCelular = escapeHtml(celular);
    const safeFechaNacimiento = escapeHtml(fechaNacimiento || 'No especificada');
    const safeSexoTexto = escapeHtml(sexoTexto);
    const safeEstadoCivil = escapeHtml(estadoCivil || 'No especificado');
    const safeDepartamento = escapeHtml(departamento || 'No especificado');
    const safeProvincia = escapeHtml(provincia || 'No especificada');
    const safeDistrito = escapeHtml(distrito || 'No especificado');
    const safeDireccion = escapeHtml(direccion || 'No especificada');
    const safeReferencia = escapeHtml(referencia || 'No especificada');
    const safeIdOperacion = escapeHtml(idOperacion);
    const safeFechaIngresoTxt = escapeHtml(fechaIngresoTxt);
    const safeFechaUltimoPagoTxt = escapeHtml(fechaUltimoPagoTxt);
    const safeFechaFormateada = escapeHtml(fechaFormateada);
    const safeTituloInst = escapeHtml(config.tituloInstitucional);
    const safeSubtituloInst = escapeHtml(config.subtituloInstitucional);
    const safeMensajeBienvenida = escapeHtml(config.mensajeBienvenida);
    const safeAvisoSeguridad = escapeHtml(config.avisoSeguridad);
    const safePiePagina = escapeHtml(config.piePagina).replace(/\n/g, '<br>');

    // Mapeo de variables para asunto (texto plano) y HTML (escapado)
    const variablesTexto: Record<string, string> = {
      '{{cip}}': cip || '',
      '{{dni}}': dni || '',
      '{{nombres}}': nombres || '',
      '{{email}}': email || '',
      '{{celular}}': celular || '',
      '{{fechaIngreso}}': fechaIngresoTxt,
      '{{fechaUltimoPago}}': fechaUltimoPagoTxt,
      '{{fechaNacimiento}}': fechaNacimiento || 'No especificada',
      '{{sexo}}': sexoTexto,
      '{{estadoCivil}}': estadoCivil || 'No especificado',
      '{{departamento}}': departamento || 'No especificado',
      '{{provincia}}': provincia || 'No especificada',
      '{{distrito}}': distrito || 'No especificado',
      '{{direccion}}': direccion || 'No especificada',
      '{{referencia}}': referencia || 'No especificada',
      '{{fechaRegistro}}': fechaFormateada,
      '{{idOperacion}}': idOperacion || '',
    };

    const variablesHtml: Record<string, string> = {
      '{{cip}}': safeCip,
      '{{dni}}': safeDni,
      '{{nombres}}': safeNombres,
      '{{email}}': safeEmail,
      '{{celular}}': safeCelular,
      '{{fechaIngreso}}': safeFechaIngresoTxt,
      '{{fechaUltimoPago}}': safeFechaUltimoPagoTxt,
      '{{fechaNacimiento}}': safeFechaNacimiento,
      '{{sexo}}': safeSexoTexto,
      '{{estadoCivil}}': safeEstadoCivil,
      '{{departamento}}': safeDepartamento,
      '{{provincia}}': safeProvincia,
      '{{distrito}}': safeDistrito,
      '{{direccion}}': safeDireccion,
      '{{referencia}}': safeReferencia,
      '{{fechaRegistro}}': safeFechaFormateada,
      '{{idOperacion}}': safeIdOperacion,
      '{{logoHtml}}': logoRes.html,
      '{{logoSrc}}': logoRes.srcParaHtml || '',
      '{{tituloInstitucional}}': safeTituloInst,
      '{{subtituloInstitucional}}': safeSubtituloInst,
      '{{mensajeBienvenida}}': safeMensajeBienvenida,
      '{{avisoSeguridad}}': safeAvisoSeguridad,
      '{{piePagina}}': safePiePagina,
      '{{colorPrimario}}': escapeHtml(config.colorPrimario),
      '{{colorSecundario}}': escapeHtml(config.colorSecundario),
      '{{colorFondo}}': escapeHtml(config.colorFondo),
      '{{colorTexto}}': escapeHtml(config.colorTexto),
      '{{colorBorde}}': escapeHtml(config.colorBorde),
      '{{colorAlertaBg}}': escapeHtml(config.colorAlertaBg),
      '{{colorAlertaTexto}}': escapeHtml(config.colorAlertaTexto),
    };

    // Reemplazo en Asunto (limpiando saltos de línea contra header injection)
    let subject = config.asunto || CONFIG_EMAIL_DEFAULT.asunto;
    for (const [k, v] of Object.entries(variablesTexto)) {
      subject = subject.split(k).join(v);
    }
    subject = subject.replace(/[\r\n]+/g, ' ').trim();

    // Modo 1: Código HTML Personalizado
    if (config.usarCodigoPersonalizado && config.codigoHtmlPersonalizado?.trim()) {
      let customHtml = config.codigoHtmlPersonalizado;
      for (const [k, v] of Object.entries(variablesHtml)) {
        customHtml = customHtml.split(k).join(v);
      }
      return {
        html: customHtml,
        attachments: logoRes.attachments,
        subject,
      };
    }

    const cambioCorreoDetectado = Boolean(
      datos.correoAnterior &&
        String(datos.correoAnterior).trim().toLowerCase() !== String(datos.email || '').trim().toLowerCase(),
    );
    const safeCorreoAnterior = escapeHtml(datos.correoAnterior || '');
    const safeEmailDisplay = safeEmail;
    const safeCodigoVerificacion = escapeHtml(datos.codigoVerificacion || '');

    const bloqueCodigoVerificacionHtml = safeCodigoVerificacion
      ? `
              <div style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-left: 4px solid ${escapeHtml(config.colorPrimario)}; padding: 14px 16px; margin-bottom: 20px;">
                <p style="margin: 0 0 4px 0; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.8px; color: #475569;">Código de Verificación de Registro</p>
                <p style="margin: 0; font-size: 18px; font-weight: 800; font-family: 'Courier New', Courier, monospace; letter-spacing: 1.5px; color: ${escapeHtml(config.colorPrimario)};">${safeCodigoVerificacion}</p>
                <p style="margin: 6px 0 0 0; font-size: 11px; color: #64748B;">Conserve este código oficial como referencia de su actualización registrada.</p>
              </div>`
      : '';

    const bloqueCambioCorreoHtml = cambioCorreoDetectado
      ? `
              <div style="background-color: #FEF2F2; border: 1px solid #FECACA; border-left: 4px solid ${escapeHtml(config.colorPrimario)}; padding: 14px 16px; margin-bottom: 20px; font-size: 13px; color: #1E293B; line-height: 1.5;">
                <p style="margin: 0 0 6px 0; font-weight: 700; color: ${escapeHtml(config.colorPrimario)};">Cambio de correo electrónico registrado</p>
                <p style="margin: 0; word-break: break-word; overflow-wrap: anywhere;"><strong>Correo anterior:</strong> ${safeCorreoAnterior}</p>
                <p style="margin: 4px 0 0 0; word-break: break-word; overflow-wrap: anywhere;"><strong>Correo actual:</strong> <span style="color: #15803D; font-weight: 700;">${safeEmail}</span></p>
              </div>`
      : '';

    const cambiosValidos: CambioCampoEmail[] = Array.isArray(datos.cambiosRealizados) ? datos.cambiosRealizados : [];
    const tituloColAnterior = cambioCorreoDetectado ? 'Correo anterior' : 'Valor anterior';
    const tituloColActual = cambioCorreoDetectado ? 'Correo actual' : 'Valor actual';
    const bloqueCambiosHtml =
      cambiosValidos.length > 0
        ? `
              <div style="margin-bottom: 24px;">
                <p style="font-size: 13px; font-weight: 700; color: #1E293B; margin: 0 0 8px 0;">Detalle de los datos modificados</p>
                <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse: collapse; table-layout: fixed; width: 100%; font-size: 12px; border: 1px solid #E2E8F0;">
                  <tr style="background-color: #F8FAFC; border-bottom: 1px solid #CBD5E1;">
                    <th align="left" width="28%" style="padding: 8px 10px; color: #334155;">Dato</th>
                    <th align="left" width="36%" style="padding: 8px 10px; color: #64748B;">${tituloColAnterior}</th>
                    <th align="left" width="36%" style="padding: 8px 10px; color: #15803D;">${tituloColActual}</th>
                  </tr>
                  ${cambiosValidos
                    .map(
                      (c: CambioCampoEmail) => `
                  <tr style="border-bottom: 1px solid #F1F5F9;">
                    <td style="padding: 8px 10px; font-weight: 600; color: #1E293B; vertical-align: top; word-break: break-word;">${escapeHtml(c.campo)}</td>
                    <td style="padding: 8px 10px; color: #64748B; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;">${escapeHtml(c.anterior || 'Sin registro')}</td>
                    <td style="padding: 8px 10px; font-weight: 600; color: #15803D; vertical-align: top; word-break: break-word; overflow-wrap: anywhere;">${escapeHtml(c.nuevo || 'Sin registro')}</td>
                  </tr>`,
                    )
                    .join('')}
                </table>
              </div>`
        : '';

    // Modo 2: Plantilla Estructurada Corporativa (con variables escapadas contra inyección HTML)
    const defaultTemplate = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Constancia de Actualización de Datos</title>
</head>
<body style="margin: 0; padding: 0; background-color: ${escapeHtml(config.colorFondo)}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: ${escapeHtml(config.colorTexto)};">
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: ${escapeHtml(config.colorFondo)}; padding: 30px 15px;">
    <tr>
      <td align="center">
        <!-- Contenedor Principal -->
        <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 620px; background-color: #FFFFFF; border: 1px solid ${escapeHtml(config.colorBorde)}; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          
          <!-- Encabezado Institucional -->
          <tr>
            <td style="background-color: ${escapeHtml(config.colorPrimario)}; padding: 28px 30px; text-align: center;">
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td align="center">
                    ${logoRes.html}
                    <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; line-height: 1.3; letter-spacing: 0.5px;">
                      ${safeTituloInst}
                    </h1>
                    <p style="color: #F8FAFC; opacity: 0.92; margin: 5px 0 0 0; font-size: 13px;">
                      ${safeSubtituloInst}
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Banner de Estado -->
          <tr>
            <td style="background-color: #F0FDF4; border-bottom: 1px solid #BBF7D0; padding: 14px 30px; text-align: center;">
              <span style="color: #166534; font-weight: 600; font-size: 13px;">
                ✓ ACTUALIZACIÓN DE DATOS REGISTRADA CON ÉXITO
              </span>
            </td>
          </tr>

          <!-- Cuerpo del Mensaje -->
          <tr>
            <td style="padding: 30px;">
              <p style="font-size: 15px; margin: 0 0 16px 0; line-height: 1.5; color: ${escapeHtml(config.colorTexto)};">
                Estimado(a) Ing. <strong>${safeNombres}</strong>,
              </p>
              <p style="font-size: 13px; margin: 0 0 20px 0; line-height: 1.6; color: #64748B;">
                ${safeMensajeBienvenida}
              </p>

              ${bloqueCodigoVerificacionHtml}
              ${bloqueCambioCorreoHtml}
              ${bloqueCambiosHtml}

              <!-- Tabla de Datos -->
              <table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse: collapse; margin-bottom: 24px; font-size: 13px;">
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; width: 38%; background-color: ${escapeHtml(config.colorFondo)};">N° de CIP</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorPrimario)}; font-weight: bold; font-family: monospace; font-size: 14px;">${safeCip}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">DNI</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)}; font-weight: bold; font-family: monospace;">${safeDni}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Colegiado</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)}; font-weight: 600;">${safeNombres}</td>
                </tr>
                ${
                  fechaIngresoTxt !== 'No especificada'
                    ? `
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Fecha de Colegiatura</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)}; font-weight: 600;">${safeFechaIngresoTxt}</td>
                </tr>`
                    : ''
                }
                ${
                  fechaUltimoPagoTxt !== 'No registrado'
                    ? `
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Fecha Último Pago</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)}; font-weight: 600;">${safeFechaUltimoPagoTxt}</td>
                </tr>`
                    : ''
                }
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Correo Electrónico</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorPrimario)}; font-weight: 600;">${safeEmailDisplay}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Número Celular</td>
                  <td style="padding: 10px 12px; color: #15803D; font-weight: bold; font-family: monospace;">${safeCelular}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Fecha de Nacimiento</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeFechaNacimiento}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Sexo</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeSexoTexto}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Estado Civil</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)}; font-weight: 600;">${safeEstadoCivil}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Departamento</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeDepartamento}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Provincia</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeProvincia}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Distrito</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeDistrito}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Dirección Domiciliaria</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeDireccion}</td>
                </tr>
                <tr style="border-bottom: 1px solid #F1F5F9;">
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Referencia de Dirección</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeReferencia}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 12px; color: #64748B; font-weight: 600; background-color: ${escapeHtml(config.colorFondo)};">Fecha y Hora de Registro</td>
                  <td style="padding: 10px 12px; color: ${escapeHtml(config.colorTexto)};">${safeFechaFormateada}</td>
                </tr>
              </table>

              <!-- Nota de Seguridad -->
              <div style="background-color: ${escapeHtml(config.colorAlertaBg)}; border-left: 4px solid ${escapeHtml(config.colorPrimario)}; padding: 12px 16px; border-radius: 4px; font-size: 12px; color: ${escapeHtml(config.colorAlertaTexto)}; line-height: 1.5;">
                ${safeAvisoSeguridad}
              </div>

              <!-- Código de Operación -->
              <p style="margin: 20px 0 0 0; font-size: 11px; color: #94A3B8; text-align: center;">
                Código de Operación: <span style="font-family: monospace;">${safeIdOperacion}</span>
              </p>
            </td>
          </tr>

          <!-- Footer Institucional -->
          <tr>
            <td style="background-color: ${escapeHtml(config.colorFondo)}; border-top: 1px solid ${escapeHtml(config.colorBorde)}; padding: 20px 30px; text-align: center; font-size: 11px; color: #94A3B8; line-height: 1.5;">
              ${safePiePagina}
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    return {
      html: defaultTemplate,
      attachments: logoRes.attachments,
      subject,
    };
  }

  /**
   * Genera datos simulados estándar para pruebas y preview.
   */
  obtenerDatosEjemplo(datosCustom?: Record<string, string>): DatosActualizadosEmailParams {
    return {
      cip: datosCustom?.cip || '102934',
      dni: datosCustom?.dni || '45892134',
      nombres: datosCustom?.nombres || 'ING. JUAN CARLOS PÉREZ GÓMEZ',
      fechaIngreso: datosCustom?.fechaIngreso || '2015-04-18',
      fechaUltimoPago: datosCustom?.fechaUltimoPago || '2026-10-30',
      email: datosCustom?.email || 'jperez.cip@ejemplo.org.pe',
      celular: datosCustom?.celular || '984123456',
      fechaNacimiento: datosCustom?.fechaNacimiento || '15/08/1988',
      sexo: datosCustom?.sexo || 'M',
      estadoCivil: datosCustom?.estadoCivil || 'Casado(a)',
      departamento: datosCustom?.departamento || 'CUSCO',
      provincia: datosCustom?.provincia || 'CUSCO',
      distrito: datosCustom?.distrito || 'WANCHAQ',
      direccion: datosCustom?.direccion || 'Av. Manuel Prado N° 450 - Dpto 302',
      referencia: datosCustom?.referencia || 'A media cuadra del Parque Marcavalle',
      fechaRegistro: new Date(),
      idOperacion: 'OP-' + Math.random().toString(36).substring(2, 9).toUpperCase(),
    };
  }

  /**
   * Previsualización para el navegador web (devuelve HTML seguro para iframe).
   */
  async previsualizarHtml(
    configOverride?: Partial<ActualizacionEmailConfig>,
    datosCustom?: Record<string, string>,
  ): Promise<{ html: string; subject: string }> {
    const configGuardada = await this.obtenerConfiguracion();
    const configFinal: ActualizacionEmailConfig = {
      ...configGuardada,
      ...(configOverride || {}),
    };

    const datosSimulados = this.obtenerDatosEjemplo(datosCustom);
    const resultado = await this.generarHtml(configFinal, datosSimulados, true);
    return {
      html: resultado.html,
      subject: resultado.subject,
    };
  }

  /**
   * Envía un correo de prueba con la configuración especificada.
   */
  async probarEnvio(
    destinatario: string,
    configOverride?: Partial<ActualizacionEmailConfig>,
  ): Promise<{ success: boolean; simulado: boolean; message: string; messageId?: string }> {
    const configGuardada = await this.obtenerConfiguracion();
    const configFinal: ActualizacionEmailConfig = {
      ...configGuardada,
      ...(configOverride || {}),
    };

    const datosSimulados = this.obtenerDatosEjemplo({ email: destinatario });
    const { html, attachments, subject } = await this.generarHtml(configFinal, datosSimulados, false);

    const fromAddress = this.resolveFromAddress(configFinal);

    const mailOptions: any = {
      from: fromAddress,
      to: destinatario,
      subject: `[PRUEBA] ${subject}`,
      html,
      text: `Correo de prueba del sistema de actualización de datos CIP.\nDestinatario: ${destinatario}`,
    };

    if (attachments.length > 0) {
      mailOptions.attachments = attachments;
    }

    if (this.transporter) {
      try {
        const info = await this.sendMailSafe(mailOptions);
        this.logger.log(`✓ Correo de prueba enviado a ${destinatario} (MessageId: ${info.messageId})`);
        return {
          success: true,
          simulado: false,
          message: `Correo de prueba enviado satisfactoriamente a ${destinatario}`,
          messageId: info.messageId,
        };
      } catch (err: any) {
        this.logger.error(`Error al enviar correo de prueba a ${destinatario}: ${err.message}`);
        return {
          success: false,
          simulado: false,
          message: `Error al enviar correo vía SMTP: ${err.message}`,
        };
      }
    } else {
      this.logger.log(`[SIMULACIÓN PRUEBA EMAIL] Destinatario: ${destinatario} | Asunto: [PRUEBA] ${subject}`);
      return {
        success: true,
        simulado: true,
        message: `Servicio SMTP no configurado en el servidor (.env). El correo de prueba fue simulado y registrado en los logs del backend.`,
      };
    }
  }

  /**
   * Envía la constancia oficial de actualización de datos al correo registrado del colegiado.
   */
  async enviarConstanciaActualizacion(datos: DatosActualizadosEmailParams): Promise<boolean> {
    const config = await this.obtenerConfiguracion();
    const { html, attachments, subject } = await this.generarHtml(config, datos, false);

    const fromAddress = this.resolveFromAddress(config);

    const mailOptions: any = {
      from: fromAddress,
      to: datos.email,
      subject,
      html,
      text:
        `Estimado(a) Ing. ${datos.nombres},\n\n` +
        `${config.mensajeBienvenida}\n\n` +
        `RESUMEN DE INFORMACIÓN REGISTRADA:\n` +
        `• N° de CIP: ${datos.cip}\n` +
        `• DNI: ${datos.dni}\n` +
        `• Colegiado: ${datos.nombres}\n` +
        `• Correo Electrónico: ${datos.email}\n` +
        `• Celular: ${datos.celular}\n` +
        `• Fecha y Hora: ${new Date(datos.fechaRegistro).toLocaleString('es-PE')}\n` +
        `• Código de Operación: ${datos.idOperacion}\n\n` +
        `${config.piePagina}`,
    };

    if (attachments.length > 0) {
      mailOptions.attachments = attachments;
    }

    if (this.transporter) {
      try {
        const info = await this.sendMailSafe(mailOptions);
        this.logger.log(`✓ Constancia de actualización enviada a ${datos.email} (MessageId: ${info.messageId})`);
        return true;
      } catch (err: any) {
        this.logger.error(`Error al enviar correo vía SMTP a ${datos.email}: ${err.message}`);
        return false;
      }
    } else {
      this.logger.log(
        `[SIMULACIÓN ENVÍO EMAIL] Para: ${datos.email} | Asunto: ${subject}`,
      );
      return false;
    }
  }

  private async sendMailSafe(mailOptions: any) {
    if (!this.transporter) {
      throw new Error('Transporter SMTP no inicializado');
    }
    const { mailOptions: finalOptions, redirected, originalTo, effectiveTo } =
      applyEmailTestRedirect(this.configService, mailOptions);
    const info = await this.transporter.sendMail(finalOptions);
    if (redirected) {
      this.logger.warn(
        `[MODO PRUEBA LOCAL] Correo interceptado (original: ${originalTo}) y enviado a ${effectiveTo}.`,
      );
    }
    return info;
  }

  private resolveFromAddress(config: ActualizacionEmailConfig): string {
    const remitenteNombre =
      (config.nombreRemitente || NOMBRE_INSTITUCIONAL_OFICIAL)
        .replace(/CD\s+Cusco/gi, 'Consejo Departamental Cusco')
        .replace(/—/g, '-')
        .trim() || NOMBRE_INSTITUCIONAL_OFICIAL;
    if (config.correoRemitente) {
      return `"${remitenteNombre}" <${config.correoRemitente}>`;
    }
    const smtpFrom = this.configService.get<string>('SMTP_FROM') || '';
    const matchEmail = smtpFrom.match(/<([^>]+)>/);
    const correo = matchEmail?.[1] || this.configService.get<string>('SMTP_USER') || 'notificaciones@cipcusco.org.pe';
    return `"${remitenteNombre}" <${correo}>`;
  }

  /**
   * Envía un código OTP temporal de 6 dígitos para confirmar cambios críticos de contacto.
   */
  async enviarCodigoOtp(params: {
    cip: string;
    nombres: string;
    destino: string;
    codigoOtp: string;
    expiraMinutos: number;
    canalArcoEmail?: string;
  }): Promise<{ sent: boolean; simulated: boolean; error?: string }> {
    const config = await this.obtenerConfiguracion();
    const safeNombres = escapeHtml(params.nombres);
    const safeCip = escapeHtml(params.cip);
    const safeOtp = escapeHtml(params.codigoOtp);
    const soporteHtml =
      '<a href="mailto:sistemas@cipcusco.org.pe" style="color:#8f0404;font-weight:700;">sistemas@cipcusco.org.pe</a> / <a href="mailto:asistsistemas@cipcusco.org.pe" style="color:#8f0404;font-weight:700;">asistsistemas@cipcusco.org.pe</a> o al WhatsApp <a href="https://wa.me/51989142651" style="color:#15803D;font-weight:700;">+51 989 142 651</a>';
    const soporteTexto = 'sistemas@cipcusco.org.pe / asistsistemas@cipcusco.org.pe o al WhatsApp +51 989 142 651';

    const subject = `Código de Verificación (${params.codigoOtp}) - Actualización de Datos CIP ${params.cip}`.replace(/[\r\n]+/g, ' ');
    const html = `
<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:24px;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;">
    <tr>
      <td style="background:#8f0404;color:#FFFFFF;padding:20px 24px;text-align:center;">
        <h2 style="margin:0;font-size:16px;">Colegio de Ingenieros del Perú - Consejo Departamental Cusco</h2>
        <p style="margin:4px 0 0;font-size:12px;opacity:0.9;">Verificación de Seguridad (Código OTP)</p>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:14px;line-height:1.6;">
        <p style="margin:0 0 12px;">Estimado(a) Ing. <strong>${safeNombres}</strong> (CIP: <strong>${safeCip}</strong>),</p>
        <p style="margin:0 0 16px;">Para continuar con la actualización de sus datos en el padrón institucional, ingrese el siguiente código de verificación de un solo uso:</p>
        <div style="text-align:center;margin:20px 0;padding:16px;background:#FEF2F2;border:2px dashed #8f0404;">
          <span style="font-family:monospace;font-size:30px;font-weight:900;letter-spacing:8px;color:#8f0404;">${safeOtp}</span>
        </div>
        <p style="margin:0 0 12px;font-size:12px;color:#475569;">Este código expira en <strong>${params.expiraMinutos} minutos</strong> y admite un máximo de 3 intentos.</p>
        <div style="background:#FFFBEB;border-left:4px solid #D97706;padding:12px;font-size:12px;color:#78350F;">
          <strong>¿No solicitó este código?</strong> No lo comparta con nadie y comuníquese de inmediato con el Colegio de Ingenieros del Perú - Consejo Departamental Cusco a ${soporteHtml}.
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const mailOptions = {
      from: this.resolveFromAddress(config),
      to: params.destino,
      subject,
      html,
      text: `Estimado(a) Ing. ${params.nombres} (CIP ${params.cip}), su código de verificación OTP es: ${params.codigoOtp}. Expira en ${params.expiraMinutos} minutos. Si no solicitó este código, comuníquese con ${soporteTexto}.`,
    };

    if (this.transporter) {
      try {
        await this.sendMailSafe(mailOptions);
        this.logger.log(`✓ Código OTP enviado a ${params.destino} para CIP ${params.cip}`);
        return { sent: true, simulated: false };
      } catch (err: any) {
        this.logger.error(`Error al enviar OTP a ${params.destino}: ${err.message}`);
        return { sent: false, simulated: false, error: err.message };
      }
    }

    const isProd = this.configService.get<string>('NODE_ENV') === 'production';
    if (!isProd) {
      this.logger.warn(
        `[SIMULACIÓN LOCAL OTP] CIP ${params.cip} | Destino: ${params.destino} | Código OTP: ${params.codigoOtp}`,
      );
      return { sent: true, simulated: true };
    }

    this.logger.error(`SMTP no configurado en producción: imposible enviar OTP a ${params.destino}`);
    return { sent: false, simulated: false, error: 'Servicio SMTP no configurado en producción' };
  }

  /**
   * Envía una alerta de seguridad al correo ANTERIOR cuando cambian datos críticos o se solicita revisión sin acceso.
   */
  async enviarAlertaCorreoAnterior(params: {
    cip: string;
    nombres: string;
    correoAnterior: string;
    correoNuevo?: string | null;
    celularNuevo?: string | null;
    motivo: string;
    fechaRegistro: Date | string;
    idOperacion: string;
    canalArcoEmail?: string;
  }): Promise<boolean> {
    if (!params.correoAnterior || !params.correoAnterior.includes('@')) return false;
    const config = await this.obtenerConfiguracion();
    const safeNombres = escapeHtml(params.nombres);
    const safeCip = escapeHtml(params.cip);
    const safeCorreoNuevo = escapeHtml(params.correoNuevo || 'Sin cambio');
    const safeCelularNuevo = escapeHtml(params.celularNuevo || 'Sin cambio');
    const safeMotivo = escapeHtml(params.motivo);
    const safeId = escapeHtml(params.idOperacion);
    const soporteHtml =
      '<a href="mailto:sistemas@cipcusco.org.pe" style="color:#8f0404;font-weight:700;">sistemas@cipcusco.org.pe</a> / <a href="mailto:asistsistemas@cipcusco.org.pe" style="color:#8f0404;font-weight:700;">asistsistemas@cipcusco.org.pe</a> o al WhatsApp <a href="https://wa.me/51989142651" style="color:#15803D;font-weight:700;">+51 989 142 651</a>';
    const soporteTexto = 'sistemas@cipcusco.org.pe / asistsistemas@cipcusco.org.pe o al WhatsApp +51 989 142 651';
    const fechaStr = escapeHtml(
      new Date(params.fechaRegistro).toLocaleString('es-PE', { timeZone: 'America/Lima' }),
    );

    const subject = `Alerta de Seguridad: Solicitud de Cambio de Datos - CIP ${params.cip}`.replace(/[\r\n]+/g, ' ');
    const html = `
<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:24px;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;">
    <tr>
      <td style="background:#8f0404;color:#FFFFFF;padding:20px 24px;text-align:center;">
        <h2 style="margin:0;font-size:16px;">Alerta de Seguridad - Colegio de Ingenieros del Perú - Consejo Departamental Cusco</h2>
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:13px;line-height:1.6;">
        <p>Estimado(a) Ing. <strong>${safeNombres}</strong> (CIP: <strong>${safeCip}</strong>),</p>
        <p>Le informamos que el <strong>${fechaStr}</strong> se registró la siguiente operación vinculada a su expediente colegial:</p>
        <div style="background:#FEF2F2;border:1px solid #FECACA;padding:12px 16px;margin:14px 0;">
          <p style="margin:0 0 6px;"><strong>Tipo de evento:</strong> ${safeMotivo}</p>
          <p style="margin:0 0 6px;"><strong>Correo actual consignado:</strong> ${safeCorreoNuevo}</p>
          <p style="margin:0 0 6px;"><strong>Nuevo celular consignado:</strong> ${safeCelularNuevo}</p>
          <p style="margin:0;"><strong>Código de operación:</strong> <span style="font-family:monospace;">${safeId}</span></p>
        </div>
        <p style="color:#991B1B;font-weight:600;">Si usted NO realizó ni autorizó esta operación, comuníquese de inmediato con el Colegio de Ingenieros del Perú - Consejo Departamental Cusco a ${soporteHtml}.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const mailOptions = {
      from: this.resolveFromAddress(config),
      to: params.correoAnterior,
      subject,
      html,
      text: `ALERTA DE SEGURIDAD - Colegio de Ingenieros del Perú - Consejo Departamental Cusco: El ${fechaStr} se registró (${params.motivo}) para CIP ${params.cip}. Correo actual: ${params.correoNuevo || '-'}. Si usted no autorizó esto, comuníquese de inmediato a ${soporteTexto}.`,
    };

    if (this.transporter) {
      try {
        await this.sendMailSafe(mailOptions);
        this.logger.log(`✓ Alerta de seguridad enviada al correo anterior ${params.correoAnterior} (CIP ${params.cip})`);
        return true;
      } catch (err: any) {
        this.logger.error(`Error al enviar alerta al correo anterior ${params.correoAnterior}: ${err.message}`);
        return false;
      }
    }

    this.logger.log(`[SIMULACIÓN ALERTA CORREO ANTERIOR] Para: ${params.correoAnterior} | CIP: ${params.cip} | Motivo: ${params.motivo}`);
    return false;
  }

  /**
   * Notifica al colegiado el registro o resolución (PENDIENTE / APROBADA / RECHAZADA) de una solicitud en revisión manual.
   */
  async enviarNotificacionRevision(params: {
    cip: string;
    nombres: string;
    destino: string;
    estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA';
    motivo: string;
    observacion?: string | null;
    idOperacion: string;
    canalArcoEmail?: string;
  }): Promise<boolean> {
    if (!params.destino || !params.destino.includes('@')) return false;
    const config = await this.obtenerConfiguracion();
    const safeNombres = escapeHtml(params.nombres);
    const safeCip = escapeHtml(params.cip);
    const safeMotivo = escapeHtml(params.motivo);
    const safeObs = escapeHtml(params.observacion || '');
    const safeId = escapeHtml(params.idOperacion);
    const soporteHtml =
      '<a href="mailto:sistemas@cipcusco.org.pe" style="color:#8f0404;font-weight:700;">sistemas@cipcusco.org.pe</a> / <a href="mailto:asistsistemas@cipcusco.org.pe" style="color:#8f0404;font-weight:700;">asistsistemas@cipcusco.org.pe</a> o al WhatsApp <a href="https://wa.me/51989142651" style="color:#15803D;font-weight:700;">+51 989 142 651</a>';

    const tituloEstado =
      params.estado === 'APROBADA'
        ? 'Solicitud de Actualización APROBADA'
        : params.estado === 'RECHAZADA'
        ? 'Solicitud de Actualización OBSERVADA / RECHAZADA'
        : 'Solicitud de Actualización Recibida (En Revisión Administrativa)';

    const colorBanner =
      params.estado === 'APROBADA' ? '#166534' : params.estado === 'RECHAZADA' ? '#991B1B' : '#92400E';
    const bgBanner =
      params.estado === 'APROBADA' ? '#F0FDF4' : params.estado === 'RECHAZADA' ? '#FEF2F2' : '#FFFBEB';

    const subject = `${tituloEstado} - CIP ${params.cip}`.replace(/[\r\n]+/g, ' ');
    const html = `
<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:24px;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;">
    <tr>
      <td style="background:#8f0404;color:#FFFFFF;padding:20px 24px;text-align:center;">
        <h2 style="margin:0;font-size:16px;">Colegio de Ingenieros del Perú - Consejo Departamental Cusco</h2>
      </td>
    </tr>
    <tr>
      <td style="background:${bgBanner};color:${colorBanner};padding:12px 24px;text-align:center;font-weight:700;font-size:13px;">
        ${escapeHtml(tituloEstado)}
      </td>
    </tr>
    <tr>
      <td style="padding:24px;font-size:13px;line-height:1.6;">
        <p>Estimado(a) Ing. <strong>${safeNombres}</strong> (CIP: <strong>${safeCip}</strong>),</p>
        <p>${
          params.estado === 'PENDIENTE'
            ? 'Su solicitud de actualización de datos ha sido registrada y derivada a <strong>revisión administrativa</strong> antes de aplicarse en el padrón oficial, por motivos de seguridad y validación de identidad.'
            : params.estado === 'APROBADA'
            ? 'Le confirmamos que su solicitud de actualización de datos ha sido <strong>aprobada y aplicada</strong> en el padrón institucional del CIP Cusco.'
            : 'Le informamos que su solicitud de actualización de datos <strong>no pudo ser aprobada</strong> tras la verificación administrativa.'
        }</p>
        <div style="background:#F8FAFC;border:1px solid #E2E8F0;padding:12px 16px;margin:14px 0;">
          <p style="margin:0 0 6px;"><strong>Motivo de revisión:</strong> ${safeMotivo}</p>
          ${safeObs ? `<p style="margin:0 0 6px;"><strong>Observación administrativa:</strong> ${safeObs}</p>` : ''}
          <p style="margin:0;"><strong>Código de operación:</strong> <span style="font-family:monospace;">${safeId}</span></p>
        </div>
        <p style="font-size:12px;color:#64748B;">Para consultas o soporte técnico, comuníquese a ${soporteHtml}.</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

    const mailOptions = {
      from: this.resolveFromAddress(config),
      to: params.destino,
      subject,
      html,
      text: `${tituloEstado} (CIP ${params.cip}). Motivo: ${params.motivo}. ${params.observacion ? `Observación: ${params.observacion}. ` : ''}Código: ${params.idOperacion}.`,
    };

    if (this.transporter) {
      try {
        await this.sendMailSafe(mailOptions);
        return true;
      } catch (err: any) {
        this.logger.error(`Error al enviar notificación de revisión a ${params.destino}: ${err.message}`);
        return false;
      }
    }

    this.logger.log(`[SIMULACIÓN REVISIÓN EMAIL] Estado: ${params.estado} | Para: ${params.destino} | CIP: ${params.cip}`);
    return false;
  }
}
