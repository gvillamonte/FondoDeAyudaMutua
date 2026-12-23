import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { extractClientIp } from '../common/utils/client-ip.util';
import { DistintivoService } from './distintivo.service';
import { DistintivoReporteService } from './distintivo-reporte.service';
import {
  ActualizarBiometriaEntregaDto,
  ActualizarConfigSedeDto,
  ActualizarDatosTerceroEntregaDto,
  ActualizarFechaEntregaDto,
  ActualizarNumeroPadronEntregaDto,
  ActualizarNumeroValeEntregaDto,
  ActualizarTicketUsuarioDto,
  AnularEntregaDistintivoDto,
  CambiarEstadoTicketAdminDto,
  CrearFirmaRemotaDto,
  GuardarFirmaPublicaDto,
  HabilitarExcepcionValidacionDto,
  HabilitarRegularizacionTerceroDto,
  ListarReporteDistintivoQueryDto,
  ReenviarNotificacionDistintivoDto,
  RegistrarEntregaDistintivoDto,
  RegistrarPreregistroTerceroPublicoDto,
  RegistrarTicketsUsuarioDto,
  RegistrarWhatsappValidacionDto,
  RegularizarEntregaTerceroDto,
  SolicitarCodigoTerceroDto,
  SolicitarEnlaceTerceroPublicoDto,
  SubirDocumentosTerceroPublicoDto,
  ValidarColegiadoDistintivoDto,
  VerificarCodigoTerceroDto,
} from './dto/distintivo.dto';

// Todos los roles operativos EXCEPTO DIRECTORIO
export const ROLES_DISTINTIVO = [
  'ADMINISTRADOR',
  'SUPER_ADMINISTRADOR',
  'ALMACENERO',
  'MESA_PARTES',
  'OPERADOR_FAM',
  'SUPERVISOR_FAM',
  'CAJERO',
  'TESORERIA',
  'AUDITOR',
  'SOPORTE_TI',
  'OPERADOR_PAGOS',
];

const ROLES_ANULACION_DISTINTIVO = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'SUPERVISOR_FAM'];

@ApiTags('Distintivo Institucional')
@Controller('distintivo')
export class DistintivoController {
  constructor(
    private readonly distintivoService: DistintivoService,
    private readonly reporteService: DistintivoReporteService,
  ) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  // =========================================================================
  // ENDPOINTS PÚBLICOS DE FIRMA REMOTA (TOKEN ÚNICO + RATE LIMIT)
  // =========================================================================

  @Get('firma-publica/:token')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Consultar datos del enlace de firma remota del colegiado (Público por token único)' })
  async obtenerFirmaPublica(@Param('token') token: string) {
    const data = await this.distintivoService.obtenerFirmaPublicaPorToken(token);
    return this.ok(data);
  }

