import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  Body,
  UseGuards,
  Req,
  Header,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ActualizacionDatosService } from './actualizacion-datos.service';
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
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { extractClientIp } from '../common/utils/client-ip.util';

@ApiTags('Actualización de Datos de Colegiados')
@Controller('actualizacion-datos')
export class ActualizacionDatosController {
  constructor(private readonly service: ActualizacionDatosService) {}

  // ==========================================
  // RUTAS PÚBLICAS PROTEGIDAS CON RATE LIMITING
  // ==========================================

  @Get('catalogos')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Obtener catálogos de ubigeos y estados civiles (Público)' })
  async obtenerCatalogos() {
    return this.service.obtenerCatalogos();
  }

  @Get('politica-privacidad')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Obtener la Cláusula Informativa vigente (Ley N.º 29733 Art. 18)' })
  async obtenerPoliticaPrivacidad() {
    return this.service.obtenerPoliticaPrivacidadActiva();
  }

  @Get('captcha')
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
  @Header('Pragma', 'no-cache')
  @Header('Expires', '0')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @ApiOperation({ summary: 'Generar reto CAPTCHA SVG en servidor (un solo uso, sin caché)' })
  async generarCaptcha(@Req() req: any) {
    return this.service.generarCaptcha(extractClientIp(req));
  }

  @Post('auth/identificar')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Paso 1: Validar CIP + DNI + CAPTCHA de servidor y mostrar correo registrado enmascarado' })
  async identificarColegiado(@Body() dto: IdentificarColegiadoDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.identificarColegiado(dto, ip, userAgent);
  }

  @Post('auth/enviar-codigo')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Paso 2: Enviar código OTP de 6 dígitos (validez estricta 5 min) al correo registrado' })
  async enviarCodigoAuth(@Body() dto: EnviarCodigoAuthDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.enviarCodigoAuth(dto, ip, userAgent);
  }

  @Post('auth/validar-codigo')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Paso 3: Validar código OTP de 5 minutos y entregar la primera pregunta de seguridad privada' })
  async validarCodigoCorreo(@Body() dto: ValidarCodigoCorreoDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.validarCodigoCorreo(dto, ip, userAgent);
  }

  @Post('auth/responder-pregunta')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @ApiOperation({ summary: 'Paso 4: Responder preguntas de seguridad privadas una por una (fallo reinicia desde Paso 1)' })
  async responderPregunta(@Body() dto: ResponderPreguntaDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.responderPregunta(dto, ip, userAgent);
  }

  @Post('solicitar-actualizacion')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Paso 3: Enviar datos editados (exige OTP para contacto o revisión para filiación)' })
  async solicitarActualizacion(@Body() dto: SolicitarActualizacionDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.solicitarActualizacion(dto, ip, userAgent);
  }

  @Post('confirmar-otp')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Paso 4: Confirmar código OTP de 6 dígitos enviado por correo' })
  async confirmarOtp(@Body() dto: ConfirmarOtpDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.confirmarOtp(dto, ip, userAgent);
  }

