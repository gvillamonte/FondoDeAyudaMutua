import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DireccionAlmacenDto } from './config-almacen.dto';

export class CrearLocalDto {
  @ApiPropertyOptional({
    example: 'LOC-000001',
    description: 'Código único del local. Si se omite o queda vacío, el sistema genera el correlativo automático.',
  })
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'El código debe tener al menos 3 caracteres.' })
  @MaxLength(20, { message: 'El código no puede exceder los 20 caracteres.' })
  @Matches(/^[A-Za-z0-9\-_]+$/, {
    message: 'El código solo permite letras, números, guiones o guion bajo.',
  })
  codigo?: string;

  @ApiProperty({ example: 'Local Sede Sur CIP Cusco' })
  @IsString()
  @MinLength(3, { message: 'El nombre del local es obligatorio (mínimo 3 caracteres).' })
  @MaxLength(150)
  nombre: string;

  @ApiPropertyOptional({ example: 'SEDE_CUSCO', default: 'SEDE_CUSCO' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  alcance?: string;

  @ApiPropertyOptional({ example: 'Ing. Responsable de Local' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsable?: string | null;

  @ApiPropertyOptional({ example: '084-224466' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  telefono?: string | null;

  @ApiPropertyOptional({ example: 1, description: 'ID del almacén asignado (opcional; editable desde Módulo Almacén)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId?: number | null;

  @ApiProperty({ type: [DireccionAlmacenDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe registrar al menos una dirección principal.' })
  @ValidateNested({ each: true })
  @Type(() => DireccionAlmacenDto)
  direcciones: DireccionAlmacenDto[];

  @ApiProperty({ example: true })
  @IsBoolean()
  confirmado: boolean;
}

export class ActualizarLocalDto {
  @ApiPropertyOptional({
    example: 'LOC-000001',
    description: 'Nuevo código único del local (opcional; si se omite se conserva el actual).',
  })
  @Transform(({ value }) => (typeof value === 'string' && value.trim() === '' ? undefined : typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'El código debe tener al menos 3 caracteres.' })
  @MaxLength(20, { message: 'El código no puede exceder los 20 caracteres.' })
  @Matches(/^[A-Za-z0-9\-_]+$/, {
    message: 'El código solo permite letras, números, guiones o guion bajo.',
  })
  codigo?: string;

  @ApiProperty({ example: 'Local Sede Principal CIP Cusco' })
  @IsString()
  @MinLength(3, { message: 'El nombre del local es obligatorio (mínimo 3 caracteres).' })
  @MaxLength(150)
  nombre: string;

  @ApiPropertyOptional({ example: 'SEDE_CUSCO', default: 'SEDE_CUSCO' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  alcance?: string;

  @ApiPropertyOptional({ example: 'Administración General' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsable?: string | null;

  @ApiPropertyOptional({ example: '084-224466' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  telefono?: string | null;

  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @ApiProperty({ type: [DireccionAlmacenDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe mantener al menos una dirección principal.' })
  @ValidateNested({ each: true })
  @Type(() => DireccionAlmacenDto)
  direcciones: DireccionAlmacenDto[];

  @ApiProperty({ example: true })
  @IsBoolean()
  confirmado: boolean;
}

export class AsignarAlmacenLocalDto {
  @ApiPropertyOptional({
    example: 1,
    nullable: true,
    description: 'ID del almacén a asignar al local (null para desasignar)',
  })
  @IsOptional()
  @Transform(({ value }) => (value === null || value === '' || value === undefined ? null : Number(value)))
  @IsInt()
  @Min(1)
  almacenId: number | null;
}

export class ListarLocalesQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  ubicacion?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'ACTIVO', 'INACTIVO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'ACTIVO', 'INACTIVO'])
  estado?: 'TODOS' | 'ACTIVO' | 'INACTIVO';

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId?: number;

  @ApiPropertyOptional({ enum: ['SI', 'NO', 'TODOS'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['SI', 'NO', 'TODOS'])
  sinAlmacen?: 'SI' | 'NO' | 'TODOS';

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
