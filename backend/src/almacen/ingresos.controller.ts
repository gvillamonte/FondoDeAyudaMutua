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
import { IngresosService } from './ingresos.service';
import {
  AnularIngresoDto,
  CrearIngresoDto,
  EditarIngresoDto,
  IngresoAdjuntoInputDto,
  ListarIngresosQueryDto,
} from './dto/ingreso.dto';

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

@ApiTags('Almacén - Ingresos de Almacén')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('almacen/ingresos')
export class IngresosController {
  constructor(private readonly ingresosService: IngresosService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('catalogos')
  @Header('Cache-Control', 'private, max-age=180')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener catálogos para ingresos: almacenes, tipos de ingreso, orígenes y usuarios receptores' })
  async listarCatalogos() {
    const data = await this.ingresosService.listarCatalogosIngresos();
    return this.ok(data);
  }

  @Get('reporte')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Reporte detallado de ingresos por línea de producto con filtros y totales por producto y rango' })
  async obtenerReporte(@Query() query: ListarIngresosQueryDto) {
    const data = await this.ingresosService.obtenerReporteIngresos(query);
    return this.ok(data);
  }

  @Get('reporte/exportar-csv')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Exportar reporte detallado de ingresos filtrados en formato CSV (UTF-8)' })
  async exportarReporteCsv(@Query() query: ListarIngresosQueryDto, @Res() res: Response) {
    const buffer = await this.ingresosService.exportarReporteCsv(query);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="reporte-ingresos-almacen-${fecha}.csv"`);
    res.send(buffer);
  }

  @Get('reporte/exportar-pdf')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Exportar reporte detallado de ingresos filtrados en formato PDF (A4 horizontal)' })
  async exportarReportePdf(@Query() query: ListarIngresosQueryDto, @Res() res: Response) {
    const buffer = await this.ingresosService.exportarReportePdf(query);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="reporte-ingresos-almacen-${fecha}.pdf"`);
    res.send(buffer);
  }

  @Get()
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Listar ingresos de almacén con paginación y filtros' })
  async listarIngresos(@Query() query: ListarIngresosQueryDto) {
    const data = await this.ingresosService.listarIngresos(query);
    return this.ok(data);
  }

  @Get(':id')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener detalle completo de un ingreso (cabecera, productos, adjuntos y movimientos Kardex)' })
  async obtenerIngreso(@Param('id', ParseIntPipe) id: number) {
    const data = await this.ingresosService.obtenerIngresoDetalle(id);
    return this.ok(data);
  }

  @Post()
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar ingreso de almacén en estado BORRADOR o confirmado atómicamente actualizando stock' })
  async registrarIngreso(@Body() dto: CrearIngresoDto, @Request() req: any) {
    const data = await this.ingresosService.registrarIngreso(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put(':id')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @ApiOperation({ summary: 'Editar ingreso de almacén (permitido únicamente en estado BORRADOR)' })
  async editarIngreso(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EditarIngresoDto,
    @Request() req: any,
  ) {
    const data = await this.ingresosService.editarIngreso(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch(':id/confirmar')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @ApiOperation({ summary: 'Confirmar ingreso: valida productos/documento, incrementa stock y genera movimientos Kardex INGRESO' })
  async confirmarIngreso(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    const data = await this.ingresosService.confirmarIngreso(
      id,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch(':id/anular')
  @Roles(...ROLES_ANULACION)
  @ApiOperation({ summary: 'Anular ingreso: si estaba confirmado revierte stock atómicamente con REVERSION_INGRESO' })
  async anularIngreso(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AnularIngresoDto,
    @Request() req: any,
  ) {
    const data = await this.ingresosService.anularIngreso(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post(':id/adjuntos')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Adjuntar documento escaneado o foto (PDF/JPG/PNG/WEBP) a un ingreso' })
  async agregarAdjunto(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: IngresoAdjuntoInputDto,
    @Request() req: any,
  ) {
    const data = await this.ingresosService.agregarAdjunto(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Get(':id/adjuntos/:adjuntoId')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Descargar o visualizar un documento/foto adjunto del ingreso' })
  async descargarAdjunto(
    @Param('id', ParseIntPipe) id: number,
    @Param('adjuntoId', ParseIntPipe) adjuntoId: number,
    @Res() res: Response,
  ) {
    const archivo = await this.ingresosService.obtenerAdjuntoArchivo(id, adjuntoId);
    const safeName = archivo.nombreArchivo.replace(/["\r\n]/g, '_');
    res.setHeader('Content-Type', archivo.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.send(archivo.buffer);
  }

  @Delete(':id/adjuntos/:adjuntoId')
  @Roles(...ROLES_REGISTRO_CONFIRMACION)
  @ApiOperation({ summary: 'Eliminar un adjunto del ingreso (solo en estado BORRADOR)' })
  async eliminarAdjunto(
    @Param('id', ParseIntPipe) id: number,
    @Param('adjuntoId', ParseIntPipe) adjuntoId: number,
    @Request() req: any,
  ) {
    const data = await this.ingresosService.eliminarAdjunto(
      id,
      adjuntoId,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }
}
