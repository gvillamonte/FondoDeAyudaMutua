import { Injectable, Logger, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FamService } from '../fam/fam.service';
import { parseUserId, parseUserIdList } from '../common/utils/user-id.util';
import { CrearFamSolicitudDto, ActualizarFamSolicitudDto, CrearRegistroFamDto, RegularizarSaldoDto, RegistrarCartaPoderDto } from './dto/fam-solicitud.dto';

const CAMPOS_DOCUMENTO = [
  'fichaAdmisibilidad',
  'solicitudAsignacion',
  'cartaRemision',
  'memorando',
  'ordenPago',
  'sucesionIntestada',
  'declaracionJurada',
  'actaDefuncion',
  'otrosDocumentos',
  'cartaPoder',
] as const;

type CampoDocumento = (typeof CAMPOS_DOCUMENTO)[number];

const NOMBRES_DOCUMENTO: Record<CampoDocumento, string> = {
  fichaAdmisibilidad: 'Ficha de admisibilidad',
  solicitudAsignacion: 'Solicitud de asignación',
  cartaRemision: 'Carta de remisión',
  memorando: 'Memorando',
  ordenPago: 'Orden de pago',
  sucesionIntestada: 'Sucesión intestada',
  declaracionJurada: 'Declaración jurada',
  actaDefuncion: 'Acta de defunción',
  otrosDocumentos: 'Otros / Documentación completa',
  cartaPoder: 'Carta Poder (Apoderado)',
};

const TIPOS_DOCUMENTO_BENEFICIARIO = ['declaracionJurada', 'ordenPago'] as const;
type TipoDocumentoBeneficiario = (typeof TIPOS_DOCUMENTO_BENEFICIARIO)[number];

const fmtMontoHistorial = (monto: number) =>
  `S/ ${Number(monto).toLocaleString('es-PE', { minimumFractionDigits: 2 })}`;

const TIPOS_BOLSA = ['FALLECIMIENTO', 'INCAPACIDAD', 'ENF_TERMINAL'];
const ALIAS_CODIGO_TIPO: Record<string, string> = {
  FALLECIMIENTO: 'FALLECIMIENTO',
  INCAPACIDAD: 'INCAPACIDAD',
  ACCIDENTE: 'INCAPACIDAD',
  ACCIDENTE_GRAVE: 'INCAPACIDAD',
  ENF_TERMINAL: 'ENF_TERMINAL',
  ENFERMEDAD_TERMINAL: 'ENF_TERMINAL',
};
const MONTO_BASE_POR_DEFECTO: Record<string, number> = {
  FALLECIMIENTO: 3000,
  INCAPACIDAD: 2000,
  ENF_TERMINAL: 2000,
};

@Injectable()
export class FamBeneficiosService {
  private readonly logger = new Logger(FamBeneficiosService.name);
  private montoMinimoCache: { valor: number; timestamp: number } | null = null;
  private readonly CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutos
  private readonly listarCache = new Map<string, { data: any; expiresAt: number }>();

  public clearListarCache() {
    this.listarCache.clear();
  }

  constructor(
    private prisma: PrismaService,
    private auditService: AuditService,
    private famService: FamService,
  ) { }

  private async calcularCovidTotal(colegiadoId: string): Promise<number> {
    let total = 0;
    try {
      const asignaciones = await this.prisma.famCovidAsignacion.findMany({
        where: { colegiadoId, activo: true },
        select: { monto: true },
      });
      total += asignaciones.reduce((sum, a) => sum + Number(a.monto), 0);
    } catch { }
    try {
      const expedientes = await this.prisma.famSolicitudBeneficio.findMany({
        where: {
          colegiadoId,
          estado: { in: ['PAGADA', 'APROBADA'] },
          tipoBeneficio: { codigo: 'COVID_19' },
        },
        select: { monto: true },
      });
      total += expedientes.reduce((sum, e) => sum + Number(e.monto), 0);
    } catch { }
    return total;
  }

  private validarDocumentacion(dto: {
    documentacionCompleta?: boolean;
    documentacionObservacion?: string;
    declaracionJurada?: string;
    declaracionJuradaDni?: string;
  }) {
    if (dto.documentacionCompleta === false && !dto.documentacionObservacion?.trim()) {
      throw new BadRequestException(
        'Si la documentacion esta incompleta debe indicar una justificacion (documentacionObservacion)',
      );
    }

    const dni = dto.declaracionJuradaDni?.trim();
    if (dni && !/^\d{8}$/.test(dni)) {
      throw new BadRequestException('El DNI de la Declaracion Jurada debe tener exactamente 8 digitos');
    }
    if (dto.declaracionJurada && !dni) {
      throw new BadRequestException('La Declaracion Jurada requiere el DNI del declarante (8 digitos)');
    }
  }

  /**
   * Reglas del solicitante:
   * - Con beneficiarios registrados: solicitanteBeneficiarioId debe pertenecer a la lista.
   * - Sin beneficiarios (sucesion intestada): exige el PDF de sucesion + nombre manual.
   */
  private validarSolicitante(dto: CrearRegistroFamDto) {
    const conBeneficiarios = dto.beneficiarios.length > 0;

    if (conBeneficiarios) {
      const ids = (dto.solicitanteBeneficiarioIds?.length
        ? dto.solicitanteBeneficiarioIds
        : [dto.solicitanteBeneficiarioId].filter(Boolean)) as string[];
      const indices = (dto.solicitanteIndices?.length
        ? dto.solicitanteIndices
        : (dto.solicitanteIndice !== undefined ? [dto.solicitanteIndice] : [])) as number[];

      const porId = dto.solicitanteBeneficiarioId?.trim();
      const indiceValido =
        dto.solicitanteIndice !== undefined &&
        dto.solicitanteIndice >= 0 &&
        dto.solicitanteIndice < dto.beneficiarios.length;
      const idValido = !!porId && dto.beneficiarios.some((b) => b.id && b.id === porId);

      const algunIdInvalido = ids.some((id) => !dto.beneficiarios.some((b) => b.id && b.id === id));
      const algunIndiceInvalido = indices.some((idx) => idx < 0 || idx >= dto.beneficiarios.length);

      if ((porId && !idValido) || algunIdInvalido || algunIndiceInvalido) {
        throw new BadRequestException('El solicitante seleccionado no pertenece a los beneficiarios del expediente');
      }
      if (!porId && !indiceValido && ids.length === 0 && indices.length === 0) {
        throw new BadRequestException('Debe seleccionar quien es el solicitante entre los beneficiarios registrados');
      }
    } else {
      // 0 beneficiarios registrados
      if (!dto.solicitanteNombre?.trim()) {
        throw new BadRequestException('Sin beneficiarios registrados debe indicar el nombre del solicitante');
      }
    }
  }

  private construirSolicitanteData(dto: Record<string, any>) {
    return {
      ...(dto.solicitanteBeneficiarioId !== undefined && {
        solicitanteBeneficiarioId: dto.solicitanteBeneficiarioId || null,
      }),
      ...(dto.solicitanteNombre !== undefined && {
        solicitanteNombre: dto.solicitanteNombre?.trim() || null,
      }),
      ...(dto.solicitanteDni !== undefined && {
        solicitanteDni: dto.solicitanteDni?.trim() || null,
      }),
      ...(dto.conCartaPoder !== undefined && {
        conCartaPoder: Boolean(dto.conCartaPoder),
      }),
      ...(dto.apoderadoNombre !== undefined && {
        apoderadoNombre: dto.conCartaPoder === false ? null : (dto.apoderadoNombre?.trim() || null),
      }),
      ...(dto.apoderadoDni !== undefined && {
        apoderadoDni: dto.conCartaPoder === false ? null : (dto.apoderadoDni?.trim() || null),
      }),
      ...(dto.apoderadoParentesco !== undefined && {
        apoderadoParentesco: dto.conCartaPoder === false ? null : (dto.apoderadoParentesco?.trim() || null),
      }),
      ...(dto.poderOtorganteNombre !== undefined && {
        poderOtorganteNombre: dto.conCartaPoder === false ? null : (dto.poderOtorganteNombre?.trim() || null),
      }),
      ...(dto.poderOtorganteDni !== undefined && {
        poderOtorganteDni: dto.conCartaPoder === false ? null : (dto.poderOtorganteDni?.trim() || null),
      }),
      ...(dto.poderOtorganteParentesco !== undefined && {
        poderOtorganteParentesco: dto.conCartaPoder === false ? null : (dto.poderOtorganteParentesco?.trim() || null),
      }),
      ...(dto.poderFecha !== undefined && {
        poderFecha: dto.conCartaPoder === false ? null : (dto.poderFecha ? new Date(dto.poderFecha) : null),
      }),
      ...(dto.poderMotivo !== undefined && {
        poderMotivo: dto.conCartaPoder === false ? null : (dto.poderMotivo?.trim() || null),
      }),
      ...(dto.poderChequeNumero !== undefined && {
        poderChequeNumero: dto.conCartaPoder === false ? null : (dto.poderChequeNumero?.trim() || null),
      }),
    };
  }

  // Datos capturados segun el tipo de beneficio (fallecimiento / enfermedad terminal / accidente grave)
  private construirDatosEspeciales(dto: Record<string, any>, soloDefinidos = false) {
    const fechas = ['fechaDefuncion', 'fechaDiagnostico', 'fechaAccidente'];
    const textos = ['causaFallecimiento', 'diagnosticoMedico', 'descripcionAccidente'];
    const data: Record<string, any> = {};

    for (const campo of fechas) {
      const valor = dto[campo];
      if (soloDefinidos) {
        if (valor !== undefined) data[campo] = valor ? new Date(valor) : null;
      } else if (valor) {
        data[campo] = new Date(valor);
      }
    }

    for (const campo of textos) {
      const valor = dto[campo];
      if (soloDefinidos) {
        if (valor !== undefined) data[campo] = valor?.trim() || null;
      } else if (valor?.trim()) {
        data[campo] = valor.trim();
      }
    }

    return data;
  }

  private esMismoDiaRegistro(
    fecha: Date | string | null | undefined,
    createdAt: Date | string | null | undefined,
  ): boolean {
    if (!fecha || !createdAt) return false;
    try {
      const fStr = new Date(fecha).toISOString().slice(0, 10);
      const cStr = new Date(createdAt).toISOString().slice(0, 10);
      return fStr === cStr;
    } catch {
      return false;
    }
  }

  private resolverFechaPagoDeposito(d: any, s: any): Date | null {
    const depFecha = d?.fechaPago ? new Date(d.fechaPago) : null;
    const ordFecha = s?.ordenPagoFecha ? new Date(s.ordenPagoFecha) : null;
    const solFecha = s?.fechaPago ? new Date(s.fechaPago) : null;

    if (depFecha) {
      if (this.esMismoDiaRegistro(depFecha, s?.createdAt)) {
        if (ordFecha && !this.esMismoDiaRegistro(ordFecha, s?.createdAt)) {
          return ordFecha;
        }
        if (solFecha && !this.esMismoDiaRegistro(solFecha, s?.createdAt)) {
          return solFecha;
        }
      }
      return depFecha;
    }
    if (ordFecha && !this.esMismoDiaRegistro(ordFecha, s?.createdAt)) {
      return ordFecha;
    }
    return solFecha || ordFecha || null;
  }

  private resolverFechaPagoEfectiva(s: any): Date | null {
    if (!s) return null;
    const ordFecha = s.ordenPagoFecha ? new Date(s.ordenPagoFecha) : null;
    const solFecha = s.fechaPago ? new Date(s.fechaPago) : null;
    const depositos: any[] = Array.isArray(s.depositos) ? s.depositos : [];

    if (depositos.length > 0) {
      const depConFechaReal = depositos.find(
        (d) => d?.fechaPago && !this.esMismoDiaRegistro(d.fechaPago, s.createdAt),
      );
      if (depConFechaReal?.fechaPago) {
        return new Date(depConFechaReal.fechaPago);
      }
      if (ordFecha && !this.esMismoDiaRegistro(ordFecha, s.createdAt)) {
        return ordFecha;
      }
      if (solFecha && !this.esMismoDiaRegistro(solFecha, s.createdAt)) {
        return solFecha;
      }
      const primerDepConFecha = depositos.find((d) => d?.fechaPago);
      if (primerDepConFecha?.fechaPago) {
        return new Date(primerDepConFecha.fechaPago);
      }
      return ordFecha || solFecha || null;
    }

    if (ordFecha && !this.esMismoDiaRegistro(ordFecha, s.createdAt)) {
      return ordFecha;
    }
    if (s.estado !== 'PAGADA' && this.esMismoDiaRegistro(solFecha, s.createdAt) && !ordFecha) {
      return null;
    }
    return solFecha || ordFecha || null;
  }

  private construirDataExpediente(dto: CrearRegistroFamDto) {
    const hoyIso = new Date().toISOString().slice(0, 10);
    const fechaPagoDto = dto.fechaPago?.trim() || '';
    const ordenPagoFechaDto = dto.ordenPagoFecha?.trim() || '';

    let fechaPagoResuelta: Date | undefined;
    if (ordenPagoFechaDto && (!fechaPagoDto || fechaPagoDto.slice(0, 10) === hoyIso)) {
      fechaPagoResuelta = new Date(ordenPagoFechaDto);
    } else if (fechaPagoDto) {
      fechaPagoResuelta = new Date(fechaPagoDto);
    } else if (ordenPagoFechaDto) {
      fechaPagoResuelta = new Date(ordenPagoFechaDto);
    }

    return {
      estado: dto.estado || 'PENDIENTE',
      ...(dto.fechaSolicitud && { fechaSolicitud: new Date(dto.fechaSolicitud) }),
      ...(fechaPagoResuelta && { fechaPago: fechaPagoResuelta }),
      documentacionCompleta: dto.documentacionCompleta !== false,
      ...(dto.documentacionObservacion?.trim() && { documentacionObservacion: dto.documentacionObservacion.trim() }),
      ...this.construirSolicitanteData(dto),
      ...CAMPOS_DOCUMENTO.reduce((acc, campo: CampoDocumento) => {
        const valor = (dto as any)[campo];
        if (valor) acc[campo] = valor;
        return acc;
      }, {} as Record<string, string>),
      ...(dto.declaracionJuradaDni?.trim() && { declaracionJuradaDni: dto.declaracionJuradaDni.trim() }),
      ...this.construirDatosEspeciales(dto as any),
    };
  }

  private redondearMonto(valor: number): number {
    return Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
  }

  private sumaPorcentajes(
    vinculos: { porcentajeAsignado: unknown }[] | { porcentaje: unknown }[],
  ): number {
    return this.redondearMonto(
      vinculos.reduce((acc, v: any) => acc + Number(v.porcentajeAsignado ?? v.porcentaje ?? 0), 0),
    );
  }

  private validarDeclaracionesBeneficiarios(
    beneficiarios: { nombre?: string; dni?: string; declaracionJurada?: string; declaracionJuradaDni?: string }[],
    obligatorio: boolean,
  ) {
    const faltantes: string[] = [];
    for (const b of beneficiarios) {
      const dni = b.declaracionJuradaDni?.trim();
      if (dni && !/^\d{8}$/.test(dni)) {
        throw new BadRequestException(
          `La Declaración Jurada de ${b.nombre || 'un beneficiario'} requiere un DNI de 8 dígitos`,
        );
      }
      if (b.declaracionJurada && !dni) {
        throw new BadRequestException(
          `La Declaración Jurada de ${b.nombre || 'un beneficiario'} requiere el DNI del declarante`,
        );
      }
      if (obligatorio && !b.declaracionJurada) {
        faltantes.push(b.nombre || b.dni || 'Beneficiario sin nombre');
      }
    }
    if (faltantes.length) {
      throw new BadRequestException(
        `Falta la Declaración Jurada de: ${faltantes.join(', ')}`,
      );
    }
  }

  private construirMontosDeposito(
    total: number,
    items: { beneficiarioId?: string; nombre?: string; dni?: string; parentesco?: string; porcentaje: number }[],
  ) {
    const totalRedondeado = this.redondearMonto(total);
    let acumulado = 0;
    return items.map((item, index) => {
      const esUltimo = index === items.length - 1;
      const monto = esUltimo
        ? this.redondearMonto(totalRedondeado - acumulado)
        : this.redondearMonto((totalRedondeado * item.porcentaje) / 100);
      acumulado = this.redondearMonto(acumulado + monto);
      return { ...item, monto };
    });
  }

  private construirEstadoReparto(solicitud: any) {
    const vinculos = solicitud.vinculos || [];
    const depositos = solicitud.depositos || [];
    const porcentajeAsignado = this.sumaPorcentajes(vinculos);
    const beneficiariosFaltantes = vinculos
      .filter((v: any) => !v.declaracionJurada)
      .map((v: any) => v.beneficiario?.nombre || 'Beneficiario');
    const sinBeneficiarios = vinculos.length === 0;
    const pagada = solicitud.estado === 'PAGADA';
    const completo = porcentajeAsignado >= 100 || (sinBeneficiarios && !!solicitud.sucesionIntestada);
    const declaracionesCompletas = sinBeneficiarios
      ? !!solicitud.sucesionIntestada
      : beneficiariosFaltantes.length === 0;

    return {
      porcentajeAsignado,
      completo,
      declaracionesCompletas,
      beneficiariosFaltantes,
      depositosRegistrados: depositos.length,
      listoParaPago: !pagada && completo && declaracionesCompletas && depositos.length === 0,
      pagada,
    };
  }

  private normalizarCodigoTipo(nombre: string): string | null {
    const clave = (nombre || '').toUpperCase().trim().replace(/\s+/g, '_').replace(/-/g, '_');
    return ALIAS_CODIGO_TIPO[clave] || null;
  }

  private buscarTipoPorConfig<T extends { codigo: string; nombre: string }>(
    todosTipos: T[],
    nombreConfig: string,
  ): T | undefined {
    const alias = this.normalizarCodigoTipo(nombreConfig);
    return todosTipos.find(
      (t) =>
        (alias !== null && t.codigo === alias) ||
        t.nombre.toUpperCase().trim() === (nombreConfig || '').toUpperCase().trim(),
    );
  }

  async montoBaseTipo(codigo: string): Promise<number> {
    try {
      const monto = await this.prisma.montoFam.findFirst({
        where: { aplicaA: codigo, activo: true },
        orderBy: { id: 'asc' },
        select: { monto: true },
      });
      if (monto) return Number(monto.monto);
    } catch { }
    return MONTO_BASE_POR_DEFECTO[codigo] ?? 0;
  }

  /**
   * T6: Calcula el saldo pendiente entre el monto total asignado y el mínimo normativo.
   * Maneja combinaciones libres de montos decimales (ej. 428.50 * 5 = 2142.50) y n beneficiarios variable (R1, R2).
   */
  calcularSaldoPendiente(montoTotal: number, montoMinimo: number) {
    const total = Math.round((Number(montoTotal) || 0) * 100) / 100;
    const minimo = Math.round((Number(montoMinimo) || 0) * 100) / 100;
    const diff = Math.round((minimo - total) * 100) / 100;

    return {
      tieneSaldoPendiente: diff > 0.005,
      saldoPendiente: diff > 0.005 ? diff : 0,
      montoTotalAsignado: total,
      montoMinimo: minimo,
    };
  }

  /**
   * T7: Obtiene el monto mínimo normativo de fallecimiento desde BD con cache en memoria y fallback (R16).
   */
  async obtenerMontoMinimoFallecimiento(): Promise<number> {
    const now = Date.now();
    if (this.montoMinimoCache && now - this.montoMinimoCache.timestamp < this.CACHE_TTL_MS) {
      return this.montoMinimoCache.valor;
    }

    try {
      if (this.prisma.famConfiguracion?.findFirst) {
        const cfg = await this.prisma.famConfiguracion.findFirst({
          where: {
            clave: { in: ['montoMinimoFallecimiento', 'FAM_MONTO_MINIMO_FALLECIMIENTO'] },
            activo: true,
          },
        });
        if (cfg?.valor) {
          const val = parseFloat(cfg.valor);
          if (!isNaN(val) && val > 0) {
            this.montoMinimoCache = { valor: val, timestamp: now };
            return val;
          }
        }
      }

      if (this.prisma.montoFam?.findFirst) {
        const montoFam = await this.prisma.montoFam.findFirst({
          where: { aplicaA: 'FALLECIMIENTO', activo: true },
          select: { monto: true },
        });
        if (montoFam) {
          const val = Number(montoFam.monto);
          if (!isNaN(val) && val > 0) {
            this.montoMinimoCache = { valor: val, timestamp: now };
            return val;
          }
        }
      }
    } catch (e: any) {
      this.logger.warn(`Error al leer montoMinimoFallecimiento de BD: ${e.message}`);
    }

    return 3000.00; // Fallback normativo seguro (R16)
  }

  /**
   * Feature flag para activar/desactivar la alerta en producción.
   */
  async isAlertaSaldoPendienteEnabled(): Promise<boolean> {
    try {
      if (this.prisma.famConfiguracion?.findUnique) {
        const cfg = await this.prisma.famConfiguracion.findUnique({
          where: { clave: 'ALERTA_SALDO_PENDIENTE_ENABLED' },
        });
        if (cfg) return cfg.valor.toLowerCase() === 'true';
      }
    } catch { }
    return true;
  }

