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
import { AlmacenService } from './almacen.service';
import {
  ActualizarConversionDto,
  ActualizarProductoDto,
  AgregarConversionDto,
  ConvertirUnidadDto,
  CrearProductoDto,
  DarBajaProductoDto,
  EtiquetaPdfQueryDto,
  EtiquetasLoteDto,
  ListarProductosQueryDto,
  SimularMovimientoStockDto,
} from './dto/producto.dto';

const ROLES_LECTURA = [
  'ADMINISTRADOR',
  'ALMACENERO',
  'OPERADOR_PAGOS',
  'AUDITOR',
  'DIRECTORIO',
  'SOPORTE_TI',
];

const ROLES_ESCRITURA = ['ADMINISTRADOR', 'ALMACENERO'];

@ApiTags('Almacén - Productos')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('almacen')
export class AlmacenController {
  constructor(private readonly almacenService: AlmacenService) {}

  private ok<T>(data: T) {
    return {
      success: true,
      data,
      error: null,
      timestamp: new Date().toISOString(),
    };
  }

  @Get('catalogos')
  @Header('Cache-Control', 'private, max-age=300')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener catálogo completo SUNAT (68 códigos Catálogo 03) y categorías de almacén' })
  async listarCatalogos() {
    const data = await this.almacenService.listarCatalogos();
    return this.ok(data);
  }

  @Get('productos')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Listar productos de almacén con paginación y filtros en servidor (SP)' })
  async listarProductos(@Query() query: ListarProductosQueryDto) {
    const data = await this.almacenService.listarProductos(query);
    return this.ok(data);
  }

  @Get('productos/:id')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Obtener detalle de producto, cadena de conversiones ascendentes y siguiente nivel permitido' })
  async obtenerProducto(@Param('id', ParseIntPipe) id: number) {
    const data = await this.almacenService.obtenerProductoDetalle(id);
    return this.ok(data);
  }

  @Post('productos')
  @Roles(...ROLES_ESCRITURA)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registrar producto obligatoriamente en su unidad más pequeña (Nivel 1) con código y EAN-13 automáticos' })
  async registrarProducto(@Body() dto: CrearProductoDto, @Request() req: any) {
    const data = await this.almacenService.registrarProducto(
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put('productos/:id')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Actualizar datos maestros del producto y unidad predeterminada de compra' })
  async actualizarProducto(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarProductoDto,
    @Request() req: any,
  ) {
    const data = await this.almacenService.actualizarProducto(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post('productos/:id/conversiones')
  @Roles(...ROLES_ESCRITURA)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Agregar conversión ascendente secuencial (sin saltar niveles) al producto' })
  async agregarConversion(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AgregarConversionDto,
    @Request() req: any,
  ) {
    const data = await this.almacenService.agregarConversion(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Put('productos/:id/conversiones/:conversionId')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Actualizar conversión ascendente y recalcular factores acumulados en cascada' })
  async actualizarConversion(
    @Param('id', ParseIntPipe) id: number,
    @Param('conversionId', ParseIntPipe) conversionId: number,
    @Body() dto: ActualizarConversionDto,
    @Request() req: any,
  ) {
    const data = await this.almacenService.actualizarConversion(
      id,
      conversionId,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Delete('productos/:id/conversiones/:conversionId')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Eliminar el nivel superior actual de la cadena de conversiones (LIFO)' })
  async eliminarConversion(
    @Param('id', ParseIntPipe) id: number,
    @Param('conversionId', ParseIntPipe) conversionId: number,
    @Request() req: any,
  ) {
    const data = await this.almacenService.eliminarConversion(
      id,
      conversionId,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('productos/:id/baja')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Dar de baja lógica a un producto con motivo obligatorio (SP)' })
  async darBajaProducto(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: DarBajaProductoDto,
    @Request() req: any,
  ) {
    const data = await this.almacenService.darBajaProducto(
      id,
      dto,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Patch('productos/:id/reactivar')
  @Roles(...ROLES_ESCRITURA)
  @ApiOperation({ summary: 'Reactivar un producto dado de baja (SP)' })
  async reactivarProducto(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    const data = await this.almacenService.reactivarProducto(
      id,
      req.user?.sub,
      req.ip,
      req.headers?.['user-agent'],
    );
    return this.ok(data);
  }

  @Post('productos/:id/convertir')
  @Roles(...ROLES_LECTURA)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Convertir cantidad entre unidades de medida (y automáticamente a la unidad mínima)' })
  async convertirUnidades(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ConvertirUnidadDto,
  ) {
    const data = await this.almacenService.convertirUnidades(id, dto);
    return this.ok(data);
  }

  @Post('productos/:id/simular-movimiento')
  @Roles(...ROLES_LECTURA)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Calcular impacto automático en stock (unidad base) para ENTRADA o SALIDA en cualquier unidad del producto',
  })
  async calcularImpactoStock(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SimularMovimientoStockDto,
  ) {
    const data = await this.almacenService.calcularImpactoStock(id, dto);
    return this.ok(data);
  }

  @Get('productos/:id/barcode.svg')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Generar SVG vectorial del código de barras EAN-13 / Code 128 del producto' })
  async obtenerBarcodeSvg(
    @Param('id', ParseIntPipe) id: number,
    @Query('codigoBarras') codigoBarras: string | undefined,
    @Res() res: Response,
  ) {
    const svg = await this.almacenService.generarBarcodeSvg(id, codigoBarras);
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(svg);
  }

  @Get('productos/:id/etiqueta-pdf')
  @Roles(...ROLES_LECTURA)
  @ApiOperation({ summary: 'Generar PDF listo para imprimir etiquetas/stickers (térmica o A4)' })
  async obtenerEtiquetaPdf(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: EtiquetaPdfQueryDto,
    @Res() res: Response,
  ) {
    const { buffer, filename } = await this.almacenService.generarEtiquetaPdf(id, query);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  }

  @Post('productos/etiquetas-lote-pdf')
  @Roles(...ROLES_LECTURA)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generar PDF con múltiples etiquetas/stickers de varios productos en un solo viaje' })
  async obtenerEtiquetasLotePdf(@Body() dto: EtiquetasLoteDto, @Res() res: Response) {
    const { buffer, filename } = await this.almacenService.generarEtiquetasLotePdf(dto);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.send(buffer);
  }
}
