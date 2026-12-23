import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ValidarColegiadoDistintivoDto {
  @ApiProperty({ example: '412452', description: 'DNI o número CIP del colegiado' })
  @IsString()
  @MinLength(3, { message: 'Ingrese un DNI o número CIP válido (mínimo 3 caracteres).' })
  @MaxLength(30)
  termino: string;
}

export class CrearFirmaRemotaDto {
  @ApiProperty({ example: 1, description: 'ID de validación elegible previa' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  validacionId: number;

  @ApiPropertyOptional({ example: '984123456', description: 'Celular destino opcional (por defecto el registrado del colegiado)' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  celularDestino?: string;
}

export class GuardarFirmaPublicaDto {
  @ApiProperty({ description: 'Imagen PNG en Base64 de la firma manuscrita del colegiado' })
  @IsString()
  @MinLength(50, { message: 'Debe trazar su firma antes de confirmar.' })
  firmaBase64: string;
}

export class EntregaProductoItemDto {
  @ApiProperty({ example: 2, description: 'ID del producto activo del catálogo de Almacén' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  productoId: number;

  @ApiProperty({ example: 1, default: 1, description: 'Cantidad entregada (en unidad base del producto)' })
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'La cantidad por producto debe ser al menos 1.' })
  @Max(100)
  cantidad: number;

  @ApiPropertyOptional({ example: 'BECA-2026-00451', description: 'Código QR, serie o referencia física del ítem (opcional)' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  codigoReferencia?: string;

  @ApiPropertyOptional({ example: 'Talla M / Tarjeta sellada' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  observacion?: string;
}

export class RegistrarEntregaDistintivoDto {
  @ApiPropertyOptional({ example: '000125', description: 'Número de vale / ticket de entrega (se asigna automáticamente desde los tickets del usuario si se omite)' })
  @IsOptional()
  @Transform(({ value }) => {
    const v = String(value ?? '').trim();
    return v === '' ? undefined : v;
  })
  @IsString({ message: 'El N° de Vale debe ser una cadena válida.' })
  @Matches(/^[A-Za-z0-9-]+$/, { message: 'El N° de Vale solo debe contener letras, números o guiones.' })
  @MaxLength(50, { message: 'El N° de Vale no debe exceder 50 caracteres.' })
  numeroVale?: string;

  @ApiPropertyOptional({ example: '000125', description: 'Número de padrón de entrega (obligatorio solo para Vitalicios)' })
  @IsOptional()
  @Transform(({ value }) => {
    const v = String(value ?? '').trim();
    return v === '' ? undefined : v;
  })
  @IsString()
  @Matches(/^\d*$/, { message: 'El N° de Padrón solo debe contener números.' })
  @MaxLength(50, { message: 'El N° de Padrón no debe exceder 50 dígitos.' })
  numeroPadron?: string;

  @ApiProperty({ example: 1, description: 'ID de la validación elegible' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  validacionId: number;

  @ApiPropertyOptional({ example: 1, description: 'ID de la sesión de firma remota ya firmada (opcional)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  firmaRemotaId?: number;

  @ApiPropertyOptional({ enum: ['TITULAR', 'TERCERO'], default: 'TITULAR' })
  @IsOptional()
  @IsIn(['TITULAR', 'TERCERO'])
  tipoEntrega?: 'TITULAR' | 'TERCERO';

  @ApiPropertyOptional({ example: 1, description: 'ID de autorización OTP/enlace (opcional si se suben los 3 documentos directamente desde el sistema)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'El ID de autorización de tercero no es válido.' })
  autorizacionTerceroId?: number;

  @ApiPropertyOptional({ example: '41234567', description: 'DNI de quien recoge (obligatorio si tipoEntrega = TERCERO sin autorización previa)' })
  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === null ? undefined : String(value).trim()))
  @IsString()
  @Matches(/^\d{8,12}$/, { message: 'El DNI de quien recoge debe tener entre 8 y 12 dígitos.' })
  terceroDni?: string;

  @ApiPropertyOptional({ example: 'MARIA ELENA QUISPE LOPEZ', description: 'Nombre completo de quien recoge' })
  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === null ? undefined : String(value).trim()))
  @IsString()
  @MinLength(4, { message: 'Ingrese el nombre completo de quien recoge.' })
  @MaxLength(200)
  terceroNombre?: string;

  @ApiPropertyOptional({ example: 'Cónyuge / Conviviente' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  terceroParentesco?: string;

  @ApiPropertyOptional({ example: '984123456' })
  @IsOptional()
  @IsString()
  @MaxLength(25)
  terceroCelular?: string;

  @ApiPropertyOptional({ description: 'Carta Poder en Base64 Data URI (obligatoria si no fue subida previamente por enlace)' })
  @IsOptional()
  @IsString()
  cartaPoderBase64?: string;

  @ApiPropertyOptional({ example: 'carta-poder.pdf' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cartaPoderNombre?: string;

  @ApiPropertyOptional({ description: 'Copia del DNI del colegiado en Base64 Data URI (obligatoria si no fue subida previamente por enlace)' })
  @IsOptional()
  @IsString()
  dniColegiadoBase64?: string;

  @ApiPropertyOptional({ example: 'dni-colegiado.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniColegiadoNombre?: string;

  @ApiPropertyOptional({ description: 'Copia del DNI de quien recoge en Base64 Data URI (obligatoria si no fue subida previamente por enlace)' })
  @IsOptional()
  @IsString()
  dniTerceroBase64?: string;

  @ApiPropertyOptional({ example: 'dni-tercero.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniTerceroNombre?: string;

  @ApiPropertyOptional({ description: 'Imagen PNG en Base64 de la huella digital capturada con SecuGen (obligatoria para Titular si la sede tiene huellero activo)' })
  @IsOptional()
  @IsString()
  huellaPngBase64?: string;

  @ApiPropertyOptional({ description: 'Imagen PNG en Base64 de la firma manuscrita presencial (opcional si ya se firmó por enlace remoto)' })
  @IsOptional()
  @IsString()
  firmaBase64?: string;

  @ApiPropertyOptional({ description: 'Template biométrico ISO/ANSI retornado por SecuGen (opcional)' })
  @IsOptional()
  @IsString()
  huellaTemplateBase64?: string;

  @ApiPropertyOptional({ example: 85, description: 'Puntaje de calidad de huella (0-100)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  huellaCalidad?: number;

  @ApiPropertyOptional({ example: 1, description: 'Nivel NFIQ de SecuGen (1-5)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  huellaNfiq?: number;

  @ApiPropertyOptional({ example: 'SecuGen Hamster Pro 20 (SN: SG12345)' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  huellaDispositivo?: string;

  @ApiPropertyOptional({ example: 1, description: 'ID del local donde se entrega el distintivo (resuelve automáticamente su almacén asignado)' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  localId?: number;

  @ApiPropertyOptional({ example: 1, description: 'ID del almacén de despacho' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  almacenId?: number;

  @ApiPropertyOptional({ default: false, description: 'Si true, descuenta stock del almacén seleccionado y genera Kardex SALIDA' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  descontarStock?: boolean;

  @ApiPropertyOptional({ example: 1, description: 'ID del Combo (Kit) de Almacén a entregar (valida y descuenta obligatoriamente cada componente)' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  comboId?: number;

  @ApiPropertyOptional({ example: 1, default: 1, description: 'Cantidad de combos a entregar' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  comboCantidad?: number;

  @ApiPropertyOptional({
    description: 'Mapa opcional productoId -> código QR/serie para componentes del combo (ej. tarjeta Beca)',
  })
  @IsOptional()
  @IsObject()
  comboCodigosReferencia?: Record<string, string>;

  @ApiPropertyOptional({
    type: [EntregaProductoItemDto],
    description: 'Productos individuales seleccionados del catálogo de Almacén (obligatorio si no se elige comboId)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Debe seleccionar al menos un producto del catálogo de Almacén.' })
  @ValidateNested({ each: true })
  @Type(() => EntregaProductoItemDto)
  productos?: EntregaProductoItemDto[];

  @ApiPropertyOptional({ example: 'Entrega conforme en ventanilla principal' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;
}

export class ActualizarConfigSedeDto {
  @ApiPropertyOptional({ example: true, description: 'Activa o desactiva la obligatoriedad del huellero SecuGen en la sede' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  huelleroActivo?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Activa o desactiva la captura de firma digital en la sede' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  firmaActiva?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Habilita la obligatoriedad del N° de Padrón para todas las entregas en la sede (sin afectar otras sedes)' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  padronActivo?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Activa la asignación automática de tickets por usuario en la sede (inactivo por defecto)' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  ticketsAutoActivo?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Permite que los operadores modifiquen si la entrega es Titular o Tercero en la sede' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  regularizarTerceroActivo?: boolean;
}

export class SolicitarCodigoTerceroDto {
  @ApiProperty({ example: 1, description: 'ID de validación elegible previa' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  validacionId: number;

  @ApiProperty({ example: '45123456', description: 'DNI de la persona que recoge' })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @Matches(/^\d{8,12}$/, { message: 'El DNI de quien recoge debe tener entre 8 y 12 dígitos.' })
  terceroDni: string;

  @ApiProperty({ example: 'MARIA ELENA QUISPE LOPEZ', description: 'Nombre completo de quien recoge' })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(4, { message: 'Ingrese el nombre completo de quien recoge.' })
  @MaxLength(250)
  terceroNombreCompleto: string;

  @ApiPropertyOptional({ example: '984123456' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  terceroCelular?: string;

  @ApiPropertyOptional({ example: 'Cónyuge / Representante' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  terceroParentesco?: string;

  @ApiPropertyOptional({ enum: ['CORREO', 'WHATSAPP', 'AMBOS'], default: 'AMBOS' })
  @IsOptional()
  @IsIn(['CORREO', 'WHATSAPP', 'AMBOS'])
  canalEnvio?: 'CORREO' | 'WHATSAPP' | 'AMBOS';

  @ApiPropertyOptional({ example: '984123456', description: 'Celular destino opcional del colegiado para WhatsApp' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  celularDestino?: string;
}

export class VerificarCodigoTerceroDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  autorizacionId: number;

  @ApiProperty({ example: '482910' })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @Matches(/^\d{6}$/, { message: 'El código de autorización debe tener 6 dígitos.' })
  codigoOtp: string;
}

export class SubirDocumentosTerceroPublicoDto {
  @ApiPropertyOptional({ description: 'Carta Poder en Base64 Data URI' })
  @IsOptional()
  @IsString()
  cartaPoderBase64?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cartaPoderNombre?: string;

  @ApiPropertyOptional({ description: 'Copia del DNI del colegiado en Base64 Data URI' })
  @IsOptional()
  @IsString()
  dniColegiadoBase64?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniColegiadoNombre?: string;

  @ApiPropertyOptional({ description: 'Copia del DNI de quien recoge en Base64 Data URI' })
  @IsOptional()
  @IsString()
  dniTerceroBase64?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniTerceroNombre?: string;
}

export class SolicitarEnlaceTerceroPublicoDto {
  @ApiProperty({ example: '153403' })
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  cip: string;

  @ApiProperty({ example: '44693286' })
  @IsString()
  @MinLength(8)
  @MaxLength(15)
  dni: string;
}

export class RegistrarPreregistroTerceroPublicoDto {
  @ApiPropertyOptional({ description: 'Token firmado (opcional si se ingresa CIP y DNI directamente)' })
  @IsOptional()
  @IsString()
  @MinLength(10)
  token?: string;

  @ApiPropertyOptional({ example: '153403', description: 'N° CIP del colegiado (obligatorio si no hay token)' })
  @ValidateIf((o) => !o.token)
  @IsString()
  @MinLength(3)
  @MaxLength(30)
  cip?: string;

  @ApiPropertyOptional({ example: '44693286', description: 'DNI del colegiado (obligatorio si no hay token)' })
  @ValidateIf((o) => !o.token)
  @IsString()
  @MinLength(8)
  @MaxLength(15)
  dni?: string;

  @ApiProperty({ example: '71234567' })
  @IsString()
  @MinLength(8)
  @MaxLength(15)
  terceroDni: string;

  @ApiProperty({ example: 'MARIA ELENA QUISPE LOPEZ' })
  @IsString()
  @MinLength(4)
  @MaxLength(200)
  terceroNombreCompleto: string;

  @ApiPropertyOptional({ example: '984123456' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  terceroCelular?: string;

  @ApiPropertyOptional({ example: 'ESPOSA' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  terceroParentesco?: string;

  @ApiProperty({ example: true, description: 'Aceptación expresa y garantía del colegiado' })
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  aceptaAutorizacionTercero: boolean;

  @ApiProperty({ description: 'Carta Poder en Base64 Data URI' })
  @IsString()
  @MinLength(20)
  cartaPoderBase64: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cartaPoderNombre?: string;

  @ApiProperty({ description: 'Copia del DNI del colegiado en Base64 Data URI' })
  @IsString()
  @MinLength(20)
  dniColegiadoBase64: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniColegiadoNombre?: string;

  @ApiProperty({ description: 'Copia del DNI de quien recoge en Base64 Data URI' })
  @IsString()
  @MinLength(20)
  dniTerceroBase64: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniTerceroNombre?: string;
}

export class RegistrarWhatsappValidacionDto {
  @ApiProperty({ example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  validacionId: number;

  @ApiPropertyOptional({ example: '984123456' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  celularDestino?: string;
}

export class ReenviarNotificacionDistintivoDto {
  @ApiProperty({ enum: ['EMAIL', 'WHATSAPP'] })
  @IsIn(['EMAIL', 'WHATSAPP'])
  canal: 'EMAIL' | 'WHATSAPP';
}

export class AnularEntregaDistintivoDto {
  @ApiProperty({ example: 'Registro duplicado por error operativo en ventanilla' })
  @IsString()
  @MinLength(5, { message: 'El motivo de anulación es obligatorio (mínimo 5 caracteres).' })
  @MaxLength(500)
  motivoAnulacion: string;
}

export class ListarReporteDistintivoQueryDto {
  @ApiPropertyOptional({ description: 'Filtrar entregas por Local' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  localId?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  dni?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  cip?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nombre?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  capitulo?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsDateString()
  fechaDesde?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsDateString()
  fechaHasta?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'ENTREGADO', 'ANULADO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'ENTREGADO', 'ANULADO'])
  estado?: 'TODOS' | 'ENTREGADO' | 'ANULADO';

  @ApiPropertyOptional({ enum: ['TODOS', 'TITULAR', 'TERCERO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'TITULAR', 'TERCERO'])
  tipoEntrega?: 'TODOS' | 'TITULAR' | 'TERCERO';

  @ApiPropertyOptional({ enum: ['TODOS', 'CON', 'SIN'], default: 'TODOS', description: 'Filtrar entregas con o sin carta poder adjunta' })
  @IsOptional()
  @IsIn(['TODOS', 'CON', 'SIN'])
  cartaPoder?: 'TODOS' | 'CON' | 'SIN';

  @ApiPropertyOptional({ description: 'Buscar por código de verificación de tercero (ej. TER-XXXXXX)' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  codigoVerificacion?: string;

  @ApiPropertyOptional({ description: 'Buscar por N° de Vale / Código de Ticket' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  numeroVale?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  condicion?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(36)
  usuarioId?: string;

  @ApiPropertyOptional({ enum: ['TODOS', 'ENVIADO', 'PENDIENTE', 'FALLIDO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'ENVIADO', 'PENDIENTE', 'FALLIDO'])
  estadoEmail?: 'TODOS' | 'ENVIADO' | 'PENDIENTE' | 'FALLIDO';

  @ApiPropertyOptional({ enum: ['TODOS', 'ENVIADO', 'PENDIENTE', 'FALLIDO'], default: 'TODOS' })
  @IsOptional()
  @IsIn(['TODOS', 'ENVIADO', 'PENDIENTE', 'FALLIDO'])
  estadoWhatsapp?: 'TODOS' | 'ENVIADO' | 'PENDIENTE' | 'FALLIDO';

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 15 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}

export class HabilitarExcepcionValidacionDto {
  @ApiProperty({
    example: 'Descuento por planilla — Empresa Constructora Cusco S.A., autorizado por Administración.',
    description: 'Motivo u observación obligatoria para habilitar excepcionalmente la entrega.',
  })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString({ message: 'Debe ingresar el motivo u observación de la habilitación excepcional.' })
  @MinLength(5, { message: 'La observación debe tener al menos 5 caracteres.' })
  @MaxLength(500, { message: 'La observación no debe exceder 500 caracteres.' })
  motivo: string;
}

export class ActualizarBiometriaEntregaDto {
  @ApiPropertyOptional({ description: 'Imagen PNG en Base64 de la huella digital' })
  @IsOptional()
  @IsString()
  huellaPngBase64?: string;

  @ApiPropertyOptional({ description: 'Imagen PNG en Base64 de la firma manuscrita' })
  @IsOptional()
  @IsString()
  firmaBase64?: string;
}

export class RegistrarTicketsUsuarioDto {
  @ApiProperty({ enum: ['RANGO', 'INDIVIDUAL'], example: 'RANGO' })
  @IsIn(['RANGO', 'INDIVIDUAL'])
  modo: 'RANGO' | 'INDIVIDUAL';

  @ApiPropertyOptional({ example: '001', description: 'Inicio del rango (ej. 1 o 001)' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  desde?: string;

  @ApiPropertyOptional({ example: '050', description: 'Fin del rango (ej. 50 o 050)' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  hasta?: string;

  @ApiPropertyOptional({ example: '', description: 'Prefijo opcional (ej. V-)' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  prefijo?: string;

  @ApiPropertyOptional({ type: [String], example: ['205', '208'], description: 'Lista de tickets individuales' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  numeros?: string[];
}

export class ActualizarTicketUsuarioDto {
  @ApiProperty({ example: '000126' })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(1, { message: 'El número de ticket es obligatorio.' })
  @Matches(/^[A-Za-z0-9-]+$/, { message: 'El número de ticket solo debe contener letras, números o guiones.' })
  @MaxLength(50)
  numeroTicket: string;
}

export class CambiarEstadoTicketAdminDto {
  @ApiProperty({ enum: ['DISPONIBLE', 'BLOQUEADO'], example: 'BLOQUEADO' })
  @IsIn(['DISPONIBLE', 'BLOQUEADO'], { message: 'El estado debe ser DISPONIBLE o BLOQUEADO.' })
  estado: 'DISPONIBLE' | 'BLOQUEADO';
}

export class RegularizarEntregaTerceroDto {
  @ApiPropertyOptional({ example: '41234567' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').replace(/\D+/g, '').trim())
  @IsString()
  @MaxLength(12)
  terceroDni?: string;

  @ApiPropertyOptional({ example: 'MARIA LOPEZ QUISPE' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MaxLength(200)
  terceroNombreCompleto?: string;

  @ApiPropertyOptional({ example: '984123456' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MaxLength(30)
  terceroCelular?: string;

  @ApiPropertyOptional({ example: 'Hermana' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MaxLength(80)
  terceroParentesco?: string;

  @ApiProperty({ description: 'Carta Poder en Base64 Data URI' })
  @IsString()
  cartaPoderBase64: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  cartaPoderNombre?: string;

  @ApiProperty({ description: 'DNI del colegiado en Base64 Data URI' })
  @IsString()
  dniColegiadoBase64: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniColegiadoNombre?: string;

  @ApiProperty({ description: 'DNI del tercero en Base64 Data URI' })
  @IsString()
  dniTerceroBase64: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  dniTerceroNombre?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;
}

export class HabilitarRegularizacionTerceroDto {
  @ApiProperty({ example: true })
  @Transform(({ value }) => value === true || value === 'true' || value === 1 || value === '1')
  @IsBoolean()
  habilitado: boolean;
}

export class ActualizarNumeroValeEntregaDto {
  @ApiProperty({ example: '000126' })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(1, { message: 'El número de ticket/vale es obligatorio.' })
  @Matches(/^[A-Za-z0-9-]+$/, {
    message: 'El número de ticket/vale solo debe contener letras, números o guiones.',
  })
  @MaxLength(50)
  numeroVale: string;
}

export class ActualizarNumeroPadronEntregaDto {
  @ApiProperty({ example: '0015' })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MinLength(1, { message: 'El número de padrón es obligatorio.' })
  @Matches(/^[A-Za-z0-9-]+$/, {
    message: 'El número de padrón solo debe contener letras, números o guiones.',
  })
  @MaxLength(50)
  numeroPadron: string;
}

export class ActualizarDatosTerceroEntregaDto {
  @ApiPropertyOptional({ example: '41234567' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').replace(/\D+/g, '').trim())
  @IsString()
  @MaxLength(15)
  terceroDni?: string;

  @ApiPropertyOptional({ example: 'MARIA LOPEZ QUISPE' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MaxLength(200)
  terceroNombreCompleto?: string;

  @ApiPropertyOptional({ example: 'Cónyuge' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MaxLength(100)
  terceroParentesco?: string;

  @ApiPropertyOptional({ example: '984123456' })
  @IsOptional()
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @MaxLength(30)
  terceroCelular?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  observaciones?: string;
}

export class ActualizarFechaEntregaDto {
  @ApiProperty({ example: '2026-12-22T14:30' })
  @Transform(({ value }) => String(value ?? '').trim())
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2})?$/, {
    message: 'Formato de fecha y hora inválido (YYYY-MM-DDTHH:mm).',
  })
  fechaEntrega: string;
}
