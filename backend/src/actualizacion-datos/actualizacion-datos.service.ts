import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
  ServiceUnavailableException,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { LegacyService } from '../legacy/legacy.service';
import { AuditService, PORTAL_COLEGIADOS_SYSTEM_USER_ID } from '../audit/audit.service';
import { ActualizacionDatosEmailService } from './actualizacion-datos-email.service';
import {
  IdentificarColegiadoDto,
  EnviarCodigoAuthDto,
  ValidarCodigoCorreoDto,
  ResponderPreguntaDto,
  SolicitarActualizacionDto,
  ConfirmarOtpDto,
  ReenviarOtpDto,
  FiltroActualizacionesDto,
  ResolverRevisionDto,
  DesbloquearCipDto,
  EditarColegiadoAdminDto,
  GuardarPoliticaPrivacidadDto,
} from './dto/actualizacion-datos.dto';
import {
  ActualizarEmailConfigDto,
  ProbarEnvioEmailDto,
  PrevisualizarEmailDto,
} from './dto/actualizacion-datos-email-config.dto';
import {
  generarCaptchaSvg,
  generarTokenOpaco,
  generarCodigoOtp,
  hashSeguro,
  compararHashConstante,
  enmascararCorreo,
  generarPreguntasSeguridadServidor,
  calcularHashPolitica,
  generarCodigoVerificacionOfuscado,
  PreguntaSeguridadCompleta,
} from './actualizacion-datos-seguridad.helper';

export const COOLDOWN_EDICION_HORAS = 2;
export const COOLDOWN_EDICION_MS = COOLDOWN_EDICION_HORAS * 60 * 60 * 1000;
export const COOLDOWN_ACTUALIZACION_HORAS = 24;
export const COOLDOWN_ACTUALIZACION_MS = COOLDOWN_ACTUALIZACION_HORAS * 60 * 60 * 1000;
export const MAX_EDICIONES_VENTANA_24H = 2;
export const MAX_FALLOS_CONSECUTIVOS_SUAVES = 3;
export const ESCALA_BLOQUEO_PREGUNTAS_MINUTOS = [5, 10, 30, 24 * 60] as const; // 5m -> 10m -> 30m -> 24h
export const VENTANA_REHABILITACION_BLOQUEO_MS = 24 * 60 * 60 * 1000;
export const BLOQUEO_FALLO_PREGUNTAS_MINUTOS = 30;
export const BLOQUEO_FALLO_PREGUNTAS_MS = BLOQUEO_FALLO_PREGUNTAS_MINUTOS * 60 * 1000;
export const CAPTCHA_TTL_MS = 5 * 60 * 1000;
export const AUTH_OTP_TTL_MINUTOS = 5;
export const AUTH_OTP_TTL_MS = AUTH_OTP_TTL_MINUTOS * 60 * 1000;
export const SESION_PREGUNTAS_TTL_MS = 5 * 60 * 1000;
export const SESION_EDICION_TTL_SEGUNDOS = 180;
export const SESION_EDICION_TTL_MS = SESION_EDICION_TTL_SEGUNDOS * 1000;
export const OTP_TTL_MINUTOS = 10;
export const OTP_TTL_MS = OTP_TTL_MINUTOS * 60 * 1000;
export const OTP_REENVIO_COOLDOWN_MS = 60 * 1000;
export const MAX_CODIGOS_POR_15_MIN = 3;
export const MAX_SESIONES_PREGUNTAS_FALLIDAS_24H = 3;
export const MAX_INTENTOS_OTP = 3;
export const MAX_REENVIOS_OTP = 3;
export const MAX_INTENTOS_AUTH_FALLIDOS = 5;

const POLITICA_PRIVACIDAD_FALLBACK = {
  version: 'LPDP-2026-v1',
  titulo: 'Cláusula Informativa de Protección de Datos Personales (Ley N.º 29733 y D.S. N.º 016-2024-JUS)',
  titularBanco: 'Colegio de Ingenieros del Perú - Consejo Departamental Cusco',
  domicilioTitular: 'Urb. Larapa Grande A-1, San Jerónimo, Cusco, Perú (editable desde el panel administrativo)',
  codigoRnpdp: null as string | null,
  finalidadesNecesarias:
    'Mantener actualizado el padrón oficial de colegiados, emitir constancias y certificados de habilidad, gestionar beneficios institucionales, validar la identidad del titular y remitir notificaciones administrativas u operativas vinculadas a la colegiatura. Los campos marcados con (*) son obligatorios para completar la actualización; los demás son facultativos.',
  finalidadesOpcionales:
    'Enviar comunicaciones informativas adicionales sobre cursos, diplomados, congresos institucionales, actividades gremiales y enlaces a canales informativos de su Capítulo Profesional (autorización facultativa y revocable).',
  destinatariosTransferencias:
    'Los datos son tratados por el Colegio de Ingenieros del Perú - Consejo Departamental Cusco y, de ser estrictamente necesario para la prestación técnica del servicio (infraestructura de servidores y envío de correos electrónicos), por proveedores que actúan como encargados de tratamiento bajo deber de confidencialidad.',
  plazoConservacion:
    'Los datos personales del padrón colegial y su trazabilidad de cambios se conservarán durante la vigencia de la relación colegial y posteriormente por los plazos exigidos por normativa legal, estatutaria y de auditoría aplicable.',
  infoDecisionesAutomatizadas:
    'El tratamiento realizado mediante este portal no adopta decisiones automatizadas basadas en elaboración de perfiles que produzcan efectos jurídicos perjudiciales para el colegiado. Los cambios críticos de filiación o sin acceso al correo previo son revisados por personal autorizado.',
  canalArcoEmail: 'sistemas@cipcusco.org.pe',
  canalArcoPresencial:
    'Mesa de Partes del Consejo Departamental Cusco (trámite gratuito de derechos de Acceso, Rectificación, Cancelación, Oposición y Portabilidad)',
  urlPoliticaPrivacidad: null as string | null,
  textoDeclaracionJurada:
    'Declaro bajo juramento que los datos personales consignados en este formulario son verídicos, vigentes y corresponden a mi persona como colegiado titular, y confirmo haber leído la Cláusula Informativa sobre el tratamiento de mis datos personales conforme a la Ley N.º 29733 y su Reglamento (D.S. N.º 016-2024-JUS).',
  aprobadoLegal: false,
};

@Injectable()
export class ActualizacionDatosService {
  private readonly logger = new Logger(ActualizacionDatosService.name);

  constructor(
    private prisma: PrismaService,
    private legacyService: LegacyService,
    private auditService: AuditService,
    private emailService: ActualizacionDatosEmailService,
    @Optional() private configService?: ConfigService,
  ) {}

  private getHmacSecret(): string {
    return (
      this.configService?.get<string>('ACTUALIZACION_HMAC_SECRET') ||
      this.configService?.get<string>('JWT_SECRET') ||
      process.env.ACTUALIZACION_HMAC_SECRET ||
      process.env.JWT_SECRET ||
      'cip-cusco-actualizacion-dev-secret-change-in-prod'
    );
  }

