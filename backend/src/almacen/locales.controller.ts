import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { LocalesService } from './locales.service';
import {
  ActualizarLocalDto,
  AsignarAlmacenLocalDto,
  CrearLocalDto,
  ListarLocalesQueryDto,
} from './dto/locales.dto';

const ROLES_LECTURA_LOCALES = [
  'ADMINISTRADOR',
  'SOPORTE_TI',
  'ALMACENERO',
  'OPERADOR_PAGOS',
  'SUPERVISOR_FAM',
  'AUDITOR',
  'DIRECTORIO',
];

const ROLES_EDICION_LOCALES = ['ADMINISTRADOR', 'SOPORTE_TI'];
const ROLES_ASIGNACION_ALMACEN = ['ADMINISTRADOR', 'ALMACENERO', 'SOPORTE_TI'];

@ApiTags('Configuraciones - Locales')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('locales')
export class LocalesController {
  constructor(private readonly localesService: LocalesService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get()
  @Roles(...ROLES_LECTURA_LOCALES)
  @ApiOperation({ summary: 'Listar locales institucionales con su almacén asignado (1 Local → 1 Almacén)' })
  async listar(@Query() query: ListarLocalesQueryDto) {
    const data = await this.localesService.listar(query);
    return this.ok(data);
  }

  @Get('siguiente-codigo')
  @Roles(...ROLES_LECTURA_LOCALES)
  @ApiOperation({ summary: 'Obtener vista previa del siguiente código correlativo automático para local' })
  async obtenerSiguienteCodigo() {
    const data = await this.localesService.obtenerSiguienteCodigo();
    return this.ok(data);
  }

  @Get(':id')
  @Roles(...ROLES_LECTURA_LOCALES)
  @ApiOperation({ summary: 'Obtener detalle de local, direcciones, almacén asignado e historial' })
  async obtenerDetalle(@Param('id', ParseIntPipe) id: number) {
    const data = await this.localesService.obtenerDetalle(id);
    return this.ok(data);
  }

  @Post()
  @Roles(...ROLES_EDICION_LOCALES)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar nuevo local institucional con direcciones estructuradas' })
  async crear(@Body() dto: CrearLocalDto, @Request() req: any) {
    const data = await this.localesService.crear(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put(':id')
  @Roles(...ROLES_EDICION_LOCALES)
  @ApiOperation({ summary: 'Actualizar datos y direcciones de un local institucional' })
  async actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarLocalDto,
    @Request() req: any,
  ) {
    const data = await this.localesService.actualizar(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch(':id/asignar-almacen')
  @Roles(...ROLES_ASIGNACION_ALMACEN)
  @ApiOperation({ summary: 'Asignar, reasignar o desasignar el almacén único de un local (desde Módulo Almacén)' })
  async asignarAlmacen(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AsignarAlmacenLocalDto,
    @Request() req: any,
  ) {
    const data = await this.localesService.asignarAlmacen(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }
}