  @Post('reenviar-otp')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 4, ttl: 300_000 } })
  @ApiOperation({ summary: 'Reenviar código OTP de verificación (cooldown 60s)' })
  async reenviarOtp(@Body() dto: ReenviarOtpDto) {
    return this.service.reenviarOtp(dto);
  }

  // ==========================================
  // RUTAS PROTEGIDAS (DASHBOARD ADMINISTRATIVO)
  // ==========================================

  @Get('historial')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Listar actualizaciones (agrupadas por colegiado o filtradas por revisión)' })
  async listar(@Query() filtros: FiltroActualizacionesDto) {
    return this.service.listarActualizaciones(filtros);
  }

  @Get('historial-colegiado/:cip')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtener historial completo inmutable de actualizaciones de un CIP' })
  async listarHistorialPorCip(@Param('cip') cip: string) {
    return this.service.listarHistorialPorCip(cip);
  }

  @Get('exportar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Exportar registros de actualizaciones a Excel (auditado)' })
  async exportar(@Query() filtros: FiltroActualizacionesDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.exportarTodos(filtros, req.user?.sub, ip, userAgent);
  }

  @Get('bloqueos')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Listar bloqueos de seguridad de 24 horas activos' })
  async listarBloqueos() {
    return this.service.listarBloqueosActivos();
  }

  @Post('bloqueos/:cip/desbloquear')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Levantar administrativamente un bloqueo de seguridad / espera (solo ADMINISTRADOR)' })
  async desbloquearCip(@Param('cip') cip: string, @Body() dto: DesbloquearCipDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.desbloquearCipAdministrativo(cip, dto, req.user?.sub, ip, userAgent);
  }

  @Get('colegiado/:cip')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Consultar ficha viva y estado de bloqueo de un colegiado por CIP (in-situ)' })
  async obtenerColegiadoParaEdicion(@Param('cip') cip: string) {
    return this.service.obtenerColegiadoParaEdicionAdmin(cip);
  }

  @Put('colegiado/:cip')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Editar datos de un colegiado in-situ con motivo y auditoría inmutable' })
  async editarColegiadoAdministrativo(
    @Param('cip') cip: string,
    @Body() dto: EditarColegiadoAdminDto,
    @Req() req: any,
  ) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.editarColegiadoAdministrativo(
      cip,
      dto,
      req.user?.sub,
      req.user?.rol || '',
      ip,
      userAgent,
    );
  }

  @Get('politica-privacidad/historial')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Listar versiones históricas de la Cláusula Informativa (Ley N.º 29733)' })
  async listarPoliticasPrivacidad() {
    return this.service.listarPoliticasPrivacidad();
  }

  @Post('politica-privacidad')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Publicar una nueva versión de la Cláusula Informativa (Ley N.º 29733)' })
  async guardarPoliticaPrivacidad(@Body() dto: GuardarPoliticaPrivacidadDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.guardarPoliticaPrivacidad(dto, req.user?.sub, ip, userAgent);
  }

  @Post('reenviar-pendientes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reenviar constancias por correo a todos los colegiados pendientes' })
  async reenviarPendientes(@Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.reenviarCorreosPendientes(req.user?.sub, ip, userAgent);
  }

  @Post(':id/aprobar-revision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Aprobar solicitud en revisión manual y sincronizar con padrón oficial' })
  async aprobarRevision(@Param('id') id: string, @Body() dto: ResolverRevisionDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.aprobarRevision(id, dto, req.user?.sub, ip, userAgent);
  }

  @Post(':id/rechazar-revision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Rechazar solicitud en revisión manual sin modificar padrón oficial' })
  async rechazarRevision(@Param('id') id: string, @Body() dto: ResolverRevisionDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.rechazarRevision(id, dto, req.user?.sub, ip, userAgent);
  }

  @Post(':id/reenviar-correo')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Reenviar constancia de actualización por correo a un colegiado' })
  async reenviarCorreo(@Param('id') id: string, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.reenviarCorreo(id, req.user?.sub, ip, userAgent);
  }

  // ==========================================
  // CONFIGURACIÓN Y PLANTILLA DE CORREO (ADMIN)
  // ==========================================

  @Get('email-config')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtener la configuración y diseño de correo de actualización' })
  async obtenerEmailConfig() {
    return this.service.obtenerEmailConfig();
  }

  @Post('email-config')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Guardar la configuración de correo, colores y logo' })
  async guardarEmailConfigPost(@Body() dto: ActualizarEmailConfigDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    const usuarioId = req.user?.sub || '';
    const username = req.user?.username || req.user?.sub || 'admin';
    return this.service.guardarEmailConfig(dto, usuarioId, username, ip, userAgent);
  }

  @Put('email-config')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Actualizar la configuración de correo, colores y logo' })
  async guardarEmailConfigPut(@Body() dto: ActualizarEmailConfigDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    const usuarioId = req.user?.sub || '';
    const username = req.user?.username || req.user?.sub || 'admin';
    return this.service.guardarEmailConfig(dto, usuarioId, username, ip, userAgent);
  }

  @Post('email-config/restaurar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Restaurar la plantilla y colores a los valores por defecto' })
  async restaurarEmailConfig(@Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    const usuarioId = req.user?.sub || '';
    const username = req.user?.username || req.user?.sub || 'admin';
    return this.service.restaurarEmailConfig(usuarioId, username, ip, userAgent);
  }

  @Post('email-config/previsualizar')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Generar vista previa HTML interactiva con datos simulados' })
  async previsualizarEmail(@Body() dto: PrevisualizarEmailDto) {
    return this.service.previsualizarEmail(dto);
  }

  @Post('email-config/probar-envio')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Enviar correo de prueba al destinatario indicado (auditado)' })
  async probarEnvioEmail(@Body() dto: ProbarEnvioEmailDto, @Req() req: any) {
    const ip = extractClientIp(req);
    const userAgent = String(req.headers?.['user-agent'] || 'unknown');
    return this.service.probarEnvioEmail(dto, req.user?.sub, ip, userAgent);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMINISTRADOR', 'OPERADOR_PAGOS', 'AUDITOR')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Obtener detalle de actualización por ID' })
  async obtenerPorId(@Param('id') id: string) {
    return this.service.obtenerPorId(id);
  }
}