  private formatearFechaLima(date: Date): string {
    return date.toLocaleString('es-PE', {
      timeZone: 'America/Lima',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  }

  private construirTextoRestante(ms: number): {
    horasRestantes: number;
    minutosRestantes: number;
    tiempoTexto: string;
  } {
    const totalMinutos = Math.max(1, Math.ceil(ms / (1000 * 60)));
    const horasRestantes = Math.floor(totalMinutos / 60);
    const minutosRestantes = totalMinutos % 60;
    const tiempoTexto =
      horasRestantes > 0
        ? minutosRestantes > 0
          ? `${horasRestantes} hora${horasRestantes > 1 ? 's' : ''} y ${minutosRestantes} minuto${minutosRestantes > 1 ? 's' : ''}`
          : `${horasRestantes} hora${horasRestantes > 1 ? 's' : ''}`
        : `${minutosRestantes} minuto${minutosRestantes > 1 ? 's' : ''}`;
    return { horasRestantes, minutosRestantes, tiempoTexto };
  }

  // ============================================================================
  // 1. CLÁUSULA INFORMATIVA / POLÍTICA DE PRIVACIDAD (LEY N.º 29733 / D.S. 016-2024-JUS)
  // ============================================================================

  async obtenerPoliticaPrivacidadActiva() {
    try {
      const activa = await this.prisma.actualizacionPoliticaPrivacidad?.findFirst({
        where: { activo: true },
        orderBy: { id: 'desc' },
      });
      if (activa) {
        const textoHash =
          activa.textoHash && activa.textoHash !== 'DRAFT_HASH_PENDIENTE_RECALCULO_SERVICIO'
            ? activa.textoHash
            : calcularHashPolitica(activa);
        return { ...activa, textoHash };
      }
    } catch (err: any) {
      this.logger.warn(`No se pudo leer actualizacion_politicas_privacidad: ${err.message}`);
    }

    return {
      id: 0,
      ...POLITICA_PRIVACIDAD_FALLBACK,
      textoHash: calcularHashPolitica(POLITICA_PRIVACIDAD_FALLBACK),
      activo: true,
    };
  }

  async listarPoliticasPrivacidad() {
    return this.prisma.actualizacionPoliticaPrivacidad.findMany({
      orderBy: { id: 'desc' },
    });
  }

  async guardarPoliticaPrivacidad(
    dto: GuardarPoliticaPrivacidadDto,
    usuarioId: string,
    ip: string,
    userAgent?: string,
  ) {
    const existente = await this.prisma.actualizacionPoliticaPrivacidad.findUnique({
      where: { version: dto.version },
    });
    if (existente) {
      throw new BadRequestException(
        `La versión "${dto.version}" ya existe. Por trazabilidad de la Ley N.º 29733, cree un nuevo identificador de versión (ej. LPDP-2026-v2).`,
      );
    }

    const textoHash = calcularHashPolitica({
      version: dto.version,
      titulo: dto.titulo,
      titularBanco: dto.titularBanco,
      domicilioTitular: dto.domicilioTitular,
      codigoRnpdp: dto.codigoRnpdp || null,
      finalidadesNecesarias: dto.finalidadesNecesarias,
      finalidadesOpcionales: dto.finalidadesOpcionales,
      destinatariosTransferencias: dto.destinatariosTransferencias || null,
      plazoConservacion: dto.plazoConservacion,
      infoDecisionesAutomatizadas: dto.infoDecisionesAutomatizadas,
      canalArcoEmail: dto.canalArcoEmail,
      canalArcoPresencial: dto.canalArcoPresencial,
      urlPoliticaPrivacidad: dto.urlPoliticaPrivacidad || null,
      textoDeclaracionJurada: dto.textoDeclaracionJurada,
    });

    await this.prisma.actualizacionPoliticaPrivacidad.updateMany({
      where: { activo: true },
      data: { activo: false },
    });

    const nueva = await this.prisma.actualizacionPoliticaPrivacidad.create({
      data: {
        version: dto.version,
        titulo: dto.titulo,
        titularBanco: dto.titularBanco,
        domicilioTitular: dto.domicilioTitular,
        codigoRnpdp: dto.codigoRnpdp || null,
        finalidadesNecesarias: dto.finalidadesNecesarias,
        finalidadesOpcionales: dto.finalidadesOpcionales,
        destinatariosTransferencias: dto.destinatariosTransferencias || null,
        plazoConservacion: dto.plazoConservacion,
        infoDecisionesAutomatizadas: dto.infoDecisionesAutomatizadas,
        canalArcoEmail: dto.canalArcoEmail,
        canalArcoPresencial: dto.canalArcoPresencial,
        urlPoliticaPrivacidad: dto.urlPoliticaPrivacidad || null,
        textoDeclaracionJurada: dto.textoDeclaracionJurada,
        textoHash,
        aprobadoLegal: Boolean(dto.aprobadoLegal),
        activo: true,
        actualizadoPor: usuarioId,
      },
    });

    await this.auditService.log({
      userId: usuarioId,
      action: 'CREATE',
      entity: 'actualizacion_politica_privacidad',
      entityId: String(nueva.id),
      changes: {
        version: { old: null, new: nueva.version },
        aprobadoLegal: { old: null, new: nueva.aprobadoLegal },
        textoHash: { old: null, new: nueva.textoHash },
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      success: true,
      message: `Nueva versión de Cláusula Informativa (${nueva.version}) activada correctamente.`,
      data: nueva,
    };
  }

  // ============================================================================
  // 2. VALIDACIONES DE ESTADO, COOLDOWN Y BLOQUEOS DE SEGURIDAD (FAIL-CLOSED)
  // ============================================================================

  async validarEstadoColegiadoParaActualizacion(colegiado: any): Promise<{
    bloqueado: boolean;
    tipo?: 'FALLECIDO' | 'TEMPORAL' | 'TRANSFERIDO';
    mensaje?: string;
  }> {
    if (!colegiado) return { bloqueado: false };

    const codEstado = String(colegiado.ESTADO_COLEGIADO_COD || '').trim();
    const nombreEstado = String(colegiado.ESTADO_COLEGIADO || '').toUpperCase().trim();
    const estadoColegiatura = String(colegiado.ESTADO_COLEGIATURA || '').toUpperCase().trim();

    let esFallecido = codEstado === '5' || nombreEstado.includes('FALLEC') || estadoColegiatura.includes('FALLEC');

    if (!esFallecido) {
      const colId = String(colegiado.COLEGIADO_ID || '').trim();
      const numCip = String(colegiado.NUM_COLEGIATURA || '').trim();
      const posiblesIds = [colId, `C-${colId}`, colId.replace(/^C-/, '')];
      if (numCip) posiblesIds.push(numCip);

      try {
        const fallecidoEnFam = await this.prisma.famSolicitudBeneficio?.findFirst({
          where: {
            colegiadoId: { in: posiblesIds.filter(Boolean) },
            estado: { not: 'RECHAZADA' },
            OR: [
              { tipoBeneficio: { codigo: 'FALLECIMIENTO' } },
              { tipoBeneficio: { nombre: { contains: 'Fallecimiento' } } },
              { fechaDefuncion: { not: null } },
              { actaDefuncion: { not: null } },
            ],
          },
          select: { id: true },
        });
        if (fallecidoEnFam) esFallecido = true;
      } catch (err: any) {
        this.logger.warn(`No se pudo verificar fallecimiento en FAM: ${err.message}`);
      }
    }

    if (esFallecido) {
      return {
        bloqueado: true,
        tipo: 'FALLECIDO',
        mensaje:
          'El colegiado figura como FALLECIDO en el padrón institucional. Por normativa del Colegio de Ingenieros del Perú, no está permitida la actualización de datos personales.',
      };
    }

    const esTemporal = codEstado === '2' || nombreEstado.includes('TEMPORAL');
    if (esTemporal) {
      return {
        bloqueado: true,
        tipo: 'TEMPORAL',
        mensaje:
          'El colegiado figura con estado TEMPORAL en el padrón institucional. No está habilitado para realizar la actualización de datos a través de este portal. Debe regularizar su colegiatura presencialmente en el Consejo Departamental.',
      };
    }

    const esTransferido = codEstado === '3' || nombreEstado.includes('TRANSF');
    if (esTransferido) {
      return {
        bloqueado: true,
        tipo: 'TRANSFERIDO',
        mensaje:
          'El colegiado figura con estado TRANSFERIDO en el padrón del Consejo Departamental de Cusco. No está habilitado para realizar la actualización de datos en este portal institucional.',
      };
    }

    return { bloqueado: false };
  }

  verificarCooldownActualizacion(ultimaActualizacion: any, edicionesEn24h = 1) {
    if (!ultimaActualizacion) return null;
    const fechaModificacion = new Date(ultimaActualizacion.createdAt || ultimaActualizacion.updatedAt);
    if (isNaN(fechaModificacion.getTime())) return null;

    const ahora = Date.now();
    const tiempoTranscurrido = ahora - fechaModificacion.getTime();
    const superaLimiteEdiciones = edicionesEn24h >= MAX_EDICIONES_VENTANA_24H;
    const ventanaMs = superaLimiteEdiciones ? COOLDOWN_ACTUALIZACION_MS : COOLDOWN_EDICION_MS;

    if (tiempoTranscurrido >= 0 && tiempoTranscurrido < ventanaMs) {
      const tiempoRestanteMs = ventanaMs - tiempoTranscurrido;
      const { horasRestantes, minutosRestantes, tiempoTexto } = this.construirTextoRestante(tiempoRestanteMs);
      const proximaFechaDisponible = new Date(fechaModificacion.getTime() + ventanaMs);
      const proximaFechaStr = this.formatearFechaLima(proximaFechaDisponible);

      return {
        bloqueado: true,
        tipo: superaLimiteEdiciones ? ('BLOQUEO_24H_EDICIONES' as const) : ('COOLDOWN_2H' as const),
        cooldownHoras: superaLimiteEdiciones ? COOLDOWN_ACTUALIZACION_HORAS : COOLDOWN_EDICION_HORAS,
        horasRestantes,
        minutosRestantes,
        tiempoTexto,
        proximaFechaStr,
        proximaFechaDisponible: proximaFechaDisponible.toISOString(),
        mensaje: superaLimiteEdiciones
          ? `Ha alcanzado el límite de 2 ediciones recientes. Por seguridad, no podrá realizar más ediciones durante 24 horas. Podrá editar nuevamente a partir del ${proximaFechaStr} (faltan ${tiempoTexto}).`
          : `Ya realizó una actualización reciente. Debe esperar ${COOLDOWN_EDICION_HORAS} horas antes de volver a editar sus datos. Podrá editar nuevamente a partir del ${proximaFechaStr} (faltan ${tiempoTexto}).`,
      };
    }

    return null;
  }

  private async verificarRestriccionEdicion(cip: string, dni?: string, colegiadoId?: string) {
    const orConds: any[] = [{ cip }];
    if (dni) orConds.push({ dni });
    if (colegiadoId) orConds.push({ colegiadoId });

    const hace24h = new Date(Date.now() - COOLDOWN_ACTUALIZACION_MS);
    let fechaCorte = hace24h;

    try {
      const overrideCooldown = await this.prisma.colegiadoSeguridadBloqueo?.findFirst({
        where: {
          cip,
          motivo: 'DESBLOQUEO_COOLDOWN_ADMIN',
          desbloqueadoAt: { gte: hace24h },
        },
        orderBy: { desbloqueadoAt: 'desc' },
      });
      if (overrideCooldown?.desbloqueadoAt && new Date(overrideCooldown.desbloqueadoAt).getTime() > fechaCorte.getTime()) {
        fechaCorte = new Date(overrideCooldown.desbloqueadoAt);
      }
    } catch {}

    const recientes24h = await this.prisma.colegiadoActualizacion.findMany({
      where: {
        OR: orConds,
        createdAt: { gte: fechaCorte },
        estadoRevision: { in: ['NO_REQUIERE', 'APROBADA'] },
        estado: { notIn: ['ERROR_SINCRONIZACION', 'RECHAZADO'] },
      },
      orderBy: { createdAt: 'desc' },
      take: MAX_EDICIONES_VENTANA_24H + 5,
    });

    const recientesColegiado = (recientes24h || []).filter(
      (r: any) => r.motivoRevision !== 'EDICION_ADMINISTRATIVA',
    );
    if (recientesColegiado.length === 0) return null;
    return this.verificarCooldownActualizacion(recientesColegiado[0], recientesColegiado.length);
  }

  /**
   * Verifica bloqueo activo en `colegiado_seguridad_bloqueos` (FAIL-CLOSED).
   * Soporta bloqueo de 30 minutos por fallo en preguntas y de 24h por exceso de intentos.
   */
  async verificarBloqueoSeguridad(cip?: string | null, identificadorHash?: string | null): Promise<any | null> {
    const cipNormalized = String(cip || '').trim();
    const idHashNormalized = String(identificadorHash || '').trim();
    if (!cipNormalized && !idHashNormalized) return null;

    const orConds: any[] = [];
    if (cipNormalized) orConds.push({ cip: cipNormalized });
    if (idHashNormalized) orConds.push({ identificadorHash: idHashNormalized });

    try {
      const rec = await this.prisma.colegiadoSeguridadBloqueo.findFirst({
        where: { activo: true, OR: orConds, bloqueadoHasta: { not: null } },
        orderBy: { updatedAt: 'desc' },
      });

      if (!rec || !rec.bloqueadoHasta) return null;

      const hastaDate = new Date(rec.bloqueadoHasta);
      const tiempoRestanteMs = hastaDate.getTime() - Date.now();

      if (tiempoRestanteMs > 0) {
        const { horasRestantes, minutosRestantes, tiempoTexto } = this.construirTextoRestante(tiempoRestanteMs);
        const proximaFechaStr = this.formatearFechaLima(hastaDate);
        const esBloqueoPreguntas = rec.motivo === 'EXCESO_INTENTOS_PREGUNTAS';
        return {
          bloqueado: true,
          tipo: esBloqueoPreguntas ? ('BLOQUEO_PREGUNTAS_PROGRESIVO' as const) : ('BLOQUEO_INTENTOS_24H' as const),
          nivelBloqueo: Number(rec.intentosFallidos || 1),
          horasRestantes,
          minutosRestantes,
          tiempoTexto,
          proximaFechaStr,
          proximaFechaDisponible: hastaDate.toISOString(),
          mensaje: esBloqueoPreguntas
            ? `Tienes una espera activa por fallos anteriores en las preguntas de seguridad. Podrás volver a intentarlo a partir del ${proximaFechaStr} (faltan ${tiempoTexto}).`
            : `Ha superado el número máximo de intentos permitidos para validar su identidad. Por seguridad, su acceso ha sido bloqueado temporalmente. Podrá intentar nuevamente a partir del ${proximaFechaStr} (faltan ${tiempoTexto}).`,
        };
      }

      // Si expiró un bloqueo progresivo de preguntas: conservar nivelBloqueo durante 24h limpias
      // para permitir el escalado (5m -> 10m -> 30m -> 24h) si vuelve a fallar; rehabilitar tras 24h sin fallos.
      if (rec.motivo === 'EXCESO_INTENTOS_PREGUNTAS') {
        const tiempoDesdeDesbloqueoMs = Date.now() - hastaDate.getTime();
        if (tiempoDesdeDesbloqueoMs >= VENTANA_REHABILITACION_BLOQUEO_MS) {
          await this.prisma.colegiadoSeguridadBloqueo.update({
            where: { id: rec.id },
            data: {
              activo: false,
              desbloqueadoAt: new Date(),
              desbloqueadoMotivo: 'REHABILITACION_24H_LIMPIA',
            },
          });
        }
        return null;
      }

      // Otros bloqueos (ej. identificación): desactivación lógica al expirar
      await this.prisma.colegiadoSeguridadBloqueo.update({
        where: { id: rec.id },
        data: {
          activo: false,
          desbloqueadoAt: new Date(),
          desbloqueadoMotivo: 'EXPIRACION_AUTOMATICA',
        },
      });
      return null;
    } catch (err: any) {
      this.logger.error(`[SEGURIDAD_FAIL_CLOSED] Error al verificar bloqueo de seguridad: ${err.message}`);
      throw new ServiceUnavailableException(
        'El servicio de verificación de seguridad no está disponible temporalmente. Intente nuevamente en unos minutos.',
      );
    }
  }

  private async registrarFalloSeguridadInterno(params: {
    cip?: string | null;
    identificadorHash?: string | null;
    dni?: string | null;
    ip: string;
    userAgent?: string;
    motivo: 'EXCESO_INTENTOS_PREGUNTAS' | 'FALLO_IDENTIFICACION' | 'EXCESO_INTENTOS_OTP';
    umbralBloqueo: number;
    duracionBloqueoMs?: number;
    detalleInterno?: Record<string, any>;
  }) {
    const cipNormalized = params.cip ? String(params.cip).trim() : null;
    const idHashNormalized = params.identificadorHash ? String(params.identificadorHash).trim() : null;

    const whereCond: any = { activo: true, motivo: params.motivo };
    if (cipNormalized && idHashNormalized) {
      whereCond.OR = [{ cip: cipNormalized }, { identificadorHash: idHashNormalized }];
    } else if (cipNormalized) {
      whereCond.cip = cipNormalized;
    } else if (idHashNormalized) {
      whereCond.identificadorHash = idHashNormalized;
    }

    const rec = await this.prisma.colegiadoSeguridadBloqueo.findFirst({
      where: whereCond,
      orderBy: { updatedAt: 'desc' },
    });

    const ahora = Date.now();
    let intentosActuales = 0;
    if (rec) {
      if (rec.bloqueadoHasta && new Date(rec.bloqueadoHasta).getTime() <= ahora) {
        await this.prisma.colegiadoSeguridadBloqueo.update({
          where: { id: rec.id },
          data: { activo: false, desbloqueadoAt: new Date(), desbloqueadoMotivo: 'EXPIRACION_AUTOMATICA' },
        });
      } else {
        intentosActuales = Number(rec.intentosFallidos || 0);
      }
    }

    const nuevosIntentos = intentosActuales + 1;
    const debeBloquear = nuevosIntentos >= params.umbralBloqueo;
    const duracionMs = params.duracionBloqueoMs ?? COOLDOWN_ACTUALIZACION_MS;
    const fechaBloqueo = debeBloquear ? new Date(ahora + duracionMs) : null;

    let savedId: string;
    if (rec && !(rec.bloqueadoHasta && new Date(rec.bloqueadoHasta).getTime() <= ahora)) {
      const updated = await this.prisma.colegiadoSeguridadBloqueo.update({
        where: { id: rec.id },
        data: {
          cip: cipNormalized || rec.cip,
          identificadorHash: idHashNormalized || rec.identificadorHash,
          intentosFallidos: nuevosIntentos,
          bloqueadoHasta: fechaBloqueo,
          ipAddress: params.ip.slice(0, 45),
        },
      });
      savedId = updated.id;
    } else {
      const created = await this.prisma.colegiadoSeguridadBloqueo.create({
        data: {
          cip: cipNormalized,
          identificadorHash: idHashNormalized,
          dni: params.dni ? String(params.dni).slice(0, 20) : null,
          intentosFallidos: nuevosIntentos,
          bloqueadoHasta: fechaBloqueo,
          ipAddress: params.ip.slice(0, 45),
          motivo: params.motivo,
          activo: true,
        },
      });
      savedId = created.id;
    }

    // Registrar intento/bloqueo en audit_logs inmutable
    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: debeBloquear ? 'CREATE' : 'UPDATE',
      entity: 'colegiado_seguridad_bloqueo',
      entityId: savedId,
      changes: {
        subAction: debeBloquear ? 'BLOQUEO_24H_ACTIVADO' : 'INTENTO_FALLIDO',
        cip: cipNormalized,
        motivo: params.motivo,
        intentosFallidos: nuevosIntentos,
        bloqueadoHasta: fechaBloqueo ? fechaBloqueo.toISOString() : null,
        ...(params.detalleInterno || {}),
      },
      ipAddress: params.ip,
      userAgent: params.userAgent,
    });

    return {
      bloqueado: debeBloquear,
      intentosFallidos: nuevosIntentos,
      intentosRestantes: Math.max(0, params.umbralBloqueo - nuevosIntentos),
      bloqueadoHasta: fechaBloqueo,
      proximaFechaStr: fechaBloqueo ? this.formatearFechaLima(fechaBloqueo) : null,
    };
  }

  private async desactivarBloqueoTrasExito(cip?: string | null, identificadorHash?: string | null, motivo = 'VALIDACION_EXITOSA') {
    const orConds: any[] = [];
    if (cip) orConds.push({ cip: String(cip).trim() });
    if (identificadorHash) orConds.push({ identificadorHash: String(identificadorHash).trim() });
    if (orConds.length === 0) return;

    await this.prisma.colegiadoSeguridadBloqueo.updateMany({
      where: { activo: true, OR: orConds },
      data: {
        activo: false,
        desbloqueadoAt: new Date(),
        desbloqueadoMotivo: motivo,
      },
    });
  }

  private formatearDuracionBloqueo(minutos: number): string {
    if (minutos >= 24 * 60) {
      const horas = Math.round(minutos / 60);
      return `${horas} horas`;
    }
    return `${minutos} minuto${minutos === 1 ? '' : 's'}`;
  }

  /**
   * Lee el nivel actual de escalado progresivo (0 = normal, 1 = post-reinicio suave -> 5m,
   * 2 -> 10m, 3 -> 30m, 4 -> 24h) para preguntas de seguridad.
   * Rehabilita automáticamente a 0 tras 24 horas limpias desde el último evento.
   */
  private async obtenerNivelBloqueoPreguntas(cip?: string | null, identificadorHash?: string | null) {
    const cipNorm = cip ? String(cip).trim() : null;
    const idHashNorm = identificadorHash ? String(identificadorHash).trim() : null;
    const orConds: any[] = [];
    if (cipNorm) orConds.push({ cip: cipNorm });
    if (idHashNorm) orConds.push({ identificadorHash: idHashNorm });
    if (orConds.length === 0) return { nivelBloqueo: 0, record: null as any };

    const rec = await this.prisma.colegiadoSeguridadBloqueo.findFirst({
      where: { activo: true, motivo: 'EXCESO_INTENTOS_PREGUNTAS', OR: orConds },
      orderBy: { updatedAt: 'desc' },
    });
    if (!rec) return { nivelBloqueo: 0, record: null as any };

    const refFecha = rec.bloqueadoHasta
      ? new Date(rec.bloqueadoHasta)
      : rec.updatedAt
      ? new Date(rec.updatedAt)
      : null;

    if (refFecha && !isNaN(refFecha.getTime()) && Date.now() - refFecha.getTime() >= VENTANA_REHABILITACION_BLOQUEO_MS) {
      await this.prisma.colegiadoSeguridadBloqueo
        .update({
          where: { id: rec.id },
          data: {
            activo: false,
            desbloqueadoAt: new Date(),
            desbloqueadoMotivo: 'REHABILITACION_24H_LIMPIA',
          },
        })
        .catch(() => {});
      return { nivelBloqueo: 0, record: null as any };
    }

    return {
      nivelBloqueo: Math.max(0, Number(rec.intentosFallidos || 0)),
      record: rec,
    };
  }

  private async guardarEstadoProgresivoPreguntas(params: {
    cip?: string | null;
    identificadorHash?: string | null;
    recordExistente?: any;
    nuevoNivel: number;
    duracionMinutos: number | null;
    ip: string;
    userAgent?: string;
    subAction: 'REINICIO_SUAVE_PREGUNTAS' | 'BLOQUEO_PROGRESIVO_PREGUNTAS';
    detalleInterno?: Record<string, any>;
  }) {
    const cipNorm = params.cip ? String(params.cip).trim() : null;
    const idHashNorm = params.identificadorHash ? String(params.identificadorHash).trim() : null;
    const fechaBloqueo =
      params.duracionMinutos && params.duracionMinutos > 0
        ? new Date(Date.now() + params.duracionMinutos * 60 * 1000)
        : null;

    let savedId: string;
    if (params.recordExistente?.id) {
      const updated = await this.prisma.colegiadoSeguridadBloqueo.update({
        where: { id: params.recordExistente.id },
        data: {
          cip: cipNorm || params.recordExistente.cip,
          identificadorHash: idHashNorm || params.recordExistente.identificadorHash,
          intentosFallidos: params.nuevoNivel,
          bloqueadoHasta: fechaBloqueo,
          ipAddress: params.ip.slice(0, 45),
          activo: true,
        },
      });
      savedId = updated.id;
    } else {
      const created = await this.prisma.colegiadoSeguridadBloqueo.create({
        data: {
          cip: cipNorm,
          identificadorHash: idHashNorm,
          intentosFallidos: params.nuevoNivel,
          bloqueadoHasta: fechaBloqueo,
          ipAddress: params.ip.slice(0, 45),
          motivo: 'EXCESO_INTENTOS_PREGUNTAS',
          activo: true,
        },
      });
      savedId = created.id;
    }

    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: fechaBloqueo ? 'CREATE' : 'UPDATE',
      entity: 'colegiado_seguridad_bloqueo',
      entityId: savedId,
      changes: {
        subAction: params.subAction,
        cip: cipNorm,
        motivo: 'EXCESO_INTENTOS_PREGUNTAS',
        nivelBloqueo: params.nuevoNivel,
        duracionMinutos: params.duracionMinutos || 0,
        bloqueadoHasta: fechaBloqueo ? fechaBloqueo.toISOString() : null,
        ...(params.detalleInterno || {}),
      },
      ipAddress: params.ip,
      userAgent: params.userAgent,
    });

    return {
      bloqueadoHasta: fechaBloqueo,
      proximaFechaStr: fechaBloqueo ? this.formatearFechaLima(fechaBloqueo) : null,
    };
  }

  // ============================================================================
  // 3. HELPERS DE NORMALIZACIÓN Y RESOLUCIÓN DE FICHA DEL COLEGIADO (INTERNO)
  // ============================================================================

  private normalizarSexo(valor: string | null | undefined): string {
    if (!valor) return '';
    const v = String(valor).toUpperCase().trim();
    if (v === '1' || v.startsWith('M')) return 'M';
    if (v === '2' || v.startsWith('F')) return 'F';
    return v;
  }

  private normalizarEstadoCivil(texto: string | null | undefined, codigo?: string | null): string {
    const t = String(texto || '').toUpperCase().trim();
    const c = String(codigo || '').toUpperCase().trim();
    if (!t && !c) return '';

    if (t.startsWith('DIV') || t.includes('DIVORCIAD') || c === '4' || c === '04' || c === 'D' || c === 'DIV') {
      return 'Divorciado(a)';
    }
    if (t.startsWith('CAS') || t.includes('CASAD') || c === '2' || c === '02' || c === 'C' || c === 'CAS') {
      return 'Casado(a)';
    }
    if (t.startsWith('VIU') || t.includes('VIUD') || c === '3' || c === '03' || c === 'V' || c === 'VIU') {
      return 'Viudo(a)';
    }
    if (t.startsWith('CONV') || t.includes('CONVIV') || t.includes('UNION') || c === '5' || c === '05') {
      return 'Conviviente';
    }
    if (t.startsWith('SOL') || t.includes('SOLTER') || c === '1' || c === '01' || c === 'S' || c === 'SOL') {
      return 'Soltero(a)';
    }
    return (texto || '').trim();
  }

  private construirFichaColegiado(colegiado: any, ultimaActualizacion: any) {
    const cipStr = String(colegiado.NUM_COLEGIATURA || '').trim();
    const dniStr = String(colegiado.DNI || '').trim();
    const nombreCompleto = [colegiado.NOMBRES, colegiado.APELLIDO_PATERNO, colegiado.APELLIDO_MATERNO]
      .filter(Boolean)
      .join(' ')
      .trim();

    let fechaNacimientoOriginal = '';
    if (colegiado.FECHA_NACIMIENTO) {
      try {
        fechaNacimientoOriginal = new Date(colegiado.FECHA_NACIMIENTO).toISOString().slice(0, 10);
      } catch {}
    }

    const esVitalicio = String(colegiado.TIPO_ASOCIADO_COD || '').trim() === '2';
    const tipoDocCod = String(colegiado.TIPO_DOC_COD || '').trim();
    const tipoDocumento = tipoDocCod === '4' ? 'CE' : 'DNI';
    const tipoDocumentoNombre = tipoDocCod === '4' ? 'Cédula de Extranjería' : 'DNI';

    // La fuente de verdad vigente es DBCIPCusco (donde se sincroniza toda actualización aplicada y
    // donde también se registran cambios administrativos del padrón). El historial de APP_DB solo
    // sirve como respaldo cuando algún campo viene vacío en DBCIPCusco, evitando mostrar correos viejos.
    const pickVigente = (legacyVal: any, appFallback: any): string => {
      const leg = String(legacyVal ?? '').trim();
      if (leg !== '') return leg;
      return String(appFallback ?? '').trim();
    };

    const estadoCivilLegacy = this.normalizarEstadoCivil(colegiado.ESTADO_CIVIL, colegiado.ESTADO_CIVIL_COD);
    const estadoCivilApp = ultimaActualizacion?.estadoCivilNuevo
      ? this.normalizarEstadoCivil(ultimaActualizacion.estadoCivilNuevo, null)
      : '';

    return {
      colegiadoId: String(colegiado.COLEGIADO_ID),
      cip: cipStr,
      dni: dniStr,
      tipoDocumento,
      tipoDocumentoNombre,
      esVitalicio,
      tipoAsociado: esVitalicio ? 'Vitalicio' : 'Ordinario',
      nombres: colegiado.NOMBRES || '',
      apellidoPaterno: colegiado.APELLIDO_PATERNO || '',
      apellidoMaterno: colegiado.APELLIDO_MATERNO || '',
      nombreCompleto,
      especialidad: colegiado.ESPECIALIDAD || '',
      estadoColegiatura: esVitalicio
        ? 'HABILITADO'
        : colegiado.ESTADO_COLEGIATURA || (colegiado.HABILITADO ? 'HABILITADO' : 'NO HABILITADO'),
      estadoColegiado: colegiado.ESTADO_COLEGIADO || 'Normal',
      estadoColegiadoCodigo: colegiado.ESTADO_COLEGIADO_COD || '1',
      habilitado: esVitalicio ? true : Boolean(colegiado.HABILITADO),
      fechaUltimoPago: esVitalicio
        ? null
        : colegiado.FECHA_ULTIMO_PAGO
        ? new Date(colegiado.FECHA_ULTIMO_PAGO).toISOString().slice(0, 10)
        : null,
      fechaHabilitado: esVitalicio
        ? null
        : colegiado.FECHA_HABILITADO
        ? new Date(colegiado.FECHA_HABILITADO).toISOString().slice(0, 10)
        : null,
      fechaIngreso: colegiado.FECHA_INGRESO ? new Date(colegiado.FECHA_INGRESO).toISOString().slice(0, 10) : null,
      email: pickVigente(colegiado.EMAIL, ultimaActualizacion?.emailNuevo),
      celular: pickVigente(colegiado.TELEFONO, ultimaActualizacion?.celularNuevo),
      fechaNacimiento: pickVigente(fechaNacimientoOriginal, ultimaActualizacion?.fechaNacimientoNuevo),
      sexo: this.normalizarSexo(pickVigente(colegiado.SEXO, ultimaActualizacion?.sexoNuevo)),
      direccion: pickVigente(colegiado.DIRECCION, ultimaActualizacion?.direccionNuevo),
      departamento: pickVigente(colegiado.DEPARTAMENTO, ultimaActualizacion?.departamentoNuevo),
      provincia: pickVigente(colegiado.PROVINCIA, ultimaActualizacion?.provinciaNuevo),
      distrito: pickVigente(colegiado.DISTRITO, ultimaActualizacion?.distritoNuevo),
      referencia: pickVigente(colegiado.REFERENCIA, ultimaActualizacion?.referenciaNuevo),
      estadoCivil: estadoCivilLegacy || estadoCivilApp,
      estadoCivilCodigo: colegiado.ESTADO_CIVIL_COD ? String(colegiado.ESTADO_CIVIL_COD).trim() : '',
      tieneActualizacionPrevia: Boolean(ultimaActualizacion),
      ultimaActualizacionFecha: ultimaActualizacion?.createdAt || null,
    };
  }

