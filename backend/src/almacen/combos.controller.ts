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
import { CombosService } from './combos.service';
import {
  ActualizarComboDto,
  CambiarEstadoComboDto,
  CrearComboDto,
  ListarCombosQueryDto,
  ValidarStockComboDto,
} from './dto/combo.dto';

const ROLES_LECTURA = [
  'ADMINISTRADOR',
  'SUPER_ADMINISTRADOR',
  'ALMACENERO',
  'MESA_PARTES',
  'OPERADOR_FAM',
  'SUPERVISOR_FAM',
  'CAJERO',
  'TESORERIA',
  'AUDITOR',
  'DIRECTORIO',
  'SOPORTE_TI',
  'OPERADOR_PAGOS',
];

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'SUPER_ADMINISTRADOR', 'ALMACENERO'];

@ApiTags('Almacén - Combos (Kits / Paquetes)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('almacen/combos')
export class CombosController {
  constructor(private readonly combosService: CombosService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get()
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Listar combos con desglose de componentes y stock calculado dinámicamente' })
  async listarCombos(@Query() query: ListarCombosQueryDto) {
    const data = await this.combosService.listarCombos(query);
    return this.ok(data);
  }

  @Get('por-producto/:productoId')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Consultar combos activos que contienen un producto (alerta previa a baja)' })
  async listarPorProducto(@Param('productoId', ParseIntPipe) productoId: number) {
    const data = await this.combosService.listarCombosActivosPorProducto(productoId);
    return this.ok(data);
  }

  @Get(':id')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener detalle de un combo con componentes y stock disponible' })
  async obtenerCombo(@Param('id', ParseIntPipe) id: number) {
    const data = await this.combosService.obtenerComboDetalle(id);
    return this.ok(data);
  }

  @Post()
  @Roles(...ROLES_ESCRITURA)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Crear nuevo Combo agrupando productos existentes de Almacén' })
  async crearCombo(@Body() dto: CrearComboDto, @Request() req: any) {
    const data = await this.combosService.crearCombo(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put(':id')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Actualizar nombre, precios opcionales y componentes de un Combo' })
  async actualizarCombo(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarComboDto,
    @Request() req: any,
  ) {
    const data = await this.combosService.actualizarCombo(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch(':id/estado')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Activar o desactivar un Combo con trazabilidad' })
  async cambiarEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CambiarEstadoComboDto,
    @Request() req: any,
  ) {
    const data = await this.combosService.cambiarEstadoCombo(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post(':id/validar-stock')
  @Roles(...ROLES_LECTURA)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Validar si TODOS los componentes del combo tienen stock suficiente en un almacén' })
  async validarStock(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ValidarStockComboDto,
  ) {
    const data = await this.combosService.validarStockCombo(id, dto);
    return this.ok(data);
  }
}
