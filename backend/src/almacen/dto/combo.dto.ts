import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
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

export class ComboComponenteInputDto {
  @ApiProperty({ example: 2, description: 'ID del producto individual activo en Almacén' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId: number;

  @ApiProperty({ example: 1, description: 'Cantidad requerida de este componente (en su unidad base, > 0)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: 'La cantidad requerida de cada componente debe ser mayor a cero.' })
  @Max(10000)
  cantidad: number;
}

export class CrearComboDto {
  @ApiProperty({ example: 'Combo 1 — Kit Distintivo Completo' })
  @IsString()
  @MinLength(2, { message: 'El nombre del combo debe tener al menos 2 caracteres.' })
  @MaxLength(200)
  nombre: string;

  @ApiPropertyOptional({ example: 'Incluye 1 Morral institucional, 1 Calendario 2027 y 1 Tarjeta Beca' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  descripcion?: string;

  @ApiPropertyOptional({ example: 1, description: 'ID de categoría de Almacén (opcional)' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  categoriaId?: number;

  @ApiPropertyOptional({
    example: null,
    description: 'Costo referencial manual opcional; si se omite se calcula como suma automática de sus componentes',
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0, { message: 'El costo referencial no puede ser negativo.' })
  precioCompraManual?: number;

  @ApiPropertyOptional({
    example: null,
    description: 'Precio referencial manual opcional; si se omite se calcula como suma automática de sus componentes',
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0, { message: 'El precio referencial no puede ser negativo.' })
  precioVentaManual?: number;

  @ApiPropertyOptional({
    example: null,
    description: 'Imagen referencial del combo en formato Data URL (data:image/png|jpeg|webp;base64,...)',
  })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? null : String(value).trim()))
  @IsString()
  @Matches(/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/, {
    message: 'La imagen del combo debe ser un archivo PNG, JPG, WEBP o GIF válido.',
  })
  @MaxLength(3_000_000, {
    message: 'La imagen del combo excede el tamaño máximo permitido (2 MB).',
  })
  imagenBase64?: string | null;

  @ApiProperty({
    type: [ComboComponenteInputDto],
    description: 'Productos individuales que conforman el combo (mínimo 1)',
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'Un combo debe tener al menos un producto componente asociado.' })
  @ValidateNested({ each: true })
  @Type(() => ComboComponenteInputDto)
  componentes: ComboComponenteInputDto[];

  @ApiPropertyOptional({
    type: [Number],
    description: 'IDs de almacenes donde se asignan manualmente los componentes del combo para Kardex',
  })
  @IsOptional()
  @IsArray()
  @Type(() => Number)
  @IsInt({ each: true })
  @Min(1, { each: true })
  almacenIds?: number[];
}

export class ActualizarComboDto extends CrearComboDto {}

export class CambiarEstadoComboDto {
  @ApiProperty({ example: false })
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  activo: boolean;

  @ApiPropertyOptional({ example: 'Fin de campaña institucional 2026' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivoBaja?: string;
}

export class ListarCombosQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ enum: ['ACTIVO', 'INACTIVO', 'TODOS'], default: 'ACTIVO' })
  @IsOptional()
  @IsIn(['ACTIVO', 'INACTIVO', 'TODOS'])
  estado?: 'ACTIVO' | 'INACTIVO' | 'TODOS';

  @ApiPropertyOptional({ example: 1, description: 'Opcional: ID de almacén para destacar stock de ese almacén' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId?: number;
}

export class ValidarStockComboDto {
  @ApiProperty({ example: 1, description: 'ID del almacén desde donde se despachará el combo' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId: number;

  @ApiPropertyOptional({ example: 1, default: 1, description: 'Cantidad de combos a validar/despachar' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  cantidadCombos?: number;
}