  private async obtenerUltimaActualizacionAplicada(cip: string, dni?: string, colegiadoId?: string) {
    const orConds: any[] = [{ cip }];
    if (dni) orConds.push({ dni });
    if (colegiadoId) orConds.push({ colegiadoId });

    return this.prisma.colegiadoActualizacion.findFirst({
      where: {
        OR: orConds,
        estadoRevision: { in: ['NO_REQUIERE', 'APROBADA'] },
        estado: { notIn: ['ERROR_SINCRONIZACION', 'RECHAZADO'] },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async obtenerSolicitudPendienteRevision(cip: string) {
    return this.prisma.colegiadoActualizacion.findFirst({
      where: {
        cip,
        estadoRevision: 'PENDIENTE',
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ============================================================================
  // 4. FLUJO PÚBLICO SEGURO EN 4 ETAPAS (CAPTCHA -> PREGUNTAS -> EDICIÓN -> OTP)
  // ============================================================================

  async obtenerCatalogos() {
    const ubigeos = await this.legacyService.getUbigeosCatalog();
    const estadosCiviles = [
      { codigo: '1', nombre: 'Soltero(a)' },
      { codigo: '2', nombre: 'Casado(a)' },
      { codigo: '3', nombre: 'Viudo(a)' },
      { codigo: '4', nombre: 'Divorciado(a)' },
      { codigo: '5', nombre: 'Conviviente' },
    ];
    return { ubigeos, estadosCiviles };
  }

  /**
   * Etapa 0: Genera un CAPTCHA SVG en servidor (sin exponer el texto plano al cliente).
   */
  async generarCaptcha(ip: string) {
    const { codigo, svgDataUri } = generarCaptchaSvg(5);
    const retoId = generarTokenOpaco(16);
    const codigoHash = hashSeguro(`${retoId}:${codigo.toUpperCase()}`, this.getHmacSecret());
    const expiresAt = new Date(Date.now() + CAPTCHA_TTL_MS);

    await this.prisma.actualizacionCaptchaReto.create({
      data: {
        retoId,
        codigoHash,
        usado: false,
        expiresAt,
        ipAddress: ip.slice(0, 45),
      },
    });

    // Purga oportunista de retos expirados (> 15 min)
    this.prisma.actualizacionCaptchaReto
      .deleteMany({
        where: { expiresAt: { lt: new Date(Date.now() - 15 * 60 * 1000) } },
      })
      .catch(() => {});

    return {
      captchaId: retoId,
      svgDataUri,
      expiraEnSegundos: Math.floor(CAPTCHA_TTL_MS / 1000),
    };
  }

  private async consumirCaptchaServidor(captchaId: string, captchaCode: string) {
    const reto = await this.prisma.actualizacionCaptchaReto.findUnique({
      where: { retoId: captchaId },
    });

    if (!reto || reto.usado || new Date(reto.expiresAt).getTime() <= Date.now()) {
      throw new BadRequestException({
        statusCode: 400,
        codigoError: 'CAPTCHA_INVALIDO',
        message: 'El código de seguridad ha expirado o ya fue utilizado. Genere uno nuevo e intente nuevamente.',
      });
    }

    // Marcar como usado inmediatamente (un solo uso, evita replay y fuerza bruta sobre el mismo reto)
    await this.prisma.actualizacionCaptchaReto.update({
      where: { id: reto.id },
      data: { usado: true },
    });

    const expectedHash = hashSeguro(`${captchaId}:${captchaCode.trim().toUpperCase()}`, this.getHmacSecret());
    if (!compararHashConstante(reto.codigoHash, expectedHash)) {
      throw new BadRequestException({
        statusCode: 400,
        codigoError: 'CAPTCHA_INCORRECTO',
        message: 'El código de seguridad ingresado es incorrecto. Se ha generado un nuevo código.',
      });
    }
  }

  /**
   * PASO 1: Identificación con CIP + DNI + CAPTCHA generado y validado en servidor.
   * - Verifica bloqueo 24h fail-closed.
   * - Valida coincidencia exacta de CIP y DNI en tiempo constante (HMAC).
   * - Devuelve únicamente el correo registrado ENMASCARADO y un sessionToken opaco
   *   (sin exponer nombre completo, correo en texto plano ni datos sensibles).
   */
  async identificarColegiado(dto: IdentificarColegiadoDto, ip: string, userAgent: string) {
    // 1. Validar CAPTCHA generado en servidor (un solo uso)
    await this.consumirCaptchaServidor(dto.captchaId, dto.captchaCode);

    const cip = String(dto.cip || '').trim();
    const dni = String(dto.dni || '').trim();
    const secret = this.getHmacSecret();

    // 2. Verificar bloqueo 24h por CIP (fail-closed)
    const bloqueo = await this.verificarBloqueoSeguridad(cip);
    if (bloqueo?.bloqueado) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'BLOQUEO_SEGURIDAD_24H',
        message: bloqueo.mensaje,
        horasRestantes: bloqueo.horasRestantes,
        desbloqueoEn: bloqueo.desbloqueoEn,
      });
    }

    // 3. Consultar padrón legado (solo lectura) y verificar coincidencia exacta de DNI
    let colegiado: any = null;
    try {
      colegiado = await this.legacyService.getColegiadoByNumero(cip);
    } catch {
      colegiado = null;
    }

    const dniReal = String(colegiado?.DNI || '').trim();
    const dniIngresadoHash = hashSeguro(`DNI:${dni}`, secret);
    const dniRealHash = dniReal ? hashSeguro(`DNI:${dniReal}`, secret) : null;
    const dniCoincide = Boolean(colegiado && dniReal && compararHashConstante(dniIngresadoHash, dniRealHash));

    if (!dniCoincide) {
      await this.registrarFalloSeguridadInterno({
        cip,
        ip,
        userAgent,
        motivo: 'FALLO_IDENTIFICACION',
        umbralBloqueo: MAX_INTENTOS_AUTH_FALLIDOS,
        detalleInterno: { existeCip: Boolean(colegiado) },
      });
      throw new UnauthorizedException({
        statusCode: 401,
        codigoError: 'CREDENCIALES_INVALIDAS',
        message: 'No se pudo validar su identidad con el número de CIP y DNI ingresados.',
      });
    }

    const cipStr = String(colegiado.NUM_COLEGIATURA || cip).trim();

    // 4. Verificar estado registral (FALLECIDO / TEMPORAL / TRANSFERIDO)
    const estadoVal = await this.validarEstadoColegiadoParaActualizacion(colegiado);
    if (estadoVal.bloqueado) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: `ESTADO_${estadoVal.tipo}`,
        message: estadoVal.mensaje,
      });
    }

    // 5. Verificar solicitud pendiente de revisión administrativa
    const pendienteRev = await this.obtenerSolicitudPendienteRevision(cipStr);
    if (pendienteRev) {
      throw new ConflictException({
        statusCode: 409,
        codigoError: 'PENDIENTE_REVISION',
        message:
          'Ya existe una solicitud de actualización en revisión administrativa para su expediente. Por favor espere la resolución o comuníquese con Mesa de Partes.',
      });
    }

    // 6. Verificar restricción de edición (2 horas tras 1 edición / 24 horas si supera 2 ediciones)
    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(
      cipStr,
      dniReal,
      String(colegiado.COLEGIADO_ID),
    );
    const cooldown = await this.verificarRestriccionEdicion(
      cipStr,
      dniReal,
      String(colegiado.COLEGIADO_ID),
    );
    if (cooldown?.bloqueado) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: cooldown.tipo,
        message: cooldown.mensaje,
        horasRestantes: cooldown.horasRestantes,
        minutosRestantes: cooldown.minutosRestantes,
        tiempoTexto: cooldown.tiempoTexto,
        proximaFechaPermitida: cooldown.proximaFechaDisponible,
      });
    }

    const ficha = this.construirFichaColegiado(colegiado, ultimaAct);
    const correoVigente = String(ficha.email || '').trim().toLowerCase();

    if (!correoVigente || !correoVigente.includes('@')) {
      throw new BadRequestException({
        statusCode: 400,
        codigoError: 'SIN_CORREO_REGISTRADO',
        message:
          'Su ficha colegial no cuenta con un correo electrónico válido registrado para enviar el código de verificación. Solicite el registro escribiendo a sistemas@cipcusco.org.pe / asistsistemas@cipcusco.org.pe o al WhatsApp +51 989 142 651.',
      });
    }

    // 7. Invalidar sesiones de autenticación previas pendientes de este CIP
    await this.prisma.actualizacionSesion.updateMany({
      where: {
        cip: cipStr,
        estado: { in: ['IDENTIFICADO', 'AUTH_OTP_PENDIENTE'] },
      },
      data: { estado: 'EXPIRADA', otpHash: null },
    });

    // Purga oportunista de sesiones expiradas (> 2h)
    this.prisma.actualizacionSesion
      .deleteMany({
        where: { expiresAt: { lt: new Date(Date.now() - 2 * 60 * 60 * 1000) } },
      })
      .catch(() => {});

    const sessionToken = generarTokenOpaco(32);
    const tokenHash = hashSeguro(sessionToken, secret);
    const identificadorHash = hashSeguro(`EMAIL:${correoVigente}`, secret);
    const expiresAt = new Date(Date.now() + AUTH_OTP_TTL_MS);

