import {
  ArrayMinSize,
  IsArray,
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

export class TransferenciaDetalleItemDto {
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

  @ApiProperty({ example: 50 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: 'La cantidad debe ser estrictamente mayor a cero.' })
  cantidad: number;

  @ApiPropertyOptional({ example: 'Lote campaña distintivos 2026' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacion?: string | null;
}

export class CrearTransferenciaDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenOrigenId: number;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenDestinoId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  motivoTransferenciaId: number;

  @ApiPropertyOptional({ example: 2, description: 'Local destino asociado a esta transferencia (opcional)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  localDestinoId?: number | null;

  @ApiPropertyOptional({ example: '2026-12-11T10:30:00' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  fechaTransferencia?: string | null;

  @ApiPropertyOptional({ example: 'MEMO-045-2026-CIP' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  referenciaDocumento?: string | null;

  @ApiPropertyOptional({ example: 'Abastecimiento inicial de distintivos para Local Centro Histórico' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observacion?: string | null;

  @ApiProperty({ type: [TransferenciaDetalleItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe agregar al menos un producto a la transferencia.' })
  @ValidateNested({ each: true })
  @Type(() => TransferenciaDetalleItemDto)
  detalles: TransferenciaDetalleItemDto[];

  @ApiPropertyOptional({
    enum: ['BORRADOR', 'DESPACHAR', 'RECIBIR_INMEDIATO'],
    default: 'BORRADOR',
    description: 'BORRADOR = solo guardar; DESPACHAR = descontar origen (EN_TRANSITO); RECIBIR_INMEDIATO = despachar y recibir en 1 paso',
  })
  @IsOptional()
  @IsIn(['BORRADOR', 'DESPACHAR', 'RECIBIR_INMEDIATO'])
  accionInicial?: 'BORRADOR' | 'DESPACHAR' | 'RECIBIR_INMEDIATO';
}

export class EditarTransferenciaDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenOrigenId: number;

  @ApiProperty({ example: 2 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenDestinoId: number;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  motivoTransferenciaId: number;

  @ApiPropertyOptional({ example: 2 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  localDestinoId?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  fechaTransferencia?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  referenciaDocumento?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observacion?: string | null;

  @ApiProperty({ type: [TransferenciaDetalleItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe mantener al menos un producto en la transferencia.' })
  @ValidateNested({ each: true })
  @Type(() => TransferenciaDetalleItemDto)
  detalles: TransferenciaDetalleItemDto[];
}

export class AnularTransferenciaDto {
  @ApiProperty({ example: 'Error en cantidad registrada para envío a sede' })
  @IsString()
  @MinLength(5, { message: 'El motivo de anulación es obligatorio (mínimo 5 caracteres).' })
  @MaxLength(500)
  motivoAnulacion: string;
}

export class ListarTransferenciasQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenOrigenId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenDestinoId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  localDestinoId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  motivoTransferenciaId?: number;

  @ApiPropertyOptional({ enum: ['TODOS', 'BORRADOR', 'EN_TRANSITO', 'RECIBIDA', 'ANULADA'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'BORRADOR', 'EN_TRANSITO', 'RECIBIDA', 'ANULADA'])
  estado?: 'TODOS' | 'BORRADOR' | 'EN_TRANSITO' | 'RECIBIDA' | 'ANULADA';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  fechaDesde?: string;

  @ApiPropertyOptional()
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

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
