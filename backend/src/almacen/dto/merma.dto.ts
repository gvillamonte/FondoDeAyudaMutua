import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ConsultarStockQueryDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId?: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId?: number;
}

export class RegistrarIngresoStockDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId: number;

  @ApiProperty({ example: 1, description: 'ID de unidad SUNAT configurada en el producto' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadMedidaId: number;

  @ApiProperty({ example: 50 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001)
  cantidad: number;

  @ApiPropertyOptional({ example: 'Ingreso por orden de compra OC-2026-015' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observacion?: string;
}

export class CrearMermaDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId: number;

  @ApiProperty({ example: 1, description: 'Unidad de medida configurada en el producto' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadMedidaId: number;

  @ApiProperty({ example: 1, description: 'ID del motivo de merma del catálogo' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  motivoMermaId: number;

  @ApiProperty({ example: 3 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: 'La cantidad de merma debe ser mayor a cero.' })
  cantidad: number;

  @ApiProperty({ example: 'Cajas dañadas por filtración de lluvia en depósito trasero' })
  @IsString()
  @MinLength(5, { message: 'La observación es obligatoria y debe tener al menos 5 caracteres.' })
  @MaxLength(1000)
  observacion: string;

  @ApiPropertyOptional({ example: '2026-12-05T10:30:00.000Z' })
  @IsOptional()
  @IsDateString()
  fechaMerma?: string;

  @ApiPropertyOptional({ default: false, description: 'Si true, registra y descuenta stock atómicamente' })
  @IsOptional()
  @IsBoolean()
  confirmarInmediatamente?: boolean;
}

export class EditarMermaDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadMedidaId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  motivoMermaId: number;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: 'La cantidad de merma debe ser mayor a cero.' })
  cantidad: number;

  @ApiProperty({ example: 'Actualización de conteo tras inspección física del lote' })
  @IsString()
  @MinLength(5, { message: 'La observación es obligatoria y debe tener al menos 5 caracteres.' })
  @MaxLength(1000)
  observacion: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  fechaMerma?: string;
}

export class AnularMermaDto {
  @ApiProperty({ example: 'Registro duplicado por error de digitación; el lote fue recuperado' })
  @IsString()
  @MinLength(5, { message: 'El motivo de anulación es obligatorio (mínimo 5 caracteres).' })
  @MaxLength(500)
  motivoAnulacion: string;
}

export class ListarMermasQueryDto {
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
  almacenId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  motivoMermaId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(36)
  usuarioId?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'BORRADOR', 'CONFIRMADA', 'ANULADA'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'BORRADOR', 'CONFIRMADA', 'ANULADA'])
  estado?: 'TODOS' | 'BORRADOR' | 'CONFIRMADA' | 'ANULADA';

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsDateString()
  fechaDesde?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  fechaHasta?: string;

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
}