    await this.prisma.actualizacionSesion.create({
      data: {
        tokenHash,
        canalAuth: 'EMAIL',
        identificadorHash,
        colegiadoId: ficha.colegiadoId,
        cip: cipStr,
        dniHash: dniRealHash,
        estado: 'IDENTIFICADO',
        otpDestino: correoVigente,
        otpIntentos: 0,
        expiresAt,
        ipAddress: ip.slice(0, 45),
        userAgent: userAgent.slice(0, 500),
      },
    });

    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: 'CREATE',
      entity: 'colegiado_actualizacion',
      entityId: cipStr,
      changes: {
        subAction: 'AUTH_IDENTIFICACION_OK',
        correoEnmascarado: enmascararCorreo(correoVigente),
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      success: true,
      sessionToken,
      correoEnmascarado: enmascararCorreo(correoVigente),
      expiraEnSegundos: AUTH_OTP_TTL_MINUTOS * 60,
      message: 'Identidad verificada. Confirme el envío del código de verificación a su correo registrado.',
    };
  }

  /**
   * PASO 2: Genera y envía el código OTP de 6 dígitos (validez estricta de 5 minutos)
   * al correo registrado vinculado a la sesión identificada.
   */
  async enviarCodigoAuth(dto: EnviarCodigoAuthDto, ip: string, userAgent: string) {
    const sesion = await this.obtenerSesionActiva(dto.sessionToken, [
      'IDENTIFICADO',
      'AUTH_OTP_PENDIENTE',
    ]);

    if (!sesion.cip || !sesion.otpDestino) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'ACCESO_DENEGADO_REINICIAR',
        message: 'La sesión no es válida. Por seguridad, inicie el proceso nuevamente.',
      });
    }

    // Verificar bloqueo 24h (fail-closed)
    const bloqueo = await this.verificarBloqueoSeguridad(sesion.cip, sesion.identificadorHash);
    if (bloqueo?.bloqueado) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'BLOQUEO_SEGURIDAD_24H',
        message: bloqueo.mensaje,
      });
    }

    // Cooldown de 60s si ya se envió un código en esta sesión
    if (sesion.otpEnviadoAt) {
      const elapsed = Date.now() - new Date(sesion.otpEnviadoAt).getTime();
      if (elapsed < OTP_REENVIO_COOLDOWN_MS) {
        const faltan = Math.ceil((OTP_REENVIO_COOLDOWN_MS - elapsed) / 1000);
        throw new BadRequestException(`Por seguridad, espere ${faltan} segundos antes de solicitar un nuevo código.`);
      }
    }

    // Límite de 3 códigos enviados en los últimos 15 minutos por CIP
    const hace15Min = new Date(Date.now() - 15 * 60 * 1000);
    const enviosRecientes = await this.prisma.actualizacionSesion.count({
      where: {
        cip: sesion.cip,
        otpEnviadoAt: { gte: hace15Min },
      },
    });

    if (enviosRecientes >= MAX_CODIGOS_POR_15_MIN) {
      throw new ForbiddenException({
        statusCode: 403,
        message: 'Ha alcanzado el límite temporal de solicitudes de código. Intente nuevamente en 15 minutos.',
      });
    }

    const colegiado = await this.legacyService.getColegiadoByNumero(sesion.cip);
    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(
      sesion.cip,
      undefined,
      sesion.colegiadoId || undefined,
    );
    const ficha = this.construirFichaColegiado(colegiado, ultimaAct);
    const politica = await this.obtenerPoliticaPrivacidadActiva();

    const codigoOtp = generarCodigoOtp();
    const otpHash = hashSeguro(`${sesion.id}:${codigoOtp}`, this.getHmacSecret());
    const otpExpiraEn = new Date(Date.now() + AUTH_OTP_TTL_MS);

    await this.prisma.actualizacionSesion.update({
      where: { id: sesion.id },
      data: {
        estado: 'AUTH_OTP_PENDIENTE',
        otpHash,
        otpIntentos: 0,
        otpEnviadoAt: new Date(),
        otpExpiraEn,
        expiresAt: otpExpiraEn,
      },
    });

    const envio = await this.emailService.enviarCodigoOtp({
      cip: sesion.cip,
      nombres: ficha.nombreCompleto,
      destino: sesion.otpDestino,
      codigoOtp,
      expiraMinutos: AUTH_OTP_TTL_MINUTOS,
      canalArcoEmail: politica.canalArcoEmail,
    });

    if (!envio.sent) {
      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { estado: 'EXPIRADA', otpHash: null },
      });
      throw new ServiceUnavailableException(
        'No se pudo despachar el código de verificación por correo en este momento. Intente nuevamente más tarde.',
      );
    }

    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: 'UPDATE',
      entity: 'colegiado_actualizacion',
      entityId: sesion.cip,
      changes: {
        subAction: 'AUTH_OTP_ENVIADO',
        correoEnmascarado: enmascararCorreo(sesion.otpDestino),
        simulado: envio.simulated,
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      success: true,
      correoEnmascarado: enmascararCorreo(sesion.otpDestino),
      expiraEnSegundos: AUTH_OTP_TTL_MINUTOS * 60,
      simulado: envio.simulated,
      message: `Hemos enviado un código de verificación de 6 dígitos a ${enmascararCorreo(sesion.otpDestino)}, válido estrictamente por 5 minutos.`,
    };
  }

  /**
   * PASO 2: Valida el código OTP de 6 dígitos (estricto <= 5 min, máx 3 intentos).
   * Si es válido, genera preguntas en servidor (incluyendo Dirección y Fecha de último pago)
   * y devuelve ÚNICAMENTE la Pregunta #1 (sin respuestas ni PII).
   */
  async validarCodigoCorreo(dto: ValidarCodigoCorreoDto, ip: string, userAgent: string) {
    const tokenHash = hashSeguro(dto.sessionToken, this.getHmacSecret());
    const sesion = await this.prisma.actualizacionSesion.findUnique({ where: { tokenHash } });

    const denegarGenerico: () => never = () => {
      throw new UnauthorizedException({
        statusCode: 401,
        codigoError: 'CODIGO_INVALIDO',
        message: 'No fue posible validar el acceso. Verifique el código o solicite uno nuevo.',
      });
    };

    if (!sesion || sesion.estado !== 'AUTH_OTP_PENDIENTE') {
      return denegarGenerico();
    }

    if (!sesion.otpExpiraEn || new Date(sesion.otpExpiraEn).getTime() <= Date.now()) {
      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { estado: 'EXPIRADA', otpHash: null },
      });
      await this.auditService.log({
        userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
        action: 'UPDATE',
        entity: 'colegiado_seguridad_bloqueo',
        entityId: sesion.cip || sesion.identificadorHash?.slice(0, 32) || 'unknown',
        changes: { subAction: 'AUTH_OTP_EXPIRADO', cip: sesion.cip },
        ipAddress: ip,
        userAgent,
      });
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'OTP_EXPIRADO',
        message: 'El código de verificación ha expirado (validez máxima de 5 minutos). Solicite un nuevo código.',
      });
    }

    // Si es sesión dummy o hash no coincide -> registrar intento fallido y responder genérico
    const candidateHash = hashSeguro(`${sesion.id}:${dto.codigoOtp.trim()}`, this.getHmacSecret());
    const esValido = Boolean(sesion.colegiadoId && sesion.cip && sesion.otpHash && compararHashConstante(sesion.otpHash, candidateHash));

    if (!esValido) {
      const nuevosIntentos = sesion.otpIntentos + 1;
      const excedio = nuevosIntentos >= MAX_INTENTOS_OTP;

      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: {
          otpIntentos: nuevosIntentos,
          estado: excedio ? 'DENEGADA' : 'AUTH_OTP_PENDIENTE',
          otpHash: excedio ? null : sesion.otpHash,
        },
      });

      await this.registrarFalloSeguridadInterno({
        cip: sesion.cip,
        identificadorHash: sesion.identificadorHash,
        ip,
        userAgent,
        motivo: 'EXCESO_INTENTOS_OTP',
        umbralBloqueo: MAX_INTENTOS_AUTH_FALLIDOS,
        detalleInterno: { intentoSesion: nuevosIntentos, sesionDummy: !sesion.colegiadoId },
      });

      if (excedio) {
        throw new ForbiddenException({
          statusCode: 403,
          codigoError: 'ACCESO_DENEGADO_REINICIAR',
          message: 'No fue posible validar el acceso. Por seguridad, debe iniciar el proceso nuevamente solicitando un nuevo código.',
        });
      }
      denegarGenerico();
    }

    // OTP válido: invalidarlo inmediatamente (un solo uso) y generar preguntas secuenciales en servidor
    const colegiado = await this.legacyService.getColegiadoByNumero(sesion.cip!);
    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(sesion.cip!, undefined, sesion.colegiadoId || undefined);
    const ficha = this.construirFichaColegiado(colegiado, ultimaAct);

    const { completas, publicas, reserva } = generarPreguntasSeguridadServidor({
      direccion: ficha.direccion,
      referencia: ficha.referencia,
      celular: ficha.celular,
      email: ficha.email,
      fechaUltimoPago: ficha.fechaUltimoPago,
      fechaHabilitado: ficha.fechaHabilitado,
      fechaNacimiento: ficha.fechaNacimiento,
      esVitalicio: ficha.esVitalicio,
      distrito: ficha.distrito,
      provincia: ficha.provincia,
      departamento: ficha.departamento,
      estadoCivil: ficha.estadoCivil,
    });

    if (completas.length === 0) {
      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { estado: 'DENEGADA', otpHash: null },
      });
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'DATOS_INSUFICIENTES_VALIDACION',
        message:
          'Su ficha no cuenta con suficientes datos privados registrados para completar la verificación en línea. Comuníquese a sistemas@cipcusco.org.pe o al WhatsApp +51 989 142 651.',
      });
    }

    const estadoPreguntas = {
      preguntas: completas,
      reserva,
      fallosConsecutivos: 0,
    };

    const expiraPreguntas = new Date(Date.now() + SESION_PREGUNTAS_TTL_MS);
    await this.prisma.actualizacionSesion.update({
      where: { id: sesion.id },
      data: {
        estado: 'PREGUNTAS_EN_CURSO',
        otpHash: null,
        preguntasJson: JSON.stringify(estadoPreguntas),
        preguntaActualIdx: 0,
        expiresAt: expiraPreguntas,
      },
    });

    const totalRondas = completas.some((p) => p.ronda === 2) ? 2 : 1;
    return {
      validado: true,
      rondaActual: publicas[0].ronda || 1,
      totalRondas,
      preguntaEnRonda: publicas[0].preguntaEnRonda || 1,
      totalEnRonda: publicas[0].totalEnRonda || publicas.length,
      preguntaActual: 1,
      totalPreguntas: publicas.length,
      expiraEnSegundos: Math.floor(SESION_PREGUNTAS_TTL_MS / 1000),
      pregunta: publicas[0],
    };
  }

  /**
   * PASO 3: Responde preguntas de seguridad UNA POR UNA en el servidor con política progresiva:
   * - 1.º y 2.º fallo consecutivo (en modo normal): informa "Respuesta equivocada" y salta a otra pregunta distinta (de reserva).
   * - Acierto en modo normal: resetea fallosConsecutivos a 0 y avanza a la siguiente pregunta.
   * - 3.º fallo consecutivo: bloqueo suave (0 min espera) -> reinicia al inicio para volver a ingresar CIP y DNI (nivelBloqueo = 1).
   * - Si vuelve a fallar tras el reinicio suave: escalado progresivo estricto 5 min -> 10 min -> 30 min -> 24 horas.
   */
  async responderPregunta(dto: ResponderPreguntaDto, ip: string, userAgent: string) {
    const sesion = await this.obtenerSesionActiva(dto.sessionToken, ['PREGUNTAS_EN_CURSO']);
    if (!sesion.cip) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'ACCESO_DENEGADO_REINICIAR',
        message: 'No fue posible validar su identidad. Por seguridad, debe iniciar el proceso nuevamente.',
      });
    }

    let preguntasGuardadas: PreguntaSeguridadCompleta[] = [];
    let preguntasReserva: PreguntaSeguridadCompleta[] = [];
    let fallosConsecutivos = 0;

    try {
      const parsed = JSON.parse(sesion.preguntasJson || '[]');
      if (Array.isArray(parsed)) {
        preguntasGuardadas = parsed;
      } else if (parsed && typeof parsed === 'object') {
        preguntasGuardadas = Array.isArray(parsed.preguntas) ? parsed.preguntas : [];
        preguntasReserva = Array.isArray(parsed.reserva) ? parsed.reserva : [];
        fallosConsecutivos = Number(parsed.fallosConsecutivos || 0);
      }
    } catch {
      preguntasGuardadas = [];
    }

    const idxActual = Number(sesion.preguntaActualIdx || 0);
    const preguntaActual = preguntasGuardadas[idxActual];
    if (!preguntaActual) {
      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { estado: 'DENEGADA', preguntasJson: null },
      });
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'ACCESO_DENEGADO_REINICIAR',
        message: 'No fue posible validar su identidad. Por seguridad, debe iniciar el proceso nuevamente.',
      });
    }

    const normalizar = (v: string) => String(v || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const coincide = normalizar(dto.respuesta) === normalizar(preguntaActual.respuestaCorrecta);
    const totalRondas = preguntasGuardadas.some((p) => p.ronda === 2) ? 2 : 1;

    if (!coincide) {
      const { nivelBloqueo, record: bloqueoPrevio } = await this.obtenerNivelBloqueoPreguntas(
        sesion.cip,
        sesion.identificadorHash,
      );

      // MODO NORMAL (nivelBloqueo === 0): tolera 1.º y 2.º fallo cambiando a otra pregunta distinta;
      // al 3.º fallo consecutivo ejecuta reinicio suave al inicio (CIP y DNI) sin tiempo de bloqueo.
      if (nivelBloqueo === 0) {
        const nuevosFallos = fallosConsecutivos + 1;

        if (nuevosFallos < MAX_FALLOS_CONSECUTIVOS_SUAVES && preguntasReserva.length > 0) {
          const reemplazoRaw = preguntasReserva.shift()!;
          const reemplazo: PreguntaSeguridadCompleta = {
            ...reemplazoRaw,
            ronda: preguntaActual.ronda || 1,
            preguntaEnRonda: preguntaActual.preguntaEnRonda || idxActual + 1,
            totalEnRonda: preguntaActual.totalEnRonda || preguntasGuardadas.length,
          };
          preguntasGuardadas[idxActual] = reemplazo;

          const nuevoEstadoJson = JSON.stringify({
            preguntas: preguntasGuardadas,
            reserva: preguntasReserva,
            fallosConsecutivos: nuevosFallos,
          });

          await this.prisma.actualizacionSesion.update({
            where: { id: sesion.id },
            data: {
              preguntasJson: nuevoEstadoJson,
              intentosPreguntas: sesion.intentosPreguntas + 1,
            },
          });

          // Continuación silenciosa (anti-oráculo): NO indicar que la respuesta fue incorrecta;
          // solo pasar a la siguiente pregunta distinta hasta completar o alcanzar 3 fallos consecutivos.
          return {
            completado: false,
            cambioDeRonda: false,
            rondaActual: reemplazo.ronda || 1,
            totalRondas,
            preguntaEnRonda: reemplazo.preguntaEnRonda || idxActual + 1,
            totalEnRonda: reemplazo.totalEnRonda || preguntasGuardadas.length,
            preguntaActual: idxActual + 1,
            totalPreguntas: preguntasGuardadas.length,
            pregunta: {
              id: reemplazo.id,
              ronda: reemplazo.ronda || 1,
              preguntaEnRonda: reemplazo.preguntaEnRonda || idxActual + 1,
              totalEnRonda: reemplazo.totalEnRonda || preguntasGuardadas.length,
              enunciado: reemplazo.enunciado,
              opciones: reemplazo.opciones,
            },
          };
        }

        // 3.º fallo consecutivo (o sin preguntas de reserva): Reinicio suave al inicio (0 min espera, nivelBloqueo = 1)
        await this.prisma.actualizacionSesion.update({
          where: { id: sesion.id },
          data: {
            estado: 'DENEGADA',
            preguntasJson: null,
            intentosPreguntas: sesion.intentosPreguntas + 1,
          },
        });

        await this.guardarEstadoProgresivoPreguntas({
          cip: sesion.cip,
          identificadorHash: sesion.identificadorHash,
          recordExistente: bloqueoPrevio,
          nuevoNivel: 1,
          duracionMinutos: null,
          ip,
          userAgent,
          subAction: 'REINICIO_SUAVE_PREGUNTAS',
          detalleInterno: {
            fallosConsecutivos: nuevosFallos,
            preguntaIdxFallida: idxActual + 1,
            rondaFallida: preguntaActual.ronda || 1,
          },
        });

        throw new ForbiddenException({
          statusCode: 403,
          codigoError: 'ACCESO_DENEGADO_REINICIAR',
          reinicioSuave: true,
          nivelBloqueo: 1,
          minutosEspera: 0,
          proximaFechaPermitida: null,
          message:
            'Ha fallado en las preguntas de seguridad (3 respuestas incorrectas consecutivas). Por seguridad, se reiniciará el proceso para que ingrese nuevamente su número de CIP y DNI.',
        });
      }

      // MODO EN OBSERVACIÓN (nivelBloqueo >= 1): Bloqueo progresivo 5 min -> 10 min -> 30 min -> 24 horas
      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: {
          estado: 'DENEGADA',
          preguntasJson: null,
          intentosPreguntas: sesion.intentosPreguntas + 1,
        },
      });

      const nivelAplicar = Math.min(Math.max(1, nivelBloqueo), ESCALA_BLOQUEO_PREGUNTAS_MINUTOS.length);
      const minutosBloqueo = ESCALA_BLOQUEO_PREGUNTAS_MINUTOS[nivelAplicar - 1];
      const siguienteNivel = Math.min(nivelAplicar + 1, ESCALA_BLOQUEO_PREGUNTAS_MINUTOS.length);
      const textoDuracion = this.formatearDuracionBloqueo(minutosBloqueo);

      const resultadoBloqueo = await this.guardarEstadoProgresivoPreguntas({
        cip: sesion.cip,
        identificadorHash: sesion.identificadorHash,
        recordExistente: bloqueoPrevio,
        nuevoNivel: siguienteNivel,
        duracionMinutos: minutosBloqueo,
        ip,
        userAgent,
        subAction: 'BLOQUEO_PROGRESIVO_PREGUNTAS',
        detalleInterno: {
          nivelAplicado: nivelAplicar,
          siguienteNivel,
          minutosBloqueo,
          preguntaIdxFallida: idxActual + 1,
          rondaFallida: preguntaActual.ronda || 1,
        },
      });

      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'ACCESO_DENEGADO_REINICIAR',
        reinicioSuave: false,
        nivelBloqueo: nivelAplicar,
        minutosEspera: minutosBloqueo,
        proximaFechaPermitida: resultadoBloqueo.bloqueadoHasta?.toISOString() || null,
        message: `Ha fallado en la validación de las preguntas de seguridad. Por fallos reiterados, su acceso quedó bloqueado durante ${textoDuracion}. Podrá volver a intentarlo a partir del ${resultadoBloqueo.proximaFechaStr || 'tiempo indicado'}.`,
      });
    }

    // RESPUESTA CORRECTA: reiniciar contador de fallos consecutivos a 0 y avanzar
    const siguienteIdx = idxActual + 1;
    if (siguienteIdx < preguntasGuardadas.length) {
      const estadoActualizadoJson = JSON.stringify({
        preguntas: preguntasGuardadas,
        reserva: preguntasReserva,
        fallosConsecutivos: 0,
      });

      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: {
          preguntaActualIdx: siguienteIdx,
          preguntasJson: estadoActualizadoJson,
        },
      });

      const sig = preguntasGuardadas[siguienteIdx];
      const cambioDeRonda = (sig.ronda || 1) > (preguntaActual.ronda || 1);
      return {
        completado: false,
        cambioDeRonda,
        rondaActual: sig.ronda || 1,
        totalRondas,
        preguntaEnRonda: sig.preguntaEnRonda || siguienteIdx + 1,
        totalEnRonda: sig.totalEnRonda || preguntasGuardadas.length,
        preguntaActual: siguienteIdx + 1,
        totalPreguntas: preguntasGuardadas.length,
        pregunta: {
          id: sig.id,
          ronda: sig.ronda || 1,
          preguntaEnRonda: sig.preguntaEnRonda || siguienteIdx + 1,
          totalEnRonda: sig.totalEnRonda || preguntasGuardadas.length,
          enunciado: sig.enunciado,
          opciones: sig.opciones,
        },
      };
    }

    // Todas las preguntas fueron respondidas correctamente -> abrir ventana estricta de 180s
    await this.desactivarBloqueoTrasExito(sesion.cip, sesion.identificadorHash, 'VALIDACION_PREGUNTAS_EXITOSA');

    const colegiado = await this.legacyService.getColegiadoByNumero(sesion.cip);
    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(sesion.cip, undefined, sesion.colegiadoId || undefined);
    const ficha = this.construirFichaColegiado(colegiado, ultimaAct);

    const nuevaExpiracion = new Date(Date.now() + SESION_EDICION_TTL_MS);
    await this.prisma.actualizacionSesion.update({
      where: { id: sesion.id },
      data: {
        estado: 'VERIFICADA',
        expiresAt: nuevaExpiracion,
        preguntasJson: null,
      },
    });

    const tieneCorreoPrevio = Boolean(ficha.email && ficha.email.includes('@'));
    return {
      completado: true,
      segundosRestantes: SESION_EDICION_TTL_SEGUNDOS,
      expiraEn: nuevaExpiracion.toISOString(),
      tieneCorreoPrevio,
      emailAnteriorEnmascarado: tieneCorreoPrevio ? enmascararCorreo(ficha.email) : '',
      colegiado: ficha,
    };
  }

  private async obtenerSesionActiva(sessionToken: string, estadosPermitidos: string[]) {
    const tokenHash = hashSeguro(sessionToken, this.getHmacSecret());
    const sesion = await this.prisma.actualizacionSesion.findUnique({
      where: { tokenHash },
    });

    if (!sesion) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'SESION_INVALIDA',
        message: 'La sesión de actualización no es válida. Por favor inicie el proceso nuevamente.',
      });
    }

    if (new Date(sesion.expiresAt).getTime() <= Date.now()) {
      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { estado: 'EXPIRADA' },
      });
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'SESION_EXPIRADA',
        message: 'El tiempo límite de la sesión ha expirado por seguridad. Por favor inicie nuevamente.',
      });
    }

    if (!estadosPermitidos.includes(sesion.estado)) {
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'ESTADO_SESION_INVALIDO',
        message: 'Debe completar los pasos previos de verificación antes de continuar.',
      });
    }

    return sesion;
  }

  private validarYNormalizarPayload(dto: SolicitarActualizacionDto, datosActuales: any) {
    const emailNuevo = dto.email.trim().toLowerCase();
    const celularNuevo = dto.celular.trim().replace(/\s+/g, '');
    const fechaNacimientoNuevo = dto.fechaNacimiento ? dto.fechaNacimiento.trim().slice(0, 10) : null;
    const sexoNuevo = dto.sexo
      ? dto.sexo.toUpperCase().startsWith('M') || dto.sexo === '1'
        ? 'M'
        : 'F'
      : null;

    if (process.env.NODE_ENV !== 'test') {
      const dominiosProhibidos = [
        'test.com', 'prueba.com', 'ejemplo.com', 'fake.com', 'correo.com',
        'yopmail.com', 'mailinator.com', 'tempmail.com', 'asdf.com',
      ];
      const usuariosProhibidos = ['test', 'prueba', 'fake', 'asdf', 'correo', 'email', 'usuario', 'admin'];
      const [uPart, dPart] = emailNuevo.split('@');
      if (dominiosProhibidos.includes(dPart) || usuariosProhibidos.includes(uPart)) {
        throw new BadRequestException('El correo electrónico no puede ser ficticio o de prueba.');
      }
    }

    const digitosCel = celularNuevo.replace(/\D/g, '');
    const digitosSin51 = digitosCel.startsWith('51') && digitosCel.length === 11 ? digitosCel.slice(2) : digitosCel;
    const telefonosPrueba = [
      '999999999', '911111111', '900000000', '922222222', '933333333',
      '944444444', '955555555', '966666666', '977777777', '988888888',
      '987654321', '987654320', '912345678', '923456789', '901234567',
      '987987987', '912912912', '909090909', '989898989', '900000001',
    ];
    if (telefonosPrueba.includes(digitosSin51) || telefonosPrueba.includes(digitosCel)) {
      throw new BadRequestException('El número de celular ingresado es un número de prueba no permitido.');
    }

    if (celularNuevo.startsWith('+51') && (digitosSin51.length !== 9 || !digitosSin51.startsWith('9'))) {
      throw new BadRequestException('Para Perú (+51), el número celular debe tener 9 dígitos e iniciar con 9.');
    }

    if (fechaNacimientoNuevo && datosActuales.fechaIngreso) {
      const fNac = new Date(`${fechaNacimientoNuevo}T00:00:00`);
      const fCol = new Date(`${datosActuales.fechaIngreso}T00:00:00`);
      if (!isNaN(fNac.getTime()) && !isNaN(fCol.getTime())) {
        if (fNac >= fCol) {
          throw new BadRequestException(
            `Inconsistencia en fechas: Su fecha de nacimiento (${fechaNacimientoNuevo}) no puede ser igual o posterior a su fecha de incorporación/colegiatura (${datosActuales.fechaIngreso}).`,
          );
        }
        let edad = fCol.getFullYear() - fNac.getFullYear();
        const mDiff = fCol.getMonth() - fNac.getMonth();
        if (mDiff < 0 || (mDiff === 0 && fCol.getDate() < fNac.getDate())) edad--;
        if (edad < 18) {
          throw new BadRequestException(
            `Inconsistencia en fechas: La fecha de nacimiento indica que tenía ${edad} años al colegiarse. Se requiere al menos 18 años.`,
          );
        }
      }
    }

    const direccionNuevo = dto.direccion ? dto.direccion.trim() : null;
    const departamentoNuevo = dto.departamento ? dto.departamento.trim().toUpperCase() : null;
    const provinciaNuevo = dto.provincia ? dto.provincia.trim().toUpperCase() : null;
    const distritoNuevo = dto.distrito ? dto.distrito.trim().toUpperCase() : null;
    const referenciaNuevo = dto.referencia ? dto.referencia.trim() : null;
    const estadoCivilNuevo = dto.estadoCivil ? this.normalizarEstadoCivil(dto.estadoCivil, null) : null;

    return {
      emailNuevo,
      celularNuevo,
      fechaNacimientoNuevo,
      sexoNuevo,
      direccionNuevo,
      departamentoNuevo,
      provinciaNuevo,
      distritoNuevo,
      referenciaNuevo,
      estadoCivilNuevo,
      consienteComunicacionesOpcionales: Boolean(dto.consienteComunicacionesOpcionales),
      sinAccesoCorreoAnterior: Boolean(dto.sinAccesoCorreoAnterior),
    };
  }

  private normalizarCelularComparable(cel: string | null | undefined): string {
    const digitos = String(cel || '').replace(/\D/g, '');
    if (digitos.startsWith('51') && digitos.length === 11 && digitos.slice(2).startsWith('9')) {
      return digitos.slice(2);
    }
    return digitos;
  }

  /**
   * Etapa 3: Evalúa la solicitud de actualización sobre una sesión VERIFICADA (<= 180s).
   * - Cambios de filiación (fechaNacimiento/sexo) o sinAccesoCorreoAnterior -> PENDIENTE_REVISION (sin tocar LEGACY_DB).
   * - Cambios de contacto (email/celular) -> Envía código OTP de 6 dígitos (al correo anterior si existe, o al nuevo si no tenía previo).
   * - Cambios no críticos (ubigeo/dirección/referencia/estadoCivil) -> Aplica inmediatamente.
   */
  async solicitarActualizacion(dto: SolicitarActualizacionDto, ip: string, userAgent: string) {
    const sesion = await this.obtenerSesionActiva(dto.sessionToken, ['VERIFICADA']);
    if (!sesion.cip) {
      throw new ForbiddenException('Sesión inválida. Inicie el proceso nuevamente.');
    }

    if (dto.aceptoTerminos !== true) {
      throw new BadRequestException('Es obligatorio aceptar la Declaración Jurada y el Aviso de Privacidad (Ley N.º 29733).');
    }

    const colegiado = await this.legacyService.getColegiadoByNumero(sesion.cip);
    const estadoVal = await this.validarEstadoColegiadoParaActualizacion(colegiado);
    if (estadoVal.bloqueado) {
      throw new ForbiddenException({ statusCode: 403, bloqueado: true, estadoColegiado: estadoVal.tipo, message: estadoVal.mensaje });
    }

    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(sesion.cip, undefined, sesion.colegiadoId || undefined);
    const cooldown = await this.verificarRestriccionEdicion(sesion.cip, undefined, sesion.colegiadoId || undefined);
    if (cooldown?.bloqueado) {
      throw new ForbiddenException({
        statusCode: 403,
        bloqueado: true,
        estadoColegiado: cooldown.tipo,
        cooldown: true,
        cooldownHoras: cooldown.cooldownHoras,
        horasRestantes: cooldown.horasRestantes,
        minutosRestantes: cooldown.minutosRestantes,
        proximaFechaStr: cooldown.proximaFechaStr,
        proximaActualizacionDisponible: cooldown.proximaFechaDisponible,
        tiempoTexto: cooldown.tiempoTexto,
        message: cooldown.mensaje,
      });
    }

    const datosActuales = this.construirFichaColegiado(colegiado, ultimaAct);
    const norm = this.validarYNormalizarPayload(dto, datosActuales);
    const politica = await this.obtenerPoliticaPrivacidadActiva();

    const emailAnterior = String(datosActuales.email || '').trim().toLowerCase();
    const tieneCorreoPrevio = Boolean(emailAnterior && emailAnterior.includes('@'));

    const cambioEmail = norm.emailNuevo !== emailAnterior;
    const cambioCelular =
      this.normalizarCelularComparable(norm.celularNuevo) !== this.normalizarCelularComparable(datosActuales.celular);
    const fechaNacActual = String(datosActuales.fechaNacimiento || '').slice(0, 10);
    const cambioFechaNac =
      Boolean(fechaNacActual) &&
      Boolean(norm.fechaNacimientoNuevo) &&
      String(norm.fechaNacimientoNuevo) !== fechaNacActual;
    const sexoActual = String(datosActuales.sexo || '').trim();
    const cambioSexo = Boolean(sexoActual) && Boolean(norm.sexoNuevo) && norm.sexoNuevo !== sexoActual;
    const cambioFiliacion = cambioFechaNac || cambioSexo;
    const sinAccesoCorreo = norm.sinAccesoCorreoAnterior && tieneCorreoPrevio;

    // RUTA A: Revisión manual obligatoria (filiación o pérdida de acceso al correo anterior)
    if (cambioFiliacion || sinAccesoCorreo) {
      const motivos: string[] = [];
      if (cambioFiliacion) motivos.push('CAMBIO_FILIACION');
      if (sinAccesoCorreo) motivos.push('SIN_ACCESO_CORREO_ANTERIOR');
      const motivoRevision = motivos.join('_Y_');

      const registroPendiente = await this.prisma.colegiadoActualizacion.create({
        data: {
          colegiadoId: datosActuales.colegiadoId,
          cip: datosActuales.cip,
          dni: datosActuales.dni,
          nombres: datosActuales.nombreCompleto,
          emailAnterior: datosActuales.email || null,
          emailNuevo: norm.emailNuevo,
          celularAnterior: datosActuales.celular || null,
          celularNuevo: norm.celularNuevo,
          fechaNacimientoAnterior: datosActuales.fechaNacimiento || null,
          fechaNacimientoNuevo: norm.fechaNacimientoNuevo,
          sexoAnterior: datosActuales.sexo || null,
          sexoNuevo: norm.sexoNuevo,
          direccionAnterior: datosActuales.direccion || null,
          direccionNuevo: norm.direccionNuevo,
          departamentoAnterior: datosActuales.departamento || null,
          departamentoNuevo: norm.departamentoNuevo,
          provinciaAnterior: datosActuales.provincia || null,
          provinciaNuevo: norm.provinciaNuevo,
          distritoAnterior: datosActuales.distrito || null,
          distritoNuevo: norm.distritoNuevo,
          referenciaAnterior: datosActuales.referencia || null,
          referenciaNuevo: norm.referenciaNuevo,
          estadoCivilAnterior: datosActuales.estadoCivil || null,
          estadoCivilNuevo: norm.estadoCivilNuevo,
          ipAddress: ip.slice(0, 45),
          userAgent: userAgent.slice(0, 500),
          estado: 'PENDIENTE_REVISION',
          aceptoTerminos: true,
          terminosVersion: politica.version,
          terminosHash: politica.textoHash,
          aceptoTerminosAt: new Date(),
          consienteComunicacionesOpcionales: norm.consienteComunicacionesOpcionales,
          requiereRevision: true,
          motivoRevision,
          estadoRevision: 'PENDIENTE',
          otpVerificado: false,
        },
      });

      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { estado: 'COMPLETADA', payloadPendienteJson: null },
      });

      let alertaAnteriorEnviada = false;
      if (tieneCorreoPrevio) {
        alertaAnteriorEnviada = await this.emailService.enviarAlertaCorreoAnterior({
          cip: datosActuales.cip,
          nombres: datosActuales.nombreCompleto,
          correoAnterior: emailAnterior,
          correoNuevo: norm.emailNuevo,
          celularNuevo: norm.celularNuevo,
          motivo: `Solicitud en revisión administrativa (${motivoRevision})`,
          fechaRegistro: registroPendiente.createdAt,
          idOperacion: registroPendiente.id,
          canalArcoEmail: politica.canalArcoEmail,
        });
        if (alertaAnteriorEnviada) {
          await this.prisma.colegiadoActualizacion.update({
            where: { id: registroPendiente.id },
            data: { alertaCorreoAnteriorEnviada: true },
          });
        }
      }

      const emailNotifEnviado = await this.emailService.enviarNotificacionRevision({
        cip: datosActuales.cip,
        nombres: datosActuales.nombreCompleto,
        destino: norm.emailNuevo,
        estado: 'PENDIENTE',
        motivo: motivoRevision,
        idOperacion: registroPendiente.id,
        canalArcoEmail: politica.canalArcoEmail,
      });

      await this.auditService.log({
        userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
        action: 'CREATE',
        entity: 'colegiado_actualizacion',
        entityId: registroPendiente.id,
        changes: {
          subAction: 'SOLICITUD_PENDIENTE_REVISION',
          cip: datosActuales.cip,
          motivoRevision,
          terminosVersion: politica.version,
          terminosHash: politica.textoHash,
          consienteComunicacionesOpcionales: norm.consienteComunicacionesOpcionales,
          email: { old: datosActuales.email, new: norm.emailNuevo },
          celular: { old: datosActuales.celular, new: norm.celularNuevo },
          fechaNacimiento: { old: datosActuales.fechaNacimiento, new: norm.fechaNacimientoNuevo },
          sexo: { old: datosActuales.sexo, new: norm.sexoNuevo },
        },
        ipAddress: ip,
        userAgent,
      });

      return {
        success: true,
        requiereOtp: false,
        requiereRevision: true,
        estado: 'PENDIENTE_REVISION',
        motivoRevision,
        emailEnviado: emailNotifEnviado,
        alertaCorreoAnteriorEnviada: alertaAnteriorEnviada,
        message:
          'Su solicitud ha sido registrada y enviada a revisión administrativa antes de modificarse en el padrón oficial. Recibirá un correo cuando sea aprobada u observada.',
        data: {
          id: registroPendiente.id,
          cip: registroPendiente.cip,
          dni: registroPendiente.dni,
          nombres: registroPendiente.nombres,
          email: registroPendiente.emailNuevo,
          celular: registroPendiente.celularNuevo,
          fechaNacimiento: registroPendiente.fechaNacimientoNuevo,
          sexo: registroPendiente.sexoNuevo,
          direccion: registroPendiente.direccionNuevo,
          departamento: registroPendiente.departamentoNuevo,
          provincia: registroPendiente.provinciaNuevo,
          distrito: registroPendiente.distritoNuevo,
          referencia: registroPendiente.referenciaNuevo,
          estadoCivil: registroPendiente.estadoCivilNuevo,
          terminosVersion: registroPendiente.terminosVersion,
          consienteComunicacionesOpcionales: registroPendiente.consienteComunicacionesOpcionales,
          fechaActualizacion: registroPendiente.createdAt,
        },
      };
    }

    // RUTA B: Cambio crítico de contacto (email o celular) -> exige OTP de 6 dígitos por correo.
    // Como el colegiado ya validó su identidad mediante OTP en el correo registrado + preguntas privadas,
    // si cambia el correo enviamos el OTP de confirmación al CORREO NUEVO (verificando su propiedad y
    // evitando correos mal escritos), y tras confirmar se dispara alerta de seguridad al correo anterior.
    if (cambioEmail || cambioCelular) {
      const enviadoACorreoAnterior = !cambioEmail && tieneCorreoPrevio;
      const otpDestino = cambioEmail ? norm.emailNuevo : tieneCorreoPrevio ? emailAnterior : norm.emailNuevo;
      const codigoOtp = generarCodigoOtp();
      const otpHash = hashSeguro(`${sesion.id}:${codigoOtp}`, this.getHmacSecret());
      const otpExpiraEn = new Date(Date.now() + OTP_TTL_MS);

      const otpEnvio = await this.emailService.enviarCodigoOtp({
        cip: datosActuales.cip,
        nombres: datosActuales.nombreCompleto,
        destino: otpDestino,
        codigoOtp,
        expiraMinutos: OTP_TTL_MINUTOS,
        canalArcoEmail: politica.canalArcoEmail,
      });

      if (!otpEnvio.sent) {
        throw new ServiceUnavailableException(
          'No se pudo enviar el código de verificación (OTP) por correo electrónico. Por seguridad, no es posible aplicar cambios de contacto sin verificar el código. Intente más tarde.',
        );
      }

      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: {
          estado: 'OTP_PENDIENTE',
          otpHash,
          otpDestino,
          otpIntentos: 0,
          otpReenvios: 0,
          otpEnviadoAt: new Date(),
          otpExpiraEn,
          expiresAt: otpExpiraEn,
          payloadPendienteJson: JSON.stringify({
            ...norm,
            terminosVersion: politica.version,
            terminosHash: politica.textoHash,
          }),
        },
      });

      return {
        success: true,
        requiereOtp: true,
        requiereRevision: false,
        enviadoACorreoAnterior,
        destinoEnmascarado: enmascararCorreo(otpDestino),
        expiraEnSegundos: OTP_TTL_MINUTOS * 60,
        simulado: otpEnvio.simulated,
        message: cambioEmail
          ? `Hemos enviado un código de verificación de 6 dígitos a su nuevo correo (${enmascararCorreo(otpDestino)}) para confirmar el cambio.`
          : `Hemos enviado un código de verificación de 6 dígitos a su correo registrado (${enmascararCorreo(otpDestino)}) para autorizar el cambio de celular.`,
      };
    }

    // RUTA C: Solo cambios no críticos (ubigeo, dirección, referencia, estado civil) -> guardado inmediato
    return this.aplicarActualizacionInmediata({
      sesionId: sesion.id,
      datosActuales,
      payload: norm,
      politica,
      otpVerificado: false,
      otpDestino: null,
      ip,
      userAgent,
    });
  }

  /**
   * Reenvía el código OTP respetando un cooldown de 60 segundos y máximo 3 reenvíos.
   */
  async reenviarOtp(dto: ReenviarOtpDto) {
    const sesion = await this.obtenerSesionActiva(dto.sessionToken, ['OTP_PENDIENTE']);

    if (sesion.otpReenvios >= MAX_REENVIOS_OTP) {
      throw new BadRequestException('Alcanzó el número máximo de reenvíos de código OTP para esta sesión.');
    }

    if (sesion.otpEnviadoAt) {
      const transcurrido = Date.now() - new Date(sesion.otpEnviadoAt).getTime();
      if (transcurrido < OTP_REENVIO_COOLDOWN_MS) {
        const faltan = Math.ceil((OTP_REENVIO_COOLDOWN_MS - transcurrido) / 1000);
        throw new BadRequestException(`Espere ${faltan} segundos antes de solicitar un nuevo código.`);
      }
    }

    if (!sesion.otpDestino || !sesion.cip) {
      throw new BadRequestException('No existe un destinatario OTP activo en esta sesión.');
    }

    const colegiado = await this.legacyService.getColegiadoByNumero(sesion.cip);
    const nombres = [colegiado?.NOMBRES, colegiado?.APELLIDO_PATERNO, colegiado?.APELLIDO_MATERNO]
      .filter(Boolean)
      .join(' ')
      .trim();
    const politica = await this.obtenerPoliticaPrivacidadActiva();

    const codigoOtp = generarCodigoOtp();
    const otpHash = hashSeguro(`${sesion.id}:${codigoOtp}`, this.getHmacSecret());
    const otpExpiraEn = new Date(Date.now() + OTP_TTL_MS);

    const envio = await this.emailService.enviarCodigoOtp({
      cip: sesion.cip,
      nombres,
      destino: sesion.otpDestino,
      codigoOtp,
      expiraMinutos: OTP_TTL_MINUTOS,
      canalArcoEmail: politica.canalArcoEmail,
    });

    if (!envio.sent) {
      throw new ServiceUnavailableException('No se pudo reenviar el código de verificación por correo.');
    }

    await this.prisma.actualizacionSesion.update({
      where: { id: sesion.id },
      data: {
        otpHash,
        otpIntentos: 0,
        otpReenvios: sesion.otpReenvios + 1,
        otpEnviadoAt: new Date(),
        otpExpiraEn,
        expiresAt: otpExpiraEn,
      },
    });

    return {
      success: true,
      destinoEnmascarado: enmascararCorreo(sesion.otpDestino),
      expiraEnSegundos: OTP_TTL_MINUTOS * 60,
      simulado: envio.simulated,
      message: `Se ha reenviado un nuevo código de 6 dígitos a ${enmascararCorreo(sesion.otpDestino)}.`,
    };
  }

  /**
   * Etapa 4: Verifica el código OTP de 6 dígitos en tiempo constante y aplica la actualización.
   */
  async confirmarOtp(dto: ConfirmarOtpDto, ip: string, userAgent: string) {
    const sesion = await this.obtenerSesionActiva(dto.sessionToken, ['OTP_PENDIENTE']);
    if (!sesion.cip) {
      throw new ForbiddenException('Sesión inválida. Inicie el proceso nuevamente.');
    }

    if (!sesion.otpExpiraEn || new Date(sesion.otpExpiraEn).getTime() <= Date.now()) {
      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { estado: 'EXPIRADA' },
      });
      throw new ForbiddenException({
        statusCode: 403,
        codigoError: 'OTP_EXPIRADO',
        message: 'El código de verificación (OTP) ha expirado. Inicie nuevamente el trámite.',
      });
    }

    const candidateHash = hashSeguro(`${sesion.id}:${dto.codigoOtp.trim()}`, this.getHmacSecret());
    if (!compararHashConstante(sesion.otpHash, candidateHash)) {
      const nuevosIntentos = sesion.otpIntentos + 1;
      if (nuevosIntentos >= MAX_INTENTOS_OTP) {
        await this.prisma.actualizacionSesion.update({
          where: { id: sesion.id },
          data: { estado: 'BLOQUEADA', otpIntentos: nuevosIntentos },
        });
        await this.auditService.log({
          userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
          action: 'UPDATE',
          entity: 'colegiado_seguridad_bloqueo',
          entityId: sesion.cip,
          changes: {
            subAction: 'OTP_SESION_BLOQUEADA',
            cip: sesion.cip,
            otpIntentos: nuevosIntentos,
          },
          ipAddress: ip,
          userAgent,
        });
        throw new ForbiddenException({
          statusCode: 403,
          codigoError: 'OTP_BLOQUEADO',
          message: 'Superó el máximo de 3 intentos para el código de verificación. Por seguridad, esta sesión ha sido cancelada.',
        });
      }

      await this.prisma.actualizacionSesion.update({
        where: { id: sesion.id },
        data: { otpIntentos: nuevosIntentos },
      });

      const restantes = MAX_INTENTOS_OTP - nuevosIntentos;
      throw new BadRequestException(
        `Código de verificación incorrecto. Le queda${restantes === 1 ? '' : 'n'} ${restantes} intento${restantes === 1 ? '' : 's'}.`,
      );
    }

    let payload: any;
    try {
      payload = JSON.parse(sesion.payloadPendienteJson || '{}');
    } catch {
      throw new BadRequestException('No se pudo recuperar la solicitud pendiente de esta sesión.');
    }

    const colegiado = await this.legacyService.getColegiadoByNumero(sesion.cip);
    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(sesion.cip, undefined, sesion.colegiadoId || undefined);
    const datosActuales = this.construirFichaColegiado(colegiado, ultimaAct);
    const politica = await this.obtenerPoliticaPrivacidadActiva();

    return this.aplicarActualizacionInmediata({
      sesionId: sesion.id,
      datosActuales,
      payload,
      politica: {
        ...politica,
        version: payload.terminosVersion || politica.version,
        textoHash: payload.terminosHash || politica.textoHash,
      },
      otpVerificado: true,
      otpDestino: sesion.otpDestino,
      ip,
      userAgent,
    });
  }

  /**
   * Persiste una NUEVA fila inmutable en `colegiado_actualizaciones` (APP_DB) PRIMERO,
   * luego actualiza `LEGACY_DB` (sin retry automático), envía constancia + alerta al correo anterior
   * y registra en `audit_logs`.
   */
  private async aplicarActualizacionInmediata(params: {
    sesionId: number;
    datosActuales: any;
    payload: any;
    politica: any;
    otpVerificado: boolean;
    otpDestino: string | null;
    ip: string;
    userAgent: string;
  }) {
    const { datosActuales, payload, politica, ip, userAgent } = params;

    // 1. Revalidar restricción de edición (2h tras 1 edición / 24h tras 2 ediciones en 24h) justo antes de insertar
    const cooldown = await this.verificarRestriccionEdicion(
      datosActuales.cip,
      datosActuales.dni,
      datosActuales.colegiadoId,
    );
    if (cooldown?.bloqueado) {
      throw new ForbiddenException({
        statusCode: 403,
        bloqueado: true,
        estadoColegiado: cooldown.tipo,
        cooldown: true,
        cooldownHoras: cooldown.cooldownHoras,
        horasRestantes: cooldown.horasRestantes,
        minutosRestantes: cooldown.minutosRestantes,
        tiempoTexto: cooldown.tiempoTexto,
        proximaFechaStr: cooldown.proximaFechaStr,
        proximaActualizacionDisponible: cooldown.proximaFechaDisponible,
        message: cooldown.mensaje,
      });
    }

    // 2. Historial inmutable: SIEMPRE insertar una nueva fila en APP_DB ANTES de tocar LEGACY_DB
    const registro = await this.prisma.colegiadoActualizacion.create({
      data: {
        colegiadoId: datosActuales.colegiadoId,
        cip: datosActuales.cip,
        dni: datosActuales.dni,
        nombres: datosActuales.nombreCompleto,
        emailAnterior: datosActuales.email || null,
        emailNuevo: payload.emailNuevo,
        celularAnterior: datosActuales.celular || null,
        celularNuevo: payload.celularNuevo,
        fechaNacimientoAnterior: datosActuales.fechaNacimiento || null,
        fechaNacimientoNuevo: payload.fechaNacimientoNuevo,
        sexoAnterior: datosActuales.sexo || null,
        sexoNuevo: payload.sexoNuevo,
        direccionAnterior: datosActuales.direccion || null,
        direccionNuevo: payload.direccionNuevo,
        departamentoAnterior: datosActuales.departamento || null,
        departamentoNuevo: payload.departamentoNuevo,
        provinciaAnterior: datosActuales.provincia || null,
        provinciaNuevo: payload.provinciaNuevo,
        distritoAnterior: datosActuales.distrito || null,
        distritoNuevo: payload.distritoNuevo,
        referenciaAnterior: datosActuales.referencia || null,
        referenciaNuevo: payload.referenciaNuevo,
        estadoCivilAnterior: datosActuales.estadoCivil || null,
        estadoCivilNuevo: payload.estadoCivilNuevo,
        ipAddress: ip.slice(0, 45),
        userAgent: userAgent.slice(0, 500),
        estado: 'SINCRONIZANDO',
        aceptoTerminos: true,
        terminosVersion: politica.version,
        terminosHash: politica.textoHash,
        aceptoTerminosAt: new Date(),
        consienteComunicacionesOpcionales: Boolean(payload.consienteComunicacionesOpcionales),
        requiereRevision: false,
        estadoRevision: 'NO_REQUIERE',
        otpVerificado: params.otpVerificado,
        otpDestino: params.otpDestino,
      },
    });

    // 3. Sincronizar directamente en LEGACY_DB (sin retry automático). Si falla, compensar estado en APP_DB.
    try {
      await this.legacyService.actualizarDatosColegiado(datosActuales.cip, {
        email: payload.emailNuevo,
        celular: payload.celularNuevo,
        fechaNacimiento: payload.fechaNacimientoNuevo,
        sexo: payload.sexoNuevo,
        direccion: payload.direccionNuevo,
        referencia: payload.referenciaNuevo,
        departamento: payload.departamentoNuevo,
        provincia: payload.provinciaNuevo,
        distrito: payload.distritoNuevo,
        estadoCivil: payload.estadoCivilNuevo,
      });
    } catch (legErr: any) {
      this.logger.error(`Error sincronizando CIP ${datosActuales.cip} en LEGACY_DB: ${legErr.message}`);
      await this.prisma.colegiadoActualizacion
        .update({
          where: { id: registro.id },
          data: { estado: 'ERROR_SINCRONIZACION' },
        })
        .catch(() => {});
      await this.auditService.log({
        userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
        action: 'UPDATE',
        entity: 'colegiado_actualizacion',
        entityId: registro.id,
        changes: {
          subAction: 'ERROR_SINCRONIZACION_LEGACY',
          cip: datosActuales.cip,
          error: legErr.message,
        },
        ipAddress: ip,
        userAgent,
      });
      throw new ServiceUnavailableException(
        'No se pudo completar la sincronización con el padrón institucional. Sus datos no fueron alterados; intente nuevamente.',
      );
    }

    // 4. Cerrar sesión (un solo uso)
    await this.prisma.actualizacionSesion
      .update({
        where: { id: params.sesionId },
        data: { estado: 'COMPLETADA', otpHash: null, payloadPendienteJson: null },
      })
      .catch(() => {});

    // 5. Registrar en AuditLog bajo cuenta de sistema dedicada (nunca reasignado al ADMINISTRADOR)
    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: 'UPDATE',
      entity: 'colegiado_actualizacion',
      entityId: registro.id,
      changes: {
        cip: { old: null, new: datosActuales.cip },
        terminosVersion: politica.version,
        terminosHash: politica.textoHash,
        consienteComunicacionesOpcionales: Boolean(payload.consienteComunicacionesOpcionales),
        otpVerificado: params.otpVerificado,
        email: { old: datosActuales.email, new: payload.emailNuevo },
        celular: { old: datosActuales.celular, new: payload.celularNuevo },
        fechaNacimiento: { old: datosActuales.fechaNacimiento, new: payload.fechaNacimientoNuevo },
        sexo: { old: datosActuales.sexo, new: payload.sexoNuevo },
        direccion: { old: datosActuales.direccion, new: payload.direccionNuevo },
        departamento: { old: datosActuales.departamento, new: payload.departamentoNuevo },
        provincia: { old: datosActuales.provincia, new: payload.provinciaNuevo },
        distrito: { old: datosActuales.distrito, new: payload.distritoNuevo },
        referencia: { old: datosActuales.referencia, new: payload.referenciaNuevo },
        estadoCivil: { old: datosActuales.estadoCivil, new: payload.estadoCivilNuevo },
      },
      ipAddress: ip,
      userAgent,
    });

    // 6. Calcular detalle de cambios realizados (antes y después) y enviar constancia oficial al correo nuevo
    const correoAnterior = String(datosActuales.email || '').trim().toLowerCase();
    const cambioEmail = Boolean(correoAnterior && correoAnterior !== payload.emailNuevo);
    const cambioCelular =
      this.normalizarCelularComparable(payload.celularNuevo) !== this.normalizarCelularComparable(datosActuales.celular);

    const formatearSexo = (s: string | null | undefined) => {
      const v = String(s || '').trim().toUpperCase();
      if (v === 'M') return 'Masculino';
      if (v === 'F') return 'Femenino';
      return v || 'Sin registro';
    };

    const cambiosRealizados: Array<{ campo: string; anterior: string; nuevo: string }> = [];
    const registrarCambio = (campo: string, anterior: string | null | undefined, nuevo: string | null | undefined) => {
      const a = String(anterior || '').trim();
      const n = String(nuevo || '').trim();
      if (a.toLowerCase() !== n.toLowerCase()) {
        cambiosRealizados.push({
          campo,
          anterior: a || 'Sin registro',
          nuevo: n || 'Sin registro',
        });
      }
    };

    if (cambioEmail) {
      cambiosRealizados.push({
        campo: 'Correo electrónico',
        anterior: correoAnterior,
        nuevo: payload.emailNuevo,
      });
    } else if (!correoAnterior && payload.emailNuevo) {
      cambiosRealizados.push({
        campo: 'Correo electrónico',
        anterior: 'Sin registro',
        nuevo: payload.emailNuevo,
      });
    }
    if (cambioCelular) {
      cambiosRealizados.push({
        campo: 'Teléfono celular',
        anterior: String(datosActuales.celular || '').trim() || 'Sin registro',
        nuevo: String(payload.celularNuevo || '').trim() || 'Sin registro',
      });
    }
    registrarCambio('Dirección domiciliaria', datosActuales.direccion, payload.direccionNuevo);
    registrarCambio('Referencia domiciliaria', datosActuales.referencia, payload.referenciaNuevo);
    registrarCambio('Departamento', datosActuales.departamento, payload.departamentoNuevo);
    registrarCambio('Provincia', datosActuales.provincia, payload.provinciaNuevo);
    registrarCambio('Distrito', datosActuales.distrito, payload.distritoNuevo);
    registrarCambio(
      'Fecha de nacimiento',
      String(datosActuales.fechaNacimiento || '').slice(0, 10),
      String(payload.fechaNacimientoNuevo || '').slice(0, 10),
    );
    if (String(datosActuales.sexo || '').trim().toUpperCase() !== String(payload.sexoNuevo || '').trim().toUpperCase()) {
      cambiosRealizados.push({
        campo: 'Sexo',
        anterior: formatearSexo(datosActuales.sexo),
        nuevo: formatearSexo(payload.sexoNuevo),
      });
    }
    registrarCambio('Estado civil', datosActuales.estadoCivil, payload.estadoCivilNuevo);

    const anioRegistro = new Date(registro.createdAt || Date.now()).getFullYear();
    const codigoVerif = generarCodigoVerificacionOfuscado(
      datosActuales.nombreCompleto || registro.nombres,
      datosActuales.dni || registro.dni,
      anioRegistro,
    );

    let emailEnviado = false;
    try {
      emailEnviado = await this.emailService.enviarConstanciaActualizacion({
        cip: datosActuales.cip,
        dni: datosActuales.dni,
        nombres: datosActuales.nombreCompleto,
        fechaIngreso: datosActuales.fechaIngreso,
        fechaUltimoPago: datosActuales.fechaUltimoPago,
        email: payload.emailNuevo,
        correoAnterior: cambioEmail ? correoAnterior : undefined,
        cambiosRealizados,
        celular: payload.celularNuevo,
        fechaNacimiento: payload.fechaNacimientoNuevo,
        sexo: payload.sexoNuevo,
        estadoCivil: payload.estadoCivilNuevo,
        departamento: payload.departamentoNuevo,
        provincia: payload.provinciaNuevo,
        distrito: payload.distritoNuevo,
        direccion: payload.direccionNuevo,
        referencia: payload.referenciaNuevo,
        fechaRegistro: registro.createdAt,
        idOperacion: registro.id,
        codigoVerificacion: codigoVerif.conGuiones,
      });
    } catch (emailErr: any) {
      this.logger.warn(`No se pudo enviar constancia a ${payload.emailNuevo}: ${emailErr.message}`);
    }

    // 7. Alerta de seguridad al correo ANTERIOR si cambió el correo o el celular
    let alertaCorreoAnteriorEnviada = false;
    if (correoAnterior && (cambioEmail || cambioCelular)) {
      try {
        alertaCorreoAnteriorEnviada = await this.emailService.enviarAlertaCorreoAnterior({
          cip: datosActuales.cip,
          nombres: datosActuales.nombreCompleto,
          correoAnterior,
          correoNuevo: payload.emailNuevo,
          celularNuevo: payload.celularNuevo,
          motivo: cambioEmail ? 'Cambio de correo electrónico registrado' : 'Cambio de número celular registrado',
          fechaRegistro: registro.createdAt,
          idOperacion: registro.id,
          canalArcoEmail: politica.canalArcoEmail,
        });
      } catch (err: any) {
        this.logger.warn(`No se pudo enviar alerta al correo anterior ${correoAnterior}: ${err.message}`);
      }
    }

    // 8. Actualizar estado de despacho de correo
    await this.prisma.colegiadoActualizacion
      .update({
        where: { id: registro.id },
        data: {
          estado: emailEnviado ? 'EMAIL_ENVIADO' : 'EMAIL_NO_ENVIADO',
          alertaCorreoAnteriorEnviada,
        },
      })
      .catch(() => {});

    // 9. Determinar restricción posterior (2h tras 1ª edición; 24h si alcanza 2 o más ediciones en 24h)
    const hace24h = new Date(Date.now() - COOLDOWN_ACTUALIZACION_MS);
    const orCondsRecientes: any[] = [{ cip: datosActuales.cip }];
    if (datosActuales.dni) orCondsRecientes.push({ dni: datosActuales.dni });
    if (datosActuales.colegiadoId) orCondsRecientes.push({ colegiadoId: datosActuales.colegiadoId });

    let edicionesEn24h = 1;
    try {
      const recientes = await this.prisma.colegiadoActualizacion.findMany({
        where: {
          OR: orCondsRecientes,
          createdAt: { gte: hace24h },
          estadoRevision: { in: ['NO_REQUIERE', 'APROBADA'] },
          estado: { notIn: ['ERROR_SINCRONIZACION', 'RECHAZADO'] },
        },
        select: { id: true },
        take: MAX_EDICIONES_VENTANA_24H + 1,
      });
      edicionesEn24h = Math.max(1, Array.isArray(recientes) ? recientes.length : 1);
    } catch {
      edicionesEn24h = 1;
    }

    const superaLimiteEdiciones = edicionesEn24h >= MAX_EDICIONES_VENTANA_24H;
    const cooldownHorasAplicado = superaLimiteEdiciones ? COOLDOWN_ACTUALIZACION_HORAS : COOLDOWN_EDICION_HORAS;
    const cooldownMsAplicado = superaLimiteEdiciones ? COOLDOWN_ACTUALIZACION_MS : COOLDOWN_EDICION_MS;
    const proximaFechaDisponible = new Date(Date.now() + cooldownMsAplicado);
    const proximaFechaStr = this.formatearFechaLima(proximaFechaDisponible);

    const textoRestriccion = superaLimiteEdiciones
      ? `Al haber realizado ${edicionesEn24h} ediciones recientes, no podrá volver a editar sus datos durante las próximas 24 horas (disponible a partir del ${proximaFechaStr}).`
      : `Por seguridad, podrá volver a editar sus datos dentro de ${COOLDOWN_EDICION_HORAS} horas (a partir del ${proximaFechaStr}).`;

    return {
      success: true,
      requiereOtp: false,
      requiereRevision: false,
      message: emailEnviado
        ? `Datos actualizados correctamente. Se ha enviado una notificación a su correo electrónico. ${textoRestriccion}`
        : `Datos actualizados correctamente en el sistema. ${textoRestriccion}`,
      emailEnviado,
      alertaCorreoAnteriorEnviada,
      cooldownHoras: cooldownHorasAplicado,
      edicionesEn24h,
      proximaActualizacionDisponible: proximaFechaDisponible.toISOString(),
      proximaFechaStr,
      avisoSeguridad: textoRestriccion,
      canalArcoEmail: politica.canalArcoEmail,
      codigoVerificacion: codigoVerif.conGuiones,
      codigoVerificacionSinGuiones: codigoVerif.sinGuiones,
      data: {
        id: registro.id,
        codigoVerificacion: codigoVerif.conGuiones,
        codigoVerificacionSinGuiones: codigoVerif.sinGuiones,
        cip: registro.cip,
        dni: registro.dni,
        nombres: registro.nombres,
        email: registro.emailNuevo,
        celular: registro.celularNuevo,
        fechaNacimiento: registro.fechaNacimientoNuevo,
        sexo: registro.sexoNuevo,
        direccion: registro.direccionNuevo,
        departamento: registro.departamentoNuevo,
        provincia: registro.provinciaNuevo,
        distrito: registro.distritoNuevo,
        referencia: registro.referenciaNuevo,
        estadoCivil: registro.estadoCivilNuevo,
        terminosVersion: registro.terminosVersion,
        consienteComunicacionesOpcionales: registro.consienteComunicacionesOpcionales,
        otpVerificado: registro.otpVerificado,
        fechaActualizacion: registro.createdAt,
        proximaActualizacionDisponible: proximaFechaDisponible.toISOString(),
        proximaFechaStr,
      },
    };
  }

  // ============================================================================
  // 5. DASHBOARD ADMINISTRATIVO: HISTORIAL AGRUPADO, REVISIÓN MANUAL Y BLOQUEOS
  // ============================================================================

  private construirWhereFiltros(filtros: FiltroActualizacionesDto) {
    const where: any = {};

    if (filtros.search?.trim()) {
      const q = filtros.search.trim();
      where.OR = [
        { cip: { contains: q } },
        { dni: { contains: q } },
        { nombres: { contains: q } },
        { emailNuevo: { contains: q } },
        { celularNuevo: { contains: q } },
        { distritoNuevo: { contains: q } },
      ];
    }

    if (filtros.fechaDesde || filtros.fechaHasta) {
      where.createdAt = {};
      if (filtros.fechaDesde) where.createdAt.gte = new Date(filtros.fechaDesde);
      if (filtros.fechaHasta) {
        const hasta = new Date(filtros.fechaHasta);
        hasta.setHours(23, 59, 59, 999);
        where.createdAt.lte = hasta;
      }
    }

    if (filtros.estadoRevision && filtros.estadoRevision !== 'TODAS') {
      where.estadoRevision = filtros.estadoRevision;
    }

    return where;
  }

  /**
   * Calcula un mapa de estado de bloqueo real (seguridad + cooldown de edición 2h/24h)
   * para un conjunto de números CIP.
   */
  private async obtenerMapaEstadoBloqueosPorCips(cips: string[]) {
    const mapa = new Map<
      string,
      {
        bloqueado: boolean;
        estadoBloqueo: 'BLOQUEADO' | 'DESBLOQUEADO';
        bloqueoInfo: {
          tipo: 'SEGURIDAD' | 'COOLDOWN_EDICION' | 'AMBOS';
          descripcion: string;
          bloqueadoHasta: string | null;
          nivelBloqueo?: number;
        } | null;
      }
    >();

    const unicos = Array.from(new Set(cips.map((c) => String(c || '').trim()).filter(Boolean)));
    if (unicos.length === 0) return mapa;

    const ahora = new Date();
    const hace24h = new Date(Date.now() - COOLDOWN_ACTUALIZACION_MS);

    const [bloqueosSeg, overridesCooldown, recientes24h] = await Promise.all([
      this.prisma.colegiadoSeguridadBloqueo.findMany({
        where: {
          cip: { in: unicos },
          activo: true,
          bloqueadoHasta: { gt: ahora },
        },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.colegiadoSeguridadBloqueo.findMany({
        where: {
          cip: { in: unicos },
          motivo: 'DESBLOQUEO_COOLDOWN_ADMIN',
          desbloqueadoAt: { gte: hace24h },
        },
        orderBy: { desbloqueadoAt: 'desc' },
      }),
      this.prisma.colegiadoActualizacion.findMany({
        where: {
          cip: { in: unicos },
          createdAt: { gte: hace24h },
          estadoRevision: { in: ['NO_REQUIERE', 'APROBADA'] },
          estado: { notIn: ['ERROR_SINCRONIZACION', 'RECHAZADO'] },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const segPorCip = new Map<string, any>();
    for (const b of bloqueosSeg) {
      if (b.cip && !segPorCip.has(b.cip)) segPorCip.set(b.cip, b);
    }

    const overridePorCip = new Map<string, number>();
    for (const ov of overridesCooldown) {
      if (ov.cip && ov.desbloqueadoAt && !overridePorCip.has(ov.cip)) {
        overridePorCip.set(ov.cip, new Date(ov.desbloqueadoAt).getTime());
      }
    }

    const actsPorCip = new Map<string, any[]>();
    for (const a of recientes24h) {
      if (a.motivoRevision === 'EDICION_ADMINISTRATIVA') continue;
      const corte = overridePorCip.get(a.cip) || 0;
      if (new Date(a.createdAt).getTime() <= corte) continue;
      const list = actsPorCip.get(a.cip) || [];
      list.push(a);
      actsPorCip.set(a.cip, list);
    }

    for (const cip of unicos) {
      const seg = segPorCip.get(cip);
      const acts = actsPorCip.get(cip) || [];
      const cooldown = acts.length > 0 ? this.verificarCooldownActualizacion(acts[0], acts.length) : null;

      if (seg && cooldown?.bloqueado) {
        const hastaMax =
          new Date(seg.bloqueadoHasta).getTime() >= new Date(cooldown.proximaFechaDisponible).getTime()
            ? new Date(seg.bloqueadoHasta).toISOString()
            : cooldown.proximaFechaDisponible;
        mapa.set(cip, {
          bloqueado: true,
          estadoBloqueo: 'BLOQUEADO',
          bloqueoInfo: {
            tipo: 'AMBOS',
            descripcion: `Seguridad (${seg.motivo || 'Preguntas'}) + Espera ${cooldown.cooldownHoras}h`,
            bloqueadoHasta: hastaMax,
            nivelBloqueo: Number(seg.intentosFallidos || 1),
          },
        });
      } else if (seg) {
        const ms = new Date(seg.bloqueadoHasta).getTime() - Date.now();
        const { tiempoTexto } = this.construirTextoRestante(Math.max(0, ms));
        const etiquetaMotivo =
          seg.motivo === 'EXCESO_INTENTOS_PREGUNTAS'
            ? `Preguntas (${tiempoTexto})`
            : seg.motivo === 'FALLO_IDENTIFICACION'
            ? `Identificación (${tiempoTexto})`
            : `Seguridad (${tiempoTexto})`;
        mapa.set(cip, {
          bloqueado: true,
          estadoBloqueo: 'BLOQUEADO',
          bloqueoInfo: {
            tipo: 'SEGURIDAD',
            descripcion: etiquetaMotivo,
            bloqueadoHasta: new Date(seg.bloqueadoHasta).toISOString(),
            nivelBloqueo: Number(seg.intentosFallidos || 1),
          },
        });
      } else if (cooldown?.bloqueado) {
        mapa.set(cip, {
          bloqueado: true,
          estadoBloqueo: 'BLOQUEADO',
          bloqueoInfo: {
            tipo: 'COOLDOWN_EDICION',
            descripcion: `Espera edición ${cooldown.cooldownHoras}h (${cooldown.tiempoTexto})`,
            bloqueadoHasta: cooldown.proximaFechaDisponible,
          },
        });
      } else {
        mapa.set(cip, {
          bloqueado: false,
          estadoBloqueo: 'DESBLOQUEADO',
          bloqueoInfo: null,
        });
      }
    }

    return mapa;
  }

  /**
   * Lista actualizaciones.
   * - Por defecto (`agrupado !== 'false'` e `incluirHistorial !== 'true'` y sin filtro específico de `estadoRevision = 'PENDIENTE'`):
   *   agrupa por CIP mostrando la última modificación de cada colegiado + contador de versiones (`totalVersiones`) + estado de bloqueo in-situ.
   * - Cuando `estadoRevision = 'PENDIENTE'` o `incluirHistorial = 'true'`: lista fila a fila con paginación.
   */
  async listarActualizaciones(filtros: FiltroActualizacionesDto) {
    const page = Math.max(1, filtros.page || 1);
    const limit = Math.max(1, Math.min(100, filtros.limit || 25));
    const skip = (page - 1) * limit;

    const where = this.construirWhereFiltros(filtros);
    const totalPendientesRevision = await this.prisma.colegiadoActualizacion.count({
      where: { estadoRevision: 'PENDIENTE' },
    });

    const filtroBloqueo =
      filtros.estadoBloqueo && filtros.estadoBloqueo !== 'TODOS' ? filtros.estadoBloqueo : null;

    const modoFilaPorFila =
      filtros.incluirHistorial === 'true' ||
      filtros.agrupado === 'false' ||
      (filtros.estadoRevision && filtros.estadoRevision !== 'TODAS');

    if (modoFilaPorFila) {
      const [data, total] = await Promise.all([
        this.prisma.colegiadoActualizacion.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip,
          take: limit,
        }),
        this.prisma.colegiadoActualizacion.count({ where }),
      ]);

      const mapaBloqueos = await this.obtenerMapaEstadoBloqueosPorCips(data.map((d) => d.cip));
      const enriquecidos = data.map((d) => {
        const est = mapaBloqueos.get(d.cip) || {
          bloqueado: false,
          estadoBloqueo: 'DESBLOQUEADO' as const,
          bloqueoInfo: null,
        };
        return {
          ...d,
          fechaModificacion: d.createdAt || d.updatedAt,
          emailEnviado: d.estado === 'EMAIL_ENVIADO',
          totalVersiones: 1,
          ...est,
        };
      });

      return {
        data: enriquecidos,
        total,
        totalPendientesRevision,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      };
    }

    // Vista agrupada por CIP (última actualización por colegiado conservando historial completo en BD)
    const todos = await this.prisma.colegiadoActualizacion.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    });

    const agrupadosMap = new Map<string, { registro: any; totalVersiones: number }>();
    for (const row of todos) {
      const existing = agrupadosMap.get(row.cip);
      if (!existing) {
        agrupadosMap.set(row.cip, { registro: row, totalVersiones: 1 });
      } else {
        existing.totalVersiones += 1;
      }
    }

    let listaAgrupada = Array.from(agrupadosMap.values());
    const mapaBloqueos = await this.obtenerMapaEstadoBloqueosPorCips(listaAgrupada.map((x) => x.registro.cip));

    if (filtroBloqueo) {
      listaAgrupada = listaAgrupada.filter((x) => {
        const est = mapaBloqueos.get(x.registro.cip);
        return filtroBloqueo === 'BLOQUEADO' ? Boolean(est?.bloqueado) : !est?.bloqueado;
      });
    }

    const total = listaAgrupada.length;
    const paginados = listaAgrupada.slice(skip, skip + limit);

    return {
      data: paginados.map(({ registro, totalVersiones }) => {
        const est = mapaBloqueos.get(registro.cip) || {
          bloqueado: false,
          estadoBloqueo: 'DESBLOQUEADO' as const,
          bloqueoInfo: null,
        };
        return {
          ...registro,
          fechaModificacion: registro.createdAt || registro.updatedAt,
          emailEnviado: registro.estado === 'EMAIL_ENVIADO',
          totalVersiones,
          ...est,
        };
      }),
      total,
      totalPendientesRevision,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  async listarHistorialPorCip(cip: string) {
    const cipClean = String(cip || '').trim();
    const rows = await this.prisma.colegiadoActualizacion.findMany({
      where: { cip: cipClean },
      orderBy: { createdAt: 'desc' },
    });

    return {
      cip: cipClean,
      total: rows.length,
      data: rows.map((r) => ({
        ...r,
        fechaModificacion: r.createdAt || r.updatedAt,
        emailEnviado: r.estado === 'EMAIL_ENVIADO',
      })),
    };
  }

  async obtenerPorId(id: string) {
    const registro = await this.prisma.colegiadoActualizacion.findUnique({
      where: { id },
    });
    if (!registro) {
      throw new NotFoundException('Registro de actualización no encontrado');
    }
    return {
      ...registro,
      fechaModificacion: registro.createdAt || registro.updatedAt,
      emailEnviado: registro.estado === 'EMAIL_ENVIADO',
    };
  }

  async aprobarRevision(
    id: string,
    dto: ResolverRevisionDto,
    usuarioId: string,
    ip: string,
    userAgent?: string,
  ) {
    const registro = await this.prisma.colegiadoActualizacion.findUnique({ where: { id } });
    if (!registro) throw new NotFoundException('Solicitud de actualización no encontrada');
    if (registro.estadoRevision !== 'PENDIENTE') {
      throw new BadRequestException(`Esta solicitud no está pendiente de revisión (estado actual: ${registro.estadoRevision}).`);
    }

    // Sincronizar con LEGACY_DB tras aprobación administrativa
    await this.legacyService.actualizarDatosColegiado(registro.cip, {
      email: registro.emailNuevo || undefined,
      celular: registro.celularNuevo || undefined,
      fechaNacimiento: registro.fechaNacimientoNuevo,
      sexo: registro.sexoNuevo,
      direccion: registro.direccionNuevo,
      referencia: registro.referenciaNuevo,
      departamento: registro.departamentoNuevo,
      provincia: registro.provinciaNuevo,
      distrito: registro.distritoNuevo,
      estadoCivil: registro.estadoCivilNuevo,
    });

    const politica = await this.obtenerPoliticaPrivacidadActiva();
    let emailEnviado = false;
    if (registro.emailNuevo) {
      emailEnviado = await this.emailService.enviarNotificacionRevision({
        cip: registro.cip,
        nombres: registro.nombres,
        destino: registro.emailNuevo,
        estado: 'APROBADA',
        motivo: registro.motivoRevision || 'Revisión administrativa',
        observacion: dto.observacion || null,
        idOperacion: registro.id,
        canalArcoEmail: politica.canalArcoEmail,
      });
    }

    let alertaAnterior = registro.alertaCorreoAnteriorEnviada;
    if (registro.emailAnterior && registro.emailAnterior !== registro.emailNuevo) {
      alertaAnterior =
        (await this.emailService.enviarAlertaCorreoAnterior({
          cip: registro.cip,
          nombres: registro.nombres,
          correoAnterior: registro.emailAnterior,
          correoNuevo: registro.emailNuevo,
          celularNuevo: registro.celularNuevo,
          motivo: 'Solicitud en revisión APROBADA por administración',
          fechaRegistro: new Date(),
          idOperacion: registro.id,
          canalArcoEmail: politica.canalArcoEmail,
        })) || alertaAnterior;
    }

    const actualizado = await this.prisma.colegiadoActualizacion.update({
      where: { id: registro.id },
      data: {
        estadoRevision: 'APROBADA',
        estado: emailEnviado ? 'EMAIL_ENVIADO' : 'EMAIL_NO_ENVIADO',
        revisadoPor: usuarioId,
        revisadoAt: new Date(),
        observacionRevision: dto.observacion || null,
        alertaCorreoAnteriorEnviada: alertaAnterior,
      },
    });

    await this.auditService.log({
      userId: usuarioId,
      action: 'UPDATE',
      entity: 'colegiado_actualizacion',
      entityId: registro.id,
      changes: {
        subAction: 'APROBAR_REVISION',
        cip: registro.cip,
        estadoRevision: { old: 'PENDIENTE', new: 'APROBADA' },
        observacion: dto.observacion || null,
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      success: true,
      message: `Solicitud del CIP ${registro.cip} aprobada y sincronizada en el padrón oficial.`,
      data: actualizado,
    };
  }

  async rechazarRevision(
    id: string,
    dto: ResolverRevisionDto,
    usuarioId: string,
    ip: string,
    userAgent?: string,
  ) {
    const registro = await this.prisma.colegiadoActualizacion.findUnique({ where: { id } });
    if (!registro) throw new NotFoundException('Solicitud de actualización no encontrada');
    if (registro.estadoRevision !== 'PENDIENTE') {
      throw new BadRequestException(`Esta solicitud no está pendiente de revisión (estado actual: ${registro.estadoRevision}).`);
    }
    if (!dto.observacion?.trim()) {
      throw new BadRequestException('Debe ingresar una observación o motivo para rechazar la solicitud.');
    }

    const politica = await this.obtenerPoliticaPrivacidadActiva();
    if (registro.emailNuevo) {
      await this.emailService.enviarNotificacionRevision({
        cip: registro.cip,
        nombres: registro.nombres,
        destino: registro.emailNuevo,
        estado: 'RECHAZADA',
        motivo: registro.motivoRevision || 'Revisión administrativa',
        observacion: dto.observacion.trim(),
        idOperacion: registro.id,
        canalArcoEmail: politica.canalArcoEmail,
      });
    }

    const actualizado = await this.prisma.colegiadoActualizacion.update({
      where: { id: registro.id },
      data: {
        estadoRevision: 'RECHAZADA',
        estado: 'RECHAZADO',
        revisadoPor: usuarioId,
        revisadoAt: new Date(),
        observacionRevision: dto.observacion.trim(),
      },
    });

    await this.auditService.log({
      userId: usuarioId,
      action: 'UPDATE',
      entity: 'colegiado_actualizacion',
      entityId: registro.id,
      changes: {
        subAction: 'RECHAZAR_REVISION',
        cip: registro.cip,
        estadoRevision: { old: 'PENDIENTE', new: 'RECHAZADA' },
        observacion: dto.observacion.trim(),
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      success: true,
      message: `Solicitud del CIP ${registro.cip} rechazada correctamente (no se modificó el padrón).`,
      data: actualizado,
    };
  }

  async listarBloqueosActivos() {
    const ahora = new Date();
    const bloqueos = await this.prisma.colegiadoSeguridadBloqueo.findMany({
      where: {
        activo: true,
        bloqueadoHasta: { gt: ahora },
      },
      orderBy: { updatedAt: 'desc' },
    });

    const enriquecidos = await Promise.all(
      bloqueos.map(async (b) => {
        let nombres = '';
        let dni = b.dni || '';
        let email = '';
        if (b.cip) {
          try {
            const col = await this.legacyService.getColegiadoByNumero(b.cip);
            if (col) {
              nombres = [col.NOMBRES, col.APELLIDO_PATERNO, col.APELLIDO_MATERNO].filter(Boolean).join(' ').trim();
              dni = String(col.DNI || dni).trim();
              email = String(col.EMAIL || '').trim();
            }
          } catch {}
        }
        return {
          ...b,
          nombres: nombres || null,
          dni: dni || null,
          email: email || null,
        };
      }),
    );

    return { total: enriquecidos.length, data: enriquecidos };
  }

  async desbloquearCipAdministrativo(
    cip: string,
    dto: DesbloquearCipDto,
    usuarioId: string,
    ip: string,
    userAgent?: string,
  ) {
    const cipClean = String(cip || '').trim();
    if (!dto.motivo || dto.motivo.trim().length < 10) {
      throw new BadRequestException('Debe ingresar un motivo válido (mínimo 10 caracteres) para registrar el desbloqueo.');
    }

    // Validar que no sea un colegiado FALLECIDO
    try {
      const col = await this.legacyService.getColegiadoByNumero(cipClean);
      const est = await this.validarEstadoColegiadoParaActualizacion(col);
      if (est.bloqueado && est.tipo === 'FALLECIDO') {
        throw new ForbiddenException('No es posible desbloquear a un colegiado registrado con estado FALLECIDO.');
      }
    } catch (err: any) {
      if (err instanceof ForbiddenException) throw err;
    }

    const res = await this.prisma.colegiadoSeguridadBloqueo.updateMany({
      where: { cip: cipClean, activo: true },
      data: {
        activo: false,
        intentosFallidos: 0,
        bloqueadoHasta: null,
        desbloqueadoAt: new Date(),
        desbloqueadoPor: usuarioId,
        desbloqueadoMotivo: dto.motivo.trim(),
      },
    });

    // Limpiar sesiones pendientes para que el colegiado pueda volver a iniciar limpio
    await this.prisma.actualizacionSesion
      .deleteMany({
        where: { cip: cipClean, estado: { not: 'COMPLETADA' } },
      })
      .catch(() => {});

    // Si se solicitó liberar también la espera de edición (2h/24h), registrar marcador auditable sin mutar historial
    let cooldownLiberado = false;
    if (dto.liberarCooldownEdicion) {
      await this.prisma.colegiadoSeguridadBloqueo.create({
        data: {
          cip: cipClean,
          intentosFallidos: 0,
          bloqueadoHasta: null,
          ipAddress: ip.slice(0, 45),
          motivo: 'DESBLOQUEO_COOLDOWN_ADMIN',
          activo: false,
          desbloqueadoAt: new Date(),
          desbloqueadoPor: usuarioId,
          desbloqueadoMotivo: dto.motivo.trim(),
        },
      });
      cooldownLiberado = true;
    }

    await this.auditService.log({
      userId: usuarioId,
      action: 'UPDATE',
      entity: 'colegiado_seguridad_bloqueo',
      entityId: cipClean,
      changes: {
        subAction: 'DESBLOQUEO_ADMINISTRATIVO',
        cip: cipClean,
        registrosDesbloqueados: res.count,
        liberarCooldownEdicion: cooldownLiberado,
        motivo: dto.motivo.trim(),
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      success: true,
      desbloqueados: res.count,
      cooldownLiberado,
      message:
        res.count > 0 || cooldownLiberado
          ? `El colegiado CIP ${cipClean} fue desbloqueado correctamente. La acción quedó registrada en auditoría.`
          : `El CIP ${cipClean} no presentaba bloqueos activos.`,
    };
  }

  /**
   * Consulta en vivo la ficha maestra de un colegiado en LEGACY_DB + su estado actual de bloqueo
   * para edición administrativa in-situ dentro del módulo Actualización de Datos.
   */
  async obtenerColegiadoParaEdicionAdmin(cip: string) {
    const cipClean = String(cip || '').trim();
    if (!cipClean) {
      throw new BadRequestException('Debe indicar un número de CIP válido.');
    }

    const colegiado = await this.legacyService.getColegiadoByNumero(cipClean);
    if (!colegiado) {
      throw new NotFoundException(`No se encontró ningún colegiado con CIP ${cipClean}.`);
    }

    const estadoCol = await this.validarEstadoColegiadoParaActualizacion(colegiado);
    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(cipClean);
    const ficha = this.construirFichaColegiado(colegiado, ultimaAct);
    const mapaBloqueos = await this.obtenerMapaEstadoBloqueosPorCips([ficha.cip]);
    const estadoBloqueo = mapaBloqueos.get(ficha.cip) || {
      bloqueado: false,
      estadoBloqueo: 'DESBLOQUEADO' as const,
      bloqueoInfo: null,
    };

    return {
      colegiado: ficha,
      esFallecido: estadoCol.bloqueado && estadoCol.tipo === 'FALLECIDO',
      estadoColegiadoAviso: estadoCol.bloqueado ? estadoCol.mensaje : null,
      ...estadoBloqueo,
    };
  }

  /**
   * Edición administrativa in-situ de datos de un colegiado (sin redirección a otros módulos).
   * - Registra nueva fila inmutable en `colegiado_actualizaciones`
   * - Sincroniza en `LEGACY_DB` (`DBCIPCusco`)
   * - Restringe cambios de filiación (`fechaNacimiento` / `sexo`) exclusivamente a ADMINISTRADOR
   * - Registra trazabilidad completa en `audit_logs` (old vs new + motivo)
   * - Opcionalmente desbloquea simultáneamente y notifica por correo
   */
  async editarColegiadoAdministrativo(
    cip: string,
    dto: EditarColegiadoAdminDto,
    usuarioId: string,
    userRol: string,
    ip: string,
    userAgent?: string,
  ) {
    const cipClean = String(cip || '').trim();
    const rolUpper = String(userRol || '').toUpperCase().trim();
    const esAdmin = rolUpper === 'ADMINISTRADOR' || rolUpper === 'SUPER_ADMINISTRADOR';

    if (!dto.motivo || dto.motivo.trim().length < 10) {
      throw new BadRequestException('Debe ingresar un motivo válido (mínimo 10 caracteres) para registrar esta modificación.');
    }

    const colegiado = await this.legacyService.getColegiadoByNumero(cipClean);
    if (!colegiado) {
      throw new NotFoundException(`No se encontró ningún colegiado con CIP ${cipClean}.`);
    }

    const estadoCol = await this.validarEstadoColegiadoParaActualizacion(colegiado);
    if (estadoCol.bloqueado && estadoCol.tipo === 'FALLECIDO') {
      throw new ForbiddenException('No es posible editar los datos de un colegiado registrado con estado FALLECIDO.');
    }

    const ultimaAct = await this.obtenerUltimaActualizacionAplicada(cipClean);
    const datosActuales = this.construirFichaColegiado(colegiado, ultimaAct);

    const norm = this.validarYNormalizarPayload(
      {
        sessionToken: 'admin-edit',
        email: dto.email,
        celular: dto.celular,
        fechaNacimiento: dto.fechaNacimiento || datosActuales.fechaNacimiento || undefined,
        sexo: dto.sexo || datosActuales.sexo || undefined,
        direccion: dto.direccion ?? datosActuales.direccion ?? undefined,
        referencia: dto.referencia ?? datosActuales.referencia ?? undefined,
        departamento: dto.departamento ?? datosActuales.departamento ?? undefined,
        provincia: dto.provincia ?? datosActuales.provincia ?? undefined,
        distrito: dto.distrito ?? datosActuales.distrito ?? undefined,
        estadoCivil: dto.estadoCivil ?? datosActuales.estadoCivil ?? undefined,
        aceptoTerminos: true,
        consienteComunicacionesOpcionales: false,
      } as SolicitarActualizacionDto,
      datosActuales,
    );

    const fnActual = String(datosActuales.fechaNacimiento || '').slice(0, 10);
    const fnNueva = String(norm.fechaNacimientoNuevo || '').slice(0, 10);
    const cambioFechaNac = Boolean(fnActual) && Boolean(fnNueva) && fnNueva !== fnActual;
    const sexoActual = String(datosActuales.sexo || '').trim().toUpperCase();
    const sexoNuevo = String(norm.sexoNuevo || '').trim().toUpperCase();
    const cambioSexo = Boolean(sexoActual) && Boolean(sexoNuevo) && sexoNuevo !== sexoActual;

    if ((cambioFechaNac || cambioSexo) && !esAdmin) {
      throw new ForbiddenException(
        'Solo un usuario con rol ADMINISTRADOR puede modificar la fecha de nacimiento o el sexo del colegiado.',
      );
    }

    const correoAnterior = String(datosActuales.email || '').trim().toLowerCase();
    const cambioEmail = Boolean(correoAnterior !== norm.emailNuevo);
    const cambioCelular =
      this.normalizarCelularComparable(norm.celularNuevo) !== this.normalizarCelularComparable(datosActuales.celular);

    const formatearSexo = (s: string | null | undefined) => {
      const v = String(s || '').trim().toUpperCase();
      if (v === 'M') return 'Masculino';
      if (v === 'F') return 'Femenino';
      return v || 'Sin registro';
    };

    const cambiosRealizados: Array<{ campo: string; anterior: string; nuevo: string }> = [];
    const registrarCambio = (campo: string, anterior: string | null | undefined, nuevo: string | null | undefined) => {
      const a = String(anterior || '').trim();
      const n = String(nuevo || '').trim();
      if (a.toLowerCase() !== n.toLowerCase()) {
        cambiosRealizados.push({
          campo,
          anterior: a || 'Sin registro',
          nuevo: n || 'Sin registro',
        });
      }
    };

    if (cambioEmail) {
      cambiosRealizados.push({
        campo: 'Correo electrónico',
        anterior: correoAnterior || 'Sin registro',
        nuevo: norm.emailNuevo,
      });
    }
    if (cambioCelular) {
      cambiosRealizados.push({
        campo: 'Teléfono celular',
        anterior: String(datosActuales.celular || '').trim() || 'Sin registro',
        nuevo: norm.celularNuevo,
      });
    }
    registrarCambio('Dirección domiciliaria', datosActuales.direccion, norm.direccionNuevo);
    registrarCambio('Referencia domiciliaria', datosActuales.referencia, norm.referenciaNuevo);
    registrarCambio('Departamento', datosActuales.departamento, norm.departamentoNuevo);
    registrarCambio('Provincia', datosActuales.provincia, norm.provinciaNuevo);
    registrarCambio('Distrito', datosActuales.distrito, norm.distritoNuevo);
    registrarCambio('Fecha de nacimiento', fnActual, fnNueva);
    if (sexoActual !== sexoNuevo) {
      cambiosRealizados.push({
        campo: 'Sexo',
        anterior: formatearSexo(sexoActual),
        nuevo: formatearSexo(sexoNuevo),
      });
    }
    registrarCambio('Estado civil', datosActuales.estadoCivil, norm.estadoCivilNuevo);

    if (cambiosRealizados.length === 0 && !dto.desbloquearAlGuardar) {
      throw new BadRequestException('No se detectaron modificaciones en los datos del colegiado.');
    }

    const politica = await this.obtenerPoliticaPrivacidadActiva();

    // 1. Insertar fila inmutable en APP_DB primero
    const registro = await this.prisma.colegiadoActualizacion.create({
      data: {
        colegiadoId: datosActuales.colegiadoId,
        cip: datosActuales.cip,
        dni: datosActuales.dni,
        nombres: datosActuales.nombreCompleto,
        emailAnterior: datosActuales.email || null,
        emailNuevo: norm.emailNuevo,
        celularAnterior: datosActuales.celular || null,
        celularNuevo: norm.celularNuevo,
        fechaNacimientoAnterior: datosActuales.fechaNacimiento || null,
        fechaNacimientoNuevo: norm.fechaNacimientoNuevo,
        sexoAnterior: datosActuales.sexo || null,
        sexoNuevo: norm.sexoNuevo,
        direccionAnterior: datosActuales.direccion || null,
        direccionNuevo: norm.direccionNuevo,
        departamentoAnterior: datosActuales.departamento || null,
        departamentoNuevo: norm.departamentoNuevo,
        provinciaAnterior: datosActuales.provincia || null,
        provinciaNuevo: norm.provinciaNuevo,
        distritoAnterior: datosActuales.distrito || null,
        distritoNuevo: norm.distritoNuevo,
        referenciaAnterior: datosActuales.referencia || null,
        referenciaNuevo: norm.referenciaNuevo,
        estadoCivilAnterior: datosActuales.estadoCivil || null,
        estadoCivilNuevo: norm.estadoCivilNuevo,
        ipAddress: ip.slice(0, 45),
        userAgent: String(userAgent || 'admin').slice(0, 500),
        estado: 'SINCRONIZANDO',
        aceptoTerminos: true,
        terminosVersion: politica.version,
        terminosHash: politica.textoHash,
        aceptoTerminosAt: new Date(),
        consienteComunicacionesOpcionales: false,
        requiereRevision: false,
        motivoRevision: 'EDICION_ADMINISTRATIVA',
        estadoRevision: 'APROBADA',
        revisadoPor: usuarioId,
        revisadoAt: new Date(),
        observacionRevision: dto.motivo.trim(),
        otpVerificado: false,
      },
    });

    // 2. Sincronizar con LEGACY_DB
    try {
      await this.legacyService.actualizarDatosColegiado(datosActuales.cip, {
        email: norm.emailNuevo,
        celular: norm.celularNuevo,
        fechaNacimiento: norm.fechaNacimientoNuevo,
        sexo: norm.sexoNuevo,
        direccion: norm.direccionNuevo,
        referencia: norm.referenciaNuevo,
        departamento: norm.departamentoNuevo,
        provincia: norm.provinciaNuevo,
        distrito: norm.distritoNuevo,
        estadoCivil: norm.estadoCivilNuevo,
      });
    } catch (legErr: any) {
      await this.prisma.colegiadoActualizacion
        .update({ where: { id: registro.id }, data: { estado: 'ERROR_SINCRONIZACION' } })
        .catch(() => {});
      throw new ServiceUnavailableException(
        'No se pudo completar la sincronización en el padrón institucional. Ningún dato fue alterado; intente nuevamente.',
      );
    }

    // 3. Desbloqueo simultáneo opcional (solo ADMINISTRADOR)
    let desbloqueadoSimultaneo = false;
    if (dto.desbloquearAlGuardar && esAdmin) {
      await this.desbloquearCipAdministrativo(
        datosActuales.cip,
        { motivo: `Desbloqueo simultáneo por edición administrativa: ${dto.motivo.trim()}`.slice(0, 300), liberarCooldownEdicion: true },
        usuarioId,
        ip,
        userAgent,
      );
      desbloqueadoSimultaneo = true;
    }

    // 4. Notificación por correo opcional (por defecto activa)
    const anioRegistro = new Date(registro.createdAt || Date.now()).getFullYear();
    const codigoVerif = generarCodigoVerificacionOfuscado(
      datosActuales.nombreCompleto,
      datosActuales.dni,
      anioRegistro,
    );

    let emailEnviado = false;
    let alertaCorreoAnteriorEnviada = false;
    if (dto.notificarCorreo !== false) {
      try {
        emailEnviado = await this.emailService.enviarConstanciaActualizacion({
          cip: datosActuales.cip,
          dni: datosActuales.dni,
          nombres: datosActuales.nombreCompleto,
          fechaIngreso: datosActuales.fechaIngreso,
          fechaUltimoPago: datosActuales.fechaUltimoPago,
          email: norm.emailNuevo,
          correoAnterior: cambioEmail && correoAnterior ? correoAnterior : undefined,
          cambiosRealizados,
          celular: norm.celularNuevo,
          fechaNacimiento: norm.fechaNacimientoNuevo,
          sexo: norm.sexoNuevo,
          estadoCivil: norm.estadoCivilNuevo,
          departamento: norm.departamentoNuevo,
          provincia: norm.provinciaNuevo,
          distrito: norm.distritoNuevo,
          direccion: norm.direccionNuevo,
          referencia: norm.referenciaNuevo,
          fechaRegistro: registro.createdAt,
          idOperacion: registro.id,
          codigoVerificacion: codigoVerif.conGuiones,
        });
      } catch (err: any) {
        this.logger.warn(`No se pudo enviar constancia de edición admin a ${norm.emailNuevo}: ${err.message}`);
      }

      if (correoAnterior && (cambioEmail || cambioCelular)) {
        try {
          alertaCorreoAnteriorEnviada = await this.emailService.enviarAlertaCorreoAnterior({
            cip: datosActuales.cip,
            nombres: datosActuales.nombreCompleto,
            correoAnterior,
            correoNuevo: norm.emailNuevo,
            celularNuevo: norm.celularNuevo,
            motivo: 'Actualización administrativa realizada por el Consejo Departamental Cusco',
            fechaRegistro: registro.createdAt,
            idOperacion: registro.id,
            canalArcoEmail: politica.canalArcoEmail,
          });
        } catch {}
      }
    }

    await this.prisma.colegiadoActualizacion
      .update({
        where: { id: registro.id },
        data: {
          estado: emailEnviado ? 'EMAIL_ENVIADO' : 'ACTUALIZADO',
          alertaCorreoAnteriorEnviada,
        },
      })
      .catch(() => {});

    // 5. Auditoría inmutable
    await this.auditService.log({
      userId: usuarioId,
      action: 'UPDATE',
      entity: 'colegiado_actualizacion',
      entityId: registro.id,
      changes: {
        subAction: 'EDICION_ADMINISTRATIVA',
        cip: datosActuales.cip,
        motivo: dto.motivo.trim(),
        desbloqueadoSimultaneo,
        codigoVerificacion: codigoVerif.conGuiones,
        email: { old: datosActuales.email, new: norm.emailNuevo },
        celular: { old: datosActuales.celular, new: norm.celularNuevo },
        fechaNacimiento: { old: datosActuales.fechaNacimiento, new: norm.fechaNacimientoNuevo },
        sexo: { old: datosActuales.sexo, new: norm.sexoNuevo },
        direccion: { old: datosActuales.direccion, new: norm.direccionNuevo },
        referencia: { old: datosActuales.referencia, new: norm.referenciaNuevo },
        departamento: { old: datosActuales.departamento, new: norm.departamentoNuevo },
        provincia: { old: datosActuales.provincia, new: norm.provinciaNuevo },
        distrito: { old: datosActuales.distrito, new: norm.distritoNuevo },
        estadoCivil: { old: datosActuales.estadoCivil, new: norm.estadoCivilNuevo },
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      success: true,
      emailEnviado,
      desbloqueadoSimultaneo,
      codigoVerificacion: codigoVerif.conGuiones,
      message: desbloqueadoSimultaneo
        ? `Los datos del colegiado CIP ${datosActuales.cip} fueron actualizados y su acceso fue desbloqueado correctamente.`
        : `Los datos del colegiado CIP ${datosActuales.cip} se actualizaron correctamente y ya están reflejados en el padrón.`,
      data: {
        ...registro,
        estado: emailEnviado ? 'EMAIL_ENVIADO' : 'ACTUALIZADO',
      },
    };
  }

  async exportarTodos(
    filtros: FiltroActualizacionesDto,
    usuarioId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const where = this.construirWhereFiltros(filtros);
    const registros = await this.prisma.colegiadoActualizacion.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    // Auditar toda exportación masiva de datos personales (Ley N.º 29733)
    if (usuarioId) {
      await this.auditService.log({
        userId: usuarioId,
        action: 'CREATE',
        entity: 'colegiado_actualizacion',
        entityId: 'EXPORT_EXCEL',
        changes: {
          subAction: 'EXPORTAR_DATOS_PERSONALES',
          totalRegistros: registros.length,
          filtros: {
            search: filtros.search || null,
            fechaDesde: filtros.fechaDesde || null,
            fechaHasta: filtros.fechaHasta || null,
            estadoRevision: filtros.estadoRevision || null,
          },
        },
        ipAddress: ip,
        userAgent,
      });
    }

    return registros;
  }

  async reenviarCorreo(id: string, usuarioId?: string, ip?: string, userAgent?: string) {
    const registro = await this.prisma.colegiadoActualizacion.findUnique({ where: { id } });
    if (!registro) throw new NotFoundException('Registro de actualización no encontrado');
    if (!registro.emailNuevo) {
      throw new BadRequestException('El colegiado no tiene un correo electrónico registrado.');
    }

    let fechaIngreso: string | null = null;
    let fechaUltimoPago: string | null = null;
    try {
      const leg = await this.legacyService.getColegiadoByNumero(registro.cip);
      if (leg) {
        const esVitalicio = String(leg.TIPO_ASOCIADO_COD || '').trim() === '2';
        fechaIngreso = leg.FECHA_INGRESO ? new Date(leg.FECHA_INGRESO).toISOString().slice(0, 10) : null;
        fechaUltimoPago = esVitalicio
          ? null
          : leg.FECHA_ULTIMO_PAGO
          ? new Date(leg.FECHA_ULTIMO_PAGO).toISOString().slice(0, 10)
          : null;
      }
    } catch (legErr: any) {
      this.logger.warn(`No se pudo consultar legacy para reenviar correo CIP ${registro.cip}: ${legErr.message}`);
    }

    const emailEnviado = await this.emailService.enviarConstanciaActualizacion({
      cip: registro.cip,
      dni: registro.dni,
      nombres: registro.nombres,
      fechaIngreso,
      fechaUltimoPago,
      email: registro.emailNuevo,
      celular: registro.celularNuevo || '',
      fechaNacimiento: registro.fechaNacimientoNuevo,
      sexo: registro.sexoNuevo,
      estadoCivil: registro.estadoCivilNuevo,
      departamento: registro.departamentoNuevo,
      provincia: registro.provinciaNuevo,
      distrito: registro.distritoNuevo,
      direccion: registro.direccionNuevo,
      referencia: registro.referenciaNuevo,
      fechaRegistro: registro.createdAt,
      idOperacion: registro.id,
    });

    if (emailEnviado) {
      await this.prisma.colegiadoActualizacion.update({
        where: { id: registro.id },
        data: { estado: 'EMAIL_ENVIADO' },
      });

      await this.auditService.log({
        userId: usuarioId || PORTAL_COLEGIADOS_SYSTEM_USER_ID,
        action: 'UPDATE',
        entity: 'colegiado_actualizacion',
        entityId: registro.id,
        changes: {
          subAction: 'REENVIO_CORREO',
          reenvioCorreo: { old: registro.estado, new: 'EMAIL_ENVIADO' },
          emailDestino: { old: null, new: registro.emailNuevo },
        },
        ipAddress: ip,
        userAgent,
      });

      return {
        success: true,
        message: `Correo reenviado exitosamente a ${registro.emailNuevo}`,
        estado: 'EMAIL_ENVIADO',
      };
    }

    await this.prisma.colegiadoActualizacion.update({
      where: { id: registro.id },
      data: { estado: 'EMAIL_NO_ENVIADO' },
    });

    throw new BadRequestException(
      `No se pudo enviar el correo a ${registro.emailNuevo}. Verifique el servicio SMTP o la dirección del destinatario.`,
    );
  }

  async reenviarCorreosPendientes(usuarioId?: string, ip?: string, userAgent?: string) {
    const pendientes = await this.prisma.colegiadoActualizacion.findMany({
      where: {
        OR: [{ estado: 'EMAIL_NO_ENVIADO' }, { estado: 'ACTUALIZADO' }],
        estadoRevision: { in: ['NO_REQUIERE', 'APROBADA'] },
        emailNuevo: { not: null },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (pendientes.length === 0) {
      return {
        total: 0,
        enviados: 0,
        fallidos: 0,
        message: 'No hay colegiados con correos pendientes de envío.',
      };
    }

    let enviados = 0;
    let fallidos = 0;
    const errores: Array<{ cip: string; email: string; error: string }> = [];

    for (const p of pendientes) {
      try {
        const res = await this.reenviarCorreo(p.id, usuarioId, ip, userAgent);
        if (res.success) enviados++;
        else fallidos++;
      } catch (err: any) {
        fallidos++;
        errores.push({
          cip: p.cip,
          email: p.emailNuevo || '',
          error: err.message || 'Error desconocido',
        });
      }
    }

    return {
      total: pendientes.length,
      enviados,
      fallidos,
      errores,
      message: `Proceso completado: ${enviados} enviados con éxito, ${fallidos} no enviados de un total de ${pendientes.length}.`,
    };
  }

  // ============================================================================
  // 6. ADMINISTRACIÓN DE PLANTILLA Y CONFIGURACIÓN DE CORREO
  // ============================================================================

  async obtenerEmailConfig() {
    return this.emailService.obtenerConfiguracion();
  }

  async guardarEmailConfig(
    dto: ActualizarEmailConfigDto,
    usuarioId: string,
    username: string,
    ip: string,
    userAgent?: string,
  ) {
    const configAnterior = await this.emailService.obtenerConfiguracion();
    const configNueva = await this.emailService.guardarConfiguracion(dto, username);

    await this.auditService.log({
      userId: usuarioId,
      action: 'UPDATE',
      entity: 'actualizacion_datos_email_config',
      entityId: 'CONFIG_EMAIL_ACTUALIZACION',
      changes: {
        subAction: 'UPDATE_EMAIL_CONFIG',
        config: {
          old: {
            asunto: configAnterior.asunto,
            colorPrimario: configAnterior.colorPrimario,
            logoTipo: configAnterior.logoTipo,
            usarCodigoPersonalizado: configAnterior.usarCodigoPersonalizado,
          },
          new: {
            asunto: configNueva.asunto,
            colorPrimario: configNueva.colorPrimario,
            logoTipo: configNueva.logoTipo,
            usarCodigoPersonalizado: configNueva.usarCodigoPersonalizado,
          },
        },
      },
      ipAddress: ip,
      userAgent: userAgent || 'unknown',
    });

    return {
      success: true,
      message: 'Configuración y diseño de correo actualizados exitosamente.',
      data: configNueva,
    };
  }

  async restaurarEmailConfig(usuarioId: string, username: string, ip: string, userAgent?: string) {
    const configRestaurada = await this.emailService.restaurarConfiguracion(username);

    await this.auditService.log({
      userId: usuarioId,
      action: 'UPDATE',
      entity: 'actualizacion_datos_email_config',
      entityId: 'CONFIG_EMAIL_ACTUALIZACION',
      changes: { subAction: 'RESET_EMAIL_CONFIG' },
      ipAddress: ip,
      userAgent: userAgent || 'unknown',
    });

    return {
      success: true,
      message: 'Plantilla y colores de correo restaurados a valores predeterminados.',
      data: configRestaurada,
    };
  }

  async previsualizarEmail(dto: PrevisualizarEmailDto) {
    return this.emailService.previsualizarHtml(dto.config, dto.datosPrueba);
  }

  async probarEnvioEmail(dto: ProbarEnvioEmailDto, usuarioId?: string, ip?: string, userAgent?: string) {
    const res = await this.emailService.probarEnvio(dto.destinatario, dto.config);
    if (usuarioId) {
      await this.auditService.log({
        userId: usuarioId,
        action: 'CREATE',
        entity: 'actualizacion_datos_email_config',
        entityId: 'PRUEBA_ENVIO_EMAIL',
        changes: {
          subAction: 'PROBAR_ENVIO_EMAIL',
          destinatario: dto.destinatario,
          simulado: res.simulado,
          success: res.success,
        },
        ipAddress: ip,
        userAgent,
      });
    }
    return res;
  }
}