  @Post('firma-publica/:token')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Registrar firma manuscrita remota del colegiado (token de un solo uso)' })
  async registrarFirmaPublica(
    @Param('token') token: string,
    @Body() dto: GuardarFirmaPublicaDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.registrarFirmaPublicaPorToken(
      token,
      dto,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('deuda-pdf/:validacionId')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Descargar/ver PDF institucional con detalle de deuda hasta noviembre (enlace público firmado)' })
  async descargarDeudaPdfPublico(
    @Param('validacionId', ParseIntPipe) validacionId: number,
    @Query('token') token: string,
    @Res() res: Response,
  ) {
    const datos = await this.distintivoService.obtenerDatosDeudaPdfPorToken(validacionId, token);
    const buffer = await this.reporteService.generarPdfDetalleDeuda(datos);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="detalle-deuda-cip-${datos.cip}.pdf"`);
    res.send(buffer);
  }

  @Get('publico/verificar/:codigo')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Plataforma pública: verificar entrega o autorización a tercero por código' })
  async verificarPublicoPorCodigo(@Param('codigo') codigo: string) {
    const data = await this.distintivoService.consultarVerificacionPublicaPorCodigo(codigo);
    return this.ok(data);
  }

  @Get('publico/verificar/:codigo/documento/:tipo')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Plataforma pública: ver/descargar Carta Poder o copias de DNI asociadas al código' })
  async descargarDocumentoPublicoPorCodigo(
    @Param('codigo') codigo: string,
    @Param('tipo') tipo: 'carta-poder' | 'dni-colegiado' | 'dni-tercero',
    @Res() res: Response,
  ) {
    const doc = await this.distintivoService.obtenerDocumentoTerceroPublico(codigo, tipo);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${doc.fileName.replace(/"/g, '')}"`);
    res.send(doc.buffer);
  }

  @Post('publico/verificar/:codigo/documentos')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 25, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Plataforma pública: subir Carta Poder y copias de DNI desde el enlace enviado' })
  async subirDocumentosPublicoPorCodigo(
    @Param('codigo') codigo: string,
    @Body() dto: SubirDocumentosTerceroPublicoDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.subirDocumentosTerceroPublico(
      codigo,
      dto,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('publico/tercero/buscar-dni/:dni')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Plataforma pública: buscar nombre de tercero por DNI (BD local + API gratuita RENIEC)' })
  async buscarDniTerceroPublico(@Param('dni') dni: string) {
    const data = await this.distintivoService.buscarPersonaPorDniParaTercero(dni);
    return this.ok({
      encontrado: data.encontrado,
      fuente: data.fuente,
      dni: data.dni,
      nombreCompleto: data.nombreCompleto,
      requiereTokenExterno: data.requiereTokenExterno,
    });
  }

  @Post('publico/tercero/buscar-colegiado')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Plataforma pública: buscar y validar colegiado por CIP y DNI sin validación de correo' })
  async buscarColegiadoPreregistroPublico(
    @Body() dto: SolicitarEnlaceTerceroPublicoDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.buscarColegiadoPreregistroPublico(
      dto,
      req.headers?.origin,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post('publico/tercero/solicitar-enlace')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Plataforma pública: solicitar enlace por correo para pre-registrar Carta Poder a tercero' })
  async solicitarEnlacePreregistroTercero(
    @Body() dto: SolicitarEnlaceTerceroPublicoDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.solicitarEnlacePreregistroTercero(
      dto,
      req.headers?.origin,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('publico/tercero/validar-enlace')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Plataforma pública: validar token de enlace de pre-registro de Carta Poder' })
  async validarEnlacePreregistroTercero(@Query('token') token: string) {
    const data = await this.distintivoService.validarEnlacePreregistroTercero(token);
    return this.ok(data);
  }

  @Post('publico/tercero/registrar')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Plataforma pública: registrar autorización a tercero con garantía y 3 documentos' })
  async registrarPreregistroTerceroPublico(
    @Body() dto: RegistrarPreregistroTerceroPublicoDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.registrarPreregistroTerceroPublico(
      dto,
      req.headers?.origin,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  // =========================================================================
  // ENDPOINTS PROTEGIDOS (JWT + RBAC: TODOS MENOS DIRECTORIO)
  // =========================================================================

  @Get('catalogos')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Obtener campaña activa, usuarios operadores, capítulos y condiciones' })
  async listarCatalogos() {
    const data = await this.distintivoService.listarCatalogos();
    return this.ok(data);
  }

  @Get('configuracion-sedes')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Listar configuración de huellero y firma digital por sede/local' })
  async listarConfiguracionSedes() {
    const data = await this.distintivoService.listarConfiguracionSedes();
    return this.ok(data);
  }

  @Patch('configuracion-sedes/:localId')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Activar o desactivar huellero SecuGen y firma digital para una sede' })
  async actualizarConfiguracionSede(
    @Param('localId', ParseIntPipe) localId: number,
    @Body() dto: ActualizarConfigSedeDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarConfiguracionSede(
      localId,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post('validar')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Buscar colegiado por DNI o CIP y validar elegibilidad completa para Distintivo' })
  async buscarYValidar(@Body() dto: ValidarColegiadoDistintivoDto, @Req() req: any) {
    const data = await this.distintivoService.buscarYValidarColegiado(
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
      req.headers?.origin || req.headers?.referer,
    );
    return this.ok(data);
  }

  @Post('validaciones/:validacionId/habilitar-excepcion')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Solo Administrador: habilitar excepcionalmente entrega a colegiado con restricción (ej. descuento por planilla)' })
  async habilitarExcepcionValidacion(
    @Param('validacionId', ParseIntPipe) validacionId: number,
    @Body() dto: HabilitarExcepcionValidacionDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.habilitarExcepcionValidacion(
      validacionId,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post('validaciones/whatsapp')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar envío rápido por WhatsApp Web del detalle de validación/restricción' })
  async registrarWhatsappValidacion(@Body() dto: RegistrarWhatsappValidacionDto, @Req() req: any) {
    const data = await this.distintivoService.registrarEnvioWhatsappValidacion(
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
      req.headers?.origin || req.headers?.referer,
    );
    return this.ok(data);
  }

  @Post('tercero/generar-enlace-whatsapp')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generar enlace instantáneo para subir 3 documentos de tercero y enviarlo por WhatsApp' })
  async generarEnlaceWhatsappTercero(@Body() dto: RegistrarWhatsappValidacionDto, @Req() req: any) {
    const data = await this.distintivoService.generarEnlaceWhatsappTerceroInstantaneo(
      dto,
      req.user?.sub,
      req.headers?.origin || req.headers?.referer,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post('tercero/solicitar-codigo')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Generar y enviar código OTP de autorización al colegiado para entrega a tercero con Carta Poder' })
  async solicitarCodigoTercero(@Body() dto: SolicitarCodigoTerceroDto, @Req() req: any) {
    const data = await this.distintivoService.solicitarAutorizacionTercero(
      dto,
      req.user?.sub,
      req.headers?.origin || req.headers?.referer,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post('tercero/verificar-codigo')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Validar código OTP de autorización para habilitar entrega a tercero' })
  async verificarCodigoTercero(@Body() dto: VerificarCodigoTerceroDto, @Req() req: any) {
    const data = await this.distintivoService.verificarCodigoAutorizacionTercero(
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('validaciones/:validacionId/tercero-previo')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Consultar si el colegiado ya completó el pre-registro de tercero por enlace (para sincronización automática en ventanilla)' })
  async obtenerTerceroPrevioPorValidacion(
    @Param('validacionId', ParseIntPipe) validacionId: number,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.obtenerTerceroPrevioPorValidacion(
      validacionId,
      req.headers?.origin,
    );
    return this.ok(data);
  }

  @Get('tercero/buscar-dni/:dni')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Buscar persona por DNI (primero en BD local y luego en API gratuita RENIEC) para registro de tercero' })
  async buscarDniParaTercero(@Param('dni') dni: string) {
    const data = await this.distintivoService.buscarPersonaPorDniParaTercero(dni);
    return this.ok(data);
  }

  @Get('tercero/:autorizacionId/estado')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Consultar estado y documentos subidos en una autorización de entrega a tercero' })
  async obtenerEstadoAutorizacionTercero(@Param('autorizacionId', ParseIntPipe) autorizacionId: number) {
    const data = await this.distintivoService.obtenerEstadoAutorizacionTercero(autorizacionId);
    return this.ok(data);
  }

  @Delete('tercero/:autorizacionId/documentos')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Eliminar todos los documentos de tercero y cancelar autorización previa (cuando recoge el titular)' })
  async eliminarDocumentosTercero(
    @Param('autorizacionId', ParseIntPipe) autorizacionId: number,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.eliminarAutorizacionTercero(
      autorizacionId,
      req.user?.userId,
      extractClientIp(req),
    );
    return this.ok(data);
  }

  @Get('entregas/:id/documento/:tipo')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Descargar/ver documento adjunto (Carta Poder o DNI) de una entrega a tercero' })
  async descargarDocumentoEntregaInterno(
    @Param('id', ParseIntPipe) id: number,
    @Param('tipo') tipo: 'carta-poder' | 'dni-colegiado' | 'dni-tercero',
    @Res() res: Response,
  ) {
    const doc = await this.distintivoService.obtenerDocumentoTerceroInterno(id, tipo);
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${doc.fileName.replace(/"/g, '')}"`);
    res.send(doc.buffer);
  }

  @Post('firmas')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Generar enlace único de firma remota para enviar al colegiado por WhatsApp Web' })
  async crearFirmaRemota(@Body() dto: CrearFirmaRemotaDto, @Req() req: any) {
    const data = await this.distintivoService.crearSesionFirmaRemota(
      dto,
      req.user?.sub,
      req.headers?.origin,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('firmas/:id/estado')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Consultar estado en vivo de una sesión de firma remota' })
  async consultarEstadoFirma(@Param('id', ParseIntPipe) id: number) {
    const data = await this.distintivoService.consultarEstadoFirmaRemota(id);
    return this.ok(data);
  }

  @Get('control-locales')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Obtener control consolidado de entregas, transferencias recibidas y stock disponible por Local' })
  async obtenerControlPorLocal(@Req() req: any) {
    const data = await this.distintivoService.obtenerControlPorLocal(req.user?.userId);
    return this.ok(data);
  }

  @Get('reporte')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Listar reporte detallado de entregas de distintivo con filtros, miniaturas y totales' })
  async obtenerReporte(@Query() query: ListarReporteDistintivoQueryDto, @Req() req: any) {
    const data = await this.distintivoService.obtenerReporteEntregas(query, {
      incluirImagenes: true,
      userId: req.user?.userId,
    });
    return this.ok(data);
  }

  @Get('reporte/exportar-csv')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Exportar reporte de entregas de distintivo en formato CSV (UTF-8)' })
  async exportarCsv(
    @Query() query: ListarReporteDistintivoQueryDto,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const buffer = await this.reporteService.exportarCsv(query, req.user?.userId);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="reporte-distintivo-${fecha}.csv"`);
    res.send(buffer);
  }

  @Get('reporte/exportar-excel')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Exportar reporte de entregas en Excel (.xlsx) con miniaturas de huella digital y firma' })
  async exportarExcel(
    @Query() query: ListarReporteDistintivoQueryDto,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const buffer = await this.reporteService.exportarExcel(query, req.user?.userId);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="reporte-distintivo-${fecha}.xlsx"`);
    res.send(buffer);
  }

  @Get('reporte/exportar-pdf')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Exportar reporte de entregas en PDF (A4 horizontal) con miniaturas de huella digital y firma' })
  async exportarPdf(
    @Query() query: ListarReporteDistintivoQueryDto,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const buffer = await this.reporteService.exportarPdf(query, req.user?.userId);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="reporte-distintivo-${fecha}.pdf"`);
    res.send(buffer);
  }

  @Get('reporte/por-usuario')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Cuadro estadístico de entregas por usuario (repartidos, modalidades y totales)' })
  async obtenerReportePorUsuario(@Query() query: ListarReporteDistintivoQueryDto, @Req() req: any) {
    const data = await this.distintivoService.obtenerResumenPorUsuario(query, req.user?.userId);
    return { success: true, data };
  }

  @Get('reporte/distribucion-diaria')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Cuadro estadístico comparativo de distribución diaria por producto y modalidad' })
  async obtenerDistribucionDiaria(@Query() query: ListarReporteDistintivoQueryDto, @Req() req: any) {
    const data = await this.distintivoService.obtenerDistribucionDiaria(query, req.user?.userId);
    return { success: true, data };
  }

  @Get('reporte/por-usuario/exportar-pdf')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Exportar cuadro estadístico por usuario en PDF con firma, huella y nombre completo' })
  async exportarReportePorUsuarioPdf(
    @Query() query: ListarReporteDistintivoQueryDto,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const buffer = await this.reporteService.exportarResumenUsuariosPdf(query, req.user?.userId);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="cuadro-estadistico-usuarios-${fecha}.pdf"`);
    res.send(buffer);
  }

  @Get('reporte/mi-cierre-pdf')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Exportar acta de cierre individual por usuario (detalle de entregas + días trabajados + firma/huella)' })
  async exportarCierreUsuarioPdf(
    @Query() query: ListarReporteDistintivoQueryDto,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const uid = req.user?.userId ?? req.user?.id ?? req.user?.sub;
    const buffer = await this.reporteService.exportarCierreUsuarioPdf(
      query,
      uid !== undefined && uid !== null ? String(uid) : undefined,
    );
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="cierre-entregas-usuario-${fecha}.pdf"`);
    res.send(buffer);
  }

  @Post('entregas')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar entrega de distintivo con huella SecuGen, firma remota, envío de correo y enlace WhatsApp' })
  async registrarEntrega(@Body() dto: RegistrarEntregaDistintivoDto, @Req() req: any) {
    const data = await this.distintivoService.registrarEntrega(
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('entregas/validar-vale')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Validar si un N° de Vale / Ticket se encuentra disponible (no repetido)' })
  async validarVale(@Query('numeroVale') numeroVale?: string) {
    const data = await this.distintivoService.validarNumeroValeDisponible(numeroVale || '');
    return this.ok(data);
  }

  @Get('entregas/validar-padron')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Validar si un N° de Padrón se encuentra disponible (independiente por local/sede)' })
  async validarPadron(
    @Query('numeroPadron') numeroPadron?: string,
    @Query('localId') localId?: string,
    @Req() req?: any,
  ) {
    const locNum = localId ? Number(localId) : undefined;
    const data = await this.distintivoService.validarNumeroPadronDisponible(
      numeroPadron || '',
      Number.isFinite(locNum) && (locNum as number) > 0 ? locNum : undefined,
      req?.user?.sub,
    );
    return this.ok(data);
  }

  @Get('mis-tickets')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Listar los tickets asignados al usuario autenticado y el siguiente disponible' })
  async listarMisTickets(
    @Query('estado') estado?: 'TODOS' | 'DISPONIBLE' | 'USADO',
    @Req() req?: any,
  ) {
    const data = await this.distintivoService.listarMisTickets(req?.user?.sub, estado);
    return this.ok(data);
  }

  @Post('mis-tickets/validar')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Validar antes de registrar si los tickets ingresados ya están registrados o en uso' })
  async validarMisTickets(@Body() dto: RegistrarTicketsUsuarioDto) {
    const data = await this.distintivoService.validarMisTicketsDisponibles(dto);
    return this.ok(data);
  }

  @Post('mis-tickets')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar tickets propios del usuario (por rango o individuales)' })
  async registrarMisTickets(@Body() dto: RegistrarTicketsUsuarioDto, @Req() req: any) {
    const data = await this.distintivoService.registrarMisTickets(
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('mis-tickets/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Editar un ticket no utilizado (solo Administrador / Super Administrador)' })
  async actualizarMiTicket(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarTicketUsuarioDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarMiTicket(
      id,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Delete('mis-tickets/lote/:loteUid')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Eliminar un rango o ticket unitario si ningún ticket del rango fue utilizado' })
  async eliminarMiLoteTickets(@Param('loteUid') loteUid: string, @Req() req: any) {
    const data = await this.distintivoService.eliminarMiLoteTickets(
      loteUid,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Delete('mis-tickets/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Eliminar un ticket propio no utilizado (DISPONIBLE)' })
  async eliminarMiTicket(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    const data = await this.distintivoService.eliminarMiTicket(
      id,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('admin/tickets')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Listar tickets de todos los usuarios para administración (solo Administrador)' })
  async listarTicketsAdmin(
    @Query('usuarioId') usuarioId?: string,
    @Query('estado') estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
  ) {
    const uidNum = usuarioId ? Number(usuarioId) : undefined;
    const data = await this.distintivoService.listarTicketsAdmin(
      Number.isFinite(uidNum) && (uidNum as number) > 0 ? uidNum : undefined,
      estado,
    );
    return this.ok(data);
  }

  @Get('admin/tickets/exportar-csv')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Exportar reporte detallado de tickets en CSV (solo Administrador)' })
  async exportarTicketsAdminCsv(
    @Query('usuarioId') usuarioId?: string,
    @Query('estado') estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
    @Query('q') q?: string,
    @Res() res?: Response,
  ) {
    const uidNum = usuarioId ? Number(usuarioId) : undefined;
    const buffer = await this.reporteService.exportarTicketsAdminCsv(
      Number.isFinite(uidNum) && (uidNum as number) > 0 ? uidNum : undefined,
      estado,
      q,
    );
    const fecha = new Date().toISOString().slice(0, 10);
    res!.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res!.setHeader('Content-Disposition', `attachment; filename="reporte-tickets-${fecha}.csv"`);
    res!.send(buffer);
  }

  @Get('admin/tickets/exportar-excel')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Exportar reporte detallado de tickets en Excel (solo Administrador)' })
  async exportarTicketsAdminExcel(
    @Query('usuarioId') usuarioId?: string,
    @Query('estado') estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
    @Query('q') q?: string,
    @Res() res?: Response,
  ) {
    const uidNum = usuarioId ? Number(usuarioId) : undefined;
    const buffer = await this.reporteService.exportarTicketsAdminExcel(
      Number.isFinite(uidNum) && (uidNum as number) > 0 ? uidNum : undefined,
      estado,
      q,
    );
    const fecha = new Date().toISOString().slice(0, 10);
    res!.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res!.setHeader('Content-Disposition', `attachment; filename="reporte-tickets-${fecha}.xlsx"`);
    res!.send(buffer);
  }

  @Get('admin/tickets/exportar-pdf')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Exportar reporte detallado de tickets en PDF (solo Administrador)' })
  async exportarTicketsAdminPdf(
    @Query('usuarioId') usuarioId?: string,
    @Query('estado') estado?: 'TODOS' | 'DISPONIBLE' | 'BLOQUEADO' | 'USADO',
    @Query('q') q?: string,
    @Res() res?: Response,
  ) {
    const uidNum = usuarioId ? Number(usuarioId) : undefined;
    const buffer = await this.reporteService.exportarTicketsAdminPdf(
      Number.isFinite(uidNum) && (uidNum as number) > 0 ? uidNum : undefined,
      estado,
      q,
    );
    const fecha = new Date().toISOString().slice(0, 10);
    res!.setHeader('Content-Type', 'application/pdf');
    res!.setHeader('Content-Disposition', `attachment; filename="reporte-tickets-${fecha}.pdf"`);
    res!.send(buffer);
  }

  @Patch('admin/tickets/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Editar el número de cualquier ticket (solo Administrador)' })
  async actualizarTicketAdmin(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarTicketUsuarioDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarTicketAdmin(
      id,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('admin/tickets/:id/estado')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Bloquear o desbloquear un ticket no utilizado (solo Administrador)' })
  async cambiarEstadoTicketAdmin(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoTicketAdminDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.cambiarEstadoTicketAdmin(
      id,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/habilitar-regularizacion-tercero')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Activar o desactivar que el usuario que registró la entrega pueda regularizarla como Tercero (solo Administrador)' })
  async habilitarRegularizacionTercero(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: HabilitarRegularizacionTerceroDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.habilitarRegularizacionTercero(
      id,
      dto.habilitado,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/numero-vale')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Editar número de ticket/vale de una entrega registrada (solo Administrador)' })
  async actualizarNumeroValeEntrega(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarNumeroValeEntregaDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarNumeroValeEntrega(
      id,
      dto.numeroVale,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/numero-padron')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'SUPER_ADMINISTRADOR')
  @ApiOperation({ summary: 'Editar número de padrón de una entrega registrada (solo Administrador)' })
  async actualizarNumeroPadronEntrega(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarNumeroPadronEntregaDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarNumeroPadronEntrega(
      id,
      dto.numeroPadron,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/fecha-entrega')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Editar fecha y hora de una entrega registrada (Admin/SuperAdmin u operador habilitado desde Configuración)' })
  async actualizarFechaEntrega(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarFechaEntregaDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarFechaEntrega(
      id,
      dto.fechaEntrega,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/regularizar-tercero')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Regularizar una entrega registrada como TITULAR a TERCERO con Carta Poder y 3 documentos' })
  async regularizarEntregaTercero(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RegularizarEntregaTerceroDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.regularizarEntregaTercero(
      id,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/cambiar-a-titular')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Cambiar una entrega registrada como TERCERO a TITULAR (Admin u operador habilitado en sede)' })
  async cambiarEntregaATitular(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.cambiarEntregaATitular(
      id,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/datos-tercero')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Ingresar o editar datos de la tercera persona en una entrega TERCERO' })
  async actualizarDatosTerceroEntrega(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarDatosTerceroEntregaDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarDatosTerceroEntrega(
      id,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('entregas/:id')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Obtener detalle completo de una entrega de distintivo' })
  async obtenerEntrega(@Param('id', ParseIntPipe) id: number) {
    const data = await this.distintivoService.obtenerEntregaDetalle(id);
    return this.ok(data);
  }

  @Post('entregas/:id/reenviar-notificacion')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reenviar notificación por correo SMTP o generar reenvío por WhatsApp Web' })
  async reenviarNotificacion(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReenviarNotificacionDistintivoDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.reenviarNotificacion(
      id,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('notificaciones/:id/confirmar-whatsapp')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Marcar notificación de WhatsApp Web como ENVIADO con auditoría' })
  async confirmarWhatsapp(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    const data = await this.distintivoService.confirmarWhatsappEnviado(
      id,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/biometria')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_DISTINTIVO)
  @ApiOperation({ summary: 'Administrador u operador habilitado: subir o actualizar huella y/o firma de una entrega desde el reporte' })
  async actualizarBiometriaEntrega(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarBiometriaEntregaDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.actualizarBiometriaEntrega(
      id,
      dto,
      req.user?.userId ?? req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('entregas/:id/anular')
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(...ROLES_ANULACION_DISTINTIVO)
  @ApiOperation({ summary: 'Anular una entrega de distintivo (solo Administrador / Supervisor FAM)' })
  async anularEntrega(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AnularEntregaDistintivoDto,
    @Req() req: any,
  ) {
    const data = await this.distintivoService.anularEntrega(
      id,
      dto,
      req.user?.sub,
      extractClientIp(req),
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }
}
