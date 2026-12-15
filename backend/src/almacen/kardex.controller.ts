import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { KardexService } from './kardex.service';
import { ListarKardexQueryDto } from './dto/kardex.dto';

const ROLES_KARDEX = [
  'ADMINISTRADOR',
  'ALMACENERO',
  'OPERADOR_PAGOS',
  'AUDITOR',
  'DIRECTORIO',
  'SOPORTE_TI',
];

@ApiTags('Almacén - Kardex')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('almacen/kardex')
export class KardexController {
  constructor(private readonly kardexService: KardexService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('catalogos')
  @Roles(...ROLES_KARDEX)
  @ApiOperation({ summary: 'Obtener catálogos para filtros de Kardex (almacenes, locales, productos, tipos)' })
  async catalogos() {
    const data = await this.kardexService.listarCatalogos();
    return this.ok(data);
  }

  @Get()
  @Roles(...ROLES_KARDEX)
  @ApiOperation({ summary: 'Consultar movimientos del Kardex inmutable con filtros, paginación y totales' })
  async listar(@Query() query: ListarKardexQueryDto) {
    const data = await this.kardexService.listar(query);
    return this.ok(data);
  }

  @Get('exportar-excel')
  @Roles(...ROLES_KARDEX)
  @ApiOperation({ summary: 'Exportar Kardex filtrado a Excel (.xlsx)' })
  async exportarExcel(@Query() query: ListarKardexQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.kardexService.exportarExcel(query);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  }

  @Get('exportar-pdf')
  @Roles(...ROLES_KARDEX)
  @ApiOperation({ summary: 'Exportar Kardex filtrado a PDF institucional' })
  async exportarPdf(@Query() query: ListarKardexQueryDto, @Res() res: Response) {
    const { buffer, filename } = await this.kardexService.exportarPdf(query);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  }
}
