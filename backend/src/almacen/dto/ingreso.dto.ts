import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export const TIPOS_DOCUMENTO_INGRESO = [
  'FACTURA',
  'BOLETA',
  'GUIA_REMISION',
  'ORDEN_COMPRA',
  'RECIBO',
  'NOTA_CREDITO',
  'OTRO',
] as const;

export type TipoDocumentoIngreso = (typeof TIPOS_DOCUMENTO_INGRESO)[number];

export const MIME_TYPES_ADJUNTO_PERMITIDOS = [
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export class IngresoDetalleItemDto {
  @ApiProperty({ example: 1, description: 'ID numérico del producto en almacén' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId: number;

  @ApiProperty({ example: 1, description: 'ID de unidad SUNAT configurada en el producto' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  unidadMedidaId: number;

  @ApiProperty({ example: 20, description: 'Cantidad recibida (estrictamente mayor a cero)' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: 'La cantidad recibida debe ser mayor a cero.' })
  cantidad: number;

  @ApiPropertyOptional({ example: 12.5, description: 'Costo unitario en la unidad recibida (si aplica)' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0, { message: 'El costo unitario no puede ser negativo.' })
  costoUnitario?: number;

  @ApiPropertyOptional({ example: 'LT-2026-01' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  lote?: string;

  @ApiPropertyOptional({ example: 'SN-998811' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  numeroSerie?: string;

  @ApiPropertyOptional({ example: '2027-12-31', description: 'Fecha de vencimiento (YYYY-MM-DD)' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsDateString()
  fechaVencimiento?: string;

  @ApiPropertyOptional({ example: 'Cajas selladas verificadas en recepción' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacion?: string;
}

export class IngresoAdjuntoInputDto {
  @ApiProperty({ example: 'factura-F001-00231.pdf' })
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  nombreArchivo: string;

  @ApiProperty({ example: 'application/pdf', enum: MIME_TYPES_ADJUNTO_PERMITIDOS })
  @IsString()
  @IsIn([...MIME_TYPES_ADJUNTO_PERMITIDOS], {
    message: 'Solo se permiten archivos PDF o imágenes (JPG, PNG, WEBP).',
  })
  mimeType: string;

  @ApiProperty({ description: 'Contenido en Base64 (puede incluir o no el prefijo data:...;base64,)' })
  @IsString()
  @MinLength(10)
  contenidoBase64: string;

  @ApiPropertyOptional({ example: 'Escaneo de guía de remisión firmada' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  descripcion?: string;
}

export class CrearIngresoDto {
  @ApiProperty({ example: 1, description: 'ID del almacén o ubicación destino' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId: number;

  @ApiPropertyOptional({ example: '2026-12-10T10:30:00.000Z', description: 'Fecha y hora de recepción' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsDateString()
  fechaRecepcion?: string;

  @ApiPropertyOptional({ description: 'UUID del usuario que recibe físicamente (por defecto el usuario autenticado)' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsString()
  @MaxLength(36)
  recibidoPor?: string;

  @ApiProperty({ example: 1, description: 'ID del tipo de ingreso (Con documento / Compra rápida / Otro)' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  tipoIngresoId: number;

  @ApiPropertyOptional({ example: 1, description: 'ID del origen (opcional en Compra rápida; el sistema asigna OTRO automáticamente)' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  origenIngresoId?: number;

  @ApiPropertyOptional({ example: 'Distribuidora Papelera Cusco S.A.C.' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  entidadOrigen?: string;

  @ApiPropertyOptional({ example: '20601234567', description: 'RUC o DNI de la entidad/proveedor (opcional)' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  entidadDocumento?: string;

  @ApiPropertyOptional({ enum: TIPOS_DOCUMENTO_INGRESO, example: 'FACTURA' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsIn([...TIPOS_DOCUMENTO_INGRESO])
  tipoDocumento?: TipoDocumentoIngreso;

  @ApiPropertyOptional({ example: 'F001-0004582' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  numeroDocumento?: string;

  @ApiPropertyOptional({ example: true, description: 'Indica si el producto llegó con documento de respaldo (false automático en Compra rápida)' })
  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null || value === undefined
      ? undefined
      : value === true || value === 'true' || value === 1 || value === '1',
  )
  @IsBoolean()
  llegoDocumento?: boolean;

  @ApiPropertyOptional({ example: 'Compra rápida en ferretería local, boleta pendiente de regularización' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivoSinDocumento?: string;

  @ApiPropertyOptional({ example: 'Recepción conforme en almacén central' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;

  @ApiProperty({ type: [IngresoDetalleItemDto], description: 'Productos recibidos (mínimo 1 línea)' })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe agregar al menos un producto al ingreso.' })
  @ValidateNested({ each: true })
  @Type(() => IngresoDetalleItemDto)
  detalles: IngresoDetalleItemDto[];

  @ApiPropertyOptional({ type: [IngresoAdjuntoInputDto], description: 'Documentos escaneados o fotos de respaldo' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5, { message: 'Se permiten como máximo 5 archivos adjuntos por ingreso.' })
  @ValidateNested({ each: true })
  @Type(() => IngresoAdjuntoInputDto)
  adjuntos?: IngresoAdjuntoInputDto[];

  @ApiPropertyOptional({ default: false, description: 'Si true, crea y confirma atómicamente actualizando el stock' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  confirmarInmediatamente?: boolean;
}

export class EditarIngresoDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsDateString()
  fechaRecepcion?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsString()
  @MaxLength(36)
  recibidoPor?: string;

  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  tipoIngresoId: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  origenIngresoId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  entidadOrigen?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  entidadDocumento?: string;

  @ApiPropertyOptional({ enum: TIPOS_DOCUMENTO_INGRESO })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null ? undefined : value))
  @IsIn([...TIPOS_DOCUMENTO_INGRESO])
  tipoDocumento?: TipoDocumentoIngreso;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  numeroDocumento?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @Transform(({ value }) =>
    value === '' || value === null || value === undefined
      ? undefined
      : value === true || value === 'true' || value === 1 || value === '1',
  )
  @IsBoolean()
  llegoDocumento?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  motivoSinDocumento?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;

  @ApiProperty({ type: [IngresoDetalleItemDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe mantener al menos un producto en el ingreso.' })
  @ValidateNested({ each: true })
  @Type(() => IngresoDetalleItemDto)
  detalles: IngresoDetalleItemDto[];

  @ApiPropertyOptional({ type: [IngresoAdjuntoInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => IngresoAdjuntoInputDto)
  adjuntosNuevos?: IngresoAdjuntoInputDto[];
}

export class AnularIngresoDto {
  @ApiProperty({ example: 'Registro duplicado por error de digitación en la guía de remisión' })
  @IsString()
  @MinLength(5, { message: 'El motivo de anulación es obligatorio (mínimo 5 caracteres).' })
  @MaxLength(500)
  motivoAnulacion: string;
}

export class ListarIngresosQueryDto {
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
  tipoIngresoId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  origenIngresoId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  proveedor?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  numeroDocumento?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'SI', 'NO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'SI', 'NO'])
  llegoDocumento?: 'TODOS' | 'SI' | 'NO';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(36)
  recibidoPor?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'BORRADOR', 'CONFIRMADO', 'ANULADO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'BORRADOR', 'CONFIRMADO', 'ANULADO'])
  estado?: 'TODOS' | 'BORRADOR' | 'CONFIRMADO' | 'ANULADO';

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
  @Max(200)
  limit?: number;
}
