import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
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
import { ConfigAlmacenesService } from './config-almacenes.service';
import {
  ActualizarAlmacenConfigDto,
  CrearAlmacenConfigDto,
  ListarAlmacenesConfigQueryDto,
} from './dto/config-almacen.dto';

const ROLES_LECTURA_CONFIG = [
  'ADMINISTRADOR',
  'ALMACENERO',
  'SOPORTE_TI',
  'OPERADOR_PAGOS',
  'SUPERVISOR_FAM',
  'AUDITOR',
  'DIRECTORIO',
];

const ROLES_EDICION_CONFIG = ['ADMINISTRADOR', 'ALMACENERO', 'SOPORTE_TI'];

@ApiTags('Almacén - Gestión de Almacenes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('almacen/ubicaciones')
export class ConfigAlmacenesController {
  constructor(private readonly service: ConfigAlmacenesService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get()
  @Roles(...ROLES_LECTURA_CONFIG)
  @ApiOperation({ summary: 'Listar almacenes y locales con filtros por nombre, tipo, estado y ubicación' })
  async listar(@Query() query: ListarAlmacenesConfigQueryDto) {
    const data = await this.service.listar(query);
    return this.ok(data);
  }

  @Get('siguiente-codigo')
  @Roles(...ROLES_LECTURA_CONFIG)
  @ApiOperation({ summary: 'Obtener vista previa del siguiente código correlativo automático para almacén' })
  async obtenerSiguienteCodigo(@Query('tipo') tipo?: string) {
    const clave = tipo?.toUpperCase() === 'LOCAL' ? 'LOCAL' : 'ALMACEN';
    const data = await this.service.obtenerSiguienteCodigo(clave);
    return this.ok(data);
  }

  @Get(':id')
  @Roles(...ROLES_LECTURA_CONFIG)
  @ApiOperation({ summary: 'Obtener detalle de almacén/local, sus direcciones e historial de cambios' })
  async obtenerDetalle(@Param('id', ParseIntPipe) id: number) {
    const data = await this.service.obtenerDetalle(id);
    return this.ok(data);
  }

  @Post()
  @Roles(...ROLES_EDICION_CONFIG)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Crear nuevo almacén o local con direcciones estructuradas (requiere confirmación)' })
  async crear(@Body() dto: CrearAlmacenConfigDto, @Request() req: any) {
    const data = await this.service.crear(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put(':id')
  @Roles(...ROLES_EDICION_CONFIG)
  @ApiOperation({ summary: 'Editar nombre, estado y direcciones de almacén/local con trazabilidad (sin afectar stock)' })
  async actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarAlmacenConfigDto,
    @Request() req: any,
  ) {
    const data = await this.service.actualizar(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }
}
