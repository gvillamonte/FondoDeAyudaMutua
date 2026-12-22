import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CrearProductoDto {
  @ApiProperty({ example: 'Lapicero Tinta Gel Azul 0.5mm' })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  nombre: string;

  @ApiPropertyOptional({ example: 'Lapicero ergonómico para uso administrativo en oficinas del CIP' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoriaId?: number;

  @ApiProperty({
    example: 1,
    description: 'ID de la unidad de medida MÁS PEQUEÑA (Nivel 1 SUNAT, ej. NIU = Unidad)',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadBaseId: number;

  @ApiPropertyOptional({
    example: true,
    default: true,
    description: 'Indica si el producto controla stock en almacén',
  })
  @IsOptional()
  @IsBoolean()
  usaStock?: boolean;

  @ApiPropertyOptional({ example: 20, default: 0, description: 'Expresado en unidad mínima' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  stockMinimo?: number;

  @ApiPropertyOptional({ example: 1.5, description: 'Precio de compra referencial por unidad mínima' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precioCompraRef?: number | null;

  @ApiPropertyOptional({ example: 2.0, description: 'Precio de venta/salida referencial por unidad mínima' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precioVentaRef?: number | null;

  @ApiPropertyOptional({
    type: [Number],
    description: 'IDs de almacenes donde se asigna manualmente el producto para Kardex',
  })
  @IsOptional()
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  almacenIds?: number[];
}

export class ActualizarProductoDto extends CrearProductoDto {
  @ApiPropertyOptional({
    example: 3,
    description: 'ID de unidad SUNAT (ya configurada en el producto) que se usará como unidad predeterminada de compra/recepción',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadCompraId?: number | null;

  @ApiPropertyOptional({
    example: 1,
    description: 'ID de unidad SUNAT (ya configurada en el producto) predeterminada para salidas/ventas',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadVentaId?: number | null;
}

export class AgregarConversionDto {
  @ApiProperty({
    example: 3,
    description: 'ID de la unidad SUNAT del siguiente nivel ascendente inmediato (sin saltar niveles ni duplicar)',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadMedidaId: number;

  @ApiProperty({
    example: 36,
    description:
      'Equivalencia total expresada en la UNIDAD BASE (ej. 1 Paquete = 6 Unidades; 1 Caja = 36 Unidades, múltiplo exacto de 6)',
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(1.0001, { message: 'La equivalencia en unidad base debe ser mayor a 1.' })
  equivalenciaUnidadBase: number;

  @ApiPropertyOptional({ default: false, description: 'Marcar como unidad predeterminada de compra/recepción' })
  @IsOptional()
  @IsBoolean()
  esUnidadCompra?: boolean;

  @ApiPropertyOptional({ default: false, description: 'Marcar como unidad predeterminada de salida/venta' })
  @IsOptional()
  @IsBoolean()
  esUnidadVenta?: boolean;

  @ApiPropertyOptional({ example: 16.5 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precioCompraRef?: number | null;

  @ApiPropertyOptional({ example: 22.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precioVentaRef?: number | null;

  @ApiPropertyOptional({ example: '7750123456789' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  codigoBarrasPresentacion?: string | null;
}

export class ActualizarConversionDto {
  @ApiProperty({
    example: 36,
    description:
      'Nueva equivalencia total expresada en la UNIDAD BASE (debe ser múltiplo del nivel inferior y divisor del nivel superior si existe)',
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(1.0001, { message: 'La equivalencia en unidad base debe ser mayor a 1.' })
  equivalenciaUnidadBase: number;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  esUnidadCompra?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  esUnidadVenta?: boolean;

  @ApiPropertyOptional({ example: 165.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precioCompraRef?: number | null;

  @ApiPropertyOptional({ example: 210.0 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  precioVentaRef?: number | null;

  @ApiPropertyOptional({ example: '7750123456789' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  codigoBarrasPresentacion?: string | null;
}

export class SimularMovimientoStockDto {
  @ApiProperty({ enum: ['ENTRADA', 'SALIDA'], example: 'SALIDA' })
  @IsIn(['ENTRADA', 'SALIDA'])
  tipoMovimiento: 'ENTRADA' | 'SALIDA';

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  cantidad: number;

  @ApiProperty({ example: 3, description: 'ID de cualquiera de las unidades registradas en el producto' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadId: number;
}

export class DarBajaProductoDto {
  @ApiProperty({ example: 'Producto descontinuado por cambio de proveedor institucional' })
  @IsString()
  @MinLength(5, { message: 'El motivo de baja debe tener al menos 5 caracteres.' })
  @MaxLength(500)
  motivoBaja: string;
}

export class ListarProductosQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  categoriaId?: number;

  @ApiPropertyOptional({ example: 1, description: 'Filtrar productos asignados/con registro en un almacén específico' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId?: number;

  @ApiPropertyOptional({ enum: ['ACTIVO', 'INACTIVO', 'TODOS'], default: 'ACTIVO' })
  @IsOptional()
  @IsIn(['ACTIVO', 'INACTIVO', 'TODOS'])
  estado?: 'ACTIVO' | 'INACTIVO' | 'TODOS';

  @ApiPropertyOptional({ enum: ['SI', 'NO', 'TODOS'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['SI', 'NO', 'TODOS'])
  usaStock?: 'SI' | 'NO' | 'TODOS';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ enum: ['created_at', 'codigo', 'nombre', 'categoria', 'activo'], default: 'created_at' })
  @IsOptional()
  @IsIn(['created_at', 'codigo', 'nombre', 'categoria', 'activo'])
  sortBy?: 'created_at' | 'codigo' | 'nombre' | 'categoria' | 'activo';

  @ApiPropertyOptional({ enum: ['ASC', 'DESC'], default: 'DESC' })
  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  sortDir?: 'ASC' | 'DESC';
}

export class ConvertirUnidadDto {
  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  cantidad: number;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadOrigenId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadDestinoId: number;
}

export type FormatoEtiqueta = '50x25' | '60x40' | '70x30' | 'a4';

export class EtiquetaPdfQueryDto {
  @ApiPropertyOptional({ enum: ['50x25', '60x40', '70x30', 'a4'], default: '50x25' })
  @IsOptional()
  @IsIn(['50x25', '60x40', '70x30', 'a4'])
  formato?: FormatoEtiqueta;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  copias?: number;

  @ApiPropertyOptional({ description: 'Código de barras de una presentación específica (opcional)' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  codigoBarras?: string;
}

export class EtiquetaLoteItemDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId: number;

  @ApiProperty({ example: 2, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  copias: number;
}

export class EtiquetasLoteDto {
  @ApiProperty({ type: [EtiquetaLoteItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EtiquetaLoteItemDto)
  items: EtiquetaLoteItemDto[];

  @ApiPropertyOptional({ enum: ['50x25', '60x40', '70x30', 'a4'], default: 'a4' })
  @IsOptional()
  @IsIn(['50x25', '60x40', '70x30', 'a4'])
  formato?: FormatoEtiqueta;
}
