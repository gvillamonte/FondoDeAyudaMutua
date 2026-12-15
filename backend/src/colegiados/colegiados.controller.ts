import { Controller, Get, Param, Query, Res, UseGuards } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { Response } from 'express';
import { ColegiadosService } from './colegiados.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { PadronColegiadosQueryDto } from './dto/padron-colegiados.dto';

const ROLES_LECTURA_COLEGIADOS = [
  'ADMINISTRADOR',
  'SUPER_ADMINISTRADOR',
  'OPERADOR_PAGOS',
  'AUDITOR',
  'OPERADOR_FAM',
  'SUPERVISOR_FAM',
  'MESA_PARTES',
  'CAJERO',
  'TESORERIA',
  'ALMACENERO',
  'SOPORTE_TI',
  'DIRECTORIO',
];

@ApiTags('Colegiados')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('colegiados')
export class ColegiadosController {
  constructor(private colegiadosService: ColegiadosService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('search')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Buscar colegiados' })
  async search(
    @Query('search') search?: string,
    @Query('page') page?: number,
    @Query('limit') limit?: number,
  ) {
    return this.colegiadosService.search({ search, page, limit });
  }

  @Get('padron/catalogos')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Obtener catálogos para filtros del Reporte de Padrón (Capítulos, Estados, Tipos, Sexo)' })
  async getCatalogosPadron() {
    const data = await this.colegiadosService.getCatalogosPadron();
    return this.ok(data);
  }

  @Get('padron')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Consultar Padrón de Colegiados con filtros avanzados, resumen KPI y paginación' })
  async consultarPadron(@Query() query: PadronColegiadosQueryDto) {
    const data = await this.colegiadosService.consultarPadron(query);
    return this.ok(data);
  }

  @Get('padron/exportar-excel')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Exportar Padrón filtrado de colegiados en Excel (.xlsx)' })
  async exportarPadronExcel(@Query() query: PadronColegiadosQueryDto, @Res() res: Response) {
    const buffer = await this.colegiadosService.exportarPadronExcel(query);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="padron-colegiados-${fecha}.xlsx"`);
    res.send(buffer);
  }

  @Get('padron/exportar-csv')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Exportar Padrón filtrado de colegiados en CSV (UTF-8)' })
  async exportarPadronCsv(@Query() query: PadronColegiadosQueryDto, @Res() res: Response) {
    const buffer = await this.colegiadosService.exportarPadronCsv(query);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="padron-colegiados-${fecha}.csv"`);
    res.send(buffer);
  }

  @Get('padron/exportar-pdf')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Exportar Padrón filtrado de colegiados en PDF institucional' })
  async exportarPadronPdf(@Query() query: PadronColegiadosQueryDto, @Res() res: Response) {
    const buffer = await this.colegiadosService.exportarPadronPdf(query);
    const fecha = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="padron-colegiados-${fecha}.pdf"`);
    res.send(buffer);
  }

  @Get(':id')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Obtener colegiado con historial' })
  async getById(@Param('id') id: string) {
    return this.colegiadosService.getById(id);
  }

  @Get(':id/resumen')
  @Roles(...ROLES_LECTURA_COLEGIADOS)
  @ApiOperation({ summary: 'Resumen de beneficios del colegiado' })
  async getResumen(@Param('id') id: string) {
    return this.colegiadosService.getResumen(id);
  }
}
