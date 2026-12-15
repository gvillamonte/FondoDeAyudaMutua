import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Request,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { MermasService } from './mermas.service';
import {
  AnularMermaDto,
  ConsultarStockQueryDto,
  CrearMermaDto,
  EditarMermaDto,
  ListarMermasQueryDto,
  RegistrarIngresoStockDto,
} from './dto/merma.dto';

const ROLES_LECTURA = [
  'ADMINISTRADOR',
  'ALMACENERO',
  'SUPERVISOR_FAM',
  'OPERADOR_PAGOS',
  'TESORERIA',
  'AUDITOR',
  'DIRECTORIO',
  'SOPORTE_TI',
];

const ROLES_REGISTRO_CONFIRMACION = ['ADMINISTRADOR', 'ALMACENERO'];
const ROLES_ANULACION = ['ADMINISTRADOR', 'SUPERVISOR_FAM'];

@ApiTags('Almacén - Mermas y Stock')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('almacen')
export class MermasController {
  constructor(private readonly mermasService: MermasService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('mermas/catalogos')
  @Header('Cache-Control', 'private, max-age=300')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener catálogos de almacenes/ubicaciones y motivos de merma' })
  async listarCatalogosMermas() {
    const data = await this.mermasService.listarCatalogosMermas();
    return this.ok(data);
  }

  @Get('stock')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Consultar stock disponible por almacén y producto (en unidad base)' })
  async consultarStock(@Query() query: ConsultarStockQueryDto) {
    const data = await this.mermasService.consultarStock(query);
    return this.ok(data);
  }

  @Post('stock/ingresar')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar ingreso de stock al almacén (en cualquier unidad configurada del producto)' })
  async registrarIngresoStock(@Body() dto: RegistrarIngresoStockDto, @Request() req: any) {
    const data = await this.mermasService.registrarIngresoStock(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get('mermas')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Listar mermas con paginación y filtros por fecha, producto, almacén, motivo, usuario y estado' })
  async listarMermas(@Query() query: ListarMermasQueryDto) {
    const data = await this.mermasService.listarMermas(query);
    return this.ok(data);
  }

  @Get('mermas/exportar-excel')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Exportar reporte de mermas filtradas a Excel (.xlsx)' })
  async exportarMermasExcel(@Query() query: ListarMermasQueryDto, @Res() res: Response) {
    const buffer = await this.mermasService.exportarMermasExcel(query);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="reporte-mermas-${fecha}.xlsx"`);
    res.send(buffer);
  }

  @Get('mermas/:id')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener detalle de merma incluyendo movimientos de Kardex asociados' })
  async obtenerMerma(@Param('id', ParseIntPipe) id: number) {
    const data = await this.mermasService.obtenerMermaDetalle(id);
    return this.ok(data);
  }

  @Post('mermas')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar merma en estado BORRADOR o confirmada atómicamente con descuento de stock' })
  async registrarMerma(@Body() dto: CrearMermaDto, @Request() req: any) {
    const data = await this.mermasService.registrarMerma(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put('mermas/:id')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @ApiOperation({ summary: 'Editar merma (permitido únicamente en estado BORRADOR)' })
  async editarMerma(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EditarMermaDto,
    @Request() req: any,
  ) {
    const data = await this.mermasService.editarMerma(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('mermas/:id/confirmar')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @ApiOperation({ summary: 'Confirmar merma: descuenta stock atómicamente y genera movimiento Kardex tipo MERMA' })
  async confirmarMerma(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    const data = await this.mermasService.confirmarMerma(
      id,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('mermas/:id/anular')
  @Roles(...ROLES_ANULACION)
  @ApiOperation({ summary: 'Anular merma: si estaba confirmada revierte el stock con movimiento REVERSION_MERMA' })
  async anularMerma(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AnularMermaDto,
    @Request() req: any,
  ) {
    const data = await this.mermasService.anularMerma(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }
}
