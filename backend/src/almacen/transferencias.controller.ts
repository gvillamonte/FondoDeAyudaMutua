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
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { TransferenciasService } from './transferencias.service';
import {
  AnularTransferenciaDto,
  CrearTransferenciaDto,
  EditarTransferenciaDto,
  ListarTransferenciasQueryDto,
} from './dto/transferencia.dto';

const ROLES_LECTURA = [
  'ADMINISTRADOR',
  'ALMACENERO',
  'OPERADOR_PAGOS',
  'AUDITOR',
  'DIRECTORIO',
  'SOPORTE_TI',
];

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'ALMACENERO'];

@ApiTags('Almacén - Transferencias entre Almacenes')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('almacen/transferencias')
export class TransferenciasController {
  constructor(private readonly service: TransferenciasService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('catalogos')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener catálogos para transferencias (almacenes, locales con almacén, motivos/casos)' })
  async catalogos() {
    const data = await this.service.listarCatalogos();
    return this.ok(data);
  }

  @Get()
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Listar transferencias entre almacenes con filtros por origen, destino, local, caso y estado' })
  async listar(@Query() query: ListarTransferenciasQueryDto) {
    const data = await this.service.listar(query);
    return this.ok(data);
  }

  @Get(':id/guia-pdf')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Generar Guía Interna de Transferencia en PDF' })
  async guiaPdf(@Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const { buffer, filename } = await this.service.generarGuiaPdf(id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  }

  @Get(':id')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener detalle de transferencia, líneas con stock actual y movimientos Kardex' })
  async detalle(@Param('id', ParseIntPipe) id: number) {
    const data = await this.service.obtenerDetalle(id);
    return this.ok(data);
  }

  @Post()
  @Roles(...ROLES_ESCRITURA)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar transferencia (BORRADOR, DESPACHAR a EN_TRANSITO o RECIBIR_INMEDIATO)' })
  async crear(@Body() dto: CrearTransferenciaDto, @Request() req: any) {
    const data = await this.service.crear(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put(':id')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Editar transferencia en estado BORRADOR' })
  async editar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EditarTransferenciaDto,
    @Request() req: any,
  ) {
    const data = await this.service.editar(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch(':id/despachar')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Despachar transferencia (BORRADOR → EN_TRANSITO, descuenta origen y genera Kardex)' })
  async despachar(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    const data = await this.service.despachar(
      id,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch(':id/recibir')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Confirmar recepción en destino (EN_TRANSITO → RECIBIDA, suma destino y genera Kardex)' })
  async recibir(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    const data = await this.service.recibir(
      id,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch(':id/anular')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Anular transferencia con motivo obligatorio y reversión atómica de stock/Kardex' })
  async anular(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AnularTransferenciaDto,
    @Request() req: any,
  ) {
    const data = await this.service.anular(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }
}
