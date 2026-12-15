import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export const TIPOS_MOVIMIENTO_KARDEX = [
  'INGRESO',
  'SALIDA',
  'MERMA',
  'REVERSION_MERMA',
  'REVERSION_INGRESO',
  'TRANSFERENCIA_SALIDA',
  'TRANSFERENCIA_ENTRADA',
  'REVERSION_TRANSFERENCIA',
  'AJUSTE',
] as const;

export const REFERENCIAS_KARDEX = [
  'INGRESO_ALMACEN',
  'INGRESO_STOCK',
  'MERMA',
  'TRANSFERENCIA',
  'DISTINTIVO',
  'AJUSTE',
] as const;

export class ListarKardexQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId?: number;

  @ApiPropertyOptional({ description: 'Filtrar movimientos del almacén asignado a este Local' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  localId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId?: number;

  @ApiPropertyOptional({ enum: TIPOS_MOVIMIENTO_KARDEX })
  @IsOptional()
  @IsIn(TIPOS_MOVIMIENTO_KARDEX)
  tipoMovimiento?: (typeof TIPOS_MOVIMIENTO_KARDEX)[number];

  @ApiPropertyOptional({ enum: REFERENCIAS_KARDEX })
  @IsOptional()
  @IsIn(REFERENCIAS_KARDEX)
  referenciaTipo?: (typeof REFERENCIAS_KARDEX)[number];

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  fechaDesde?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  fechaHasta?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 25 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