  /**
   * T3 / T8 / T9 / T10: Registra auditoría obligatoria de saldo y beneficiarios en expediente_beneficiario_audit.
   */
  async registrarAuditoriaBeneficiarios(params: {
    expedienteId: string;
    accion: 'GUARDADO_CON_SALDO' | 'REGULARIZACION' | 'AJUSTE' | 'ELIMINACION';
    usuarioId: string;
    montoFaltante: number;
    montoTotal: number;
    detalleJson?: any;
    ipAddress?: string;
    tx?: any;
  }) {
    const client = params.tx || this.prisma;
    try {
      if (client?.expedienteBeneficiarioAudit?.create) {
        return await client.expedienteBeneficiarioAudit.create({
          data: {
            id: `EBA-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
            expedienteId: params.expedienteId,
            accion: params.accion,
            usuarioId: params.usuarioId || '00000000-0000-0000-0000-000000000001',
            fecha: new Date(),
            montoFaltante: params.montoFaltante || 0,
            montoTotal: params.montoTotal || 0,
            detalleJson: params.detalleJson ? JSON.stringify(params.detalleJson) : null,
            ipAddress: params.ipAddress || null,
          },
        });
      }
    } catch (err: any) {
      this.logger.error(`Error al registrar auditoría de beneficiarios: ${err.message}`);
    }
  }

  // Un colegiado solo puede tener un expediente vigente por tipo de beneficio.
  // Si existe uno parcial, debe completarse en lugar de crear otro.
  private async obtenerExpedienteActivo(colegiadoId: string, tipoCodigo: string) {
    if (!TIPOS_BOLSA.includes(tipoCodigo)) return null;
    try {
      return await this.prisma.famSolicitudBeneficio.findFirst({
        where: {
          colegiadoId,
          estado: { not: 'RECHAZADA' },
          tipoBeneficio: { codigo: tipoCodigo },
        },
        orderBy: { createdAt: 'desc' },
        include: {
          tipoBeneficio: true,
          vinculos: { include: { beneficiario: true } },
          depositos: true,
        },
      });
    } catch {
      return null;
    }
  }

  async verificarColegiadoFallecido(colegiadoId: string, ignorarSolicitudId?: string) {
    if (!colegiadoId) return null;
    const cleanId = String(colegiadoId).trim();
    const idSinPrefijo = cleanId.replace(/^C-/, '');
    const posiblesIds = [cleanId, idSinPrefijo, `C-${idSinPrefijo}`];

    try {
      const sol = await this.prisma.famSolicitudBeneficio.findFirst({
        where: {
          colegiadoId: { in: posiblesIds },
          estado: { not: 'RECHAZADA' },
          ...(ignorarSolicitudId && { id: { not: ignorarSolicitudId } }),
          OR: [
            { tipoBeneficio: { codigo: 'FALLECIMIENTO' } },
            { tipoBeneficio: { nombre: { contains: 'Fallecimiento' } } },
            { fechaDefuncion: { not: null } },
            { actaDefuncion: { not: null } },
          ],
        },
        include: {
          tipoBeneficio: true,
          vinculos: {
            include: {
              beneficiario: true,
            },
          },
          depositos: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      if (!sol) return null;

      const esFallecimiento =
        sol.tipoBeneficio?.codigo === 'FALLECIMIENTO' ||
        (sol.tipoBeneficio?.nombre || '').toUpperCase().includes('FALLECIMIENTO') ||
        Boolean(sol.fechaDefuncion) ||
        Boolean(sol.actaDefuncion);

      if (!esFallecimiento) return null;

      return sol;
    } catch {
      return null;
    }
  }

  async validarColegiadoFallecido(
    colegiadoId: string,
    tipoCodigo?: string,
    ignorarSolicitudId?: string,
    permitirDuplicado?: boolean,
  ) {
    if (permitirDuplicado) return;

    const fallecimiento = await this.verificarColegiadoFallecido(colegiadoId, ignorarSolicitudId);
    if (!fallecimiento) return;

    // NOTA: Temporalmente se permite registrar beneficios anteriores recibidos en vida
    // (ej. COVID-19, ACC_GRAVE, ENF_TERMINAL, etc.) incluso si el colegiado ya cuenta
    // con registro o expediente de fallecimiento previo (regularización de datos históricos).
    if (tipoCodigo && tipoCodigo !== 'FALLECIMIENTO') {
      return;
    }

    // Si el beneficio solicitado es fallecimiento (o no se especificó), verificar si ya está pagado o completo
    const reparto = this.construirEstadoReparto(fallecimiento);
    if (reparto.completo || reparto.pagada || fallecimiento.estado === 'PAGADA' || fallecimiento.estado === 'APROBADA') {
      throw new BadRequestException(
        'No se pueden registrar más beneficios porque el colegiado está fallecido.',
      );
    }
  }

  private async validarExpedienteUnico(
    colegiadoId: string,
    tipoCodigo: string,
    permitirDuplicado?: boolean,
  ) {
    await this.validarColegiadoFallecido(colegiadoId, tipoCodigo, undefined, permitirDuplicado);
    if (permitirDuplicado) return null;

    if (!TIPOS_BOLSA.includes(tipoCodigo)) return null;
    const existente = await this.obtenerExpedienteActivo(colegiadoId, tipoCodigo);
    if (!existente) return null;

    const reparto = this.construirEstadoReparto(existente);
    if (tipoCodigo === 'FALLECIMIENTO' && (reparto.completo || reparto.pagada)) {
      throw new BadRequestException(
        'No se pueden registrar más beneficios porque el colegiado está fallecido.',
      );
    }

    throw new ConflictException({
      statusCode: 409,
      message: reparto.completo
        ? `El colegiado ya tiene el beneficio ${existente.tipoBeneficio?.nombre || tipoCodigo} cubierto al 100%. No se pueden registrar más beneficios.`
        : `El colegiado ya tiene un expediente de ${existente.tipoBeneficio?.nombre || tipoCodigo} en curso (${reparto.porcentajeAsignado}% asignado). Debe completar ese expediente.`,
      solicitudId: existente.id,
      porcentajeAsignado: reparto.porcentajeAsignado,
      completo: reparto.completo,
    });
  }

  async crearRegistro(dto: CrearRegistroFamDto, userId: string, ip?: string) {
    if (!dto.colegiadoId?.trim()) {
      throw new BadRequestException('colegiadoId es requerido');
    }
    this.validarDocumentacion(dto);
    if (dto.conCartaPoder) {
      if (!dto.apoderadoNombre?.trim()) {
        throw new BadRequestException('Debe indicar el nombre completo de la persona a quien se le otorga la Carta Poder');
      }
      const dniApod = dto.apoderadoDni?.trim();
      if (dniApod && !/^\d{8}$/.test(dniApod)) {
        throw new BadRequestException('El DNI de la persona con Carta Poder debe tener 8 dígitos');
      }
    }
    this.validarSolicitante(dto);

    // Snapshot del solicitante elegido entre los beneficiarios registrados:
    // Si viene más de uno o ya tiene solicitanteNombre armado, respetarlo.
    const idsSel = (dto.solicitanteBeneficiarioIds?.length
      ? dto.solicitanteBeneficiarioIds
      : [dto.solicitanteBeneficiarioId].filter(Boolean)) as string[];
    const indicesSel = (dto.solicitanteIndices?.length
      ? dto.solicitanteIndices
      : (dto.solicitanteIndice !== undefined ? [dto.solicitanteIndice] : [])) as number[];

    const bensSolicitantes = dto.beneficiarios.filter((b, idx) =>
      (b.id && idsSel.includes(b.id)) || indicesSel.includes(idx)
    );

    if (bensSolicitantes.length > 0) {
      if (!dto.solicitanteNombre?.trim()) {
        dto.solicitanteNombre = bensSolicitantes.map((b) => b.nombre.trim()).join(' / ');
      }
      if (!dto.solicitanteDni?.trim()) {
        const dnis = bensSolicitantes.map((b) => b.dni?.trim()).filter(Boolean);
        const dniStr = dnis.join(' / ');
        dto.solicitanteDni = dniStr.length <= 20 ? dniStr : (dnis[0] || undefined);
      }
      if (!dto.solicitanteBeneficiarioId && bensSolicitantes[0]?.id) {
        dto.solicitanteBeneficiarioId = bensSolicitantes[0].id;
      }
    } else {
      const benSolicitante = dto.beneficiarios.find((b) => b.id && b.id === dto.solicitanteBeneficiarioId);
      if (benSolicitante) {
        if (!dto.solicitanteNombre?.trim()) {
          dto.solicitanteNombre = benSolicitante.nombre.trim();
        }
        if (!dto.solicitanteDni?.trim()) {
          dto.solicitanteDni = benSolicitante.dni || undefined;
        }
      }
    }

    if (dto.solicitanteNombre && dto.solicitanteNombre.length > 200) {
      dto.solicitanteNombre = dto.solicitanteNombre.slice(0, 200);
    }
    if (dto.solicitanteDni && dto.solicitanteDni.length > 20) {
      dto.solicitanteDni = dto.solicitanteDni.slice(0, 20);
    }

    // Calcular suma de porcentajes (necesaria para validaciones)
    const suma = this.redondearMonto(
      dto.beneficiarios.reduce((acc, b) => acc + Number(b.porcentaje || 0), 0),
    );

    // Validación según modalidad de beneficio
    if (dto.modalidadBeneficio) {
      switch (dto.modalidadBeneficio) {
        case 'monto_unico':
          // 0 beneficiarios solo permitido con sucesion intestada adjunta
          if (dto.beneficiarios.length === 0 && !dto.sucesionIntestada?.trim() && !dto.observaciones?.trim()) {
            throw new BadRequestException('Monto Único requiere al menos 1 beneficiario registrado o justificación en observaciones');
          }
          if (dto.beneficiarios.length > 1) {
            throw new BadRequestException('Monto Único admite como máximo 1 beneficiario');
          }
          // Forzar porcentaje a 100% si no viene o es distinto
          dto.beneficiarios.forEach(b => {
            b.porcentaje = 100;
          });
          break;

        case 'monto_compartido':
          if (dto.beneficiarios.length === 0) {
            throw new BadRequestException('Monto Compartido requiere al menos 1 beneficiario registrado');
          }
          if (suma > 100) {
            throw new BadRequestException('Monto Compartido: la suma de porcentajes no puede exceder el 100%');
          }
          break;

        case 'opcion_sucesiva':
          // Sucesion sucesiva: TODOS los beneficiarios quedan al 100%;
          // cobra el primero disponible segun el orden de inscripcion.
          // Si el primero no quiere o ha fallecido, pasa al siguiente, etc.
          dto.beneficiarios.forEach((b, i) => {
            b.porcentaje = 100;
            if (!b.orden) b.orden = i + 1;
          });
          // Ordenar beneficiarios por el campo orden ASC
          dto.beneficiarios.sort((a, b) => (a.orden || 0) - (b.orden || 0));
          break;

        default:
          // Si la modalidad no es reconocida, mantener validación antigua de suma <= 100
          if (suma > 100) {
            throw new BadRequestException(`La suma de porcentajes (${suma}%) excede el 100%`);
          }
          break;
      }
    } else if (suma > 100) {
      // Validación original si no hay modalidad especificada y suma > 100
      throw new BadRequestException(`La suma de porcentajes (${suma}%) excede el 100%`);
    }

    // Resolver tipo de beneficio: aceptar tipoBeneficioId (UUID) o tipoBeneficioConfigId (catálogo)
    let tipoBeneficio;
    if (dto.tipoBeneficioConfigId) {
      const configTipo = await this.prisma.tipoBeneficioConfig.findUnique({
        where: { id: dto.tipoBeneficioConfigId },
      });
      if (!configTipo) throw new BadRequestException('Tipo de beneficio (catálogo) no encontrado');
      // Buscar por nombre en la tabla operacional (case-insensitive via JS)
      const todosTipos = await this.prisma.tipoBeneficio.findMany({
        where: { programa: 'FAM', activo: true },
      });
      tipoBeneficio = this.buscarTipoPorConfig(todosTipos, configTipo.nombre) || null;
      // Si no existe, crearlo automáticamente
      if (!tipoBeneficio) {
        tipoBeneficio = await this.prisma.tipoBeneficio.create({
          data: {
            id: `TB-FAM-${Date.now()}`,
            codigo: this.normalizarCodigoTipo(configTipo.nombre)
              || configTipo.nombre.toUpperCase().replace(/\s+/g, '_').replace(/-/g, '_'),
            nombre: configTipo.nombre,
            descripcion: configTipo.descripcion || `Tipo operacional FAM para ${configTipo.nombre}`,
            programa: 'FAM',
            activo: true,
          },
        });
      }
    } else if (dto.tipoBeneficioId) {
      tipoBeneficio = await this.prisma.tipoBeneficio.findUnique({
        where: { id: dto.tipoBeneficioId },
      });
    } else {
      throw new BadRequestException('Debe indicar tipoBeneficioId o tipoBeneficioConfigId');
    }
    if (!tipoBeneficio) {
      throw new BadRequestException('Tipo de beneficio no encontrado');
    }

    // Validar siempre si el colegiado ya se encuentra registrado por fallecimiento
    await this.validarColegiadoFallecido(dto.colegiadoId.trim(), tipoBeneficio.codigo, undefined, dto.permitirDuplicado);

    if (TIPOS_BOLSA.includes(tipoBeneficio.codigo)) {
      await this.validarExpedienteUnico(dto.colegiadoId.trim(), tipoBeneficio.codigo, dto.permitirDuplicado);
      const base = await this.montoBaseTipo(tipoBeneficio.codigo);
      if (base > 0 && dto.monto > base) {
        throw new BadRequestException(
          `El monto del expediente no puede superar el monto base de ${tipoBeneficio.nombre} (S/ ${base.toFixed(2)})`,
        );
      }
      this.validarDeclaracionesBeneficiarios(dto.beneficiarios, false);

      const porcentajes = dto.beneficiarios.reduce((acc, b) => acc + Number(b.porcentaje || 0), 0);
      if (dto.beneficiarios.length > 0 && this.redondearMonto(porcentajes) > 100) {
        throw new BadRequestException('La suma de porcentajes de los beneficiarios no puede exceder el 100%');
      }
      if (dto.estado === 'PAGADA' && dto.beneficiarios.length > 0 && this.redondearMonto(porcentajes) < 100) {
        throw new BadRequestException(
          'No se puede registrar como PAGADA: la suma de porcentajes de los beneficiarios debe ser 100%',
        );
      }
    }

    // COVID_19: NO se descuenta aquí, solo se registra
    // ENF_TERMINAL: Se descuenta el total de COVID recibido (fam_covid_asignaciones)
    let descuentoCovid = 0;
    let montoFinal = dto.monto;
    let covidAsignacionId: string | null = null;

    if (tipoBeneficio.codigo === 'ENF_TERMINAL') {
      const covidTotal = await this.calcularCovidTotal(dto.colegiadoId.trim());
      if (covidTotal > 0) {
        descuentoCovid = covidTotal;
        montoFinal = Math.max(0, dto.monto - descuentoCovid);
        // Guardar referencia de la última asignación COVID
        try {
          const ultimaCovid = await this.prisma.famCovidAsignacion.findFirst({
            where: { colegiadoId: dto.colegiadoId.trim(), activo: true },
            orderBy: { createdAt: 'desc' },
          });
          if (ultimaCovid) covidAsignacionId = ultimaCovid.id;
        } catch { }
      }
    }

    const ordenPagoGeneral = dto.ordenPago || dto.beneficiarios.find((b) => b.ordenPago)?.ordenPago || null;
    if (!dto.ordenPago && ordenPagoGeneral) {
      dto.ordenPago = ordenPagoGeneral;
    }

    const resultado = await this.prisma.$transaction(async (tx) => {
      const idsVinculados: {
        beneficiarioId: string;
        porcentajeAsignado: number;
        nombre: string;
        dni: string | null;
        declaracionJurada: string | null;
        declaracionJuradaDni: string | null;
        ordenPago: string | null;
      }[] = [];

      for (const b of dto.beneficiarios) {
        let beneficiarioId = b.id;
        if (beneficiarioId) {
          const existing = await tx.famBeneficiario.findUnique({ where: { id: beneficiarioId } });
          if (!existing || existing.colegiadoId !== dto.colegiadoId) {
            throw new BadRequestException(`Beneficiario ${b.nombre} no pertenece al colegiado`);
          }
          await tx.famBeneficiario.update({
            where: { id: beneficiarioId },
            data: {
              nombre: b.nombre.trim(),
              dni: b.dni || null,
              parentesco: b.parentesco,
              porcentaje: b.porcentaje,
              observaciones: b.observaciones || null,
            },
          });
        } else {
          const nuevo = await tx.famBeneficiario.create({
            data: {
              colegiadoId: dto.colegiadoId,
              nombre: b.nombre.trim(),
              dni: b.dni || null,
              parentesco: b.parentesco,
              porcentaje: b.porcentaje,
              observaciones: b.observaciones || null,
              registradoPor: userId,
            },
          });
          beneficiarioId = nuevo.id;
        }
        idsVinculados.push({
          beneficiarioId,
          porcentajeAsignado: b.porcentaje,
          nombre: b.nombre.trim(),
          dni: b.dni?.trim() || null,
          declaracionJurada: b.declaracionJurada || dto.declaracionJurada || null,
          declaracionJuradaDni: b.declaracionJuradaDni?.trim() || dto.declaracionJuradaDni?.trim() || null,
          ordenPago: b.ordenPago || dto.ordenPago || ordenPagoGeneral || null,
        });
      }

      // Resolver solicitante: por id directo o por indice (origen legado, sin id previo)
      let solBenId: string | null = dto.solicitanteBeneficiarioId?.trim() || null;
      const idxSolicitante = dto.solicitanteIndice;
      if (!solBenId && typeof idxSolicitante === 'number' && dto.beneficiarios[idxSolicitante]) {
        solBenId = idsVinculados[idxSolicitante]?.beneficiarioId || null;
      }
      const payloadSolic = typeof idxSolicitante === 'number' ? dto.beneficiarios[idxSolicitante] : undefined;
      const solNombre =
        dto.solicitanteNombre?.trim() || payloadSolic?.nombre?.trim() || null;
      const solDni = dto.solicitanteDni?.trim() || payloadSolic?.dni?.trim() || null;

      // T8: Calcular montoTotalAsignado y saldo pendiente para fallecimiento
      const esFallecimiento =
        tipoBeneficio.codigo === 'FALLECIMIENTO' ||
        (tipoBeneficio.nombre || '').toUpperCase().includes('FALLECIMIENTO') ||
        Boolean((dto as any).fechaDefuncion) ||
        Boolean((dto as any).actaDefuncion);

      let montoTotalAsignado = 0;
      if (dto.beneficiarios.length > 0) {
        montoTotalAsignado = this.redondearMonto(
          dto.beneficiarios.reduce((acc, b) => {
            const ind =
              b.monto !== undefined && b.monto !== null && !isNaN(Number(b.monto)) && Number(b.monto) > 0
                ? Number(b.monto)
                : (Number(montoFinal || dto.monto || 0) * Number(b.porcentaje || 0)) / 100;
            return acc + ind;
          }, 0),
        );
      } else {
        montoTotalAsignado = Number(montoFinal || dto.monto || 0);
      }

      let tieneSaldoPendiente = false;
      let saldoPendiente = 0;

      if (esFallecimiento) {
        const montoMinimo = await this.obtenerMontoMinimoFallecimiento();
        const calculoSaldo = this.calcularSaldoPendiente(montoTotalAsignado, montoMinimo);
        tieneSaldoPendiente = calculoSaldo.tieneSaldoPendiente;
        saldoPendiente = calculoSaldo.saldoPendiente;
      }

      const solicitud = await tx.famSolicitudBeneficio.create({
        data: {
          colegiadoId: dto.colegiadoId,
          tipoBeneficioId: tipoBeneficio.id,
          monto: dto.monto,
          montoTotalAsignado,
          saldoPendiente,
          tieneSaldoPendiente,
          moneda: dto.moneda || 'PEN',
          observaciones: dto.observaciones || null,
          cartaNumero: dto.cartaNumero || null,
          expedienteNumero: dto.expedienteNumero || null,
          cartaFecha: dto.cartaFecha ? new Date(dto.cartaFecha) : null,
          memorandoNumero: dto.memorandoNumero || null,
          memorandoFecha: dto.memorandoFecha ? new Date(dto.memorandoFecha) : null,
          formaPago: dto.formaPago || null,
          banco: dto.banco || null,
          numeroCuenta: dto.numeroCuenta?.trim() || null,
          cci: dto.cci?.trim() || null,
          ordenPagoFecha: dto.ordenPagoFecha ? new Date(dto.ordenPagoFecha) : null,
          registradoPor: userId,
          ...this.construirDataExpediente(dto),
          ...(dto.beneficiarios.length > 0 && {
            solicitanteBeneficiarioId: solBenId,
            solicitanteNombre: solNombre,
            solicitanteDni: solDni,
          }),
          ...(covidAsignacionId && {
            covidAsignacionId,
            descuentoCovid,
            montoFinal,
          }),
          ...(dto.modalidadBeneficio && { modalidadBeneficio: dto.modalidadBeneficio }),
        },
      });

      if (tieneSaldoPendiente) {
        await this.registrarAuditoriaBeneficiarios({
          expedienteId: solicitud.id,
          accion: 'GUARDADO_CON_SALDO',
          usuarioId: userId,
          montoFaltante: saldoPendiente,
          montoTotal: montoTotalAsignado,
          detalleJson: {
            motivo: 'Registro inicial con saldo pendiente',
            beneficiarios: dto.beneficiarios.map((b) => ({
              nombre: b.nombre,
              dni: b.dni,
              porcentaje: b.porcentaje,
              monto: b.monto || ((Number(dto.monto || 0) * (Number(b.porcentaje) || 0)) / 100),
            })),
          },
          ipAddress: ip,
          tx,
        });
      }

      for (const v of idsVinculados) {
        await tx.famSolicitudBeneficiario.create({
          data: {
            solicitudId: solicitud.id,
            beneficiarioId: v.beneficiarioId,
            porcentajeAsignado: v.porcentajeAsignado,
            declaracionJurada: v.declaracionJurada,
            declaracionJuradaDni: v.declaracionJuradaDni,
            ordenPago: v.ordenPago,
          },
        });
      }

      if (solicitud.estado === 'PAGADA' && TIPOS_BOLSA.includes(tipoBeneficio.codigo)) {
        const total = Number(solicitud.montoFinal ?? solicitud.monto);
        const usaApoderado = Boolean(solicitud.conCartaPoder && solicitud.apoderadoNombre);
        const otorganteDniNorm = (solicitud as any).poderOtorganteDni?.trim() || '';
        const otorganteNombreNorm = ((solicitud as any).poderOtorganteNombre || '').trim().toUpperCase();
        const depositos = idsVinculados.length
          ? this.construirMontosDeposito(
            total,
            idsVinculados.map((v) => ({
              beneficiarioId: v.beneficiarioId,
              nombre: v.nombre,
              dni: v.dni || undefined,
              porcentaje: v.porcentajeAsignado,
            })),
          )
          : [
            {
              beneficiarioId: undefined,
              nombre:
                (solicitud as any).poderOtorganteNombre ||
                solicitud.solicitanteNombre ||
                solicitud.apoderadoNombre ||
                undefined,
              dni:
                (solicitud as any).poderOtorganteDni ||
                solicitud.solicitanteDni ||
                solicitud.apoderadoDni ||
                undefined,
              porcentaje: 100,
              monto: total,
            },
          ];

        for (const d of depositos) {
          const aplicaPoderADeposito =
            usaApoderado &&
            (depositos.length === 1 ||
              !otorganteDniNorm && !otorganteNombreNorm ||
              (otorganteDniNorm && d.dni === otorganteDniNorm) ||
              (otorganteNombreNorm && (d.nombre || '').trim().toUpperCase() === otorganteNombreNorm));
          await tx.famDepositoBeneficiario.create({
            data: {
              solicitudId: solicitud.id,
              beneficiarioId: d.beneficiarioId || null,
              nombreBeneficiario: d.nombre || null,
              dniBeneficiario: d.dni || null,
              porcentaje: d.porcentaje,
              monto: d.monto,
              banco: dto.banco || null,
              numeroCuenta: aplicaPoderADeposito ? ((solicitud as any).poderChequeNumero || null) : (dto.numeroCuenta?.trim() || null),
              cci: dto.cci?.trim() || null,
              conCartaPoder: aplicaPoderADeposito,
              apoderadoNombre: aplicaPoderADeposito ? (solicitud.apoderadoNombre || null) : null,
              apoderadoDni: aplicaPoderADeposito ? (solicitud.apoderadoDni || null) : null,
              apoderadoParentesco: aplicaPoderADeposito ? (solicitud.apoderadoParentesco || null) : null,
              poderMotivo: aplicaPoderADeposito ? ((solicitud as any).poderMotivo || null) : null,
              cartaPoderPdf: aplicaPoderADeposito ? (solicitud.cartaPoder || null) : null,
              fechaPago: solicitud.fechaPago,
              estado: 'PAGADO',
              registradoPor: userId,
            },
          });
        }
      }

      return solicitud;
    });

    await this.auditService.log({
      userId,
      action: 'CREATE',
      entity: 'fam_registro',
      entityId: resultado.id,
      changes: {
        registro: {
          old: null,
          new: {
            colegiadoId: dto.colegiadoId,
            tipoBeneficioId: tipoBeneficio.id,
            monto: dto.monto,
            estado: dto.estado || 'PENDIENTE',
            documentacionCompleta: dto.documentacionCompleta !== false,
            documentacionObservacion: dto.documentacionObservacion || null,
            documentosPdf: CAMPOS_DOCUMENTO.filter((c) => (dto as any)[c]),
            beneficiarios: dto.beneficiarios.map((b) => ({ nombre: b.nombre, porcentaje: b.porcentaje })),
          },
        },
      },
      ipAddress: ip,
    });

    return this.obtenerPorId(resultado.id);
  }

  async crear(dto: CrearFamSolicitudDto, userId: string) {
    if (!dto.colegiadoId || !dto.tipoBeneficioId || dto.monto === undefined) {
      throw new BadRequestException('colegiadoId, tipoBeneficioId y monto son requeridos');
    }

    const tipoBeneficio = await this.prisma.tipoBeneficio.findUnique({
      where: { id: dto.tipoBeneficioId },
    });
    if (!tipoBeneficio) {
      throw new BadRequestException('Tipo de beneficio no encontrado');
    }

    await this.validarColegiadoFallecido(dto.colegiadoId, tipoBeneficio.codigo, undefined, dto.permitirDuplicado);
    await this.validarExpedienteUnico(dto.colegiadoId, tipoBeneficio.codigo, dto.permitirDuplicado);

    if (TIPOS_BOLSA.includes(tipoBeneficio.codigo)) {
      const base = await this.montoBaseTipo(tipoBeneficio.codigo);
      if (base > 0 && dto.monto > base) {
        throw new BadRequestException(
          `El monto del expediente no puede superar el monto base de ${tipoBeneficio.nombre} (S/ ${base.toFixed(2)})`,
        );
      }
    }

    const esFallecimiento =
      tipoBeneficio.codigo === 'FALLECIMIENTO' ||
      (tipoBeneficio.nombre || '').toUpperCase().includes('FALLECIMIENTO');
    let tieneSaldoPendiente = false;
    let saldoPendiente = 0;
    const montoTotalAsignado = Number(dto.monto || 0);

    if (esFallecimiento) {
      const montoMinimo = await this.obtenerMontoMinimoFallecimiento();
      const calculo = this.calcularSaldoPendiente(montoTotalAsignado, montoMinimo);
      tieneSaldoPendiente = calculo.tieneSaldoPendiente;
      saldoPendiente = calculo.saldoPendiente;
    }

    const nuevaSolicitud = await this.prisma.famSolicitudBeneficio.create({
      data: {
        colegiadoId: dto.colegiadoId,
        tipoBeneficioId: dto.tipoBeneficioId,
        monto: dto.monto,
        montoTotalAsignado,
        saldoPendiente,
        tieneSaldoPendiente,
        moneda: dto.moneda || 'PEN',
        observaciones: dto.observaciones || null,
        fichaAdmisibilidad: dto.fichaAdmisibilidad || null,
        solicitudAsignacion: dto.solicitudAsignacion || null,
        cartaRemision: dto.cartaRemision || null,
        cartaNumero: dto.cartaNumero || null,
        expedienteNumero: dto.expedienteNumero || null,
        cartaFecha: dto.cartaFecha ? new Date(dto.cartaFecha) : null,
        memorando: dto.memorando || null,
        memorandoNumero: dto.memorandoNumero || null,
        memorandoFecha: dto.memorandoFecha ? new Date(dto.memorandoFecha) : null,
        ordenPago: dto.ordenPago || null,
        formaPago: dto.formaPago || null,
        banco: dto.banco || null,
        ordenPagoFecha: dto.ordenPagoFecha ? new Date(dto.ordenPagoFecha) : null,
        registradoPor: userId,
      },
      include: { tipoBeneficio: true },
    });

    if (tieneSaldoPendiente) {
      await this.registrarAuditoriaBeneficiarios({
        expedienteId: nuevaSolicitud.id,
        accion: 'GUARDADO_CON_SALDO',
        usuarioId: userId,
        montoFaltante: saldoPendiente,
        montoTotal: montoTotalAsignado,
        detalleJson: { motivo: 'Registro inicial con saldo pendiente' },
      });
    }

    return nuevaSolicitud;
  }

  async listar(params: {
    colegiadoId?: string;
    estado?: string;
    tipoBeneficioId?: string;
    search?: string;
    fechaDesde?: string;
    fechaHasta?: string;
    documentacionCompleta?: string; // 'SI' | 'NO'
    conSaldoPendiente?: string; // 'SI' | 'NO'
    formaPago?: string;
    banco?: string;
    ids?: string;
    ordenarPor?: string; // 'ingreso' | 'solicitud' | 'pago'
    page?: number;
    limit?: number;
    userId?: string;
    userRol?: string;
  }) {
    const {
      colegiadoId,
      estado,
      tipoBeneficioId,
      search,
      fechaDesde,
      fechaHasta,
      documentacionCompleta,
      conSaldoPendiente,
      formaPago,
      banco,
      ids,
      ordenarPor,
      page = 1,
      limit = 25,
      userId,
      userRol,
    } = params;
    const pageNum = Math.max(1, parseInt(String(page ?? 1), 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(String(limit ?? 25), 10) || 25));
    const skip = (pageNum - 1) * limitNum;

    const cacheKey = JSON.stringify(params || {});
    const cached = this.listarCache.get(cacheKey);
    const now = Date.now();
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    const where: any = {};

    // Si es Supervisor o Jefatura FAM, filtrar solo solicitudes de su equipo supervisado + propias
    if (userRol === 'SUPERVISOR_FAM' || userRol === 'JEFE_FAM') {
      const numericSupervisorId = parseUserId(userId);
      if (numericSupervisorId !== null && this.prisma.databaseAvailable) {
        const supervisados = await this.prisma.usuario.findMany({
          where: { supervisorId: numericSupervisorId },
          select: { id: true },
        });
        const equipoIds = [String(numericSupervisorId), ...supervisados.map((s) => String(s.id))];
        where.registradoPor = { in: equipoIds };
      }
    }
    const andConditions: any[] = [];
    if (colegiadoId) where.colegiadoId = colegiadoId;
    if (estado === 'ACTIVOS') {
      where.estado = { in: ['PENDIENTE', 'EN_REVISION', 'APROBADA'] };
    } else if (estado) {
      where.estado = estado;
    }
    if (ids && ids.trim()) {
      const listaIds = ids.split(',').map((i) => i.trim()).filter(Boolean);
      if (listaIds.length > 0) {
        where.id = { in: listaIds };
      }
    }
    if (tipoBeneficioId) where.tipoBeneficioId = tipoBeneficioId;
    if (documentacionCompleta === 'SI') where.documentacionCompleta = true;
    else if (documentacionCompleta === 'NO') where.documentacionCompleta = false;
    if (conSaldoPendiente === 'SI' || conSaldoPendiente === 'true') {
      where.tieneSaldoPendiente = true;
    } else if (conSaldoPendiente === 'NO' || conSaldoPendiente === 'false') {
      where.tieneSaldoPendiente = false;
    }
    if (formaPago && formaPago.trim()) {
      const fpClean = formaPago.trim().toUpperCase();
      if (fpClean === 'DEPOSITO') {
        andConditions.push({
          OR: [
            { formaPago: { contains: 'DEPOSITO' } },
            { formaPago: { contains: 'DEPÓSITO' } },
            { AND: [{ OR: [{ formaPago: null }, { formaPago: '' }] }, { depositos: { some: {} } }] },
          ],
        });
      } else {
        andConditions.push({ formaPago: { contains: fpClean } });
      }
    }
    if (banco && banco.trim()) {
      const bancoClean = banco.trim();
      andConditions.push({
        OR: [
          { banco: { contains: bancoClean } },
          { depositos: { some: { banco: { contains: bancoClean } } } },
        ],
      });
    }
    if (fechaDesde || fechaHasta) {
      where.fechaSolicitud = {};
      if (fechaDesde) where.fechaSolicitud.gte = new Date(fechaDesde);
      if (fechaHasta) where.fechaSolicitud.lte = new Date(`${fechaHasta}T23:59:59.999Z`);
    }

    // Busqueda: CIP, DNI, nombres completos, solicitante, beneficiarios, expediente, carta, memorando, banco, formaPago
    const termino = (search || '').trim();
    if (termino.length >= 2) {
      let idsDesdeLegacy: string[] = [];
      try {
        const busquedaPromise = this.famService
          .buscarColegiadosIdsParaBusqueda(termino)
          .catch(() => [] as string[]);
        idsDesdeLegacy = await Promise.race([
          busquedaPromise,
          new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 5000)),
        ]);
      } catch {
        idsDesdeLegacy = [];
      }

      const tokens = termino.split(/\s+/).filter((t) => t.length > 0);

      const condicionesOr: any[] = [
        { expedienteNumero: { contains: termino } },
        { cartaNumero: { contains: termino } },
        { memorandoNumero: { contains: termino } },
        { solicitanteDni: { contains: termino } },
        { apoderadoNombre: { contains: termino } },
        { apoderadoDni: { contains: termino } },
        { banco: { contains: termino } },
        { formaPago: { contains: termino } },
        {
          vinculos: {
            some: {
              beneficiario: {
                OR: [{ dni: { contains: termino } }, { nombre: { contains: termino } }],
              },
            },
          },
        },
        {
          depositos: {
            some: {
              OR: [
                { dniBeneficiario: { contains: termino } },
                { banco: { contains: termino } },
              ],
            },
          },
        },
      ];

      if (tokens.length > 1) {
        condicionesOr.push({
          AND: tokens.map((t) => ({ solicitanteNombre: { contains: t } })),
        });
      } else {
        condicionesOr.push({ solicitanteNombre: { contains: termino } });
      }

      if (idsDesdeLegacy.length) {
        condicionesOr.unshift({ colegiadoId: { in: idsDesdeLegacy } });
      }
      andConditions.push({ OR: condicionesOr });
    }
    if (andConditions.length === 1 && andConditions[0].OR) {
      where.OR = andConditions[0].OR;
    } else if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    let orderBy: any[] = [{ createdAt: 'desc' }, { fechaSolicitud: 'desc' }];
    if (ordenarPor === 'pago') {
      orderBy = [{ fechaPago: 'desc' }, { createdAt: 'desc' }];
    } else if (ordenarPor === 'solicitud') {
      orderBy = [{ fechaSolicitud: 'desc' }, { createdAt: 'desc' }];
    }

    const [data, total] = await Promise.all([
      this.prisma.famSolicitudBeneficio.findMany({
        where,
        include: {
          tipoBeneficio: { select: { id: true, codigo: true, nombre: true } },
          vinculos: {
            include: {
              beneficiario: {
                select: { id: true, nombre: true, dni: true, parentesco: true },
              },
            },
          },
          depositos: {
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy,
        skip,
        take: limitNum,
      }),
      this.prisma.famSolicitudBeneficio.count({ where }),
    ]);

    // Enriquecer con datos del colegiado (batch, sin N+1). Si LEGACY falla, no tumbar el listado.
    const idsColegiados = [...new Set(data.map((d) => d.colegiadoId))];
    let mapaColegiados = new Map<string, { NUM_COLEGIATURA: string; DNI: string; NOMBRE_COLEGIADO: string; ESTADO: string; FECHA_ULTIMO_PAGO: string | null }>();
    try {
      mapaColegiados = await this.famService.buscarColegiadosPorIds(idsColegiados);
    } catch {
      mapaColegiados = new Map();
    }

    const result = {
      data: data.map((s) => {
        const colegiado = mapaColegiados.get(s.colegiadoId);
        const montoExpediente = s.montoFinal != null ? Number(s.montoFinal) : Number(s.monto);

        let listaBeneficiarios: Array<{
          beneficiarioId?: string | null;
          nombre: string;
          dni: string;
          parentesco: string;
          porcentaje: number;
          monto: number;
          banco: string;
          numeroCuenta: string;
          cci: string;
          fechaPago: string | null;
          estado: string;
          conCartaPoder?: boolean;
          apoderadoNombre?: string | null;
          apoderadoDni?: string | null;
          apoderadoParentesco?: string | null;
          poderMotivo?: string | null;
        }> = [];

        const usaCartaPoder = Boolean((s as any).conCartaPoder && (s as any).apoderadoNombre);
        const fechaPagoEfectiva = this.resolverFechaPagoEfectiva(s);
        const fechaPagoEfectivaIso = fechaPagoEfectiva ? fechaPagoEfectiva.toISOString() : null;

        if (s.depositos && s.depositos.length > 0) {
          listaBeneficiarios = s.depositos.map((d) => {
            const vinc = s.vinculos?.find(
              (v) =>
                (d.beneficiarioId && v.beneficiarioId === d.beneficiarioId) ||
                (v.beneficiario?.dni && d.dniBeneficiario && v.beneficiario.dni === d.dniBeneficiario),
            );
            const dniBen =
              d.dniBeneficiario ||
              vinc?.beneficiario?.dni ||
              (s as any).poderOtorganteDni ||
              s.solicitanteDni ||
              colegiado?.DNI ||
              '';
            const nombreBen =
              d.nombreBeneficiario ||
              vinc?.beneficiario?.nombre ||
              (s as any).poderOtorganteNombre ||
              s.solicitanteNombre ||
              colegiado?.NOMBRE_COLEGIADO ||
              (usaCartaPoder ? (s as any).apoderadoNombre : '') ||
              'Sin registro';
            const esTitular = colegiado?.DNI && dniBen === colegiado.DNI;
            const fechaDep = this.resolverFechaPagoDeposito(d, s);
            const depConPoder = Boolean((d as any).conCartaPoder || (usaCartaPoder && s.depositos.length === 1));
            const apNombre = (d as any).apoderadoNombre || (depConPoder ? (s as any).apoderadoNombre : null) || null;
            const apDni = (d as any).apoderadoDni || (depConPoder ? (s as any).apoderadoDni : null) || null;
            const apPar = (d as any).apoderadoParentesco || (depConPoder ? (s as any).apoderadoParentesco : null) || null;
            return {
              beneficiarioId: d.beneficiarioId || null,
              nombre: nombreBen,
              dni: dniBen,
              parentesco:
                vinc?.beneficiario?.parentesco ||
                (s as any).poderOtorganteParentesco ||
                (esTitular ? 'Colegiado / Titular' : 'Beneficiario'),
              porcentaje: Number(d.porcentaje) || (s.depositos.length === 1 ? 100 : 0),
              monto: Number(d.monto) || 0,
              banco: d.banco || s.banco || '',
              numeroCuenta: d.numeroCuenta || (s as any).poderChequeNumero || '',
              cci: d.cci || '',
              fechaPago: fechaDep ? fechaDep.toISOString() : fechaPagoEfectivaIso,
              estado: d.estado || s.estado,
              conCartaPoder: Boolean(depConPoder && apNombre),
              apoderadoNombre: apNombre,
              apoderadoDni: apDni,
              apoderadoParentesco: apPar,
              poderMotivo: (d as any).poderMotivo || (s as any).poderMotivo || null,
            };
          });
        } else if (s.vinculos && s.vinculos.length > 0) {
          listaBeneficiarios = s.vinculos.map((v) => {
            const pct = Number(v.porcentajeAsignado) || 0;
            const montoCalculado = Number(((montoExpediente * pct) / 100).toFixed(2));
            const dniBen = v.beneficiario?.dni || '';
            const esTitular = colegiado?.DNI && dniBen === colegiado.DNI;
            const coincideOtorgante =
              usaCartaPoder &&
              (s.vinculos.length === 1 ||
                ((s as any).poderOtorganteDni && (s as any).poderOtorganteDni === dniBen) ||
                ((s as any).poderOtorganteNombre &&
                  v.beneficiario?.nombre?.trim().toUpperCase() ===
                  (s as any).poderOtorganteNombre.trim().toUpperCase()));
            return {
              beneficiarioId: v.beneficiario?.id || null,
              nombre: v.beneficiario?.nombre || 'Sin registro',
              dni: dniBen,
              parentesco:
                v.beneficiario?.parentesco ||
                (esTitular ? 'Colegiado / Titular' : 'Beneficiario'),
              porcentaje: pct,
              monto: montoCalculado,
              banco: s.banco || '',
              numeroCuenta: coincideOtorgante ? ((s as any).poderChequeNumero || '') : '',
              cci: '',
              fechaPago: fechaPagoEfectivaIso,
              estado: s.estado,
              conCartaPoder: Boolean(coincideOtorgante),
              apoderadoNombre: coincideOtorgante ? ((s as any).apoderadoNombre || null) : null,
              apoderadoDni: coincideOtorgante ? ((s as any).apoderadoDni || null) : null,
              apoderadoParentesco: coincideOtorgante ? ((s as any).apoderadoParentesco || null) : null,
              poderMotivo: coincideOtorgante ? ((s as any).poderMotivo || null) : null,
            };
          });
        } else {
          const dniSol = (s as any).poderOtorganteDni || s.solicitanteDni || colegiado?.DNI || '';
          const esTitular = colegiado?.DNI && dniSol === colegiado.DNI;
          listaBeneficiarios = [
            {
              beneficiarioId: s.solicitanteBeneficiarioId || null,
              nombre:
                (s as any).poderOtorganteNombre ||
                s.solicitanteNombre ||
                colegiado?.NOMBRE_COLEGIADO ||
                (usaCartaPoder ? (s as any).apoderadoNombre : '') ||
                'Sin registro',
              dni: dniSol,
              parentesco:
                (s as any).poderOtorganteParentesco ||
                (esTitular ? 'Colegiado / Titular' : 'Solicitante'),
              porcentaje: 100,
              monto: montoExpediente,
              banco: s.banco || '',
              numeroCuenta: (s as any).poderChequeNumero || '',
              cci: '',
              fechaPago: fechaPagoEfectivaIso,
              estado: s.estado,
              conCartaPoder: usaCartaPoder,
              apoderadoNombre: usaCartaPoder ? ((s as any).apoderadoNombre || null) : null,
              apoderadoDni: usaCartaPoder ? ((s as any).apoderadoDni || null) : null,
              apoderadoParentesco: usaCartaPoder ? ((s as any).apoderadoParentesco || null) : null,
              poderMotivo: usaCartaPoder ? ((s as any).poderMotivo || null) : null,
            },
          ];
        }

        const sumaDepositos = (s.depositos || []).reduce((acc, d) => acc + (Number(d.monto) || 0), 0);
        const montoEntregado =
          sumaDepositos > 0
            ? this.redondearMonto(sumaDepositos)
            : s.montoTotalAsignado != null && Number(s.montoTotalAsignado) > 0
              ? Number(s.montoTotalAsignado)
              : montoExpediente;

        const bancosSet = new Set<string>();
        if (s.banco && s.banco.trim()) bancosSet.add(s.banco.trim());
        for (const d of s.depositos || []) {
          if (d.banco && d.banco.trim()) bancosSet.add(d.banco.trim());
        }
        const bancosLista = Array.from(bancosSet);
        const formaPagoEfectiva =
          s.formaPago && s.formaPago.trim()
            ? s.formaPago.trim().toUpperCase()
            : s.depositos && s.depositos.length > 0
              ? 'DEPOSITO'
              : null;

        return {
          id: s.id,
          colegiadoId: s.colegiadoId,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          NUM_COLEGIATURA: colegiado?.NUM_COLEGIATURA || '',
          DNI: colegiado?.DNI || '',
          NOMBRE_COLEGIADO: colegiado?.NOMBRE_COLEGIADO || '',
          ESTADO_COLEGIADO: colegiado?.ESTADO || '',
          tipoBeneficio: s.tipoBeneficio,
          monto: Number(s.monto),
          moneda: s.moneda,
          estado: s.estado,
          fechaSolicitud: s.fechaSolicitud,
          fechaPago: fechaPagoEfectiva,
          documentacionCompleta: s.documentacionCompleta,
          documentacionObservacion: s.documentacionObservacion,
          solicitanteBeneficiarioId: s.solicitanteBeneficiarioId,
          solicitanteNombre: s.solicitanteNombre,
          solicitanteDni: s.solicitanteDni,
          conCartaPoder: Boolean((s as any).conCartaPoder || (s.depositos || []).some((d: any) => d.conCartaPoder)),
          apoderadoNombre: (s as any).apoderadoNombre || (s.depositos || []).find((d: any) => d.apoderadoNombre)?.apoderadoNombre || null,
          apoderadoDni: (s as any).apoderadoDni || (s.depositos || []).find((d: any) => d.apoderadoDni)?.apoderadoDni || null,
          apoderadoParentesco: (s as any).apoderadoParentesco || (s.depositos || []).find((d: any) => d.apoderadoParentesco)?.apoderadoParentesco || null,
          poderOtorganteNombre: (s as any).poderOtorganteNombre || null,
          poderOtorganteDni: (s as any).poderOtorganteDni || null,
          poderOtorganteParentesco: (s as any).poderOtorganteParentesco || null,
          poderFecha: (s as any).poderFecha || null,
          poderMotivo: (s as any).poderMotivo || null,
          poderChequeNumero: (s as any).poderChequeNumero || null,
          declaracionJuradaDni: s.declaracionJuradaDni || null,
          expedienteNumero: s.expedienteNumero,
          cartaNumero: s.cartaNumero,
          formaPago: formaPagoEfectiva,
          banco: s.banco || (bancosLista.length > 0 ? bancosLista.join(', ') : null),
          bancos: bancosLista,
          observaciones: s.observaciones,
          modalidadBeneficio: s.modalidadBeneficio,
          covidAsignacionId: s.covidAsignacionId,
          descuentoCovid: Number(s.descuentoCovid),
          montoFinal: s.montoFinal ? Number(s.montoFinal) : null,
          montoTotalAsignado: s.montoTotalAsignado != null ? Number(s.montoTotalAsignado) : montoExpediente,
          montoEntregado,
          saldoPendiente: s.saldoPendiente != null ? Number(s.saldoPendiente) : 0,
          tieneSaldoPendiente: Boolean(s.tieneSaldoPendiente),
          beneficiarios: listaBeneficiarios,
          documentos: CAMPOS_DOCUMENTO.reduce((acc, campo: CampoDocumento) => {
            acc[campo] = Boolean((s as any)[campo]);
            return acc;
          }, {} as Record<string, boolean>),
        };
      }),
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) },
    };
    this.listarCache.set(cacheKey, { data: result, expiresAt: now + 30000 });
    return result;
  }

  async obtenerPorId(id: string) {
    const solicitud = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      include: {
        tipoBeneficio: true,
        vinculos: {
          include: {
            beneficiario: true,
          },
        },
        depositos: { orderBy: { createdAt: 'asc' } },
        sucesionIntestadaDetalle: {
          include: {
            herederos: { orderBy: { orden: 'asc' } },
            versiones: { orderBy: { numeroVersion: 'desc' } },
          },
        },
      },
    });

    if (!solicitud) {
      throw new NotFoundException('Solicitud de beneficio no encontrada');
    }

    const [mapaColegiados, montoMinimoNormativo, auditoriasBeneficiarios] = await Promise.all([
      this.famService.buscarColegiadosPorIds([solicitud.colegiadoId]),
      this.obtenerMontoMinimoFallecimiento(),
      this.prisma.expedienteBeneficiarioAudit?.findMany
        ? this.prisma.expedienteBeneficiarioAudit.findMany({
          where: { expedienteId: id },
          orderBy: { fecha: 'desc' },
        }).catch(() => [])
        : Promise.resolve([]),
    ]);
    const colegiado = mapaColegiados.get(solicitud.colegiadoId);

    // Excluir blobs base64 de la respuesta: se sirven on-demand via /documento/:campo
    const {
      fichaAdmisibilidad, solicitudAsignacion, cartaRemision,
      memorando, ordenPago, sucesionIntestada, declaracionJurada,
      actaDefuncion, otrosDocumentos, cartaPoder,
      ...resto
    } = solicitud as any;

    const beneficiarioSolicitante = resto.solicitanteBeneficiarioId
      ? solicitud.vinculos.find((v) => v.beneficiario.id === resto.solicitanteBeneficiarioId)?.beneficiario
      : null;

    // COVID: monto total recibido por el colegiado (ambas fuentes: tabla COVID + expedientes FAM tipo COVID_19)
    let covidMontoTotal = 0;
    try {
      const covidAsignaciones = await this.prisma.famCovidAsignacion.findMany({
        where: { colegiadoId: solicitud.colegiadoId, activo: true },
        select: { monto: true },
      });
      covidMontoTotal += covidAsignaciones.reduce((sum, a) => sum + Number(a.monto), 0);
    } catch { }
    try {
      const covidExpedientes = await this.prisma.famSolicitudBeneficio.findMany({
        where: {
          colegiadoId: solicitud.colegiadoId,
          estado: { in: ['PAGADA', 'APROBADA'] },
          tipoBeneficio: { codigo: 'COVID_19' },
        },
        select: { monto: true },
      });
      covidMontoTotal += covidExpedientes.reduce((sum, e) => sum + Number(e.monto), 0);
    } catch { }

    // Verificar si el expediente actual cuenta con Orden de Pago, Memorando y Carta de Remisión o depósito para considerarse finalizado/pagado
    const tieneOrdenPagoSol = Boolean(solicitud.ordenPago) || Boolean((solicitud as any).vinculos?.some((v: any) => v.ordenPago) || (solicitud as any).beneficiarios?.some((b: any) => b.ordenPago));
    const tieneMemorandoSol = Boolean(solicitud.memorando);
    const tieneCartaSol = Boolean(solicitud.cartaRemision);
    const tieneDepositoPagado = Boolean((solicitud as any).depositos?.some((d: any) => Number(d.monto) > 0 && (d.fechaPago || d.estado === 'PAGADO')));
    const procesoFinalizadoSol =
      solicitud.estado === 'PAGADA' ||
      tieneDepositoPagado ||
      Boolean(solicitud.documentacionCompleta && solicitud.estado !== 'RECHAZADA') ||
      (tieneOrdenPagoSol && tieneMemorandoSol && tieneCartaSol);

    if (procesoFinalizadoSol && solicitud.estado !== 'PAGADA') {
      const fechaPagoRes = solicitud.fechaPago || new Date();
      await this.prisma.famSolicitudBeneficio.update({
        where: { id },
        data: {
          estado: 'PAGADA',
          fechaPago: fechaPagoRes,
          documentacionCompleta: true,
        },
      });
      solicitud.estado = 'PAGADA';
      solicitud.fechaPago = fechaPagoRes;
      solicitud.documentacionCompleta = true;
      resto.estado = 'PAGADA';
      resto.fechaPago = fechaPagoRes;
      resto.documentacionCompleta = true;
    }

    // Historial de beneficios pagados del colegiado (incluye el actual si está finalizado o pagado)
    let historialBruto: any[] = [];
    try {
      historialBruto = await this.prisma.famSolicitudBeneficio.findMany({
        where: {
          colegiadoId: solicitud.colegiadoId,
          OR: [
            { estado: { in: ['PAGADA', 'APROBADA'] } },
            { ordenPago: { not: null } },
            { id: solicitud.id },
          ],
        },
        include: { tipoBeneficio: { select: { codigo: true, nombre: true } } },
        orderBy: { fechaSolicitud: 'asc' },
      });
    } catch {
      historialBruto = [];
    }

    const historialBeneficios = historialBruto.map((h) => {
      const esActual = h.id === id;
      const tieneOP = Boolean(h.ordenPago);
      const estaPagado = h.estado === 'PAGADA' || (esActual && procesoFinalizadoSol) || tieneOP;
      const montoNeto = h.montoFinal != null ? Number(h.montoFinal) : Number(h.monto);
      return {
        id: h.id,
        tipo: h.tipoBeneficio?.codigo || '',
        tipoNombre: h.tipoBeneficio?.nombre || '',
        monto: montoNeto,
        descuentoCovid: Number(h.descuentoCovid || 0),
        montoFinal: montoNeto,
        fecha: h.fechaSolicitud?.toISOString() || h.createdAt.toISOString(),
        fechaPago: h.fechaPago?.toISOString() || (estaPagado ? new Date().toISOString() : null),
        expediente: h.expedienteNumero || '',
        solicitanteNombre: h.solicitanteNombre || null,
        solicitanteDni: h.solicitanteDni || null,
        estado: estaPagado ? 'PAGADA' : h.estado,
        esActual,
      };
    });

    const estadoReparto = this.construirEstadoReparto(solicitud);
    const tipoCodigo = solicitud.tipoBeneficio?.codigo || '';
    let tieneFallecimiento = false;
    if (tipoCodigo === 'FALLECIMIENTO') {
      tieneFallecimiento = estadoReparto.pagada || estadoReparto.completo;
    } else {
      const fallecimiento = await this.obtenerExpedienteActivo(solicitud.colegiadoId, 'FALLECIMIENTO');
      if (fallecimiento) {
        const repartoFallecimiento = this.construirEstadoReparto(fallecimiento);
        tieneFallecimiento = repartoFallecimiento.pagada || repartoFallecimiento.completo;
      }
    }

    const fechaPagoEfectiva = this.resolverFechaPagoEfectiva(solicitud);

    return {
      ...resto,
      fechaPago: fechaPagoEfectiva,
      monto: Number(resto.monto),
      descuentoCovid: Number(resto.descuentoCovid || 0),
      montoFinal: resto.montoFinal ? Number(resto.montoFinal) : null,
      montoTotalAsignado: resto.montoTotalAsignado != null ? Number(resto.montoTotalAsignado) : Number(resto.monto),
      saldoPendiente: resto.saldoPendiente != null ? Number(resto.saldoPendiente) : 0,
      tieneSaldoPendiente: Boolean(resto.tieneSaldoPendiente),
      montoMinimoNormativo,
      auditoriasBeneficiarios: auditoriasBeneficiarios.map((a: any) => ({
        id: a.id,
        accion: a.accion,
        usuarioId: a.usuarioId,
        fecha: a.fecha,
        montoFaltante: Number(a.montoFaltante),
        montoTotal: Number(a.montoTotal),
        detalleJson: a.detalleJson ? (() => { try { return JSON.parse(a.detalleJson); } catch { return a.detalleJson; } })() : null,
      })),
      covidAsignacionId: resto.covidAsignacionId || null,
      modalidadBeneficio: resto.modalidadBeneficio || null,
      covidMontoTotal,
      tieneFallecimiento,
      estadoReparto,
      montoBase: TIPOS_BOLSA.includes(tipoCodigo) ? await this.montoBaseTipo(tipoCodigo) : null,
      historialBeneficios,
      NUM_COLEGIATURA: colegiado?.NUM_COLEGIATURA || '',
      DNI: colegiado?.DNI || '',
      NOMBRE_COLEGIADO: colegiado?.NOMBRE_COLEGIADO || '',
      ESTADO_COLEGIADO: colegiado?.ESTADO || '',
      FECHA_ULTIMO_PAGO: colegiado?.FECHA_ULTIMO_PAGO || null,
      solicitanteNombre: resto.solicitanteNombre || beneficiarioSolicitante?.nombre || null,
      solicitanteDni: resto.solicitanteDni || beneficiarioSolicitante?.dni || null,
      conCartaPoder: Boolean(resto.conCartaPoder || (solicitud.depositos || []).some((d: any) => d.conCartaPoder)),
      apoderadoNombre: resto.apoderadoNombre || (solicitud.depositos || []).find((d: any) => d.apoderadoNombre)?.apoderadoNombre || null,
      apoderadoDni: resto.apoderadoDni || (solicitud.depositos || []).find((d: any) => d.apoderadoDni)?.apoderadoDni || null,
      apoderadoParentesco: resto.apoderadoParentesco || (solicitud.depositos || []).find((d: any) => d.apoderadoParentesco)?.apoderadoParentesco || null,
      poderOtorganteNombre: (resto as any).poderOtorganteNombre || null,
      poderOtorganteDni: (resto as any).poderOtorganteDni || null,
      poderOtorganteParentesco: (resto as any).poderOtorganteParentesco || null,
      poderFecha: (resto as any).poderFecha ? new Date((resto as any).poderFecha).toISOString() : null,
      poderMotivo: (resto as any).poderMotivo || (solicitud.depositos || []).find((d: any) => d.poderMotivo)?.poderMotivo || null,
      poderChequeNumero: (resto as any).poderChequeNumero || null,
      numeroCuenta: (resto as any).numeroCuenta || (solicitud.depositos || []).find((d: any) => d.numeroCuenta)?.numeroCuenta || null,
      cci: (resto as any).cci || (solicitud.depositos || []).find((d: any) => d.cci)?.cci || null,
      declaracionJuradaDni: resto.declaracionJuradaDni || null,
      documentosDisponibles: CAMPOS_DOCUMENTO.reduce((acc, campo: CampoDocumento) => {
        if (campo === 'cartaPoder') {
          acc[campo] = Boolean((solicitud as any).cartaPoder || (solicitud.depositos || []).some((d: any) => d.cartaPoderPdf));
        } else {
          acc[campo] = Boolean((solicitud as any)[campo]);
        }
        return acc;
      }, {} as Record<string, boolean>),
      beneficiariosVinculados: solicitud.vinculos.map((v) => {
        const heredero = (solicitud as any).sucesionIntestadaDetalle?.herederos?.find(
          (h: any) => h.beneficiarioId === v.beneficiarioId || h.numeroDocumento === v.beneficiario?.dni,
        );
        return {
          id: v.beneficiario.id,
          herederoId: heredero?.id || null,
          nombre: v.beneficiario.nombre,
          dni: v.beneficiario.dni,
          parentesco: v.beneficiario.parentesco,
          porcentajeAsignado: Number(v.porcentajeAsignado),
          tieneDeclaracionJurada: Boolean(v.declaracionJurada || heredero?.declaracionJuradaPdf),
          declaracionJuradaDni: v.declaracionJuradaDni || v.beneficiario.dni || null,
          tieneOrdenPago:
            Boolean(v.ordenPago) ||
            Boolean(heredero?.ordenPagoPdf) ||
            Boolean((solicitud as any).ordenPago),
        };
      }),
      sucesionIntestadaDetalle: (solicitud as any).sucesionIntestadaDetalle
        ? {
          id: (solicitud as any).sucesionIntestadaDetalle.id,
          solicitudId: (solicitud as any).sucesionIntestadaDetalle.solicitudId,
          colegiadoId: (solicitud as any).sucesionIntestadaDetalle.colegiadoId,
          numeroPartidaRegistral: (solicitud as any).sucesionIntestadaDetalle.numeroPartidaRegistral,
          notariaJuzgado: (solicitud as any).sucesionIntestadaDetalle.notariaJuzgado,
          fechaEmisionDocumento: (solicitud as any).sucesionIntestadaDetalle.fechaEmisionDocumento,
          montoTotal: Number((solicitud as any).sucesionIntestadaDetalle.montoTotal),
          estadoTramite: (solicitud as any).sucesionIntestadaDetalle.estadoTramite,
          versionActual: (solicitud as any).sucesionIntestadaDetalle.versionActual,
          observaciones: (solicitud as any).sucesionIntestadaDetalle.observaciones,
          tieneSustento: Boolean((solicitud as any).sucesionIntestadaDetalle.sustentoPdf),
          herederos: ((solicitud as any).sucesionIntestadaDetalle.herederos || []).map((h: any) => ({
            id: h.id,
            sucesionId: h.sucesionId,
            beneficiarioId: h.beneficiarioId,
            tipoDocumento: h.tipoDocumento,
            numeroDocumento: h.numeroDocumento,
            nombres: h.nombres,
            apellidos: h.apellidos,
            nombreCompleto: `${h.nombres} ${h.apellidos}`.trim(),
            parentesco: h.parentesco,
            porcentaje: Number(h.porcentaje),
            monto: Number(h.monto),
            telefono: h.telefono,
            email: h.email,
            tieneDeclaracionJurada: Boolean(h.declaracionJuradaPdf),
            tieneOrdenPago: Boolean(h.ordenPagoPdf),
            orden: h.orden,
          })),
          versiones: ((solicitud as any).sucesionIntestadaDetalle.versiones || []).map((ver: any) => ({
            id: ver.id,
            numeroVersion: ver.numeroVersion,
            motivoModificacion: ver.motivoModificacion,
            modificadoPor: ver.modificadoPor,
            ipAddress: ver.ipAddress,
            createdAt: ver.createdAt,
            snapshotDistribucion: (() => {
              try {
                return JSON.parse(ver.snapshotDistribucionJson);
              } catch {
                return [];
              }
            })(),
          })),
        }
        : null,
      depositos: (solicitud.depositos || []).map((d) => ({
        id: d.id,
        beneficiarioId: d.beneficiarioId,
        nombreBeneficiario: d.nombreBeneficiario,
        dniBeneficiario: d.dniBeneficiario,
        porcentaje: Number(d.porcentaje),
        monto: Number(d.monto),
        banco: d.banco,
        numeroCuenta: d.numeroCuenta,
        cci: d.cci,
        fechaPago: this.resolverFechaPagoDeposito(d, solicitud)?.toISOString() || null,
        estado: d.estado,
        tieneComprobante: Boolean(d.comprobantePdf),
        conCartaPoder: Boolean((d as any).conCartaPoder),
        apoderadoNombre: (d as any).apoderadoNombre || null,
        apoderadoDni: (d as any).apoderadoDni || null,
        apoderadoParentesco: (d as any).apoderadoParentesco || null,
        poderMotivo: (d as any).poderMotivo || null,
        tieneCartaPoder: Boolean((d as any).cartaPoderPdf || (solicitud as any).cartaPoder),
      })),
    };
  }

  async obtenerDocumento(id: string, campo: CampoDocumento) {
    if (!CAMPOS_DOCUMENTO.includes(campo)) {
      throw new BadRequestException('Tipo de documento invalido');
    }
    const solicitud = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      select: { id: true, expedienteNumero: true, [campo]: true },
    });
    if (!solicitud) throw new NotFoundException('Solicitud de beneficio no encontrada');

    let contenido = (solicitud as any)[campo] as string | null;
    if (!contenido && campo === 'cartaPoder') {
      const depConPoder = await this.prisma.famDepositoBeneficiario.findFirst({
        where: { solicitudId: id, cartaPoderPdf: { not: null } },
        select: { cartaPoderPdf: true },
      });
      contenido = depConPoder?.cartaPoderPdf || null;
    }
    if (!contenido) throw new NotFoundException('Documento no cargado');

    return { id: solicitud.id, campo, contenido };
  }

  async obtenerDeclaracionBeneficiario(id: string, beneficiarioId: string) {
    const vinculo = await this.prisma.famSolicitudBeneficiario.findUnique({
      where: { solicitudId_beneficiarioId: { solicitudId: id, beneficiarioId } },
      select: { declaracionJurada: true, declaracionJuradaDni: true },
    });
    let contenido = vinculo?.declaracionJurada || null;
    let declaracionJuradaDni = vinculo?.declaracionJuradaDni || null;

    if (!contenido) {
      const sucesion = await this.prisma.famSucesionIntestada.findUnique({
        where: { solicitudId: id },
        include: { herederos: true },
      });
      const heredero = sucesion?.herederos.find(
        (h) => h.beneficiarioId === beneficiarioId || h.id === beneficiarioId,
      );
      if (heredero?.declaracionJuradaPdf) {
        contenido = heredero.declaracionJuradaPdf;
        declaracionJuradaDni = declaracionJuradaDni || heredero.numeroDocumento;
      }
    }

    if (!contenido) throw new NotFoundException('Declaración jurada no cargada');
    return {
      solicitudId: id,
      beneficiarioId,
      declaracionJuradaDni,
      contenido,
    };
  }

  async obtenerOrdenPagoBeneficiario(id: string, beneficiarioId: string) {
    const vinculo = await this.prisma.famSolicitudBeneficiario.findUnique({
      where: { solicitudId_beneficiarioId: { solicitudId: id, beneficiarioId } },
      select: { ordenPago: true },
    });

    let contenido = vinculo?.ordenPago || null;
    if (!contenido) {
      const sucesion = await this.prisma.famSucesionIntestada.findUnique({
        where: { solicitudId: id },
        include: { herederos: true },
      });
      const heredero = sucesion?.herederos.find(
        (h) => h.beneficiarioId === beneficiarioId || h.id === beneficiarioId,
      );
      contenido = heredero?.ordenPagoPdf || null;
    }
    if (!contenido) {
      const solicitud = await this.prisma.famSolicitudBeneficio.findUnique({
        where: { id },
        select: { ordenPago: true },
      });
      contenido = solicitud?.ordenPago || null;
    }
    if (!contenido) throw new NotFoundException('Orden de pago no cargada');
    return {
      solicitudId: id,
      beneficiarioId,
      contenido,
    };
  }

  async obtenerComprobanteDeposito(id: string, depositoId: string) {
    const deposito = await this.prisma.famDepositoBeneficiario.findFirst({
      where: { id: depositoId, solicitudId: id },
      select: { comprobantePdf: true, nombreBeneficiario: true },
    });
    if (!deposito) throw new NotFoundException('Depósito no encontrado');
    if (!deposito.comprobantePdf) throw new NotFoundException('Comprobante no cargado');
    return {
      solicitudId: id,
      depositoId,
      nombreBeneficiario: deposito.nombreBeneficiario,
      contenido: deposito.comprobantePdf,
    };
  }

  private puedeSubirDocumentos(estado: string, userRole?: string) {
    if (!['ADMINISTRADOR', 'OPERADOR_PAGOS', 'SUPERVISOR_FAM', 'OPERADOR_FAM'].includes(userRole || '')) return false;
    if (estado === 'PAGADA') return userRole === 'ADMINISTRADOR';
    return true;
  }

  private parseCambios(log: { changesJson?: string | null; changes?: any }) {
    if (log.changes && typeof log.changes === 'object') return log.changes;
    if (!log.changesJson) return null;
    try {
      return JSON.parse(log.changesJson);
    } catch {
      return null;
    }
  }

  private normalizarActividad(log: any, nombresUsuarios: Map<string, string>) {
    const cambios = this.parseCambios(log);
    const usuario = nombresUsuarios.get(String(log.userId ?? '')) || 'Sistema';
    const base = {
      id: log.id,
      fecha: log.createdAt?.toISOString?.() || null,
      usuario,
      entidad: log.entity,
      accion: log.action,
    };

    if (log.entity === 'fam_carta_poder') {
      const cp = cambios?.cartaPoder?.new || cambios?.cartaPoder || {};
      const otorgante = cp.poderOtorganteNombre ? `${cp.poderOtorganteNombre}${cp.poderOtorganteParentesco ? ` (${cp.poderOtorganteParentesco})` : ''}` : 'Titular/Beneficiario';
      const apoderado = cp.apoderadoNombre ? `${cp.apoderadoNombre}${cp.apoderadoDni ? ` (DNI ${cp.apoderadoDni})` : ''}` : 'Apoderado';
      const extras = [
        cp.poderChequeNumero ? `Cheque/Ref: ${cp.poderChequeNumero}` : null,
        cp.poderMotivo ? `Motivo: ${cp.poderMotivo}` : null,
      ].filter(Boolean).join(' · ');
      return {
        ...base,
        tipo: 'documento',
        titulo: cp.conCartaPoder === false ? 'Carta Poder desactivada' : 'Carta Poder registrada para cobro de beneficio/cheque',
        detalle: cp.conCartaPoder === false
          ? 'Se retiró la delegación de cobro por Carta Poder'
          : `${otorgante} otorgó poder a ${apoderado}${extras ? ` · ${extras}` : ''}`,
      };
    }

    if (log.entity === 'fam_documento' && cambios?.documento) {
      return {
        ...base,
        tipo: 'documento',
        titulo: 'Documento cargado',
        detalle: cambios.documento.new?.nombre || cambios.documento.nombre || 'Documento del expediente',
      };
    }

    if (log.entity === 'fam_documento_beneficiario' && cambios?.documento) {
      const doc = cambios.documento.new || cambios.documento;
      return {
        ...base,
        tipo: 'documento',
        titulo: 'Documento de beneficiario cargado',
        detalle: [doc?.beneficiarioNombre, doc?.nombre].filter(Boolean).join(' · '),
      };
    }

    if (log.entity === 'fam_deposito') {
      if (cambios?.comprobante) {
        return {
          ...base,
          tipo: 'pago',
          titulo: 'Comprobante de depósito cargado',
          detalle: [
            cambios.comprobante.beneficiarioNombre,
            cambios.comprobante.monto !== undefined
              ? `S/ ${Number(cambios.comprobante.monto).toFixed(2)}`
              : null,
          ].filter(Boolean).join(' · '),
        };
      }
      return {
        ...base,
        tipo: 'pago',
        titulo: 'Depósito actualizado',
        detalle: cambios?.deposito?.new?.banco || '',
      };
    }

    if (log.entity === 'fam_registro') {
      if (log.action === 'CREATE') {
        return {
          ...base,
          tipo: 'registro',
          titulo: 'Expediente registrado',
          detalle: cambios?.registro?.new?.estado
            ? `Estado inicial: ${cambios.registro.new.estado}`
            : '',
        };
      }
      if (cambios?.pago) {
        const depositos = cambios.pago.new?.depositos || [];
        const montoTotal = depositos.reduce(
          (sum: number, d: any) => sum + Number(d.monto || 0),
          0,
        );
        return {
          ...base,
          tipo: 'pago',
          titulo: 'Pago registrado',
          detalle: depositos.length
            ? `${depositos.length} depósito(s) por ${fmtMontoHistorial(montoTotal)}`
            : '',
        };
      }
      if (cambios?.beneficiarios) {
        return {
          ...base,
          tipo: 'beneficiario',
          titulo: 'Beneficiarios actualizados',
          detalle: (cambios.beneficiarios.new || [])
            .map((b: any) => b.nombre)
            .filter(Boolean)
            .join(', '),
        };
      }
      if (log.action === 'DELETE') {
        return { ...base, tipo: 'estado', titulo: 'Expediente eliminado', detalle: '' };
      }
      return { ...base, tipo: 'estado', titulo: 'Expediente actualizado', detalle: '' };
    }

    return { ...base, tipo: 'estado', titulo: 'Movimiento registrado', detalle: '' };
  }

  async obtenerHistorial(id: string, userRole?: string) {
    const solicitud = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      include: {
        tipoBeneficio: true,
        vinculos: { include: { beneficiario: true } },
        depositos: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!solicitud) throw new NotFoundException('Solicitud de beneficio no encontrada');

    const depositoIds = (solicitud.depositos || []).map((d) => d.id);
    const logs = await this.prisma.auditLog.findMany({
      where: {
        OR: [
          { entity: 'fam_registro', entityId: id },
          { entity: 'fam_carta_poder', entityId: id },
          { entity: 'fam_documento', entityId: { startsWith: id } },
          { entity: 'fam_documento_beneficiario', entityId: { startsWith: id } },
          ...(depositoIds.length
            ? [{ entity: 'fam_deposito', entityId: { in: depositoIds } }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    const userIds = parseUserIdList([
      ...logs.map((l) => l.userId),
      ...(solicitud.registradoPor ? [solicitud.registradoPor] : []),
    ]);
    const usuarios = userIds.length
      ? await this.prisma.usuario.findMany({
        where: { id: { in: userIds } },
        select: { id: true, nombreCompleto: true, username: true },
      })
      : [];
    const nombresUsuarios = new Map(
      usuarios.map((u) => [String(u.id), u.nombreCompleto || u.username]),
    );

    const fechaCarga = new Map<string, string>();
    for (const log of logs) {
      if (
        log.entity === 'fam_documento' ||
        log.entity === 'fam_documento_beneficiario' ||
        (log.entity === 'fam_deposito' && this.parseCambios(log)?.comprobante)
      ) {
        if (!fechaCarga.has(log.entityId)) {
          fechaCarga.set(log.entityId, log.createdAt.toISOString());
        }
      }
    }

    const tipoCodigo = solicitud.tipoBeneficio?.codigo || '';
    const vinculos = solicitud.vinculos || [];
    const tieneBeneficiarios = vinculos.length > 0;

    const tieneOrdenPago = Boolean(solicitud.ordenPago) || Boolean(vinculos.some((v: any) => v.ordenPago));
    const tieneMemorando = Boolean(solicitud.memorando);
    const tieneCarta = Boolean(solicitud.cartaRemision);
    const procesoFinalizado =
      solicitud.estado === 'PAGADA' ||
      Boolean(solicitud.documentacionCompleta && solicitud.estado !== 'RECHAZADA') ||
      (tieneOrdenPago && tieneMemorando && tieneCarta);

    if (procesoFinalizado && solicitud.estado !== 'PAGADA') {
      const fechaPagoRes = solicitud.fechaPago || new Date();
      await this.prisma.famSolicitudBeneficio.update({
        where: { id },
        data: {
          estado: 'PAGADA',
          fechaPago: fechaPagoRes,
          documentacionCompleta: true,
        },
      });
      solicitud.estado = 'PAGADA';
      solicitud.fechaPago = fechaPagoRes;
      solicitud.documentacionCompleta = true;
    }

    const estado = solicitud.estado;
    const pagada = estado === 'PAGADA' || procesoFinalizado;
    const aprobada = estado === 'APROBADA' || pagada;
    const documentacionCompleta = procesoFinalizado || Boolean(solicitud.documentacionCompleta);
    const puedeSubir = this.puedeSubirDocumentos(estado, userRole);

    const documentos: any[] = [];
    const agregarDocumento = (doc: any) => {
      documentos.push({
        ...doc,
        fechaCarga: fechaCarga.get(doc.id) || null,
        puedeSubir,
      });
    };

    const camposExpediente: CampoDocumento[] = [
      'fichaAdmisibilidad',
      'solicitudAsignacion',
      'cartaRemision',
      'memorando',
      'ordenPago',
    ];
    if (!tieneBeneficiarios || solicitud.sucesionIntestada) {
      camposExpediente.push('sucesionIntestada');
    }
    if (tipoCodigo === 'FALLECIMIENTO' || solicitud.actaDefuncion) {
      camposExpediente.push('actaDefuncion');
    }
    if (!tieneBeneficiarios && solicitud.declaracionJurada) {
      camposExpediente.push('declaracionJurada');
    }
    if ((solicitud as any).conCartaPoder || (solicitud as any).cartaPoder) {
      camposExpediente.push('cartaPoder');
    }

    for (const campo of camposExpediente) {
      agregarDocumento({
        id: `exp:${campo}`,
        grupo: 'Expediente',
        nombre: NOMBRES_DOCUMENTO[campo],
        campo,
        tipo: 'expediente',
        cargado: Boolean((solicitud as any)[campo]),
      });
    }

    for (const vinculo of vinculos) {
      const nombreBeneficiario = vinculo.beneficiario?.nombre || 'Beneficiario';
      agregarDocumento({
        id: `ben:${vinculo.beneficiarioId}:declaracionJurada`,
        grupo: 'Beneficiarios',
        nombre: `Declaración jurada · ${nombreBeneficiario}`,
        campo: 'declaracionJurada',
        tipo: 'declaracionJurada',
        beneficiarioId: vinculo.beneficiarioId,
        beneficiarioNombre: nombreBeneficiario,
        cargado: Boolean(vinculo.declaracionJurada),
        dniDeclarante: vinculo.declaracionJuradaDni || null,
      });
      const ordenIndividual = Boolean(vinculo.ordenPago);
      const ordenExpediente = Boolean(solicitud.ordenPago);
      agregarDocumento({
        id: `ben:${vinculo.beneficiarioId}:ordenPago`,
        grupo: 'Beneficiarios',
        nombre: `Orden de pago · ${nombreBeneficiario}`,
        campo: 'ordenPago',
        tipo: 'ordenPago',
        beneficiarioId: vinculo.beneficiarioId,
        beneficiarioNombre: nombreBeneficiario,
        cargado: ordenIndividual || ordenExpediente,
        origen: ordenIndividual ? 'beneficiario' : ordenExpediente ? 'expediente' : null,
      });
    }

    for (const deposito of solicitud.depositos || []) {
      const nombre = deposito.nombreBeneficiario || 'Beneficiario';
      agregarDocumento({
        id: `dep:${deposito.id}:comprobante`,
        grupo: 'Pagos',
        nombre: `Comprobante de depósito · ${nombre}`,
        campo: 'comprobante',
        tipo: 'comprobante',
        depositoId: deposito.id,
        beneficiarioNombre: nombre,
        monto: Number(deposito.monto),
        cargado: Boolean(deposito.comprobantePdf),
      });
    }

    const actividad = logs.map((log) => this.normalizarActividad(log, nombresUsuarios));

    const fechaRegistro =
      solicitud.fechaSolicitud?.toISOString() || solicitud.createdAt.toISOString();
    const fechaPagoEfectiva = this.resolverFechaPagoEfectiva(solicitud);
    const fechaPagoEfectivaIso = fechaPagoEfectiva ? fechaPagoEfectiva.toISOString() : null;
    if (!actividad.some((a) => a.tipo === 'registro')) {
      actividad.push({
        id: `registro:${id}`,
        fecha: fechaRegistro,
        usuario: (solicitud.registradoPor && nombresUsuarios.get(solicitud.registradoPor)) || 'Sistema',
        entidad: 'fam_registro',
        accion: 'CREATE',
        tipo: 'registro',
        titulo: 'Expediente registrado',
        detalle: solicitud.tipoBeneficio?.nombre || '',
      });
    }
    if (pagada && !actividad.some((a) => a.tipo === 'pago' && a.titulo === 'Pago registrado')) {
      actividad.push({
        id: `pago:${id}`,
        fecha: fechaPagoEfectivaIso,
        usuario: 'Sistema',
        entidad: 'fam_pago',
        accion: 'UPDATE',
        tipo: 'pago',
        titulo: 'Pago registrado',
        detalle: (solicitud.depositos || []).length
          ? `${solicitud.depositos.length} depósito(s)`
          : '',
      });
    }
    actividad.sort((a, b) => {
      const fa = a.fecha ? new Date(a.fecha).getTime() : 0;
      const fb = b.fecha ? new Date(b.fecha).getTime() : 0;
      return fb - fa;
    });

    const documentosCargados = documentos.filter((d) => d.cargado).length;
    const documentosPendientes = documentos.filter((d) => !d.cargado).length;
    const depositosCargados = (solicitud.depositos || []).length;

    const mapaDocumentosPorEtapa: Record<string, any[]> = {
      registro: documentos.filter(
        (d) =>
          ['fichaAdmisibilidad', 'solicitudAsignacion', 'actaDefuncion'].includes(d.campo) ||
          d.tipo === 'declaracionJurada',
      ),
      documentos: documentos.filter(
        (d) =>
          ['cartaRemision', 'memorando', 'cartaPoder', 'sucesionIntestada'].includes(d.campo) ||
          d.tipo === 'expediente',
      ),
      revision: documentos.filter(
        (d) =>
          ['cartaRemision', 'memorando', 'cartaPoder'].includes(d.campo) ||
          d.tipo === 'ordenPago',
      ),
      aprobado: documentos.filter((d) => d.tipo === 'ordenPago' || d.campo === 'ordenPago'),
      pagado: documentos.filter((d) => d.tipo === 'comprobante'),
    };

    const etapas: any[] = [
      {
        key: 'registro',
        nombre: 'Registro',
        estado: 'completado',
        fecha: fechaRegistro,
        detalle: solicitud.tipoBeneficio?.nombre || '',
        documentosAsociados: mapaDocumentosPorEtapa['registro'] || [],
      },
      {
        key: 'documentos',
        nombre: 'Documentos',
        estado: (documentacionCompleta || procesoFinalizado) ? 'completado' : 'pendiente',
        fecha: null,
        detalle: (documentacionCompleta || procesoFinalizado)
          ? `${documentosCargados} documento(s) cargado(s)`
          : solicitud.documentacionObservacion || 'Documentación pendiente',
        documentosAsociados: mapaDocumentosPorEtapa['documentos'] || [],
      },
      {
        key: 'revision',
        nombre: 'Revisión',
        estado: (aprobada || procesoFinalizado) ? 'completado' : 'pendiente',
        fecha: null,
        detalle:
          estado === 'RECHAZADA'
            ? 'Expediente rechazado'
            : (aprobada || procesoFinalizado)
              ? 'Documentación revisada y conforme'
              : documentacionCompleta
                ? 'Documentación lista para revisión'
                : 'Pendiente de completar documentos',
        documentosAsociados: mapaDocumentosPorEtapa['revision'] || [],
      },
      {
        key: 'aprobado',
        nombre: 'Aprobado',
        estado: (aprobada || procesoFinalizado) ? 'completado' : 'pendiente',
        fecha: null,
        detalle: (aprobada || procesoFinalizado) ? `Estado: ${estado}` : 'Pendiente de revisión',
        documentosAsociados: mapaDocumentosPorEtapa['aprobado'] || [],
      },
      {
        key: 'pagado',
        nombre: 'Pagado',
        estado: (pagada || procesoFinalizado) ? 'completado' : 'pendiente',
        fecha: fechaPagoEfectivaIso,
        detalle: (pagada || procesoFinalizado)
          ? 'Desembolso y entrega finalizados'
          : 'Pendiente de pago',
        documentosAsociados: mapaDocumentosPorEtapa['pagado'] || [],
      },
    ];

    // Construir lista estructurada y cronológica de transiciones de estado
    const transiciones: Array<{
      id: string;
      estadoAnterior: string | null;
      estadoNuevo: string;
      marcaTiempoExacta: string;
      fechaHoraFormateada: string;
      usuarioResponsable: string;
      usuarioId: string;
      observaciones: string | null;
      documentosAsociados: any[];
      accion: string;
    }> = [];

    const logsOrdenados = [...logs].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );

    for (const log of logsOrdenados) {
      const cambios = this.parseCambios(log);
      const userName = nombresUsuarios.get(String(log.userId ?? '')) || String(log.userId || 'Sistema');

      if (log.action === 'CREATE' && (log.entity === 'fam_registro' || log.entity === 'fam_solicitudes_beneficio')) {
        const est = cambios?.registro?.new?.estado || cambios?.estado?.new || solicitud.estado || 'PENDIENTE';
        transiciones.push({
          id: `trans:${log.id}`,
          estadoAnterior: null,
          estadoNuevo: est,
          marcaTiempoExacta: new Date(log.createdAt).toISOString(),
          fechaHoraFormateada: new Date(log.createdAt).toLocaleString('es-PE', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
          }),
          usuarioResponsable: userName,
          usuarioId: String(log.userId ?? 'Sistema'),
          observaciones: solicitud.observaciones || cambios?.registro?.new?.documentacionObservacion || 'Registro inicial del expediente',
          documentosAsociados: mapaDocumentosPorEtapa['registro'] || [],
          accion: 'CREACION',
        });
      } else if (cambios?.transicion) {
        const t = cambios.transicion;
        const estNuevo = t.new?.estadoNuevo || t.new?.estado || t.estadoNuevo || solicitud.estado;
        const estAnterior = t.old?.estado || t.estadoAnterior || null;
        const obs = t.new?.observaciones || t.observaciones || cambios.observaciones || null;
        const etapaClave = estNuevo === 'PAGADA' ? 'pagado' : estNuevo === 'APROBADA' ? 'aprobado' : estNuevo === 'EN_REVISION' ? 'revision' : 'registro';
        transiciones.push({
          id: `trans:${log.id}`,
          estadoAnterior: estAnterior,
          estadoNuevo: estNuevo,
          marcaTiempoExacta: t.new?.marcaTiempoExacta || new Date(log.createdAt).toISOString(),
          fechaHoraFormateada: new Date(log.createdAt).toLocaleString('es-PE', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
          }),
          usuarioResponsable: userName,
          usuarioId: String(log.userId ?? 'Sistema'),
          observaciones: obs,
          documentosAsociados: mapaDocumentosPorEtapa[etapaClave] || [],
          accion: 'CAMBIO_ESTADO',
        });
      } else if (cambios?.pago?.new?.estado === 'PAGADA') {
        transiciones.push({
          id: `trans:${log.id}`,
          estadoAnterior: cambios.pago.old?.estado || 'APROBADA',
          estadoNuevo: 'PAGADA',
          marcaTiempoExacta: new Date(log.createdAt).toISOString(),
          fechaHoraFormateada: new Date(log.createdAt).toLocaleString('es-PE', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
          }),
          usuarioResponsable: userName,
          usuarioId: String(log.userId ?? 'Sistema'),
          observaciones: cambios.pago.observaciones || 'Desembolso liquidado con depósitos bancarios',
          documentosAsociados: mapaDocumentosPorEtapa['pagado'] || [],
          accion: 'PAGO',
        });
      } else if (cambios?.registro?.old?.estado && cambios?.registro?.new?.estado && cambios.registro.old.estado !== cambios.registro.new.estado) {
        const estNuevo = cambios.registro.new.estado;
        const etapaClave = estNuevo === 'PAGADA' ? 'pagado' : estNuevo === 'APROBADA' ? 'aprobado' : estNuevo === 'EN_REVISION' ? 'revision' : 'registro';
        transiciones.push({
          id: `trans:${log.id}`,
          estadoAnterior: cambios.registro.old.estado,
          estadoNuevo: estNuevo,
          marcaTiempoExacta: new Date(log.createdAt).toISOString(),
          fechaHoraFormateada: new Date(log.createdAt).toLocaleString('es-PE', {
            day: '2-digit', month: '2-digit', year: 'numeric',
            hour: '2-digit', minute: '2-digit', second: '2-digit',
          }),
          usuarioResponsable: userName,
          usuarioId: String(log.userId ?? 'Sistema'),
          observaciones: cambios.registro.new.observaciones || cambios.observaciones || null,
          documentosAsociados: mapaDocumentosPorEtapa[etapaClave] || [],
          accion: 'CAMBIO_ESTADO',
        });
      }
    }

    // Si no hay transición inicial explícita, asegurar el registro inicial
    if (!transiciones.some((t) => t.accion === 'CREACION')) {
      const creadorNombre = (solicitud.registradoPor && nombresUsuarios.get(solicitud.registradoPor)) || 'Sistema';
      const fechaCreacion = solicitud.createdAt ? new Date(solicitud.createdAt) : new Date();
      transiciones.unshift({
        id: `trans:creacion:${id}`,
        estadoAnterior: null,
        estadoNuevo: 'PENDIENTE',
        marcaTiempoExacta: fechaCreacion.toISOString(),
        fechaHoraFormateada: fechaCreacion.toLocaleString('es-PE', {
          day: '2-digit', month: '2-digit', year: 'numeric',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
        }),
        usuarioResponsable: creadorNombre,
        usuarioId: solicitud.registradoPor || 'Sistema',
        observaciones: solicitud.observaciones || 'Ingreso y registro inicial del expediente en el FAM',
        documentosAsociados: mapaDocumentosPorEtapa['registro'] || [],
        accion: 'CREACION',
      });
    }

    // Asegurar que el estado actual figure si no hubo log intermedio
    const ultimoEstado = transiciones[transiciones.length - 1]?.estadoNuevo;
    if (ultimoEstado !== solicitud.estado) {
      const etapaClave = solicitud.estado === 'PAGADA' ? 'pagado' : solicitud.estado === 'APROBADA' ? 'aprobado' : solicitud.estado === 'EN_REVISION' ? 'revision' : 'registro';
      const fechaTrans = solicitud.fechaPago || solicitud.fechaResolucion || solicitud.updatedAt || new Date();
      transiciones.push({
        id: `trans:actual:${id}`,
        estadoAnterior: ultimoEstado || 'PENDIENTE',
        estadoNuevo: solicitud.estado,
        marcaTiempoExacta: new Date(fechaTrans).toISOString(),
        fechaHoraFormateada: new Date(fechaTrans).toLocaleString('es-PE', {
          day: '2-digit', month: '2-digit', year: 'numeric',
          hour: '2-digit', minute: '2-digit', second: '2-digit',
        }),
        usuarioResponsable: (solicitud.registradoPor && nombresUsuarios.get(solicitud.registradoPor)) || 'Sistema',
        usuarioId: solicitud.registradoPor || 'Sistema',
        observaciones: solicitud.observaciones || solicitud.documentacionObservacion || `Transición de estado a ${solicitud.estado}`,
        documentosAsociados: mapaDocumentosPorEtapa[etapaClave] || [],
        accion: 'CAMBIO_ESTADO',
      });
    }

    if (!pagada) {
      const siguiente = etapas.find((e) => e.estado === 'pendiente');
      if (siguiente) siguiente.estado = 'actual';
    }

    let siguientePaso: any;
    if (estado === 'RECHAZADA') {
      siguientePaso = {
        etapa: 'revision',
        titulo: 'Expediente rechazado',
        descripcion: 'El expediente fue rechazado. Revisa las observaciones registradas.',
        accion: null,
      };
    } else if (pagada || procesoFinalizado) {
      const tieneTrilogia = tieneOrdenPago && tieneMemorando && tieneCarta;
      siguientePaso = {
        etapa: 'pagado',
        titulo: tieneTrilogia && !depositosCargados ? 'Proceso finalizado' : 'Pago registrado',
        descripcion: tieneTrilogia
          ? 'El expediente cuenta con Orden de Pago, Memorando y Carta de Remisión registrados. El proceso de beneficio FAM ha finalizado con éxito.'
          : depositosCargados
            ? `Se registraron ${depositosCargados} depósito(s). Puedes consultar los comprobantes en la lista de documentos.`
            : 'El expediente figura como pagado. No hay depósitos registrados.',
        accion: null,
      };
    } else if (!documentacionCompleta) {
      const primerPendiente = documentos.find((d) => !d.cargado);
      siguientePaso = {
        etapa: 'documentos',
        titulo: primerPendiente ? 'Completar documentación' : 'Documentación cargada',
        descripcion: primerPendiente
          ? solicitud.documentacionObservacion ||
          'Carga los documentos pendientes para que el expediente pueda pasar a revisión.'
          : 'Todos los documentos disponibles están cargados. La documentación figura como incompleta; revisa la pestaña Documentos o solicita su validación.',
        accion:
          puedeSubir && primerPendiente
            ? {
              tipo: 'SUBIR',
              etiqueta: `Subir ${primerPendiente.nombre}`,
              documentoId: primerPendiente.id,
            }
            : null,
      };
    } else if (!aprobada) {
      siguientePaso = {
        etapa: 'revision',
        titulo: 'Revisar documentación',
        descripcion:
          'La documentación está marcada como completa. Verifica la información antes de aprobar el expediente.',
        accion: null,
      };
    } else {
      siguientePaso = {
        etapa: 'pagado',
        titulo: 'Registrar pago',
        descripcion: 'El expediente está aprobado y pendiente de pago.',
        accion: null,
      };
    }

    return {
      expediente: {
        id: solicitud.id,
        estado,
        tipoBeneficio: solicitud.tipoBeneficio?.nombre || '',
        tipoBeneficioCodigo: tipoCodigo,
        monto: Number(solicitud.monto),
        montoFinal: solicitud.montoFinal ? Number(solicitud.montoFinal) : null,
        fechaSolicitud: solicitud.fechaSolicitud?.toISOString() || null,
        fechaPago: fechaPagoEfectivaIso,
        expedienteNumero: solicitud.expedienteNumero || null,
        documentacionCompleta: Boolean(solicitud.documentacionCompleta),
        documentacionObservacion: solicitud.documentacionObservacion || null,
      },
      etapas,
      siguientePaso,
      documentos,
      beneficiarios: vinculos.map((vinculo) => ({
        id: vinculo.beneficiarioId,
        nombre: vinculo.beneficiario?.nombre || 'Beneficiario',
        dni: vinculo.beneficiario?.dni || null,
        parentesco: vinculo.beneficiario?.parentesco || null,
        porcentaje: Number(vinculo.porcentajeAsignado),
        tieneDeclaracionJurada: Boolean(vinculo.declaracionJurada),
        declaracionJuradaDni: vinculo.declaracionJuradaDni || null,
        tieneOrdenPago: Boolean(vinculo.ordenPago || solicitud.ordenPago),
      })),
      resumen: {
        documentosCargados,
        documentosPendientes,
        beneficiarios: vinculos.length,
        depositos: depositosCargados,
      },
      actividad,
      transiciones,
      permisos: { puedeSubirDocumentos: puedeSubir },
    };
  }

  async subirDocumentoHistorial(
    id: string,
    campo: string,
    contenido: string,
    userId: string,
    userRole?: string,
    ip?: string,
  ) {
    if (!CAMPOS_DOCUMENTO.includes(campo as CampoDocumento)) {
      throw new BadRequestException('Tipo de documento invalido');
    }
    const solicitud: any = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      select: {
        id: true,
        estado: true,
        fechaPago: true,
        ordenPago: true,
        memorando: true,
        cartaRemision: true,
        beneficiarios: { select: { beneficiarioId: true, ordenPago: true } },
        [campo]: true,
      } as any,
    });
    if (!solicitud) throw new NotFoundException('Solicitud de beneficio no encontrada');
    if (!this.puedeSubirDocumentos(solicitud.estado, userRole)) {
      throw new ForbiddenException(
        solicitud.estado === 'PAGADA'
          ? 'Solo el ADMINISTRADOR puede subir documentos de un expediente pagado'
          : 'No tiene permiso para subir documentos de este expediente',
      );
    }
    if (userRole === 'OPERADOR_FAM') {
      const DOCS_OPERADOR_FAM = ['fichaAdmisibilidad', 'solicitudAsignacion', 'cartaRemision', 'cartaPoder'];
      if (!DOCS_OPERADOR_FAM.includes(campo)) {
        throw new ForbiddenException(
          'El rol Operador FAM solo tiene autorización para cargar la Solicitud, Ficha de Admisibilidad y Carta.',
        );
      }
    }

    await this.prisma.famSolicitudBeneficio.update({
      where: { id },
      data: { [campo]: contenido } as any,
    });

    // Si se sube la orden de pago del expediente, sincronizar a los beneficiarios que no la tengan
    if (campo === 'ordenPago') {
      await this.prisma.famSolicitudBeneficiario.updateMany({
        where: { solicitudId: id, ordenPago: null },
        data: { ordenPago: contenido },
      });
    }

    // Verificar si ahora cuenta con Orden de Pago, Memorando y Carta de Remisión para finalizar el proceso
    const tieneOP = campo === 'ordenPago' || Boolean(solicitud.ordenPago) || Boolean(solicitud.beneficiarios?.some((b: any) => b.ordenPago));
    const tieneMemo = campo === 'memorando' || Boolean(solicitud.memorando);
    const tieneCarta = campo === 'cartaRemision' || Boolean(solicitud.cartaRemision);

    if (tieneOP && tieneMemo && tieneCarta && solicitud.estado !== 'PAGADA') {
      const fechaPagoFinal = solicitud.fechaPago || new Date();
      await this.prisma.famSolicitudBeneficio.update({
        where: { id },
        data: {
          estado: 'PAGADA',
          fechaPago: fechaPagoFinal,
          documentacionCompleta: true,
        },
      });

      await this.auditService.log({
        userId,
        action: 'UPDATE',
        entity: 'fam_registro',
        entityId: id,
        changes: {
          transicion: {
            old: { estado: solicitud.estado, estadoAnterior: solicitud.estado },
            new: {
              estado: 'PAGADA',
              estadoNuevo: 'PAGADA',
              marcaTiempoExacta: new Date().toISOString(),
              usuarioId: userId,
              observaciones: 'Proceso finalizado al registrar Orden de Pago, Memorando y Carta de Remisión.',
            },
          },
        },
        ipAddress: ip,
      });
    }

    const nombre = NOMBRES_DOCUMENTO[campo as CampoDocumento];
    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'fam_documento',
      entityId: `${id}:${campo}`,
      changes: {
        documento: {
          old: { cargado: Boolean((solicitud as any)[campo]) },
          new: { cargado: true, campo, nombre },
        },
      },
      ipAddress: ip,
    });

    return { solicitudId: id, campo, nombre, cargado: true };
  }

  async subirDocumentoBeneficiarioHistorial(
    id: string,
    beneficiarioId: string,
    tipo: string,
    dto: { contenido: string; declaracionJuradaDni?: string },
    userId: string,
    userRole?: string,
    ip?: string,
  ) {
    if (!TIPOS_DOCUMENTO_BENEFICIARIO.includes(tipo as TipoDocumentoBeneficiario)) {
      throw new BadRequestException('Tipo de documento de beneficiario invalido');
    }
    const vinculo = await this.prisma.famSolicitudBeneficiario.findUnique({
      where: { solicitudId_beneficiarioId: { solicitudId: id, beneficiarioId } },
      include: {
        beneficiario: { select: { nombre: true } },
        solicitud: { select: { estado: true } },
      },
    });
    if (!vinculo) throw new NotFoundException('Beneficiario no vinculado al expediente');
    if (!this.puedeSubirDocumentos(vinculo.solicitud.estado, userRole)) {
      throw new ForbiddenException(
        vinculo.solicitud.estado === 'PAGADA'
          ? 'Solo el ADMINISTRADOR puede subir documentos de un expediente pagado'
          : 'No tiene permiso para subir documentos de este expediente',
      );
    }

    const data: any = {};
    let dni: string | null = null;
    if (tipo === 'declaracionJurada') {
      dni = dto.declaracionJuradaDni?.trim() || vinculo.declaracionJuradaDni || null;
      if (!dni || !/^\d{8}$/.test(dni)) {
        throw new BadRequestException(
          'La Declaración Jurada requiere el DNI del declarante (8 dígitos)',
        );
      }
      data.declaracionJurada = dto.contenido;
      data.declaracionJuradaDni = dni;
    } else {
      data.ordenPago = dto.contenido;
    }

    await this.prisma.famSolicitudBeneficiario.update({
      where: { solicitudId_beneficiarioId: { solicitudId: id, beneficiarioId } },
      data,
    });

    if (tipo === 'ordenPago') {
      const sol = await this.prisma.famSolicitudBeneficio.findUnique({
        where: { id },
        select: {
          id: true,
          estado: true,
          fechaPago: true,
          ordenPago: true,
          memorando: true,
          cartaRemision: true,
        },
      });
      if (sol && !sol.ordenPago) {
        await this.prisma.famSolicitudBeneficio.update({
          where: { id },
          data: { ordenPago: dto.contenido },
        });
      }
      if (sol && sol.memorando && sol.cartaRemision && sol.estado !== 'PAGADA') {
        const fechaPagoFinal = sol.fechaPago || new Date();
        await this.prisma.famSolicitudBeneficio.update({
          where: { id },
          data: {
            estado: 'PAGADA',
            fechaPago: fechaPagoFinal,
            documentacionCompleta: true,
          },
        });

        await this.auditService.log({
          userId,
          action: 'UPDATE',
          entity: 'fam_registro',
          entityId: id,
          changes: {
            transicion: {
              old: { estado: sol.estado, estadoAnterior: sol.estado },
              new: {
                estado: 'PAGADA',
                estadoNuevo: 'PAGADA',
                marcaTiempoExacta: new Date().toISOString(),
                usuarioId: userId,
                observaciones: 'Proceso finalizado al registrar Orden de Pago de beneficiario, Memorando y Carta de Remisión.',
              },
            },
          },
          ipAddress: ip,
        });
      }
    }

    const nombre = tipo === 'declaracionJurada' ? 'Declaración jurada' : 'Orden de pago';
    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'fam_documento_beneficiario',
      entityId: `${id}:${beneficiarioId}:${tipo}`,
      changes: {
        documento: {
          old: {
            cargado:
              tipo === 'declaracionJurada'
                ? Boolean(vinculo.declaracionJurada)
                : Boolean(vinculo.ordenPago),
          },
          new: {
            cargado: true,
            campo: tipo,
            nombre,
            beneficiarioId,
            beneficiarioNombre: vinculo.beneficiario.nombre,
            ...(dni ? { declaracionJuradaDni: dni } : {}),
          },
        },
      },
      ipAddress: ip,
    });

    return { solicitudId: id, beneficiarioId, campo: tipo, nombre, cargado: true };
  }

  async subirComprobanteDepositoHistorial(
    id: string,
    depositoId: string,
    contenido: string,
    userId: string,
    userRole?: string,
    ip?: string,
  ) {
    if (userRole !== 'ADMINISTRADOR') {
      throw new ForbiddenException('Solo el ADMINISTRADOR puede subir comprobantes de depósito');
    }
    const deposito = await this.prisma.famDepositoBeneficiario.findFirst({
      where: { id: depositoId, solicitudId: id },
    });
    if (!deposito) throw new NotFoundException('Depósito no encontrado');

    await this.prisma.famDepositoBeneficiario.update({
      where: { id: depositoId },
      data: { comprobantePdf: contenido },
    });

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'fam_deposito',
      entityId: depositoId,
      changes: {
        comprobante: {
          old: { cargado: Boolean(deposito.comprobantePdf) },
          new: {
            cargado: true,
            beneficiarioNombre: deposito.nombreBeneficiario,
            monto: Number(deposito.monto),
          },
        },
      },
      ipAddress: ip,
    });

    return {
      solicitudId: id,
      depositoId,
      nombre: 'Comprobante de depósito',
      cargado: true,
    };
  }

  async actualizarBeneficiarios(
    id: string,
    dto: { beneficiarios: any[] },
    userId: string,
    userRole?: string,
    ip?: string,
  ) {
    const existing = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      include: {
        tipoBeneficio: true,
        vinculos: { include: { beneficiario: true } },
        depositos: true,
        sucesionIntestadaDetalle: { include: { herederos: true } },
      },
    });
    if (!existing) throw new NotFoundException('Solicitud de beneficio no encontrada');

    const pagada = existing.estado === 'PAGADA';
    if (pagada && userRole !== 'ADMINISTRADOR') {
      throw new ForbiddenException(
        'Solo el ADMINISTRADOR puede corregir documentos de un expediente pagado',
      );
    }

    const lista = dto.beneficiarios || [];
    const suma = this.redondearMonto(
      lista.reduce((acc, b) => acc + Number(b.porcentaje || 0), 0),
    );
    if (lista.length > 0 && suma > 100) {
      throw new BadRequestException('La suma de porcentajes no puede exceder el 100%');
    }
    this.validarDeclaracionesBeneficiarios(lista, false);

    const duplicados = new Set<string>();
    for (const b of lista) {
      if (b.id) {
        if (duplicados.has(b.id)) {
          throw new BadRequestException(`El beneficiario ${b.nombre || b.id} está repetido`);
        }
        duplicados.add(b.id);
      }
    }

    if (pagada && userRole !== 'ADMINISTRADOR') {
      const idsActuales = existing.vinculos.map((v) => v.beneficiarioId).sort();
      const idsNuevos = lista.filter((b) => b.id).map((b) => b.id).sort();
      if (idsActuales.length !== idsNuevos.length || idsActuales.some((v, i) => v !== idsNuevos[i])) {
        throw new BadRequestException(
          'Un expediente pagado no permite agregar ni quitar beneficiarios; solo corregir sus documentos',
        );
      }
      for (const b of lista) {
        const vinculo = existing.vinculos.find((v) => v.beneficiarioId === b.id);
        if (vinculo && Number(vinculo.porcentajeAsignado) !== Number(b.porcentaje)) {
          throw new BadRequestException(
            'Un expediente pagado no permite modificar los porcentajes de los beneficiarios',
          );
        }
      }
    }

    await this.prisma.$transaction(async (tx) => {
      for (const b of lista) {
        let beneficiarioId = b.id as string | undefined;
        if (beneficiarioId) {
          const beneficiario = await tx.famBeneficiario.findUnique({ where: { id: beneficiarioId } });
          if (!beneficiario || beneficiario.colegiadoId !== existing.colegiadoId) {
            throw new BadRequestException(`Beneficiario ${b.nombre} no pertenece al colegiado`);
          }
          await tx.famBeneficiario.update({
            where: { id: beneficiarioId },
            data: {
              ...(b.nombre !== undefined && { nombre: String(b.nombre).trim() }),
              ...(b.dni !== undefined && { dni: b.dni || null }),
              ...(b.parentesco !== undefined && { parentesco: b.parentesco }),
              ...(b.porcentaje !== undefined && { porcentaje: b.porcentaje }),
              ...(b.observaciones !== undefined && { observaciones: b.observaciones || null }),
            },
          });
          await tx.famSolicitudBeneficiario.update({
            where: { solicitudId_beneficiarioId: { solicitudId: id, beneficiarioId } },
            data: {
              ...(b.porcentaje !== undefined && { porcentajeAsignado: b.porcentaje }),
              ...(b.declaracionJurada !== undefined && {
                declaracionJurada: b.declaracionJurada || null,
              }),
              ...(b.declaracionJuradaDni !== undefined && {
                declaracionJuradaDni: b.declaracionJuradaDni?.trim() || null,
              }),
              ...(b.ordenPago !== undefined && {
                ordenPago: b.ordenPago || null,
              }),
            },
          });
        } else {
          if (pagada) {
            throw new BadRequestException(
              'Un expediente pagado no permite agregar beneficiarios',
            );
          }
          const nuevo = await tx.famBeneficiario.create({
            data: {
              colegiadoId: existing.colegiadoId,
              nombre: String(b.nombre || '').trim(),
              dni: b.dni || null,
              parentesco: b.parentesco || 'Otros',
              porcentaje: Number(b.porcentaje || 0),
              observaciones: b.observaciones || null,
              registradoPor: userId,
            },
          });
          beneficiarioId = nuevo.id;
          await tx.famSolicitudBeneficiario.create({
            data: {
              solicitudId: id,
              beneficiarioId,
              porcentajeAsignado: Number(b.porcentaje || 0),
              declaracionJurada: b.declaracionJurada || null,
              declaracionJuradaDni: b.declaracionJuradaDni?.trim() || null,
              ordenPago: b.ordenPago || null,
            },
          });
        }
      }

      if (!pagada) {
        const idsConservados = new Set(
          lista.filter((b) => b.id).map((b) => b.id as string),
        );
        const idsAEliminar = existing.vinculos
          .map((v) => v.beneficiarioId)
          .filter((beneficiarioId) => !idsConservados.has(beneficiarioId));
        if (idsAEliminar.length) {
          await tx.famSolicitudBeneficiario.deleteMany({
            where: { solicitudId: id, beneficiarioId: { in: idsAEliminar } },
          });
        }
      }

      if (existing.sucesionIntestadaDetalle) {
        const sucesionId = existing.sucesionIntestadaDetalle.id;
        await tx.famSucesionBeneficiario.deleteMany({
          where: { sucesionId },
        });

        const montoTotal = Number(existing.sucesionIntestadaDetalle.montoTotal || existing.monto || 0);

        for (let i = 0; i < lista.length; i++) {
          const b = lista[i];
          const pct = Number(b.porcentaje || 0);
          const montoIndiv = this.redondearMonto((pct / 100) * montoTotal);
          const partes = String(b.nombre || '').trim().split(/\s+/);
          const nombres = partes.slice(0, Math.max(1, partes.length - 2)).join(' ') || partes[0] || '';
          const apellidos = partes.length > 1 ? partes.slice(Math.max(1, partes.length - 2)).join(' ') : '-';

          await tx.famSucesionBeneficiario.create({
            data: {
              sucesionId,
              beneficiarioId: b.id || undefined,
              tipoDocumento: 'DNI',
              numeroDocumento: String(b.dni || '').trim() || `GEN-${Date.now()}-${i}`,
              nombres: nombres || b.nombre,
              apellidos: apellidos || '-',
              parentesco: b.parentesco || 'Otros',
              porcentaje: pct,
              monto: montoIndiv,
              declaracionJuradaPdf: b.declaracionJurada || null,
              ordenPagoPdf: b.ordenPago || null,
              orden: i + 1,
            },
          });
        }
      }

      // T9: Recalcular saldo pendiente si es beneficio de fallecimiento
      const esFallecimiento =
        existing.tipoBeneficio?.codigo === 'FALLECIMIENTO' ||
        (existing.tipoBeneficio?.nombre || '').toUpperCase().includes('FALLECIMIENTO') ||
        Boolean(existing.fechaDefuncion) ||
        Boolean(existing.actaDefuncion);

      if (esFallecimiento) {
        const montoMinimo = await this.obtenerMontoMinimoFallecimiento();
        const baseMonto = Number(existing.montoFinal ?? existing.monto ?? 0);
        const montoTotalAsignado = this.redondearMonto(
          lista.reduce((acc, b) => {
            const ind =
              b.monto !== undefined && b.monto !== null && !isNaN(Number(b.monto)) && Number(b.monto) > 0
                ? Number(b.monto)
                : (baseMonto * Number(b.porcentaje || 0)) / 100;
            return acc + ind;
          }, 0),
        );
        const calculoSaldo = this.calcularSaldoPendiente(montoTotalAsignado, montoMinimo);

        await tx.famSolicitudBeneficio.update({
          where: { id },
          data: {
            montoTotalAsignado: calculoSaldo.montoTotalAsignado,
            saldoPendiente: calculoSaldo.saldoPendiente,
            tieneSaldoPendiente: calculoSaldo.tieneSaldoPendiente,
          },
        });

        await this.registrarAuditoriaBeneficiarios({
          expedienteId: id,
          accion: 'AJUSTE',
          usuarioId: userId,
          montoFaltante: calculoSaldo.saldoPendiente,
          montoTotal: calculoSaldo.montoTotalAsignado,
          detalleJson: {
            motivo: 'Ajuste de beneficiarios',
            beneficiarios: lista.map((b) => ({
              id: b.id,
              nombre: b.nombre,
              porcentaje: b.porcentaje,
              monto: b.monto || ((baseMonto * (b.porcentaje || 0)) / 100),
            })),
          },
          ipAddress: ip,
          tx,
        });
      }
    });

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'fam_registro',
      entityId: id,
      changes: {
        beneficiarios: {
          old: existing.vinculos.map((v) => ({
            id: v.beneficiarioId,
            nombre: v.beneficiario.nombre,
            porcentaje: Number(v.porcentajeAsignado),
          })),
          new: lista.map((b) => ({
            id: b.id || null,
            nombre: b.nombre,
            porcentaje: b.porcentaje,
          })),
        },
      },
      ipAddress: ip,
    });

    return this.obtenerPorId(id);
  }

  /**
   * T10: Endpoint/servicio de regularización de saldo pendiente.
   * Permite registrar beneficiarios adicionales o ajustar montos/porcentajes hasta cubrir el mínimo normativo.
   * Recalcula, actualiza flag y saldo en BD, y registra la auditoría obligatoria.
   */
  async regularizarSaldo(
    id: string,
    dto: RegularizarSaldoDto,
    userId: string,
    userRole?: string,
    ip?: string,
  ) {
    const existing = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      include: {
        tipoBeneficio: true,
        vinculos: { include: { beneficiario: true } },
        depositos: true,
        sucesionIntestadaDetalle: { include: { herederos: true } },
      },
    });
    if (!existing) throw new NotFoundException('Solicitud de beneficio no encontrada');

    const montoMinimo = await this.obtenerMontoMinimoFallecimiento();
    const baseMonto = Number(existing.montoFinal ?? existing.monto ?? 0);

    await this.prisma.$transaction(async (tx) => {
      // 1. Si se envían beneficiarios a registrar o actualizar:
      if (dto.beneficiarios && dto.beneficiarios.length > 0) {
        for (const b of dto.beneficiarios) {
          if (b.id) {
            await tx.famBeneficiario.update({
              where: { id: b.id },
              data: {
                ...(b.nombre && { nombre: b.nombre.trim() }),
                ...(b.dni && { dni: b.dni.trim() }),
                ...(b.parentesco && { parentesco: b.parentesco }),
                ...(b.porcentaje !== undefined && { porcentaje: Number(b.porcentaje) }),
              },
            });
            await tx.famSolicitudBeneficiario.update({
              where: { solicitudId_beneficiarioId: { solicitudId: id, beneficiarioId: b.id } },
              data: {
                ...(b.porcentaje !== undefined && { porcentajeAsignado: Number(b.porcentaje) }),
                ...(b.declaracionJurada && { declaracionJurada: b.declaracionJurada }),
                ...(b.declaracionJuradaDni && { declaracionJuradaDni: b.declaracionJuradaDni.trim() }),
                ...(b.ordenPago && { ordenPago: b.ordenPago }),
              },
            });
          } else {
            const nuevo = await tx.famBeneficiario.create({
              data: {
                colegiadoId: existing.colegiadoId,
                nombre: b.nombre.trim(),
                dni: b.dni?.trim() || null,
                parentesco: b.parentesco || 'Otros',
                porcentaje: Number(b.porcentaje || 0),
                registradoPor: userId,
              },
            });
            await tx.famSolicitudBeneficiario.create({
              data: {
                solicitudId: id,
                beneficiarioId: nuevo.id,
                porcentajeAsignado: Number(b.porcentaje || 0),
                declaracionJurada: b.declaracionJurada || null,
                declaracionJuradaDni: b.declaracionJuradaDni?.trim() || null,
                ordenPago: b.ordenPago || null,
              },
            });
          }
        }
      }

      // 2. Obtener todos los vínculos actualizados
      const vinculosActuales = await tx.famSolicitudBeneficiario.findMany({
        where: { solicitudId: id },
        include: { beneficiario: true },
      });

      // Calcular nuevo monto total asignado
      let nuevoMontoTotal = 0;
      if (dto.beneficiarios && dto.beneficiarios.some((b) => b.monto !== undefined && b.monto > 0)) {
        nuevoMontoTotal = this.redondearMonto(
          dto.beneficiarios.reduce((sum, b) => {
            const m =
              b.monto !== undefined && b.monto > 0
                ? Number(b.monto)
                : (baseMonto * Number(b.porcentaje || 0)) / 100;
            return sum + m;
          }, 0),
        );
      } else {
        nuevoMontoTotal = this.redondearMonto(
          vinculosActuales.reduce(
            (sum, v) => sum + (baseMonto * Number(v.porcentajeAsignado || 0)) / 100,
            0,
          ),
        );
      }

      if (dto.montoAdicional && Number(dto.montoAdicional) > 0) {
        nuevoMontoTotal = this.redondearMonto(nuevoMontoTotal + Number(dto.montoAdicional));
      }

      const calculo = this.calcularSaldoPendiente(nuevoMontoTotal, montoMinimo);

      await tx.famSolicitudBeneficio.update({
        where: { id },
        data: {
          montoTotalAsignado: calculo.montoTotalAsignado,
          saldoPendiente: calculo.saldoPendiente,
          tieneSaldoPendiente: calculo.tieneSaldoPendiente,
          ...(dto.observaciones?.trim() && {
            observaciones: existing.observaciones
              ? `${existing.observaciones}\n[REGULARIZACION]: ${dto.observaciones.trim()}`
              : `[REGULARIZACION]: ${dto.observaciones.trim()}`,
          }),
        },
      });

      await this.registrarAuditoriaBeneficiarios({
        expedienteId: id,
        accion: 'REGULARIZACION',
        usuarioId: userId,
        montoFaltante: calculo.saldoPendiente,
        montoTotal: calculo.montoTotalAsignado,
        detalleJson: {
          motivo: dto.motivo || 'Regularización de saldo pendiente',
          observaciones: dto.observaciones || null,
          saldoAnterior: Number(existing.saldoPendiente || 0),
          saldoNuevo: calculo.saldoPendiente,
          regularizadoCompletamente: !calculo.tieneSaldoPendiente,
          beneficiariosAgregados: dto.beneficiarios?.length || 0,
        },
        ipAddress: ip,
        tx,
      });
    });

    return this.obtenerPorId(id);
  }

  async pagar(
    id: string,
    dto: { fechaPago?: string; formaPago?: string; banco?: string; depositos?: any[] },
    userId: string,
    ip?: string,
  ) {
    const existing = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      include: {
        tipoBeneficio: true,
        vinculos: { include: { beneficiario: true } },
        depositos: true,
        sucesionIntestadaDetalle: { include: { herederos: true } },
      },
    });
    if (!existing) throw new NotFoundException('Solicitud de beneficio no encontrada');
    if (existing.estado === 'PAGADA') {
      throw new ConflictException('El expediente ya fue pagado');
    }
    if (existing.depositos.length > 0) {
      throw new ConflictException('El expediente ya tiene depósitos registrados');
    }

    const vinculos = existing.vinculos;
    const suma = this.sumaPorcentajes(vinculos);
    if (vinculos.length > 0 && suma !== 100) {
      throw new BadRequestException(
        `No se puede pagar: los porcentajes asignados suman ${suma}% (deben sumar 100%)`,
      );
    }
    if (vinculos.length === 0) {
      if (!existing.sucesionIntestada) {
        throw new BadRequestException(
          'Sin beneficiarios registrados es obligatorio adjuntar la Sucesión Intestada para pagar',
        );
      }
      if (!existing.solicitanteNombre?.trim()) {
        throw new BadRequestException('Indique el solicitante de la Sucesión Intestada');
      }
    } else {
      this.validarDeclaracionesBeneficiarios(
        vinculos.map((v) => ({
          nombre: v.beneficiario.nombre,
          dni: v.beneficiario.dni || undefined,
          declaracionJurada: v.declaracionJurada || undefined,
          declaracionJuradaDni: v.declaracionJuradaDni || undefined,
        })),
        TIPOS_BOLSA.includes(existing.tipoBeneficio.codigo),
      );
    }

    const total = Number(existing.montoFinal ?? existing.monto);
    if (total <= 0) {
      throw new BadRequestException('El monto del expediente debe ser mayor a cero');
    }

    const cuentas = new Map<string, any>();
    for (const d of dto.depositos || []) {
      if (d.beneficiarioId) cuentas.set(String(d.beneficiarioId), d);
      if (d.dniBeneficiario) cuentas.set(String(d.dniBeneficiario), d);
    }

    const usaApoderado = Boolean((existing as any).conCartaPoder && (existing as any).apoderadoNombre);
    let items;
    if (vinculos.length > 0) {
      items = vinculos.map((v) => ({
        beneficiarioId: v.beneficiarioId,
        nombre: v.beneficiario.nombre,
        dni: v.beneficiario.dni || undefined,
        parentesco: v.beneficiario.parentesco || undefined,
        porcentaje: Number(v.porcentajeAsignado),
      }));
    } else if (existing.sucesionIntestadaDetalle?.herederos?.length) {
      items = existing.sucesionIntestadaDetalle.herederos.map((h) => ({
        beneficiarioId: h.beneficiarioId || undefined,
        nombre: `${h.nombres} ${h.apellidos}`.trim(),
        dni: h.numeroDocumento || undefined,
        parentesco: h.parentesco || undefined,
        porcentaje: Number(h.porcentaje),
      }));
    } else {
      items = [
        {
          beneficiarioId: undefined,
          nombre: (existing as any).poderOtorganteNombre || existing.solicitanteNombre || (usaApoderado ? (existing as any).apoderadoNombre : undefined) || undefined,
          dni: (existing as any).poderOtorganteDni || existing.solicitanteDni || (usaApoderado ? (existing as any).apoderadoDni : undefined) || undefined,
          parentesco: (existing as any).poderOtorganteParentesco || 'Titular',
          porcentaje: 100,
        },
      ];
    }

    const montos = this.construirMontosDeposito(total, items);
    const fechaPagoDto =
      dto.fechaPago ||
      (dto.depositos || []).find((d: any) => d?.fechaPago)?.fechaPago;
    const fechaPago = fechaPagoDto
      ? new Date(fechaPagoDto)
      : existing.ordenPagoFecha || existing.fechaPago || new Date();

    await this.prisma.$transaction(async (tx) => {
      let primerDepositoConPoder: any = null;
      let itemDePrimerPoder: any = null;
      for (const item of montos) {
        const cuenta = item.beneficiarioId
          ? cuentas.get(item.beneficiarioId) || (item.dni ? cuentas.get(item.dni) : null) || {}
          : (item.dni ? cuentas.get(item.dni) : null) || dto.depositos?.[0] || {};
        const fechaPagoDeposito = cuenta.fechaPago ? new Date(cuenta.fechaPago) : fechaPago;
        const depUsaPoder = Boolean(
          cuenta.conCartaPoder !== undefined
            ? cuenta.conCartaPoder
            : usaApoderado && (!(existing as any).poderOtorganteDni || (existing as any).poderOtorganteDni === item.dni || montos.length === 1),
        );
        const depApoderadoNombre = cuenta.apoderadoNombre?.trim() || (depUsaPoder ? (existing as any).apoderadoNombre : null) || null;
        const depApoderadoDni = cuenta.apoderadoDni?.trim() || (depUsaPoder ? (existing as any).apoderadoDni : null) || null;
        const depApoderadoParentesco = cuenta.apoderadoParentesco?.trim() || (depUsaPoder ? (existing as any).apoderadoParentesco : null) || null;
        const depPoderMotivo = cuenta.poderMotivo?.trim() || (depUsaPoder ? (existing as any).poderMotivo : null) || null;
        const depCartaPoderPdf = cuenta.cartaPoderPdf || (depUsaPoder ? (existing as any).cartaPoder : null) || null;

        if (depUsaPoder && depApoderadoNombre && !primerDepositoConPoder) {
          primerDepositoConPoder = {
            apoderadoNombre: depApoderadoNombre,
            apoderadoDni: depApoderadoDni,
            apoderadoParentesco: depApoderadoParentesco,
            poderMotivo: depPoderMotivo,
            cartaPoderPdf: depCartaPoderPdf,
            numeroCuenta: cuenta.numeroCuenta || null,
          };
          itemDePrimerPoder = item;
        }

        await tx.famDepositoBeneficiario.create({
          data: {
            solicitudId: id,
            beneficiarioId: item.beneficiarioId || null,
            nombreBeneficiario: item.nombre || null,
            dniBeneficiario: item.dni || null,
            porcentaje: item.porcentaje,
            monto: item.monto,
            banco: cuenta.banco || existing.banco || null,
            numeroCuenta: cuenta.numeroCuenta || (depUsaPoder ? (existing as any).poderChequeNumero : null) || null,
            cci: cuenta.cci || null,
            comprobantePdf: cuenta.comprobantePdf || null,
            fechaPago: fechaPagoDeposito,
            conCartaPoder: depUsaPoder && Boolean(depApoderadoNombre),
            apoderadoNombre: depUsaPoder ? depApoderadoNombre : null,
            apoderadoDni: depUsaPoder ? depApoderadoDni : null,
            apoderadoParentesco: depUsaPoder ? depApoderadoParentesco : null,
            poderMotivo: depUsaPoder ? depPoderMotivo : null,
            cartaPoderPdf: depUsaPoder ? depCartaPoderPdf : null,
            estado: 'PAGADO',
            registradoPor: userId,
          },
        });
      }
      const bancosUnicos = Array.from(
        new Set(
          (dto.depositos || [])
            .map((d: any) => (d.banco || '').trim())
            .filter(Boolean),
        ),
      );
      const bancoResumen = dto.banco?.trim() || existing.banco || (bancosUnicos.length > 0 ? bancosUnicos.join(', ') : null);
      const formaPagoResumen = dto.formaPago?.trim() || existing.formaPago || 'DEPOSITO';
      await tx.famSolicitudBeneficio.update({
        where: { id },
        data: {
          estado: 'PAGADA',
          fechaPago,
          formaPago: formaPagoResumen,
          ...(bancoResumen ? { banco: bancoResumen } : {}),
          ...(primerDepositoConPoder
            ? {
              conCartaPoder: true,
              apoderadoNombre: primerDepositoConPoder.apoderadoNombre,
              apoderadoDni: primerDepositoConPoder.apoderadoDni,
              apoderadoParentesco: primerDepositoConPoder.apoderadoParentesco,
              poderOtorganteNombre: (existing as any).poderOtorganteNombre || itemDePrimerPoder?.nombre || null,
              poderOtorganteDni: (existing as any).poderOtorganteDni || itemDePrimerPoder?.dni || null,
              poderOtorganteParentesco: (existing as any).poderOtorganteParentesco || (itemDePrimerPoder as any)?.parentesco || null,
              poderFecha: (existing as any).poderFecha || fechaPago,
              poderMotivo: primerDepositoConPoder.poderMotivo || (existing as any).poderMotivo || null,
              poderChequeNumero: primerDepositoConPoder.numeroCuenta || (existing as any).poderChequeNumero || null,
              ...(primerDepositoConPoder.cartaPoderPdf ? { cartaPoder: primerDepositoConPoder.cartaPoderPdf } : {}),
            }
            : {}),
        },
      });
    });

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'fam_registro',
      entityId: id,
      changes: {
        pago: {
          old: { estado: existing.estado, fechaPago: existing.fechaPago?.toISOString() || null },
          new: {
            estado: 'PAGADA',
            fechaPago: fechaPago.toISOString(),
            depositos: montos.map((m) => ({
              beneficiarioId: m.beneficiarioId || null,
              nombre: m.nombre || null,
              monto: m.monto,
            })),
          },
        },
      },
      ipAddress: ip,
    });

    return this.obtenerPorId(id);
  }

  async actualizarDeposito(
    id: string,
    depositoId: string,
    dto: {
      banco?: string;
      numeroCuenta?: string;
      cci?: string;
      comprobantePdf?: string;
      fechaPago?: string;
      conCartaPoder?: boolean;
      apoderadoNombre?: string;
      apoderadoDni?: string;
      apoderadoParentesco?: string;
      poderMotivo?: string;
      cartaPoderPdf?: string;
    },
    userId: string,
    userRole?: string,
    ip?: string,
  ) {
    if (userRole && userRole !== 'ADMINISTRADOR') {
      throw new ForbiddenException('Solo el ADMINISTRADOR puede corregir o eliminar depósitos');
    }
    const deposito = await this.prisma.famDepositoBeneficiario.findFirst({
      where: { id: depositoId, solicitudId: id },
    });
    if (!deposito) throw new NotFoundException('Depósito no encontrado');

    const usaPoder = dto.conCartaPoder !== undefined ? Boolean(dto.conCartaPoder) : Boolean((deposito as any).conCartaPoder);
    const data = {
      ...(dto.banco !== undefined && { banco: dto.banco || null }),
      ...(dto.numeroCuenta !== undefined && { numeroCuenta: dto.numeroCuenta || null }),
      ...(dto.cci !== undefined && { cci: dto.cci || null }),
      ...(dto.comprobantePdf !== undefined && { comprobantePdf: dto.comprobantePdf || null }),
      ...(dto.fechaPago !== undefined && {
        fechaPago: dto.fechaPago ? new Date(dto.fechaPago) : null,
      }),
      ...(dto.conCartaPoder !== undefined && { conCartaPoder: usaPoder }),
      ...(dto.apoderadoNombre !== undefined && { apoderadoNombre: usaPoder ? dto.apoderadoNombre?.trim() || null : null }),
      ...(dto.apoderadoDni !== undefined && { apoderadoDni: usaPoder ? dto.apoderadoDni?.trim() || null : null }),
      ...(dto.apoderadoParentesco !== undefined && { apoderadoParentesco: usaPoder ? dto.apoderadoParentesco?.trim() || null : null }),
      ...(dto.poderMotivo !== undefined && { poderMotivo: usaPoder ? dto.poderMotivo?.trim() || null : null }),
      ...(dto.cartaPoderPdf !== undefined && { cartaPoderPdf: usaPoder ? dto.cartaPoderPdf || null : null }),
    };

    const actualizado = await this.prisma.famDepositoBeneficiario.update({
      where: { id: depositoId },
      data,
    });

    const solicitudUpdate: Record<string, any> = {};
    if (dto.fechaPago !== undefined) {
      solicitudUpdate.fechaPago = dto.fechaPago ? new Date(dto.fechaPago) : null;
    }
    if (dto.conCartaPoder !== undefined || dto.apoderadoNombre !== undefined) {
      solicitudUpdate.conCartaPoder = usaPoder;
      solicitudUpdate.apoderadoNombre = usaPoder ? (actualizado as any).apoderadoNombre || null : null;
      solicitudUpdate.apoderadoDni = usaPoder ? (actualizado as any).apoderadoDni || null : null;
      solicitudUpdate.apoderadoParentesco = usaPoder ? (actualizado as any).apoderadoParentesco || null : null;
      solicitudUpdate.poderMotivo = usaPoder ? (actualizado as any).poderMotivo || null : null;
      if (usaPoder) {
        solicitudUpdate.poderOtorganteNombre = deposito.nombreBeneficiario || null;
        solicitudUpdate.poderOtorganteDni = deposito.dniBeneficiario || null;
        if (actualizado.numeroCuenta) {
          solicitudUpdate.poderChequeNumero = actualizado.numeroCuenta;
        }
        if (dto.cartaPoderPdf) {
          solicitudUpdate.cartaPoder = dto.cartaPoderPdf;
        }
      }
    }
    if (Object.keys(solicitudUpdate).length > 0) {
      await this.prisma.famSolicitudBeneficio.update({
        where: { id },
        data: solicitudUpdate,
      });
    }

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'fam_deposito',
      entityId: depositoId,
      changes: {
        deposito: {
          old: {
            banco: deposito.banco,
            numeroCuenta: deposito.numeroCuenta,
            cci: deposito.cci,
            tieneComprobante: Boolean(deposito.comprobantePdf),
            fechaPago: deposito.fechaPago?.toISOString() || null,
            conCartaPoder: Boolean((deposito as any).conCartaPoder),
            apoderadoNombre: (deposito as any).apoderadoNombre || null,
            apoderadoDni: (deposito as any).apoderadoDni || null,
          },
          new: {
            banco: actualizado.banco,
            numeroCuenta: actualizado.numeroCuenta,
            cci: actualizado.cci,
            tieneComprobante: Boolean(actualizado.comprobantePdf),
            fechaPago: actualizado.fechaPago?.toISOString() || null,
            conCartaPoder: Boolean((actualizado as any).conCartaPoder),
            apoderadoNombre: (actualizado as any).apoderadoNombre || null,
            apoderadoDni: (actualizado as any).apoderadoDni || null,
          },
        },
      },
      ipAddress: ip,
    });

    return {
      ...actualizado,
      monto: Number(actualizado.monto),
      porcentaje: Number(actualizado.porcentaje),
      comprobantePdf: undefined,
      tieneComprobante: Boolean(actualizado.comprobantePdf),
    };
  }

  async registrarCartaPoder(
    id: string,
    dto: RegistrarCartaPoderDto,
    userId: string,
    ip?: string,
  ) {
    const existing = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      include: {
        depositos: { orderBy: { createdAt: 'asc' } },
        vinculos: { include: { beneficiario: true } },
      },
    });
    if (!existing) throw new NotFoundException('Solicitud de beneficio no encontrada');

    const usaPoder = dto.conCartaPoder !== undefined ? Boolean(dto.conCartaPoder) : true;
    if (usaPoder) {
      if (!dto.apoderadoNombre?.trim()) {
        throw new BadRequestException('El nombre completo del apoderado (quien cobra con poder) es obligatorio');
      }
      if (!dto.apoderadoDni?.trim() || !/^\d{8}$/.test(dto.apoderadoDni.trim())) {
        throw new BadRequestException('El DNI del apoderado debe tener 8 dígitos');
      }
    }

    // Resolver otorgante (ej. Hijo beneficiario o Colegiado titular)
    let otorganteNombre = dto.poderOtorganteNombre?.trim() || (existing as any).poderOtorganteNombre || null;
    let otorganteDni = dto.poderOtorganteDni?.trim() || (existing as any).poderOtorganteDni || null;
    let otorganteParentesco = dto.poderOtorganteParentesco?.trim() || (existing as any).poderOtorganteParentesco || null;

    if (!otorganteNombre && dto.beneficiarioId) {
      const vinc = existing.vinculos.find((v) => v.beneficiarioId === dto.beneficiarioId);
      if (vinc) {
        otorganteNombre = vinc.beneficiario.nombre;
        otorganteDni = vinc.beneficiario.dni || null;
        otorganteParentesco = vinc.beneficiario.parentesco || null;
      }
    }
    if (!otorganteNombre && existing.vinculos.length === 1) {
      otorganteNombre = existing.vinculos[0].beneficiario.nombre;
      otorganteDni = existing.vinculos[0].beneficiario.dni || null;
      otorganteParentesco = existing.vinculos[0].beneficiario.parentesco || null;
    }

    const poderFecha = dto.poderFecha
      ? new Date(dto.poderFecha)
      : (existing as any).poderFecha || new Date();

    await this.prisma.$transaction(async (tx) => {
      await tx.famSolicitudBeneficio.update({
        where: { id },
        data: {
          conCartaPoder: usaPoder,
          apoderadoNombre: usaPoder ? dto.apoderadoNombre?.trim() || null : null,
          apoderadoDni: usaPoder ? dto.apoderadoDni?.trim() || null : null,
          apoderadoParentesco: usaPoder ? dto.apoderadoParentesco?.trim() || 'Apoderado' : null,
          poderOtorganteNombre: usaPoder ? otorganteNombre : null,
          poderOtorganteDni: usaPoder ? otorganteDni : null,
          poderOtorganteParentesco: usaPoder ? otorganteParentesco : null,
          poderFecha: usaPoder ? poderFecha : null,
          poderMotivo: usaPoder ? dto.poderMotivo?.trim() || null : null,
          poderChequeNumero: usaPoder ? dto.poderChequeNumero?.trim() || null : null,
          ...(dto.cartaPoder ? { cartaPoder: dto.cartaPoder } : {}),
          ...(dto.formaPago ? { formaPago: dto.formaPago.trim() } : {}),
          ...(dto.banco ? { banco: dto.banco.trim() } : {}),
        },
      });

      // Sincronizar con el depósito/cheque del beneficiario correspondiente
      let targetDeposito = existing.depositos.find((d) =>
        (dto.depositoId && d.id === dto.depositoId) ||
        (dto.beneficiarioId && d.beneficiarioId === dto.beneficiarioId) ||
        (otorganteDni && d.dniBeneficiario === otorganteDni),
      );
      if (!targetDeposito && existing.depositos.length === 1) {
        targetDeposito = existing.depositos[0];
      }

      if (targetDeposito) {
        await tx.famDepositoBeneficiario.update({
          where: { id: targetDeposito.id },
          data: {
            conCartaPoder: usaPoder,
            apoderadoNombre: usaPoder ? dto.apoderadoNombre?.trim() || null : null,
            apoderadoDni: usaPoder ? dto.apoderadoDni?.trim() || null : null,
            apoderadoParentesco: usaPoder ? dto.apoderadoParentesco?.trim() || 'Apoderado' : null,
            poderMotivo: usaPoder ? dto.poderMotivo?.trim() || null : null,
            ...(dto.cartaPoder ? { cartaPoderPdf: dto.cartaPoder } : {}),
            ...(dto.poderChequeNumero ? { numeroCuenta: dto.poderChequeNumero.trim() } : {}),
            ...(dto.banco ? { banco: dto.banco.trim() } : {}),
          },
        });
      }
    });

    await this.auditService.log({
      userId,
      action: 'UPDATE',
      entity: 'fam_carta_poder',
      entityId: id,
      changes: {
        cartaPoder: {
          old: {
            conCartaPoder: Boolean((existing as any).conCartaPoder),
            poderOtorganteNombre: (existing as any).poderOtorganteNombre || null,
            poderOtorganteDni: (existing as any).poderOtorganteDni || null,
            poderOtorganteParentesco: (existing as any).poderOtorganteParentesco || null,
            apoderadoNombre: (existing as any).apoderadoNombre || null,
            apoderadoDni: (existing as any).apoderadoDni || null,
            apoderadoParentesco: (existing as any).apoderadoParentesco || null,
            poderChequeNumero: (existing as any).poderChequeNumero || null,
            poderMotivo: (existing as any).poderMotivo || null,
          },
          new: {
            conCartaPoder: usaPoder,
            poderOtorganteNombre: usaPoder ? otorganteNombre : null,
            poderOtorganteDni: usaPoder ? otorganteDni : null,
            poderOtorganteParentesco: usaPoder ? otorganteParentesco : null,
            apoderadoNombre: usaPoder ? dto.apoderadoNombre?.trim() || null : null,
            apoderadoDni: usaPoder ? dto.apoderadoDni?.trim() || null : null,
            apoderadoParentesco: usaPoder ? dto.apoderadoParentesco?.trim() || 'Apoderado' : null,
            poderFecha: usaPoder ? poderFecha.toISOString() : null,
            poderChequeNumero: usaPoder ? dto.poderChequeNumero?.trim() || null : null,
            poderMotivo: usaPoder ? dto.poderMotivo?.trim() || null : null,
            tieneDocumento: Boolean(dto.cartaPoder || (existing as any).cartaPoder),
          },
        },
      },
      ipAddress: ip,
    });

    return this.obtenerPorId(id);
  }

  async obtenerExpedienteActivoResumen(colegiadoId: string, tipoBeneficioId?: string, tipoBeneficioConfigId?: string) {
    if (!colegiadoId) {
      throw new BadRequestException('colegiadoId es requerido');
    }

    let tipo: { id: string; codigo: string; nombre: string } | null = null;
    if (tipoBeneficioId) {
      tipo = await this.prisma.tipoBeneficio.findUnique({
        where: { id: tipoBeneficioId },
        select: { id: true, codigo: true, nombre: true },
      });
    } else if (tipoBeneficioConfigId) {
      const config = await this.prisma.tipoBeneficioConfig.findUnique({
        where: { id: Number(tipoBeneficioConfigId) },
        select: { nombre: true },
      });
      if (config) {
        const todos = await this.prisma.tipoBeneficio.findMany({
          where: { programa: 'FAM', activo: true },
          select: { id: true, codigo: true, nombre: true },
        });
        tipo = this.buscarTipoPorConfig(todos, config.nombre) || null;
      }
    }

    // 1. Verificar si el colegiado ya se encuentra registrado por fallecimiento
    const fallecimiento = await this.verificarColegiadoFallecido(colegiadoId);
    if (fallecimiento) {
      const reparto = this.construirEstadoReparto(fallecimiento);
      const esMismoFallecimientoIncompleto =
        tipo?.codigo === 'FALLECIMIENTO' && !reparto.completo && !reparto.pagada && fallecimiento.estado !== 'PAGADA';

      if (!esMismoFallecimientoIncompleto) {
        // Mapear beneficiarios del expediente previo
        const vinculos = (fallecimiento as any).vinculos || [];
        const beneficiariosPrevios: any[] = vinculos.map((v: any) => ({
          id: v.beneficiario?.id || String(v.beneficiarioId),
          nombre: v.beneficiario?.nombre || 'Beneficiario',
          dni: v.beneficiario?.dni || null,
          parentesco: v.beneficiario?.parentesco || 'Familiar',
          porcentajeAsignado: Number(v.porcentajeAsignado || v.beneficiario?.porcentaje || 0),
          monto: Number(v.monto || 0),
          origen: 'Expediente previo',
        }));

        const cleanId = String(colegiadoId).trim();
        const idSinPrefijo = cleanId.replace(/^C-/, '');
        const posiblesIds = [cleanId, idSinPrefijo, `C-${idSinPrefijo}`];

        try {
          const bensApp = await this.prisma.famBeneficiario.findMany({
            where: { colegiadoId: { in: posiblesIds }, activo: true },
          });
          const keysExistentes = new Set(
            beneficiariosPrevios.map((b: any) => `${(b.dni || '').trim()}|${(b.nombre || '').trim().toLowerCase()}`)
          );
          for (const b of bensApp) {
            const k = `${(b.dni || '').trim()}|${(b.nombre || '').trim().toLowerCase()}`;
            if (!keysExistentes.has(k)) {
              beneficiariosPrevios.push({
                id: b.id,
                nombre: b.nombre,
                dni: b.dni || null,
                parentesco: b.parentesco,
                porcentajeAsignado: Number(b.porcentaje || 0),
                monto: 0,
                origen: 'Registro FAM',
              });
              keysExistentes.add(k);
            }
          }
        } catch { }

        try {
          const bensLeg = await this.famService.getBeneficiariosByColegiado(colegiadoId);
          const keysExistentes = new Set(
            beneficiariosPrevios.map((b: any) => `${(b.dni || '').trim()}|${(b.nombre || '').trim().toLowerCase()}`)
          );
          for (const b of (bensLeg || []) as any[]) {
            const nom = b.NOMBRE_BENEFICIARIO || b.nombre || '';
            const dni = b.DNI || b.dni || '';
            const k = `${dni.trim()}|${nom.trim().toLowerCase()}`;
            if (!keysExistentes.has(k)) {
              beneficiariosPrevios.push({
                id: b.FAM_ID || b.id,
                nombre: nom,
                dni: dni || null,
                parentesco: b.PARENTESCO || b.parentesco || 'Familiar',
                porcentajeAsignado: Number(b.PORCENTAJE || b.porcentaje || 0),
                monto: 0,
                origen: 'Padrón Legado',
              });
              keysExistentes.add(k);
            }
          }
        } catch { }

        const depositosPrevios = ((fallecimiento as any).depositos || []).map((d: any) => ({
          id: d.id,
          nombreBeneficiario: d.nombreBeneficiario,
          dniBeneficiario: d.dniBeneficiario,
          porcentaje: Number(d.porcentaje || 0),
          monto: Number(d.monto || 0),
          banco: d.banco,
          numeroCuenta: d.numeroCuenta,
          cci: d.cci,
          fechaPago: d.fechaPago ? d.fechaPago.toISOString() : null,
        }));

        // Si el usuario está solicitando o consultando un beneficio EN VIDA (ej. Accidente Grave,
        // Enfermedad Terminal, COVID-19), NO bloquear devolviendo el expediente de Fallecimiento como activo.
        if (tipo && tipo.codigo !== 'FALLECIMIENTO') {
          const expVida = await this.obtenerExpedienteActivo(colegiadoId, tipo.codigo);
          if (expVida) {
            const repartoVida = this.construirEstadoReparto(expVida);
            return {
              id: expVida.id,
              expedienteNumero: expVida.expedienteNumero || null,
              estado: expVida.estado,
              tipoBeneficio: tipo,
              monto: Number(expVida.monto),
              montoFinal: expVida.montoFinal ? Number(expVida.montoFinal) : null,
              montoBase: await this.montoBaseTipo(tipo.codigo),
              ...repartoVida,
              beneficiarios: ((expVida as any).vinculos || []).map((v: any) => ({
                id: v.beneficiario?.id,
                nombre: v.beneficiario?.nombre,
                dni: v.beneficiario?.dni,
                parentesco: v.beneficiario?.parentesco,
                porcentajeAsignado: Number(v.porcentajeAsignado),
                monto: Number(v.monto),
              })),
              colegiadoFallecido: true,
              permiteRegistrarEnVida: true,
              mensajeFallecido: 'Colegiado registrado con fallecimiento en el sistema FAM. Se permite registrar beneficios en vida previos.',
              fallecimientoPrevio: {
                id: fallecimiento.id,
                expedienteNumero: fallecimiento.expedienteNumero || null,
                estado: fallecimiento.estado,
                tipoBeneficio: fallecimiento.tipoBeneficio,
                fechaDefuncion: fallecimiento.fechaDefuncion ? fallecimiento.fechaDefuncion.toISOString() : null,
                monto: Number(fallecimiento.monto),
              },
              beneficiariosFallecimiento: beneficiariosPrevios,
              depositosFallecimiento: depositosPrevios,
            };
          }

          // No tiene expediente de este tipo de beneficio en vida -> formulario completamente habilitado
          return {
            id: null,
            expedienteNumero: null,
            estado: null,
            tipoBeneficio: tipo,
            colegiadoFallecido: true,
            permiteRegistrar: true,
            permiteRegistrarEnVida: true,
            mensajeFallecido: 'Colegiado registrado con fallecimiento en el sistema FAM. Se permite registrar beneficios en vida previos.',
            fallecimientoPrevio: {
              id: fallecimiento.id,
              expedienteNumero: fallecimiento.expedienteNumero || null,
              estado: fallecimiento.estado,
              tipoBeneficio: fallecimiento.tipoBeneficio,
              fechaDefuncion: fallecimiento.fechaDefuncion ? fallecimiento.fechaDefuncion.toISOString() : null,
              monto: Number(fallecimiento.monto),
            },
            beneficiarios: beneficiariosPrevios,
            depositos: depositosPrevios,
          };
        }

        return {
          id: fallecimiento.id,
          expedienteNumero: fallecimiento.expedienteNumero || null,
          estado: fallecimiento.estado,
          tipoBeneficio: fallecimiento.tipoBeneficio,
          fechaDefuncion: fallecimiento.fechaDefuncion ? fallecimiento.fechaDefuncion.toISOString() : null,
          causaFallecimiento: fallecimiento.causaFallecimiento || null,
          fechaSolicitud: fallecimiento.fechaSolicitud ? fallecimiento.fechaSolicitud.toISOString() : null,
          monto: Number(fallecimiento.monto),
          solicitanteNombre: fallecimiento.solicitanteNombre || null,
          solicitanteDni: fallecimiento.solicitanteDni || null,
          colegiadoFallecido: true,
          bloqueadoPorFallecimiento: false,
          permiteRegistrar: true,
          permiteRegistrarEnVida: false,
          mensajeFallecido: 'Colegiado registrado con fallecimiento en el sistema FAM. Cuenta con expediente previo.',
          porcentajeAsignado: reparto.porcentajeAsignado,
          completo: reparto.completo,
          beneficiarios: beneficiariosPrevios,
          depositos: depositosPrevios,
        };
      }
    }

    // Si no tiene expediente de fallecimiento, verificar si en el padrón figura con estado FALLECIDO
    try {
      const colPadron = await this.famService.getColegiadoById(colegiadoId);
      if (colPadron && String(colPadron.ESTADO).toUpperCase().includes('FALLEC')) {
        const bensLeg = await this.famService.getBeneficiariosByColegiado(colegiadoId);
        const beneficiariosPadron = (bensLeg || []).map((b: any) => ({
          id: b.FAM_ID || b.id,
          nombre: b.NOMBRE_BENEFICIARIO || b.nombre,
          dni: b.DNI || b.dni || null,
          parentesco: b.PARENTESCO || b.parentesco || 'Familiar',
          porcentajeAsignado: Number(b.PORCENTAJE || b.porcentaje || 0),
          monto: 0,
          origen: b.ORIGEN || 'Padrón Legado',
        }));

        if (tipo && tipo.codigo !== 'FALLECIMIENTO') {
          const expVida = await this.obtenerExpedienteActivo(colegiadoId, tipo.codigo);
          if (expVida) {
            const repartoVida = this.construirEstadoReparto(expVida);
            return {
              id: expVida.id,
              expedienteNumero: expVida.expedienteNumero || null,
              estado: expVida.estado,
              tipoBeneficio: tipo,
              monto: Number(expVida.monto),
              montoFinal: expVida.montoFinal ? Number(expVida.montoFinal) : null,
              montoBase: await this.montoBaseTipo(tipo.codigo),
              ...repartoVida,
              beneficiarios: ((expVida as any).vinculos || []).map((v: any) => ({
                id: v.beneficiario?.id,
                nombre: v.beneficiario?.nombre,
                dni: v.beneficiario?.dni,
                parentesco: v.beneficiario?.parentesco,
                porcentajeAsignado: Number(v.porcentajeAsignado),
                monto: Number(v.monto),
              })),
              colegiadoFallecido: true,
              permiteRegistrarEnVida: true,
              mensajeFallecido: 'El colegiado figura con estado FALLECIDO en el padrón institucional. Se permite registrar beneficios en vida previos.',
            };
          }

          return {
            id: null,
            expedienteNumero: null,
            estado: 'FALLECIDO',
            tipoBeneficio: tipo,
            colegiadoFallecido: true,
            bloqueadoPorFallecimiento: false,
            permiteRegistrar: true,
            permiteRegistrarEnVida: true,
            mensajeFallecido: 'El colegiado figura con estado FALLECIDO en el padrón institucional. Se permite registrar beneficios en vida previos.',
            porcentajeAsignado: 0,
            completo: false,
            beneficiarios: beneficiariosPadron,
            depositos: [],
          };
        }

        return {
          id: null,
          expedienteNumero: null,
          estado: 'FALLECIDO',
          tipoBeneficio: null,
          fechaDefuncion: null,
          causaFallecimiento: null,
          colegiadoFallecido: true,
          bloqueadoPorFallecimiento: false,
          permiteRegistrar: true,
          permiteRegistrarEnVida: true,
          mensajeFallecido: 'El colegiado figura con estado FALLECIDO en el padrón institucional.',
          porcentajeAsignado: 0,
          completo: false,
          beneficiarios: beneficiariosPadron,
          depositos: [],
        };
      }
    } catch { }

    if (!tipoBeneficioId && !tipoBeneficioConfigId) {
      return null;
    }

    if (!tipo) throw new NotFoundException('Tipo de beneficio no encontrado');

    const expediente = await this.obtenerExpedienteActivo(colegiadoId, tipo.codigo);
    if (!expediente) return null;

    return {
      id: expediente.id,
      estado: expediente.estado,
      tipoBeneficio: tipo,
      monto: Number(expediente.monto),
      montoFinal: expediente.montoFinal ? Number(expediente.montoFinal) : null,
      montoBase: await this.montoBaseTipo(tipo.codigo),
      ...this.construirEstadoReparto(expediente),
      beneficiarios: expediente.vinculos.map((v: any) => ({
        id: v.beneficiario.id,
        nombre: v.beneficiario.nombre,
        dni: v.beneficiario.dni,
        parentesco: v.beneficiario.parentesco,
        porcentajeAsignado: Number(v.porcentajeAsignado),
        tieneDeclaracionJurada: Boolean(v.declaracionJurada),
        declaracionJuradaDni: v.declaracionJuradaDni || null,
        tieneOrdenPago:
          Boolean(v.ordenPago) || Boolean(expediente.ordenPago),
      })),
    };
  }

  async actualizar(id: string, dto: ActualizarFamSolicitudDto, userRole?: string, userId?: string, ip?: string) {
    const existing = await this.prisma.famSolicitudBeneficio.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Solicitud de beneficio no encontrada');
    }

    if (userRole === 'OPERADOR_FAM') {
      const allowedKeys = [
        'fichaAdmisibilidad',
        'solicitudAsignacion',
        'cartaRemision',
        'cartaPoder',
        'cartaNumero',
        'cartaFecha',
        'expedienteNumero',
      ];
      const forbiddenKeys = Object.keys(dto).filter(
        (k) => (dto as any)[k] !== undefined && !allowedKeys.includes(k),
      );
      if (forbiddenKeys.length > 0) {
        throw new ForbiddenException(
          `El rol Operador FAM solo tiene autorización para cargar la Solicitud, Ficha de Admisibilidad y Carta. No puede modificar: ${forbiddenKeys.join(', ')}`,
        );
      }
    }

    this.validarDocumentacion({
      ...(dto as any),
      declaracionJuradaDni: dto.declaracionJuradaDni ?? existing.declaracionJuradaDni ?? undefined,
    });

    // Si cambia tipoBeneficio, resolver nuevo tipo
    let nuevoTipoBeneficioId = existing.tipoBeneficioId;
    if (dto.tipoBeneficioConfigId) {
      const configTipo = await this.prisma.tipoBeneficioConfig.findUnique({
        where: { id: dto.tipoBeneficioConfigId },
      });
      if (configTipo) {
        const todosTipos = await this.prisma.tipoBeneficio.findMany({
          where: { programa: 'FAM', activo: true },
        });
        let tipoEncontrado = this.buscarTipoPorConfig(todosTipos, configTipo.nombre);
        if (!tipoEncontrado) {
          tipoEncontrado = await this.prisma.tipoBeneficio.create({
            data: {
              id: `TB-FAM-${Date.now()}`,
              codigo: this.normalizarCodigoTipo(configTipo.nombre)
                || configTipo.nombre.toUpperCase().replace(/\s+/g, '_').replace(/-/g, '_'),
              nombre: configTipo.nombre,
              descripcion: configTipo.descripcion || `Tipo operacional FAM para ${configTipo.nombre}`,
              programa: 'FAM',
              activo: true,
            },
          });
        }
        nuevoTipoBeneficioId = tipoEncontrado.id;
      }
    } else if (dto.tipoBeneficioId) {
      nuevoTipoBeneficioId = dto.tipoBeneficioId;
    }

    // Recalcular descuentoCovid y montoFinal si se cambia tipo o monto
    let descuentoCovid = Number(existing.descuentoCovid || 0);
    let montoFinal = dto.monto !== undefined ? dto.monto : Number(existing.monto);
    if (dto.descuentoCovid !== undefined && userRole === 'ADMINISTRADOR') {
      descuentoCovid = dto.descuentoCovid;
      montoFinal = Math.max(0, montoFinal - descuentoCovid);
    }

    // Verificar si el nuevo tipo requiere descuento COVID
    const nuevoTipo = await this.prisma.tipoBeneficio.findUnique({ where: { id: nuevoTipoBeneficioId } });
    if (nuevoTipo?.codigo === 'ENF_TERMINAL' && dto.descuentoCovid === undefined) {
      const covidTotal = await this.calcularCovidTotal(existing.colegiadoId);
      if (covidTotal > 0) {
        descuentoCovid = covidTotal;
        montoFinal = Math.max(0, montoFinal - descuentoCovid);
      }
    }

    const dataUpdate: any = {
      ...(dto.monto !== undefined && { monto: dto.monto }),
      ...(dto.estado !== undefined && { estado: dto.estado }),
      ...(dto.fechaSolicitud !== undefined && { fechaSolicitud: dto.fechaSolicitud ? new Date(dto.fechaSolicitud) : null }),
      ...(dto.fechaPago !== undefined && { fechaPago: dto.fechaPago ? new Date(dto.fechaPago) : null }),
      ...(dto.documentacionCompleta !== undefined && { documentacionCompleta: dto.documentacionCompleta }),
      ...(dto.documentacionObservacion !== undefined && { documentacionObservacion: dto.documentacionObservacion }),
      ...(dto.modalidadBeneficio !== undefined && { modalidadBeneficio: dto.modalidadBeneficio }),
      ...(dto.descuentoCovid !== undefined && { descuentoCovid, montoFinal }),
      ...this.construirSolicitanteData(dto as any),
      ...(dto.observaciones !== undefined && { observaciones: dto.observaciones }),
      ...CAMPOS_DOCUMENTO.reduce((acc, campo: CampoDocumento) => {
        if ((dto as any)[campo] !== undefined) acc[campo] = (dto as any)[campo];
        return acc;
      }, {} as Record<string, string>),
      ...(dto.declaracionJuradaDni !== undefined && {
        declaracionJuradaDni: dto.declaracionJuradaDni?.trim() || null,
      }),
      ...this.construirDatosEspeciales(dto as any, true),
      ...(dto.cartaNumero !== undefined && { cartaNumero: dto.cartaNumero }),
      ...(dto.expedienteNumero !== undefined && { expedienteNumero: dto.expedienteNumero }),
      ...(dto.cartaFecha !== undefined && { cartaFecha: dto.cartaFecha ? new Date(dto.cartaFecha) : null }),
      ...(dto.memorandoNumero !== undefined && { memorandoNumero: dto.memorandoNumero }),
      ...(dto.memorandoFecha !== undefined && { memorandoFecha: dto.memorandoFecha ? new Date(dto.memorandoFecha) : null }),
      ...(dto.formaPago !== undefined && { formaPago: dto.formaPago }),
      ...(dto.banco !== undefined && { banco: dto.banco }),
      ...(dto.numeroCuenta !== undefined && { numeroCuenta: dto.numeroCuenta ? dto.numeroCuenta.trim() : null }),
      ...(dto.cci !== undefined && { cci: dto.cci ? dto.cci.trim() : null }),
      ...(dto.ordenPagoFecha !== undefined && { ordenPagoFecha: dto.ordenPagoFecha ? new Date(dto.ordenPagoFecha) : null }),
    };

    // Al cambiar la documentación a completa, activar automáticamente el paso 4 (PAGADA)
    if (dto.documentacionCompleta === true) {
      dataUpdate.documentacionCompleta = true;
      if (!dto.documentacionObservacion?.trim()) {
        dataUpdate.documentacionObservacion = null;
      }
      if (dto.estado !== 'RECHAZADA') {
        dataUpdate.estado = 'PAGADA';
        if (!dataUpdate.fechaPago && !existing.fechaPago) {
          dataUpdate.fechaPago = dto.ordenPagoFecha ? new Date(dto.ordenPagoFecha) : new Date();
        }
      }
    }

    if (dto.monto !== undefined && nuevoTipo?.codigo === 'FALLECIMIENTO') {
      const minNorm = await this.obtenerMontoMinimoFallecimiento();
      const calc = this.calcularSaldoPendiente(Number(dto.monto), minNorm);
      dataUpdate.montoTotalAsignado = Number(dto.monto);
      dataUpdate.saldoPendiente = calc.saldoPendiente;
      dataUpdate.tieneSaldoPendiente = calc.tieneSaldoPendiente;
    }

    if (
      (dataUpdate.estado === 'PAGADA' || dto.estado === 'PAGADA') &&
      existing.estado !== 'PAGADA' &&
      nuevoTipo &&
      TIPOS_BOLSA.includes(nuevoTipo.codigo)
    ) {
      const depositos = await this.prisma.famDepositoBeneficiario.count({
        where: { solicitudId: id },
      });
      if (depositos === 0) {
        if (dto.documentacionCompleta === true) {
          // Generar automáticamente los depósitos por beneficiario para activar el Paso 4 (PAGADA)
          const vinculos = typeof this.prisma.famSolicitudBeneficiario?.findMany === 'function'
            ? await this.prisma.famSolicitudBeneficiario.findMany({
                where: { solicitudId: id },
                include: { beneficiario: true },
              })
            : [];
          const totalMonto = Number(montoFinal);
          const fPago = dataUpdate.fechaPago || existing.fechaPago || new Date();
          if (vinculos.length > 0) {
            for (const v of vinculos) {
              const pct = Number(v.porcentajeAsignado || 100);
              const montoBenef = Math.round(((totalMonto * pct) / 100) * 100) / 100;
              await this.prisma.famDepositoBeneficiario.create({
                data: {
                  solicitudId: id,
                  beneficiarioId: v.beneficiarioId,
                  nombreBeneficiario: v.beneficiario?.nombre || existing.solicitanteNombre || 'Beneficiario',
                  dniBeneficiario: v.beneficiario?.dni || existing.solicitanteDni || null,
                  porcentaje: pct,
                  monto: montoBenef,
                  banco: dto.banco || existing.banco || null,
                  numeroCuenta: dto.numeroCuenta || existing.numeroCuenta || null,
                  cci: dto.cci || existing.cci || null,
                  fechaPago: fPago,
                  estado: 'PAGADO',
                  registradoPor: userId || 'Sistema',
                },
              });
            }
          } else {
            await this.prisma.famDepositoBeneficiario.create({
              data: {
                solicitudId: id,
                beneficiarioId: null,
                nombreBeneficiario: existing.solicitanteNombre || 'Colegiado Titular',
                dniBeneficiario: existing.solicitanteDni || null,
                porcentaje: 100,
                monto: totalMonto,
                banco: dto.banco || existing.banco || null,
                numeroCuenta: dto.numeroCuenta || existing.numeroCuenta || null,
                cci: dto.cci || existing.cci || null,
                fechaPago: fPago,
                estado: 'PAGADO',
                registradoPor: userId || 'Sistema',
              },
            });
          }
        } else {
          throw new BadRequestException(
            'Para marcar el expediente como PAGADA use la acción "Registrar pago", que genera un depósito por beneficiario.',
          );
        }
      }
    }

    if (nuevoTipoBeneficioId && nuevoTipoBeneficioId !== existing.tipoBeneficioId) {
      dataUpdate.tipoBeneficio = { connect: { id: nuevoTipoBeneficioId } };
    }

    const fechaDepositoSync =
      dto.fechaPago !== undefined
        ? dto.fechaPago
          ? new Date(dto.fechaPago)
          : null
        : dataUpdate.fechaPago !== undefined
          ? dataUpdate.fechaPago
          : dto.ordenPagoFecha !== undefined && dto.ordenPagoFecha
            ? new Date(dto.ordenPagoFecha)
            : undefined;

    if (
      dto.ordenPagoFecha !== undefined &&
      dto.ordenPagoFecha &&
      dto.fechaPago === undefined &&
      (!existing.fechaPago || this.esMismoDiaRegistro(existing.fechaPago, existing.createdAt))
    ) {
      dataUpdate.fechaPago = new Date(dto.ordenPagoFecha);
    }

    const updated = await this.prisma.famSolicitudBeneficio.update({
      where: { id },
      data: dataUpdate,
      include: { tipoBeneficio: true },
    });

    if (fechaDepositoSync !== undefined && typeof this.prisma.famDepositoBeneficiario?.updateMany === 'function') {
      await this.prisma.famDepositoBeneficiario.updateMany({
        where: { solicitudId: id },
        data: { fechaPago: fechaDepositoSync },
      });
    }

    // Registrar auditoría detallada de la transición o modificación
    const nuevoEstadoAudit = updated.estado;
    const cambioEstado = nuevoEstadoAudit !== existing.estado;
    await this.auditService.log({
      userId: userId || 'Sistema',
      action: 'UPDATE',
      entity: 'fam_registro',
      entityId: id,
      changes: {
        registro: {
          old: {
            estado: existing.estado,
            monto: Number(existing.monto),
            observaciones: existing.observaciones,
            documentacionCompleta: existing.documentacionCompleta,
            documentacionObservacion: existing.documentacionObservacion,
          },
          new: {
            estado: updated.estado,
            monto: Number(updated.monto),
            observaciones: updated.observaciones,
            documentacionCompleta: updated.documentacionCompleta,
            documentacionObservacion: updated.documentacionObservacion,
          },
        },
        ...(cambioEstado
          ? {
              transicion: {
                old: {
                  estado: existing.estado,
                  estadoAnterior: existing.estado,
                },
                new: {
                  estado: updated.estado,
                  estadoNuevo: updated.estado,
                  marcaTiempoExacta: new Date().toISOString(),
                  usuarioId: userId || 'Sistema',
                  observaciones: dto.observaciones || dto.documentacionObservacion || (dto.documentacionCompleta ? 'Documentación completa - Paso 4 PAGADA activado' : null) || updated.observaciones || null,
                },
              },
            }
          : {}),
      },
      ipAddress: ip,
    });

    return updated;
  }

  async eliminar(id: string, userId: string, ip?: string) {
    const existing = await this.prisma.famSolicitudBeneficio.findUnique({
      where: { id },
      include: {
        tipoBeneficio: true,
        vinculos: { include: { beneficiario: true } },
        depositos: true,
        sucesionIntestadaDetalle: { include: { herederos: true } },
      },
    });
    if (!existing) {
      throw new NotFoundException('Solicitud de beneficio no encontrada');
    }

    // Snapshot completo antes de eliminar (para audit log). No se guardan PDFs,
    // solo la existencia de cada documento para evitar duplicar archivos en auditoría.
    const snapshot = {
      id: existing.id,
      colegiadoId: existing.colegiadoId,
      tipoBeneficioId: existing.tipoBeneficioId,
      tipoBeneficioNombre: existing.tipoBeneficio?.nombre || '',
      tipoBeneficioCodigo: existing.tipoBeneficio?.codigo || '',
      monto: Number(existing.monto),
      estado: existing.estado,
      fechaSolicitud: existing.fechaSolicitud?.toISOString(),
      fechaPago: existing.fechaPago?.toISOString(),
      expedienteNumero: existing.expedienteNumero,
      cartaNumero: existing.cartaNumero,
      memorandoNumero: existing.memorandoNumero,
      modalidadBeneficio: existing.modalidadBeneficio,
      descuentoCovid: Number(existing.descuentoCovid || 0),
      montoFinal: existing.montoFinal ? Number(existing.montoFinal) : null,
      registradoPor: existing.registradoPor,
      documentos: Object.fromEntries(
        CAMPOS_DOCUMENTO.map((campo) => [campo, Boolean((existing as any)[campo])]),
      ),
      beneficiarios: existing.vinculos.map((vinculo) => ({
        beneficiarioId: vinculo.beneficiarioId,
        nombre: vinculo.beneficiario?.nombre || '',
        dni: vinculo.beneficiario?.dni || null,
        porcentaje: Number(vinculo.porcentajeAsignado),
        tieneDeclaracionJurada: Boolean(vinculo.declaracionJurada),
        tieneOrdenPago: Boolean(vinculo.ordenPago),
      })),
      depositos: existing.depositos.map((deposito) => ({
        id: deposito.id,
        beneficiarioId: deposito.beneficiarioId,
        nombreBeneficiario: deposito.nombreBeneficiario,
        monto: Number(deposito.monto),
        estado: deposito.estado,
        tieneComprobante: Boolean(deposito.comprobantePdf),
      })),
    };

    // Eliminar en transacción. Se borran explícitamente depósitos y vínculos
    // (documentos individuales) antes del expediente, sin depender del cascade.
    await this.prisma.$transaction(async (tx) => {
      await tx.famDepositoBeneficiario.deleteMany({ where: { solicitudId: id } });
      await tx.famSolicitudBeneficiario.deleteMany({ where: { solicitudId: id } });
      await tx.famSolicitudBeneficio.delete({ where: { id } });
    });

    // Audit log
    await this.auditService.log({
      userId,
      action: 'DELETE',
      entity: 'fam_registro',
      entityId: id,
      changes: {
        registro: {
          old: snapshot,
          new: null,
        },
      },
      ipAddress: ip,
    });

    return { message: 'Solicitud eliminada exitosamente', eliminado: snapshot };
  }

  async listarTiposBeneficio() {
    return this.prisma.tipoBeneficio.findMany({
      where: { programa: 'FAM', activo: true },
      orderBy: { nombre: 'asc' },
      select: { id: true, codigo: true, nombre: true },
    });
  }

  async obtenerMontos() {
    const configs = await this.prisma.famConfiguracion.findMany({
      where: { activo: true },
    });

    const montos: Record<string, number> = {};
    for (const config of configs) {
      if (config.clave.startsWith('FAM_MONTO_')) {
        montos[config.clave] = parseFloat(config.valor);
      }
    }

    return montos;
  }

  async bulkDeleteAllRegistros(adminUserId: string) {
    // El guard ya validó que es SUPER_ADMINISTRADOR, pero hacemos defensa en profundidad
    if (!adminUserId) {
      throw new BadRequestException('Identificación de administrador requerida');
    }

    // 1. Contar registros antes de eliminar para el audit log
    const totalRegistros = await this.prisma.famSolicitudBeneficio.count();

    // 2. Eliminar TODOS los registros en una transacción
    // Esto causará cascade a: fam_solicitud_beneficiario, y beneficiarios que ya no sean referenciados
    await this.prisma.famSolicitudBeneficio.deleteMany({});

    // 3. Registrar en audit_logs la operación masiva (excepción a la regla de inmutabilidad)
    // SUPER_ADMINISTRADOR puede operar sobre la tabla IMMUTABLE
    await this.auditService.log({
      userId: adminUserId,
      action: 'DELETE',
      entity: 'fam_registro',
      entityId: '0',
      ipAddress: 'SUPER_ADMIN_BULK_DELETE',
    });

    return {
      message: `Se eliminaron ${totalRegistros} registros FAM permanentemente`,
      total_eliminados: totalRegistros,
    };
  }
}
