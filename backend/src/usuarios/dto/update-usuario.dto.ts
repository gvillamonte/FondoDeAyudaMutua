import { IsString, IsEmail, MinLength, MaxLength, IsOptional, IsBoolean, IsInt, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateUsuarioDto {
  @ApiPropertyOptional({ example: 'jdoe' })
  @IsOptional()
  @IsString()
  @MinLength(3, { message: 'El nombre de usuario debe tener al menos 3 caracteres' })
  @MaxLength(50, { message: 'El nombre de usuario no puede exceder 50 caracteres' })
  username?: string;

  @ApiPropertyOptional({ example: 'usuario@cipcusco.org.pe' })
  @IsOptional()
  @IsEmail({}, { message: 'Debe ingresar un correo electrónico válido' })
  email?: string;

  @ApiPropertyOptional({ example: 'Juan Pérez López' })
  @IsOptional()
  @IsString()
  @MinLength(2, { message: 'El nombre completo debe tener al menos 2 caracteres' })
  @MaxLength(200)
  nombreCompleto?: string;

  @ApiPropertyOptional({ example: 'AUDITOR' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(50)
  rol?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  activo?: boolean;

  @ApiPropertyOptional({
    example: 1,
    nullable: true,
    description: 'ID de la Sede / Local a la que pertenece el usuario (null para sin sede fija / todas las sedes)',
  })
  @IsOptional()
  @Transform(({ value }) =>
    value === undefined ? undefined : value === null || value === '' ? null : Number(value),
  )
  @IsInt({ message: 'La sede seleccionada no es válida' })
  @Min(1, { message: 'La sede seleccionada no es válida' })
  localId?: number | null;
}
