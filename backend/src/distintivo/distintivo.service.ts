import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import * as os from 'os';
import * as sql from 'mssql';
import { PrismaService } from '../prisma/prisma.service';
import { LegacyService } from '../legacy/legacy.service';
import { AuditService, PORTAL_COLEGIADOS_SYSTEM_USER_ID } from '../audit/audit.service';
import { CombosService } from '../almacen/combos.service';
import { DistintivoEmailService } from './distintivo-email.service';
import { getLocalTestEmailRedirect } from '../common/utils/email-redirect.util';
import {
  ActualizarConfigSedeDto,
  AnularEntregaDistintivoDto,
  CrearFirmaRemotaDto,
  GuardarFirmaPublicaDto,
  ListarReporteDistintivoQueryDto,
  ReenviarNotificacionDistintivoDto,
  RegistrarEntregaDistintivoDto,
  RegistrarWhatsappValidacionDto,
  SolicitarCodigoTerceroDto,
  SubirDocumentosTerceroPublicoDto,
  ValidarColegiadoDistintivoDto,
  VerificarCodigoTerceroDto,
} from './dto/distintivo.dto';

const FIRMA_EXPIRACION_MINUTOS = 3;
const MAX_IMAGEN_BYTES = 2 * 1024 * 1024; // 2 MB para huella o firma PNG
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Reglas de negocio de Combos por fecha de incorporación al CIP
const COMBO_1_CODIGO = 'COMBO-000001'; // Incorporados hasta 31/12/2025
const COMBO_2_CODIGO = 'COMBO-000002'; // Incorporados del 01/01/2026 al 30/11/2026 (incluye Mochila)
const FECHA_LIMITE_COMBO_1 = '2025-12-31';
const FECHA_INICIO_COMBO_2 = '2026-01-01';
const FECHA_FIN_COMBO_2 = '2026-11-30';

export interface ComboAsignadoDistintivoView {
  id: number;
  codigo: string;
  nombre: string;
  regla: 'COMBO_1_HASTA_2025' | 'COMBO_2_2026_ENE_NOV';
  descripcionRegla: string;
  fechaIncorporacion: string;
  componentes: string[];
}

export interface AlertaRestriccionView {
  codigo: string;
  severidad: 'BLOQUEO' | 'INFO';
  titulo: string;
  descripcion: string;
  datos?: Record<string, any>;
}

export interface ValidacionDistintivoView {
  validacionId: number;
  campana: {
    id: number;
    codigo: string;
    nombre: string;
    fechaCorteOrdinario: string;
    cuotaMensualRef: number;
  };
  colegiado: {
    colegiadoId: string;
    cip: string;
    dni: string;
    nombres: string;
    apellidoPaterno: string;
    apellidoMaterno: string;
    nombreCompleto: string;
    capitulo: string;
    tipoAsociadoCodigo: string;
    tipoAsociado: 'ORDINARIO' | 'VITALICIO' | 'OTRO';
    estadoColegiadoCodigo: string;
    estadoColegiado: string;
    habilitado: boolean;
    fechaUltimoPago: string | null;
    fechaHabilitado: string | null;
    fechaIngreso: string | null;
    observacionPadron: string | null;
    email: string;
    celular: string;
    direccion: string;
  };
  elegible: boolean;
  estadoValidacion: 'ELEGIBLE' | 'BLOQUEADO';
  condicionDetectada: string;
  motivoBloqueo: string | null;
  mesesAdeudados: number;
  montoAdeudado: number;
  derivarACaja: boolean;
  comboAsignado: ComboAsignadoDistintivoView | null;
  alertas: AlertaRestriccionView[];
  casosEspeciales: {
    fallecido: { activo: boolean; fuente: string | null; observaciones: string | null; fechaDefuncion: string | null };
    transferido: {
      activo: boolean;
      expediente: string | null;
      departamentoOrigen: string | null;
      departamentoDestino: string | null;
      fechaSolicitud: string | null;
      fechaRegistro: string | null;
      habilitado: boolean | null;
    };
    fraccionamiento: {
      activo: boolean;
      idFraccionamiento: number | null;
      estado: string | null;
      nroCuotas: number;
      cuotasPagadas: number;
      deudaAportes: number;
      deudaMultas: number;
      mesInicialDeuda: string | null;
      fechaFraccionamiento: string | null;
      observacion: string | null;
    };
    temporal: { activo: boolean; detalle: string | null };
    suspendido: { activo: boolean; detalle: string | null };
    entregaPrevia: {
      existe: boolean;
      entregaId: number | null;
      codigo: string | null;
      fechaEntrega: string | null;
      entregadoPorNombre: string | null;
      localNombre?: string | null;
      numeroVale?: string | null;
      numeroPadron?: string | null;
      comboNombre?: string | null;
      itemsResumen?: string | null;
      tipoEntrega?: 'TITULAR' | 'TERCERO' | null;
      terceroNombreCompleto?: string | null;
      terceroDni?: string | null;
      codigoVerificacionTercero?: string | null;
    };
  };
  whatsappRapido: {
    celularNormalizado: string | null;
    mensaje: string;
    url: string | null;
  };
  enlacePdfDeuda: string | null;
  autorizacionTerceroPrevia?: {
    autorizacionId: number;
    codigoVerificacion: string;
    urlVerificacion: string;
    estado: string;
    terceroDni: string;
    terceroNombreCompleto: string;
    terceroCelular: string | null;
    terceroParentesco: string | null;
    aceptaAutorizacionTercero: boolean;
    fechaAceptacionTercero: string | null;
    documentos: {
      cartaPoder: boolean;
      cartaPoderNombre: string | null;
      dniColegiado: boolean;
      dniColegiadoNombre: string | null;
      dniTercero: boolean;
      dniTerceroNombre: string | null;
    };
  } | null;
}

export interface EntregaDistintivoReporteItem {
  id: number;
  codigo: string;
  numeroVale: string | null;
  numeroPadron: string | null;
  colegiadoId: string;
  dni: string;
  cip: string;
  nombreCompleto: string;
  capitulo: string;
  emailColegiado: string;
  celularColegiado: string;
  condicionColegiado: string;
  estadoValidacion: string;
  fechaEntrega: string;
  estado: 'ENTREGADO' | 'ANULADO';
  tipoEntrega?: 'TITULAR' | 'TERCERO';
  codigoVerificacionTercero?: string | null;
  terceroDni?: string | null;
  terceroNombreCompleto?: string | null;
  terceroCelular?: string | null;
  terceroParentesco?: string | null;
  tieneCartaPoder?: boolean;
  tieneDniColegiado?: boolean;
  tieneDniTercero?: boolean;
  cartaPoderNombre?: string | null;
  dniColegiadoNombre?: string | null;
  dniTerceroNombre?: string | null;
  observaciones: string | null;
  motivoAnulacion: string | null;
  entregadoPor: string | null;
  entregadoPorNombre: string;
  localId: number | null;
  localCodigo: string | null;
  localNombre: string | null;
  almacenNombre: string | null;
  huellaRegistrada: boolean;
  huellaPngBase64: string;
  huellaCalidad: number | null;
  huellaDispositivo: string | null;
  firmaRegistrada: boolean;
  firmaBase64: string;
  firmadoAt: string | null;
  items: {
    tipoItem: string;
    nombreItem: string;
    entregado: boolean;
    cantidad: number;
    codigoReferencia: string | null;
  }[];
  notificacionEmail: {
    id: number | null;
    estado: string;
    intentos: number;
    enviadoAt: string | null;
    ultimoError: string | null;
  };
  notificacionWhatsapp: {
    id: number | null;
    estado: string;
    intentos: number;
    enviadoAt: string | null;
    whatsappUrl: string | null;
  };
}

@Injectable()
export class DistintivoService {
  private readonly logger = new Logger(DistintivoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly legacyService: LegacyService,
    private readonly auditService: AuditService,
    private readonly emailService: DistintivoEmailService,
    private readonly configService: ConfigService,
    @Optional() private readonly combosService?: CombosService,
  ) {}

