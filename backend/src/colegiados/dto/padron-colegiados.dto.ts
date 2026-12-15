import { Transform, Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiPropertyOptional } from '@nestjs/swagger';

const emptyToUndefined = ({ value }: { value: any }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export class PadronColegiadosQueryDto {
  @ApiPropertyOptional({ description: 'Búsqueda por CIP, DNI, nombres o apellidos' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(150)
  search?: string;

  @ApiPropertyOptional({ description: 'ID de Capítulo / Especialidad (TCapitulo)' })
  @Transform(({ value }) =>
    value === '' || value === null || value === undefined ? undefined : Number(value),
  )
  @IsOptional()
  @IsInt()
  @Min(1)
  capituloId?: number;

  @ApiPropertyOptional({ enum: ['TODOS', 'HABILITADO', 'NO_HABILITADO'], default: 'TODOS' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['TODOS', 'HABILITADO', 'NO_HABILITADO'])
  habilitado?: 'TODOS' | 'HABILITADO' | 'NO_HABILITADO';

  @ApiPropertyOptional({ description: 'Código de estado del colegiado (TConstante 1103) o TODOS' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  estadoColegiado?: string;

  @ApiPropertyOptional({ description: 'Código de tipo de asociado (1=Ordinario, 2=Vitalicio) o TODOS' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  tipoAsociado?: string;

  @ApiPropertyOptional({ description: 'Código de sexo (1=Masculino, 2=Femenino) o TODOS' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(20)
  sexo?: string;

  @ApiPropertyOptional({ example: '2020-01-01' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'fechaIngresoDesde debe tener formato YYYY-MM-DD' })
  fechaIngresoDesde?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'fechaIngresoHasta debe tener formato YYYY-MM-DD' })
  fechaIngresoHasta?: string;

  @ApiPropertyOptional({ example: '2025-01-01' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'fechaUltimoPagoDesde debe tener formato YYYY-MM-DD' })
  fechaUltimoPagoDesde?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'fechaUltimoPagoHasta debe tener formato YYYY-MM-DD' })
  fechaUltimoPagoHasta?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'SI', 'NO'], default: 'TODOS' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['TODOS', 'SI', 'NO'])
  conCorreo?: 'TODOS' | 'SI' | 'NO';

  @ApiPropertyOptional({ enum: ['TODOS', 'SI', 'NO'], default: 'TODOS' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['TODOS', 'SI', 'NO'])
  conCelular?: 'TODOS' | 'SI' | 'NO';

  @ApiPropertyOptional({
    enum: ['cip', 'nombre', 'capitulo', 'fechaIngreso', 'fechaUltimoPago', 'habilitado'],
    default: 'nombre',
  })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['cip', 'nombre', 'capitulo', 'fechaIngreso', 'fechaUltimoPago', 'habilitado'])
  sortBy?: 'cip' | 'nombre' | 'capitulo' | 'fechaIngreso' | 'fechaUltimoPago' | 'habilitado';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @Transform(emptyToUndefined)
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortDir?: 'asc' | 'desc';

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
