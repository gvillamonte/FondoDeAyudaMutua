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

export class DireccionAlmacenDto {
  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  id?: number;

  @ApiPropertyOptional({ example: 'Dirección Principal' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  etiqueta?: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  esPrincipal: boolean;

  @ApiProperty({ example: 'Av. de la Cultura' })
  @IsString()
  @MinLength(2, { message: 'La calle o avenida es obligatoria (mínimo 2 caracteres).' })
  @MaxLength(200)
  calle: string;

  @ApiProperty({ example: '1240' })
  @IsString()
  @MinLength(1, { message: 'El número de dirección es obligatorio (use S/N si no aplica).' })
  @MaxLength(30)
  numero: string;

  @ApiPropertyOptional({ example: 'Piso 2, Of. 204' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  interior?: string | null;

  @ApiPropertyOptional({ example: 'Frente a la Universidad Andina' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  referencia?: string | null;

  @ApiProperty({ example: 'Wanchaq' })
  @IsString()
  @MinLength(2, { message: 'El distrito o ciudad es obligatorio.' })
  @MaxLength(100)
  distrito: string;

  @ApiProperty({ example: 'Cusco' })
  @IsString()
  @MinLength(2, { message: 'La provincia o estado es obligatoria.' })
  @MaxLength(100)
  provincia: string;

  @ApiProperty({ example: 'Perú' })
  @IsString()
  @MinLength(2, { message: 'El país es obligatorio.' })
  @MaxLength(80)
  pais: string;

  @ApiPropertyOptional({ example: '08002' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(/^[A-Za-z0-9\- ]*$/, {
    message: 'El código postal solo puede contener letras, números, espacios o guiones.',
  })
  codigoPostal?: string | null;
}

export class CrearAlmacenConfigDto {
  @ApiPropertyOptional({
    example: 'ALM-000001',
    description: 'Código único del almacén/local. Si se omite o queda vacío, el sistema genera el correlativo automático.',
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
  @MinLength(3, { message: 'El nombre es obligatorio y debe tener al menos 3 caracteres.' })
  @MaxLength(150)
  nombre: string;

  @ApiProperty({ enum: ['ALMACEN', 'LOCAL'], example: 'LOCAL' })
  @IsIn(['ALMACEN', 'LOCAL'])
  tipo: 'ALMACEN' | 'LOCAL';

  @ApiPropertyOptional({ example: 'SEDE_CUSCO', default: 'SEDE_CUSCO' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  alcance?: string;

  @ApiPropertyOptional({ example: 'Ing. Responsable de Sede' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsable?: string | null;

  @ApiProperty({ type: [DireccionAlmacenDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe registrar al menos una dirección principal.' })
  @ValidateNested({ each: true })
  @Type(() => DireccionAlmacenDto)
  direcciones: DireccionAlmacenDto[];

  @ApiProperty({ example: true, description: 'Confirmación explícita del usuario antes de guardar' })
  @IsBoolean()
  confirmado: boolean;
}

export class ActualizarAlmacenConfigDto {
  @ApiPropertyOptional({
    example: 'ALM-000001',
    description: 'Nuevo código único (opcional; si se omite se conserva el actual).',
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

  @ApiProperty({ example: 'Almacén Central CIP Cusco — Sede Larapa' })
  @IsString()
  @MinLength(3, { message: 'El nombre es obligatorio y debe tener al menos 3 caracteres.' })
  @MaxLength(150)
  nombre: string;

  @ApiProperty({ enum: ['ALMACEN', 'LOCAL'], example: 'ALMACEN' })
  @IsIn(['ALMACEN', 'LOCAL'])
  tipo: 'ALMACEN' | 'LOCAL';

  @ApiPropertyOptional({ example: 'SEDE_CUSCO' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  alcance?: string;

  @ApiPropertyOptional({ example: 'Jefatura de Logística' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  responsable?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @ApiProperty({ type: [DireccionAlmacenDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe mantener al menos una dirección principal.' })
  @ValidateNested({ each: true })
  @Type(() => DireccionAlmacenDto)
  direcciones: DireccionAlmacenDto[];

  @ApiProperty({ example: true, description: 'Confirmación explícita del usuario antes de guardar' })
  @IsBoolean()
  confirmado: boolean;
}

export class ListarAlmacenesConfigQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'ALMACEN', 'LOCAL'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'ALMACEN', 'LOCAL'])
  tipo?: 'TODOS' | 'ALMACEN' | 'LOCAL';

  @ApiPropertyOptional({ enum: ['TODOS', 'ACTIVO', 'INACTIVO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'ACTIVO', 'INACTIVO'])
  estado?: 'TODOS' | 'ACTIVO' | 'INACTIVO';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  ubicacion?: string;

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