  private toNum(val: any, fallback = 0): number {
    if (val === null || val === undefined) return fallback;
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  private toBool(val: any): boolean {
    return val === true || val === 1 || val === '1' || val === 'true';
  }

  /**
   * SQL Server almacena DATETIME2 con GETDATE() en hora local de Perú (UTC-5) sin zona horaria,
   * pero Prisma lo entrega etiquetado como UTC ('Z'). Re-etiquetamos '-05:00' para preservar la hora real.
   */
  private toLimaIso(val: Date | string | null | undefined): string {
    if (!val) return new Date().toISOString();
    const d = val instanceof Date ? val : new Date(val);
    if (Number.isNaN(d.getTime())) return String(val);
    return d.toISOString().replace('Z', '-05:00');
  }

  private parseJsonSafe(raw: any, fallback: any = null) {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  private sha256(input: string | Buffer): string {
    return crypto.createHash('sha256').update(input).digest('hex');
  }

  normalizarCelularPeru(raw?: string | null): string | null {
    const digits = String(raw || '').replace(/\D+/g, '');
    if (!digits) return null;
    if (digits.length === 9 && digits.startsWith('9')) return `51${digits}`;
    if (digits.length === 11 && digits.startsWith('519')) return digits;
    if (digits.length >= 9 && digits.length <= 15) {
      return digits.startsWith('51') ? digits : `51${digits}`;
    }
    return null;
  }

  construirWhatsappUrl(celularRaw: string | null | undefined, mensaje: string): {
    celularNormalizado: string | null;
    url: string | null;
  } {
    const cel = this.normalizarCelularPeru(celularRaw);
    if (!cel) return { celularNormalizado: null, url: null };
    return {
      celularNormalizado: cel,
      url: `https://wa.me/${cel}?text=${encodeURIComponent(mensaje)}`,
    };
  }

  private detectarCambioSede2026(observacionPadron?: string | null): {
    detectado: boolean;
    fechas2026: string[];
    lineasCoincidentes: string[];
  } {
    const raw = String(observacionPadron || '').trim();
    if (!raw) {
      return { detectado: false, fechas2026: [], lineasCoincidentes: [] };
    }
    const lineas = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const patronCambioSede =
      /(cambio\s+de\s+(sede|circunscripci[oó]n)|cambio\s+territorial|traslado\s+de\s+sede)/i;
    const patronFecha2026 = /\b(?:\d{1,2}[\/-]\d{1,2}[\/-]2026|2026[\/-]\d{1,2}[\/-]\d{1,2}|2026)\b/g;

    const lineasCoincidentes: string[] = [];
    const fechasSet = new Set<string>();

    for (const linea of lineas) {
      const normalizada = linea.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (!patronCambioSede.test(normalizada)) continue;
      const matches = linea.match(patronFecha2026);
      if (matches && matches.length > 0) {
        lineasCoincidentes.push(linea);
        for (const m of matches) fechasSet.add(m);
      }
    }

    return {
      detectado: lineasCoincidentes.length > 0,
      fechas2026: Array.from(fechasSet),
      lineasCoincidentes,
    };
  }

  private validarPngBase64(raw: string, etiqueta: string): { cleanBase64: string; sha256: string } {
    const trimmed = String(raw || '').trim();
    const clean = trimmed.includes(',') ? trimmed.split(',').pop()!.trim() : trimmed;
    if (!clean || clean.length < 40) {
      throw new BadRequestException(`La imagen de ${etiqueta} está vacía o es inválida.`);
    }
    const buf = Buffer.from(clean, 'base64');
    if (buf.length === 0 || buf.length > MAX_IMAGEN_BYTES) {
      throw new BadRequestException(`La imagen de ${etiqueta} supera el tamaño máximo permitido de 2 MB.`);
    }
    // Verificar firma mágica PNG (89 50 4E 47) o JPEG (FF D8 FF) o BMP (42 4D)
    const isPng = buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    if (!isPng) {
      throw new BadRequestException(`La imagen de ${etiqueta} debe estar codificada en formato PNG válido.`);
    }
    return { cleanBase64: clean, sha256: this.sha256(buf) };
  }

  private validarArchivoAdjuntoBase64(
    raw: string,
    etiqueta: string,
  ): { cleanDataUri: string; mimeType: string; buffer: Buffer } {
    const trimmed = String(raw || '').trim();
    const match = trimmed.match(/^data:(application\/pdf|image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      throw new BadRequestException(
        `El archivo de ${etiqueta} debe ser PDF o imagen válida (JPG, PNG o WebP).`,
      );
    }
    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Body = match[2].replace(/\s+/g, '');
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      throw new BadRequestException(
        `El archivo de ${etiqueta} está vacío o supera el tamaño máximo de 5 MB.`,
      );
    }
    return {
      cleanDataUri: `data:${mimeType};base64,${base64Body}`,
      mimeType,
      buffer,
    };
  }

  private calcularMesesAdeudadosHastaCorte(
    fechaUltimoPago: Date | null,
    fechaCorte: Date,
  ): number {
    const corteYear = fechaCorte.getUTCFullYear();
    const corteMonth = fechaCorte.getUTCMonth() + 1; // 1..12

    if (!fechaUltimoPago || Number.isNaN(fechaUltimoPago.getTime())) {
      return 1; // Sin fecha de pago registrada: al menos 1 mes pendiente (derivar a Caja para cálculo exacto)
    }

    const ultYear = fechaUltimoPago.getUTCFullYear();
    const ultMonth = fechaUltimoPago.getUTCMonth() + 1;

    const diff = (corteYear - ultYear) * 12 + (corteMonth - ultMonth);
    return diff > 0 ? diff : 0;
  }

  private formatDateIso(d: Date | string | null | undefined): string | null {
    if (!d) return null;
    const dt = new Date(d);
    if (Number.isNaN(dt.getTime())) return null;
    return dt.toISOString().slice(0, 10);
  }

  private async obtenerCampanaActiva() {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, codigo, nombre, fecha_corte_ordinario, cuota_mensual_ref
        FROM dbo.distintivo_campanas
        WHERE activo = 1
        ORDER BY id DESC`,
    );

    if (!rows || rows.length === 0) {
      throw new NotFoundException('No existe una campaña activa configurada para Distintivo.');
    }

    const c = rows[0];
    let cuotaMensual = this.toNum(c.cuota_mensual_ref, 22);

    // Consultar cuota vigente de APORTE (A008) en LEGACY_DB si está disponible
    try {
      const tarifas = await this.legacyService.runReadOnlyQuery<{ nMonto: number }>(
        `SELECT TOP 1 nMonto FROM TConcepto WHERE cCodigoConcepto = 'A008' AND bEstado = 1 ORDER BY nIdConcepto DESC`,
      );
      if (tarifas?.[0]?.nMonto && Number(tarifas[0].nMonto) > 0) {
        cuotaMensual = Number(tarifas[0].nMonto);
      }
    } catch {
      // Fallback a cuota_mensual_ref de la campaña
    }

    return {
      id: this.toNum(c.id),
      codigo: String(c.codigo),
      nombre: String(c.nombre),
      fechaCorteDate: new Date(c.fecha_corte_ordinario),
      fechaCorteOrdinario: this.formatDateIso(c.fecha_corte_ordinario) || '2026-11-01',
      cuotaMensualRef: cuotaMensual,
    };
  }

  async listarCatalogos() {
    const [campana, usuariosRows, capitulosRows, almacenesRows, localesRows, productosRows, stocksRows] =
      await Promise.all([
        this.obtenerCampanaActiva(),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT CAST(u.id AS NVARCHAR(36)) AS id, u.username, u.nombre_completo AS nombreCompleto, r.codigo AS rol
            FROM dbo.usuarios u
            INNER JOIN dbo.roles r ON r.id = u.rol_id
            WHERE u.activo = 1 AND r.codigo NOT IN ('DIRECTORIO', 'SISTEMA_PORTAL')
            ORDER BY u.nombre_completo ASC`,
        ),
        this.legacyService
          .runReadOnlyQuery<{ nombre: string }>(
            `SELECT DISTINCT LTRIM(RTRIM(cNombreCap)) AS nombre FROM TCapitulo WHERE cNombreCap IS NOT NULL AND LTRIM(RTRIM(cNombreCap)) <> '' ORDER BY LTRIM(RTRIM(cNombreCap))`,
          )
          .catch(() => []),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT id, codigo, nombre, tipo
            FROM dbo.almacen_ubicaciones
            WHERE activo = 1 AND tipo = 'ALMACEN'
            ORDER BY id ASC`,
        ),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT
              l.id, l.codigo, l.nombre, l.direccion, l.responsable,
              l.almacen_id AS almacenId,
              ISNULL(l.huellero_activo, 1) AS huelleroActivo,
              ISNULL(l.firma_activa, 1) AS firmaActiva,
              ISNULL(l.padron_activo, 0) AS padronActivo,
              ISNULL(l.tickets_auto_activo, 0) AS ticketsAutoActivo,
              ISNULL(l.regularizar_tercero_activo, 0) AS regularizarTerceroActivo,
              a.codigo AS almacenCodigo,
              a.nombre AS almacenNombre,
              a.activo AS almacenActivo
            FROM dbo.locales l
            LEFT JOIN dbo.almacen_ubicaciones a ON a.id = l.almacen_id
            WHERE l.activo = 1
            ORDER BY l.nombre ASC`,
        ),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT
              p.id, p.codigo, p.codigo_barras AS codigoBarras, p.nombre, p.descripcion,
              p.unidad_base_id AS unidadBaseId,
              p.usa_stock AS usaStock,
              ISNULL(p.stock_minimo, 0) AS stockMinimo,
              c.nombre AS categoriaNombre,
              um.codigo_sunat AS unidadBaseCodigo,
              um.abreviatura AS unidadBaseAbreviatura
            FROM dbo.almacen_productos p
            INNER JOIN dbo.almacen_categorias c ON c.id = p.categoria_id
            INNER JOIN dbo.sunat_unidades_medida um ON um.id = p.unidad_base_id
            WHERE p.activo = 1
            ORDER BY p.nombre ASC`,
        ),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT almacen_id AS almacenId, producto_id AS productoId, stock_actual AS stockActual
            FROM dbo.almacen_stock`,
        ),
      ]);

    const stockMap = new Map<number, Record<number, number>>();
    for (const s of stocksRows) {
      const pId = this.toNum(s.productoId);
      const aId = this.toNum(s.almacenId);
      const current = stockMap.get(pId) || {};
      current[aId] = this.toNum(s.stockActual, 0);
      stockMap.set(pId, current);
    }

    return {
      campana: {
        id: campana.id,
        codigo: campana.codigo,
        nombre: campana.nombre,
        fechaCorteOrdinario: campana.fechaCorteOrdinario,
        cuotaMensualRef: campana.cuotaMensualRef,
      },
      locales: localesRows.map((l) => ({
        id: this.toNum(l.id),
        codigo: String(l.codigo),
        nombre: String(l.nombre),
        direccion: l.direccion ? String(l.direccion) : null,
        responsable: l.responsable ? String(l.responsable) : null,
        almacenId: l.almacenId !== null && l.almacenId !== undefined ? this.toNum(l.almacenId) : null,
        almacenCodigo: l.almacenCodigo ? String(l.almacenCodigo) : null,
        almacenNombre: l.almacenNombre ? String(l.almacenNombre) : null,
        almacenActivo: l.almacenActivo !== null && l.almacenActivo !== undefined ? this.toBool(l.almacenActivo) : null,
        huelleroActivo: l.huelleroActivo !== null && l.huelleroActivo !== undefined ? this.toBool(l.huelleroActivo) : true,
        firmaActiva: l.firmaActiva !== null && l.firmaActiva !== undefined ? this.toBool(l.firmaActiva) : true,
        padronActivo: l.padronActivo !== null && l.padronActivo !== undefined ? this.toBool(l.padronActivo) : false,
        ticketsAutoActivo: l.ticketsAutoActivo !== null && l.ticketsAutoActivo !== undefined ? this.toBool(l.ticketsAutoActivo) : false,
        regularizarTerceroActivo: l.regularizarTerceroActivo !== null && l.regularizarTerceroActivo !== undefined ? this.toBool(l.regularizarTerceroActivo) : false,
      })),
      almacenes: almacenesRows.map((a) => ({
        id: this.toNum(a.id),
        codigo: String(a.codigo),
        nombre: String(a.nombre),
        tipo: String(a.tipo || 'ALMACEN'),
      })),
      combos: this.combosService
        ? await this.combosService.listarCombos({ estado: 'ACTIVO' }).catch(() => [])
        : [],
      productos: productosRows.map((p) => {
        const id = this.toNum(p.id);
        return {
          id,
          codigo: String(p.codigo),
          codigoBarras: String(p.codigoBarras || ''),
          nombre: String(p.nombre),
          descripcion: p.descripcion ? String(p.descripcion) : null,
          categoriaNombre: String(p.categoriaNombre || ''),
          unidadBaseId: this.toNum(p.unidadBaseId),
          unidadBaseCodigo: String(p.unidadBaseCodigo || ''),
          unidadBaseAbreviatura: String(p.unidadBaseAbreviatura || 'UND'),
          usaStock: p.usaStock === undefined ? true : this.toBool(p.usaStock),
          stockMinimo: this.toNum(p.stockMinimo, 0),
          stockPorAlmacen: stockMap.get(id) || {},
        };
      }),
      usuarios: usuariosRows.map((u) => ({
        id: String(u.id),
        username: String(u.username),
        nombreCompleto: String(u.nombreCompleto),
        rol: String(u.rol),
      })),
      capitulos: capitulosRows.map((c) => c.nombre),
      condiciones: [
        'ORDINARIO',
        'VITALICIO',
        'FALLECIDO',
        'TRANSFERIDO',
        'FRACCIONAMIENTO',
        'TEMPORAL',
        'SUSPENDIDO',
        'CON DEUDA',
      ],
    };
  }

  private async buscarColegiadoEnLegacy(terminoRaw: string) {
    const termino = String(terminoRaw || '').trim();
    const soloDigitos = termino.replace(/\D+/g, '');
    const cipSinCeros = soloDigitos.replace(/^0+/, '') || termino;
    const cipPadded = cipSinCeros.padStart(6, '0');

    const query = `
      SELECT TOP 1
        c.nIdColegiado AS COLEGIADO_ID,
        LTRIM(RTRIM(c.cCodigoCIP)) AS NUM_COLEGIATURA,
        LTRIM(RTRIM(ISNULL(c.cConsValorTipoAsociado, ''))) AS TIPO_ASOCIADO_COD,
        COALESCE(tipoAso.cConsDescripcion, '') AS TIPO_ASOCIADO_DESC,
        LTRIM(RTRIM(ISNULL(c.cConsValorEstadoColegiado, ''))) AS ESTADO_COLEGIADO_COD,
        COALESCE(estCol.cConsDescripcion, 'Normal') AS ESTADO_COLEGIADO,
        COALESCE(doc.cDocumentoIdentidad, '') AS DNI,
        LTRIM(RTRIM(ISNULL(p.cNombres, ''))) AS NOMBRES,
        LTRIM(RTRIM(ISNULL(p.cApPaterno, ''))) AS APELLIDO_PATERNO,
        LTRIM(RTRIM(ISNULL(p.cApMaterno, ''))) AS APELLIDO_MATERNO,
        COALESCE(c.bHabilitado, 0) AS HABILITADO,
        c.dFechaUltimoPago AS FECHA_ULTIMO_PAGO,
        c.dFechaHabilitado AS FECHA_HABILITADO,
        LTRIM(RTRIM(ISNULL(c.cObservacion, ''))) AS OBSERVACION_PADRON,
        COALESCE(cap.cNombreCap, '') AS CAPITULO,
        LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(p.cNroCelular1)), ''), NULLIF(LTRIM(RTRIM(p.cTelefonoFijo)), ''), ''))) AS CELULAR,
        LTRIM(RTRIM(COALESCE(p.cCorreoElectronico1, ''))) AS EMAIL,
        LTRIM(RTRIM(COALESCE(p.cDireccion, ''))) AS DIRECCION,
        cc.dFechaIncorporacionACIP AS FECHA_INGRESO,
        pn.dFechaFallecimiento AS FECHA_FALLECIMIENTO
      FROM TColegiado c
      INNER JOIN TPersona p ON c.nIdPersona = p.nIdPersona
      LEFT JOIN TPersonaNatural pn ON pn.nIdPersona = p.nIdPersona
      LEFT JOIN (
        SELECT nIdPersona, LTRIM(RTRIM(cDocumentoIdentidad)) AS cDocumentoIdentidad,
          ROW_NUMBER() OVER (
            PARTITION BY nIdPersona
            ORDER BY
              CASE WHEN cConsValorTipoDocIdentidad = '1' THEN 1
                   WHEN cConsValorTipoDocIdentidad = '4' THEN 2
                   ELSE 9 END,
              nIdDocumentoPersona DESC
          ) AS rn
        FROM TDocumentoPersona
        WHERE cConsValorTipoDocIdentidad IN ('1', '4', '7')
      ) doc ON p.nIdPersona = doc.nIdPersona AND doc.rn = 1
      LEFT JOIN (
        SELECT nIdColegiado, MAX(nIdCapitulo) AS nIdCapitulo, MIN(dFechaIncorporacionACIP) AS dFechaIncorporacionACIP
        FROM TColegiadoCapitulo
        GROUP BY nIdColegiado
      ) cc ON c.nIdColegiado = cc.nIdColegiado
      LEFT JOIN TCapitulo cap ON cc.nIdCapitulo = cap.nIdCapitulo
      LEFT JOIN TConstante estCol ON estCol.nConsCod = 1103
        AND LTRIM(RTRIM(estCol.cConsValor)) = LTRIM(RTRIM(c.cConsValorEstadoColegiado))
      LEFT JOIN TConstante tipoAso ON tipoAso.nConsCod = 1101
        AND LTRIM(RTRIM(tipoAso.cConsValor)) = LTRIM(RTRIM(c.cConsValorTipoAsociado))
      WHERE LTRIM(RTRIM(doc.cDocumentoIdentidad)) = @termino
         OR LTRIM(RTRIM(c.cCodigoCIP)) = @termino
         OR LTRIM(RTRIM(c.cCodigoCIP)) = @cipPadded
         OR LTRIM(RTRIM(c.cCodigoCIP)) = @cipSinCeros
         OR (
           TRY_CAST(c.cCodigoCIP AS BIGINT) IS NOT NULL
           AND TRY_CAST(@cipSinCeros AS BIGINT) IS NOT NULL
           AND TRY_CAST(c.cCodigoCIP AS BIGINT) = TRY_CAST(@cipSinCeros AS BIGINT)
         )
    `;

    const rows = await this.legacyService.runReadOnlyQuery<any>(query, [
      { name: 'termino', type: sql.VarChar, value: termino },
      { name: 'cipPadded', type: sql.VarChar, value: cipPadded },
      { name: 'cipSinCeros', type: sql.VarChar, value: cipSinCeros },
    ]);

    return rows?.[0] || null;
  }

  async buscarYValidarColegiado(
    dto: ValidarColegiadoDistintivoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
    originHeader?: string,
  ): Promise<ValidacionDistintivoView> {
    const termino = dto.termino.trim();
    const campana = await this.obtenerCampanaActiva();
    let col = await this.buscarColegiadoEnLegacy(termino);

    // Si no se encontró por CIP/DNI del titular y parece DNI, buscar si corresponde al DNI de un tercero autorizado
    if (!col && /^\d{8,15}$/.test(termino)) {
      try {
        const autRows = await this.prisma.$queryRawUnsafe<Array<{ cip: string }>>(
          `SELECT TOP 1 cip
           FROM dbo.distintivo_autorizaciones_tercero
           WHERE tercero_dni = @P1
             AND estado IN ('PENDIENTE', 'VERIFICADO')
           ORDER BY id DESC`,
          termino,
        );
        const autMatch = autRows?.[0];
        if (autMatch?.cip) {
          col = await this.buscarColegiadoEnLegacy(String(autMatch.cip));
        }
      } catch {
        // Silencioso si no existe tabla/registro
      }
    }

    if (!col) {
      await this.auditService.log({
        userId,
        action: 'CREATE',
        entity: 'distintivo_busqueda',
        entityId: termino,
        changes: { subAction: 'BUSCAR_COLEGIADO_NO_ENCONTRADO', termino },
        ipAddress,
        userAgent,
      });
      throw new NotFoundException(
        `No se encontró ningún colegiado registrado con el DNI o CIP "${termino}".`,
      );
    }

    const colegiadoId = String(col.COLEGIADO_ID);
    const colegiadoIdNum = Number(col.COLEGIADO_ID);
    const cip = String(col.NUM_COLEGIATURA || '').trim();
    const dni = String(col.DNI || '').trim();
    const nombreCompleto = `${col.NOMBRES || ''} ${col.APELLIDO_PATERNO || ''} ${col.APELLIDO_MATERNO || ''}`
      .replace(/\s+/g, ' ')
      .trim();

    // Consultas complementarias en paralelo (solo lectura en LEGACY_DB y APP_DB)
    const [
      fraccRows,
      transfRows,
      multasRows,
      fallecidoFamRows,
      entregaPreviaRows,
      actualizacionContactoRows,
      combosReglaRows,
    ] = await Promise.all([
        this.legacyService
          .runReadOnlyQuery<any>(
            `SELECT TOP 1
              f.nIdFraccionamiento, f.nNroCuotas, f.nNroCuotasPagadas,
              f.nDeudaAportes, f.nDeudaMultas, f.cMesInicialDeuda,
              f.dFechaFraccionamiento, f.cConsValorEstado,
              COALESCE(ef.cConsDescripcion, f.cConsValorEstado) AS ESTADO_DESC,
              LTRIM(RTRIM(ISNULL(f.cObservacion, ''))) AS cObservacion,
              prox.proximaFechaPago,
              prox.proximoMontoPago
            FROM TFraccionamiento f
            LEFT JOIN TConstante ef ON ef.nConsCod = 1031
              AND LTRIM(RTRIM(ef.cConsValor)) = LTRIM(RTRIM(f.cConsValorEstado))
            OUTER APPLY (
              SELECT TOP 1 fc.dFechaVencimiento AS proximaFechaPago, fc.nMonto AS proximoMontoPago
              FROM TFraccionamientoCalen fc
              WHERE fc.nIdFraccionamiento = f.nIdFraccionamiento
                AND ISNULL(fc.bEstado, 0) = 0
              ORDER BY fc.nNroCuota ASC, fc.dFechaVencimiento ASC
            ) prox
            WHERE f.nIdColegiado = @colId
            ORDER BY CASE WHEN LTRIM(RTRIM(f.cConsValorEstado)) = '0' THEN 0 ELSE 1 END, f.nIdFraccionamiento DESC`,
            [{ name: 'colId', type: sql.Int, value: colegiadoIdNum }],
          )
          .catch(() => []),
        this.legacyService
          .runReadOnlyQuery<any>(
            `SELECT TOP 1
              t.nIdTransferencia,
              t.cCodUbigeoDepartOrigen,
              COALESCE(uo.cDepartamento, t.cCodUbigeoDepartOrigen) AS DEPART_ORIGEN,
              t.cCodUbigeoDepartDestino,
              COALESCE(ud.cDepartamento, t.cCodUbigeoDepartDestino) AS DEPART_DESTINO,
              t.cNroExpedienteSolicitudTransferencia,
              t.dFechaSolicitudTransferencia,
              t.dFechaRegistroTransferencia,
              t.bHabilitado
            FROM TTransferencia t
            OUTER APPLY (
              SELECT TOP 1 RTRIM(cDepartamento) AS cDepartamento
              FROM TUbigeo WHERE cDepCod = t.cCodUbigeoDepartOrigen
            ) uo
            OUTER APPLY (
              SELECT TOP 1 RTRIM(cDepartamento) AS cDepartamento
              FROM TUbigeo WHERE cDepCod = t.cCodUbigeoDepartDestino
            ) ud
            WHERE t.nIdColegiado = @colId
            ORDER BY t.nIdTransferencia DESC`,
            [{ name: 'colId', type: sql.Int, value: colegiadoIdNum }],
          )
          .catch(() => []),
        Promise.resolve(
          this.legacyService.runReadOnlyQuery<any>(
            `SELECT
              cp.nIdCalendario AS id,
              LTRIM(RTRIM(ISNULL(cp.cDescripcion, ''))) AS descripcion,
              cp.nMonto AS monto,
              cp.dFechaCreacion AS fechaRegistro,
              (
                SELECT STUFF((
                  SELECT DISTINCT ', ' + LTRIM(RTRIM(tc.cDescripcion))
                  FROM TCalendarioPagosDetalle cpd
                  INNER JOIN TConcepto tc ON tc.nIdConcepto = cpd.nIdConcepto
                  WHERE cpd.nIdCalendario = cp.nIdCalendario
                  FOR XML PATH(''), TYPE
                ).value('.', 'NVARCHAR(MAX)'), 1, 2, '')
              ) AS conceptos
            FROM TCalendarioPagos cp
            WHERE cp.nIdColegiado = @colId
              AND LTRIM(RTRIM(ISNULL(cp.cConsValorEstado, ''))) = '0'
              AND (
                cp.cDescripcion LIKE '%MULTA%'
                OR EXISTS (
                  SELECT 1
                  FROM TCalendarioPagosDetalle cpd
                  INNER JOIN TConcepto tc ON tc.nIdConcepto = cpd.nIdConcepto
                  WHERE cpd.nIdCalendario = cp.nIdCalendario
                    AND tc.cDescripcion LIKE '%MULTA%'
                )
              )
            ORDER BY cp.nIdCalendario DESC`,
            [{ name: 'colId', type: sql.Int, value: colegiadoIdNum }],
          ),
        ).catch(() => []),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 s.id, s.fecha_defuncion, s.causa_fallecimiento, s.observaciones
            FROM dbo.fam_solicitud_beneficio s
            INNER JOIN dbo.tipos_beneficio tb ON tb.id = s.tipo_beneficio_id
            WHERE s.colegiado_id IN (${colegiadoId}, ${`C-${colegiadoId}`}, ${cip})
              AND s.estado <> 'RECHAZADA'
              AND (
                tb.codigo = 'FALLECIMIENTO'
                OR tb.nombre LIKE N'%Fallecimiento%'
                OR s.fecha_defuncion IS NOT NULL
                OR s.acta_defuncion IS NOT NULL
              )
            ORDER BY s.created_at DESC`,
        ).catch(() => []),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 e.id, e.codigo, e.fecha_entrega, e.numero_vale, e.numero_padron,
              ISNULL(e.tipo_entrega, 'TITULAR') AS tipo_entrega,
              e.tercero_nombre_completo, e.tercero_dni, e.codigo_verificacion_tercero,
              u.nombre_completo AS entregado_por_nombre,
              l.nombre AS local_nombre,
              cb.nombre AS combo_nombre,
              COALESCE(
                cb.imagen_base64,
                (
                  SELECT TOP 1 cb2.imagen_base64
                  FROM dbo.distintivo_entrega_items di
                  INNER JOIN dbo.almacen_combo_componentes cc ON cc.producto_id = di.producto_id
                  INNER JOIN dbo.almacen_combos cb2 ON cb2.id = cc.combo_id
                  WHERE di.entrega_id = e.id AND cb2.imagen_base64 IS NOT NULL
                )
              ) AS combo_imagen_base64,
              ISNULL((
                SELECT nombre_item AS nombreItem, codigo_referencia AS codigoReferencia
                FROM dbo.distintivo_entrega_items
                WHERE entrega_id = e.id AND entregado = 1
                ORDER BY id ASC
                FOR JSON PATH
              ), '[]') AS items_json
            FROM dbo.distintivo_entregas e
            LEFT JOIN dbo.usuarios u ON u.id = e.entregado_por
            LEFT JOIN dbo.locales l ON l.id = e.local_id
            LEFT JOIN dbo.almacen_combos cb ON cb.id = e.combo_id
            WHERE e.campana_id = ${campana.id}
              AND e.colegiado_id = ${colegiadoId}
              AND e.estado = 'ENTREGADO'
            ORDER BY e.id DESC`,
        ),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 email_nuevo, celular_nuevo
            FROM dbo.colegiado_actualizaciones
            WHERE (colegiado_id = ${colegiadoId} OR cip = ${cip})
              AND estado_revision IN ('NO_REQUIERE', 'APROBADO')
            ORDER BY created_at DESC`,
        ).catch(() => []),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT
              c.id, c.codigo, c.nombre, c.activo,
              (
                SELECT p.nombre AS nombre, cc.cantidad AS cantidad
                FROM dbo.almacen_combo_componentes cc
                INNER JOIN dbo.almacen_productos p ON p.id = cc.producto_id
                WHERE cc.combo_id = c.id
                ORDER BY cc.id ASC
                FOR JSON PATH
              ) AS componentes_json
            FROM dbo.almacen_combos c
            WHERE c.codigo IN (${COMBO_1_CODIGO}, ${COMBO_2_CODIGO})`,
        ).catch(() => []),
      ]);

    // Contacto efectivo (TPersona prioritario, complemento con última actualización aprobada si falta)
    const emailRaw = String(col.EMAIL || '').trim() || String(actualizacionContactoRows?.[0]?.email_nuevo || '').trim();
    const celularRaw =
      String(col.CELULAR || '').trim() || String(actualizacionContactoRows?.[0]?.celular_nuevo || '').trim();

    const tipoCod = String(col.TIPO_ASOCIADO_COD || '').trim();
    const tipoDesc = String(col.TIPO_ASOCIADO_DESC || '').toUpperCase().trim();
    const esVitalicio = tipoCod === '2' || tipoDesc.includes('VITALIC');
    const esOrdinario = !esVitalicio && (tipoCod === '1' || tipoDesc.includes('ORDIN') || tipoCod === '');
    const tipoAsociado: 'ORDINARIO' | 'VITALICIO' | 'OTRO' = esVitalicio
      ? 'VITALICIO'
      : esOrdinario
        ? 'ORDINARIO'
        : 'OTRO';

    const estCod = String(col.ESTADO_COLEGIADO_COD || '').trim();
    const estDesc = String(col.ESTADO_COLEGIADO || 'Normal').trim();
    const estUpper = estDesc.toUpperCase();

    const fallecidoFam = fallecidoFamRows?.[0] || null;
    const esFallecido = estCod === '5' || estUpper.includes('FALLEC') || Boolean(fallecidoFam);
    const esTemporal = estCod === '2' || estUpper.includes('TEMPORAL');
    const esTransferido = estCod === '3' || estUpper.includes('TRANSF');
    const esSuspendido = estCod === '4' || estUpper.includes('SUSPEND');

    const fracc = fraccRows?.[0] || null;
    const tieneFraccionamientoVigente = Boolean(
      fracc && String(fracc.cConsValorEstado || '').trim() === '0',
    );
    const transf = transfRows?.[0] || null;
    const entregaPrevia = entregaPreviaRows?.[0] || null;

    const fechaUltPagoDate = col.FECHA_ULTIMO_PAGO ? new Date(col.FECHA_ULTIMO_PAGO) : null;
    const fechaUltPagoIso = this.formatDateIso(fechaUltPagoDate);
    const fechaHabIso = esVitalicio ? null : this.formatDateIso(col.FECHA_HABILITADO);
    const fechaIngIso = this.formatDateIso(col.FECHA_INGRESO);

    const alertas: AlertaRestriccionView[] = [];
    let condicionDetectada: string = tipoAsociado;
    let motivoBloqueo: string | null = null;
    let mesesAdeudados = 0;
    let montoAdeudado = 0;
    let derivarACaja = false;

    const pushBloqueo = (
      codigo: string,
      condicion: string,
      titulo: string,
      descripcion: string,
      datos?: Record<string, any>,
    ) => {
      alertas.push({ codigo, severidad: 'BLOQUEO', titulo, descripcion, datos });
      if (!motivoBloqueo) {
        condicionDetectada = condicion;
        motivoBloqueo = descripcion;
      }
    };

    // 1. Entrega previa ya realizada
    const entregaPreviaItems: Array<{ nombreItem?: string; codigoReferencia?: string | null }> =
      entregaPrevia ? this.parseJsonSafe(entregaPrevia.items_json, []) : [];
    const entregaPreviaItemsResumen =
      entregaPreviaItems
        .map((it) =>
          it.codigoReferencia ? `${it.nombreItem} (${it.codigoReferencia})` : it.nombreItem,
        )
        .filter(Boolean)
        .join(', ') || null;

    if (entregaPrevia) {
      const fecEnt = new Date(entregaPrevia.fecha_entrega).toLocaleString('es-PE', {
        timeZone: 'America/Lima',
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const localTexto = entregaPrevia.local_nombre ? ` en la sede ${entregaPrevia.local_nombre}` : '';
      const esTerceroPrevio = String(entregaPrevia.tipo_entrega || 'TITULAR') === 'TERCERO';
      const receptorTexto = esTerceroPrevio
        ? ` Recibido por TERCERO con Carta Poder: ${entregaPrevia.tercero_nombre_completo || '-'} (DNI ${entregaPrevia.tercero_dni || '-'})`
        : ' Recibido por el TITULAR';
      pushBloqueo(
        'YA_ENTREGADO',
        'YA_ENTREGADO',
        'El distintivo ya se entregó al colegiado',
        `El distintivo ya se entregó al colegiado (${entregaPrevia.codigo}) el ${fecEnt}${localTexto} por ${entregaPrevia.entregado_por_nombre || 'Usuario del sistema'}.${receptorTexto}. No se permiten entregas duplicadas.`,
        {
          codigoEntrega: entregaPrevia.codigo,
          fechaEntrega: fecEnt,
          entregadoPor: entregaPrevia.entregado_por_nombre || null,
          localNombre: entregaPrevia.local_nombre || null,
          numeroVale: entregaPrevia.numero_vale || null,
          numeroPadron: entregaPrevia.numero_padron || null,
          itemsResumen: entregaPreviaItemsResumen,
          tipoEntrega: esTerceroPrevio ? 'TERCERO' : 'TITULAR',
          terceroNombreCompleto: entregaPrevia.tercero_nombre_completo || null,
          terceroDni: entregaPrevia.tercero_dni || null,
        },
      );
    }

    // 2. Fallecido (bloqueo absoluto)
    const fechaDefuncionEfectiva =
      this.formatDateIso(fallecidoFam?.fecha_defuncion) ||
      this.formatDateIso(col.FECHA_FALLECIMIENTO);
    if (esFallecido) {
      const fuente = estCod === '5' ? 'Padrón CIP' : 'Expediente FAM';
      pushBloqueo(
        'FALLECIDO',
        'FALLECIDO',
        'Colegiado FALLECIDO — Entrega prohibida',
        `El colegiado figura como FALLECIDO. No puede recibir el distintivo institucional.`,
        {
          fuente,
          estadoPadron: estDesc,
          observacionPadron: col.OBSERVACION_PADRON || null,
          fechaDefuncion: fechaDefuncionEfectiva,
          causaFallecimiento: fallecidoFam?.causa_fallecimiento || null,
        },
      );
    }

    // 3. Suspendido (bloqueo absoluto, validado primero junto con Fallecido)
    if (esSuspendido) {
      pushBloqueo(
        'SUSPENDIDO',
        'SUSPENDIDO',
        'Colegiado SUSPENDIDO — Entrega bloqueada',
        'El colegiado figura en estado SUSPENDIDO en el padrón institucional. No puede recibir el distintivo.',
        {
          estadoPadron: estDesc,
          observacionPadron: col.OBSERVACION_PADRON || null,
        },
      );
    }

    // 4. Transferido: distinguir si salió del CD Cusco (BLOQUEO) o si fue asignado/transferido HACIA Cusco (INFO)
    const codOrigenTrf = String(transf?.cCodUbigeoDepartOrigen || '').trim();
    const codDestinoTrf = String(transf?.cCodUbigeoDepartDestino || '').trim();
    const depOrigenTrf = String(transf?.DEPART_ORIGEN || '').trim();
    const depDestinoTrf = String(transf?.DEPART_DESTINO || '').trim();
    const fechaSolTrf = this.formatDateIso(transf?.dFechaSolicitudTransferencia);
    const fechaRegTrf = this.formatDateIso(transf?.dFechaRegistroTransferencia);
    const asignadoACusco = Boolean(
      transf &&
        (codDestinoTrf === '07' || depDestinoTrf.toUpperCase() === 'CUSCO') &&
        !esTransferido,
    );
    const transferidoFueraDeCusco = Boolean(
      esTransferido ||
        (transf &&
          (codOrigenTrf === '07' || depOrigenTrf.toUpperCase() === 'CUSCO') &&
          codDestinoTrf !== '07' &&
          depDestinoTrf.toUpperCase() !== 'CUSCO'),
    );

    if (transferidoFueraDeCusco) {
      const rutaTrf =
        depOrigenTrf || depDestinoTrf
          ? ` (${depOrigenTrf || 'CUSCO'} → ${depDestinoTrf || 'Otro CD'})`
          : '';
      const fechasTrf = [
        fechaSolTrf ? `solicitud: ${fechaSolTrf}` : null,
        fechaRegTrf ? `registro: ${fechaRegTrf}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      pushBloqueo(
        'TRANSFERIDO',
        'TRANSFERIDO',
        'Colegiado TRANSFERIDO fuera del CD Cusco — Entrega bloqueada',
        `El colegiado registra estado TRANSFERIDO${rutaTrf}${fechasTrf ? ` (${fechasTrf})` : ''}. Ya no pertenece al CD Cusco y no está habilitado para recibir el distintivo en esta sede.`,
        {
          estadoPadron: estDesc,
          asignadoACusco: false,
          expediente: transf?.cNroExpedienteSolicitudTransferencia || null,
          departamentoOrigen: depOrigenTrf || null,
          departamentoDestino: depDestinoTrf || null,
          fechaSolicitud: fechaSolTrf,
          fechaRegistro: fechaRegTrf,
          observacionPadron: col.OBSERVACION_PADRON || null,
        },
      );
    } else if (asignadoACusco) {
      const fechaTransfCorte = fechaRegTrf || fechaSolTrf;
      if (fechaTransfCorte && fechaTransfCorte > FECHA_FIN_COMBO_2) {
        pushBloqueo(
          'TRANSFERIDO_FUERA_CORTE',
          'TRANSFERIDO_FUERA_CORTE',
          'Transferencia al CD Cusco posterior al corte de campaña — Entrega bloqueada',
          `El colegiado se transfirió desde ${depOrigenTrf || 'otro Consejo'} hacia CUSCO con fecha ${fechaTransfCorte} (posterior al 30/11/2026). Solo participan transferidos asignados hasta el 30/11/2026.`,
          {
            asignadoACusco: true,
            expediente: transf?.cNroExpedienteSolicitudTransferencia || null,
            departamentoOrigen: depOrigenTrf || null,
            departamentoDestino: depDestinoTrf || 'CUSCO',
            fechaSolicitud: fechaSolTrf,
            fechaRegistro: fechaRegTrf,
            fechaLimiteCampana: FECHA_FIN_COMBO_2,
          },
        );
      } else {
        alertas.push({
          codigo: 'TRANSFERIDO_A_CUSCO',
          severidad: 'INFO',
          titulo: 'Colegiado Transferido al CD Cusco (Asignado a nuestro colegio)',
          descripcion: `El colegiado fue transferido desde ${depOrigenTrf || 'otro Consejo'} hacia CUSCO (Exp. ${transf?.cNroExpedienteSolicitudTransferencia || '-'}, solicitud: ${fechaSolTrf || '-'}, registro: ${fechaRegTrf || '-'}). Pertenece al CD Cusco.`,
          datos: {
            asignadoACusco: true,
            expediente: transf?.cNroExpedienteSolicitudTransferencia || null,
            departamentoOrigen: depOrigenTrf || null,
            departamentoDestino: depDestinoTrf || 'CUSCO',
            fechaSolicitud: fechaSolTrf,
            fechaRegistro: fechaRegTrf,
          },
        });
      }
    }

    // 3b. Alerta informativa (no bloqueante): cambio de sede / circunscripción con fecha 2026 en observaciones
    const cambioSede2026 = this.detectarCambioSede2026(col.OBSERVACION_PADRON);
    if (cambioSede2026.detectado) {
      alertas.push({
        codigo: 'CAMBIO_SEDE_2026',
        severidad: 'INFO',
        titulo: 'Observación de Padrón: Cambio de sede registrado en 2026',
        descripcion: `Se detectó en las observaciones del padrón un cambio de sede / circunscripción territorial con fecha 2026 (${cambioSede2026.fechas2026.join(', ')}): "${cambioSede2026.lineasCoincidentes.join(' | ')}".`,
        datos: {
          fechasDetectadas: cambioSede2026.fechas2026,
          detalleObservacion: cambioSede2026.lineasCoincidentes.join(' | '),
          observacionPadron: col.OBSERVACION_PADRON || null,
        },
      });
    }

    // 5. Temporal: verificar pago anual (S/ 4,000.00 anuales). Si no pagó o venció -> BLOQUEO (ya no está en el colegio).
    if (esTemporal) {
      const habilitadoTemporal = this.toBool(col.HABILITADO);
      const temporalPagoVigente = Boolean(
        habilitadoTemporal &&
          fechaHabIso !== null &&
          fechaHabIso >= campana.fechaCorteOrdinario,
      );

      if (!temporalPagoVigente) {
        pushBloqueo(
          'TEMPORAL',
          'TEMPORAL',
          'Colegiado TEMPORAL sin pago vigente — Ya no está activo en el colegio',
          `El colegiado figura con condición TEMPORAL (cuota anual referencial S/ 4,000.00), pero no registra pago anual vigente o su habilitación venció (${fechaHabIso ? `habilitado hasta ${fechaHabIso}` : 'sin fecha de habilitación'}, último pago: ${fechaUltPagoIso || 'Ninguno'}). Ya no se encuentra activo en el colegio.`,
          {
            estadoPadron: estDesc,
            habilitado: habilitadoTemporal,
            pagoVigente: false,
            cuotaAnualRef: 4000,
            fechaUltimoPago: fechaUltPagoIso,
            fechaHabilitado: fechaHabIso,
            observacionPadron: col.OBSERVACION_PADRON || null,
          },
        );
      } else {
        alertas.push({
          codigo: 'TEMPORAL_PAGO_VIGENTE',
          severidad: 'INFO',
          titulo: 'Colegiado TEMPORAL con pago anual vigente (S/ 4,000.00) — Verificar para elección',
          descripcion: `El colegiado figura como TEMPORAL con habilitación vigente hasta ${fechaHabIso} (último pago: ${fechaUltPagoIso || '-'}). Régimen especial de pago anual de S/ 4,000.00. Verifique los datos antes de decidir la entrega.`,
          datos: {
            estadoPadron: estDesc,
            habilitado: habilitadoTemporal,
            pagoVigente: true,
            cuotaAnualRef: 4000,
            fechaUltimoPago: fechaUltPagoIso,
            fechaHabilitado: fechaHabIso,
            observacionPadron: col.OBSERVACION_PADRON || null,
          },
        });
      }
    }

    // 6. Fraccionamiento vigente (bloquea entrega salvo Vitalicios, quienes siempre reciben en físico)
    if (tieneFraccionamientoVigente && !esVitalicio) {
      const deudaAportes = this.toNum(fracc.nDeudaAportes, 0);
      const deudaMultas = this.toNum(fracc.nDeudaMultas, 0);
      const totalDeudaFracc = Number((deudaAportes + deudaMultas).toFixed(2));
      if (totalDeudaFracc > 0) {
        montoAdeudado = totalDeudaFracc;
      }
      pushBloqueo(
        'FRACCIONAMIENTO',
        'FRACCIONAMIENTO',
        'Colegiado con FRACCIONAMIENTO VIGENTE — Entrega bloqueada',
        `Registra convenio de fraccionamiento vigente (#${fracc.nIdFraccionamiento}): ${fracc.nNroCuotasPagadas}/${fracc.nNroCuotas} cuotas pagadas. Deuda aportes: S/ ${deudaAportes.toFixed(2)}, multas: S/ ${deudaMultas.toFixed(2)}. Total que debe: S/ ${totalDeudaFracc.toFixed(2)}. Debe regularizar en Caja/Tesorería.`,
        {
          idFraccionamiento: fracc.nIdFraccionamiento,
          estado: fracc.ESTADO_DESC || 'VIGENTE',
          nroCuotas: this.toNum(fracc.nNroCuotas),
          cuotasPagadas: this.toNum(fracc.nNroCuotasPagadas),
          deudaAportes,
          deudaMultas,
          totalDeuda: totalDeudaFracc,
          mesInicialDeuda: fracc.cMesInicialDeuda || null,
          fechaFraccionamiento: this.formatDateIso(fracc.dFechaFraccionamiento),
          observacion: fracc.cObservacion || null,
        },
      );
      derivarACaja = true;
    } else if (tieneFraccionamientoVigente && esVitalicio) {
      alertas.push({
        codigo: 'VITALICIO_FRACCIONAMIENTO_INFO',
        severidad: 'INFO',
        titulo: 'Vitalicio con fraccionamiento registrado — Entrega permitida',
        descripcion: `El colegiado es VITALICIO y registra un fraccionamiento (#${fracc.nIdFraccionamiento}); por su condición vitalicia está autorizado para recibir el distintivo con firma física.`,
      });
    }

    // 6b. Multas pendientes en TCalendarioPagos (bloquea entrega salvo Vitalicios)
    const multasPendientes = Array.isArray(multasRows) ? multasRows : [];
    if (multasPendientes.length > 0 && !esVitalicio) {
      const totalMultas = Number(
        multasPendientes.reduce((acc, m) => acc + this.toNum(m.monto, 0), 0).toFixed(2),
      );
      montoAdeudado = Number((montoAdeudado + totalMultas).toFixed(2));
      derivarACaja = true;
      const multasDetalleLista = multasPendientes.map((m) => {
        const descBase = String(m.descripcion || '').trim();
        const conceptos = String(m.conceptos || '').trim();
        const descripcionFinal =
          descBase && conceptos && descBase.toUpperCase() !== conceptos.toUpperCase()
            ? `${descBase} (${conceptos})`
            : descBase || conceptos || 'Multa';
        return {
          id: m.id ?? m.nIdCalendario ?? null,
          descripcion: descripcionFinal,
          monto: Number(this.toNum(m.monto, 0).toFixed(2)),
          fechaRegistro: this.formatDateIso(m.fechaRegistro),
        };
      });
      const detalleMultas = multasDetalleLista
        .slice(0, 5)
        .map((m) => `${m.descripcion} (S/ ${m.monto.toFixed(2)})`)
        .join(', ');
      const habilidadAlDia =
        !esTemporal && fechaUltPagoIso !== null && fechaUltPagoIso >= campana.fechaCorteOrdinario;
      pushBloqueo(
        'MULTA_PENDIENTE',
        'MULTA_PENDIENTE',
        'Colegiado con MULTAS PENDIENTES — Entrega bloqueada',
        `${habilidadAlDia ? 'Sus pagos de habilidad están al día, pero registra' : 'Registra'} ${multasPendientes.length} multa(s) pendiente(s) de pago por un total de S/ ${totalMultas.toFixed(2)} (${detalleMultas}). Debe regularizar en el módulo de Caja.`,
        {
          cantidadMultas: multasPendientes.length,
          totalMultas,
          detalle: detalleMultas,
          multas: multasDetalleLista,
        },
      );
    }

    // 7. Regla de pago para ORDINARIOS: dFechaUltimoPago >= 2026-11-01 (no aplica a Vitalicios ni Temporales)
    if (!esVitalicio && !esTemporal) {
      const cumpleCorte =
        fechaUltPagoIso !== null && fechaUltPagoIso >= campana.fechaCorteOrdinario;

      if (!cumpleCorte) {
        mesesAdeudados = this.calcularMesesAdeudadosHastaCorte(
          fechaUltPagoDate,
          campana.fechaCorteDate,
        );
        const deudaOrdinaria = Number((mesesAdeudados * campana.cuotaMensualRef).toFixed(2));
        montoAdeudado = tieneFraccionamientoVigente
          ? Number((montoAdeudado + deudaOrdinaria).toFixed(2))
          : deudaOrdinaria;
        derivarACaja = true;
        pushBloqueo(
          'DEUDA_ORDINARIO',
          'CON DEUDA',
          'Ordinario con pagos pendientes hasta Noviembre 2026 — Entrega bloqueada',
          `Último pago registrado: ${fechaUltPagoIso || 'Sin pagos registrados'}. Se requiere estar pagado hasta ${campana.fechaCorteOrdinario} (Noviembre 2026). Adeuda ${mesesAdeudados} cuota(s) mensual(es) estimada(s) por S/ ${deudaOrdinaria.toFixed(2)} (S/ ${campana.cuotaMensualRef.toFixed(2)}/mes). Para pagar o regularizar, el colegiado debe acercarse al módulo de Caja.`,
          {
            fechaUltimoPago: fechaUltPagoIso,
            fechaCorteRequerida: campana.fechaCorteOrdinario,
            mesesAdeudados,
            cuotaMensual: campana.cuotaMensualRef,
            montoAdeudado: deudaOrdinaria,
            indicacionCaja: 'Derivar al módulo de Caja para realizar el pago o regularización.',
          },
        );
      }
    }

    // 8. Contacto: si falta correo y/o celular, se emite alerta informativa pero NO bloquea el guardado
    const emailValido = EMAIL_REGEX.test(emailRaw);
    const celNormalizado = this.normalizarCelularPeru(celularRaw);
    if (!emailValido && !celNormalizado) {
      alertas.push({
        codigo: 'CONTACTO_INCOMPLETO',
        severidad: 'INFO',
        titulo: 'Sin correo electrónico ni número de celular válido registrado',
        descripcion:
          'El colegiado no registra correo electrónico ni celular válido en su ficha. Se permitirá guardar la entrega, pero no se enviarán notificaciones.',
        datos: {
          emailRegistrado: emailRaw || null,
          celularRegistrado: celularRaw || null,
        },
      });
    } else {
      if (!emailValido) {
        alertas.push({
          codigo: 'CORREO_NO_REGISTRADO',
          severidad: 'INFO',
          titulo: 'Sin correo electrónico válido registrado',
          descripcion:
            'El colegiado no registra un correo electrónico válido. Se podrá guardar la entrega en la base de datos, pero no se enviará la constancia por correo.',
          datos: { emailRegistrado: emailRaw || null },
        });
      }
      if (!celNormalizado) {
        alertas.push({
          codigo: esVitalicio ? 'VITALICIO_SIN_CELULAR' : 'CELULAR_NO_REGISTRADO',
          severidad: 'INFO',
          titulo: esVitalicio
            ? 'Vitalicio sin celular válido registrado — Entrega permitida'
            : 'Sin número de celular válido registrado — Entrega permitida',
          descripcion: esVitalicio
            ? 'El colegiado VITALICIO no registra un número de celular válido en su ficha. Igual puede proceder con la entrega (firma física en padrón).'
            : 'El colegiado no registra un número de celular válido en su ficha. Se permitirá guardar la entrega, pero no se enviará constancia por WhatsApp.',
          datos: {
            emailRegistrado: emailRaw || null,
            celularRegistrado: celularRaw || null,
          },
        });
      }
    }

    // 9. Regla automática de Combo según Fecha de Incorporación al CIP:
    //    - Hasta 31/12/2025 -> COMBO-000001 (Combo 1)
    //    - 01/01/2026 al 30/11/2026 -> COMBO-000002 (Combo 2 — incluye Mochila)
    //    - Desde 01/12/2026 en adelante o sin fecha -> Bloqueado
    let comboAsignado: ComboAsignadoDistintivoView | null = null;
    const fmtFechaPe = (iso: string) => {
      const [y, m, d] = iso.split('-');
      return y && m && d ? `${d}/${m}/${y}` : iso;
    };
    const parseComponentesCombo = (rawJson: any): string[] => {
      const arr = this.parseJsonSafe(rawJson, []) as any[];
      if (!Array.isArray(arr)) return [];
      return arr
        .map((c) => {
          const cant = this.toNum(c.cantidad, 1);
          const nom = String(c.nombre || '').trim();
          return nom ? (cant !== 1 ? `${cant}× ${nom}` : nom) : '';
        })
        .filter(Boolean);
    };
    const combosLista = Array.isArray(combosReglaRows) ? combosReglaRows : [];
    const combo1Row = combosLista.find(
      (c) => String(c.codigo || '').trim().toUpperCase() === COMBO_1_CODIGO,
    );
    const combo2Row = combosLista.find(
      (c) => String(c.codigo || '').trim().toUpperCase() === COMBO_2_CODIGO,
    );

    if (!fechaIngIso) {
      pushBloqueo(
        'SIN_FECHA_INCORPORACION',
        'SIN_FECHA_INCORPORACION',
        'Sin fecha de incorporación registrada — Entrega bloqueada',
        'El colegiado no cuenta con fecha de incorporación al CIP registrada en el padrón. No es posible determinar automáticamente el combo correspondiente (Combo 1 o Combo 2).',
      );
    } else if (fechaIngIso <= FECHA_LIMITE_COMBO_1) {
      if (!combo1Row || !this.toBool(combo1Row.activo)) {
        pushBloqueo(
          'COMBO_NO_DISPONIBLE',
          'COMBO_NO_DISPONIBLE',
          `Combo 1 (${COMBO_1_CODIGO}) no disponible`,
          `Por fecha de incorporación (${fmtFechaPe(fechaIngIso)}, hasta el 31/12/2025) corresponde ${COMBO_1_CODIGO}, pero dicho combo no está activo en Almacén.`,
          { fechaIncorporacion: fechaIngIso, comboCodigoEsperado: COMBO_1_CODIGO },
        );
      } else {
        const componentes = parseComponentesCombo(combo1Row.componentes_json);
        comboAsignado = {
          id: this.toNum(combo1Row.id),
          codigo: String(combo1Row.codigo),
          nombre: String(combo1Row.nombre),
          regla: 'COMBO_1_HASTA_2025',
          descripcionRegla: 'Incorporados hasta el 31 de diciembre de 2025',
          fechaIncorporacion: fechaIngIso,
          componentes,
        };
      }
    } else if (fechaIngIso >= FECHA_INICIO_COMBO_2 && fechaIngIso <= FECHA_FIN_COMBO_2) {
      if (!combo2Row || !this.toBool(combo2Row.activo)) {
        pushBloqueo(
          'COMBO_NO_DISPONIBLE',
          'COMBO_NO_DISPONIBLE',
          `Combo 2 (${COMBO_2_CODIGO}) no disponible`,
          `Por fecha de incorporación (${fmtFechaPe(fechaIngIso)}, enero a noviembre 2026) corresponde ${COMBO_2_CODIGO} (con Mochila), pero dicho combo no está activo en Almacén.`,
          { fechaIncorporacion: fechaIngIso, comboCodigoEsperado: COMBO_2_CODIGO },
        );
      } else {
        const componentes = parseComponentesCombo(combo2Row.componentes_json);
        comboAsignado = {
          id: this.toNum(combo2Row.id),
          codigo: String(combo2Row.codigo),
          nombre: String(combo2Row.nombre),
          regla: 'COMBO_2_2026_ENE_NOV',
          descripcionRegla: 'Incorporados durante 2026 (enero a noviembre 2026) — incluye Mochila',
          fechaIncorporacion: fechaIngIso,
          componentes,
        };
      }
    } else {
      pushBloqueo(
        'FUERA_RANGO_INCORPORACION',
        'FUERA_RANGO_INCORPORACION',
        'Incorporación fuera del rango de campaña — Entrega bloqueada',
        `El colegiado fue incorporado el ${fmtFechaPe(fechaIngIso)} (posterior al 30/11/2026). Solo participan colegiados incorporados hasta noviembre de 2026.`,
        {
          fechaIncorporacion: fechaIngIso,
          fechaLimiteCampana: FECHA_FIN_COMBO_2,
        },
      );
    }

    const elegible = alertas.every((a) => a.severidad !== 'BLOQUEO');
    const estadoValidacion: 'ELEGIBLE' | 'BLOQUEADO' = elegible ? 'ELEGIBLE' : 'BLOQUEADO';

    const casosEspeciales = {
      fallecido: {
        activo: esFallecido,
        fuente: esFallecido ? (estCod === '5' ? 'Padrón CIP' : 'FAM') : null,
        observaciones: fallecidoFam?.observaciones || (esFallecido ? col.OBSERVACION_PADRON || null : null),
        fechaDefuncion: fechaDefuncionEfectiva,
      },
      transferido: {
        activo: esTransferido,
        expediente: transf?.cNroExpedienteSolicitudTransferencia || null,
        departamentoOrigen: transf?.DEPART_ORIGEN || null,
        departamentoDestino: transf?.DEPART_DESTINO || null,
        fechaSolicitud: this.formatDateIso(transf?.dFechaSolicitudTransferencia),
        fechaRegistro: this.formatDateIso(transf?.dFechaRegistroTransferencia),
        habilitado: transf ? this.toBool(transf.bHabilitado) : null,
      },
      fraccionamiento: {
        activo: tieneFraccionamientoVigente,
        idFraccionamiento: fracc ? this.toNum(fracc.nIdFraccionamiento) : null,
        estado: fracc ? String(fracc.ESTADO_DESC || fracc.cConsValorEstado || '') : null,
        nroCuotas: fracc ? this.toNum(fracc.nNroCuotas) : 0,
        cuotasPagadas: fracc ? this.toNum(fracc.nNroCuotasPagadas) : 0,
        deudaAportes: fracc ? this.toNum(fracc.nDeudaAportes) : 0,
        deudaMultas: fracc ? this.toNum(fracc.nDeudaMultas) : 0,
        mesInicialDeuda: fracc?.cMesInicialDeuda || null,
        fechaFraccionamiento: this.formatDateIso(fracc?.dFechaFraccionamiento),
        proximaFechaPago: this.formatDateIso(fracc?.proximaFechaPago),
        proximoMontoPago:
          fracc?.proximoMontoPago !== null && fracc?.proximoMontoPago !== undefined
            ? this.toNum(fracc.proximoMontoPago)
            : null,
        observacion: fracc?.cObservacion || null,
      },
      temporal: {
        activo: esTemporal,
        detalle: esTemporal ? col.OBSERVACION_PADRON || 'Estado Temporal en padrón' : null,
      },
      suspendido: {
        activo: esSuspendido,
        detalle: esSuspendido ? col.OBSERVACION_PADRON || 'Estado Suspendido en padrón' : null,
      },
      entregaPrevia: {
        existe: Boolean(entregaPrevia),
        entregaId: entregaPrevia ? this.toNum(entregaPrevia.id) : null,
        codigo: entregaPrevia ? String(entregaPrevia.codigo) : null,
        fechaEntrega: entregaPrevia ? this.toLimaIso(entregaPrevia.fecha_entrega) : null,
        entregadoPorNombre: entregaPrevia?.entregado_por_nombre || null,
        localNombre: entregaPrevia?.local_nombre || null,
        numeroVale: entregaPrevia?.numero_vale || null,
        numeroPadron: entregaPrevia?.numero_padron || null,
        comboNombre: entregaPrevia?.combo_nombre || null,
        comboImagenBase64: entregaPrevia?.combo_imagen_base64
          ? String(entregaPrevia.combo_imagen_base64)
          : null,
        itemsResumen: entregaPreviaItemsResumen || entregaPrevia?.combo_nombre || null,
        tipoEntrega: (entregaPrevia
          ? String(entregaPrevia.tipo_entrega || 'TITULAR') === 'TERCERO'
            ? 'TERCERO'
            : 'TITULAR'
          : null) as 'TITULAR' | 'TERCERO' | null,
        terceroNombreCompleto: entregaPrevia?.tercero_nombre_completo || null,
        terceroDni: entregaPrevia?.tercero_dni || null,
        codigoVerificacionTercero: entregaPrevia?.codigo_verificacion_tercero || null,
      },
    };

    const detalleJson = JSON.stringify({
      alertas,
      casosEspeciales,
      derivarACaja,
      comboAsignado,
      fechaIngreso: fechaIngIso,
    });

    const inserted = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`INSERT INTO dbo.distintivo_validaciones (
          campana_id, colegiado_id, dni, cip, nombre_completo, capitulo,
          email_registrado, celular_registrado, tipo_asociado, condicion_detectada,
          elegible, estado_validacion, fecha_ultimo_pago, fecha_habilitado,
          meses_adeudados, monto_adeudado, motivo_bloqueo, detalle_validacion_json,
          validado_por, ip_address
        )
        OUTPUT INSERTED.id
        VALUES (
          ${campana.id}, ${colegiadoId}, ${dni || 'SIN_DNI'}, ${cip}, ${nombreCompleto}, ${col.CAPITULO || null},
          ${emailRaw || null}, ${celularRaw || null}, ${tipoAsociado}, ${condicionDetectada},
          ${elegible ? 1 : 0}, ${estadoValidacion},
          ${fechaUltPagoIso ? Prisma.sql`${fechaUltPagoIso}` : Prisma.sql`NULL`},
          ${fechaHabIso ? Prisma.sql`${fechaHabIso}` : Prisma.sql`NULL`},
          ${mesesAdeudados}, ${montoAdeudado}, ${motivoBloqueo}, ${detalleJson},
          TRY_CONVERT(INT, ${userId || null}), ${ipAddress?.slice(0, 45) || null}
        )`,
    );

    const validacionId = this.toNum(inserted?.[0]?.id);

    const tieneDeudaDetalle =
      !elegible &&
      (mesesAdeudados > 0 ||
        montoAdeudado > 0 ||
        condicionDetectada === 'DEUDA_ORDINARIO' ||
        condicionDetectada === 'FRACCIONAMIENTO');

    const enlacePdfDeuda = this.construirEnlacePdfDeuda(validacionId, colegiadoId, originHeader);

    // Mensaje rápido WhatsApp para validación/restricción (siempre incluye enlace al PDF completo)
    const mensajeWhatsapp = this.construirMensajeWhatsappValidacion({
      elegible,
      nombreCompleto,
      cip,
      dni,
      condicionDetectada,
      motivoBloqueo,
      tieneDeudaDetalle,
      mesesAdeudados,
      montoAdeudado,
      derivarACaja,
      enlacePdfDeuda,
      comboAsignado,
    });

    const waRapido = this.construirWhatsappUrl(celularRaw, mensajeWhatsapp);

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'distintivo_validacion',
      entityId: String(validacionId),
      changes: {
        subAction: elegible ? 'VALIDACION_ELEGIBLE' : 'INTENTO_BLOQUEADO',
        cip,
        dni,
        tipoAsociado,
        condicionDetectada,
        elegible,
        mesesAdeudados,
        montoAdeudado,
        motivoBloqueo,
        fechaIngreso: fechaIngIso,
        comboAsignadoCodigo: comboAsignado?.codigo || null,
      },
      ipAddress,
      userAgent,
    });

    return {
      validacionId,
      campana: {
        id: campana.id,
        codigo: campana.codigo,
        nombre: campana.nombre,
        fechaCorteOrdinario: campana.fechaCorteOrdinario,
        cuotaMensualRef: campana.cuotaMensualRef,
      },
      colegiado: {
        colegiadoId,
        cip,
        dni,
        nombres: String(col.NOMBRES || ''),
        apellidoPaterno: String(col.APELLIDO_PATERNO || ''),
        apellidoMaterno: String(col.APELLIDO_MATERNO || ''),
        nombreCompleto,
        capitulo: String(col.CAPITULO || ''),
        tipoAsociadoCodigo: tipoCod,
        tipoAsociado,
        estadoColegiadoCodigo: estCod,
        estadoColegiado: estDesc,
        habilitado: this.toBool(col.HABILITADO),
        fechaUltimoPago: fechaUltPagoIso,
        fechaHabilitado: fechaHabIso,
        fechaIngreso: fechaIngIso,
        observacionPadron: col.OBSERVACION_PADRON || null,
        email: emailRaw,
        celular: celularRaw,
        direccion: String(col.DIRECCION || ''),
      },
      elegible,
      estadoValidacion,
      condicionDetectada,
      motivoBloqueo,
      mesesAdeudados,
      montoAdeudado,
      derivarACaja,
      comboAsignado,
      alertas,
      casosEspeciales,
      whatsappRapido: {
        celularNormalizado: waRapido.celularNormalizado,
        mensaje: mensajeWhatsapp,
        url: waRapido.url,
      },
      enlacePdfDeuda,
      autorizacionTerceroPrevia: await this.obtenerAutorizacionTerceroPrevia(
        colegiadoId,
        originHeader,
      ),
    };
  }

  async registrarEnvioWhatsappValidacion(
    dto: RegistrarWhatsappValidacionDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
    originHeader?: string,
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, colegiado_id, cip, dni, nombre_completo, celular_registrado,
          condicion_detectada, motivo_bloqueo, meses_adeudados, monto_adeudado, elegible
        FROM dbo.distintivo_validaciones
        WHERE id = ${dto.validacionId}`,
    );
    const val = rows?.[0];
    if (!val) {
      throw new NotFoundException('La validación indicada no existe.');
    }

    const celular = dto.celularDestino?.trim() || val.celular_registrado;
    const esElegible = this.toBool(val.elegible);
    const monto = Number(val.monto_adeudado || 0);
    const meses = this.toNum(val.meses_adeudados, 0);
    const tieneDeuda =
      !esElegible &&
      (meses > 0 ||
        monto > 0 ||
        val.condicion_detectada === 'DEUDA_ORDINARIO' ||
        val.condicion_detectada === 'FRACCIONAMIENTO');

    const enlacePdfDeuda = this.construirEnlacePdfDeuda(
      this.toNum(val.id),
      String(val.colegiado_id),
      originHeader,
    );

    const mensaje = this.construirMensajeWhatsappValidacion({
      elegible: esElegible,
      nombreCompleto: String(val.nombre_completo || ''),
      cip: String(val.cip || ''),
      dni: String(val.dni || ''),
      condicionDetectada: String(val.condicion_detectada || ''),
      motivoBloqueo: val.motivo_bloqueo ? String(val.motivo_bloqueo) : null,
      tieneDeudaDetalle: tieneDeuda,
      mesesAdeudados: meses,
      montoAdeudado: monto,
      derivarACaja: tieneDeuda,
      enlacePdfDeuda,
    });

    const wa = this.construirWhatsappUrl(celular, mensaje);
    if (!wa.url || !wa.celularNormalizado) {
      throw new BadRequestException('Ingrese un número de celular válido para abrir WhatsApp Web.');
    }

    await this.prisma.$executeRaw(
      Prisma.sql`INSERT INTO dbo.distintivo_notificaciones (
          validacion_id, canal, tipo_evento, destinatario, mensaje_resumen, whatsapp_url,
          estado, intentos, enviado_at, enviado_por
        )
        VALUES (
          ${dto.validacionId}, 'WHATSAPP', 'ALERTA_VALIDACION', ${wa.celularNormalizado},
          ${mensaje.slice(0, 1000)}, ${wa.url.slice(0, 2000)},
          'ENVIADO', 1, GETDATE(), TRY_CONVERT(INT, ${userId || null})
        )`,
    );

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'distintivo_notificacion',
      entityId: String(dto.validacionId),
      changes: {
        subAction: 'WHATSAPP_ALERTA_VALIDACION',
        destinatario: wa.celularNormalizado,
        condicion: val.condicion_detectada,
      },
      ipAddress,
      userAgent,
    });

    return { whatsappUrl: wa.url, destinatario: wa.celularNormalizado };
  }

  private detectarIpLanLocal(): string | null {
    const interfaces = os.networkInterfaces();
    const candidatas: { ip: string; prioridad: number }[] = [];

    for (const [nombre, list] of Object.entries(interfaces)) {
      if (!list) continue;
      const nombreLower = nombre.toLowerCase();
      // Descartar adaptadores virtuales comunes (VirtualBox, Hyper-V, WSL, Docker, Loopback)
      const esVirtual =
        nombreLower.includes('virtual') ||
        nombreLower.includes('vbox') ||
        nombreLower.includes('vmware') ||
        nombreLower.includes('docker') ||
        nombreLower.includes('vethernet') ||
        nombreLower.includes('wsl');

      for (const iface of list) {
        if (iface.family !== 'IPv4' || iface.internal) continue;
        const ip = iface.address;
        if (ip.startsWith('127.') || ip.startsWith('169.254.')) continue;
        // 192.168.56.x suele ser VirtualBox Host-Only
        const esHostOnly = ip.startsWith('192.168.56.');
        const prioridad = esVirtual || esHostOnly ? 2 : 1;
        candidatas.push({ ip, prioridad });
      }
    }

    candidatas.sort((a, b) => a.prioridad - b.prioridad);
    return candidatas[0]?.ip || null;
  }

  private construirMensajeWhatsappValidacion(params: {
    elegible: boolean;
    nombreCompleto: string;
    cip: string;
    dni: string;
    condicionDetectada: string;
    motivoBloqueo: string | null;
    tieneDeudaDetalle: boolean;
    mesesAdeudados: number;
    montoAdeudado: number;
    derivarACaja: boolean;
    enlacePdfDeuda: string;
    comboAsignado?: { nombre: string; codigo: string } | null;
  }): string {
    const {
      elegible,
      nombreCompleto,
      cip,
      dni,
      condicionDetectada,
      motivoBloqueo,
      tieneDeudaDetalle,
      mesesAdeudados,
      montoAdeudado,
      derivarACaja,
      enlacePdfDeuda,
      comboAsignado,
    } = params;

    if (elegible) {
      return `Estimado(a) ${nombreCompleto} (CIP ${cip}), su validación para recibir el distintivo institucional del CIP Cusco resultó APROBADA${
        comboAsignado ? ` (Kit asignado: ${comboAsignado.nombre} — ${comboAsignado.codigo})` : ''
      }. Puede ver el detalle completo en PDF aquí: ${enlacePdfDeuda} . Puede proceder con la entrega.`;
    }

    if (tieneDeudaDetalle) {
      return `Estimado(a) Ing. ${nombreCompleto} (CIP ${cip}), le informamos que presenta deuda pendiente hasta Noviembre 2026${
        montoAdeudado > 0 ? ` (aprox. S/ ${montoAdeudado.toFixed(2)} por ${mesesAdeudados} mes(es))` : ''
      }. Puede ver y descargar su detalle de deuda en PDF aquí: ${enlacePdfDeuda} . Por favor acérquese a Caja del CIP Cusco para regularizar y recoger su distintivo.`;
    }

    return `Estimado(a) ${nombreCompleto} (CIP ${cip}, DNI ${dni}), le informamos el resultado de validación de su distintivo institucional CIP Cusco — Estado: ${condicionDetectada}. ${
      motivoBloqueo || ''
    } Puede ver el detalle completo en PDF aquí: ${enlacePdfDeuda}${
      derivarACaja && montoAdeudado > 0
        ? ` Monto estimado hasta Noviembre 2026: S/ ${montoAdeudado.toFixed(2)}. Por favor acérquese al módulo de Caja para regularizar.`
        : ''
    }`;
  }

  private resolverSecretDeudaPdf(): string {
    return (
      this.configService.get<string>('JWT_SECRET') ||
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      'cip-cusco-distintivo-deuda-secret'
    );
  }

  private generarTokenDeudaPdf(validacionId: number, colegiadoId: string): string {
    return crypto
      .createHmac('sha256', this.resolverSecretDeudaPdf())
      .update(`deuda-pdf:${validacionId}:${colegiadoId}`)
      .digest('hex')
      .slice(0, 32);
  }

  private verificarTokenDeudaPdf(validacionId: number, colegiadoId: string, token: string): boolean {
    const esperado = this.generarTokenDeudaPdf(validacionId, colegiadoId);
    const a = Buffer.from(esperado, 'utf8');
    const b = Buffer.from(String(token || '').trim(), 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  private construirEnlacePdfDeuda(
    validacionId: number,
    colegiadoId: string,
    originHeader?: string,
  ): string {
    const baseUrl = this.resolverBaseUrlPublica(originHeader);
    const token = this.generarTokenDeudaPdf(validacionId, colegiadoId);
    return `${baseUrl}/api/distintivo/deuda-pdf/${validacionId}?token=${token}`;
  }

  async obtenerDatosDeudaPdfPorToken(validacionId: number, token: string) {
    if (!token || !String(token).trim()) {
      throw new BadRequestException('Token de acceso requerido.');
    }

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 v.*, c.nombre AS campana_nombre, c.fecha_corte_ordinario, c.cuota_mensual_ref
        FROM dbo.distintivo_validaciones v
        INNER JOIN dbo.distintivo_campanas c ON c.id = v.campana_id
        WHERE v.id = ${validacionId}`,
    );
    const v = rows?.[0];
    if (!v) {
      throw new NotFoundException('El registro de validación no existe.');
    }

    if (!this.verificarTokenDeudaPdf(this.toNum(v.id), String(v.colegiado_id), token)) {
      throw new ForbiddenException('El enlace del documento PDF no es válido.');
    }

    const detalleJson = this.parseJsonSafe(v.detalle_validacion_json, null);

    let fechaIngresoIso: string | null =
      (v.fecha_ingreso ? this.formatDateIso(v.fecha_ingreso) : null) ||
      detalleJson?.fechaIngreso ||
      detalleJson?.comboAsignado?.fechaIncorporacion ||
      null;

    if (!fechaIngresoIso && v.colegiado_id && /^\d+$/.test(String(v.colegiado_id))) {
      const ingRows = await this.legacyService
        .runReadOnlyQuery<any>(
          `SELECT MIN(dFechaIncorporacionACIP) AS FECHA_INGRESO
           FROM TColegiadoCapitulo
           WHERE nIdColegiado = @colId`,
          [{ name: 'colId', type: sql.Int, value: Number(v.colegiado_id) }],
        )
        .catch(() => []);
      if (ingRows?.[0]?.FECHA_INGRESO) {
        fechaIngresoIso = this.formatDateIso(ingRows[0].FECHA_INGRESO);
      }
    }

    const fallecidoDetalle = detalleJson?.casosEspeciales?.fallecido
      ? { ...detalleJson.casosEspeciales.fallecido }
      : null;
    if (
      (fallecidoDetalle?.activo || String(v.condicion_detectada || '') === 'FALLECIDO') &&
      !fallecidoDetalle?.fechaDefuncion &&
      v.colegiado_id &&
      /^\d+$/.test(String(v.colegiado_id))
    ) {
      const falRows = await this.legacyService
        .runReadOnlyQuery<any>(
          `SELECT TOP 1 pn.dFechaFallecimiento AS FECHA_FALLECIMIENTO
           FROM TColegiado c
           INNER JOIN TPersonaNatural pn ON pn.nIdPersona = c.nIdPersona
           WHERE c.nIdColegiado = @colId`,
          [{ name: 'colId', type: sql.Int, value: Number(v.colegiado_id) }],
        )
        .catch(() => []);
      if (falRows?.[0]?.FECHA_FALLECIMIENTO) {
        const fIso = this.formatDateIso(falRows[0].FECHA_FALLECIMIENTO);
        if (fallecidoDetalle) {
          fallecidoDetalle.fechaDefuncion = fIso;
        }
      }
    }

    const fraccionamientoDetalle = detalleJson?.casosEspeciales?.fraccionamiento
      ? { ...detalleJson.casosEspeciales.fraccionamiento }
      : null;
    if (
      (fraccionamientoDetalle?.activo || fraccionamientoDetalle?.vigente) &&
      !fraccionamientoDetalle?.proximaFechaPago &&
      fraccionamientoDetalle?.idFraccionamiento
    ) {
      const proxRows = await this.legacyService
        .runReadOnlyQuery<any>(
          `SELECT TOP 1 fc.dFechaVencimiento AS proximaFechaPago, fc.nMonto AS proximoMontoPago
           FROM TFraccionamientoCalen fc
           WHERE fc.nIdFraccionamiento = @idFracc
             AND ISNULL(fc.bEstado, 0) = 0
           ORDER BY fc.nNroCuota ASC, fc.dFechaVencimiento ASC`,
          [{ name: 'idFracc', type: sql.Int, value: Number(fraccionamientoDetalle.idFraccionamiento) }],
        )
        .catch(() => []);
      if (proxRows?.[0]?.proximaFechaPago) {
        fraccionamientoDetalle.proximaFechaPago = this.formatDateIso(proxRows[0].proximaFechaPago);
        fraccionamientoDetalle.proximoMontoPago =
          proxRows[0].proximoMontoPago !== null && proxRows[0].proximoMontoPago !== undefined
            ? this.toNum(proxRows[0].proximoMontoPago)
            : null;
      }
    }

    return {
      validacionId: this.toNum(v.id),
      cip: String(v.cip || ''),
      dni: String(v.dni || ''),
      nombreCompleto: String(v.nombre_completo || ''),
      capitulo: String(v.capitulo || ''),
      tipoAsociado: String(v.tipo_asociado || 'ORDINARIO'),
      estadoColegiado: String(v.estado_colegiado || 'Normal'),
      elegible: this.toBool(v.elegible),
      estadoValidacion: String(v.estado_validacion || (this.toBool(v.elegible) ? 'ELEGIBLE' : 'BLOQUEADO')),
      fechaIngreso: fechaIngresoIso,
      fechaUltimoPago: v.fecha_ultimo_pago
        ? new Date(v.fecha_ultimo_pago).toISOString().slice(0, 10)
        : null,
      fechaHabilitado: v.fecha_habilitado
        ? new Date(v.fecha_habilitado).toISOString().slice(0, 10)
        : null,
      email: v.email_registrado ? String(v.email_registrado) : null,
      celular: v.celular_registrado ? String(v.celular_registrado) : null,
      fechaCorteOrdinario: v.fecha_corte_ordinario
        ? new Date(v.fecha_corte_ordinario).toISOString().slice(0, 10)
        : '2026-11-01',
      cuotaMensualRef: this.toNum(v.cuota_mensual_ref, 25),
      mesesAdeudados: this.toNum(v.meses_adeudados, 0),
      montoAdeudado: this.toNum(v.monto_adeudado, 0),
      condicionDetectada: String(v.condicion_detectada || ''),
      motivoBloqueo: v.motivo_bloqueo ? String(v.motivo_bloqueo) : null,
      campanaNombre: String(v.campana_nombre || 'Campaña Distintivo Institucional'),
      alertas: Array.isArray(detalleJson?.alertas) ? detalleJson.alertas : [],
      fraccionamiento: fraccionamientoDetalle,
      transferido: detalleJson?.casosEspeciales?.transferido || null,
      fallecido: fallecidoDetalle,
      entregaPrevia: detalleJson?.casosEspeciales?.entregaPrevia || null,
      comboAsignado: detalleJson?.comboAsignado || null,
    };
  }

  private resolverBaseUrlPublica(originHeader?: string): string {
    const configurada = (
      this.configService.get<string>('FRONTEND_PUBLIC_URL') ||
      this.configService.get<string>('FRONTEND_URL') ||
      ''
    ).trim();

    if (configurada) {
      return configurada.replace(/\/+$/, '');
    }

    const origen = (originHeader || '').trim().replace(/\/+$/, '');
    if (origen && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origen)) {
      return origen;
    }

    // Si estamos en desarrollo local y vino localhost, sustituir por la IP LAN para que el celular pueda abrir el enlace
    const ipLan = this.detectarIpLanLocal();
    if (ipLan) {
      const portMatch = origen.match(/:(\d+)$/);
      const port = portMatch ? portMatch[1] : '3000';
      return `http://${ipLan}:${port}`;
    }

    return origen || 'http://localhost:3000';
  }

  async habilitarExcepcionValidacion(
    validacionId: number,
    dto: { motivo: string },
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const motivo = String(dto?.motivo || '').trim();
    if (motivo.length < 5) {
      throw new BadRequestException('Debe ingresar una observación de al menos 5 caracteres.');
    }

    const [valRows, userRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 * FROM dbo.distintivo_validaciones WHERE id = ${validacionId}`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 nombre_completo FROM dbo.usuarios WHERE id = TRY_CONVERT(INT, ${userId || null})`,
      ),
    ]);

    const val = valRows?.[0];
    if (!val) {
      throw new NotFoundException('La validación indicada no existe.');
    }

    const condicionAnterior = String(val.condicion_detectada || '');
    if (condicionAnterior === 'YA_ENTREGADO' || condicionAnterior === 'FALLECIDO') {
      throw new ConflictException(
        `No se puede habilitar excepción para la condición "${condicionAnterior}".`,
      );
    }

    const entregaExistente = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 codigo FROM dbo.distintivo_entregas
        WHERE campana_id = ${val.campana_id}
          AND colegiado_id = ${String(val.colegiado_id)}
          AND estado = 'ENTREGADO'`,
    );
    if (entregaExistente?.length > 0) {
      throw new ConflictException(
        `El colegiado ya recibió el distintivo previamente (${entregaExistente[0].codigo}).`,
      );
    }

    const adminNombre = String(userRows?.[0]?.nombre_completo || 'Administrador');
    const detalleActual = this.parseJsonSafe(val.detalle_validacion_json, {} as any);
    const alertaExcepcion: AlertaRestriccionView = {
      codigo: 'EXCEPCION_ADMINISTRADOR',
      severidad: 'INFO',
      titulo: 'Entrega habilitada excepcionalmente por Administrador',
      descripcion: `Autorizado por ${adminNombre}: ${motivo}`,
      datos: {
        motivo,
        autorizadoPorNombre: adminNombre,
        condicionOriginal: condicionAnterior,
        fechaAutorizacion: new Date().toISOString(),
      },
    };

    const alertasActualizadas = [
      alertaExcepcion,
      ...(Array.isArray(detalleActual?.alertas) ? detalleActual.alertas : []),
    ];
    const nuevoDetalleJson = JSON.stringify({
      ...detalleActual,
      alertas: alertasActualizadas,
      excepcionAdmin: {
        activo: true,
        motivo,
        autorizadoPorId: userId,
        autorizadoPorNombre: adminNombre,
        condicionOriginal: condicionAnterior,
        fechaAutorizacion: new Date().toISOString(),
      },
    });

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_validaciones
        SET elegible = 1,
            estado_validacion = 'ELEGIBLE',
            condicion_detectada = 'EXCEPCION_ADMIN',
            motivo_bloqueo = NULL,
            detalle_validacion_json = ${nuevoDetalleJson}
        WHERE id = ${validacionId}`,
    );

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'distintivo_validacion',
      entityId: String(validacionId),
      changes: {
        subAction: 'HABILITAR_EXCEPCION_ADMIN',
        cip: String(val.cip),
        condicionAnterior,
        motivo,
        autorizadoPorNombre: adminNombre,
      },
      ipAddress,
      userAgent,
    });

    return {
      validacionId,
      elegible: true,
      estadoValidacion: 'ELEGIBLE',
      condicionDetectada: 'EXCEPCION_ADMIN',
      motivoBloqueo: null,
      alertaExcepcion,
      observacionSugerida: `[HABILITACIÓN EXCEPCIONAL ADMIN (${adminNombre}): ${motivo}]`,
    };
  }

  async crearSesionFirmaRemota(
    dto: CrearFirmaRemotaDto,
    userId: string,
    originHeader?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const valRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, campana_id, colegiado_id, dni, cip, nombre_completo,
          celular_registrado, elegible, estado_validacion
        FROM dbo.distintivo_validaciones
        WHERE id = ${dto.validacionId}`,
    );
    const val = valRows?.[0];
    if (!val) {
      throw new NotFoundException('La validación de elegibilidad indicada no existe.');
    }
    if (!this.toBool(val.elegible)) {
      throw new ConflictException(
        'No se puede generar firma remota porque el colegiado no cumple las validaciones de elegibilidad.',
      );
    }

    const celularFinal = dto.celularDestino?.trim() || val.celular_registrado;
    const celNorm = this.normalizarCelularPeru(celularFinal);
    if (!celNorm) {
      throw new BadRequestException(
        'El colegiado no tiene un número de celular válido para enviar el enlace de firma por WhatsApp.',
      );
    }

    // Anular sesiones pendientes anteriores de esta validación
    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_firmas_remotas
        SET estado = 'ANULADO', updated_at = GETDATE()
        WHERE validacion_id = ${dto.validacionId} AND estado = 'PENDIENTE'`,
    );

    const tokenPlano = crypto.randomBytes(32).toString('hex');
    const tokenHash = this.sha256(tokenPlano);
    const expiresAt = new Date(Date.now() + FIRMA_EXPIRACION_MINUTOS * 60_000);

    const inserted = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`INSERT INTO dbo.distintivo_firmas_remotas (
          validacion_id, colegiado_id, dni, cip, nombre_completo, celular_destino,
          token_hash, estado, expires_at, generado_por
        )
        OUTPUT INSERTED.id, INSERTED.expires_at
        VALUES (
          ${dto.validacionId}, ${val.colegiado_id}, ${val.dni}, ${val.cip}, ${val.nombre_completo},
          ${celNorm}, ${tokenHash}, 'PENDIENTE', ${expiresAt}, TRY_CONVERT(INT, ${userId || null})
        )`,
    );

    const firmaRemotaId = this.toNum(inserted?.[0]?.id);

    const baseUrl = this.resolverBaseUrlPublica(originHeader);

    const enlaceFirma = `${baseUrl}/firmar-distintivo/${tokenPlano}`;
    const mensajeWhatsapp = [
      '*COLEGIO DE INGENIEROS DEL PERÚ - CD CUSCO*',
      '',
      `*Colegiado(a):* ${val.nombre_completo}`,
      `*N° CIP:* ${val.cip}`,
      '',
      '*Enlace para firma digital:*',
      enlaceFirma,
      '',
      `_Enlace válido por ${FIRMA_EXPIRACION_MINUTOS} minutos._`,
    ].join('\n');
    const wa = this.construirWhatsappUrl(celNorm, mensajeWhatsapp);

    await this.prisma.$executeRaw(
      Prisma.sql`INSERT INTO dbo.distintivo_notificaciones (
          validacion_id, canal, tipo_evento, destinatario, mensaje_resumen, whatsapp_url,
          estado, intentos, enviado_por
        )
        VALUES (
          ${dto.validacionId}, 'WHATSAPP', 'ENLACE_FIRMA', ${celNorm},
          ${`Enlace único de firma remota para CIP ${val.cip}`.slice(0, 1000)},
          ${wa.url?.slice(0, 2000) || null},
          'PENDIENTE', 1, TRY_CONVERT(INT, ${userId || null})
        )`,
    );

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'distintivo_firma_remota',
      entityId: String(firmaRemotaId),
      changes: {
        subAction: 'GENERAR_ENLACE_FIRMA_WHATSAPP',
        validacionId: dto.validacionId,
        cip: val.cip,
        celularDestino: celNorm,
        expiresAt: expiresAt.toISOString(),
      },
      ipAddress,
      userAgent,
    });

    return {
      firmaRemotaId,
      estado: 'PENDIENTE',
      expiresAt: expiresAt.toISOString(),
      expiraEnMinutos: FIRMA_EXPIRACION_MINUTOS,
      celularDestino: celNorm,
      enlaceFirma,
      whatsappUrl: wa.url,
    };
  }

  async consultarEstadoFirmaRemota(firmaRemotaId: number) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, validacion_id, estado, expires_at, firma_base64, firmado_at, firmado_ip
        FROM dbo.distintivo_firmas_remotas
        WHERE id = ${firmaRemotaId}`,
    );
    const f = rows?.[0];
    if (!f) {
      throw new NotFoundException('La sesión de firma remota solicitada no existe.');
    }

    let estado = String(f.estado);
    if (estado === 'PENDIENTE' && new Date(f.expires_at).getTime() < Date.now()) {
      await this.prisma.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_firmas_remotas
          SET estado = 'EXPIRADO', updated_at = GETDATE()
          WHERE id = ${firmaRemotaId} AND estado = 'PENDIENTE'`,
      );
      estado = 'EXPIRADO';
    }

    return {
      firmaRemotaId: this.toNum(f.id),
      validacionId: this.toNum(f.validacion_id),
      estado,
      expiresAt: new Date(f.expires_at).toISOString(),
      firmadoAt: f.firmado_at ? new Date(f.firmado_at).toISOString() : null,
      firmadoIp: f.firmado_ip || null,
      firmaBase64: estado === 'FIRMADO' ? f.firma_base64 || null : null,
    };
  }

  async obtenerFirmaPublicaPorToken(tokenPlano: string) {
    const tokenHash = this.sha256(String(tokenPlano || '').trim());
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 f.id, f.validacion_id, f.dni, f.cip, f.nombre_completo,
          f.estado, f.expires_at, f.firmado_at, v.capitulo
        FROM dbo.distintivo_firmas_remotas f
        INNER JOIN dbo.distintivo_validaciones v ON v.id = f.validacion_id
        WHERE f.token_hash = ${tokenHash}`,
    );
    const f = rows?.[0];
    if (!f) {
      throw new NotFoundException('El enlace de firma no es válido o ha sido revocado.');
    }

    if (f.estado === 'PENDIENTE' && new Date(f.expires_at).getTime() < Date.now()) {
      await this.prisma.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_firmas_remotas
          SET estado = 'EXPIRADO', updated_at = GETDATE()
          WHERE id = ${f.id} AND estado = 'PENDIENTE'`,
      );
      throw new BadRequestException('El enlace de firma ha expirado. Solicite un nuevo enlace al operador.');
    }

    if (f.estado === 'FIRMADO') {
      throw new BadRequestException(
        'Este enlace de un solo uso ya fue utilizado para guardar la firma y dejó de ser válido.',
      );
    }

    if (f.estado === 'ANULADO' || f.estado === 'EXPIRADO') {
      throw new BadRequestException(
        'Este enlace de firma ya no está vigente. Solicite uno nuevo al operador de ventanilla.',
      );
    }

    return {
      estado: String(f.estado),
      nombreCompleto: String(f.nombre_completo),
      cip: String(f.cip),
      dni: String(f.dni),
      capitulo: String(f.capitulo || ''),
      expiresAt: new Date(f.expires_at).toISOString(),
      firmadoAt: f.firmado_at ? new Date(f.firmado_at).toISOString() : null,
      kitDescripcion: 'Morral institucional, Calendario institucional y Tarjeta física de Beca con QR',
    };
  }

  async registrarFirmaPublicaPorToken(
    tokenPlano: string,
    dto: GuardarFirmaPublicaDto,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const tokenHash = this.sha256(String(tokenPlano || '').trim());
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, validacion_id, cip, dni, nombre_completo, estado, expires_at
        FROM dbo.distintivo_firmas_remotas
        WHERE token_hash = ${tokenHash}`,
    );
    const f = rows?.[0];
    if (!f) {
      throw new NotFoundException('El enlace de firma no es válido.');
    }
    if (f.estado === 'FIRMADO') {
      throw new ConflictException('Este enlace de un solo uso ya fue firmado anteriormente.');
    }
    if (f.estado !== 'PENDIENTE') {
      throw new BadRequestException('El enlace de firma ya no se encuentra disponible.');
    }
    if (new Date(f.expires_at).getTime() < Date.now()) {
      await this.prisma.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_firmas_remotas
          SET estado = 'EXPIRADO', updated_at = GETDATE()
          WHERE id = ${f.id}`,
      );
      throw new BadRequestException('El enlace de firma ha expirado. Solicite uno nuevo.');
    }

    const { cleanBase64, sha256 } = this.validarPngBase64(dto.firmaBase64, 'firma manuscrita');

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_firmas_remotas
        SET estado = 'FIRMADO',
            firma_base64 = ${cleanBase64},
            firma_sha256 = ${sha256},
            firmado_at = GETDATE(),
            firmado_ip = ${ipAddress?.slice(0, 45) || null},
            firmado_user_agent = ${userAgent?.slice(0, 500) || null},
            updated_at = GETDATE()
        WHERE id = ${f.id} AND estado = 'PENDIENTE'`,
    );

    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: 'UPDATE',
      entity: 'distintivo_firma_remota',
      entityId: String(f.id),
      changes: {
        subAction: 'FIRMA_REMOTA_COMPLETADA',
        cip: f.cip,
        dni: f.dni,
        firmaSha256: sha256,
      },
      ipAddress,
      userAgent,
    });

    return {
      firmado: true,
      nombreCompleto: String(f.nombre_completo),
      cip: String(f.cip),
      firmadoAt: new Date().toISOString(),
    };
  }

  async validarNumeroValeDisponible(numeroValeRaw: string) {
    const numeroVale = String(numeroValeRaw || '').trim();
    if (!numeroVale) {
      return { disponible: false, numeroVale: '', mensaje: 'El N° de Vale es obligatorio.' };
    }
    if (!/^[A-Za-z0-9-]+$/.test(numeroVale)) {
      return {
        disponible: false,
        numeroVale,
        mensaje: 'El N° de Vale solo debe contener letras, números o guiones.',
      };
    }
    const campana = await this.obtenerCampanaActiva();
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 codigo, cip, nombre_completo
        FROM dbo.distintivo_entregas
        WHERE campana_id = ${campana.id}
          AND numero_vale = ${numeroVale}
          AND estado = 'ENTREGADO'`,
    );
    const existente = rows?.[0];
    if (existente) {
      return {
        disponible: false,
        numeroVale,
        mensaje: `El N° de Vale "${numeroVale}" ya fue registrado en la entrega ${existente.codigo} (${existente.nombre_completo}, CIP ${existente.cip}).`,
        entregaExistente: {
          codigo: String(existente.codigo),
          cip: String(existente.cip),
          nombreCompleto: String(existente.nombre_completo),
        },
      };
    }
    return { disponible: true, numeroVale, mensaje: null };
  }

  async validarNumeroPadronDisponible(
    numeroPadronRaw: string,
    localIdParam?: number,
    userId?: string,
  ) {
    const numeroPadron = String(numeroPadronRaw || '').trim();
    if (!numeroPadron) {
      return { disponible: false, numeroPadron: '', mensaje: 'El N° de Padrón es obligatorio.' };
    }
    if (!/^\d+$/.test(numeroPadron)) {
      return {
        disponible: false,
        numeroPadron,
        mensaje: 'El N° de Padrón solo debe contener números.',
      };
    }

    let localIdEfectivo: number | null =
      localIdParam && Number.isInteger(localIdParam) && localIdParam > 0
        ? localIdParam
        : null;
    if (userId) {
      const alcance = await this.resolverAlcanceSedeUsuario(userId);
      if (!alcance.esAdminMultiSede && alcance.localId !== null) {
        localIdEfectivo = alcance.localId;
      }
    }

    const campana = await this.obtenerCampanaActiva();
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 codigo, cip, nombre_completo
        FROM dbo.distintivo_entregas
        WHERE campana_id = ${campana.id}
          AND numero_padron = ${numeroPadron}
          AND estado = 'ENTREGADO'
          ${localIdEfectivo !== null ? Prisma.sql`AND local_id = ${localIdEfectivo}` : Prisma.empty}`,
    );
    const existente = rows?.[0];
    if (existente) {
      return {
        disponible: false,
        numeroPadron,
        mensaje: `El N° de Padrón "${numeroPadron}" ya fue registrado en este local en la entrega ${existente.codigo} (${existente.nombre_completo}, CIP ${existente.cip}).`,
        entregaExistente: {
          codigo: String(existente.codigo),
          cip: String(existente.cip),
          nombreCompleto: String(existente.nombre_completo),
        },
      };
    }
    return { disponible: true, numeroPadron, mensaje: null };
  }

  private normalizarTextoComparacion(texto: string | null | undefined): string {
    return String(texto || '')
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ');
  }

  private validarTerceroDistintoAlColegiado(
    terceroDni: string | null | undefined,
    terceroNombre: string | null | undefined,
    colegiadoDni: string | null | undefined,
    colegiadoNombre: string | null | undefined,
  ) {
    const tDni = String(terceroDni || '').replace(/\D+/g, '').trim();
    const cDni = String(colegiadoDni || '').replace(/\D+/g, '').trim();
    if (tDni && cDni && tDni === cDni) {
      throw new BadRequestException(
        'Debe ingresar el DNI de la persona que recoge, no el del colegiado titular.',
      );
    }
    const tNom = this.normalizarTextoComparacion(terceroNombre);
    const cNom = this.normalizarTextoComparacion(colegiadoNombre);
    if (tNom && cNom && tNom === cNom) {
      throw new BadRequestException(
        'Debe ingresar el nombre de la persona que recoge, no el del colegiado titular.',
      );
    }
  }

  async registrarEntrega(
    dto: RegistrarEntregaDistintivoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    let rawVale = String(dto.numeroVale || '').trim();
    let usarTicketAutomatico = !rawVale;
    if (usarTicketAutomatico) {
      const dispRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 id, numero_ticket
          FROM dbo.distintivo_usuario_tickets
          WHERE usuario_id = TRY_CONVERT(INT, ${userId || null})
            AND estado = 'DISPONIBLE'
          ORDER BY ISNULL(numero_orden, 9223372036854775807) ASC, id ASC`,
      );
      if (!dispRows || dispRows.length === 0) {
        throw new BadRequestException(
          'El N° de Vale es obligatorio para registrar la entrega.',
        );
      }
      rawVale = String(dispRows[0].numero_ticket || '').trim();
    }
    if (!/^[A-Za-z0-9-]+$/.test(rawVale)) {
      throw new BadRequestException('El N° de Vale solo debe contener letras, números o guiones.');
    }

    const rawPadron = String(dto.numeroPadron || '').trim();
    if (rawPadron && !/^\d+$/.test(rawPadron)) {
      throw new BadRequestException('El N° de Padrón solo debe contener números.');
    }

    const tieneCombo = Boolean(dto.comboId);
    const tieneProductos = Boolean(dto.productos && dto.productos.length > 0);

    if (!tieneCombo && !tieneProductos) {
      throw new BadRequestException(
        'Debe seleccionar un Combo o al menos un producto del catálogo de Almacén para registrar la entrega.',
      );
    }

    if (tieneCombo && !dto.almacenId) {
      throw new BadRequestException(
        'Debe seleccionar el almacén de despacho para validar y descontar el stock de los componentes del Combo.',
      );
    }

    // Regla confirmada: para Combos el descuento de stock es SIEMPRE obligatorio
    const descontarStock = tieneCombo ? true : Boolean(dto.descontarStock && dto.almacenId);

    const [valRows, firmaRows, usuarioRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 * FROM dbo.distintivo_validaciones WHERE id = ${dto.validacionId}`,
      ),
      dto.firmaRemotaId
        ? this.prisma.$queryRaw<any[]>(
            Prisma.sql`SELECT TOP 1 * FROM dbo.distintivo_firmas_remotas WHERE id = ${dto.firmaRemotaId}`,
          )
        : Promise.resolve([]),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 u.nombre_completo, r.codigo AS rol, u.local_id, l.nombre AS local_nombre
          FROM dbo.usuarios u
          INNER JOIN dbo.roles r ON r.id = u.rol_id
          LEFT JOIN dbo.locales l ON l.id = u.local_id
          WHERE CAST(u.id AS NVARCHAR(36)) = ${userId || null}`,
      ),
    ]);

    const val = valRows?.[0];
    if (!val) {
      throw new NotFoundException('La validación indicada no existe.');
    }
    if (!this.toBool(val.elegible)) {
      throw new ConflictException(
        `No se permite registrar la entrega: el colegiado está BLOQUEADO (${val.condicion_detectada}).`,
      );
    }

    // Validar regla obligatoria de Combo asignado según fecha de incorporación
    const detalleValGuardado = this.parseJsonSafe(val.detalle_validacion_json, null);
    const comboObligatorio: ComboAsignadoDistintivoView | null =
      detalleValGuardado?.comboAsignado || null;
    if (comboObligatorio && comboObligatorio.id) {
      if (!dto.comboId || Number(dto.comboId) !== Number(comboObligatorio.id)) {
        throw new ConflictException(
          `Por fecha de incorporación (${comboObligatorio.fechaIncorporacion}), a este colegiado le corresponde obligatoriamente el combo "${comboObligatorio.nombre}" (${comboObligatorio.codigo}). No está permitido entregar otro combo ni productos distintos.`,
        );
      }
      if (dto.comboCantidad && Number(dto.comboCantidad) !== 1) {
        throw new BadRequestException(
          'Solo se permite entregar 1 unidad del combo de distintivo asignado por colegiado.',
        );
      }
    }

    let firma: any = null;
    if (dto.firmaRemotaId) {
      firma = firmaRows?.[0];
      if (!firma || this.toNum(firma.validacion_id) !== dto.validacionId) {
        throw new BadRequestException('La firma remota no corresponde a la validación del colegiado.');
      }
      if (firma.estado !== 'FIRMADO' || !firma.firma_base64) {
        throw new BadRequestException(
          'El colegiado aún no ha completado la firma remota desde su celular.',
        );
      }
    }

    const emailDestinoEntrega = String(val.email_registrado || '').trim();
    const tieneEmailValidoEntrega = EMAIL_REGEX.test(emailDestinoEntrega);
    const celNorm = this.normalizarCelularPeru(val.celular_registrado);
    const esVitalicioEntrega = String(val.tipo_asociado || '').toUpperCase().includes('VITALICIO');
    // Si no tiene correo ni teléfono, se permite guardar igual (tanto Ordinario como Vitalicio) sin exigir observación obligatoria
    void tieneEmailValidoEntrega;
    void celNorm;
    let numeroPadron: string | null = esVitalicioEntrega ? rawPadron : null;
    const opRolPadron = String(usuarioRows?.[0]?.rol || '').toUpperCase();
    const opLocIdPadron =
      usuarioRows?.[0]?.local_id !== null && usuarioRows?.[0]?.local_id !== undefined
        ? this.toNum(usuarioRows[0].local_id)
        : null;
    const esAdminPadron = opRolPadron === 'ADMINISTRADOR' || opRolPadron === 'SUPER_ADMINISTRADOR';
    const localIdPadronCheck = !esAdminPadron && opLocIdPadron ? opLocIdPadron : (dto.localId ?? null);

    // Verificar que no exista entrega activa previa en la campaña, ni N° de Vale ni N° de Padrón repetido (por local)
    const [dupRows, dupValeRows, dupPadronRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 codigo FROM dbo.distintivo_entregas
          WHERE campana_id = ${val.campana_id}
            AND colegiado_id = ${val.colegiado_id}
            AND estado = 'ENTREGADO'`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 codigo, cip, nombre_completo FROM dbo.distintivo_entregas
          WHERE campana_id = ${val.campana_id}
            AND numero_vale = ${rawVale}
            AND estado = 'ENTREGADO'`,
      ),
      numeroPadron
        ? this.prisma.$queryRaw<any[]>(
            Prisma.sql`SELECT TOP 1 codigo, cip, nombre_completo FROM dbo.distintivo_entregas
              WHERE campana_id = ${val.campana_id}
                AND numero_padron = ${numeroPadron}
                AND estado = 'ENTREGADO'
                ${localIdPadronCheck !== null ? Prisma.sql`AND local_id = ${localIdPadronCheck}` : Prisma.empty}`,
          )
        : Promise.resolve([]),
    ]);
    if (dupRows?.length > 0) {
      throw new ConflictException(
        `El colegiado ya recibió el distintivo previamente (${dupRows[0].codigo}).`,
      );
    }
    if (dupValeRows?.length > 0) {
      throw new ConflictException(
        `El N° de Vale "${rawVale}" ya fue registrado en la entrega ${dupValeRows[0].codigo} (${dupValeRows[0].nombre_completo}, CIP ${dupValeRows[0].cip}).`,
      );
    }
    if (dupPadronRows?.length > 0) {
      throw new ConflictException(
        `El N° de Padrón "${numeroPadron}" ya fue registrado en la entrega ${dupPadronRows[0].codigo} (${dupPadronRows[0].nombre_completo}, CIP ${dupPadronRows[0].cip}).`,
      );
    }

    // Construir lista consolidada de componentes individuales a entregar/descontar
    let comboInfo: { id: number; codigo: string; nombre: string; cantidad: number } | null = null;
    const itemsMap = new Map<
      number,
      {
        productoId: number;
        productoCodigo: string;
        unidadMedidaId: number;
        unidadBaseAbreviatura: string;
        usaStock: boolean;
        tipoItem: string;
        nombreItem: string;
        entregado: boolean;
        cantidad: number;
        codigoReferencia: string | null;
        observacion: string | null;
        comboId: number | null;
      }
    >();

    if (dto.comboId) {
      const comboRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 id, codigo, nombre, activo FROM dbo.almacen_combos WHERE id = ${dto.comboId}`,
      );
      const comboRow = comboRows?.[0];
      if (!comboRow) {
        throw new NotFoundException(`El combo ID #${dto.comboId} no existe.`);
      }
      if (!this.toBool(comboRow.activo)) {
        throw new ConflictException(
          `No se puede guardar: El combo "${comboRow.nombre}" se encuentra inactivo.`,
        );
      }

      const compRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            cc.producto_id AS productoId, cc.cantidad,
            p.codigo, p.nombre, p.activo AS productoActivo,
            p.usa_stock AS usaStock,
            p.unidad_base_id AS unidadBaseId,
            um.abreviatura AS unidadBaseAbreviatura
          FROM dbo.almacen_combo_componentes cc
          INNER JOIN dbo.almacen_productos p ON p.id = cc.producto_id
          INNER JOIN dbo.sunat_unidades_medida um ON um.id = p.unidad_base_id
          WHERE cc.combo_id = ${dto.comboId}
          ORDER BY cc.id ASC`,
      );

      if (!compRows || compRows.length === 0) {
        throw new BadRequestException(
          `El combo "${comboRow.nombre}" no tiene productos componentes configurados.`,
        );
      }

      const comboCant = Math.max(1, dto.comboCantidad || 1);
      comboInfo = {
        id: this.toNum(comboRow.id),
        codigo: String(comboRow.codigo),
        nombre: String(comboRow.nombre),
        cantidad: comboCant,
      };

      for (const c of compRows) {
        if (!this.toBool(c.productoActivo)) {
          throw new ConflictException(
            `No se puede guardar: El producto "${c.nombre}" del ${comboInfo.nombre} está dado de baja.`,
          );
        }
        const pId = this.toNum(c.productoId);
        const cantReq = Number((this.toNum(c.cantidad) * comboCant).toFixed(4));
        const refCod = dto.comboCodigosReferencia?.[String(pId)]?.trim() || null;
        itemsMap.set(pId, {
          productoId: pId,
          productoCodigo: String(c.codigo),
          unidadMedidaId: this.toNum(c.unidadBaseId),
          unidadBaseAbreviatura: String(c.unidadBaseAbreviatura || 'UND'),
          usaStock: c.usaStock === undefined ? true : this.toBool(c.usaStock),
          tipoItem: 'PRODUCTO_ALMACEN',
          nombreItem: String(c.nombre),
          entregado: true,
          cantidad: cantReq,
          codigoReferencia: refCod,
          observacion: `Componente de ${comboInfo.nombre} (${comboInfo.codigo})`,
          comboId: comboInfo.id,
        });
      }
    }

    if (dto.productos && dto.productos.length > 0) {
      const idsUnicos = new Set(dto.productos.map((p) => p.productoId));
      if (idsUnicos.size !== dto.productos.length) {
        throw new BadRequestException(
          'No repita el mismo producto en dos líneas distintas; ajuste la cantidad en una sola línea.',
        );
      }
      const prodIds = Array.from(idsUnicos);
      const productosCatalogo = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT p.id, p.codigo, p.nombre, p.unidad_base_id AS unidadBaseId,
            p.usa_stock AS usaStock,
            um.abreviatura AS unidadBaseAbreviatura
          FROM dbo.almacen_productos p
          INNER JOIN dbo.sunat_unidades_medida um ON um.id = p.unidad_base_id
          WHERE p.activo = 1 AND p.id IN (${Prisma.join(prodIds)})`,
      );
      const prodMap = new Map<number, any>(productosCatalogo.map((p) => [this.toNum(p.id), p]));

      for (const item of dto.productos) {
        const p = prodMap.get(item.productoId);
        if (!p) {
          throw new BadRequestException(
            `El producto ID #${item.productoId} no existe en el catálogo de Almacén o está dado de baja.`,
          );
        }
        const pId = this.toNum(p.id);
        const existente = itemsMap.get(pId);
        if (existente) {
          existente.cantidad = Number((existente.cantidad + item.cantidad).toFixed(4));
          if (item.codigoReferencia?.trim()) existente.codigoReferencia = item.codigoReferencia.trim();
        } else {
          itemsMap.set(pId, {
            productoId: pId,
            productoCodigo: String(p.codigo),
            unidadMedidaId: this.toNum(p.unidadBaseId),
            unidadBaseAbreviatura: String(p.unidadBaseAbreviatura || 'UND'),
            usaStock: p.usaStock === undefined ? true : this.toBool(p.usaStock),
            tipoItem: 'PRODUCTO_ALMACEN',
            nombreItem: String(p.nombre),
            entregado: true,
            cantidad: item.cantidad,
            codigoReferencia: item.codigoReferencia?.trim() || null,
            observacion: item.observacion?.trim() || null,
            comboId: null,
          });
        }
      }
    }

    const itemsDef = Array.from(itemsMap.values());

    // Resolver Local -> Almacén asignado (regla 1 Local -> 1 Almacén)
    // Si el operador pertenece a una sede fija (y no es ADMINISTRADOR / SUPER_ADMINISTRADOR),
    // se fuerza su sede asignada y se bloquean entregas en otras sedes.
    const operadorRol = String(usuarioRows?.[0]?.rol || '').toUpperCase();
    const operadorLocalId =
      usuarioRows?.[0]?.local_id !== null && usuarioRows?.[0]?.local_id !== undefined
        ? this.toNum(usuarioRows[0].local_id)
        : null;
    const operadorLocalNombre = usuarioRows?.[0]?.local_nombre
      ? String(usuarioRows[0].local_nombre)
      : null;
    const esAdminMultiSede =
      operadorRol === 'ADMINISTRADOR' || operadorRol === 'SUPER_ADMINISTRADOR';

    let localIdEfectivo: number | null = dto.localId ?? null;
    if (!esAdminMultiSede && operadorLocalId) {
      if (localIdEfectivo && localIdEfectivo !== operadorLocalId) {
        throw new ForbiddenException(
          `Su cuenta pertenece a la sede "${operadorLocalNombre || `Local #${operadorLocalId}`}" y solo puede registrar entregas en dicha sede.`,
        );
      }
      localIdEfectivo = operadorLocalId;
    }

    let localNombreEfectivo: string | null = null;
    let almacenIdEfectivo: number | null = dto.almacenId ?? null;
    let huelleroActivoSede = true;
    let padronActivoSede = false;

    if (localIdEfectivo) {
      const locRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 id, nombre, almacen_id AS almacenId,
            ISNULL(huellero_activo, 1) AS huelleroActivo,
            ISNULL(firma_activa, 1) AS firmaActiva,
            ISNULL(padron_activo, 0) AS padronActivo,
            ISNULL(tickets_auto_activo, 0) AS ticketsAutoActivo
          FROM dbo.locales
          WHERE id = ${localIdEfectivo} AND activo = 1`,
      );
      const locRow = locRows?.[0];
      if (!locRow) {
        throw new BadRequestException('El local seleccionado para la entrega no existe o está inactivo.');
      }
      localNombreEfectivo = String(locRow.nombre || '');
      huelleroActivoSede = locRow.huelleroActivo !== null && locRow.huelleroActivo !== undefined
        ? this.toBool(locRow.huelleroActivo)
        : true;
      padronActivoSede = locRow.padronActivo !== null && locRow.padronActivo !== undefined
        ? this.toBool(locRow.padronActivo)
        : false;
      if (this.toBool(locRow.ticketsAutoActivo)) {
        usarTicketAutomatico = true;
        rawVale = '';
      }
      const almDeLocal =
        locRow.almacenId !== null && locRow.almacenId !== undefined
          ? this.toNum(locRow.almacenId)
          : null;

      if (descontarStock && !almDeLocal) {
        throw new BadRequestException(
          `El local "${localNombreEfectivo}" no tiene un almacén asignado. Asígnele un almacén desde Almacén → Almacenes antes de descontar stock.`,
        );
      }
      if (almacenIdEfectivo && almDeLocal && almacenIdEfectivo !== almDeLocal) {
        throw new BadRequestException(
          `El almacén enviado no coincide con el almacén asignado al local "${localNombreEfectivo}".`,
        );
      }
      if (almDeLocal) {
        almacenIdEfectivo = almDeLocal;
      }
    }

    if (almacenIdEfectivo) {
      const almRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 id FROM dbo.almacen_ubicaciones WHERE id = ${almacenIdEfectivo} AND tipo = 'ALMACEN' AND activo = 1`,
      );
      if (!almRows || almRows.length === 0) {
        throw new BadRequestException('El almacén de despacho seleccionado no existe o está inactivo.');
      }
    }

    const requierePadron = esVitalicioEntrega || padronActivoSede;
    if (requierePadron && !rawPadron) {
      throw new BadRequestException(
        esVitalicioEntrega
          ? 'El N° de Padrón es obligatorio para colegiados Vitalicios.'
          : 'El N° de Padrón es obligatorio para la sede seleccionada.',
      );
    }
    numeroPadron = requierePadron ? rawPadron : null;
    if (!esVitalicioEntrega && numeroPadron) {
      const dupPadronSedeRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 codigo, cip, nombre_completo FROM dbo.distintivo_entregas
          WHERE campana_id = ${val.campana_id}
            AND numero_padron = ${numeroPadron}
            AND estado = 'ENTREGADO'
            ${localIdEfectivo !== null ? Prisma.sql`AND local_id = ${localIdEfectivo}` : Prisma.empty}`,
      );
      if (dupPadronSedeRows?.length > 0) {
        throw new ConflictException(
          `El N° de Padrón "${numeroPadron}" ya fue registrado en este local en la entrega ${dupPadronSedeRows[0].codigo} (${dupPadronSedeRows[0].nombre_completo}, CIP ${dupPadronSedeRows[0].cip}).`,
        );
      }
    }

    const tipoEntrega: 'TITULAR' | 'TERCERO' = dto.tipoEntrega === 'TERCERO' ? 'TERCERO' : 'TITULAR';
    let autorizacionTercero: any = null;
    let docCartaPoder: { cleanDataUri: string; mimeType: string; nombre: string | null } | null = null;
    let docDniColegiado: { cleanDataUri: string; mimeType: string; nombre: string | null } | null = null;
    let docDniTercero: { cleanDataUri: string; mimeType: string; nombre: string | null } | null = null;

    let terceroDniEfectivo: string | null = null;
    let terceroNombreEfectivo: string | null = null;
    let terceroCelularEfectivo: string | null = null;
    let terceroParentescoEfectivo: string | null = null;

    if (tipoEntrega === 'TERCERO') {
      if (dto.autorizacionTerceroId) {
        const autRows = await this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 *
            FROM dbo.distintivo_autorizaciones_tercero
            WHERE id = ${dto.autorizacionTerceroId}
              AND campana_id = ${val.campana_id}
              AND colegiado_id = ${String(val.colegiado_id)}`,
        );
        autorizacionTercero = autRows?.[0];
        if (!autorizacionTercero) {
          throw new NotFoundException('La autorización de entrega a tercero no existe para este colegiado en la campaña activa.');
        }
        if (autorizacionTercero.estado === 'USADO') {
          throw new ConflictException('Este código de autorización ya fue utilizado en otra entrega.');
        }
        if (new Date(autorizacionTercero.expires_at).getTime() < Date.now()) {
          throw new BadRequestException('La autorización de entrega a tercero ha expirado. Solicite un nuevo código.');
        }
      }

      terceroDniEfectivo = dto.terceroDni?.trim() || autorizacionTercero?.tercero_dni || null;
      terceroNombreEfectivo =
        (dto.terceroNombre?.trim() ? dto.terceroNombre.trim().toUpperCase() : null) ||
        autorizacionTercero?.tercero_nombre_completo ||
        null;
      terceroCelularEfectivo = dto.terceroCelular?.trim() || autorizacionTercero?.tercero_celular || null;
      terceroParentescoEfectivo = dto.terceroParentesco?.trim() || autorizacionTercero?.tercero_parentesco || null;

      if (!terceroDniEfectivo || !/^\d{8,12}$/.test(terceroDniEfectivo)) {
        throw new BadRequestException('Ingrese el DNI válido (8 a 12 dígitos) de la persona que recoge.');
      }
      if (!terceroNombreEfectivo || terceroNombreEfectivo.length < 4) {
        throw new BadRequestException('Ingrese el nombre completo de la persona que recoge.');
      }
      this.validarTerceroDistintoAlColegiado(
        terceroDniEfectivo,
        terceroNombreEfectivo,
        val.dni,
        val.nombre_completo,
      );

      const rawCarta = dto.cartaPoderBase64?.trim() || autorizacionTercero?.carta_poder_base64 || '';
      const rawDniCol = dto.dniColegiadoBase64?.trim() || autorizacionTercero?.dni_colegiado_base64 || '';
      const rawDniTer = dto.dniTerceroBase64?.trim() || autorizacionTercero?.dni_tercero_base64 || '';

      const vCarta = this.validarArchivoAdjuntoBase64(rawCarta, 'Carta Poder');
      const vDniCol = this.validarArchivoAdjuntoBase64(rawDniCol, 'copia del DNI del colegiado');
      const vDniTer = this.validarArchivoAdjuntoBase64(rawDniTer, 'copia del DNI de quien recoge');

      docCartaPoder = {
        cleanDataUri: vCarta.cleanDataUri,
        mimeType: vCarta.mimeType,
        nombre: dto.cartaPoderNombre?.trim() || autorizacionTercero?.carta_poder_nombre || null,
      };
      docDniColegiado = {
        cleanDataUri: vDniCol.cleanDataUri,
        mimeType: vDniCol.mimeType,
        nombre: dto.dniColegiadoNombre?.trim() || autorizacionTercero?.dni_colegiado_nombre || null,
      };
      docDniTercero = {
        cleanDataUri: vDniTer.cleanDataUri,
        mimeType: vDniTer.mimeType,
        nombre: dto.dniTerceroNombre?.trim() || autorizacionTercero?.dni_tercero_nombre || null,
      };
    }

    let huellaClean = '';
    let huellaSha256 = '';
    const tieneHuellaEnviada = Boolean(dto.huellaPngBase64 && dto.huellaPngBase64.trim().length > 0);
    if ((tipoEntrega === 'TITULAR' && huelleroActivoSede) || tieneHuellaEnviada) {
      const validated = this.validarPngBase64(dto.huellaPngBase64 || '', 'huella digital');
      huellaClean = validated.cleanBase64;
      huellaSha256 = validated.sha256;
    }

    let firmaPresencialData: { cleanBase64: string; sha256: string } | null = null;
    if (!dto.firmaRemotaId && dto.firmaBase64 && dto.firmaBase64.trim().length > 0) {
      firmaPresencialData = this.validarPngBase64(dto.firmaBase64, 'firma manuscrita');
    }

    const descontaraAlgunStock =
      descontarStock && Boolean(almacenIdEfectivo) && itemsDef.some((i) => i.usaStock);

    // Transacción ATÓMICA:
    // 1) Verifica stock de TODOS los componentes que utilizan stock con bloqueo UPDLOCK/HOLDLOCK (si falta 1, ROLLBACK total)
    // 2) Inserta entrega + descuenta stock de cada producto con usaStock = true + genera Kardex SALIDA
    const entregaCreada = await this.prisma.$transaction(async (tx) => {
      // Pre-verificación atómica de TODOS los productos con control de stock antes de descontar o insertar entrega
      const stocksBloqueados = new Map<number, number>();
      if (descontarStock && almacenIdEfectivo) {
        const faltantes: string[] = [];
        for (const item of itemsDef) {
          if (!item.usaStock) continue;
          const stkRows = await tx.$queryRaw<any[]>(
            Prisma.sql`SELECT stock_actual FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
              WHERE almacen_id = ${almacenIdEfectivo} AND producto_id = ${item.productoId}`,
          );
          const stockAnt = stkRows?.length > 0 ? this.toNum(stkRows[0].stock_actual, 0) : 0;
          stocksBloqueados.set(item.productoId, stockAnt);
          if (stockAnt < item.cantidad) {
            faltantes.push(
              `"${item.nombreItem}" (disponible: ${stockAnt} ${item.unidadBaseAbreviatura}, requerido: ${item.cantidad} ${item.unidadBaseAbreviatura})`,
            );
          }
        }
        if (faltantes.length > 0) {
          const contextoCombo = comboInfo ? ` para completar "${comboInfo.nombre}"` : '';
          throw new ConflictException(
            `No se puede guardar: No hay stock suficiente de ${faltantes.join('; ')}${contextoCombo}.`,
          );
        }
      }

      const seqRows = await tx.$queryRaw<any[]>(
        Prisma.sql`SELECT ultimo_numero + 1 AS nuevo_num, prefijo, longitud_correlativo
          FROM dbo.almacen_secuencias WITH (UPDLOCK, HOLDLOCK)
          WHERE clave = 'DISTINTIVO'`,
      );

      let nuevoNum = 1;
      let prefijo = 'DST';
      let longitud = 6;

      if (seqRows?.length > 0) {
        nuevoNum = this.toNum(seqRows[0].nuevo_num, 1);
        prefijo = String(seqRows[0].prefijo || 'DST');
        longitud = this.toNum(seqRows[0].longitud_correlativo, 6);
        await tx.$executeRaw(
          Prisma.sql`UPDATE dbo.almacen_secuencias
            SET ultimo_numero = ${nuevoNum}, updated_at = GETDATE()
            WHERE clave = 'DISTINTIVO'`,
        );
      } else {
        await tx.$executeRaw(
          Prisma.sql`INSERT INTO dbo.almacen_secuencias (clave, prefijo, ultimo_numero, longitud_correlativo)
            VALUES ('DISTINTIVO', 'DST', 1, 6)`,
        );
      }

      const codigo = `${prefijo}-${String(nuevoNum).padStart(longitud, '0')}`;

      let firmaRemotaIdEfectivo: number | null = dto.firmaRemotaId ?? null;
      if (!firmaRemotaIdEfectivo && firmaPresencialData) {
        const tokenHashPresencial = crypto
          .createHash('sha256')
          .update(`PRESENCIAL-${dto.validacionId}-${Date.now()}-${crypto.randomUUID()}`)
          .digest('hex');
        const firmaPresRows = await tx.$queryRaw<any[]>(
          Prisma.sql`INSERT INTO dbo.distintivo_firmas_remotas (
              validacion_id, colegiado_id, dni, cip, nombre_completo, celular_destino,
              token_hash, estado, firma_base64, firma_sha256, firmado_at, expires_at, generado_por
            )
            OUTPUT INSERTED.id
            VALUES (
              ${dto.validacionId}, ${val.colegiado_id}, ${val.dni}, ${val.cip}, ${val.nombre_completo},
              ${celNorm || ''}, ${tokenHashPresencial}, 'FIRMADO',
              ${firmaPresencialData.cleanBase64}, ${firmaPresencialData.sha256},
              GETDATE(), DATEADD(DAY, 1, GETDATE()), TRY_CONVERT(INT, ${userId || null})
            )`,
        );
        firmaPresencialData && (firmaRemotaIdEfectivo = this.toNum(firmaPresRows?.[0]?.id) || null);
      }

      let ticketAutoUsadoId: number | null = null;
      let numeroValeEfectivo = rawVale;
      if (usarTicketAutomatico) {
        const tktRows = await tx.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 id, numero_ticket
            FROM dbo.distintivo_usuario_tickets WITH (UPDLOCK, ROWLOCK)
            WHERE usuario_id = TRY_CONVERT(INT, ${userId || null})
              AND estado = 'DISPONIBLE'
            ORDER BY ISNULL(numero_orden, 9223372036854775807) ASC, id ASC`,
        );
        if (!tktRows || tktRows.length === 0) {
          throw new ConflictException(
            'No tiene tickets disponibles asignados. Registre más tickets para continuar.',
          );
        }
        ticketAutoUsadoId = this.toNum(tktRows[0].id);
        numeroValeEfectivo = String(tktRows[0].numero_ticket || '').trim();
      }

      let entRows: any[];
      try {
        entRows = await tx.$queryRaw<any[]>(
          Prisma.sql`INSERT INTO dbo.distintivo_entregas (
              codigo, numero_vale, numero_padron, campana_id, validacion_id, firma_remota_id,
              colegiado_id, dni, cip, nombre_completo, capitulo,
              email_colegiado, celular_colegiado, condicion_colegiado, estado_validacion,
              fecha_entrega, estado, observaciones,
              huella_png_base64, huella_template_base64, huella_sha256,
              huella_calidad, huella_nfiq, huella_dispositivo, huella_capturada_at,
              entregado_por, local_id, almacen_id, desconto_stock, combo_id, combo_cantidad,
              tipo_entrega, autorizacion_tercero_id, codigo_verificacion_tercero,
              tercero_dni, tercero_nombre_completo, tercero_celular, tercero_parentesco,
              carta_poder_base64, carta_poder_mime, carta_poder_nombre,
              dni_colegiado_base64, dni_colegiado_mime, dni_colegiado_nombre,
              dni_tercero_base64, dni_tercero_mime, dni_tercero_nombre
            )
            OUTPUT INSERTED.id, INSERTED.codigo, INSERTED.fecha_entrega
            VALUES (
              ${codigo}, ${numeroValeEfectivo}, ${numeroPadron}, ${val.campana_id}, ${dto.validacionId}, ${firmaRemotaIdEfectivo},
              ${val.colegiado_id}, ${val.dni}, ${val.cip}, ${val.nombre_completo}, ${val.capitulo || null},
              ${emailDestinoEntrega || ''}, ${celNorm || ''}, ${val.tipo_asociado}, ${val.estado_validacion},
              GETDATE(), 'ENTREGADO', ${dto.observaciones?.trim() || null},
              ${huellaClean}, ${dto.huellaTemplateBase64?.trim() || null}, ${huellaSha256},
              ${dto.huellaCalidad ?? null}, ${dto.huellaNfiq ?? null}, ${huellaClean ? (dto.huellaDispositivo?.trim() || 'SecuGen') : 'NO_APLICA'},
              GETDATE(), TRY_CONVERT(INT, ${userId || null}),
              ${localIdEfectivo}, ${almacenIdEfectivo}, ${descontaraAlgunStock ? 1 : 0},
              ${comboInfo?.id ?? null}, ${comboInfo?.cantidad ?? null},
              ${tipoEntrega},
              ${autorizacionTercero?.id ?? null},
              ${autorizacionTercero?.codigo_verificacion ?? null},
              ${terceroDniEfectivo},
              ${terceroNombreEfectivo},
              ${terceroCelularEfectivo},
              ${terceroParentescoEfectivo},
              ${docCartaPoder?.cleanDataUri ?? null},
              ${docCartaPoder?.mimeType ?? null},
              ${docCartaPoder?.nombre ?? null},
              ${docDniColegiado?.cleanDataUri ?? null},
              ${docDniColegiado?.mimeType ?? null},
              ${docDniColegiado?.nombre ?? null},
              ${docDniTercero?.cleanDataUri ?? null},
              ${docDniTercero?.mimeType ?? null},
              ${docDniTercero?.nombre ?? null}
            )`,
        );
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (msg.includes('UQ_distintivo_entregas_numero_vale')) {
          throw new ConflictException(
            `El N° de Vale "${numeroValeEfectivo}" ya fue registrado en otra entrega.`,
          );
        }
        if (msg.includes('UQ_distintivo_entregas_numero_padron') || msg.includes('2601') || msg.includes('2627')) {
          throw new ConflictException(
            `El N° de Padrón "${numeroPadron}" ya fue registrado en otra entrega.`,
          );
        }
        throw err;
      }

      const entregaId = this.toNum(entRows[0].id);

      if (ticketAutoUsadoId) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE dbo.distintivo_usuario_tickets
            SET estado = 'USADO',
                entrega_id = ${entregaId},
                usado_at = GETDATE(),
                updated_at = GETDATE()
            WHERE id = ${ticketAutoUsadoId}`,
        );
      }

      for (const item of itemsDef) {
        let movSalidaId: number | null = null;

        if (descontarStock && almacenIdEfectivo && item.usaStock) {
          const stockAnt = stocksBloqueados.get(item.productoId) ?? 0;
          const stockPost = Number((stockAnt - item.cantidad).toFixed(4));
          await tx.$executeRaw(
            Prisma.sql`UPDATE dbo.almacen_stock
              SET stock_actual = ${stockPost}, updated_at = GETDATE()
              WHERE almacen_id = ${almacenIdEfectivo} AND producto_id = ${item.productoId}`,
          );

          const sufijoLocal = localNombreEfectivo ? ` en ${localNombreEfectivo}` : '';
          const obsMov = comboInfo
            ? `Entrega Distintivo ${codigo} (${comboInfo.nombre})${sufijoLocal} a CIP ${val.cip} (${val.nombre_completo})`
            : `Entrega Distintivo ${codigo}${sufijoLocal} a CIP ${val.cip} (${val.nombre_completo})`;

          const movRows = await tx.$queryRaw<any[]>(
            Prisma.sql`INSERT INTO dbo.almacen_movimientos (
                almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
              )
              OUTPUT INSERTED.id
              VALUES (
                ${almacenIdEfectivo}, ${item.productoId}, 'SALIDA', 'DISTINTIVO', ${entregaId},
                ${item.unidadMedidaId}, ${item.cantidad}, 1, ${item.cantidad},
                ${-item.cantidad}, ${stockAnt}, ${stockPost},
                ${obsMov.slice(0, 1000)},
                TRY_CONVERT(INT, ${userId || null})
              )`,
          );
          movSalidaId = this.toNum(movRows?.[0]?.id) || null;
        }

        await tx.$executeRaw(
          Prisma.sql`INSERT INTO dbo.distintivo_entrega_items (
              entrega_id, producto_id, producto_codigo, unidad_medida_id,
              tipo_item, nombre_item, entregado, cantidad, codigo_referencia, observacion,
              movimiento_salida_id, combo_id
            )
            VALUES (
              ${entregaId}, ${item.productoId}, ${item.productoCodigo}, ${item.unidadMedidaId},
              ${item.tipoItem}, ${item.nombreItem}, 1, ${item.cantidad}, ${item.codigoReferencia},
              ${item.observacion}, ${movSalidaId}, ${item.comboId}
            )`,
        );
      }

      if (autorizacionTercero?.id) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero
            SET estado = 'USADO', used_at = GETDATE(), updated_at = GETDATE()
            WHERE id = ${autorizacionTercero.id}`,
        );
      }

      return {
        id: entregaId,
        codigo: String(entRows[0].codigo),
        numeroVale: numeroValeEfectivo,
        fechaEntrega: new Date(entRows[0].fecha_entrega),
        firmaRemotaId: firmaRemotaIdEfectivo,
      };
    }, { maxWait: 10000, timeout: 30000 });

    const usuarioEntregaNombre = String(usuarioRows?.[0]?.nombre_completo || 'Usuario del sistema');

    // Auditoría de captura biométrica + entrega registrada
    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaCreada.id),
      changes: {
        subAction: comboInfo ? 'REGISTRAR_ENTREGA_COMBO_DISTINTIVO' : 'REGISTRAR_ENTREGA_DISTINTIVO',
        codigo: entregaCreada.codigo,
        numeroVale: rawVale,
        numeroPadron,
        cip: val.cip,
        dni: val.dni,
        condicion: val.tipo_asociado,
        localId: localIdEfectivo,
        almacenId: almacenIdEfectivo,
        descontoStock: descontaraAlgunStock,
        combo: comboInfo,
        huellaSha256,
        firmaSha256: firma?.firma_sha256 || null,
        items: itemsDef.map((i) => ({
          productoId: i.productoId,
          codigo: i.productoCodigo,
          nombre: i.nombreItem,
          cantidad: i.cantidad,
          ref: i.codigoReferencia,
        })),
      },
      ipAddress,
      userAgent,
    });

    // =========================================================================
    // NOTIFICACIÓN 1: CORREO DE CONSTANCIA EN SEGUNDO PLANO (NO BLOQUEA EL GUARDADO)
    // =========================================================================
    const asuntoEmail = `Constancia de Entrega de Distintivo — ${entregaCreada.codigo}`;
    const nombresProductosResumen = comboInfo
      ? `${comboInfo.nombre}: ${itemsDef.map((i) => `${i.cantidad}x ${i.nombreItem}`).join(', ')}`
      : itemsDef.map((i) => i.nombreItem).join(', ');

    const emailNotifRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`INSERT INTO dbo.distintivo_notificaciones (
          entrega_id, validacion_id, canal, tipo_evento, destinatario, asunto,
          mensaje_resumen, estado, intentos, ultimo_error, enviado_at, enviado_por
        )
        OUTPUT INSERTED.id
        VALUES (
          ${entregaCreada.id}, ${dto.validacionId}, 'EMAIL', 'CONFIRMACION_ENTREGA',
          ${emailDestinoEntrega || 'SIN_CORREO'}, ${asuntoEmail.slice(0, 255)},
          ${`Constancia de entrega ${entregaCreada.codigo}: ${nombresProductosResumen}`.slice(0, 1000)},
          'PENDIENTE', 0, ${null},
          ${Prisma.sql`NULL`},
          TRY_CONVERT(INT, ${userId || null})
        )`,
    );
    const emailNotifId = this.toNum(emailNotifRows?.[0]?.id, 0);

    if (tieneEmailValidoEntrega && emailNotifId > 0) {
      const usuarioEntregaNombreBg = String(usuarioRows?.[0]?.nombre_completo || 'Operador CIP');
      const itemsEmailBg = itemsDef.map((i) => ({
        tipoItem: i.tipoItem,
        nombreItem: i.nombreItem,
        entregado: true,
        cantidad: i.cantidad,
        codigoReferencia: i.codigoReferencia || null,
      }));
      // Diferir ligeramente el envío SMTP para que la respuesta HTTP retorne de inmediato
      // y nunca interfiera con el registro del siguiente colegiado.
      const timer = setTimeout(() => {
        void this.emailService
          .enviarConfirmacionEntrega({
            codigoEntrega: entregaCreada.codigo,
            nombreCompleto: String(val.nombre_completo),
            dni: String(val.dni),
            cip: String(val.cip),
            capitulo: String(val.capitulo || ''),
            emailDestino: emailDestinoEntrega,
            numeroVale: rawVale,
            numeroPadron,
            fechaEntrega: entregaCreada.fechaEntrega,
            items: itemsEmailBg,
            usuarioEntregaNombre: usuarioEntregaNombreBg,
            estadoEntrega: 'ENTREGADO',
            observaciones: dto.observaciones?.trim() || null,
          })
          .then(async (resEmail) => {
            await this.prisma.$executeRaw(
              Prisma.sql`UPDATE dbo.distintivo_notificaciones
                SET estado = ${resEmail.sent ? 'ENVIADO' : 'FALLIDO'},
                    intentos = intentos + 1,
                    ultimo_error = ${resEmail.error?.slice(0, 1000) || null},
                    enviado_at = ${resEmail.sent ? Prisma.sql`GETDATE()` : Prisma.sql`enviado_at`},
                    updated_at = GETDATE()
                WHERE id = ${emailNotifId}`,
            );
          })
          .catch(async (err: any) => {
            try {
              await this.prisma.$executeRaw(
                Prisma.sql`UPDATE dbo.distintivo_notificaciones
                  SET estado = 'FALLIDO',
                      intentos = intentos + 1,
                      ultimo_error = ${String(err?.message || 'Error en envío en segundo plano').slice(0, 1000)},
                      updated_at = GETDATE()
                  WHERE id = ${emailNotifId}`,
              );
            } catch {
              // Ignorar fallo secundario en tarea de fondo para no afectar el proceso
            }
          });
      }, 800);
      timer.unref?.();
    }

    // =========================================================================
    // NOTIFICACIÓN 2: WHATSAPP WEB SIMBÓLICO (solo por enlace wa.me, sin huella ni firma)
    // =========================================================================
    let whatsappNotifId: number | null = null;
    let waConfirm: { url: string | null } = { url: null };
    if (celNorm) {
      const mensajeWhatsapp = `Estimado(a) ${val.nombre_completo} (CIP ${val.cip}), confirmamos que ha recibido su distintivo institucional del CIP Cusco. Gracias.`;
      waConfirm = this.construirWhatsappUrl(celNorm, mensajeWhatsapp);

      const waNotifRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`INSERT INTO dbo.distintivo_notificaciones (
            entrega_id, validacion_id, canal, tipo_evento, destinatario,
            mensaje_resumen, whatsapp_url, estado, intentos, enviado_por
          )
          OUTPUT INSERTED.id
          VALUES (
            ${entregaCreada.id}, ${dto.validacionId}, 'WHATSAPP', 'CONFIRMACION_ENTREGA',
            ${celNorm}, ${mensajeWhatsapp.slice(0, 1000)}, ${waConfirm.url?.slice(0, 2000) || null},
            'PENDIENTE', 1, TRY_CONVERT(INT, ${userId || null})
          )`,
      );
      whatsappNotifId = this.toNum(waNotifRows?.[0]?.id) || null;
    }

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'distintivo_notificacion',
      entityId: String(entregaCreada.id),
      changes: {
        subAction: 'NOTIFICACIONES_POST_ENTREGA',
        emailEstado: tieneEmailValidoEntrega ? 'PENDIENTE' : 'OMITIDO',
        emailError: null,
        whatsappEstado: celNorm ? 'PENDIENTE' : 'OMITIDO',
        whatsappNotifId,
      },
      ipAddress,
      userAgent,
    });

    return {
      id: entregaCreada.id,
      codigo: entregaCreada.codigo,
      numeroVale: entregaCreada.numeroVale || rawVale,
      numeroPadron,
      campanaId: this.toNum(val.campana_id),
      validacionId: dto.validacionId,
      firmaRemotaId: entregaCreada.firmaRemotaId,
      colegiadoId: String(val.colegiado_id),
      dni: String(val.dni),
      cip: String(val.cip),
      nombreCompleto: String(val.nombre_completo),
      capitulo: String(val.capitulo || ''),
      emailColegiado: emailDestinoEntrega || '',
      celularColegiado: celNorm,
      condicionColegiado: String(val.tipo_asociado),
      estadoValidacion: String(val.estado_validacion),
      fechaEntrega: this.toLimaIso(entregaCreada.fechaEntrega),
      estado: 'ENTREGADO' as const,
      tipoEntrega,
      entregadoPorNombre: usuarioEntregaNombre,
      notificacionEmail: {
        id: null as number | null,
        estado: 'PENDIENTE',
        intentos: 0,
        enviadoAt: null as string | null,
        ultimoError: null as string | null,
      },
      notificacionWhatsapp: {
        id: whatsappNotifId,
        estado: celNorm ? 'PENDIENTE' : 'OMITIDO',
        whatsappUrl: waConfirm.url || null,
      },
    };
  }

  async obtenerEntregaDetalle(entregaId: number) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1
          e.*,
          u.nombre_completo AS entregado_por_nombre,
          ua.nombre_completo AS anulado_por_nombre,
          f.firma_base64,
          f.firma_sha256,
          f.firmado_at,
          f.firmado_ip,
          ISNULL((
            SELECT id, producto_id AS productoId, producto_codigo AS productoCodigo,
                   tipo_item AS tipoItem, nombre_item AS nombreItem, entregado, cantidad,
                   codigo_referencia AS codigoReferencia, observacion
            FROM dbo.distintivo_entrega_items
            WHERE entrega_id = e.id
            ORDER BY id ASC
            FOR JSON PATH
          ), '[]') AS items_json,
          ISNULL((
            SELECT id, canal, tipo_evento AS tipoEvento, destinatario, asunto,
                   mensaje_resumen AS mensajeResumen, whatsapp_url AS whatsappUrl,
                   estado, intentos, ultimo_error AS ultimoError, enviado_at AS enviadoAt,
                   created_at AS createdAt
            FROM dbo.distintivo_notificaciones
            WHERE entrega_id = e.id
            ORDER BY id DESC
            FOR JSON PATH
          ), '[]') AS notificaciones_json
        FROM dbo.distintivo_entregas e
        LEFT JOIN dbo.distintivo_firmas_remotas f ON f.id = e.firma_remota_id
        LEFT JOIN dbo.usuarios u ON u.id = e.entregado_por
        LEFT JOIN dbo.usuarios ua ON ua.id = e.anulado_por
        WHERE e.id = ${entregaId}`,
    );

    const r = rows?.[0];
    if (!r) {
      throw new NotFoundException(`No se encontró la entrega de distintivo #${entregaId}.`);
    }

    const items = JSON.parse(r.items_json || '[]');
    const notificaciones = JSON.parse(r.notificaciones_json || '[]');
    const notifEmail = notificaciones.find((n: any) => n.canal === 'EMAIL') || null;
    const notifWa = notificaciones.find((n: any) => n.canal === 'WHATSAPP') || null;

    return {
      id: this.toNum(r.id),
      codigo: String(r.codigo),
      numeroVale: r.numero_vale ? String(r.numero_vale) : null,
      numeroPadron: r.numero_padron ? String(r.numero_padron) : null,
      campanaId: this.toNum(r.campana_id),
      validacionId: this.toNum(r.validacion_id),
      firmaRemotaId: r.firma_remota_id ? this.toNum(r.firma_remota_id) : null,
      colegiadoId: String(r.colegiado_id),
      dni: String(r.dni),
      cip: String(r.cip),
      nombreCompleto: String(r.nombre_completo),
      capitulo: String(r.capitulo || ''),
      emailColegiado: String(r.email_colegiado),
      celularColegiado: String(r.celular_colegiado),
      condicionColegiado: String(r.condicion_colegiado),
      estadoValidacion: String(r.estado_validacion),
      fechaEntrega: this.toLimaIso(r.fecha_entrega),
      estado: String(r.estado) as 'ENTREGADO' | 'ANULADO',
      tipoEntrega: (String(r.tipo_entrega || 'TITULAR') === 'TERCERO' ? 'TERCERO' : 'TITULAR') as 'TITULAR' | 'TERCERO',
      codigoVerificacionTercero: r.codigo_verificacion_tercero ? String(r.codigo_verificacion_tercero) : null,
      terceroDni: r.tercero_dni ? String(r.tercero_dni) : null,
      terceroNombreCompleto: r.tercero_nombre_completo ? String(r.tercero_nombre_completo) : null,
      terceroCelular: r.tercero_celular ? String(r.tercero_celular) : null,
      terceroParentesco: r.tercero_parentesco ? String(r.tercero_parentesco) : null,
      tieneCartaPoder: this.toBool(r.tiene_carta_poder),
      tieneDniColegiado: this.toBool(r.tiene_dni_colegiado),
      tieneDniTercero: this.toBool(r.tiene_dni_tercero),
      regularizacionTerceroHabilitada: this.toBool(r.regularizacion_tercero_habilitada),
      cartaPoderNombre: r.carta_poder_nombre ? String(r.carta_poder_nombre) : null,
      dniColegiadoNombre: r.dni_colegiado_nombre ? String(r.dni_colegiado_nombre) : null,
      dniTerceroNombre: r.dni_tercero_nombre ? String(r.dni_tercero_nombre) : null,
      observaciones: r.observaciones || null,
      motivoAnulacion: r.motivo_anulacion || null,
      entregadoPor: r.entregado_por ? String(r.entregado_por) : null,
      entregadoPorNombre: String(r.entregado_por_nombre || 'Usuario del sistema'),
      anuladoPorNombre: r.anulado_por_nombre || null,
      anuladoAt: r.anulado_at ? this.toLimaIso(r.anulado_at) : null,
      huella: {
        pngBase64: String(r.huella_png_base64 || ''),
        sha256: String(r.huella_sha256 || ''),
        calidad: r.huella_calidad !== null ? this.toNum(r.huella_calidad) : null,
        nfiq: r.huella_nfiq !== null ? this.toNum(r.huella_nfiq) : null,
        dispositivo: r.huella_dispositivo || 'SecuGen',
        capturadaAt: r.huella_capturada_at ? this.toLimaIso(r.huella_capturada_at) : null,
      },
      firma: {
        base64: String(r.firma_base64 || ''),
        sha256: String(r.firma_sha256 || ''),
        firmadoAt: r.firmado_at ? this.toLimaIso(r.firmado_at) : null,
        firmadoIp: r.firmado_ip || null,
      },
      items,
      notificaciones,
      notificacionEmail: notifEmail,
      notificacionWhatsapp: notifWa,
    };
  }

  async confirmarWhatsappEnviado(
    notificacionId: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, entrega_id, canal, destinatario, estado, intentos, whatsapp_url
        FROM dbo.distintivo_notificaciones
        WHERE id = ${notificacionId} AND canal = 'WHATSAPP'`,
    );
    const n = rows?.[0];
    if (!n) {
      throw new NotFoundException('La notificación de WhatsApp indicada no existe.');
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_notificaciones
        SET estado = 'ENVIADO',
            enviado_at = GETDATE(),
            enviado_por = TRY_CONVERT(INT, ${userId || null}),
            updated_at = GETDATE()
        WHERE id = ${notificacionId}`,
    );

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'distintivo_notificacion',
      entityId: String(notificacionId),
      changes: {
        subAction: 'CONFIRMAR_ENVIO_WHATSAPP_WEB',
        entregaId: n.entrega_id,
        destinatario: n.destinatario,
      },
      ipAddress,
      userAgent,
    });

    return { id: notificacionId, estado: 'ENVIADO', whatsappUrl: n.whatsapp_url };
  }

  async reenviarNotificacion(
    entregaId: number,
    dto: ReenviarNotificacionDistintivoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const entrega = await this.obtenerEntregaDetalle(entregaId);

    if (dto.canal === 'EMAIL') {
      const resEmail = await this.emailService.enviarConfirmacionEntrega({
        codigoEntrega: entrega.codigo,
        nombreCompleto: entrega.nombreCompleto,
        dni: entrega.dni,
        cip: entrega.cip,
        capitulo: entrega.capitulo,
        emailDestino: entrega.emailColegiado,
        numeroVale: entrega.numeroVale,
        numeroPadron: entrega.numeroPadron,
        fechaEntrega: new Date(entrega.fechaEntrega),
        items: entrega.items,
        usuarioEntregaNombre: entrega.entregadoPorNombre,
        estadoEntrega: entrega.estado,
        observaciones: entrega.observaciones,
      });

      const prevEmail = entrega.notificacionEmail;
      if (prevEmail?.id) {
        await this.prisma.$executeRaw(
          Prisma.sql`UPDATE dbo.distintivo_notificaciones
            SET estado = ${resEmail.sent ? 'ENVIADO' : 'FALLIDO'},
                intentos = intentos + 1,
                ultimo_error = ${resEmail.error?.slice(0, 1000) || null},
                enviado_at = ${resEmail.sent ? Prisma.sql`GETDATE()` : Prisma.sql`enviado_at`},
                enviado_por = TRY_CONVERT(INT, ${userId || null}),
                updated_at = GETDATE()
            WHERE id = ${prevEmail.id}`,
        );
      } else {
        await this.prisma.$executeRaw(
          Prisma.sql`INSERT INTO dbo.distintivo_notificaciones (
              entrega_id, validacion_id, canal, tipo_evento, destinatario, asunto,
              mensaje_resumen, estado, intentos, ultimo_error, enviado_at, enviado_por
            )
            VALUES (
              ${entregaId}, ${entrega.validacionId}, 'EMAIL', 'CONFIRMACION_ENTREGA',
              ${entrega.emailColegiado}, ${resEmail.asunto.slice(0, 255)},
              ${`Reenvío constancia ${entrega.codigo}`},
              ${resEmail.sent ? 'ENVIADO' : 'FALLIDO'}, 1, ${resEmail.error?.slice(0, 1000) || null},
              ${resEmail.sent ? Prisma.sql`GETDATE()` : Prisma.sql`NULL`},
              TRY_CONVERT(INT, ${userId || null})
            )`,
        );
      }

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'distintivo_notificacion',
        entityId: String(entregaId),
        changes: {
          subAction: 'REENVIAR_CORREO_DISTINTIVO',
          destinatario: entrega.emailColegiado,
          enviado: resEmail.sent,
          error: resEmail.error,
        },
        ipAddress,
        userAgent,
      });

      return {
        canal: 'EMAIL',
        sent: resEmail.sent,
        error: resEmail.error,
        entrega: await this.obtenerEntregaDetalle(entregaId),
      };
    }

    // WHATSAPP Web
    const mensajeWhatsapp = `Estimado(a) ${entrega.nombreCompleto} (CIP ${entrega.cip}), confirmamos que ha recibido su distintivo institucional del CIP Cusco. Gracias.`;
    const wa = this.construirWhatsappUrl(entrega.celularColegiado, mensajeWhatsapp);
    if (!wa.url) {
      throw new BadRequestException('El colegiado no cuenta con un número de celular válido.');
    }

    const prevWa = entrega.notificacionWhatsapp;
    if (prevWa?.id) {
      await this.prisma.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_notificaciones
          SET estado = 'ENVIADO',
              intentos = intentos + 1,
              whatsapp_url = ${wa.url.slice(0, 2000)},
              enviado_at = GETDATE(),
              enviado_por = TRY_CONVERT(INT, ${userId || null}),
              updated_at = GETDATE()
          WHERE id = ${prevWa.id}`,
      );
    } else {
      await this.prisma.$executeRaw(
        Prisma.sql`INSERT INTO dbo.distintivo_notificaciones (
            entrega_id, validacion_id, canal, tipo_evento, destinatario,
            mensaje_resumen, whatsapp_url, estado, intentos, enviado_at, enviado_por
          )
          VALUES (
            ${entregaId}, ${entrega.validacionId}, 'WHATSAPP', 'CONFIRMACION_ENTREGA',
            ${wa.celularNormalizado}, ${mensajeWhatsapp.slice(0, 1000)}, ${wa.url.slice(0, 2000)},
            'ENVIADO', 1, GETDATE(), TRY_CONVERT(INT, ${userId || null})
          )`,
      );
    }

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'distintivo_notificacion',
      entityId: String(entregaId),
      changes: {
        subAction: 'REENVIAR_WHATSAPP_WEB_DISTINTIVO',
        destinatario: wa.celularNormalizado,
      },
      ipAddress,
      userAgent,
    });

    return {
      canal: 'WHATSAPP',
      sent: true,
      whatsappUrl: wa.url,
      entrega: await this.obtenerEntregaDetalle(entregaId),
    };
  }

  async anularEntrega(
    entregaId: number,
    dto: AnularEntregaDistintivoDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const entrega = await this.obtenerEntregaDetalle(entregaId);
    if (entrega.estado === 'ANULADO') {
      throw new ConflictException('Esta entrega ya se encuentra anulada.');
    }

    await this.prisma.$transaction(async (tx) => {
      const entMetaRows = await tx.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 almacen_id, desconto_stock FROM dbo.distintivo_entregas WHERE id = ${entregaId}`,
      );
      const almacenId = entMetaRows?.[0]?.almacen_id ? this.toNum(entMetaRows[0].almacen_id) : null;
      const descontoStock = this.toBool(entMetaRows?.[0]?.desconto_stock);

      if (descontoStock && almacenId) {
        const itemsRows = await tx.$queryRaw<any[]>(
          Prisma.sql`SELECT id, producto_id, unidad_medida_id, cantidad, movimiento_salida_id
            FROM dbo.distintivo_entrega_items
            WHERE entrega_id = ${entregaId} AND producto_id IS NOT NULL AND movimiento_salida_id IS NOT NULL`,
        );

        for (const it of itemsRows) {
          const prodId = this.toNum(it.producto_id);
          const umId = this.toNum(it.unidad_medida_id);
          const cant = this.toNum(it.cantidad);
          const stkRows = await tx.$queryRaw<any[]>(
            Prisma.sql`SELECT stock_actual FROM dbo.almacen_stock WITH (UPDLOCK, HOLDLOCK)
              WHERE almacen_id = ${almacenId} AND producto_id = ${prodId}`,
          );
          const stockAnt = stkRows?.length > 0 ? this.toNum(stkRows[0].stock_actual, 0) : 0;
          const stockPost = Number((stockAnt + cant).toFixed(4));

          if (stkRows?.length > 0) {
            await tx.$executeRaw(
              Prisma.sql`UPDATE dbo.almacen_stock SET stock_actual = ${stockPost}, updated_at = GETDATE()
                WHERE almacen_id = ${almacenId} AND producto_id = ${prodId}`,
            );
          } else {
            await tx.$executeRaw(
              Prisma.sql`INSERT INTO dbo.almacen_stock (almacen_id, producto_id, stock_actual)
                VALUES (${almacenId}, ${prodId}, ${stockPost})`,
            );
          }

          const movRevRows = await tx.$queryRaw<any[]>(
            Prisma.sql`INSERT INTO dbo.almacen_movimientos (
                almacen_id, producto_id, tipo_movimiento, referencia_tipo, referencia_id,
                unidad_medida_id, cantidad_movimiento, factor_conversion, cantidad_base,
                variacion_stock, stock_anterior, stock_posterior, observacion, usuario_id
              )
              OUTPUT INSERTED.id
              VALUES (
                ${almacenId}, ${prodId}, 'INGRESO', 'DISTINTIVO', ${entregaId},
                ${umId}, ${cant}, 1, ${cant},
                ${cant}, ${stockAnt}, ${stockPost},
                ${`Reversión por anulación de Distintivo ${entrega.codigo}: ${dto.motivoAnulacion.trim()}`.slice(0, 1000)},
                TRY_CONVERT(INT, ${userId || null})
              )`,
          );
          const movRevId = this.toNum(movRevRows?.[0]?.id) || null;
          await tx.$executeRaw(
            Prisma.sql`UPDATE dbo.distintivo_entrega_items
              SET movimiento_reversion_id = ${movRevId}, updated_at = GETDATE()
              WHERE id = ${this.toNum(it.id)}`,
          );
        }
      }

      await tx.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_entregas
          SET estado = 'ANULADO',
              motivo_anulacion = ${dto.motivoAnulacion.trim()},
              anulado_por = TRY_CONVERT(INT, ${userId || null}),
              anulado_at = GETDATE(),
              updated_at = GETDATE()
          WHERE id = ${entregaId}`,
      );
    });

    await this.auditService.log({
      userId,
      action: 'DELETE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'ANULAR_ENTREGA_DISTINTIVO',
        codigo: entrega.codigo,
        cip: entrega.cip,
        motivoAnulacion: dto.motivoAnulacion.trim(),
      },
      ipAddress,
      userAgent,
    });

    return this.obtenerEntregaDetalle(entregaId);
  }

  async actualizarDatosTerceroEntrega(
    entregaId: number,
    dto: {
      terceroDni?: string;
      terceroNombreCompleto?: string;
      terceroParentesco?: string;
      terceroCelular?: string;
      observaciones?: string;
    },
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const entrega = await this.obtenerEntregaDetalle(entregaId);
    if (entrega.estado === 'ANULADO') {
      throw new ConflictException('No se puede modificar una entrega anulada.');
    }

    const userRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 u.id, UPPER(ISNULL(r.codigo, '')) AS rol
        FROM dbo.usuarios u
        LEFT JOIN dbo.roles r ON r.id = u.rol_id
        WHERE u.id = TRY_CONVERT(INT, ${userId || null})`,
    );
    const rol = String(userRows?.[0]?.rol || '');
    const esAdmin = rol === 'ADMINISTRADOR' || rol === 'SUPER_ADMINISTRADOR';
    let sedeRegularizarActivo = false;
    if (!esAdmin) {
      const locRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 ISNULL(l.regularizar_tercero_activo, 0) AS regularizarTerceroActivo
          FROM dbo.distintivo_entregas e
          INNER JOIN dbo.locales l ON l.id = e.local_id
          WHERE e.id = ${entregaId}`,
      );
      sedeRegularizarActivo = this.toBool(locRows?.[0]?.regularizarTerceroActivo);
    }
    const esMismoOperador = String(entrega.entregadoPor || '') === String(userId || '');
    const esMismoOperadorHabilitado =
      esMismoOperador &&
      (Boolean(entrega.regularizacionTerceroHabilitada) || sedeRegularizarActivo);

    if (!esAdmin && !esMismoOperadorHabilitado) {
      throw new ForbiddenException(
        'Solo un Administrador o un operador habilitado en Configuración puede editar los datos del tercero.',
      );
    }

    const tDniClean = dto.terceroDni !== undefined ? dto.terceroDni.trim() || null : entrega.terceroDni || null;
    const tNomClean =
      dto.terceroNombreCompleto !== undefined
        ? dto.terceroNombreCompleto.trim() || null
        : entrega.terceroNombreCompleto || null;
    const tParClean =
      dto.terceroParentesco !== undefined
        ? dto.terceroParentesco.trim() || null
        : entrega.terceroParentesco || null;
    const tCelClean =
      dto.terceroCelular !== undefined
        ? dto.terceroCelular.trim() || null
        : entrega.terceroCelular || null;
    const obsClean =
      dto.observaciones !== undefined
        ? dto.observaciones.trim() || null
        : entrega.observaciones || null;

    if (tDniClean || tNomClean) {
      this.validarTerceroDistintoAlColegiado(
        tDniClean,
        tNomClean,
        entrega.dni,
        entrega.nombreCompleto,
      );
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_entregas
        SET tercero_dni = ${tDniClean},
            tercero_nombre_completo = ${tNomClean},
            tercero_parentesco = ${tParClean},
            tercero_celular = ${tCelClean},
            observaciones = ${obsClean},
            updated_at = GETDATE()
        WHERE id = ${entregaId}`,
    );

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'ACTUALIZAR_DATOS_TERCERO',
        codigo: entrega.codigo,
        anterior: {
          terceroDni: entrega.terceroDni || null,
          terceroNombreCompleto: entrega.terceroNombreCompleto || null,
          terceroParentesco: entrega.terceroParentesco || null,
          terceroCelular: entrega.terceroCelular || null,
        },
        nuevo: {
          terceroDni: tDniClean,
          terceroNombreCompleto: tNomClean,
          terceroParentesco: tParClean,
          terceroCelular: tCelClean,
        },
      },
      ipAddress,
      userAgent,
    });

    return this.obtenerEntregaDetalle(entregaId);
  }

  async habilitarRegularizacionTercero(
    entregaId: number,
    habilitado: boolean,
    adminUserId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const entrega = await this.obtenerEntregaDetalle(entregaId);
    if (entrega.estado === 'ANULADO') {
      throw new ConflictException('No se puede habilitar regularización sobre una entrega anulada.');
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_entregas
        SET regularizacion_tercero_habilitada = ${habilitado ? 1 : 0},
            updated_at = GETDATE()
        WHERE id = ${entregaId}`,
    );

    await this.auditService.log({
      userId: adminUserId,
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: habilitado
          ? 'HABILITAR_REGULARIZACION_TERCERO'
          : 'DESHABILITAR_REGULARIZACION_TERCERO',
        codigo: entrega.codigo,
        operadorDestino: entrega.entregadoPor,
      },
      ipAddress,
      userAgent,
    });

    return {
      id: entregaId,
      regularizacionTerceroHabilitada: habilitado,
    };
  }

  async regularizarEntregaTercero(
    entregaId: number,
    dto: {
      terceroDni?: string;
      terceroNombreCompleto?: string;
      terceroCelular?: string;
      terceroParentesco?: string;
      cartaPoderBase64: string;
      cartaPoderNombre?: string;
      dniColegiadoBase64: string;
      dniColegiadoNombre?: string;
      dniTerceroBase64: string;
      dniTerceroNombre?: string;
      observaciones?: string;
    },
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const entrega = await this.obtenerEntregaDetalle(entregaId);
    if (entrega.estado === 'ANULADO') {
      throw new ConflictException('No se puede regularizar una entrega anulada.');
    }

    const userRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 u.id, UPPER(ISNULL(r.codigo, '')) AS rol
        FROM dbo.usuarios u
        LEFT JOIN dbo.roles r ON r.id = u.rol_id
        WHERE u.id = TRY_CONVERT(INT, ${userId || null})`,
    );
    const rol = String(userRows?.[0]?.rol || '');
    const esAdmin = rol === 'ADMINISTRADOR' || rol === 'SUPER_ADMINISTRADOR';
    let sedeRegularizarActivo = false;
    if (!esAdmin) {
      const locRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 ISNULL(l.regularizar_tercero_activo, 0) AS regularizarTerceroActivo
          FROM dbo.distintivo_entregas e
          INNER JOIN dbo.locales l ON l.id = e.local_id
          WHERE e.id = ${entregaId}`,
      );
      sedeRegularizarActivo = this.toBool(locRows?.[0]?.regularizarTerceroActivo);
    }
    const esMismoOperador = String(entrega.entregadoPor || '') === String(userId || '');
    const esMismoOperadorHabilitado =
      esMismoOperador &&
      (Boolean(entrega.regularizacionTerceroHabilitada) || sedeRegularizarActivo);

    if (!esAdmin && !esMismoOperadorHabilitado) {
      throw new ForbiddenException(
        'Solo un Administrador o el usuario habilitado en Configuración puede regularizar esta entrega a Tercero.',
      );
    }

    const tDniClean = dto.terceroDni?.trim() || null;
    const tNomClean = dto.terceroNombreCompleto?.trim() || null;
    if (tDniClean || tNomClean) {
      this.validarTerceroDistintoAlColegiado(
        tDniClean,
        tNomClean,
        entrega.dni,
        entrega.nombreCompleto,
      );
    }

    const docCarta = this.validarArchivoAdjuntoBase64(dto.cartaPoderBase64, 'Carta Poder');
    const docDniCol = this.validarArchivoAdjuntoBase64(
      dto.dniColegiadoBase64,
      'copia del DNI del colegiado',
    );
    const docDniTer = this.validarArchivoAdjuntoBase64(
      dto.dniTerceroBase64,
      'copia del DNI de quien recoge',
    );

    const obsNueva = dto.observaciones?.trim()
      ? [entrega.observaciones, dto.observaciones.trim()].filter(Boolean).join(' • ')
      : entrega.observaciones || null;

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_entregas
        SET tipo_entrega = 'TERCERO',
            tercero_dni = COALESCE(${tDniClean}, tercero_dni),
            tercero_nombre_completo = COALESCE(${tNomClean}, tercero_nombre_completo),
            tercero_celular = COALESCE(${dto.terceroCelular?.trim() || null}, tercero_celular),
            tercero_parentesco = COALESCE(${dto.terceroParentesco?.trim() || null}, tercero_parentesco),
            carta_poder_base64 = ${docCarta.cleanDataUri},
            carta_poder_mime = ${docCarta.mimeType},
            carta_poder_nombre = ${(dto.cartaPoderNombre?.trim() || 'carta-poder').slice(0, 200)},
            dni_colegiado_base64 = ${docDniCol.cleanDataUri},
            dni_colegiado_mime = ${docDniCol.mimeType},
            dni_colegiado_nombre = ${(dto.dniColegiadoNombre?.trim() || 'dni-colegiado').slice(0, 200)},
            dni_tercero_base64 = ${docDniTer.cleanDataUri},
            dni_tercero_mime = ${docDniTer.mimeType},
            dni_tercero_nombre = ${(dto.dniTerceroNombre?.trim() || 'dni-tercero').slice(0, 200)},
            observaciones = ${obsNueva},
            regularizacion_tercero_habilitada = 0,
            updated_at = GETDATE()
        WHERE id = ${entregaId}`,
    );

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'REGULARIZAR_ENTREGA_TERCERO',
        codigo: entrega.codigo,
        tipoEntregaAnterior: entrega.tipoEntrega,
        terceroDni: tDniClean,
        terceroNombreCompleto: tNomClean,
      },
      ipAddress,
      userAgent,
    });

    return this.obtenerEntregaDetalle(entregaId);
  }

  async cambiarEntregaATitular(
    entregaId: number,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const entrega = await this.obtenerEntregaDetalle(entregaId);
    if (entrega.estado === 'ANULADO') {
      throw new ConflictException('No se puede modificar una entrega anulada.');
    }

    const userRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 u.id, UPPER(ISNULL(r.codigo, '')) AS rol
        FROM dbo.usuarios u
        LEFT JOIN dbo.roles r ON r.id = u.rol_id
        WHERE u.id = TRY_CONVERT(INT, ${userId || null})`,
    );
    const rol = String(userRows?.[0]?.rol || '');
    const esAdmin = rol === 'ADMINISTRADOR' || rol === 'SUPER_ADMINISTRADOR';
    let sedeRegularizarActivo = false;
    if (!esAdmin) {
      const locRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 ISNULL(l.regularizar_tercero_activo, 0) AS regularizarTerceroActivo
          FROM dbo.distintivo_entregas e
          INNER JOIN dbo.locales l ON l.id = e.local_id
          WHERE e.id = ${entregaId}`,
      );
      sedeRegularizarActivo = this.toBool(locRows?.[0]?.regularizarTerceroActivo);
    }
    const esMismoOperadorHabilitado =
      sedeRegularizarActivo && String(entrega.entregadoPor || '') === String(userId || '');

    if (!esAdmin && !esMismoOperadorHabilitado) {
      throw new ForbiddenException(
        'Solo un Administrador o un operador habilitado en Configuración puede cambiar la entrega a Titular.',
      );
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_entregas
        SET tipo_entrega = 'TITULAR',
            updated_at = GETDATE()
        WHERE id = ${entregaId}`,
    );

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'CAMBIAR_TERCERO_A_TITULAR',
        codigo: entrega.codigo,
        tipoEntregaAnterior: entrega.tipoEntrega,
      },
      ipAddress,
      userAgent,
    });

    return this.obtenerEntregaDetalle(entregaId);
  }

  async obtenerReporteEntregas(
    query: ListarReporteDistintivoQueryDto,
    options: { incluirImagenes?: boolean; maxLimitOverride?: number; userId?: string } = {},
  ) {
    const page = query.page || 1;
    const limit = options.maxLimitOverride ?? (query.limit || 15);
    const offset = (page - 1) * limit;
    const estado = query.estado || 'TODOS';
    const estadoEmail = query.estadoEmail || 'TODOS';
    const estadoWhatsapp = query.estadoWhatsapp || 'TODOS';

    const dni = query.dni?.trim() || null;
    const cip = query.cip?.trim() || null;
    const nombre = query.nombre?.trim() || null;
    const capitulo = query.capitulo?.trim() || null;
    const condicion = query.condicion?.trim() || null;
    const alcance = await this.resolverAlcanceSedeUsuario(options.userId);
    const usuarioId =
      !alcance.esAdminMultiSede && options.userId && Number(options.userId) > 0
        ? String(options.userId).trim()
        : (query.usuarioId?.trim() || null);
    const localId =
      !alcance.esAdminMultiSede && alcance.localId !== null
        ? alcance.localId
        : (query.localId ?? null);
    const fechaDesde = query.fechaDesde ? query.fechaDesde.slice(0, 10) : null;
    const fechaHasta = query.fechaHasta ? query.fechaHasta.slice(0, 10) : null;
    const tipoEntregaFiltro = query.tipoEntrega || 'TODOS';
    const cartaPoderFiltro = query.cartaPoder || 'TODOS';
    const codigoVerifFiltro = query.codigoVerificacion?.trim() || null;
    const numeroValeFiltro = query.numeroVale?.trim() || null;

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`WITH Base AS (
        SELECT
          e.id, e.codigo, e.numero_vale, e.numero_padron, e.colegiado_id, e.dni, e.cip, e.nombre_completo,
          ISNULL(e.capitulo, '') AS capitulo,
          e.email_colegiado, e.celular_colegiado, e.condicion_colegiado,
          e.estado_validacion, e.fecha_entrega, e.estado, e.observaciones, e.motivo_anulacion,
          ISNULL(e.tipo_entrega, 'TITULAR') AS tipo_entrega,
          e.codigo_verificacion_tercero,
          e.tercero_dni, e.tercero_nombre_completo, e.tercero_celular, e.tercero_parentesco,
          CASE WHEN LEN(ISNULL(e.carta_poder_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_carta_poder,
          CASE WHEN LEN(ISNULL(e.dni_colegiado_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_colegiado,
          CASE WHEN LEN(ISNULL(e.dni_tercero_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_tercero,
          ISNULL(e.regularizacion_tercero_habilitada, 0) AS regularizacion_tercero_habilitada,
          e.carta_poder_nombre, e.dni_colegiado_nombre, e.dni_tercero_nombre,
          e.local_id,
          loc.codigo AS local_codigo,
          loc.nombre AS local_nombre,
          alm.nombre AS almacen_nombre,
          CAST(e.entregado_por AS NVARCHAR(36)) AS entregado_por,
          ISNULL(u.nombre_completo, 'Sistema') AS entregado_por_nombre,
          ${options.incluirImagenes !== false ? Prisma.sql`e.huella_png_base64` : Prisma.sql`''`} AS huella_png_base64,
          CASE WHEN LEN(ISNULL(e.huella_png_base64, '')) > 0 THEN 1 ELSE 0 END AS huella_registrada,
          e.huella_calidad, e.huella_dispositivo,
          ${options.incluirImagenes !== false ? Prisma.sql`f.firma_base64` : Prisma.sql`''`} AS firma_base64,
          CASE WHEN LEN(ISNULL(f.firma_base64, '')) > 0 THEN 1 ELSE 0 END AS firma_registrada,
          f.firmado_at,
          ne.id AS email_notif_id,
          ISNULL(ne.estado, 'PENDIENTE') AS email_estado,
          ISNULL(ne.intentos, 0) AS email_intentos,
          ne.enviado_at AS email_enviado_at,
          ne.ultimo_error AS email_error,
          nw.id AS wa_notif_id,
          ISNULL(nw.estado, 'PENDIENTE') AS wa_estado,
          ISNULL(nw.intentos, 0) AS wa_intentos,
          nw.enviado_at AS wa_enviado_at,
          nw.whatsapp_url AS wa_url,
          ISNULL((
            SELECT tipo_item AS tipoItem, nombre_item AS nombreItem, entregado, cantidad, codigo_referencia AS codigoReferencia
            FROM dbo.distintivo_entrega_items
            WHERE entrega_id = e.id
            ORDER BY id ASC
            FOR JSON PATH
          ), '[]') AS items_json
        FROM dbo.distintivo_entregas e
        LEFT JOIN dbo.distintivo_firmas_remotas f ON f.id = e.firma_remota_id
        LEFT JOIN dbo.locales loc ON loc.id = e.local_id
        LEFT JOIN dbo.almacen_ubicaciones alm ON alm.id = e.almacen_id
        LEFT JOIN dbo.usuarios u ON u.id = e.entregado_por
        OUTER APPLY (
          SELECT TOP 1 id, estado, intentos, enviado_at, ultimo_error
          FROM dbo.distintivo_notificaciones
          WHERE entrega_id = e.id AND canal = 'EMAIL'
          ORDER BY id DESC
        ) ne
        OUTER APPLY (
          SELECT TOP 1 id, estado, intentos, enviado_at, whatsapp_url
          FROM dbo.distintivo_notificaciones
          WHERE entrega_id = e.id AND canal = 'WHATSAPP'
          ORDER BY id DESC
        ) nw
        WHERE (${estado} = 'TODOS' OR e.estado = ${estado})
          ${localId !== null ? Prisma.sql`AND e.local_id = ${localId}` : Prisma.empty}
          ${dni ? Prisma.sql`AND e.dni LIKE N'%' + ${dni} + N'%'` : Prisma.empty}
          ${cip ? Prisma.sql`AND e.cip LIKE N'%' + ${cip} + N'%'` : Prisma.empty}
          ${nombre ? Prisma.sql`AND e.nombre_completo LIKE N'%' + ${nombre} + N'%'` : Prisma.empty}
          ${capitulo ? Prisma.sql`AND e.capitulo LIKE N'%' + ${capitulo} + N'%'` : Prisma.empty}
          ${condicion && condicion !== 'TODOS' ? Prisma.sql`AND e.condicion_colegiado = ${condicion}` : Prisma.empty}
          ${usuarioId ? Prisma.sql`AND e.entregado_por = TRY_CONVERT(INT, ${usuarioId})` : Prisma.empty}
          ${fechaDesde ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) >= TRY_CONVERT(DATE, ${fechaDesde})` : Prisma.empty}
          ${fechaHasta ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) <= TRY_CONVERT(DATE, ${fechaHasta})` : Prisma.empty}
          AND (${estadoEmail} = 'TODOS' OR ISNULL(ne.estado, 'PENDIENTE') = ${estadoEmail})
          AND (${estadoWhatsapp} = 'TODOS' OR ISNULL(nw.estado, 'PENDIENTE') = ${estadoWhatsapp})
          AND (${tipoEntregaFiltro} = 'TODOS' OR ISNULL(e.tipo_entrega, 'TITULAR') = ${tipoEntregaFiltro})
          ${
            cartaPoderFiltro === 'CON'
              ? Prisma.sql`AND LEN(ISNULL(e.carta_poder_base64, '')) > 0`
              : cartaPoderFiltro === 'SIN'
                ? Prisma.sql`AND LEN(ISNULL(e.carta_poder_base64, '')) = 0`
                : Prisma.empty
          }
          ${
            codigoVerifFiltro
              ? Prisma.sql`AND (e.codigo_verificacion_tercero LIKE N'%' + ${codigoVerifFiltro} + N'%' OR e.codigo LIKE N'%' + ${codigoVerifFiltro} + N'%')`
              : Prisma.empty
          }
          ${
            numeroValeFiltro
              ? Prisma.sql`AND e.numero_vale LIKE N'%' + ${numeroValeFiltro} + N'%'`
              : Prisma.empty
          }
      )
      SELECT
        *,
        COUNT(*) OVER() AS total_registros,
        SUM(CASE WHEN estado = 'ENTREGADO' THEN 1 ELSE 0 END) OVER() AS total_entregados,
        SUM(CASE WHEN estado = 'ANULADO' THEN 1 ELSE 0 END) OVER() AS total_anulados,
        SUM(CASE WHEN condicion_colegiado = 'ORDINARIO' AND estado = 'ENTREGADO' THEN 1 ELSE 0 END) OVER() AS total_ordinarios,
        SUM(CASE WHEN condicion_colegiado = 'VITALICIO' AND estado = 'ENTREGADO' THEN 1 ELSE 0 END) OVER() AS total_vitalicios,
        SUM(CASE WHEN email_estado = 'ENVIADO' THEN 1 ELSE 0 END) OVER() AS total_email_enviados,
        SUM(CASE WHEN wa_estado = 'ENVIADO' THEN 1 ELSE 0 END) OVER() AS total_wa_enviados,
        SUM(CASE WHEN tiene_carta_poder = 1 AND estado = 'ENTREGADO' THEN 1 ELSE 0 END) OVER() AS total_con_carta_poder,
        SUM(CASE WHEN tiene_carta_poder = 0 AND estado = 'ENTREGADO' THEN 1 ELSE 0 END) OVER() AS total_sin_carta_poder
      FROM Base
      ORDER BY fecha_entrega DESC, id DESC
      OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY`,
    );

    const first = rows?.[0];
    const total = first ? this.toNum(first.total_registros, 0) : 0;

    const items: EntregaDistintivoReporteItem[] = rows.map((r) => ({
      id: this.toNum(r.id),
      codigo: String(r.codigo),
      numeroVale: r.numero_vale ? String(r.numero_vale) : null,
      numeroPadron: r.numero_padron ? String(r.numero_padron) : null,
      colegiadoId: String(r.colegiado_id),
      dni: String(r.dni),
      cip: String(r.cip),
      nombreCompleto: String(r.nombre_completo),
      capitulo: String(r.capitulo || ''),
      emailColegiado: String(r.email_colegiado || ''),
      celularColegiado: String(r.celular_colegiado || ''),
      condicionColegiado: String(r.condicion_colegiado || ''),
      estadoValidacion: String(r.estado_validacion || 'ELEGIBLE'),
      fechaEntrega: this.toLimaIso(r.fecha_entrega),
      estado: String(r.estado) as 'ENTREGADO' | 'ANULADO',
      tipoEntrega: (String(r.tipo_entrega || 'TITULAR') === 'TERCERO' ? 'TERCERO' : 'TITULAR') as 'TITULAR' | 'TERCERO',
      codigoVerificacionTercero: r.codigo_verificacion_tercero ? String(r.codigo_verificacion_tercero) : null,
      terceroDni: r.tercero_dni ? String(r.tercero_dni) : null,
      terceroNombreCompleto: r.tercero_nombre_completo ? String(r.tercero_nombre_completo) : null,
      terceroCelular: r.tercero_celular ? String(r.tercero_celular) : null,
      terceroParentesco: r.tercero_parentesco ? String(r.tercero_parentesco) : null,
      tieneCartaPoder: this.toBool(r.tiene_carta_poder),
      tieneDniColegiado: this.toBool(r.tiene_dni_colegiado),
      tieneDniTercero: this.toBool(r.tiene_dni_tercero),
      regularizacionTerceroHabilitada: this.toBool(r.regularizacion_tercero_habilitada),
      cartaPoderNombre: r.carta_poder_nombre ? String(r.carta_poder_nombre) : null,
      dniColegiadoNombre: r.dni_colegiado_nombre ? String(r.dni_colegiado_nombre) : null,
      dniTerceroNombre: r.dni_tercero_nombre ? String(r.dni_tercero_nombre) : null,
      observaciones: r.observaciones || null,
      motivoAnulacion: r.motivo_anulacion || null,
      entregadoPor: r.entregado_por || null,
      entregadoPorNombre: String(r.entregado_por_nombre || 'Sistema'),
      localId: r.local_id !== null && r.local_id !== undefined ? this.toNum(r.local_id) : null,
      localCodigo: r.local_codigo ? String(r.local_codigo) : null,
      localNombre: r.local_nombre ? String(r.local_nombre) : null,
      almacenNombre: r.almacen_nombre ? String(r.almacen_nombre) : null,
      huellaRegistrada: this.toBool(r.huella_registrada),
      huellaPngBase64: String(r.huella_png_base64 || ''),
      huellaCalidad: r.huella_calidad !== null ? this.toNum(r.huella_calidad) : null,
      huellaDispositivo: r.huella_dispositivo || null,
      firmaRegistrada: this.toBool(r.firma_registrada),
      firmaBase64: String(r.firma_base64 || ''),
      firmadoAt: r.firmado_at ? this.toLimaIso(r.firmado_at) : null,
      items: JSON.parse(r.items_json || '[]'),
      notificacionEmail: {
        id: r.email_notif_id ? this.toNum(r.email_notif_id) : null,
        estado: String(r.email_estado || 'PENDIENTE'),
        intentos: this.toNum(r.email_intentos, 0),
        enviadoAt: r.email_enviado_at ? new Date(r.email_enviado_at).toISOString() : null,
        ultimoError: r.email_error || null,
      },
      notificacionWhatsapp: {
        id: r.wa_notif_id ? this.toNum(r.wa_notif_id) : null,
        estado: String(r.wa_estado || 'PENDIENTE'),
        intentos: this.toNum(r.wa_intentos, 0),
        enviadoAt: r.wa_enviado_at ? new Date(r.wa_enviado_at).toISOString() : null,
        whatsappUrl: r.wa_url || null,
      },
    }));

    return {
      items,
      totales: {
        totalRegistros: total,
        totalEntregados: first ? this.toNum(first.total_entregados, 0) : 0,
        totalAnulados: first ? this.toNum(first.total_anulados, 0) : 0,
        totalOrdinarios: first ? this.toNum(first.total_ordinarios, 0) : 0,
        totalVitalicios: first ? this.toNum(first.total_vitalicios, 0) : 0,
        totalEmailEnviados: first ? this.toNum(first.total_email_enviados, 0) : 0,
        totalWhatsappEnviados: first ? this.toNum(first.total_wa_enviados, 0) : 0,
        totalConCartaPoder: first ? this.toNum(first.total_con_carta_poder, 0) : 0,
        totalSinCartaPoder: first ? this.toNum(first.total_sin_carta_poder, 0) : 0,
      },
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async obtenerResumenPorUsuario(
    query: ListarReporteDistintivoQueryDto,
    userId?: string,
  ) {
    const alcance = await this.resolverAlcanceSedeUsuario(userId);
    const localId =
      !alcance.esAdminMultiSede && alcance.localId !== null
        ? alcance.localId
        : (query.localId ?? null);
    const fechaDesde = query.fechaDesde ? query.fechaDesde.slice(0, 10) : null;
    const fechaHasta = query.fechaHasta ? query.fechaHasta.slice(0, 10) : null;
    const usuarioIdFiltro =
      !alcance.esAdminMultiSede && userId && Number(userId) > 0
        ? String(userId).trim()
        : (query.usuarioId?.trim() || null);

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT
        ISNULL(CAST(e.entregado_por AS NVARCHAR(36)), 'SISTEMA') AS usuario_id,
        ISNULL(u.nombre_completo, 'Sistema') AS nombre_completo,
        ISNULL(u.username, '') AS username,
        ISNULL(MAX(loc.nombre), 'Sin sede') AS local_nombre,
        SUM(CASE WHEN e.estado = 'ENTREGADO' THEN 1 ELSE 0 END) AS total_entregados,
        SUM(CASE WHEN e.estado = 'ANULADO' THEN 1 ELSE 0 END) AS total_anulados,
        SUM(CASE WHEN e.estado = 'ENTREGADO' AND ISNULL(e.tipo_entrega, 'TITULAR') = 'TITULAR' THEN 1 ELSE 0 END) AS titulares,
        SUM(CASE WHEN e.estado = 'ENTREGADO' AND e.tipo_entrega = 'TERCERO' THEN 1 ELSE 0 END) AS terceros,
        SUM(CASE WHEN e.estado = 'ENTREGADO' AND e.condicion_colegiado = 'ORDINARIO' THEN 1 ELSE 0 END) AS ordinarios,
        SUM(CASE WHEN e.estado = 'ENTREGADO' AND e.condicion_colegiado = 'VITALICIO' THEN 1 ELSE 0 END) AS vitalicios,
        MAX(e.fecha_entrega) AS ultima_entrega
      FROM dbo.distintivo_entregas e
      LEFT JOIN dbo.usuarios u ON u.id = e.entregado_por
      LEFT JOIN dbo.locales loc ON loc.id = e.local_id
      WHERE 1 = 1
        ${localId !== null ? Prisma.sql`AND e.local_id = ${localId}` : Prisma.empty}
        ${usuarioIdFiltro ? Prisma.sql`AND e.entregado_por = TRY_CONVERT(INT, ${usuarioIdFiltro})` : Prisma.empty}
        ${fechaDesde ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) >= TRY_CONVERT(DATE, ${fechaDesde})` : Prisma.empty}
        ${fechaHasta ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) <= TRY_CONVERT(DATE, ${fechaHasta})` : Prisma.empty}
      GROUP BY e.entregado_por, u.nombre_completo, u.username
      ORDER BY SUM(CASE WHEN e.estado = 'ENTREGADO' THEN 1 ELSE 0 END) DESC, ISNULL(u.nombre_completo, 'Sistema') ASC`,
    );

    const items = (rows || []).map((r) => ({
      usuarioId: String(r.usuario_id || 'SISTEMA'),
      nombreCompleto: String(r.nombre_completo || 'Sistema'),
      username: String(r.username || ''),
      localNombre: String(r.local_nombre || 'Sin sede'),
      totalEntregados: this.toNum(r.total_entregados, 0),
      totalAnulados: this.toNum(r.total_anulados, 0),
      titulares: this.toNum(r.titulares, 0),
      terceros: this.toNum(r.terceros, 0),
      ordinarios: this.toNum(r.ordinarios, 0),
      vitalicios: this.toNum(r.vitalicios, 0),
      ultimaEntrega: r.ultima_entrega ? this.toLimaIso(r.ultima_entrega) : null,
    }));

    const totales = items.reduce(
      (acc, it) => ({
        totalUsuarios: acc.totalUsuarios + 1,
        totalEntregados: acc.totalEntregados + it.totalEntregados,
        totalAnulados: acc.totalAnulados + it.totalAnulados,
        totalTitulares: acc.totalTitulares + it.titulares,
        totalTerceros: acc.totalTerceros + it.terceros,
        totalOrdinarios: acc.totalOrdinarios + it.ordinarios,
        totalVitalicios: acc.totalVitalicios + it.vitalicios,
      }),
      {
        totalUsuarios: 0,
        totalEntregados: 0,
        totalAnulados: 0,
        totalTitulares: 0,
        totalTerceros: 0,
        totalOrdinarios: 0,
        totalVitalicios: 0,
      },
    );

    return {
      items,
      totales,
      filtros: {
        fechaDesde,
        fechaHasta,
        localId,
      },
    };
  }

  async obtenerDistribucionDiaria(
    query: ListarReporteDistintivoQueryDto,
    userId?: string,
  ) {
    const alcance = await this.resolverAlcanceSedeUsuario(userId);
    const localId =
      !alcance.esAdminMultiSede && alcance.localId !== null
        ? alcance.localId
        : (query.localId ?? null);

    // Rango por defecto: últimos 14 días en hora de Lima
    const ahoraLima = new Date(Date.now() - 5 * 60 * 60 * 1000);
    const hoyStr = ahoraLima.toISOString().slice(0, 10);
    const hace13Dias = new Date(ahoraLima.getTime() - 13 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const fechaDesde = query.fechaDesde ? query.fechaDesde.slice(0, 10) : hace13Dias;
    const fechaHasta = query.fechaHasta ? query.fechaHasta.slice(0, 10) : hoyStr;

    const [entregasPorDia, itemsPorDia] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
          CONVERT(VARCHAR(10), CAST(e.fecha_entrega AS DATE), 23) AS fecha,
          COUNT(*) AS total_entregas,
          SUM(CASE WHEN ISNULL(e.tipo_entrega, 'TITULAR') = 'TITULAR' THEN 1 ELSE 0 END) AS titulares,
          SUM(CASE WHEN e.tipo_entrega = 'TERCERO' THEN 1 ELSE 0 END) AS terceros,
          SUM(CASE WHEN LEN(ISNULL(e.carta_poder_base64, '')) > 0 THEN 1 ELSE 0 END) AS con_carta_poder,
          SUM(CASE WHEN LEN(ISNULL(e.carta_poder_base64, '')) = 0 THEN 1 ELSE 0 END) AS sin_carta_poder,
          SUM(CASE WHEN e.condicion_colegiado = 'ORDINARIO' THEN 1 ELSE 0 END) AS ordinarios,
          SUM(CASE WHEN e.condicion_colegiado = 'VITALICIO' THEN 1 ELSE 0 END) AS vitalicios
        FROM dbo.distintivo_entregas e
        WHERE e.estado = 'ENTREGADO'
          AND CAST(e.fecha_entrega AS DATE) >= TRY_CONVERT(DATE, ${fechaDesde})
          AND CAST(e.fecha_entrega AS DATE) <= TRY_CONVERT(DATE, ${fechaHasta})
          ${localId !== null ? Prisma.sql`AND e.local_id = ${localId}` : Prisma.empty}
        GROUP BY CAST(e.fecha_entrega AS DATE)
        ORDER BY CAST(e.fecha_entrega AS DATE) ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
          CONVERT(VARCHAR(10), CAST(e.fecha_entrega AS DATE), 23) AS fecha,
          LTRIM(RTRIM(i.nombre_item)) AS nombre_item,
          MAX(i.tipo_item) AS tipo_item,
          SUM(ISNULL(i.cantidad, 1)) AS cantidad
        FROM dbo.distintivo_entrega_items i
        INNER JOIN dbo.distintivo_entregas e ON e.id = i.entrega_id
        WHERE e.estado = 'ENTREGADO'
          AND i.entregado = 1
          AND CAST(e.fecha_entrega AS DATE) >= TRY_CONVERT(DATE, ${fechaDesde})
          AND CAST(e.fecha_entrega AS DATE) <= TRY_CONVERT(DATE, ${fechaHasta})
          ${localId !== null ? Prisma.sql`AND e.local_id = ${localId}` : Prisma.empty}
        GROUP BY CAST(e.fecha_entrega AS DATE), LTRIM(RTRIM(i.nombre_item))
        ORDER BY CAST(e.fecha_entrega AS DATE) ASC, SUM(ISNULL(i.cantidad, 1)) DESC`,
      ),
    ]);

    const itemsMapByDate = new Map<string, Record<string, number>>();
    const productTotalsMap = new Map<string, { nombreItem: string; tipoItem: string; totalCantidad: number }>();

    for (const row of itemsPorDia || []) {
      const fecha = String(row.fecha || '');
      const nombreItem = String(row.nombre_item || 'Ítem');
      const tipoItem = String(row.tipo_item || 'PRODUCTO');
      const cantidad = this.toNum(row.cantidad, 0);

      if (!itemsMapByDate.has(fecha)) {
        itemsMapByDate.set(fecha, {});
      }
      const dayItems = itemsMapByDate.get(fecha)!;
      dayItems[nombreItem] = (dayItems[nombreItem] || 0) + cantidad;

      const existing = productTotalsMap.get(nombreItem);
      if (existing) {
        existing.totalCantidad += cantidad;
      } else {
        productTotalsMap.set(nombreItem, {
          nombreItem,
          tipoItem,
          totalCantidad: cantidad,
        });
      }
    }

    const productos = Array.from(productTotalsMap.values()).sort(
      (a, b) => b.totalCantidad - a.totalCantidad || a.nombreItem.localeCompare(b.nombreItem),
    );

    const porDia = (entregasPorDia || []).map((r) => {
      const fecha = String(r.fecha || '');
      const itemsDia = itemsMapByDate.get(fecha) || {};
      const totalItemsDia = Object.values(itemsDia).reduce((sum, v) => sum + v, 0);
      return {
        fecha,
        totalEntregas: this.toNum(r.total_entregas, 0),
        titulares: this.toNum(r.titulares, 0),
        terceros: this.toNum(r.terceros, 0),
        conCartaPoder: this.toNum(r.con_carta_poder, 0),
        sinCartaPoder: this.toNum(r.sin_carta_poder, 0),
        ordinarios: this.toNum(r.ordinarios, 0),
        vitalicios: this.toNum(r.vitalicios, 0),
        totalItems: totalItemsDia,
        items: itemsDia,
      };
    });

    const totales = porDia.reduce(
      (acc, d) => ({
        totalEntregas: acc.totalEntregas + d.totalEntregas,
        totalTitulares: acc.totalTitulares + d.titulares,
        totalTerceros: acc.totalTerceros + d.terceros,
        totalConCartaPoder: acc.totalConCartaPoder + d.conCartaPoder,
        totalSinCartaPoder: acc.totalSinCartaPoder + d.sinCartaPoder,
        totalOrdinarios: acc.totalOrdinarios + d.ordinarios,
        totalVitalicios: acc.totalVitalicios + d.vitalicios,
        totalUnidadesRepartidas: acc.totalUnidadesRepartidas + d.totalItems,
      }),
      {
        totalEntregas: 0,
        totalTitulares: 0,
        totalTerceros: 0,
        totalConCartaPoder: 0,
        totalSinCartaPoder: 0,
        totalOrdinarios: 0,
        totalVitalicios: 0,
        totalUnidadesRepartidas: 0,
      },
    );

    return {
      filtros: {
        fechaDesde,
        fechaHasta,
        localId,
      },
      porDia,
      productos,
      totales: {
        ...totales,
        diasConEntregas: porDia.length,
        promedioDiario:
          porDia.length > 0
            ? Number((totales.totalEntregas / porDia.length).toFixed(1))
            : 0,
      },
    };
  }

  async obtenerDetalleCierreUsuario(
    query: ListarReporteDistintivoQueryDto,
    authUserId?: string,
  ) {
    const alcance = await this.resolverAlcanceSedeUsuario(authUserId);
    const requestedUid = query.usuarioId?.trim();
    const targetUserId =
      requestedUid && alcance.esAdminMultiSede
        ? requestedUid
        : String(authUserId || requestedUid || '').trim();

    if (!targetUserId || !/^\d+$/.test(targetUserId)) {
      throw new BadRequestException('No se pudo identificar al usuario para generar el cierre.');
    }
    const uidNum = Number(targetUserId);

    const localId =
      !alcance.esAdminMultiSede && alcance.localId !== null
        ? alcance.localId
        : (query.localId ?? null);
    const fechaDesde = query.fechaDesde ? query.fechaDesde.slice(0, 10) : null;
    const fechaHasta = query.fechaHasta ? query.fechaHasta.slice(0, 10) : null;

    const [userRows, entregaRows, porDiaRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 u.id, u.nombre_completo, u.username, ISNULL(l.nombre, 'Todas / Sin sede') AS local_nombre
          FROM dbo.usuarios u
          LEFT JOIN dbo.locales l ON l.id = u.local_id
          WHERE u.id = ${uidNum}`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
          e.id, e.codigo, e.numero_vale, e.numero_padron, e.fecha_entrega,
          e.cip, e.dni, e.nombre_completo, e.condicion_colegiado,
          ISNULL(e.tipo_entrega, 'TITULAR') AS tipo_entrega,
          ISNULL(loc.nombre, 'Sin sede') AS local_nombre,
          ISNULL((
            SELECT tipo_item AS tipoItem, nombre_item AS nombreItem, cantidad
            FROM dbo.distintivo_entrega_items
            WHERE entrega_id = e.id
            ORDER BY id ASC
            FOR JSON PATH
          ), '[]') AS items_json
        FROM dbo.distintivo_entregas e
        LEFT JOIN dbo.locales loc ON loc.id = e.local_id
        WHERE e.estado = 'ENTREGADO'
          AND e.entregado_por = ${uidNum}
          ${localId !== null ? Prisma.sql`AND e.local_id = ${localId}` : Prisma.empty}
          ${fechaDesde ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) >= TRY_CONVERT(DATE, ${fechaDesde})` : Prisma.empty}
          ${fechaHasta ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) <= TRY_CONVERT(DATE, ${fechaHasta})` : Prisma.empty}
        ORDER BY e.fecha_entrega ASC, e.id ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
          CONVERT(VARCHAR(10), e.fecha_entrega, 23) AS fecha,
          COUNT(*) AS total,
          SUM(CASE WHEN ISNULL(e.tipo_entrega, 'TITULAR') = 'TITULAR' THEN 1 ELSE 0 END) AS titulares,
          SUM(CASE WHEN e.tipo_entrega = 'TERCERO' THEN 1 ELSE 0 END) AS terceros,
          SUM(CASE WHEN e.condicion_colegiado = 'ORDINARIO' THEN 1 ELSE 0 END) AS ordinarios,
          SUM(CASE WHEN e.condicion_colegiado = 'VITALICIO' THEN 1 ELSE 0 END) AS vitalicios
        FROM dbo.distintivo_entregas e
        WHERE e.estado = 'ENTREGADO'
          AND e.entregado_por = ${uidNum}
          ${localId !== null ? Prisma.sql`AND e.local_id = ${localId}` : Prisma.empty}
          ${fechaDesde ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) >= TRY_CONVERT(DATE, ${fechaDesde})` : Prisma.empty}
          ${fechaHasta ? Prisma.sql`AND CAST(e.fecha_entrega AS DATE) <= TRY_CONVERT(DATE, ${fechaHasta})` : Prisma.empty}
        GROUP BY CONVERT(VARCHAR(10), e.fecha_entrega, 23)
        ORDER BY CONVERT(VARCHAR(10), e.fecha_entrega, 23) ASC`,
      ),
    ]);

    const u = userRows?.[0];
    const entregas = (entregaRows || []).map((r) => {
      const items = this.parseJsonSafe(r.items_json, []) as any[];
      const resumenItems = Array.isArray(items)
        ? items
            .map((it) => `${this.toNum(it.cantidad, 1)}x ${String(it.nombreItem || '')}`.trim())
            .filter(Boolean)
            .join(', ')
        : '';
      return {
        id: this.toNum(r.id),
        codigo: String(r.codigo || ''),
        numeroVale: String(r.numero_vale || ''),
        numeroPadron: r.numero_padron ? String(r.numero_padron) : null,
        fechaEntrega: r.fecha_entrega ? this.toLimaIso(r.fecha_entrega) : null,
        cip: String(r.cip || ''),
        dni: String(r.dni || ''),
        nombreCompleto: String(r.nombre_completo || ''),
        condicionColegiado: String(r.condicion_colegiado || ''),
        tipoEntrega: String(r.tipo_entrega || 'TITULAR'),
        localNombre: String(r.local_nombre || ''),
        resumenItems,
      };
    });

    const diasTrabajados = (porDiaRows || []).map((d) => ({
      fecha: String(d.fecha || ''),
      total: this.toNum(d.total, 0),
      titulares: this.toNum(d.titulares, 0),
      terceros: this.toNum(d.terceros, 0),
      ordinarios: this.toNum(d.ordinarios, 0),
      vitalicios: this.toNum(d.vitalicios, 0),
    }));

    const prodMap = new Map<string, number>();
    for (const r of entregaRows || []) {
      const items = this.parseJsonSafe(r.items_json, []) as any[];
      if (Array.isArray(items)) {
        for (const it of items) {
          const nombre = String(it.nombreItem || '').trim();
          if (!nombre) continue;
          const cant = this.toNum(it.cantidad, 1);
          prodMap.set(nombre, (prodMap.get(nombre) || 0) + cant);
        }
      }
    }
    const productosResumen = Array.from(prodMap.entries())
      .map(([nombre, cantidad]) => ({ nombre, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad || a.nombre.localeCompare(b.nombre));

    return {
      usuario: {
        id: uidNum,
        nombreCompleto: String(u?.nombre_completo || `Usuario #${uidNum}`),
        username: String(u?.username || ''),
        localNombre: String(u?.local_nombre || 'Sin sede'),
      },
      entregas,
      diasTrabajados,
      productosResumen,
      totales: {
        totalDias: diasTrabajados.length,
        totalEntregados: entregas.length,
        totalTitulares: diasTrabajados.reduce((a, b) => a + b.titulares, 0),
        totalTerceros: diasTrabajados.reduce((a, b) => a + b.terceros, 0),
        totalOrdinarios: diasTrabajados.reduce((a, b) => a + b.ordinarios, 0),
        totalVitalicios: diasTrabajados.reduce((a, b) => a + b.vitalicios, 0),
      },
      filtros: {
        fechaDesde,
        fechaHasta,
        localId,
      },
    };
  }

  private async resolverAlcanceSedeUsuario(
    userId?: string,
  ): Promise<{ esAdminMultiSede: boolean; localId: number | null }> {
    const uid = Number(userId);
    if (!userId || !Number.isInteger(uid) || uid <= 0) {
      return { esAdminMultiSede: true, localId: null };
    }
    try {
      const rows = await this.prisma.$queryRawUnsafe<
        Array<{ rol: string; local_id: number | null }>
      >(
        `SELECT r.codigo AS rol, u.local_id
         FROM dbo.usuarios u
         INNER JOIN dbo.roles r ON r.id = u.rol_id
         WHERE u.id = @P1`,
        uid,
      );
      if (!rows || rows.length === 0) {
        return { esAdminMultiSede: true, localId: null };
      }
      const rol = String(rows[0].rol || '').toUpperCase();
      const esAdminMultiSede = rol === 'ADMINISTRADOR' || rol === 'SUPER_ADMINISTRADOR';
      const localId =
        rows[0].local_id !== null && rows[0].local_id !== undefined
          ? this.toNum(rows[0].local_id)
          : null;
      return { esAdminMultiSede, localId };
    } catch {
      return { esAdminMultiSede: true, localId: null };
    }
  }

  async obtenerControlPorLocal(userId?: string) {
    const alcance = await this.resolverAlcanceSedeUsuario(userId);
    const filtroLocalId =
      !alcance.esAdminMultiSede && alcance.localId !== null ? alcance.localId : null;

    const [localesRows, entregasRows, movsRows, stockRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            l.id, l.codigo, l.nombre, l.direccion, l.responsable,
            l.almacen_id AS almacenId,
            a.codigo AS almacenCodigo,
            a.nombre AS almacenNombre
          FROM dbo.locales l
          LEFT JOIN dbo.almacen_ubicaciones a ON a.id = l.almacen_id AND a.activo = 1
          WHERE l.activo = 1
            ${filtroLocalId !== null ? Prisma.sql`AND l.id = ${filtroLocalId}` : Prisma.empty}
          ORDER BY l.nombre ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            local_id AS localId,
            SUM(CASE WHEN estado = 'ENTREGADO' THEN 1 ELSE 0 END) AS totalEntregados,
            SUM(CASE WHEN estado = 'ANULADO' THEN 1 ELSE 0 END) AS totalAnulados
          FROM dbo.distintivo_entregas
          WHERE local_id IS NOT NULL
          GROUP BY local_id`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            almacen_id AS almacenId,
            SUM(CASE WHEN tipo_movimiento = 'TRANSFERENCIA_ENTRADA' THEN cantidad_base ELSE 0 END) AS transferidoEntradaBase,
            SUM(CASE WHEN tipo_movimiento = 'TRANSFERENCIA_SALIDA' THEN cantidad_base ELSE 0 END) AS transferidoSalidaBase,
            SUM(CASE WHEN referencia_tipo = 'DISTINTIVO' AND tipo_movimiento = 'SALIDA' THEN cantidad_base ELSE 0 END) AS entregadoDistintivoBase
          FROM dbo.almacen_movimientos
          GROUP BY almacen_id`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            s.almacen_id AS almacenId,
            p.id AS productoId,
            p.codigo AS productoCodigo,
            p.nombre AS productoNombre,
            ub.abreviatura AS unidadBaseAbreviatura,
            s.stock_actual AS stockActual
          FROM dbo.almacen_stock s
          INNER JOIN dbo.almacen_productos p ON p.id = s.producto_id AND p.activo = 1 AND p.usa_stock = 1
          INNER JOIN dbo.sunat_unidades_medida ub ON ub.id = p.unidad_base_id
          WHERE s.stock_actual > 0
          ORDER BY p.nombre ASC`,
      ),
    ]);

    const entMap = new Map<number, { entregados: number; anulados: number }>();
    for (const e of entregasRows) {
      entMap.set(this.toNum(e.localId), {
        entregados: this.toNum(e.totalEntregados, 0),
        anulados: this.toNum(e.totalAnulados, 0),
      });
    }

    const movMap = new Map<number, { entTrf: number; salTrf: number; salDst: number }>();
    for (const m of movsRows) {
      movMap.set(this.toNum(m.almacenId), {
        entTrf: this.toNum(m.transferidoEntradaBase, 0),
        salTrf: this.toNum(m.transferidoSalidaBase, 0),
        salDst: this.toNum(m.entregadoDistintivoBase, 0),
      });
    }

    const stkMap = new Map<number, any[]>();
    for (const s of stockRows) {
      const aId = this.toNum(s.almacenId);
      const list = stkMap.get(aId) || [];
      list.push({
        productoId: this.toNum(s.productoId),
        productoCodigo: String(s.productoCodigo),
        productoNombre: String(s.productoNombre),
        unidadBaseAbreviatura: String(s.unidadBaseAbreviatura || 'UND'),
        stockActual: this.toNum(s.stockActual, 0),
      });
      stkMap.set(aId, list);
    }

    return localesRows.map((l) => {
      const localId = this.toNum(l.id);
      const almacenId = l.almacenId !== null && l.almacenId !== undefined ? this.toNum(l.almacenId) : null;
      const ent = entMap.get(localId) || { entregados: 0, anulados: 0 };
      const mov = almacenId ? movMap.get(almacenId) || { entTrf: 0, salTrf: 0, salDst: 0 } : { entTrf: 0, salTrf: 0, salDst: 0 };
      const stockProductos = almacenId ? stkMap.get(almacenId) || [] : [];
      const stockTotalUnidades = stockProductos.reduce((acc, p) => acc + p.stockActual, 0);

      return {
        localId,
        localCodigo: String(l.codigo),
        localNombre: String(l.nombre),
        direccion: l.direccion ? String(l.direccion) : null,
        responsable: l.responsable ? String(l.responsable) : null,
        almacenId,
        almacenCodigo: l.almacenCodigo ? String(l.almacenCodigo) : null,
        almacenNombre: l.almacenNombre ? String(l.almacenNombre) : null,
        totalEntregasRealizadas: ent.entregados,
        totalEntregasAnuladas: ent.anulados,
        totalRecibidoTransferenciasBase: mov.entTrf,
        totalDevueltoTransferenciasBase: mov.salTrf,
        totalDespachadoDistintivosBase: mov.salDst,
        stockTotalUnidades,
        stockProductos,
      };
    });
  }

  async solicitarAutorizacionTercero(
    dto: SolicitarCodigoTerceroDto,
    userId: string,
    originHeader?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const valRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, campana_id, colegiado_id, dni, cip, nombre_completo,
          email_registrado, celular_registrado, elegible
        FROM dbo.distintivo_validaciones
        WHERE id = ${dto.validacionId}`,
    );
    const val = valRows?.[0];
    if (!val) {
      throw new NotFoundException('La validación indicada no existe.');
    }
    if (!this.toBool(val.elegible)) {
      throw new ConflictException(
        'No se puede autorizar entrega a tercero porque el colegiado no cumple las validaciones de elegibilidad.',
      );
    }
    this.validarTerceroDistintoAlColegiado(
      dto.terceroDni,
      dto.terceroNombreCompleto,
      val.dni,
      val.nombre_completo,
    );

    const canal = dto.canalEnvio || 'AMBOS';
    const emailDestino = String(val.email_registrado || '').trim();
    const celDestino = dto.celularDestino?.trim() || String(val.celular_registrado || '').trim();

    if ((canal === 'CORREO' || canal === 'AMBOS') && !EMAIL_REGEX.test(emailDestino)) {
      if (canal === 'CORREO') {
        throw new BadRequestException('El colegiado no tiene un correo electrónico válido registrado.');
      }
    }

    // Anular autorizaciones pendientes previas para esta validación
    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero
        SET estado = 'EXPIRADO', updated_at = GETDATE()
        WHERE validacion_id = ${dto.validacionId} AND estado IN ('PENDIENTE', 'VERIFICADO')`,
    );

    const codigoOtp = String(crypto.randomInt(100000, 999999));
    const codigoOtpHash = this.sha256(codigoOtp);
    const codigoVerificacion = `TER-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const expiraMinutos = 30;
    const expiresAt = new Date(Date.now() + expiraMinutos * 60 * 1000);

    const inserted = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`INSERT INTO dbo.distintivo_autorizaciones_tercero (
          validacion_id, campana_id, colegiado_id, cip,
          tercero_dni, tercero_nombre_completo, tercero_celular, tercero_parentesco,
          codigo_verificacion, codigo_otp_hash, canal_envio, estado, verified_at, expires_at, created_by
        )
        OUTPUT INSERTED.id
        VALUES (
          ${dto.validacionId}, ${val.campana_id}, ${val.colegiado_id}, ${val.cip},
          ${dto.terceroDni.trim()}, ${dto.terceroNombreCompleto.trim()},
          ${dto.terceroCelular?.trim() || null}, ${dto.terceroParentesco?.trim() || null},
          ${codigoVerificacion}, ${codigoOtpHash}, ${canal}, 'VERIFICADO', GETDATE(),
          ${expiresAt}, TRY_CONVERT(INT, ${userId || null})
        )`,
    );

    const autorizacionId = this.toNum(inserted?.[0]?.id);
    const baseUrl = this.resolverBaseUrlPublica(originHeader);
    const urlVerificacion = `${baseUrl}/verificar-distintivo/${codigoVerificacion}`;

    const emailEnviado = false;
    const emailError: string | null = null;

    const msgWa = `CIP Cusco - Entrega de Distintivo a Tercero\nColegiado: ${val.nombre_completo} (CIP ${val.cip})\nTercero autorizado: ${dto.terceroNombreCompleto.trim()} (DNI ${dto.terceroDni.trim()})\n\nIngrese al siguiente enlace para subir la Carta Poder, copia de DNI del colegiado y copia de DNI de quien recoge:\n${urlVerificacion}`;
    const wa = this.construirWhatsappUrl(celDestino, msgWa);

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'distintivo_autorizacion_tercero',
      entityId: String(autorizacionId),
      changes: {
        subAction: 'SOLICITAR_CODIGO_TERCERO',
        validacionId: dto.validacionId,
        codigoVerificacion,
        terceroDni: dto.terceroDni.trim(),
        emailEnviado,
      },
      ipAddress,
      userAgent,
    });

    return {
      autorizacionId,
      codigoVerificacion,
      urlVerificacion,
      expiresAt: expiresAt.toISOString(),
      emailEnviado,
      emailError,
      whatsappUrl: wa.url,
      celularNormalizado: wa.celularNormalizado,
    };
  }

  async verificarCodigoAutorizacionTercero(
    dto: VerificarCodigoTerceroDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 * FROM dbo.distintivo_autorizaciones_tercero WHERE id = ${dto.autorizacionId}`,
    );
    const aut = rows?.[0];
    if (!aut) {
      throw new NotFoundException('La solicitud de autorización no existe.');
    }
    if (aut.estado === 'USADO') {
      throw new ConflictException('Esta autorización ya fue utilizada.');
    }
    if (new Date(aut.expires_at).getTime() < Date.now()) {
      await this.prisma.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero SET estado = 'EXPIRADO', updated_at = GETDATE() WHERE id = ${dto.autorizacionId}`,
      );
      throw new BadRequestException('El código de autorización ha expirado. Genere uno nuevo.');
    }
    if (this.toNum(aut.intentos, 0) >= 5) {
      throw new BadRequestException('Se superó el máximo de intentos. Solicite un nuevo código.');
    }

    const hashIngresado = this.sha256(dto.codigoOtp.trim());
    if (hashIngresado !== String(aut.codigo_otp_hash)) {
      await this.prisma.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero SET intentos = intentos + 1, updated_at = GETDATE() WHERE id = ${dto.autorizacionId}`,
      );
      throw new BadRequestException('El código de autorización ingresado es incorrecto.');
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero
        SET estado = 'VERIFICADO', verified_at = GETDATE(), updated_at = GETDATE()
        WHERE id = ${dto.autorizacionId}`,
    );

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'distintivo_autorizacion_tercero',
      entityId: String(dto.autorizacionId),
      changes: { subAction: 'VERIFICAR_CODIGO_TERCERO', codigoVerificacion: aut.codigo_verificacion },
      ipAddress,
      userAgent,
    });

    return {
      autorizacionId: this.toNum(aut.id),
      verificado: true,
      codigoVerificacion: String(aut.codigo_verificacion),
      terceroDni: String(aut.tercero_dni),
      terceroNombreCompleto: String(aut.tercero_nombre_completo),
    };
  }

  async consultarVerificacionPublicaPorCodigo(codigoRaw: string) {
    const codigo = String(codigoRaw || '').trim().toUpperCase();
    if (!codigo || codigo.length < 4) {
      throw new BadRequestException('Ingrese un código de verificación válido.');
    }

    const entRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1
          e.id, e.codigo, e.numero_vale, e.numero_padron, e.cip, e.dni, e.nombre_completo, e.capitulo,
          e.condicion_colegiado, e.fecha_entrega, e.estado,
          ISNULL(e.tipo_entrega, 'TITULAR') AS tipo_entrega,
          e.codigo_verificacion_tercero,
          e.tercero_dni, e.tercero_nombre_completo, e.tercero_celular, e.tercero_parentesco,
          CASE WHEN LEN(ISNULL(e.carta_poder_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_carta_poder,
          CASE WHEN LEN(ISNULL(e.dni_colegiado_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_colegiado,
          CASE WHEN LEN(ISNULL(e.dni_tercero_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_tercero,
          ISNULL(e.regularizacion_tercero_habilitada, 0) AS regularizacion_tercero_habilitada,
          e.carta_poder_nombre, e.dni_colegiado_nombre, e.dni_tercero_nombre,
          loc.nombre AS local_nombre,
          u.nombre_completo AS entregado_por_nombre,
          ISNULL((
            SELECT nombre_item AS nombreItem, cantidad, codigo_referencia AS codigoReferencia
            FROM dbo.distintivo_entrega_items
            WHERE entrega_id = e.id AND entregado = 1
            ORDER BY id ASC
            FOR JSON PATH
          ), '[]') AS items_json
        FROM dbo.distintivo_entregas e
        LEFT JOIN dbo.locales loc ON loc.id = e.local_id
        LEFT JOIN dbo.usuarios u ON u.id = e.entregado_por
        WHERE e.codigo_verificacion_tercero = ${codigo} OR e.codigo = ${codigo}
        ORDER BY e.id DESC`,
    );

    const ent = entRows?.[0];
    if (ent) {
      return {
        encontrado: true,
        origen: 'ENTREGA',
        codigoConsulta: codigo,
        codigoEntrega: String(ent.codigo),
        codigoVerificacion: ent.codigo_verificacion_tercero ? String(ent.codigo_verificacion_tercero) : String(ent.codigo),
        estado: String(ent.estado),
        tipoEntrega: String(ent.tipo_entrega || 'TITULAR'),
        fechaEntrega: this.toLimaIso(ent.fecha_entrega),
        numeroVale: ent.numero_vale ? String(ent.numero_vale) : null,
        numeroPadron: ent.numero_padron ? String(ent.numero_padron) : null,
        sede: ent.local_nombre ? String(ent.local_nombre) : null,
        entregadoPor: ent.entregado_por_nombre ? String(ent.entregado_por_nombre) : 'Sistema',
        colegiado: {
          cip: String(ent.cip),
          dni: String(ent.dni),
          nombreCompleto: String(ent.nombre_completo),
          capitulo: String(ent.capitulo || ''),
          condicion: String(ent.condicion_colegiado || ''),
        },
        tercero:
          String(ent.tipo_entrega || 'TITULAR') === 'TERCERO'
            ? {
                dni: ent.tercero_dni ? String(ent.tercero_dni) : null,
                nombreCompleto: ent.tercero_nombre_completo ? String(ent.tercero_nombre_completo) : null,
                celular: ent.tercero_celular ? String(ent.tercero_celular) : null,
                parentesco: ent.tercero_parentesco ? String(ent.tercero_parentesco) : null,
              }
            : null,
        documentos: {
          cartaPoder: this.toBool(ent.tiene_carta_poder),
          cartaPoderNombre: ent.carta_poder_nombre ? String(ent.carta_poder_nombre) : null,
          dniColegiado: this.toBool(ent.tiene_dni_colegiado),
          dniColegiadoNombre: ent.dni_colegiado_nombre ? String(ent.dni_colegiado_nombre) : null,
          dniTercero: this.toBool(ent.tiene_dni_tercero),
          dniTerceroNombre: ent.dni_tercero_nombre ? String(ent.dni_tercero_nombre) : null,
        },
        items: this.parseJsonSafe(ent.items_json, []),
        puedeSubirDocumentos: false,
      };
    }

    // Buscar si existe como autorización pendiente/verificada antes de registrar la entrega
    const autRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 a.*, v.nombre_completo, v.dni AS colegiado_dni, v.capitulo
        FROM dbo.distintivo_autorizaciones_tercero a
        INNER JOIN dbo.distintivo_validaciones v ON v.id = a.validacion_id
        WHERE a.codigo_verificacion = ${codigo}
        ORDER BY a.id DESC`,
    );
    const aut = autRows?.[0];
    if (!aut) {
      throw new NotFoundException(`No se encontró ningún registro con el código "${codigo}".`);
    }

    const entregaActivaRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 codigo FROM dbo.distintivo_entregas
        WHERE campana_id = ${aut.campana_id}
          AND colegiado_id = ${aut.colegiado_id}
          AND estado = 'ENTREGADO'`,
    );
    const yaEntregadoCampana = Boolean(entregaActivaRows?.length);

    return {
      encontrado: true,
      origen: 'AUTORIZACION',
      codigoConsulta: codigo,
      codigoEntrega: null,
      codigoVerificacion: String(aut.codigo_verificacion),
      estado: String(aut.estado),
      tipoEntrega: 'TERCERO',
      fechaEntrega: null,
      numeroVale: null,
      numeroPadron: null,
      sede: null,
      entregadoPor: null,
      colegiado: {
        cip: String(aut.cip),
        dni: String(aut.colegiado_dni || ''),
        nombreCompleto: String(aut.nombre_completo || ''),
        capitulo: String(aut.capitulo || ''),
        condicion: 'TERCERO AUTORIZADO',
      },
      tercero: {
        dni: String(aut.tercero_dni),
        nombreCompleto: String(aut.tercero_nombre_completo),
        celular: aut.tercero_celular ? String(aut.tercero_celular) : null,
        parentesco: aut.tercero_parentesco ? String(aut.tercero_parentesco) : null,
      },
      documentos: {
        cartaPoder: Boolean(aut.carta_poder_base64),
        cartaPoderNombre: aut.carta_poder_nombre ? String(aut.carta_poder_nombre) : null,
        dniColegiado: Boolean(aut.dni_colegiado_base64),
        dniColegiadoNombre: aut.dni_colegiado_nombre ? String(aut.dni_colegiado_nombre) : null,
        dniTercero: Boolean(aut.dni_tercero_base64),
        dniTerceroNombre: aut.dni_tercero_nombre ? String(aut.dni_tercero_nombre) : null,
      },
      puedeSubirDocumentos:
        !yaEntregadoCampana &&
        (aut.estado === 'PENDIENTE' || aut.estado === 'VERIFICADO') &&
        new Date(aut.expires_at).getTime() > Date.now(),
      items: [],
    };
  }

  private decodificarDocumentoAdjunto(
    row: any,
    tipo: 'carta-poder' | 'dni-colegiado' | 'dni-tercero',
  ): { buffer: Buffer; mimeType: string; fileName: string } {
    const map = {
      'carta-poder': {
        data: row.carta_poder_base64,
        mime: row.carta_poder_mime,
        name: row.carta_poder_nombre || 'carta-poder',
      },
      'dni-colegiado': {
        data: row.dni_colegiado_base64,
        mime: row.dni_colegiado_mime,
        name: row.dni_colegiado_nombre || 'dni-colegiado',
      },
      'dni-tercero': {
        data: row.dni_tercero_base64,
        mime: row.dni_tercero_mime,
        name: row.dni_tercero_nombre || 'dni-tercero',
      },
    } as const;

    const sel = map[tipo];
    if (!sel || !sel.data) {
      throw new NotFoundException('El documento solicitado no se encuentra adjunto en esta entrega.');
    }
    const raw = String(sel.data);
    const base64Body = raw.includes(',') ? raw.split(',').pop()!.trim() : raw.trim();
    const mimeType = String(sel.mime || 'application/octet-stream');
    return {
      buffer: Buffer.from(base64Body, 'base64'),
      mimeType,
      fileName: String(sel.name),
    };
  }

  async obtenerDocumentoTerceroPublico(
    codigoRaw: string,
    tipo: 'carta-poder' | 'dni-colegiado' | 'dni-tercero',
  ) {
    const codigo = String(codigoRaw || '').trim().toUpperCase();
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 carta_poder_base64, carta_poder_mime, carta_poder_nombre,
          dni_colegiado_base64, dni_colegiado_mime, dni_colegiado_nombre,
          dni_tercero_base64, dni_tercero_mime, dni_tercero_nombre
        FROM dbo.distintivo_entregas
        WHERE codigo_verificacion_tercero = ${codigo} OR codigo = ${codigo}
        ORDER BY id DESC`,
    );
    if (rows?.[0]) {
      return this.decodificarDocumentoAdjunto(rows[0], tipo);
    }

    const autRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 carta_poder_base64, carta_poder_mime, carta_poder_nombre,
          dni_colegiado_base64, dni_colegiado_mime, dni_colegiado_nombre,
          dni_tercero_base64, dni_tercero_mime, dni_tercero_nombre
        FROM dbo.distintivo_autorizaciones_tercero
        WHERE codigo_verificacion = ${codigo}
        ORDER BY id DESC`,
    );
    if (!autRows?.[0]) {
      throw new NotFoundException('El registro solicitado no existe.');
    }
    return this.decodificarDocumentoAdjunto(autRows[0], tipo);
  }

  async subirDocumentosTerceroPublico(
    codigoRaw: string,
    dto: SubirDocumentosTerceroPublicoDto,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const codigo = String(codigoRaw || '').trim().toUpperCase();
    if (!codigo) {
      throw new BadRequestException('Código de verificación requerido.');
    }
    const autRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 * FROM dbo.distintivo_autorizaciones_tercero WHERE codigo_verificacion = ${codigo} ORDER BY id DESC`,
    );
    const aut = autRows?.[0];
    if (!aut) {
      throw new NotFoundException(`No existe una autorización con el código "${codigo}".`);
    }
    if (aut.estado === 'USADO') {
      throw new ConflictException('Esta autorización ya fue utilizada en una entrega registrada; los documentos ya no se pueden editar.');
    }
    const entregaActivaRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 codigo FROM dbo.distintivo_entregas
        WHERE campana_id = ${aut.campana_id}
          AND colegiado_id = ${aut.colegiado_id}
          AND estado = 'ENTREGADO'`,
    );
    if (entregaActivaRows?.length > 0) {
      throw new ConflictException(
        `El distintivo de este colegiado ya fue entregado (${entregaActivaRows[0].codigo}); los documentos adjuntos ya no se pueden editar.`,
      );
    }
    if (new Date(aut.expires_at).getTime() < Date.now() || aut.estado === 'EXPIRADO') {
      throw new BadRequestException('El enlace de autorización ha expirado. Solicite un nuevo código.');
    }

    const tieneAlguno = Boolean(
      dto.cartaPoderBase64?.trim() || dto.dniColegiadoBase64?.trim() || dto.dniTerceroBase64?.trim(),
    );
    if (!tieneAlguno) {
      throw new BadRequestException('Debe adjuntar al menos un documento para guardar.');
    }

    const cPoder = dto.cartaPoderBase64?.trim()
      ? this.validarArchivoAdjuntoBase64(dto.cartaPoderBase64, 'Carta Poder')
      : null;
    const dCol = dto.dniColegiadoBase64?.trim()
      ? this.validarArchivoAdjuntoBase64(dto.dniColegiadoBase64, 'copia del DNI del colegiado')
      : null;
    const dTer = dto.dniTerceroBase64?.trim()
      ? this.validarArchivoAdjuntoBase64(dto.dniTerceroBase64, 'copia del DNI de quien recoge')
      : null;

    const setFragments: Prisma.Sql[] = [];
    if (cPoder) {
      const nombreCp = (dto.cartaPoderNombre?.trim() || 'carta-poder').slice(0, 200);
      setFragments.push(
        Prisma.sql`carta_poder_base64 = ${cPoder.cleanDataUri}`,
        Prisma.sql`carta_poder_mime = ${cPoder.mimeType}`,
        Prisma.sql`carta_poder_nombre = ${nombreCp}`,
      );
    }
    if (dCol) {
      const nombreDc = (dto.dniColegiadoNombre?.trim() || 'dni-colegiado').slice(0, 200);
      setFragments.push(
        Prisma.sql`dni_colegiado_base64 = ${dCol.cleanDataUri}`,
        Prisma.sql`dni_colegiado_mime = ${dCol.mimeType}`,
        Prisma.sql`dni_colegiado_nombre = ${nombreDc}`,
      );
    }
    if (dTer) {
      const nombreDt = (dto.dniTerceroNombre?.trim() || 'dni-tercero').slice(0, 200);
      setFragments.push(
        Prisma.sql`dni_tercero_base64 = ${dTer.cleanDataUri}`,
        Prisma.sql`dni_tercero_mime = ${dTer.mimeType}`,
        Prisma.sql`dni_tercero_nombre = ${nombreDt}`,
      );
    }
    setFragments.push(Prisma.sql`updated_at = GETDATE()`);

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero
        SET ${Prisma.join(setFragments, ', ')}
        WHERE id = ${this.toNum(aut.id)}`,
    );

    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: 'UPDATE',
      entity: 'distintivo_autorizacion_tercero',
      entityId: String(aut.id),
      changes: {
        subAction: 'SUBIR_DOCUMENTOS_TERCERO_PUBLICO',
        codigoVerificacion: codigo,
        subioCartaPoder: Boolean(cPoder),
        subioDniColegiado: Boolean(dCol),
        subioDniTercero: Boolean(dTer),
      },
      ipAddress,
      userAgent,
    });

    return this.obtenerEstadoAutorizacionTercero(this.toNum(aut.id));
  }

  async obtenerTerceroPrevioPorValidacion(validacionId: number, originHeader?: string) {
    const valRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, campana_id, colegiado_id
        FROM dbo.distintivo_validaciones
        WHERE id = ${validacionId}`,
    );
    const val = valRows?.[0];
    if (!val) {
      throw new NotFoundException('La validación indicada no existe.');
    }

    const autRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1
          id, codigo_verificacion, estado, expires_at,
          tercero_dni, tercero_nombre_completo, tercero_celular, tercero_parentesco,
          acepta_autorizacion_tercero, fecha_aceptacion_tercero,
          CASE WHEN LEN(ISNULL(carta_poder_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_carta_poder,
          carta_poder_nombre,
          CASE WHEN LEN(ISNULL(dni_colegiado_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_colegiado,
          dni_colegiado_nombre,
          CASE WHEN LEN(ISNULL(dni_tercero_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_tercero,
          dni_tercero_nombre
        FROM dbo.distintivo_autorizaciones_tercero
        WHERE campana_id = ${val.campana_id}
          AND colegiado_id = ${String(val.colegiado_id)}
          AND estado IN ('VERIFICADO', 'PENDIENTE')
          AND expires_at > GETDATE()
        ORDER BY CASE WHEN estado = 'VERIFICADO' THEN 0 ELSE 1 END, id DESC`,
    );
    const r = autRows?.[0];
    if (!r) return null;

    const baseUrl = this.resolverBaseUrlPublica(originHeader);
    return {
      autorizacionId: this.toNum(r.id),
      codigoVerificacion: String(r.codigo_verificacion),
      urlVerificacion: `${baseUrl}/verificar-distintivo/${String(r.codigo_verificacion)}`,
      estado: String(r.estado),
      terceroDni: String(r.tercero_dni || ''),
      terceroNombreCompleto: String(r.tercero_nombre_completo || ''),
      terceroCelular: r.tercero_celular ? String(r.tercero_celular) : null,
      terceroParentesco: r.tercero_parentesco ? String(r.tercero_parentesco) : null,
      aceptaAutorizacionTercero: this.toBool(r.acepta_autorizacion_tercero),
      fechaAceptacionTercero: r.fecha_aceptacion_tercero
        ? new Date(r.fecha_aceptacion_tercero).toISOString()
        : null,
      documentos: {
        cartaPoder: this.toBool(r.tiene_carta_poder),
        cartaPoderNombre: r.carta_poder_nombre ? String(r.carta_poder_nombre) : null,
        dniColegiado: this.toBool(r.tiene_dni_colegiado),
        dniColegiadoNombre: r.dni_colegiado_nombre ? String(r.dni_colegiado_nombre) : null,
        dniTercero: this.toBool(r.tiene_dni_tercero),
        dniTerceroNombre: r.dni_tercero_nombre ? String(r.dni_tercero_nombre) : null,
      },
    };
  }

  async obtenerEstadoAutorizacionTercero(autorizacionId: number) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, codigo_verificacion, estado, expires_at,
          tercero_dni, tercero_nombre_completo,
          CASE WHEN LEN(ISNULL(carta_poder_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_carta_poder,
          carta_poder_nombre,
          CASE WHEN LEN(ISNULL(dni_colegiado_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_colegiado,
          dni_colegiado_nombre,
          CASE WHEN LEN(ISNULL(dni_tercero_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_tercero,
          dni_tercero_nombre
        FROM dbo.distintivo_autorizaciones_tercero
        WHERE id = ${autorizacionId}`,
    );
    const aut = rows?.[0];
    if (!aut) {
      throw new NotFoundException('La solicitud de autorización no existe.');
    }
    return {
      autorizacionId: this.toNum(aut.id),
      codigoVerificacion: String(aut.codigo_verificacion),
      estado: String(aut.estado),
      verificado: aut.estado === 'VERIFICADO',
      documentos: {
        cartaPoder: this.toBool(aut.tiene_carta_poder),
        cartaPoderNombre: aut.carta_poder_nombre ? String(aut.carta_poder_nombre) : null,
        dniColegiado: this.toBool(aut.tiene_dni_colegiado),
        dniColegiadoNombre: aut.dni_colegiado_nombre ? String(aut.dni_colegiado_nombre) : null,
        dniTercero: this.toBool(aut.tiene_dni_tercero),
        dniTerceroNombre: aut.dni_tercero_nombre ? String(aut.dni_tercero_nombre) : null,
      },
    };
  }

  async eliminarAutorizacionTercero(
    autorizacionId: number,
    userId?: string,
    ip?: string,
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, codigo_verificacion, estado, colegiado_id, tercero_dni, tercero_nombre_completo
        FROM dbo.distintivo_autorizaciones_tercero
        WHERE id = ${autorizacionId}`,
    );
    const aut = rows?.[0];
    if (!aut) {
      throw new NotFoundException('La autorización de tercero no existe.');
    }
    if (String(aut.estado) === 'USADO') {
      throw new ConflictException(
        'No se pueden eliminar documentos de una autorización que ya fue utilizada en una entrega.',
      );
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero
        SET estado = 'CANCELADO',
            carta_poder_base64 = NULL,
            carta_poder_mime = NULL,
            carta_poder_nombre = NULL,
            dni_colegiado_base64 = NULL,
            dni_colegiado_mime = NULL,
            dni_colegiado_nombre = NULL,
            dni_tercero_base64 = NULL,
            dni_tercero_mime = NULL,
            dni_tercero_nombre = NULL,
            updated_at = GETDATE()
        WHERE id = ${autorizacionId}`,
    );

    await this.auditService.log({
      userId: userId || 'SISTEMA',
      action: 'DELETE',
      entity: 'distintivo_autorizacion_tercero',
      entityId: String(autorizacionId),
      changes: {
        codigoVerificacion: String(aut.codigo_verificacion || ''),
        colegiadoId: String(aut.colegiado_id || ''),
        terceroDni: String(aut.tercero_dni || ''),
        motivo: 'ELIMINACION_DOCUMENTOS_TERCERO_RECOLECCION_TITULAR',
      },
      ipAddress: ip,
    });

    return {
      eliminado: true,
      autorizacionId,
    };
  }

  async actualizarBiometriaEntrega(
    entregaId: number,
    dto: { huellaPngBase64?: string; firmaBase64?: string },
    userId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const tieneHuella = Boolean(dto.huellaPngBase64 && dto.huellaPngBase64.trim().length > 0);
    const tieneFirma = Boolean(dto.firmaBase64 && dto.firmaBase64.trim().length > 0);
    if (!tieneHuella && !tieneFirma) {
      throw new BadRequestException('Debe enviar al menos una imagen de huella o firma.');
    }

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 e.id, e.codigo, e.validacion_id, e.firma_remota_id, e.colegiado_id, e.dni, e.cip, e.nombre_completo, e.celular_colegiado,
          e.entregado_por, ISNULL(e.regularizacion_tercero_habilitada, 0) AS regularizacion_tercero_habilitada,
          CASE WHEN LEN(ISNULL(e.huella_png_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_huella,
          CASE WHEN LEN(ISNULL(f.firma_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_firma
        FROM dbo.distintivo_entregas e
        LEFT JOIN dbo.distintivo_firmas_remotas f ON f.id = e.firma_remota_id
        WHERE e.id = ${entregaId}`,
    );
    const ent = rows?.[0];
    if (!ent) {
      throw new NotFoundException(`La entrega #${entregaId} no existe.`);
    }

    const userRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 u.id, UPPER(ISNULL(r.codigo, '')) AS rol
        FROM dbo.usuarios u
        LEFT JOIN dbo.roles r ON r.id = u.rol_id
        WHERE u.id = TRY_CONVERT(INT, ${userId || null})`,
    );
    const rol = String(userRows?.[0]?.rol || '');
    const esAdmin = rol === 'ADMINISTRADOR' || rol === 'SUPER_ADMINISTRADOR';
    const esMismoOperador = String(ent.entregado_por || '') === String(userId || '');
    const esMismoOperadorHabilitado =
      this.toBool(ent.regularizacion_tercero_habilitada) && esMismoOperador;
    const faltaHuella = !this.toBool(ent.tiene_huella);
    const faltaFirma = !this.toBool(ent.tiene_firma);
    const puedeSubirFaltante =
      esMismoOperador &&
      ((tieneHuella && faltaHuella) || !tieneHuella) &&
      ((tieneFirma && faltaFirma) || !tieneFirma);

    if (!esAdmin && !esMismoOperadorHabilitado && !puedeSubirFaltante) {
      throw new ForbiddenException(
        'Solo un Administrador o el usuario que registró la entrega (cuando falta huella o firma) puede subirla.',
      );
    }

    const huellaData = tieneHuella
      ? this.validarPngBase64(dto.huellaPngBase64!, 'huella digital')
      : null;
    const firmaData = tieneFirma
      ? this.validarPngBase64(dto.firmaBase64!, 'firma manuscrita')
      : null;

    await this.prisma.$transaction(async (tx) => {
      if (huellaData) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE dbo.distintivo_entregas
            SET huella_png_base64 = ${huellaData.cleanBase64},
                huella_sha256 = ${huellaData.sha256},
                huella_dispositivo = 'Subida manual (Admin)',
                huella_capturada_at = GETDATE(),
                updated_at = GETDATE()
            WHERE id = ${entregaId}`,
        );
      }

      if (firmaData) {
        const firmaRemotaIdExistente = ent.firma_remota_id ? this.toNum(ent.firma_remota_id) : null;
        if (firmaRemotaIdExistente) {
          await tx.$executeRaw(
            Prisma.sql`UPDATE dbo.distintivo_firmas_remotas
              SET firma_base64 = ${firmaData.cleanBase64},
                  firma_sha256 = ${firmaData.sha256},
                  estado = 'FIRMADO',
                  firmado_at = GETDATE(),
                  firmado_ip = ${ip || null}
              WHERE id = ${firmaRemotaIdExistente}`,
          );
        } else {
          const tokenHash = crypto
            .createHash('sha256')
            .update(`ADMIN-BIOMETRIA-${entregaId}-${Date.now()}-${crypto.randomUUID()}`)
            .digest('hex');
          const ins = await tx.$queryRaw<any[]>(
            Prisma.sql`INSERT INTO dbo.distintivo_firmas_remotas (
                validacion_id, colegiado_id, dni, cip, nombre_completo, celular_destino,
                token_hash, estado, firma_base64, firma_sha256, firmado_at, firmado_ip, expires_at, generado_por
              )
              OUTPUT INSERTED.id
              VALUES (
                ${this.toNum(ent.validacion_id)},
                ${String(ent.colegiado_id)},
                ${String(ent.dni)},
                ${String(ent.cip)},
                ${String(ent.nombre_completo)},
                ${String(ent.celular_colegiado || '')},
                ${tokenHash},
                'FIRMADO',
                ${firmaData.cleanBase64},
                ${firmaData.sha256},
                GETDATE(),
                ${ip || null},
                DATEADD(DAY, 1, GETDATE()),
                TRY_CONVERT(INT, ${userId || null})
              )`,
          );
          const nuevoFirmaId = this.toNum(ins?.[0]?.id);
          if (nuevoFirmaId) {
            await tx.$executeRaw(
              Prisma.sql`UPDATE dbo.distintivo_entregas
                SET firma_remota_id = ${nuevoFirmaId},
                    updated_at = GETDATE()
                WHERE id = ${entregaId}`,
            );
          }
        }
      }
    });

    await this.auditService.log({
      userId: userId || 'SISTEMA',
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'ACTUALIZAR_BIOMETRIA_ADMIN',
        codigo: String(ent.codigo),
        huellaActualizada: Boolean(huellaData),
        firmaActualizada: Boolean(firmaData),
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      id: entregaId,
      codigo: String(ent.codigo),
      huellaActualizada: Boolean(huellaData),
      firmaActualizada: Boolean(firmaData),
    };
  }

  async obtenerDocumentoTerceroInterno(
    entregaId: number,
    tipo: 'carta-poder' | 'dni-colegiado' | 'dni-tercero',
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 carta_poder_base64, carta_poder_mime, carta_poder_nombre,
          dni_colegiado_base64, dni_colegiado_mime, dni_colegiado_nombre,
          dni_tercero_base64, dni_tercero_mime, dni_tercero_nombre
        FROM dbo.distintivo_entregas
        WHERE id = ${entregaId}`,
    );
    if (!rows?.[0]) {
      throw new NotFoundException('La entrega solicitada no existe.');
    }
    return this.decodificarDocumentoAdjunto(rows[0], tipo);
  }

  async listarConfiguracionSedes() {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT
          l.id, l.codigo, l.nombre, l.direccion, l.responsable, l.activo,
          ISNULL(l.huellero_activo, 1) AS huelleroActivo,
          ISNULL(l.firma_activa, 1) AS firmaActiva,
          ISNULL(l.padron_activo, 0) AS padronActivo,
          ISNULL(l.tickets_auto_activo, 0) AS ticketsAutoActivo,
          ISNULL(l.regularizar_tercero_activo, 0) AS regularizarTerceroActivo
        FROM dbo.locales l
        WHERE l.activo = 1
        ORDER BY l.nombre ASC`,
    );
    return rows.map((l) => ({
      id: this.toNum(l.id),
      codigo: String(l.codigo),
      nombre: String(l.nombre),
      direccion: l.direccion ? String(l.direccion) : null,
      responsable: l.responsable ? String(l.responsable) : null,
      huelleroActivo: this.toBool(l.huelleroActivo),
      firmaActiva: this.toBool(l.firmaActiva),
      padronActivo: this.toBool(l.padronActivo),
      ticketsAutoActivo: this.toBool(l.ticketsAutoActivo),
      regularizarTerceroActivo: this.toBool(l.regularizarTerceroActivo),
    }));
  }

  async actualizarConfiguracionSede(
    localId: number,
    dto: ActualizarConfigSedeDto,
    userId: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const prevRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, codigo, nombre,
          ISNULL(huellero_activo, 1) AS huelleroActivo,
          ISNULL(firma_activa, 1) AS firmaActiva,
          ISNULL(padron_activo, 0) AS padronActivo,
          ISNULL(tickets_auto_activo, 0) AS ticketsAutoActivo,
          ISNULL(regularizar_tercero_activo, 0) AS regularizarTerceroActivo
        FROM dbo.locales
        WHERE id = ${localId} AND activo = 1`,
    );
    const prev = prevRows?.[0];
    if (!prev) {
      throw new NotFoundException(`La sede/local #${localId} no existe o está inactiva.`);
    }

    const nuevoHuellero =
      dto.huelleroActivo !== undefined ? dto.huelleroActivo : this.toBool(prev.huelleroActivo);
    const nuevaFirma =
      dto.firmaActiva !== undefined ? dto.firmaActiva : this.toBool(prev.firmaActiva);
    const nuevoPadron =
      dto.padronActivo !== undefined ? dto.padronActivo : this.toBool(prev.padronActivo);
    const nuevoTicketsAuto =
      dto.ticketsAutoActivo !== undefined
        ? dto.ticketsAutoActivo
        : this.toBool(prev.ticketsAutoActivo);
    const nuevoRegularizarTercero =
      dto.regularizarTerceroActivo !== undefined
        ? dto.regularizarTerceroActivo
        : this.toBool(prev.regularizarTerceroActivo);

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.locales
        SET huellero_activo = ${nuevoHuellero ? 1 : 0},
            firma_activa = ${nuevaFirma ? 1 : 0},
            padron_activo = ${nuevoPadron ? 1 : 0},
            tickets_auto_activo = ${nuevoTicketsAuto ? 1 : 0},
            regularizar_tercero_activo = ${nuevoRegularizarTercero ? 1 : 0},
            updated_at = GETDATE()
        WHERE id = ${localId}`,
    );

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'local_config_huellero',
      entityId: String(localId),
      changes: {
        sede: String(prev.nombre),
        anterior: {
          huelleroActivo: this.toBool(prev.huelleroActivo),
          firmaActiva: this.toBool(prev.firmaActiva),
          padronActivo: this.toBool(prev.padronActivo),
          ticketsAutoActivo: this.toBool(prev.ticketsAutoActivo),
          regularizarTerceroActivo: this.toBool(prev.regularizarTerceroActivo),
        },
        nuevo: {
          huelleroActivo: nuevoHuellero,
          firmaActiva: nuevaFirma,
          padronActivo: nuevoPadron,
          ticketsAutoActivo: nuevoTicketsAuto,
          regularizarTerceroActivo: nuevoRegularizarTercero,
        },
      },
      ipAddress,
      userAgent,
    });

    return {
      id: this.toNum(prev.id),
      codigo: String(prev.codigo),
      nombre: String(prev.nombre),
      huelleroActivo: nuevoHuellero,
      firmaActiva: nuevaFirma,
      padronActivo: nuevoPadron,
      ticketsAutoActivo: nuevoTicketsAuto,
      regularizarTerceroActivo: nuevoRegularizarTercero,
    };
  }

  async listarMisTickets(
    userId?: string,
    estadoFiltro?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
  ) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new BadRequestException('Usuario no identificado para consultar tickets.');
    }
    const estado = estadoFiltro && ['TODOS', 'DISPONIBLE', 'BLOQUEADO', 'USADO'].includes(estadoFiltro)
      ? estadoFiltro
      : 'TODOS';

    const [rows, resumenRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            t.id, t.numero_ticket, t.numero_orden, t.estado, t.entrega_id,
            t.usado_at, t.created_at,
            t.lote_uid, t.lote_tipo, t.lote_etiqueta,
            e.codigo AS entrega_codigo,
            e.nombre_completo AS colegiado_nombre,
            e.cip AS colegiado_cip,
            e.dni AS colegiado_dni
          FROM dbo.distintivo_usuario_tickets t
          LEFT JOIN dbo.distintivo_entregas e ON e.id = t.entrega_id
          WHERE t.usuario_id = ${uid}
            ${estado !== 'TODOS' ? Prisma.sql`AND t.estado = ${estado}` : Prisma.empty}
          ORDER BY
            CASE WHEN t.estado = 'DISPONIBLE' THEN 0 WHEN t.estado = 'BLOQUEADO' THEN 1 ELSE 2 END ASC,
            ISNULL(t.numero_orden, 9223372036854775807) ASC,
            t.id ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            SUM(CASE WHEN estado = 'DISPONIBLE' THEN 1 ELSE 0 END) AS disponibles,
            SUM(CASE WHEN estado = 'BLOQUEADO' THEN 1 ELSE 0 END) AS bloqueados,
            SUM(CASE WHEN estado = 'USADO' THEN 1 ELSE 0 END) AS usados
          FROM dbo.distintivo_usuario_tickets
          WHERE usuario_id = ${uid}`,
      ),
    ]);

    const disponiblesCount = this.toNum(resumenRows?.[0]?.disponibles, 0);
    const bloqueadosCount = this.toNum(resumenRows?.[0]?.bloqueados, 0);
    const usadosCount = this.toNum(resumenRows?.[0]?.usados, 0);
    const siguienteRow = (rows || []).find((r) => String(r.estado) === 'DISPONIBLE') || null;
    let siguienteTicket = siguienteRow
      ? { id: this.toNum(siguienteRow.id), numeroTicket: String(siguienteRow.numero_ticket) }
      : null;

    if (!siguienteTicket && disponiblesCount > 0) {
      const nextRows = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 id, numero_ticket
          FROM dbo.distintivo_usuario_tickets
          WHERE usuario_id = ${uid} AND estado = 'DISPONIBLE'
          ORDER BY ISNULL(numero_orden, 9223372036854775807) ASC, id ASC`,
      );
      if (nextRows?.[0]) {
        siguienteTicket = {
          id: this.toNum(nextRows[0].id),
          numeroTicket: String(nextRows[0].numero_ticket),
        };
      }
    }

    const lotesMap = new Map<
      string,
      {
        loteUid: string;
        loteTipo: 'RANGO' | 'INDIVIDUAL';
        etiqueta: string;
        total: number;
        disponibles: number;
        usados: number;
        bloqueados: number;
        puedeEliminar: boolean;
        createdAt: string | null;
      }
    >();

    for (const r of rows || []) {
      const key = r.lote_uid ? String(r.lote_uid) : `SINGLE-${r.id}`;
      const existing = lotesMap.get(key);
      const st = String(r.estado);
      if (!existing) {
        lotesMap.set(key, {
          loteUid: key,
          loteTipo: r.lote_tipo === 'RANGO' ? 'RANGO' : 'INDIVIDUAL',
          etiqueta: r.lote_etiqueta ? String(r.lote_etiqueta) : String(r.numero_ticket),
          total: 1,
          disponibles: st === 'DISPONIBLE' ? 1 : 0,
          usados: st === 'USADO' ? 1 : 0,
          bloqueados: st === 'BLOQUEADO' ? 1 : 0,
          puedeEliminar: st !== 'USADO',
          createdAt: r.created_at ? this.toLimaIso(r.created_at) : null,
        });
      } else {
        existing.total += 1;
        if (st === 'DISPONIBLE') existing.disponibles += 1;
        else if (st === 'USADO') {
          existing.usados += 1;
          existing.puedeEliminar = false;
        } else if (st === 'BLOQUEADO') {
          existing.bloqueados += 1;
        }
      }
    }

    return {
      disponiblesCount,
      bloqueadosCount,
      usadosCount,
      siguienteTicket,
      lotes: Array.from(lotesMap.values()),
      items: (rows || []).map((r) => ({
        id: this.toNum(r.id),
        numeroTicket: String(r.numero_ticket),
        estado: String(r.estado) as 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
        entregaId: r.entrega_id ? this.toNum(r.entrega_id) : null,
        entregaCodigo: r.entrega_codigo ? String(r.entrega_codigo) : null,
        colegiadoNombre: r.colegiado_nombre ? String(r.colegiado_nombre) : null,
        colegiadoCip: r.colegiado_cip ? String(r.colegiado_cip) : null,
        usadoAt: r.usado_at ? this.toLimaIso(r.usado_at) : null,
        createdAt: r.created_at ? this.toLimaIso(r.created_at) : null,
      })),
    };
  }

  async registrarMisTickets(
    dto: {
      modo: 'RANGO' | 'INDIVIDUAL';
      desde?: string;
      hasta?: string;
      prefijo?: string;
      numeros?: string[];
    },
    userId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const uid = Number(userId);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new BadRequestException('Usuario no identificado para registrar tickets.');
    }

    const candidatos: Array<{ numeroTicket: string; numeroOrden: number | null }> = [];
    const vistos = new Set<string>();

    if (dto.modo === 'RANGO') {
      const desdeStr = String(dto.desde || '').trim();
      const hastaStr = String(dto.hasta || '').trim();
      const prefijo = String(dto.prefijo || '').trim();
      if (prefijo && !/^[A-Za-z0-9-]+$/.test(prefijo)) {
        throw new BadRequestException('El prefijo solo debe contener letras, números o guiones.');
      }
      if (!/^\d+$/.test(desdeStr) || !/^\d+$/.test(hastaStr)) {
        throw new BadRequestException('Para rango, "Desde" y "Hasta" deben ser números enteros positivos.');
      }
      const nDesde = Number(desdeStr);
      const nHasta = Number(hastaStr);
      if (nDesde < 1 || nHasta < nDesde) {
        throw new BadRequestException('El rango es inválido: "Hasta" debe ser mayor o igual a "Desde".');
      }
      const cantidad = nHasta - nDesde + 1;
      if (cantidad > 2000) {
        throw new BadRequestException('Solo puede registrar hasta 2,000 tickets por rango.');
      }
      const padWidth = desdeStr.length > 1 && desdeStr.startsWith('0') ? desdeStr.length : 0;
      for (let n = nDesde; n <= nHasta; n++) {
        const numFmt = padWidth > 0 ? String(n).padStart(padWidth, '0') : String(n);
        const numeroTicket = `${prefijo}${numFmt}`;
        if (numeroTicket.length > 50) {
          throw new BadRequestException('El número de ticket generado excede los 50 caracteres.');
        }
        if (!vistos.has(numeroTicket)) {
          vistos.add(numeroTicket);
          candidatos.push({ numeroTicket, numeroOrden: n });
        }
      }
    } else {
      const lista = Array.isArray(dto.numeros) ? dto.numeros : [];
      for (const raw of lista) {
        const limpio = String(raw || '').trim();
        if (!limpio) continue;
        if (!/^[A-Za-z0-9-]+$/.test(limpio)) {
          throw new BadRequestException(
            `El ticket "${limpio}" solo debe contener letras, números o guiones.`,
          );
        }
        if (!vistos.has(limpio)) {
          vistos.add(limpio);
          const orden = /^\d+$/.test(limpio) && Number(limpio) <= Number.MAX_SAFE_INTEGER
            ? Number(limpio)
            : null;
          candidatos.push({ numeroTicket: limpio, numeroOrden: orden });
        }
      }
      if (candidatos.length === 0) {
        throw new BadRequestException('Debe ingresar al menos un número de ticket válido.');
      }
      if (candidatos.length > 500) {
        throw new BadRequestException('Solo puede registrar hasta 500 tickets individuales por vez.');
      }
    }

    const todosNumeros = candidatos.map((c) => c.numeroTicket);
    const campana = await this.obtenerCampanaActiva();

    const [existentesPool, existentesEntregas] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT numero_ticket
          FROM dbo.distintivo_usuario_tickets
          WHERE numero_ticket IN (${Prisma.join(todosNumeros)})`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT numero_vale
          FROM dbo.distintivo_entregas
          WHERE campana_id = ${campana.id}
            AND estado <> 'ANULADO'
            AND numero_vale IN (${Prisma.join(todosNumeros)})`,
      ),
    ]);

    const ocupados = new Set<string>([
      ...(existentesPool || []).map((r) => String(r.numero_ticket)),
      ...(existentesEntregas || []).map((r) => String(r.numero_vale)),
    ]);

    if (ocupados.size > 0) {
      const muestra = Array.from(ocupados).slice(0, 5).join(', ');
      throw new ConflictException(
        `Los siguientes tickets ya están registrados o en uso: ${muestra}${ocupados.size > 5 ? ` (y ${ocupados.size - 5} más)` : ''}.`,
      );
    }

    const rangoLoteUid = dto.modo === 'RANGO' ? crypto.randomUUID() : null;
    const rangoEtiqueta =
      dto.modo === 'RANGO'
        ? `${candidatos[0]?.numeroTicket} – ${candidatos[candidatos.length - 1]?.numeroTicket}`
        : null;

    await this.prisma.$transaction(
      async (tx) => {
        const CHUNK_SIZE = 100;
        for (let i = 0; i < candidatos.length; i += CHUNK_SIZE) {
          const chunk = candidatos.slice(i, i + CHUNK_SIZE);
          const valueTuples = chunk.map((c) => {
            const loteUid = rangoLoteUid || crypto.randomUUID();
            const loteTipo = dto.modo === 'RANGO' ? 'RANGO' : 'INDIVIDUAL';
            const loteEtiqueta = rangoEtiqueta || c.numeroTicket;
            return Prisma.sql`(
              ${uid}, ${c.numeroTicket}, ${c.numeroOrden}, 'DISPONIBLE',
              ${loteUid}, ${loteTipo}, ${loteEtiqueta}
            )`;
          });
          await tx.$executeRaw(
            Prisma.sql`INSERT INTO dbo.distintivo_usuario_tickets (
                usuario_id, numero_ticket, numero_orden, estado,
                lote_uid, lote_tipo, lote_etiqueta
              )
              VALUES ${Prisma.join(valueTuples)}`,
          );
        }
      },
      { timeout: 30000, maxWait: 10000 },
    );

    await this.auditService.log({
      userId: String(uid),
      action: 'CREATE',
      entity: 'distintivo_usuario_ticket',
      entityId: String(uid),
      changes: {
        modo: dto.modo,
        cantidad: candidatos.length,
        primero: candidatos[0]?.numeroTicket,
        ultimo: candidatos[candidatos.length - 1]?.numeroTicket,
      },
      ipAddress: ip,
      userAgent,
    });

    return {
      registrados: candidatos.length,
      primero: candidatos[0]?.numeroTicket,
      ultimo: candidatos[candidatos.length - 1]?.numeroTicket,
    };
  }

  async validarMisTicketsDisponibles(dto: {
    modo: 'RANGO' | 'INDIVIDUAL';
    desde?: string;
    hasta?: string;
    prefijo?: string;
    numeros?: string[];
  }) {
    const candidatos: string[] = [];
    const vistos = new Set<string>();

    if (dto.modo === 'RANGO') {
      const desdeStr = String(dto.desde || '').trim();
      const hastaStr = String(dto.hasta || '').trim();
      const prefijo = String(dto.prefijo || '').trim();
      if (!/^\d+$/.test(desdeStr) || !/^\d+$/.test(hastaStr)) {
        return {
          disponible: false,
          totalCandidatos: 0,
          ocupados: [] as string[],
          mensaje: 'Ingrese números enteros válidos en Desde y Hasta.',
        };
      }
      const nDesde = Number(desdeStr);
      const nHasta = Number(hastaStr);
      if (nDesde < 1 || nHasta < nDesde || nHasta - nDesde + 1 > 2000) {
        return {
          disponible: false,
          totalCandidatos: 0,
          ocupados: [] as string[],
          mensaje: 'El rango debe ser válido (Hasta >= Desde, máximo 2,000 tickets).',
        };
      }
      const padWidth = desdeStr.length > 1 && desdeStr.startsWith('0') ? desdeStr.length : 0;
      for (let n = nDesde; n <= nHasta; n++) {
        const numFmt = padWidth > 0 ? String(n).padStart(padWidth, '0') : String(n);
        const numeroTicket = `${prefijo}${numFmt}`;
        if (!vistos.has(numeroTicket)) {
          vistos.add(numeroTicket);
          candidatos.push(numeroTicket);
        }
      }
    } else {
      const lista = Array.isArray(dto.numeros) ? dto.numeros : [];
      for (const raw of lista) {
        const limpio = String(raw || '').trim();
        if (!limpio || !/^[A-Za-z0-9-]+$/.test(limpio)) continue;
        if (!vistos.has(limpio)) {
          vistos.add(limpio);
          candidatos.push(limpio);
        }
      }
      if (candidatos.length === 0 || candidatos.length > 500) {
        return {
          disponible: false,
          totalCandidatos: 0,
          ocupados: [] as string[],
          mensaje: 'Ingrese al menos un número de ticket válido (máximo 500).',
        };
      }
    }

    const campana = await this.obtenerCampanaActiva();
    const [existentesPool, existentesEntregas] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT numero_ticket
          FROM dbo.distintivo_usuario_tickets
          WHERE numero_ticket IN (${Prisma.join(candidatos)})`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT numero_vale
          FROM dbo.distintivo_entregas
          WHERE campana_id = ${campana.id}
            AND estado <> 'ANULADO'
            AND numero_vale IN (${Prisma.join(candidatos)})`,
      ),
    ]);

    const ocupados = Array.from(
      new Set<string>([
        ...(existentesPool || []).map((r) => String(r.numero_ticket)),
        ...(existentesEntregas || []).map((r) => String(r.numero_vale)),
      ]),
    );

    if (ocupados.length > 0) {
      const muestra = ocupados.slice(0, 6).join(', ');
      return {
        disponible: false,
        totalCandidatos: candidatos.length,
        ocupados,
        mensaje: `Ya están registrados o en uso: ${muestra}${ocupados.length > 6 ? ` (y ${ocupados.length - 6} más)` : ''}. No se pueden registrar.`,
      };
    }

    return {
      disponible: true,
      totalCandidatos: candidatos.length,
      ocupados: [] as string[],
      mensaje: `✓ ${candidatos.length} ticket(s) disponibles para registrar.`,
    };
  }

  async actualizarMiTicket(
    ticketId: number,
    dto: { numeroTicket: string },
    userId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const uid = Number(userId);
    const nuevoNum = String(dto.numeroTicket || '').trim();
    if (!nuevoNum || !/^[A-Za-z0-9-]+$/.test(nuevoNum)) {
      throw new BadRequestException('Número de ticket inválido.');
    }

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, usuario_id, numero_ticket, estado
        FROM dbo.distintivo_usuario_tickets
        WHERE id = ${ticketId}`,
    );
    const tkt = rows?.[0];
    if (!tkt || this.toNum(tkt.usuario_id) !== uid) {
      throw new NotFoundException('El ticket indicado no existe para su usuario.');
    }
    if (String(tkt.estado) !== 'DISPONIBLE') {
      throw new ConflictException('No se puede editar un ticket que ya fue utilizado en una entrega.');
    }

    if (String(tkt.numero_ticket) !== nuevoNum) {
      const campana = await this.obtenerCampanaActiva();
      const [dupPool, dupEnt] = await Promise.all([
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 id FROM dbo.distintivo_usuario_tickets
            WHERE numero_ticket = ${nuevoNum} AND id <> ${ticketId}`,
        ),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 id FROM dbo.distintivo_entregas
            WHERE campana_id = ${campana.id} AND estado = 'ENTREGADO' AND numero_vale = ${nuevoNum}`,
        ),
      ]);
      if (dupPool?.length > 0 || dupEnt?.length > 0) {
        throw new ConflictException(`El número de ticket "${nuevoNum}" ya se encuentra registrado.`);
      }
    }

    const orden = /^\d+$/.test(nuevoNum) && Number(nuevoNum) <= Number.MAX_SAFE_INTEGER
      ? Number(nuevoNum)
      : null;

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_usuario_tickets
        SET numero_ticket = ${nuevoNum},
            numero_orden = ${orden},
            updated_at = GETDATE()
        WHERE id = ${ticketId} AND usuario_id = ${uid} AND estado = 'DISPONIBLE'`,
    );

    await this.auditService.log({
      userId: String(uid),
      action: 'UPDATE',
      entity: 'distintivo_usuario_ticket',
      entityId: String(ticketId),
      changes: { anterior: String(tkt.numero_ticket), nuevo: nuevoNum },
      ipAddress: ip,
      userAgent,
    });

    return { id: ticketId, numeroTicket: nuevoNum };
  }

  async eliminarMiTicket(
    ticketId: number,
    userId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const uid = Number(userId);
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, usuario_id, numero_ticket, estado
        FROM dbo.distintivo_usuario_tickets
        WHERE id = ${ticketId}`,
    );
    const tkt = rows?.[0];
    if (!tkt || this.toNum(tkt.usuario_id) !== uid) {
      throw new NotFoundException('El ticket indicado no existe para su usuario.');
    }
    if (String(tkt.estado) !== 'DISPONIBLE') {
      throw new ConflictException('No se puede eliminar un ticket que ya fue utilizado en una entrega.');
    }

    await this.prisma.$executeRaw(
      Prisma.sql`DELETE FROM dbo.distintivo_usuario_tickets
        WHERE id = ${ticketId} AND usuario_id = ${uid} AND estado = 'DISPONIBLE'`,
    );

    await this.auditService.log({
      userId: String(uid),
      action: 'DELETE',
      entity: 'distintivo_usuario_ticket',
      entityId: String(ticketId),
      changes: { numeroTicket: String(tkt.numero_ticket) },
      ipAddress: ip,
      userAgent,
    });

    return { eliminado: true, id: ticketId };
  }

  async eliminarMiLoteTickets(
    loteUid: string,
    userId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const uid = Number(userId);
    const key = String(loteUid || '').trim();
    if (!key) {
      throw new BadRequestException('Identificador de rango/ticket inválido.');
    }

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT id, numero_ticket, estado, lote_etiqueta
        FROM dbo.distintivo_usuario_tickets
        WHERE usuario_id = ${uid}
          AND ISNULL(lote_uid, 'SINGLE-' + CAST(id AS VARCHAR(36))) = ${key}`,
    );

    if (!rows || rows.length === 0) {
      throw new NotFoundException('El rango o ticket indicado no existe para su usuario.');
    }

    const usados = rows.filter((r) => String(r.estado) === 'USADO').length;
    if (usados > 0) {
      throw new ConflictException(
        'No se puede eliminar este rango porque ya se utilizó al menos un ticket del mismo.',
      );
    }

    await this.prisma.$executeRaw(
      Prisma.sql`DELETE FROM dbo.distintivo_usuario_tickets
        WHERE usuario_id = ${uid}
          AND ISNULL(lote_uid, 'SINGLE-' + CAST(id AS VARCHAR(36))) = ${key}
          AND estado <> 'USADO'`,
    );

    await this.auditService.log({
      userId: String(uid),
      action: 'DELETE',
      entity: 'distintivo_usuario_ticket_lote',
      entityId: key,
      changes: {
        etiqueta: rows[0]?.lote_etiqueta || rows[0]?.numero_ticket,
        eliminados: rows.length,
      },
      ipAddress: ip,
      userAgent,
    });

    return { eliminado: true, loteUid: key, eliminados: rows.length };
  }

  async listarTicketsAdmin(
    usuarioIdFiltro?: number,
    estadoFiltro?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
  ) {
    const estado =
      estadoFiltro && ['TODOS', 'DISPONIBLE', 'BLOQUEADO', 'USADO'].includes(estadoFiltro)
        ? estadoFiltro
        : 'TODOS';

    const [rows, usuariosRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
            t.id, t.usuario_id, t.numero_ticket, t.numero_orden, t.estado, t.entrega_id,
            t.usado_at, t.created_at,
            u.username AS usuario_username,
            ISNULL(u.nombre_completo, u.username) AS usuario_nombre,
            e.codigo AS entrega_codigo,
            e.nombre_completo AS colegiado_nombre,
            e.cip AS colegiado_cip,
            e.dni AS colegiado_dni
          FROM dbo.distintivo_usuario_tickets t
          LEFT JOIN dbo.usuarios u ON u.id = t.usuario_id
          LEFT JOIN dbo.distintivo_entregas e ON e.id = t.entrega_id
          WHERE 1 = 1
            ${usuarioIdFiltro ? Prisma.sql`AND t.usuario_id = ${usuarioIdFiltro}` : Prisma.empty}
            ${estado !== 'TODOS' ? Prisma.sql`AND t.estado = ${estado}` : Prisma.empty}
          ORDER BY
            t.usuario_id ASC,
            CASE WHEN t.estado = 'DISPONIBLE' THEN 0 WHEN t.estado = 'BLOQUEADO' THEN 1 ELSE 2 END ASC,
            ISNULL(t.numero_orden, 9223372036854775807) ASC,
            t.id ASC`,
      ),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT DISTINCT
            u.id, u.username,
            ISNULL(u.nombre_completo, u.username) AS nombre_completo
          FROM dbo.distintivo_usuario_tickets t
          INNER JOIN dbo.usuarios u ON u.id = t.usuario_id
          ORDER BY nombre_completo ASC`,
      ),
    ]);

    return {
      items: (rows || []).map((r) => ({
        id: this.toNum(r.id),
        usuarioId: this.toNum(r.usuario_id),
        usuarioUsername: r.usuario_username ? String(r.usuario_username) : '',
        usuarioNombre: r.usuario_nombre ? String(r.usuario_nombre) : `Usuario #${r.usuario_id}`,
        numeroTicket: String(r.numero_ticket),
        estado: String(r.estado) as 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
        entregaId: r.entrega_id ? this.toNum(r.entrega_id) : null,
        entregaCodigo: r.entrega_codigo ? String(r.entrega_codigo) : null,
        colegiadoNombre: r.colegiado_nombre ? String(r.colegiado_nombre) : null,
        colegiadoCip: r.colegiado_cip ? String(r.colegiado_cip) : null,
        colegiadoDni: r.colegiado_dni ? String(r.colegiado_dni) : null,
        usadoAt: r.usado_at ? new Date(r.usado_at).toISOString() : null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : null,
      })),
      usuarios: (usuariosRows || []).map((u) => ({
        id: this.toNum(u.id),
        username: String(u.username || ''),
        nombreCompleto: String(u.nombre_completo || u.username || ''),
      })),
    };
  }

  async actualizarTicketAdmin(
    ticketId: number,
    dto: { numeroTicket: string },
    adminUserId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const nuevoNum = String(dto.numeroTicket || '').trim();
    if (!nuevoNum || !/^[A-Za-z0-9-]+$/.test(nuevoNum)) {
      throw new BadRequestException('Número de ticket inválido.');
    }

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, usuario_id, numero_ticket, estado, entrega_id
        FROM dbo.distintivo_usuario_tickets
        WHERE id = ${ticketId}`,
    );
    const tkt = rows?.[0];
    if (!tkt) {
      throw new NotFoundException('El ticket indicado no existe.');
    }

    if (String(tkt.numero_ticket) !== nuevoNum) {
      const [dupTicket, dupEntrega] = await Promise.all([
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 id FROM dbo.distintivo_usuario_tickets WHERE numero_ticket = ${nuevoNum} AND id <> ${ticketId}`,
        ),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 id FROM dbo.distintivo_entregas WHERE numero_vale = ${nuevoNum} AND estado <> 'ANULADO' AND id <> ${this.toNum(tkt.entrega_id, -1)}`,
        ),
      ]);
      if (dupTicket?.length > 0 || dupEntrega?.length > 0) {
        throw new ConflictException(`El ticket ${nuevoNum} ya está registrado o utilizado.`);
      }
    }

    const orden = /^\d+$/.test(nuevoNum) ? Number(nuevoNum) : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_usuario_tickets
          SET numero_ticket = ${nuevoNum},
              numero_orden = ${orden},
              updated_at = GETDATE()
          WHERE id = ${ticketId}`,
      );
      if (tkt.entrega_id) {
        await tx.$executeRaw(
          Prisma.sql`UPDATE dbo.distintivo_entregas
            SET numero_vale = ${nuevoNum},
                updated_at = GETDATE()
            WHERE id = ${this.toNum(tkt.entrega_id)}`,
        );
      }
    });

    await this.auditService.log({
      userId: String(adminUserId || ''),
      action: 'UPDATE',
      entity: 'distintivo_usuario_ticket',
      entityId: String(ticketId),
      changes: {
        subAction: 'ADMIN_ACTUALIZAR_TICKET',
        anterior: String(tkt.numero_ticket),
        nuevo: nuevoNum,
        entregaIdSincronizada: tkt.entrega_id ? this.toNum(tkt.entrega_id) : null,
      },
      ipAddress: ip,
      userAgent,
    });

    return { id: ticketId, numeroTicket: nuevoNum };
  }

  async actualizarNumeroValeEntrega(
    entregaId: number,
    numeroVale: string,
    adminUserId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const nuevoNum = String(numeroVale || '').trim();
    if (!nuevoNum || !/^[A-Za-z0-9-]+$/.test(nuevoNum)) {
      throw new BadRequestException('Número de ticket/vale inválido.');
    }

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, codigo, campana_id, numero_vale, estado
        FROM dbo.distintivo_entregas
        WHERE id = ${entregaId}`,
    );
    const entrega = rows?.[0];
    if (!entrega) {
      throw new NotFoundException('La entrega indicada no existe.');
    }

    const anterior = entrega.numero_vale ? String(entrega.numero_vale) : null;
    if (anterior !== nuevoNum) {
      const [dupEntrega, dupTicket] = await Promise.all([
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 id FROM dbo.distintivo_entregas
            WHERE campana_id = ${this.toNum(entrega.campana_id)}
              AND numero_vale = ${nuevoNum}
              AND estado <> 'ANULADO'
              AND id <> ${entregaId}`,
        ),
        this.prisma.$queryRaw<any[]>(
          Prisma.sql`SELECT TOP 1 id FROM dbo.distintivo_usuario_tickets
            WHERE numero_ticket = ${nuevoNum}
              AND ISNULL(entrega_id, -1) <> ${entregaId}`,
        ),
      ]);
      if (dupEntrega?.length > 0 || dupTicket?.length > 0) {
        throw new ConflictException(`El ticket/vale ${nuevoNum} ya está registrado o utilizado.`);
      }
    }

    const orden = /^\d+$/.test(nuevoNum) ? Number(nuevoNum) : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_entregas
          SET numero_vale = ${nuevoNum},
              updated_at = GETDATE()
          WHERE id = ${entregaId}`,
      );
      await tx.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_usuario_tickets
          SET numero_ticket = ${nuevoNum},
              numero_orden = ${orden},
              updated_at = GETDATE()
          WHERE entrega_id = ${entregaId}`,
      );
    });

    await this.auditService.log({
      userId: String(adminUserId || ''),
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'ADMIN_ACTUALIZAR_TICKET_ENTREGA',
        codigo: String(entrega.codigo),
        anterior,
        nuevo: nuevoNum,
      },
      ipAddress: ip,
      userAgent,
    });

    return { id: entregaId, numeroVale: nuevoNum };
  }

  async actualizarNumeroPadronEntrega(
    entregaId: number,
    numeroPadron: string,
    adminUserId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const nuevoPadron = String(numeroPadron || '').trim();
    if (!nuevoPadron || !/^[A-Za-z0-9-]+$/.test(nuevoPadron)) {
      throw new BadRequestException('Número de padrón inválido.');
    }

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, codigo, campana_id, local_id, numero_padron, estado
        FROM dbo.distintivo_entregas
        WHERE id = ${entregaId}`,
    );
    const entrega = rows?.[0];
    if (!entrega) {
      throw new NotFoundException('La entrega indicada no existe.');
    }

    const anterior = entrega.numero_padron ? String(entrega.numero_padron) : null;
    if (anterior !== nuevoPadron) {
      const localId = entrega.local_id !== null && entrega.local_id !== undefined
        ? this.toNum(entrega.local_id)
        : null;
      const dupPadron = await this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1 id, codigo, cip, nombre_completo
          FROM dbo.distintivo_entregas
          WHERE campana_id = ${this.toNum(entrega.campana_id)}
            AND numero_padron = ${nuevoPadron}
            AND estado <> 'ANULADO'
            AND id <> ${entregaId}
            ${localId !== null ? Prisma.sql`AND local_id = ${localId}` : Prisma.sql`AND local_id IS NULL`}`,
      );
      if (dupPadron?.length > 0) {
        throw new ConflictException(
          `El N° de Padrón "${nuevoPadron}" ya está registrado en este local en la entrega ${dupPadron[0].codigo} (${dupPadron[0].nombre_completo}, CIP ${dupPadron[0].cip}).`,
        );
      }
    }

    try {
      await this.prisma.$executeRaw(
        Prisma.sql`UPDATE dbo.distintivo_entregas
          SET numero_padron = ${nuevoPadron},
              updated_at = GETDATE()
          WHERE id = ${entregaId}`,
      );
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('UQ_distintivo_entregas_numero_padron') || msg.includes('2601') || msg.includes('2627')) {
        throw new ConflictException(`El N° de Padrón "${nuevoPadron}" ya está registrado en otra entrega.`);
      }
      throw err;
    }

    await this.auditService.log({
      userId: String(adminUserId || ''),
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'ADMIN_ACTUALIZAR_PADRON_ENTREGA',
        codigo: String(entrega.codigo),
        anterior,
        nuevo: nuevoPadron,
      },
      ipAddress: ip,
      userAgent,
    });

    return { id: entregaId, numeroPadron: nuevoPadron };
  }

  async actualizarFechaEntrega(
    entregaId: number,
    fechaEntrega: string,
    userId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const raw = String(fechaEntrega || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
      throw new BadRequestException('Formato de fecha y hora inválido (YYYY-MM-DDTHH:mm).');
    }
    const fechaSql = raw.replace('T', ' ') + (raw.length === 16 ? ':00' : '');

    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 e.id, e.codigo, e.fecha_entrega, e.estado, e.entregado_por,
          ISNULL(e.regularizacion_tercero_habilitada, 0) AS regularizacion_tercero_habilitada,
          ISNULL(l.regularizar_tercero_activo, 0) AS sede_regularizar_activo
        FROM dbo.distintivo_entregas e
        LEFT JOIN dbo.locales l ON l.id = e.local_id
        WHERE e.id = ${entregaId}`,
    );
    const entrega = rows?.[0];
    if (!entrega) {
      throw new NotFoundException('La entrega indicada no existe.');
    }
    if (String(entrega.estado) === 'ANULADO') {
      throw new ConflictException('No se puede modificar la fecha de una entrega anulada.');
    }

    const userRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 u.id, UPPER(ISNULL(r.codigo, '')) AS rol
        FROM dbo.usuarios u
        LEFT JOIN dbo.roles r ON r.id = u.rol_id
        WHERE u.id = TRY_CONVERT(INT, ${userId || null})`,
    );
    const rol = String(userRows?.[0]?.rol || '');
    const esAdmin = rol === 'ADMINISTRADOR' || rol === 'SUPER_ADMINISTRADOR';
    const esMismoOperador = String(entrega.entregado_por || '') === String(userId || '');
    const tienePermisoConfig =
      esMismoOperador &&
      (this.toBool(entrega.sede_regularizar_activo) ||
        this.toBool(entrega.regularizacion_tercero_habilitada));

    if (!esAdmin && !tienePermisoConfig) {
      throw new ForbiddenException(
        'Solo un Administrador, Super Administrador o un usuario habilitado desde Configuración puede modificar la fecha de entrega.',
      );
    }

    const updatedRows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`UPDATE dbo.distintivo_entregas
        SET fecha_entrega = TRY_CONVERT(DATETIME2, ${fechaSql}),
            updated_at = GETDATE()
        OUTPUT INSERTED.fecha_entrega AS fecha_entrega
        WHERE id = ${entregaId}`,
    );
    const nuevaFechaDb = updatedRows?.[0]?.fecha_entrega;
    if (!nuevaFechaDb) {
      throw new BadRequestException('La fecha y hora ingresadas no son válidas.');
    }
    const nuevaFechaIso = this.toLimaIso(nuevaFechaDb);

    await this.auditService.log({
      userId: String(userId || ''),
      action: 'UPDATE',
      entity: 'distintivo_entrega',
      entityId: String(entregaId),
      changes: {
        subAction: 'ADMIN_ACTUALIZAR_FECHA_ENTREGA',
        codigo: String(entrega.codigo),
        anterior: entrega.fecha_entrega ? this.toLimaIso(entrega.fecha_entrega) : null,
        nuevo: nuevaFechaIso,
      },
      ipAddress: ip,
      userAgent,
    });

    return { id: entregaId, fechaEntrega: nuevaFechaIso };
  }

  async cambiarEstadoTicketAdmin(
    ticketId: number,
    dto: { estado: 'DISPONIBLE' | 'BLOQUEADO' },
    adminUserId?: string,
    ip?: string,
    userAgent?: string,
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, usuario_id, numero_ticket, estado
        FROM dbo.distintivo_usuario_tickets
        WHERE id = ${ticketId}`,
    );
    const tkt = rows?.[0];
    if (!tkt) {
      throw new NotFoundException('El ticket indicado no existe.');
    }
    if (String(tkt.estado) === 'USADO') {
      throw new ConflictException('No se puede bloquear o desbloquear un ticket que ya fue utilizado en una entrega.');
    }

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_usuario_tickets
        SET estado = ${dto.estado},
            updated_at = GETDATE()
        WHERE id = ${ticketId} AND estado <> 'USADO'`,
    );

    await this.auditService.log({
      userId: String(adminUserId || ''),
      action: 'UPDATE',
      entity: 'distintivo_usuario_ticket',
      entityId: String(ticketId),
      changes: {
        subAction: dto.estado === 'BLOQUEADO' ? 'ADMIN_BLOQUEAR_TICKET' : 'ADMIN_DESBLOQUEAR_TICKET',
        numeroTicket: String(tkt.numero_ticket),
        estadoAnterior: String(tkt.estado),
        estadoNuevo: dto.estado,
      },
      ipAddress: ip,
      userAgent,
    });

    return { id: ticketId, estado: dto.estado };
  }

  private enmascararEmail(email: string): string {
    const [user, dom] = String(email || '').split('@');
    if (!user || !dom) return email;
    const vis = user.slice(0, Math.min(2, user.length));
    return `${vis}${'*'.repeat(Math.max(3, user.length - vis.length))}@${dom}`;
  }

  private firmarTokenPreregistroTercero(payload: {
    colegiadoId: string;
    cip: string;
    dni: string;
    exp: number;
  }): string {
    const secret = process.env.JWT_SECRET || 'cip-cusco-distintivo-preregistro-key';
    const dataB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update(dataB64).digest('base64url');
    return `${dataB64}.${sig}`;
  }

  private verificarTokenPreregistroTercero(token: string): {
    colegiadoId: string;
    cip: string;
    dni: string;
    exp: number;
  } {
    const raw = String(token || '').trim();
    const parts = raw.split('.');
    if (parts.length !== 2) {
      throw new BadRequestException('El enlace de autorización no es válido.');
    }
    const [dataB64, sig] = parts;
    const secret = process.env.JWT_SECRET || 'cip-cusco-distintivo-preregistro-key';
    const expected = crypto.createHmac('sha256', secret).update(dataB64).digest('base64url');
    if (sig !== expected) {
      throw new BadRequestException('El enlace de autorización ha sido alterado o no es válido.');
    }
    let parsed: any;
    try {
      parsed = JSON.parse(Buffer.from(dataB64, 'base64url').toString('utf8'));
    } catch {
      throw new BadRequestException('El enlace de autorización es inválido.');
    }
    if (!parsed?.colegiadoId || !parsed?.cip || !parsed?.exp) {
      throw new BadRequestException('El enlace de autorización está incompleto.');
    }
    if (Date.now() > Number(parsed.exp)) {
      throw new BadRequestException(
        'El enlace enviado a su correo ha expirado. Solicite uno nuevo.',
      );
    }
    return parsed;
  }

  private async obtenerAutorizacionTerceroPrevia(
    colegiadoId: string,
    originHeader?: string,
  ) {
    try {
      const rows = await this.prisma.$queryRawUnsafe<any[]>(
        `SELECT TOP 1
           id, codigo_verificacion, estado,
           tercero_dni, tercero_nombre_completo, tercero_celular, tercero_parentesco,
           acepta_autorizacion_tercero, fecha_aceptacion_tercero,
           carta_poder_nombre, dni_colegiado_nombre, dni_tercero_nombre,
           CASE WHEN LEN(ISNULL(carta_poder_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_carta,
           CASE WHEN LEN(ISNULL(dni_colegiado_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_col,
           CASE WHEN LEN(ISNULL(dni_tercero_base64, '')) > 0 THEN 1 ELSE 0 END AS tiene_dni_ter
         FROM dbo.distintivo_autorizaciones_tercero
         WHERE colegiado_id = @P1
           AND estado IN ('PENDIENTE', 'VERIFICADO')
         ORDER BY id DESC`,
        String(colegiadoId),
      );
      const r = rows?.[0];
      if (!r) return null;
      const baseUrl = this.resolverBaseUrlPublica(originHeader);
      const codigoVerif = String(r.codigo_verificacion);
      return {
        autorizacionId: this.toNum(r.id),
        codigoVerificacion: codigoVerif,
        urlVerificacion: `${baseUrl}/verificar-distintivo/${codigoVerif}`,
        estado: String(r.estado),
        terceroDni: String(r.tercero_dni || ''),
        terceroNombreCompleto: String(r.tercero_nombre_completo || ''),
        terceroCelular: r.tercero_celular ? String(r.tercero_celular) : null,
        terceroParentesco: r.tercero_parentesco ? String(r.tercero_parentesco) : null,
        aceptaAutorizacionTercero: this.toBool(r.acepta_autorizacion_tercero),
        fechaAceptacionTercero: r.fecha_aceptacion_tercero
          ? new Date(r.fecha_aceptacion_tercero).toISOString()
          : null,
        documentos: {
          cartaPoder: this.toBool(r.tiene_carta),
          cartaPoderNombre: r.carta_poder_nombre ? String(r.carta_poder_nombre) : null,
          dniColegiado: this.toBool(r.tiene_dni_col),
          dniColegiadoNombre: r.dni_colegiado_nombre ? String(r.dni_colegiado_nombre) : null,
          dniTercero: this.toBool(r.tiene_dni_ter),
          dniTerceroNombre: r.dni_tercero_nombre ? String(r.dni_tercero_nombre) : null,
        },
      };
    } catch {
      return null;
    }
  }

  async buscarColegiadoPreregistroPublico(
    dto: { cip: string; dni: string },
    originHeader?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const cipInput = String(dto.cip || '').trim();
    const dniInput = String(dto.dni || '').trim();
    if (!cipInput || !dniInput) {
      throw new BadRequestException('Debe ingresar su N° de CIP y DNI.');
    }

    const validacion = await this.buscarYValidarColegiado(
      { termino: cipInput },
      String(PORTAL_COLEGIADOS_SYSTEM_USER_ID),
      ipAddress,
      userAgent,
      originHeader,
    );

    const dniPadron = String(validacion.colegiado.dni || '').trim();
    if (!dniPadron || dniPadron !== dniInput) {
      throw new BadRequestException(
        'El N° de CIP y el DNI ingresados no coinciden con nuestros registros.',
      );
    }

    if (!validacion.elegible) {
      throw new ConflictException(
        validacion.motivoBloqueo ||
          'El colegiado no está habilitado para entrega de distintivo.',
      );
    }

    return {
      colegiado: {
        colegiadoId: validacion.colegiado.colegiadoId,
        cip: validacion.colegiado.cip,
        dni: validacion.colegiado.dni,
        nombreCompleto: validacion.colegiado.nombreCompleto,
        capitulo: validacion.colegiado.capitulo,
      },
      expiresAt: null,
    };
  }

  async solicitarEnlacePreregistroTercero(
    dto: { cip: string; dni: string },
    originHeader?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const cipIn = dto.cip.trim();
    const dniIn = dto.dni.trim();
    const col = await this.buscarColegiadoEnLegacy(cipIn);
    if (!col) {
      throw new NotFoundException(`No se encontró ningún colegiado con el N° CIP "${cipIn}".`);
    }
    const dniLegacy = String(col.DNI || '').trim();
    if (!dniLegacy || dniLegacy !== dniIn) {
      throw new BadRequestException(
        'El DNI ingresado no coincide con el titular del N° CIP indicado.',
      );
    }

    const validacion = await this.buscarYValidarColegiado(
      { termino: String(col.NUM_COLEGIATURA || cipIn) },
      String(PORTAL_COLEGIADOS_SYSTEM_USER_ID),
      ipAddress,
      userAgent,
      originHeader,
    );
    if (!validacion.elegible) {
      throw new ConflictException(
        validacion.motivoBloqueo ||
          'El colegiado no se encuentra habilitado para entrega de distintivo.',
      );
    }

    const redirectLocal = getLocalTestEmailRedirect(this.configService);
    const emailPadron = String(validacion.colegiado.email || '').trim();
    const emailDestino =
      emailPadron && emailPadron.includes('@')
        ? emailPadron
        : redirectLocal || '';
    if (!emailDestino || !emailDestino.includes('@')) {
      throw new BadRequestException(
        'No registra un correo electrónico válido en el padrón CIP. Puede realizar el trámite presencialmente en ventanilla.',
      );
    }

    const expiraMinutos = 30;
    const exp = Date.now() + expiraMinutos * 60_000;
    const token = this.firmarTokenPreregistroTercero({
      colegiadoId: validacion.colegiado.colegiadoId,
      cip: validacion.colegiado.cip,
      dni: validacion.colegiado.dni,
      exp,
    });

    const baseUrl = this.resolverBaseUrlPublica(originHeader);
    const urlSubida = `${baseUrl}/carta-poder-distintivo?token=${encodeURIComponent(token)}`;
    const mailRes = await this.emailService.enviarEnlacePreregistroTercero({
      emailDestino,
      nombreCompleto: validacion.colegiado.nombreCompleto,
      cip: validacion.colegiado.cip,
      urlSubida,
      expiraMinutos,
    });

    if (!mailRes.sent) {
      throw new InternalServerErrorException(
        mailRes.error || 'No se pudo enviar el correo electrónico. Intente nuevamente.',
      );
    }

    return {
      enviado: true,
      emailEnmascarado: redirectLocal || this.enmascararEmail(emailDestino),
      expiraMinutos,
    };
  }

  async generarEnlaceWhatsappTerceroInstantaneo(
    dto: RegistrarWhatsappValidacionDto,
    userId: string,
    originHeader?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`SELECT TOP 1 id, colegiado_id, cip, dni, nombre_completo, celular_registrado, elegible
        FROM dbo.distintivo_validaciones
        WHERE id = ${dto.validacionId}`,
    );
    const val = rows?.[0];
    if (!val) {
      throw new NotFoundException('La validación indicada no existe.');
    }
    if (!this.toBool(val.elegible)) {
      throw new ConflictException('El colegiado no está habilitado para entrega de distintivo.');
    }

    const expiraMinutos = 30;
    const exp = Date.now() + expiraMinutos * 60_000;
    const token = this.firmarTokenPreregistroTercero({
      colegiadoId: String(val.colegiado_id),
      cip: String(val.cip),
      dni: String(val.dni),
      exp,
    });

    const baseUrl = this.resolverBaseUrlPublica(originHeader);
    const urlSubida = `${baseUrl}/carta-poder-distintivo?token=${encodeURIComponent(token)}`;
    const celular = dto.celularDestino?.trim() || val.celular_registrado || '';
    const msg = [
      '*COLEGIO DE INGENIEROS DEL PERÚ - CD CUSCO*',
      '',
      `*Colegiado(a):* ${val.nombre_completo}`,
      `*N° CIP:* ${val.cip}`,
      '',
      '*Enlace directo para autorizar entrega a tercero y subir los 3 documentos (Carta Poder, DNI colegiado y DNI tercero):*',
      urlSubida,
      '',
      `_Enlace válido por ${expiraMinutos} minutos._`,
    ].join('\n');
    const wa = this.construirWhatsappUrl(celular, msg);

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'distintivo_autorizacion_tercero',
      entityId: String(dto.validacionId),
      changes: {
        subAction: 'GENERAR_ENLACE_INSTANTANEO_WHATSAPP_TERCERO',
        cip: String(val.cip),
        celularDestino: wa.celularNormalizado,
      },
      ipAddress,
      userAgent,
    });

    return {
      urlSubida,
      whatsappUrl: wa.url || `https://wa.me/?text=${encodeURIComponent(msg)}`,
      celularNormalizado: wa.celularNormalizado,
      expiraMinutos,
    };
  }

  async validarEnlacePreregistroTercero(token: string) {
    const payload = this.verificarTokenPreregistroTercero(token);
    const col = await this.buscarColegiadoEnLegacy(payload.cip);
    if (!col || String(col.COLEGIADO_ID) !== String(payload.colegiadoId)) {
      throw new NotFoundException('No se encontró al colegiado del enlace.');
    }
    const nombreCompleto = [col.NOMBRES, col.APELLIDO_PATERNO, col.APELLIDO_MATERNO]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      colegiado: {
        colegiadoId: String(col.COLEGIADO_ID),
        cip: String(col.NUM_COLEGIATURA || payload.cip),
        dni: String(col.DNI || payload.dni),
        nombreCompleto,
        capitulo: String(col.CAPITULO || ''),
      },
      expiresAt: new Date(payload.exp).toISOString(),
    };
  }

  async registrarPreregistroTerceroPublico(
    dto: {
      token?: string;
      cip?: string;
      dni?: string;
      terceroDni: string;
      terceroNombreCompleto: string;
      terceroCelular?: string;
      terceroParentesco?: string;
      aceptaAutorizacionTercero: boolean;
      cartaPoderBase64: string;
      cartaPoderNombre?: string;
      dniColegiadoBase64: string;
      dniColegiadoNombre?: string;
      dniTerceroBase64: string;
      dniTerceroNombre?: string;
    },
    originHeader?: string,
    ipAddress?: string,
    userAgent?: string,
  ) {
    if (dto.aceptaAutorizacionTercero !== true) {
      throw new BadRequestException(
        'Debe marcar la casilla garantizando que acepta que un tercero recoja su distintivo.',
      );
    }

    let cipBuscar = '';
    let dniVerificar: string | null = null;
    if (dto.token?.trim()) {
      const payload = this.verificarTokenPreregistroTercero(dto.token.trim());
      cipBuscar = payload.cip;
    } else {
      cipBuscar = String(dto.cip || '').trim();
      dniVerificar = String(dto.dni || '').trim();
      if (!cipBuscar || !dniVerificar) {
        throw new BadRequestException('Debe ingresar el N° de CIP y el DNI del colegiado.');
      }
    }

    const validacion = await this.buscarYValidarColegiado(
      { termino: cipBuscar },
      String(PORTAL_COLEGIADOS_SYSTEM_USER_ID),
      ipAddress,
      userAgent,
      originHeader,
    );
    if (dniVerificar && String(validacion.colegiado.dni || '').trim() !== dniVerificar) {
      throw new BadRequestException(
        'El N° de CIP y el DNI ingresados no coinciden con nuestros registros.',
      );
    }
    if (!validacion.elegible) {
      throw new ConflictException(
        validacion.motivoBloqueo || 'El colegiado no está habilitado para entrega de distintivo.',
      );
    }
    this.validarTerceroDistintoAlColegiado(
      dto.terceroDni,
      dto.terceroNombreCompleto,
      validacion.colegiado.dni,
      validacion.colegiado.nombreCompleto,
    );

    const docCarta = this.validarArchivoAdjuntoBase64(dto.cartaPoderBase64, 'Carta Poder');
    const docDniCol = this.validarArchivoAdjuntoBase64(
      dto.dniColegiadoBase64,
      'copia DNI del colegiado',
    );
    const docDniTer = this.validarArchivoAdjuntoBase64(
      dto.dniTerceroBase64,
      'copia DNI de quien recoge',
    );

    await this.prisma.$executeRaw(
      Prisma.sql`UPDATE dbo.distintivo_autorizaciones_tercero
        SET estado = 'EXPIRADO', updated_at = GETDATE()
        WHERE colegiado_id = ${validacion.colegiado.colegiadoId}
          AND estado IN ('PENDIENTE', 'VERIFICADO')`,
    );

    const campanaActiva = await this.obtenerCampanaActiva();
    const codigoOtp = String(crypto.randomInt(100000, 999999));
    const otpHash = this.sha256(codigoOtp);
    const codigoVerificacion = `TER-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60_000);

    const inserted = await this.prisma.$queryRaw<any[]>(
      Prisma.sql`INSERT INTO dbo.distintivo_autorizaciones_tercero (
          validacion_id, campana_id, colegiado_id, cip,
          tercero_dni, tercero_nombre_completo, tercero_celular, tercero_parentesco,
          codigo_verificacion, codigo_otp_hash, canal_envio, estado, intentos, expires_at,
          verified_at,
          acepta_autorizacion_tercero, fecha_aceptacion_tercero,
          carta_poder_base64, carta_poder_mime, carta_poder_nombre,
          dni_colegiado_base64, dni_colegiado_mime, dni_colegiado_nombre,
          dni_tercero_base64, dni_tercero_mime, dni_tercero_nombre,
          created_by
        )
        OUTPUT INSERTED.id
        VALUES (
          ${validacion.validacionId}, ${campanaActiva.id}, ${validacion.colegiado.colegiadoId}, ${validacion.colegiado.cip},
          ${dto.terceroDni.trim()}, ${dto.terceroNombreCompleto.trim()},
          ${dto.terceroCelular?.trim() || null}, ${dto.terceroParentesco?.trim() || null},
          ${codigoVerificacion}, ${otpHash}, 'CORREO', 'VERIFICADO', 0, ${expiresAt},
          GETDATE(),
          1, GETDATE(),
          ${docCarta.cleanDataUri}, ${docCarta.mimeType}, ${(dto.cartaPoderNombre || 'carta-poder').slice(0, 200)},
          ${docDniCol.cleanDataUri}, ${docDniCol.mimeType}, ${(dto.dniColegiadoNombre || 'dni-colegiado').slice(0, 200)},
          ${docDniTer.cleanDataUri}, ${docDniTer.mimeType}, ${(dto.dniTerceroNombre || 'dni-tercero').slice(0, 200)},
          ${PORTAL_COLEGIADOS_SYSTEM_USER_ID}
        )`,
    );

    const autorizacionId = this.toNum(inserted?.[0]?.id);
    const baseUrl = this.resolverBaseUrlPublica(originHeader);
    const urlVerificacion = `${baseUrl}/verificar-distintivo/${codigoVerificacion}`;

    await this.auditService.log({
      userId: PORTAL_COLEGIADOS_SYSTEM_USER_ID,
      action: 'CREATE',
      entity: 'distintivo_autorizacion_tercero',
      entityId: String(autorizacionId),
      changes: {
        subAction: 'PREREGISTRO_PUBLICO_TERCERO_CON_GARANTIA',
        cip: validacion.colegiado.cip,
        terceroDni: dto.terceroDni.trim(),
        codigoVerificacion,
        aceptaAutorizacionTercero: true,
      },
      ipAddress,
      userAgent,
    });

    return {
      autorizacionId,
      codigoVerificacion,
      urlVerificacion,
      estado: 'VERIFICADO',
      terceroDni: dto.terceroDni.trim(),
      terceroNombreCompleto: dto.terceroNombreCompleto.trim(),
      aceptaAutorizacionTercero: true,
    };
  }

  /**
   * Busca los datos de una persona por DNI (8 dígitos) para agilizar el registro de Terceros:
   * 1) Primero busca en APP_DB (entregas/autorizaciones previas) -> gratis, instantáneo y detecta si ya recogió antes.
   * 2) Luego busca en LEGACY_DB (TPersona + TDocumentoPersona, solo lectura SELECT).
   * 3) Solo si no existe localmente y hay DNI_API_TOKEN configurado, consulta la API externa gratuita (apisperu / decolecta).
   */
  async buscarPersonaPorDniParaTercero(dniRaw: string) {
    const dni = String(dniRaw || '').replace(/\D+/g, '').trim();
    if (!/^\d{8}$/.test(dni)) {
      throw new BadRequestException('Ingrese un DNI válido de 8 dígitos.');
    }

    // 1. Buscar en APP_DB (entregas y autorizaciones previas como tercero)
    const [prevEntregasRows, prevAutRows, legacyRows] = await Promise.all([
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT
          COUNT(*) AS total,
          MAX(tercero_nombre_completo) AS nombre_completo,
          MAX(tercero_celular) AS celular,
          MAX(tercero_parentesco) AS parentesco
        FROM dbo.distintivo_entregas
        WHERE tercero_dni = ${dni}
          AND estado = 'ENTREGADO'`,
      ).catch(() => []),
      this.prisma.$queryRaw<any[]>(
        Prisma.sql`SELECT TOP 1
          tercero_nombre_completo AS nombre_completo,
          tercero_celular AS celular,
          tercero_parentesco AS parentesco
        FROM dbo.distintivo_autorizaciones_tercero
        WHERE tercero_dni = ${dni}
        ORDER BY id DESC`,
      ).catch(() => []),
      this.legacyService.runReadOnlyQuery<any>(
        `SELECT TOP 1
          LTRIM(RTRIM(ISNULL(p.cNombres, ''))) AS nombres,
          LTRIM(RTRIM(ISNULL(p.cApPaterno, ''))) AS apellidoPaterno,
          LTRIM(RTRIM(ISNULL(p.cApMaterno, ''))) AS apellidoMaterno,
          LTRIM(RTRIM(COALESCE(NULLIF(LTRIM(RTRIM(p.cNroCelular1)), ''), NULLIF(LTRIM(RTRIM(p.cTelefonoFijo)), ''), ''))) AS celular
        FROM TDocumentoPersona doc
        INNER JOIN TPersona p ON p.nIdPersona = doc.nIdPersona
        WHERE LTRIM(RTRIM(doc.cDocumentoIdentidad)) = @dni
        ORDER BY doc.nIdDocumentoPersona DESC`,
        [{ name: 'dni', type: sql.VarChar, value: dni }],
      ).catch(() => []),
    ]);

    const entregasPreviasComoTercero = this.toNum(prevEntregasRows?.[0]?.total, 0);
    const nombreLocalTercero = String(
      prevEntregasRows?.[0]?.nombre_completo || prevAutRows?.[0]?.nombre_completo || '',
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (nombreLocalTercero) {
      return {
        encontrado: true,
        fuente: 'LOCAL_TERCERO' as const,
        dni,
        nombreCompleto: nombreLocalTercero,
        celular:
          String(prevEntregasRows?.[0]?.celular || prevAutRows?.[0]?.celular || '').trim() || null,
        parentescoSugerido:
          String(prevEntregasRows?.[0]?.parentesco || prevAutRows?.[0]?.parentesco || '').trim() ||
          null,
        entregasPreviasComoTercero,
        requiereTokenExterno: false,
      };
    }

    const leg = legacyRows?.[0];
    if (leg) {
      const nombreLegacy = `${leg.nombres || ''} ${leg.apellidoPaterno || ''} ${leg.apellidoMaterno || ''}`
        .replace(/\s+/g, ' ')
        .trim();
      if (nombreLegacy) {
        return {
          encontrado: true,
          fuente: 'LOCAL_LEGACY' as const,
          dni,
          nombreCompleto: nombreLegacy,
          celular: String(leg.celular || '').trim() || null,
          parentescoSugerido: null,
          entregasPreviasComoTercero,
          requiereTokenExterno: false,
        };
      }
    }

    // 2. Respaldo API externa gratuita (si hay token configurado)
    const token = String(process.env.DNI_API_TOKEN || '').trim();
    const provider = String(process.env.DNI_API_PROVIDER || 'apisperu')
      .trim()
      .toLowerCase();

    if (!token) {
      return {
        encontrado: false,
        fuente: 'NO_ENCONTRADO' as const,
        dni,
        nombreCompleto: null,
        celular: null,
        parentescoSugerido: null,
        entregasPreviasComoTercero,
        requiereTokenExterno: true,
      };
    }

    try {
      let url = `https://dniruc.apisperu.com/api/v1/dni/${dni}?token=${encodeURIComponent(token)}`;
      const headers: Record<string, string> = { Accept: 'application/json' };

      if (provider === 'decolecta') {
        url = `https://api.decolecta.com/v1/reniec/dni?numero=${dni}`;
        headers.Authorization = `Bearer ${token}`;
      } else if (provider === 'apisnetpe') {
        url = `https://api.apis.net.pe/v2/reniec/dni?numero=${dni}`;
        headers.Authorization = `Bearer ${token}`;
      }

      const resp = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(5000),
      });
      if (resp.ok) {
        const json: any = await resp.json();
        const nombres = String(json?.nombres || json?.first_name || '').trim();
        const apPat = String(json?.apellidoPaterno || json?.first_last_name || '').trim();
        const apMat = String(json?.apellidoMaterno || json?.second_last_name || '').trim();
        const full = String(json?.nombreCompleto || json?.full_name || `${nombres} ${apPat} ${apMat}`)
          .replace(/\s+/g, ' ')
          .trim();

        if (full) {
          return {
            encontrado: true,
            fuente: 'API_EXTERNA' as const,
            dni,
            nombreCompleto: full.toUpperCase(),
            celular: null,
            parentescoSugerido: null,
            entregasPreviasComoTercero,
            requiereTokenExterno: false,
          };
        }
      }
    } catch {
      // Silencioso si falla red o timeout de API externa; permite ingreso manual
    }

    return {
      encontrado: false,
      fuente: 'NO_ENCONTRADO' as const,
      dni,
      nombreCompleto: null,
      celular: null,
      parentescoSugerido: null,
      entregasPreviasComoTercero,
      requiereTokenExterno: false,
    };
  }
}
